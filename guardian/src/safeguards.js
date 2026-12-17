const {createHash,randomUUID}=require('node:crypto');
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const minutes=5;
const ttl={unit:'MINUTES',value:minutes};
const unavailable={error:'Review expired or access changed. Review the issue again.'};
function binding(ctx){
  const id=ctx.extension?.issue?.id;
  if(!ctx.accountId || !ctx.cloudId || !id) throw Error('Missing actor');
  return hash([ctx.cloudId,ctx.accountId,String(id)]);
}
function validText(text){
  return typeof text==='string' && text.trim().length>=8 && text.length<=800 &&
    !/[\u0000-\u0009\u000b-\u001f\u007f]/.test(text);
}
function safeguards(db,read,post){
  async function issueReview(ctx,issue,finding){
    if(!finding.test||!finding.evidence?.length||finding.coverage) return null;
    const actors=binding(ctx);
    const evidence=await Promise.all(finding.evidence.map(async key=>{
      const source=await read(key);
      if(!source?.fields?.updated) throw Error('Evidence unavailable');
      return [key,source.fields.updated];
    }));
    if(!issue.fields.updated) throw Error('Issue unavailable');
    const token=randomUUID();
    await db.set('review:'+token,{actors,evidence,verificationOnly:finding.state==="Condition addressed",fingerprint:hash([finding.state,finding.category,finding.test]),updated:issue.fields.updated,expires:Date.now()+minutes*60000},{ttl});
    return token;
  }
  async function check(ctx,token){
    if(!/^(review|approval):[0-9a-f-]{36}$/.test(token)) return null;
    const rec=await db.get(token);
    if(!rec||rec.actors!==binding(ctx)||rec.expires<=Date.now()) return null;
    const issue=await read(ctx.extension.issue.id);
    if(issue.fields.updated!==rec.updated) return null;
    for(const [key,updated] of rec.evidence){
      if((await read(key)).fields.updated!==updated) return null;
    }
    return rec;
  }
  async function preview(ctx,{token,text}){
    if(!validText(text)) return {error:'Enter 8 to 800 characters.'};
    const rec=await check(ctx,'review:'+token);
    if(!rec||rec.verificationOnly) return unavailable;
    const body='Guardian acceptance test\n'+text.trim();
    const approval=randomUUID();
    await db.set('approval:'+approval,{...rec,digest:hash(body)},{ttl});
    return {approval,body};
  }
  async function commit(ctx,{approval,body}){
    const rec=await check(ctx,'approval:'+approval);
    if(!rec||hash(body)!==rec.digest) return unavailable;
    const issueId=ctx.extension.issue.id;
    const operation=hash([ctx.cloudId,String(issueId),rec.digest]);
    try {
      await db.set('effect:'+operation,{claimed:true},{keyPolicy:'FAIL_IF_EXISTS',ttl:{unit:'DAYS',value:1}});
    } catch {
      return {error:'Could not reserve this action. Check Jira for an existing comment before retrying.'};
    }
    try {
      const result=await post(issueId,body,operation);
      if(result.status===201) return {saved:true};
      if([400,401,403,404,429].includes(result.status)){
        await db.delete('effect:'+operation);
        return {error:'Jira declined the comment (HTTP '+result.status+'). Check permissions and refresh.'};
      }
    } catch {}
    return {error:'Delivery uncertain. Check the Jira comments before retrying. Automatic retries are disabled.'};
  }
  async function feedback(ctx,{token,rating}){
    const rec=await check(ctx,'review:'+token);
    if(!rec || !rec.fingerprint) return unavailable;
    const key='rating:'+hash([rec.actors,rec.updated,rec.evidence,rec.fingerprint]);
    const choices=['useful','incorrect','dismissed','clear'];
    if(rating===undefined){
      const saved=await db.get(key);
      return {rating:choices.includes(saved)?saved:'clear'};
    }
    if(!choices.includes(rating)) return {error:'Invalid rating.'};
    await db.set(key,rating,{ttl:{unit:'HOURS',value:168}});
    return {rating};
  }
  return {issueReview,preview,commit,feedback};
}
module.exports={safeguards};
