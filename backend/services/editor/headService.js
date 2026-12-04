const path = require('path');
const sharp = require('sharp');
const ort = require('onnxruntime-node');
const { prepareImage } = require('./imageService');

const MODEL_PATH = path.join(
    __dirname,
    '../../ai_models/head_nano.onnx'
);

const INPUT_SIZE = 640;
const CONFIDENCE_THRESHOLD = 0.3;
const NMS_THRESHOLD = 0.45;

let sessionPromise = null;

// Загрузка модели

const getSession = async () => {

    if (!sessionPromise) {

        sessionPromise = ort.InferenceSession.create(
            MODEL_PATH,
            {
                executionProviders: ['cpu']
            }
        ).catch(error => {

            sessionPromise = null;

            throw error;
        });
    }

    return sessionPromise;
};

// Расчёт пересечения рамок

const getIoU = (a, b) => {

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

    const intersection =
        Math.max(0, x2 - x1) *
        Math.max(0, y2 - y1);

    const union =
        a.width * a.height +
        b.width * b.height -
        intersection;

    return union > 0
        ? intersection / union
        : 0;
};

// Удаление дублирующихся рамок

const nonMaxSuppression = heads => {

    const sorted = [...heads].sort(
        (a, b) => b.confidence - a.confidence
    );

    const result = [];

    for (const head of sorted) {

        const duplicate = result.some(
            item => getIoU(item, head) > NMS_THRESHOLD
        );

        if (!duplicate) {
            result.push(head);
        }
    }

    return result;
};

// Распознавание голов

const detectHeads = async input => {

    input = await prepareImage(input);

    const session = await getSession();

    const metadata = await sharp(input).metadata();

    // Учитываем EXIF-ориентацию

    const rotated = [5, 6, 7, 8].includes(
        metadata.orientation
    );

    const width = rotated
        ? metadata.height
        : metadata.width;

    const height = rotated
        ? metadata.width
        : metadata.height;

    // Масштабирование с сохранением пропорций

    const scale = Math.min(
        INPUT_SIZE / width,
        INPUT_SIZE / height
    );

    const resizedWidth = Math.max(
        1,
        Math.round(width * scale)
    );

    const resizedHeight = Math.max(
        1,
        Math.round(height * scale)
    );

    const scaleX = resizedWidth / width;
    const scaleY = resizedHeight / height;

    // Letterbox: симметричные поля

    const padLeft = Math.floor(
        (INPUT_SIZE - resizedWidth) / 2
    );

    const padTop = Math.floor(
        (INPUT_SIZE - resizedHeight) / 2
    );

    const padRight =
        INPUT_SIZE - resizedWidth - padLeft;

    const padBottom =
        INPUT_SIZE - resizedHeight - padTop;

    // Подготовка изображения для YOLOv8

    const buffer = await sharp(input)
        .rotate()
        .toColourspace('srgb')
        .flatten({ background: '#ffffff' })
        .removeAlpha()
        .resize(resizedWidth, resizedHeight, {
            fit: 'fill'
        })
        .extend({
            top: padTop,
            bottom: padBottom,
            left: padLeft,
            right: padRight,
            background: {
                r: 114,
                g: 114,
                b: 114
            }
        })
        .raw()
        .toBuffer();

    const pixels = INPUT_SIZE * INPUT_SIZE;

    const tensorData = new Float32Array(
        pixels * 3
    );

    // RGB, HWC → CHW
    // Нормализация значений от 0 до 1

    for (let i = 0; i < pixels; i++) {

        tensorData[i] =
            buffer[i * 3] / 255;

        tensorData[pixels + i] =
            buffer[i * 3 + 1] / 255;

        tensorData[pixels * 2 + i] =
            buffer[i * 3 + 2] / 255;
    }

    const tensor = new ort.Tensor(
        'float32',
        tensorData,
        [1, 3, INPUT_SIZE, INPUT_SIZE]
    );

    // Запуск модели

    const outputs = await session.run({
        [session.inputNames[0]]: tensor
    });

    const output = outputs[
        session.outputNames[0]
    ];

    // Проверка формата результата

    if (
        output.dims.length !== 3 ||
        output.dims[0] !== 1 ||
        output.dims[1] !== 5 ||
        output.dims[2] !== 8400
    ) {
        throw new Error(
            `Неожиданный формат Head Detection: ${
                output.dims.join('x')
            }`
        );
    }

    const data = output.data;

    const count = output.dims[2];

    const heads = [];

    // Декодирование результатов

    for (let i = 0; i < count; i++) {

        const confidence = data[count * 4 + i];

        if (
            !Number.isFinite(confidence) ||
            confidence < CONFIDENCE_THRESHOLD
        ) {
            continue;
        }

        const cx = data[i];

        const cy = data[count + i];

        const w = data[count * 2 + i];

        const h = data[count * 3 + i];

        if (
            ![cx, cy, w, h].every(Number.isFinite) ||
            w <= 0 ||
            h <= 0
        ) {
            continue;
        }

        // Убираем поля letterbox
        // и возвращаем исходный масштаб

        const x1 = Math.max(
            0,
            (cx - w / 2 - padLeft) / scaleX
        );

        const y1 = Math.max(
            0,
            (cy - h / 2 - padTop) / scaleY
        );

        const x2 = Math.min(
            width,
            (cx + w / 2 - padLeft) / scaleX
        );

        const y2 = Math.min(
            height,
            (cy + h / 2 - padTop) / scaleY
        );

        if (
            ![x1, y1, x2, y2].every(Number.isFinite) ||
            x2 <= x1 ||
            y2 <= y1
        ) {
            continue;
        }

        const left = Math.round(x1);
        const top = Math.round(y1);

        const right = Math.round(x2);
        const bottom = Math.round(y2);

        if (
            right <= left ||
            bottom <= top
        ) {
            continue;
        }

        heads.push({
            x: left,
            y: top,
            width: right - left,
            height: bottom - top,
            confidence: Number(
                confidence.toFixed(3)
            )
        });
    }

    return {
        width,
        height,
        heads: nonMaxSuppression(heads)
    };
};

module.exports = {
    detectHeads
};