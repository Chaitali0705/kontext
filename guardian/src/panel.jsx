import React, { useState, useEffect, useRef } from 'react';
import ForgeReconciler, {
  Box,
  Heading,
  Inline,
  Stack,
  Text,
  Button,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  TextArea,
  Label,
  xcss
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { readReview, readHistory, readAction } from './panelResponses';

const card = xcss({
  backgroundColor: 'color.background.neutral',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'border.radius',
  padding: 'space.150'
});

const tone = {
  'Possible repeat': 'removed',
  'Condition addressed': 'success',
  Incomplete: 'moved',
  changed: 'success',
  present: 'removed',
  conflict: 'moved',
  unknown: 'default'
};

function Page({ id, refs }) {
  if (id === 'jira') return <Text>Current Jira proposal</Text>;
  const page = refs?.find((p) => p.id === id);
  if (!page) return null;
  return (
    <Link href={'/wiki/pages/viewpage.action?pageId=' + page.id}>
      {page.title} {'\u00b7'} v{page.version} {'\u00b7'} {page.date?.slice(0, 10)}
    </Link>
  );
}

function History({ data }) {
  return (
    <Box xcss={card}>
      <Stack space="space.100">
        <Heading size="small">Earlier decisions</Heading>
        {!data && <Text>Checking Confluence{'\u2026'}</Text>}
        {data?.notice && <Text>{data.notice}</Text>}
        {data?.state && (
          <Lozenge appearance={data.state === 'Consider revisiting' ? 'inprogress' : 'moved'}>
            {data.state}
          </Lozenge>
        )}
        {data?.decision && <Text>{'\u201c'}{data.decision}{'\u201d'}</Text>}
        {data?.base && <Page id={data.base} refs={data.refs} />}
        {data?.alternatives?.length > 0 && (
          <Heading size="small">Alternatives in the original decision</Heading>
        )}
        {data?.alternatives?.map((a) => (
          <Text key={a}>{a}</Text>
        ))}
        {data?.constraints?.map((c) => (
          <Stack key={c.reason} space="space.050">
            <Lozenge appearance={tone[c.status]}>{c.status}</Lozenge>
            <Text>{c.reason}</Text>
            {c.proof && <Text>{'\u201c'}{c.proof}{'\u201d'}</Text>}
            {c.source && <Page id={c.source} refs={data.refs} />}
          </Stack>
        ))}
        {data?.state && (
          <Text>
            AI assessment of the cited documents. Verify dates and constraints before revising a
            decision.
          </Text>
        )}
        {!data?.base && data?.refs?.map((p) => <Page key={p.id} id={p.id} refs={data.refs} />)}
        {data?.coverage && data.coverage !== data.notice && <Text>{data.coverage}</Text>}
      </Stack>
    </Box>
  );
}

function Panel() {
  const [r, set] = useState(null);
  const [history, setHistory] = useState(null);
  const [draft, edit] = useState('');
  const [preview, confirm] = useState(null);
  const [busy, lock] = useState(false);
  const [note, notify] = useState(null);
  const [ratingError, warn] = useState('');

  async function rate(rating) {
    if (busy) return;
    lock(true);
    warn('');
    try {
      const result = await invoke('feedback', { token: r.token, rating });
      if (!result || typeof result !== 'object' || !('rating' in result) || result.rating !== rating) throw Error();
      set({ ...r, rating });
    } catch {
      warn('Feedback could not be verified. Review again.');
    } finally {
      lock(false);
    }
  }

  const current = useRef(0);
  function run() {
    const id = ++current.current;
    warn('');
    set(null);
    setHistory(null);
    confirm(null);
    notify(null);
    invoke('decisions')
      .then(readHistory)
      .catch(() => ({ notice: 'Confluence unavailable.' }))
      .then((value) => {
        if (id === current.current) setHistory(value);
      });
    invoke('review')
      .then(readReview)
      .catch(() => ({
        state: 'Incomplete',
        message: 'Review unavailable. Check access and retry.',
        test: ''
      }))
      .then((value) => {
        if (id === current.current) {
          set(value);
          edit(value.test || '');
        }
      });
  }

  useEffect(() => {
    run();
    return () => {
      current.current++;
    };
  }, []);

  async function submit() {
    if (busy) return;
    lock(true);
    notify(null);
    try {
      const response = await invoke(
        preview ? 'commit' : 'preview',
        preview || { token: r.token, text: draft }
      );
      const res = readAction(response, Boolean(preview));
      if ('error' in res || 'saved' in res) {
        notify(res);
        confirm(null);
      } else {
        confirm(res);
      }
    } catch {
      notify({ error: preview
        ? 'Delivery uncertain. Check Jira comments before retrying.'
        : 'Preview unavailable. Review again before posting.' });
      confirm(null);
    } finally {
      lock(false);
    }
  }

  if (!r) {
    return (
      <Inline space="space.100">
        <Spinner size="small" />
        <Text>Reviewing Jira history{'\u2026'}</Text>
      </Inline>
    );
  }

  const stale = history?.revision && history.revision !== r.revision;
  const hidden = r.rating === 'dismissed' && !stale && !r.coverage;
  const canPost = Boolean(r.token) && !stale && !r.coverage && r.state === 'Possible repeat';

  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Lozenge appearance={tone[r.state] || 'default'}>{r.state}</Lozenge>
        <Text>{r.category || 'Engineering review'}</Text>
        <Button isDisabled={busy} onClick={run}>
          Review again
        </Button>
      </Inline>

      {r.token && !stale && !preview && (
        <Stack space="space.050">
          <Text>
            {hidden
              ? 'Finding dismissed for you'
              : r.rating === 'incorrect'
                ? 'Marked incorrect'
                : r.rating === 'useful'
                  ? 'Marked useful'
                  : 'Was this finding useful?'}{' '}
            - Private for up to 7 days
          </Text>
          <Inline space="space.100" shouldWrap>
            {!hidden &&
              ['useful', 'incorrect', 'dismissed'].map((value, i) => (
                <Button
                  key={value}
                  isDisabled={busy || r.rating === value}
                  onClick={() => rate(value)}
                >
                  {['Useful', 'Incorrect', 'Dismiss'][i]}
                </Button>
              ))}
            {r.rating && r.rating !== 'clear' && (
              <Button isDisabled={busy} onClick={() => rate('clear')}>
                {hidden ? 'Restore finding' : 'Clear rating'}
              </Button>
            )}
          </Inline>
          {ratingError && <Text>{ratingError}</Text>}
        </Stack>
      )}

      {!hidden && <Text>{r.message}</Text>}
      {r.coverage && (
        <SectionMessage appearance="warning">
          <Text>{r.coverage}</Text>
        </SectionMessage>
      )}

      {!hidden && r.evidence?.length > 0 && (
        <Box xcss={card}>
          <Stack space="space.100">
            <Heading size="small">Jira evidence</Heading>
            {r.proposalQuote && (
              <Text>
                Proposal {'\u00b7'} {'\u201c'}{r.proposalQuote}{'\u201d'}
              </Text>
            )}
            {r.incidentQuote && (
              <Text>
                Incident {'\u00b7'} {'\u201c'}{r.incidentQuote}{'\u201d'}
              </Text>
            )}
            {r.evidence.map((key) => (
              <Link key={key} href={'/browse/' + key}>
                {key}
                {r.discovered?.includes(key)
                  ? ' \u00b7 Found in project history'
                  : ' \u00b7 Linked issue'}
              </Link>
            ))}
          </Stack>
        </Box>
      )}

      {stale ? <Text>Issue changed. Review again before continuing.</Text> : <History data={history} />}

      {!hidden && r.verification && <Text>Verification reminder: {r.verification}</Text>}

      {!hidden && r.test && (
        <Box xcss={card}>
          <Stack space="space.100">
            <Heading size="small">Suggested safeguard</Heading>
            {!r.token && (
              <Text>Posting unavailable. Refresh the review or copy the test manually.</Text>
            )}
            {note?.saved ? (
              <SectionMessage appearance="success">
                <Text>Comment added to {r.key}.</Text>
              </SectionMessage>
            ) : !canPost ? (
              <Text>{r.test}</Text>
            ) : (
              <>
                {preview ? (
                  <>
                    <Text>
                      Post this comment to {r.key}? Everyone with issue access may see it.
                    </Text>
                    <Text>{preview.body}</Text>
                  </>
                ) : (
                  <>
                    <Label labelFor="safeguard">Acceptance test for {r.key}</Label>
                    <TextArea
                      id="safeguard"
                      value={draft}
                      minimumRows={3}
                      maxLength={800}
                      isDisabled={busy}
                      onChange={(event) => edit(event.target.value)}
                    />
                    <Text>Keep private source details out of the comment.</Text>
                  </>
                )}
                <Inline space="space.100" shouldWrap>
                  <Button
                    appearance="primary"
                    isDisabled={busy || draft.trim().length < 8}
                    onClick={submit}
                  >
                    {preview ? 'Confirm and post' : 'Preview comment'}
                  </Button>
                  {preview && (
                    <Button isDisabled={busy} onClick={() => confirm(null)}>
                      Cancel
                    </Button>
                  )}
                </Inline>
              </>
            )}
            {note?.error && (
              <SectionMessage appearance="warning">
                <Text>{note.error}</Text>
              </SectionMessage>
            )}
          </Stack>
        </Box>
      )}
    </Stack>
  );
}

ForgeReconciler.render(<Panel />);