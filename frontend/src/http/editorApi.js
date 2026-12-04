import { $host } from './index';

// Анализ локальной фотографии

export const analyzePhoto = async file => {
    const formData = new FormData();

    formData.append('photo', file);

    const { data } = await $host.post(
        'api/editor/analyze',
        formData
    );

    return data;
};

// Расчёт кадрирования

export const calculateSmartCrop = async params => {
    const { data } = await $host.post(
        'api/editor/smartCrop',
        params
    );

    return data;
};

// Кадрирование локальной фотографии

export const renderPhoto = async (file, crop) => {
    const formData = new FormData();

    formData.append('photo', file);
    formData.append('crop', JSON.stringify(crop));

    const { data } = await $host.post(
        'api/editor/render',
        formData,
        {
            responseType: 'blob'
        }
    );

    return data;
};

// Получение папки

export const getEditorFolder = async folderId => {
    const { data } = await $host.get(
        'api/editor/folder',
        {
            params: { folderId }
        }
    );

    return data;
};

// Предпросмотр

export const getEditorPreview = async (
    id,
    size = 'small'
) => {
    const { data } = await $host.get(
        'api/editor/preview',
        {
            params: { id, size },
            responseType: 'blob'
        }
    );

    return URL.createObjectURL(data);
};

// Анализ серверной фотографии

export const analyzeStoredPhoto = async id => {
    const { data } = await $host.post(
        'api/editor/analyzeFile',
        { id }
    );

    return data;
};

// Кадрирование серверной фотографии

export const renderStoredPhoto = async (id, crop) => {
    const { data } = await $host.post(
        'api/editor/renderFile',
        { id, crop },
        {
            responseType: 'blob'
        }
    );

    return data;
};

// Получение заказа

export const getEditorOrder = async orderId => {
    const { data } = await $host.get(
        'api/editor/order',
        {
            params: { orderId }
        }
    );

    return data;
};

// Получение оригинала

export const getEditorOriginal = async id => {
    const { data } = await $host.get(
        'api/editor/original',
        {
            params: { id },
            responseType: 'blob'
        }
    );

    return data;
};

// Параметры печатного листа

export const getPrintLayout = async formatId => {
    const { data } = await $host.get(
        'api/editor/printLayout',
        {
            params: { formatId }
        }
    );

    return data;
};

// Печатный лист из серверных фотографий

export const renderPrintSheet = async ({
    folderId,
    formatId,
    photos,
    outputFormat = 'jpeg'
}) => {
    const { data } = await $host.post(
        'api/editor/printSheet',
        {
            folderId,
            formatId,
            photos,
            outputFormat
        },
        {
            responseType: 'blob'
        }
    );

    return data;
};

// Печатный лист из локальных фотографий

export const renderLocalPrintSheet = async ({
    photos,
    formatId,
    outputFormat = 'jpeg'
}) => {
    const formData = new FormData();
    const crops = [];

    for (const photo of photos) {
        formData.append('photo', photo.file);
        crops.push(photo.crop);
    }

    formData.append(
        'crops',
        JSON.stringify(crops)
    );

    formData.append('formatId', formatId);
    formData.append('outputFormat', outputFormat);

    const { data } = await $host.post(
        'api/editor/printPhoto',
        formData,
        {
            responseType: 'blob'
        }
    );

    return data;
};

// Подготовка одной локальной фотографии

export const renderPrintPhoto = async (
    file,
    crop,
    formatId,
    outputFormat = 'jpeg'
) => {
    return renderLocalPrintSheet({
        photos: [
            {
                file,
                crop
            }
        ],
        formatId,
        outputFormat
    });
};