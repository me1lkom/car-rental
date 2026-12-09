import { Router } from 'express';
import { checkInternalAuth } from '../middleware/checkInternalAuth.js';
import { processPaymentStatus } from '../controllers/payment.controller.js';

const router = Router();

router.post(
    '/payments/status',
    checkInternalAuth,
    processPaymentStatus
);

export default router;