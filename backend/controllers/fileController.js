const { File, Order } = require('../models/models');
const storage = require('../services/fileService');
const { checkId, orderForEntry, photoOrder, tree, withStorageTransaction } = require('../services/orderFilesService');
const { isStaff } = require('../services/userAccessService');
const fs = require('fs');
const JSZip = require('jszip');
const sharp = require('sharp');
const moment = require('moment-timezone');
const { ROOT_FOLDER_ID, fail } = storage;

function fileError(res, error, message) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    console.error(message, error.message);
    return res.status(500).json({ message });
}

async function findEntry(id, transaction) {
    const file = await File.findByPk(checkId(id), { transaction });
    if (!file) fail(404, 'Файл или папка не найдены');
    return file;
}

function checkOwner(req, order) {
    if (!order || (!isStaff(req.account) && order.userId !== req.user.id)) {
        fail(403, 'Файл или папка не принадлежит вашему заказу');
    }
}

function downloadSize(value) {
    if (value === undefined) return 2 * 1024 * 1024 * 1024;
    const size = Number(value);
    if (!Number.isSafeInteger(size) || size <= 0) fail(400, 'Некорректный размер части');
    return Math.min(size, 2 * 1024 * 1024 * 1024);
}

async function downloadParts(file, maxSize) {
    const parts = [];
    let items = [];
    let size = 0;
    for (const item of await tree(file)) {
        if (item.entry.type === 'dir') continue;
        const bytes = Math.max(Number(item.entry.size) || 0, 0);
        if (size + bytes > maxSize && items.length) {
            parts.push(items);
            items = [];
            size = 0;
        }
        items.push(item);
        size += bytes;
    }
    if (items.length) parts.push(items);
    return parts;
}

class fileController {
    async createDir(req, res) {
        try {
            const { name, parent, orderId } = req.body;
            const result = await withStorageTransaction(async (transaction, stage) => {
                let order;
                let directory = '';
                if (parent) {
                    if (orderId !== undefined) fail(400, 'ID заказа нужен только для корневой папки');
                    const folder = await findEntry(parent, transaction);
                    directory = storage.directoryOf(folder);
                    if (!isStaff(req.account)) {
                        order = await orderForEntry(folder, transaction);
                        checkOwner(req, order);
                        if (order.status !== 0 || order.origin !== 'website') fail(409, 'Заказ закрыт для загрузки');
                    }
                } else if (orderId !== undefined) {
                    order = await Order.findByPk(checkId(orderId), { transaction, lock: transaction.LOCK.UPDATE });
                    checkOwner(req, order);
                    if (!isStaff(req.account) && (order.status !== 0 || order.origin !== 'website')) {
                        fail(409, 'Заказ закрыт для загрузки');
                    }
                    if (order.main_dir_id && order.main_dir_id !== ROOT_FOLDER_ID) {
                        const existing = await findEntry(order.main_dir_id, transaction);
                        if (existing.type !== 'dir' || existing.parent !== ROOT_FOLDER_ID
                            || (await orderForEntry(existing, transaction))?.id !== order.id) fail(409, 'Папка не принадлежит заказу');
                        storage.entryPath(existing);
                        return existing;
                    }
                } else if (!isStaff(req.account)) {
                    fail(403, 'Укажите свой заказ');
                }

                const siblings = await File.findAll({
                    where: { parent: parent || ROOT_FOLDER_ID }, attributes: ['name'], transaction
                });
                const created = storage.createdDir(name, directory, new Set(siblings.map(file => file.name)));
                stage({ restore: () => fs.rmdirSync(created.path), finish() {} });
                const folder = await File.create({
                    name: created.name, type: 'dir', path: directory, parent: parent || ROOT_FOLDER_ID, isDownload: false
                }, { transaction });
                if (!parent && order) await order.update({ main_dir_id: folder.id }, { transaction });
                return folder;
            });
            return res.json(result);
        } catch (error) {
            return fileError(res, error, 'Ошибка создания папки');
        }
    }

    async getFiles(req,res){
        try {
            let files1
            if(req.query.parent){
                 files1 = await File.findAll({where:{parent: req.query.parent}})
            }else{
                 files1 = await File.findAll({where: {parent: '00000000-0000-0000-0000-000000000000'}})
                 if(!files1) 
                 {
                    return res.json('нету файлов')
                 } 
            }

            const files = files1.map(order => {
                const moscowTime = moment(order.createdAt).tz('Europe/Moscow'); // Преобразование в Московскую временную зону
                return {
                  ...order.toJSON(),
                  createdAt: moscowTime.format() // Форматирование даты и времени в строку
                };
              });
            
            return res.json(files)
            
        } catch (error) {
            console.log(error)
            return res.status(500).json({message: "не получены файлы"})
        }
    }

    async getFilesAll(req,res){
        try {
            const files1 = await File.findAll()
            
            const files = files1.map(order => {
                const moscowTime = moment(order.createdAt).tz('Europe/Moscow'); // Преобразование в Московскую временную зону
                return {
                    ...order.toJSON(),
                    createdAt: moscowTime.format() // Форматирование даты и времени в строку
                };
            });
            
            return res.json(files)
            
        } catch (error) {
            console.log(error)
            return res.status(500).json({message: "не получены файлы"})
        }
    }

    async uploadFiles(req, res) {
        try {
            const file = req.files?.file;
            if (!file || Array.isArray(file) || !Buffer.isBuffer(file.data) || file.truncated
                || file.size <= 0 || file.data.length !== file.size) fail(400, 'Загрузите один непустой файл');
            const fileName = storage.safeName(req.body.fileName);
            const result = await withStorageTransaction(async (transaction, stage) => {
                const folder = await findEntry(req.body.parent, transaction);
                const order = await photoOrder(req.body.id, transaction);
                checkOwner(req, order);
                if ((await orderForEntry(folder, transaction))?.id !== order.id) {
                    fail(403, 'Папка и позиция относятся к разным заказам');
                }
                if (!isStaff(req.account) && (order.status !== 0 || order.origin !== 'website')) {
                    fail(409, 'Заказ закрыт для загрузки');
                }
                const directory = storage.directoryOf(folder);
                const siblings = await File.findAll({ where: { parent: folder.id }, attributes: ['name'], transaction });
                const saved = await storage.writeFile(directory, fileName, file.data, new Set(siblings.map(entry => entry.name)));
                stage({ restore: () => fs.unlinkSync(saved.path), finish() {} });
                return File.create({
                    name: saved.name, type: storage.fileType(saved.name),
                    size: file.size, path: directory, parent: folder.id, photoId: req.body.id
                }, { transaction });
            });
            return res.json(result);
        } catch (error) {
            return fileError(res, error, 'Ошибка загрузки');
        }
    }

    async deleteFile(req, res) {
        try {
            await withStorageTransaction(async (transaction, stage) => {
                const file = await findEntry(req.query.id, transaction);
                await orderForEntry(file, transaction);
                const files = (await tree(file, transaction)).map(item => item.entry);
                const ids = files.map(entry => entry.id);
                const linked = await Order.findAll({ where: { main_dir_id: ids }, transaction });
                if (linked.some(order => order.main_dir_id !== file.id) || linked.length > 1) {
                    fail(409, 'Папка содержит другой заказ');
                }
                for (const entry of files) storage.entryPath(entry, true);
                stage(storage.stageRemoval([file]));
                if (linked.length) await linked[0].update({ main_dir_id: null }, { transaction });
                await File.destroy({ where: { id: ids }, transaction });
            });
            return res.json({ message: 'Файл или папка удалены' });
        } catch (error) {
            return fileError(res, error, 'Ошибка удаления');
        }
    }

    async setDownloadStatus(req, res) {
        try {
            const { id } = req.params;
            const { isDownload } = req.body;

            if (typeof isDownload !== 'boolean') {
                return res.status(400).json({
                    message: 'isDownload должен быть boolean'
                });
            }

            const file = await File.findOne({
                where: { id }
            });

            if (!file) {
                return res.status(404).json({
                    message: 'файл не найден'
                });
            }

            if (file.type !== 'dir') {
                return res.status(400).json({
                    message: 'доступно только для папок'
                });
            }

            await file.update({ isDownload });

            return res.json({
                id: file.id,
                isDownload: file.isDownload
            });

        } catch (error) {
            console.error('setDownloadStatus error:', error);

            return res.status(500).json({
                message: 'ошибка изменения статуса'
            });
        }
    }

    async downloadFile(req, res) {
        try {
            const file = await findEntry(req.query.id);
            await orderForEntry(file);
            const maxSize = downloadSize(req.query.maxSize);
            const part = req.query.part === undefined ? 1 : Number(req.query.part);
            if (!Number.isSafeInteger(part) || part < 1) fail(400, 'Некорректный номер части');

            if (file.type !== 'dir') {
                storage.entryPath(file);
                await file.update({ isDownload: true });
                const fullPath = storage.entryPath(file);
                const fd = fs.openSync(fullPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
                const stream = fs.createReadStream(fullPath, { fd });
                res.setHeader('Content-Length', fs.fstatSync(fd).size);
                res.attachment(file.name);
                res.setHeader('Cache-Control', 'no-cache');
                stream.on('error', error => {
                    if (res.headersSent) res.destroy(error);
                    else {
                        res.removeHeader('Content-Length');
                        fileError(res, error, 'Ошибка чтения файла');
                    }
                });
                res.on('close', () => stream.destroy());
                return stream.pipe(res);
            }

            storage.entryPath(file);
            const parts = await downloadParts(file, maxSize);
            const entries = parts[part - 1];
            if (!entries) fail(400, 'Часть не найдена');
            const zip = new JSZip();
            for (const { entry, relativePath } of entries) {
                try {
                    const content = fs.readFileSync(storage.entryPath(entry), {
                        flag: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW
                    });
                    zip.file([relativePath, entry.name].filter(Boolean).join('/'), content);
                } catch (error) {
                    if (error.status !== 404) throw error;
                }
            }
            const content = await zip.generateAsync({ type: 'nodebuffer' });
            await file.update({ isDownload: true });
            res.attachment(`${file.name}_part${part}.zip`);
            res.setHeader('Cache-Control', 'no-cache');
            return res.send(content);
        } catch (error) {
            return fileError(res, error, 'Ошибка скачивания');
        }
    }

    async getDownloadParts(req, res) {
        try {
            const file = await findEntry(req.query.id);
            await orderForEntry(file);
            storage.entryPath(file);
            const maxSize = downloadSize(req.query.maxSize);
            const totalParts = file.type === 'dir' ? (await downloadParts(file, maxSize)).length : 1;
            return res.json({ totalParts });
        } catch (error) {
            return fileError(res, error, 'Ошибка подсчёта частей');
        }
    }

    async deleteFileAll(req, res) {
        try {
            await withStorageTransaction(async (transaction, stage) => {
                stage(storage.stageRemoval([], { all: true }));
                await Order.update({ main_dir_id: null }, { where: {}, transaction });
                await File.destroy({ where: {}, transaction });
            }, { purge: true });
            return res.json({ message: 'Облако очищено' });
        } catch (error) {
            return fileError(res, error, 'Ошибка очистки облака');
        }
    }

    async displayFile(req, res) {
        try {
            const file = await findEntry(req.query.id);
            if (file.type === 'dir') fail(404, 'Файл не найден');
            if (!isStaff(req.account)) {
                const order = await photoOrder(file.photoId);
                checkOwner(req, order);
                if ((await orderForEntry(file))?.id !== order.id) fail(403, 'Файл не принадлежит заказу');
            }
            const filePath = storage.entryPath(file);

            const size = req.query.size === 'large' ? 2000 : 200;

            const source = fs.readFileSync(filePath, { flag: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW });
            const data = await sharp(source)
                .rotate()
                .resize({
                    width: size,
                    height: size,
                    fit: 'inside',
                    withoutEnlargement: true
                })
                .jpeg({ quality: size === 200 ? 75 : 88 })
                .toBuffer();

            res.setHeader('Content-Type', 'image/jpeg');
            res.setHeader('Cache-Control', 'private, max-age=3600');
            res.setHeader('X-Preview-Size', String(size));

            return res.send(data);

        } catch (error) {
            return fileError(res, error, 'Не удалось создать миниатюру');
        }
    }

    async getFilesPhotosId(req, res) {
        try {
            const id = checkId(req.body.id);
            const staff = isStaff(req.account);
            const order = staff ? null : await photoOrder(id);
            if (!staff) checkOwner(req, order);
            const files = await File.findAll({ where: { photoId: id } });
            if (staff) return res.json(files);
            const owned = [];
            for (const file of files) {
                if ((await orderForEntry(file))?.id === order.id) owned.push(file);
            }
            return res.json(owned);
        } catch (error) {
            return fileError(res, error, 'Не удалось получить файлы');
        }
    }
}

module.exports = new fileController();
