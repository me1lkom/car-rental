import { reconcilePayments } from './services/payment.service.js';
import reviewsRouter from './routes/reviews.routes.js';
import { randomUUID } from 'node:crypto';
import auditRouter from './routes/audit.routes.js';
import express, { type Request, type Response } from 'express';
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

// При переходе в общий обработчик ошибок Express сбрасывает req.baseUrl.
function mount(prefix: string, router: express.Router) {
    app.use(prefix, (_req, res, next) => {
        res.locals.routePrefix = prefix;
        next();
    }, router);
}

// Берём шаблон Express, чтобы /cars/1 и /cars/2 попали в одну серию.
function httpFields(req: IncomingMessage, res: ServerResponse) {
    const { route } = req as Request;
    const prefix = (res as Response).locals.routePrefix ?? '';
    return {
        method: req.method,
        route: typeof route?.path === 'string'
            ? (prefix + route.path).replace(/\/$/, '') || '/'
            : 'unmatched',
        status: res.statusCode,
        healthcheck: req.headers['user-agent'] === 'vela-healthcheck'
    };
}

const httpLogger = pinoHttp({
    genReqId(req, res) {
        const upstream = req.headers['x-request-id'];
        const id = req.url === '/internal/payments/status' && typeof upstream === 'string'
            && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(upstream)
            ? upstream : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
    },
    customProps: req => ({ request_id: req.id }),
    customSuccessObject: (req, res, fields) => ({ ...fields, ...httpFields(req, res) }),
    customErrorObject: (req, res, _error, fields) => ({ ...fields, ...httpFields(req, res) }),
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
});
app.use(httpLogger);
app.use(express.json());
app.use(cookieParser());

app.get('/openapi.json', (_req, res) => {
    res.json(openapiDocument);
});

app.use('/docs',
    swaggerUi.serve,
    swaggerUi.setup(openapiDocument)
);

mount('/reviews', reviewsRouter);

mount('/audit', auditRouter);

mount('/cars', carsRouter);

mount('/users', userRouter);

mount('/auth', authUsers)

mount('/rentals', rentalsRouter)

mount('/payments', paymentRouter)

mount('/internal', internalRouter);

mount('/extras', extraRouter);

app.use((req, res) => {
    return sendError(res, 404, 'Route not found');
});

app.use(errorHandler);

app.listen(3000, () => {
    console.log('Server started on http://localhost:3000');
});

async function checkPayments() {
    try {
        await reconcilePayments(httpLogger.logger);
    } catch {
        httpLogger.logger.error({ event: 'payment.reconciliation_unavailable' });
    } finally {
        setTimeout(checkPayments, 60000).unref();
    }
}

setTimeout(checkPayments, 60000).unref();
