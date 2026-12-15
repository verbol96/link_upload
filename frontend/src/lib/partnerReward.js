export const normalizePartnerReward = value => {
    const text = String(value).trim().replace(',', '.');
    if (!text) return null;
    if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return undefined;
    const [whole, fraction = ''] = text.split('.');
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    if (!Number.isSafeInteger(cents) || cents > 999999999999) return undefined;
    return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
};

export const partnerBalance = (orders, settlementDate) => orders.reduce((sum, order) => {
    if (settlementDate) {
        const created = new Date(order.createdAt);
        if (!Number.isNaN(created.getTime()) && created.toLocaleDateString('sv-SE', { timeZone: 'Europe/Minsk' }) < settlementDate) return sum;
    }
    return sum + Math.round(Number(order.partnerReward || 0) * 100);
}, 0) / 100;
