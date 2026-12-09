import { Router } from "express";
import { createPayment, getPaymentById } from '../controllers/payment.controller.js';
import { checkAuth } from '../middleware/authenticate.js';

const router = Router();

router.post('/', checkAuth, createPayment);

router.get('/:id', checkAuth, getPaymentById);

export default router;