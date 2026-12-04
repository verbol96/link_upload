import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { downloadFiles } from '../../http/cloudApi';

const formatSize = value => {
    const size = Number(value) || 0;

    if (size >= 1024 ** 3) {
        return `${(size / 1024 ** 3).toFixed(2)} ГБ`;
    }

    if (size >= 1024 ** 2) {
        return `${(size / 1024 ** 2).toFixed(1)} МБ`;
    }

    return `${Math.round(size / 1024)} КБ`;
};

const MenuButton = ({
    icon,
    children,
    onClick,
    disabled = false
}) => (
    <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className="
            flex w-full items-center gap-2.5
            rounded-md px-2.5 py-2
            text-left text-[12px] text-[#475569]
            transition-colors
            hover:bg-[#F0F3F5]
            hover:text-[#274C77]
            disabled:opacity-40
            disabled:cursor-not-allowed
        "
    >
        <i className={`bi ${icon} w-4 shrink-0 text-center text-[14px]`} />
        <span>{children}</span>
    </button>
);

export const OrderFilesMenu = ({ order, isSelected }) => {
    const folder = order.folder;

    const [open, setOpen] = useState(false);
    const [position, setPosition] = useState({});
    const [downloading, setDownloading] = useState(false);
    const [progress, setProgress] = useState('');
    const [isDownloaded, setIsDownloaded] = useState(
        Boolean(folder?.isDownload)
    );

    const buttonRef = useRef(null);
    const menuRef = useRef(null);
    const downloadLock = useRef(false);

    useEffect(() => {
        setIsDownloaded(Boolean(folder?.isDownload));
    }, [folder?.id, folder?.isDownload]);

    useEffect(() => {
        if (!open) return;

        const handleOutside = event => {
            if (
                !buttonRef.current?.contains(event.target) &&
                !menuRef.current?.contains(event.target)
            ) {
                setOpen(false);
            }
        };

        const handleKey = event => {
            if (event.key === 'Escape') {
                setOpen(false);
            }
        };

        const close = () => setOpen(false);

        document.addEventListener(
            'pointerdown',
            handleOutside
        );

        document.addEventListener(
            'keydown',
            handleKey
        );

        window.addEventListener('resize', close);
        window.addEventListener('scroll', close, true);

        return () => {
            document.removeEventListener(
                'pointerdown',
                handleOutside
            );

            document.removeEventListener(
                'keydown',
                handleKey
            );

            window.removeEventListener('resize', close);
            window.removeEventListener('scroll', close, true);
        };
    }, [open]);

    const toggleMenu = event => {
        event.stopPropagation();

        if (open) {
            setOpen(false);
            return;
        }

        const rect = buttonRef.current.getBoundingClientRect();
        const width = 230;

        const left = Math.max(
            8,
            Math.min(
                rect.right - width,
                window.innerWidth - width - 8
            )
        );

        const openAbove =
            window.innerHeight - rect.bottom < 235 &&
            rect.top > 235;

        setPosition({
            position: 'fixed',
            width,
            left,
            ...(openAbove
                ? {
                    bottom:
                        window.innerHeight - rect.top + 5
                }
                : {
                    top: rect.bottom + 5
                }
            )
        });

        setOpen(true);
    };

    const downloadOrder = async event => {
        event.stopPropagation();

        if (!folder?.id || downloadLock.current) return;

        downloadLock.current = true;
        setDownloading(true);
        setProgress('Подготовка...');

        try {
            await downloadFiles(
                {
                    id: folder.id,
                    name: folder.name,
                    type: 'dir'
                },
                (part, totalParts, percent, loadedMB) => {
                    const value = percent == null
                        ? `${loadedMB} МБ`
                        : `${Math.round(percent)}%`;

                    setProgress(
                        totalParts > 1
                            ? `${part}/${totalParts} · ${value}`
                            : value
                    );
                }
            );

            setIsDownloaded(true);

            window.dispatchEvent(
                new Event('link:cloud-files-changed')
            );

        } catch (error) {
            console.error(
                'Ошибка скачивания заказа:',
                error
            );

            alert(
                error.message ||
                'Не удалось скачать заказ'
            );

        } finally {
            downloadLock.current = false;
            setDownloading(false);
            setProgress('');
        }
    };

    const openEditor = event => {
        event.stopPropagation();

        if (!folder?.id) return;

        window.open(
            `/EditorAI?orderId=${encodeURIComponent(folder.id)}`,
            '_blank',
            'noopener,noreferrer'
        );

        setOpen(false);
    };

    const openFolder = event => {
        event.stopPropagation();

        if (!folder?.id) return;

        window.open(
            `/cloud?folderId=${encodeURIComponent(folder.id)}`,
            '_blank',
            'noopener,noreferrer'
        );

        setOpen(false);
    };

    return (
        <div
            className="hidden md:flex items-center justify-center"
            onClick={event => event.stopPropagation()}
            onDoubleClick={event => event.stopPropagation()}
        >
            {/* Кнопка открытия меню */}

            <button
                ref={buttonRef}
                type="button"
                onClick={toggleMenu}
                aria-label="Файлы заказа"
                aria-expanded={open}
                title={
                    downloading
                        ? progress
                        : !folder
                            ? 'Файлы отсутствуют'
                            : isDownloaded
                                ? 'Файлы скачаны'
                                : 'Файлы не скачаны'
                }
                className={`
                    relative flex h-[24px] w-[24px]
                    items-center justify-center
                    rounded-[5px] text-[16px]
                    border bg-transparent
                    cursor-pointer
                    transition-colors
                    ${
    isSelected
        ? '!border-0 !text-white'
        : !folder
            ? '!border-0 text-[#CBD5E1]'
            : isDownloaded
                ? '!border-0 text-[#94A3B8]'
                : '!border-[1px] !border-[#274C77] text-[#274C77]'
}
                `}
            >
                {downloading ? (
                    <span className="
                        h-3.5 w-3.5 animate-spin
                        rounded-full border-2
                        border-[#CBD5E1]
                        border-t-[#274C77]
                    " />
                ) : (
                    <i className="bi bi-three-dots-vertical" />
                )}
            </button>

            {/* Всплывающее меню */}

            {open && createPortal(
                <div
                    ref={menuRef}
                    style={{
                        ...position,
                        zIndex: 9999
                    }}
                    className="
                        rounded-xl border border-[#D4DEE8]
                        bg-white p-1.5
                        shadow-[0_5px_20px_rgba(39,76,119,0.12)]
                        text-[#475569]
                    "
                    onClick={event => event.stopPropagation()}
                    onDoubleClick={event => event.stopPropagation()}
                >
                    {/* Информация о папке */}

                    <div className="px-2.5 pt-2 pb-2.5">

                        <div className="flex items-center justify-between gap-2">

                            <div className="flex min-w-0 items-center gap-2">
                                <i className="bi bi-folder text-[15px] text-[#7890A8]" />

                                <span className="text-[12px] font-semibold text-[#334155]">
                                    Файлы заказа
                                </span>
                            </div>

                            <span className="shrink-0 text-[11px] font-medium tabular-nums text-[#64748B]">
                                {folder
                                    ? formatSize(folder.size)
                                    : '—'
                                }
                            </span>
                        </div>

                        {/* Статус скачивания */}

                        <div className="mt-2 flex items-center gap-1.5 text-[11px]">

                            {!folder ? (
                                <>
                                    <i className="bi bi-folder-x text-[#94A3B8]" />

                                    <span className="text-[#94A3B8]">
                                        Файлы отсутствуют
                                    </span>
                                </>
                            ) : downloading ? (
                                <>
                                    <i className="bi bi-arrow-down-circle text-[#274C77]" />

                                    <span className="text-[#274C77]">
                                        {progress}
                                    </span>
                                </>
                            ) : isDownloaded ? (
                                <>
                                    <i className="bi bi-check-circle text-[#56856B]" />

                                    <span className="text-[#56856B]">
                                        Скачано
                                    </span>
                                </>
                            ) : (
                                <>
                                    <i className="bi bi-circle text-[#94A3B8]" />

                                    <span className="text-[#64748B]">
                                        Не скачано
                                    </span>
                                </>
                            )}
                        </div>
                    </div>

                    <div className="mx-2 mb-1 h-px bg-[#E2E8F0]" />

                    {/* Действия */}

                    <MenuButton
                        icon="bi-download"
                        onClick={downloadOrder}
                        disabled={!folder || downloading}
                    >
                        {downloading
                            ? 'Скачивание...'
                            : 'Скачать оригиналы'
                        }
                    </MenuButton>

                    <MenuButton
                        icon="bi-crop"
                        onClick={openEditor}
                        disabled={!folder}
                    >
                        Кадрировать (AI)
                    </MenuButton>

                    <MenuButton
                        icon="bi-folder2-open"
                        onClick={openFolder}
                        disabled={!folder}
                    >
                        Открыть папку
                    </MenuButton>
                </div>,
                document.body
            )}
        </div>
    );
};