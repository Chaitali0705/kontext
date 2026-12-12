import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { sendError } from '../utils/http';

const prisma = new PrismaClient();

export interface AuthUser {
    id: string;
    email: string;
    name: string | null;
    teamId: string;
    isSystem: boolean;
}

declare global {
    namespace Express {
        interface Request {
            authUser?: AuthUser;
        }
    }
}

const decodePart = (value: string): string => Buffer.from(value, 'base64url').toString('utf8');

const getBearerUserId = (authorization: string | undefined): string | null => {
    const secret = process.env.AUTH_SECRET;
    if (!secret || !authorization?.startsWith('Bearer ')) return null;

    const token = authorization.slice('Bearer '.length).trim();
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    try {
        const header = JSON.parse(decodePart(parts[0])) as { alg?: string; typ?: string };
        const payload = JSON.parse(decodePart(parts[1])) as { sub?: string; exp?: number; iss?: string; aud?: string | string[] };
        const audience = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
        if (header.alg !== 'HS256' || header.typ !== 'JWT' || !payload.sub || payload.iss !== 'kontext' || !audience.includes('kontext-api')) return null;
        if (payload.exp !== undefined && payload.exp <= Math.floor(Date.now() / 1000)) return null;

        const expected = crypto.createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest();
        const actual = Buffer.from(parts[2], 'base64url');
        return actual.length === expected.length && crypto.timingSafeEqual(actual, expected) ? payload.sub : null;
    } catch {
        return null;
    }
};

export const authenticateRequest = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = getBearerUserId(req.header('authorization'));
        const isProduction = process.env.NODE_ENV === 'production';
        let resolvedId = userId || (!isProduction ? String(process.env.DEV_USER_ID || '') : '');

        if (!resolvedId && !isProduction) {
            const developmentUser = await prisma.user.findFirst({ where: { isSystem: false }, select: { id: true } });
            resolvedId = developmentUser?.id || '';
        }

        if (!resolvedId) return sendError(req, res, 401, 'Authentication required');

        const user = await prisma.user.findUnique({
            where: { id: resolvedId },
            select: { id: true, email: true, name: true, teamId: true, isSystem: true }
        });
        if (!user || user.isSystem) return sendError(req, res, 401, 'Invalid authenticated user');

        req.authUser = user;
        return next();
    } catch (error) {
        console.error('AUTHENTICATION ERROR:', error);
        return sendError(req, res, 503, 'Authentication service unavailable');
    }
};