import { filterEuroPostHistory } from './euroPostHistory';

const event = (info, date = '2026-12-04 15:34:00', status = 80) => ({
    info, created_at: date, status_to: { value: status, name: 'Статус' }
});

test('Из 15 событий примера остаются 9, как на сайте Европочты', () => {
    const keep = [
        event('Добрый день. Отправление не востребовано получателем.', '2026-12-11 05:25:56'),
        event('Отправление ожидает вручения. Срок хранения 7 дней.', '2026-12-10 12:01:08', 0),
        event('Почтовое отправление прибыло для выдачи в Отделение № 128 г. Брест.', '2026-12-04 15:34:00', 0),
        event('Почтовое отправление подготовлено в сортировочном пункте к доставке на ОПС назначения', '2026-12-04 14:49:48', 29),
        event('Почтовое отправление прибыло на сортировочный пункт'),
        event('Почтовое отправление подготовлено в ОПС к доставке на сортировочный пункт'),
        event('Оплачено на ОПС'),
        event('Почтовое отправление принято на ОПС'),
        event('Заявка на почтовое отправление зарегистрирована', '2026-12-01 13:33:49', 0)
    ];
    const hide = [
        event('СМС сообщение сгенерировано через WEB-сервис', '2026-12-09 05:28:03'),
        event('СМС сообщение сгенерировано через WEB-сервис', '2026-12-09 05:25:51'),
        event('Почтовое отправление прибыло на ОПС выдачи', '2026-12-04 15:33:57'),
        event('В пути на ОПС назначения. Id документа отгрузки 59069'),
        event('Почтовое отправление было перемещено'),
        event('Привязано к транспортировочной таре')
    ];
    expect(filterEuroPostHistory([...keep, ...hide])).toEqual(keep);
});

test('Прибытие сохраняется без подробного уведомления в тот же день', () => {
    const arrival = event('Почтовое отправление прибыло на ОПС выдачи');
    const otherDay = event('Почтовое отправление прибыло для выдачи в Отделение №128', '2026-12-05 10:00:00');
    expect(filterEuroPostHistory([arrival])).toEqual([arrival]);
    expect(filterEuroPostHistory([arrival, otherDay])).toEqual([arrival, otherDay]);
    const missingDate = { info: arrival.info };
    expect(filterEuroPostHistory([missingDate, { info: otherDay.info }])).toHaveLength(2);
});

test('Неизвестные события и предупреждения сохраняются независимо от кода статуса', () => {
    const rows = [event('Заявка зарегистрирована', undefined, 0), event('Отправление не востребовано', undefined, 80), event('Новый статус'), {}];
    expect(filterEuroPostHistory(rows)).toEqual(rows);
    expect(filterEuroPostHistory([event('  СМС   сообщение сгенерировано через WEB-сервис.  ')])).toHaveLength(0);
});
