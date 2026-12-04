const ToolButton = ({
    icon,
    title,
    active = false,
    disabled = false,
    onClick,
    children
}) => (
    <button
        type="button"
        title={title}
        disabled={disabled}
        onClick={onClick}
        className={`
            w-10 h-10 shrink-0
            flex items-center justify-center
            rounded-full
            transition-colors
            disabled:opacity-30
            disabled:cursor-not-allowed
            ${active
                ? 'bg-[#E7ECF0] text-[#274C77]'
                : 'text-slate-500 hover:bg-[#F0F3F5]'
            }
        `}
    >
        {icon && <i className={`bi ${icon} text-lg`} />}
        {children}
    </button>
);

const Separator = () => (
    <div className="w-7 h-px bg-slate-200 my-1" />
);

export const EditorToolbar = ({
    disabled = false,
    auto = true,
    landscape = false,
    allowWhiteBorders = true,
    zoom = 1,
    minZoom = 1,
    maxZoom = 4,
    onAutoCrop,
    onRotate,
    onOrientation,
    onWhiteBorders,
    onZoom
}) => {

    const currentZoom = Math.min(
        maxZoom,
        Math.max(minZoom, zoom)
    );

    return (
        <div className="
            flex flex-col items-center
            gap-1
            bg-white
            rounded-full
            border border-slate-200
            shadow-sm
            px-1.5 py-3
            shrink-0
        ">

            <ToolButton
                title="Автоматическое кадрирование"
                active={auto}
                disabled={disabled}
                onClick={onAutoCrop}
            >
                <span className="text-sm font-semibold">
                    AI
                </span>
            </ToolButton>

            <ToolButton
                icon="bi-arrow-clockwise"
                title="Повернуть фотографию"
                disabled={disabled}
                onClick={onRotate}
            />

            {onOrientation && (
                <ToolButton
                    icon="bi-arrow-repeat"
                    title="Сменить ориентацию"
                    disabled={disabled}
                    onClick={onOrientation}
                />
            )}

            <ToolButton
    icon="bi-view-list inline-block rotate-90"
    title="Вписать фотографию целиком"
    disabled={disabled}
    onClick={() => onWhiteBorders?.(
        !allowWhiteBorders
    )}
/>

            <Separator />

            <ToolButton
                icon="bi-plus-lg"
                title="Увеличить масштаб"
                disabled={
                    disabled ||
                    currentZoom >= maxZoom - 0.001
                }
                onClick={() => onZoom?.(
                    Math.min(maxZoom, currentZoom * 1.1)
                )}
            />

            <div className="
                flex items-center justify-center
                w-10 h-28
            ">
                <input
                    type="range"
                    aria-label="Масштаб"
                    min={minZoom}
                    max={maxZoom}
                    step="0.001"
                    value={currentZoom}
                    disabled={disabled}
                    onChange={event =>
                        onZoom?.(Number(event.target.value))
                    }
                    className="
                        w-4 h-24
                        cursor-pointer
                        disabled:opacity-40
                    "
                    style={{
                        writingMode: 'vertical-lr',
                        direction: 'rtl',
                        accentColor: '#274C77'
                    }}
                />
            </div>

            <ToolButton
                icon="bi-dash-lg"
                title="Уменьшить масштаб"
                disabled={
                    disabled ||
                    currentZoom <= minZoom + 0.001
                }
                onClick={() => onZoom?.(
                    Math.max(minZoom, currentZoom / 1.1)
                )}
            />

        </div>
    );
};

export default EditorToolbar;