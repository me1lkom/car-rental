export function getYooKassaConfig() {
    const shopId = process.env.YOOKASSA_SHOP_ID;
    const secretKey = process.env.YOOKASSA_SECRET_KEY;

    if (!shopId || !secretKey) {
        throw new Error('Invalid YooKassa configuration');
    }

    return {
        shopId,
        secretKey,
        apiUrl: 'https://api.yookassa.ru/v3'
    };
}