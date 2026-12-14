import { Router } from "express";
import { 
    getExtras,
    addExtra,
    getExtrasById,
    updateExtras
} from '../controllers/extras.controller.js'
import { checkAuth } from '../middleware/authenticate.js';
import { checkRole } from '../middleware/authorize.js';

const router = Router();

router.get('/', getExtras);

router.post('/', checkAuth, checkRole('manager', 'admin'), addExtra);

router.get('/:id', getExtrasById);

router.patch('/:id', checkAuth, checkRole('manager', 'admin'), updateExtras);

export default router;