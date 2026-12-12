// server/src/ingestion/jiraClient.ts
// Jira ingestion (Phase 4). Polls the Jira REST API for recently-updated issues
// in a settled state (Done / Won't Do / Blocked) for each active Jira
// IngestionSource, records them as RawEvents, and advances a per-source cursor
// stored in IngestionSource.config.updatedCursor.
//
// Creds/config from env at call time: JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN,
// JIRA_PROJECT_KEYS (comma-separated), JIRA_POLL_INTERVAL_MS.

import { PrismaClient } from '@prisma/client';
import { listActiveSources, updateSourceConfig } from './sourceResolver';
import { recordRawEvent } from './githubClient';
import { runExtractionOnce } from './extractionWorker';

// Statuses we treat as "settled" — the point at which an issue carries a lesson.
const SETTLED_STATUSES = ['Done', "Won't Do", 'Blocked'];

export function jiraConfigured(): boolean {
    return Boolean(process.env.JIRA_BASE_URL && process.env.JIRA_EMAIL && process.env.JIRA_API_TOKEN);
}

function authHeader(): string {
    const token = Buffer.from(`${process.env.JIRA_EMAIL}:${process.env.JIRA_API_TOKEN}`).toString('base64');
    return `Basic ${token}`;
}

async function jiraSearch(jql: string): Promise<any[]> {
    const base = (process.env.JIRA_BASE_URL || '').replace(/\/$/, '');
    const url = `${base}/rest/api/3/search?jql=${encodeURIComponent(jql)}&maxResults=50&fields=summary,description,status,comment,updated`;
    const res = await fetch(url, {
        headers: { Authorization: authHeader(), Accept: 'application/json' }
    });
    if (!res.ok) throw new Error(`Jira API ${res.status}`);
    const data = await res.json();
    return data.issues || [];
}

/** Atlassian Document Format / plain text -> best-effort plain string. */
function adfToText(node: any): string {
    if (!node) return '';
    if (typeof node === 'string') return node;
    if (Array.isArray(node)) return node.map(adfToText).join(' ');
    let text = '';
    if (node.text) text += node.text;
    if (node.content) text += ' ' + adfToText(node.content);
    return text.trim();
}

function buildIssueContent(issue: any): string {
    const parts = [issue.fields?.summary || '', adfToText(issue.fields?.description)];
    const comments = issue.fields?.comment?.comments || [];
    const commentText = comments
        .map((c: any) => adfToText(c.body))
        .filter((t: string) => t.length > 0)
        .join('\n\n');
    if (commentText) parts.push('--- Comments ---', commentText);
    return parts.map((p) => p.trim()).filter((p) => p.length > 0).join('\n\n');
}

/**
 * Poll one Jira source. Uses the stored cursor (last `updated` timestamp) so each
 * run only pulls newly-settled issues; advances the cursor to the newest seen.
 */
async function pollSource(
    prisma: PrismaClient,
    src: { id: string; externalKey: string; contextId: string; config: any }
): Promise<number> {
    const cursor = (src.config?.updatedCursor as string) || '';
    const statusClause = SETTLED_STATUSES.map((s) => `"${s}"`).join(', ');
    let jql = `project = "${src.externalKey}" AND status IN (${statusClause})`;
    if (cursor) jql += ` AND updated > "${cursor}"`;
    jql += ' ORDER BY updated ASC';

    const issues = await jiraSearch(jql);
    if (issues.length === 0) return 0;

    const base = (process.env.JIRA_BASE_URL || '').replace(/\/$/, '');
    let newestUpdated = cursor;
    let recorded = 0;

    for (const issue of issues) {
        const ref = `${base}/browse/${issue.key}`;
        const content = buildIssueContent(issue);
        await recordRawEvent(prisma, {
            source: 'jira',
            sourceRef: ref,
            rawContent: content,
            contextId: src.contextId
        });
        recorded++;
        const updated = issue.fields?.updated;
        if (updated && updated > newestUpdated) newestUpdated = updated;
    }

    if (newestUpdated && newestUpdated !== cursor) {
        await updateSourceConfig(prisma, src.id, { updatedCursor: newestUpdated });
    }
    return recorded;
}

/** Poll all active Jira sources, then drain the worker once. */
export async function pollJiraOnce(prisma: PrismaClient): Promise<{ sources: number; recorded: number }> {
    if (!jiraConfigured()) return { sources: 0, recorded: 0 };

    const sources = await listActiveSources(prisma, 'jira');
    let recorded = 0;
    for (const s of sources) {
        try {
            recorded += await pollSource(prisma, {
                id: s.id,
                externalKey: s.externalKey,
                contextId: s.contextId,
                config: (s.config as any) || {}
            });
        } catch (e) {
            console.error(`[jira] poll failed for ${s.externalKey}:`, e);
        }
    }
    if (recorded > 0) await runExtractionOnce(prisma);
    return { sources: sources.length, recorded };
}
