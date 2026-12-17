const {test}=require('node:test');
const assert=require('node:assert/strict');
const {decisions,assess,loadPages}=require('../src/decisions');
const {safeguards}=require('../src/safeguards');
const decision='Keep Redis as the shared store.';
const reason='Our current platform cannot persist sessions.';
const evidence='The platform now persists sessions across restarts.';
const pages=[{id:'1',date:'2026-01-01',text:decision+' '+reason},{id:'2',date:'2026-02-01',text:evidence}];
const issue={id:'7',key:'APP-7',fields:{updated:'a',summary:evidence}};
const raw=patch=>JSON.stringify({page:0,decision,constraints:[{reason,status:'changed',source:1,evidence,...patch}]});
test('reconsideration requires a distinct newer page and complete coverage',()=>{
 assert.equal(assess(raw(),pages,issue).state,'Consider revisiting');
 for(const source of ['jira',0,22]) assert.equal(assess(raw({source}),pages,issue).state,'More evidence needed');
 assert.equal(assess(raw(),pages,issue,true).state,'More evidence needed');
 assert.equal(assess(raw(),[pages[0],{...pages[1],date:'2025-01-01'}],issue).state,'More evidence needed');
});
test('conflicts and unchanged constraints remain actionable',()=>{
 assert.equal(assess(raw({status:'conflict'}),pages,issue).state,'Conflicting evidence');
 assert.equal(assess(raw({status:'present'}),pages,issue).state,'Constraint still applies');
});
test('invented decision passages and evidence cannot support a reversal',()=>{
 assert.equal(assess(raw({reason:'An invented constraint'}),pages,issue).state,undefined);
 assert.equal(assess(raw({evidence:'An invented resolution'}),pages,issue).constraints[0].status,'unknown');
});
const origin='https://example.atlassian.net';
function wiki(){
 return {
  links:async()=>[origin+'/wiki/spaces/DEV/pages/1/adr','https://other.atlassian.net/wiki/spaces/DEV/pages/99/x'].map(url=>({object:{url}})),
  search:async()=>['1','2'].map(id=>({content:{id,type:'page'}})),
  page:async id=>({id,status:'current',title:'Doc '+id,version:{number:1,createdAt:pages[id-1].date},
    body:{atlas_doc_format:{value:JSON.stringify({type:'doc',content:[{type:'text',text:pages[id-1].text}]})}}})
 };
}
test('deduplicates same-site pages and drops external links',async()=>{
 const data=await decisions(issue,origin,wiki(),async()=>raw());
 assert.deepEqual(data.refs.map(p=>p.id),['1','2']);
 assert.equal(data.state,'Consider revisiting');
 assert.ok(data.refs.every(ref=>!ref.text));
});
test('denied pages are omitted before model invocation',async()=>{
 const api=wiki(), read=api.page;
 api.page=async id=>{if(id==='2')throw Error('403');return read(id);};
 const result=await decisions(issue,origin,api,async(_,input)=>{
   assert.deepEqual(input.pages.map(p=>p.title),['Doc 1']);
   return raw();
 });
 assert.equal(result.state,'More evidence needed');
 assert.ok(result.coverage);
});
test('no page access means no inferred decision',async()=>{
 const api=wiki();api.page=async()=>{throw Error('403')};
 const data=await loadPages(issue,origin,api);
 assert.deepEqual(data.pages,[]);assert.ok(data.limited);
});
const ctx={accountId:'actor',cloudId:'site',extension:{issue:{id:'7'}}};
async function setup(post){
 const map=new Map(),comments=[];
 const db={get:async k=>map.get(k),delete:async k=>map.delete(k),set:async(k,v,opts)=>{
   if(opts.keyPolicy==='FAIL_IF_EXISTS' && map.has(k)) throw Error('Conflict');
   map.set(k,v);
 }};
 const versions={'7':'a','INC-1':'b'};
 const svc=safeguards(db,async id=>({fields:{updated:versions[id]}}),async(id,text)=>{
   comments.push({id,text});return post?post():{status:201};
 });
 const token=await svc.issueReview(ctx,issue,{test:'Verify health',evidence:['INC-1']});
 const draft=await svc.preview(ctx,{token,text:'Test the rollout twice'});
 assert.ok(draft.approval);
 return {draft,svc,comments,versions,map};
}
test('preview has no side effects and concurrent submissions post once',async()=>{
 const {draft,svc,comments}=await setup();
 assert.equal(comments.length,0);
 const results=await Promise.all([svc.commit(ctx,draft),svc.commit(ctx,draft)]);
 assert.equal(results.filter(r=>r.saved).length,1);
 assert.deepEqual(comments,[{id:'7',text:draft.body}]);
});
test('cannot reuse an approval across actors, sites, issues or draft edits',async()=>{
 const {draft,svc,comments}=await setup();
 for(const patch of [{accountId:'other'},{cloudId:'foreign'},{extension:{issue:{id:'8'}}}])
   assert.ok((await svc.commit({...ctx,...patch},draft)).error);
 assert.ok((await svc.commit(ctx,{...draft,body:'different text'})).error);
 assert.equal(comments.length,0);
});
test('rejects stale issue, changed incident or expired approval',async()=>{
 for(const key of ['7','INC-1','expired']){
   const {draft,svc,comments,versions,map}=await setup();
   if(key==='expired')map.get('approval:'+draft.approval).expires=0;
   else versions[key]='changed';
   assert.ok((await svc.commit(ctx,draft)).error);
   assert.equal(comments.length,0);
 }
});
test('uncertain delivery cannot be automatically replayed',async()=>{
 const {draft,svc,comments}=await setup(()=>{throw Error('timeout')});
 assert.match((await svc.commit(ctx,draft)).error,/uncertain/);
 assert.ok((await svc.commit(ctx,draft)).error);
 assert.equal(comments.length,1);
});

test('omitted constraints prevent a reversal even with verified improvements',()=>{
 const result=assess(JSON.stringify({...JSON.parse(raw()),omittedConstraints:true}),pages,issue);
 assert.equal(result.state,'More evidence needed');
});

test('newer implementation evidence and open ownership remain distinct',()=>{
 const owner='No owner has been assigned to recovery.';
 const observed='Ownership is still unassigned.';
 const docs=[{...pages[0],text:pages[0].text+' '+owner},{...pages[1],text:evidence+' '+observed}];
 const answer=JSON.parse(raw({status:'resolved'}));
 answer.constraints.push({reason:owner,status:'unresolved',source:1,evidence:observed});
 const result=assess(JSON.stringify(answer),docs,issue);
 assert.deepEqual(result.constraints.map(c=>c.status),['changed','present']);
 assert.equal(result.state,'Constraint still applies');
});

test('sentence citations resolve to actual source pages and reject foreign reasons',()=>{
 const {decode}=require('../src/decisions').sentenceIndex(pages);
 const answer=reason=>decode(JSON.stringify({decision:'s0',constraints:[{reason,status:'resolved',evidence:'s2'}]}));
 assert.equal(assess(answer('s1'),pages,issue).state,'Consider revisiting');
 assert.equal(assess(answer('s2'),pages,issue).state,undefined);
});
