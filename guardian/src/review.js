function fields(doc) {
  const values = new Map();
  function visit(node) {
    if (node?.type === 'paragraph') {
      const text = (node.content || []).map(n =>
        n.type === 'hardBreak' ? '\n' : n.type === 'text' ? n.text : ' '
      ).join('');
      for (const line of text.split(/\r?\n/)) {
        const match = /^([^:]+):\s*(.*)$/.exec(line.trim());
        if (!match) continue;
        const key = match[1].trim().toLowerCase();
        values.set(key, values.has(key) ? null : match[2].trim().toLowerCase());
      }
    } else if (node?.type === 'doc') (node.content || []).forEach(visit);
  }
  visit(doc);
  return values;
}

const incomplete = {state:'Incomplete', message:'Cannot verify this review. Check issue access, links and required fields.'};

const {select,outsideMechanism}=require('./checks');
const {analyze,prose}=require('./natural');
const {discover}=require('./discovery');
async function review(id, read, predict, searchPage, verify) {
  if (!/^(?:[A-Z][A-Z0-9_]*-\d+|\d+)$/.test(String(id))) return incomplete;
  try {
    const issue = await read(id);
    const proposal = fields(issue.fields.description);
    const component = proposal.get('component');
    if (proposal.has('component') && !component) return incomplete;
    const check=component==='sessions'?null:select(component ? prose(issue.fields).replace(/^session storage:.*$/gim,'') : prose(issue.fields));
    if (check===undefined) return {state:'Outside scope',message:'No supported engineering failure pattern identified.'};
    if(check && outsideMechanism(check,prose(issue.fields))) return {
      state:'Outside scope',message:'The described operation falls outside the reviewed failure mechanism. Other risks remain unassessed.'
    };
    let storage = proposal.get('session storage');
    if (proposal.has('session storage') && !['process-local','shared persistent'].includes(storage)) return incomplete;
    const links = issue.fields.issuelinks;
    if (!Array.isArray(links) || links.length > 10) return incomplete;
    const evidence = [], sources = [];
    let structured=true, details={};
    // Preserve Jira order for model indices, with at most three linked reads in flight.
    const keys = [...new Set(links.map(link => (link.inwardIssue || link.outwardIssue)?.key))];
    if (keys.some(key => !key)) return incomplete;
    for (let start = 0; start < keys.length; start += 3) {
      const batch = await Promise.all(keys.slice(start, start + 3).map(key => read(key)));
      if (batch.some(source => !source?.key || !source.fields)) return incomplete;
      sources.push(...batch);
    }
    const linked=new Set(sources.map(s=>s.key));
    let limited=false;
    if(searchPage){
      try {
        const found=await discover(issue,searchPage,check);
        for(const item of found) if(!linked.has(item.key)) sources.push(item);
      } catch { limited=true; }
    }
    if(!sources.length) return limited || !searchPage ?
      {state:'Incomplete',message:'Project search unavailable. Retry or link an incident.'} :
      {state:'No match',message:'No matching incidents found in the recent accessible project results. This does not establish safety.'};
    for(const source of sources){
      const facts = fields(source.fields.description);
      if (!facts.has('cause') || !facts.has('failure')) structured=false;
      if (facts.get('failure') === 'session loss on replica replacement' &&
          facts.get('cause') === 'process-local sessions') evidence.push(source.key);
    }
    if (check || !component || !storage || (!structured && !evidence.length)) {
      const unavailable={state:'Incomplete',message:'Could not verify the proposal against available incidents. Check whether the sources describe the same failure mechanism.'};
      let match;
      try { match=await analyze(issue,sources,predict,storage,check); } catch (err) { return {...unavailable,message:(err?.guardianReason || 'Invalid model response.')+' Retry or inspect the incident manually.'}; }
      if (match?.timeout) return {...unavailable,message:'AI review timed out. Review again or inspect the linked incidents.'};
      if (match?.contradiction) return {...unavailable,message:'The proposed rollout order conflicts with the AI assessment. Verify when old readers stop before dropping the column.'};
      if (match?.formatError) return {...unavailable,message:'Forge AI returned unreadable JSON. Try again.'};
      if (match?.invalid) return {...unavailable,message:'AI excerpts did not match the Jira text. Check the linked evidence.'};
      if (!match) return unavailable;
      if (match.unrelated) return limited?incomplete:{state:'No match',message:'No matching '+check.label.toLowerCase()+' failure in the reviewed evidence. Other risks remain unassessed.'};
      if (match.outside) return {state:'Outside scope',message:'AI found no session continuity proposal. Check the issue manually.'};
      storage=match.kind;
      evidence.splice(0,evidence.length,match.key);
      details={proposalQuote:match.proposalQuote,incidentQuote:match.incidentQuote};
    }
    if (!evidence.length && limited) return incomplete;
    if (!evidence.length) return {state:'No match', message:'No matching structured incident among the reviewed issues. Other risks remain unassessed.'};
    if(verify) await verify([issue,...sources.filter(source=>evidence.includes(source.key))]);
    return {
      ...details,
      category:check?.label || "Session continuity",
      discovered:evidence.filter(key=>!linked.has(key)),
      coverage:limited?'Project search unavailable. Only linked issues were reviewed.':undefined,
      state:check ? (storage==='repeat'?'Possible repeat':'Condition addressed') : storage === 'process-local' ? 'Possible repeat' : 'Condition addressed',
      message:check ? (storage==='repeat'?check.risk:'The proposal describes a safeguard for this historical risk. Verify it before release. '+check.risk) : storage === 'process-local' ? 'Session state could disappear when a replica is replaced.' : 'The proposal moves sessions outside the replica. Restart behavior still needs testing.',
      evidence:[...new Set(evidence)],
      test:check?.test || 'Replace a replica during rollout. Verify that the next request on another replica remains authenticated.'
    };
  } catch { return incomplete; }
}
module.exports = {review};
