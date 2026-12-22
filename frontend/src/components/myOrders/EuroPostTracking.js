import { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { $host } from '../../http';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '../../ui/dialog';
import { ShipmentHistory } from '../table/ShipmentHistory';

export function EuroPostTracking({ orderId, number, buttonClassName }) {
    const [open, setOpen] = useState(false);
    const [result, setResult] = useState(null);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!open) return;
        const controller = new AbortController();
        $host.get(`api/ep/my-orders/${encodeURIComponent(orderId)}/history`, { signal: controller.signal })
            .then(({ data }) => { if (!controller.signal.aborted) setResult(data); })
            .catch(error => {
                if (!controller.signal.aborted) {
                    setError(error.response?.data?.message || 'Не удалось получить историю Европочты');
                }
            });
        return () => controller.abort();
    }, [open, orderId, number]);

    return <Dialog open={open} onOpenChange={next => {
        if (next) {
            setResult(null);
            setError('');
        }
        setOpen(next);
    }}>
        <DialogTrigger asChild>
            <button type="button" className={buttonClassName}>Отследить</button>
        </DialogTrigger>
        <DialogContent className="max-h-[85dvh] w-[calc(100%-24px)] max-w-lg overflow-y-auto rounded-2xl p-4 sm:p-6">
            <div className="flex items-center gap-3 pr-7">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#274C77] text-white">
                    <Package size={22} strokeWidth={1.7} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                    <DialogTitle className="text-base">Отправление Европочты</DialogTitle>
                    <DialogDescription className="mt-1 break-all font-mono text-xs">{result?.number || number}</DialogDescription>
                </div>
            </div>
            <ShipmentHistory compact history={result?.history || []} loading={!result && !error} error={error} />
        </DialogContent>
    </Dialog>;
}
