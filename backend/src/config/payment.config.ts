export function getPaymentConfig() {
    const return_url = process.env.PAYMENT_RETURN_URL;
    const payment_service_url = process.env.PAYMENT_SERVICE_URL
    const token = process.env.INTERNAL_SERVICE_TOKEN;

    if (
        !return_url ||
        !payment_service_url || 
        !token
    ) {
        throw new Error(
            'Invalid payment configuration'
        );
    }

    const config = {
        return_url,
        payment_service_url,
        token
    }

    return config;
}