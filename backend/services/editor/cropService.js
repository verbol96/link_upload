const EPS = 0.000001;

// Пороги значимости объектов

const PRIMARY_THRESHOLD = 0.30;
const SECONDARY_THRESHOLD = 0.10;

const clamp = (value, min, max) =>
    Math.max(min, Math.min(max, value));

// Размер стандартной рамки

const getCropSize = (width, height, ratio) => {

    if (width / height > ratio) {
        return {
            width: Math.max(1, Math.round(height * ratio)),
            height
        };
    }

    return {
        width,
        height: Math.max(1, Math.round(width / ratio))
    };
};

// Центральное кадрирование

const getCenterCrop = (width, height, ratio) => {

    const size = getCropSize(width, height, ratio);

    return {
        x: Math.round((width - size.width) / 2),
        y: Math.round((height - size.height) / 2),
        ...size
    };
};

// Расширение области объекта

const expandBox = (
    box,
    imageWidth,
    imageHeight,
    margins
) => {

    const x1 = clamp(
        box.x - box.width * margins.left,
        0,
        imageWidth
    );

    const y1 = clamp(
        box.y - box.height * margins.top,
        0,
        imageHeight
    );

    const x2 = clamp(
        box.x + box.width * (1 + margins.right),
        0,
        imageWidth
    );

    const y2 = clamp(
        box.y + box.height * (1 + margins.bottom),
        0,
        imageHeight
    );

    return {
        x: x1,
        y: y1,
        width: x2 - x1,
        height: y2 - y1
    };
};

// Общая область группы объектов

const getBounds = boxes => {

    if (!boxes.length) return null;

    const x1 = Math.min(
        ...boxes.map(box => box.x)
    );

    const y1 = Math.min(
        ...boxes.map(box => box.y)
    );

    const x2 = Math.max(
        ...boxes.map(box => box.x + box.width)
    );

    const y2 = Math.max(
        ...boxes.map(box => box.y + box.height)
    );

    return {
        x: x1,
        y: y1,
        width: x2 - x1,
        height: y2 - y1
    };
};

// Площадь объекта

const getArea = box =>
    box.width * box.height;

// Площадь пересечения

const getIntersection = (a, b) => {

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

// Сохранённая доля объекта

const getCoverage = (crop, box) => {

    const area = getArea(box);

    return area > 0
        ? clamp(
            getIntersection(crop, box) / area,
            0,
            1
        )
        : 0;
};

// Оценка потерь объектов

const getLoss = (crop, boxes) => {

    let max = 0;
    let total = 0;

    for (const box of boxes) {

        const loss = 1 - getCoverage(crop, box);

        max = Math.max(max, loss);
        total += loss;
    }

    return {
        max,
        total
    };
};

// Белые поля

const getBorders = (crop, width, height) => ({
    left: Math.max(0, -crop.x),

    right: Math.max(
        0,
        crop.x + crop.width - width
    ),

    top: Math.max(0, -crop.y),

    bottom: Math.max(
        0,
        crop.y + crop.height - height
    )
});

// Определение категории объекта

const getSubjectPriority = ratio => {

    if (ratio >= PRIMARY_THRESHOLD) {
        return 'primary';
    }

    if (ratio >= SECONDARY_THRESHOLD) {
        return 'secondary';
    }

    return 'background';
};

// Определение основных и фоновых людей

const classifySubjects = (heads, persons) => {

    const maxHeadArea = Math.max(
        0,
        ...heads.map(getArea)
    );

    const maxPersonArea = Math.max(
        0,
        ...persons.map(getArea)
    );

    const primaryHeads = [];
    const secondaryHeads = [];
    const backgroundHeads = [];

    const primaryPersons = [];
    const secondaryPersons = [];
    const backgroundPersons = [];

    const headPriorities = new Map();

    // Классификация голов

    for (const head of heads) {

        const ratio =
            getArea(head) / maxHeadArea;

        const priority =
            getSubjectPriority(ratio);

        headPriorities.set(
            head,
            priority
        );

        if (priority === 'primary') {

            primaryHeads.push(head);

        } else if (priority === 'secondary') {

            secondaryHeads.push(head);

        } else {

            backgroundHeads.push(head);
        }
    }

    // Поиск головы, принадлежащей человеку

    const findPersonHead = person => {

        let bestHead = null;
        let bestScore = 0;

        for (const head of heads) {

            const centerX =
                head.x + head.width / 2;

            const centerY =
                head.y + head.height / 2;

            const inside =
                centerX >= person.x &&
                centerX <= person.x + person.width &&
                centerY >= person.y - head.height * 0.25 &&
                centerY <= person.y + person.height * 0.50;

            if (!inside) continue;

            const coverage =
                getCoverage(person, head);

            if (coverage < 0.40) continue;

            const horizontalDistance =
                Math.abs(
                    centerX -
                    person.x -
                    person.width / 2
                ) / person.width;

            const verticalDistance =
                Math.abs(
                    centerY -
                    person.y -
                    head.height / 2
                ) / person.height;

            const score =
                coverage /
                (
                    1 +
                    horizontalDistance +
                    verticalDistance
                );

            if (score > bestScore) {

                bestHead = head;
                bestScore = score;
            }
        }

        return bestHead;
    };

    // Классификация тел

    for (const person of persons) {

        const head = findPersonHead(person);

        let priority;

        if (head) {

            // Тело наследует значимость головы

            priority = headPriorities.get(head);

        } else {

            // Если голова не обнаружена,
            // оцениваем относительный размер тела

            const ratio =
                getArea(person) / maxPersonArea;

            priority = getSubjectPriority(ratio);
        }

        if (priority === 'primary') {

            primaryPersons.push(person);

        } else if (priority === 'secondary') {

            secondaryPersons.push(person);

        } else {

            backgroundPersons.push(person);
        }
    }

    return {
        primaryHeads,
        secondaryHeads,
        backgroundHeads,

        primaryPersons,
        secondaryPersons,
        backgroundPersons
    };
};

// Минимальная защитная область головы

const getSafeHeads = (heads, width, height) => {

    return heads.map(head =>
        expandBox(
            head,
            width,
            height,
            {
                top: 0.05,
                bottom: 0.03,
                left: 0.03,
                right: 0.03
            }
        )
    );
};

// Желаемое пространство вокруг головы

const getDesiredHeads = (
    heads,
    width,
    height,
    centerCrop
) => {

    return heads.map(head => {

        const headRatio =
            head.height / centerCrop.height;

        const topMargin = clamp(
            0.30 - headRatio * 0.40,
            0.10,
            0.25
        );

        return expandBox(
            head,
            width,
            height,
            {
                top: topMargin,
                bottom: 0.05,
                left: 0.10,
                right: 0.10
            }
        );
    });
};

// Защитная область человека

const getPersonMargins = (
    persons,
    width,
    height
) => {

    return persons.map(person =>
        expandBox(
            person,
            width,
            height,
            {
                top: 0,
                bottom: 0.05,
                left: 0,
                right: 0
            }
        )
    );
};

// Оценка композиции

const getCompositionLoss = ({
    crop,
    centerCrop,
    group,
    headBounds,
    lowestHead,
    isClosePortrait,
    width,
    height
}) => {

    let loss = 0;

    const subject =
        isClosePortrait && headBounds
            ? headBounds
            : group;

    // Горизонтальный баланс

    if (subject && crop.width < width) {

        const leftSpace =
            subject.x - crop.x;

        const rightSpace =
            crop.x + crop.width -
            subject.x - subject.width;

        loss += Math.abs(
            leftSpace - rightSpace
        ) / crop.width;
    }

    // Пространство под головой
    // на крупных портретах

    if (isClosePortrait && lowestHead) {

        const bottomSpace =
            crop.y + crop.height -
            lowestHead.y -
            lowestHead.height;

        const desiredBottomSpace =
            lowestHead.height * 0.20;

        loss += Math.max(
            0,
            desiredBottomSpace - bottomSpace
        ) / lowestHead.height;
    }

    // Незначительное предпочтение центра

    const cropCenterX =
        crop.x + crop.width / 2;

    const cropCenterY =
        crop.y + crop.height / 2;

    const centerX =
        centerCrop.x + centerCrop.width / 2;

    const centerY =
        centerCrop.y + centerCrop.height / 2;

    loss += Math.abs(
        cropCenterX - centerX
    ) / width * 0.02;

    loss += Math.abs(
        cropCenterY - centerY
    ) / height * 0.02;

    return loss;
};

// Оценка рамки по приоритетам

const evaluateCrop = ({
    crop,
    centerCrop,

    heads,
    safeHeads,
    desiredHeads,

    persons,
    personMargins,
    personBounds,

    secondaryHeads,
    secondaryPersons,

    requiredPersons,

    group,
    headBounds,
    lowestHead,
    isClosePortrait,

    width,
    height
}) => {

    // Потери основных голов

    const headLoss = getLoss(
        crop,
        heads
    );

    const safeHeadLoss = getLoss(
        crop,
        safeHeads
    );

    const desiredHeadLoss = getLoss(
        crop,
        desiredHeads
    );

    // Потери основных людей

    const personLoss = getLoss(
        crop,
        persons
    );

    const marginLoss = getLoss(
        crop,
        personMargins
    );

    // Потери второстепенных объектов

    const secondaryHeadLoss = getLoss(
        crop,
        secondaryHeads
    );

    const secondaryPersonLoss = getLoss(
        crop,
        secondaryPersons
    );

    // Принудительное сохранение людей

    const requiredPersonLoss = getLoss(
        crop,
        requiredPersons
    );

    // Композиция

    const compositionLoss = getCompositionLoss({
        crop,
        centerCrop,
        group,
        headBounds,
        lowestHead,
        isClosePortrait,
        width,
        height
    });

    // Главный приоритет — основные головы

    const priorities = [
        headLoss.max,
        headLoss.total,

        safeHeadLoss.max,
        safeHeadLoss.total,

        requiredPersonLoss.max,
        requiredPersonLoss.total
    ];

    // Второстепенные люди не должны
    // ухудшать положение основных людей

    const secondaryPriorities = [
        secondaryHeadLoss.max,
        secondaryHeadLoss.total,

        secondaryPersonLoss.max,
        secondaryPersonLoss.total
    ];

    // Крупные портреты

    if (isClosePortrait) {

        return [
            ...priorities,

            desiredHeadLoss.max,
            desiredHeadLoss.total,

            compositionLoss,

            personLoss.max,
            personLoss.total,

            ...secondaryPriorities
        ];
    }

    // Кадрирование с белыми полями

    if (
        crop.width > width ||
        crop.height > height
    ) {

        return [
            ...priorities,

            personLoss.max,
            personLoss.total,

            desiredHeadLoss.max,
            desiredHeadLoss.total,

            compositionLoss,

            ...secondaryPriorities
        ];
    }

    // Если основные люди целиком помещаются,
    // сохраняем тела и запас под ногами

    const canFitPersons =
        persons.length > 0 &&
        personBounds &&
        personBounds.width <= crop.width &&
        personBounds.height <= crop.height;

    if (canFitPersons) {

        return [
            ...priorities,

            personLoss.max,
            personLoss.total,

            marginLoss.max,
            marginLoss.total,

            desiredHeadLoss.max,
            desiredHeadLoss.total,

            secondaryHeadLoss.max,
            secondaryHeadLoss.total,

            compositionLoss,

            secondaryPersonLoss.max,
            secondaryPersonLoss.total
        ];
    }

    // Обычные фотографии

    return [
        ...priorities,

        desiredHeadLoss.max,
        desiredHeadLoss.total,

        personLoss.max,
        personLoss.total,

        secondaryHeadLoss.max,
        secondaryHeadLoss.total,

        compositionLoss,

        secondaryPersonLoss.max,
        secondaryPersonLoss.total
    ];
};

// Сравнение по приоритетам

const isBetter = (score, bestScore) => {

    if (!bestScore) return true;

    for (let i = 0; i < score.length; i++) {

        const difference =
            score[i] - bestScore[i];

        if (Math.abs(difference) > EPS) {

            return difference < 0;
        }
    }

    return false;
};

// Возможные положения рамки по одной оси

const getCandidates = ({
    imageSize,
    cropSize,
    boxes,
    axis,
    group
}) => {

    const min = Math.min(
        0,
        imageSize - cropSize
    );

    const max = Math.max(
        0,
        imageSize - cropSize
    );

    // Белые поля распределяем симметрично

    if (cropSize > imageSize) {

        return [
            Math.round(
                (imageSize - cropSize) / 2
            )
        ];
    }

    const sizeKey =
        axis === 'x'
            ? 'width'
            : 'height';

    const candidates = new Set();

    const add = value => {

        candidates.add(
            clamp(
                Math.floor(value),
                min,
                max
            )
        );

        candidates.add(
            clamp(
                Math.ceil(value),
                min,
                max
            )
        );
    };

    add(min);
    add(max);
    add((min + max) / 2);

    // Равномерный перебор

    const steps = 200;

    for (let i = 0; i <= steps; i++) {

        add(
            min + (max - min) * i / steps
        );
    }

    // Точные границы объектов

    for (const box of boxes) {

        add(box[axis]);

        add(
            box[axis] +
            box[sizeKey] -
            cropSize
        );

        add(
            box[axis] +
            box[sizeKey] / 2 -
            cropSize / 2
        );
    }

    // Центр основной группы

    if (group) {

        add(
            group[axis] +
            group[sizeKey] / 2 -
            cropSize / 2
        );
    }

    return [...candidates];
};

// Поиск оптимальной рамки

const findBestCrop = ({
    cropSize,
    centerCrop,

    heads,
    safeHeads,
    desiredHeads,

    persons,

    secondaryHeads = [],
    secondaryPersons = [],

    requiredPersons = [],

    group,
    width,
    height
}) => {

    // Вычисляем постоянные параметры один раз

    const personMargins = getPersonMargins(
        persons,
        width,
        height
    );

    const personBounds = getBounds([
        ...persons,
        ...safeHeads
    ]);

    const headBounds = getBounds(heads);

    const lowestHead = heads.reduce(
        (lowest, head) => {

            if (!lowest) return head;

            return head.y + head.height >
                lowest.y + lowest.height
                ? head
                : lowest;
        },
        null
    );

    // Крупность портрета определяется
    // только по основным головам

    const isClosePortrait = heads.some(
        head =>
            head.height / cropSize.height >= 0.35
    );

    // Фоновые объекты не участвуют
    // в формировании вариантов кадра

    const boxes = [
        ...heads,
        ...safeHeads,
        ...desiredHeads,

        ...persons,
        ...personMargins,

        ...secondaryHeads,
        ...secondaryPersons,

        ...requiredPersons
    ];

    const candidatesX = getCandidates({
        imageSize: width,
        cropSize: cropSize.width,
        boxes,
        axis: 'x',
        group
    });

    const candidatesY = getCandidates({
        imageSize: height,
        cropSize: cropSize.height,
        boxes,
        axis: 'y',
        group
    });

    let bestCrop = null;
    let bestScore = null;

    for (const x of candidatesX) {

        for (const y of candidatesY) {

            const crop = {
                x,
                y,
                ...cropSize
            };

            const score = evaluateCrop({
                crop,
                centerCrop,

                heads,
                safeHeads,
                desiredHeads,

                persons,
                personMargins,
                personBounds,

                secondaryHeads,
                secondaryPersons,

                requiredPersons,

                group,
                headBounds,
                lowestHead,
                isClosePortrait,

                width,
                height
            });

            if (isBetter(score, bestScore)) {

                bestCrop = crop;
                bestScore = score;
            }
        }
    }

    return bestCrop;
};

// Минимальный размер безопасной рамки

const getSafeCropSize = (
    centerCrop,
    bounds,
    ratio
) => {

    if (!bounds) {

        return {
            width: centerCrop.width,
            height: centerCrop.height
        };
    }

    const requiredWidth =
        Math.ceil(bounds.x + bounds.width) -
        Math.floor(bounds.x);

    const requiredHeight =
        Math.ceil(bounds.y + bounds.height) -
        Math.floor(bounds.y);

    const height = Math.ceil(
        Math.max(
            centerCrop.height,
            centerCrop.width / ratio,
            requiredHeight,
            requiredWidth / ratio
        )
    );

    return {
        width: Math.ceil(height * ratio),
        height
    };
};

// Предупреждения

const getWarnings = (
    crop,
    heads,
    safeHeads,
    persons
) => {

    const warnings = [];

    // Предупреждения только
    // для защищаемых объектов

    const cutHeads = heads.filter(
        head =>
            getCoverage(crop, head) < 1 - EPS
    ).length;

    const insufficientMargins = safeHeads.filter(
        (head, index) =>

            getCoverage(crop, heads[index]) >=
                1 - EPS &&

            getCoverage(crop, head) <
                1 - EPS
    ).length;

    const cutPersons = persons.filter(
        person =>
            getCoverage(crop, person) < 0.999
    ).length;

    if (cutHeads > 0) {

        warnings.push({
            type: 'head',
            count: cutHeads,
            message:
                'Головы обрезаются. Требуется ручное кадрирование'
        });
    }

    if (insufficientMargins > 0) {

        warnings.push({
            type: 'margin',
            count: insufficientMargins,
            message:
                'Недостаточно пространства вокруг головы'
        });
    }

    if (cutPersons > 0) {

        warnings.push({
            type: 'person',
            count: cutPersons,
            message:
                'Некоторые люди обрезаются'
        });
    }

    return warnings;
};

// Умное кадрирование

const getSmartCrop = ({
    width,
    height,
    heads = [],
    persons = [],
    targetWidth,
    targetHeight,
    allowWhiteBorders = true,
    preservePersons = false
}) => {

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
        throw new Error(
            'Некорректные размеры изображения'
        );
    }

    const ratio =
        targetWidth / targetHeight;

    const centerCrop = getCenterCrop(
        width,
        height,
        ratio
    );

    // Нормализация координат

    const normalize = box =>
        expandBox(
            box,
            width,
            height,
            {
                top: 0,
                bottom: 0,
                left: 0,
                right: 0
            }
        );

    heads = heads
        .map(normalize)
        .filter(head =>
            head.width > 0 &&
            head.height > 0
        );

    persons = persons
        .map(normalize)
        .filter(person =>
            person.width > 0 &&
            person.height > 0
        );

    // Сохраняем все обнаруженные объекты

    const allHeads = heads;
    const allPersons = persons;

    // Определяем значимость людей

    const subjects = classifySubjects(
        allHeads,
        allPersons
    );

    // Режим принудительного сохранения
    // всех обнаруженных людей

    const preserveAll =
        allowWhiteBorders &&
        preservePersons;

    // Основные объекты

    const primaryHeads = preserveAll
        ? allHeads
        : subjects.primaryHeads;

    const primaryPersons = preserveAll
        ? allPersons
        : subjects.primaryPersons;

    // Второстепенные объекты

    const secondaryHeads = preserveAll
        ? []
        : subjects.secondaryHeads;

    const secondaryPersons = preserveAll
        ? []
        : subjects.secondaryPersons;

    // Фоновые объекты в обычном режиме
    // не участвуют в кадрировании

    // Минимальная защита основных голов

    const safeHeads = getSafeHeads(
        primaryHeads,
        width,
        height
    );

    // Желаемые отступы основных голов

    const desiredHeads = getDesiredHeads(
        primaryHeads,
        width,
        height,
        centerCrop
    );

    // Композиция строится по основным людям

    const group = getBounds([
        ...primaryHeads,
        ...primaryPersons
    ]);

    const options = {
        centerCrop,

        heads: primaryHeads,
        safeHeads,
        desiredHeads,

        persons: primaryPersons,

        secondaryHeads,
        secondaryPersons,

        group,
        width,
        height
    };

    // Сначала пробуем обычное кадрирование

    let bestCrop = findBestCrop({
        ...options,
        cropSize: {
            width: centerCrop.width,
            height: centerCrop.height
        }
    });

    // Проверяем необходимость белых полей
    // только по основным головам

    const needsBorders = safeHeads.some(
        head =>
            getCoverage(bestCrop, head) <
            1 - EPS
    );

    // Увеличиваем рамку только при необходимости

    if (allowWhiteBorders && needsBorders) {

        const safeBounds = getBounds(
            safeHeads
        );

        const cropSize = getSafeCropSize(
            centerCrop,
            safeBounds,
            ratio
        );

        bestCrop = findBestCrop({
            ...options,
            cropSize
        });
    }

    // Принудительное сохранение
    // всех людей целиком

    if (
        preserveAll &&
        allPersons.length
    ) {

        const safePersons = allPersons.map(person =>
            expandBox(
                person,
                width,
                height,
                {
                    top: 0.05,
                    bottom: 0.05,
                    left: 0.05,
                    right: 0.05
                }
            )
        );

        const protectedBounds = getBounds([
            ...safeHeads,
            ...safePersons
        ]);

        const cropSize = getSafeCropSize(
            centerCrop,
            protectedBounds,
            ratio
        );

        bestCrop = findBestCrop({
            ...options,
            requiredPersons: safePersons,
            cropSize
        });
    }

    // Итоговые белые поля

    const borders = getBorders(
        bestCrop,
        width,
        height
    );

    const hasWhiteBorders = Object
        .values(borders)
        .some(value => value > 0);

    const intersection = getIntersection(
        bestCrop,
        {
            x: 0,
            y: 0,
            width,
            height
        }
    );

    const cropArea =
        bestCrop.width * bestCrop.height;

    return {
        centerCrop,

        smartCrop: bestCrop,

        hasWhiteBorders,

        borders,

        whiteBordersPercent:
            Math.max(
                0,
                1 - intersection / cropArea
            ) * 100,

        preservedAreaPercent:
            intersection /
            (width * height) * 100,

        warnings: getWarnings(
            bestCrop,
            primaryHeads,
            safeHeads,
            primaryPersons
        )
    };
};

module.exports = {
    getCenterCrop,
    getSmartCrop
};