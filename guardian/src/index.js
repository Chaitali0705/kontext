import api, {route} from '@forge/api';
import Resolver from '@forge/resolver';
import {review} from './review';
import {agentTools,draft} from './agentTools';

// Recheck the revisions used for analysis before returning excerpts or drafts.
async function verifyIssues(issues){
  await Promise.all(issues.map(async issue=>{
    const current=await read(issue.id||issue.key);
    if(!issue.fields.updated || current.key!==issue.key || current.fields.updated!==issue.fields.updated)
      throw Error('Review unavailable');
  }));
}
const runReview=(key,reader)=>review(key,reader,predict,searchPage,verifyIssues);
function present(finding,revision){
  const {test,...rest}=finding;
  const suggestion=draft(finding,revision);
  return {...rest,test:suggestion.suggestedTest,
    verification:!suggestion.suggestedTest && test ? test : undefined};
}

import {chat,list} from '@forge/llm';

async function predict(instructions,data) {
  let stage='model list';
  try {
  const {models}=await list();
  const active=models.filter(m=>m.status?.toLowerCase()==='active');
  const selected=active.find(m=>m.model.startsWith('claude-haiku')) ||
    active.find(m=>m.model.startsWith('claude-sonnet'));
  if (!selected) throw Object.assign(new Error(),{reason:'No active Haiku or Sonnet model.'});
  stage='model request';
  const response=await chat({
    model:selected.model,
    messages:[
      {role:'system',content:[{type:'text',text:instructions}]},
      {role:'user',content:[{type:'text',text:JSON.stringify(data)}]}
    ],
    max_completion_tokens:650
  });
  stage='response';
  const content=response.choices[0].message.content;
  return typeof content==='string'?content:content.filter(c=>c.type==='text').map(c=>c.text).join('');
  } catch(error) {
    const status=Number(error?.status || error?.response?.status);
    if(status===429 || status===503){
      const reason=status===429?'AI request limit reached.':'AI service temporarily unavailable.';
      throw Object.assign(new Error(reason),{guardianReason:reason});
    }
    const reason=error?.reason==='No active Haiku or Sonnet model.'?error.reason:
      'Forge AI failed at '+stage+(status?' (HTTP '+status+')':'')+'.';
    throw Object.assign(new Error(reason),{guardianReason:reason});
  }
}

async function read(id) {
  const response = await api.asUser().requestJira(route`/rest/api/3/issue/${id}?fields=summary,description,issuelinks,project,created,updated`);
  if (!response.ok) throw new Error('Issue unavailable');
  return response.json();
}
async function searchPage(body) {
  const response=await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},
    body:JSON.stringify(body)
  });
  if(!response.ok) throw Error('Search unavailable');
  return response.json();
}
import {kvs} from '@forge/kvs';
import {decisions} from './decisions';
import {safeguards} from './safeguards';

async function json(response){
  if(!response.ok) throw Error('Unavailable');
  return response.json();
}
const pages={
  links:async id=>json(await api.asUser().requestJira(route`/rest/api/3/issue/${id}/remotelink`)),
  search:async key=>{
    if(!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) throw Error('Invalid issue');
    const cql='type = page AND text ~ "' + key + '" ORDER BY lastmodified DESC';
    const data=await json(await api.asUser().requestConfluence(route`/wiki/rest/api/search?cql=${cql}&limit=5`));
    if(!Array.isArray(data.results)) throw Error('Unavailable');
    return data.results;
  },
  page:async id=>json(await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${id}?body-format=atlas_doc_format`))
};
const actions=safeguards(kvs,read,(id,text)=>api.asUser().requestJira(
  route`/rest/api/3/issue/${id}/comment`,{
    method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},
    body:JSON.stringify({
      body:{type:'doc',version:1,content:text.split('\n').map(line=>({type:'paragraph',content:line?[{type:'text',text:line}]:[]}))}
    })
  }));
const resolver = new Resolver();
async function verifiedComparison(issue,origin){
  const result=await decisions(issue,origin,pages,predict);
  await Promise.all([verifyIssues([issue]),...(result.refs||[]).map(async ref=>{
    const page=await pages.page(ref.id);
    if(String(page.id)!==ref.id || page.status!=='current' || page.version?.number!==ref.version)
      throw Error('Decision unavailable');
  })]);
  return result;
}
async function comparison(issue,siteUrl){
  let timer;
  const fail={notice:'Decision review unavailable. Check Confluence access or retry.'};
  try {
    let origin=siteUrl?new URL(siteUrl).origin:null;
    if(!origin){
      try {
        const info=await json(await api.asUser().requestJira(route`/rest/api/3/serverInfo`));
        origin=new URL(info.baseUrl).origin;
      } catch { /* Issue-key search still works without a canonical host. */ }
    }
    return await Promise.race([verifiedComparison(issue,origin),
      new Promise(resolve=>{timer=setTimeout(()=>resolve(fail),15000);})]);
  } catch {return fail;} finally {clearTimeout(timer);}
}
resolver.define('review',async ({context})=>{
  const id=context.extension.issue.id;
  const issue=await read(id);
  const finding=await runReview(id,key=>key===id?issue:read(key));
  let token;
  try {token=await actions.issueReview(context,issue,finding);}
  catch {return {state:'Incomplete',message:'Review unavailable. Check access and retry.',key:issue.key,revision:issue.fields.updated};}
  let rating;
  if(token){
    try {rating=(await actions.feedback(context,{token})).rating;} catch {}
  }
  return {...present(finding,issue.fields.updated),key:issue.key,token,rating,revision:issue.fields.updated};
});
resolver.define('decisions',async ({context})=>{
  const issue=await read(context.extension.issue.id);
  return {...await comparison(issue,context.siteUrl),revision:issue.fields.updated};
});
for(const op of ['preview','commit','feedback']){
  resolver.define(op,async ({context,payload})=>{
    try {return await actions[op](context,payload);}
    catch {return {error:'Could not verify this request. Refresh the review and check permissions.'};}
  });
}
export const handler=resolver.getDefinitions();
export const agent=async (payload,context)=>{
  const key=payload?.issueKey;
  if(!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) return {state:'Incomplete'};
  let issue;
  try {issue=await read(key);} catch {return {state:'Incomplete',message:'Issue unavailable.'};}
  const [result,history]=await Promise.all([
    runReview(key,k=>k===key?issue:read(k)),comparison(issue,context?.siteUrl)
  ]);
  const {proposalQuote,incidentQuote,...finding}=result;
  if((await read(key).catch(()=>null))?.fields?.updated!==issue.fields.updated) return {state:'Incomplete',message:'Review changed or unavailable.'};
  const discoverySources=(finding.evidence||[]).map(key=>({
    key,source:finding.discovered?.includes(key)?'Project history':'Linked issue'
  }));
  return {...present(finding,issue.fields.updated),discoverySources,issueRevision:issue.fields.updated,decisionStatus:history.state||history.notice,
    constraints:history.constraints?.map(c=>({status:c.status,source:c.source})),
    decisionPage:history.base,pageIds:history.refs?.map(r=>r.id),decisionCoverage:history.coverage};
};

const tools=agentTools(read,comparison,runReview);
export const traceDecision=tools.trace;
export const suggestSafeguards=tools.suggest;
