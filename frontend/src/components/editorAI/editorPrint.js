import {
    getPrintLayout,
    renderPrintSheet,
    renderLocalPrintSheet
} from '../../http/editorApi';

import {
    getActiveCrop
} from './editorUtils';

// Подготовка параметров фотографии

const preparePhoto = photo => {

    const crop = getActiveCrop(photo);

    if (photo.status !== 'ready' || !crop) {
        throw new Error(
            'Фотография не подготовлена к печати'
        );
    }

    const rotation = Number(photo.rotation || 0);

    if (![0, 90, 180, 270].includes(rotation)) {
        throw new Error(
            'Некорректный угол поворота'
        );
    }

    return {
        ...crop,
        rotation
    };
};

// Проверка формата

const validateFormat = format => {

    if (
        !format?.id ||
        format.id === 'default'
    ) {
        throw new Error(
            'Выберите доступный формат печати'
        );
    }
};

// Формирование печатного листа

const printBatch = async ({
    photos,
    format,
    folderId,
    outputFormat = 'jpeg'
}) => {

    validateFormat(format);

    if (!photos.length) {
        throw new Error('Нет фотографий для печати');
    }

    if (folderId) {

        return await renderPrintSheet({

            folderId,

            formatId: format.id,

            outputFormat,

            photos: photos.map(photo => ({
                id: photo.id,
                crop: preparePhoto(photo)
            }))

        });
    }

    return await renderLocalPrintSheet({

        formatId: format.id,

        outputFormat,

        photos: photos.map(photo => ({
            file: photo.file,
            crop: preparePhoto(photo)
        }))

    });
};

// Печать одной фотографии

export const printSinglePhoto = async ({
    photo,
    format,
    folderId,
    outputFormat = 'jpeg'
}) => {

    return await printBatch({

        photos: [photo],
        format,
        folderId,
        outputFormat

    });
};

// Уникальное название файла

const getUniqueName = (
    name,
    extension,
    usedNames
) => {

    const baseName = name
        .replace(/\.[^.]+$/, '')
        .replace(/[\\/:*?"<>|]/g, '_');

    let filename = `${baseName}.${extension}`;

    let index = 2;

    while (
        usedNames.has(filename.toLowerCase())
    ) {

        filename =
            `${baseName}_${index}.${extension}`;

        index++;
    }

    usedNames.add(filename.toLowerCase());

    return filename;
};

// Экспорт всех фотографий

export const exportPrintPhotos = async ({
    photos,
    format,
    folderId,
    outputFormat = 'jpeg',
    onPhoto,
    onProgress
}) => {

    validateFormat(format);

    if (!Array.isArray(photos) || !photos.length) {
        throw new Error('Нет фотографий для печати');
    }

    if (!['jpeg', 'png'].includes(outputFormat)) {
        throw new Error('Некорректный формат файла');
    }

    photos.forEach(preparePhoto);

    const layout = await getPrintLayout(
        format.id
    );

    const perPage = Number(layout.perPage);

    if (
        !Number.isInteger(perPage) ||
        perPage < 1 ||
        perPage > 100
    ) {
        throw new Error(
            'Некорректные параметры печатного листа'
        );
    }

    const extension = outputFormat === 'png'
        ? 'png'
        : 'jpg';

    const usedNames = new Set();

    let completed = 0;

    onProgress?.(0, photos.length);

    for (
        let index = 0;
        index < photos.length;
        index += perPage
    ) {

        const batch = photos.slice(
            index,
            index + perPage
        );

        const blob = await printBatch({

            photos: batch,
            format,
            folderId,
            outputFormat

        });

        const sourceName =
            batch[0].file?.name ||
            batch[0].name ||
            `photo_${index + 1}`;

        const name = getUniqueName(
            sourceName,
            extension,
            usedNames
        );

        await onPhoto(
            name,
            blob,
            batch.length
        );

        completed += batch.length;

        onProgress?.(
            completed,
            photos.length
        );
    }
};