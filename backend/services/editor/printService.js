const sharp = require('sharp');
const { prepareImage } = require('./imageService');

const PIXELS_PER_CM = 300;
const MAX_PIXELS = 100_000_000;

const toNumber = value =>
    Number(String(value ?? '').replace(',', '.'));

const normalizeFormat = format => {
    const result = {
        name: format.name || 'Фото',
        width: toNumber(format.width),
        height: toNumber(format.height),
        top: toNumber(format.top),
        bottom: toNumber(format.bottom),
        left: toNumber(format.left),
        right: toNumber(format.right),
        widthList: toNumber(format.widthList),
        heightList: toNumber(format.heightList)
    };

    const dimensions = [
        result.width,
        result.height,
        result.widthList,
        result.heightList
    ];

    const margins = [
        result.top,
        result.bottom,
        result.left,
        result.right
    ];

    if (
        !dimensions.every(value =>
            Number.isFinite(value) && value > 0
        ) ||
        !margins.every(value =>
            Number.isFinite(value) && value >= 0
        )
    ) {
        throw new RangeError(
            'Некорректные параметры печатного формата'
        );
    }

    return result;
};

const validateSize = (width, height) => {
    if (
        !Number.isSafeInteger(width) ||
        !Number.isSafeInteger(height) ||
        width < 1 ||
        height < 1 ||
        width * height > MAX_PIXELS
    ) {
        throw new RangeError(
            'Некорректный размер печатного изображения'
        );
    }
};

// Формат выходного файла

const validateOutputFormat = (outputFormat = 'jpeg') => {
    if (!['jpeg', 'png'].includes(outputFormat)) {
        throw new RangeError(
            'Некорректный формат выходного файла'
        );
    }

    return outputFormat;
};

const encodeImage = (image, outputFormat = 'jpeg') => {
    validateOutputFormat(outputFormat);

    if (outputFormat === 'png') {
        return image.png({
            compressionLevel: 3
        }).toBuffer();
    }

    return image.jpeg({
        quality: 100,
        chromaSubsampling: '4:4:4'
    }).toBuffer();
};

// Расчёт количества фотографий на листе

const getLayout = sourceFormat => {
    const format = normalizeFormat(sourceFormat);

    const cardWidth =
        format.width + format.left + format.right;

    const cardHeight =
        format.height + format.top + format.bottom;

    const cols = Math.floor(
        (format.widthList + 0.000001) / cardWidth
    );

    const rows = Math.floor(
        (format.heightList + 0.000001) / cardHeight
    );

    if (cols < 1 || rows < 1) {
        throw new RangeError(
            'Фотография не помещается на печатный лист'
        );
    }

    return {
        format,
        cardWidth,
        cardHeight,
        cols,
        rows,
        perPage: cols * rows
    };
};

// Кадрирование оригинала без сжатия в JPEG

const extractCrop = async (input, crop) => {
    if (
        !crop ||
        ![
            crop.x,
            crop.y,
            crop.width,
            crop.height
        ].every(Number.isFinite)
    ) {
        throw new RangeError(
            'Некорректные координаты кадра'
        );
    }

    const rotation = crop.rotation ?? 0;

    if (![0, 90, 180, 270].includes(rotation)) {
        throw new RangeError(
            'Некорректный угол поворота'
        );
    }

    const buffer = await prepareImage(input);

    // Исправление ориентации EXIF

    let { data, info } = await sharp(buffer)
        .rotate()
        .toColourspace('srgb')
        .flatten({ background: '#ffffff' })
        .raw()
        .toBuffer({ resolveWithObject: true });

    // Ручной поворот фотографии

    if (rotation !== 0) {
        const rotated = await sharp(data, {
            raw: {
                width: info.width,
                height: info.height,
                channels: info.channels
            }
        })
            .rotate(rotation)
            .raw()
            .toBuffer({
                resolveWithObject: true
            });

        data = rotated.data;
        info = rotated.info;
    }

    // Кадрирование повёрнутого изображения

    const x = Math.round(crop.x);
    const y = Math.round(crop.y);
    const width = Math.round(crop.width);
    const height = Math.round(crop.height);

    validateSize(width, height);

    if (
        width > info.width * 4 ||
        height > info.height * 4
    ) {
        throw new RangeError(
            'Слишком большой размер кадра'
        );
    }

    const left = Math.max(0, x);
    const top = Math.max(0, y);
    const right = Math.min(info.width, x + width);
    const bottom = Math.min(info.height, y + height);

    const extractWidth = right - left;
    const extractHeight = bottom - top;

    if (extractWidth <= 0 || extractHeight <= 0) {
        throw new RangeError(
            'Кадр находится за пределами фотографии'
        );
    }

    let image = sharp(data, {
        raw: {
            width: info.width,
            height: info.height,
            channels: info.channels
        }
    }).extract({
        left,
        top,
        width: extractWidth,
        height: extractHeight
    });

    const borders = {
        left: left - x,
        top: top - y,
        right: x + width - right,
        bottom: y + height - bottom
    };

    if (Object.values(borders).some(value => value > 0)) {
        image = image.extend({
            ...borders,
            background: '#ffffff'
        });
    }

    return image.png().toBuffer({
        resolveWithObject: true
    });
};

// Создание белого печатного листа

const createSheet = (width, height) => {
    validateSize(width, height);

    return sharp({
        create: {
            width,
            height,
            channels: 3,
            background: '#ffffff'
        }
    });
};

// Линии реза

const createCutLines = ({
    width,
    height,
    vertical = [],
    horizontal = [],
    strokeWidth = 1.2,
    dash = '20 80'
}) => {
    const lines = [];

    vertical.forEach(x => {
        const position = Math.max(
            0.5,
            Math.min(width - 0.5, x)
        );

        lines.push(`
            <line
                x1="${position}"
                y1="0"
                x2="${position}"
                y2="${height}"
            />
        `);
    });

    horizontal.forEach(y => {
        const position = Math.max(
            0.5,
            Math.min(height - 0.5, y)
        );

        lines.push(`
            <line
                x1="0"
                y1="${position}"
                x2="${width}"
                y2="${position}"
            />
        `);
    });

    return Buffer.from(`
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width="${width}"
            height="${height}"
        >
            <g
                fill="none"
                stroke="#aaaaaa"
                stroke-width="${strokeWidth}"
                stroke-dasharray="${dash}"
            >
                ${lines.join('')}
            </g>
        </svg>
    `);
};

// Ориентация одиночной фотографии

const orientFormat = (format, landscape) => {
    const width = Math.min(format.width, format.height);
    const height = Math.max(format.width, format.height);

    const sheetWidth = Math.min(
        format.widthList,
        format.heightList
    );

    const sheetHeight = Math.max(
        format.widthList,
        format.heightList
    );

    return {
        ...format,
        width: landscape ? height : width,
        height: landscape ? width : height,
        widthList: landscape ? sheetHeight : sheetWidth,
        heightList: landscape ? sheetWidth : sheetHeight
    };
};

// Одна фотография на печатном листе

const renderSinglePhoto = async (
    input,
    crop,
    sourceFormat,
    outputFormat = 'jpeg'
) => {
    validateOutputFormat(outputFormat);

    const cropped = await extractCrop(input, crop);

    const landscape =
        cropped.info.width > cropped.info.height;

    const format = orientFormat(
        normalizeFormat(sourceFormat),
        landscape
    );

    const scaleX = cropped.info.width / format.width;
    const scaleY = cropped.info.height / format.height;
    const sheetScale = Math.max(scaleX, scaleY);

    const sheetWidth = Math.round(
        format.widthList * sheetScale
    );

    const sheetHeight = Math.round(
        format.heightList * sheetScale
    );

    const left = Math.round(format.left * scaleX);
    const top = Math.round(format.top * scaleY);

    const cardWidth =
        left +
        cropped.info.width +
        Math.round(format.right * scaleX);

    const cardHeight =
        top +
        cropped.info.height +
        Math.round(format.bottom * scaleY);

    validateSize(sheetWidth, sheetHeight);

    if (
        cardWidth > sheetWidth + 1 ||
        cardHeight > sheetHeight + 1
    ) {
        throw new RangeError(
            'Фотография с рамкой не помещается на лист'
        );
    }

    const width = Math.max(sheetWidth, cardWidth);
    const height = Math.max(sheetHeight, cardHeight);

    const layers = [{
        input: cropped.data,
        left,
        top
    }];

    const vertical = [];
    const horizontal = [];

    if (cardWidth < width) {
        vertical.push(cardWidth);
    }

    if (cardHeight < height) {
        horizontal.push(cardHeight);
    }

    if (vertical.length || horizontal.length) {
        layers.push({
            input: createCutLines({
                width,
                height,
                vertical,
                horizontal,
                strokeWidth: sheetScale / 100,
                dash: `${8 * sheetScale / 100} ${6 * sheetScale / 100}`
            }),
            left: 0,
            top: 0
        });
    }

    return encodeImage(
        createSheet(width, height).composite(layers),
        outputFormat
    );
};

// Создание отдельной карточки

const createCard = async (input, crop, format) => {
    const cropped = await extractCrop(input, crop);

    const width = Math.round(
        format.width * PIXELS_PER_CM
    );

    const height = Math.round(
        format.height * PIXELS_PER_CM
    );

    const left = Math.round(
        format.left * PIXELS_PER_CM
    );

    const top = Math.round(
        format.top * PIXELS_PER_CM
    );

    const cardWidth = Math.round(
        (format.width + format.left + format.right) *
        PIXELS_PER_CM
    );

    const cardHeight = Math.round(
        (format.height + format.top + format.bottom) *
        PIXELS_PER_CM
    );

    validateSize(cardWidth, cardHeight);

    const sourceLandscape =
        cropped.info.width > cropped.info.height;

    const targetLandscape = width > height;

    let image = sharp(cropped.data);

    if (
        width !== height &&
        cropped.info.width !== cropped.info.height &&
        sourceLandscape !== targetLandscape
    ) {
        image = image.rotate(90);
    }

    const resized = await image.resize({
        width,
        height,
        fit: 'fill',
        kernel: 'lanczos3'
    }).png().toBuffer();

    return createSheet(cardWidth, cardHeight)
        .composite([{
            input: resized,
            left,
            top
        }])
        .png()
        .toBuffer();
};

// Несколько фотографий на одном листе

const renderMultiplePhotos = async (
    photos,
    sourceFormat,
    outputFormat = 'jpeg'
) => {
    validateOutputFormat(outputFormat);

    const layout = getLayout(sourceFormat);

    const {
        format,
        cols,
        rows,
        perPage
    } = layout;

    if (
        !Array.isArray(photos) ||
        !photos.length ||
        photos.length > perPage
    ) {
        throw new RangeError(
            'Некорректное количество фотографий на листе'
        );
    }

    const width = Math.round(
        format.widthList * PIXELS_PER_CM
    );

    const height = Math.round(
        format.heightList * PIXELS_PER_CM
    );

    validateSize(width, height);

    const cardWidth = Math.round(
        layout.cardWidth * PIXELS_PER_CM
    );

    const cardHeight = Math.round(
        layout.cardHeight * PIXELS_PER_CM
    );

    if (
        cardWidth * cols > width ||
        cardHeight * rows > height
    ) {
        throw new RangeError(
            'Ошибка размещения карточек на листе'
        );
    }

    const layers = [];

    for (let index = 0; index < photos.length; index++) {
        const photo = photos[index];

        const col = Math.floor(index / rows);
        const row = index % rows;

        const card = await createCard(
            photo.input,
            photo.crop,
            format
        );

        layers.push({
            input: card,
            left: col * cardWidth,
            top: row * cardHeight
        });
    }

    const vertical = [];
    const horizontal = [];

    for (let col = 0; col <= cols; col++) {
        vertical.push(col * cardWidth);
    }

    const isStrip = format.name
        .toLowerCase()
        .includes('полоска');

    if (!isStrip) {
        for (let row = 0; row <= rows; row++) {
            horizontal.push(row * cardHeight);
        }
    }

    layers.push({
        input: createCutLines({
            width,
            height,
            vertical,
            horizontal
        }),
        left: 0,
        top: 0
    });

    return encodeImage(
        createSheet(width, height).composite(layers),
        outputFormat
    );
};

// Формирование печатного листа

const renderPrintSheet = async (
    photos,
    format,
    outputFormat = 'jpeg'
) => {
    validateOutputFormat(outputFormat);

    const layout = getLayout(format);

    if (!Array.isArray(photos) || !photos.length) {
        throw new RangeError(
            'Не указаны фотографии'
        );
    }

    if (layout.perPage === 1) {
        if (photos.length !== 1) {
            throw new RangeError(
                'На листе должна быть одна фотография'
            );
        }

        return renderSinglePhoto(
            photos[0].input,
            photos[0].crop,
            format,
            outputFormat
        );
    }

    return renderMultiplePhotos(
        photos,
        format,
        outputFormat
    );
};

module.exports = {
    normalizeFormat,
    getLayout,
    renderSinglePhoto,
    renderMultiplePhotos,
    renderPrintSheet
};