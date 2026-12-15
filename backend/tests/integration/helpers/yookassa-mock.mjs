// Загружается только в тестовом контейнере payment. Внешние запросы не выполняются.
import { randomUUID } from 'node:crypto';

const payments = new Map();
const keys = new Map();
const localFetch = globalThis.fetch;

globalThis.fetch = async (url, opts) => {
    if (url.startsWith('http://backend-test:3000/')) return localFetch(url, opts);
    if (!url.startsWith('https://api.yookassa.ru/v3/payments')) throw Error('Unexpected request');
    if (opts.method === 'POST') {
        const { metadata, amount } = JSON.parse(opts.body);
        const key = opts.headers['Idempotence-Key'];
        if (!key) throw Error('Missing idempotence key');
        if (keys.has(key)) return Response.json(payments.get(keys.get(key)));
        const id = randomUUID();
        const data = {
            id, metadata, amount, status: 'pending',
            confirmation: { confirmation_url: 'https://example.com/pay' }
        };
        keys.set(key, id);
        payments.set(id, data);
        // Зарезервированные суммы из payments.test.js задают сценарий первого ответа.
        switch (amount.value) {
            case '9101.00':
            case '9102.00': {
                const status = amount.value === '9101.00' ? 'succeeded' : 'canceled';
                const callback = await localFetch('http://backend-test:3000/internal/payments/status', {
                    method: 'POST',
                    headers: { Authorization: 'Bearer ' + process.env.INTERNAL_SERVICE_TOKEN,
                        'Content-Type': 'application/json' },
                    body: JSON.stringify({ payment_id: Number(metadata.payment_id),
                        rental_id: Number(metadata.rental_id), external_payment_id: id,
                        amount: amount.value, currency: amount.currency, status })
                });
                if (!callback.ok) throw Error('Callback failed');
                break;
            }
            case '9103.00': throw new DOMException('Timed out', 'TimeoutError');
            case '9104.00': throw new TypeError('Network failure');
            case '9105.00': return new Response('invalid json');
            case '9106.00': return Response.json({ ...data, amount: { ...amount, value: '1.00' } });
            case '9107.00': data.status = 'succeeded'; break;
            case '9108.00': return Response.json({});
        }
        return Response.json(data);
    }
    const data = payments.get(url.split('/').pop());
    if (!data) return new Response(null, { status: 404 });
    if (data.amount.value === '9110.00') {
        return Response.json({ ...data, status: 'succeeded', amount: { value: '1.00', currency: 'RUB' } });
    }
    const canceled = ['9102.00', '9109.00'].includes(data.amount.value);
    return Response.json({ ...data, status: canceled ? 'canceled' : 'succeeded' });
};
