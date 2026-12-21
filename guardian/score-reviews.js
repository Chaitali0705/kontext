// Score manually recorded live observations without sending issue data anywhere.
const fs = require('node:fs');
const expected = ['repeat', 'addressed', 'control'];
const states = ['Possible repeat', 'Condition addressed', 'Outside scope', 'No match', 'Incomplete', 'Unavailable'];
function score(rows) {
  const metrics = { cases: 0, correct: 0, falseWarnings: 0, missedRisks: 0, inconclusive: 0, wrongEvidence: 0 };
  const seen = new Set();
  for (const [key, label, state, evidence] of rows) {
    if (!key || seen.has(key) || !expected.includes(label) || !states.includes(state) ||
        !['yes','no','-'].includes(evidence)) throw Error('Invalid or duplicate observation: ' + key);
    seen.add(key);
    metrics.cases++;
    const warned = state === 'Possible repeat';
    const unknown = state === 'Incomplete' || state === 'Unavailable';
    if (unknown) metrics.inconclusive++;
    if (label === 'repeat' && !warned) metrics.missedRisks++;
    if (label !== 'repeat' && warned) metrics.falseWarnings++;
    const matches = label === 'repeat' ? warned : label === 'addressed'
      ? state === 'Condition addressed' : ['Outside scope','No match'].includes(state);
    const cited = warned || state === 'Condition addressed';
    if (cited && evidence !== 'yes') metrics.wrongEvidence++;
    if (matches && (cited ? evidence === 'yes' : evidence === '-')) metrics.correct++;
  }
  return metrics;
}
module.exports = {score};
if (require.main === module) {
  const observations = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  for (const [name, rows] of Object.entries(observations)) console.log(name, score(rows));
}
