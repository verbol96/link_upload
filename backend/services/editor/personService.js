const path = require('path');
const sharp = require('sharp');
const ort = require('onnxruntime-node');
const { prepareImage } = require('./imageService');

const MODEL_PATH = path.join(
    __dirname,
    '../../ai_models/yolox_nano.onnx'
);

const INPUT_SIZE = 416;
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

    return union > 0 ? intersection / union : 0;
};

// Удаление дублирующихся рамок
const nonMaxSuppression = persons => {
    const sorted = [...persons].sort(
        (a, b) => b.confidence - a.confidence
    );

    const result = [];

    for (const person of sorted) {
        const duplicate = result.some(
            item => getIoU(item, person) > NMS_THRESHOLD
        );

        if (!duplicate) {
            result.push(person);
        }
    }

    return result;
};

// Распознавание людей
const detectPersons = async input => {
    input = await prepareImage(input);

    const session = await getSession();

    const metadata = await sharp(input).metadata();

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
        Math.floor(width * scale)
    );

    const resizedHeight = Math.max(
        1,
        Math.floor(height * scale)
    );

    const scaleX = resizedWidth / width;
    const scaleY = resizedHeight / height;

    // Подготовка изображения для YOLOX
    const buffer = await sharp(input)
        .rotate()
        .toColourspace('srgb')
        .flatten({ background: '#ffffff' })
        .removeAlpha()
        .resize(resizedWidth, resizedHeight, {
            fit: 'fill'
        })
        .extend({
            top: 0,
            left: 0,
            right: INPUT_SIZE - resizedWidth,
            bottom: INPUT_SIZE - resizedHeight,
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

    // RGB → BGR, HWC → CHW
    for (let i = 0; i < pixels; i++) {
        tensorData[i] = buffer[i * 3 + 2];

        tensorData[pixels + i] =
            buffer[i * 3 + 1];

        tensorData[pixels * 2 + i] =
            buffer[i * 3];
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

    const output = outputs[session.outputNames[0]];
    const data = output.data;

    // YOLOX: 4 координаты + objectness + 80 классов
    const valuesPerBox = 85;

    const expectedBoxes = [8, 16, 32].reduce(
        (sum, stride) =>
            sum + (INPUT_SIZE / stride) ** 2,
        0
    );

    if (
        output.dims.length !== 3 ||
        output.dims[0] !== 1 ||
        output.dims[1] !== expectedBoxes ||
        output.dims[2] !== valuesPerBox
    ) {
        throw new Error(
            `Неожиданный формат YOLOX: ${output.dims.join('x')}`
        );
    }

    const persons = [];

    let index = 0;

    // Декодирование результатов YOLOX
    for (const stride of [8, 16, 32]) {
        const cols = INPUT_SIZE / stride;
        const rows = INPUT_SIZE / stride;

        for (let row = 0; row < rows; row++) {
            for (let col = 0; col < cols; col++) {

                const offset = index * valuesPerBox;

                index++;

                const objectness = data[offset + 4];

                // Класс 0 в COCO — человек
                const personScore = data[offset + 5];

                const confidence =
                    objectness * personScore;

                if (
                    !Number.isFinite(confidence) ||
                    confidence < CONFIDENCE_THRESHOLD
                ) {
                    continue;
                }

                const cx =
                    (data[offset] + col) * stride;

                const cy =
                    (data[offset + 1] + row) * stride;

                const w =
                    Math.exp(data[offset + 2]) * stride;

                const h =
                    Math.exp(data[offset + 3]) * stride;

                // Координаты исходной фотографии
                const x1 = Math.max(
                    0,
                    (cx - w / 2) / scaleX
                );

                const y1 = Math.max(
                    0,
                    (cy - h / 2) / scaleY
                );

                const x2 = Math.min(
                    width,
                    (cx + w / 2) / scaleX
                );

                const y2 = Math.min(
                    height,
                    (cy + h / 2) / scaleY
                );

                if (
                    ![x1, y1, x2, y2].every(Number.isFinite) ||
                    x2 <= x1 ||
                    y2 <= y1
                ) {
                    continue;
                }

                persons.push({
                    x: Math.round(x1),
                    y: Math.round(y1),
                    width: Math.round(x2 - x1),
                    height: Math.round(y2 - y1),
                    confidence: Number(
                        confidence.toFixed(3)
                    )
                });
            }
        }
    }

    return {
        width,
        height,
        persons: nonMaxSuppression(persons)
    };
};

module.exports = {
    detectPersons
};