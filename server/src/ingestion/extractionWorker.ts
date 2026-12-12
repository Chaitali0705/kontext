// server/src/ingestion/extractionWorker.ts
// The shared "brain" of Phases 3-5. Drains unprocessed RawEvents, classifies each
// via the LLM (extractKnowledge), and — unless it's noise — creates a Decision or
// Failure that is fully traceable to its source (sourceEventId + sourceUrl always
// set for auto-ingested records) and authored by the system bot user.
//
// Each event is atomically CLAIMED (processed=true) before any LLM work so
// overlapping workers can't double-process it. Outcomes then split two ways:
//   - noise / created / PERMANENT error  -> stays claimed (never re-run)
//   - TRANSIENT error (LLM 503/429, network) -> claim released (processed=false)
//     so a later tick retries it. This keeps a poison event from wedging the
//     queue while not throwing away work lost to a momentary provider outage.
// Failures are recorded on RawEvent.error rather than thrown.

import { PrismaClient } from '@prisma/client';
import { extractKnowledge } from '../utils/llmService';
import { recomputeEdges } from '../utils/edgeService';

const BATCH_SIZE = 20;

/**
 * Is this error worth retrying on a later tick? Provider overload (503), rate
 * limits (429) and transient network faults are transient — the same input will
 * likely succeed soon. Everything else (validation, bad content, auth/config) is
 * treated as permanent so we don't spin forever on a genuinely poisoned event.
 */
function isRetryableError(message: string): boolean {
    const m = message.toLowerCase();
    return (
        m.includes('503') ||
        m.includes('unavailable') ||
        m.includes('overloaded') ||
        m.includes('high demand') ||
        m.includes('429') ||
        m.includes('rate limit') ||
        m.includes('resource_exhausted') ||
        m.includes('quota') ||
        m.includes('econnreset') ||
        m.includes('etimedout') ||
        m.includes('econnrefused') ||
        m.includes('socket hang up') ||
        m.includes('network') ||
        m.includes('fetch failed')
    );
}

/**
 * Resolve the author for auto-ingested records: the seeded system bot user.
 * Falls back to any user if no isSystem user exists yet (keeps ingestion working
 * on a DB seeded before the bot user was introduced).
 */
async function resolveAuthorId(prisma: PrismaClient): Promise<string | null> {
    const bot = await prisma.user.findFirst({ where: { isSystem: true } });
    if (bot) return bot.id;
    const anyUser = await prisma.user.findFirst();
    return anyUser?.id ?? null;
}

/**
 * Process a single already-loaded RawEvent. Returns the resulting classification
 * kind for logging. Never throws — errors are captured onto the event.
 */
async function processEvent(
    prisma: PrismaClient,
    ev: { id: string; source: string; sourceRef: string; rawContent: string; contextId: string },
    authorId: string
): Promise<'decision' | 'failure' | 'noise' | 'error' | 'retry'> {
    try {
        const extraction = await extractKnowledge(ev.rawContent, {
            source: ev.source as 'github' | 'jira' | 'slack'
        });

        // The event is already claimed (processed=true) by runExtractionOnce.
        if (extraction.kind === 'noise') {
            return 'noise';
        }

        if (extraction.kind === 'decision') {
            await prisma.decision.create({
                data: {
                    title: extraction.title,
                    content: extraction.content,
                    rationale: extraction.rationale,
                    tags: extraction.tags,
                    constraints: extraction.constraints,
                    alternatives: extraction.alternatives,
                    contextId: ev.contextId,
                    authorId,
                    // Source traceability: always populated for non-manual entries.
                    sourceEventId: ev.id,
                    sourceUrl: ev.sourceRef
                }
            });
        } else {
            await prisma.failure.create({
                data: {
                    title: extraction.title,
                    whatFailed: extraction.whatFailed,
                    whyFailed: extraction.whyFailed,
                    contextId: ev.contextId,
                    authorId,
                    sourceEventId: ev.id,
                    sourceUrl: ev.sourceRef
                }
            });
        }

        // Refresh the context's knowledge graph so the new node gets embedded and
        // wired in (edges + moat) immediately.
        await recomputeEdges(prisma, ev.contextId);

        return extraction.kind;
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (isRetryableError(message)) {
            // Transient provider/network fault. RELEASE the claim so a later tick
            // retries the same input — but keep the error visible for diagnostics.
            await prisma.rawEvent.update({
                where: { id: ev.id },
                data: { processed: false, processedAt: null, error: message.slice(0, 500) }
            });
            return 'retry';
        }
        // Permanent failure: event stays claimed (processed=true) so we don't spin
        // on a poison event; the error is recorded on the RawEvent for visibility.
        await prisma.rawEvent.update({
            where: { id: ev.id },
            data: { error: message.slice(0, 500) }
        });
        return 'error';
    }
}

/**
 * Drain up to BATCH_SIZE unprocessed events. Returns per-kind counts. Safe to
 * call repeatedly (e.g. from the scheduler) and after a webhook enqueues work.
 */
export async function runExtractionOnce(
    prisma: PrismaClient
): Promise<{ processed: number; decisions: number; failures: number; noise: number; errors: number; retries: number }> {
    const events = await prisma.rawEvent.findMany({
        where: { processed: false },
        orderBy: { createdAt: 'asc' },
        take: BATCH_SIZE
    });

    const stats = { processed: 0, decisions: 0, failures: 0, noise: 0, errors: 0, retries: 0 };
    if (events.length === 0) return stats;

    const authorId = await resolveAuthorId(prisma);
    if (!authorId) {
        // No user to attribute records to — leave events unprocessed for a later
        // run (after seeding) rather than losing them.
        console.warn('[extractionWorker] no author user found; skipping this run');
        return stats;
    }

    for (const ev of events) {
        // Atomically CLAIM the event before doing any LLM work. If two workers
        // overlap (e.g. the webhook's fire-and-forget kick races the scheduler
        // tick), only one updateMany flips processed false->true and gets
        // count===1; the other gets 0 and skips. This prevents duplicate
        // Decision/Failure records from a single source event.
        const claim = await prisma.rawEvent.updateMany({
            where: { id: ev.id, processed: false },
            data: { processed: true, processedAt: new Date() }
        });
        if (claim.count !== 1) continue; // another worker already claimed it

        const kind = await processEvent(prisma, ev, authorId);
        if (kind === 'retry') {
            // Claim was released; don't count it as processed — it'll be retried.
            stats.retries++;
            continue;
        }
        stats.processed++;
        if (kind === 'decision') stats.decisions++;
        else if (kind === 'failure') stats.failures++;
        else if (kind === 'noise') stats.noise++;
        else stats.errors++;
    }

    return stats;
}
