const { File, Photo, Order, sequelize } = require('../models/models');
const storage = require('./fileService');
const { ROOT_FOLDER_ID, fail, safeName, relativeDirectory, directoryOf } = storage;

function checkId(id) {
    if (typeof id !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
        fail(400, 'Некорректный идентификатор');
    }
    return id;
}

function checkChild(file, parent) {
    if (relativeDirectory(file.path) !== directoryOf(parent)) fail(409, 'Папка и путь файла не совпадают');
    safeName(file.name);
}

async function orderForEntry(file, transaction) {
    const seen = new Set();
    while (file.parent !== ROOT_FOLDER_ID) {
        if (seen.has(file.id)) fail(409, 'Некорректная структура папок');
        seen.add(file.id);
        const parent = await File.findByPk(file.parent, { transaction });
        if (!parent) fail(409, 'Родительская папка не найдена');
        checkChild(file, parent);
        file = parent;
    }
    if (relativeDirectory(file.path) !== '') fail(409, 'Некорректный путь корневой папки');
    const aliases = await File.findAll({
        where: { parent: ROOT_FOLDER_ID, name: file.name }, attributes: ['id'], transaction, limit: 2
    });
    if (aliases.some(alias => alias.id !== file.id)) fail(409, 'Один путь используется несколькими записями');
    const orders = await Order.findAll({ where: { main_dir_id: file.id }, transaction, limit: 2 });
    if (orders.length > 1) fail(409, 'Папка связана с несколькими заказами');
    return orders[0];
}

async function photoOrder(photoId, transaction) {
    const photo = await Photo.findByPk(checkId(photoId), { transaction });
    if (!photo?.orderId) fail(404, 'Позиция заказа не найдена');
    const order = await Order.findByPk(photo.orderId, { transaction });
    if (!order) fail(404, 'Заказ не найден');
    return order;
}

async function tree(file, transaction) {
    const entries = [];
    const seen = new Set();
    async function visit(entry, relativePath) {
        if (seen.has(entry.id)) fail(409, 'Некорректная структура папок');
        seen.add(entry.id);
        safeName(entry.name);
        entries.push({ entry, relativePath });
        if (entry.type !== 'dir') return;
        const children = await File.findAll({ where: { parent: entry.id }, transaction });
        if (new Set(children.map(child => child.name)).size !== children.length) {
            fail(409, 'Один путь используется несколькими записями');
        }
        const childPath = entry.id === file.id ? '' : [relativePath, entry.name].filter(Boolean).join('/');
        for (const child of children) {
            checkChild(child, entry);
            await visit(child, childPath);
        }
    }
    await visit(file, '');
    return entries;
}

function lockStorage(transaction, purge = false) {
    return sequelize.query(purge
        ? 'SELECT pg_advisory_xact_lock(72419102)'
        : 'SELECT pg_advisory_xact_lock_shared(72419102)', { transaction });
}

async function withStorageTransaction(operation, { purge = false } = {}) {
    let staged;
    let result;
    try {
        result = await sequelize.transaction(async transaction => {
            // Полная очистка ждёт все записи, включая переносы из Telegram и черновиков.
            await lockStorage(transaction, purge);
            if (!purge) await sequelize.query('SELECT pg_advisory_xact_lock(72419103)', { transaction });
            return operation(transaction, files => { staged = files; });
        });
    } catch (error) {
        staged?.restore();
        throw error;
    }
    try {
        staged?.finish();
    } catch (error) {
        console.error('Не удалось очистить временную папку удаления:', error.message);
    }
    return result;
}

async function removeOrderFiles(order, transaction, stage) {
    const photos = await Photo.findAll({ where: { orderId: order.id }, transaction, attributes: ['id'] });
    const photoIds = new Set(photos.map(photo => photo.id));
    const linked = photoIds.size ? await File.findAll({ where: { photoId: [...photoIds] }, transaction, attributes: ['id'] }) : [];
    const folder = order.main_dir_id && await File.findByPk(order.main_dir_id, { transaction });
    if (!folder) {
        if (linked.length) fail(409, 'Файлы заказа не находятся в его папке');
        return;
    }
    if (folder.type !== 'dir' || folder.parent !== ROOT_FOLDER_ID
        || (await orderForEntry(folder, transaction))?.id !== order.id) fail(409, 'Папка не принадлежит заказу');

    const entries = (await tree(folder, transaction)).map(({ entry }) => entry);
    const ids = new Set(entries.map(entry => entry.id));
    if (linked.some(file => !ids.has(file.id)) || entries.some(entry => entry.photoId && !photoIds.has(entry.photoId))) {
        fail(409, 'В папке обнаружены файлы из другого заказа');
    }
    for (const entry of entries) storage.entryPath(entry, true);
    stage(storage.stageRemoval([folder]));
    await File.destroy({ where: { id: [...ids] }, transaction });
}

module.exports = { checkId, orderForEntry, photoOrder, tree, lockStorage, withStorageTransaction, removeOrderFiles };
