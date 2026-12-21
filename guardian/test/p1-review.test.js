const {test}=require('node:test');
const assert=require('node:assert/strict');
const {review}=require('../src/review');

const incident='Database migration dropping the column caused old workers to fail during rollout.';
const gated='Drop the orders column only after draining old readers and verifying rollback.';
const early='Drop the orders column before old readers stop.';
function run(summary,predict){
 const read=key=>key==='DB-2'
  ? {fields:{summary,issuelinks:[{outwardIssue:{key:'DB-1'}}]}}
  : {key,fields:{summary:incident}};
 return review('DB-2',read,predict);
}
for(const [proposalQuote,verdict,expected] of [
 [gated,'repeat','Incomplete'],[early,'addressed','Incomplete'],
 [gated,'addressed','Condition addressed'],[early,'repeat','Possible repeat']
]){
 test('Migration timing: '+proposalQuote+' / '+verdict,async()=>{
  const out=await run(proposalQuote,async()=>JSON.stringify({index:0,incidentQuote:incident,proposalQuote,verdict}));
  assert.equal(out.state,expected);
  if(expected==='Incomplete')assert.ok(!out.test);
 });
}
test('model timeout returns an explicit inconclusive review',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const result=run(gated,()=>new Promise(()=>{}));
 await new Promise(setImmediate);
 t.mock.timers.tick(12001);
 const out=await result;
 assert.equal(out.state,'Incomplete');
 assert.match(out.message,/timed out/);
 assert.ok(!out.test);
});
test('linked reads deduplicate and preserve model order with bounded concurrency',async()=>{
 let active=0,peak=0;
 const keys=['DB-1','DB-3','DB-4','DB-5','DB-1'];
 const out=await review('DB-2',async key=>{
  if(key==='DB-2')return {fields:{summary:early,issuelinks:keys.map(key=>({outwardIssue:{key}}))}};
  peak=Math.max(peak,++active);
  await new Promise(setImmediate);
  active--;
  return {key,fields:{summary:key+' '+incident}};
 },async(_,data)=>{
  assert.deepEqual(data.incidents,keys.slice(0,4).map(key=>key+' '+incident));
  return JSON.stringify({verdict:'repeat',index:3,proposalQuote:early,incidentQuote:incident});
 });
 assert.equal(peak,3);
 assert.deepEqual(out.evidence,['DB-5']);
});

test('benchmark retains missing answers and incorrect evidence in its denominator',()=>{
 const {score}=require('../score-reviews');
 const rows=[
  ['a','repeat','Unavailable','-'],['b','control','Possible repeat','yes'],
  ['c','addressed','Condition addressed','no'],['d','control','Outside scope','-']
 ];
 assert.deepEqual(score(rows),{cases:4,correct:1,falseWarnings:1,missedRisks:1,inconclusive:1,wrongEvidence:1});
 assert.throws(()=>score([...rows,rows[0]]));
});
