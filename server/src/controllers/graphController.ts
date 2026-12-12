import type { Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { sendError, sendSuccess } from '../utils/http';
import { recomputeEdges } from '../utils/edgeService';

const prisma = new PrismaClient();

const NODE_COLORS = { decision: '#FF9500', failure: '#FF3B30', success: '#34C759' } as const;
const EDGE_COLORS: Record<string, string> = {
    similar_to: 'rgba(0,0,0,0.18)',
    led_to: 'rgba(255,59,48,0.35)',
    contradicts: 'rgba(255,59,48,0.55)',
    superseded_by: 'rgba(0,0,0,0.30)'
};

// Cheap, deterministic node blurb (first `maxWords` words). We intentionally do
// NOT call the LLM per node — a graph can hold many nodes, and N live calls per
// page load would be slow and rate-limited. Real AI summaries are served by the
// per-entity insight endpoints instead.
function shortSummary(text: string, maxWords = 12): string {
    const clean = (text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    const words = clean.split(' ');
    return words.length <= maxWords ? clean : words.slice(0, maxWords).join(' ') + '...';
}

const displayId = (rawId: string, type: string): string => (type === 'decision' ? `d_${rawId}` : `f_${rawId}`);

export const getGraph = async (req: Request, res: Response) => {
    const projectId = String(req.query.projectId || req.query.contextId || '');
    if (!projectId) {
        return sendError(req, res, 400, 'Project is required');
    }

    try {
        const [decisions, failures, edgeRows] = await Promise.all([
            prisma.decision.findMany({
                where: { contextId: projectId, ...(req.authUser ? { context: { teamId: req.authUser.teamId } } : {}) },
                select: { id: true, title: true, rationale: true, content: true, outcome: true }
            }),
            prisma.failure.findMany({
                where: { contextId: projectId, ...(req.authUser ? { context: { teamId: req.authUser.teamId } } : {}) },
                select: { id: true, title: true, whatFailed: true, whyFailed: true }
            }),
            prisma.knowledgeEdge.findMany({ where: { contextId: projectId, ...(req.authUser ? { context: { teamId: req.authUser.teamId } } : {}) } })
        ]);

        const decisionNodes = decisions.map((d) => ({
            id: `d_${d.id}`,
            label: d.title,
            summary: shortSummary(d.rationale || d.content || ''),
            type: 'decision' as const,
            color: NODE_COLORS.decision
        }));
        const failureNodes = failures.map((f) => ({
            id: `f_${f.id}`,
            label: f.title,
            summary: shortSummary(f.whyFailed || f.whatFailed || ''),
            type: 'failure' as const,
            color: NODE_COLORS.failure
        }));
        const successNodes = decisions
            .filter((d) => d.outcome === 'success')
            .map((d) => ({
                id: `s_${d.id}`,
                label: `Success: ${d.title}`,
                summary: shortSummary(d.rationale || d.content || '', 10),
                type: 'success' as const,
                color: NODE_COLORS.success
            }));

        const edges: Array<{ source: string; target: string; color: string; relationshipType: string; weight: number }> = [];

        // Display-only decision -> success edges (preserves the existing visual).
        decisions.forEach((d) => {
            if (d.outcome === 'success') {
                edges.push({
                    source: `d_${d.id}`,
                    target: `s_${d.id}`,
                    color: 'rgba(0,0,0,0.25)',
                    relationshipType: 'succeeded',
                    weight: 1
                });
            }
        });

        // KnowledgeEdge-backed edges. similar_to is stored in both directions
        // (for symmetric in-degree); collapse each pair into one visual edge.
        const seenSimilar = new Set<string>();
        for (const e of edgeRows) {
            if (e.relationshipType === 'similar_to') {
                const key = [e.fromNodeId, e.toNodeId].sort().join('|');
                if (seenSimilar.has(key)) continue;
                seenSimilar.add(key);
            }
            edges.push({
                source: displayId(e.fromNodeId, e.fromType),
                target: displayId(e.toNodeId, e.toType),
                color: EDGE_COLORS[e.relationshipType] || 'rgba(0,0,0,0.18)',
                relationshipType: e.relationshipType,
                weight: e.weight
            });
        }

        return sendSuccess(
            req,
            res,
            {
                nodes: [...decisionNodes, ...failureNodes, ...successNodes],
                edges
            },
            'Graph fetched'
        );
    } catch (error) {
        console.error(error);
        return sendError(req, res, 500, 'Server error');
    }
};

// POST /api/graph/recompute — rebuild persisted edges for a context.
// Called on demand and after ingestion produces new records.
export const recomputeGraph = async (req: Request, res: Response) => {
    const projectId = String(
        req.body?.projectId || req.body?.contextId || req.query.projectId || req.query.contextId || ''
    );
    if (!projectId) {
        return sendError(req, res, 400, 'Project is required');
    }

    try {
        const context = await prisma.context.findFirst({ where: { id: projectId, ...(req.authUser ? { teamId: req.authUser.teamId } : {}) } });
        if (!context) return sendError(req, res, 404, 'Project not found');
        const result = await recomputeEdges(prisma, projectId);
        return sendSuccess(req, res, result, 'Graph recomputed');
    } catch (error) {
        console.error('GRAPH RECOMPUTE ERROR:', error);
        return sendError(req, res, 500, 'Failed to recompute graph');
    }
};
