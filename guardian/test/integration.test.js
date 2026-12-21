const test=require('node:test');
const assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
const path=require('node:path');
const source=buildSync({entryPoints:[path.resolve(__dirname,'../src/index.js')],bundle:true,write:false,platform:'node',packages:'external'}).outputFiles[0].text;
const doc=(...lines)=>({type:'doc',content:lines.map(text=>({type:'paragraph',content:[{type:'text',text}]}))});
function fixture({denyAfter=Infinity,pageMode="revoked",model=false,modelStatus}={}){
 const context={cloudId:'demo',accountId:'viewer',extension:{issue:{id:'7'}}};
 const fields={updated:'a',created:'2026-01-01',project:{id:'1'},description:doc('Component: sessions','Session storage: process-local'),issuelinks:[{outwardIssue:{key:'INC-1'}}]};
 const issue={id:'7',key:'APP-7',fields};
 const incident={key:'INC-1',fields:{updated:'b',description:doc('Failure: session loss on replica replacement','Cause: process-local sessions')}};
 const db=new Map(), handlers={}, posts=[];
 let incidentReads=0, pageReads=0;
 const access={incident:true,comment:true};
 const mocks={
  '@forge/api':{asUser:()=>({requestJira:async(url,options)=>{
   if(url.includes('INC-1') && (++incidentReads>denyAfter || !access.incident)) return {ok:false,status:403};
   if(!access.comment && url.endsWith('/comment')) return {status:403};
   if(url.endsWith('/comment')){posts.push(options.body);return {status:201};}
   return {ok:true,json:async()=>url.includes('/search/')?{issues:[]}:url.includes('INC-1')?incident:url.includes('remotelink')?[]:issue};
  },requestConfluence:async url=>{
    if(url.includes('/search')) return {ok:true,json:async()=>({results:[{content:{type:'page',id:'45'}}]})};
    pageReads++;
    if(pageMode==='denied'||(pageReads>1 && pageMode==='revoked')) return {ok:false,status:403};
    return {ok:true,json:async()=>({id:'45',title:'Private decision',status:'current',version:{number:pageMode==='changed'?pageReads:1,createdAt:'2026-01-01T00:00:00Z'},body:{atlas_doc_format:{value:JSON.stringify(doc('Keep Redis as the shared store.','Our platform cannot persist sessions.'))}}})};
  }}),route:String.raw},
  '@forge/kvs':{kvs:{get:k=>db.get(k),delete:k=>db.delete(k),set(k,v,opt){if(opt.keyPolicy&&db.has(k))throw Error();db.set(k,v);}}},
  '@forge/llm':model?{
   list:async()=>({models:[{model:'claude-haiku-test',status:'active'}]}),
   chat:async()=>{ if(modelStatus) throw Object.assign(new Error('internal diagnostic'),{status:modelStatus}); return {choices:[{message:{content:JSON.stringify({
    decision:'s0',constraints:[{reason:'s1',status:'unknown'}],alternatives:[],omittedConstraints:false
   })}}]}}
  }:{},'@forge/resolver':class{define(k,v){handlers[k]=v}getDefinitions(){return handlers}}
 };
 const mod={exports:{}};
 new Function('module','exports','require',source)(mod,mod.exports,id=>mocks[id]||require(id));
 const api=mod.exports, call=(name,payload)=>api.handler[name]({context,payload});
 const query={issueKey:issue.key};
 return {api,call,context,query,fields,access,posts,get pageReads(){return pageReads}};
}
test('revoked Confluence access hides page metadata even on AI fallback',async()=>{
 const app=fixture();
 const hidden=await app.call('decisions');
 assert.equal(app.pageReads,2);
 assert.ok(hidden.notice);
 assert.equal(hidden.refs,undefined);
});
for(const name of ['review','agent','suggestSafeguards']){
 test(name+' hides evidence when incident access is revoked during review',async()=>{
   const {call,api,query,context}=fixture({denyAfter:1});
   const denied=await (name==='review'?call(name):api[name](query,context));
   assert.equal(denied.state==='Incomplete'||denied.state==='No draft',true);
   assert.doesNotMatch(JSON.stringify(denied),/INC-1|Replace a replica/);
   assert.ok(!denied.token);
 });
}
test('panel, feedback, Rovo and confirmation share one issue lifecycle',async()=>{
 const {api,call,context,query,fields,access,posts}=fixture();
 const panel=await call('review');
 assert.equal(panel.state,'Possible repeat');
 const agent=await api.agent(query,context);
 assert.equal(agent.test,panel.test);
 assert.deepEqual(agent.discoverySources,[{key:'INC-1',source:'Linked issue'}]);
 assert.equal((await api.suggestSafeguards(query,context)).suggestedTest,panel.test);
 const token=panel.token;
 await call('feedback',{token,rating:'dismissed'});
 assert.equal((await call('review')).rating,'dismissed');
 assert.equal((await api.agent(query,context)).state,panel.state);
 const other={...context,accountId:'second-viewer'};
 assert.equal((await api.handler.review({context:other})).rating,'clear');
 assert.ok((await api.handler.feedback({context:other,payload:{token,rating:'clear'}})).error);
 assert.equal((await call('review')).rating,'dismissed');
 await call('feedback',{token,rating:'clear'});
 const approved=await call('preview',{token,text:panel.test});
 assert.ok(approved.approval);
 access.incident=false;
 assert.ok((await call('commit',approved)).error);
 access.incident=true;
 access.comment=false;
 assert.match((await call('commit',approved)).error,/403/);
 access.comment=true;
 assert.equal(posts.length,0);
 assert.ok((await call('commit',approved)).saved);
 assert.ok((await call('commit',approved)).error);
 assert.equal(posts.length,1);
 fields.updated='c';
 fields.description=doc('Component: sessions','Session storage: shared persistent');
 const revised=await call('review');
 assert.equal(revised.state,'Condition addressed');
 assert.ok(revised.verification);
 assert.equal(revised.test,undefined);
 assert.equal((await api.suggestSafeguards(query,context)).state,'No draft');
 assert.ok((await call('preview',{token:revised.token,text:panel.test})).error);
});

test('panel and read-only Rovo actions agree on the authorized Confluence citation',async()=>{
 const {api,call,context,query,posts}=fixture({pageMode:'readable',model:true});
 context.siteUrl='https://example.test';
 const panel=await call('decisions');
 const result=await api.agent(query,context);
 assert.equal(panel.base,'45');
 assert.equal(result.decisionPage,panel.base);
 assert.equal(result.decisionStatus,panel.state);
 const detail=await api.traceDecision({...query,pageId:result.decisionPage},context);
 assert.equal(detail.decision,'Keep Redis as the shared store.');
 assert.equal(detail.constraints[0].reason,'Our platform cannot persist sessions.');
 assert.deepEqual(detail.citations,[{id:'45',version:1,versionDate:'2026-01-01T00:00:00Z'}]);
 assert.equal((await api.traceDecision({...query,pageId:'46'},context)).state,'Unavailable');
 assert.equal(posts.length,0);
});
for(const pageMode of ['denied','revoked','changed']){
 test('panel and Rovo withhold '+pageMode+' Confluence evidence',async()=>{
  for(const target of ['panel','agent','trace']){
   const {api,call,context,query,posts}=fixture({pageMode,model:true});
   context.siteUrl='https://example.test';
   const result=target==='panel'?await call('decisions'):target==='agent'?await api.agent(query,context):
    await api.traceDecision({...query,pageId:'45'},context);
   if(target==='trace')assert.equal(result.state,'Unavailable');
   assert.doesNotMatch(JSON.stringify(result),/Private decision|Keep Redis|cannot persist sessions|"45"/);
   assert.equal(posts.length,0);
  }
 });
}

for(const [modelStatus,message] of [[429,/limit reached/],[503,/temporarily unavailable/]]){
 test('Forge '+modelStatus+' yields a retryable finding without leaking diagnostics',async()=>{
  const {fields,call,posts}=fixture({model:true,modelStatus});
  fields.description=doc('Store login sessions in process memory during restart.');
  const result=await call('review');
  assert.equal(result.state,'Incomplete');
  assert.match(result.message,message);
  assert.doesNotMatch(result.message,/internal diagnostic/);
  assert.ok(!result.token);
  assert.equal(posts.length,0);
 });
}
