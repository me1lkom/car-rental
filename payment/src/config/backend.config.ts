export function getBackendConfig() {
    const backendUrl = process.env.BACKEND_SERVICE_URL;
    const token = process.env.INTERNAL_SERVICE_TOKEN;

    if (!backendUrl || !token) {
        throw new Error('Invalid backend service configuration');
    }

    return {
        backendUrl,
        token,
    };
}