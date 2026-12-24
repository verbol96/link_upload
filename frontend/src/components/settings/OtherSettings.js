import { getCopyBD, setCopyBD } from "../../http/dbApi";
import { useEffect, useState } from "react";
import { toast } from 'sonner';
import { Button } from '../../ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../../ui/dialog';
import { $host } from "../../http";

// Единый стиль для всех кнопок в блоке
const btnCls = "w-full h-10 flex items-center justify-center gap-2 " +
    "bg-white text-[#374151] border border-slate-200 rounded-md " +
    "hover:bg-slate-50 text-[11.5px] font-medium " +
    "transition-colors disabled:opacity-40 disabled:cursor-not-allowed";

function MagnetPromptSetting() {
    const [enabled, setEnabled] = useState(null);
    const [saving, setSaving] = useState(false);
    const [failed, setFailed] = useState(false);
    const [retry, setRetry] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        setFailed(false);
        $host.get('api/settings/magnet-prompt', { signal: controller.signal })
            .then(({ data }) => {
                if (!controller.signal.aborted) setEnabled(data.enabled);
            })
            .catch(() => {
                if (!controller.signal.aborted) setFailed(true);
            });
        return () => controller.abort();
    }, [retry]);

    const toggle = async () => {
        setSaving(true);
        try {
            const { data } = await $host.put('api/settings/magnet-prompt', { enabled: !enabled });
            setEnabled(data.enabled);
        } catch {
            toast.error('Не удалось сохранить настройку');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-3 md:col-span-2 md:p-4 xl:col-span-3">
            <div>
                <h3 className="mb-1 text-sm font-medium text-slate-800">Предлагать бесплатный магнит 5×8</h3>
                <p className="mb-0 text-xs text-slate-500">
                    {failed ? 'Не удалось загрузить настройку' : enabled === null ? 'Загрузка…' : enabled ? 'Предложение показывается при оформлении заказа' : 'Предложение на паузе'}
                </p>
            </div>
            {failed ? <button type="button" className="text-xs text-[#274C77] underline" onClick={() => setRetry(value => value + 1)}>Повторить</button> :
                <button type="button" role="switch" aria-label="Предлагать бесплатный магнит 5×8"
                    aria-checked={enabled === true} disabled={enabled === null || saving} onClick={toggle}
                    className={`h-7 w-12 shrink-0 rounded-full p-1 transition-colors disabled:opacity-50 ${enabled ? 'bg-[#274C77]' : 'bg-slate-300'}`}>
                    <span className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${enabled ? 'translate-x-5' : ''}`} />
                </button>}
        </div>
    );
}

export const OtherSettings = () => {
    const [fileBD, setFileBD] = useState(null);
    const [loading, setLoading] = useState(null);

    const [confirmState, setConfirmState] = useState({
        open: false,
        title: '',
        description: '',
        onConfirm: null,
    });

    const askConfirm = (title, description, onConfirm) => {
        setConfirmState({ open: true, title, description, onConfirm });
    };

    const closeConfirm = () => {
        setConfirmState({ open: false, title: '', description: '', onConfirm: null });
    };

    const runConfirm = async () => {
        const cb = confirmState.onConfirm;
        closeConfirm();
        if (cb) await cb();
    };

    // ==== Действия ====

    const handleFileChange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        try {
            const text = await file.text();
            const data = JSON.parse(text);
            setFileBD(data);
            toast.success('Файл загружен', { description: file.name });
        } catch (err) {
            console.error(err);
            toast.error('Не удалось прочитать файл', { description: 'Проверьте, что это корректный JSON' });
            setFileBD(null);
        }
    };

    const saveDB = async () => {
        setLoading('backup');
        try {
            await getCopyBD();
            toast.success('Копия БД скачана');
        } catch (err) {
            console.error(err);
            toast.error('Ошибка при скачивании копии');
        } finally {
            setLoading(null);
        }
    };

    const ToLowerCase = async () => {
        setLoading('lower');
        try {
            const { data } = await $host.get('api/auth/clientsToLowerCase');
            toast.success(data?.message || 'ФИО обновлены');
        } catch (err) {
            console.error(err);
            toast.error('Ошибка обновления ФИО');
        } finally {
            setLoading(null);
        }
    };

    const UpdateUsers = async () => {
        setLoading('users');
        try {
            await $host.get('api/auth/updateUsers');
            toast.success('Счётчики обновлены');
        } catch (err) {
            console.error(err);
            toast.error('Ошибка обновления счётчиков');
        } finally {
            setLoading(null);
        }
    };

    const setCopyBDin = async () => {
        if (!fileBD) {
            toast.error('Сначала выберите файл');
            return;
        }

        setLoading('import');
        try {
            await setCopyBD(fileBD);
            toast.success('База данных загружена');
            setFileBD(null);
        } catch (err) {
            console.error(err);
            toast.error('Ошибка загрузки БД');
        } finally {
            setLoading(null);
        }
    };

    const handleImportClick = () => {
        if (!fileBD) {
            toast.error('Сначала выберите файл');
            return;
        }
        askConfirm(
            'Загрузить новую БД?',
            'Текущие данные будут полностью перезаписаны данными из файла. Это действие нельзя отменить.',
            setCopyBDin
        );
    };

    const handleLowerCaseClick = () => {
        askConfirm(
            'Привести ФИО к нижнему регистру?',
            'Изменит регистр во всех записях клиентов.',
            ToLowerCase
        );
    };

    const handleUpdateUsersClick = () => {
        askConfirm(
            'Обновить счётчики?',
            'Пересчитает orderCount и totalOrderSum для всех пользователей.',
            UpdateUsers
        );
    };

    const isLoading = (key) => loading === key;

    return (
        <>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 w-full min-w-0">
                <MagnetPromptSetting />

                {/* === БЭКАП === */}
                <div className="bg-white border border-slate-200 rounded-xl p-3 md:p-4 flex flex-col">
                    <div className="flex items-center gap-2 mb-3">
                        <span className="w-7 h-7 rounded-md bg-slate-100 flex items-center justify-center shrink-0">
                            <i className="bi bi-database text-[13px] text-[#7890A8]" />
                        </span>
                        <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                            Бэкап
                        </div>
                    </div>

                    <p className="text-[12.5px] text-slate-500 mb-4 leading-snug">
                        Скачать снимок всей базы данных в JSON-файл.
                    </p>

                    <Button
                        onClick={saveDB}
                        disabled={isLoading('backup')}
                        className={btnCls + " mt-auto"}
                    >
                        {isLoading('backup') ? (
                            <>
                                <i className="bi bi-arrow-repeat animate-spin text-[14px]" />
                                Скачивание...
                            </>
                        ) : (
                            <>
                                <i className="bi bi-database-fill-down text-[14px] text-[#7890A8]" />
                                Скачать копию
                            </>
                        )}
                    </Button>
                </div>

                {/* === ИМПОРТ === */}
                <div className="bg-white border border-slate-200 rounded-xl p-3 md:p-4 flex flex-col">
                    <div className="flex items-center gap-2 mb-3">
                        <span className="w-7 h-7 rounded-md bg-slate-100 flex items-center justify-center shrink-0">
                            <i className="bi bi-upload text-[13px] text-[#7890A8]" />
                        </span>
                        <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                            Импорт БД
                        </div>
                    </div>

                    <p className="text-[12.5px] text-slate-500 mb-4 leading-snug">
                        Заменить текущие данные данными из JSON-файла.
                    </p>

                    <div className="mt-auto flex flex-col gap-2">

                        {/* Зона выбора файла */}
                        <label
                            className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer
                                    border border-dashed rounded-md transition-colors
                                    ${fileBD
                                        ? 'border-[#7890A8]/50 bg-[#7890A8]/5 hover:bg-[#7890A8]/10'
                                        : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                                    }`}
                        >
                            <span
                                className={`shrink-0 w-7 h-7 rounded-md flex items-center justify-center
                                        ${fileBD ? 'bg-[#7890A8]/15' : 'bg-slate-200'}`}
                            >
                                <i
                                    className={`bi text-[13px]
                                            ${fileBD ? 'bi-file-earmark-check text-[#7890A8]' : 'bi-file-earmark-arrow-up text-slate-500'}`}
                                />
                            </span>

                            <div className="flex-1 min-w-0">
                                {fileBD ? (
                                    <>
                                        <div className="text-[12px] font-medium text-slate-800 truncate">
                                            Файл загружен
                                        </div>
                                        <div className="text-[10.5px] text-slate-500 truncate">
                                            Нажмите, чтобы заменить
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <div className="text-[11.5px] font-medium text-slate-700">
                                            Выберите JSON-файл
                                        </div>
                                        <div className="text-[10.5px] text-slate-400">
                                            Нажмите для выбора
                                        </div>
                                    </>
                                )}
                            </div>

                            <i className="bi bi-chevron-right text-[12px] text-slate-400 shrink-0" />

                            <input
                                type="file"
                                accept=".json"
                                onChange={handleFileChange}
                                className="hidden"
                            />
                        </label>

                        {/* Кнопка загрузки — теперь как все */}
                        <Button
                            onClick={handleImportClick}
                            disabled={isLoading('import')}  
                            className={btnCls}
                        >
                            {isLoading('import') ? (
                                <>
                                    <i className="bi bi-arrow-repeat animate-spin text-[14px]" />
                                    Загрузка...
                                </>
                            ) : (
                                <>
                                    <i className="bi bi-database-add text-[14px] text-[#7890A8]" />
                                    Загрузить в БД
                                </>
                            )}
                        </Button>
                    </div>
                </div>

                {/* === ОБНОВЛЕНИЯ === */}
                <div className="bg-white border border-slate-200 rounded-xl p-3 md:p-4 flex flex-col">
                    <div className="flex items-center gap-2 mb-3">
                        <span className="w-7 h-7 rounded-md bg-slate-100 flex items-center justify-center shrink-0">
                            <i className="bi bi-tools text-[13px] text-[#7890A8]" />
                        </span>
                        <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                            Обновления
                        </div>
                    </div>

                    <p className="text-[12.5px] text-slate-500 mb-4 leading-snug">
                        Массовые операции над данными клиентов.
                    </p>

                    <div className="mt-auto flex flex-col gap-2">
                        <Button
                            onClick={handleLowerCaseClick}
                            disabled={isLoading('lower')}
                            className={btnCls}
                        >
                            {isLoading('lower') ? (
                                <>
                                    <i className="bi bi-arrow-repeat animate-spin text-[14px]" />
                                    Обработка...
                                </>
                            ) : (
                                <>
                                    <i className="bi bi-type text-[14px] text-[#7890A8]" />
                                    ФИО в нижний регистр
                                </>
                            )}
                        </Button>

                        <Button
                            onClick={handleUpdateUsersClick}
                            disabled={isLoading('users')}
                            className={btnCls}
                        >
                            {isLoading('users') ? (
                                <>
                                    <i className="bi bi-arrow-repeat animate-spin text-[14px]" />
                                    Обновление...
                                </>
                            ) : (
                                <>
                                    <i className="bi bi-calculator text-[14px] text-[#7890A8]" />
                                    Пересчитать статистику
                                </>
                            )}
                        </Button>
                    </div>
                </div>
            </div>

            {/* === ДИАЛОГ ПОДТВЕРЖДЕНИЯ === */}
            <Dialog
                open={confirmState.open}
                onOpenChange={(open) => !open && closeConfirm()}
            >
                <DialogContent className="w-[calc(100%-2rem)] max-w-md">
                    <DialogHeader>
                        <DialogTitle className="text-[16px] font-semibold text-slate-900">
                            {confirmState.title}
                        </DialogTitle>
                        <DialogDescription className="text-[13px] text-slate-500 leading-snug pt-1">
                            {confirmState.description}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="flex justify-end gap-2 mt-5">
                        <button
                            onClick={closeConfirm}
                            className="px-4 py-2 rounded-md text-[13px] font-medium
                                    text-slate-700 hover:bg-slate-100 transition-colors"
                        >
                            Отмена
                        </button>
                        <button
                            onClick={runConfirm}
                            className="px-4 py-2 rounded-md text-[13px] font-medium
                                    bg-[#374151] text-white hover:bg-[#4B5563] transition-colors"
                        >
                            Подтвердить
                        </button>
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
};

export default OtherSettings;
