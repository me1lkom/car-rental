import { Router } from "express";
import { handleYooKassaWebhook } from '../controllers/webhooks.controller.js';


const router = Router();

router.post('/yookassa', handleYooKassaWebhook);

export default router;