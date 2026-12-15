export const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Minsk' });
export const expenseDay = expense => expense.expenseDate || new Date(expense.createdAt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Minsk' });
export const formatDate = value => value ? value.slice(0, 10).split('-').reverse().join('.') : '—';
export const formatMoney = value => Number(value || 0).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const totalCents = expenses => expenses.reduce((sum, expense) => sum + Math.round(Number(expense.amount) * 100), 0);

export const shiftMonth = (month, offset) => {
    const [year, value] = month.split('-').map(Number);
    return new Date(Date.UTC(year, value - 1 + offset, 1)).toISOString().slice(0, 7);
};

export const getExpenseRange = (month, period) => {
    if (period === 'all') return {};
    const [year, value] = month.split('-').map(Number);
    if (period === '12') return { from: `${year}-01-01`, to: `${year}-12-31` };
    return {
        from: `${month}-01`,
        to: new Date(Date.UTC(year, value - 1 + Number(period), 0)).toISOString().slice(0, 10)
    };
};

const monthNames = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

export const expensePeriodLabel = (month, period, withYear = false) => {
    if (period === 'all') return 'Всё время';
    const [year, value] = month.split('-');
    if (period === '12') return year;
    const start = monthNames[Number(value) - 1];
    if (period === '1') return `${start}${withYear ? ` ${year}` : ''}`;
    const [endYear, endMonth] = shiftMonth(month, Number(period) - 1).split('-');
    const end = monthNames[Number(endMonth) - 1];
    return year === endYear
        ? `${start} — ${end}${withYear ? ` ${year}` : ''}`
        : `${start} ${year} — ${end} ${endYear}`;
};

export const normalizeExpenseAmount = value => {
    const text = String(value).trim().replace(',', '.');
    if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
    const [whole, fraction = ''] = text.split('.');
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    if (!Number.isSafeInteger(cents) || cents <= 0 || cents > 999999999999) return null;
    return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
};

export const expenseRangeLabel = (range, expenses = []) => {
    const days = expenses.map(expenseDay).filter(Boolean).sort();
    const from = range.from || days[0];
    const to = range.to || days[days.length - 1];
    if (!from || !to) return '—';
    const label = day => new Date(`${day}T12:00:00Z`).toLocaleDateString('ru-RU', {
        day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
    }).replace(/ г\.$/, '');
    return `${label(from)} - ${label(to)}`;
};

export const expenseShortPeriodLabel = (month, period) => {
    if (period === 'all') return 'Всё время';
    if (period === '12') return month.slice(0, 4);
    const label = value => {
        const date = new Date(`${value}-01T12:00:00Z`);
        const name = date.toLocaleDateString('ru-RU', { month: 'short', timeZone: 'UTC' }).replace('.', '');
        return `${name} ${value.slice(2, 4)}`;
    };
    return period === '1' ? label(month) : `${label(month)} — ${label(shiftMonth(month, Number(period) - 1))}`;
};
