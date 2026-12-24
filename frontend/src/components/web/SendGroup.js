import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { requestSmsCode, login } from "../../http/authApi";

export const SendGroup = ({ phone, upload, isAuth, setIsValid, beforeSubmit, setPhoneError, afterLogin, checkoutPending }) => {
    const [codeCheck, setCodeCheck] = useState('')
    const [isFormSms, setIsFormSms] = useState(false)
    const [isSendSMS, setIsSendSMS] = useState(false)
    const [tik, setTik] = useState(60)
    const codeInputRef = useRef(null)
    const pending = useRef(false)
    const [busy, setBusy] = useState(false)

    useEffect(() => {
        if (!isFormSms) return;

        const focusFrame = requestAnimationFrame(() => {
            const input = codeInputRef.current;
            if (!input) return;

            input.focus({ preventScroll: true });
            input.setSelectionRange(input.value.length, input.value.length);
        });

        return () => cancelAnimationFrame(focusFrame);
    }, [isFormSms]);

    useEffect(() => {
        if (!isSendSMS) return;

        if (tik <= 0) {
            setIsSendSMS(false);
            return;
        }

        const timer = setTimeout(() => {
            setTik(prev => prev - 1);
        }, 1000);

        return () => clearTimeout(timer);
    }, [isSendSMS, tik]);

    const sendSMS = async () => {
        if (pending.current) return false;
        pending.current = true;
        setBusy(true);
        try {
            const result = await requestSmsCode(phone);
            setCodeCheck(result.devCode ?? '');
            setIsSendSMS(true);
            setTik(result.retryAfter);
            return true;
        } catch (error) {
            const retry = error.response?.data?.retryAfter;
            if (retry) { setIsSendSMS(true); setTik(retry); }
            toast.error(error.response?.data?.message || 'Не удалось отправить код');
            return false;
        } finally {
            pending.current = false;
            setBusy(false);
        }
    };

    const ClickBtn = async () => {
        if (pending.current) return;
        if (isFormSms) {
            if (!/^\d{4}$/.test(codeCheck)) return;
            pending.current = true;
            setBusy(true);
            try {
                await login(phone, codeCheck);
                setIsFormSms(false);
                if (!afterLogin || await afterLogin()) await upload();
            } catch (error) {
                toast.error(error.response?.data?.message || 'Не удалось подтвердить код');
            } finally {
                pending.current = false;
                setBusy(false);
            }
            return;
        }

        const phoneDigits = phone.replace(/\D/g, '');

        if (phoneDigits.length !== 12) {
            setPhoneError?.('Введите номер телефона в полном формате.');
            setIsValid(true);
            setTimeout(() => setIsValid(false), 500);
            return;
        }
        setPhoneError?.('');

        const code1 = phoneDigits.slice(3, 5);
        const validCodes = ["25", "29", "33", "44"];

        if (validCodes.includes(code1)) {
            const continueWithSms = async () => {
                if (await sendSMS()) setIsFormSms(true);
            };
            const authenticated = isAuth || localStorage.getItem('token');
            if (beforeSubmit) {
                pending.current = true;
                setBusy(true);
                try {
                    if (!await beforeSubmit(authenticated ? null : continueWithSms)) return;
                } finally {
                    pending.current = false;
                    setBusy(false);
                }
            }
            if (authenticated) upload();
            else continueWithSms();
        } else {
            toast.error('Неверный код оператора', {
                description: 'Поддерживаются: 25, 29, 33, 44',
                duration: 1000,
            });
            setIsValid(true);
            setTimeout(() => setIsValid(false), 500);
        }
    };

    const closeSms = () => {
        if (pending.current) return;
        setIsFormSms(false);
        setCodeCheck('');
    };

    const isCodeValid = codeCheck.length === 4;

    return (
        <>
            <div className="w-full flex justify-end">
                <button
                    type="button"
                    onClick={ClickBtn}
                    disabled={busy || checkoutPending}
                    className="w-full md:w-auto md:min-w-[220px] h-11 px-6 rounded-lg
                            bg-[#274C77] hover:bg-[#1E3A5D] text-white
                            text-[13px] font-medium transition-colors"
                >
                    Отправить заказ
                    <i className="bi bi-arrow-right ml-2 text-[12px]" />
                </button>
            </div>

            {isFormSms && (
                <div
                    className="fixed inset-0 z-[100] flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-5"
                    role="presentation"
                    onClick={closeSms}
                >
                    <div
                        className="relative w-full max-w-[410px] rounded-t-[12px] bg-[#F0F1F2] px-5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-4 shadow-[0_24px_70px_-20px_rgba(15,23,42,0.28)] sm:rounded-[12px] sm:px-7 sm:pb-4"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="sms-dialog-title"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <button
                            type="button"
                            onClick={closeSms}
                            aria-label="Закрыть подтверждение телефона"
                                    className="absolute top-4 right-4 w-9 h-9 rounded-full
                                    flex items-center justify-center text-slate-400
                                    hover:bg-slate-100 hover:text-slate-600 transition"
                        >
                            <i className="bi bi-x-lg text-[13px]" />
                        </button>

                        <div className="flex items-center gap-3 pr-8">
                            <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center text-[#274C77]"><i className="bi bi-phone text-[19px]" /></span>

                            <div className="min-w-0">
                                <h2 id="sms-dialog-title" className="text-[17px] font-semibold leading-tight tracking-[-0.02em] text-[#1E293B]">
                                    Подтвердите телефон
                                </h2>
                            </div>
                        </div>

                        <div className="mt-3 px-1">
                            <div className="text-[11px] font-medium text-slate-600">
                                Мы отправили код на номер:
                            </div>
                            <div className="mt-0.5 text-[15px] font-medium text-[#1E293B]">
                                {phone}
                            </div>
                        </div>

                        <div className="mt-3">
                            <label htmlFor="sms-code" className="mb-1 block text-xs font-semibold text-slate-600">
                                Код из SMS
                            </label>

                            <div className="relative">
                                <input
                                    ref={codeInputRef}
                                    id="sms-code"
                                    value={codeCheck}
                                    inputMode="numeric"
                                    autoComplete="one-time-code"
                                    maxLength={4}
                                    placeholder="4 цифры"
                                    onChange={(e) => setCodeCheck(e.target.value.replace(/\D/g, '').slice(0, 4))}
                                    className={`w-full h-12 rounded-lg border bg-white px-3 pr-10
                                            text-[16px] md:text-[14px] font-normal text-[#1E293B] outline-none
                                            placeholder:text-slate-300 transition tracking-[0.15em]
                                            ${isCodeValid
                                                ? 'border-[#274C77] focus:border-[#274C77] focus:ring-2 focus:ring-[#274C77]/10'
                                                : 'border-slate-300 focus:border-[#274C77] focus:ring-2 focus:ring-[#274C77]/10'
                                            }`}
                                />

                                {codeCheck !== '' && (
                                    <span className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                                        <i className="bi bi-circle text-slate-300 text-[16px]" />
                                    </span>
                                )}
                            </div>
                        </div>

                        <button
                            type="button"
                            disabled={!isCodeValid || busy}
                            onClick={ClickBtn}
                            className="mt-2 w-full h-12 rounded-xl
                                    bg-[#274C77] hover:bg-[#1E3A5D] text-white
                                    text-[14px] font-medium transition
                                    disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed"
                        >
                            {isCodeValid ? 'Отправить заказ' : 'Введите код из SMS'}
                        </button>

                        <button
                            type="button"
                            onClick={sendSMS}
                            disabled={isSendSMS || busy}
                            className="mt-0.5 w-full h-9 rounded-lg
                                    text-[12px] font-medium text-slate-700
                                    hover:bg-slate-50 transition
                                    disabled:text-slate-300 disabled:cursor-not-allowed"
                        >
                            {isSendSMS ? `Новый код через ${tik} сек` : 'Отправить код ещё раз'}
                        </button>
                    </div>
                </div>
            )}
        </>
    )
}
