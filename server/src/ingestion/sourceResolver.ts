// server/src/ingestion/sourceResolver.ts
// Maps an external source identifier (GitHub repo full_name / Jira project key /
// Slack channel id) to the Kontext Context its knowledge should land in, using
// the IngestionSource table. Events from unmapped or deactivated sources are
// "parked" (resolveSource returns null) rather than ingested into a wrong context.

import { PrismaClient, Prisma } from '@prisma/client';

export type IngestSource = 'github' | 'jira' | 'slack';

export interface ResolvedSource {
    ingestionSourceId: string;
    contextId: string;
    config: Record<string, unknown>;
}

/**
 * Resolve one external key to its mapped, active Context. Returns null when the
 * key is unknown or the mapping is deactivated — callers should skip such events.
 */
export async function resolveSource(
    prisma: PrismaClient,
    source: IngestSource,
    externalKey: string
): Promise<ResolvedSource | null> {
    if (!externalKey) return null;

    const row = await prisma.ingestionSource.findUnique({
        where: { source_externalKey: { source, externalKey } }
    });
    if (!row || !row.active) return null;

    return {
        ingestionSourceId: row.id,
        contextId: row.contextId,
        config: (row.config as Record<string, unknown>) || {}
    };
}

/** All active ingestion sources of a given type (used by the Jira/Slack pollers). */
export async function listActiveSources(prisma: PrismaClient, source: IngestSource) {
    return prisma.ingestionSource.findMany({ where: { source, active: true } });
}

/** Persist per-source polling state (e.g. a Jira/Slack cursor) into config. */
export async function updateSourceConfig(
    prisma: PrismaClient,
    ingestionSourceId: string,
    patch: Record<string, unknown>
): Promise<void> {
    const row = await prisma.ingestionSource.findUnique({ where: { id: ingestionSourceId } });
    const config = (row?.config as Record<string, unknown>) || {};
    await prisma.ingestionSource.update({
        where: { id: ingestionSourceId },
        data: { config: { ...config, ...patch } as Prisma.InputJsonValue }
    });
}
