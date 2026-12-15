import { useEffect, useMemo, useState } from 'react';
import { $host } from '../../http';
import { expenseDay, formatMoney, getExpenseRange, shiftMonth, today } from '../../lib/expenseUtils';

const shortMoney = value => new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 }).format(Math.round(value));

export const ExpenseTrend = ({ reload }) => {
    const currentMonth = today().slice(0, 7);
    const months = useMemo(() => Array.from({ length: 6 }, (_, index) => shiftMonth(currentMonth, index - 5)), [currentMonth]);
    const [values, setValues] = useState(null);
    const [error, setError] = useState(false);
    const [retry, setRetry] = useState(0);

    useEffect(() => {
        let active = true;
        const controller = new AbortController();
        setValues(null);
        setError(false);
        $host.get('api/expense/getAll', { params: getExpenseRange(months[0], '6'), signal: controller.signal })
            .then(({ data }) => {
                if (!Array.isArray(data)) throw new Error('Некорректный ответ сервера');
                const sums = months.map(() => 0);
                data.forEach(item => {
                    const index = months.indexOf(expenseDay(item).slice(0, 7));
                    if (index >= 0) sums[index] += Math.round(Number(item.amount) * 100);
                });
                if (active) setValues(sums);
            })
            .catch(() => { if (active) setError(true); });
        return () => { active = false; controller.abort(); };
    }, [months, reload, retry]);

    const maximum = Math.max(1, ...(values || []));
    const points = (values || []).map((value, index) => ({ x: 22 + index * 51.2, y: 50 - value / maximum * 32 }));
    return <section className="expenses-trend" aria-label="Расходы за последние 6 месяцев">
        <h2>Последние 6 месяцев</h2>
        {error ? <button type="button" className="expenses-trend-retry" onClick={() => setRetry(value => value + 1)}>Не удалось загрузить · Повторить</button>
            : !values ? <div role="status" className="expenses-trend-loading">Загрузка…</div>
                : <div className="expenses-trend-chart">
                    <svg viewBox="0 0 300 56" preserveAspectRatio="none" aria-hidden="true">
                        <path d="M22 51 H278" className="expenses-trend-baseline" />
                        <polyline points={points.map(point => `${point.x},${point.y}`).join(' ')} className="expenses-trend-line" />
                        {points.map((point, index) => <g key={months[index]}><circle key={months[index]} cx={point.x} cy={point.y} r="2.5" className="expenses-trend-point"><title>{formatMoney(values[index] / 100)} р</title></circle></g>)}
                    </svg>
                    <div className="expenses-trend-values" aria-hidden="true">{points.map((point, index) => <span key={months[index]} className="expenses-trend-value" style={{ left: `${point.x / 3}%`, top: `${point.y - 15}px` }}>{shortMoney(values[index] / 100)}</span>)}</div>
                    <div className="expenses-trend-labels">{months.map((month, index) => {
                    const date = new Date(`${month}-01T12:00:00Z`);
                    const label = date.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
                    const summary = `${label}: ${formatMoney(values[index] / 100)} р`;
                    return <div key={month} className="expenses-trend-month" title={summary} aria-label={summary}>
                        <span className="expenses-trend-label">{date.toLocaleDateString('ru-RU', { month: 'short', timeZone: 'UTC' }).replace('.', '')}</span>
                    </div>;
                })}</div></div>}
    </section>;
};
