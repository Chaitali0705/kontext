// server/src/utils/embeddingService.ts
// Embeddings for the semantic knowledge graph.
//
// Real path: Google Gemini (gemini-embedding-001, SEMANTIC_SIMILARITY task,
// EMBEDDING_DIM dimensions). Mock path (LLM_PROVIDER=mock): a deterministic
// token-hashing embedding so edges/metrics can be exercised offline with no key.
//
// Vectors are stored as Float[] on Decision/Failure; cosine similarity is
// computed in-app (see edgeService) with `compute-cosine-similarity`.

import { PrismaClient } from '@prisma/client';
import { getGeminiClient, getEmbeddingModel, getEmbeddingDim } from './geminiClient';

export type NodeType = 'decision' | 'failure';

export interface EmbeddableNode {
    id: string;
    type: NodeType;
    text: string;
    embedding: number[];
}

function isMock(): boolean {
    return (process.env.LLM_PROVIDER || 'gemini').toLowerCase() === 'mock';
}

/** Label stored in `embeddingModel` so we can tell which model produced a vector. */
export function embeddingLabel(): string {
    const dim = getEmbeddingDim();
    return isMock() ? `mock@${dim}` : `${getEmbeddingModel()}@${dim}`;
}

export function buildDecisionText(d: { title: string; rationale?: string | null; content?: string | null }): string {
    return `${d.title}. ${d.rationale || ''} ${d.content || ''}`.replace(/\s+/g, ' ').trim();
}

export function buildFailureText(f: { title: string; whatFailed?: string | null; whyFailed?: string | null }): string {
    return `${f.title}. ${f.whatFailed || ''} ${f.whyFailed || ''}`.replace(/\s+/g, ' ').trim();
}

/**
 * Embed a batch of texts. Returns one vector per input, in order.
 * Real path calls Gemini's batch embedContent; mock path hashes tokens locally.
 */
export async function embedTexts(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const dim = getEmbeddingDim();

    if (isMock()) {
        return texts.map((t) => mockEmbed(t, dim));
    }

    const ai = await getGeminiClient();
    const response = await ai.models.embedContent({
        model: getEmbeddingModel(),
        contents: texts,
        config: { taskType: 'SEMANTIC_SIMILARITY', outputDimensionality: dim }
    });

    const embeddings = response.embeddings || [];
    if (embeddings.length !== texts.length) {
        throw new Error(`Gemini returned ${embeddings.length} embeddings for ${texts.length} inputs`);
    }
    return embeddings.map((e, i) => {
        const values = e.values;
        if (!values || values.length === 0) {
            throw new Error(`Gemini returned an empty embedding for input ${i}`);
        }
        return values;
    });
}

/**
 * Load all decisions + failures for a context, fill in any missing embeddings
 * (batched + persisted), and return every node with its embedding in memory.
 * Shared by edgeService.recomputeEdges and the backfill script.
 */
export async function ensureEmbeddingsForContext(prisma: PrismaClient, contextId: string): Promise<EmbeddableNode[]> {
    const [decisions, failures] = await Promise.all([
        prisma.decision.findMany({
            where: { contextId },
            select: { id: true, title: true, content: true, rationale: true, embedding: true }
        }),
        prisma.failure.findMany({
            where: { contextId },
            select: { id: true, title: true, whatFailed: true, whyFailed: true, embedding: true }
        })
    ]);

    const nodes: EmbeddableNode[] = [];
    // Records still needing an embedding, paired with their slot in `nodes`.
    const pending: Array<{ table: NodeType; id: string; text: string; slot: number }> = [];

    for (const d of decisions) {
        const text = buildDecisionText(d);
        const slot = nodes.length;
        const existing = d.embedding || [];
        nodes.push({ id: d.id, type: 'decision', text, embedding: existing });
        if (existing.length === 0 && text) pending.push({ table: 'decision', id: d.id, text, slot });
    }
    for (const f of failures) {
        const text = buildFailureText(f);
        const slot = nodes.length;
        const existing = f.embedding || [];
        nodes.push({ id: f.id, type: 'failure', text, embedding: existing });
        if (existing.length === 0 && text) pending.push({ table: 'failure', id: f.id, text, slot });
    }

    if (pending.length > 0) {
        const vectors = await embedTexts(pending.map((p) => p.text));
        const label = embeddingLabel();
        const now = new Date();
        for (let i = 0; i < pending.length; i++) {
            const p = pending[i];
            const vec = vectors[i];
            nodes[p.slot].embedding = vec;
            if (p.table === 'decision') {
                await prisma.decision.update({
                    where: { id: p.id },
                    data: { embedding: vec, embeddingModel: label, embeddedAt: now }
                });
            } else {
                await prisma.failure.update({
                    where: { id: p.id },
                    data: { embedding: vec, embeddingModel: label, embeddedAt: now }
                });
            }
        }
    }

    return nodes;
}

/**
 * Deterministic offline embedding: FNV-1a hash each token into `dim` buckets.
 * Cosine similarity over these vectors approximates token overlap — enough to
 * exercise the edge/metric pipeline without a network call or API key.
 */
function mockEmbed(text: string, dim: number): number[] {
    const vec = new Array<number>(dim).fill(0);
    const tokens = text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length > 2);
    for (const tok of tokens) {
        let h = 2166136261;
        for (let i = 0; i < tok.length; i++) {
            h ^= tok.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        vec[Math.abs(h) % dim] += 1;
    }
    return vec;
}
