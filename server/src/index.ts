import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
import path from 'path';
import contextRoutes from './routes/contextRoutes';
import projectRoutes from './routes/projectRoutes';
import decisionRoutes from './routes/decisionRoutes';
import failureRoutes from './routes/failureRoutes';
import teamRoutes from './routes/teamRoutes';
import userRoutes from './routes/userRoutes';
import metricsRoutes from './routes/metricsRoutes';
import graphRoutes from './routes/graphRoutes';
import webhookRoutes from './routes/webhookRoutes';
import aiRoutes from './routes/aiRoutes';
import { PrismaClient } from '@prisma/client';
import { startScheduler } from './scheduler';
import { authenticateRequest } from './middleware/auth';
import authRoutes from './routes/authRoutes';

// Load .env from the server root regardless of the process's cwd. __dirname
// differs by runtime — .../server/src under ts-node, .../server/dist/src after a
// build (rootDir is the server root, so compiled output keeps the src/ segment).
// Probe both candidates plus cwd and use the first .env that exists.
import fs from 'fs';
const envCandidates = [
    path.resolve(__dirname, '..', '.env'),        // ts-node: server/src -> server
    path.resolve(__dirname, '..', '..', '.env'),  // build:   server/dist/src -> server
    path.resolve(process.cwd(), '.env')
];
const envPath = envCandidates.find((p) => fs.existsSync(p));
dotenv.config(envPath ? { path: envPath } : undefined);

const app = express();
const PORT = process.env.PORT || 3001;

// Webhooks must see the RAW body so their HMAC signatures can be verified over
// the exact bytes the sender signed. Mount this BEFORE express.json() so the
// global JSON parser doesn't consume/transform the body first.
app.use('/api/webhooks', express.raw({ type: '*/*', limit: '5mb' }), webhookRoutes);

// Middleware
app.use(express.json());
const allowedOrigin = process.env.CORS_ORIGIN || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5173');
app.use(cors(allowedOrigin ? { origin: allowedOrigin } : { origin: false }));
app.use(helmet());
app.use(morgan('dev'));
app.use('/api/auth', authRoutes);
app.use('/api', authenticateRequest);

// Routes
app.use('/api/contexts', contextRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/decisions', decisionRoutes);
app.use('/api/failures', failureRoutes);
app.use('/api/teams', teamRoutes);
app.use('/api/users', userRoutes);
app.use('/api/metrics', metricsRoutes);
app.use('/api/graph', graphRoutes);
app.use('/api/ai', aiRoutes);

// Health Check
app.get('/health', (req, res) => {
    res.json({ status: 'OK', service: 'Kontext API', timestamp: new Date() });
});

app.listen(PORT, () => {
    console.log(`🚀 Kontext Server running on port ${PORT}`);
    // Start background auto-ingestion (extraction worker + optional Jira/Slack
    // pollers). Guarded internally so it's a no-op without the relevant creds.
    const prisma = new PrismaClient();
    startScheduler(prisma);
});
