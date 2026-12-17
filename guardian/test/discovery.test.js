const {test}=require('node:test');
const assert=require('node:assert/strict');
const {review}=require('../src/review');
const project={id:'123'};
const doc=(...lines)=>({type:'doc',content:lines.map(text=>({type:'paragraph',content:[{type:'text',text}]}))});
const issue={id:'2',key:'TEST-2',fields:{project,created:'2026-10-02',issuelinks:[],description:doc('Component: sessions','Session storage: process-local')}};
const incident={id:'1',key:'TEST-1',fields:{project,created:'2026-10-01',description:doc('Failure: session loss on replica replacement','Cause: process-local sessions')}};
test('discovers an older incident on page two without links',async()=>{
 const result=await review(issue.key,()=>issue,null,async q=>{
   assert.match(q.jql,/project = 123 /);
   return q.nextPageToken?{issues:[incident]}:{issues:[],nextPageToken:'more'};
 });
 assert.equal(result.state,'Possible repeat');
 assert.deepEqual(result.discovered,['TEST-1']);
});
test('rejects newer, self and foreign results',async()=>{
 const result=await review(issue.key,()=>issue,null,async()=>({issues:[
 {...incident,key:issue.key},{...incident,fields:{...incident.fields,project:{id:'456'}}},
 {...incident,fields:{...incident.fields,created:'2026-10-03'}}]}));
 assert.equal(result.state,'No match');
});
test('search outage keeps verified links and discloses partial coverage',async()=>{
 const failed=async()=>{throw Error('429')};
 assert.equal((await review(issue.key,()=>issue,null,failed)).state,'Incomplete');
 const linked={...issue,fields:{...issue.fields,issuelinks:[{outwardIssue:{key:incident.key}}]}};
 const result=await review(issue.key,k=>k===issue.key?linked:incident,null,failed);
 assert.match(result.coverage,/unavailable/);
 assert.deepEqual(result.discovered,[]);
});

test('deduplication proposals do not count as incidents',async()=>{
 const {discover}=require('../src/discovery');
 const {select}=require('../src/checks');
 const found=await discover(issue,async()=>({issues:['Deduplicate API write retries by key','API retries caused duplicate orders'].map((summary,i)=>({...incident,key:'API-'+i,fields:{...incident.fields,description:null,summary}}))}),select('API retries'));
 assert.deepEqual(found.map(i=>i.key),['API-1']);
});
test('narrow controls exclude unrelated changes but preserve mixed risks',()=>{
 const {select,outsideMechanism}=require('../src/checks');
 for(const [summary,extra] of [['Retry read-only GET requests',' and POST writes'],['Add a nullable database column',' and drop another column'],['Cache immutable icons by content hash',' and mutable prices']]){
   assert.ok(outsideMechanism(select(summary),summary));
   assert.ok(!outsideMechanism(select(summary),summary+extra));
 }
});
