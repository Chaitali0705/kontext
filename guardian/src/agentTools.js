const unavailable={state:'Unavailable',message:'Unable to verify the requested decision for this issue.'};
function trace(history,pageId,revision){
  if(typeof pageId!=='string'||!/^\d{1,20}$/.test(pageId)||history?.base!==pageId||!revision) return unavailable;
  const ids=new Set([pageId]);
  for(const row of history.constraints||[]){
    if(row.source && row.source!=='jira') ids.add(row.source);
  }
  const citations=[];
  for(const id of ids){
    const page=history.refs?.find(p=>p.id===id);
    if(!page?.version||!Number.isFinite(Date.parse(page.date))) return unavailable;
    citations.push({id,version:page.version,versionDate:page.date});
  }
  return {state:history.state,issueRevision:revision,decision:history.decision,originalPage:pageId,
    alternatives:history.alternatives||[],constraints:history.constraints,citations,coverage:history.coverage};
}
function draft(finding,revision){
  if(!revision||finding?.state!=='Possible repeat'||finding.coverage||!finding.evidence?.length||!finding.test)
    return {state:'No draft',reason:finding?.coverage||finding?.message||'No verified active risk.'};
  return {state:'Draft only',issueRevision:revision,evidence:finding.evidence,
    suggestedTest:finding.test,message:'Unverified test. Edit and confirm separately in the Jira panel.'};
}
function agentTools(read,compare,review){
  async function run(payload,context,decision){
    const key=payload?.issueKey;
    if(typeof key!=='string'||!/^[A-Z][A-Z0-9_]{0,63}-\d{1,18}$/.test(key)) return unavailable;
    if(decision && (typeof payload.pageId!=='string'||!/^\d{1,20}$/.test(payload.pageId))) return unavailable;
    try{
      const issue=await read(key);
      const revision=issue.fields.updated;
      const result=decision?trace(await compare(issue,context?.siteUrl),payload.pageId,revision):
        draft(await review(key,k=>k===key?issue:read(k)),revision);
      if((await read(key)).fields.updated!==revision) return {state:'Incomplete',message:'Issue changed. Review again.'};
      return result;
    }catch{return {state:'Incomplete',message:'Review unavailable. Check access or retry.'};}
  }
  return {trace:(p,c)=>run(p,c,true),suggest:(p,c)=>run(p,c,false)};
}
module.exports={agentTools,trace,draft};
