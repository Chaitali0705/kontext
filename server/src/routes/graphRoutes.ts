import { Router } from 'express';
import { getGraph, recomputeGraph } from '../controllers/graphController';

const router = Router();

router.get('/', getGraph);
router.post('/recompute', recomputeGraph);

export default router;
