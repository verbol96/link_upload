import {
    useEffect,
    useRef,
    useState
} from 'react';

import JSZip from 'jszip';

import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '../../ui/dialog';

import {
    getEditorOrder,
    getEditorOriginal
} from '../../http/editorApi';

import { EditorFolder } from './EditorFolder';

import {
    saveBlob,
    getRenderError,
    getFormatName
} from './editorUtils';

import { $host } from '../../http';

export const EditorOrder = ({ orderId }) => {

    // Заказ

    const [order, setOrder] =
        useState(null);

    const [folders, setFolders] =
        useState([]);

    const [activeId, setActiveId] =
        useState(null);


    // Состояния

    const [loading, setLoading] =
        useState(true);

    const [downloading, setDownloading] =
        useState(false);

    const [downloadSuccess, setDownloadSuccess] =
        useState(false);

    const [progress, setProgress] =
        useState('');

    const [error, setError] =
        useState('');


    // Редакторы отдельных папок

    const editorsRef = useRef({});
useEffect(() => {
    const previousTitle = document.title;

    document.title = order?.name
        ? order.name
        : 'Кадрирование';

    return () => {
        document.title = previousTitle;
    };
}, [order?.name]);

    // Загрузка заказа

    useEffect(() => {

        let cancelled = false;

        const load = async () => {

            try {

                setLoading(true);
                setError('');

                const data =
                    await getEditorOrder(orderId);

                if (cancelled) return;

                const items = (
                    data.folders || []
                ).map((folder, index) => ({

                    ...folder,

                    original: false,

                    initialized:
                        index === 0,

                    ready: 0

                }));

                setOrder(data);
                setFolders(items);

                setActiveId(
                    items[0]?.id || null
                );

            } catch (error) {

                if (cancelled) return;

                setError(
                    error.response?.data?.message ||
                    error.message ||
                    'Не удалось загрузить заказ'
                );

            } finally {

                if (!cancelled) {
                    setLoading(false);
                }
            }
        };

        load();

        return () => {
            cancelled = true;
        };

    }, [orderId]);


    // Переключение папки

    const selectFolder = id => {

        if (downloading || downloadSuccess) return;

        setFolders(previous =>
            previous.map(folder =>

                folder.id === id
                    ? {
                        ...folder,
                        initialized: true
                    }
                    : folder
            )
        );

        setActiveId(id);
        setError('');
    };


    // Изменение режима скачивания

    const changeOriginal = (id, value) => {

        if (downloading || downloadSuccess) return;

        setFolders(previous =>
            previous.map(folder =>

                folder.id === id
                    ? {
                        ...folder,
                        original: value,
                        initialized: true
                    }
                    : folder
            )
        );

        setError('');
    };


    // Обновление количества готовых фотографий

    const updateReady = (id, ready) => {

        setFolders(previous => {

            const folder = previous.find(
                item => item.id === id
            );

            if (
                !folder ||
                folder.ready === ready
            ) {
                return previous;
            }

            return previous.map(item =>

                item.id === id
                    ? {
                        ...item,
                        ready
                    }
                    : item
            );
        });
    };
const updateFormat = (id, format) => {
    const formatName = format ? getFormatName(format) : '';

    setFolders(previous => {
        const folder = previous.find(item => item.id === id);

        if (!folder || folder.formatName === formatName) {
            return previous;
        }

        return previous.map(item =>
            item.id === id
                ? { ...item, formatName }
                : item
        );
    });
};

    // Общее количество фотографий

    const total = folders.reduce(
        (sum, folder) =>
            sum + folder.count,
        0
    );


    // Количество подготовленных фотографий

    const prepared = folders.reduce(
        (sum, folder) =>
            sum + (
                folder.original
                    ? folder.count
                    : folder.ready
            ),
        0
    );

    const allReady =
        total > 0 &&
        prepared === total;


    // Скачивание всего заказа

    const downloadOrder = async () => {

        if (
            downloading ||
            downloadSuccess ||
            !order ||
            !total
        ) return;

        setError('');


        // Проверяем готовность всех папок

        const notReady = folders.find(
            folder =>

                !folder.original &&

                folder.count > 0 &&

                (
                    folder.ready !== folder.count ||
                    !editorsRef.current[folder.id]
                )
        );

        if (notReady) {

            setError(
                `Папка "${notReady.name}" ещё не готова`
            );

            return;
        }

        try {

            setDownloading(true);

            setProgress(
                'Подготовка...'
            );

            const zip = new JSZip();

            const root = zip.folder(
                order.name
            );

            let completed = 0;


            // Добавление готового печатного листа

            const addPhotoToArchive = (
                directory,
                name,
                blob,
                photoCount = 1
            ) => {

                directory.file(
                    name,
                    blob
                );

                completed += photoCount;

                setProgress(
                    `${completed} / ${total}`
                );
            };


            // Последовательная обработка папок

            for (const folder of folders) {

                const suffix = folder.original
                    ? 'нет'
                    : 'в печать';

                const directory = root.folder(
                    `${folder.name} (${suffix})`
                );

                if (!folder.count) {
                    continue;
                }


                // Скачивание оригиналов

                if (folder.original) {

                    for (const photo of folder.photos) {

                        setProgress(
                            `${completed} / ${total}`
                        );

                        const blob =
                            await getEditorOriginal(
                                photo.id
                            );

                        addPhotoToArchive(
                            directory,
                            photo.name,
                            blob,
                            1
                        );
                    }

                } else {

                    // Подготовка фотографий к печати

                    const editor =
                        editorsRef.current[folder.id];

                    if (!editor) {

                        throw new Error(
                            `Редактор папки "${folder.name}" недоступен`
                        );
                    }

                    await editor.exportPhotos(

                        addPhotoToArchive.bind(
                            null,
                            directory
                        )
                    );
                }
            }


            // Проверка полноты заказа

            if (completed !== total) {

                throw new Error(
                    `Подготовлено ${completed} из ${total} фотографий`
                );
            }


            // Формирование ZIP

            setProgress('ZIP 0%');

            const archive =
                await zip.generateAsync(

                    {
                        type: 'blob',
                        compression: 'STORE'
                    },

                    metadata => {

                        setProgress(
                            `ZIP ${
                                Math.round(
                                    metadata.percent
                                )
                            }%`
                        );
                    }
                );


            // Скачивание

            saveBlob(
                archive,
                `${order.name}.zip`
            );

            try {
    const { data } = await $host.put(
        `api/order/markProcessed/${order.id}`
    );

    if (data.orderId) {
        localStorage.setItem(
            'link:order-status-changed',
            JSON.stringify({
                orderId: data.orderId,
                status: data.status,
                updated: data.updated,
                isDownload: true,
                timestamp: Date.now()
            })
        );
    }

} catch (error) {
    console.error('Ошибка обновления заказа:', error);

    alert(
        'Архив подготовлен, но не удалось обновить заказ.'
    );
}


            // Уведомление об успешной подготовке

            setDownloadSuccess(true);

        } catch (error) {

            console.error(
                'Ошибка скачивания заказа:',
                error
            );

            setError(
                await getRenderError(error)
            );

        } finally {

            setDownloading(false);
            setProgress('');
        }
    };


    // Закрытие уведомления и вкладки

    const closeDownloadTab = () => {

        setDownloadSuccess(false);

        window.close();
    };


    // Загрузка заказа

    if (loading) {

        return (

            <div className="
                h-screen flex flex-col
                items-center justify-center
                gap-3 bg-[#F3F5F7]
            ">

                <div className="
                    w-8 h-8 rounded-full
                    border-2 border-slate-200
                    border-t-[#274C77]
                    animate-spin
                " />

                <span className="text-sm text-slate-400">

                    Загрузка заказа...

                </span>

            </div>
        );
    }


    // Ошибка загрузки

    if (!order) {

        return (

            <div className="
                h-screen flex flex-col
                items-center justify-center
                gap-3 bg-[#F3F5F7]
            ">

                <i className="
                    bi bi-exclamation-circle
                    text-4xl text-red-400
                " />

                <span className="text-sm text-red-500">

                    {error || 'Заказ не найден'}

                </span>

                <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="
                        px-4 py-2 rounded-md
                        border border-slate-300
                        text-xs text-[#274C77]
                        hover:bg-white
                    "
                >

                    Повторить загрузку

                </button>

            </div>
        );
    }


    return (

        <div className="
            h-screen flex flex-col
            bg-[#F3F5F7]
            text-slate-700
            overflow-hidden
        ">

            {/* Верхняя панель */}

            <div className="
                h-14 shrink-0
                flex items-center gap-4
                px-4
                border-b border-slate-200
                bg-white
            ">

                {/* Название заказа */}

                <div className="
                    flex items-center gap-3
                    shrink-0 pr-4
                    border-r border-slate-200
                ">

                    <div className="
                        w-9 h-9
                        flex items-center
                        justify-center
                        rounded-lg
                        bg-[#F0F3F5]
                        text-[#274C77]
                    ">

                        <i className="
                            bi bi-folder2-open
                            text-lg
                        " />

                    </div>

                    <div className="flex flex-col">

                        <span className="
                            text-[10px]
                            text-slate-400
                            leading-none
                        ">

                            Заказ

                        </span>

                        <span
                            title={order.name}
                            className="
                                max-w-[140px]
                                truncate
                                text-xl font-semibold
                                text-[#274C77]
                                leading-tight
                                mt-0.5
                            "
                        >

                            {order.name}

                        </span>

                    </div>

                </div>

{/* Примечание клиента */}

<div className="
    relative group shrink-0
    flex items-center justify-center
    pr-4 h-9
    border-r border-slate-200
">

    <i className={`bi bi-info-circle text-[18px] ${
        order.other?.trim()
            ? 'text-[#274C77] cursor-help'
            : 'text-slate-300'
    }`} />

    {order.other?.trim() && (
        <div className="
            hidden group-hover:block
            absolute top-full left-0 mt-2
            z-[100] w-[280px]
            rounded-lg border border-slate-200
            bg-white p-3 shadow-lg
            pointer-events-none
        ">
            <div className="
                text-[11px] font-medium
                text-slate-400 mb-1.5
            ">
                Примечание клиента
            </div>

            <div className="
                text-[13px] text-slate-700
                whitespace-pre-wrap break-words
            ">
                {order.other}
            </div>
        </div>
    )}

</div>

                {/* Папки заказа */}

                <div className="
                    flex items-center gap-2
                    flex-1 min-w-0
                    overflow-x-auto
                ">

                    {folders.map(folder => {

                        const active =
                            folder.id === activeId;

                        const ready =
                            folder.ready === folder.count;

                        return (

<button
    key={folder.id}
    type="button"
    title={folder.name}
    onClick={() => selectFolder(folder.id)}
    disabled={downloading || downloadSuccess}
    className={`
        h-9 shrink-0
        flex items-center gap-2
        px-3 rounded-lg
        text-xs whitespace-nowrap
        transition-colors
        disabled:cursor-default
        ${
            active
                ? 'bg-[#274C77] text-white'
                : 'bg-[#E7ECF0] text-slate-600 hover:bg-slate-200'
        }
    `}
>
    <i className={`bi text-[18px] ${
        active
            ? 'bi-folder2-open'
            : 'bi-folder2'
    }`} />

<span className="font-medium">
    {({
        holst: 'h-',
        magnit: 'm-',
        poster: 'p-'
    }[folder.type] || '') + (
        folder.formatName ||
        folder.format ||
        folder.name.split('_')[0]
    )}
</span>

    <span className={`
        text-[11px] tabular-nums
        ${
            active
                ? 'text-white/70'
                : ready
                    ? 'text-green-600'
                    : 'text-slate-400'
        }
    `}>
        {folder.original
            ? folder.count
            : `${folder.ready}/${folder.count}`
        }
    </span>
</button>

                        );
                    })}

                </div>


                {/* Общий прогресс */}

                <div className="
                    hidden md:flex
                    items-center gap-2
                    shrink-0 text-xs
                    text-slate-400
                    tabular-nums
                ">

                    <i className={`bi ${
                        allReady
                            ? 'bi-check-circle text-green-600'
                            : 'bi-images'
                    }`} />

                    <span>

                        {prepared} / {total}

                    </span>

                </div>


                {/* Скачать заказ */}

                <button
                    type="button"

                    onClick={downloadOrder}

                    disabled={
                        downloading ||
                        downloadSuccess ||
                        !allReady
                    }

                    className="
                        h-8 shrink-0
                        flex items-center
                        justify-center gap-2
                        px-3 lg:px-4
                        rounded-md
                        bg-[#274C77]
                        text-white text-xs
                        hover:bg-[#1e3a5d]
                        transition-colors
                        disabled:opacity-50
                    "
                >

                    {downloading ? (

                        <>

                            <div className="
                                w-3 h-3 rounded-full
                                border border-white/40
                                border-t-white
                                animate-spin
                            " />

                            <span className="tabular-nums">

                                {progress || 'Подготовка...'}

                            </span>

                        </>

                    ) : (

                        <>

                            <i className="bi bi-download" />

                            Скачать заказ

                        </>

                    )}

                </button>

            </div>


            {/* Ошибки */}

            {error && (

                <div className="
                    shrink-0 flex items-center
                    justify-between gap-3
                    px-4 py-2
                    bg-red-50 text-red-600
                    text-xs
                    border-b border-red-100
                ">

                    <div className="flex items-center gap-2">

                        <i className="bi bi-exclamation-circle" />

                        <span>

                            {error}

                        </span>

                    </div>

                    <button
                        type="button"
                        onClick={() => setError('')}
                        className="
                            shrink-0
                            hover:text-red-800
                        "
                    >

                        <i className="bi bi-x-lg" />

                    </button>

                </div>

            )}


            {/* Редакторы папок */}

            <div className="flex-1 min-h-0 relative">

                {folders
                    .filter(folder =>
                        folder.initialized
                    )
                    .map(folder => {

                        const visible =
                            activeId === folder.id;

                        return (

                            <div
                                key={folder.id}

                                className={`absolute inset-0 ${
                                    visible
                                        ? 'block'
                                        : 'hidden'
                                }`}
                            >

                                <EditorFolder
initialFormat={folder.format}
                                    embedded

                                    folderId={folder.id}

                                    original={folder.original}

                                    onOriginalChange={value =>
                                        changeOriginal(
                                            folder.id,
                                            value
                                        )
                                    }

                                    paused={
                                        !visible ||
                                        downloading ||
                                        downloadSuccess
                                    }

                                    locked={
                                        downloading ||
                                        downloadSuccess
                                    }

                                    onFormatChange={format =>
    updateFormat(folder.id, format)
}

                                    registerEditor={api => {

                                        if (api) {

                                            editorsRef.current[
                                                folder.id
                                            ] = api;

                                        } else {

                                            delete editorsRef.current[
                                                folder.id
                                            ];
                                        }
                                    }}

                                    onReadyChange={ready =>
                                        updateReady(
                                            folder.id,
                                            ready
                                        )
                                    }

                                />

                            </div>

                        );
                    })}


                {/* Пустой заказ */}

                {!folders.length && (

                    <div className="
                        absolute inset-0
                        flex flex-col
                        items-center justify-center
                        gap-3 text-slate-400
                    ">

                        <i className="
                            bi bi-folder2-open
                            text-5xl
                        " />

                        <span className="text-sm">

                            В заказе нет папок с фотографиями

                        </span>

                    </div>

                )}

            </div>


            {/* Уведомление о скачивании заказа */}

            <Dialog
                open={downloadSuccess}
                onOpenChange={setDownloadSuccess}
            >

                <DialogContent className="
                    max-w-[420px]
                    p-6 gap-4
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

                            Заказ {order.name} подготовлен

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
                        justify-center gap-2
                        mt-2
                    ">

                        <button
                            type="button"
                            onClick={() =>
                                setDownloadSuccess(false)
                            }
                            className="
                                h-10 px-6
                                rounded-lg
                                bg-[#F0F3F5]
                                text-slate-600
                                text-sm
                                whitespace-nowrap
                                hover:bg-slate-200
                                transition-colors
                            "
                        >

                            ОК

                        </button>

                        <button
                            type="button"
                            onClick={closeDownloadTab}
                            className="
                                h-10 px-4
                                rounded-lg
                                bg-[#274C77]
                                text-white text-sm
                                whitespace-nowrap
                                hover:bg-[#1e3a5d]
                                transition-colors
                            "
                        >

                            ОК, закрыть вкладку

                        </button>

                    </div>

                </DialogContent>

            </Dialog>

        </div>
    );
};