const axios = require('axios');

exports.check = async (req, res) => {
    const number = typeof req.body?.number === 'string'
        ? req.body.number.trim().toUpperCase() : '';
    if (!/^[A-Z0-9]{8,20}$/.test(number)) {
        return res.status(400).json({ message: 'Укажите корректный трек-номер Белпочты' });
    }

    try {
        // shortcut: публичный запрос сайта Белпочты; при изменении протокола обновить интеграцию.
        const { data } = await axios.post('https://api.belpost.by/api/v1/tracking', {
            number, show_order: true
        }, { timeout: 15000, maxRedirects: 0, maxContentLength: 2 * 1024 * 1024 });
        const track = data?.data?.find(item => item.number === number);
        if (!Array.isArray(track?.steps) || track.steps.some(step => !step || typeof step.event !== 'string')) {
            return res.status(502).json({ message: 'Белпочта вернула неизвестный формат ответа' });
        }
        const history = track.steps.map(step => ({
            event: step.event,
            date: typeof step.created_at === 'string' ? step.created_at : '',
            place: typeof step.place === 'string' ? step.place : '',
            index: typeof step.place_index === 'string' ? step.place_index : '',
            timestamp: Number.isFinite(step.timestamp) ? step.timestamp : 0
        })).sort((a, b) => b.timestamp - a.timestamp);
        return res.json({ number, history });
    } catch (error) {
        const limited = error.response?.status === 429;
        return res.status(limited ? 429 : 502).json({
            message: limited
                ? 'Белпочта ограничила запросы. Попробуйте позже'
                : 'Не удалось получить статусы Белпочты. Попробуйте позже'
        });
    }
};
