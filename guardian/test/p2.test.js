const {test}=require('node:test');
const assert=require('node:assert/strict');
const {agentTools,draft,trace}=require('../src/agentTools');
const {assess}=require('../src/decisions');
const decision='Use persistent storage for sessions.';
const reason='Workers restart regularly.';
const alt='Rejected local memory due to restart losses.';
const refs=[{id:'123',date:'2026-01-01',version:2,text:[decision,reason,alt].join(' ')}];
const history={...assess(JSON.stringify({page:0,decision,alternatives:[alt,'Fabricated option here.',alt],
 constraints:[{reason,status:'unknown'}]}),refs,{}),refs};
const payload={issueKey:'ABC-1',pageId:'123'};
const issue={fields:{updated:'v1'}};
const risk={state:'Possible repeat',test:'Restart a replica',evidence:['ABC-2']};
test('trace includes verified alternative and version without raw page',()=>{
 const result=trace(history,'123','v1');
 assert.deepEqual(result.alternatives,[alt]);
 assert.deepEqual(result.citations,[{id:'123',version:2,versionDate:'2026-01-01'}]);
 assert.equal(result.constraints[0].reason,reason);
});
test('unrelated and undated citations cannot return excerpts',()=>{
 assert.equal(trace(history,'456','v1').state,'Unavailable');
 assert.equal(trace({...history,refs:[]},'123','v1').state,'Unavailable');
});
test('draft requires active risk and complete evidence',()=>{
 assert.equal(draft(risk,'v1').state,'Draft only');
 for(const change of [{coverage:'partial'},{state:'Condition addressed'},{evidence:[]},{state:'Incomplete'}])
 assert.equal(draft({...risk,...change},'v1').state,'No draft');
});
test('invalid inputs rejected before accessing Jira',async()=>{
 let calls=0;
 const api=agentTools(()=>{calls++});
 await api.trace({...payload,pageId:'../123'});
 await api.suggest({issueKey:['ABC-1']});
 assert.equal(calls,0);
});
test('access loss and revision changes withhold results',async()=>{
 for(const op of ['trace','suggest']){
   for(const changed of [true,false]){
     let calls=0;
     const api=agentTools(()=>{if(!calls++)return issue;if(changed)return {fields:{updated:'v2'}};throw Error('private');},()=>history,()=>risk);
     assert.deepEqual(Object.keys(await api[op](payload)).sort(),['message','state']);
   }
 }
});
test('tools read current issue and return independent results',async()=>{
 const api=agentTools(()=>issue,()=>history,()=>risk);
 assert.equal((await api.trace(payload)).decision,decision);
 assert.equal((await api.suggest(payload)).suggestedTest,risk.test);
});
