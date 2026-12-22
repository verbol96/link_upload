const {User, Token, Order, LogUser, sequelize} = require('../models/models')
const { Op } = require("sequelize");
const jwt = require('jsonwebtoken')
const { createHash, randomUUID } = require('node:crypto');
require('dotenv').config()
const {recalculateUserStats} = require('../services/orderService')

const moment = require('moment-timezone');
const smsCodes = require('../services/smsCodeService');
const { sendSms } = require('../services/smsService');
const { claimSentGifts } = require('../services/giftFulfillment');
const userAccess = require('../services/userAccessService');

const refreshCookie = 'refreshToken';
const refreshMaxAge = 10 * 24 * 60 * 60 * 1000;
const hashRefreshToken = token => createHash('sha256').update(token).digest('hex');
const cookieOptions = () => ({
    path: '/api/auth',
    httpOnly: true,
    secure: process.env.STATUS === 'release' || process.env.NODE_ENV === 'production',
    sameSite: 'strict'
});
const verifyRefresh = token => jwt.verify(token, process.env.REFRESH_KEY, { algorithms: ['HS256'] });
const storedRefresh = (token, claims) => claims.jti ? hashRefreshToken(token) : token;
const lockUser = (id, transaction) => User.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });

async function issueSession(user, transaction) {
    const claims = { id: user.id, phone: user.phone };
    const accessToken = jwt.sign(claims, process.env.ACCESS_KEY, { expiresIn: '15m' });
    const refreshToken = jwt.sign(claims, process.env.REFRESH_KEY, { expiresIn: '10d', jwtid: randomUUID() });
    await Token.create({ refreshToken: hashRefreshToken(refreshToken), userId: user.id }, { transaction });
    return { accessToken, refreshToken };
}

function sessionResponse(res, user, session) {
    res.set('Cache-Control', 'no-store');
    res.clearCookie(refreshCookie, { ...cookieOptions(), path: '/' });
    res.cookie(refreshCookie, session.refreshToken, { ...cookieOptions(), maxAge: refreshMaxAge });
    return res.json({ user, accessToken: session.accessToken });
}

function usesLocalSms(req) {
    if (req.app?.locals.localSms !== true
        || process.env.STATUS === 'release' || process.env.NODE_ENV === 'production') return false;

    const host = req.get('host') || '';
    const origin = req.get('origin');
    const fromLoopback = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)
        && (!origin || /^http:\/\/(localhost|127\.0\.0\.1):(3000|3001|3002|5173)$/i.test(origin));
    const lanOrigin = req.app.locals.localSmsLanOrigin;
    const fromLan = lanOrigin && origin === lanOrigin && host === `192.168.1.2:${process.env.PORT}`;
    if (!fromLoopback && !fromLan) {
        throw Object.assign(new Error('Локальный режим SMS доступен только с разрешённого адреса разработки'), { status: 403 });
    }
    return true;
}

const telemetryLimit = new Map();
let telemetryWindow = 0;
const internalEvents = new Set(['order_deleted', 'order_upload_notification_queued', 'user_security_changed', 'ep_status_reconciled']);

class authController {

    async requestSmsCode(req, res) {
        const startedAt = Date.now();
        try {
            const localSms = usesLocalSms(req);
            const result = await smsCodes.requestCode(req.body.phone, req.ip, { localSms });
            res.set('Server-Timing', `sms;dur=${Date.now() - startedAt}`);
            res.set('Cache-Control', 'no-store');
            return res.json(result);
        } catch (error) {
            res.set('Server-Timing', `sms;dur=${Date.now() - startedAt}`);
            if (error.retryAfter) res.set('Retry-After', String(error.retryAfter));
            return res.status(error.status || 500).json({
                message: error.status ? error.message : 'Ошибка отправки кода',
                retryAfter: error.retryAfter
            });
        }
    }

    async login(req, res) {
        try {
            const phone = smsCodes.verifyCode(req.body.phone, req.body.code, req.ip, { localSms: usesLocalSms(req) });
            const [user] = await User.findOrCreate({
                where: { phone },
                defaults: { phone, role: 'USER', FIO: '', adress: '', city: '', postCode: '', typePost: 'E' }
            });
            const session = await sequelize.transaction(async transaction => {
                const current = await lockUser(user.id, transaction);
                if (!current || current.phone !== phone) return null;
                if (!['+375333258247', '+375298832168', '+375333509124'].includes(phone)) {
                    await Token.destroy({ where: { userId: current.id }, transaction });
                }
                return { user: current, ...await issueSession(current, transaction) };
            });
            if (!session) return res.status(401).json({ message: 'Необходим повторный вход' });
            await claimSentGifts(phone).catch(error => console.error('Ошибка получения подарочных сертификатов:', error.message));
            return sessionResponse(res, session.user, session);
        } catch (error) {
            if (error.retryAfter) res.set('Retry-After', String(error.retryAfter));
            return res.status(error.status || 500).json({
                message: error.status ? error.message : 'Ошибка входа',
                retryAfter: error.retryAfter
            });
        }
    }

    async refresh(req, res) {
        const token = req.cookies?.[refreshCookie];
        let claims;
        try {
            claims = verifyRefresh(token);
        } catch {
            return res.status(401).json({ message: 'Необходим повторный вход' });
        }
        try {
            const session = await sequelize.transaction(async transaction => {
                const user = await lockUser(claims.id, transaction);
                if (!user || user.phone !== claims.phone || claims.exp <= Date.now() / 1000) return null;
                const count = await Token.destroy({
                    where: { userId: user.id, refreshToken: storedRefresh(token, claims) }, transaction
                });
                if (!count) return null;
                return { user, ...await issueSession(user, transaction) };
            });
            if (!session) return res.status(401).json({ message: 'Необходим повторный вход' });
            return sessionResponse(res, session.user, session);
        } catch {
            return res.status(503).json({ message: 'Не удалось обновить авторизацию' });
        }
    }

    async logout(req, res) {
        const token = req.cookies?.[refreshCookie];
        let claims;
        try {
            claims = verifyRefresh(token);
        } catch {
            // Истёкшую или недействительную cookie тоже удаляем в браузере.
        }
        try {
            const count = claims ? await sequelize.transaction(async transaction => {
                if (!await lockUser(claims.id, transaction)) return 0;
                return Token.destroy({
                    where: { userId: claims.id, refreshToken: storedRefresh(token, claims) }, transaction
                });
            }) : 0;
            res.set('Cache-Control', 'no-store');
            res.clearCookie(refreshCookie, cookieOptions());
            res.clearCookie(refreshCookie, { ...cookieOptions(), path: '/' });
            return res.json(count);
        } catch {
            return res.status(503).json({ message: 'Не удалось завершить сеанс' });
        }
    }

    async getUsers(req, res) {
        try {
            const users = await User.findAll({
                include: [{
                    model: Order,
                    attributes: ['price'],
                }],
            });
    
            const usersWithOrderInfo = users.map(user => {
                const orderCount = user.orders.length;
                const totalOrderSum = user.orders.reduce((sum, order) => {
                    const price = Number(order.price);
                    return sum + (isNaN(price) ? 0 : price);
                }, 0);
    
                return {
                    id: user.id,
                    phone: user.phone,
                    FIO: user.FIO,
                    typePost: user.typePost,
                    city: user.city,
                    adress: user.adress,
                    postCode: user.postCode,
                    oblast: user.oblast,
                    raion: user.raion,
                    role: user.role,
                    createdAt: user.createdAt,
                    orderCount,
                    totalOrderSum: Number(totalOrderSum.toFixed(2))
                };
            });
            return res.json(usersWithOrderInfo);
        } catch (error) {
            console.log(error);
            return res.status(500).json({error: error.message});
        }
    }
 
    async dataChange(req, res) {
        try {
            if (req.body.phone !== undefined && smsCodes.normalizePhone(req.body.phone) !== req.account.phone) {
                return res.status(403).json({ message: 'Можно изменять только свой профиль' });
            }
            await userAccess.updateUser(req.user.id, req.user.id, { FIO: req.body.FIO, lastSettlementDate: req.body.lastSettlementDate }, { selfOnly: true });
            return res.json([1]);
        } catch (error) { return userAccess.sendUserError(res, error); }
    }

    async users_changeData(req, res) {
        try {
            await userAccess.updateUser(req.user.id, req.body.id, req.body);
            return res.json([1]);
        } catch (error) { return userAccess.sendUserError(res, error); }
    }

    async usersDelete(req, res) {
        try {
            return res.json(await userAccess.deleteUser(req.user.id, req.params.id));
        } catch (error) { return userAccess.sendUserError(res, error); }
    }

    async whoAmI(req, res) {
        try {
            const user = await User.findByPk(req.user.id);
            if (!user) return res.status(401).json({ message: 'Необходим повторный вход' });
            return res.json(user);
        } catch (error) {
            return res.status(503).json({ message: 'Не удалось загрузить пользователя' });
        }
    }

    async sendSms(req, res) {
        try {
            const phone = smsCodes.normalizePhone(req.body.phone);
            if (typeof req.body.code !== 'string' || !req.body.code.trim() || req.body.code.length > 2000) {
                return res.status(400).json({ message: 'Некорректный текст SMS' });
            }
            return res.json(await sendSms(phone, req.body.code));
        } catch (error) {
            return res.status(error.status || 500).json({ message: error.status ? error.message : 'Ошибка отправки SMS' });
        }
    }

async setLogUser(req, res) {
    try {
        const { dataLog = {} } = req.body;
        if (!dataLog || typeof dataLog !== 'object' || Array.isArray(dataLog)
            || Buffer.byteLength(JSON.stringify(dataLog)) > 8192
            || (dataLog.event !== undefined && typeof dataLog.event !== 'string')
            || internalEvents.has(dataLog.event)) {
            return res.status(400).json({ message: 'Некорректное событие' });
        }
        const now = Date.now();
        if (now >= telemetryWindow) {
            telemetryLimit.clear();
            telemetryWindow = now + 60000;
        }
        const count = telemetryLimit.get(req.ip) || 0;
        if (count >= 120 || (!count && telemetryLimit.size >= 10000)) {
            return res.set('Retry-After', String(Math.ceil((telemetryWindow - now) / 1000)))
                .status(429).json({ message: 'Слишком много событий' });
        }
        telemetryLimit.set(req.ip, count + 1);


        const eventDate = dataLog.createdAt
            ? new Date(dataLog.createdAt)
            : new Date();

        const createdAt = Number.isFinite(eventDate.getTime())
            && eventDate.getTime() <= Date.now()
            ? eventDate
            : new Date();

        const log = await LogUser.create({
            phone: dataLog.phone || '0',
            surname: dataLog.surname || null,
            sessionId: dataLog.sessionId || null,
            event: dataLog.event || 'visit',
            eventType: dataLog.eventType || 'info',
            page: dataLog.page || null,
            orderId: dataLog.orderId || null,
            photosCount: dataLog.photosCount ?? null,
            format: dataLog.format || null,
            error: dataLog.error
                ? String(dataLog.error).slice(0, 2000)
                : null,
            appVersion: dataLog.appVersion || null,
            device: dataLog.device || 'unknown',
            browser: dataLog.browser || 'unknown',
            OS: dataLog.OS || 'unknown',
            screen: dataLog.screen || 'unknown',
            createdAt
        });

        return res.json({
            status: 'ok',
            id: log.id
        });

    } catch (error) {
        console.error('setLogUser error:', error);

        return res.status(500).json({
            message: 'Ошибка записи лога'
        });
    }
}

    async getLogUser(req, res) {
    // Вычисляем дату месяц назад
    const oneMonthAgo = moment().subtract(1, 'month').tz('Europe/Moscow').toDate();
    
    const data = await LogUser.findAll({
        where: {
        createdAt: {
            [Op.gte]: oneMonthAgo // createdAt >= дата месяц назад
        }
        },
        order: [['createdAt', 'DESC']] // сортировка от новых к старым
    });

    const moscowData = data.map(item => {
        const moscowTime = moment(item.createdAt).tz('Europe/Moscow');
        return {
        ...item.toJSON(),
        createdAt: moscowTime.format()
        };
    });

    return res.json(moscowData);
    }

    async deleteOldLogs(req,res){
        try{
            const date=new Date();
            date.setDate(date.getDate()-14);

            const deleted=await LogUser.destroy({
                where:{
                    createdAt:{
                        [Op.lt]:date
                    }
                }
            });

            return res.json({
                status:'ok',
                deleted
            });
        }catch(error){
            console.error('deleteOldLogs error:',error);
            return res.status(500).json({message:'Ошибка удаления старых логов'});
        }
    }

    async deleteLogSession(req,res){
    try{
        const{sessionId}=req.params;

        if(!sessionId){
            return res.status(400).json({message:'Не указан ID сессии'});
        }

        const deleted=await LogUser.destroy({
            where:{
                sessionId
            }
        });

        return res.json({
            status:'ok',
            deleted
        });
    }catch(error){
        console.error('deleteLogSession error:',error);
        return res.status(500).json({message:'Ошибка удаления сессии'});
    }
}

    async deleteAllLogs(req,res){
        try{
            const deleted=await LogUser.destroy({
                where:{}
            });

            return res.json({
                status:'ok',
                deleted
            });
        }catch(error){
            console.error('deleteAllLogs error:',error);
            return res.status(500).json({message:'Ошибка очистки логов'});
        }
    }
    
    async partners(req, res) {
        try {
            const [rows] = await sequelize.query(`
                SELECT u.id, u."FIO", u.phone, u.role, u."lastSettlementDate",
                       COUNT(o.id)::integer AS "orderCount",
                       COUNT(o."partnerReward")::integer AS "rewardCount",
                       COALESCE(SUM(o."partnerReward"), 0) AS balance,
                       COALESCE(SUM(CASE WHEN trim(o.price) ~ '^[+-]?[0-9]+([.,][0-9]+)?$'
                           THEN replace(trim(o.price), ',', '.')::numeric ELSE 0 END), 0) AS "orderSum"
                FROM users u
                LEFT JOIN orders o ON o."userId" = u.id
                    AND (u."lastSettlementDate" IS NULL OR
                         o."createdAt" >= (u."lastSettlementDate"::timestamp AT TIME ZONE 'Europe/Minsk'))
                WHERE u.role IN ('PARTNER', 'WORKER')
                GROUP BY u.id
                ORDER BY u."FIO", u.id
            `);
            return res.json(rows);
        } catch (error) {
            return res.status(500).json({ message: 'Не удалось загрузить расчёты партнёров' });
        }
    }

    async clients(req, res) {
        const {
            page = 1,
            limit = 100,
            search,
            sortBy,
            sortDir,
            role,
        } = req.query;

        const offset = (page - 1) * limit;

        // ============ WHERE ============
        const where = {};

        if (search) {
            where[Op.or] = [
                { FIO:       { [Op.iLike]: `%${search}%` } },
                { phone:     { [Op.iLike]: `%${search}%` } },
                { aboutUser: { [Op.iLike]: `%${search}%` } },
            ];
        }

        if (role && req.account.role !== 'ADMIN') {
            return res.status(403).json({ message: 'Фильтр по роли доступен только ADMIN' });
        }
        if (role) {
            where.role = role;
        }

        // ============ ORDER ============
        const order = [];
        if (sortBy && sortDir) {
            order.push([sortBy, sortDir.toUpperCase()]);
        } else {
            order.push(['createdAt', 'DESC']);
        }

        // ============ ЗАПРОС ============
        const { count, rows } = await User.findAndCountAll({
            where,
            limit: parseInt(limit),
            offset: parseInt(offset),
            attributes: {
                exclude: ['oblast', 'raion', 'updatedAt', ...(req.account.role === 'ADMIN' ? [] : ['role'])],
                include: [
                    ...(req.account.role === 'ADMIN' ? [[sequelize.literal(
                        '(SELECT balance::text FROM wallet_balances WHERE client_id = "user"."id")'
                    ), 'walletBalance']] : []),
                    [
                        sequelize.literal(`(
                            SELECT MAX("createdAt")
                            FROM "orders"
                            WHERE "orders"."userId" = "user"."id"
                        )`),
                        'lastOrderDate'
                    ]
                ]
            },
            order,
            logging: false,
        });

        // Форматируем дату
        const formattedRows = rows.map(user => {
            const data = user.toJSON();
            if (data.lastOrderDate) {
                data.lastOrderDate = new Date(data.lastOrderDate).toLocaleDateString('ru-RU');
            }
            return data;
        });

        res.json({
            data: formattedRows,
            total: count,
            page: parseInt(page),
            pageSize: parseInt(limit),
            totalPage: Math.ceil(count / limit),
        });
    }

    async clientUpdate(req, res) {
        try {
            const user = await userAccess.updateUser(req.user.id, req.params.id, req.body, { staffOnly: true });
            return res.json({ message: 'Данные обновлены', user });
        } catch (error) { return userAccess.sendUserError(res, error); }
    }

    async updateUsers(req,res)
    {
        try {
           const users = await User.findAll({ attributes: ['id'] });
  
            for (const user of users) {
                await recalculateUserStats(user.id); // ← ваша функция
            }
            res.json({ message: 'Данные обновлены' });
        } catch (error) {
            console.error('Ошибка обновления:', error);
            res.status(500).json({ message: 'Ошибка сервера' });
        }
    }

    async clientsToLowerCase(req, res) {
        try {
            
            const users = await User.findAll();
            let updatedCount = 0;
            
            // Обновляем каждого
            for (let user of users) {
                // Проверка на пустое или null значение
                if (user.FIO && typeof user.FIO === 'string' && user.FIO.trim() !== '') {
                    await user.update({
                        FIO: user.FIO.toLowerCase().trim()
                    });
                    updatedCount++;
                } else {
                    console.log(`Пропущен пользователь ${user.id}: пустое поле FIO`);
                }
            }
            
            res.json({ 
                message: `Обновлено ${updatedCount} из ${users.length} пользователей` 
            });
            
        } catch (error) {
            console.error('Ошибка:', error);
            res.status(500).json({ error: error.message });
        }
    }
    
}

module.exports = new authController()
