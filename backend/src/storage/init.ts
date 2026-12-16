import 'dotenv/config';
import { setTimeout as delay } from 'node:timers/promises';
import { initializeBucket, publicUrl } from './s3.js';

const url = new URL(publicUrl('cars/check.webp'));
if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Invalid S3_PUBLIC_URL');
}
// После успешного /health RustFS ещё может отвечать 503 на S3-запросы.
const maxAttempts = 10;
for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
        await initializeBucket(process.env.S3_BUCKET || 'car-rental-public', 'cars/');
        break;
    } catch (error: any) {
        if (error.$metadata?.httpStatusCode !== 503 || attempt === maxAttempts) throw error;
        console.warn('Photo storage not ready (503), retrying', { attempt, maxAttempts });
        await delay(2000);
    }
}
console.info('Photo bucket ready');
