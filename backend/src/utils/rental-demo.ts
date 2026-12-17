export function canUseRentalDemo(role: string | null): boolean {
    return role === 'admin' && process.env.RENTAL_DEMO_MODE === 'true'
        && process.env.NODE_ENV !== 'production';
}
