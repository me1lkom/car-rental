import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import express from 'express';
import 'dotenv/config';
import paymentsRouter from './routes/payments.routes.js';
import webhooksRouter from './routes/webhooks.routes.js';
import { errorHandler } from './middleware/error-handler.js';

const app = express();

app.use((req, res, next) => {
    const upstream = z.uuidv4().safeParse(req.get('X-Request-Id'));
    const requestId = req.path === '/payments' && upstream.success ? upstream.data : randomUUID();
    res.locals.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    const started = Date.now();
    res.once('finish', () => {
        const status = res.statusCode;
        console.log(JSON.stringify({
            level: status >= 500 ? 50 : status >= 400 ? 40 : 30,
            event: status >= 500 ? 'payment.service_error' : 'payment.request_completed',
            request_id: requestId, method: req.method, route: req.baseUrl + (req.route?.path ?? ''),
            status, responseTime: Date.now() - started
        }));
    });
    next();
});
app.use(express.json());

app.use('/payments', paymentsRouter);

app.use('/webhooks', webhooksRouter);

app.use(errorHandler);

const port = Number(process.env.PORT ?? 3002);

app.listen(port, () => {
    console.log(`Payment Service started on port ${port}`);
});
