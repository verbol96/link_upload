import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { $host } from '../../http';
import { Button } from '../../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog';
import { Input } from '../../ui/input';
import GiftCertificateCard from '../gifts/GiftCertificateCard';

const labels = {
    credit: 'Начисление', debit: 'Списание', refund: 'Возврат', expiry: 'Сгорание',
    gift_request: 'Сертификат', gift_payment: 'Сертификат'
};
const day = new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'Europe/Minsk'
});
const time = new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Minsk'
});

export const walletRowClass = 'h-10 odd:bg-white even:bg-slate-50/60 hover:bg-[#edf3f9] [&>td]:border-b [&>td]:border-slate-100 [&>td]:px-3 [&>td]:py-1';

export function WalletTable({ columns, label, children, wide }) {
    return <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={label}>
        <table className={`w-full border-separate border-spacing-0 text-left text-xs ${wide ? 'min-w-[760px] table-fixed' : 'min-w-[480px]'}`}>
            <thead className="sticky top-0 z-10 bg-[#edf3f9] text-slate-600">
                <tr className="[&>th]:px-3 [&>th]:py-2">{columns.map(([name, style], index) =>
                    <th key={index} scope="col" className={style}>{name || <span className="sr-only">Редактирование</span>}</th>
                )}</tr>
            </thead>
            <tbody>{children}</tbody>
        </table>
    </div>;
}

function PersonLink({ id, label, openClient }) {
    if (!id) return label || null;
    return <button type="button" title={label} className="block max-w-full truncate text-left text-[#274C77] hover:underline" onClick={() => openClient(id)}>{label}</button>;
}

const activityColumns = [
    ['Дата и время', 'w-[127px]'], ['Тип', 'w-[103px]'], ['Клиент', 'w-[155px]'],
    ['Кому', 'w-[145px]'], ['Примечание'], ['Сумма', 'w-[103px] text-right'], ['', 'w-[45px]']
];

export default function WalletActivity({ money, openClient, refreshKey, kind, editEvent, editGift }) {
    const [items, setItems] = useState(null);
    const [failed, setFailed] = useState(false);
    const [retry, setRetry] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        setItems(null);
        setFailed(false);
        $host.get('api/wallet/activity', { params: { all: '1', kind }, signal: controller.signal })
            .then(({ data }) => { if (!controller.signal.aborted) setItems(data.items); })
            .catch(() => { if (!controller.signal.aborted) setFailed(true); });
        return () => controller.abort();
    }, [kind, refreshKey, retry]);

    if (failed) return <p role="alert" className="p-4 text-sm">Не удалось загрузить действия. <button className="underline" onClick={() => setRetry(value => value + 1)}>Повторить</button></p>;
    if (!items) return <p role="status" className="p-4 text-sm">Загрузка…</p>;
    return <WalletTable columns={activityColumns} label="Таблица действий" wide>
        {!items.length && <tr><td colSpan={activityColumns.length} className="p-4 text-slate-500">Действий пока нет</td></tr>}
        {items.map(item => {
            const certificate = ['gift_request', 'gift_payment'].includes(item.kind);
            const sign = certificate ? '' : ['credit', 'refund'].includes(item.kind) ? '+' : '−';
            const note = [item.kind === 'gift_payment' && 'Оплата', item.kind === 'gift_request' && 'Заявка', item.comment].filter(Boolean).join(' · ');
            const occurredAt = new Date(item.occurred_at);
            return <tr key={item.id} className={walletRowClass}>
                <td className="whitespace-nowrap tabular-nums">
                    {item.occurred_at && <time dateTime={item.occurred_at}>{day.format(occurredAt)} <span className="text-slate-500">({time.format(occurredAt)})</span></time>}
                </td>
                <td className="font-medium">{labels[item.kind]}</td>
                <td><PersonLink id={item.client_id} label={item.name || item.phone || 'Клиент'} openClient={openClient} /></td>
                <td><PersonLink id={item.recipient_id} label={item.recipient_name || item.recipient} openClient={openClient} /></td>
                <td><span className="block truncate text-slate-600" title={note || undefined}>{note}</span></td>
                <td className="whitespace-nowrap text-right font-semibold tabular-nums">{item.cents == null ? '—' : `${sign}${money(item.cents)}`}</td>
                <td><Button size="icon" variant="ghost" className="h-7 w-7 text-[#274C77]" aria-label="Редактировать"
                    onClick={() => item.gift_order_id ? editGift(item.gift_order_id) : editEvent({ ...item, id: item.event_id })}>
                    <i className="bi bi-pencil" aria-hidden="true" />
                </Button></td>
            </tr>;
        })}
    </WalletTable>;
}

export function WalletGiftEditor({ target, onClose, onChanged, money }) {
    const [editing, setEditing] = useState(null);
    const [failed, setFailed] = useState(false);
    const [reload, setReload] = useState(0);
    const [working, setWorking] = useState(null);
    const [fulfill, setFulfill] = useState(null);
    const busy = useRef(false);

    useEffect(() => {
        if (!target) return;
        const controller = new AbortController();
        setEditing(null);
        setFailed(false);
        $host.get(`api/wallet/gift-orders/${target}`, { signal: controller.signal })
            .then(({ data }) => {
                if (controller.signal.aborted) return;
                const item = { gift_order_id: target, order_number: data.orderNumber };
                setEditing({ ...data, item, initialStatus: data.status, sender: data.sender || '', message: data.message || '' });
            })
            .catch(() => { if (!controller.signal.aborted) setFailed(true); });
        return () => controller.abort();
    }, [target, reload]);

    const update = async (item, send) => {
        if (busy.current) return;
        busy.current = true;
        setWorking(item.gift_order_id);
        try {
            await send();
            onChanged();
        } catch (error) {
            toast.error(error.response?.data?.message || error.response?.data?.error || 'Не удалось выполнить операцию');
        } finally {
            setWorking(null);
            busy.current = false;
        }
    };

    const check = item => update(item, async () => {
        const { data } = await $host.post('api/ep/getInvoicesPay', { No: item.order_number });
        if (['3', '6'].includes(String(data.Status))) {
            toast.success('Оплата подтверждена');
            setReload(value => value + 1);
        } else toast.info('Оплата пока не подтверждена');
    });

    const submit = event => {
        event.preventDefault();
        const { item, expiresOn, comment } = fulfill;
        return update(item, async () => {
            const { data } = await $host.post(`api/wallet/gift-orders/${item.gift_order_id}/fulfill`, { expiresOn, comment });
            toast.success(data.repeated ? 'Сертификат уже начислен' : 'Бонусы начислены получателю');
            setFulfill(null);
            setReload(value => value + 1);
        });
    };

    const saveEdit = event => {
        event.preventDefault();
        return update(editing.item, async () => {
            const { item, sender, recipient, message, status, amount, editableAmount, editableTerms, expiresOn, grantComment } = editing;
            await $host.put(`api/wallet/gift-orders/${item.gift_order_id}`, {
                sender, recipient: '+' + recipient.replace(/\D/g, ''), message, status, ...(editableAmount ? { amount } : {}),
                ...(editableTerms && status === 'paid' ? { expiresOn, grantComment } : {})
            });
            toast.success('Сертификат обновлён');
            onClose();
        });
    };


    return <>
            <Dialog open={Boolean(fulfill)} onOpenChange={open => { if (!open && !busy.current) setFulfill(null); }}>
                {fulfill && <DialogContent className="max-h-[90dvh] w-[calc(100%-24px)] max-w-md overflow-auto rounded-xl">
                    <DialogTitle>Начислить по сертификату</DialogTitle>
                    <DialogDescription>Сертификат №{fulfill.item.order_number} на {money(fulfill.item.cents)}. Получатель {fulfill.item.recipient}.</DialogDescription>
                    <form className="grid gap-3" onSubmit={submit}>
                        <label className="grid gap-1 text-sm">Дата сгорания
                            <Input type="date" disabled={Boolean(working)} value={fulfill.expiresOn} onChange={event => setFulfill(current => ({ ...current, expiresOn: event.target.value }))} />
                            {!fulfill.expiresOn && <span className="text-xs text-slate-500">По умолчанию через 6 месяцев</span>}
                        </label>
                        <label className="grid gap-1 text-sm">Примечание
                            <textarea className="min-h-16 rounded-lg border border-slate-200 p-2" maxLength={500} disabled={Boolean(working)} value={fulfill.comment} onChange={event => setFulfill(current => ({ ...current, comment: event.target.value }))} />
                        </label>
                        <div className="flex justify-end gap-2">
                            <Button type="button" variant="outline" disabled={Boolean(working)} onClick={() => setFulfill(null)}>Отмена</Button>
                            <Button type="submit" disabled={Boolean(working)}>{working ? 'Начисляем…' : 'Начислить'}</Button>
                        </div>
                    </form>
                </DialogContent>}
            </Dialog>
            <Dialog open={Boolean(target && !fulfill)} onOpenChange={open => { if (!open && !busy.current) onClose(); }}>
                {!editing ? <DialogContent><DialogTitle>Сертификат</DialogTitle><DialogDescription>{failed ? 'Не удалось загрузить сертификат' : 'Загрузка…'}</DialogDescription></DialogContent> : <DialogContent className="max-h-[90dvh] w-[calc(100%-24px)] max-w-md overflow-auto rounded-xl">
                    <DialogTitle>Сертификат №{editing.orderNumber}</DialogTitle>
                    <DialogDescription>
                        {editing.fulfilled ? 'Начислен получателю' : editing.sent ? 'Отправлен получателю' : editing.status === 'paid' ? 'Оплачен, ожидает отправки' : editing.status === 'cancelled' ? 'Отменён' : 'Ожидает оплаты'}
                        {editing.invoiceNumber && ` · ЕРИП ${editing.invoiceNumber}`}
                    </DialogDescription>
                    <GiftCertificateCard amount={String(editing.amount).replace('.', ',')} sender={editing.sender} message={editing.message} />
                    {editing.status === 'waiting' && editing.invoiceNumber && <Button type="button" variant="outline" disabled={Boolean(working)} onClick={() => check(editing.item)}>Проверить оплату</Button>}
                    {editing.canFulfill && <Button type="button" variant="outline" disabled={Boolean(working)} onClick={() => setFulfill({ item: { ...editing.item, cents: editing.cents, recipient: editing.recipient }, expiresOn: editing.expiresOn, comment: editing.grantComment })}>Начислить получателю</Button>}
                    <form className="grid gap-3" onSubmit={saveEdit}>
                        <fieldset className="grid gap-3" disabled={Boolean(working)}>
                            <label className="grid gap-1 text-sm">От кого
                                <Input maxLength={100} value={editing.sender} onChange={event => setEditing(current => ({ ...current, sender: event.target.value }))} />
                            </label>
                            <label className="grid gap-1 text-sm">Номер получателя
                                <Input type="tel" required disabled={editing.sent} value={editing.recipient} onChange={event => setEditing(current => ({ ...current, recipient: event.target.value }))} />
                            </label>
                            <label className="grid gap-1 text-sm">Номинал, р
                                <Input inputMode="decimal" required disabled={!editing.editableAmount} value={editing.amount} onChange={event => setEditing(current => ({ ...current, amount: event.target.value }))} />
                            </label>
                            <label className="grid gap-1 text-sm">Пожелание
                                <textarea className="min-h-16 rounded-lg border border-slate-200 p-2" maxLength={180} value={editing.message} onChange={event => setEditing(current => ({ ...current, message: event.target.value }))} />
                            </label>
                            <label className="grid gap-1 text-sm">Статус оплаты
                                <select className="h-10 rounded-lg border border-slate-200 bg-white px-2" disabled={editing.sent || editing.initialStatus === 'cancelled'} value={editing.status} onChange={event => setEditing(current => ({ ...current, status: event.target.value }))}>
                                    <option value="waiting">Ожидает оплаты</option>
                                    <option value="paid">Оплачен</option>
                                    <option value="cancelled">Отменён</option>
                                </select>
                            </label>
                            {editing.editableTerms && editing.status === 'paid' && <>
                                <label className="grid gap-1 text-sm">Дата сгорания
                                    <Input type="date" value={editing.expiresOn} onChange={event => setEditing(current => ({ ...current, expiresOn: event.target.value }))} />
                                </label>
                                <label className="grid gap-1 text-sm">Примечание к начислению
                                    <textarea className="min-h-16 rounded-lg border border-slate-200 p-2" maxLength={500}
                                        value={editing.grantComment} onChange={event => setEditing(current => ({ ...current, grantComment: event.target.value }))} />
                                </label>
                            </>}
                        </fieldset>
                        <div className="flex justify-end gap-2">
                            <Button type="button" variant="outline" disabled={Boolean(working)} onClick={onClose}>Отмена</Button>
                            <Button type="submit" disabled={Boolean(working)}>{working ? 'Сохраняем…' : 'Сохранить'}</Button>
                        </div>
                    </form>
                </DialogContent>}
            </Dialog>
    </>;
}
