import { useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import { toast } from 'sonner';
import { $host } from '../../http';
import { updateOrderPrivate } from '../../store/privatePageReducer';
import { normalizePartnerReward } from '../../lib/partnerReward';

export const PartnerReward = ({
    order,
    className = '',
    compact = false
}) => {
    const dispatch = useDispatch();
    const [editing, setEditing] = useState(false);
    const [value, setValue] = useState('');
    const [saving, setSaving] = useState(false);
    const pending = useRef(false);

    const save = async event => {
        event.preventDefault();

        if (pending.current) return;

        const amount = normalizePartnerReward(value);

        if (amount === undefined) {
            toast.error('Укажите сумму от 0 с точностью до копейки');
            return;
        }

        pending.current = true;
        setSaving(true);

        try {
            const { data } = await $host.put(
                `api/order/updateOrder/${order.id}`,
                { partnerReward: amount }
            );

            if (!Object.prototype.hasOwnProperty.call(
                data || {}, 'partnerReward'
            )) {
                throw new Error('Сумма не сохранена');
            }

            dispatch(updateOrderPrivate(order.id, {
                partnerReward: data.partnerReward
            }));

            setEditing(false);
        } catch (error) {
            toast.error(
                error.response?.data?.message ||
                'Не удалось сохранить вознаграждение'
            );
        } finally {
            pending.current = false;
            setSaving(false);
        }
    };

    return (
        <div
            title="Вознаграждение"
            className={`flex min-h-10 min-w-0 items-center justify-end gap-1 bg-white px-2 py-1 text-xs ${className}`}
        >
            {!compact && (
                <span className="mr-auto text-slate-400">
                    Вознаграждение
                </span>
            )}

            {editing ? (
                <form
                    onSubmit={save}
                    className="flex min-w-0 flex-1 items-center gap-0.5"
                >
                    <input
                        aria-label="Сумма вознаграждения, р"
                        autoFocus
                        type="text"
                        inputMode="decimal"
                        value={value}
                        disabled={saving}
                        onChange={event => setValue(event.target.value)}
                        className="h-8 w-0 min-w-0 flex-1 rounded-md border border-slate-200 px-1 text-right text-base outline-none focus:border-[#274C77] md:text-xs"
                    />

                    <button
                        type="submit"
                        disabled={saving}
                        aria-label="Сохранить вознаграждение"
                        className="flex h-7 w-6 shrink-0 items-center justify-center rounded-md text-[#274C77] hover:bg-slate-100 disabled:opacity-40"
                    >
                        <i className="bi bi-check-lg" aria-hidden="true" />
                    </button>

                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => setEditing(false)}
                        aria-label="Отменить изменение вознаграждения"
                        className="flex h-7 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 disabled:opacity-40"
                    >
                        <i className="bi bi-x-lg" aria-hidden="true" />
                    </button>
                </form>
            ) : (
                <>
                    <span className="min-w-0 whitespace-nowrap font-medium tabular-nums text-slate-700">
                        {order.partnerReward == null
                            ? '—'
                            : `${Number(order.partnerReward).toLocaleString('ru-RU', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2
                            })} р`
                        }
                    </span>

                    <button
                        type="button"
                        onClick={() => {
                            setValue(
                                order.partnerReward == null
                                    ? ''
                                    : String(order.partnerReward)
                            );
                            setEditing(true);
                        }}
                        aria-label="Изменить вознаграждение"
                        className="flex h-8 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100"
                    >
                        <i className="bi bi-pencil" aria-hidden="true" />
                    </button>
                </>
            )}
        </div>
    );
};