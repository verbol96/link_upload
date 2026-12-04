const sharp = require('sharp');
const { prepareImage } = require('./imageService');

const renderImage = async (input, crop) => {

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

    // Подготовка оригинала и исправление EXIF

    let { data, info } = await sharp(buffer)
        .rotate()
        .toColourspace('srgb')
        .flatten({ background: '#ffffff' })
        .raw()
        .toBuffer({ resolveWithObject: true });

    // Ручной поворот без промежуточного сжатия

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

    const imageWidth = info.width;
    const imageHeight = info.height;

    // Округление координат до целых пикселей

    const x = Math.round(crop.x);
    const y = Math.round(crop.y);
    const width = Math.round(crop.width);
    const height = Math.round(crop.height);

    // Защита от некорректных размеров

    if (
        width < 1 ||
        height < 1 ||
        width * height > 100_000_000 ||
        width > imageWidth * 4 ||
        height > imageHeight * 4
    ) {
        throw new RangeError(
            'Некорректный размер кадра'
        );
    }

    // Пересечение рамки с изображением

    const left = Math.max(0, x);
    const top = Math.max(0, y);

    const right = Math.min(
        imageWidth,
        x + width
    );

    const bottom = Math.min(
        imageHeight,
        y + height
    );

    const extractWidth = right - left;
    const extractHeight = bottom - top;

    if (extractWidth <= 0 || extractHeight <= 0) {
        throw new RangeError(
            'Рамка находится за пределами фотографии'
        );
    }

    // Размеры белых полей

    const borders = {
        left: left - x,
        top: top - y,
        right: x + width - right,
        bottom: y + height - bottom
    };

    // Кадрирование изображения

    let image = sharp(data, {
        raw: {
            width: imageWidth,
            height: imageHeight,
            channels: info.channels
        }
    }).extract({
        left,
        top,
        width: extractWidth,
        height: extractHeight
    });

    // Добавление белых полей

    if (Object.values(borders).some(value => value > 0)) {

        image = image.extend({
            ...borders,
            background: '#ffffff'
        });
    }

    // Формирование итогового JPEG

    return image
        .toColourspace('srgb')
        .jpeg({
            quality: 100,
            chromaSubsampling: '4:4:4'
        })
        .toBuffer();
};

module.exports = {
    renderImage
};