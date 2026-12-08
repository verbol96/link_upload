const { randomInt, randomBytes, createHmac, timingSafeEqual } = require('crypto');
const { sendSms } = require('./smsService');

const MINUTE = 60000;
const WINDOW = 60 * MINUTE;
const CODE_TTL = 5 * MINUTE;
const MAX_RECORDS = 10000;

function fail(status, message, retryAfter) {
    const error = new Error(message);
    Object.assign(error, { status, retryAfter });
    throw error;
}

function normalizePhone(value) {
    if (typeof value !== 'string' || value.length > 32 || /[^\d+()\s-]/.test(value)) {
        fail(400, 'Некорректный номер телефона');
    }
    const digits = value.replace(/\D/g, '');
    if (!/^375(?:25|29|33|44)\d{7}$/.test(digits)) fail(400, 'Некорректный номер телефона');
    return `+${digits}`;
}

function createSmsCodeService({ send = sendSms, now = Date.now,
    generate = () => String(randomInt(1000, 10000)), maxRecords = MAX_RECORDS,
    cleanupInterval = MINUTE } = {}) {
    const records = new Map();
    const pepper = randomBytes(32);
    let globalWindow = 0;
    let globalSends = 0;
    const digest = (phone, code) => createHmac('sha256', pepper).update(`${phone}:${code}`).digest();

    function cleanup() {
        const time = now();
        for (const [key, record] of records) {
            if (record.code && record.code.expiresAt <= time) record.code = null;
            if (record.expiresAt <= time && !record.pending) records.delete(key);
        }
    }
    const timer = setInterval(cleanup, cleanupInterval);
    timer.unref();

    function record(key) {
        let value = records.get(key);
        if (value && value.expiresAt <= now() && !value.pending) {
            records.delete(key);
            value = null;
        }
        if (!value) {
            if (records.size >= maxRecords) {
                cleanup();
                if (records.size >= maxRecords) fail(503, 'Сервис временно занят. Попробуйте позже.');
            }
            value = { expiresAt: now() + WINDOW, sends: 0, checks: 0, nextSendAt: 0, code: null, lastHash: null, pending: false };
            records.set(key, value);
        }
        return value;
    }
    function context(phoneValue, ip) {
        const phone = normalizePhone(phoneValue);
        // req.ip берётся Express из socket; заголовки клиента здесь не используются.
        if (typeof ip !== 'string' || !ip || ip.length > 64) fail(400, 'Не удалось определить адрес клиента');
        return { phone, ipKey: `ip:${ip}` };
    }
    function limited(until) {
        fail(429, 'Слишком много попыток. Попробуйте позже.', Math.max(1, Math.ceil((until - now()) / 1000)));
    }
    async function requestCode(phoneValue, ip, { localSms = false } = {}) {
        const { phone, ipKey } = context(phoneValue, ip);
        const time = now();
        let ipRecord;
        if (!localSms) {
            if (globalWindow <= time) { globalWindow = time + WINDOW; globalSends = 0; }
            if (globalSends >= 200) limited(globalWindow);
            ipRecord = record(ipKey);
            if (ipRecord.sends >= 20) limited(ipRecord.expiresAt);
        }
        const phoneRecord = record(`phone:${phone}`);
        if (phoneRecord.pending) limited(phoneRecord.nextSendAt);
        if (!localSms) {
            if (phoneRecord.nextSendAt > time) limited(phoneRecord.nextSendAt);
            if (phoneRecord.sends >= 5) limited(phoneRecord.expiresAt);

            // Резервируем лимиты до await, чтобы параллельные запросы не отправили несколько SMS.
            phoneRecord.sends++;
            ipRecord.sends++;
            globalSends++;
            phoneRecord.nextSendAt = time + MINUTE;
        }
        phoneRecord.pending = true;
        phoneRecord.code = null;
        try {
            let code, hash;
            for (let attempt = 0; attempt < 10; attempt++) {
                code = generate();
                hash = digest(phone, code);
                if (!phoneRecord.lastHash || !timingSafeEqual(hash, phoneRecord.lastHash)) break;
                hash = null;
            }
            if (!hash) fail(503, 'Не удалось создать новый код. Попробуйте позже.');
            if (!localSms) await send(phone, `${code} - код для подтверждения`);
            phoneRecord.lastHash = hash;
            phoneRecord.code = { hash, expiresAt: now() + CODE_TTL, attempts: 0, localSms };
            // Запрос мог завершиться на границе окна лимитов.
            phoneRecord.expiresAt = Math.max(phoneRecord.expiresAt, now() + CODE_TTL);
            const result = { retryAfter: localSms ? 0 : 60, expiresIn: 300 };
            if (localSms) result.devCode = code;
            return result;
        } finally {
            phoneRecord.pending = false;
        }
    }
    function verifyCode(phoneValue, value, ip, { localSms = false } = {}) {
        const { phone, ipKey } = context(phoneValue, ip);
        if (!localSms) {
            const ipRecord = record(ipKey);
            if (ipRecord.checks >= 200) limited(ipRecord.expiresAt);
            ipRecord.checks++;
        }
        const phoneRecord = record(`phone:${phone}`);
        if (!localSms) {
            if (phoneRecord.checks >= 30) limited(phoneRecord.expiresAt);
            phoneRecord.checks++;
        }
        if (phoneRecord.code && phoneRecord.code.expiresAt <= now()) phoneRecord.code = null;
        const code = phoneRecord.code;
        if (code && code.localSms === localSms && !phoneRecord.pending) {
            if (!localSms) {
                if (code.attempts >= 10) limited(code.expiresAt);
                code.attempts++;
            }
            if (typeof value === 'string' && /^\d{4}$/.test(value) && timingSafeEqual(code.hash, digest(phone, value))) {
                // Удаляем синхронно до любого запроса к БД: код одноразовый.
                phoneRecord.code = null;
                return phone;
            }
        }
        fail(401, 'Неверный или просроченный код');
    }
    return { requestCode, verifyCode, cleanup, close: () => clearInterval(timer) };
}

module.exports = { ...createSmsCodeService(), createSmsCodeService, normalizePhone };
