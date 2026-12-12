import { Router } from 'express';
import { createSource, deleteSource, listSources, updateSource } from '../controllers/sourceController';

const router = Router({ mergeParams: true });

router.get('/', listSources);
router.post('/', createSource);
router.patch('/:sourceId', updateSource);
router.delete('/:sourceId', deleteSource);

export default router;