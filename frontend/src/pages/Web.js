import { useState, useEffect, useRef } from "react"
import { useSelector } from "react-redux"
import { v4 as uuidv4 } from 'uuid'
import { uploadFiles, createDir } from "../http/cloudApi"
import { getSettings, updateOrder } from "../http/dbApi"
import { NavBar } from "../components/admin/NavBar"
import { ContactForm } from "../components/web/ContactForm"
import { PageAfterUpload } from "../components/web/PageAfterUpload"
import { PageUpload } from "../components/web/PageUpload"
import { SendGroup } from "../components/web/SendGroup"
import { FileForm } from "../components/web/FileForm"
import { setLogUser } from "../http/authApi"
import { $host } from "../http"

// ============ БЛОК-СЕКЦИЯ ============
const SectionBlock = ({ number, title, children, sectionRef }) => (

    <section ref={sectionRef} className="relative bg-white border border-slate-200/80 rounded-xl shadow-md
                        mt-6 md:mt-4">
        <div className="absolute left-3 md:left-6 top-0 -translate-y-1/2
                        flex items-center gap-2 max-w-[calc(100%-24px)]">
            <span className="shrink-0 w-7 h-7 md:w-8 md:h-8 rounded-full bg-[#274C77]
                            flex items-center justify-center
                            text-[11px] md:text-[12px] font-semibold text-white shadow-sm">
                {number}
            </span>
            <span className="h-7 md:h-8 flex items-center px-2.5 md:px-3.5 rounded-lg
                            bg-[#EFF5FB] border border-[#274C77]/15
                            text-[12px] md:text-[13.5px] font-semibold text-[#274C77]
                            truncate">
                {title}
            </span>
        </div>

        <div className="p-3 md:p-5 pt-7 md:pt-8">
            {children}
        </div>
    </section>
);

// ============ ГЛАВНЫЙ КОМПОНЕНТ ============
const Web = () => {
    const giftNote = 'Добавлен фотомагнит 5×8 см в подарок';
    const adressUser = useSelector(state => state.private.user)
    const isAuth = useSelector(state => state.auth.auth)
    const user = useSelector(state => state.private.user)

    const [R, setR] = useState(1)
    const [R1, setR1] = useState(1)
    const [E, setE] = useState(1)
    const [activeStep, setActiveStep] = useState(() => {
        const savedStep = sessionStorage.getItem('link-order-active-step');
        return savedStep === '11' ? 11 : 0;
    })
    const [phoneError, setPhoneError] = useState('')
    const [showOrderPrompt, setShowOrderPrompt] = useState(false)
    const [orderPromptResolved, setOrderPromptResolved] = useState(false)
    const [orderPromptKind, setOrderPromptKind] = useState('')
    const [continueOrderAction, setContinueOrderAction] = useState(null)
    const [freeMagnetForSubmit, setFreeMagnetForSubmit] = useState(null)
    const [magnetPreviewUrl, setMagnetPreviewUrl] = useState('')
    const [minimumAcknowledged, setMinimumAcknowledged] = useState(false)
    const checkoutRef = useRef(null)
    const checkoutLoggedRef = useRef(false)

    const [FIO, setFIO] = useState('')
    const [phone, setPhone] = useState('')
    const [typePost, setTypePost] = useState('E')
    const [city, setCity] = useState('')
    const [adress, setAdress] = useState('')
    const [oblast,setOblast]=useState('');
    const [postCode, setPostCode] = useState('')
    const [other, setOther] = useState('')

    const [amountPhoto, setAmountPhoto] = useState(() => Number(sessionStorage.getItem('link-order-photo-count')) || 0)
    const [current, setCurrent] = useState(0)
    const [settings, setSettings] = useState([])
    const [filesPrev, setFilesPrev] = useState([[]])
    const [formats, setFormats] = useState([{
        id: uuidv4(),
        type: 'photo',
        format: 'а6',
        paper: 'glossy',
        copies: 1,
        files: []
    }])
    const [notLoad, setNotLoad] = useState([[]])

    useEffect(() => {
        const file = freeMagnetForSubmit?.files[0]?.file;
        if (!file) {
            setMagnetPreviewUrl('');
            return;
        }
        const url = URL.createObjectURL(file);
        setMagnetPreviewUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [freeMagnetForSubmit]);
    const [item, setItem] = useState(0)
    const [isValid, setIsValid] = useState(false)
    const [filesCount, setFilesCount] = useState(0)

    const [uploadError, setUploadError] = useState(null);

    const removeNonNumeric = (phoneNumber) => phoneNumber.replace(/[^0-9+]/g, '');

    // ===== Адрес пользователя =====
    useEffect(() => {
        if (adressUser !== 0) {
            setFIO(adressUser.FIO ?? '');
            setPhone(user.phone ?? '');
            setTypePost(adressUser.typePost ?? 'E');
            setCity(adressUser.city ?? '');
            setAdress(adressUser.adress ?? '');
            setPostCode(adressUser.postCode ?? '');
            setOblast(adressUser.oblast??'');
        }
    }, [adressUser, user]);

    // ===== Прайс-лист =====
    useEffect(() => {
        async function getPriceList() {
            const value = await getSettings()
            setSettings(value)
            setR(Number(value.find(el => el.title === 'R')?.price) ?? 0);
            setR1(Number(value.find(el => el.title === 'R1')?.price) ?? 0);
            setE(Number(value.find(el => el.title === 'E')?.price) ?? 0);
        }
        getPriceList()
    }, [])

    // ===== Счётчик файлов =====
    useEffect(() => {
        if (formats) {
            const count = formats.reduce((total, el) => total + el.files.length * el.copies, 0);
            setFilesCount(count);
        }
    }, [formats]);

    useEffect(() => {
    if (activeStep === 10 || activeStep === 11) {
        window.scrollTo(0, 0);
    }
}, [activeStep]);

    // ===== Форматы =====
    const AddFormat = () => {
        setFormats([...formats, {
            id: uuidv4(),
            type: 'photo',
            format: 'а6',
            paper: 'glossy',
            copies: 1,
            files: []
        }])
        setFilesPrev(prev => [...prev, []])
        setNotLoad(prev => [...prev, []])
        setItem(formats.length)
    }

    const DeleteFormat = (index) => {
        if (formats.length === 1) return;

        setFormats(prev => prev.filter((_, i) => i !== index))
        setNotLoad(prev => prev.filter((_, i) => i !== index))
        setFilesPrev(prev => prev.filter((_, i) => i !== index))
        setItem(prev => {
            if (prev === index) return Math.max(0, index - 1)
            if (prev > index) return prev - 1
            return prev
        })
    }

    // ===== Расчёты =====
    const PriceList = (format) => {
        let price = 0
        settings.forEach(el => { if (el.title === format) price = el.price })
        return price
    }

    const SumTeorIn = () => {
        const totalCost = formats.reduce((sum, el) => {
            return sum + PriceList(el.format) * el.files.length * el.copies;
        }, 0);

        const totalFiles = formats.reduce((sum, el) => {
            return sum + el.files.length * el.copies;
        }, 0);

        let discount = 0;
        if (totalFiles > 499) discount = 0.15;
        else if (totalFiles > 199) discount = 0.10;

        return (totalCost * (1 - discount)).toFixed(2);
    };

    const isHolst = () => formats.some((el) => el.type === "holst");

    const calcDelivery = (value) => {
        if (SumTeorIn() === 0) return 0
        const countHolsts = () => formats.reduce((c, el) => el.type === 'holst' ? c + el.files.length * el.copies : c, 0);

        switch (value) {
            case 'E': {
                const calculateCommission = () => Math.max(SumTeorIn() * 0.015, 0.30);
                const baseCost = filesCount + 250 * countHolsts() < 300 ? E : E + 0.9;
                const additionalCost = 0.015 * SumTeorIn();
                const commission = calculateCommission();
                return parseFloat((baseCost + additionalCost + commission).toFixed(2));
            }
            case 'E1':
                return filesCount + 250 * countHolsts() < 300 ? E : E + 0.9;
            case 'R1': {
                if (isHolst()) {
                    const baseCost = R;
                    const massa = filesCount * 3 + countHolsts() * 700
                    return (baseCost + Math.max((massa - 1000) / 100, 0) * 0.09 + (massa > 1000 ? 1 : 0)).toFixed(2);
                }
                const baseCost = R1;
                const additionalGroups = Math.max(0, Math.ceil((filesCount - 30) / 30));
                return (baseCost + 0.48 * additionalGroups).toFixed(2);
            }
            case 'R': {
                const baseCost = R;
                const additionalCost = SumTeorIn() * 0.03;
                const sum = SumTeorIn();
                const commissionRate = sum > 200 ? 0.02 : 0.03;
                const transferFee = Math.max(sum * commissionRate, 1);
                return (baseCost + additionalCost + transferFee).toFixed(2);
            }
            default: return 0;
        }
    }

    const ShowDiscount = () => {
        const amount = formats.reduce((sum, el) => sum + el.files.length * el.copies, 0)
        const totalCost = formats.reduce((sum, el) => sum + PriceList(el.format) * el.files.length * el.copies, 0);
        if (amount > 499) return `Скидка 15% · без скидки ${totalCost.toFixed(2)} р`
        if (amount > 199) return `Скидка 10% · без скидки ${totalCost.toFixed(2)} р`
        return ''
    }

    const totalPrice = other?.toLowerCase().includes('переделать') ? 0 : SumTeorIn();
    const deliveryPrice = typePost === 'R1' ? calcDelivery(typePost) : 0;
    const hasFiles = formats.some(f => f.files.length > 0);

    useEffect(() => {
        if (!hasFiles || checkoutLoggedRef.current) return;

        const node = checkoutRef.current;
        if (!node) return;

        const observer = new IntersectionObserver((entries) => {
            if (entries[0]?.isIntersecting && !checkoutLoggedRef.current) {
                checkoutLoggedRef.current = true;
                setLogUser({
                    event: 'checkout_opened',
                    eventType: 'info',
                    photosCount: formats.reduce((acc, el) => acc + el.files.length, 0),
                    format: formats.filter(el => el.files.length > 0).map(el => el.format).join(', ')
                });
                observer.disconnect();
            }
        }, { threshold: 0.35 });

        observer.observe(node);
        return () => observer.disconnect();
    }, [hasFiles, formats]);


    //загрузка
const upload = async (freeMagnet = null) => {
    setUploadError(null);
    setCurrent(0);
        sessionStorage.setItem('link-order-active-step', '10');
        setActiveStep(10);

    let stage = 'order_prepare';
    let orderNumber = null;
    let amount = 0;
    let formatNames = '';
    let currentFormat = null;
    let uploadedCount = 0;

    try {
        const orderFormats = freeMagnet
            ? [...formats, freeMagnet]
            : formats;
        const photo = orderFormats.map(el => ({
            id: el.id,
            type: ['photo', 'holst', 'magnit', 'poster'].includes(el.type)
                ? el.type
                : 'photo',
            format: el.format,
            amount: el.files.length,
            paper: el.paper,
            copies: el.copies,
            isGift: Boolean(freeMagnet && el.id === freeMagnet.id)
        }));

        amount = orderFormats.reduce(
            (acc, el) => acc + el.files.length, 0
        );

        formatNames = orderFormats.map(el => el.format).join(', ');

        setAmountPhoto(amount);
        sessionStorage.setItem('link-order-photo-count', String(amount));

        setLogUser({
            event: 'order_submit',
            eventType: 'info',
            photosCount: amount,
            format: formatNames
        });

        const data = {
            FIO: FIO.toLowerCase(),
            phone: removeNonNumeric(phone),
            typePost: typePost,
            city: city,
            adress: adress,
            postCode: postCode,
            other: freeMagnet && !other.includes(giftNote)
                ? [other.trim(), giftNote].filter(Boolean).join('\n')
                : other,
            notes: '',
            photo: photo,
            price: totalPrice,
            price_deliver: deliveryPrice,
            codeOutside: '',
            oblast: ['R', 'R1', 'R2'].includes(typePost) ? oblast : '',
            raion: '',
            auth: isAuth,
            phoneUser: user.phone,
            status: 0,
            origin: 'website'
        };

        // ===== Создание заказа =====

        stage = 'order_create';

        const response = await $host.post('api/order/addOrder', data);
        const userData = response.data;

        orderNumber = userData.order_number;

        setLogUser({
            event: 'order_created',
            eventType: 'success',
            orderId: orderNumber,
            photosCount: amount,
            format: formatNames
        });

        // ===== Создание основной папки =====

        stage = 'order_folder';

        const typePostName = () => {
            if (['R', 'R1', 'R2'].includes(typePost)) return 'R';
            if (['E', 'E1'].includes(typePost)) return 'E';

            throw new Error('Неизвестный тип доставки');
        };

        const MainDir = await createDir(
            typePostName() + (orderNumber % 1000)
        );

        // ===== Обновление заказа =====

        stage = 'order_update';

        const newUserData = {
            ...userData,
            main_dir_id: MainDir.id,
            phoneUser: userData.user.phone,
            photo: userData.photos
        };

        await updateOrder(userData.id, newUserData);

        // ===== Загрузка фотографий =====

        const batchSize = 4;

        for (const formatOne of orderFormats) {
            currentFormat = formatOne.format;

            // Создание папки формата

            stage = 'format_folder';

            const parentFile = await createDir(
                `${formatOne.format}_${formatOne.paper}_копий_${formatOne.copies}`,
                MainDir.id
            );

            // Загрузка группами по 4 фотографии

            stage = 'photo_upload';

            for (let i = 0; i < formatOne.files.length; i += batchSize) {
                const batch = formatOne.files.slice(i, i + batchSize);

                const results = await Promise.allSettled(
                    batch.map(async file => {
                        await uploadFiles(
                            file,
                            parentFile.id,
                            formatOne.id
                        );

                        setCurrent(prev => prev + 1);
                    })
                );

                // Подсчёт успешно загруженных фотографий

                uploadedCount += results.filter(
                    result => result.status === 'fulfilled'
                ).length;

                // Остановка загрузки при ошибке

                const failed = results.find(
                    result => result.status === 'rejected'
                );

                if (failed) {
                    throw failed.reason;
                }
            }
        }

        // ===== Завершение загрузки =====

        stage = 'order_upload_complete';
        currentFormat = null;

        await $host.post(`api/order/uploadCompleted/${userData.id}`);

        setLogUser({
            event: 'order_upload_completed',
            eventType: 'success',
            orderId: orderNumber,
            photosCount: amount,
            format: formatNames
        });

        sessionStorage.setItem('link-order-active-step', '11');
        setActiveStep(11);

    } catch (error) {
        console.error('Ошибка загрузки заказа:', error);

        let message;

        if (!navigator.onLine) {
            message = 'Отсутствует интернет-соединение.';
        } else if (
            error?.code === 'ECONNABORTED' ||
            error?.code === 'ETIMEDOUT'
        ) {
            message = 'Превышено время ожидания загрузки.';
        } else if (!error?.response) {
            message = 'Соединение с сервером прервано.';
        } else {
            message = 'Произошла ошибка при загрузке заказа.';
        }

        // Отображение ошибки клиенту

        setUploadError(message);

        // Сохранение ошибки в журнале

        const errorDetails =
            error?.response?.data?.message ||
            error?.message ||
            message;

        setLogUser({
            event: `${stage}_error`,
            eventType: 'error',
            orderId: orderNumber,
            photosCount: amount,
            format: currentFormat || formatNames,
            error: [
                errorDetails,
                `Загружено: ${uploadedCount}/${amount}`,
                `Интернет: ${navigator.onLine ? 'есть' : 'нет'}`,
                error?.code ? `Код: ${error.code}` : null,
                error?.response?.status
                    ? `HTTP: ${error.response.status}`
                    : null
            ].filter(Boolean).join(' | ')
        });
    }
};


    // ===== ОБЁРТКА С ВАЛИДАЦИЕЙ =====
    const handleSubmit = () => upload(freeMagnetForSubmit);

    const handleBeforeSubmit = (continueAction) => {
        if (Number(SumTeorIn()) < 10 && !minimumAcknowledged) {
            setContinueOrderAction(() => continueAction);
            setOrderPromptKind('minimum');
            setShowOrderPrompt(true);
            return false;
        }
        const hasMagnet = formats.some(el => el.type === 'magnit' && el.files.length > 0);
        const hasGift = Boolean(freeMagnetForSubmit) || other.includes(giftNote) || hasMagnet;
        if (Number(SumTeorIn()) >= 10 && !orderPromptResolved && !hasGift) {
            setContinueOrderAction(() => continueAction);
            setOrderPromptKind('gift');
            setShowOrderPrompt(true);
            return false;
        }
        return true;
    };

    const acceptFreeMagnet = (file) => {
        const magnetSetting = settings.find(el => el.type === 'magnit' && el.title === '5x8')
            || { title: '5x8', paper: 'glossy' };
        const magnet = {
            id: uuidv4(), type: 'magnit', format: magnetSetting.title,
            paper: magnetSetting.paper || 'glossy', copies: 1,
            files: [{ id: uuidv4(), file }]
        };
        setFreeMagnetForSubmit(magnet);
        setOther(previous => previous.includes(giftNote)
            ? previous
            : [previous.trim(), giftNote].filter(Boolean).join('\n'));
        setOrderPromptResolved(true);
    };

    const handleMagnetFile = (event) => {
        const file = event.target.files?.[0];
        if (file) acceptFreeMagnet(file);
    };

    const continueWithoutMagnet = () => {
        setOrderPromptResolved(true);
        setShowOrderPrompt(false);
        continueOrderAction?.();
        setContinueOrderAction(null);
    };

    const removeFreeMagnet = () => {
        setFreeMagnetForSubmit(null);
        setOther(previous => previous.split('\n').filter(line => line.trim() !== giftNote).join('\n'));
        setOrderPromptResolved(false);
    };

    const closeOrderPrompt = () => {
        setOrderPromptResolved(false);
        setShowOrderPrompt(false);
    };

    if (activeStep === 10) {
        return (
            <div className="flex flex-col min-h-screen bg-slate-50">
                <NavBar />
                <div className="flex-1 w-[94%] mx-auto py-6">
                    <PageUpload
                        current={current}
                        amountPhoto={amountPhoto}
                        uploadError={uploadError}
                    />
                </div>
            </div>
        )
    }

    if (activeStep === 11) {
        return (
            <div className="flex flex-col min-h-screen bg-slate-50">
                <NavBar />
                <div className="flex-1 w-[94%] mx-auto py-6">
                    <PageAfterUpload amountPhoto={amountPhoto} phone={phone} />
                </div>
            </div>
        )
    }

    return (
        <div className="flex flex-col min-h-screen bg-[#FAFBFD]">
            <NavBar />

            {(showOrderPrompt || (phoneError && !showOrderPrompt)) && (
                <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-5" role="presentation" onClick={closeOrderPrompt}>
                    <section role="dialog" aria-modal="true" aria-labelledby="order-prompt-title" onClick={event => event.stopPropagation()} className="relative w-full max-w-[410px] rounded-t-[12px] bg-[#F0F1F2] px-5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-4 shadow-[0_24px_70px_-20px_rgba(15,23,42,0.28)] sm:rounded-[12px] sm:px-7 sm:pb-4">
                        <button type="button" aria-label="Закрыть" onClick={closeOrderPrompt} className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400">
                            <i className="bi bi-x-lg text-sm" />
                        </button>
                        {phoneError && !showOrderPrompt ? (
                            <>
                                <h2 id="order-prompt-title" className="mt-2 text-[17px] font-semibold leading-tight tracking-[-0.02em] text-[#1E293B]">Проверьте номер телефона</h2>
                                <p className="mt-2 text-sm leading-5 text-slate-600">{phoneError}</p>
                                <button type="button" onClick={() => { setPhoneError(''); setOrderPromptResolved(false); }} className="mt-4 min-h-12 w-full rounded-xl bg-[#274C77] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A5D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#274C77] focus-visible:ring-offset-2">Понятно</button>
                            </>
                        ) : orderPromptKind === 'gift' ? (
                            <>
                                <h2 id="order-prompt-title" className="mt-2 flex items-center gap-2 text-[17px] font-semibold leading-tight tracking-[-0.02em] text-[#1E293B]">
                                    <span role="img" aria-label="Подарок" className="text-[25px] leading-none">🎁</span> Вам подарок
                                </h2>
                                <p className="mt-2 text-sm leading-5 text-slate-600">Бесплатный фотомагнит 5×8 см к заказу.</p>
                                {freeMagnetForSubmit && <div className="mt-5 grid grid-cols-[72px_minmax(0,1fr)] items-end gap-4"><label className="relative block h-[108px] w-[68px] cursor-pointer overflow-hidden rounded-lg bg-slate-100 shadow-sm focus-within:outline-none focus-within:ring-2 focus-within:ring-[#274C77] focus-within:ring-offset-2"><img src={magnetPreviewUrl} alt="Фото для подарочного магнита" className="h-full w-full object-cover" /><span aria-hidden="true" className="absolute bottom-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-white/95 text-[#274C77] shadow-sm"><i className="bi bi-arrow-repeat text-sm" /></span><span className="sr-only">Заменить фото магнита</span><input className="sr-only" type="file" accept="image/jpeg,image/png,image/heic,image/webp,image/bmp,.heic" onChange={handleMagnetFile} /></label><button type="button" onClick={() => { setShowOrderPrompt(false); setOrderPromptResolved(true); continueOrderAction?.(); setContinueOrderAction(null); }} className="min-h-12 w-full rounded-xl bg-[#274C77] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A5D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#274C77] focus-visible:ring-offset-2">Продолжить</button></div>}
                                {!freeMagnetForSubmit && <label className="mt-4 flex min-h-12 cursor-pointer items-center justify-center rounded-xl bg-[#274C77] px-4 py-3 text-center text-sm font-semibold text-white transition-colors hover:bg-[#1E3A5D] focus-within:outline-none focus-within:ring-2 focus-within:ring-[#274C77]/40 focus-within:ring-offset-2">
                                    Выбрать фото для магнита
                                    <input className="sr-only" type="file" accept="image/jpeg,image/png,image/heic,image/webp,image/bmp,.heic" onChange={handleMagnetFile} />
                                </label>}
                                {!freeMagnetForSubmit && <button type="button" onClick={continueWithoutMagnet} className="mt-2 min-h-11 w-full rounded-xl px-4 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400">Продолжить без подарка</button>}
                            </>
                        ) : (
                            <>
                                <h2 id="order-prompt-title" className="mt-2 text-[17px] font-semibold leading-tight tracking-[-0.02em] text-[#1E293B]">Минимальный заказ — 10 р</h2>
                                <p className="mt-2 text-sm leading-5 text-slate-600">Сумма заказа сейчас {SumTeorIn()} р.</p>
                                <button type="button" onClick={() => { setMinimumAcknowledged(true); setShowOrderPrompt(false); continueOrderAction?.(); setContinueOrderAction(null); }} className="mt-4 min-h-12 w-full rounded-xl bg-[#274C77] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A5D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#274C77] focus-visible:ring-offset-2">Продолжить</button>
                                <button type="button" onClick={closeOrderPrompt} className="mt-2 min-h-11 w-full rounded-xl px-4 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400">Продолжить оформление</button>
                            </>
                        )}
                    </section>
                </div>
            )}

            <main className="flex-1 w-[94%] max-w-6xl mx-auto py-2 md:py-6">
                <div className="flex flex-col gap-6 md:gap-10 pt-4">

                    {/* ===== СЕКЦИЯ 1: ФОТО ===== */}
                    <SectionBlock number={1} title="Загрузка фотографий">

{/* Форматы как папки */}
<div className="flex items-end gap-1 overflow-x-auto mt-4 pb-1">
    {formats.map((el, index) => {
        const formatName = settings.find(s => s.title === el.format)?.name || el.format;
        const count = el.files.length * el.copies;
        const active = index === item;

        return (
            <button
                key={el.id}
                type="button"
                onClick={() => setItem(index)}
                className={`relative shrink-0 min-w-[130px] md:min-w-[170px]
                        h-[46px] md:h-[52px] px-2.5 md:px-3.5
                        flex items-center gap-1.5 md:gap-3 rounded-lg
                        border border-slate-300
                        transition-colors
                        ${active
                            ? 'bg-white text-slate-900'
                            : 'bg-white text-slate-600 hover:bg-slate-50'
                        }`}
            >
                <i className={`bi ${active ? 'bi-folder2-open' : 'bi-folder'}
                            text-[20px] md:text-[25px] shrink-0
                            ${active ? 'text-[#274C77]' : 'text-slate-400'}`} />

                <span className="text-[12px] md:text-[13px] font-semibold truncate min-w-0 flex-1">
                    {formatName}
                </span>

                {count > 0 && (
                    <span className={`shrink-0 min-w-[22px] md:min-w-7 h-[22px] md:h-7 px-1.5
                                    rounded-full flex items-center justify-center
                                    text-[10px] md:text-[11px] font-bold
                                    ${active
                                        ? 'bg-[#E7EFF8] text-[#274C77]'
                                        : 'bg-slate-100 text-slate-500'
                                    }`}>
                        {count}
                    </span>
                )}

                {active && (
                    <span className="absolute left-0 right-0 bottom-0 h-[3px]
                                    rounded-b-lg bg-[#274C77]" />
                )}
            </button>
        );
    })}

    {formats.length < 6 && (
        <button
            type="button"
            onClick={AddFormat}
            className="shrink-0 h-[46px] md:h-[52px] px-3 md:px-4 rounded-lg bg-white
                    flex items-center gap-2
                    text-[12px] md:text-[13px] font-semibold text-[#274C77]
                    hover:text-slate-900
                    transition-colors whitespace-nowrap"
        >
            <i className="bi bi-plus-circle text-[16px] md:text-[18px]" />
            <span className="hidden sm:inline">Другой формат</span>
            <span className="sm:hidden">Другой</span>
        </button>
    )}
</div>

                        <div className="h-px bg-[#274C77] mt-2 mb-4" />

                        <FileForm
                            item={item}
                            setFormats={setFormats}
                            formats={formats}
                            setFilesPrev={setFilesPrev}
                            filesPrev={filesPrev[item]}
                            notLoad={notLoad}
                            setNotLoad={setNotLoad}
                            onDeleteFormat={DeleteFormat}
                        />

                        {/* Итого */}
                        
                            <div className="mt-4 pt-3 border-t border-[#274C77]
                                            flex items-center justify-between gap-3 flex-wrap">
                                <span className="text-[11px] md:text-[12px] uppercase tracking-wider
                                                font-semibold text-slate-400">
                                    Сумма заказа
                                </span>
                                <div className="text-right ml-auto">
                                    <span className="text-[20px] md:text-[26px] font-bold
                                                    text-slate-900 tabular-nums leading-none">
                                        {totalPrice} <span className="text-[14px] md:text-[15px] text-slate-400">р</span>
                                    </span>
                                    {ShowDiscount() && (
                                        <div className="text-[11px] text-[#274C77] mt-1 font-medium">
                                            {ShowDiscount()}
                                        </div>
                                    )}
                                    {Number(SumTeorIn()) < 10 && (
                                        <div className="text-[11px] text-slate-400 mt-1">
                                            Минимальный заказ 10 р
                                        </div>
                                    )}
                                </div>
                            </div>

                        {freeMagnetForSubmit && (
                            <div className="mt-4 grid grid-cols-[32px_minmax(0,1fr)_48px_auto] items-center gap-x-3 rounded-lg bg-slate-50 px-3 py-3 md:grid-cols-[40px_minmax(0,1fr)_56px_76px] md:gap-x-4 md:px-4">
                                <span role="img" aria-label="Подарок" className="flex h-8 w-8 items-center justify-center text-[25px] leading-none md:h-10 md:w-10">
                                    🎁
                                </span>
                                <div className="grid h-12 min-w-0 grid-rows-2 items-center md:h-14">
                                    <div className="text-sm font-semibold leading-none text-slate-800">Магнит</div>
                                    <div className="text-xs leading-none text-slate-500">5×8</div>
                                </div>
                                {magnetPreviewUrl && <img src={magnetPreviewUrl} alt="Фото для подарочного магнита" className="h-12 w-12 rounded-md object-cover md:h-14 md:w-14" />}
                                <div className="flex flex-col items-end justify-center gap-1 text-right">
                                    <label className="cursor-pointer rounded px-1 py-0.5 text-xs font-medium text-[#274C77] hover:bg-slate-100 focus-within:ring-2 focus-within:ring-[#274C77]/30">
                                        Заменить
                                        <input className="sr-only" type="file" accept="image/jpeg,image/png,image/heic,image/webp,image/bmp,.heic" onChange={handleMagnetFile} />
                                    </label>
                                    <button type="button" onClick={removeFreeMagnet} className="rounded px-1 py-0.5 text-xs text-slate-500 hover:bg-slate-100 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400">Убрать</button>
                                </div>
                            </div>
                        )}
                        
                    </SectionBlock>

                    {/* ===== СЕКЦИЯ 2: ДАННЫЕ ===== */}
                    <SectionBlock number={2} title="Данные для отправки" sectionRef={checkoutRef}>
                        <ContactForm
                            FIO={FIO} setFIO={setFIO}
                            phone={phone} setPhone={setPhone}
                            typePost={typePost} setTypePost={setTypePost}
                            city={city} setCity={setCity}
                            adress={adress} setAdress={setAdress}
                            postCode={postCode} setPostCode={setPostCode}
                            adressUser={adressUser}
                            oblast={oblast} setOblast={setOblast}
                            other={other} setOther={setOther}
                            isValid={isValid}
                            formats={formats}
                            SumTeorIn={SumTeorIn}
                            isHolst={isHolst}
                            calcDelivery={calcDelivery}
                        />
                    </SectionBlock>

                    {/* ===== ОТПРАВКА ===== */}
                    <div className="flex flex-col md:flex-row md:items-center md:justify-end gap-3">
                        <SendGroup
                            phone={phone}
                            upload={handleSubmit}
                            beforeSubmit={handleBeforeSubmit}
                            isAuth={isAuth}
                            setIsValid={setIsValid}
                            setPhoneError={setPhoneError}
                        />
                    </div>
                </div>
            </main>

        </div>
    )
}

export default Web
