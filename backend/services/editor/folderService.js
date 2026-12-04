const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');
const { Op } = require('sequelize');

const {
    File,
    SettingEditor,
    Order,
    Photo
} = require('../../models/models');

const { prepareImage } = require('./imageService');
const { analyzeImage } = require('./analyzeService');
const { renderImage } = require('./renderService');

const {
    getLayout,
    renderPrintSheet
} = require('./printService');

const IMAGE_EXTENSIONS = new Set([
    'jpg', 'jpeg', 'png', 'webp',
    'heic', 'heif', 'tif', 'tiff',
    'avif', 'gif'
]);

const isImage = file =>
    file.type !== 'dir' &&
    IMAGE_EXTENSIONS.has(
        path.extname(file.name)
            .slice(1)
            .toLowerCase()
    );

const createError = (message, status = 400) => {
    const error = new Error(message);
    error.status = status;
    return error;
};

// Получение папки

const getFolder = async folderId => {
    const folder = await File.findByPk(folderId);

    if (!folder || folder.type !== 'dir') {
        throw createError('Папка не найдена', 404);
    }

    const files = await File.findAll({
        where: {
            parent: folder.id
        },
        order: [
            ['name', 'ASC'],
            ['id', 'ASC']
        ]
    });

    return {
        id: folder.id,
        name: folder.name,
        format: '2:3',
        orientation: 'auto',

        photos: files
            .filter(isImage)
            .map(file => ({
                id: file.id,
                name: file.name,
                size: file.size
            }))
    };
};

// Получение пути к оригиналу

const getPhotoPath = async fileId => {
    const file = await File.findByPk(fileId);

    if (!file || !isImage(file)) {
        throw createError(
            'Фотография не найдена',
            404
        );
    }

    const root = await fs.realpath(
        process.env.FILEPATH
    );

    const fullPath = path.join(
        root,
        file.path || '',
        file.name
    );

    let realPath;

    try {
        realPath = await fs.realpath(fullPath);
    } catch {
        throw createError(
            'Фотография отсутствует на диске',
            404
        );
    }

    const relative = path.relative(root, realPath);

    if (
        relative === '..' ||
        relative.startsWith('..' + path.sep) ||
        path.isAbsolute(relative)
    ) {
        throw createError('Недопустимый путь', 403);
    }

    const stat = await fs.stat(realPath);

    if (!stat.isFile()) {
        throw createError(
            'Фотография не найдена',
            404
        );
    }

    return {
        file,
        fullPath: realPath
    };
};

// Предпросмотр

const getPreview = async (fileId, large = false) => {
    const { fullPath } = await getPhotoPath(fileId);

    const buffer = await prepareImage(fullPath);
    const size = large ? 1600 : 200;

    return sharp(buffer)
        .rotate()
        .toColourspace('srgb')
        .flatten({ background: '#ffffff' })
        .resize({
            width: size,
            height: size,
            fit: 'inside',
            withoutEnlargement: true
        })
        .jpeg({
            quality: large ? 88 : 75
        })
        .toBuffer();
};

// Анализ серверной фотографии

const analyzeStoredPhoto = async fileId => {
    const { fullPath } = await getPhotoPath(fileId);

    return analyzeImage(fullPath);
};

// Кадрирование серверной фотографии

const renderStoredPhoto = async (fileId, crop) => {
    const { fullPath } = await getPhotoPath(fileId);

    return renderImage(fullPath, crop);
};

// Получение папок заказа

const getOrderFolders = async orderId => {
    const order = await File.findByPk(orderId);

    if (!order || order.type !== 'dir') {
        throw createError(
            'Папка заказа не найдена',
            404
        );
    }

    const folders = await File.findAll({
        where: {
            parent: orderId,
            type: 'dir'
        },
        order: [['name', 'ASC']]
    });

    const result = [];

for (const folder of folders) {
    const data = await getFolder(folder.id);

    const file = await File.findOne({
        where: {
            parent: folder.id,
            type: { [Op.ne]: 'dir' },
            photoId: { [Op.ne]: null }
        },
        attributes: ['photoId']
    });

    const product = file?.photoId
        ? await Photo.findByPk(file.photoId)
        : null;

result.push({
    id: folder.id,
    name: folder.name,
    type: product?.type || null,
    format: product?.format || null,
    photos: data.photos,
    count: data.photos.length
});
}

    const linkedOrder = await Order.findOne({
    where: { main_dir_id: order.id },
    attributes: ['other']
});

    return {
        id: order.id,
        name: order.name,
        folders: result,
        other: linkedOrder?.other || '',
        count: result.reduce(
            (sum, folder) => sum + folder.count,
            0
        )
    };
};

// Получение оригинала

const getOriginalPhoto = async fileId => {
    return getPhotoPath(fileId);
};

// Получение печатного формата

const getPrintFormat = async formatId => {
    if (
        typeof formatId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(formatId)
    ) {
        throw createError(
            'Не выбран печатный формат'
        );
    }

    const format = await SettingEditor.findByPk(
        formatId
    );

    if (!format) {
        throw createError(
            'Печатный формат не найден',
            404
        );
    }

    if (!format.isShow) {
        throw createError(
            'Печатный формат недоступен'
        );
    }

    return format.get({
        plain: true
    });
};

// Параметры печатного листа

const getPrintLayout = async formatId => {
    const format = await getPrintFormat(formatId);

    return getLayout(format);
};

// Проверка координат кадра

const validateCrop = crop => {
    if (
        !crop ||
        ![
            crop.x,
            crop.y,
            crop.width,
            crop.height
        ].every(Number.isFinite) ||
        crop.width < 1 ||
        crop.height < 1 ||
        crop.width * crop.height > 100_000_000
    ) {
        throw createError(
            'Некорректные координаты кадра'
        );
    }

    if (
        crop.rotation !== undefined &&
        ![0, 90, 180, 270].includes(crop.rotation)
    ) {
        throw createError(
            'Некорректный угол поворота'
        );
    }
};

// Проверка формата выходного файла

const validateOutputFormat = outputFormat => {
    if (!['jpeg', 'png'].includes(outputFormat)) {
        throw createError(
            'Некорректный формат выходного файла'
        );
    }
};

// Печатный лист из серверных фотографий

const renderStoredPrintSheet = async ({
    folderId,
    formatId,
    photos,
    outputFormat = 'jpeg'
}) => {
    validateOutputFormat(outputFormat);

    if (
        typeof folderId !== 'string' ||
        !folderId
    ) {
        throw createError('Не указана папка');
    }

    if (
        !Array.isArray(photos) ||
        !photos.length ||
        photos.length > 100
    ) {
        throw createError(
            'Некорректное количество фотографий'
        );
    }

    const folder = await File.findByPk(folderId);

    if (!folder || folder.type !== 'dir') {
        throw createError(
            'Папка не найдена',
            404
        );
    }

    const format = await getPrintFormat(formatId);
    const layout = getLayout(format);

    if (photos.length > layout.perPage) {
        throw createError(
            `На листе помещается не более ${layout.perPage} фото`
        );
    }

    const preparedPhotos = [];
    const usedIds = new Set();

    for (const photo of photos) {
        if (
            !photo ||
            typeof photo.id !== 'string' ||
            !photo.id
        ) {
            throw createError(
                'Не указана фотография'
            );
        }

        if (usedIds.has(photo.id)) {
            throw createError(
                'Фотография указана несколько раз'
            );
        }

        usedIds.add(photo.id);

        validateCrop(photo.crop);

        const {
            file,
            fullPath
        } = await getPhotoPath(photo.id);

        if (file.parent !== folder.id) {
            throw createError(
                'Фотография не принадлежит выбранной папке',
                403
            );
        }

        preparedPhotos.push({
            input: fullPath,
            crop: photo.crop
        });
    }

    return renderPrintSheet(
        preparedPhotos,
        format,
        outputFormat
    );
};

// Печатный лист из локальных фотографий

const renderLocalPrintPhoto = async (
    photos,
    formatId,
    outputFormat = 'jpeg'
) => {
    validateOutputFormat(outputFormat);

    if (
        !Array.isArray(photos) ||
        !photos.length ||
        photos.length > 100
    ) {
        throw createError(
            'Некорректное количество фотографий'
        );
    }

    const format = await getPrintFormat(formatId);
    const layout = getLayout(format);

    if (photos.length > layout.perPage) {
        throw createError(
            `На листе помещается не более ${layout.perPage} фото`
        );
    }

    for (const photo of photos) {
        if (!photo?.input) {
            throw createError(
                'Не указана фотография'
            );
        }

        validateCrop(photo.crop);
    }

    return renderPrintSheet(
        photos,
        format,
        outputFormat
    );
};

module.exports = {
    getFolder,
    getPreview,
    analyzeStoredPhoto,
    renderStoredPhoto,
    getOrderFolders,
    getOriginalPhoto,
    getPrintFormat,
    getPrintLayout,
    renderStoredPrintSheet,
    renderLocalPrintPhoto
};