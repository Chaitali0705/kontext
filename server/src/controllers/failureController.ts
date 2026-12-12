import { Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { sendError, sendSuccess } from '../utils/http';

const prisma = new PrismaClient();

export const getFailures = async (req: Request, res: Response) => {
    const { contextId } = req.query;
    
    if (!contextId) {
        return sendError(req, res, 400, 'Context ID is required');
    }
    
    try {
        const failures = await prisma.failure.findMany({
            where: { contextId: String(contextId), ...(req.authUser ? { context: { teamId: req.authUser.teamId } } : {}) },
            orderBy: { createdAt: 'desc' },
            include: { author: { select: { name: true, id: true } } }
        });
        
        if (failures.length === 0) {
            return sendSuccess(req, res, [], 'No failures logged for this project');
        }
        
        return sendSuccess(req, res, failures, 'Failures fetched successfully');
    } catch (error) {
        console.error('GET FAILURES ERROR:', error);
        return sendError(req, res, 500, 'Failed to fetch failures');
    }
};

export const createFailure = async (req: Request, res: Response) => {
    const { title, whatFailed, whyFailed, contextId } = req.body;
    
    // Input validation
    if (!title || typeof title !== 'string' || title.trim().length < 3) {
        return sendError(req, res, 400, 'Title must be at least 3 characters long');
    }
    
    if (!whatFailed || typeof whatFailed !== 'string' || whatFailed.trim().length < 10) {
        return sendError(req, res, 400, 'What Failed description must be at least 10 characters long');
    }
    
    if (!whyFailed || typeof whyFailed !== 'string' || whyFailed.trim().length < 10) {
        return sendError(req, res, 400, 'Why Failed explanation must be at least 10 characters long');
    }
    
    if (!contextId || typeof contextId !== 'string') {
        return sendError(req, res, 400, 'Context ID is required');
    }

    try {
        // Automatically find our seeded user (Alice Engineer)
        const context = await prisma.context.findFirst({ where: { id: contextId.trim(), ...(req.authUser ? { teamId: req.authUser.teamId } : {}) } });
        if (!context) return sendError(req, res, 404, 'Project not found');
        const user = req.authUser || await prisma.user.findFirst();
        
        if (!user) return sendError(req, res, 404, 'User not found');

        const failure = await prisma.failure.create({
            data: {
                title: title.trim(),
                whatFailed: whatFailed.trim(),
                whyFailed: whyFailed.trim(),
                contextId: contextId.trim(),
                authorId: user.id
            },
            include: { author: { select: { name: true, id: true } } }
        });
        return sendSuccess(req, res, failure, 'Failure logged successfully');
    } catch (error) {
        console.error("🔥 FAILURE SAVE ERROR:", error);
        return sendError(req, res, 500, 'Failed to log failure. Please try again.');
    }
};

export const deleteFailure = async (req: Request, res: Response) => {
    const failureId = String(req.params.failureId);
    
    try {
        const failure = await prisma.failure.findFirst({ where: { id: failureId, ...(req.authUser ? { context: { teamId: req.authUser.teamId } } : {}) } });
        if (!failure) return sendError(req, res, 404, 'Failure not found');

        await prisma.failure.delete({ where: { id: failureId } });
        return sendSuccess(req, res, { id: failureId }, 'Failure deleted');
    } catch (error) {
        console.error("🔥 DELETE FAILURE ERROR:", error);
        return sendError(req, res, 500, 'Failed to delete failure');
    }
};
