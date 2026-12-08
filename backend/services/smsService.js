const axios = require('axios');
const REQUEST_TIMEOUT_MS = 15000;

async function sendSms(phone, message) {
    if (!process.env.TOKEN_SMS) {
        const error = new Error('Сервис SMS не настроен');
        error.status = 503;
        throw error;
    }
    const startedAt = Date.now();
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    let responseStatus;
    try {
        const { data, status } = await axios.post('https://app.sms.by/api/v1/sendQuickSMS', {
            token: process.env.TOKEN_SMS,
            alphaname_id: 4879,
            message,
            phone
        }, { timeout: REQUEST_TIMEOUT_MS, signal });
        responseStatus = status;
        const smsId = Number(data?.sms_id);
        if (!data || typeof data !== 'object' || data.error || data.errors || data.success === false || !Number.isSafeInteger(smsId) || smsId <= 0) {
            throw new Error('SMS rejected');
        }
        console.info('[sms.by] Принято провайдером', {
            smsId,
            elapsedMs: Date.now() - startedAt,
            at: new Date().toISOString()
        });
        return data;
    } catch (error) {
        // Ошибки Axios содержат запрос с токеном и текстом SMS.
        const status = error.response?.status ?? responseStatus;
        const reason = signal.aborted || error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT'
            ? 'timeout'
            : Number.isInteger(status) ? 'provider_response' : 'transport';
        console.warn('[sms.by] Отправка не подтверждена', {
            reason,
            status: Number.isInteger(status) ? status : undefined,
            elapsedMs: Date.now() - startedAt,
            at: new Date().toISOString()
        });
        const failure = new Error('Не удалось отправить SMS. Попробуйте позже.');
        failure.status = 502;
        throw failure;
    }
}

module.exports = { sendSms };
