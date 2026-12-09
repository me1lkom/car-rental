import express from 'express';
import 'dotenv/config';
import paymentsRouter from './routes/payments.routes.js';
import webhooksRouter from './routes/webhooks.routes.js';
import { errorHandler } from './middleware/error-handler.js';

const app = express();

app.use(express.json());

app.use('/payments', paymentsRouter);

app.use('/webhooks', webhooksRouter);

app.use(errorHandler);

const port = Number(process.env.PORT ?? 3002);

app.listen(port, () => {
    console.log(`Payment Service started on port ${port}`);
});
