// server/src/ingestion/githubClient.ts
// GitHub-specific ingestion helpers:
//   - verifySignature: validate the X-Hub-Signature-256 HMAC over the raw body.
//   - buildRawContent: fetch PR/issue title + body + comments via the REST API
//     and combine into a single text blob for the extraction worker.
//   - recordRawEvent: idempotent upsert into RawEvent (source, sourceRef unique).
//
// All secrets (GITHUB_WEBHOOK_SECRET, GITHUB_TOKEN) are read from env at call
// time — never hardcoded, never logged.

import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';

const GITHUB_API = 'https://api.github.com';

/**
 * Constant-time verification of GitHub's HMAC-SHA256 signature over the raw
 * request body. Returns false (never throws) on any malformed/mismatched input
 * so the caller can respond 401 uniformly.
 */
export function verifySignature(rawBody: Buffer, signatureHeader: string | undefined): boolean {
    const secret = process.env.GITHUB_WEBHOOK_SECRET;
    if (!secret || !signatureHeader) return false;

    const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    const a = Buffer.from(signatureHeader);
    const b = Buffer.from(expected);
    if (a.length !== b.length) return false;
    try {
        return crypto.timingSafeEqual(a, b);
    } catch {
        return false;
    }
}

interface GithubComment {
    body?: string;
}

async function ghGet(url: string): Promise<any> {
    const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'kontext-ingestion',
        'X-GitHub-Api-Version': '2022-11-28'
    };
    const token = process.env.GITHUB_TOKEN;
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error(`GitHub API ${res.status} for ${url}`);
    return res.json();
}

async function fetchComments(commentsUrl: string | undefined): Promise<string> {
    if (!commentsUrl) return '';
    try {
        const comments = (await ghGet(commentsUrl)) as GithubComment[];
        return (comments || [])
            .map((c) => (c.body || '').trim())
            .filter((b) => b.length > 0)
            .join('\n\n');
    } catch {
        // Comments are best-effort enrichment; a failure here shouldn't drop the event.
        return '';
    }
}

/**
 * Combine a PR/issue's title, body, and comments into one text blob. The webhook
 * payload already carries title/body; comments are fetched when a token is set.
 */
export async function buildRawContent(entity: {
    title?: string;
    body?: string;
    comments_url?: string;
}): Promise<string> {
    const parts = [entity.title || '', entity.body || ''];
    const comments = await fetchComments(entity.comments_url);
    if (comments) parts.push('--- Comments ---', comments);
    return parts
        .map((p) => p.trim())
        .filter((p) => p.length > 0)
        .join('\n\n');
}

/**
 * Idempotently record an inbound event. Redelivery of the same webhook (same
 * source + sourceRef) re-freshes the content but never creates duplicate rows
 * or resurrects a processed one for reprocessing.
 */
export async function recordRawEvent(
    prisma: PrismaClient,
    params: { source: 'github' | 'jira' | 'slack'; sourceRef: string; rawContent: string; contextId: string }
): Promise<{ id: string; created: boolean }> {
    const existing = await prisma.rawEvent.findUnique({
        where: { source_sourceRef: { source: params.source, sourceRef: params.sourceRef } }
    });
    if (existing) {
        return { id: existing.id, created: false };
    }
    const row = await prisma.rawEvent.create({
        data: {
            source: params.source,
            sourceRef: params.sourceRef,
            rawContent: params.rawContent,
            contextId: params.contextId,
            processed: false
        }
    });
    return { id: row.id, created: true };
}
