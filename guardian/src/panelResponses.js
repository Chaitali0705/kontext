/** @param {unknown} value @returns {value is Record<string, unknown>} */
function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const text = value => typeof value === 'string' && value.trim().length > 0;
const optionalStrings = (data, fields) =>
  fields.every(key => data[key] == null || typeof data[key] === 'string');
const states = ['Possible repeat', 'Condition addressed', 'No match', 'Outside scope', 'Incomplete'];

/** @param {unknown} value */
function readReview(value) {
  if (!record(value) || typeof value.state !== 'string' || !states.includes(value.state) ||
      !text(value.message) || !optionalStrings(value, [
        'key', 'revision', 'token', 'test', 'verification', 'category', 'rating',
        'coverage', 'proposalQuote', 'incidentQuote'
      ]) || (value.token && (!text(value.key) || !text(value.revision))) ||
      ![value.evidence, value.discovered].every(list =>
        list == null || (Array.isArray(list) && list.every(text)))) {
    throw new Error('Invalid review');
  }
  return { ...value, test: typeof value.test === 'string' ? value.test : '' };
}

/** @param {unknown} value */
function readHistory(value) {
  if (!record(value) || (!text(value.notice) && !text(value.state)) ||
      !optionalStrings(value, ['notice', 'state', 'revision', 'decision', 'base', 'coverage']) ||
      ![value.refs, value.constraints, value.alternatives].every(list => list == null || Array.isArray(list)) ||
      (Array.isArray(value.refs) && !value.refs.every(page => record(page) &&
        text(page.id) && text(page.title) && Number.isInteger(page.version) &&
        optionalStrings(page, ['date']))) ||
      (Array.isArray(value.constraints) && !value.constraints.every(row => record(row) &&
        text(row.reason) && text(row.status) && optionalStrings(row, ['source', 'proof']))) ||
      (Array.isArray(value.alternatives) && !value.alternatives.every(text))) {
    throw new Error('Invalid decision history');
  }
  return value;
}

/** @param {unknown} value @param {boolean} committing */
function readAction(value, committing) {
  if (!record(value)) throw new Error('Missing action response');
  if (text(value.error)) return { error: value.error };
  if (committing && value.saved === true) return { saved: true };
  if (!committing && text(value.approval) && text(value.body)) {
    return { approval: value.approval, body: value.body };
  }
  throw new Error('Invalid action response');
}

module.exports = { readReview, readHistory, readAction };
