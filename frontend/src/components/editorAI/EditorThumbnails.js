
import { useState, useEffect, useRef } from 'react';
import { getEditorPreview } from '../../http/editorApi';

// Общий кеш также объединяет одновременные запросы одного превью.
const previewCache = new Map();
const CACHE_LIMIT = 150;

export const loadStoredPreview = (id, size = 'large') => {
    const key = `${size}:${id}`;
    if (previewCache.has(key)) return previewCache.get(key);
    const request = getEditorPreview(id, size).then(url => {
        if (previewCache.size > CACHE_LIMIT) {
            const oldest = previewCache.keys().next().value;
            const evicted = previewCache.get(oldest);
            previewCache.delete(oldest);
            evicted.then(value => URL.revokeObjectURL(value)).catch(() => {});
        }
        return url;
    }).catch(error => {
        previewCache.delete(key);
        throw error;
    });
    previewCache.set(key, request);
    return request;
};

export const useStoredPreview = (id, size = 'small', enabled = true) => {
    const [preview, setPreview] = useState(null);
    useEffect(() => {
        if (!id || !enabled) return;
        let cancelled = false;
        loadStoredPreview(id, size).then(url => {
            if (!cancelled) setPreview({ id, size, url });
        }).catch(error => {
            if (!cancelled) console.error('Ошибка загрузки предпросмотра:', error);
        });
        return () => { cancelled = true; };
    }, [id, size, enabled]);
    return enabled && preview?.id === id && preview?.size === size ? preview.url : null;
};

// Загрузка локальных фотографий

export const PhotoUpload = ({
    onUpload,
    onChange,
    disabled = false,
    children,
    className = ''
}) => {

    const inputRef = useRef(null);

    return (
        <div className={className}>

            <input
                ref={inputRef}
                type="file"
                accept="image/*,.heic,.heif,.tif,.tiff"
                multiple
                disabled={disabled}
                className="hidden"
                onChange={event => {
                    const handler = onUpload || onChange;
                    handler?.(event);
                    event.target.value = '';
                }}
            />

            <button
                type="button"
                title="Добавить фотографии"
                disabled={disabled}
                onClick={() => inputRef.current?.click()}
                className="
                    w-full h-full
                    flex items-center justify-center
                    disabled:opacity-40
                    disabled:cursor-not-allowed
                "
            >
                {children || (
                    <i className="bi bi-plus-lg text-lg" />
                )}
            </button>

        </div>
    );
};

// Отдельная миниатюра

const Thumbnail = ({
    photo,
    active,
    original,
    disabled,
    removeDisabled,
    folderMode,
    onSelect,
    onRemove
}) => {

    const storedPreview = useStoredPreview(
        photo.id,
        'small',
        photo.source === 'server'
    );

    const preview = photo.source === 'server'
        ? storedPreview
        : photo.preview || photo.thumbnail;

    const rotation = original
        ? 0
        : photo.rotation || 0;

    return (
        <div
            data-photo-id={photo.id}
            className="relative shrink-0 group"
        >

            <button
                type="button"
                disabled={disabled}
                onClick={() => onSelect?.(photo.id)}
                title={photo.file?.name || photo.name}
                className={`
                    relative
                    w-[82px] h-[82px]
                    rounded-lg
                    overflow-hidden
                    border-2
                    flex items-center justify-center
                    transition-colors
                    ${
                        active
                            ? 'border-[#274C77] bg-white'
                            : 'border-transparent bg-[#E4E9ED]'
                    }
                `}
            >

                {preview ? (
                    <img
                        src={preview}
                        alt=""
                        draggable={false}
                        className="
                            w-full h-full
                            object-contain
                            select-none
                        "
                        style={{
                            transform: `rotate(${rotation}deg)`
                        }}
                    />
                ) : (
                    <i className="
                        bi bi-image
                        text-xl text-slate-400
                    " />
                )}

                {!original && photo.status === 'processing' && (
                    <div className="
                        absolute bottom-1 right-1
                        w-5 h-5 rounded-full
                        bg-white
                        flex items-center justify-center
                    ">
                        <i className="
                            bi bi-arrow-repeat
                            animate-spin
                            text-[#274C77] text-xs
                        " />
                    </div>
                )}

                {!original && photo.status === 'error' && (
                    <div className="
                        absolute bottom-1 right-1
                        w-5 h-5 rounded-full
                        bg-white
                        flex items-center justify-center
                    ">
                        <i className="
                            bi bi-exclamation-circle-fill
                            text-red-500 text-xs
                        " />
                    </div>
                )}

            </button>

            {!folderMode && !removeDisabled && (
                <button
                    type="button"
                    title="Удалить фотографию"
                    onClick={() => onRemove?.(photo.id)}
                    className="
                        absolute top-1 right-1
                        w-5 h-5
                        flex items-center justify-center
                        rounded-full
                        bg-black/60 text-white
                        opacity-0
                        group-hover:opacity-100
                        focus:opacity-100
                        transition-opacity
                    "
                >
                    <i className="bi bi-x text-sm" />
                </button>
            )}

        </div>
    );
};

// Нижняя панель редактора

export const EditorThumbnails = ({
    photos = [],
    activeId,
    original = false,
    paused = false,
    locked = false,
    busy = false,
    folderMode = false,
    embedded = false,
    outputFormat = 'jpeg',
    zipLoading = false,
    zipProgress,
    renderError,
    onSelect,
    onRemove,
    onClear,
    onDownloadAll,
    onOutputFormatChange,
    onOverview
}) => {

    const [expanded, setExpanded] = useState(false);

    const listRef = useRef(null);

    const activeIndex = photos.findIndex(
        photo => photo.id === activeId
    );

    const activePhoto = photos[activeIndex];

    const total = photos.length;

    const readyCount = photos.filter(
        photo => photo.status === 'ready'
    ).length;

const navigationDisabled =
    locked || paused || zipLoading;

    const editingDisabled =
        busy || locked || paused || zipLoading;

    const downloadDisabled =
        editingDisabled ||
        !total ||
        (!original && readyCount !== total) ||
        !onDownloadAll;

    const selectPrevious = () => {

        if (
            navigationDisabled ||
            activeIndex <= 0
        ) return;

        onSelect?.(
            photos[activeIndex - 1].id
        );
    };

    const selectNext = () => {

        if (
            navigationDisabled ||
            activeIndex < 0 ||
            activeIndex >= total - 1
        ) return;

        onSelect?.(
            photos[activeIndex + 1].id
        );
    };

    // Скрытие миниатюр при очистке редактора

    useEffect(() => {
        if (!total) {
            setExpanded(false);
        }
    }, [total]);

    // Прокрутка к активной миниатюре

    useEffect(() => {

        if (!expanded || !listRef.current) return;

        const container = listRef.current;

        const element = Array.from(
            container.children
        ).find(item =>
            item.dataset.photoId === String(activeId)
        );

        if (!element) return;

        const left =
            element.offsetLeft -
            (container.clientWidth - element.offsetWidth) / 2;

        container.scrollTo({
            left,
            behavior: 'smooth'
        });

    }, [activeId, expanded]);

    // Горизонтальная прокрутка колесом мыши

    useEffect(() => {

        const element = listRef.current;

        if (!expanded || !element) return;

        const handleWheel = event => {

            if (
                element.scrollWidth <=
                element.clientWidth
            ) return;

            if (
                Math.abs(event.deltaX) >=
                Math.abs(event.deltaY)
            ) return;

            event.preventDefault();

            element.scrollLeft += event.deltaY;
        };

        element.addEventListener(
            'wheel',
            handleWheel,
            { passive: false }
        );

        return () => {
            element.removeEventListener(
                'wheel',
                handleWheel
            );
        };

    }, [expanded, total]);

    const buttonClass = `
        h-9
        flex items-center justify-center
        rounded-lg
        bg-white
        text-slate-600
        hover:bg-slate-200
        transition-colors
        disabled:opacity-30
        disabled:cursor-not-allowed
    `;

    return (
        <div className="
            shrink-0
            bg-[#F0F3F5]
            px-4 lg:px-6
            pt-3 pb-3
        ">

            {/* Миниатюры */}

            {expanded && total > 0 && (
                <div
                    ref={listRef}
                    className="
                        relative
                        flex items-center gap-2
                        overflow-x-auto
                        overflow-y-hidden
                        pb-3
                    "
                >

                    {photos.map(photo => (
                        <Thumbnail
                            key={photo.id}
                            photo={photo}
                            active={photo.id === activeId}
                            original={original}
                            disabled={navigationDisabled}
                            removeDisabled={editingDisabled}
                            folderMode={folderMode}
                            onSelect={onSelect}
                            onRemove={onRemove}
                        />
                    ))}

                </div>
            )}

            {/* Основная нижняя панель */}

            <div className="
                grid
                grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]
                items-center gap-3
            ">

                {/* Превью и название фотографии */}

                <div className="
                    flex items-center gap-3
                    min-w-0
                ">

                    <button
                        type="button"
                        title={
                            expanded
                                ? 'Скрыть миниатюры'
                                : 'Показать миниатюры'
                        }
                        aria-expanded={expanded}
                        disabled={!total}
                        onClick={() =>
                            setExpanded(value => !value)
                        }
                        className={`
                            ${buttonClass}
                            gap-2 px-3 shrink-0
                            ${
                                expanded
                                    ? 'text-[#274C77]'
                                    : ''
                            }
                        `}
                    >

                        <i className="bi bi-images" />

                        <span className="text-xs">
                            Превью
                        </span>

                        <i className={`
                            bi text-[10px]
                            ${
                                expanded
                                    ? 'bi-chevron-down'
                                    : 'bi-chevron-up'
                            }
                        `} />

                    </button>

                    <span
                        className="
                            text-xs
                            text-slate-500
                            truncate
                        "
                        title={
                            activePhoto?.file?.name ||
                            activePhoto?.name
                        }
                    >
                        {activePhoto?.file?.name ||
                            activePhoto?.name ||
                            ''}
                    </span>

                </div>

                {/* Навигация */}

                <div className="
                    flex items-center
                    gap-2 sm:gap-4
                ">

                    <button
                        type="button"
                        title="Предыдущая фотография"
                        disabled={
                            navigationDisabled ||
                            activeIndex <= 0
                        }
                        onClick={selectPrevious}
                        className="
                            w-9 h-9
                            rounded-full
                            bg-white
                            flex items-center justify-center
                            text-[#274C77]
                            hover:bg-slate-200
                            disabled:opacity-30
                            disabled:cursor-not-allowed
                        "
                    >
                        <i className="bi bi-chevron-left" />
                    </button>

                    <span className="
                        min-w-[65px]
                        text-center
                        text-sm font-medium
                        tabular-nums
                        whitespace-nowrap
                    ">

                        {activeIndex + 1}

                        <span className="
                            mx-1 text-slate-400
                        ">
                            /
                        </span>

                        {total}

                    </span>

                    <button
                        type="button"
                        title="Следующая фотография"
                        disabled={
                            navigationDisabled ||
                            activeIndex < 0 ||
                            activeIndex >= total - 1
                        }
                        onClick={selectNext}
                        className="
                            w-9 h-9
                            rounded-full
                            bg-white
                            flex items-center justify-center
                            text-[#274C77]
                            hover:bg-slate-200
                            disabled:opacity-30
                            disabled:cursor-not-allowed
                        "
                    >
                        <i className="bi bi-chevron-right" />
                    </button>

                </div>

                {/* Управление */}

                <div className="
                    flex items-center
                    justify-end gap-3
                ">

                    {/* Очистка */}

                    {zipLoading && (
    <span className="
        text-[11px] text-slate-500
        whitespace-nowrap shrink-0
    ">
        Подготовка: {
            typeof zipProgress === 'number'
                ? `${Math.round(zipProgress)}%`
                : typeof zipProgress === 'string'
                    ? zipProgress
                    : zipProgress?.total
                        ? `${zipProgress.current || 0} / ${zipProgress.total}`
                        : '...'
        }
    </span>
)}

                    {!folderMode && onClear && (
                        <button
                            type="button"
                            title="Очистить редактор"
                            disabled={
                                editingDisabled || !total
                            }
                            onClick={onClear}
                            className={`
                                ${buttonClass}
                                px-3 text-xs
                                shrink-0
                            `}
                        >
                            Очистить
                        </button>
                    )}

                    {/* Скачивание */}

                    {!embedded && (
                        <button
                            type="button"
                            disabled={downloadDisabled}
                            onClick={onDownloadAll}
                            className="
                                h-9 px-4
                                flex items-center
                                justify-center gap-2
                                rounded-lg
                                bg-[#25466e]
                                text-white
                                text-sm
                                whitespace-nowrap
                                hover:brightness-110
                                transition-all
                                disabled:opacity-40
                                disabled:cursor-not-allowed
                            "
                        >

                            {zipLoading ? (
                                <i className="
                                    bi bi-arrow-repeat
                                    animate-spin
                                " />
                            ) : (
                                <i className="bi bi-download" />
                            )}

                            Скачать

                        </button>
                    )}

                    {/* Переключение JPEG / PNG */}

                    {!embedded && !original && (
                        <button
                            type="button"
                            title={
                                outputFormat === 'png'
                                    ? 'Переключить на JPEG'
                                    : 'Переключить на PNG'
                            }
                            disabled={
                                editingDisabled ||
                                !onOutputFormatChange
                            }
                            onClick={() =>
                                onOutputFormatChange?.(
                                    outputFormat === 'png'
                                        ? 'jpeg'
                                        : 'png'
                                )
                            }
                            className="
                                min-w-[28px]
                                text-[11px]
                                text-slate-500
                                text-center
                                lowercase
                                bg-transparent
                                border-0
                                p-0
                                cursor-pointer
                                hover:text-[#274C77]
                                transition-colors
                                disabled:opacity-40
                                disabled:cursor-not-allowed
                            "
                        >
                            {outputFormat === 'png'
                                ? 'png'
                                : 'jpeg'}
                        </button>
                    )}

                    {onOverview && <button type="button" disabled={!total || busy} onClick={onOverview} className="flex h-9 shrink-0 items-center gap-2 rounded-lg bg-[#E7EDF3] px-4 text-xs font-medium text-[#274C77] transition-colors hover:bg-[#DCE5EE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#274C77] focus-visible:ring-offset-2 disabled:opacity-40">
                        <i className="bi bi-grid-3x3-gap text-[15px]" />Обзор кадров
                    </button>}
                </div>

            </div>

            {/* Прогресс скачивания */}



            {/* Ошибки скачивания */}

            {renderError && (
                <div className="
                    mt-2
                    text-right
                    text-xs text-red-500
                ">
                    {renderError}
                </div>
            )}

        </div>
    );
};

export default EditorThumbnails;
