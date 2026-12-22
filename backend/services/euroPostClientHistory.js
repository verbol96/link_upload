function clientEvent(item) {
    const info = String(item?.info || '').trim().replace(/\s+/g, ' ');
    if (/^(?:смс сообщение сгенерировано|привязано к транспортировочной таре|почтовое отправление было перемещено|в пути на опс назначения\. id документа|оплачено на опс)/i.test(info)) return null;

    const branch = /отделение\s*№\s*(\d{1,8})/i.exec(info)?.[1];
    let event = String(item?.status_to?.name || '').trim().slice(0, 100);
    if (/не востребовано/i.test(info)) event = 'Получатель не забрал отправление';
    else if (/ожидает вручения|прибыло для выдачи|прибыло на опс выдачи/i.test(info)) event = 'Готово к выдаче';
    else if (/подготовлено .*к доставке/i.test(info)) event = 'В пути';
    else if (/прибыло на сортировочный пункт/i.test(info)) event = 'В сортировочном центре';
    else if (/принято на опс/i.test(info)) event = 'Принято Европочтой';
    else if (/заявка .* зарегистрирована/i.test(info)) event = 'Отправление оформлено';

    const date = typeof item?.created_at === 'string' && /^\d{4}-\d{2}-\d{2}/.test(item.created_at)
        ? item.created_at.slice(0, 19) : '';
    return event ? { date, event, place: branch ? `Отделение № ${branch}` : '' } : null;
}

function euroPostClientHistory(items) {
    const history = items.map(clientEvent).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
    const pickupDays = new Set(history.filter(item => item.event === 'Готово к выдаче' && item.place)
        .map(item => item.date.slice(0, 10)));
    return history.filter((item, index) => {
        if (item.event === 'Готово к выдаче' && !item.place && pickupDays.has(item.date.slice(0, 10))) return false;
        const previous = history[index - 1];
        return !previous || previous.event !== item.event || previous.date !== item.date || previous.place !== item.place;
    });
}

module.exports = { euroPostClientHistory };
