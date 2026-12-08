
import { useState } from 'react';
import { $host } from '../../http';

const COLS = [
    { key: 'name', label: 'Название', wide: true },
    { key: 'width', label: 'Ширина' },
    { key: 'height', label: 'Высота' },
    { key: 'top', label: 'Верх' },
    { key: 'bottom', label: 'Низ' },
    { key: 'left', label: 'Лево' },
    { key: 'right', label: 'Право' },
    { key: 'widthList', label: 'Ш. листа' },
    { key: 'heightList', label: 'В. листа' },
];

const MARGINS = ['top', 'bottom', 'left', 'right'];

const INPUT_CLASS = `
    w-full h-7 px-2
    bg-white
    border border-slate-300
    rounded
    text-xs text-slate-700
    outline-none
    focus:border-[#274C77]
    transition-colors
`;

const BUTTON_CLASS = `
    w-7 h-6
    inline-flex items-center justify-center
    rounded text-xs
    transition-colors
`;

const ModalSettings = ({
    settingsDB,
    setSettingsDB,
    setIsModalOpen
}) => {

    const [newFormat, setNewFormat] = useState({
        name: '',
        width: '',
        height: '',
        top: '',
        bottom: '',
        left: '',
        right: '',
        widthList: '',
        heightList: '',
        isShow: true
    });

    const [activeEdit, setActiveEdit] = useState(null);
    const [draft, setDraft] = useState(null);

    const handleEdit = (field, value) => {
        setDraft(prev => ({ ...prev, [field]: value }));
    };

    const isInvalid = item => {

        if (!item.name || !String(item.name).trim())
            return 'Укажите название';

        if (!item.width || Number(item.width) <= 0)
            return 'Ширина должна быть > 0';

        if (!item.height || Number(item.height) <= 0)
            return 'Высота должна быть > 0';

        if (!item.widthList || Number(item.widthList) <= 0)
            return 'Ширина листа должна быть > 0';

        if (!item.heightList || Number(item.heightList) <= 0)
            return 'Высота листа должна быть > 0';

        if (MARGINS.some(key => Number(item[key]) < 0))
            return 'Поля не могут быть отрицательными';

        const dup = settingsDB.filter((s, i) =>
            i !== activeEdit &&
            String(s.name).toLowerCase().trim() ===
            String(item.name).toLowerCase().trim()
        );

        if (dup.length > 0)
            return 'Такое название уже есть';

        return null;
    };

    const saveFormat = async index => {

        const error = isInvalid(draft);

        if (error) {
            alert(error);
            return;
        }

        try {

            await $host.put('api/settings/saveFormat', draft);
            setSettingsDB(prev => prev.map((item, i) => i === index ? draft : item));
            setActiveEdit(null);

        } catch (e) {

            alert('Ошибка при сохранении');
        }
    };

    const deleteFormat = async index => {

        const item = settingsDB[index];

        if (!window.confirm(
            `Удалить формат "${item.name}"?`
        )) return;

        try {

            await $host.delete(
                `api/settings/deleteFormat/${item.id}`
            );

            setSettingsDB(prev =>
                prev.filter((_, i) => i !== index)
            );

            setActiveEdit(null);

        } catch (e) {

            alert('Ошибка при удалении');
        }
    };

    const addNewFormat = async () => {

        if (
            !newFormat.name ||
            !newFormat.width ||
            !newFormat.height
        ) {
            alert('Заполните название, ширину и высоту');
            return;
        }

        if (
            Number(newFormat.width) <= 0 ||
            Number(newFormat.height) <= 0
        ) {
            alert('Ширина и высота должны быть больше 0');
            return;
        }

        if (
            !newFormat.widthList ||
            Number(newFormat.widthList) <= 0
        ) {
            alert('Ширина листа должна быть больше 0');
            return;
        }

        if (
            !newFormat.heightList ||
            Number(newFormat.heightList) <= 0
        ) {
            alert('Высота листа должна быть больше 0');
            return;
        }

        if (MARGINS.some(key => Number(newFormat[key]) < 0)) {
            alert('Поля не могут быть отрицательными');
            return;
        }

        const dup = settingsDB.find(s =>
            String(s.name).toLowerCase().trim() ===
            String(newFormat.name).toLowerCase().trim()
        );

        if (dup) {
            alert('Такое название уже есть');
            return;
        }

        try {

            const { data } = await $host.put(
                'api/settings/saveFormat',
                newFormat
            );

            setSettingsDB(prev => [...prev, data]);

            setNewFormat({
                name: '',
                width: '',
                height: '',
                top: '',
                bottom: '',
                left: '',
                right: '',
                widthList: '',
                heightList: '',
                isShow: true
            });

        } catch (e) {

            alert('Ошибка при добавлении');
        }
    };

    return (

        <div className="
            flex flex-col flex-1 min-h-0
            overflow-hidden
            text-slate-700
        ">

            {/* Список форматов */}

            <div className="
                flex-1 min-h-0
                overflow-auto
            ">

                <table className="
                    w-full text-sm text-center
                    border-collapse
                ">

                    <thead className="
                        sticky top-0 z-10
                        bg-white
                    ">

                        <tr className="border-b border-slate-200">

                            {COLS.map(c => (

                                <th
                                    key={c.key}
                                    className={`
                                        px-2 py-2
                                        text-xs font-medium
                                        text-[#274C77]
                                        whitespace-nowrap
                                        bg-white
                                        ${c.wide ? 'text-left' : ''}
                                    `}
                                >
                                    {c.label}
                                </th>

                            ))}

                            <th className="
                                px-2 py-2
                                text-xs font-medium
                                text-slate-500
                                whitespace-nowrap
                                bg-white
                            ">
                                В списке
                            </th>

                            <th className="w-24 bg-white" />

                        </tr>

                    </thead>

                    <tbody>

                        {settingsDB.map((item, index) =>

                            activeEdit === index ? (

                                <tr
                                    key={index}
                                    className="bg-[#F0F3F5]"
                                >

                                    {COLS.map(({ key, wide }) => (

                                        <td
                                            key={key}
                                            className={`
                                                px-1 py-1
                                                ${wide
                                                    ? 'min-w-[160px]'
                                                    : 'w-16 min-w-[55px]'
                                                }
                                            `}
                                        >

                                            <input
                                                type={
                                                    key === 'name'
                                                        ? 'text'
                                                        : 'number'
                                                }
                                                step="0.1"
                                                value={draft[key] ?? ''}
                                                onChange={e =>
                                                    handleEdit(
                                                        key,
                                                        e.target.value
                                                    )
                                                }
                                                className={`
                                                    ${INPUT_CLASS}
                                                    ${wide
                                                        ? 'text-left'
                                                        : 'text-center'
                                                    }
                                                `}
                                            />

                                        </td>

                                    ))}

                                    <td className="px-2 py-1">

                                        <input
                                            type="checkbox"
                                            checked={!!draft.isShow}
                                            onChange={e =>
                                                handleEdit(
                                                    'isShow',
                                                    e.target.checked
                                                )
                                            }
                                            className="
                                                w-4 h-4
                                                accent-[#274C77]
                                                cursor-pointer
                                                align-middle
                                            "
                                        />

                                    </td>

                                    <td className="px-1 py-1">

                                        <div className="
                                            flex items-center
                                            justify-center gap-1
                                        ">

                                            <button
                                                onClick={() =>
                                                    saveFormat(index)
                                                }
                                                title="Сохранить"
                                                className={`
                                                    ${BUTTON_CLASS}
                                                    bg-[#274C77]
                                                    text-white
                                                    hover:bg-[#203D60]
                                                `}
                                            >
                                                <i className="bi bi-floppy" />
                                            </button>

                                            <button
                                                onClick={() =>
                                                    deleteFormat(index)
                                                }
                                                title="Удалить"
                                                className={`
                                                    ${BUTTON_CLASS}
                                                    text-red-500
                                                    hover:bg-red-100
                                                `}
                                            >
                                                <i className="bi bi-trash" />
                                            </button>

                                            <button
                                                onClick={() =>
                                                    setActiveEdit(null)
                                                }
                                                title="Отмена"
                                                className={`
                                                    ${BUTTON_CLASS}
                                                    text-slate-500
                                                    hover:bg-slate-200
                                                `}
                                            >
                                                <i className="bi bi-x-lg" />
                                            </button>

                                        </div>

                                    </td>

                                </tr>

                            ) : (

                                <tr
                                    key={index}
                                    className={`
                                        h-7
                                        border-b border-slate-100
                                        hover:bg-[#F0F3F5]
                                        transition-colors
                                        ${!item.isShow
                                            ? 'opacity-50'
                                            : ''
                                        }
                                    `}
                                >

                                    {COLS.map(({ key, wide }) => (

                                        <td
                                            key={key}
                                            className={`
                                                px-2 py-0.5
                                                ${wide
                                                    ? 'text-left text-slate-700'
                                                    : 'text-slate-600 tabular-nums'
                                                }
                                            `}
                                        >
                                            {item[key] ?? '—'}
                                        </td>

                                    ))}

                                    <td className="px-2 py-0.5">

                                        <i className={
                                            item.isShow
                                                ? 'bi bi-eye text-[#274C77]'
                                                : 'bi bi-eye-slash text-slate-400'
                                        } />

                                    </td>

                                    <td className="px-1 py-0.5">

                                        <button
                                            onClick={() => {
                                                setDraft(item);
                                                setActiveEdit(index);
                                            }}
                                            title="Редактировать"
                                            className={`
                                                ${BUTTON_CLASS}
                                                bg-slate-100
                                                text-slate-600
                                                hover:bg-[#274C77]
                                                hover:text-white
                                            `}
                                        >
                                            <i className="bi bi-pencil" />
                                        </button>

                                    </td>

                                </tr>

                            )

                        )}

                    </tbody>

                </table>

            </div>


            {/* Добавление нового формата */}

            <div className="
                shrink-0
                pt-3
                border-t border-slate-200
            ">

                <div className="
                    text-sm
                    text-[#274C77]
                    mb-2
                ">
                    Добавить новый формат
                </div>

                <div className="
                    flex items-end gap-2
                    overflow-x-auto
                    pb-1
                ">

                    {COLS.map(({ key, label, wide }) => (

                        <div
                            key={key}
                            className={
                                wide
                                    ? 'flex-1 min-w-[130px]'
                                    : 'w-16 min-w-[55px]'
                            }
                        >

                            <label className="
                                block mb-1
                                text-xs text-slate-500
                                whitespace-nowrap
                            ">
                                {label}
                            </label>

                            <input
                                type={
                                    key === 'name'
                                        ? 'text'
                                        : 'number'
                                }
                                step="0.1"
                                value={newFormat[key]}
                                onChange={e =>
                                    setNewFormat(prev => ({
                                        ...prev,
                                        [key]: e.target.value
                                    }))
                                }
                                placeholder={
                                    key === 'name'
                                        ? '10x15'
                                        : '0'
                                }
                                className={INPUT_CLASS}
                            />

                        </div>

                    ))}

                    <div className="
                        shrink-0
                        flex flex-col items-center
                    ">

                        <label className="
                            text-xs text-slate-500
                            mb-1 whitespace-nowrap
                        ">
                            В списке
                        </label>

                        <div className="
                            h-7
                            flex items-center justify-center
                        ">

                            <input
                                type="checkbox"
                                checked={newFormat.isShow}
                                onChange={e =>
                                    setNewFormat(prev => ({
                                        ...prev,
                                        isShow: e.target.checked
                                    }))
                                }
                                className="
                                    w-4 h-4
                                    accent-[#274C77]
                                    cursor-pointer
                                "
                            />

                        </div>

                    </div>

                    <button
                        onClick={addNewFormat}
                        title="Добавить формат"
                        disabled={
                            !newFormat.name ||
                            !newFormat.width ||
                            !newFormat.height
                        }
                        className="
                            shrink-0
                            w-8 h-7
                            flex items-center justify-center
                            rounded
                            bg-[#274C77]
                            text-white
                            hover:bg-[#203D60]
                            disabled:opacity-40
                            disabled:cursor-not-allowed
                            transition-colors
                        "
                    >
                        <i className="bi bi-plus-lg" />
                    </button>

                </div>

            </div>

        </div>

    );
};

export default ModalSettings;
