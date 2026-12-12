import { Router } from 'express';
import { getContexts, createContext, getContextById, deleteContext } from '../controllers/contextController';
import sourceRoutes from './sourceRoutes';

const router = Router();

router.get('/', getContexts);
router.post('/', createContext);
router.get('/:contextId', getContextById);
router.delete('/:contextId', deleteContext);
router.use('/:contextId/sources', sourceRoutes);

export default router;