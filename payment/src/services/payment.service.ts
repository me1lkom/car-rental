import type { CreatePaymentData } from '../schemas/payments.schema.js'
import { 
    createYooKassaPayment, 
    checkPaymentStatusYooKassa 
} from '../clients/yookassa.client.js';

export async function createPayment(data: CreatePaymentData) {

    const payload = {
        "amount": {
            "value": data.amount.toFixed(2),
            "currency": 'RUB'
        },
        "capture": true,
        "confirmation": {
            "type": "redirect",
            "return_url": data.return_url
        },
        "description": `Оплата аренды №${data.rental_id}`,
        metadata: {
            rental_id: String(data.rental_id),
            payment_id: String(data.payment_id)
        }
    }

    const payment = await createYooKassaPayment(
        payload,
        data.idempotency_key
    );

    return paymentDetails(payment);
}

function paymentDetails(payment: Awaited<ReturnType<typeof createYooKassaPayment>>) {
    return {
        payment_id: Number(payment.metadata.payment_id),
        rental_id: Number(payment.metadata.rental_id),
        amount: payment.amount.value,
        currency: payment.amount.currency,
        external_payment_id: payment.id,
        status: payment.status,
        confirmation_url: payment.confirmation?.confirmation_url ?? null
    };
}

export async function checkPaymentStatus(id: string) {
    const payment = await checkPaymentStatusYooKassa(id);
    return payment ? paymentDetails(payment) : null;
}
