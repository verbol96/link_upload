const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const id = suffix => `12345678-1234-1234-1234-${String(suffix).padStart(12, '0')}`;

function load(file, dependencies, env = {}) {
    const filename = path.join(__dirname, '..', file);
    const module = { exports: {} };
    const relativeRequire = createRequire(filename);
    vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
        module, Buffer, process: { env },
        require: name => dependencies[name] || relativeRequire(name),
        console: { error() {} }
    });
    return module.exports;
}

function fixture(t) {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'link-file-test-'));
    const root = path.join(temp, 'files');
    fs.mkdirSync(root);
    t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
    const storage = load('services/fileService.js', { dotenv: { config() {} } }, { FILEPATH: root });
    const files = [];
    const orders = [
        { id: id(1), userId: id(100), status: 0, origin: 'website', async update(data) { Object.assign(this, data); } },
        { id: id(2), userId: id(200), status: 0, origin: 'website', async update(data) { Object.assign(this, data); } }
    ];
    const photos = [{ id: id(3), orderId: id(1) }, { id: id(4), orderId: id(2) }];
    const filter = (items, where) => items.filter(item => Object.entries(where).every(([key, value]) =>
        Array.isArray(value) ? value.includes(item[key]) : item[key] === value));
    const models = {
        sequelize: {
            transaction: fn => fn({ LOCK: { UPDATE: 'update' } }),
            async query(sql) { assert.match(sql, /pg_advisory_xact_lock/); }
        },
        File: {
            async findByPk(key) { return files.find(file => file.id === key); },
            async findAll({ where }) { return filter(files, where); },
            async create(fields) {
                const file = { id: id(10 + files.length), ...fields };
                files.push(file);
                return file;
            },
            async destroy({ where }) { for (const file of filter(files, where)) files.splice(files.indexOf(file), 1); }
        },
        Order: {
            async findByPk(key) { return orders.find(order => order.id === key); },
            async findAll({ where }) { return filter(orders, where); }
        },
        Photo: {
            async findByPk(key) { return photos.find(photo => photo.id === key); },
            async findAll({ where }) { return filter(photos, where); }
        }
    };
    const dependencies = { '../models/models': models, '../services/fileService': storage };
    const service = load('services/orderFilesService.js', { ...dependencies, './fileService': storage });
    const controller = load('controllers/fileController.js', {
        ...dependencies, '../services/orderFilesService': service,
        '../services/userAccessService': { isStaff: account => ['ADMIN', 'WORKER'].includes(account.role) }
    });
    const call = async (handler, body, userId = id(100), role = 'USER', extra = {}) => {
        const res = {
            code: 200, status(code) { this.code = code; return this; },
            json(data) { this.data = data; return this; }
        };
        return await controller[handler]({ body, user: { id: userId }, account: { role }, ...extra }, res);
    };
    return { temp, root, storage, files, orders, models, service, call };
}

test('Хранилище отклоняет опасные имена и ссылки, поддерживает вложенные и старые пути', async t => {
    const { temp, root, storage } = fixture(t);
    const external = path.join(temp, 'outside');
    fs.mkdirSync(external);
    fs.writeFileSync(path.join(external, 'original.jpg'), 'protected');
    fs.symlinkSync(external, path.join(root, 'linked'));
    fs.symlinkSync(path.join(external, 'original.jpg'), path.join(root, 'linked.jpg'));
    for (const name of ['../outside', '/etc', '..', '.', 'a\\b', 'x\x00y', '.link-delete-test']) {
        assert.throws(() => storage.createdDir(name), error => error.status === 400);
    }
    assert.throws(() => storage.createdDir('child', 'linked'), error => error.status === 403);
    assert.throws(() => storage.entryPath({ name: 'linked.jpg', type: 'jpg' }), error => error.status === 403);
    const { name } = storage.createdDir('Заказ');
    const nested = storage.createdDir('Формат', name);
    const saved = await storage.writeFile(`${name}/${nested.name}`, 'фото.jpg', Buffer.from('new'));
    assert.equal(storage.entryPath({ path: '/Заказ/Формат', name: saved.name, type: 'jpg' }), saved.path);
    assert.equal(fs.readFileSync(path.join(external, 'original.jpg'), 'utf8'), 'protected');
});

test('Запись не перезаписывает существующий файл или цель ссылки даже при совпадении имён', async t => {
    const { temp, root, storage } = fixture(t);
    const outside = path.join(temp, 'original.jpg');
    fs.writeFileSync(outside, 'original');
    fs.symlinkSync(outside, path.join(root, 'photo.jpg'));
    const results = await Promise.all(['one', 'two'].map(value => storage.writeFile('', 'photo.jpg', Buffer.from(value))));
    assert.deepEqual(results.map(file => file.name).sort(), ['photo (1).jpg', 'photo (2).jpg']);
    assert.equal(fs.readFileSync(outside, 'utf8'), 'original');
});

test('Создание корня привязывает его к своему заказу, загрузка проверяет папку, позицию и владельца', async t => {
    const { call, orders } = fixture(t);
    assert.equal((await call('createDir', { name: 'E1' })).code, 403);
    assert.equal((await call('createDir', { name: 'E2', orderId: id(2) })).code, 403);
    const root = (await call('createDir', { name: 'E1', orderId: id(1) })).data;
    assert.equal(orders[0].main_dir_id, root.id);
    assert.equal((await call('createDir', { name: 'E1', orderId: id(1) })).data.id, root.id);
    assert.equal((await call('createDir', { name: 'format', parent: root.id }, id(200))).code, 403);
    const format = (await call('createDir', { name: 'format', parent: root.id })).data;
    const file = { size: 3, data: Buffer.from('jpg') };
    const upload = (photo, user, role) => call('uploadFiles',
        { fileName: 'photo.jpg', id: photo, parent: format.id }, user, role, { files: { file } });
    assert.equal((await upload(id(4), id(100), 'WORKER')).code, 403);
    assert.equal((await upload(id(3), id(200), 'USER')).code, 403);
    assert.equal((await upload(id(3), id(100), 'PARTNER')).code, 200);
    assert.equal((await call('getFilesPhotosId', { id: id(3) }, id(200))).code, 403);
    assert.equal((await call('getFilesPhotosId', { id: id(3) })).data.length, 1);
    orders[0].status = 2;
    assert.equal((await upload(id(3), id(100), 'USER')).code, 409);
    assert.equal((await upload(id(3), id(100), 'WORKER')).code, 200);
});

test('Нулевой main_dir_id означает отсутствие папки и заменяется ID созданной папки', async t => {
    const { call, orders, models, root, storage } = fixture(t);
    orders[0].main_dir_id = storage.ROOT_FOLDER_ID;
    const findByPk = models.File.findByPk;
    const lookedUp = [];
    models.File.findByPk = async key => {
        lookedUp.push(key);
        return findByPk(key);
    };

    const body = { name: 'E1', orderId: orders[0].id };
    assert.equal((await call('createDir', body, id(200))).code, 403);
    const created = await call('createDir', body);
    assert.equal(created.code, 200);
    assert.notEqual(created.data.id, storage.ROOT_FOLDER_ID);
    assert.equal(created.data.parent, storage.ROOT_FOLDER_ID);
    assert.equal(orders[0].main_dir_id, created.data.id);
    assert.deepEqual(lookedUp, []);
    assert.deepEqual(fs.readdirSync(root), ['E1']);
    assert.equal((await call('createDir', body)).data.id, created.data.id);
    assert.deepEqual(lookedUp, [created.data.id]);
});

test('Несуществующий ненулевой main_dir_id не заменяется новой папкой', async t => {
    const { call, orders, root } = fixture(t);
    orders[0].main_dir_id = id(999);
    const result = await call('createDir', { name: 'E1', orderId: orders[0].id });
    assert.equal(result.code, 404);
    assert.equal(orders[0].main_dir_id, id(999));
    assert.deepEqual(fs.readdirSync(root), []);
});

test('Удаление заказа сохраняет чужую папку, возвращает файлы при сбое БД и очищает их после успеха', async t => {
    const { call, orders, root, models, service } = fixture(t);
    const folder = (await call('createDir', { name: 'E1', orderId: id(1) })).data;
    const other = (await call('createDir', { name: 'E2', orderId: id(2) }, id(200))).data;
    fs.writeFileSync(path.join(root, folder.name, 'photo.jpg'), 'one');
    fs.writeFileSync(path.join(root, other.name, 'photo.jpg'), 'two');
    const remove = order => service.withStorageTransaction((tx, stage) => service.removeOrderFiles(order, tx, stage));
    await assert.rejects(remove({ ...orders[0], main_dir_id: other.id }), error => error.status === 409);
    const destroy = models.File.destroy;
    models.File.destroy = async () => { throw new Error('test DB failure'); };
    await assert.rejects(remove(orders[0]), /test DB failure/);
    assert.equal(fs.readFileSync(path.join(root, folder.name, 'photo.jpg'), 'utf8'), 'one');
    models.File.destroy = destroy;
    await remove(orders[0]);
    assert.deepEqual(fs.readdirSync(root), [other.name]);
    assert.equal(fs.readFileSync(path.join(root, other.name, 'photo.jpg'), 'utf8'), 'two');
});

test('Матрица файловых маршрутов требует JWT, глобальные операции доступны сотрудникам, массовое удаление — ADMIN', async () => {
    const fixtureAccount = { role: 'USER' };
    const auth = (req, res, next) => req.account ? next() : res.status(401).json('unauthorized');
    const admin = (req, res, next) => req.account.role === 'ADMIN' ? next() : res.status(403).json('forbidden');
    const router = load('routes/fileRouter.js', {
        '../controllers/fileController': new Proxy({}, { get: () => (req, res) => res.json('called') }),
        '../middleware/authMiddlware': auth, '../middleware/adminMiddleware': admin,
        '../middleware/staffMiddleware': require('../middleware/staffMiddleware')
    });
    for (const layer of router.stack.filter(layer => layer.route)) {
        const route = layer.route;
        const method = Object.keys(route.methods)[0];
        const requester = route.path === '/upload' || route.path === '/thumb' || route.path === '/getFilesPhotosId'
            || (route.path === '' || route.path === '/') && method === 'post';
        for (const role of [null, 'ADMIN', 'WORKER', 'PARTNER', 'USER']) {
            const req = { account: role && { ...fixtureAccount, role } };
            const res = { code: 200, status(code) { this.code = code; return this; }, json(value) { this.value = value; } };
            for (const fn of [...router.stack.filter(layer => !layer.route).map(layer => layer.handle), ...route.stack.map(layer => layer.handle)]) {
                let next = false;
                await fn(req, res, () => { next = true; });
                if (!next) break;
            }
            const allowed = role && (route.path === '/all' ? role === 'ADMIN' : requester || ['ADMIN', 'WORKER'].includes(role));
            assert.equal(res.code, allowed ? 200 : role ? 403 : 401, `${method} ${route.path} / ${role}`);
        }
    }
});

test('Очистка каталога не следует по вложенным и верхнеуровневым ссылкам', t => {
    const { temp, root, storage } = fixture(t);
    const outside = path.join(temp, 'outside');
    fs.mkdirSync(outside);
    const original = path.join(outside, 'original.jpg');
    fs.writeFileSync(original, 'untouched');
    fs.mkdirSync(path.join(root, 'folder'));
    fs.symlinkSync(outside, path.join(root, 'folder', 'nested-link'));
    fs.symlinkSync(original, path.join(root, 'link.jpg'));
    storage.stageRemoval([], { all: true }).finish();
    assert.deepEqual(fs.readdirSync(root), []);
    assert.equal(fs.readFileSync(original, 'utf8'), 'untouched');
});

test('Прерванное удаление оставляет оригиналы и их исходные пути в манифесте', t => {
    const { root, storage } = fixture(t);
    const original = path.join(root, 'Заказ', 'фото.jpg');
    fs.mkdirSync(path.dirname(original));
    fs.writeFileSync(original, 'original photo');

    const removal = storage.stageRemoval([{ name: 'фото.jpg', path: 'Заказ', type: 'jpg' }]);
    const staged = fs.readdirSync(root).find(name => name.startsWith('.link-delete-'));
    const manifest = JSON.parse(fs.readFileSync(path.join(root, staged, 'manifest.json'), 'utf8'));
    assert.deepEqual(manifest, { version: 1, entries: [{ source: 'Заказ/фото.jpg', staged: '0' }] });
    assert.equal(fs.existsSync(original), false);
    assert.equal(fs.readFileSync(path.join(root, staged, '0'), 'utf8'), 'original photo');

    fs.writeFileSync(original, 'new photo');
    assert.throws(removal.restore, /Не удалось вернуть файлы/);
    assert.equal(fs.readFileSync(original, 'utf8'), 'new photo');
    assert.equal(fs.readFileSync(path.join(root, staged, '0'), 'utf8'), 'original photo');
    assert.ok(fs.existsSync(path.join(root, staged, 'manifest.json')));
});
