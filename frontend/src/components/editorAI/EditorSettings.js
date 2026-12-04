export const EditorSettings = ({
    embedded = false,
    original = false,
    locked = false,
    busy = false,
    paused = false,
    formats = [],
    format,
    formatsLoading = false,
    formatsError,
    diagnostics = false,
    onOriginalChange,
    onFormatChange,
    onDiagnosticsChange,
    onOpenSettings
}) => {

    const disabled = locked || busy || paused;

    return (
        <div className="
            shrink-0
            bg-[#F0F3F5]
            px-8 lg:px-10 pt-2 pb-2
        ">

            <div className="
                flex items-center
                justify-between
                gap-4
            ">

                {/* Левая часть — размер и настройки */}

                <div className="
                    flex items-center
                    gap-3 min-w-0
                ">

                    <span className="
                        text-sm text-slate-600
                        whitespace-nowrap
                    ">

                        Размер:

                    </span>

                    <select
                        value={format?.id || ''}
                        disabled={
                            disabled ||
                            formatsLoading ||
                            original
                        }
                        onChange={event => {

                            const selected = formats.find(
                                item =>
                                    String(item.id) ===
                                    event.target.value
                            );

                            if (selected) {
                                onFormatChange?.(selected);
                            }

                            event.target.blur();
                        }}
                        className="
                            h-6
                            min-w-[130px]
                            max-w-[240px]
                            bg-white
                            border border-slate-200
                            rounded-lg
                            px-3
                            text-sm text-slate-700
                            outline-none
                            cursor-pointer
                            disabled:opacity-50
                            disabled:cursor-not-allowed
                        "
                    >

                        {formatsLoading && (
                            <option value="">
                                Загрузка...
                            </option>
                        )}

                        {!formatsLoading &&
                            !formats.length && (
                                <option value="">
                                    Нет размеров
                                </option>
                            )
                        }

                        {formats.map(item => (

                            <option
                                key={item.id}
                                value={item.id}
                            >

                                {item.name ||
                                    `${item.width}×${item.height}`}

                            </option>

                        ))}

                    </select>

                    <button
                        type="button"
                        title="Настройки размеров"
                        disabled={
                            disabled ||
                            !onOpenSettings
                        }
                        onClick={onOpenSettings}
                        className="
                            w-10 h-10
                            shrink-0
                            flex items-center
                            justify-center
                            rounded-lg
                            text-slate-500
                            hover:bg-slate-200
                            transition-colors
                            disabled:opacity-40
                        "
                    >

                        <i className="bi bi-gear text-lg" />

                    </button>

                </div>

                {/* Правая часть */}

                <div className="
                    flex items-center
                    justify-end
                    gap-6 shrink-0
                ">

                    {/* Диагностика */}

                    {!original && (

                        <label className="
                            flex items-center
                            gap-2 shrink-0
                            text-sm text-slate-600
                            cursor-pointer
                            select-none
                        ">

                            <input
                                type="checkbox"
                                checked={diagnostics}
                                disabled={disabled}
                                onChange={event =>
                                    onDiagnosticsChange?.(
                                        event.target.checked
                                    )
                                }
                                className="
                                    w-4 h-4
                                    accent-[#274C77]
                                    cursor-pointer
                                    disabled:opacity-50
                                "
                            />

                            Диагностика

                        </label>

                    )}

                    {/* Скачивание оригиналов */}

                    {embedded && (

                        <label className="
                            flex items-center
                            gap-2 shrink-0
                            text-sm text-slate-600
                            cursor-pointer
                            select-none
                            whitespace-nowrap
                        ">

                            <input
                                type="checkbox"
                                checked={original}
                                disabled={disabled}
                                onChange={event => {

                                    onOriginalChange?.(
                                        event.target.checked
                                    );

                                    event.target.blur();
                                }}
                                className="
                                    w-4 h-4
                                    accent-[#274C77]
                                    cursor-pointer
                                    disabled:opacity-50
                                "
                            />

                            Скачать оригиналы

                        </label>

                    )}

                </div>

            </div>

            {formatsError && (

                <div className="
                    mt-2 text-xs text-red-500
                ">

                    {formatsError}

                </div>

            )}

        </div>
    );
};

export default EditorSettings;