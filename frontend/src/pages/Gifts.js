import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { v4 as uuidv4 } from 'uuid';
import InputMask from 'react-input-mask';
import { NavBar } from '../components/admin/NavBar';
import { $host } from '../http';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '../ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import GiftCertificateCard from '../components/gifts/GiftCertificateCard';
import SentGiftCertificates from '../components/gifts/SentGiftCertificates';
import './Gifts.css';

const actions = {
    credit: { title: 'Начисление', icon: 'bi-plus-lg', tone: 'mint', sign: '+' },
    refund: { title: 'Возврат', icon: 'bi-plus-lg', tone: 'mint', sign: '+' },
    debit: { title: 'Списание', icon: 'bi-dash-lg', tone: 'honey', sign: '−' },
    expiry: { title: 'Сгорание', icon: 'bi-dash-lg', tone: 'rose', sign: '−' },
};
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeZone: 'Europe/Minsk' });
const emptyGift = { amount: '', phone: '', sender: '', comment: '' };
const fieldClass = 'mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base outline-none focus:border-[#274C77]';

function formatAmount(value) {
    const cents = String(value).padStart(3, '0');
    const rubles = cents.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
    return `${rubles},${cents.slice(-2)}`;
}
function previewAmount(value) {
    if (!/^\d{1,4}(?:[.,]\d{0,2})?$/.test(value.trim())) return '0,00';
    const [whole, fraction = ''] = value.trim().replace(',', '.').split('.');
    return formatAmount(String(Number(whole) * 100 + Number(fraction.padEnd(2, '0'))));
}

export default function Gifts() {
    const [page, setPage] = useState(1);
    const [retry, setRetry] = useState(0);
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [giftOpen, setGiftOpen] = useState(false);
    const [gift, setGift] = useState(emptyGift);
    const [saving, setSaving] = useState(false);
    const [giftError, setGiftError] = useState('');
    const [giftTab, setGiftTab] = useState('received');
    const [sentVersion, setSentVersion] = useState(0);
    const [certificates, setCertificates] = useState(null);
    const [certificatesError, setCertificatesError] = useState(false);
    const [certificatesRetry, setCertificatesRetry] = useState(0);
    const requestId = useRef(null);
    const pending = useRef(false);

    useEffect(() => {
        const controller = new AbortController();
        setLoading(true);
        setFailed(false);
        $host.get('api/wallet/me', { params: { page }, signal: controller.signal })
            .then(({ data }) => { if (!controller.signal.aborted) setData(data); })
            .catch(() => { if (!controller.signal.aborted) setFailed(true); })
            .finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [page, retry]);

    useEffect(() => {
        const controller = new AbortController();
        setCertificatesError(false);
        $host.get('api/wallet/me/certificates', { signal: controller.signal })
            .then(({ data }) => { if (!controller.signal.aborted) setCertificates(data); })
            .catch(() => { if (!controller.signal.aborted) setCertificatesError(true); });
        return () => controller.abort();
    }, [certificatesRetry]);

    useEffect(() => {
        const controller = new AbortController();
        $host.post('api/wallet/me/claim-gifts', undefined, { signal: controller.signal })
            .then(({ data }) => {
                if (!controller.signal.aborted && data.claimed > 0) {
                    setRetry(value => value + 1);
                    setCertificatesRetry(value => value + 1);
                }
            })
            .catch(() => {});
        return () => controller.abort();
    }, []);

    const balance = data?.balance;

    const updateGift = (field, value) => {
        requestId.current = null;
        setGiftError('');
        setGift(current => ({ ...current, [field]: value }));
    };

    const createGift = async event => {
        event.preventDefault();
        if (pending.current) return;
        const phone = gift.phone.replace(/\D/g, '');
        if (!/^375\d{9}$/.test(phone)) {
            setGiftError('Укажите полный номер получателя');
            return;
        }
        pending.current = true;
        setSaving(true);
        setGiftError('');
        try {
            requestId.current ||= uuidv4();
            const { data: order } = await $host.post('api/wallet/gift-orders', {
                id: requestId.current, amount: gift.amount.trim(), recipientPhone: '+' + phone, senderName: gift.sender, comment: gift.comment
            });
            setGift(emptyGift);
            requestId.current = null;
            setGiftOpen(false);
            setGiftTab('sent');
            setSentVersion(value => value + 1);
            if (order.invoiceError) toast.info(order.invoiceError);
            else toast.success('Счёт выставлен');
        } catch (error) {
            setGiftError(error.response?.data?.message || 'Не удалось создать заказ. Попробуйте ещё раз.');
        } finally {
            pending.current = false;
            setSaving(false);
        }
    };

    return (
        <div className="min-h-screen bg-[#FAFBFD]">
            <NavBar />
            <main className="gift-wallet">
                <section className="gift-balance">
                    <Dialog>
                        <DialogTrigger asChild>
                            <button type="button" className="gift-help" aria-label="Как работают бонусы">
                                <i className="bi bi-question-lg" aria-hidden="true" />
                            </button>
                        </DialogTrigger>
                        <DialogContent className="w-[calc(100%-24px)] max-w-md rounded-xl">
                            <DialogTitle>Как работают бонусы</DialogTitle>
                            <DialogDescription>Доступные бонусы автоматически уменьшают сумму нового заказа.</DialogDescription>
                            <dl className="m-0 divide-y divide-slate-100 rounded-xl bg-slate-50 px-4 text-sm">
                                <div className="py-3">
                                    <dt className="font-semibold text-slate-900">Как использовать?</dt>
                                    <dd className="mb-0 mt-1 text-slate-600">Оформите заказ как обычно. Перед отправкой заказа вы увидите, сколько бонусов спишется и сколько останется к оплате.</dd>
                                </div>
                                <div className="py-3">
                                    <dt className="font-semibold text-slate-900">Как пополнить баланс?</dt>
                                    <dd className="mb-0 mt-1 text-slate-600">Баланс пополняется при получении подарочных сертификатов и начислении бонусов от LINK.</dd>
                                </div>
                            </dl>
                        </DialogContent>
                    </Dialog>
                    <div className="gift-summary">
                        <div>
                            <h1>Доступный баланс</h1>
                            <p>{balance ? formatAmount(balance.balance) : '—'} <span>р</span></p>
                        </div>
                        <div className="gift-prints shrink-0" aria-hidden="true">
                            <div className="gift-sunset"><i className="bi bi-heart-fill" /></div>
                        </div>
                    </div>
                </section>
                <div className="gift-purchase">
                    <Dialog open={giftOpen} onOpenChange={open => {
                        if (pending.current) return;
                        setGiftOpen(open);
                    }}>
                        <DialogTrigger asChild>
                            <button type="button" className="gift-send">
                                <span className="gift-send-illustration" aria-hidden="true">
                                    <span className="gift-send-box" />
                                    <span className="gift-send-bow" />
                                </span>
                                <span>Купить подарочный сертификат</span>
                                <i className="bi bi-arrow-right gift-send-arrow" aria-hidden="true" />
                            </button>
                        </DialogTrigger>
                        <DialogContent className="max-h-[92dvh] w-[calc(100%-24px)] max-w-xl overflow-y-auto rounded-xl p-4 sm:p-6">
                            <DialogTitle>Купить подарочный сертификат</DialogTitle>
                            <DialogDescription>Этот электронный сертификат появится у получателя только после оплаты и вашего подтверждения отправки подарка.</DialogDescription>
                                <form onSubmit={createGift} className="space-y-4">
                                    <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2">
                                        <label className="block text-sm">Сумма, р
                                            <input required inputMode="decimal" maxLength={7} className={fieldClass} value={gift.amount} onChange={e => updateGift('amount', e.target.value)} />
                                        </label>
                                        <div className="text-sm">
                                            <div className="flex items-center gap-1">
                                                <label htmlFor="gift-recipient-phone">Телефон получателя</label>
                                                <Popover>
                                                    <PopoverTrigger asChild>
                                                        <button type="button" className="inline-grid h-5 w-5 place-items-center rounded-full text-[#274C77] hover:bg-slate-100 focus-visible:outline focus-visible:outline-[#274C77]" aria-label="Подсказка о телефоне получателя">
                                                            <i className="bi bi-question-circle" aria-hidden="true" />
                                                        </button>
                                                    </PopoverTrigger>
                                                    <PopoverContent className="z-[60] w-60 max-w-[calc(100vw-24px)] p-3 text-sm" collisionPadding={12}>
                                                        Сертификат придёт в личный кабинет указанного номера.
                                                    </PopoverContent>
                                                </Popover>
                                            </div>
                                            <InputMask id="gift-recipient-phone" required mask="+375 (99) 999-99-99" maskChar="" type="tel" inputMode="tel" className={fieldClass} value={gift.phone} onChange={e => updateGift('phone', e.target.value)} />
                                        </div>
                                        <label className="block text-sm sm:col-span-2">От кого
                                            <input required autoComplete="name" maxLength={100} className={fieldClass} value={gift.sender} onChange={e => updateGift('sender', e.target.value)} />
                                        </label>
                                        <label className="block text-sm sm:col-span-2">Пожелание
                                            <textarea rows={2} maxLength={180} className={fieldClass} value={gift.comment} onChange={e => updateGift('comment', e.target.value)} />
                                        </label>
                                    </fieldset>
                                    <div className="gift-form-preview">
                                        <GiftCertificateCard amount={previewAmount(gift.amount)} sender={gift.sender} message={gift.comment} />
                                    </div>
                                    {giftError && <p role="alert" className="text-sm text-red-700">{giftError}</p>}
                                    <div className="grid grid-cols-2 gap-2">
                                        <Button type="button" variant="outline" disabled={saving} onClick={() => setGiftOpen(false)}>Отменить</Button>
                                        <Button type="submit" disabled={saving}>{saving ? 'Выставляем счёт…' : 'Купить'}</Button>
                                    </div>
                                </form>
                        </DialogContent>
                    </Dialog>
                </div>
                <section className="gift-certificates" aria-label="Подарочные сертификаты">
                    <div className="gift-certificate-tabs" role="group" aria-label="Показать сертификаты">
                        <button type="button" aria-pressed={giftTab === 'received'} onClick={() => setGiftTab('received')}>Мои подарки</button>
                        <button type="button" aria-pressed={giftTab === 'sent'} onClick={() => setGiftTab('sent')}>Я подарил</button>
                    </div>
                    {giftTab === 'sent' ? <SentGiftCertificates key={sentVersion} formatAmount={formatAmount} onSent={() => {
                        setRetry(value => value + 1);
                        setCertificatesRetry(value => value + 1);
                    }} /> : certificatesError ? (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                            <p role="alert">Не удалось загрузить сертификаты</p>
                            <Button variant="outline" onClick={() => setCertificatesRetry(value => value + 1)}>Повторить</Button>
                        </div>
                    ) : !certificates ? <p className="gift-certificates-empty" role="status">Загрузка…</p>
                        : certificates.length ? (
                            <ul className="gift-certificate-list">
                                {certificates.map(certificate => (
                                    <li key={certificate.id}>
                                        <GiftCertificateCard amount={formatAmount(certificate.cents)} sender={certificate.sender} message={certificate.message} />
                                    </li>
                                ))}
                            </ul>
                        ) : <p className="gift-certificates-empty">Вам пока не дарили сертификаты</p>}
                </section>
                <section className="gift-history" aria-busy={loading}>
                    <h2>История операций</h2>
                    {failed ? (
                        <div className="mt-3 flex items-center gap-3">
                            <p role="alert">Не удалось загрузить данные</p>
                            <Button variant="outline" onClick={() => setRetry(value => value + 1)}>Повторить</Button>
                        </div>
                    ) : loading ? <p className="mt-3" role="status">Загрузка…</p>
                    : data?.history.length ? (
                        <ul>
                            {data.history.map(entry => {
                                const action = actions[entry.action];
                                return (
                                    <li key={entry.id}>
                                        <i className={`gift-symbol ${action.tone} bi ${action.icon}`} role="img" aria-label={action.title} />
                                        <div>
                                            <time dateTime={entry.occurred_at}>{dateFormat.format(new Date(entry.occurred_at))}</time>
                                            <p className="gift-entry-comment">{entry.comment || action.title}</p>
                                        </div>
                                        <div className="text-right">
                                            <strong className={action.sign === '−' ? '!text-slate-600' : undefined}>
                                                {action.sign}{formatAmount(entry.cents)} р
                                            </strong>
                                            {entry.daysUntilExpiry != null && <p>{entry.daysUntilExpiry === 0 ? 'Действителен до конца дня' : `Действителен ещё ${entry.daysUntilExpiry} дн.`}</p>}
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    ) : <p className="mt-3">{page === 1 ? 'Операций пока нет' : 'На этой странице нет операций'}</p>}
                    {!failed && (page > 1 || data?.hasMore) && <div className="mt-3 flex justify-end gap-2">
                        <Button variant="outline" disabled={loading || page === 1} onClick={() => setPage(value => value - 1)}>Назад</Button>
                        <Button variant="outline" disabled={loading || !data?.hasMore} onClick={() => setPage(value => value + 1)}>Дальше</Button>
                    </div>}
                </section>
            </main>
        </div>
    );
}
