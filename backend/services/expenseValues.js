const TIME_ZONE = 'Europe/Minsk';
const fail = message => { throw Object.assign(new Error(message), { status: 400 }); };
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: TIME_ZONE });

function expenseDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('Укажите корректную дату расхода');
    const date = new Date(`${value}T00:00:00Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) fail('Укажите корректную дату расхода');
    return value;
}

function amountInCents(value) {
    if (!['string', 'number'].includes(typeof value)) fail('Укажите сумму больше 0 с точностью до копейки');
    const text = String(value).trim().replace(',', '.');
    if (!/^\d+(?:\.\d{1,2})?$/.test(text)) fail('Укажите сумму больше 0 с точностью до копейки');
    const [whole, fraction = ''] = text.split('.');
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    if (!Number.isSafeInteger(cents) || cents <= 0 || cents > 999999999999) fail('Сумма должна быть от 0,01 до 9 999 999 999,99 р');
    return cents;
}

function amount(value) {
    const cents = amountInCents(value);
    return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

function rangeDate(value) {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return expenseDate(value);
    // Старые клиенты передают границы периода в ISO с временем.
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value)) fail('Некорректный период');
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) fail('Некорректный период');
    return date.toLocaleDateString('sv-SE', { timeZone: TIME_ZONE });
}

function title(value) {
    if (value == null) return null;
    if (typeof value !== 'string' || value.trim().length > 200) fail('Заметка не должна превышать 200 символов');
    return value.trim() || null;
}

module.exports = { today, expenseDate, amount, amountInCents, rangeDate, title };
