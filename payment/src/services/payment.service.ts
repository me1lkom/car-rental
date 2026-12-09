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

    return {
        payment_id: data.payment_id,
        external_payment_id: payment.id,
        status: payment.status,
        confirmation_url: payment.confirmation?.confirmation_url ?? null
    }

}

export async function checkPaymentStatus(id: string) {
    const result = await checkPaymentStatusYooKassa(id);

    if (!result) {
        return null
    }

    return {
        external_payment_id: result.id,
        status: result.status
    }
}