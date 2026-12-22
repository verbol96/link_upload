import InputMask from 'react-input-mask';
import { useLayoutEffect, useRef } from 'react';

export const ContactForm = ({
    FIO, setFIO, nameError,
    phone, setPhone,
    typePost, setTypePost,
    city, setCity,
    adress, setAdress,
    postCode, setPostCode,
    other, setOther,
    isValid, isHolst, calcDelivery, oblast, setOblast
}) => {
    const noteRef = useRef(null);

    useLayoutEffect(() => {
        const textarea = noteRef.current;
        if (!textarea) return;

        const styles = window.getComputedStyle(textarea);
        const lineHeight = parseFloat(styles.lineHeight) || (parseFloat(styles.fontSize) || 16) * 1.5;
        const borders = (parseFloat(styles.borderTopWidth) || 0) + (parseFloat(styles.borderBottomWidth) || 0);

        // Оставляем запас в одну строку, не меняя value и положение курсора.
        textarea.style.boxSizing = 'border-box';
        textarea.style.height = 'auto';
        textarea.style.height = `${textarea.scrollHeight + borders + (other ? lineHeight : 0)}px`;
    }, [other]);

    const inputCls = "w-full h-11 rounded-lg border border-slate-200 bg-white px-3.5 text-[16px] md:h-10 md:px-3 md:text-[13px] font-normal text-slate-800 outline-none placeholder:text-slate-400 focus:border-[#274C77] focus:ring-2 focus:ring-[#274C77]/10 transition";
    const labelCls = "absolute -top-px left-3 z-10 rounded-md bg-white px-2 py-0.5 text-[10.5px] leading-[14px] md:text-[11px] font-medium text-slate-500";
    const selectCls = "w-full h-11 rounded-lg border border-slate-200 bg-white pl-3.5 pr-9 text-[16px] md:h-10 md:pl-3 md:pr-8 md:text-[13px] font-normal text-slate-700 outline-none appearance-none focus:border-[#274C77] focus:ring-2 focus:ring-[#274C77]/10 transition";

    const isPost = typePost === 'R' || typePost === 'R1' || typePost === 'R2';

    return (
        <div className="w-full p-2 mt-2">
            <div className="grid grid-cols-1 lg:grid-cols-[0.8fr_1.4fr] gap-3 lg:gap-2">
                {/* ===== Левая колонка: ФИО + телефон ===== */}
                <div className="flex flex-col gap-3 lg:gap-3">
                    <div className="relative pt-2">
                        <label className={labelCls}>ФИО</label>
                        <input
                            className={`${inputCls} ${nameError ? 'border-red-400 focus:border-red-400 focus:ring-red-100' : ''}`}
                            value={FIO}
                            onChange={(e) => setFIO(e.target.value)}
                            placeholder="Фамилия и имя"
                            aria-invalid={nameError || undefined}
                        />
                    </div>
                    <div className="relative pt-2">
                        <label className={labelCls}>Телефон</label>
                        <InputMask
                            value={phone}
                            mask="+375 (99) 999-99-99"
                            maskChar=""
                            autoComplete="tel"
                            inputMode="tel"
                            className={`${inputCls} ${isValid ? 'border-red-400 focus:border-red-400 focus:ring-red-100' : ''}`}
                            onChange={(e) => setPhone(e.target.value)}
                            onBlur={(e) => setPhone(e.target.value)}
                        />
                    </div>
                </div>

                {/* ===== Правая колонка: способ + адрес ===== */}
                <div className="flex flex-col gap-3 rounded-xl bg-[#F3F6FA] p-3.5 lg:gap-3.5 lg:self-start lg:bg-transparent md:p-4">
                    <div className="relative pt-2">
                        <label className={labelCls}>Тип отправки (оплаты)</label>
                        <div className="relative">
                            <select
                                className={selectCls}
                                value={typePost}
                                onChange={(e) => setTypePost(e.target.value)}
                            >
                                <option value="E1">Европочта (ЕРИП) ~ {calcDelivery('E1')} р</option>
                                <option value="E">Европочта (наложенный) ~ {calcDelivery('E')} р</option>
                                {!isHolst() && <option value="R1">Письмо (ЕРИП) ~ {calcDelivery('R1')} р</option>}
                                {isHolst() && <option value="R2">Белпочта (ЕРИП) ~ {calcDelivery('R1')} р</option>}
                                <option value="R">Белпочта (наложенный) ~ {calcDelivery('R')} р</option>
                            </select>
                            <i className="bi bi-chevron-down absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 pointer-events-none" />
                        </div>
                    </div>

                    {/* ===== Адрес ===== */}
                    {isPost ? (
                <div className="grid grid-cols-[3fr_5fr] md:grid-cols-[1fr_3fr] gap-2">
                            <div className="relative pt-2">
                                <label className={labelCls}>Индекс</label>
                                <input
                                    className={inputCls}
                                    value={postCode}
                                    onChange={(e) => setPostCode(e.target.value)}
                                    placeholder="220000"
                                    inputMode="numeric"
                                />
                            </div>
                            <div className="relative pt-2">
                                <label className={labelCls}>Область</label>
                                <div className="relative">
                                    <select className={selectCls} value={oblast} onChange={(e) => setOblast(e.target.value)}>
                                        <option value=""></option>
                                        <option value="Брестская область">Брестская область</option>
                                        <option value="Витебская область">Витебская область</option>
                                        <option value="Гомельская область">Гомельская область</option>
                                        <option value="Гродненская область">Гродненская область</option>
                                        <option value="Минская область">Минская область</option>
                                        <option value="Могилёвская область">Могилёвская область</option>
                                    </select>
                                    <i className="bi bi-chevron-down absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 pointer-events-none" />
                                </div>
                            </div>
                            <div className="relative col-span-2 pt-2 md:col-span-1">
                                <label className={labelCls}>Город</label>
                                <input className={inputCls} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Город" />
                            </div>
                            <div className="relative col-span-2 pt-2 md:col-span-1">
                                <label className={labelCls}>Улица, дом, квартира</label>
                                <input className={inputCls} value={adress} onChange={(e) => setAdress(e.target.value)} placeholder="Улица, дом, квартира" />
                            </div>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-2 lg:gap-3">
                            <div className="relative pt-2">
                                <label className={labelCls}>Город</label>
                                <input className={inputCls} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Город" />
                            </div>
                            <div className="relative pt-2">
                                <label className={labelCls}>Отделение или его адрес</label>
                                <input className={inputCls} value={adress} onChange={(e) => setAdress(e.target.value)} placeholder="Номер отделения или адрес" />
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* ===== Примечание ===== */}
            <div className="relative mt-4 pt-2">
                <label className={labelCls}>
                    Примечание <span className="font-normal text-slate-300">· необязательно</span>
                </label>
                <textarea
                    ref={noteRef}
                    className="w-full resize-none overflow-hidden rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-[16px] md:px-3 md:py-2 md:text-[13px] font-normal text-slate-800 outline-none placeholder:text-slate-400 focus:border-[#274C77] focus:ring-2 focus:ring-[#274C77]/10 transition"
                    rows={1}
                    value={other}
                    onChange={(e) => setOther(e.target.value)}
                    placeholder="Доп информация к заказу"
                />
            </div>
        </div>
    );
};
