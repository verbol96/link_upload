
import {
    useState,
    useEffect,
    useRef,
    useCallback
} from 'react';

import JSZip from 'jszip';

import { NavBar } from '../admin/NavBar';

import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '../../ui/dialog';

import { $host } from '../../http';

import {
    calculateSmartCrop,
    getEditorFolder,
    analyzeStoredPhoto
} from '../../http/editorApi';

import {
    DEFAULT_FORMAT,
    loadEditorFormats,
    getOrientation,
    getTargetSize,
    getActiveCrop,
    createPhoto,
    saveBlob,
    getFormatName,
    analyzeOptimizedPhoto,
    getRenderError,
} from './editorUtils';

import { exportPrintPhotos } from './editorPrint';

import { EditorPreview } from './EditorPreview';
import { EditorSettings } from './EditorSettings';
import { EditorOverview } from './EditorOverview';
import { EditorThumbnails } from './EditorThumbnails';
import ModalSettings from '../photoRedactor/ModalSettings';


// Сброс кадрирования

const resetCrop = (photo, changes = {}) => ({
    ...photo,
    ...changes,
    cropResult: null,
    manualCrop: null,
    cropMode: 'auto',
    status: 'pending',
    error: '',
    revision: photo.revision + 1
});


// Проверка изменения параметров формата

const hasFormatChanged = (previous, next) => {

    if (previous.id !== next.id) return true;

    const fields = [
        'width',
        'height',
        'widthList',
        'heightList',
        'left',
        'right',
        'top',
        'bottom'
    ];

    return fields.some(
        key => Number(previous[key] ?? 0) !==
               Number(next[key] ?? 0)
    );
};


// Поворот координат на 90 градусов

const rotateAnalysis = result => {

    if (!result) return null;

    const rotateBox = box => ({
        ...box,
        x: result.height - box.y - box.height,
        y: box.x,
        width: box.height,
        height: box.width
    });

    return {
        ...result,
        width: result.height,
        height: result.width,
        heads: (result.heads || []).map(rotateBox),
        persons: (result.persons || []).map(rotateBox)
    };
};


// Вписывание фотографии целиком

const getFitCrop = (result, format, orientation) => {

    const target = getTargetSize(
        result,
        format,
        orientation
    );

    const ratio =
        target.targetWidth / target.targetHeight;

    const width = Math.max(
        result.width,
        result.height * ratio
    );

    const height = width / ratio;

    return {
        x: (result.width - width) / 2,
        y: (result.height - height) / 2,
        width,
        height
    };
};


// Основной редактор

export const EditorFolder = ({
    embedded = false,
    folderId: externalFolderId = null,
    paused = false,
    locked = false,
    original = false,
    onOriginalChange,
    registerEditor,
    onReadyChange,
    onFormatChange,
    initialFormat = null
}) => {

    const folderId = externalFolderId ||
        new URLSearchParams(
            window.location.search
        ).get('folderId');

    const folderMode = Boolean(folderId);


    // Папка

    const [folder, setFolder] = useState(null);

    const [folderLoading, setFolderLoading] =
        useState(folderMode);

    const [folderError, setFolderError] =
        useState('');

    const [folderReload, setFolderReload] =
        useState(0);


    // Фотографии

    const [photos, setPhotos] = useState([]);

    const [activeId, setActiveId] =
        useState(null);


    // Форматы

    const [formats, setFormats] =
        useState([DEFAULT_FORMAT]);

    const [format, setFormat] =
        useState(DEFAULT_FORMAT);



    const [formatsLoading, setFormatsLoading] =
        useState(true);

    const [formatsError, setFormatsError] =
        useState('');

    const [formatsReload, setFormatsReload] =
        useState(0);


    // Модальное окно настроек

    const [settingsShow, setSettingsShow] =
        useState(false);
    const [overviewOpen, setOverviewOpen] = useState(false);

    const [settingsDB, setSettingsDB] =
        useState([]);

    const [settingsLoading, setSettingsLoading] =
        useState(false);


    // Диагностика

    const [diagnostics, setDiagnostics] =
        useState(false);


    // Скачивание

    const [outputFormat, setOutputFormat] =
        useState('jpeg');

    const [zipLoading, setZipLoading] =
        useState(false);

    const [downloadSuccess, setDownloadSuccess] =
        useState(false);

    const [zipProgress, setZipProgress] =
        useState(null);

    const [renderError, setRenderError] =
        useState('');


    // Ссылки

    const workerRef = useRef(false);
    const mountedRef = useRef(true);
    const urlsRef = useRef(new Set());



    const formatRef = useRef(format);

    formatRef.current = format;

    const busy =
        zipLoading ||
        folderLoading ||
        formatsLoading ||
        settingsLoading ||
        settingsShow ||
        locked;


    // Активная фотография

    const activeIndex = photos.findIndex(
        photo => photo.id === activeId
    );

    const activePhoto =
        photos[activeIndex] || null;

    const result =
        activePhoto?.result || null;

    const activeCrop = original
        ? null
        : getActiveCrop(activePhoto);

    const cropLoading = !original && (
        activePhoto?.status === 'pending' ||
        activePhoto?.status === 'processing'
    );


    // Статистика обработки

    const readyPhotos = photos.filter(
        photo =>
            photo.status === 'ready' &&
            getActiveCrop(photo)
    );

    const readyCount = readyPhotos.length;

    const pendingCount = photos.filter(
        photo =>
            photo.status === 'pending' ||
            photo.status === 'processing'
    ).length;

    const processing =
        !original && pendingCount > 0;


    // Прогресс редактора заказа

    useEffect(() => {

        onReadyChange?.(readyCount);

    }, [
        readyCount,
        onReadyChange
    ]);


    // Очистка ресурсов

    useEffect(() => {

        mountedRef.current = true;

        const urls = urlsRef.current;

        return () => {

            mountedRef.current = false;

            urls.forEach(url => {
                URL.revokeObjectURL(url);
            });

            urls.clear();
        };

    }, []);


    // Загрузка форматов

    useEffect(() => {

        let cancelled = false;

        const load = async () => {

            setFormatsLoading(true);

            try {

                const data =
                    await loadEditorFormats();

                if (cancelled) return;

                const current = formatRef.current;
               

const nextFormat = formatsReload
    ? data.formats.find(
        item => item.id === current.id
    ) || data.defaultFormat
    : data.defaultFormat;

                const changed = hasFormatChanged(
                    current,
                    nextFormat
                );

                setFormats(data.formats);
                setFormat(nextFormat);
                setFormatsError('');

                // Сбрасываем кадрирование только
                // при изменении параметров формата

                if (formatsReload && changed) {

                    setRenderError('');

                    setPhotos(previous =>
                        previous.map(photo =>
                            resetCrop(photo)
                        )
                    );
                }

            } catch (error) {

                if (cancelled) return;

                console.error(
                    'Ошибка загрузки форматов:',
                    error
                );

                if (!formatsReload) {

                    setFormats([DEFAULT_FORMAT]);
                    setFormat(DEFAULT_FORMAT);
                }

                setFormatsError(
                    'Не удалось загрузить форматы.'
                );

            } finally {

                if (!cancelled) {
                    setFormatsLoading(false);
                }
            }
        };

        load();

        return () => {
            cancelled = true;
        };

}, [formatsReload]);


    // Открытие оригинальной модалки настроек

    const openSettings = async () => {

        if (
            busy ||
            paused ||
            settingsShow
        ) return;

        setSettingsLoading(true);
        setFormatsError('');

        try {

            const { data } = await $host.get(
                'api/settings/getSettingEditor'
            );

            if (!mountedRef.current) return;

            if (!Array.isArray(data)) {
                throw new Error(
                    'Некорректный список форматов'
                );
            }

            // Загружаем все форматы,
            // включая скрытые

            setSettingsDB(data);

            setSettingsShow(true);

        } catch (error) {

            if (!mountedRef.current) return;

            console.error(
                'Ошибка загрузки настроек:',
                error
            );

            setFormatsError(
                'Не удалось загрузить настройки форматов.'
            );

        } finally {

            if (mountedRef.current) {
                setSettingsLoading(false);
            }
        }
    };


    // Закрытие настроек и обновление форматов

    const closeSettings = open => {

        if (open) {

            setSettingsShow(true);

            return;
        }

        setFormatsLoading(true);

        setSettingsShow(false);

        setFormatsReload(value => value + 1);
    };


    // Загрузка папки

    useEffect(() => {

        if (!folderId) return;

        let cancelled = false;

        const loadFolder = async () => {

            setFolderLoading(true);
            setFolderError('');
            setRenderError('');

            try {

                const data =
                    await getEditorFolder(folderId);

                if (cancelled) return;

                const newPhotos = (
                    data.photos || []
                ).map(item => ({

                    ...createPhoto({
                        id: item.id,
                        source: 'server',

                        file: {
                            name: item.name,
                            size: item.size
                        }
                    }),

                    rotation: 0

                }));

                setFolder(data);
                setPhotos(newPhotos);

                setActiveId(
                    newPhotos[0]?.id || null
                );

            } catch (error) {

                if (cancelled) return;

                console.error(
                    'Ошибка загрузки папки:',
                    error
                );

                setFolderError(
                    error.response?.data?.message ||
                    'Не удалось загрузить папку'
                );

            } finally {

                if (!cancelled) {
                    setFolderLoading(false);
                }
            }
        };

        loadFolder();

        return () => {
            cancelled = true;
        };

    }, [
        folderId,
        folderReload
    ]);


    // Обновление фотографии

    const updatePhoto = useCallback(
        (id, changes) => {

            setPhotos(previous =>
                previous.map(photo =>
                    photo.id === id
                        ? {
                            ...photo,
                            ...(
                                typeof changes === 'function'
                                    ? changes(photo)
                                    : changes
                            )
                        }
                        : photo
                )
            );

        },
        []
    );


    // Добавление локальных фотографий

    const selectPhotos = event => {

        const files = Array.from(
            event.target.files || []
        );

        event.target.value = '';

        if (
            !files.length ||
            busy ||
            paused ||
            folderMode
        ) return;

        const newPhotos = files.map(file => {

            const preview =
                URL.createObjectURL(file);

            urlsRef.current.add(preview);

            return {

                ...createPhoto({
                    id: crypto.randomUUID(),
                    file,
                    preview,
                    source: 'local'
                }),

                rotation: 0

            };
        });

        setPhotos(previous => [
            ...previous,
            ...newPhotos
        ]);

        if (!activeId) {
            setActiveId(newPhotos[0].id);
        }

        setRenderError('');
    };


    // Последовательная очередь AI

    useEffect(() => {

        if (
            workerRef.current ||
            busy ||
            paused ||
            original
        ) return;

        const nextPhoto =
            photos.find(photo =>
                photo.id === activeId &&
                photo.status === 'pending'
            ) ||
            photos.find(photo =>
                photo.status === 'pending'
            );

        if (!nextPhoto) return;

        workerRef.current = true;

        const id = nextPhoto.id;
        const revision = nextPhoto.revision;

        updatePhoto(id, {
            status: 'processing',
            error: ''
        });

        const processPhoto = async () => {

            let analysis = nextPhoto.result;

            try {

                if (!analysis) {

                    analysis =
                        nextPhoto.source === 'server'
                            ? await analyzeStoredPhoto(
                                nextPhoto.id
                            )
                            : await analyzeOptimizedPhoto(
                                nextPhoto.file
                            );

                    const turns =
                        (nextPhoto.rotation || 0) / 90;

                    for (
                        let index = 0;
                        index < turns;
                        index++
                    ) {

                        analysis =
                            rotateAnalysis(analysis);
                    }
                }

                if (!mountedRef.current) return;

                const target = getTargetSize(
                    analysis,
                    format,
                    nextPhoto.orientation
                );

                const crop = await calculateSmartCrop({

                    width: analysis.width,
                    height: analysis.height,

                    heads: analysis.heads || [],
                    persons: analysis.persons || [],

                    ...target,

allowWhiteBorders: true,
preservePersons: nextPhoto.preservePersons

                });

                if (!mountedRef.current) return;

                workerRef.current = false;

                setPhotos(previous =>
                    previous.map(photo => {

                        if (photo.id !== id) {
                            return photo;
                        }

                        if (
                            photo.revision !== revision
                        ) {

                            return {
                                ...photo,

                                result:
                                    photo.result || analysis
                            };
                        }

                        return {
                            ...photo,
                            result: analysis,
                            cropResult: crop,
                            status: 'ready',
                            error: ''
                        };
                    })
                );

            } catch (error) {

                if (!mountedRef.current) return;

                workerRef.current = false;

                setPhotos(previous =>
                    previous.map(photo => {

                        if (photo.id !== id) {
                            return photo;
                        }

                        if (
                            photo.revision !== revision
                        ) {

                            return {
                                ...photo,

                                result:
                                    photo.result || analysis
                            };
                        }

                        return {
                            ...photo,
                            result: analysis,
                            status: 'error',

                            error:
                                error.response?.data?.message ||
                                'Ошибка обработки фотографии'
                        };
                    })
                );

            } finally {

                workerRef.current = false;
            }
        };

        processPhoto();

    }, [
        photos,
        activeId,
        format,
        busy,
        paused,
        original,
        updatePhoto
    ]);


    // Изменение размера печати

const changeFormat = value => {
    if (
        !value ||
        value.id === format.id ||
        busy ||
        paused ||
        original
    ) return;

    setFormat(value);
    onFormatChange?.(value);

    setRenderError('');

    setPhotos(previous =>
        previous.map(photo =>
            resetCrop(photo)
        )
    );
};


    // Формат скачивания

    const changeOutputFormat = value => {

        if (
            busy ||
            paused ||
            original ||
            !['jpeg', 'png'].includes(value)
        ) return;

        setOutputFormat(value);
        setRenderError('');
    };


    // Поворот фотографии по часовой стрелке

    const rotatePhoto = useCallback(() => {

        if (
            busy ||
            original ||
            paused ||
            cropLoading ||
            !activePhoto ||
            !result
        ) return;

        setRenderError('');

        updatePhoto(
            activeId,
            photo =>
                resetCrop(photo, {

                    rotation:
                        ((photo.rotation || 0) + 90) % 360,

                    result:
                        rotateAnalysis(photo.result),

                    orientation: 'auto'

                })
        );

    }, [
        busy,
        original,
        paused,
        cropLoading,
        activePhoto,
        result,
        activeId,
        updatePhoto
    ]);


    // Изменение ориентации кадра

    const changeOrientation = useCallback(() => {

        if (
            busy ||
            original ||
            paused ||
            cropLoading ||
            !activePhoto ||
            !result ||
            format.width === format.height
        ) return;

        const currentOrientation = getOrientation(
            result,
            activePhoto.orientation
        );

        const nextOrientation =
            currentOrientation === 'landscape'
                ? 'portrait'
                : 'landscape';

        setRenderError('');

        updatePhoto(
            activeId,
            photo =>
                resetCrop(photo, {
                    orientation: nextOrientation
                })
        );

    }, [
        busy,
        original,
        paused,
        cropLoading,
        activePhoto,
        result,
        format.width,
        format.height,
        activeId,
        updatePhoto
    ]);


    // Белые поля

const changeWhiteBorders = useCallback(() => {
    if (
        busy ||
        original ||
        paused ||
        cropLoading ||
        !activePhoto ||
        !result ||
        !activeCrop
    ) return;

    const fitCrop = getFitCrop(
        result,
        format,
        activePhoto.orientation || 'auto'
    );

    const hasWhiteBorders =
        activeCrop.x < -0.5 ||
        activeCrop.y < -0.5 ||
        activeCrop.x + activeCrop.width > result.width + 0.5 ||
        activeCrop.y + activeCrop.height > result.height + 0.5;

    let nextCrop = fitCrop;

    // Если поля уже есть — убираем их вручную
    if (hasWhiteBorders) {
        const ratio = activeCrop.width / activeCrop.height;

        const width = Math.min(
            result.width,
            result.height * ratio
        );

        const height = width / ratio;

        const centerX =
            activeCrop.x + activeCrop.width / 2;

        const centerY =
            activeCrop.y + activeCrop.height / 2;

        nextCrop = {
            x: Math.max(
                0,
                Math.min(
                    centerX - width / 2,
                    result.width - width
                )
            ),
            y: Math.max(
                0,
                Math.min(
                    centerY - height / 2,
                    result.height - height
                )
            ),
            width,
            height
        };
    }

    setRenderError('');

    updatePhoto(activeId, photo => ({
        allowWhiteBorders: true,
        manualCrop: nextCrop,
        cropMode: 'manual',
        status: 'ready',
        error: '',
        revision: photo.revision + 1
    }));

}, [
    busy,
    original,
    paused,
    cropLoading,
    activePhoto,
    result,
    activeCrop,
    format,
    activeId,
    updatePhoto
]);


    // Выбор фотографии

    const selectPhoto = useCallback(id => {

        if (
            locked ||
            paused ||
            zipLoading
        ) return;

        setActiveId(id);
        setRenderError('');

    }, [
        locked,
        paused,
        zipLoading
    ]);


    const selectPrevious = useCallback(() => {

        if (activeIndex > 0) {

            selectPhoto(
                photos[activeIndex - 1].id
            );
        }

    }, [
        activeIndex,
        photos,
        selectPhoto
    ]);


    const selectNext = useCallback(() => {

        if (
            activeIndex >= 0 &&
            activeIndex < photos.length - 1
        ) {

            selectPhoto(
                photos[activeIndex + 1].id
            );
        }

    }, [
        activeIndex,
        photos,
        selectPhoto
    ]);


    // Переключение клавиатурой

    useEffect(() => {

        if (
            paused ||
            locked ||
            settingsShow ||
            zipLoading ||
            downloadSuccess
        ) return;

        const handler = event => {

            const tag = event.target?.tagName;

            if (
                [
                    'INPUT',
                    'TEXTAREA',
                    'SELECT'
                ].includes(tag) ||
                event.target?.isContentEditable
            ) return;

            if (
                event.ctrlKey ||
                event.metaKey ||
                event.altKey
            ) return;

            switch (event.key) {

                case 'ArrowLeft':
                    event.preventDefault();
                    selectPrevious();
                    break;

                case 'ArrowRight':
                    event.preventDefault();
                    selectNext();
                    break;

                case 'ArrowUp':
                    event.preventDefault();

                    if (!event.repeat) {
                        changeOrientation();
                    }

                    break;

                case 'ArrowDown':
                    event.preventDefault();

                    if (!event.repeat) {
                        rotatePhoto();
                    }

                    break;

                case ' ':
                    event.preventDefault();

                    if (!event.repeat) {
                        changeWhiteBorders();
                    }

                    break;

                default:
                    break;
            }
        };

        window.addEventListener(
            'keydown',
            handler
        );

        return () => {

            window.removeEventListener(
                'keydown',
                handler
            );
        };

    }, [
        paused,
        locked,
        settingsShow,
        zipLoading,
        downloadSuccess,
        selectPrevious,
        selectNext,
        changeOrientation,
        rotatePhoto,
        changeWhiteBorders
    ]);


    // Удаление локальной фотографии

    const removePhoto = id => {

        if (busy || paused || folderMode) return;

        const index = photos.findIndex(
            photo => photo.id === id
        );

        const photo = photos[index];

        if (!photo) return;

        if (photo.preview) {

            URL.revokeObjectURL(photo.preview);
            urlsRef.current.delete(photo.preview);
        }

        const remaining = photos.filter(
            item => item.id !== id
        );

        setPhotos(remaining);

        if (activeId === id) {

            setActiveId(
                remaining[
                    Math.min(
                        index,
                        remaining.length - 1
                    )
                ]?.id || null
            );
        }

        setRenderError('');
    };


    // Очистка

    const clearPhotos = () => {

        if (busy || paused || folderMode) return;

        urlsRef.current.forEach(url => {
            URL.revokeObjectURL(url);
        });

        urlsRef.current.clear();

        setPhotos([]);
        setActiveId(null);
        setRenderError('');
    };


    // Закрытие уведомления и очистка

    const closeDownloadAndClear = () => {

        if (busy || paused || folderMode) return;

        setDownloadSuccess(false);

        clearPhotos();
    };


    // Повторная обработка

    const retryPhoto = () => {

        if (
            !activePhoto ||
            busy ||
            paused ||
            original
        ) return;

        updatePhoto(
            activeId,
            photo => resetCrop(photo)
        );
    };


    // Ручное кадрирование

    const changeManualCrop = crop => {

        if (
            busy ||
            paused ||
            original ||
            cropLoading ||
            !activePhoto
        ) return;

        setRenderError('');

        updatePhoto(activeId, {

            manualCrop: crop,
            cropMode: 'manual'

        });
    };


    // Автоматическое кадрирование

    const enableAuto = () => {

        if (
            !activePhoto ||
            busy ||
            paused ||
            original ||
            cropLoading
        ) return;

        setRenderError('');

        updatePhoto(
            activeId,
            photo =>
                resetCrop(photo, {
                    allowWhiteBorders: true
                })
        );
    };


    // Экспорт редактора заказа

    useEffect(() => {

        if (!registerEditor) return;

        registerEditor({

            exportPhotos: async onPhoto => {

                if (
                    folderLoading ||
                    folderError ||
                    formatsLoading
                ) {

                    throw new Error(
                        'Папка не загружена'
                    );
                }

                await exportPrintPhotos({

                    photos,
                    format,
                    folderId,
                    onPhoto

                });
            }
        });

        return () => {

            registerEditor(null);
        };

    }, [
        photos,
        format,
        folderId,
        registerEditor,
        folderLoading,
        folderError,
        formatsLoading
    ]);


    // Скачивание архива

    const downloadAll = async () => {

        if (
            busy ||
            paused ||
            processing ||
            !readyCount ||
            original ||
            downloadSuccess
        ) return;

        if (readyCount !== photos.length) {

            setRenderError(
                'Не все фотографии подготовлены. Проверьте ошибки обработки.'
            );

            return;
        }

        setZipLoading(true);
        setRenderError('');

        setZipProgress({
            current: 0,
            total: photos.length,
            percent: 0,
            stage: 'render'
        });

        const zip = new JSZip();

        try {

            await exportPrintPhotos({

                photos,
                format,
                folderId,
                outputFormat,

                onPhoto: (name, blob) => {

                    zip.file(name, blob);
                },

                onProgress: (current, total) => {

                    setZipProgress({

                        current,
                        total,

                        percent: Math.round(
                            current / total * 100
                        ),

                        stage: 'render'

                    });
                }

            });

            setZipProgress({

                current: photos.length,
                total: photos.length,
                percent: 0,
                stage: 'zip'

            });

            const archive =
                await zip.generateAsync(

                    {
                        type: 'blob',
                        compression: 'STORE'
                    },

                    metadata => {

                        setZipProgress({

                            current: photos.length,
                            total: photos.length,

                            percent: Math.round(
                                metadata.percent
                            ),

                            stage: 'zip'

                        });
                    }
                );

            const archiveName = folderMode
                ? `${folder?.name || 'LINK'} (cadr).zip`
                : `_${getFormatName(format)}.zip`;

            saveBlob(
                archive,
                archiveName
            );

            // Показываем уведомление после
            // успешной подготовки архива

            setDownloadSuccess(true);

        } catch (error) {

            setRenderError(
                await getRenderError(error)
            );

        } finally {

            setZipLoading(false);
            setZipProgress(null);
        }
    };


    // Режим оригиналов

    const changeOriginal = value => {

        if (locked) return;

        setRenderError('');
        onOriginalChange?.(value);
    };


    // Интерфейс

    return (

        <div
            className={`
                flex flex-col min-h-0
                bg-[#F0F3F5]
                text-slate-700
                overflow-hidden
                ${
                    embedded
                        ? 'h-full'
                        : 'h-screen'
                }
            `}
        >

            {/* Основная шапка */}

            {!embedded && (

                <NavBar title="Редактор (AI)" />

            )}


            {/* Информация о папке */}

            {!embedded && folderMode && (

                <div className="
                    flex items-center
                    justify-between gap-3
                    px-4 py-2.5
                    bg-[#F0F3F5]
                    shrink-0
                ">

                    <div className="
                        flex items-center
                        gap-2 min-w-0
                    ">

                        <i className="
                            bi bi-folder2-open
                            text-[#7890A8] text-lg
                        " />

                        <span className="
                            text-sm text-slate-600
                            truncate
                        ">

                            {folder?.name || 'Папка заказа'}

                        </span>

                    </div>

                    <button
                        type="button"
                        onClick={() => window.close()}
                        className="
                            flex items-center gap-2
                            text-xs text-slate-500
                            hover:text-[#274C77]
                        "
                    >

                        <i className="bi bi-x-lg" />

                        Закрыть

                    </button>

                </div>

            )}


            {/* Верхнее меню */}

            <EditorSettings

                embedded={embedded}
                original={original}
                locked={locked}
                busy={busy}
                paused={paused}

                formats={formats}
                format={format}
                formatsLoading={formatsLoading}
                formatsError={formatsError}

                diagnostics={diagnostics}

                onOriginalChange={changeOriginal}
                onFormatChange={changeFormat}

                onDiagnosticsChange={
                    setDiagnostics
                }

                onOpenSettings={openSettings}

            />


            {/* Центральная рабочая область */}

            <div className="
                flex-1 min-w-0 min-h-0
                flex flex-col
                bg-white
                overflow-hidden
            ">

                <EditorPreview
                    photos={photos}

                    activePhoto={activePhoto}
                    activeCrop={activeCrop}

                    format={format}

                    original={original}
                    paused={paused}
                    locked={locked}
                    busy={busy}

                    cropLoading={cropLoading}

                    folderMode={folderMode}
                    folderLoading={folderLoading}
                    folderError={folderError}

                    diagnostics={diagnostics}

                    onRetryFolder={() =>
                        setFolderReload(
                            value => value + 1
                        )
                    }

                    onRetryPhoto={retryPhoto}

                    onUpload={selectPhotos}

                    onManualCrop={changeManualCrop}

                    onAutoCrop={enableAuto}

                    onRotate={rotatePhoto}

                    onOrientation={changeOrientation}

                    onWhiteBorders={changeWhiteBorders}

                />

            </div>


            {/* Нижняя панель */}

            <EditorThumbnails

                photos={photos}
                activeId={activeId}

                embedded={embedded}
                original={original}
                paused={paused}
                locked={locked}
                busy={busy}

                folderMode={folderMode}

                outputFormat={outputFormat}
                zipLoading={zipLoading}
                zipProgress={zipProgress}
                renderError={renderError}

                onSelect={selectPhoto}
                onRemove={removePhoto}
                onUpload={selectPhotos}
                onClear={clearPhotos}

                onDownloadAll={downloadAll}
                onOverview={() => setOverviewOpen(true)}

                onOutputFormatChange={
                    changeOutputFormat
                }

            />


            {/* Оригинальная модалка настроек форматов */}
            <Dialog open={overviewOpen} onOpenChange={setOverviewOpen}>
                <DialogContent className="flex max-h-[90vh] w-[95vw] max-w-[1400px] flex-col bg-[#F0F1F2]">
                    <DialogHeader>
                        <DialogTitle>Обзор кадров</DialogTitle>
                        <DialogDescription>Выберите фото, чтобы перейти к кадрированию.</DialogDescription>
                    </DialogHeader>
                    <EditorOverview photos={photos} original={original} onSelect={id => { selectPhoto(id); setOverviewOpen(false); }} />
                </DialogContent>
            </Dialog>

            <Dialog
                open={settingsShow}
                onOpenChange={closeSettings}
            >

                <DialogContent
                    className="
                        max-w-[80%]
                        h-[80vh]
                        flex flex-col
                        px-4 pb-4 pt-1
                    "
                    onOpenAutoFocus={event =>
                        event.preventDefault()
                    }
                >

                    <DialogHeader>

                        <DialogTitle className="text-[#274C77]">

                        </DialogTitle>

                        <DialogDescription className="sr-only">

                            Управление форматами печати

                        </DialogDescription>

                    </DialogHeader>

                    <ModalSettings

                        settingsDB={settingsDB}

                        setSettingsDB={setSettingsDB}

                        setIsModalOpen={closeSettings}

                    />

                </DialogContent>

            </Dialog>


            {/* Уведомление об успешном скачивании */}

            <Dialog
                open={downloadSuccess}
                onOpenChange={setDownloadSuccess}
            >

                <DialogContent className="
                    max-w-[420px]
                    p-6
                    gap-4
                ">

                    <DialogHeader>

                        <div className="
                            flex justify-center
                            mb-3
                        ">

                            <div className="
                                w-16 h-16
                                rounded-full
                                bg-[#F0F3F5]
                                flex items-center
                                justify-center
                            ">

                                <i className="
                                    bi bi-check-circle
                                    text-4xl
                                    text-[#274C77]
                                " />

                            </div>

                        </div>

                        <DialogTitle className="
                            text-center
                            text-lg
                            text-[#274C77]
                        ">

                            Архив подготовлен

                        </DialogTitle>

                        <DialogDescription className="
                            text-center
                            text-sm
                            text-slate-500
                        ">

                            Все фотографии успешно подготовлены.
                            Скачивание архива запущено.

                        </DialogDescription>

                    </DialogHeader>

                    <div className="
                        flex items-center
                        justify-center
                        gap-2
                        mt-2
                    ">

                        <button
                            type="button"
                            onClick={() =>
                                setDownloadSuccess(false)
                            }
                            className="
                                h-10 px-4
                                rounded-lg
                                bg-[#F0F3F5]
                                text-slate-600
                                text-sm
                                whitespace-nowrap
                                hover:bg-slate-200
                                transition-colors
                            "
                        >

                            Закрыть

                        </button>

                        {!folderMode && (

                            <button
                                type="button"
                                disabled={busy || paused}
                                onClick={closeDownloadAndClear}
                                className="
                                    h-10 px-4
                                    rounded-lg
                                    bg-[#274C77]
                                    text-white
                                    text-sm
                                    whitespace-nowrap
                                    hover:bg-[#1e3a5d]
                                    transition-colors
                                    disabled:opacity-40
                                    disabled:cursor-not-allowed
                                "
                            >

                                Закрыть и очистить

                            </button>

                        )}

                    </div>

                </DialogContent>

            </Dialog>

        </div>

    );
};

export default EditorFolder;
