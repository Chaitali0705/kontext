const test = require('node:test');
const assert = require('node:assert/strict');
const {review} = require('../src/review');
const description = lines => ({type:'doc',content:lines.map(text=>({type:'paragraph',content:[{type:'text',text}]}))});
function fixture(storage='process-local', component='sessions') {
  return {
    'PAY-482':{fields:{description:description(['Component: '+component,'Session storage: '+storage]),issuelinks:[{outwardIssue:{key:'INC-127'}}]}},
    'INC-127':{key:'INC-127',fields:{description:description(['Failure: session loss on replica replacement','Cause: process-local sessions'])}}
  };
}
for (const [storage,component,state] of [['process-local','sessions','Possible repeat'],['shared persistent','sessions','Condition addressed'],['process-local','images','Outside scope'],['unknown','sessions','Incomplete']]) {
 test(state,async()=>{
   const data=fixture(storage,component);
   const result=await review('PAY-482',key=>data[key]);
   assert.equal(result.state,state);
   if(result.test) assert.deepEqual(result.evidence,['INC-127']);
 });
}
test('revoked access suppresses prior findings',async()=>{
 const data=fixture();
 const read=key=>data[key];
 assert.deepEqual((await review('PAY-482',read)).evidence,['INC-127']);
 delete data['INC-127'];
 const result=await review('PAY-482',read);
 assert.equal(result.state,'Incomplete');
 assert.doesNotMatch(JSON.stringify(result),/INC-127/);
});
test('different cause does not trigger a warning',async()=>{
 const data=fixture();
 data['INC-127'].fields.description=description(['Failure: session loss on replica replacement','Cause: expired token']);
 assert.equal((await review('PAY-482',key=>data[key])).state,'No match');
});

for (const [storage,expected] of [['shared persistent','Condition addressed'],['process-local','Possible repeat']]) {
 test('Jira soft break: '+expected,async()=>{
   const data=fixture(storage);
   for (const item of Object.values(data)) {
     const [first,last]=item.fields.description.content;
     item.fields.description.content=[{type:'paragraph',content:[...first.content,{type:'hardBreak'},...last.content]}];
   }
   const result=await review('PAY-482',key=>data[key]);
   assert.equal(result.state,expected);
   assert.deepEqual(result.evidence,['INC-127']);
 });
}
