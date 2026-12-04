const fs = require('fs/promises');
const sharp = require('sharp');
const convert = require('heic-convert');

// Получение Buffer из файла
const getBuffer = async input => {
    if (Buffer.isBuffer(input)) {
        return input;
    }

    return fs.readFile(input);
};

// Определение HEIC по содержимому файла
const isHeic = buffer => {
    if (buffer.length < 16) return false;

    if (buffer.toString('ascii', 4, 8) !== 'ftyp') {
        return false;
    }

    const brands = [
        'heic', 'heix', 'hevc', 'hevx',
        'heim', 'heis', 'hevm', 'hevs'
    ];

    const end = Math.min(
        buffer.readUInt32BE(0),
        buffer.length
    );

    for (let i = 8; i + 4 <= end; i += 4) {
        if (i === 12) continue;

        const brand = buffer.toString('ascii', i, i + 4);

        if (brands.includes(brand)) {
            return true;
        }
    }

    return false;
};

// Подготовка изображения для Sharp
const prepareImage = async input => {
    const buffer = await getBuffer(input);

    if (isHeic(buffer)) {
        const converted = await convert({
            buffer,
            format: 'JPEG',
            quality: 1
        });

        return Buffer.from(converted);
    }

    return buffer;
};

// Конвертация в JPEG с учётом ориентации
const convertToJpeg = async (input, quality = 98) => {
    const buffer = await prepareImage(input);

    return sharp(buffer)
        .rotate()
        .toColourspace('srgb')
        .flatten({ background: '#ffffff' })
        .jpeg({ quality })
        .toBuffer();
};

module.exports = {
    getBuffer,
    isHeic,
    prepareImage,
    convertToJpeg
};