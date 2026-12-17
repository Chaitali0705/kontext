const {test}=require('node:test');
const assert=require('node:assert/strict');
const {safeguards}=require('../src/safeguards');
const {summarize}=require('../benchmark');
async function setup(){
  const data=new Map();
  const ctx={cloudId:'site',accountId:'me',extension:{issue:{id:'7'}}};
  const issue={fields:{updated:'a'}},source={fields:{updated:'b'}};
  const actions=safeguards(data,id=>id==='7'?issue:source);
  const token=()=>actions.issueReview(ctx,issue,{evidence:['APP-2'],test:'restart'});
  const id=await token();
  const rate=(rating,actor=ctx,key=id)=>actions.feedback(actor,{token:key,rating});
  return {ctx,source,issue,rate,token};
}
test('private dismissal survives refresh and can be restored',async()=>{
 const {rate,token}=await setup();
 for(const value of ['useful','incorrect','dismissed','clear']){
   await rate(value);
   assert.equal((await rate(undefined,undefined,await token())).rating,value);
 }
 assert.ok((await rate('arbitrary')).error);
});
test('another actor or site cannot reuse a review',async()=>{
 const {rate,ctx}=await setup();
 for(const change of [{accountId:'other'},{cloudId:'other'}])
   assert.ok((await rate('dismissed',{...ctx,...change})).error);
});
test('changed evidence invalidates dismissal and resets fresh review',async()=>{
 const {rate,source,token,issue}=await setup();
 await rate('dismissed');
 source.fields.updated='c';
 assert.ok((await rate()).error);
 assert.equal((await rate(undefined,undefined,await token())).rating,'clear');
 source.fields.updated='b';
 issue.fields.updated='d';
 assert.ok((await rate('incorrect')).error);
});
test('missing evidence fails closed',async()=>{
 const {rate,source}=await setup();
 delete source.fields;
 await assert.rejects(rate('dismissed'));
});
test('paired benchmark keeps regressions and counts warnings separately',()=>{
 assert.deepEqual(summarize([{manual:5,guardian:12,rating:'incorrect'},{manual:9,guardian:6,rating:'useful'}]),
 {pairs:2,medianSecondsSaved:-2,incorrect:1,useful:1,none:0});
 assert.throws(()=>summarize([{manual:0,guardian:1,rating:'none'}]));
});
