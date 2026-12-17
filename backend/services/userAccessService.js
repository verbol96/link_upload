const { User, Token, LogUser, sequelize } = require('../models/models');
const { normalizePhone } = require('./smsCodeService');

const ROLES = ['ADMIN', 'WORKER', 'PARTNER', 'USER'];
const PROFILE_FIELDS = ['FIO', 'typePost', 'postCode', 'city', 'adress', 'oblast', 'raion'];
const isStaff = user => user && ['ADMIN', 'WORKER'].includes(user.role);
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

function assertCanEdit(actor, target) {
    if (!actor) fail(401, 'Необходима авторизация');
    if (!target) fail(404, 'Пользователь не найден');
    if (actor.id === target.id || actor.role === 'ADMIN') return;
    if (actor.role === 'WORKER' && ['USER', 'PARTNER'].includes(target.role)) return;
    fail(403, 'Недостаточно прав');
}

function profileData(patch) {
    const result = {};
    for (const key of PROFILE_FIELDS) {
        if (patch[key] === undefined) continue;
        if (patch[key] !== null && (typeof patch[key] !== 'string' || patch[key].length > 255)) fail(400, `Некорректное поле ${key}`);
        result[key] = patch[key];
    }
    return result;
}

async function updateUser(actorId, targetId, patch, { selfOnly = false, staffOnly = false } = {}) {
    return sequelize.transaction(async transaction => {
        // Сериализуем смену ролей/удаление, включая проверку последнего ADMIN.
        await sequelize.query('SELECT pg_advisory_xact_lock(72419101)', { transaction });
        const actor = await User.findByPk(actorId, { transaction });
        const target = await User.findByPk(targetId, { transaction });
        assertCanEdit(actor, target);
        if (selfOnly && actor.id !== target.id) fail(403, 'Можно изменять только свой профиль');
        if (staffOnly && !isStaff(actor)) fail(403, 'Недостаточно прав');
        const fields = profileData(patch);
        if (patch.aboutUser !== undefined) {
            if (!isStaff(actor)) fail(403, 'Недостаточно прав');
            if (patch.aboutUser !== null && (typeof patch.aboutUser !== 'string' || patch.aboutUser.length > 255)) fail(400, 'Некорректное примечание');
            fields.aboutUser = patch.aboutUser;
        }
        if (patch.role !== undefined) {
            if (actor.role !== 'ADMIN') fail(403, 'Роль может изменять только ADMIN');
            if (!ROLES.includes(patch.role)) fail(400, 'Некорректная роль');
            if (target.role === 'ADMIN' && patch.role !== 'ADMIN') {
                if (actor.id === target.id) fail(403, 'Нельзя снять собственную роль ADMIN');
                if (await User.count({ where: { role: 'ADMIN' }, transaction }) <= 1) fail(409, 'Нельзя снять последнего ADMIN');
            }
            fields.role = patch.role;
        }
        if (patch.lastSettlementDate !== undefined && patch.lastSettlementDate !== target.lastSettlementDate) {
            if (actor.role !== 'ADMIN' && !(['PARTNER', 'WORKER'].includes(actor.role) && actor.id === target.id)) {
                fail(403, 'Можно изменять только дату собственного расчёта');
            }
            const date = patch.lastSettlementDate === '' ? null : patch.lastSettlementDate;
            if (date !== null) {
                if (!['PARTNER', 'WORKER'].includes(fields.role || target.role)) fail(400, 'Дата расчёта доступна только партнёрам и сотрудникам');
                if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000-')
                    || !Number.isFinite(Date.parse(`${date}T00:00:00Z`))
                    || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
                    fail(400, 'Некорректная дата расчёта');
                }
            }
            fields.lastSettlementDate = date;
        }
        if (patch.phone !== undefined && patch.phone !== target.phone) {
            if (actor.role !== 'ADMIN') fail(403, 'Номер входа может изменять только ADMIN');
            fields.phone = normalizePhone(patch.phone);
            const existing = await User.findOne({ where: { phone: fields.phone }, transaction });
            if (existing && existing.id !== target.id) fail(409, 'Номер уже используется');
        }
        const oldRole = target.role;
        const phoneChanged = fields.phone !== undefined && fields.phone !== target.phone;
        const roleChanged = fields.role !== undefined && fields.role !== target.role;
        await target.update(fields, { transaction });
        if (phoneChanged || roleChanged) {
            await Token.destroy({ where: { userId: target.id }, transaction });
            await LogUser.create({
                event: 'user_security_changed', eventType: 'info', phone: actor.phone,
                page: JSON.stringify({ actorId: actor.id, targetId: target.id, oldRole, role: target.role, phoneChanged })
            }, { transaction });
        }
        return target;
    });
}

async function deleteUser(actorId, targetId) {
    return sequelize.transaction(async transaction => {
        await sequelize.query('SELECT pg_advisory_xact_lock(72419101)', { transaction });
        const actor = await User.findByPk(actorId, { transaction });
        const target = await User.findByPk(targetId, { transaction });
        if (!actor) fail(401, 'Необходима авторизация');
        if (actor.role !== 'ADMIN') fail(403, 'Удалять пользователей может только ADMIN');
        if (!target) fail(404, 'Пользователь не найден');
        if (actor.id === target.id) fail(403, 'Нельзя удалить собственную учётную запись');
        if (target.role === 'ADMIN' && await User.count({ where: { role: 'ADMIN' }, transaction }) <= 1) {
            fail(409, 'Нельзя удалить последнего ADMIN');
        }
        await Token.destroy({ where: { userId: target.id }, transaction });
        await target.destroy({ transaction });
        return 1;
    });
}

function sendUserError(res, error) {
    const status = error.name === 'SequelizeUniqueConstraintError' ? 409 : error.status || 500;
    return res.status(status).json({ message: status === 500 ? 'Ошибка изменения пользователя' : error.message });
}

module.exports = { isStaff, assertCanEdit, profileData, updateUser, deleteUser, sendUserError };
