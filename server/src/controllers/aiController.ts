import type { Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { askContext } from '../utils/llmService';
import { sendError, sendSuccess } from '../utils/http';

const prisma = new PrismaClient();

type Source = {
    id: string;
    type: 'decision' | 'failure';
    title: string;
    text: string;
    score: number;
};

const wordsFrom = (value: string): string[] =>
    value
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((word) => word.length >= 3);

const rankSources = (query: string, records: Array<Omit<Source, 'score'>>): Source[] => {
    const queryWords = new Set(wordsFrom(query));

    return records
        .map((record) => {
            const recordWords = wordsFrom(`${record.title} ${record.text}`);
            const matches = recordWords.filter((word) => queryWords.has(word));
            return { ...record, score: matches.length / Math.max(queryWords.size, 1) };
        })
        .filter((record) => record.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);
};

export const askProjectContext = async (req: Request, res: Response) => {
    const contextId = String(req.body?.contextId || '').trim();
    const query = String(req.body?.query || '').trim();

    if (!contextId) return sendError(req, res, 400, 'Project ID is required');
    if (query.length < 3) return sendError(req, res, 400, 'Ask a question with at least 3 characters');
    if (query.length > 2000) return sendError(req, res, 400, 'Question must be 2000 characters or fewer');

    try {
        const context = await prisma.context.findFirst({
            where: { id: contextId, ...(req.authUser ? { teamId: req.authUser.teamId } : {}) },
            select: { id: true, name: true, description: true }
        });

        if (!context) return sendError(req, res, 404, 'Project not found');

        const [decisions, failures] = await Promise.all([
            prisma.decision.findMany({
                where: { contextId },
                orderBy: { updatedAt: 'desc' },
                take: 100,
                select: {
                    id: true,
                    title: true,
                    content: true,
                    rationale: true,
                    tags: true,
                    constraints: true,
                    alternatives: true,
                    status: true
                }
            }),
            prisma.failure.findMany({
                where: { contextId },
                orderBy: { createdAt: 'desc' },
                take: 100,
                select: { id: true, title: true, whatFailed: true, whyFailed: true }
            })
        ]);

        const decisionSources = rankSources(
            query,
            decisions.map((decision) => ({
                id: decision.id,
                type: 'decision' as const,
                title: decision.title,
                text: [
                    decision.content,
                    decision.rationale,
                    decision.tags.join(' '),
                    decision.constraints.join(' '),
                    decision.alternatives.join(' '),
                    decision.status
                ].join(' ')
            }))
        );
        const failureSources = rankSources(
            query,
            failures.map((failure) => ({
                id: failure.id,
                type: 'failure' as const,
                title: failure.title,
                text: `${failure.whatFailed} ${failure.whyFailed}`
            }))
        );
        const sources = [...decisionSources, ...failureSources]
            .sort((a, b) => b.score - a.score)
            .slice(0, 8);

        const answer = await askContext({
            project: context,
            query,
            sources: sources.map(({ score: _score, ...source }) => source)
        });

        return sendSuccess(req, res, {
            answer,
            relevantDecisions: sources.filter((source) => source.type === 'decision').map(({ id, title, score }) => ({ id, title, score })),
            relevantFailures: sources.filter((source) => source.type === 'failure').map(({ id, title, score }) => ({ id, title, score })),
            confidence: sources.length === 0 ? 0 : Number(Math.min(0.95, 0.45 + sources[0].score * 0.5).toFixed(2))
        }, 'Context answer generated');
    } catch (error) {
        console.error('AI ASK ERROR:', error);
        return sendError(req, res, 500, 'Failed to answer from project context');
    }
};