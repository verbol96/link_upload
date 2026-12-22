import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { v4 as uuidv4 } from 'uuid';
import { NavBar } from '../components/admin/NavBar';
import WalletActivity, { WalletGiftEditor, WalletTable, walletRowClass } from '../components/admin/WalletActivity';
import GiftCertificateCard from '../components/gifts/GiftCertificateCard';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { $host } from '../http';

const actions = { credit: 'Начисление', debit: 'Списание', refund: 'Возврат', expiry: 'Сгорание' };
const amountInput = value => {
    const digits = String(value).padStart(3, '0');
    return `${digits.slice(0, -2)},${digits.slice(-2)}`;
};
const formatAmount = value => amountInput(value ?? '0').replace(/\B(?=(\d{3})+,)/g, '\u00a0');
const money = value => formatAmount(value) + ' р';
const selectClass = 'h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800';
const clientColumns = [['ФИО'], ['Телефон'], ['Дата сгорания'], ['Сумма', 'text-right']];
const giftStatuses = { waiting: 'Ожидает оплаты', paid: 'Оплачен', gifted: 'Подарен', cancelled: 'Отменён' };
const date = value => value ? new Date(value).toLocaleDateString('ru-RU', { timeZone: 'Europe/Minsk' }) : '—';

export default function Bonuses() {
    const [params, setParams] = useSearchParams();
    const clientId = params.get('client');
    const showClients = params.get('view') === 'clients' || (!params.has('view') && Boolean(clientId));
    const [search, setSearch] = useState('');
    const [showAll, setShowAll] = useState(false);
    const [kind, setKind] = useState('');
    const [giftTab, setGiftTab] = useState('received');
    const [giftEditor, setGiftEditor] = useState(null);
    const [list, setList] = useState(null);
    const [detail, setDetail] = useState(null);
    const [listError, setListError] = useState(false);
    const [detailError, setDetailError] = useState(false);
    const [form, setForm] = useState(null);
    const [saving, setSaving] = useState(false);
    const [version, setVersion] = useState(0);
    const pending = useRef(false);

    useEffect(() => {
        if (!showClients) return;
        const controller = new AbortController();
        setListError(false);
        setList(null);
        const timer = setTimeout(() => {
            $host.get('api/wallet/clients', {
                params: { zero: showAll ? 'all' : '', search, all: '1' }, signal: controller.signal
            })
                .then(({ data }) => {
                    if (controller.signal.aborted) return;
                    setList(data);
                })
                .catch(() => { if (!controller.signal.aborted) setListError(true); });
        }, 200);
        return () => { clearTimeout(timer); controller.abort(); };
    }, [showClients, showAll, search, version]);

    useEffect(() => {
        if (!clientId) return;
        const controller = new AbortController();
        setDetailError(false);
        $host.get(`api/wallet/clients/${clientId}`, { params: { all: '1', certificates: '1' }, signal: controller.signal })
            .then(({ data }) => { if (!controller.signal.aborted) setDetail(data); })
            .catch(() => { if (!controller.signal.aborted) setDetailError(true); });
        return () => controller.abort();
    }, [clientId, version]);

    const openClient = id => {
        setDetail(null);
        setGiftTab('received');
        const view = showClients ? 'clients' : 'activity';
        setParams(id ? { view, client: id } : { view });
    };
    const openForm = (action, debit) => setForm({
        action, debitId: debit?.id,
        amount: '', comment: '', expiresOn: '', max: debit?.refundable
    });
    const changeForm = patch => setForm(current => ({ ...current, ...patch, id: undefined }));
    const edit = entry => setForm({
        action: 'edit', eventId: entry.id, editableTerms: entry.editableTerms,
        amount: amountInput(entry.cents), expiresOn: entry.expires_on || '', comment: entry.comment || '',
        context: entry.name || entry.phone, actionLabel: actions[entry.kind || entry.action]
    });

    const save = async event => {
        event.preventDefault();
        if (pending.current) return;
        pending.current = true;
        setSaving(true);
        const id = form.id || uuidv4();
        setForm(current => ({ ...current, id }));
        try {
            if (form.action === 'edit') {
                await $host.put(`api/wallet/events/${form.eventId}`, {
                    id, comment: form.comment,
                    ...(form.editableTerms ? { amount: form.amount, expiresOn: form.expiresOn } : {})
                });
            } else {
                await $host.post(`api/wallet/${form.action}`, {
                    id, clientIds: form.action === 'refund' ? [] : [clientId], amount: form.amount, comment: form.comment,
                    ...(form.action === 'credit' && form.expiresOn ? { expiresOn: form.expiresOn } : {}),
                    ...(form.debitId ? { debitId: form.debitId } : {})
                });
            }
            toast.success('Операция сохранена');
            setForm(null);
            setVersion(value => value + 1);
        } catch (error) {
            toast.error(error.response?.data?.message || 'Ответ не получен. Повторите сохранение с теми же данными');
        } finally {
            pending.current = false;
            setSaving(false);
        }
    };

    return (
        <div className="min-h-screen bg-[#FAFBFD] text-slate-800">
            <NavBar />
            <main className="mx-auto max-w-6xl space-y-3 px-3 py-5 sm:px-6 sm:py-8">
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 sm:gap-3">
                    <nav aria-label="Разделы бонусов" className="inline-flex shrink-0 gap-1 rounded-lg bg-slate-100 p-1">
                        {[['activity', 'Действия'], ['clients', 'Клиенты']].map(([view, label]) => {
                            const active = showClients === (view === 'clients');
                            return <button key={view} type="button" aria-pressed={active} onClick={() => setParams({ view })}
                                className={`rounded-md px-3 py-1.5 text-sm font-medium focus-visible:outline-[#274C77] ${active ? 'bg-white text-[#274C77] shadow-sm' : 'text-slate-600 hover:bg-white/60'}`}>{label}</button>;
                        })}
                    </nav>
                    {showClients ? <>
                        <Input className="order-last min-w-0 flex-[1_1_100%] sm:order-none sm:flex-1" aria-label="Поиск клиентов" placeholder="Имя или телефон"
                            value={search} onChange={event => setSearch(event.target.value)} />
                        <div className="ml-auto flex shrink-0 items-center gap-2">
                            <span className="text-xs tabular-nums text-slate-500 sm:text-sm" aria-live="polite">
                                {list ? `${Number(list.total).toLocaleString('ru-RU')} чел.` : '—'}
                            </span>
                            <select className={selectClass} aria-label="Показывать клиентов" value={showAll ? 'all' : 'positive'} onChange={event => setShowAll(event.target.value === 'all')}>
                                <option value="positive">С балансом</option>
                                <option value="all">Все клиенты</option>
                            </select>
                        </div>
                    </> : <select className={`ml-auto ${selectClass}`} aria-label="Тип действия" value={kind} onChange={event => setKind(event.target.value)}>
                        <option value="">Все типы</option>
                        <option value="debit">Списание</option>
                        <option value="credit">Начисление</option>
                        <option value="certificate">Сертификат</option>
                    </select>}
                </div>

                {!showClients ? <WalletActivity money={money} openClient={openClient} refreshKey={version} kind={kind} editEvent={edit} editGift={setGiftEditor} />
                    : listError ? <p className="p-4 text-sm">Не удалось загрузить список. <button className="underline" onClick={() => setVersion(n => n + 1)}>Повторить</button></p>
                    : !list ? <p role="status" className="p-4 text-sm">Загрузка…</p>
                    : <WalletTable columns={clientColumns} label="Таблица клиентов">
                        {!list.items.length && <tr><td colSpan={4} className="p-4 text-slate-500">Клиенты не найдены</td></tr>}
                        {list.items.map(row => <tr key={row.id} className={`${walletRowClass} cursor-pointer focus-within:bg-[#edf3f9]`} onClick={() => openClient(row.id)}>
                            <td><button type="button" className="text-left font-semibold text-[#274C77] hover:underline"
                                onClick={event => { event.stopPropagation(); openClient(row.id); }}>{row.name || 'Без имени'}</button></td>
                            <td className="whitespace-nowrap">{row.phone || '—'}</td>
                            <td className="whitespace-nowrap tabular-nums">{date(row.expiry)}</td>
                            <td className="whitespace-nowrap text-right font-semibold tabular-nums">{money(row.balance)}</td>
                        </tr>)}
                    </WalletTable>}
            </main>

            <Dialog open={Boolean(clientId || form)} onOpenChange={open => {
                if (!open && !saving) {
                    if (form) setForm(null);
                    else openClient(null);
                }
            }}>
                <DialogContent className="max-h-[90dvh] w-[calc(100%-24px)] max-w-2xl overflow-y-auto rounded-xl p-4 sm:p-6">
                    <DialogTitle className="pr-8">{form ? (form.action === 'edit' ? 'Изменить операцию' : actions[form.action]) : detail?.client.name || 'Бонусы клиента'}</DialogTitle>
                    <DialogDescription className="sr-only">Баланс бонусов и история операций клиента</DialogDescription>
                    {form ? (
                        <form className="grid gap-3" onSubmit={save}>
                            {form.actionLabel && <p className="text-sm text-slate-600">{[form.actionLabel, form.context].filter(Boolean).join(' · ')}</p>}
                            {form.action === 'edit' && !form.editableTerms && <p className="text-sm tabular-nums">Сумма {form.amount} р</p>}
                            {form.max && <p className="text-sm">Доступно к возврату {money(form.max)}</p>}
                            {(form.action !== 'edit' || form.editableTerms) && <label className="grid gap-1 text-sm">Сумма, р<Input value={form.amount} onChange={e => changeForm({ amount: e.target.value })} inputMode="decimal" required disabled={saving} /></label>}
                            {(form.action === 'credit' || form.editableTerms) && <label className="grid gap-1 text-sm">Дата сгорания
                                <Input type="date" value={form.expiresOn} onChange={e => changeForm({ expiresOn: e.target.value })} required={form.editableTerms} disabled={saving} />
                                {form.action === 'credit' && !form.expiresOn && <span className="text-xs text-slate-500">По умолчанию через 6 месяцев</span>}
                            </label>}
                            <label className="grid gap-1 text-sm">Примечание
                                <textarea className="min-h-20 rounded-lg border border-slate-200 p-2" value={form.comment}
                                    onChange={e => changeForm({ comment: e.target.value })} required={form.action !== 'edit'} maxLength={500} disabled={saving} />
                            </label>
                            <div className="flex justify-end gap-2">
                                <Button type="button" variant="ghost" disabled={saving} onClick={() => setForm(null)}>Отмена</Button>
                                <Button disabled={saving}>{saving ? 'Сохранение…' : 'Сохранить'}</Button>
                            </div>
                        </form>
                    ) : detailError ? <p>Не удалось загрузить карточку. <button className="underline" onClick={() => setVersion(n => n + 1)}>Повторить</button></p>
                    : detail?.client.id !== clientId || !detail ? <p>Загрузка…</p> : (
                        <div className="space-y-4">
                            <p className="mb-0 text-sm text-slate-600">{detail.client.phone}</p>
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#edf3f9] p-4">
                                <Metric label="Доступный баланс" value={money(detail.client.balance)} />
                                <div className="flex flex-wrap gap-2">
                                    <Button onClick={() => openForm('credit')}>Начислить</Button>
                                    <Button variant="outline" onClick={() => openForm('debit')}>Списать</Button>
                                </div>
                            </div>
                            <ClientCertificates detail={detail} tab={giftTab} onTab={setGiftTab} editGift={setGiftEditor} />
                            <div>
                                <h3 className="mb-2 text-base font-semibold">История операций</h3>
                                <ul className="m-0 list-none divide-y divide-slate-100 p-0">{detail.history.map(entry => {
                                    const positive = ['credit', 'refund'].includes(entry.action);
                                    return (
                                        <li key={entry.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-start gap-2 py-3 text-sm sm:gap-3">
                                            <span aria-hidden="true" className={`grid h-8 w-8 place-items-center rounded-lg ${positive ? 'bg-[#e9f1f8] text-[#274C77]' : 'bg-slate-100 text-slate-600'}`}>{positive ? '+' : '−'}</span>
                                            <div className="min-w-0 break-words">
                                                <p className="mb-0 text-xs text-slate-500">{date(entry.occurred_at)}</p>
                                                <p className="mb-0 mt-1 whitespace-pre-wrap">{entry.comment || actions[entry.action]}</p>
                                            </div>
                                            <div className="text-right">
                                                <p className="mb-0 whitespace-nowrap font-medium tabular-nums">{positive ? '+' : '−'}{money(entry.cents)}</p>
                                                {entry.editableTerms && <p className="mb-0 text-xs text-slate-500">До {date(entry.expires_on)}</p>}
                                                {entry.editableTerms && entry.remaining !== entry.cents && <p className="mb-0 text-xs text-slate-500">Осталось {money(entry.remaining)}</p>}
                                                {Number(entry.refundable) > 0 && <button className="text-xs text-[#274C77] underline" onClick={() => openForm('refund', entry)}>Вернуть</button>}
                                            </div>
                                            <Button size="icon" variant="ghost" className="h-8 w-8 text-[#274C77]" aria-label="Изменить операцию" onClick={() => {
                                                const certificate = entry.action === 'credit' && detail.received?.find(item => item.id === entry.grant_id);
                                                if (certificate?.orderId) setGiftEditor(certificate.orderId);
                                                else edit(entry);
                                            }}>
                                                <i className="bi bi-pencil" aria-hidden="true" />
                                            </Button>
                                        </li>
                                    );
                                })}</ul>
                                {!detail.history.length && <p className="py-2 text-sm text-slate-500">Операций пока нет</p>}
                            </div>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
            {giftEditor && <WalletGiftEditor key={giftEditor} target={giftEditor} onClose={() => setGiftEditor(null)} onChanged={() => setVersion(n => n + 1)} money={money} />}
        </div>
    );
}

function Metric({ label, value }) {
    return <div><p className="text-xs text-slate-600">{label}</p><p className="text-lg font-semibold tabular-nums text-[#274C77]">{value}</p></div>;
}

function ClientCertificates({ detail, tab, onTab, editGift }) {
    const certificates = detail[tab] || [];
    return <section className="space-y-3" aria-label="Сертификаты клиента">
        <div className="flex gap-4 border-b border-slate-200">
            {[['received', 'Полученные подарки'], ['sent', 'Подарил']].map(([id, label]) => (
                <button key={id} type="button" aria-pressed={tab === id}
                    className={`border-b-2 pb-2 text-sm font-semibold ${tab === id ? 'border-[#274C77] text-slate-900' : 'border-transparent text-slate-500'}`}
                    onClick={() => onTab(id)}>{label}</button>
            ))}
        </div>
        {!certificates.length && <p className="text-sm text-slate-500">{tab === 'sent' ? 'Клиент пока не оформлял сертификаты' : 'У клиента пока нет полученных сертификатов'}</p>}
        <ul className="m-0 list-none space-y-3 p-0">
            {certificates.map(certificate => {
                const orderId = tab === 'sent' ? certificate.id : certificate.orderId;
                return <li key={certificate.id} className="space-y-1">
                    {(orderId || tab === 'sent') && <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-slate-600">
                        <span>{tab === 'sent' && [date(certificate.createdAt), certificate.recipient, giftStatuses[certificate.status]].filter(Boolean).join(' · ')}</span>
                        {orderId && <Button size="icon" variant="ghost" className="ml-auto h-7 w-7 text-[#274C77]" aria-label="Редактировать сертификат" onClick={() => editGift(orderId)}>
                            <i className="bi bi-pencil" aria-hidden="true" />
                        </Button>}
                    </div>}
                    <GiftCertificateCard amount={formatAmount(certificate.cents)} sender={certificate.sender} message={certificate.message} />
                </li>;
            })}
        </ul>
    </section>;
}

