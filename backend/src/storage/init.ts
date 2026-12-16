import 'dotenv/config';
import { initializeBucket, publicUrl } from './s3.js';

const url = new URL(publicUrl('cars/check.webp'));
if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Invalid S3_PUBLIC_URL');
}
await initializeBucket(process.env.S3_BUCKET || 'car-rental-public', 'cars/');
console.info('Photo bucket ready');
