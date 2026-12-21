const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const path = require('node:path');
const source = buildSync({
  entryPoints: [path.resolve(__dirname, '../src/panel.jsx')],
  write: false, bundle: true, packages: 'external', platform: 'node'
}).outputFiles[0].text;

const review = {
  key: 'DEMO-1', revision: 'v1', state: 'Possible repeat', message: 'Check the risk',
  test: 'Simulate a restart', token: 'example'
};

// Run the bundled panel with simulated hooks and bridge calls, without a Jira write.
async function panel(responses) {
  let root, cursor, effect, initial = true;
  const slots = [], calls = [];
  const react = {
    createElement: (type, props, ...children) => ({ type, ...props, children }),
    useState(value) {
      const i = cursor++;
      if (initial) slots[i] = value;
      return [slots[i], next => { slots[i] = next; }];
    },
    useRef(value) {
      const i = cursor++;
      if (initial) slots[i] = { current: value };
      return slots[i];
    },
    useEffect(fn) { if (initial) effect = fn; }
  };
  const ui = {
    ...Object.fromEntries('Box Heading Inline Stack Text Button Link Lozenge SectionMessage Spinner TextArea Label'.split(' ').map(k => [k,k])),
    __esModule: true, default: { render(node) { root = node; } }, xcss: value => value
  };
  const mocks = { react, '@forge/react': ui, '@forge/bridge': {
    async invoke(name) { calls.push(name); return responses[name]; }
  } };
  new Function('require', source)(id => mocks[id]);
  const render = () => { cursor = 0; return root.type(); };
  render();
  initial = false;
  effect();
  await new Promise(setImmediate);
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes);
    if (!node || typeof node !== 'object') return [];
    if (typeof node.type === 'function') return nodes(node.type(node));
    return [node, ...nodes(node.children)];
  }
  return {
    calls, output: () => JSON.stringify(nodes(render())),
    async click(label) {
      const button = nodes(render()).find(n => n.type === 'Button' && n.children.includes(label));
      assert.ok(button && !button.isDisabled, label);
      await button.onClick();
      await new Promise(setImmediate);
    }
  };
}

test('empty or malformed review stops the spinner and supports retry', async () => {
  for (const value of [undefined, null, {}, { ...review, evidence: 'bad' }]) {
    const data = { review: value };
    const view = await panel(data);
    assert.match(view.output(), /Review unavailable/);
    assert.doesNotMatch(view.output(), /Reviewing Jira history|Preview comment/);
    data.review = review;
    await view.click('Review again');
    assert.match(view.output(), /Preview comment/);
  }
});

test('missing decisions and feedback fail visibly without losing the review', async () => {
  const view = await panel({ review });
  assert.match(view.output(), /Confluence unavailable/);
  await view.click('Useful');
  assert.match(view.output(), /Feedback could not be verified/);
  assert.match(view.output(), /Check the risk/);
});

test('stale, partial and addressed reviews cannot offer posting', async () => {
  for (const patch of [{ coverage: 'partial' }, { state: 'Condition addressed' }, { revision: 'older' }]) {
    const view = await panel({ review: { ...review, ...patch }, decisions: { notice: 'None', revision: 'v1' } });
    assert.doesNotMatch(view.output(), /Preview comment/);
  }
});

test('invalid preview cannot be confirmed and missing commit response never reports success', async () => {
  const data = { review, preview: { saved: true } };
  const view = await panel(data);
  await view.click('Preview comment');
  assert.match(view.output(), /Preview unavailable/);
  assert.doesNotMatch(view.output(), /Confirm and post|Comment added/);
  data.preview = { approval: 'example', body: 'Approved text' };
  await view.click('Preview comment');
  await view.click('Confirm and post');
  assert.match(view.output(), /Delivery uncertain/);
  assert.equal(view.calls.filter(name => name === 'commit').length, 1);
});

test('confirmed comment displays a success message', async () => {
  const view = await panel({ review, preview: { approval: 'example', body: 'Approved text' }, commit: { saved: true } });
  await view.click('Preview comment');
  await view.click('Confirm and post');
  assert.match(view.output(), /"appearance":"success"/);
  assert.match(view.output(), /Comment added/);
});

test('stale decisions suppress the previous verdict, evidence and draft',async()=>{
 const view=await panel({review:{...review,evidence:['DEMO-8']},decisions:{revision:'v2',notice:'updated'}});
 assert.match(view.output(),/Review outdated/);
 assert.doesNotMatch(view.output(),/DEMO-8|Possible repeat|Simulate a restart|Preview comment/);
});
test('a stalled bridge releases the loading state and allows retry',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const data={review:new Promise(()=>{}),decisions:new Promise(()=>{})};
 const view=await panel(data);
 t.mock.timers.tick(25001);
 await new Promise(setImmediate);
 assert.match(view.output(),/Review unavailable/);
 assert.match(view.output(),/Confluence unavailable/);
 data.review=review;
 data.decisions={revision:'v1',notice:'No references'};
 await view.click('Review again');
 assert.match(view.output(),/Preview comment/);
});
