import reviewsRouter from './reviews.routes.js';
import auditRouter from './audit.routes.js';
import carsRouter from './cars.routes.js';
import userRouter from './users.routes.js';
import authUsers from './auth.routes.js';
import rentalsRouter from './rentals.routes.js';
import paymentRouter from './payment.routes.js';
import extraRouter from './extras.routes.js';

export const clientRoutes = [
    ['/reviews', reviewsRouter],
    ['/audit', auditRouter],
    ['/cars', carsRouter],
    ['/users', userRouter],
    ['/auth', authUsers],
    ['/rentals', rentalsRouter],
    ['/payments', paymentRouter],
    ['/extras', extraRouter],
] as const;
