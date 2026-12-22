import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { toast } from 'sonner';

import { deleteOrder } from '../../http/dbApi';
import { deleteOrderId } from '../../store/orderReducer';
import { OrderFiles } from './OrderFiles';
import { EuroPostTracking } from './EuroPostTracking';

const trackingButtonClass = 'px-3 py-1.5 bg-slate-700 hover:bg-slate-800 text-white rounded-lg text-xs font-medium transition-colors whitespace-nowrap';

const STATUS_ORDER = [
    'новый',
    'принят',
    'готов к печати',
    'в печати',
    'упакован',
    'отправлен',
    'получен',
    'в ожидании',
    'ошибка'
];

const getPostName = typePost => {
    switch (typePost) {
        case 'E': return 'Европочта (наложенный)';
        case 'E1': return 'Европочта (оплата ЕРИП)';
        case 'R1': return 'Письмо (оплата ЕРИП)';
        case 'R2': return 'Белпочта (оплата ЕРИП)';
        case 'R': return 'Белпочта (наложенный)';
        default: return 'Европочта';
    }
};

const formatDate = date => {
    if (!date) return '—';

    const value = new Date(date);

    if (Number.isNaN(value.getTime())) return '—';

    return value.toLocaleDateString('ru-RU');
};

const formatPhone = phone => {
    if (!phone) return '—';

    const cleaned = phone.replace(/\D/g, '');
    const match = cleaned.match(/^375(\d{2})(\d{3})(\d{2})(\d{2})$/);

    if (!match) return phone;

    return `+375 (${match[1]}) ${match[2]}-${match[3]}-${match[4]}`;
};

const getStatusClass = status => {
    if (status === 8) return 'bg-red-100 text-red-700';
    if (status === 6) return 'bg-slate-200 text-slate-700';

    return 'bg-blue-400 text-white';
};

export const Order = ({
    order,
    settings,
    priceList,
    expanded,
    onToggle,
    headerExtra = null,
    showSurname = false
}) => {
    const dispatch = useDispatch();

    const [showDelivery, setShowDelivery] = useState(
        () => window.innerWidth >= 768
    );

    const total = (
        Number(order.price || 0) +
        Number(order.price_deliver || 0)
    ).toFixed(2);

    const isGift = order.origin === 'gift';
    const isEuroPost = ['E', 'E1'].includes(order.typePost);
    const trackingNumber = order.codeOutside?.trim();
    const orderDate = `${isGift ? 'Подарок от' : 'Заказ от'} ${formatDate(order.createdAt)}`;
    const statusLabel = isGift
        ? ({ paid: 'Оплачен', wait: 'Ожидает оплаты', cancelled: 'Отменён' }[order.isPayment] || 'Счёт готовится')
        : (STATUS_ORDER[order.status] || 'неизвестно');

    const surname = String(order.FIO || '')
        .trim()
        .split(/\s+/)[0];

    const renderOrderTitle = () => (
        <>
            <span className={showSurname ? 'hidden md:inline' : ''}>
                {orderDate}
            </span>

            {showSurname && (
                <span className="md:hidden">
                    {isGift ? orderDate : surname || orderDate}
                </span>
            )}
        </>
    );

    const deleteCurrentOrder = async () => {
        if (!window.confirm(isGift ? 'Отменить заказ на сертификат?' : 'Вы уверены, что хотите удалить этот заказ?')) return;

        try {
            await deleteOrder(
                order.id,
                localStorage.getItem('logVisitorId'),
                true
            );

            dispatch(deleteOrderId(order.id));

        } catch (error) {
            window.alert(
                error.response?.data?.message ||
                'Не удалось удалить заказ'
            );
        }
    };

    const getStatusMessage = () => {
        switch (order.status) {

            case 0:
                return (
                    <>
                        Заказ поступил нам и ожидает проверки сотрудником. В этом статусе вы ещё можете{' '}
                        <button
                            type="button"
                            onClick={deleteCurrentOrder}
                            className="text-red-600 hover:text-red-700 font-medium"
                        >
                            удалить заказ
                        </button>.
                    </>
                );

            case 1:
                return 'Заказ проверен сотрудником. Сейчас подготавливаем файлы к печати.';

            case 2:
                return 'Файлы подготовлены к печати. Заказ в очереди на печать.';

            case 3:
                return 'Заказ сейчас находится на стадии печати.';

            case 4:
                return 'Печать заказа завершена, заказ упакован для безопасной пересылки. Ожидание отправки.';

            case 5:
                return 'Ваш заказ передан на отправку. По номеру отправления можете его отслеживать.';

            case 6:
                return 'Спасибо за заказ. Будем рады помочь снова.';

            case 7:
                return 'Заказ находится в ожидании. Возможные причины: ожидание оплаты, дня отправки или добавления фото.';

            case 8:
                return (
                    <>
                        Ошибка в заказе. Возможно, загрузились не все фотографии. Вы можете оформить заказ заново, а этот{' '}
                        <button
                            type="button"
                            onClick={deleteCurrentOrder}
                            className="text-red-600 hover:text-red-700 font-medium"
                        >
                            удалить
                        </button>.
                    </>
                );

            default:
                return '';
        }
    };

    const copyText = async (text, successMessage) => {
        if (!text) return;

        try {
            await navigator.clipboard.writeText(text);

            toast.success(successMessage, {
                description: text,
                duration: 2000
            });

        } catch (error) {
            console.error('Ошибка копирования:', error);

            try {
                const textarea = document.createElement('textarea');

                textarea.value = text;
                textarea.style.position = 'fixed';
                textarea.style.opacity = '0';

                document.body.appendChild(textarea);

                textarea.select();
                document.execCommand('copy');

                document.body.removeChild(textarea);

                toast.success(successMessage, {
                    description: text,
                    duration: 2000
                });

            } catch (fallbackError) {
                console.error('Fallback тоже не сработал:', fallbackError);

                toast.error('Не удалось скопировать', {
                    description: 'Скопируйте значение вручную'
                });
            }
        }
    };

    const copyInvoice = () => {
        const invoiceNumber = `27307-1-${order.order_number}`;

        copyText(invoiceNumber, 'Номер счёта скопирован');
    };

    const copyTrackingCode = () => {
        copyText(order.codeOutside, 'Код отправления скопирован');
    };

    const renderHeader = content => {
        if (!headerExtra) return content;

        return (
            <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_100px] items-stretch md:grid-cols-[minmax(0,1fr)_116px]">

                <div className="relative z-10 min-w-0">
                    {content}
                </div>

                <div className="-ml-2 min-w-0 rounded-r-lg border border-l-0 border-slate-200 bg-white pl-2">
                    {headerExtra}
                </div>

            </div>
        );
    };

    if (!expanded) {
        return renderHeader(
            <button
                type="button"
                onClick={onToggle}
                className={`w-full bg-white md:hover:!bg-gray-100 rounded-lg shadow-sm border border-slate-200 transition-all px-3 md:px-4 py-3 grid items-center gap-2 md:gap-4 grid-cols-[16px_minmax(0,1fr)_auto_auto] text-xs md:text-sm text-left ${
                    headerExtra
                        ? 'h-full md:grid-cols-[20px_minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)_auto_110px]'
                        : 'md:grid-cols-[20px_minmax(130px,1fr)_minmax(140px,1.4fr)_minmax(120px,1fr)_minmax(100px,0.9fr)_110px]'
                }`}
            >

                <div className="flex justify-center">
                    <i className="bi bi-caret-down-fill text-slate-700 text-base md:text-lg" />
                </div>

                <div className="text-slate-600 font-medium whitespace-nowrap truncate">
                    {renderOrderTitle()}
                </div>

                <div className="hidden md:block min-w-0 truncate font-semibold text-slate-800">
                    {order.FIO}
                </div>

                <div className="hidden md:block min-w-0 truncate text-slate-500">
                    {isGift ? 'Сертификат' : order.city}
                </div>

                <div className="hidden md:block font-semibold text-slate-800 whitespace-nowrap text-right">
                    {total} р
                </div>

                <div className="md:hidden font-semibold text-slate-800 whitespace-nowrap text-right">
                    {total} р
                </div>

                <div className="flex justify-end">
                    <span
                        className={`text-[10px] md:text-xs inline-flex items-center justify-center text-center font-medium px-2 py-1 rounded-full whitespace-nowrap min-w-[70px] ${getStatusClass(order.status)}`}
                    >
                        {statusLabel}
                    </span>
                </div>

            </button>
        );
    }

    if (isGift) {
        const giftDetails = order.other || '';
        const recipientLine = /^Получатель:[ \t]*(\+375\d{9})[ \t]*(?:\r?\n|$)/.exec(giftDetails);
        const giftNote = recipientLine ? giftDetails.slice(recipientLine[0].length).trim() : giftDetails.trim();
        const paymentClass = order.isPayment === 'paid' ? 'bg-emerald-50 text-emerald-800' : 'bg-[#EAF1F8] text-[#274C77]';

        return (
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                {renderHeader(
                    <button type="button" onClick={onToggle} className="flex w-full items-center gap-3 border-b border-slate-200 px-4 py-3 text-left md:px-5" aria-expanded="true">
                        <i className="bi bi-caret-up-fill text-slate-700" aria-hidden="true" />
                        <span className="min-w-0 flex-1 text-sm font-semibold text-slate-800">Подарочный сертификат №{order.order_number}</span>
                        <span className={`shrink-0 rounded-full px-2 py-1 text-center text-[10px] font-medium md:text-xs ${paymentClass}`}>{statusLabel}</span>
                    </button>
                )}
                <div className="grid gap-3 p-3 text-sm md:grid-cols-2 md:gap-4 md:p-5">
                    <div className="min-w-0 rounded-md border border-[#D8E3ED] p-3 md:p-4">
                        <div className="mb-3 flex items-center gap-2.5 font-semibold text-blue-950">
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-blue-950"><i className="bi bi-gift" aria-hidden="true" /></span>
                            О сертификате
                        </div>
                        <dl className="mb-0 space-y-2">
                            <div className="flex flex-wrap justify-between gap-x-3">
                                <dt className="font-normal text-slate-500">Дата заказа</dt>
                                <dd className="mb-0 font-medium">{formatDate(order.createdAt)}</dd>
                            </div>
                            {recipientLine && (
                                <div className="flex flex-wrap justify-between gap-x-3">
                                    <dt className="font-normal text-slate-500">Телефон получателя</dt>
                                    <dd className="mb-0 font-medium tabular-nums">{recipientLine[1]}</dd>
                                </div>
                            )}
                            {giftNote && (
                                <div>
                                    <dt className="font-normal text-slate-500">Примечание</dt>
                                    <dd className="mb-0 mt-1 whitespace-pre-wrap break-words">{giftNote}</dd>
                                </div>
                            )}
                        </dl>
                    </div>
                    <div className="min-w-0 rounded-md border border-[#D8E3ED] p-3 md:p-4">
                        <div className="mb-3 flex items-center gap-2.5 font-semibold text-blue-950">
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-blue-950"><i className="bi bi-credit-card" aria-hidden="true" /></span>
                            Оплата
                        </div>
                        <div className="flex items-center justify-between gap-3 rounded-lg bg-[#F3F6FA] px-3 py-2">
                            <span>{order.isPayment === 'paid' ? 'Оплачено' : 'Сумма к оплате'}</span>
                            <strong className="whitespace-nowrap tabular-nums">{Number(total).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} р</strong>
                        </div>
                        {order.isPayment === 'wait' && (
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div>
                                    <p className="mb-1 text-slate-500">ЕРИП → E-POS</p>
                                    <span className="font-semibold tabular-nums">27307-1-{order.order_number}</span>
                                </div>
                                <button type="button" onClick={copyInvoice} className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-2 font-medium text-[#274C77] hover:bg-slate-50">
                                    <i className="bi bi-copy" aria-hidden="true" /> Скопировать
                                </button>
                            </div>
                        )}
                        {order.isPayment === 'none' && <p className="mb-0 mt-3 text-xs text-slate-500">Реквизиты появятся после выставления счёта.</p>}
                    </div>
                    {Number(order.status) === 0 && order.isPayment === 'none' && (
                        <button type="button" onClick={deleteCurrentOrder} className="justify-self-start rounded-md border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 md:col-span-2">Отменить заказ</button>
                    )}
                </div>
            </section>
        );
    }

    return (
        <div className="w-full bg-white rounded-xl shadow-sm border-[1.5px] border-slate-500/50 overflow-hidden">

            {renderHeader(
                <button
                    type="button"
                    onClick={onToggle}
                    className={`w-full flex items-center gap-4 px-4 md:px-5 py-3 text-left ${
                        headerExtra
                            ? 'h-full rounded-lg border border-slate-200 bg-white'
                            : 'border-b border-slate-200'
                    }`}
                >

                    <i className="bi bi-caret-up-fill text-slate-700 text-lg md:text-xl" />

                    <span className="min-w-0 truncate text-sm md:text-base font-semibold text-slate-800">
                        {renderOrderTitle()}
                    </span>

                </button>
            )}

            <div className="px-3 md:px-5 pt-3 md:pt-5">

                <div className="text-xs uppercase tracking-wide text-slate-400 font-semibold mb-2">
                    О заказе
                </div>

            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 px-3 md:px-5">

                <div className="bg-white rounded-md">

                    <button
                        type="button"
                        onClick={() => setShowDelivery(prev => !prev)}
                        className="w-full flex items-center gap-3 px-3 md:px-4 py-3 bg-white border border-[#D8E3ED] rounded-md text-left overflow-hidden hover:bg-[#DFEAF4] transition-colors"
                    >

                        <div className="w-8 h-8 rounded-full bg-white border-[1px] border-blue-950 flex items-center justify-center shrink-0">
                            <i className="bi bi-truck text-blue-950 text-sm" />
                        </div>

                        <div className="flex-1 min-w-0">

                            <div className="text-sm font-semibold text-blue-950 truncate">
                                Данные для отправки
                            </div>

                            <div className="text-xs text-slate-500 truncate mt-0.5">
                                {order.FIO}
                            </div>

                        </div>

                        <i
                            className={`bi ${
                                showDelivery
                                    ? 'bi-caret-up-fill'
                                    : 'bi-caret-down-fill'
                            } text-blue-950 text-lg shrink-0`}
                        />

                    </button>

                    {showDelivery && (
                        <div className="p-3 md:p-4 space-y-3 border-x border-b rounded-b-md bg-white">

                            <OrderInfo
                                icon="bi-calendar"
                                label="Дата заказа"
                                value={formatDate(order.createdAt)}
                            />

                            <OrderInfo
                                icon="bi-person"
                                label="Имя получателя"
                                value={order.FIO}
                            />

                            <OrderInfo
                                icon="bi-telephone"
                                label="Телефон"
                                value={formatPhone(order.phone)}
                            />

                            <OrderInfo
                                icon="bi-box-seam"
                                label="Способ отправки"
                                value={getPostName(order.typePost)}
                            />

                            <OrderInfo
                                icon="bi-building"
                                label="Город"
                                value={`${order.city || '—'}${
                                    ['R', 'R1', 'R2'].includes(order.typePost) &&
                                    order.postCode
                                        ? `, ${order.postCode}`
                                        : ''
                                }`}
                            />

                            <OrderInfo
                                icon="bi-geo-alt"
                                label="Адрес доставки"
                                value={`${order.adress || ''}${
                                    order.oblast
                                        ? ` (${order.oblast.replace(/\s+область$/i, ' обл.')})`
                                        : ''
                                }`}
                            />

                        </div>
                    )}

                </div>

                <div className="space-y-3">

                    <div className="bg-white rounded-md border px-3 py-3">

                        <div className="flex justify-between items-center">

                            <span className="text-xs text-slate-400">
                                Сумма заказа
                            </span>

                            <span className="text-base md:text-lg font-semibold text-blue-950">
                                {Number(order.price || 0).toFixed(2)} р
                            </span>

                        </div>

                        <div className="flex justify-between items-center mt-1 text-xs text-slate-500">

                            <span className="text-xs text-slate-400">
                                Пересылка
                            </span>

                            <span className="font-normal text-blue-950">
                                {Number(order.price_deliver || 0) === 0
                                    ? 'нет данных'
                                    : `${order.typePost === 'R1' ? '+' : '~'}${Number(order.price_deliver).toFixed(2)} р`
                                }
                            </span>

                        </div>

                        {order.status > 0 &&
                            order.status <= 4 &&
                            order.date_sent && (

                                <div className="flex items-center justify-between gap-3 mt-4">

                                    <span className="text-xs text-slate-400">
                                        Отправка ожидается
                                    </span>

                                    <span className="font-semibold text-blue-950 text-sm">
                                        {formatDate(order.date_sent)}
                                    </span>

                                </div>
                            )}

                        {[1, 2, 3, 4, 5, 7].includes(Number(order.status)) &&
                            order.isPayment !== 'none' && (

                                <div className="flex items-center justify-between gap-3 mt-4">

                                    <span className="text-xs text-slate-400">
                                        Оплата
                                    </span>

                                    <div className="flex items-center gap-2 font-medium text-[13px] text-blue-950">

                                        {['R1', 'E1', 'R2'].includes(order.typePost) ? (

                                            order.isPayment === 'paid' ? (

                                                <div className="text-green-700">
                                                    Заказ оплачен{' '}
                                                    <i className="bi bi-check-lg inline-flex items-center justify-center w-[20px] h-[20px] rounded-full border-[1px] border-green-700 leading-none" />
                                                </div>

                                            ) : (

                                                <div>
                                                    Ожидает оплаты{' '}
                                                    <i className="bi bi-clock-fill text-[12px]" />
                                                </div>

                                            )

                                        ) : (

                                            <div>при получении</div>

                                        )}

                                    </div>

                                </div>
                            )}

                    </div>

                    {['R1', 'E1', 'R2'].includes(order.typePost) &&
                        order.isPayment === 'wait' && (

                            <div className="bg-white px-3 py-3 border rounded-md text-black">

                                <div className="flex items-center gap-2 font-medium text-[13px] mb-2">
                                    <i className="bi bi-credit-card text-[12px]" />
                                    Данные для оплаты
                                </div>

                                <div className="text-[12px] leading-relaxed">

                                    <div>ЕРИП → E-POS</div>

                                    <div className="flex items-center gap-2 mt-0.5">

                                        <span>
                                            Номер счёта:{' '}

                                            <b className="font-mono tracking-wide">
                                                27307-1-{order.order_number}
                                            </b>
                                        </span>

                                        <button
                                            type="button"
                                            onClick={copyInvoice}
                                            className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-white border text-slate-900 hover:bg-slate-100 transition-colors"
                                            title="Скопировать номер счёта"
                                        >
                                            <i className="bi bi-clipboard text-[11px]" />
                                        </button>

                                    </div>

                                </div>

                            </div>
                        )}

                    <div className="bg-white p-3 space-y-3 border rounded-md">

                        <div className="flex items-center justify-between gap-2">

                            <span className="text-xs text-slate-400">
                                Статус:
                            </span>

                            <span
                                className={`text-xs md:text-sm font-semibold px-3 py-1.5 rounded-full ${getStatusClass(order.status)}`}
                            >
                                {STATUS_ORDER[order.status] || 'неизвестно'}
                            </span>

                            {order.status >= 0 && order.status <= 5 && (

                                <span className="text-xs text-slate-500 font-medium">
                                    Этап{' '}
                                    <span className="text-slate-700 font-bold">
                                        {order.status + 1}
                                    </span>{' '}
                                    из 6
                                </span>

                            )}

                        </div>

                        {order.status >= 0 && order.status <= 5 && (

                            <div className="w-full h-1.5 bg-[#D3DFEA] rounded-full overflow-hidden">

                                <div
                                    className="h-full bg-[#274C77] rounded-full transition-all duration-500"
                                    style={{
                                        width: `${((order.status + 1) / 6) * 100}%`
                                    }}
                                />

                            </div>

                        )}

                        <div className="text-xs md:text-sm text-slate-700 leading-relaxed">
                            {getStatusMessage()}
                        </div>

                    </div>

                    {(Number(order.status) === 5 || (Number(order.status) === 6 && isEuroPost && trackingNumber)) && (

                        <div className="bg-white border rounded-md p-3 space-y-2">

                            <div className="text-xs text-slate-400">
                                Номер для отслеживания
                            </div>

                            <div className="flex flex-wrap items-center gap-2">

                                <input
                                    value={order.codeOutside || '-'}
                                    readOnly
                                    className="flex-1 min-w-0 px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-mono text-slate-800 bg-white outline-none"
                                />

                                {order.codeOutside && (

                                    <button
                                        type="button"
                                        onClick={copyTrackingCode}
                                        className="w-8 h-8 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg flex items-center justify-center text-slate-600 transition-colors"
                                        title="Скопировать код отправления"
                                    >
                                        <i className="bi bi-clipboard text-[12px]" />
                                    </button>

                                )}

                                {order.typePost === 'R' && order.codeOutside && (

                                    <button
                                        type="button"
                                        onClick={() => {
                                            window.open(
                                                `https://belpost.by/Otsleditotpravleniye?number=${order.codeOutside}`,
                                                '_blank'
                                            );
                                        }}
                                        className={trackingButtonClass}
                                    >
                                        Отследить
                                    </button>

                                )}
                                {isEuroPost && trackingNumber && (
                                    <EuroPostTracking orderId={order.id} number={trackingNumber} buttonClassName={trackingButtonClass} />
                                )}

                            </div>

                        </div>

                    )}

                    {(order.other || order.bonusNote) && (

                        <div className="space-y-1 bg-white border rounded-md p-3">

                            <div className="text-xs text-slate-400">
                                Примечания:
                            </div>

                            <div className="w-full text-xs text-slate-700 whitespace-pre-wrap">
                                {[order.other, order.bonusNote].filter(Boolean).join('\n')}
                            </div>

                        </div>

                    )}

                </div>

            </div>

            <div className="p-3 mt-4 md:p-5">

                <div className="text-xs uppercase tracking-wide text-slate-400 font-semibold mb-2">
                    Файлы
                </div>

                <div className="space-y-2">

                    {(order.photos || []).map((el, index, photos) => (

                        <OrderFiles
                            key={`${el.id}-${index}`}
                            item={el}
                            isGiftMagnet={
                                Boolean(
                                    order.other?.includes(
                                        'Добавлен фотомагнит 5×8 см в подарок'
                                    )
                                ) &&
                                el.type === 'magnit' &&
                                photos
                                    .slice(0, index)
                                    .every(photo => photo.type !== 'magnit')
                            }
                            status={order.status}
                            settings={settings}
                            priceList={priceList}
                        />

                    ))}

                </div>

            </div>

        </div>
    );
};

const OrderInfo = ({ icon, label, value }) => {
    return (
        <div className="flex items-start gap-3">

            <i className={`bi ${icon} text-slate-400 mt-0.5 shrink-0`} />

            <div className="flex-1 min-w-0">

                <div className="text-xs text-slate-400">
                    {label}
                </div>

                <div className="font-normal text-slate-800 text-sm break-words">
                    {value || '—'}
                </div>

            </div>

        </div>
    );
};
