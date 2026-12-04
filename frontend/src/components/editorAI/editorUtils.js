import { $host } from '../../http';
import { analyzePhoto } from '../../http/editorApi';

// Формат по умолчанию

export const DEFAULT_FORMAT = {
    id: 'default',
    name: '10x15',
    label: '10x15',
    width: 10,
    height: 15.2,
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    widthList: 10,
    heightList: 15.2,
    isShow: true
};

export const findEditorFormat = (formats, name) => {
    const normalize = value =>
        String(value || '')
            .replace(/\s/g, '')
            .replace(/[х×]/gi, 'x')
            .toLowerCase();

    if (!name) return null;

    return formats.find(item =>
        normalize(item.name) === normalize(name)
    ) || null;
};

// Загрузка форматов из базы

export const loadEditorFormats = async () => {
    const { data } = await $host.get(
        'api/settings/getSettingEditor'
    );

    const formats = data
        .filter(item => item.isShow)
        .map(item => ({
            ...item,
            label: item.name,
            width: Number(item.width),
            height: Number(item.height),
            top: Number(item.top || 0),
            bottom: Number(item.bottom || 0),
            left: Number(item.left || 0),
            right: Number(item.right || 0),
            widthList: Number(item.widthList),
            heightList: Number(item.heightList)
        }))
        .filter(item =>
            Number.isFinite(item.width) &&
            Number.isFinite(item.height) &&
            item.width > 0 &&
            item.height > 0
        );

    if (!formats.length) {
        throw new Error('Нет доступных форматов');
    }

    const defaultFormat = formats.find(item =>
        item.name
            .replace(/\s/g, '')
            .replace(/[х×]/gi, 'x')
            .toLowerCase() === '10x15'
    );

    return {
        formats,
        defaultFormat: defaultFormat || formats[0]
    };
};

// Ограничение значения

export const clamp = (value, min, max) =>
    Math.max(min, Math.min(max, value));

// Площадь пересечения

export const getIntersection = (a, b) => {
    const x1 = Math.max(a.x, b.x);
    const y1 = Math.max(a.y, b.y);

    const x2 = Math.min(
        a.x + a.width,
        b.x + b.width
    );

    const y2 = Math.min(
        a.y + a.height,
        b.y + b.height
    );

    return Math.max(0, x2 - x1) *
        Math.max(0, y2 - y1);
};

// Доля объекта внутри кадра

export const getCoverage = (crop, box) =>
    getIntersection(crop, box) /
    (box.width * box.height);

// Определение ориентации

export const getOrientation = (
    result,
    orientation = 'auto'
) => {
    if (orientation !== 'auto') {
        return orientation;
    }

    return result.width > result.height
        ? 'landscape'
        : 'portrait';
};

// Пропорции кадрирования

export const getTargetSize = (
    result,
    format = DEFAULT_FORMAT,
    orientation = 'auto'
) => {
    const width = Math.min(
        format.width,
        format.height
    );

    const height = Math.max(
        format.width,
        format.height
    );

    const landscape =
        getOrientation(result, orientation) ===
        'landscape';

    return {
        targetWidth: Math.round(
            (landscape ? height : width) * 100
        ),
        targetHeight: Math.round(
            (landscape ? width : height) * 100
        )
    };
};

// Активный кадр фотографии

export const getActiveCrop = photo =>
    photo?.cropMode === 'manual' &&
    photo.manualCrop
        ? photo.manualCrop
        : photo?.cropResult?.smartCrop || null;

// Объект фотографии

export const createPhoto = ({
    id,
    file,
    preview = null,
    source = 'local'
}) => ({
    id,
    file,
    source,
    preview,
    result: null,
    cropResult: null,

    orientation: 'auto',

    allowWhiteBorders: true,
    preservePersons: false,

    manualCrop: null,
    cropMode: 'auto',

    status: 'pending',
    error: '',
    revision: 0
});

// Скачивание файла

export const saveBlob = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = name;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => {
        URL.revokeObjectURL(url);
    }, 1000);
};

// Безопасное название формата

export const getFormatName = format =>
    String(format?.name || '10x15')
        .replace(/[х×:]/gi, 'x')
        .replace(/[<>"/\\|?*]/g, '_')
        .trim();

// Имя готовой фотографии

export const getFileName = (photo, format) => {
    const name = photo.file.name.replace(
        /\.[^.]+$/,
        ''
    );

    if (photo.source === 'server') {
        return `${name}.jpg`;
    }

    return `${name}_${getFormatName(format)}.jpg`;
};

// Уникальное имя файла в архиве

export const getUniqueFileName = (
    name,
    usedNames
) => {
    const extension =
        name.match(/\.[^.]+$/)?.[0] || '';

    const base = extension
        ? name.slice(0, -extension.length)
        : name;

    let result = name;
    let index = 2;

    while (usedNames.has(result.toLowerCase())) {
        result = `${base}_${index}${extension}`;
        index++;
    }

    usedNames.add(result.toLowerCase());

    return result;
};

// Подготовка локальной фотографии для AI

const prepareAnalysisPhoto = async file => {
    const MAX_SIZE = 640;
    const JPEG_QUALITY = 0.75;

    const url = URL.createObjectURL(file);

    try {
        const image = new Image();

        image.src = url;

        await image.decode();

        const originalWidth = image.naturalWidth;
        const originalHeight = image.naturalHeight;

        const scale = Math.min(
            1,
            MAX_SIZE / Math.max(
                originalWidth,
                originalHeight
            )
        );

        const width = Math.max(
            1,
            Math.round(originalWidth * scale)
        );

        const height = Math.max(
            1,
            Math.round(originalHeight * scale)
        );

        const canvas = document.createElement('canvas');

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');

        if (!ctx) {
            throw new Error('Canvas недоступен');
        }

        ctx.fillStyle = '#ffffff';

        ctx.fillRect(
            0,
            0,
            width,
            height
        );

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        ctx.drawImage(
            image,
            0,
            0,
            width,
            height
        );

        const blob = await new Promise(
            (resolve, reject) => {
                canvas.toBlob(
                    blob => {
                        if (blob) {
                            resolve(blob);
                        } else {
                            reject(
                                new Error(
                                    'Ошибка создания JPEG'
                                )
                            );
                        }
                    },
                    'image/jpeg',
                    JPEG_QUALITY
                );
            }
        );

        canvas.width = 0;
        canvas.height = 0;

        return {
            file: new File(
                [blob],
                'analysis.jpg',
                { type: 'image/jpeg' }
            ),
            originalWidth,
            originalHeight
        };

    } finally {
        URL.revokeObjectURL(url);
    }
};

// Оптимизированный анализ фотографии

export const analyzeOptimizedPhoto = async file => {
    const startTime = performance.now();

    let prepared;

    try {
        prepared = await prepareAnalysisPhoto(file);

    } catch (error) {
        console.warn(
            'Не удалось уменьшить фотографию:',
            file.name,
            error
        );

        return analyzePhoto(file);
    }

    const result = await analyzePhoto(prepared.file);

    const scaleX =
        prepared.originalWidth / result.width;

    const scaleY =
        prepared.originalHeight / result.height;

    const scaleBox = box => ({
        ...box,
        x: box.x * scaleX,
        y: box.y * scaleY,
        width: box.width * scaleX,
        height: box.height * scaleY
    });

    console.log('Анализ фотографии:', {
        name: file.name,

        originalKB:
            Math.round(file.size / 1024),

        analysisKB:
            Math.round(prepared.file.size / 1024),

        reduction:
            `${(
                file.size / prepared.file.size
            ).toFixed(1)}x`,

        originalSize:
            `${prepared.originalWidth}x${prepared.originalHeight}`,

        analysisSize:
            `${result.width}x${result.height}`,

        heads: (result.heads || []).length,

        persons: result.persons.length,

        time:
            `${Math.round(
                performance.now() - startTime
            )} ms`
    });

    return {
        ...result,

        width: prepared.originalWidth,
        height: prepared.originalHeight,

        heads: (result.heads || []).map(scaleBox),
        persons: result.persons.map(scaleBox)
    };
};

// Получение сообщения об ошибке

export const getRenderError = async error => {
    let message =
        'Не удалось сформировать фотографию';

    if (error.response?.data instanceof Blob) {
        try {
            const data = JSON.parse(
                await error.response.data.text()
            );

            message = data.message || message;

        } catch {
            // Используем стандартное сообщение
        }

    } else {
        message =
            error.response?.data?.message ||
            error.message ||
            message;
    }

    return message;
};