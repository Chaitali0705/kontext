const {test}=require('node:test');
const assert=require('node:assert/strict');
const {review}=require('../src/review');
const scenarios=[
 ['Database migrations','Drop the legacy column before old workers exit','Old workers failed because we dropped the column','Delay the column drop until old workers exit','schema'],
 ['API retries','Retry the payment API after a timeout without deduplication','API retries caused duplicate payments','Deduplicate API retries by operation ID','operation ID'],
 ['Cache freshness','Use a one day cache TTL without invalidation','Missing cache invalidation caused stale prices','Invalidate cached prices on every write','freshness'],
 ['Authentication','Rotate the signing key and retire the previous key immediately','Signing key rotation caused 401 errors','Rotate signing keys with an overlap for valid tokens','tokens'],
 ['Deployment readiness','Route traffic to pods during startup','Pods received traffic before readiness and returned 503','Gate traffic to pods on readiness checks','traffic']
];
for(const [category,proposal,incident,fix,keyword] of scenarios){
 test(category+' checks both directions and ignores unrelated evidence',async()=>{
  for(const [summary,verdict] of [[proposal,'repeat'],[fix,'addressed'],[proposal,'unrelated']]){
    const out=await review('ENG-2',()=>({id:'2',key:'ENG-2',fields:{summary,created:'2026-05-01',project:{id:'4'},issuelinks:[]}}),
    async(prompt,data)=>{
      assert.equal(data.incidents[0],incident);
      return JSON.stringify({verdict,index:0,proposalQuote:summary,incidentQuote:incident});
    },async()=>({issues:[{key:'ENG-1',id:'1',fields:{summary:incident,created:'2026-04-01',project:{id:'4'}}}]}));
    if(verdict==='unrelated'){assert.equal(out.state,'No match');continue}
    assert.equal(out.category,category);
    assert.equal(out.state,verdict==='repeat'?'Possible repeat':'Condition addressed');
    assert.deepEqual(out.discovered,['ENG-1']);
    assert.ok(out.test.includes(keyword));
  }
 });
}
test('checkout retry incident: validate a single JSON answer surrounded by model prose',async()=>{
 const proposal='[Guardian demo] Retry order API requests on timeout without an idempotency key or duplicate detection';
 const incident='[Guardian demo] Incident: API retries after timeouts caused duplicate orders because requests had no idempotency key';
 const data={proposalQuote:proposal,incidentQuote:incident,index:0,verdict:'repeat'};
 const run=raw=>review('ENG-2',key=>key==='ENG-2'?{fields:{summary:proposal,issuelinks:[{outwardIssue:{key:'ENG-1'}}]}}:{key,fields:{summary:incident}},async()=>raw);
 assert.equal((await run('Result: '+JSON.stringify(data))).state,'Possible repeat');
 assert.equal((await run(JSON.stringify(data)+JSON.stringify(data))).state,'Incomplete');
 assert.equal((await run('Result: '+JSON.stringify({...data,incidentQuote:'A different incident'}))).state,'Incomplete');
});
