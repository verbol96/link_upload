const normalizeInfo = info => String(info || '').trim().replace(/\s+/g, ' ').replace(/[.!]+$/, '').toLowerCase();

const hiddenDescriptions = new Set([
    'смс сообщение сгенерировано через web-сервис',
    'привязано к транспортировочной таре',
    'почтовое отправление было перемещено'
]);

export const filterEuroPostHistory = history => {
    const arrivalDays = new Set(history.filter(item =>
        /^почтовое отправление прибыло для выдачи в отделение\s*№/.test(normalizeInfo(item.info)) &&
        /^\d{4}-\d{2}-\d{2}/.test(item.created_at || '')
    ).map(item => item.created_at.slice(0, 10)));

    return history.filter(item => {
        const info = normalizeInfo(item.info);
        if (hiddenDescriptions.has(info)) return false;
        if (/^в пути на опс назначения\. id документа отгрузки(?:\s|$)/.test(info)) return false;
        return info !== 'почтовое отправление прибыло на опс выдачи' ||
            !arrivalDays.has(item.created_at?.slice(0, 10));
    });
};
