import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { $host } from '../../http';
import { Button } from '../../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog';
import GiftCertificateCard from './GiftCertificateCard';

const dates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'Europe/Minsk' });
const sentDates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Minsk' });
const statuses = { waiting: 'Ожидает оплаты', paid: 'Оплачен', gifted: 'Подарен', cancelled: 'Отменён' };

async function copyInvoice(value) {
    try {
        await navigator.clipboard.writeText(value);
        toast.success('Номер счёта скопирован');
    } catch {
        const field = document.createElement('textarea');
        field.value = value;
        field.readOnly = true;
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.appendChild(field);
        field.select();
        let copied = false;
        try { copied = document.execCommand('copy'); } catch { copied = false; } finally { field.remove(); }
        if (copied) toast.success('Номер счёта скопирован');
        else toast.error('Скопируйте номер счёта вручную');
    }
}

export default function SentGiftCertificates({ formatAmount, onSent }) {
    const [items, setItems] = useState(null);
    const [failed, setFailed] = useState(false);
    const [refresh, setRefresh] = useState(0);
    const [working, setWorking] = useState(null);
    const [sendTarget, setSendTarget] = useState(null);
    const [cancelTarget, setCancelTarget] = useState(null);
    const busy = useRef(false);
    const checked = useRef(new Map());
    const waiting = Boolean(items?.some(item => item.status === 'waiting' && item.invoiceNumber));

    useEffect(() => {
        const controller = new AbortController();
        setFailed(false);
        $host.get('api/wallet/me/sent-certificates', { signal: controller.signal })
            .then(({ data }) => { if (!controller.signal.aborted) setItems(data); })
            .catch(() => { if (!controller.signal.aborted) setFailed(true); });
        return () => controller.abort();
    }, [refresh]);

    useEffect(() => {
        if (!waiting) return;
        const timer = setInterval(() => { if (!document.hidden) setRefresh(value => value + 1); }, 20000);
        return () => clearInterval(timer);
    }, [waiting]);

    useEffect(() => {
        if (document.hidden) return;
        const now = Date.now();
        const candidates = (items || []).filter(item => item.status === 'waiting' && item.invoiceNumber);
        const item = candidates.find(row => row.paymentNotice && !checked.current.get(row.id)?.notice)
            || candidates.find(row => now - (checked.current.get(row.id)?.at || 0) >= 60000);
        if (!item) return;
        checked.current.set(item.id, { at: now, notice: item.paymentNotice });
        $host.post(`api/wallet/gift-orders/${item.id}/check-payment`)
            .then(({ data }) => { if (data.paid) setRefresh(value => value + 1); })
            .catch(() => {});
    }, [items]);

    const act = async (item, path, body) => {
        if (busy.current) return;
        busy.current = true;
        setWorking(item.id);
        try {
            const { data } = await $host.post(`api/wallet/gift-orders/${item.id}/${path}`, body);
            if (path === 'cancel') {
                setCancelTarget(null);
                setItems(current => current.filter(certificate => certificate.id !== item.id));
                toast.success('Сертификат отменён');
            }
            if (path === 'send') {
                setSendTarget(null);
                onSent?.();
                if (data.smsStatus === 'failed') toast.warning('Сертификат отправлен. Подтвердить отправку SMS не удалось');
                else if (data.smsStatus === 'local') toast.success('Сертификат отправлен. SMS в локальном режиме отключены');
                else toast.success('Сертификат отправлен');
            }
        } catch (error) {
            const errors = { send: 'Не удалось отправить сертификат', cancel: 'Не удалось отменить сертификат', invoice: 'Не удалось получить данные счёта' };
            toast.error(error.response?.data?.message || errors[path]);
        } finally {
            setRefresh(value => value + 1);
            setWorking(null);
            busy.current = false;
        }
    };

    if (failed) return <div className="mt-3 flex flex-wrap items-center gap-2"><p role="alert">Не удалось загрузить сертификаты</p><Button variant="outline" onClick={() => setRefresh(value => value + 1)}>Повторить</Button></div>;
    if (!items) return <p className="gift-certificates-empty" role="status">Загрузка…</p>;
    if (!items.length) return <p className="gift-certificates-empty">Вы пока не оформляли подарочные сертификаты</p>;

    return <>
        <ul className="gift-certificate-list">
        {items.map(item => (
            <li key={item.id} className="gift-sent-entry">
                <div className="gift-sent-meta">
                    <time dateTime={item.createdAt}>{dates.format(new Date(item.createdAt))}</time>
                    {item.recipient && <span>Кому: {item.recipient}</span>}
                    <span className={`gift-sent-status gift-sent-status-${item.status}`}>{statuses[item.status]}</span>
                </div>
                <GiftCertificateCard amount={formatAmount(item.cents)} sender={item.sender} message={item.message} />
                {item.sentAt && <p className="m-0 text-sm text-slate-600">
                    Подарен <time dateTime={item.sentAt}>{sentDates.format(new Date(item.sentAt))}</time>
                </p>}
                {item.status === 'paid' && <div className="grid w-full grid-cols-[3fr_1fr] items-center gap-3">
                    <span className="min-w-0 text-sm text-muted-foreground">Сертификат можете отправить в любой момент</span>
                    <Button size="sm" className="justify-self-end whitespace-nowrap" disabled={Boolean(working)} onClick={() => setSendTarget(item)}>Отправить</Button>
                </div>}
                {item.status === 'waiting' && (
                    <div className="gift-sent-payment">
                        {item.invoiceNumber ? <>
                            <div>
                                <p className="font-semibold">К оплате {formatAmount(item.cents)} р</p>
                                <p className="gift-sent-path">ЕРИП → E-POS</p>
                                <p>Номер счёта <strong className="whitespace-nowrap tabular-nums">{item.invoiceNumber}</strong></p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <Button size="sm" variant="outline" onClick={() => copyInvoice(item.invoiceNumber)}>Скопировать</Button>
                                <Button size="sm" variant="ghost" disabled={Boolean(working)} onClick={() => setCancelTarget(item)}>Отменить</Button>
                            </div>
                        </> : <>
                            <p>{item.invoicePending ? 'Выставление счёта ещё не подтверждено' : 'Счёт пока не выставлен'}</p>
                            <div className="flex flex-wrap gap-2">
                                <Button size="sm" variant="outline" disabled={Boolean(working)} onClick={() => act(item, 'invoice')}>
                                    {item.invoicePending ? 'Найти счёт' : 'Выставить счёт'}
                                </Button>
                                <Button size="sm" variant="ghost" disabled={Boolean(working)} onClick={() => setCancelTarget(item)}>Отменить</Button>
                            </div>
                        </>}
                    </div>
                )}
            </li>
        ))}
        </ul>
        <Dialog open={Boolean(cancelTarget)} onOpenChange={open => { if (!open && !busy.current) setCancelTarget(null); }}>
            {cancelTarget && <DialogContent className="w-[calc(100%-24px)] max-w-md rounded-xl">
                <DialogTitle>Отменить сертификат?</DialogTitle>
                <DialogDescription>Сертификат будет удалён, а выставленный счёт отменён.</DialogDescription>
                <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" disabled={Boolean(working)} onClick={() => setCancelTarget(null)}>Назад</Button>
                    <Button type="button" disabled={Boolean(working)} onClick={() => act(cancelTarget, 'cancel')}>{working ? 'Отменяем…' : 'Отменить сертификат'}</Button>
                </div>
            </DialogContent>}
        </Dialog>
        <Dialog open={Boolean(sendTarget)} onOpenChange={open => { if (!open && !busy.current) setSendTarget(null); }}>
            {sendTarget && <DialogContent className="w-[calc(100%-24px)] max-w-md rounded-xl">
                <DialogTitle>Отправка сертификата</DialogTitle>
                <DialogDescription className="space-y-2">
                    <span className="block">Отправить получателю SMS уведомление?</span>
                    <span className="block">«{sendTarget.smsText}»</span>
                </DialogDescription>
                <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" className="min-w-0 flex-1 px-2 text-sm sm:flex-none sm:px-4 sm:text-base" disabled={Boolean(working)} onClick={() => act(sendTarget, 'send', { notify: false })}>Отправить без SMS</Button>
                    <Button type="button" className="min-w-0 flex-1 px-2 text-sm sm:flex-none sm:px-4 sm:text-base" disabled={Boolean(working)} onClick={() => act(sendTarget, 'send', { notify: true })}>Отправить с SMS</Button>
                </div>
            </DialogContent>}
        </Dialog>
    </>;
}
