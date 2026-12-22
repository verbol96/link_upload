import { useRef, useState } from 'react';
import { $host } from '../../http';
import { Button } from '../../ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../../ui/dialog';
import { Package } from 'lucide-react';
import { ShipmentHistory } from './ShipmentHistory';
import { printBelpostFullLabel } from './BelpostFullLabel';

export const BelpostTracking = ({ number, onPrint, labelOrder }) => {
    const [open, setOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState(null);
    const [error, setError] = useState('');
    const pending = useRef(false);
    const code = number.trim().toUpperCase();

    const check = async () => {
        if (pending.current) return;
        pending.current = true;
        setOpen(true);
        setLoading(true);
        setError('');
        setResult(null);
        try {
            const { data } = await $host.post('api/order/belpost/check', { number: code });
            if (!Array.isArray(data?.history)) throw new Error('Некорректный ответ сервера');
            setResult(data);
        } catch (err) {
            setError(err.response?.data?.message || 'Не удалось получить статусы Белпочты');
        } finally {
            pending.current = false;
            setLoading(false);
        }
    };

    const history = result?.number === code ? result.history : [];

    return (
        <div className="mt-3 min-w-0">
            <div className="flex justify-end gap-2">
                <Button
                    type="button"
                    className="bg-[#274C77] text-white hover:bg-[#1E3A5D] hover:text-white"
                    variant="secondary"
                    size="sm"
                    onClick={onPrint}
                    title="Печать ярлыка"
                    aria-label="Печать ярлыка"
                >
                    <i className="bi bi-printer" aria-hidden="true" />
                </Button>
                {labelOrder && <Button
                    type="button"
                    className="gap-1.5 bg-[#274C77] text-white hover:bg-[#1E3A5D] hover:text-white"
                    variant="secondary"
                    size="sm"
                    onClick={() => printBelpostFullLabel({ ...labelOrder, track: code })}
                    title="Полный ярлык Белпочты 10 × 15 см"
                >
                    <i className="bi bi-printer" aria-hidden="true" />
                    full
                </Button>}
                {code && (
                <Button
                    type="button"
                    className="gap-2 bg-[#274C77] text-white hover:bg-[#1E3A5D] hover:text-white"
                    variant="secondary"
                    size="sm"
                    onClick={check}
                    disabled={loading}
                >
                    <i className={`bi ${loading ? 'bi-arrow-repeat animate-spin' : 'bi-search'}`} aria-hidden="true" />
                    {loading ? 'Проверяем…' : 'Проверить'}
                </Button>
                )}
            </div>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="w-[calc(100%-24px)] max-w-[680px] max-h-[90dvh] overflow-y-auto rounded-2xl p-5 sm:p-6">
                    <div className="flex items-center gap-3 pr-5">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#274C77] text-white">
                            <Package size={25} strokeWidth={1.7} />
                        </div>
                        <div className="min-w-0">
                            <DialogDescription className="text-xs text-slate-500">
                                Отправление Белпочты
                            </DialogDescription>
                            <DialogTitle className="mt-1 break-all text-lg font-semibold">{code}</DialogTitle>
                        </div>
                    </div>
                    <ShipmentHistory history={history} loading={loading} error={error} />
                </DialogContent>
            </Dialog>
        </div>
    );
};
