const test=require('node:test');
const assert=require('node:assert/strict');
const {review}=require('../src/review');
const proposal='Store signed-in sessions in each worker’s memory.';
const incident='Rolling restarts logged users out because sessions lived only in worker memory.';
const read=key=>key==='APP-1'?{fields:{summary:proposal,issuelinks:[{inwardIssue:{key:'OPS-5'}}]}}:{key,fields:{summary:incident}};
const result={storage:'local',index:0,proposalQuote:proposal,incidentQuote:incident};
const run=patch=>review('APP-1',read,async()=>JSON.stringify({...result,...patch}));
test('prose uses Jira keys and grounded excerpts',async()=>{
 const finding=await run({key:'FAKE-1'});
 assert.equal(finding.state,'Possible repeat');
 assert.deepEqual(finding.evidence,['OPS-5']);
 assert.equal(finding.incidentQuote,incident);
});
test('rejects invented quotes, indices and unknowns',async()=>{
 for(const patch of [{index:1},{incidentQuote:'invented evidence'},{storage:'unknown'},{proposalQuote:'invented design'}])
 assert.equal((await run(patch)).state,'Incomplete');
});
test('provider failures and malformed data never imply safety',async()=>{
 for(const fn of [async()=>{throw Error('503')},async()=>'broken'])
 assert.equal((await review('APP-1',read,fn)).state,'Incomplete');
});
test('denied incident prevents model invocation',async()=>{
 let calls=0;
 const out=await review('APP-1',key=>key==='APP-1'?read(key):null,async()=>calls++);
 assert.equal(calls,0);assert.equal(out.state,'Incomplete');
});
test('typography variations preserve original Jira wording',async()=>{
 const out=await run({proposalQuote:proposal.replace('’',"'"),incidentQuote:incident.replace('users out','users   out')});
 assert.equal(out.proposalQuote,proposal);
 assert.equal(out.incidentQuote,incident);
});
