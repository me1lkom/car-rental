import { Router } from 'express';
import { checkAuth } from '../middleware/authenticate.js';
import { checkRole } from '../middleware/authorize.js';
import { list, detail } from '../controllers/audit.controller.js';

const router = Router();
router.use(checkAuth, checkRole('admin'));
router.get('/', list);
router.get('/:id', detail);
export default router;
