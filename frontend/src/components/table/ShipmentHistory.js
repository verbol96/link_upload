const formatHistoryDate = date => {
    const day = date?.slice(0, 10).split('-').reverse().join('.') || '—';
    const time = date?.slice(11, 16);
    return time ? `${day} (${time})` : day;
};

export const ShipmentHistory = ({ history, loading, error, placeLabel = 'Место', compact = false }) => (
    <div className="min-w-0" aria-live="polite" aria-busy={loading}>
        {loading ? (
            <p className="py-2 text-sm text-slate-600">Получаем историю отправления…</p>
        ) : error ? (
            <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>
        ) : !history.length ? (
            <p className="py-2 text-sm text-slate-600">История отправления пока отсутствует</p>
        ) : compact ? (
            <ol className="m-0 list-none divide-y divide-slate-100 p-0" aria-label="История отправления">
                {history.map((item, index) => (
                    <li key={item.id ?? index} className={`grid gap-1 px-2.5 py-2 sm:grid-cols-[138px_minmax(0,1fr)] sm:gap-3 ${index === 0 ? 'rounded-lg bg-[#edf3f9]' : ''}`}>
                        <time dateTime={item.date?.replace(' ', 'T') || undefined} className="text-xs tabular-nums text-slate-500">
                            {formatHistoryDate(item.date)}
                        </time>
                        <div className="min-w-0">
                            <p className={`m-0 break-words text-sm ${index === 0 ? 'font-semibold text-[#274C77]' : 'text-slate-800'}`}>{item.event}</p>
                            {item.place && <p className="m-0 mt-0.5 text-xs text-slate-500">{item.place}</p>}
                        </div>
                    </li>
                ))}
            </ol>
        ) : (
            <div className="min-w-0">
                <table className="w-full table-fixed text-left text-xs leading-snug">
                    <caption className="sr-only">История отправления</caption>
                    <colgroup>
                        <col className="w-[128px] sm:w-[145px]" />
                        <col className="w-[30%]" />
                        <col />
                    </colgroup>
                    <thead className="text-[11px] font-medium text-slate-500">
                        <tr>
                            <th scope="col" className="pb-2 pr-3 font-medium">Дата и время</th>
                            <th scope="col" className="pb-2 pr-3 font-medium">Статус</th>
                            <th scope="col" className="pb-2 font-medium">{placeLabel}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {history.map((item, index) => (
                            <tr key={item.id ?? index} className={index === 0 ? 'bg-[#274C77]/5' : ''}>
                                <td className="whitespace-nowrap py-1.5 pr-3 align-top tabular-nums text-slate-600">
                                    {formatHistoryDate(item.date)}
                                </td>
                                <td className={`whitespace-nowrap py-1.5 pr-3 align-top ${index === 0 ? 'font-semibold text-[#274C77]' : 'text-slate-800'}`}>
                                    <span className="block truncate" title={item.event}>{item.event}</span>
                                </td>
                                <td className="whitespace-nowrap py-1.5 align-top text-slate-600">
                                    <span className="block truncate" title={[item.place, item.index].filter(Boolean).join(' · ')}>
                                        {item.place || '—'}
                                        {item.index && <span className="text-[11px]"> · {item.index}</span>}
                                    </span>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        )}
    </div>
);
