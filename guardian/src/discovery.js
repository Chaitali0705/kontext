const {prose}=require('./natural');

const {query}=require('./checks');
async function discover(issue, requestPage, check) {
  const {project,created}=issue.fields;
  if (!/^\d+$/.test(project?.id || '') || !Number.isFinite(Date.parse(created))) throw Error('Invalid project');
  const jql=check ? 'project = '+project.id+' AND '+query(check)+' ORDER BY created DESC' : 'project = '+project.id+
    ' AND (text ~ "session*" OR text ~ "logout*" OR text ~ "logged out")'+
    ' AND (text ~ "restart*" OR text ~ "replica*" OR text ~ "rollout*" OR text ~ "deploy*") ORDER BY created DESC';
  const pool=new Map();
  let nextPageToken;
  for(let page=0;page<2;page++){
    const data=await requestPage({jql,fields:['summary','description','created','project','updated'],maxResults:20,nextPageToken});
    if(!Array.isArray(data?.issues)) throw Error('Search unavailable');
    for(const candidate of data.issues){
      const {key,fields}=candidate;
      if(!key || key===issue.key || candidate.id===issue.id ||
         fields?.project?.id!==project.id || !(Date.parse(fields.created)<Date.parse(created))) continue;
      const body=prose(fields);
      if(check && (!check.topic.test(body)||!check.mechanism.test(body))) continue;
      if(!/failed|errors?|broken|broke|rollback (?:failed|required)|rolled back|\bduplicat(?:ed|es|e(?! detection))\b|stale|unexpected|401|503|disruption|lost|session loss|signed out|logged out|logout|lost (?:their )?sessions?|incident|outage|postmortem|failure:|invalidated|sign.out/i.test(body)) continue;
      const score=check ? Number(/incident|postmortem|outage|failure:/i.test(body))*2+Number(/caused|because|after/i.test(body)) : Number(/process.local|in.memory|worker memory/i.test(body))*2+
        Number(/restart|replica/i.test(body))+Number(/failure:/i.test(body));
      pool.set(key,{candidate,score});
    }
    nextPageToken=data.nextPageToken;
    if(!nextPageToken) break;
  }
  return [...pool.values()].sort((a,b)=>b.score-a.score).slice(0,3).map(({candidate})=>candidate);
}
module.exports={discover};
