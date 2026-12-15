import { checkRole } from '../middleware/authorize.js';
import { Router } from 'express';
import { checkAuth } from '../middleware/authenticate.js';
import * as reviews from '../controllers/reviews.controller.js';

const router = Router();
router.use(checkAuth);
router.post('/', reviews.create);
router.get('/my', reviews.mine);
router.get('/:id', reviews.detail);
router.patch('/:id', reviews.resubmit);

const staff = checkRole('manager', 'admin');
router.get('/', staff, reviews.queue);
router.get('/:id/history', staff, reviews.history);
router.patch('/:id/publish', staff, reviews.moderate('publish'));
router.patch('/:id/reject', staff, reviews.moderate('reject'));
router.patch('/:id/hide', staff, reviews.moderate('hide'));
router.patch('/:id/restore', checkRole('admin'), reviews.moderate('restore'));

export default router;
