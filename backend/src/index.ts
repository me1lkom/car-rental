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