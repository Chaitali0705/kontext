// server/src/ingestion/slackClient.ts
// Slack ingestion (Phase 5). Polls conversations.history (+ replies) for each
// opted-in channel (a slack IngestionSource whose externalKey is the channel id),
// records message threads as RawEvents, and advances a per-source `oldest` cursor
// stored in IngestionSource.config.
//
// Slack chatter is mostly noise, so the extraction prompt is deliberately strict
// for source='slack' (see llmService.extractKnowledge). Creds from env at call
// time: SLACK_BOT_TOKEN, SLACK_SIGNING_SECRET (for the events path, if used).

import { PrismaClient } from '@prisma/client';
import { listActiveSources, updateSourceConfig } from './sourceResolver';
import { recordRawEvent } from './githubClient';
import { runExtractionOnce } from './extractionWorker';

const SLACK_API = 'https://slack.com/api';

export function slackConfigured(): boolean {
    return Boolean(process.env.SLACK_BOT_TOKEN);
}

async function slackGet(method: string, params: Record<string, string>): Promise<any> {
    const token = process.env.SLACK_BOT_TOKEN;
    const qs = new URLSearchParams(params).toString();
    const res = await fetch(`${SLACK_API}/${method}?${qs}`, {
        headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) throw new Error(`Slack API ${method} HTTP ${res.status}`);
    const data = await res.json();
    if (!data.ok) throw new Error(`Slack API ${method} error: ${data.error}`);
    return data;
}

/**
 * Fetch a thread's replies and join them; if the message isn't a thread root,
 * returns just the message text. Best-effort — reply-fetch failures degrade to
 * the root text only.
 */
async function fetchThreadText(channel: string, ts: string, rootText: string): Promise<string> {
    try {
        const data = await slackGet('conversations.replies', { channel, ts });
        const msgs = (data.messages || []) as Array<{ text?: string }>;
        const joined = msgs
            .map((m) => (m.text || '').trim())
            .filter((t) => t.length > 0)
            .join('\n\n');
        return joined || rootText;
    } catch {
        return rootText;
    }
}

async function pollChannel(
    prisma: PrismaClient,
    src: { id: string; externalKey: string; contextId: string; config: any }
): Promise<number> {
    const channel = src.externalKey;
    const oldest = (src.config?.oldest as string) || '';

    const params: Record<string, string> = { channel, limit: '50' };
    if (oldest) params.oldest = oldest;

    const data = await slackGet('conversations.history', params);
    const messages = (data.messages || []) as Array<{ ts?: string; text?: string; thread_ts?: string; subtype?: string }>;
    if (messages.length === 0) return 0;

    let newestTs = oldest;
    let recorded = 0;

    for (const msg of messages) {
        // Skip join/leave/system subtypes and empty messages.
        if (!msg.ts || msg.subtype || !(msg.text || '').trim()) continue;

        const isThreadRoot = msg.thread_ts === msg.ts || !msg.thread_ts;
        const content = isThreadRoot ? await fetchThreadText(channel, msg.ts, msg.text || '') : msg.text || '';
        const ref = `slack://${channel}/${msg.ts}`;

        await recordRawEvent(prisma, {
            source: 'slack',
            sourceRef: ref,
            rawContent: content,
            contextId: src.contextId
        });
        recorded++;
        if (msg.ts > newestTs) newestTs = msg.ts;
    }

    if (newestTs && newestTs !== oldest) {
        await updateSourceConfig(prisma, src.id, { oldest: newestTs });
    }
    return recorded;
}

/** Poll all active Slack channels, then drain the worker once. */
export async function pollSlackOnce(prisma: PrismaClient): Promise<{ sources: number; recorded: number }> {
    if (!slackConfigured()) return { sources: 0, recorded: 0 };

    const sources = await listActiveSources(prisma, 'slack');
    let recorded = 0;
    for (const s of sources) {
        try {
            recorded += await pollChannel(prisma, {
                id: s.id,
                externalKey: s.externalKey,
                contextId: s.contextId,
                config: (s.config as any) || {}
            });
        } catch (e) {
            console.error(`[slack] poll failed for ${s.externalKey}:`, e);
        }
    }
    if (recorded > 0) await runExtractionOnce(prisma);
    return { sources: sources.length, recorded };
}
