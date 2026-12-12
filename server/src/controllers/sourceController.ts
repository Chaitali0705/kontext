import type { Request, Response } from 'express';
import { Prisma, PrismaClient } from '@prisma/client';
import { ingestionSourceSchema, updateIngestionSourceSchema } from '../validators';
import { sendError, sendSuccess } from '../utils/http';

const prisma = new PrismaClient();

const param = (value: string | string[] | undefined): string => Array.isArray(value) ? value[0] : String(value || '');

const contextExists = async (contextId: string, teamId?: string): Promise<boolean> => {
    if (!contextId) return false;
    return Boolean(await prisma.context.findFirst({ where: { id: contextId, ...(teamId ? { teamId } : {}) }, select: { id: true } }));
};

export const listSources = async (req: Request, res: Response) => {
    const contextId = param(req.params.contextId);
    if (!await contextExists(contextId, req.authUser?.teamId)) return sendError(req, res, 404, 'Project not found');

    try {
        const sources = await prisma.ingestionSource.findMany({
            where: { contextId },
            select: { id: true, source: true, externalKey: true, active: true, createdAt: true },
            orderBy: { createdAt: 'desc' }
        });
        return sendSuccess(req, res, sources, 'Ingestion sources fetched');
    } catch (error) {
        console.error('LIST SOURCES ERROR:', error);
        return sendError(req, res, 500, 'Failed to fetch ingestion sources');
    }
};

export const createSource = async (req: Request, res: Response) => {
    const contextId = param(req.params.contextId);
    if (!await contextExists(contextId, req.authUser?.teamId)) return sendError(req, res, 404, 'Project not found');

    const parsed = ingestionSourceSchema.safeParse(req.body);
    if (!parsed.success) return sendError(req, res, 400, parsed.error.issues[0]?.message || 'Invalid source');

    try {
        const source = await prisma.ingestionSource.create({
            data: {
                source: parsed.data.source,
                externalKey: parsed.data.externalKey,
                active: parsed.data.active,
                context: { connect: { id: contextId } }
            },
            select: { id: true, source: true, externalKey: true, active: true, createdAt: true }
        });
        return sendSuccess(req, res, source, 'Ingestion source created', 201);
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            return sendError(req, res, 409, 'This source is already mapped');
        }
        console.error('CREATE SOURCE ERROR:', error);
        return sendError(req, res, 500, 'Failed to create ingestion source');
    }
};

export const updateSource = async (req: Request, res: Response) => {
    const contextId = param(req.params.contextId);
    const sourceId = param(req.params.sourceId);
    const parsed = updateIngestionSourceSchema.safeParse(req.body);
    if (!parsed.success) return sendError(req, res, 400, parsed.error.issues[0]?.message || 'Invalid source update');

    try {
        const existing = await prisma.ingestionSource.findFirst({ where: { id: sourceId, contextId, ...(req.authUser ? { context: { teamId: req.authUser.teamId } } : {}) } });
        if (!existing) return sendError(req, res, 404, 'Ingestion source not found');
        const source = await prisma.ingestionSource.update({
            where: { id: sourceId },
            data: { active: parsed.data.active },
            select: { id: true, source: true, externalKey: true, active: true, createdAt: true }
        });
        return sendSuccess(req, res, source, 'Ingestion source updated');
    } catch (error) {
        console.error('UPDATE SOURCE ERROR:', error);
        return sendError(req, res, 500, 'Failed to update ingestion source');
    }
};

export const deleteSource = async (req: Request, res: Response) => {
    const contextId = param(req.params.contextId);
    const sourceId = param(req.params.sourceId);
    try {
        const result = await prisma.ingestionSource.deleteMany({ where: { id: sourceId, contextId, ...(req.authUser ? { context: { teamId: req.authUser.teamId } } : {}) } });
        if (result.count === 0) return sendError(req, res, 404, 'Ingestion source not found');
        return sendSuccess(req, res, { id: sourceId }, 'Ingestion source deleted');
    } catch (error) {
        console.error('DELETE SOURCE ERROR:', error);
        return sendError(req, res, 500, 'Failed to delete ingestion source');
    }
};