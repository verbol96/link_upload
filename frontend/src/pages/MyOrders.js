import { useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import _ from 'lodash';
import { useNavigate } from 'react-router-dom';
import { NavBar } from '../components/admin/NavBar';
import { Order } from '../components/myOrders/Order';
import { PartnerReward } from '../components/myOrders/PartnerReward';
import { getSettings } from '../http/dbApi';
import { $host } from '../http';
import { toast } from 'sonner';
import { partnerBalance } from '../lib/partnerReward';
import { changeSettlementDate, setPrivateOrders } from '../store/privatePageReducer';

const orderCountLabel = count => {
    const mod10 = count % 10;
    const mod100 = count % 100;

    const word = mod10 === 1 && mod100 !== 11
        ? 'заказ'
        : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
            ? 'заказа'
            : 'заказов';

    return `${count} ${word}`;
};

const MyOrders = () => {
    const dispatch = useDispatch();
    const user = useSelector(state => state.private.user);

    const isPartner = ['PARTNER', 'WORKER'].includes(user?.role);

    const settlementDate = user?.lastSettlementDate || null;
    const orders = useSelector(state => state.private.order);

    const [settings, setSettings] = useState([]);
    const navigate = useNavigate();

    const [search, setSearch] = useState('');
    const [showArchive, setShowArchive] = useState(false);
    const [editingDate, setEditingDate] = useState(false);
    const [draftDate, setDraftDate] = useState('');
    const [savingDate, setSavingDate] = useState(false);
    const [expandedOrderId, setExpandedOrderId] = useState(null);

    const savingDateRef = useRef(false);

    const saveSettlement = async event => {
        event.preventDefault();

        if (savingDateRef.current) return;

        savingDateRef.current = true;
        setSavingDate(true);

        try {
            await $host.put('api/auth/dataChange', {
                lastSettlementDate: draftDate || null
            });

            dispatch(changeSettlementDate(
                user.id,
                draftDate || null
            ));

            setEditingDate(false);
            setExpandedOrderId(null);

            toast.success('Дата расчёта сохранена');

        } catch (error) {
            toast.error(
                error.response?.data?.message ||
                'Не удалось сохранить дату расчёта'
            );
        } finally {
            savingDateRef.current = false;
            setSavingDate(false);
        }
    };

    useEffect(() => {
        const getPriceList = async () => {
            try {
                const data = await getSettings();
                setSettings(data);
            } catch (error) {
                console.error('Ошибка загрузки настроек:', error);
            }
        };

        getPriceList();
    }, []);

    useEffect(() => {
        const userId = user?.id;
        if (!userId) return;

        const controller = new AbortController();
        $host.get(`api/order/ordersUser/${userId}`, { signal: controller.signal })
            .then(({ data }) => {
                if (!controller.signal.aborted) dispatch(setPrivateOrders(userId, data));
            })
            .catch(() => {
                if (!controller.signal.aborted) toast.error('Не удалось обновить список заказов');
            });
        return () => controller.abort();
    }, [dispatch, user?.id]);

    const sortedOrders = useMemo(() => {
        const query = isPartner
            ? search.trim().toLocaleLowerCase('ru-RU')
            : '';

        const matching = query
            ? orders.filter(order => [
                order.order_number,
                order.FIO,
                order.phone,
                order.city,
                order.adress,
                order.codeOutside,
                order.other
            ].some(value =>
                String(value ?? '')
                    .toLocaleLowerCase('ru-RU')
                    .includes(query)
            ))
            : orders;

        return _.orderBy(matching, 'createdAt', 'desc');

    }, [orders, isPartner, search]);

    const { currentOrders, archivedOrders } = useMemo(() => {

        if (!isPartner) {
            return {
                currentOrders: sortedOrders.filter(
                    order => Number(order.status) !== 6
                ),
                archivedOrders: sortedOrders.filter(
                    order => Number(order.status) === 6
                )
            };
        }

        const beforeSettlement = order => {
            if (!settlementDate) return false;

            const date = new Date(order.createdAt);

            return !Number.isNaN(date.getTime()) &&
                date.toLocaleDateString('sv-SE', {
                    timeZone: 'Europe/Minsk'
                }) < settlementDate;
        };

        return {
            currentOrders: sortedOrders.filter(
                order => !beforeSettlement(order)
            ),
            archivedOrders: sortedOrders.filter(beforeSettlement)
        };

    }, [sortedOrders, isPartner, settlementDate]);

    const balance = useMemo(
        () => partnerBalance(orders, settlementDate),
        [orders, settlementDate]
    );

    const formattedSettlement = settlementDate
        ? settlementDate.split('-').reverse().join('.')
        : null;

    const currentTitle = isPartner
        ? formattedSettlement
            ? `С ${formattedSettlement}`
            : 'Без расчёта'
        : 'Текущие заказы';

    const archivedTitle = isPartner
        ? `До ${formattedSettlement}`
        : 'Архив заказов';

    const priceList = format => {
        return Number(
            settings.find(el => el.title === format)?.price || 0
        );
    };

    const renderOrders = list => (
        <div className="space-y-2">
            {list.map(order => (
                <Order
                    key={order.id}
                    order={order}
                    settings={settings}
                    priceList={priceList}
                    expanded={expandedOrderId === order.id}
                    onToggle={() => setExpandedOrderId(
                        prev => prev === order.id ? null : order.id
                    )}
                    showSurname={isPartner}
                    headerExtra={isPartner ? (
                        <PartnerReward
                            order={order}
                            compact
                            className="h-full w-full rounded-r-lg"
                        />
                    ) : null}
                />
            ))}
        </div>
    );

    const renderHeading = (title, count) => (
        <div className="mb-2.5 flex items-center justify-between gap-3 px-1 md:mb-3">

            <h2 className="text-[11px] font-medium uppercase tracking-wide text-[#64748B] md:text-xs">
                {title}
            </h2>

            <span className="shrink-0 text-[11px] text-[#94A3B8] md:text-xs">
                {orderCountLabel(count)}
            </span>

        </div>
    );

    return (
        <div className="flex min-h-screen flex-col bg-[#FAFBFD] text-slate-800">

            <NavBar />

            <main
                className={`mx-auto w-full ${
                    isPartner ? 'max-w-5xl' : 'max-w-4xl'
                } flex-1 px-3 py-4 md:px-6 md:py-6`}
            >

                {isPartner && (
                    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-xs">

                        <input
                            type="search"
                            aria-label="Поиск заказов"
                            placeholder="Поиск"
                            value={search}
                            onChange={event => setSearch(event.target.value)}
                            className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 px-3 outline-none focus:border-[#274C77] md:max-w-[240px]"
                        />

                        <button
                            type="button"
                            aria-pressed={showArchive}
                            onClick={() => setShowArchive(value => !value)}
                            className={`h-9 shrink-0 rounded-lg border px-3 transition-colors ${
                                showArchive
                                    ? 'border-[#274C77] bg-[#EAF0F7] text-[#274C77]'
                                    : 'border-slate-200 text-slate-600'
                            }`}
                        >
                            Показать архив
                        </button>

                        <div className="flex w-full min-h-9 items-center justify-between gap-1 md:ml-auto md:w-auto md:justify-end md:gap-3">

                            <span className="shrink-0 whitespace-nowrap ml-2 text-slate-500 md:mr-6">
                                Баланс:{' '}
                                <b
                                    className="font-medium tabular-nums text-slate-800"
                                    data-testid="partner-balance"
                                >
                                    {balance.toLocaleString('ru-RU', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2
                                    })} р
                                </b>
                            </span>

                            {editingDate ? (
                                <form
                                    onSubmit={saveSettlement}
                                    className="flex min-w-0 items-center gap-1"
                                >

                                    <input
                                        type="date"
                                        aria-label="Дата расчёта"
                                        value={draftDate}
                                        disabled={savingDate}
                                        onChange={event => setDraftDate(event.target.value)}
                                        className="h-9 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 outline-none focus:border-[#274C77]"
                                    />

                                    <button
                                        type="submit"
                                        disabled={savingDate}
                                        aria-label="Сохранить дату расчёта"
                                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#274C77] hover:bg-slate-100 disabled:opacity-40 md:h-9 md:w-9"
                                    >
                                        <i
                                            className={`bi ${
                                                savingDate
                                                    ? 'bi-hourglass-split'
                                                    : 'bi-check-lg'
                                            }`}
                                            aria-hidden="true"
                                        />
                                    </button>

                                    <button
                                        type="button"
                                        disabled={savingDate}
                                        onClick={() => setEditingDate(false)}
                                        aria-label="Отменить изменение даты"
                                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-40 md:h-9 md:w-9"
                                    >
                                        <i className="bi bi-x-lg" aria-hidden="true" />
                                    </button>

                                </form>
                            ) : (
                                <div className="flex min-w-0 items-center gap-1">

                                    <span className="text-slate-500 whitespace-nowrap">
                                        Последний расчёт:{' '}
                                        <b className="font-medium text-slate-700">
                                            {formattedSettlement || '—'}
                                        </b>
                                    </span>

                                    <button
                                        type="button"
                                        onClick={() => {
                                            setDraftDate(settlementDate || '');
                                            setEditingDate(true);
                                        }}
                                        aria-label="Изменить дату расчёта"
                                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 md:h-9 md:w-9"
                                    >
                                        <i className="bi bi-pencil" aria-hidden="true" />
                                    </button>

                                </div>
                            )}

                        </div>

                    </div>
                )}

                {orders.length === 0 ? (

                    <div className="mx-auto mt-6 w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">

                        <div className="p-6 text-center">

                            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-slate-100">
                                <i className="bi bi-bag text-xl text-slate-700" />
                            </div>

                            <h3 className="text-sm font-semibold text-slate-800">
                                Заказов пока нет
                            </h3>

                            <p className="mt-1 text-xs text-slate-500">
                                После оформления заказа он появится здесь.
                            </p>

                            <button
                                type="button"
                                onClick={() => navigate('/web')}
                                className="mt-4 inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-slate-700 px-4 text-xs font-medium text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2"
                            >
                                Оформить заказ
                            </button>

                        </div>

                    </div>

                ) : (

                    <div className="mt-4">

                        {isPartner &&
                            !currentOrders.length &&
                            (!showArchive || !archivedOrders.length) && (

                                <p className="py-8 text-center text-xs text-slate-500">
                                    {search.trim()
                                        ? 'По вашему запросу ничего не найдено'
                                        : 'Заказов с даты расчёта пока нет'}
                                </p>
                            )}

                        {currentOrders.length > 0 && (
                            <section aria-label={currentTitle}>

                                {renderHeading(
                                    currentTitle,
                                    currentOrders.length
                                )}

                                {renderOrders(currentOrders)}

                            </section>
                        )}

                        {archivedOrders.length > 0 &&
                            (!isPartner || showArchive) && (

                                <section
                                    aria-label={archivedTitle}
                                    className={currentOrders.length > 0
                                        ? 'mt-7 md:mt-8'
                                        : ''}
                                >

                                    {renderHeading(
                                        archivedTitle,
                                        archivedOrders.length
                                    )}

                                    {renderOrders(archivedOrders)}

                                </section>
                            )}

                    </div>

                )}

            </main>

        </div>
    );
};

export default MyOrders;
