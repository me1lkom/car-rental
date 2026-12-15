import { request } from './request.js';
import { HttpError } from '../middleware/error-handler.js';
import { getBackendConfig } from '../config/backend.config.js';

type PaymentStatusData = {
    payment_id: number;
    rental_id: number;
    external_payment_id: string;
    status: 'succeeded' | 'canceled';
    amount: string;
    currency: string;
};

export async function sendPaymentStatus(data: PaymentStatusData, requestId: string) {

    const { backendUrl, token } = getBackendConfig();

    const response = await request(
        `${backendUrl}/internal/payments/status`,
        {
            method: 'POST',

            headers: {
                'Authorization': `Bearer ${token}`,
                'X-Request-Id': requestId,
                'Content-Type': 'application/json'
            },

            body: JSON.stringify(data),

            signal: AbortSignal.timeout(10000)
        }
    );

    if (response.status !== 200) {
        throw new HttpError(502, 'Backend service error');
    }
}