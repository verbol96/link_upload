const { Settings, SettingEditor, sequelize } = require('../models/models');
const { backupModels, createDatabaseBackup } = require('../services/databaseBackup');
const { rangeDate } = require('../services/expenseValues');

require('dotenv').config()

const magnetPromptId = 'c492e15b-759a-4bb3-9eb3-6813f0e2b665';

class settingsController{
   
    async getAll(req,res){
        const settings = await Settings.scope('catalog').findAll({ attributes: ['id', 'type', 'title', 'name', 'price', 'createdAt', 'updatedAt'] })
        return res.json(settings)
    }

    async getMagnetPrompt(req, res) {
        res.set('Cache-Control', 'no-store');
        try {
            const setting = await Settings.findByPk(magnetPromptId, { attributes: ['name'] });
            return res.json({ enabled: setting?.name !== 'disabled' });
        } catch (error) {
            console.error('Ошибка чтения настройки подарочного магнита:', error.message);
            return res.status(500).json({ message: 'Не удалось получить настройку подарка' });
        }
    }

    async setMagnetPrompt(req, res) {
        const enabled = req.body?.enabled;
        if (typeof enabled !== 'boolean') return res.status(400).json({ message: 'Укажите состояние переключателя' });
        try {
            await Settings.upsert({
                id: magnetPromptId,
                type: 'feature',
                title: 'free_magnet_prompt',
                name: enabled ? 'enabled' : 'disabled',
                price: null
            });
            return res.json({ enabled });
        } catch (error) {
            console.error('Ошибка сохранения настройки подарочного магнита:', error.message);
            return res.status(500).json({ message: 'Не удалось сохранить настройку подарка' });
        }
    }

    async delete(req,res){
        const id = req.params.id
        await Settings.destroy({where: {id: id}})
        return res.json('done!')
    }

    async update(req,res){
        const {title, value} = req.body
        const note = await Settings.update({value: value}, {where: {title:title}})
        return res.json(note)
    }

    async add(req,res){
        const {type, title, name, price} = req.body
        const responce = await Settings.create({type, title, name, price})
        return res.json(responce)
    }

    // Сделать бэкап всех таблиц
    async getCopyBD(req, res) {
        try {
            const data = await createDatabaseBackup();
            return res.attachment('DB.json').json(data);

        } catch (error) {
            console.error('Ошибка создания бэкапа:', error);

            return res.status(500).json({
                message: 'Ошибка создания бэкапа'
            });
        }
    }
        
    // Очистить все таблицы и восстановить бэкап
    async setCopyDB(req, res) {
        try {
            const data = req.body.file;

            if (!data || typeof data !== 'object' || Array.isArray(data)) {
                return res.status(400).json({
                    message: 'Некорректный файл бэкапа'
                });
            }

            // Порядок восстановления:
            // от родительских таблиц к дочерним
            const models = backupModels;

            // Проверка обязательных таблиц
            const required = [
                'user',
                'order',
                'photo',
                'file',
                'token',
                'settings',
                'settingEditor',
                'expense',
                'logUser'
            ];

            for (const key of required) {
                if (!Array.isArray(data[key])) {
                    return res.status(400).json({
                        message: `В бэкапе отсутствует таблица ${key}`
                    });
                }
            }

            // Проверка формата всех переданных таблиц
            for (const [key] of models) {
                if (data[key] !== undefined && !Array.isArray(data[key])) {
                    return res.status(400).json({
                        message: `Некорректные данные таблицы ${key}`
                    });
                }
            }

            await sequelize.transaction(async (transaction) => {

                await sequelize.query('SELECT pg_advisory_xact_lock(72419102)', { transaction });
                for (const [key, model] of models) {
                    if (key.startsWith('wallet') && data[key] === undefined && await model.count({ transaction })) {
                        throw Object.assign(new Error('В копии отсутствует история бонусов и подарков'), { status: 409 });
                    }
                }

                // 1. Очистка таблиц
                // От дочерних к родительским
                for (const [, model] of [...models].reverse()) {
                    await model.destroy({
                        where: {},
                        transaction
                    });
                }

                // 2. Восстановление таблиц
                // От родительских к дочерним
                for (const [key, model] of models) {
                    const rows = key === 'expense'
                        ? (data[key] || []).map(row => !row.expenseDate && row.createdAt
                            ? { ...row, expenseDate: rangeDate(row.createdAt) }
                            : row)
                        : data[key] || [];

                    if (!rows.length) continue;

                    // Восстанавливаем порциями по 1000 записей
                    for (let i = 0; i < rows.length; i += 1000) {
                        await model.bulkCreate(
                            rows.slice(i, i + 1000),
                            {
                                transaction,
                                validate: true
                            }
                        );
                    }
                }

                // 3. Восстановление счётчика номеров заказов
                await sequelize.query(`
                    SELECT setval(
                        pg_get_serial_sequence('"orders"', 'order_number'),
                        COALESCE(MAX("order_number"), 1),
                        MAX("order_number") IS NOT NULL
                    )
                    FROM "orders";
                `, { transaction });
            });

            return res.json('everything is okey');

        } catch (error) {
            if (error.status === 409) return res.status(409).json({ message: error.message });
            console.error('Ошибка восстановления БД:', error);

            return res.status(500).json({
                message: 'Ошибка восстановления БД'
            });
        }
    }


    async getSettingEditor(req,res){
        const settings = await SettingEditor.findAll()
        return res.json(settings)
    }

    async deleteSettingEditor(req,res){
        const name = req.params.name
        const settings = await SettingEditor.destroy({where:{name}})
        return res.json(settings)
    }

    async changeSettingEditor(req, res) {
        const { name, width, height, top, bottom, left, right } = req.body;
        let frame = await SettingEditor.findOne({ where: { name } });
    
        if (frame) {
            const response = await SettingEditor.update({ width, height, top, bottom, left, right }, { where: { name } });
            return res.json(response);
        } else {
            const response = await SettingEditor.create({ name, width, height, top, bottom, left, right });
            return res.json(response);
        }
    }

    async saveFormat(req, res) {
        const { id, name, width, height, top, bottom, left, right, widthList, heightList, isShow } = req.body;

        if (id) {
            // Обновление
            await SettingEditor.update(
                { name, width, height, top, bottom, left, right, widthList, heightList, isShow },
                { where: { id } }
            );
            const updated = await SettingEditor.findByPk(id);
            return res.json(updated);
        } else {
            // Создание — БД сама поставит id
            const created = await SettingEditor.create({
                name, width, height, top, bottom, left, right, widthList, heightList, isShow
            });
            return res.json(created);
        }
    }

    async deleteFormat(req, res) {
        const id = req.params.id
        const settings = await SettingEditor.destroy({where:{id}})
        return res.json(settings)
    }
    

    async changePriceDel(req,res){
        const {title, price} = req.body
        await Settings.update(
            { price }, 
            { where: { title, type: 'deliver' } } 
        );
        return res.json('ok')
    }

}

module.exports = new settingsController()
