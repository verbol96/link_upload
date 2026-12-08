const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSmsCodeService, normalizePhone } = require('../services/smsCodeService');
const PHONE = '+375291234567';
const IP = '127.0.0.1';
const minute = 60000;
function fixture(options = {}) {
    let time = 0;
    let sequence = 1234;
    const sent = [];
    const service = createSmsCodeService({ now: () => time, generate: () => String(sequence++),
        send: async (phone, text) => { sent.push({ phone, text }); }, ...options });
    return { service, sent, advance: ms => { time += ms; } };
}
const status = code => error => error.status === code;

test('Нормализация и проверка телефона выполняются на сервере', () => {
    assert.equal(normalizePhone('+375 (29) 123-45-67'), PHONE);
    for (const value of [null, {}, 375291234567, '+375001234567', '375291234567xyz', '1'.repeat(100)]) {
        assert.throws(() => normalizePhone(value), status(400));
    }
});

test('Код отправляется, не возвращается клиенту, привязан к телефону и одноразовый', async t => {
    const f = fixture(); t.after(f.service.close);
    const result = await f.service.requestCode(PHONE, IP);
    assert.deepEqual(result, { retryAfter: 60, expiresIn: 300 });
    assert.equal(f.sent[0].text, '1234 - код для подтверждения');
    assert.throws(() => f.service.verifyCode('+375331234567', '1234', IP), status(401));
    assert.throws(() => f.service.verifyCode(PHONE, 1234, IP), status(401));
    assert.equal(f.service.verifyCode(PHONE, '1234', IP), PHONE);
    assert.throws(() => f.service.verifyCode(PHONE, '1234', IP), status(401));
});

test('Срок действия кода начинается после подтверждения API отправки', async t => {
    let accept;
    const f = fixture({ send: () => new Promise(resolve => { accept = resolve; }) });
    t.after(f.service.close);
    const sent = f.service.requestCode(PHONE, IP);
    f.advance(10000);
    accept();
    await sent;
    f.advance(5 * minute - 1);
    assert.equal(f.service.verifyCode(PHONE, '1234', IP), PHONE);
});

test('Срок 5 минут, повторная отправка через 60 секунд, старый код недействителен', async t => {
    const f = fixture(); t.after(f.service.close);
    await f.service.requestCode(PHONE, IP);
    await assert.rejects(f.service.requestCode(PHONE, 'other-ip'), status(429));
    f.advance(minute);
    await f.service.requestCode(PHONE, IP);
    assert.throws(() => f.service.verifyCode(PHONE, '1234', IP), status(401));
    assert.equal(f.service.verifyCode(PHONE, '1235', IP), PHONE);
    f.advance(minute);
    await f.service.requestCode(PHONE, IP);
    f.advance(5 * minute);
    assert.throws(() => f.service.verifyCode(PHONE, '1236', IP), status(401));
});

test('Десять попыток на код, включая некорректные и отсутствующие значения', async t => {
    const f = fixture(); t.after(f.service.close);
    await f.service.requestCode(PHONE, IP);
    for (const value of ['', undefined, {}, ...Array(7).fill('0000')]) {
        assert.throws(() => f.service.verifyCode(PHONE, value, IP), status(401));
    }
    assert.throws(() => f.service.verifyCode(PHONE, '1234', 'different-ip'), status(429));
    f.advance(minute);
    await f.service.requestCode(PHONE, IP);
    assert.equal(f.service.verifyCode(PHONE, '1235', IP), PHONE);
});

test('Лимит проверок телефона не сбрасывается новым кодом или сменой IP', async t => {
    const f = fixture(); t.after(f.service.close);
    for (let i = 0; i < 30; i++) {
        assert.throws(() => f.service.verifyCode(PHONE, '0000', `ip-${i}`), status(401));
    }
    await f.service.requestCode(PHONE, IP);
    assert.throws(() => f.service.verifyCode(PHONE, '1234', IP), status(429));
});

test('Лимит проверок IP работает и для разных телефонов', t => {
    const f = fixture(); t.after(f.service.close);
    for (let i = 0; i < 200; i++) {
        assert.throws(() => f.service.verifyCode(`+37529${String(i).padStart(7, '0')}`, '0000', IP), status(401));
    }
    assert.throws(() => f.service.verifyCode(PHONE, '0000', IP), status(429));
});

test('Часовые лимиты: 5 SMS на телефон, 20 на IP; после окна разрешена отправка', async t => {
    const f = fixture(); t.after(f.service.close);
    for (let i = 0; i < 5; i++) { await f.service.requestCode(PHONE, `ip-${i}`); f.advance(minute); }
    await assert.rejects(f.service.requestCode(PHONE, 'new-ip'), status(429));
    for (let i = 0; i < 20; i++) await f.service.requestCode(`+37533${String(i).padStart(7, '0')}`, IP);
    await assert.rejects(f.service.requestCode('+375441234567', IP), status(429));
    f.advance(60 * minute);
    await f.service.requestCode(PHONE, IP);
});

test('Параллельная отправка резервирует лимит, код до ответа провайдера не работает', async t => {
    let finish;
    let sent = 0;
    const f = fixture({ send: () => { sent++; return new Promise(resolve => { finish = resolve; }); } });
    t.after(f.service.close);
    const pending = f.service.requestCode(PHONE, IP);
    await assert.rejects(f.service.requestCode(PHONE, IP), status(429));
    assert.throws(() => f.service.verifyCode(PHONE, '1234', IP), status(401));
    finish(); await pending;
    assert.equal(sent, 1);
    const results = await Promise.allSettled([
        Promise.resolve().then(() => f.service.verifyCode(PHONE, '1234', IP)),
        Promise.resolve().then(() => f.service.verifyCode(PHONE, '1234', IP))
    ]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
});

test('Сбой провайдера не активирует код и не сбрасывает лимиты', async t => {
    const f = fixture({ send: async () => { throw Object.assign(new Error('provider failed'), { status: 502 }); } });
    t.after(f.service.close);
    await assert.rejects(f.service.requestCode(PHONE, IP), status(502));
    assert.throws(() => f.service.verifyCode(PHONE, '1234', IP), status(401));
    await assert.rejects(f.service.requestCode(PHONE, IP), status(429));
});

test('Ограничение памяти не вытесняет действующие лимиты; просроченные записи освобождаются', async t => {
    const f = fixture({ maxRecords: 2 }); t.after(f.service.close);
    await f.service.requestCode(PHONE, IP);
    await assert.rejects(f.service.requestCode('+375331234567', IP), status(503));
    await assert.rejects(f.service.requestCode(PHONE, IP), status(429));
    f.advance(60 * minute);
    f.service.cleanup();
    await f.service.requestCode('+375331234567', IP);
});

test('Автоматическая очистка и перезапуск не сохраняют коды', async t => {
    const f = fixture({ maxRecords: 2, cleanupInterval: 5 }); t.after(f.service.close);
    await f.service.requestCode(PHONE, IP);
    f.advance(60 * minute);
    await new Promise(resolve => setTimeout(resolve, 20));
    await f.service.requestCode('+375331234567', IP);
    const restarted = fixture(); t.after(restarted.service.close);
    assert.throws(() => restarted.service.verifyCode(PHONE, '1234', IP), status(401));
});

test('Глобальная квота ограничивает отправки с разных IP', async t => {
    const f = fixture(); t.after(f.service.close);
    for (let i = 0; i < 200; i++) await f.service.requestCode(`+37529${String(i).padStart(7, '0')}`, `ip-${i}`);
    await assert.rejects(f.service.requestCode('+375441234567', 'new-ip'), status(429));
});

test('Заблокированный IP не заполняет память новыми номерами после исчерпания квоты', async t => {
    const f = fixture({ maxRecords: 30 }); t.after(f.service.close);
    for (let i = 0; i < 20; i++) await f.service.requestCode(`+37529${String(i).padStart(7, '0')}`, IP);
    for (let i = 20; i < 100; i++) {
        await assert.rejects(f.service.requestCode(`+37529${String(i).padStart(7, '0')}`, IP), status(429));
    }
    await f.service.requestCode('+375441234567', 'another-ip');
});

test('Повторная генерация не выдаёт тот же код, в том числе после его использования', async t => {
    const values = ['1234', '1234', '5678'];
    const f = fixture({ generate: () => values.shift() }); t.after(f.service.close);
    await f.service.requestCode(PHONE, IP);
    assert.equal(f.service.verifyCode(PHONE, '1234', IP), PHONE);
    f.advance(minute);
    await f.service.requestCode(PHONE, IP);
    assert.throws(() => f.service.verifyCode(PHONE, '1234', IP), status(401));
    assert.equal(f.service.verifyCode(PHONE, '5678', IP), PHONE);
});

test('Локальный код можно запрашивать сразу, проверять после исчерпания квот и использовать один раз', async t => {
    const f = fixture();
    t.after(f.service.close);
    const local = { localSms: true };
    for (let i = 0; i < 200; i++) {
        const number = i < 30 ? PHONE : `+37533${String(i).padStart(7, '0')}`;
        assert.throws(() => f.service.verifyCode(number, '0000', IP), status(401));
    }
    for (let i = 0; i < 6; i++) {
        const { devCode, retryAfter } = await f.service.requestCode(PHONE, IP, local);
        assert.equal(retryAfter, 0);
        for (let attempt = 0; attempt < 40; attempt++) {
            assert.throws(() => f.service.verifyCode(PHONE, '0000', IP, local), status(401));
        }
        assert.equal(f.service.verifyCode(PHONE, devCode, IP, local), PHONE);
        assert.throws(() => f.service.verifyCode(PHONE, devCode, IP, local), status(401));
    }
    assert.equal(f.sent.length, 0);
    const { devCode } = await f.service.requestCode(PHONE, IP, local);
    assert.throws(() => f.service.verifyCode(PHONE, devCode, 'other-ip'), status(429));
    const anotherPhone = '+375441234567';
    const anotherCode = await f.service.requestCode(anotherPhone, IP, local);
    assert.throws(() => f.service.verifyCode(anotherPhone, anotherCode.devCode, 'other-ip'), status(401));
    f.advance(5 * minute);
    assert.throws(() => f.service.verifyCode(PHONE, devCode, IP, local), status(401));
});
