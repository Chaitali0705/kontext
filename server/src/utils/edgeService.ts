// server/src/utils/edgeService.ts
// Persisted, embedding-derived knowledge graph edges (replaces the old
// per-request keyword-overlap logic in graphController).
//
// recomputeEdges(contextId) is the single source of truth: it fills missing
// embeddings, recomputes all edges for the context, and rewrites the
// KnowledgeEdge rows transactionally (delete-then-insert = idempotent).

import { PrismaClient } from '@prisma/client';
import cosineSimilarity from 'compute-cosine-similarity';
import { ensureEmbeddingsForContext, EmbeddableNode, NodeType } from './embeddingService';

export type RelationshipType = 'led_to' | 'contradicts' | 'similar_to' | 'superseded_by';

interface EdgeInput {
    contextId: string;
    fromNodeId: string;
    fromType: NodeType;
    toNodeId: string;
    toType: NodeType;
    relationshipType: RelationshipType;
    weight: number;
}

export function getSimilarityThreshold(): number {
    const t = Number(process.env.EDGE_SIMILARITY_THRESHOLD || 0.8);
    return Number.isFinite(t) ? t : 0.8;
}

function makeEdge(
    contextId: string,
    from: EmbeddableNode,
    to: EmbeddableNode,
    relationshipType: RelationshipType,
    weight: number
): EdgeInput {
    return {
        contextId,
        fromNodeId: from.id,
        fromType: from.type,
        toNodeId: to.id,
        toType: to.type,
        relationshipType,
        weight
    };
}

/**
 * Recompute and persist all KnowledgeEdge rows for a context.
 * Returns counts for logging. Safe to call repeatedly (idempotent).
 */
export async function recomputeEdges(
    prisma: PrismaClient,
    contextId: string
): Promise<{ nodes: number; edges: number }> {
    const nodes = await ensureEmbeddingsForContext(prisma, contextId);
    const threshold = getSimilarityThreshold();
    const edges: EdgeInput[] = [];

    // similar_to: pairwise cosine over embeddings. Stored in BOTH directions so
    // the Moat Score's in-degree (edges pointing at a node) treats similarity
    // symmetrically; graphController collapses the pair for display.
    for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
            const a = nodes[i];
            const b = nodes[j];
            if (a.embedding.length === 0 || b.embedding.length === 0) continue;
            if (a.embedding.length !== b.embedding.length) continue;

            const sim = cosineSimilarity(a.embedding, b.embedding);
            if (sim === null || Number.isNaN(sim)) continue;
            if (sim >= threshold) {
                const weight = Number(sim.toFixed(4));
                edges.push(makeEdge(contextId, a, b, 'similar_to', weight));
                edges.push(makeEdge(contextId, b, a, 'similar_to', weight));
            }
        }
    }

    // led_to: deterministic causal edge decision -> failure.
    const triggered = await prisma.failure.findMany({
        where: { contextId, triggeredByDecisionId: { not: null } },
        select: { id: true, triggeredByDecisionId: true }
    });
    for (const f of triggered) {
        edges.push({
            contextId,
            fromNodeId: f.triggeredByDecisionId as string,
            fromType: 'decision',
            toNodeId: f.id,
            toType: 'failure',
            relationshipType: 'led_to',
            weight: 1
        });
    }

    // Rewrite the context's edges atomically (derived data — delete then insert).
    await prisma.$transaction([
        prisma.knowledgeEdge.deleteMany({ where: { contextId } }),
        prisma.knowledgeEdge.createMany({ data: edges, skipDuplicates: true })
    ]);

    return { nodes: nodes.length, edges: edges.length };
}

/**
 * Moat Score = normalized knowledge centrality (0-100).
 *
 * For each node, in-degree = number of KnowledgeEdge rows pointing to it (how
 * many other decisions/failures reference or derive from it). The maximum
 * possible in-degree for any node is (N-1) — every other node pointing at it.
 * Normalize each node's in-degree by (N-1), average across ALL N nodes, x100.
 *
 * Justification: a moat is knowledge that is actually *built upon*. Isolated
 * notes add little; densely-referenced decisions/failures are the defensible
 * core. This replaces the old arbitrary `decisions*4 + failures*2 + ...` formula
 * with a value derived from the real structure of the knowledge graph.
 *
 * @param inDegrees in-degree counts for nodes that are edge targets (zeros omitted)
 * @param nodeCount total number of nodes in the context
 */
export function moatScoreFromInDegrees(inDegrees: number[], nodeCount: number): number {
    if (nodeCount <= 1) return 0;
    const maxPerNode = nodeCount - 1;
    const normalizedSum = inDegrees.reduce((sum, deg) => sum + Math.min(deg, maxPerNode) / maxPerNode, 0);
    return Math.round((normalizedSum / nodeCount) * 100);
}
