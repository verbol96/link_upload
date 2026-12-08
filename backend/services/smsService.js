const axios = require('axios');

async function sendSms(phone, message) {
    if (!process.env.TOKEN_SMS) {
        const error = new Error('Сервис SMS не настроен');
        error.status = 503;
        throw error;
    }
    try {
        const { data } = await axios.post('https://app.sms.by/api/v1/sendQuickSMS', {
            token: process.env.TOKEN_SMS,
            alphaname_id: 4879,
            message,
            phone
        }, { timeout: 15000 });
        const smsId = Number(data?.sms_id);
        if (!data || typeof data !== 'object' || data.error || data.errors || data.success === false || !Number.isSafeInteger(smsId) || smsId <= 0) {
            throw new Error('SMS rejected');
        }
        return data;
    } catch (error) {
        // Ошибки Axios содержат запрос с токеном и текстом SMS.
        const failure = new Error('Не удалось отправить SMS. Попробуйте позже.');
        failure.status = 502;
        throw failure;
    }
}

module.exports = { sendSms };
