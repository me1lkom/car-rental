export function checkId(value: unknown) {
    if (typeof value !== 'number' && !(typeof value === 'string' && /^[1-9]\d*$/.test(value))) {
        return false;
    }
    const id = Number(value);
    return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : false;
}
