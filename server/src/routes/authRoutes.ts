import { Router } from 'express';
import { exchangeOidcToken } from '../controllers/authController';

const router = Router();

router.post('/exchange', exchangeOidcToken);

export default router;