import type { YooKassaWebhookData } from '../schemas/webhooks.schema.js';
import { checkPaymentStatusYooKassa } from '../clients/yookassa.client.js';
import { sendPaymentStatus } from '../clients/backend.client.js';


export async function handleYooKassaWebhook(
    data: YooKassaWebhookData, requestId: string
) {
    const payment = await checkPaymentStatusYooKassa(data.object.id);

    if (!payment) {
        return 'not_found';
    }

    if (
        payment.status !== data.object.status ||
        data.event !== `payment.${payment.status}`
    ) {
        return 'status_mismatch';
    }

    if (
        payment.status !== 'succeeded' &&
        payment.status !== 'canceled'
    ) {
        return 'status_mismatch';
    }

    const payload = {
        payment_id: Number(payment.metadata.payment_id),
        rental_id: Number(payment.metadata.rental_id),
        external_payment_id: payment.id,
        status: payment.status,
        amount: payment.amount.value,
        currency: payment.amount.currency
    };

    await sendPaymentStatus(payload, requestId);

    return 'processed';
}