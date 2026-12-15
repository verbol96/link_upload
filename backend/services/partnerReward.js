function normalizePartnerReward(value) {
    if (value === null) return null;
    if (!['string', 'number'].includes(typeof value)) throw Object.assign(new Error('Некорректная сумма вознаграждения'), { status: 400 });
    const text = String(value).trim().replace(',', '.');
    const [whole, fraction = ''] = text.split('.');
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    if (!/^\d+(?:\.\d{1,2})?$/.test(text) || !Number.isSafeInteger(cents) || cents < 0 || cents > 999999999999) {
        throw Object.assign(new Error('Укажите сумму от 0 с точностью до копейки'), { status: 400 });
    }
    return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}
module.exports = { normalizePartnerReward };

function mergedPartnerReward(main, joined, settlementDate) {
    if (main.partnerReward == null && joined.partnerReward == null) return undefined;
    if (main.userId !== joined.userId) {
        if (Number(joined.partnerReward || 0) > 0) throw Object.assign(new Error('Нельзя перенести вознаграждение в заказ другого партнёра'), { status: 409 });
        return undefined;
    }
    if (settlementDate) {
        const before = order => new Date(order.createdAt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Minsk' }) < settlementDate;
        if (before(main) !== before(joined) && (Number(main.partnerReward || 0) > 0 || Number(joined.partnerReward || 0) > 0)) {
            throw Object.assign(new Error('Нельзя объединить заказы с вознаграждением из разных расчётных периодов'), { status: 409 });
        }
    }
    const cents = Math.round(Number(main.partnerReward || 0) * 100) + Math.round(Number(joined.partnerReward || 0) * 100);
    return normalizePartnerReward((cents / 100).toFixed(2));
}
module.exports.mergedPartnerReward = mergedPartnerReward;
