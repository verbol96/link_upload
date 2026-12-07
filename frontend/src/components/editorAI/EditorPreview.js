import {
    useState,
    useEffect,
    useRef
} from 'react';

import {
    clamp,
    getTargetSize
} from './editorUtils';

import {
    useStoredPreview,
    loadStoredPreview,
    PhotoUpload
} from './EditorThumbnails';

import { EditorToolbar } from './EditorToolbar';

export const EditorPreview = ({
    photos = [],
    activePhoto,
    activeCrop,
    format,
    original = false,
    paused = false,
    locked = false,
    busy = false,
    cropLoading = false,
    folderMode = false,
    folderLoading = false,
    folderError,
    diagnostics = false,
    onRetryFolder,
    onRetryPhoto,
    onUpload,
    onManualCrop,
    onAutoCrop,
    onOrientation,
    onRotate,
    onWhiteBorders
}) => {

    const areaRef = useRef(null);
    const dragRef = useRef(null);

    const [area, setArea] = useState({
        width: 0,
        height: 0
    });

    const [dragging, setDragging] = useState(false);

    const result = activePhoto?.result;

    const rotation = original
        ? 0
        : ((activePhoto?.rotation || 0) % 360 + 360) % 360;

    const rotated = rotation === 90 || rotation === 270;

    const storedPreview = useStoredPreview(
        activePhoto?.id,
        'large',
        activePhoto?.source === 'server'
    );

    const preview = activePhoto?.source === 'server'
        ? storedPreview
        : activePhoto?.preview;

    useEffect(() => {
        if (!storedPreview || paused) return;
        const index = photos.findIndex(photo => photo.id === activePhoto?.id);
        let cancelled = false;
        const preload = async () => {
            for (const photo of photos.slice(index + 1, index + 4)) {
                if (cancelled) break;
                if (photo.source === 'server') {
                    try { await loadStoredPreview(photo.id); } catch (error) { /* Повторим при выборе фото. */ }
                }
            }
        };
        preload();
        return () => { cancelled = true; };
    }, [storedPreview, activePhoto?.id, photos, paused]);

    const allowWhiteBorders =
        activePhoto?.allowWhiteBorders !== false;

    const disabled =
        locked || busy || paused || cropLoading;

    const canEdit =
        !disabled &&
        !original &&
        !!result &&
        !!activeCrop;

    // Размер рабочей области

    useEffect(() => {

        const element = areaRef.current;

        if (!element) return;

        const update = () => {

            setArea({
                width: element.clientWidth,
                height: element.clientHeight
            });
        };

        update();

        const observer = new ResizeObserver(update);

        observer.observe(element);

        return () => observer.disconnect();

    }, []);

    // Размеры кадра и масштаб

    const target = getTargetSize(
        result || { width: 1, height: 2 },
        format,
        activePhoto?.orientation || 'auto'
    );

    const ratio =
        target.targetWidth / target.targetHeight;

    const imageWidth = result?.width || 1;
    const imageHeight = result?.height || 1;

    const baseWidth = Math.min(
        imageWidth,
        imageHeight * ratio
    );

    const fitWidth = Math.max(
        imageWidth,
        imageHeight * ratio
    );

    const minZoom = allowWhiteBorders
        ? baseWidth / fitWidth
        : 1;

    const maxZoom = 4;

    const zoom = activeCrop
        ? baseWidth / activeCrop.width
        : 1;

    const landscape = ratio > 1;

    const crop = activeCrop || {
        x: 0,
        y: 0,
        width: imageWidth,
        height: imageHeight
    };

    // Ограничение координат рамки

    const constrainCrop = nextCrop => {

        const width = nextCrop.width;
        const height = nextCrop.height;

        const x = width >= imageWidth
            ? (imageWidth - width) / 2
            : clamp(
                nextCrop.x,
                0,
                imageWidth - width
            );

        const y = height >= imageHeight
            ? (imageHeight - height) / 2
            : clamp(
                nextCrop.y,
                0,
                imageHeight - height
            );

        return {
            x,
            y,
            width,
            height
        };
    };

    // Изменение масштаба

    const changeZoom = value => {

        if (!canEdit) return;

        const nextZoom = clamp(
            value,
            minZoom,
            maxZoom
        );

        const width = baseWidth / nextZoom;
        const height = width / ratio;

        const centerX =
            crop.x + crop.width / 2;

        const centerY =
            crop.y + crop.height / 2;

        const nextCrop = constrainCrop({
            x: centerX - width / 2,
            y: centerY - height / 2,
            width,
            height
        });

        onManualCrop?.(nextCrop);
    };

    // Кадр закреплён в центре рабочей области; фото перемещается под ним.
    const stageWidth = Math.max(1, area.width - 160);
    const stageHeight = Math.max(1, area.height - 80);
    const frameRatio = crop.width / crop.height;
    const frameWidth = Math.min(stageWidth * 0.85, stageHeight * 0.85 * frameRatio);
    const stageScale = Math.max(0.001, frameWidth / crop.width);
    const cropWidth = crop.width * stageScale;
    const cropHeight = crop.height * stageScale;
    const viewportWidth = stageWidth;
    const viewportHeight = stageHeight;
    const cropLeft = (viewportWidth - cropWidth) / 2;
    const cropTop = (viewportHeight - cropHeight) / 2;
    const photoLeft = cropLeft - crop.x * stageScale;
    const photoTop = cropTop - crop.y * stageScale;
    const photoWidth = imageWidth * stageScale;
    const photoHeight = imageHeight * stageScale;

    // Пересечение фотографии и кадра

    const intersectionLeft = clamp(
        crop.x,
        0,
        imageWidth
    );

    const intersectionTop = clamp(
        crop.y,
        0,
        imageHeight
    );

    const intersectionRight = clamp(
        crop.x + crop.width,
        0,
        imageWidth
    );

    const intersectionBottom = clamp(
        crop.y + crop.height,
        0,
        imageHeight
    );

    const intersectionHeight = Math.max(
        0,
        intersectionBottom - intersectionTop
    );

    // Затемнение только внутри фотографии

    const maskRects = [

        // Верхняя часть

        {
            x: 0,
            y: 0,
            width: imageWidth,
            height: intersectionTop
        },

        // Нижняя часть

        {
            x: 0,
            y: intersectionBottom,
            width: imageWidth,
            height:
                imageHeight - intersectionBottom
        },

        // Левая часть

        {
            x: 0,
            y: intersectionTop,
            width: intersectionLeft,
            height: intersectionHeight
        },

        // Правая часть

        {
            x: intersectionRight,
            y: intersectionTop,
            width:
                imageWidth - intersectionRight,
            height: intersectionHeight
        }

    ].filter(rect =>
        rect.width > 0 &&
        rect.height > 0
    );

    // Перемещение рамки

    const handlePointerDown = event => {

        if (
            !canEdit ||
            event.button !== 0
        ) return;

        event.preventDefault();

        event.currentTarget.setPointerCapture(
            event.pointerId
        );

        dragRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            crop: { ...crop },
            scale: stageScale
        };

        setDragging(true);
    };

    const handlePointerMove = event => {

        const drag = dragRef.current;

        if (
            !drag ||
            drag.pointerId !== event.pointerId
        ) return;

        const deltaX =
            (event.clientX - drag.startX) / drag.scale;

        const deltaY =
            (event.clientY - drag.startY) / drag.scale;

        onManualCrop?.(
            constrainCrop({
                ...drag.crop,
                x: drag.crop.x - deltaX,
                y: drag.crop.y - deltaY
            })
        );
    };

    const handlePointerUp = event => {

        if (!dragRef.current) return;

        dragRef.current = null;

        setDragging(false);

        if (
            event.currentTarget.hasPointerCapture(
                event.pointerId
            )
        ) {
            event.currentTarget.releasePointerCapture(
                event.pointerId
            );
        }
    };

    // Масштабирование колесом мыши

    const wheelRef = useRef(null);

    wheelRef.current = event => {

        if (!canEdit) return;

        event.preventDefault();

        changeZoom(
            zoom * Math.exp(-event.deltaY * 0.0015)
        );
    };

    useEffect(() => {

        const element = areaRef.current;

        if (!element) return;

        const handleWheel = event =>
            wheelRef.current?.(event);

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

    }, []);

    // Диагностические рамки

    const renderBoxes = (
        boxes,
        color,
        zIndex
    ) => (

        (boxes || []).map((box, index) => (

            <div
                key={index}
                className="
                    absolute
                    pointer-events-none
                "
                style={{
                    left:
                        photoLeft +
                        box.x * stageScale,

                    top:
                        photoTop +
                        box.y * stageScale,

                    width:
                        box.width * stageScale,

                    height:
                        box.height * stageScale,

                    border: `1.5px solid ${color}`,
                    zIndex
                }}
            >

                {Number.isFinite(box.confidence) && (

                    <span
                        className="
                            absolute
                            left-0 top-0
                            text-[10px]
                            leading-none
                            px-1 py-0.5
                            text-white
                        "
                        style={{
                            backgroundColor: color
                        }}
                    >

                        {Math.round(
                            box.confidence * 100
                        )}%

                    </span>

                )}

            </div>

        ))
    );

    return (

        <div className="
            flex-1 min-h-0 min-w-0
            relative
            flex
            bg-white
            overflow-hidden
        ">

            {/* Рабочая область */}

            <div
                ref={areaRef}
                className="
                    relative
                    flex-1 min-w-0 min-h-0
                    flex items-center justify-center
                    overflow-hidden
                "
            >

                {/* Загрузка папки */}

                {folderLoading && (

                    <div className="
                        flex flex-col
                        items-center gap-3
                        text-slate-400
                    ">

                        <i className="
                            bi bi-arrow-repeat
                            animate-spin text-2xl
                        " />

                        <span className="text-sm">
                            Загрузка фотографий...
                        </span>

                    </div>

                )}

                {/* Ошибка загрузки папки */}

                {!folderLoading && folderError && (

                    <div className="
                        flex flex-col items-center
                        gap-3 px-6 text-center
                    ">

                        <i className="
                            bi bi-exclamation-circle
                            text-2xl text-red-500
                        " />

                        <span className="
                            text-sm text-slate-600
                        ">

                            {folderError}

                        </span>

                        <button
                            type="button"
                            onClick={onRetryFolder}
                            className="
                                px-4 py-2
                                rounded-lg
                                bg-[#F0F3F5]
                                text-sm
                                text-slate-600
                            "
                        >

                            Повторить

                        </button>

                    </div>

                )}

                {/* Пустой редактор */}

                {!folderLoading &&
                    !folderError &&
                    !activePhoto && (

                    <div className="
                        w-[200px] h-[200px]
                        rounded-lg
                        bg-[#ffffff]
                        
                        flex items-center
                        justify-center
                    ">

                        {!folderMode ? (

                            <PhotoUpload
                                onUpload={onUpload}
                                disabled={disabled}
                                className="
                                    w-full h-full
                                    text-slate-400
                                "
                            >

                                <div className="
                                    flex flex-col
                                    items-center gap-3
                                ">

                                    <i className="
                                        bi bi-plus-lg
                                        text-3xl
                                    " />

                                    <span className="text-sm">
                                        Добавить фотографии
                                    </span>

                                </div>

                            </PhotoUpload>

                        ) : (

                            <span className="
                                text-sm text-slate-400
                            ">

                                Нет фотографий

                            </span>

                        )}

                    </div>

                )}

                {/* Предпросмотр фотографии */}

                {!folderLoading &&
                    !folderError &&
                    activePhoto && (

                    <>

                        {preview && result && !original ? (

                            <div
                                className="
                                    relative
                                    shrink-0
                                    select-none overflow-hidden
                                "
                                style={{
                                    width:
                                        viewportWidth,

                                    height:
                                        viewportHeight,

                                    touchAction: 'none',

                                    cursor: canEdit
                                        ? dragging
                                            ? 'grabbing'
                                            : 'grab'
                                        : 'default'
                                }}
                                onPointerDown={handlePointerDown}
                                onPointerMove={handlePointerMove}
                                onPointerUp={handlePointerUp}
                                onPointerCancel={handlePointerUp}
                                onLostPointerCapture={() => {
                                    dragRef.current = null;
                                    setDragging(false);
                                }}
                            >

                                {/* Белый фон печатного кадра */}

                                {activeCrop && (

                                    <div
                                        className="
                                            absolute
                                            bg-white
                                            pointer-events-none
                                        "
                                        style={{
                                            left: cropLeft,
                                            top: cropTop,
                                            width: cropWidth,
                                            height: cropHeight,
                                            zIndex: 0
                                        }}
                                    />

                                )}

                                {/* Фотография */}

                                <div
                                    className="
                                        absolute
                                        overflow-hidden
                                        pointer-events-none
                                    "
                                    style={{
                                        left: photoLeft,
                                        top: photoTop,
                                        width: photoWidth,
                                        height: photoHeight,
                                        zIndex: 1
                                    }}
                                >

                                    <img
                                        src={preview}
                                        alt=""
                                        draggable={false}
                                        className="
                                            absolute
                                            max-w-none
                                            select-none
                                            pointer-events-none
                                        "
                                        style={{
                                            width: rotated
                                                ? photoHeight
                                                : photoWidth,

                                            height: rotated
                                                ? photoWidth
                                                : photoHeight,

                                            left: '50%',
                                            top: '50%',

                                            transform:
                                                `translate(-50%, -50%) rotate(${rotation}deg)`
                                        }}
                                    />

                                </div>

                                {/* Диагностика */}

                                {diagnostics && (

                                    <>

                                        {renderBoxes(
                                            result.persons,
                                            '#22c55e',
                                            10
                                        )}

                                        {renderBoxes(
                                            result.heads,
                                            '#3b82f6',
                                            20
                                        )}

                                    </>

                                )}

                                {/* Затемнение обрезаемых участков */}

                                {activeCrop && (

                                    <div
                                        className="
                                            absolute
                                            overflow-hidden
                                            pointer-events-none
                                        "
                                        style={{
                                            left: photoLeft,
                                            top: photoTop,
                                            width: photoWidth,
                                            height: photoHeight,
                                            zIndex: 25
                                        }}
                                    >

                                        {maskRects.map(
                                            (rect, index) => (

                                                <div
                                                    key={index}
                                                    className="
                                                        absolute
                                                        pointer-events-none
                                                    "
                                                    style={{
                                                        left:
                                                            rect.x *
                                                            stageScale,

                                                        top:
                                                            rect.y *
                                                            stageScale,

                                                        width:
                                                            rect.width *
                                                            stageScale,

                                                        height:
                                                            rect.height *
                                                            stageScale,

                                                        backgroundColor: 'rgba(255,255,255,0.65)'
                                                    }}
                                                />

                                            )
                                        )}

                                    </div>

                                )}

                                {/* Контур печатного кадра */}

                                {activeCrop && (

                                   <div
    className="
        absolute
        pointer-events-none
    "
    style={{
        left: cropLeft,
        top: cropTop,
        width: cropWidth,
        height: cropHeight,
        boxSizing: 'border-box',
        border: '1.5px solid #000000',
        zIndex: 30
    }}
/>

                                )}

                            </div>

                        ) : preview ? (

                            <img
                                src={preview}
                                alt=""
                                draggable={false}
                                className="
                                    max-w-full
                                    max-h-full
                                    object-contain
                                    select-none
                                    p-6
                                "
                            />

                        ) : (

                            <div className="
                                w-[245px] h-[245px]
                                bg-[#F0F3F5]
                                rounded-lg
                                flex items-center
                                justify-center
                            ">

                                <i className="
                                    bi bi-image
                                    text-3xl
                                    text-slate-300
                                " />

                            </div>

                        )}

                        {/* Индикатор обработки */}

                        {!original && (
                            cropLoading ||
                            activePhoto.status === 'processing'
                        ) && (

                            <div className="
                                absolute
                                top-4 left-1/2
                                -translate-x-1/2
                                flex items-center gap-2
                                rounded-full
                                bg-white/95
                                shadow-sm
                                px-3 py-2
                                text-xs text-slate-500
                                pointer-events-none
                                z-40
                            ">

                                <i className="
                                    bi bi-arrow-repeat
                                    animate-spin
                                " />

                                Обработка...

                            </div>

                        )}

                        {/* Ошибка обработки */}

                        {!original &&
                            activePhoto.status === 'error' && (

                            <div className="
                                absolute
                                bottom-4 left-1/2
                                -translate-x-1/2
                                flex items-center gap-3
                                bg-white
                                rounded-lg
                                border border-slate-200
                                shadow-sm
                                px-4 py-3
                                z-40
                            ">

                                <span className="
                                    text-xs text-red-500
                                ">

                                    {activePhoto.error ||
                                        'Ошибка обработки фотографии'}

                                </span>

                                <button
                                    type="button"
                                    disabled={disabled}
                                    onClick={() =>
                                        onRetryPhoto?.(
                                            activePhoto.id
                                        )
                                    }
                                    className="
                                        text-sm
                                        text-[#274C77]
                                    "
                                >

                                    <i className="
                                        bi bi-arrow-clockwise
                                    " />

                                </button>

                            </div>

                        )}

                    </>

                )}

            </div>

            {/* Вертикальное меню */}

            {activePhoto && !original && result && (

                <div
    className="
        absolute
        top-1/2
        -translate-y-1/2
        z-50
    "
    style={{
        left: `calc(50% + ${cropWidth / 2 + 100}px)`
    }}
>

                    <EditorToolbar
                        disabled={!canEdit}

                        auto={
                            activePhoto.cropMode !== 'manual'
                        }

                        landscape={landscape}

                        allowWhiteBorders={
                            allowWhiteBorders
                        }

                        zoom={zoom}
                        minZoom={minZoom}
                        maxZoom={maxZoom}

                        onAutoCrop={onAutoCrop}
                        onRotate={onRotate}

                        onOrientation={
                            target.targetWidth ===
                            target.targetHeight
                                ? undefined
                                : onOrientation
                        }

                        onWhiteBorders={onWhiteBorders}
                        onZoom={changeZoom}
                    />

                </div>

            )}

        </div>

    );
};

export default EditorPreview;
