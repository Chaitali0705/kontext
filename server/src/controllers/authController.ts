import type { Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { sendError, sendSuccess } from '../utils/http';

const prisma = new PrismaClient();

const issuer = () => String(process.env.OIDC_ISSUER_URL || '').replace(/\/$/, '');

const signInternalToken = async (userId: string): Promise<string> => {
    const secret = process.env.AUTH_SECRET;
    if (!secret) throw new Error('AUTH_SECRET is not configured');
    const { SignJWT } = await import('jose');
    return new SignJWT({})
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject(userId)
        .setIssuer('kontext')
        .setAudience('kontext-api')
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(new TextEncoder().encode(secret));
};

export const exchangeOidcToken = async (req: Request, res: Response) => {
    const rawToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    const configuredIssuer = issuer();
    const audience = String(process.env.OIDC_AUDIENCE || '').trim();
    const jwksUrl = String(process.env.OIDC_JWKS_URL || '').trim();

    if (!rawToken) return sendError(req, res, 400, 'OIDC idToken is required');
    if (!configuredIssuer || !audience || !jwksUrl || !process.env.AUTH_SECRET) {
        return sendError(req, res, 503, 'OIDC authentication is not configured');
    }

    try {
        const { createRemoteJWKSet, jwtVerify } = await import('jose');
        const jwks = createRemoteJWKSet(new URL(jwksUrl));
        const { payload } = await jwtVerify(rawToken, jwks, {
            issuer: configuredIssuer,
            audience
        });
        const subject = typeof payload.sub === 'string' ? payload.sub : '';
        const emailClaim = process.env.OIDC_EMAIL_CLAIM || 'email';
        const email = typeof payload[emailClaim] === 'string' ? payload[emailClaim].trim().toLowerCase() : '';
        const name = typeof payload.name === 'string' ? payload.name.trim() : undefined;
        if (!subject || !email) return sendError(req, res, 401, 'OIDC token has no usable identity');
        if ('email_verified' in payload && payload.email_verified !== true) return sendError(req, res, 401, 'OIDC email is not verified');

        let user = await prisma.user.findUnique({ where: { authIssuer_authSubject: { authIssuer: configuredIssuer, authSubject: subject } } });
        if (!user) {
            user = await prisma.user.findUnique({ where: { email } });
            if (user) {
                user = await prisma.user.update({
                    where: { id: user.id },
                    data: { authIssuer: configuredIssuer, authSubject: subject, name: name || user.name }
                });
            }
        }

        if (!user && process.env.OIDC_AUTO_PROVISION === 'true') {
            const teamId = String(process.env.OIDC_DEFAULT_TEAM_ID || '').trim();
            if (!teamId) return sendError(req, res, 503, 'OIDC auto-provisioning requires OIDC_DEFAULT_TEAM_ID');
            user = await prisma.user.create({
                data: { email, name: name || email.split('@')[0], teamId, authIssuer: configuredIssuer, authSubject: subject }
            });
        }
        if (!user || user.isSystem) return sendError(req, res, 403, 'User is not provisioned in Kontext');

        const token = await signInternalToken(user.id);
        return sendSuccess(req, res, {
            token,
            expiresIn: 3600,
            user: { id: user.id, email: user.email, name: user.name, teamId: user.teamId }
        }, 'Authentication successful');
    } catch (error) {
        console.error('OIDC EXCHANGE ERROR:', error);
        return sendError(req, res, 401, 'Invalid OIDC token');
    }
};