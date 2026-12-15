import { HttpError } from '../middleware/error-handler.js';

// Таймаут действует и при чтении тела ответа.
export async function request(url: string, options: RequestInit, readJson = false) {
    try {
        const response = await fetch(url, options);
        const data: unknown = readJson && response.ok ? await response.json() : null;
        return { status: response.status, ok: response.ok, data };
    } catch (error) {
        if (options.signal?.aborted || (error instanceof Error && error.name === 'TimeoutError')) {
            throw new HttpError(504, 'Upstream timeout');
        }
        throw new HttpError(502, 'Invalid upstream response');
    }
}
