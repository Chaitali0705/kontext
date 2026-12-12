import { Router } from 'express';
import { askProjectContext } from '../controllers/aiController';

const router = Router();

router.post('/ask', askProjectContext);

export default router;