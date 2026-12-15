import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { NavBar } from '../components/admin/NavBar';
import { $host } from '../http';

const money = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const grid = 'items-center gap-3 px-4 md:grid-cols-[minmax(0,1fr)_210px_120px_72px_130px]';
const action = 'flex h-8 w-8 items-center justify-center rounded-md text-[#274C77] hover:bg-slate-100';

const Partners = () => {
    const [rows, setRows] = useState(null);
    const [failed, setFailed] = useState(false);
    const [edit, setEdit] = useState(null);
    const [saving, setSaving] = useState(false);

    const load = useCallback(async signal => {
        setFailed(false);
        try {
            const { data } = await $host.get('api/auth/partners', { signal });
            if (!signal?.aborted) setRows(data);
        } catch {
            if (!signal?.aborted) setFailed(true);
        }
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        load(controller.signal);
        return () => controller.abort();
    }, [load]);

    const save = async event => {
        event.preventDefault();
        if (saving) return;
        setSaving(true);
        try {
            await $host.put(`api/auth/clientUpdate/${edit.id}`, { lastSettlementDate: edit.date || null });
            setEdit(null);
            await load();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Не удалось сохранить дату расчёта');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="min-h-screen bg-[#FAFBFD]">
            <NavBar />
            <main className="mx-auto max-w-6xl space-y-2 px-3 py-4 text-sm text-slate-700 md:px-6 md:py-6">
                {failed ? (
                    <div className="text-center">Не удалось загрузить расчёты. <button className="underline" onClick={() => load()}>Повторить</button></div>
                ) : !rows ? <p>Загрузка…</p> : !rows.length ? <p>Партнёров и сотрудников пока нет</p> : (
                    <>
                        <div className={`${grid} hidden pb-1 text-right text-xs text-slate-500 md:grid`}>
                            <span className="text-left">ФИО</span>
                            <span className="text-left">Последний расчёт</span>
                            <span>Баланс</span><span>Заказов</span><span>Сумма заказов</span>
                        </div>
                        {rows.map(row => (
                            <section key={row.id} className={`${grid} grid rounded-xl border border-slate-200 bg-white py-3 tabular-nums`}>
                                <div className="min-w-0">
                                    <div className="break-words font-semibold text-slate-800">{row.FIO || row.phone || 'Без имени'}</div>
                                    <div className="text-xs text-slate-500">{row.role === 'WORKER' ? 'Сотрудник' : 'Партнёр'}</div>
                                </div>
                                {edit?.id === row.id ? (
                                    <form onSubmit={save} className="flex items-center gap-1">
                                        <input aria-label="Последний расчёт" type="date" disabled={saving} value={edit.date}
                                            onChange={event => setEdit({ ...edit, date: event.target.value })}
                                            className="h-9 min-w-0 flex-1 rounded-md border border-slate-200 px-1" />
                                        <button disabled={saving} className={action} aria-label="Сохранить дату"><i className="bi bi-check-lg" /></button>
                                        <button disabled={saving} type="button" className={action} aria-label="Отменить" onClick={() => setEdit(null)}><i className="bi bi-x-lg" /></button>
                                    </form>
                                ) : (
                                    <div className="flex items-center gap-2">
                                        <span className="mr-auto text-xs text-slate-500 md:hidden">Последний расчёт</span>
                                        {row.lastSettlementDate ? row.lastSettlementDate.split('-').reverse().join('.') : 'Без расчёта'}
                                        <button className={action} disabled={saving} aria-label="Изменить дату расчёта"
                                            onClick={() => setEdit({ id: row.id, date: row.lastSettlementDate || '' })}>
                                            <i className="bi bi-pencil" />
                                        </button>
                                    </div>
                                )}
                                <div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-3 md:contents">
                                    <div className="font-semibold text-[#274C77] md:text-right"><span className="block text-xs font-normal text-slate-500 md:hidden">Баланс</span>{money.format(row.balance)} р</div>
                                    <div className="text-right"><span className="block text-xs text-slate-500 md:hidden">Заказов</span><span className="whitespace-nowrap" title="В скобках — заказы с указанной выплатой">{row.orderCount} ({row.rewardCount})</span></div>
                                    <div className="text-right"><span className="block text-xs text-slate-500 md:hidden">Сумма заказов</span>{money.format(row.orderSum)} р</div>
                                </div>
                            </section>
                        ))}
                    </>
                )}
            </main>
        </div>
    );
};

export default Partners;
