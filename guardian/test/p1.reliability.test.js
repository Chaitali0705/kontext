const { test } = require('node:test');
const assert = require('node:assert/strict');
const { decisions } = require('../src/decisions');
const { safeguards } = require('../src/safeguards');

const ORIGIN = 'https://demo.atlassian.net';

function adf(text) {
  return {
    type: 'doc',
    version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
  };
}

function makeIssue(text = 'Move session storage into application memory.') {
  return {
    id: '482',
    key: 'PAY-482',
    fields: { summary: 'Session storage proposal', description: adf(text), updated: '2026-12-18T10:00:00Z' }
  };
}

function makePage(id, title, version, createdAt, text) {
  return {
    id,
    title,
    status: 'current',
    version: { number: version, createdAt },
    body: { atlas_doc_format: { value: JSON.stringify(adf(text)) } }
  };
}

function makeConfluenceApi(pagesById) {
  const ids = Object.keys(pagesById);
  return {
    links: async () =>
      ids.map((id) => ({ object: { url: `${ORIGIN}/wiki/spaces/ENG/pages/${id}` } })),
    search: async () => [],
    page: async (id) => {
      if (!pagesById[id]) throw new Error('404 Not Found');
      return pagesById[id];
    }
  };
}

function makeDb() {
  const map = new Map();
  return {
    async get(k) {
      return map.get(k);
    },
    async set(k, v, opts) {
      if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && map.has(k)) throw new Error('KEY_EXISTS');
      map.set(k, v);
    },
    async delete(k) {
      map.delete(k);
    }
  };
}

test('P1: AI timeout, 429 rate limit, and malformed answer fail safely without claiming safe', async () => {
  const api = makeConfluenceApi({
    '101': makePage(
      '101',
      'ADR-014 Session Storage',
      1,
      '2025-02-01T00:00:00Z',
      'We chose Redis for shared sessions. Process-local memory fails on rolling restarts.'
    )
  });

  for (const err of [new Error('ETIMEDOUT'), new Error('429 Too Many Requests')]) {
    const res = await decisions(makeIssue(), ORIGIN, api, async () => {
      throw err;
    });
    assert.equal(res.state, undefined);
    assert.match(res.notice, /AI comparison unavailable/i);
    assert.equal(res.refs.length, 1);
  }

  const malformed = await decisions(makeIssue(), ORIGIN, api, async () => '{bad json');
  assert.equal(malformed.state, undefined);
  assert.match(malformed.notice, /could not be verified/i);
});

test('P1: conflicting current Confluence pages surface Conflicting evidence', async () => {
  const api = makeConfluenceApi({
    '101': makePage(
      '101',
      'ADR-014 Session Storage',
      1,
      '2025-02-01T00:00:00Z',
      'We chose Redis for shared sessions. Process-local memory fails on rolling restarts.'
    ),
    '102': makePage(
      '102',
      'Session Failover Audit',
      2,
      '2026-11-10T00:00:00Z',
      'Teams disagree on whether sticky sessions prevent logout during replica replacement.'
    )
  });

  const predict = async () =>
    JSON.stringify({
      decision: 's0',
      alternatives: [],
      constraints: [{ reason: 's1', status: 'disputed', evidence: 's2' }],
      omittedConstraints: false
    });

  const res = await decisions(makeIssue(), ORIGIN, api, predict);
  assert.equal(res.state, 'Conflicting evidence');
  assert.equal(res.constraints[0].status, 'conflict');
  assert.equal(res.constraints[0].source, '102');
});

test('P1: newer Confluence page with completed mitigation returns Consider revisiting and cites version', async () => {
  const api = makeConfluenceApi({
    '101': makePage(
      '101',
      'ADR-014 Session Storage',
      1,
      '2025-02-01T00:00:00Z',
      'We chose Redis for shared sessions. Process-local memory fails on rolling restarts.'
    ),
    '103': makePage(
      '103',
      'Shared Store Failover Sign-Off',
      3,
      '2026-12-01T00:00:00Z',
      'Shared persistent session store with local read cache passed rolling restart failover testing.'
    )
  });

  const predict = async () =>
    JSON.stringify({
      decision: 's0',
      alternatives: [],
      constraints: [{ reason: 's1', status: 'resolved', evidence: 's2' }],
      omittedConstraints: false
    });

  const res = await decisions(makeIssue(), ORIGIN, api, predict);
  assert.equal(res.state, 'Consider revisiting');
  assert.equal(res.constraints[0].status, 'changed');
  assert.equal(res.constraints[0].source, '103');
  assert.match(res.constraints[0].proof, /passed rolling restart failover testing/i);
  const cited = res.refs.find((r) => r.id === '103');
  assert.equal(cited.version, 3);
});

test('P1: unavailable storage blocks commit before posting', async () => {
  const db = makeDb();
  const ctx = { cloudId: 'site', accountId: 'me', extension: { issue: { id: '482' } } };
  const issue = makeIssue();
  const inc = { fields: { updated: '2026-12-10T00:00:00Z' } };
  let postCalls = 0;

  const actions = safeguards(
    db,
    async (id) => (id === '482' ? issue : inc),
    async () => {
      postCalls++;
      return { status: 201 };
    }
  );

  const token = await actions.issueReview(ctx, issue, {
    state: 'Possible repeat',
    category: 'Session continuity',
    evidence: ['INC-127'],
    test: 'Verify signed-in user stays authenticated across replica replacement.'
  });
  const preview = await actions.preview(ctx, {
    token,
    text: 'Verify signed-in user stays authenticated across replica replacement.'
  });

  // Simulate storage outage when reserving the write effect
  db.set = async () => {
    throw new Error('STORAGE_UNAVAILABLE');
  };

  const result = await actions.commit(ctx, preview);
  assert.match(result.error, /Could not reserve/i);
  assert.equal(postCalls, 0);
});

test('P1: interrupted write returns uncertain error and prevents automatic duplicate retry', async () => {
  const db = makeDb();
  const ctx = { cloudId: 'site', accountId: 'me', extension: { issue: { id: '482' } } };
  const issue = makeIssue();
  const inc = { fields: { updated: '2026-12-10T00:00:00Z' } };
  let postCalls = 0;

  const actions = safeguards(
    db,
    async (id) => (id === '482' ? issue : inc),
    async () => {
      postCalls++;
      throw new Error('ECONNRESET');
    }
  );

  const token = await actions.issueReview(ctx, issue, {
    state: 'Possible repeat',
    category: 'Session continuity',
    evidence: ['INC-127'],
    test: 'Verify signed-in user stays authenticated across replica replacement.'
  });
  const preview = await actions.preview(ctx, {
    token,
    text: 'Verify signed-in user stays authenticated across replica replacement.'
  });

  const first = await actions.commit(ctx, preview);
  assert.match(first.error, /Delivery uncertain/i);
  assert.equal(postCalls, 1);

  // Second attempt with the same approval must be blocked by effect reservation
  const second = await actions.commit(ctx, preview);
  assert.match(second.error, /Could not reserve/i);
  assert.equal(postCalls, 1);
});