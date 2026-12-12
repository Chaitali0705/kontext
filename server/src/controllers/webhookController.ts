// server/src/controllers/webhookController.ts
// GitHub webhook receiver (Phase 3). Mounted with express.raw so the HMAC can be
// verified over the exact bytes GitHub signed (see index.ts — this route is
// registered BEFORE the global express.json()).
//
// Flow: verify signature -> parse event -> map repo.full_name to a Context via
// IngestionSource -> record a RawEvent -> kick the extraction worker. Unmapped
// repos are acknowledged (200) but parked (no RawEvent).

import type { Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { sendError, sendSuccess } from '../utils/http';
import { verifySignature, buildRawContent, recordRawEvent } from '../ingestion/githubClient';
import { resolveSource } from '../ingestion/sourceResolver';
import { runExtractionOnce } from '../ingestion/extractionWorker';

const prisma = new PrismaClient();

/**
 * We only care about closed items that represent a settled outcome:
 *   - pull_request.closed with merged=true (a merged PR = a real change landed)
 *   - issues.closed (an issue resolved/decided/abandoned)
 * Everything else is acknowledged and ignored.
 */
function extractEntity(event: string, payload: any): {
    ref: string;
    entity: { title?: string; body?: string; comments_url?: string };
} | null {
    if (event === 'pull_request' && payload?.action === 'closed' && payload?.pull_request?.merged) {
        const pr = payload.pull_request;
        return {
            ref: pr.html_url,
            entity: { title: pr.title, body: pr.body, comments_url: pr.comments_url }
        };
    }
    if (event === 'issues' && payload?.action === 'closed') {
        const issue = payload.issue;
        return {
            ref: issue.html_url,
            entity: { title: issue.title, body: issue.body, comments_url: issue.comments_url }
        };
    }
    return null;
}

export const handleGithubWebhook = async (req: Request, res: Response) => {
    // req.body is a Buffer here (express.raw). Verify BEFORE parsing.
    const rawBody: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const signature = req.header('x-hub-signature-256');

    if (!verifySignature(rawBody, signature)) {
        return sendError(req, res, 401, 'Invalid signature');
    }

    const event = req.header('x-github-event') || '';
    if (event === 'ping') {
        return sendSuccess(req, res, { pong: true }, 'pong');
    }

    let payload: any;
    try {
        payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
        return sendError(req, res, 400, 'Invalid JSON payload');
    }

    const repoFullName = payload?.repository?.full_name;
    if (!repoFullName) {
        return sendSuccess(req, res, { ignored: true }, 'No repository in payload');
    }

    const extracted = extractEntity(event, payload);
    if (!extracted) {
        return sendSuccess(req, res, { ignored: true }, `Ignored ${event}.${payload?.action ?? ''}`);
    }

    try {
        const resolved = await resolveSource(prisma, 'github', repoFullName);
        if (!resolved) {
            // Repo isn't mapped to a Context — acknowledge but park.
            return sendSuccess(req, res, { parked: true }, `Unmapped repo ${repoFullName}`);
        }

        const rawContent = await buildRawContent(extracted.entity);
        const { id, created } = await recordRawEvent(prisma, {
            source: 'github',
            sourceRef: extracted.ref,
            rawContent,
            contextId: resolved.contextId
        });

        // Kick the worker so ingestion feels immediate; the scheduler is the safety net.
        // Fire-and-forget: don't make GitHub wait on LLM calls.
        runExtractionOnce(prisma).catch((e) => console.error('[webhook] extraction error:', e));

        return sendSuccess(req, res, { rawEventId: id, created }, 'Event accepted');
    } catch (error) {
        console.error('GITHUB WEBHOOK ERROR:', error);
        return sendError(req, res, 500, 'Failed to process webhook');
    }
};
