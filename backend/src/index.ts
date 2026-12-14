import { randomUUID } from 'node:crypto';
import auditRouter from './routes/audit.routes.js';
import express from 'express';
import { pinoHttp } from 'pino-http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import 'dotenv/config';
import cookieParser from 'cookie-parser';
import carsRouter from './routes/cars.routes.js';
import userRouter from './routes/users.routes.js'
import authUsers from './routes/auth.routes.js';
import rentalsRouter from './routes/rentals.routes.js';
import paymentRouter from './routes/payment.routes.js';
import internalRouter from './routes/internal.routes.js';
import extraRouter from './routes/extras.routes.js';
import { sendError, errorHandler } from './middleware/error-handler.js';
import swaggerUi from 'swagger-ui-express';
import { openapiDocument } from './docs/openapi.js';


const app = express();

app.use(pinoHttp({
    genReqId(req, res) {
        const upstream = req.headers['x-request-id'];
        const id = req.url === '/internal/payments/status' && typeof upstream === 'string'
            && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(upstream)
            ? upstream : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
    },
    customProps: req => ({ request_id: req.id }),
    wrapSerializers: false,

    serializers: {
        req(req: IncomingMessage) {
            return {
                method: req.method,
                url: req.url?.split('?')[0]
            };
        },

        res(res: ServerResponse) {
            return {
                statusCode: res.statusCode
            };
        }
    }
}));
app.use(express.json());
app.use(cookieParser());

app.get('/openapi.json', (_req, res) => {
    res.json(openapiDocument);
});

app.use('/docs',
    swaggerUi.serve,
    swaggerUi.setup(openapiDocument)
);

app.use('/audit', auditRouter);

app.use('/cars', carsRouter);

app.use('/users', userRouter);

app.use('/auth', authUsers)

app.use('/rentals', rentalsRouter)

app.use('/payments', paymentRouter)

app.use('/internal', internalRouter);

app.use('/extras', extraRouter);

app.use((req, res) => {
    return sendError(res, 404, 'Route not found');
});

app.use(errorHandler);

app.listen(3000, () => {
    console.log('Server started on http://localhost:3000');
});