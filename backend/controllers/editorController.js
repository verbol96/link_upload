const { analyzeImage } = require('../services/editor/analyzeService');
const { getSmartCrop } = require('../services/editor/cropService');
const { renderImage } = require('../services/editor/renderService');

const {
    getFolder,
    getPreview,
    analyzeStoredPhoto,
    renderStoredPhoto,
    getOrderFolders,
    getOriginalPhoto,
    getPrintLayout,
    renderStoredPrintSheet,
    renderLocalPrintPhoto
} = require('../services/editor/folderService');

// Проверка формата выходного файла

const validOutputFormat = format =>
    ['jpeg', 'png'].includes(format);

// Отправка готового изображения

const sendImage = (
    res,
    buffer,
    start,
    name = 'photo',
    outputFormat = 'jpeg'
) => {

    const isPng = outputFormat === 'png';

    const extension = isPng ? 'png' : 'jpg';

    const filename =
        `${name.replace(/\.[^.]+$/, '')}.${extension}`;

    res.set({
        'Content-Type': isPng
            ? 'image/png'
            : 'image/jpeg',

        'Content-Length': buffer.length,

        'Content-Disposition':
            `attachment; filename="${filename}"`,

        'X-Processing-Time': String(
            Math.round(performance.now() - start)
        ),

        'Cache-Control': 'no-store'
    });

    return res.send(buffer);
};

// Обработка ошибок

const sendError = (
    res,
    error,
    message
) => {

    const status =
        error.status ||
        (error instanceof RangeError ? 400 : 500);

    return res.status(status).json({
        message: status === 500
            ? message
            : error.message
    });
};

// Проверка кадра и угла поворота

const validCrop = crop =>
    crop &&
    [
        crop.x,
        crop.y,
        crop.width,
        crop.height
    ].every(Number.isFinite) &&
    crop.width >= 1 &&
    crop.height >= 1 &&
    crop.width * crop.height <= 100_000_000 &&
    (
        crop.rotation === undefined ||
        [0, 90, 180, 270].includes(crop.rotation)
    );

class EditorController {

    // Анализ фотографии

    async analyze(req, res) {

        try {

            const file = req.files?.photo;

            if (!file || Array.isArray(file)) {
                return res.status(400).json({
                    message:
                        'Необходимо загрузить одну фотографию'
                });
            }

            const result = await analyzeImage(
                file.tempFilePath || file.data
            );

            return res.json(result);

        } catch (error) {

            console.error('Editor analyze:', error);

            return res.status(500).json({
                message: 'Ошибка анализа фотографии'
            });
        }
    }

    // Расчёт умного кадрирования

    async smartCrop(req, res) {

        try {

            const {
                width,
                height,
                heads = [],
                persons = [],
                targetWidth,
                targetHeight,
                allowWhiteBorders = true,
                preservePersons = false
            } = req.body;

            if (
                ![
                    width,
                    height,
                    targetWidth,
                    targetHeight
                ].every(value =>
                    Number.isFinite(value) &&
                    value > 0
                )
            ) {
                return res.status(400).json({
                    message: 'Некорректные размеры'
                });
            }

            if (
                typeof allowWhiteBorders !== 'boolean'
            ) {
                return res.status(400).json({
                    message:
                        'Некорректная настройка белых полей'
                });
            }

            if (
                !Array.isArray(heads) ||
                !Array.isArray(persons)
            ) {
                return res.status(400).json({
                    message:
                        'Некорректные данные анализа'
                });
            }

            const validBox = box =>
                box &&
                [
                    box.x,
                    box.y,
                    box.width,
                    box.height
                ].every(Number.isFinite) &&
                box.x >= 0 &&
                box.y >= 0 &&
                box.width > 0 &&
                box.height > 0 &&
                box.x + box.width <= width + 1 &&
                box.y + box.height <= height + 1;

            if (
                heads.length > 500 ||
                persons.length > 500 ||
                !heads.every(validBox) ||
                !persons.every(validBox)
            ) {
                return res.status(400).json({
                    message:
                        'Некорректные координаты объектов'
                });
            }

            const start = performance.now();

            const result = getSmartCrop({
                width,
                height,
                heads,
                persons,
                targetWidth,
                targetHeight,
                allowWhiteBorders,

                preservePersons:
                    allowWhiteBorders &&
                    preservePersons === true
            });

            return res.json({
                ...result,

                processingTime: Math.round(
                    performance.now() - start
                )
            });

        } catch (error) {

            console.error('Editor smartCrop:', error);

            return res.status(500).json({
                message:
                    'Ошибка расчёта кадрирования'
            });
        }
    }

    // Кадрирование локальной фотографии

    async render(req, res) {

        try {

            const file = req.files?.photo;

            if (!file || Array.isArray(file)) {
                return res.status(400).json({
                    message:
                        'Необходимо загрузить одну фотографию'
                });
            }

            let crop;

            try {
                crop = JSON.parse(req.body.crop);
            } catch {
                return res.status(400).json({
                    message:
                        'Некорректные данные кадрирования'
                });
            }

            if (!validCrop(crop)) {
                return res.status(400).json({
                    message:
                        'Некорректные координаты кадра'
                });
            }

            const start = performance.now();

            const buffer = await renderImage(
                file.tempFilePath || file.data,
                crop
            );

            return sendImage(
                res,
                buffer,
                start
            );

        } catch (error) {

            console.error('Editor render:', error);

            return sendError(
                res,
                error,
                'Ошибка формирования фотографии'
            );
        }
    }

    // Получение папки

    async folder(req, res) {

        try {

            const result = await getFolder(
                req.query.folderId
            );

            return res.json(result);

        } catch (error) {

            console.error('Editor folder:', error);

            return sendError(
                res,
                error,
                'Ошибка получения папки'
            );
        }
    }

    // Предпросмотр фотографии

    async preview(req, res) {

        try {

            const buffer = await getPreview(
                req.query.id,
                req.query.size === 'large'
            );

            res.set({
                'Content-Type': 'image/jpeg',
                'Content-Length': buffer.length,
                'Cache-Control':
                    'private, max-age=3600'
            });

            return res.send(buffer);

        } catch (error) {

            console.error('Editor preview:', error);

            return sendError(
                res,
                error,
                'Ошибка создания предпросмотра'
            );
        }
    }

    // Анализ серверного оригинала

    async analyzeFile(req, res) {

        try {

            const { id } = req.body;

            const result = await analyzeStoredPhoto(id);

            return res.json(result);

        } catch (error) {

            console.error(
                'Editor analyzeFile:',
                error
            );

            return sendError(
                res,
                error,
                'Ошибка анализа фотографии'
            );
        }
    }

    // Кадрирование серверного оригинала

    async renderFile(req, res) {

        try {

            const { id, crop } = req.body;

            if (!validCrop(crop)) {
                return res.status(400).json({
                    message:
                        'Некорректные координаты кадра'
                });
            }

            const start = performance.now();

            const buffer = await renderStoredPhoto(
                id,
                crop
            );

            return sendImage(
                res,
                buffer,
                start
            );

        } catch (error) {

            console.error(
                'Editor renderFile:',
                error
            );

            return sendError(
                res,
                error,
                'Ошибка формирования фотографии'
            );
        }
    }

    // Получение заказа

    async order(req, res) {

        try {

            const { orderId } = req.query;

            if (!orderId) {
                return res.status(400).json({
                    message: 'Не указан заказ'
                });
            }

            const result = await getOrderFolders(
                orderId
            );

            return res.json(result);

        } catch (error) {

            console.error('Editor order:', error);

            return sendError(
                res,
                error,
                'Ошибка получения заказа'
            );
        }
    }

    // Скачивание оригинала

    async original(req, res) {

        try {

            const { id } = req.query;

            if (!id) {
                return res.status(400).json({
                    message: 'Не указана фотография'
                });
            }

            const {
                file,
                fullPath
            } = await getOriginalPhoto(id);

            res.setHeader(
                'Cache-Control',
                'no-store'
            );

            return res.download(
                fullPath,
                file.name
            );

        } catch (error) {

            console.error('Editor original:', error);

            return sendError(
                res,
                error,
                'Ошибка скачивания оригинала'
            );
        }
    }

    // Получение параметров печатного листа

    async printLayout(req, res) {

        try {

            const { formatId } = req.query;

            const layout = await getPrintLayout(
                formatId
            );

            return res.json(layout);

        } catch (error) {

            console.error(
                'Editor printLayout:',
                error
            );

            return sendError(
                res,
                error,
                'Ошибка расчёта печатного листа'
            );
        }
    }

    // Формирование печатного листа
    // из фотографий в облаке

    async printSheet(req, res) {

        try {

            const {
                folderId,
                formatId,
                photos,
                outputFormat = 'jpeg'
            } = req.body;

            if (!validOutputFormat(outputFormat)) {

                return res.status(400).json({
                    message:
                        'Некорректный формат файла'
                });
            }

            if (
                !Array.isArray(photos) ||
                !photos.length ||
                photos.length > 100 ||
                !photos.every(photo =>
                    photo &&
                    photo.id &&
                    validCrop(photo.crop)
                )
            ) {

                return res.status(400).json({
                    message:
                        'Некорректные параметры фотографий'
                });
            }

            const start = performance.now();

            const buffer = await renderStoredPrintSheet({
                folderId,
                formatId,
                photos,
                outputFormat
            });

            return sendImage(
                res,
                buffer,
                start,
                'sheet',
                outputFormat
            );

        } catch (error) {

            console.error(
                'Editor printSheet:',
                error
            );

            return sendError(
                res,
                error,
                'Ошибка формирования печатного листа'
            );
        }
    }

    // Формирование печатного листа
    // из локальных фотографий

    async printPhoto(req, res) {

        try {

            const uploaded = req.files?.photo;

            if (!uploaded) {
                return res.status(400).json({
                    message:
                        'Необходимо загрузить фотографии'
                });
            }

            const files = Array.isArray(uploaded)
                ? uploaded
                : [uploaded];

            if (
                !files.length ||
                files.length > 100
            ) {
                return res.status(400).json({
                    message:
                        'Некорректное количество фотографий'
                });
            }

            if (
                files.some(file => file.truncated)
            ) {
                return res.status(413).json({
                    message:
                        'Превышен допустимый размер файла'
                });
            }

            const {
                formatId,
                outputFormat = 'jpeg'
            } = req.body;

            if (!validOutputFormat(outputFormat)) {

                return res.status(400).json({
                    message:
                        'Некорректный формат файла'
                });
            }

            let crops;

            try {

                // Поддержка нового и старого API

                if (req.body.crops !== undefined) {

                    crops = JSON.parse(
                        req.body.crops
                    );

                } else {

                    crops = [
                        JSON.parse(req.body.crop)
                    ];
                }

            } catch {

                return res.status(400).json({
                    message:
                        'Некорректные данные кадрирования'
                });
            }

            if (
                !Array.isArray(crops) ||
                crops.length !== files.length ||
                !crops.every(validCrop)
            ) {
                return res.status(400).json({
                    message:
                        'Некорректные координаты кадров'
                });
            }

            const photos = files.map(
                (file, index) => ({

                    input:
                        file.tempFilePath ||
                        file.data,

                    crop: crops[index]
                })
            );

            const start = performance.now();

            const buffer = await renderLocalPrintPhoto(
                photos,
                formatId,
                outputFormat
            );

            return sendImage(
                res,
                buffer,
                start,
                'sheet',
                outputFormat
            );

        } catch (error) {

            console.error(
                'Editor printPhoto:',
                error
            );

            return sendError(
                res,
                error,
                'Ошибка подготовки фотографий к печати'
            );
        }
    }
}

module.exports = new EditorController();