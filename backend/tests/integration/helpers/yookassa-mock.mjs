// Загружается только в тестовом контейнере payment. Внешние запросы не выполняются.
import { randomUUID } from 'node:crypto';

const payments = new Map();
const localFetch = globalThis.fetch;

globalThis.fetch = async (url, opts) => {
    if (url.startsWith('http://backend-test:3000/')) return localFetch(url, opts);
    if (!url.startsWith('https://api.yookassa.ru/v3/payments')) throw Error('Unexpected request');
    if (opts.method === 'POST') {
        const { metadata, amount } = JSON.parse(opts.body);
        const id = randomUUID();
        const data = {
            id, metadata, amount, status: 'pending',
            confirmation: { confirmation_url: 'https://example.com/pay' }
        };
        payments.set(id, data);
        return Response.json(data);
    }
    const data = payments.get(url.split('/').pop());
    return data ? Response.json({ ...data, status: 'succeeded' }) : new Response(null, { status: 404 });
};
