const userAccess = require('../services/userAccessService');
const { normalizePartnerReward, mergedPartnerReward } = require('../services/partnerReward');
const {User, Order, Photo, Settings, LogUser, File} = require('../models/models')


const { Op } = require("sequelize");

const moment = require('moment-timezone');

const {recalculateUserStats} = require('../services/orderService')

const fs = require('fs/promises');

const path = require('path');

const { sequelize } = require('../models/models');

const {sendTelegramMessage, handleTelegramUpdate}=require('../services/telegram');
const storage = require('../services/fileService');
const { withStorageTransaction, removeOrderFiles, orderForEntry } = require('../services/orderFilesService');
const { checkoutEnabled, spendOnOrder, orderBonusPayment, orderBonusNotes, refundOrderBonuses } = require('../services/wallet');
const { readGiftPayload } = require('../services/giftFulfillment');
const { websitePrice } = require('../services/checkoutPrice');

require('dotenv').config()



//для объединения заказов

const pathExists = async (p) => {

    try {

        await fs.access(p);

        return true;

    } catch {

        return false;

    }

};



class orderController{




    async addOrder(req, res) {
        const {
            phone, FIO, typePost, firstClass, postCode, city, adress,
            oblast, raion, codeOutside, price, price_deliver, other,
            notes, photo, status, origin
        } = req.body;

        if (origin === 'website' && (typeof FIO !== 'string' || !/^\S+\s+\p{L}\S*\p{L}/u.test(FIO.trim()))) {
            return res.status(400).json({ message: 'Укажите фамилию и имя.' });
        }

        // === Расчёт даты отправки ===
        const dateSent = new Date();
        dateSent.setHours(0, 0, 0, 0);
        dateSent.setDate(dateSent.getDate() + 2);

        if (dateSent.getDay() === 0) {
            const isEuropePost = typePost === 'E' || typePost === 'E1';
            dateSent.setDate(dateSent.getDate() + (isEuropePost ? 2 : 1));
        } else if (
            dateSent.getDay() === 1 &&
            (typePost === 'E' || typePost === 'E1')
        ) {
            dateSent.setDate(dateSent.getDate() + 1);
        } else if (dateSent.getDay() === 6) {
            dateSent.setDate(dateSent.getDate() - 1);
        }

        // === Данные для сохранения в Users ===
        const userData = {
            FIO,
            typePost,
            postCode,
            city,
            adress,
            oblast,
            raion
        };

        // === Поиск или создание клиента ===
        let user = req.account;
        if (req.body.forClient === true) {
            if (!userAccess.isStaff(req.account)) return res.status(403).json({ message: 'Недостаточно прав' });
            if (typeof phone !== 'string' || !/^\+375\d{9}$/.test(phone)) {
                return res.status(400).json({ message: 'Некорректный номер телефона' });
            }
            [user] = await User.findOrCreate({ where: { phone }, defaults: { ...userData, role: 'USER' } });
            try { userAccess.assertCanEdit(req.account, user); }
            catch (error) { return userAccess.sendUserError(res, error); }
        }
        if (!user) return res.status(401).json({ message: 'Необходима авторизация' });

        // === Создание заказа ===
        const order = await Order.create({
            codeOutside: req.body.forClient === true ? codeOutside : '',
            price,
            price_deliver,
            other,
            notes: req.body.forClient === true ? notes : '',
            status: req.body.forClient === true ? status : 0,
            typePost,
            firstClass,
            postCode,
            city,
            adress,
            oblast,
            raion,
            FIO,
            phone,
            userId: user.id,
            origin: req.body.forClient === true ? origin : 'website',
            date_sent: dateSent
        });

        // === Сохранение фотографий заказа ===
        await Promise.all(
            photo.map(async el => {
                await Photo.create({
                    id: el.id,
                    type: el.type,
                    format: el.format,
                    amount: el.amount,
                    copies: el.copies,
                    paper: el.paper,
                    orderId: order.id
                });
            })
        );

        // === Обновление актуальных данных клиента ===
        // Только после успешного создания заказа и сохранения фотографий.
        // Не изменяем данные администратора или сотрудника.
        if (user.role === 'USER') {
            await User.update(userData, {
                where: { id: user.id }
            });
        }

        // === Получение созданного заказа ===
        let response = await Order.findOne({
            where: { id: order.id },
            include: [
                { model: User },
                { model: Photo }
            ]
        });

        if (response) {
            response = {
                ...response.toJSON(),
                createdAt: moment(response.createdAt)
                    .tz('Europe/Moscow')
                    .format()
            };
        }

        await recalculateUserStats(response.userId);

        return res.json(response);
    }




    async uploadCompleted(req, res) {
        try {
            const result = await sequelize.transaction(async transaction => {
                const order = await Order.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
                if (!order) throw Object.assign(new Error('Заказ не найден'), { status: 404 });
                if (!userAccess.isStaff(req.account) && order.userId !== req.user.id) {
                    throw Object.assign(new Error('Недостаточно прав'), { status: 403 });
                }
                const event = 'order_upload_notification_queued';
                const websiteCheckout = checkoutEnabled() && order.origin === 'website';
                if (await LogUser.findOne({ where: { event, orderId: order.id }, transaction })) {
                    return { spent: websiteCheckout ? await orderBonusPayment(order.id, transaction) : '0', price: order.price };
                }

                const photos = await Photo.findAll({ where: { orderId: order.id }, transaction });
                if (!order.main_dir_id || !photos.some(photo => photo.amount > 0)) {
                    throw Object.assign(new Error('Загрузка заказа не завершена'), { status: 409 });
                }

                const products = {};
                const names = { photo: 'Фото', holst: 'Холст', magnit: 'Магнит', poster: 'Постер' };
                for (const photo of photos) {
                    if (photo.amount > 0) {
                        const uploaded = await File.count({ where: { photoId: photo.id, type: { [Op.ne]: 'dir' } }, transaction });
                        if (uploaded < photo.amount) {
                            throw Object.assign(new Error('Загрузка заказа не завершена'), { status: 409 });
                        }
                    }
                    const key = `${names[photo.type] || photo.type || 'Товар'} ${photo.format || ''}`.trim();
                    products[key] = (products[key] || 0) + Number(photo.amount || 0) * Number(photo.copies || 1);
                }

                const limit = req.body?.bonusLimit;
                if (websiteCheckout && order.userId === req.user.id && order.status === 0 && order.isPayment === 'none' &&
                    typeof limit === 'string' && /^\d{1,11}$/.test(limit) && BigInt(limit) > 0n &&
                    !order.other?.toLowerCase().includes('переделать')) {
                    const gross = await websitePrice(photos, req.body?.giftPhotoId, transaction);
                    await order.update({ price: gross }, { transaction });
                    await spendOnOrder(order, BigInt(limit), transaction);
                    await recalculateUserStats(order.userId, transaction);
                }
                const spent = websiteCheckout ? await orderBonusPayment(order.id, transaction) : '0';
                // Блокировка заказа сериализует повторные запросы завершения.
                await LogUser.create({ event, eventType: 'info', orderId: order.id }, { transaction });
                return { notification: { order, products }, spent, price: order.price };
            });
            const { notification, spent, price } = result;
            if (notification && process.env.STATUS === 'release') {
                const { order, products } = notification;
                const escape = value => String(value).replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]);
                const total = (Number(order.price || 0) + Number(order.price_deliver || 0)).toFixed(2);
                await sendTelegramMessage([
                    `➕ <b>Новый заказ №${order.order_number}</b>`,
                    `👤 ${escape(order.FIO || '—')}`,
                    ...Object.entries(products).map(([name, amount]) => `▫️ ${escape(name)} — <b>${amount} шт.</b>`),
                    `💰 Итого: <b>${total} руб.</b>`
                ].join('\n'));
            }
            return res.json({ success: true, bonusSpent: spent, price });
        } catch (error) {
            if (error.status) return res.status(error.status).json({ message: error.message });
            console.error('Ошибка завершения загрузки заказа:', error);
            return res.status(500).json({ message: 'Ошибка завершения загрузки заказа' });
        }
    }

    async telegramWebhook(req,res){

        try{

            await handleTelegramUpdate(req.body);

            return res.sendStatus(200);

        }catch(error){

            console.error('Telegram webhook error:',error);

            return res.sendStatus(200);

        }

    }



    async updateUserAdress(req, res) {
        try {
            const user = await userAccess.updateUser(req.user.id, req.params.id, userAccess.profileData(req.body));
            return res.json(user);
        } catch (error) { return userAccess.sendUserError(res, error); }
    }

async getAll(req, res) {
    const orders = await Order.findAll({
        where: {
            createdAt: {
                [Op.gte]: new Date(
                    new Date().getFullYear(),
                    new Date().getMonth() - 2,
                    new Date().getDate()
                )
            }
        },
        include: [
            {
                model: User,
                attributes: [
                    'id', 'FIO', 'phone',
                    'orderCount', 'totalOrderSum',
                    'aboutUser', 'role'
                ]
            },
            {
                model: Photo
            }
        ]
    });

    const settings = await Settings.scope('catalog').findAll();

    const users = await User.findAll({
        attributes: [
            'id', 'FIO', 'phone',
            'role', 'orderCount', 'aboutUser'
        ]
    });

    const folderIds = [...new Set(
        orders
            .map(order => order.main_dir_id)
            .filter(Boolean)
    )];

    const folders = folderIds.length
        ? await File.findAll({
            where: {
                id: { [Op.in]: folderIds },
                type: 'dir'
            },
            attributes: ['id', 'name', 'isDownload'],
            raw: true
        })
        : [];

    const folderMap = new Map(
        folders.map(folder => [
            String(folder.id),
            { ...folder, size: 0 }
        ])
    );

    if (folders.length) {
        const tableName = sequelize
            .getQueryInterface()
            .queryGenerator
            .quoteTable(File.getTableName());

        const [sizes] = await sequelize.query(`
            WITH RECURSIVE tree AS (
                SELECT
                    id AS root_id,
                    id,
                    type,
                    size
                FROM ${tableName}
                WHERE id IN (:ids)

                UNION ALL

                SELECT
                    tree.root_id,
                    f.id,
                    f.type,
                    f.size
                FROM ${tableName} f
                INNER JOIN tree
                    ON f.parent = tree.id
                WHERE tree.type = 'dir'
            )
            SELECT
                root_id,
                COALESCE(
                    SUM(
                        CASE
                            WHEN type <> 'dir'
                            THEN COALESCE(size::numeric, 0)
                            ELSE 0
                        END
                    ),
                    0
                ) AS total_size
            FROM tree
            GROUP BY root_id
        `, {
            replacements: {
                ids: folders.map(folder => folder.id)
            }
        });

        sizes.forEach(item => {
            const folder = folderMap.get(
                String(item.root_id)
            );

            if (folder) {
                folder.size = Number(item.total_size) || 0;
            }
        });
    }

    const bonusNotes = await orderBonusNotes(orders.filter(order => order.origin === 'website').map(order => order.id));
    const moscowOrders = orders.map(order => ({
        ...order.toJSON(),
        bonusNote: bonusNotes.get(order.id),
        createdAt: moment(order.createdAt)
            .tz('Europe/Moscow')
            .format(),
        folder: folderMap.get(
            String(order.main_dir_id)
        ) || null
    }));

    return res.json({
        orders: moscowOrders,
        settings,
        users
    });
}



    async getAllNewStart(req,res){

        const settings = await Settings.scope('catalog').findAll()

        const users = await User.findAll({

          attributes: ['id', 'FIO', 'phone', 'role', 'city']

        });

        return res.json({settings, users})

    }



    async getAllNew(req,res){

        const orders = await Order.findAll({

            where: {

              status: [1,2,3,4]

            },

            include: [

              {

                model: User,

                attributes: ['id', 'FIO', 'phone', 'orderCount'] 

              },

              {

                model: Photo

              }

            ]

          });



        return res.json(orders)

    }



   async getAllArchive(req, res) {

      const {startArchive, endArchive} = req.query

      const now = moment().tz('Europe/Moscow');

      const startDate = now.clone().subtract(startArchive, 'months').startOf('month');

      const endDate = now.clone().subtract(endArchive, 'months').endOf('month');



      const orders = await Order.findAll({

        where: {

          createdAt: {

            [Op.between]: [startDate.toDate(), endDate.toDate()]

          }

        },

        include: [

          { model: User },

          { model: Photo }

        ]

      });



      const settings = await Settings.scope('catalog').findAll();

      const users = await User.findAll({

        attributes: { exclude: ['createdAt', 'updatedAt'] }

      });



      const bonusNotes = await orderBonusNotes(orders.filter(order => order.origin === 'website').map(order => order.id));
      const moscowOrders = orders.map(order => {

        const moscowTime = moment(order.createdAt).tz('Europe/Moscow');

        return {

          ...order.toJSON(),
          bonusNote: bonusNotes.get(order.id),

          createdAt: moscowTime.format()

        };

      });



      return res.json({ orders: moscowOrders, settings, users });

    }



    async getAllStat(req, res) {

        const orders = await Order.findAll({

            attributes: ['price', 'createdAt', 'phone', 'origin'],

            include: [

                {

                    model: User,

                    attributes: ['role'],

                    required: false, // LEFT JOIN — заказы без юзера тоже попадут

                },

            ],

        });



        // Разворачиваем role на верхний уровень, чтобы фронт видел order.role

        const flatOrders = orders.map(o => {

            const plain = o.get({ plain: true });

            return {

                price: plain.price,

                createdAt: plain.createdAt,

                phone: plain.phone,

                origin: plain.origin,

                role: plain.user?.role || null,

            };

        });



        return res.json({ orders: flatOrders });

    }

    async getOneUser(req,res){

        const { phone } = req.body;
        const staff = userAccess.isStaff(req.account);
        if (!staff && phone !== undefined && phone !== req.account.phone) {
            return res.status(403).json({ message: 'Недостаточно прав' });
        }
        if (staff && phone !== undefined && (typeof phone !== 'string' || !phone.trim())) {
            return res.status(400).json({ message: 'Некорректный номер телефона' });
        }

        const user = await User.findOne({
            where: staff && phone !== undefined ? { phone } : { id: req.user.id },
            attributes: {exclude: ['aboutUser']},

            include: [

                {

                    model: Order,

                    attributes: { 

                        exclude: ['notes'] // Исключаем только notes

                    },

                    include: [

                        {

                            model: Photo,

                        },

                    ], 

                }

            ]

        });

        if (!user) {
            return res.status(404).json({ message: 'Пользователь не найден' });
        }


            const moscowOrders = user.orders.map(order => {

              const moscowTime = moment(order.createdAt).tz('Europe/Moscow'); // Преобразование в Московскую временную зону

              return {

                ...order.toJSON(),

                createdAt: moscowTime.format() // Форматирование даты и времени в строку

              };

            });



        return res.json({user, orders: moscowOrders})

    }

async markProcessed(req, res) {
    try {
        const { folderId } = req.params;

        const order = await Order.findOne({
            where: { main_dir_id: folderId }
        });

        if (!order) {
            return res.json({
                success: true,
                updated: false
            });
        }

        const [updated] = await Order.update(
            { status: 2 },
            {
                where: {
                    id: order.id,
                    status: { [Op.in]: [0, 1] }
                }
            }
        );

        await File.update(
    { isDownload: true },
    { where: { id: folderId, type: 'dir' } }
);

        return res.json({
            success: true,
            updated: updated > 0,
            orderId: order.id,
            status: updated > 0 ? 2 : order.status
        });

    } catch (error) {
        console.error('Ошибка изменения статуса:', error);

        return res.status(500).json({
            message: 'Не удалось изменить статус заказа'
        });
    }
}

    async updateStatus(req, res) {
        const { status } = req.body;
        if (!(typeof status === 'number' && Number.isInteger(status) && status >= 0 && status <= 8)
            && !(typeof status === 'string' && /^[0-8]$/.test(status))) {
            return res.status(400).json({ message: 'Некорректный статус заказа' });
        }
        try {
            const result = await Order.update({ status: Number(status) }, { where: { id: req.params.id } });
            if (!result[0]) return res.status(404).json({ message: 'Заказ не найден' });
            return res.json(result);
        } catch (error) {
            console.error('Ошибка изменения статуса:', error);
            return res.status(500).json({ message: 'Ошибка изменения статуса заказа' });
        }
    }

    async updateOrder(req, res) {

        const { id } = req.params



        const {

            phone, FIO, typePost, firstClass, postCode,

            city, adress, oblast, raion, codeOutside,

            price, price_deliver, other, photo, notes,

            phoneUser, main_dir_id, origin,

            is_sms_error, is_sms_add, is_sms_send,

            is_sms_pay, date_sent

        } = req.body



        const transaction = await Order.sequelize.transaction()



        let oldUserId = null

        let targetUserId = null

        let savedPhotos = null

        let savedOrderId = null



        try {

            const order = await Order.findByPk(id, {

                transaction,

                lock: transaction.LOCK.UPDATE

            })



            if (!order) {

                await transaction.rollback()



                return res.status(404).json({

                    message: 'Заказ не найден'

                })

            }



            if (main_dir_id !== undefined && main_dir_id !== order.main_dir_id) {
                throw Object.assign(new Error('Папка привязывается при создании папки заказа'), { status: 403 });
            }
            const editsReward = req.body.partnerReward !== undefined;
            if (editsReward && !['PARTNER', 'WORKER'].includes(req.account.role)) {
                throw Object.assign(new Error('Вознаграждение могут менять партнёры и сотрудники в своих заказах'), { status: 403 });
            }
            if (editsReward || !userAccess.isStaff(req.account)) {
                if (order.userId !== req.user.id || (phoneUser !== undefined && phoneUser !== req.account.phone)) {
                    throw Object.assign(new Error('Недостаточно прав'), { status: 403 });
                }
                if (req.body.partnerReward !== undefined) {
                    const partnerReward = normalizePartnerReward(req.body.partnerReward);
                    await order.update({ partnerReward }, { transaction });
                }
                await transaction.commit();
                return res.json({ id: order.id, userId: order.userId, photos: null,
                    ...(req.body.partnerReward !== undefined ? { partnerReward: order.partnerReward } : {}) });
            }

            savedOrderId = order.id

            oldUserId = order.userId

            targetUserId = oldUserId



            // Меняем привязку клиента только при полном номере

            if (phoneUser !== undefined) {

                const currentUser = oldUserId

                    ? await User.findByPk(oldUserId, { transaction })

                    : null



                const currentPhone = currentUser?.phone || ''



                if (

                    phoneUser !== currentPhone &&

                    /^\+375\d{9}$/.test(phoneUser)

                ) {

                    let targetUser = await User.findOne({

                        where: { phone: phoneUser },

                        transaction

                    })



                    if (!targetUser) {

                        targetUser = await User.create({

                            phone: phoneUser,

                            FIO: FIO ?? order.FIO,

                            typePost: typePost ?? order.typePost,

                            postCode: postCode ?? order.postCode,

                            city: city ?? order.city,

                            adress: adress ?? order.adress,

                            oblast: oblast ?? order.oblast,

                            raion: raion ?? order.raion

                        }, { transaction })

                    }



                    userAccess.assertCanEdit(req.account, targetUser);
                    targetUserId = targetUser.id

                }

            }



            // Обновляем только переданные поля

            const fields = {

                phone, FIO, typePost, firstClass,

                postCode, city, adress, oblast, raion,

                codeOutside, price, price_deliver,

                other, notes, origin,

                is_sms_error, is_sms_add, is_sms_send,

                is_sms_pay, date_sent: date_sent === '' ? null : date_sent

            }



            const updateData = Object.fromEntries(

                Object.entries(fields).filter(

                    ([, value]) => value !== undefined

                )

            )



            updateData.userId = targetUserId



            if (order.origin === 'gift' && price !== undefined && Number(price) !== Number(order.price)) {
                const payment = await readGiftPayload(order.id, transaction);
                if (order.isPayment !== 'none' || payment.giftInvoice || payment.giftInvoiceUncertain || payment.giftPayment) {
                    throw Object.assign(new Error('Номинал сертификата нельзя изменить после выставления счёта'), { status: 409 });
                }
            }
            await order.update(updateData, { transaction })



            // Обработка фотографий

            if (photo !== undefined) {

                if (!Array.isArray(photo)) {

                    const error = new Error(

                        'Поле photo должно быть массивом'

                    )

                    error.status = 400

                    throw error

                }



                const existingPhotos = await Photo.findAll({

                    where: { orderId: id },

                    transaction

                })



                const savedPhotoIds = []

                const savedPhotoResults = []



                for (const item of photo) {

                    const photoData = {

                        type: item.type,

                        format: item.format,

                        amount: item.amount,

                        copies: item.copies,

                        paper: item.paper,

                        orderId: id

                    }



                    if (item.id && !existingPhotos.some(p => String(p.id) === String(item.id))) {
                    const error = new Error('Фотография не принадлежит этому заказу')
                    error.status = 400
                    throw error
                }
                if (item.id && savedPhotoIds.some(savedId => String(savedId) === String(item.id))) {
                    const error = new Error('Повторяющийся ID фотографии')
                    error.status = 400
                    throw error
                }

                let existingPhoto = null



                    // Сначала ищем по обычному ID

                    if (item.id) {

                        existingPhoto = existingPhotos.find(

                            p => String(p.id) === String(item.id)

                        )

                    }



                    // Если ID нет, ищем по постоянному clientId

                    if (!existingPhoto && item.clientId) {

                        existingPhoto = await Photo.findOne({

                            where: {

                                clientId: item.clientId,

                                orderId: id

                            },

                            transaction

                        })

                    }



                    let savedPhoto



                    if (existingPhoto) {

                        savedPhoto = await existingPhoto.update(

                            photoData,

                            { transaction }

                        )

                    } else {

                        savedPhoto = await Photo.create({

                            ...photoData,

                            ...(item.clientId

                                ? { clientId: item.clientId }

                                : {})

                        }, { transaction })

                    }



                    savedPhotoIds.push(savedPhoto.id)



savedPhotoResults.push({

    ...item,

    id: savedPhoto.id

})

                }



                // Удаляем фотографии, которых больше нет в заказе

                for (const existingPhoto of existingPhotos) {

                    if (!savedPhotoIds.some(

                        savedId =>

                            String(savedId) === String(existingPhoto.id)

                    )) {

                        await existingPhoto.destroy({

                            transaction

                        })

                    }

                }



                savedPhotos = savedPhotoResults

            }



            await transaction.commit()



        } catch (error) {

            if (!transaction.finished) {

                await transaction.rollback()

            }



            console.error('Ошибка обновления заказа:', error)



            return res.status(error.status || 500).json({

                message: error.status

                    ? error.message

                    : 'Ошибка обновления заказа'

            })

        }



        // Заказ уже успешно сохранён.

        // Ошибка статистики не должна превращать успех в HTTP 500.

        try {

            if (targetUserId) {

                await recalculateUserStats(targetUserId)

            }



            if (

                oldUserId &&

                String(oldUserId) !== String(targetUserId)

            ) {

                await recalculateUserStats(oldUserId)

            }

        } catch (error) {

            console.error(

                'Заказ сохранён, но ошибка пересчёта статистики:',

                error

            )

        }



        return res.json({

            id: savedOrderId,

            userId: targetUserId,

            photos: savedPhotos

        })

    }



async toJoinOrder(req, res) {
    const { id, idJoin, other, price } = req.body;

    let emptyJoinDir = null;
    const movedFolders = [];
    let committed = false;

    try {
        await withStorageTransaction(async (t) => {

            if (!id || !idJoin || id === idJoin) {
                throw Object.assign(new Error('Укажите два разных заказа'), { status: 400 });
            }
            const orders = await Order.findAll({
                where: { id: [id, idJoin] }, order: [['id', 'ASC']],
                transaction: t, lock: t.LOCK.UPDATE
            });
            const mainOrder = orders.find(order => order.id === id);
            const joinOrder = orders.find(order => order.id === idJoin);
            if (!mainOrder || !joinOrder) {
                throw Object.assign(new Error('Заказ не найден'), { status: 404 });
            }
            if ([mainOrder, joinOrder].some(order => order.origin === 'gift')) {
                throw Object.assign(new Error('Заказ на подарок оформляется отдельно'), { status: 409 });
            }
            if (checkoutEnabled() && (await orderBonusPayment(mainOrder.id, t) !== '0' || await orderBonusPayment(joinOrder.id, t) !== '0')) {
                throw Object.assign(new Error('Заказы с оплатой бонусами пока нельзя объединять'), { status: 409 });
            }
            if (mainOrder.userId !== joinOrder.userId) {
                for (const userId of new Set([mainOrder.userId, joinOrder.userId])) {
                    if (userId) userAccess.assertCanEdit(req.account, await User.findByPk(userId, { transaction: t }));
                }
            }
            const fields = { other, price };
            if (mainOrder.partnerReward != null || joinOrder.partnerReward != null) {
                const owner = mainOrder.userId === joinOrder.userId && mainOrder.userId
                    ? await User.findByPk(mainOrder.userId, { transaction: t }) : null;
                const reward = mergedPartnerReward(mainOrder, joinOrder, owner?.lastSettlementDate);
                if (reward !== undefined) fields.partnerReward = reward;
            }
            await mainOrder.update(fields, { transaction: t });

            const mainDir = await File.findByPk(mainOrder.main_dir_id, {
                transaction: t
            });

            const joinDir = await File.findByPk(joinOrder.main_dir_id, {
                transaction: t
            });

            // 3. Получаем все подпапки второго заказа

            const joinSubdirs = await File.findAll({
                where: {
                    parent: joinDir.id,
                    type: 'dir'
                },
                transaction: t
            });

            if (!mainDir || !joinDir || mainDir.id === joinDir.id
                || (await orderForEntry(mainDir, t))?.id !== id
                || (await orderForEntry(joinDir, t))?.id !== idJoin) {
                throw Object.assign(new Error('Папки не принадлежат заказам'), { status: 409 });
            }
            storage.entryPath(mainDir);
            storage.entryPath(joinDir);
            const mainPath = storage.directoryOf(mainDir);
            const joinPath = storage.directoryOf(joinDir);

            // 4. Переносим каждую подпапку

            for (const subdir of joinSubdirs) {

                // 4.1 Формируем новое имя и проверяем коллизии

                let newSubdirName = `${subdir.name}_${joinOrder.order_number}`;
                let counter = 1;

                while (
                    await pathExists(storage.resolvePath(mainPath, newSubdirName, { allowMissing: true, directoryEntry: true })) ||
                    await File.findOne({
                        where: {
                            parent: mainDir.id,
                            name: newSubdirName
                        },
                        transaction: t
                    })
                ) {
                    newSubdirName = `${joinOrder.order_number}_${subdir.name}(${counter})`;
                    counter++;
                }

                // 4.2 Физически перемещаем папку

                if (storage.relativeDirectory(subdir.path) !== joinPath) {
                    throw Object.assign(new Error('Подпапка не принадлежит заказу'), { status: 409 });
                }
                const physicalOldPath = storage.entryPath(subdir);
                const physicalNewPath = storage.resolvePath(mainPath, newSubdirName, { allowMissing: true, directoryEntry: true });
                await fs.rename(physicalOldPath, physicalNewPath);
                movedFolders.push([physicalNewPath, physicalOldPath]);

                // 4.3 Обновляем запись подпапки

                await subdir.update({
                    name: newSubdirName,
                    parent: mainDir.id,
                    path: mainPath
                }, {
                    transaction: t
                });

                // 4.4 Обновляем пути файлов внутри подпапки

                await File.update(
                    {
                        path: `${mainPath}/${newSubdirName}`
                    },
                    {
                        where: { parent: subdir.id },
                        transaction: t
                    }
                );
            }

            // 5. Проверяем, остались ли файлы второго заказа

            const remaining = await File.findAll({
                where: { parent: joinDir.id },
                transaction: t
            });

            if (remaining.length === 0) {
                emptyJoinDir = {
                    id: joinDir.id,
                    file: joinDir
                };
            } else {
                console.warn(
                    `В папке заказа ${joinOrder.order_number} осталось:`,
                    remaining.map(f => f.name)
                );
            }

            // 6. Перепривязываем фотографии

            await Photo.update(
                { orderId: id },
                {
                    where: { orderId: idJoin },
                    transaction: t
                }
            );

            // 7. Удаляем второй заказ

            await Order.destroy({
                where: { id: idJoin },
                transaction: t
            });
        });

        committed = true;
        // 8. Удаляем пустую папку после завершения транзакции

        if (emptyJoinDir) {
            try {
                await fs.rmdir(storage.entryPath(emptyJoinDir.file));

                await File.destroy({
                    where: { id: emptyJoinDir.id }
                });

            } catch (error) {
                console.warn(
                    'Не удалось удалить папку объединённого заказа:',
                    emptyJoinDir.id,
                    error.message
                );
            }
        }

        // 9. Пересчитываем статистику клиента

        const mainOrder = await Order.findByPk(id);

        if (mainOrder) {
            await recalculateUserStats(mainOrder.userId);
        }

        // 10. Возвращаем обновлённый заказ

        const updatedOrder = await Order.findByPk(id, {
            include: [Photo]
        });

        return res.json(updatedOrder);

    } catch (err) {
        if (!committed) {
            for (const [source, target] of movedFolders.reverse()) {
                try { await fs.rename(source, target); }
                catch (error) { console.error('Ошибка возврата папки заказа:', error.message); }
            }
        }
        if (err.status) return res.status(err.status).json({ message: err.message });
        console.error('toJoinOrder error:', err);

        return res.status(500).json({
            error: err.message
        });
    }
}




    async deleteOrder(req, res) {
        try {
            const order = await withStorageTransaction(async (transaction, stage) => {
                const current = await Order.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
                if (!current) throw Object.assign(new Error('Заказ не найден'), { status: 404 });
                // Личный кабинет использует те же ограничения и для аккаунтов сотрудников.
                if (req.body?.fromCabinet === true || !userAccess.isStaff(req.account)) {
                    if (current.userId !== req.user.id) {
                        throw Object.assign(new Error('Недостаточно прав'), { status: 403 });
                    }
                    if (![0, 8].includes(current.status)) {
                        throw Object.assign(new Error('Заказ в этом статусе удалить нельзя'), { status: 409 });
                    }
                }
                if (current.origin === 'gift') {
                    if (current.isPayment === 'cancelled') return current;
                    const payment = await readGiftPayload(current.id, transaction);
                    if (current.isPayment !== 'none' || payment.giftPayment || payment.giftInvoice || payment.giftInvoiceUncertain) {
                        throw Object.assign(new Error('По подарку уже выставлен счёт'), { status: 409 });
                    }
                    await current.update({ isPayment: 'cancelled' }, { transaction });
                    return current;
                }
                const keepFiles = req.body?.keepFiles === true
                    && req.body?.fromCabinet !== true && userAccess.isStaff(req.account);
                if (!keepFiles) await removeOrderFiles(current, transaction, stage);
                if (checkoutEnabled()) await refundOrderBonuses(current, transaction);
                await Order.destroy({ where: { id: current.id }, transaction });
                await Photo.destroy({ where: { orderId: current.id }, transaction });
                await LogUser.create({
                    event: 'order_deleted',
                    eventType: 'info',
                    sessionId: req.body?.sessionId || null,
                    orderId: String(current.order_number),
                    surname: current.FIO || null,
                    phone: req.account.phone,
                    page: req.user.id
                }, { transaction });
                return current;
            });
            return res.json(order);
        } catch (error) {
            if (error.status) return res.status(error.status).json({ message: error.message });
            console.error('Ошибка удаления заказа:', error);
            return res.status(500).json({ message: 'Ошибка удаления заказа' });
        }
    }

    async deleteUser(req, res) {
        try {
            return res.json(await userAccess.deleteUser(req.user.id, req.params.id));
        } catch (error) { return userAccess.sendUserError(res, error); }
    }

    //для изменения даты заказа

    async changeDataOrder(req,res){

      const id = req.params.id

      const {data} = req.body

      await Order.update({createdAt: data},

        {where: {id: id}})

      return res.json('')

    }



    async ordersUser(req, res) {

      const id = req.params.id;
      const staff = userAccess.isStaff(req.account);
      if (!staff && id !== req.user.id) return res.status(403).json({ message: 'Недостаточно прав' });

      const orders = await Order.findAll({
        where: { userId: id },
        ...(staff ? {} : { attributes: { exclude: ['notes'] } }),

        include: [{ model: Photo }],

        order: [['createdAt', 'DESC']]  // сортировка по дате, новые сверху

      });

      const bonusNotes = await orderBonusNotes(orders.filter(order => order.origin === 'website').map(order => order.id));
      return res.json(orders.map(order => ({ ...order.toJSON(), bonusNote: bonusNotes.get(order.id) })));

    }





    async changeAboutUser(req, res) {
        try {
            await userAccess.updateUser(req.user.id, req.params.id, { aboutUser: req.body.aboutUser }, { staffOnly: true });
            return res.json({ success: true });
        } catch (error) { return userAccess.sendUserError(res, error); }
    }



    async getMaterialStats(req, res) {

        try {

            const { months, from, to, startMonth, count } = req.query;



            let dateFilter = null;

            let endFilter = null;



            // ===== Приоритет 1: startMonth + count =====

            if (startMonth && count && count !== 'all') {

                const [y, m] = startMonth.split('-').map(Number);

                const countNum = Number(count);



                dateFilter = new Date(y, m - 1, 1);                 // 1-е число выбранного месяца

                endFilter = new Date(y, m - 1 + countNum, 0);        // последний день последнего месяца

                endFilter.setHours(23, 59, 59, 999);

            }

            // ===== Приоритет 2: startMonth без count (или all) =====

            else if (startMonth && (!count || count === 'all')) {

                const [y, m] = startMonth.split('-').map(Number);

                dateFilter = new Date(y, m - 1, 1);

                // без верхней границы — до сегодня

            }

            // ===== Приоритет 3: from / to =====

            else if (from) {

                dateFilter = new Date(from);

                if (to) {

                    endFilter = new Date(to);

                    endFilter.setHours(23, 59, 59, 999);

                }

            }

            // ===== Приоритет 4: months (легаси-пресеты) =====

            else if (months && months !== 'all') {

                const monthsNum = Number(months);

                if (!isNaN(monthsNum) && monthsNum > 0) {

                    dateFilter = new Date();

                    dateFilter.setMonth(dateFilter.getMonth() - monthsNum);

                }

            }



            // ===== УСЛОВИЕ ДЛЯ ORDER =====

            const orderWhere = {};

            if (dateFilter) {

                orderWhere.createdAt = { [Op.gte]: dateFilter };

            }

            if (endFilter) {

                orderWhere.createdAt = {

                    ...(orderWhere.createdAt || {}),

                    [Op.lte]: endFilter,

                };

            }



            // ===== ПРАЙС-ЛИСТ =====

            const settings = await Settings.scope('catalog').findAll();

            const priceMap = {};

            settings.forEach(s => {

                priceMap[s.title] = Number(s.price) || 0;

            });



            // ===== PHOTO + ORDER =====

            const photos = await Photo.findAll({

                include: [{

                    model: Order,

                    where: orderWhere,

                    attributes: ['id', 'createdAt', 'status'],

                    required: true,

                }],

            });



            // ===== ПОДСЧЁТ =====

            const stats = {

                totalPhotos: photos.length,

                totalAmount: 0,

                totalRevenue: 0,

                byFormat: {}, byFormatRevenue: {},

                byPaper: {}, byPaperRevenue: {},

                byType: {}, byTypeRevenue: {},

                byFormatPaper: {}, byFormatPaperRevenue: {},

            };



            photos.forEach(photo => {

                const qty = Number(photo.amount || 0) * Number(photo.copies || 1);

                const price = priceMap[photo.format] || 0;

                const revenue = qty * price;



                stats.totalAmount += qty;

                stats.totalRevenue += revenue;



                const fmt = photo.format || 'неизвестно';

                const paper = photo.paper || 'неизвестно';

                const type = photo.type || 'неизвестно';

                const fpKey = `${fmt}_${paper}`;



                stats.byFormat[fmt] = (stats.byFormat[fmt] || 0) + qty;

                stats.byPaper[paper] = (stats.byPaper[paper] || 0) + qty;

                stats.byType[type] = (stats.byType[type] || 0) + qty;

                stats.byFormatPaper[fpKey] = (stats.byFormatPaper[fpKey] || 0) + qty;



                stats.byFormatRevenue[fmt] = (stats.byFormatRevenue[fmt] || 0) + revenue;

                stats.byPaperRevenue[paper] = (stats.byPaperRevenue[paper] || 0) + revenue;

                stats.byTypeRevenue[type] = (stats.byTypeRevenue[type] || 0) + revenue;

                stats.byFormatPaperRevenue[fpKey] = (stats.byFormatPaperRevenue[fpKey] || 0) + revenue;

            });



            const toSortedArray = (obj) =>

                Object.entries(obj)

                    .map(([key, value]) => ({ key, value: Number(value.toFixed(2)) }))

                    .sort((a, b) => b.value - a.value);



            return res.json({

                period: {

                    from: dateFilter,

                    to: endFilter || new Date(),

                    months: count || (startMonth ? 'custom' : 'all'),

                },

                totalPhotos: stats.totalPhotos,

                totalAmount: stats.totalAmount,

                totalRevenue: Number(stats.totalRevenue.toFixed(2)),



                byFormat: toSortedArray(stats.byFormat),

                byPaper: toSortedArray(stats.byPaper),

                byType: toSortedArray(stats.byType),

                byFormatPaper: toSortedArray(stats.byFormatPaper),



                byFormatRevenue: toSortedArray(stats.byFormatRevenue),

                byPaperRevenue: toSortedArray(stats.byPaperRevenue),

                byTypeRevenue: toSortedArray(stats.byTypeRevenue),

                byFormatPaperRevenue: toSortedArray(stats.byFormatPaperRevenue),

            });



        } catch (err) {

            console.error('getMaterialStats error:', err);

            return res.status(500).json({ error: err.message });

        }

    }

}



module.exports = new orderController()
