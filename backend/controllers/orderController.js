const {User, Order, Photo, Settings, LogUser, SettingsEditor, Token, File} = require('../models/models')

const bcryptjs = require('bcryptjs')

const { Op, where } = require("sequelize");

const moment = require('moment-timezone');

const {recalculateUserStats} = require('../services/orderService')

const fs = require('fs/promises');

const path = require('path');

const { sequelize } = require('../models/models');

const {sendTelegramMessage, handleTelegramUpdate}=require('../services/telegram');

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
            notes, photo, auth, phoneUser, status, origin
        } = req.body;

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
        let user;

        if (auth) {
            user = await User.findOne({
                where: { phone: phoneUser }
            });

            if (!user) {
                return res.status(404).json({
                    message: 'Пользователь не найден'
                });
            }
        } else {
            user = await User.findOne({
                where: { phone }
            });

            if (!user) {
                user = await User.create({
                    phone,
                    ...userData
                });
            }
        }

        // === Создание заказа ===
        const order = await Order.create({
            codeOutside,
            price,
            price_deliver,
            other,
            notes,
            status,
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
            origin,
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

            const { id } = req.params;



            const order = await Order.findOne({

                where: { id },

                include: [

                    {

                        model: User,

                    },

                    {

                        model: Photo,

                    },

                ],

            });



            if (!order) {

                return res.status(404).json({ message: 'Заказ не найден' });

            }



            const productNames = {

                photo: 'Фото',

                holst: 'Холст',

                magnit: 'Магнит',

                poster: 'Постер'

            };



            const products = {};



            order.photos?.forEach(item => {

                const type = productNames[item.type] || item.type || 'Товар';

                const format = item.format || '';

                const key = `${type} ${format}`.trim();

                const amount = Number(item.amount || 0) * Number(item.copies || 1);



                if (products[key]) {

                    products[key] += amount;

                } else {

                    products[key] = amount;

                }

            });



            const totalPrice = (

                Number(order.price || 0) +

                Number(order.price_deliver || 0)

            ).toFixed(2);



            const productLines=Object.entries(products).map(([name,amount])=>{

                return `▫️ ${name} — <b>${amount} шт.</b>`;

            });



            const telegramMessage=[

                `➕ <b>Новый заказ №${order.order_number}</b>`,

                `👤 ${order.FIO||'—'}`,

                ...productLines,

                `💰 Итого: <b>${totalPrice} руб.</b>`

            ].join('\n');



            try {

                if(process.env.STATUS === 'release'){

                    await sendTelegramMessage(telegramMessage);

                }

            } catch (error) {

                console.error(`Telegram: не удалось отправить заказ №${order.order_number}`, error);

            }



            return res.json({ success: true });



        } catch (error) {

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



    async updateUserAdress(req,res){

       const id = req.params.id;

      const { FIO, typePost, postCode, city, adress, oblast } = req.body;



      await User.update(

          { FIO, typePost, postCode, city, adress, oblast },

          { where: { id } }

      );



      const updatedUser = await User.findByPk(id);

      return res.json(updatedUser.dataValues);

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

    const settings = await Settings.findAll();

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

    const moscowOrders = orders.map(order => ({
        ...order.toJSON(),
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

        const settings = await Settings.findAll()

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



      const settings = await Settings.findAll();

      const users = await User.findAll({

        attributes: { exclude: ['createdAt', 'updatedAt'] }

      });



      const moscowOrders = orders.map(order => {

        const moscowTime = moment(order.createdAt).tz('Europe/Moscow');

        return {

          ...order.toJSON(),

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

        const {phone} = req.body

        const user = await User.findOne({

            where: { phone: phone },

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

    async updateStatus(req,res){

        const id = req.params.id

        const {status} = req.body

        const order = await Order.update({status: status}, {where: {id:id}})

        return res.json(order)

    }



    async updateOrder(req, res) {

        const { id } = req.params



        const {

            phone, FIO, typePost, firstClass, postCode,

            city, adress, oblast, raion, codeOutside,

            price, price_deliver, other, photo, notes,

            phoneUser, main_dir_id, origin,

            is_sms_error, is_sms_add, is_sms_send,

            is_sms_pay, date_sent, isPayment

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



                    targetUserId = targetUser.id

                }

            }



            // Обновляем только переданные поля

            const fields = {

                phone, FIO, typePost, firstClass,

                postCode, city, adress, oblast, raion,

                codeOutside, price, price_deliver,

                other, notes, main_dir_id, origin,

                is_sms_error, is_sms_add, is_sms_send,

                is_sms_pay, date_sent, isPayment

            }



            const updateData = Object.fromEntries(

                Object.entries(fields).filter(

                    ([, value]) => value !== undefined

                )

            )



            updateData.userId = targetUserId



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

                message: error.status === 400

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
    const FILEPATH = process.env.FILEPATH;

    let emptyJoinDir = null;

    try {
        await sequelize.transaction(async (t) => {

            // 1. Обновляем заказ

            await Order.update(
                { other, price },
                { where: { id }, transaction: t }
            );

            // 2. Получаем заказы и их папки

            const mainOrder = await Order.findByPk(id, {
                transaction: t
            });

            const joinOrder = await Order.findByPk(idJoin, {
                transaction: t
            });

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

            const physicalMainDir = path.join(FILEPATH, mainDir.name);
            const physicalJoinDir = path.join(FILEPATH, joinDir.name);

            // 4. Переносим каждую подпапку

            for (const subdir of joinSubdirs) {

                // 4.1 Формируем новое имя и проверяем коллизии

                let newSubdirName = `${subdir.name}_${joinOrder.order_number}`;
                let counter = 1;

                while (
                    await pathExists(path.join(physicalMainDir, newSubdirName)) ||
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

                const physicalOldPath = path.join(
                    physicalJoinDir,
                    subdir.name
                );

                const physicalNewPath = path.join(
                    physicalMainDir,
                    newSubdirName
                );

                await fs.rename(physicalOldPath, physicalNewPath);

                // 4.3 Обновляем запись подпапки

                await subdir.update({
                    name: newSubdirName,
                    parent: mainDir.id,
                    path: mainDir.name
                }, {
                    transaction: t
                });

                // 4.4 Обновляем пути файлов внутри подпапки

                await File.update(
                    {
                        path: `${mainDir.name}/${newSubdirName}`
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
                    path: physicalJoinDir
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

        // 8. Удаляем пустую папку после завершения транзакции

        if (emptyJoinDir) {
            try {
                await fs.rmdir(emptyJoinDir.path);

                await File.destroy({
                    where: { id: emptyJoinDir.id }
                });

            } catch (error) {
                console.warn(
                    'Не удалось удалить папку объединённого заказа:',
                    emptyJoinDir.path,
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
        console.error('toJoinOrder error:', err);

        return res.status(500).json({
            error: err.message
        });
    }
}




    async deleteOrder(req,res){
        try{
            const id=req.params.id;
            const order=await Order.findOne({where:{id}});
            if(!order)return res.status(404).json({message:"Заказ не найден"});
            await Order.destroy({where:{id}});
            await Photo.destroy({where:{orderId:id}});
    await LogUser.create({
        event:'order_deleted',
        eventType:'info',
        sessionId:req.body?.sessionId||null,
        orderId:String(order.order_number),
        surname:order.FIO||null,
        phone:order.phone||'0'
    });
            return res.json(order);
        }catch(error){
            console.error("deleteOrder error:",error);
            return res.status(500).json({message:"Ошибка удаления заказа"});
        }
    }




    async deleteUser(req,res){

        const id = req.params.id

        await Adress.destroy({where:{userId: id}})

        const user = await User.destroy({where: {id: id}})

        return res.json(user)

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

      const orders = await Order.findAll({

        where: { userId: id },

        include: [{ model: Photo }],

        order: [['createdAt', 'DESC']]  // сортировка по дате, новые сверху

      });

      return res.json(orders);

    }





    async changeAboutUser(req, res) {

      try {

        const id = req.params.id;

        const {aboutUser}  = req.body;

        const [updated] = await User.update(

          { aboutUser },

          { where: { id: id } }

        );



        if (updated === 0) {

          return res.status(404).json({ error: 'Пользователь не найден' });

        }



        return res.json({ success: true });

      } catch (error) {

        return res.status(500).json({ error: error.message });

      }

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

            const settings = await Settings.findAll();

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
