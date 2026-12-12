import { Router } from 'express';
import { handleGithubWebhook } from '../controllers/webhookController';

const router = Router();

// POST /api/webhooks/github — GitHub PR/issue events.
// NOTE: express.raw is applied at mount time in index.ts (before express.json)
// so the HMAC signature can be verified over the exact raw bytes.
router.post('/github', handleGithubWebhook);

export default router;
