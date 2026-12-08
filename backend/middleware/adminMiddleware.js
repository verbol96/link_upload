const { User } = require('../models/models');

module.exports = async (req, res, next) => {
    try {
        // Роли нет в access JWT; проверяем актуальную роль в БД.
        const user = await User.findByPk(req.user.id, { attributes: ['id', 'role'] });
        if (!user || user.role !== 'ADMIN') {
            return res.status(403).json({ message: 'Доступ только для ADMIN' });
        }
        return next();
    } catch (error) {
        return res.status(500).json({ message: 'Ошибка проверки прав доступа' });
    }
};
