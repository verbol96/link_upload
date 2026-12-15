import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { NavBar } from '../components/admin/NavBar';
import { $host } from '../http';
import { EXPENSE_CATEGORIES } from '../lib/expenseCategories';
import { expenseDay, expensePeriodLabel, expenseShortPeriodLabel, expenseRangeLabel, formatDate, formatMoney, getExpenseRange, shiftMonth, today, totalCents } from '../lib/expenseUtils';
import { ExpenseForm } from '../components/expenses/ExpenseForm';
import { ExpenseTrend } from '../components/expenses/ExpenseTrend';
import { Popover, PopoverTrigger, PopoverContent } from '../ui/popover';
import './Expenses.css';

const PAGE_SIZE = 10;
const controlClass = 'expenses-filter';
const iconClass = 'expenses-icon-button';
const groups = [{ value: 'all', label: 'Все' }, { value: 'production', label: 'Производственные' }, { value: 'admin', label: 'Административные' }];

const Expenses = () => {
    const [month, setMonth] = useState(() => today().slice(0, 7));
    const [period, setPeriod] = useState('1');
    const [group, setGroup] = useState('all');
    const [category, setCategory] = useState('all');
    const [sort, setSort] = useState('date_desc');
    const [mobileView, setMobileView] = useState('list');
    const [expenseMenu, setExpenseMenu] = useState(null);
    const [expenses, setExpenses] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [reload, setReload] = useState(0);
    const [form, setForm] = useState(null);
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const [deletingId, setDeletingId] = useState(null);
    const deleting = useRef(false);
    const range = useMemo(() => getExpenseRange(month, period), [month, period]);

    useEffect(() => {
        let active = true;
        const controller = new AbortController();
        setLoading(true);
        setError('');
        setExpenses([]);
        setVisibleCount(PAGE_SIZE);
        $host.get('api/expense/getAll', { params: range, signal: controller.signal })
            .then(({ data }) => {
                if (!Array.isArray(data)) throw new Error('Некорректный ответ сервера');
                if (active) setExpenses(data);
            })
            .catch(err => { if (active) setError(err.response?.data?.error || 'Не удалось загрузить расходы. Попробуйте ещё раз'); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; controller.abort(); };
    }, [range, reload]);

    useEffect(() => { setVisibleCount(PAGE_SIZE); }, [group, category, sort]);

    const groupExpenses = useMemo(() => expenses.filter(item => group === 'all' || EXPENSE_CATEGORIES[item.category]?.group === group), [expenses, group]);
    const filtered = useMemo(() => groupExpenses.filter(item => category === 'all' || item.category === category), [groupExpenses, category]);
    const sorted = useMemo(() => [...filtered].sort((a, b) => {
        if (sort === 'amount_desc') return Number(b.amount) - Number(a.amount);
        if (sort === 'amount_asc') return Number(a.amount) - Number(b.amount);
        const byDate = expenseDay(a).localeCompare(expenseDay(b)) || String(a.createdAt).localeCompare(String(b.createdAt));
        return sort === 'date_asc' ? byDate : -byDate;
    }), [filtered, sort]);
    const total = totalCents(filtered) / 100;
    const production = totalCents(filtered.filter(item => EXPENSE_CATEGORIES[item.category]?.group === 'production')) / 100;
    const admin = totalCents(filtered.filter(item => EXPENSE_CATEGORIES[item.category]?.group === 'admin')) / 100;
    const distribution = useMemo(() => {
        const sums = new Map();
        groupExpenses.forEach(item => sums.set(item.category, (sums.get(item.category) || 0) + Math.round(Number(item.amount) * 100)));
        return [...sums].sort((a, b) => b[1] - a[1]);
    }, [groupExpenses]);
    const distributionTotal = totalCents(groupExpenses);
    const hasFilters = group !== 'all' || category !== 'all' || sort !== 'date_desc';
    const resetFilters = () => { setGroup('all'); setCategory('all'); setSort('date_desc'); };
    const periodLabel = period === 'all' && (loading || error) ? '—' : expenseRangeLabel(range, expenses);
    const hasPeriod = period !== '1' || month !== today().slice(0, 7);
    const resetPeriod = () => { setPeriod('1'); setMonth(today().slice(0, 7)); };
    const pickerLabel = expensePeriodLabel(month, period);
    const year = Number(month.slice(0, 4));
    const currentYear = Number(today().slice(0, 4));
    const years = [...new Set([year, ...Array.from({ length: 12 }, (_, index) => currentYear + 1 - index)])].sort((a, b) => b - a);
    const shiftPeriod = offset => setMonth(value => shiftMonth(value, offset * Number(period)));

    const saved = (expense, edit) => {
        const day = expenseDay(expense);
        const outside = (range.from && day < range.from) || (range.to && day > range.to);
        toast.success(edit ? 'Расход обновлён' : 'Расход добавлен', outside ? { description: 'Дата расхода вне выбранного периода' } : undefined);
        setReload(value => value + 1);
    };
    const remove = async expense => {
        if (deleting.current || !window.confirm(`Удалить расход «${expense.title || EXPENSE_CATEGORIES[expense.category]?.name || expense.category}» на ${formatMoney(expense.amount)} р?`)) return;
        deleting.current = true;
        setDeletingId(expense.id);
        try {
            await $host.delete(`api/expense/delete/${expense.id}`);
            toast.success('Расход удалён');
            setReload(value => value + 1);
        } catch (err) { toast.error(err.response?.data?.error || 'Не удалось удалить расход'); }
        finally { deleting.current = false; setDeletingId(null); }
    };
    const actions = expense => (
        <div className="expenses-row-actions">
            <button type="button" className={iconClass} onClick={() => setForm({ mode: 'edit', expense })} title="Редактировать расход" aria-label={`Редактировать расход ${expense.title || expense.category}`}><i className="bi bi-pencil" aria-hidden="true" /></button>
            <button type="button" className={`${iconClass} expenses-icon-button--danger`} onClick={() => remove(expense)} disabled={deletingId === expense.id} title="Удалить расход" aria-label={`Удалить расход ${expense.title || expense.category}`}><i className="bi bi-trash3" aria-hidden="true" /></button>
        </div>
    );

    return (
        <div className="expenses-page">
            <NavBar />
            <main className="expenses-shell">
                <header className="expenses-overview">
                    <h1 className="sr-only">Расходы</h1>
                    <div className="expenses-metrics" aria-live="polite">
                        <div className="expenses-summary-caption">{period === '1' ? `Расходы за ${new Date(`${month}-01T12:00:00Z`).toLocaleDateString('ru-RU', { month: 'long', timeZone: 'UTC' })}` : 'Расходы за период'}</div>
                        <div className="expenses-metric expenses-metric--main"><strong aria-label="Общие расходы" data-testid="period-total">{loading || error ? '—' : `${formatMoney(total)} р`}</strong></div>
                        <div className="expenses-metric-details"><div className="expenses-metric expenses-metric--production"><span className="expenses-metric-word">Производственные</span><i className="bi bi-gear expenses-metric-icon" aria-label="Производственные" title="Производственные" /><b data-testid="production-total">{loading || error ? '—' : `${formatMoney(production)} р`}</b></div>
                        <div className="expenses-metric expenses-metric--admin"><span className="expenses-metric-word">Административные</span><i className="bi bi-building expenses-metric-icon" aria-label="Административные" title="Административные" /><b data-testid="admin-total">{loading || error ? '—' : `${formatMoney(admin)} р`}</b></div></div>
                    </div>
                    <ExpenseTrend reload={reload} />
                    <button type="button" onClick={() => setForm({ mode: 'add' })} className="expenses-add" aria-label="Добавить расход"><i className="bi bi-plus-lg expenses-add-desktop-icon" aria-hidden="true" /><i className="bi bi-plus-lg expenses-add-mobile-icon" aria-hidden="true" /><span>Добавить</span></button>
                </header>

                <section aria-label="Период расходов" className="expenses-period-toolbar">
                    {period !== 'all' && (
                        <div className="expenses-period-picker">
                            <button type="button" className={iconClass} onClick={() => shiftPeriod(-1)} aria-label="Предыдущий период" title="Предыдущий период"><i className="bi bi-chevron-left" aria-hidden="true" /></button>
                            {period === '12' ? (
                                <select aria-label="Год расходов" value={year} onChange={event => setMonth(value => `${event.target.value}-${value.slice(5)}`)} className="expenses-year-picker">
                                    {years.map(value => <option key={value} value={value}>{value}</option>)}
                                </select>
                            ) : (
                                <label className="expenses-month-picker">
                                    <span className="expenses-picker-full" data-testid="period-picker-label" aria-hidden="true">{pickerLabel}</span><span className="expenses-picker-short" aria-hidden="true">{expenseShortPeriodLabel(month, period)}</span>
                                    <input type="month" aria-label="Месяц расходов" title="Выбрать месяц" onClick={event => event.currentTarget.showPicker?.()} value={month} onChange={event => { if (event.target.value) setMonth(event.target.value); }} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
                                </label>
                            )}
                            <button type="button" className={iconClass} onClick={() => shiftPeriod(1)} aria-label="Следующий период" title="Следующий период"><i className="bi bi-chevron-right" aria-hidden="true" /></button>
                        </div>
                    )}
                    <div className="expenses-current-period">{periodLabel}</div>
                    <select aria-label="Длительность периода" value={period} onChange={event => setPeriod(event.target.value)} className="expenses-filter expenses-range-select">
                        {[['1', 'Месяц'], ['3', '3 месяца'], ['6', '6 месяцев'], ['12', 'Год'], ['all', 'Всё время']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                    <button type="button" className={iconClass} onClick={resetPeriod} disabled={!hasPeriod} aria-label="Сбросить период" title="Сбросить период"><i className="bi bi-arrow-counterclockwise" aria-hidden="true" /></button>
                </section>

                <div className="expenses-workspace" data-mobile-view={mobileView}>
                <section aria-label="Журнал" className="expenses-ledger">
                    <div className="expenses-filters">
                        <button type="button" className="expenses-mobile-group-cycle" onClick={() => { setGroup(groups[(groups.findIndex(item => item.value === group) + 1) % groups.length].value); setCategory('all'); }} aria-label={`Группа расходов: ${groups.find(item => item.value === group).label}. Переключить`} title={groups.find(item => item.value === group).label}>
                            <i className={`bi ${group === 'production' ? 'bi-gear' : group === 'admin' ? 'bi-building' : 'bi-collection'}`} aria-hidden="true" />
                            <span>{group === 'production' ? 'Произв.' : group === 'admin' ? 'Админ.' : 'Все'}</span>
                        </button>
                        <select aria-label="Группа расходов" value={group} onChange={event => { setGroup(event.target.value); setCategory('all'); }} className={`${controlClass} expenses-group-select w-[160px] shrink-0`}>
                            {groups.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </select>
                        <button type="button" className="expenses-view-toggle" onClick={() => setMobileView(value => value === 'list' ? 'chart' : 'list')} aria-label={mobileView === 'list' ? 'Показать график категорий' : 'Показать список расходов'} title={mobileView === 'list' ? 'Показать график категорий' : 'Показать список расходов'}><i className={`bi ${mobileView === 'list' ? 'bi-list-ul' : 'bi-bar-chart'}`} aria-hidden="true" /><span>{mobileView === 'list' ? 'Список' : 'График'}</span></button>
                        <select aria-label="Категория расходов" value={category} onChange={event => setCategory(event.target.value)} className={`${controlClass} expenses-category-select w-[160px] min-w-[120px] flex-1`}>
                            <option value="all">Все категории</option>
                            {Object.entries(EXPENSE_CATEGORIES).filter(([, item]) => group === 'all' || item.group === group).map(([key, item]) => <option key={key} value={key}>{item.name}</option>)}
                        </select>
                        <div className="expenses-sort-control"><i className={`bi ${sort.startsWith('amount') ? 'bi-sort-numeric-down' : 'bi-sort-down'}`} aria-hidden="true" />
                        <select aria-label="Сортировка расходов" value={sort} onChange={event => setSort(event.target.value)} className={`${controlClass} w-[145px] shrink-0`}>
                            <option value="date_desc">Сначала новые</option><option value="date_asc">Сначала старые</option><option value="amount_desc">Сумма ↓</option><option value="amount_asc">Сумма ↑</option>
                        </select>
                        </div>
                        <button type="button" onClick={resetFilters} disabled={!hasFilters} title="Сбросить фильтры" aria-label="Сбросить фильтры" className={`${iconClass} expenses-reset`}><i className="bi bi-arrow-counterclockwise" aria-hidden="true" /></button>
                    </div>

                    <div className="expenses-results">
                    {loading ? (
                        <div role="status" aria-label="Загрузка расходов" className="space-y-4 px-4 py-6">{[1, 2, 3, 4].map(item => <div key={item} className="h-4 animate-pulse rounded bg-slate-100" />)}</div>
                    ) : error ? (
                        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 bg-red-50 px-4 py-5 text-sm text-red-800"><span>{error}</span><button type="button" onClick={() => setReload(value => value + 1)} className="rounded-md border border-red-200 bg-white px-3 py-2 font-medium hover:bg-red-100">Повторить</button></div>
                    ) : !filtered.length ? (
                        <div className="px-4 py-14 text-center"><p className="mb-2 text-sm font-medium">{expenses.length ? 'По вашим фильтрам ничего не найдено' : 'За этот период расходов пока нет'}</p><button type="button" onClick={expenses.length ? resetFilters : () => setForm({ mode: 'add' })} className="text-sm text-[#274C77] underline underline-offset-4">{expenses.length ? 'Сбросить фильтры' : 'Добавить расход'}</button></div>
                    ) : (
                        <>
                            <div className="hidden overflow-x-auto md:block">
                                <table className="expenses-table">
                                    <caption className="sr-only">Расходы за выбранный период</caption>
                                    <colgroup><col className="w-[100px]" /><col className="w-[140px]" /><col /><col className="w-[104px]" /><col className="w-[88px]" /></colgroup>
                                    <thead className="sr-only"><tr><th className="px-4 py-2.5 font-medium" scope="col">Дата</th><th className="px-3 py-2.5 font-medium" scope="col">Категория</th><th className="px-3 py-2.5 font-medium" scope="col">Заметка</th><th className="px-3 py-2.5 text-right font-medium" scope="col">Сумма, р</th><th scope="col"><span className="sr-only">Действия</span></th></tr></thead>
                                    <tbody>{sorted.slice(0, visibleCount).map(expense => <tr key={expense.id} className="expenses-table-row"><td className="expenses-date-cell">{formatDate(expenseDay(expense))}</td><td className="px-3 py-2"><span className="expenses-category-label block truncate" data-group={EXPENSE_CATEGORIES[expense.category]?.group} title={EXPENSE_CATEGORIES[expense.category]?.name || expense.category}>{EXPENSE_CATEGORIES[expense.category]?.name || expense.category}</span></td><td className="px-3 py-2"><span className="block truncate text-slate-600" title={expense.title || ''}>{expense.title || '—'}</span></td><td className="expenses-amount-cell">{formatMoney(expense.amount)}</td><td className="px-2 py-1">{actions(expense)}</td></tr>)}</tbody>
                                </table>
                            </div>
                            <ul className="expenses-mobile-list md:hidden">{sorted.slice(0, visibleCount).map((expense, index) => {
                                const item = EXPENSE_CATEGORIES[expense.category];
                                const color = item?.color || '#65788d';
                                const day = expenseDay(expense);
                                const showDate = index === 0 || day !== expenseDay(sorted[index - 1]);
                                const dateLabel = new Date(`${day}T12:00:00Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', ...(period === '12' || period === 'all' ? { year: 'numeric' } : {}), timeZone: 'UTC' });
                                return <li key={expense.id} className="expenses-mobile-entry">
                                    {showDate && <div className="expenses-mobile-day">{dateLabel}</div>}
                                    <div className="expenses-mobile-row">
                                    <span className="expenses-mobile-icon" style={{ color, backgroundColor: `${color}18` }}><i className={`bi ${item?.icon || 'bi-three-dots'}`} aria-hidden="true" /></span>
                                    <div className="expenses-mobile-copy"><span className="expenses-mobile-name">{item?.name || expense.category}</span><span className="expenses-mobile-note" title={expense.title || undefined}>{expense.title || '—'}</span></div>
                                    <strong className="expenses-mobile-amount">{Number(expense.amount).toLocaleString('ru-RU', { maximumFractionDigits: 2 })}<small> р</small></strong>
                                    <Popover open={expenseMenu === expense.id} onOpenChange={open => setExpenseMenu(open ? expense.id : null)}>
                                        <PopoverTrigger asChild><button type="button" className="expenses-mobile-more" aria-label={`Действия расхода ${expense.title || item?.name || expense.category}`}><i className="bi bi-three-dots" aria-hidden="true" /></button></PopoverTrigger>
                                        <PopoverContent align="end" className="expenses-action-menu">
                                            <button type="button" onClick={() => { setExpenseMenu(null); setForm({ mode: 'edit', expense }); }}><i className="bi bi-pencil" aria-hidden="true" />Редактировать</button>
                                            <button type="button" disabled={deletingId === expense.id} onClick={() => { setExpenseMenu(null); remove(expense); }}><i className="bi bi-trash3" aria-hidden="true" />Удалить</button>
                                        </PopoverContent>
                                    </Popover>
                                    </div>
                                </li>;
                            })}</ul>
                            <div className="expenses-list-footer">
                                <span>Показано {Math.min(visibleCount, filtered.length)} из {filtered.length}</span>
                                {visibleCount < filtered.length && <div className="flex items-center gap-3">
                                    <button type="button" onClick={() => setVisibleCount(value => value + PAGE_SIZE)} className="expenses-more-button">Показать ещё {PAGE_SIZE}</button>
                                    <button type="button" onClick={() => setVisibleCount(filtered.length)} className="expenses-more-button">Показать все</button>
                                </div>}
                            </div>
                        </>
                    )}
                    </div>
                </section>

                <aside aria-label="Расходы по категориям" className="expenses-breakdown">
                    {loading ? <div role="status" aria-label="Загрузка категорий" className="space-y-5 py-2">{[1, 2, 3, 4].map(item => <div key={item} className="h-5 animate-pulse rounded bg-slate-100" />)}</div>
                        : error ? <p className="text-xs text-slate-500">Данные недоступны</p>
                        : !distribution.length ? <p className="text-xs text-slate-500">За этот период расходов пока нет</p>
                        : <div className="expenses-category-list">{distribution.map(([key, cents]) => {
                            const item = EXPENSE_CATEGORIES[key];
                            const percent = distributionTotal ? cents / distributionTotal * 100 : 0;
                            return <button key={key} type="button" onClick={() => setCategory(previous => previous === key ? 'all' : key)} aria-pressed={category === key} className="expenses-category-button" data-group={item?.group}>
                                <span className="expenses-category-name" title={item?.name || key}>{item?.name || key}</span>
                                <span className="expenses-category-track"><span className="expenses-category-fill" style={{ width: `${percent}%` }} /></span>
                                <span className="expenses-category-amount">{formatMoney(cents / 100)} р</span>
                                <span className="expenses-category-percent">{Math.round(percent)}%</span>
                            </button>;
                        })}</div>}
                </aside>
                </div>
            </main>
            <ExpenseForm mode={form?.mode} expense={form?.expense} onClose={() => setForm(null)} onSaved={saved} />
        </div>
    );
};

export default Expenses;
