// Static search vocabulary only. Never interpolate Jira text into JQL.
const checks = {
  migration: {
    label:'Database migrations', topic:/\b(schema|migration[s]?|columns?|alter table|ddl)\b/i,
    terms:['column*','schema','migration*'], clues:['drop*','renam*','missing','removed'],
    mechanism:/\b(drop\w*|remov\w*|renam\w*|missing|undefined|unknown column)\b/i,
    risk:'Removing or renaming a database column while older application versions still read it can break requests.',
    test:'Run old and new application versions against the migrated schema. Verify both reads and rollback before retiring the column.'
  },
  api: {
    label:'API retries', topic:/\b(api|requests?|endpoint[s]?|webhooks?|post|idempoten\w*)\b/i,
    terms:['request*','api','webhook*','idempoten*','payment*'],clues:['retr*','duplicate*','timeout*'],
    mechanism:/\b(retr\w*|replay\w*|duplicat\w*|idempoten\w*)\b/i,
    risk:'Retrying a write after an uncertain response without deduplication can apply the operation twice.',
    test:'Drop the response after a committed write and retry with the same operation ID. Verify exactly one side effect.'
  },
  cache: {
    label:'Cache freshness',topic:/\b(cach\w*|ttl|redis)\b/i,
    terms:['cach*','ttl','redis'],clues:['stale','invalidat*','outdated','expir*'],
    mechanism:/\b(stale|invalidat\w*|ttl|expir\w*|outdated|evict\w*)\b/i,
    risk:'Cached data can remain stale after an update if invalidation is delayed or missing.',
    test:'Warm the cache, change the source record, then read from a second node. Check freshness against the agreed time limit.'
  },
  auth: {
    label:'Authentication',topic:/\b(jwt|oauth|tokens?|authentication|signing keys?)\b/i,
    terms:['token*','jwt','authentication','oauth','signing'],clues:['rotat*','revok*','401','key*'],
    mechanism:/\b(rotat\w*|revok\w*|signing keys?|401|retir\w*)\b/i,
    risk:'Retiring a signing key before valid tokens expire can cause unexpected authentication failures.',
    test:'Rotate a test signing key. Verify still-valid tokens across the overlap and rejection of expired or revoked tokens.'
  },
  deploy: {
    label:'Deployment readiness',topic:/\b(deploy\w*|rollout[s]?|readiness|pods?|replicas?)\b/i,
    terms:['deploy*','rollout*','pod*','replica*'],clues:['readiness','traffic','503','ready'],
    mechanism:/\b(readiness|traffic|ready|503|warmup|health checks?)\b/i,
    risk:'Routing traffic to a new instance before it is ready can cause request failures during rollout.',
    test:'Delay startup during a rolling deploy. Verify no traffic reaches unready instances and healthy capacity remains available.'
  }
};
function select(text) {
  const matches=Object.values(checks).filter(c=>c.topic.test(text)&&c.mechanism.test(text));
  if(matches.length) return matches[0];
  if(/\bsessions?\b/i.test(text)) return null;
  return Object.values(checks).find(c=>c.topic.test(text));
}
function query(check) {
  const clause=words=>'('+words.map(w=>'text ~ "'+w+'"').join(' OR ')+')';
  return clause(check.terms)+' AND '+clause(check.clues);
}
module.exports={select,query};

function outsideMechanism(check,text){
  if(check===checks.api) return /\bread[- ]only\s+GET\b/i.test(text) &&
    !/\b(post|put|patch|delete|writes?|mutat\w*|side.effects?|create\w*|update\w*|also|except)\b/i.test(text);
  if(check===checks.migration) return /\badd(?:ing)?\b[^.\n]{0,55}\bnullable\b/i.test(text) &&
    !check.mechanism.test(text) && !/\b(change|alter|replace|truncate|delete|modify|convert)\w*\b/i.test(text);
  if(check===checks.cache) return /\bimmutable\b/i.test(text) &&
    /\b(content hash|content.addressed|fingerprinted|versioned)\b/i.test(text) &&
    !/\b(not|mutable|stale|price\w*|change\w*|update\w*|reuse\w*)\b/i.test(text);
  return false;
}
module.exports.outsideMechanism=outsideMechanism;
