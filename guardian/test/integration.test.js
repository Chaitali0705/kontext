const test=require('node:test');
const assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
const path=require('node:path');
const source=buildSync({entryPoints:[path.resolve(__dirname,'../src/index.js')],bundle:true,write:false,platform:'node',packages:'external'}).outputFiles[0].text;
const doc=(...lines)=>({type:'doc',content:lines.map(text=>({type:'paragraph',content:[{type:'text',text}]}))});
test('panel, feedback, Rovo and confirmation share one issue lifecycle',async()=>{
 const context={cloudId:'demo',accountId:'viewer',extension:{issue:{id:'7'}}};
 const fields={updated:'a',created:'2026-01-01',project:{id:'1'},description:doc('Component: sessions','Session storage: process-local'),issuelinks:[{outwardIssue:{key:'INC-1'}}]};
 const issue={id:'7',key:'APP-7',fields};
 const incident={key:'INC-1',fields:{updated:'b',description:doc('Failure: session loss on replica replacement','Cause: process-local sessions')}};
 const db=new Map(), handlers={}, posts=[];
 const mocks={
  '@forge/api':{asUser:()=>({requestJira:async(url,options)=>{
   if(url.endsWith('/comment')){posts.push(options.body);return {status:201};}
   return {ok:true,json:async()=>url.includes('/search/')?{issues:[]}:url.includes('INC-1')?incident:url.includes('remotelink')?[]:issue};
  },requestConfluence:async()=>({ok:false})}),route:String.raw},
  '@forge/kvs':{kvs:{get:k=>db.get(k),set(k,v,opt){if(opt.keyPolicy&&db.has(k))throw Error();db.set(k,v);}}},
  '@forge/llm':{},'@forge/resolver':class{define(k,v){handlers[k]=v}getDefinitions(){return handlers}}
 };
 const mod={exports:{}};
 new Function('module','exports','require',source)(mod,mod.exports,id=>mocks[id]||require(id));
 const api=mod.exports, call=(name,payload)=>api.handler[name]({context,payload});
 const query={issueKey:issue.key};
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
 await call('feedback',{token,rating:'clear'});
 const approved=await call('preview',{token,text:panel.test});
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
