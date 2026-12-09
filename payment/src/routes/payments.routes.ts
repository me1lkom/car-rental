import { Router } from "express";
import { createPayment, checkPaymentStatus } from '../controllers/payments.controller.js'
import { checkInternalAuth } from '../middleware/checkInternalAuth.js';

const router = Router();

router.post('/', checkInternalAuth, createPayment);

router.get('/:id', checkInternalAuth, checkPaymentStatus)

export default router;