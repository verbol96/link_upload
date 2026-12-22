const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const jwt = require('jsonwebtoken');
const { createHash } = require('node:crypto');
const { createSmsCodeService } = require('../services/smsCodeService');
const realUserAccess = load('services/userAccessService.js', { '../models/models': {} });

function load(file, dependencies, env = {}, logger = {}) {
    const filename = path.join(__dirname, '..', file);
    const module = { exports: {} };
    const requireFile = createRequire(filename);
    vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
        module, require: name => name in dependencies ? dependencies[name] : requireFile(name),
        process: { env }, Buffer, AbortSignal, console: { log() {}, error() {}, info() {}, warn() {}, ...logger }
    });
    return module.exports;
}
function response() {
    return { statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this; },
        set(key, value) { this.headers[key] = value; return this; },
        json(body) { this.body = body; return this; },
        cookie(name, value, options) { this.sessionCookie = { name, value, options }; },
        clearCookie(name, options) { (this.cleared ||= []).push({ name, options }); } };
}
const phone = '+375291234567';
const claims = { id: 'user-id', phone };
const env = { ACCESS_KEY: 'test-access-key', REFRESH_KEY: 'test-refresh-key', STATUS: 'release' };
function authFixture(role = 'USER', environment = env) {
    let finds = 0, tokens = 0, sent = 0;
    const codes = createSmsCodeService({ generate: () => '1234', send: async () => { sent++; } });
    const account = { ...claims, role };
    let rows = [];
    let pending = Promise.resolve();
    const models = {
        sequelize: { transaction(operation) {
            const result = pending.then(async () => {
                const before = rows.slice();
                try { return await operation({ LOCK: { UPDATE: 'UPDATE' } }); }
                catch (error) { rows = before; throw error; }
            });
            pending = result.catch(() => {});
            return result;
        } },
        User: { async findOrCreate(options) { finds++; assert.equal(options.defaults.role, 'USER'); return [account]; },
            async findOne() { return account; },
            async findByPk(id, options) { assert.equal(options.lock, 'UPDATE'); return id === account.id ? account : null; } },
        Token: {
            async create(row, { transaction }) { assert.ok(transaction); tokens++; rows.push(row); },
            async destroy({ where, transaction }) {
                assert.ok(transaction);
                const before = rows.length;
                rows = rows.filter(row => row.userId !== where.userId
                    || (where.refreshToken !== undefined && row.refreshToken !== where.refreshToken));
                return before - rows.length;
            }
        }
    };
    const controller = load('controllers/authController.js', {
        '../models/models': models, '../services/smsCodeService': codes,
        '../services/smsService': { async sendSms() {} },
        '../services/userAccessService': {}, '../services/orderService': {}, dotenv: { config() {} }
    }, environment);
    return { controller, codes, account, models, rows: () => rows, messagesSent: () => sent, counts: () => ({ finds, tokens }) };
}

test('Production: без кода/с неверным кодом login не обращается к пользователям и не выдаёт JWT', async t => {
    const f = authFixture(); t.after(f.codes.close);
    for (const body of [{ phone }, { phone, code: '0000', verified: true, isLocal: true, role: 'ADMIN' }]) {
        const res = response();
        await f.controller.login({ body, ip: 'test-ip', headers: { host: 'localhost' } }, res);
        assert.equal(res.statusCode, 401);
        assert.equal(res.body.accessToken, undefined);
    }
    assert.deepEqual(f.counts(), { finds: 0, tokens: 0 });
});

test('Существующие роли сохраняются; новый пользователь создаётся USER; код расходуется один раз', async t => {
    for (const role of ['ADMIN', 'WORKER', 'PARTNER', 'USER']) {
        const f = authFixture(role); t.after(f.codes.close);
        const requestRes = response();
        await f.controller.requestSmsCode({ body: { phone, code: '0000' }, ip: 'test-ip' }, requestRes);
        assert.equal(requestRes.body.code, undefined);
        assert.match(requestRes.headers['Server-Timing'], /^sms;dur=\d+$/);
        const res = response();
        await f.controller.login({ body: { phone, code: '1234', role: 'ADMIN' }, ip: 'test-ip' }, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.user.role, role);
        assert.equal(jwt.verify(res.body.accessToken, env.ACCESS_KEY).id, claims.id);
        const replay = response();
        await f.controller.login({ body: { phone, code: '1234' }, ip: 'test-ip' }, replay);
        assert.equal(replay.statusCode, 401);
        assert.equal(f.counts().tokens, 1);
    }
});

test('Refresh расходуется один раз, хранится в виде хеша, а logout отзывает новую cookie', async t => {
    const f = authFixture(); t.after(f.codes.close);
    await f.codes.requestCode(phone, 'test-ip');
    const login = response();
    await f.controller.login({ body: { phone, code: '1234' }, ip: 'test-ip' }, login);
    const original = login.sessionCookie.value;
    const access = jwt.verify(login.body.accessToken, env.ACCESS_KEY);
    assert.equal(access.exp - access.iat, 900);
    assert.equal(login.headers['Cache-Control'], 'no-store');
    const options = login.sessionCookie.options;
    assert.equal(options.path, '/api/auth');
    assert.equal(options.httpOnly, true);
    assert.equal(options.secure, true);
    assert.equal(options.sameSite, 'strict');
    assert.equal(options.maxAge, 864000000);
    assert.equal(f.rows()[0].refreshToken, createHash('sha256').update(original).digest('hex'));

    const request = { cookies: { refreshToken: original } };
    const first = response();
    const second = response();
    await Promise.all([f.controller.refresh(request, first), f.controller.refresh(request, second)]);
    assert.deepEqual([first.statusCode, second.statusCode], [200, 401]);
    assert.equal(second.cleared, undefined);
    assert.equal(first.body.refreshToken, undefined);
    const rotated = first.sessionCookie.value;
    assert.notEqual(rotated, original);
    assert.notEqual(jwt.decode(rotated).jti, jwt.decode(original).jti);
    assert.equal(f.rows().length, 1);

    const logout = response();
    await f.controller.logout({ cookies: { refreshToken: rotated } }, logout);
    assert.deepEqual(logout.cleared.map(item => item.options.path), ['/api/auth', '/']);
    const replay = response();
    await f.controller.refresh({ cookies: { refreshToken: rotated } }, replay);
    assert.equal(replay.statusCode, 401);
});

test('Действующие сессии всех ролей переходят со старого refresh на хеш без SMS', async t => {
    for (const role of ['ADMIN', 'WORKER', 'PARTNER', 'USER']) {
        const f = authFixture(role); t.after(f.codes.close);
        const oldAccess = jwt.sign(claims, env.ACCESS_KEY, { expiresIn: '24h' });
        const oldRefresh = jwt.sign(claims, env.REFRESH_KEY, { expiresIn: '240h' });
        f.rows().push({ refreshToken: oldRefresh, userId: claims.id });
        const auth = load('middleware/authMiddlware.js', { '../models/models': {
            User: { async findByPk() { return f.account; } }
        } }, env);
        const req = { headers: { authorization: `Bearer ${oldAccess}` }, cookies: { refreshToken: oldRefresh } };
        let allowed = false;
        await auth(req, response(), () => { allowed = true; });
        assert.equal(allowed, true, role);
        assert.equal(req.account.role, role);

        const migrated = response();
        await f.controller.refresh(req, migrated);
        assert.equal(migrated.statusCode, 200, role);
        assert.equal(migrated.body.user.role, role);
        assert.equal(migrated.cleared[0].options.path, '/');
        assert.equal(migrated.sessionCookie.options.path, '/api/auth');
        const newRefresh = migrated.sessionCookie.value;
        assert.ok(jwt.verify(newRefresh, env.REFRESH_KEY).jti);
        assert.deepEqual(f.rows().map(row => row.refreshToken), [createHash('sha256').update(newRefresh).digest('hex')]);

        const next = response();
        await f.controller.refresh({ cookies: { refreshToken: newRefresh } }, next);
        assert.equal(next.statusCode, 200, role);
        assert.equal(next.body.user.role, role);
        const replay = response();
        await f.controller.refresh(req, replay);
        assert.equal(replay.statusCode, 401, role);
        assert.equal(f.messagesSent(), 0, role);
    }
});

test('Ошибка записи откатывает расходование старого refresh и legacy-дубликаты отзываются вместе', async t => {
    const f = authFixture(); t.after(f.codes.close);
    const original = jwt.sign(claims, env.REFRESH_KEY, { expiresIn: '10d' });
    const row = { refreshToken: original, userId: claims.id };
    f.rows().push(row, row);
    const req = { cookies: { refreshToken: original } };
    const create = f.models.Token.create;
    f.models.Token.create = async () => { throw new Error('test DB failure'); };
    const failed = response();
    await f.controller.refresh(req, failed);
    assert.equal(failed.statusCode, 503);
    assert.equal(f.rows().length, 2);
    f.models.Token.create = create;
    const success = response();
    await f.controller.refresh(req, success);
    assert.equal(success.statusCode, 200);
    assert.equal(f.rows().length, 1);
    const replay = response();
    await f.controller.refresh(req, replay);
    assert.equal(replay.statusCode, 401);
});

test('Refresh отклоняет истёкший токен, access и подпись с другим алгоритмом', async t => {
    const f = authFixture(); t.after(f.codes.close);
    const invalid = [
        jwt.sign(claims, env.REFRESH_KEY, { expiresIn: -1 }),
        jwt.sign(claims, env.ACCESS_KEY, { expiresIn: '15m' }),
        jwt.sign(claims, env.REFRESH_KEY, { expiresIn: '10d', algorithm: 'HS512' })
    ];
    for (const token of invalid) {
        f.rows().push({ userId: claims.id, refreshToken: token });
        const res = response();
        await f.controller.refresh({ cookies: { refreshToken: token } }, res);
        assert.equal(res.statusCode, 401);
        assert.equal(res.sessionCookie, undefined);
    }
    assert.equal(f.rows().length, invalid.length);
});

test('JWT проверяется по текущему пользователю: удалённая запись/смена номера запрещают доступ', async () => {
    let account = { ...claims, role: 'WORKER' };
    const auth = load('middleware/authMiddlware.js', { '../models/models': { User: { async findByPk() { return account; } } } }, env);
    const token = jwt.sign(claims, env.ACCESS_KEY);
    for (const [value, expected] of [[account, 200], [{ ...account, phone: '+375441234567' }, 401], [null, 401]]) {
        account = value;
        let allowed = false;
        const req = { headers: { authorization: `Bearer ${token}` } };
        const res = response();
        await auth(req, res, () => { allowed = true; });
        assert.equal(res.statusCode, expected);
        assert.equal(allowed, expected === 200);
    }
});

test('Маршруты изменения пользователей и SMS требуют middleware авторизации', () => {
    const noop = () => {};
    const controller = new Proxy({}, { get: () => noop });
    const deps = { '../controllers/authController': controller,
        '../middleware/authMiddlware': noop, '../middleware/staffMiddleware': noop, '../middleware/adminMiddleware': noop };
    const router = load('routes/authRouter.js', deps);
    for (const url of ['/dataChange', '/users_changeData', '/clientUpdate/:id', '/usersDelete/:id', '/sendSms', '/clientsToLowerCase']) {
        const route = router.stack.find(layer => layer.route?.path === url).route;
        assert.ok(route.stack.length >= 2, url);
    }
    assert.equal(router.stack.find(layer => layer.route?.path === '/requestSmsCode').route.stack.length, 1);
    const staff = require('../middleware/staffMiddleware');
    for (const role of ['ADMIN', 'WORKER', 'PARTNER', 'USER']) {
        const res = response(); let allowed = false;
        staff({ account: { role } }, res, () => { allowed = true; });
        assert.equal(allowed, ['ADMIN', 'WORKER'].includes(role));
    }
});

test('Смена пользователя через заказ запрещена клиенту; служебная заготовка сохраняется', async () => {
    let created, userCreated;
    const account = { ...claims, role: 'USER' };
    const models = {
        User: { async findOrCreate(options) { userCreated = options; return [{ id: 'client', role: 'USER', phone: options.where.phone }]; }, async update() {} },
        Order: { async create(data) { created = data; return { id: 'order' }; },
            async findOne() { return { ...created, toJSON() { return { ...created }; }, userId: created.userId, createdAt: new Date() }; } },
        Photo: { async create() {} }
    };
    const controller = load('controllers/orderController.js', {
        '../models/models': models, '../services/userAccessService': realUserAccess,
        '../services/orderService': { async recalculateUserStats() {} }, '../services/telegram': {}, dotenv: { config() {} }
    });
    await controller.addOrder({ account, body: { phone: '+375441234567', phoneUser: 'other', auth: false, photo: [], typePost: 'E' } }, response());
    assert.equal(created.userId, account.id);
    assert.equal(userCreated, undefined);
    const denied = response();
    await controller.addOrder({ account, body: { forClient: true } }, denied);
    assert.equal(denied.statusCode, 403);
    await controller.addOrder({ account: { ...account, role: 'WORKER' }, body: { forClient: true, phone: '+375000000000', photo: [], typePost: 'E' } }, response());
    assert.equal(created.userId, 'client');
    assert.equal(userCreated.defaults.role, 'USER');
});

test('updateOrder: свой заказ разрешён всем ролям, чужой и смена владельца запрещены клиенту', async () => {
    const folderId = '12345678-1234-1234-1234-123456789abc';
    for (const [role, owner, phoneUser, expected] of [
        ['USER', claims.id, undefined, 200], ['PARTNER', claims.id, undefined, 200],
        ['USER', 'other-user', undefined, 403], ['PARTNER', 'other-user', undefined, 403],
        ['USER', claims.id, '+375441234567', 403],
        ['WORKER', 'other-user', undefined, 200], ['ADMIN', 'other-user', undefined, 200]
    ]) {
        let committed = false, rolledBack = false, changed = false;
        const transaction = { LOCK: { UPDATE: 'UPDATE' }, async rollback() { rolledBack = true; }, async commit() { committed = true; } };
        const order = { id: 'order-id', userId: owner, main_dir_id: folderId, status: 0, origin: 'website', async update() { changed = true; } };
        const controller = load('controllers/orderController.js', {
            '../models/models': { Order: { sequelize: { async transaction() { return transaction; } }, async findByPk() { return order; }, async findOne() { return null; } },
                File: { async findByPk(id) { return { id, type: 'dir', parent: '00000000-0000-0000-0000-000000000000' }; } } },
            '../services/userAccessService': realUserAccess,
            '../services/orderService': { async recalculateUserStats() {} }, '../services/telegram': {}, dotenv: { config() {} }
        });
        const res = response();
        await controller.updateOrder({ user: claims, account: { ...claims, role }, params: { id: 'order-id' }, body: { phoneUser, main_dir_id: folderId, price: '1', isPayment: 'paid', notes: 'ignored' } }, res);
        assert.equal(res.statusCode, expected);
        assert.equal(committed, expected === 200);
        assert.equal(changed, expected === 200 && ['ADMIN', 'WORKER'].includes(role));
        assert.equal(rolledBack, expected === 403);
    }
});

test('SMS transport: прежний запрос к провайдеру, таймаут и журнал без секретов', async t => {
    let url, payload, options;
    const logs = [];
    const logger = {
        info: (...args) => logs.push(args),
        warn: (...args) => logs.push(args)
    };
    const transport = load('services/smsService.js', {
        axios: { async post(address, data, config) {
            url = address;
            payload = data;
            options = config;
            return { data: { sms_id: 1 } };
        } }
    }, { TOKEN_SMS: 'test-secret' }, logger);
    const codes = createSmsCodeService({ generate: () => '6358', send: transport.sendSms });
    t.after(codes.close);
    await codes.requestCode('+375 (29) 123-45-67', 'test-ip');
    assert.equal(url, 'https://app.sms.by/api/v1/sendQuickSMS');
    assert.equal(payload.alphaname_id, 4879);
    assert.equal(payload.token, 'test-secret');
    assert.equal(payload.phone, phone);
    assert.equal(payload.message, '6358 - код для подтверждения');
    assert.equal(options.timeout, 15000);
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(logs[0][1].smsId, 1);
    assert.ok(logs[0][1].elapsedMs >= 0);
    assert.ok(Number.isFinite(Date.parse(logs[0][1].at)));
    for (const data of [{ error: 'test-secret' }, { success: false }, {}, { sms_id: 0 }, { sms_id: 'invalid' }, null, 'invalid']) {
        const failed = load('services/smsService.js', { axios: { async post() { return { data }; } } }, { TOKEN_SMS: 'test-secret' });
        await assert.rejects(failed.sendSms(phone, '1234'), error => error.status === 502 && !error.message.includes('test-secret') && !error.message.includes('1234'));
    }
    const unavailable = load('services/smsService.js', { axios: { post() { assert.fail('Нет конфигурации — нет обращения к провайдеру'); } } });
    await assert.rejects(unavailable.sendSms(phone, '1234'), error => error.status === 503);

    const timedOut = load('services/smsService.js', {
        axios: { async post() { throw Object.assign(new Error('test-message'), {
            code: 'ECONNABORTED', config: { token: 'test-secret', phone }
        }); } }
    }, { TOKEN_SMS: 'test-secret' }, logger);
    await assert.rejects(timedOut.sendSms(phone, 'test-message'), error => error.status === 502);
    assert.equal(logs[1][1].reason, 'timeout');
    assert.ok(logs[1][1].elapsedMs >= 0);
    for (const secret of [phone, '6358 - код для подтверждения', 'test-message', 'test-secret']) {
        assert.ok(!JSON.stringify(logs).includes(secret));
    }
});

test('Автоподстановка включается только в локальном режиме и сохраняет одноразовость', async t => {
    const cases = [
        { localSms: true, expected: 200, devCode: '1234', sent: 0 },
        { localSms: true, origin: 'http://localhost:3002', expected: 200, devCode: '1234', sent: 0 },
        { localSms: true, origin: 'http://localhost:3001', expected: 200, devCode: '1234', sent: 0 },
        { localSms: true, origin: 'http://127.0.0.1:3002', expected: 200, devCode: '1234', sent: 0 },
        { localSms: false, expected: 200, sent: 1 },
        { localSms: true, STATUS: 'release', expected: 200, sent: 1 },
        { localSms: true, NODE_ENV: 'production', expected: 200, sent: 1 },
        { localSms: true, host: 'external.example:8002', expected: 403, sent: 0 },
        { localSms: true, origin: 'https://external.example', expected: 403, sent: 0 }
    ];
    for (const { localSms, STATUS, NODE_ENV, host = 'localhost:8002',
        origin = 'http://localhost:3000', expected, devCode, sent } of cases) {
        const f = authFixture('USER', { ...env, STATUS, NODE_ENV });
        t.after(f.codes.close);
        const res = response();
        const body = { phone, localSms: true, devCode: '9999' };
        const headers = { host, origin };
        const request = { ip: '127.0.0.1', app: { locals: { localSms } }, get: name => headers[name] };
        await f.controller.requestSmsCode({
            ...request, body
        }, res);
        assert.equal(res.statusCode, expected);
        assert.equal(res.body.devCode, devCode);
        assert.equal(f.messagesSent(), sent);
        if (devCode) {
            assert.equal(res.headers['Cache-Control'], 'no-store');
            const login = response();
            await f.controller.login({ ...request, body: { phone, code: devCode } }, login);
            assert.equal(login.statusCode, 200);
            const replay = response();
            await f.controller.login({ ...request, body: { phone, code: devCode } }, replay);
            assert.equal(replay.statusCode, 401);
        }
    }
});

test('Маршруты этапа 2 проверяют JWT и актуальную роль, публичные точки входа доступны', async () => {
    const staff = ['ADMIN', 'WORKER'];
    const matrix = {
        order: {
            staff: ['/getAll', '/getAllNewStart', '/getAllNew', '/getAllArchive', '/updateStatus/:id', '/toJoinOrder', '/changeAboutUser/:id', '/markProcessed/:folderId'],
            admin: ['/getAllStat', '/getMaterialStats', '/changeDataOrder/:id', '/deleteUser/:id'],
            jwt: ['/addOrder', '/updateOrder/:id', '/updateUserAdress/:id', '/deleteOrder/:id', '/getOneUser', '/ordersUser/:id', '/uploadCompleted/:id'],
            public: ['/telegramWebhook']
        },
        auth: {
            staff: ['/getUsers', '/clients', '/clientUpdate/:id', '/sendSms'],
            admin: ['/getLogUser', '/deleteOldLogs', '/deleteLogSession/:sessionId', '/deleteAllLogs', '/usersDelete/:id', '/updateUsers', '/clientsToLowerCase'],
            jwt: ['/whoAmI', '/dataChange', '/users_changeData'],
            public: ['/requestSmsCode', '/login', '/refresh', '/logout', '/setLogUser']
        },
        settings: {
            staff: ['/getSettingEditor', '/changeSettingEditor', '/deleteSettingEditor/:name', '/saveFormat', '/deleteFormat/:id'],
            admin: ['/add', '/update', '/delete/:id', '/changePriceDel', '/getCopyBD', '/setCopyDB'],
            public: ['/getAll']
        },
        expense: { admin: ['/getAll', '/stats', '/add', '/update/:id', '/delete/:id'] },
        editor: { staff: ['/analyze', '/smartCrop', '/render', '/folder', '/preview', '/analyzeFile', '/renderFile', '/order', '/original', '/printLayout', '/printSheet', '/printPhoto'] },
        euroPost: {
            staff: ['/getListOps', '/sendOrder', '/checkOrder', '/changeStatusEP', '/history', '/label/:number', '/getInvoicesPay', '/addInvoicesPay', '/delInvoicesPay'],
            public: ['/payNotice']
        }
    };
    let account;
    const models = { User: { async findByPk() { return account; } } };
    const dependencies = {
        '../middleware/authMiddlware': load('middleware/authMiddlware.js', { '../models/models': models }, env),
        '../middleware/adminMiddleware': load('middleware/adminMiddleware.js', { '../models/models': models }),
        '../middleware/staffMiddleware': require('../middleware/staffMiddleware')
    };
    for (const [name, groups] of Object.entries(matrix)) {
        const router = load(`routes/${name}Router.js`, {
            ...dependencies,
            [`../controllers/${name}Controller`]: new Proxy({}, { get: () => (req, res) => res.json('called') })
        });
        const routes = router.stack.filter(layer => layer.route);
        assert.equal(routes.length, Object.values(groups).flat().length);
        for (const [policy, paths] of Object.entries(groups)) for (const url of paths) {
            const route = routes.find(layer => layer.route.path === url).route;
            for (const role of [null, 'ADMIN', 'WORKER', 'PARTNER', 'USER']) {
                account = { ...claims, role };
                const token = jwt.sign({ ...claims, role: 'ADMIN' }, env.ACCESS_KEY);
                const req = { headers: role ? { authorization: `Bearer ${token}` } : {} };
                const res = response();
                const allowed = policy === 'public' || !!role && (policy === 'jwt' || (policy === 'staff' ? staff.includes(role) : role === 'ADMIN'));
                for (const fn of [...router.stack.filter(layer => !layer.route).map(layer => layer.handle), ...route.stack.map(layer => layer.handle)]) {
                    let passed = false;
                    await fn(req, res, () => { passed = true; });
                    if (!passed) break;
                }
                assert.equal(res.statusCode, allowed ? 200 : role ? 403 : 401, `${name}${url} / ${role}`);
                assert.equal(res.body === 'called', allowed);
            }
        }
    }
});

test('Удаление заказа: проверки владельца и статуса под блокировкой, WORKER может удалить из таблицы', async () => {
    for (const [role, owner, status, fromCabinet, expected] of [
        ['USER', claims.id, 0, true, 200], ['PARTNER', claims.id, 8, true, 200],
        ['USER', claims.id, 2, false, 409], ['USER', 'other', 0, true, 403],
        ['WORKER', 'other', 2, false, 200], ['WORKER', claims.id, 2, true, 409],
        ['ADMIN', 'other', 6, false, 200]
    ]) {
        const tx = { LOCK: { UPDATE: 'update' } };
        let deleted = 0, audited = 0;
        const controller = load('controllers/orderController.js', {
            '../models/models': {
                sequelize: { transaction: fn => fn(tx) },
                Order: {
                    async findByPk(id, options) {
                        assert.equal(options.transaction, tx);
                        assert.equal(options.lock, 'update');
                        return { id, userId: owner, status };
                    },
                    async destroy(options) { assert.equal(options.transaction, tx); deleted++; }
                },
                Photo: { async destroy(options) { assert.equal(options.transaction, tx); deleted++; } },
                LogUser: { async create(data, options) { assert.equal(options.transaction, tx); audited++; } }
            },
            '../services/userAccessService': realUserAccess,
            '../services/orderFilesService': {
                withStorageTransaction: fn => fn(tx, () => {}),
                async removeOrderFiles(order, transaction) { assert.equal(transaction, tx); }
            },
            '../services/orderService': {}, '../services/telegram': {}, dotenv: { config() {} }
        });
        const res = response();
        await controller.deleteOrder({ user: claims, account: { ...claims, role }, params: { id: 'order' }, body: { fromCabinet } }, res);
        assert.equal(res.statusCode, expected);
        assert.equal(deleted, expected === 200 ? 2 : 0);
        assert.equal(audited, expected === 200 ? 1 : 0);
    }
});

test('Клиент читает только свой профиль и заказы, сотрудник сохраняет поиск по телефону', async () => {
    const lookups = [];
    const controller = load('controllers/orderController.js', {
        '../models/models': {
            User: { async findOne(options) { lookups.push(options.where); return { orders: [] }; } },
            Order: { async findAll(options) { lookups.push(options); return []; } }
        },
        '../services/userAccessService': realUserAccess,
        '../services/orderService': {}, '../services/telegram': {}, dotenv: { config() {} }
    });
    const owner = { user: claims, account: { ...claims, role: 'PARTNER' } };
    const denied = response();
    await controller.getOneUser({ ...owner, body: { phone: '+375441234567' } }, denied);
    assert.equal(denied.statusCode, 403);
    await controller.ordersUser({ ...owner, params: { id: 'other' } }, denied);
    assert.deepEqual(lookups, []);
    await controller.getOneUser({ ...owner, body: { phone } }, response());
    assert.equal(lookups[0].id, claims.id);
    await controller.ordersUser({ ...owner, params: { id: claims.id } }, response());
    assert.equal(lookups[1].attributes.exclude[0], 'notes');
    await controller.getOneUser({ ...owner, account: { ...owner.account, role: 'WORKER' }, body: { phone: '+375441234567' } }, response());
    assert.equal(lookups[2].phone, '+375441234567');
});

test('Смена рабочего статуса допускает значения текущего интерфейса и отклоняет остальное', async () => {
    const updates = [];
    const controller = load('controllers/orderController.js', {
        '../models/models': { Order: { async update(data) { updates.push(data.status); return [1]; } } },
        '../services/userAccessService': realUserAccess,
        '../services/orderService': {}, '../services/telegram': {}, dotenv: { config() {} }
    });
    for (const [status, expected] of [['0', 200], [8, 200], ['6', 200], [9, 400], ['', 400], [false, 400], [null, 400], [2.5, 400]]) {
        const res = response();
        await controller.updateStatus({ params: { id: 'order' }, body: { status } }, res);
        assert.equal(res.statusCode, expected);
    }
    assert.deepEqual(updates, [0, 8, 6]);
});

test('Завершение загрузки проверяет владельца, число файлов и повторный запрос', async () => {
    let count = 1, claim = false, notifications = 0;
    const controller = load('controllers/orderController.js', {
        '../models/models': {
            sequelize: { transaction: fn => fn({ LOCK: { UPDATE: 'update' } }) },
            Order: { async findByPk() { return { id: 'order', userId: claims.id, main_dir_id: 'folder' }; } },
            Photo: { async findAll() { return [{ id: 'photo', amount: 2 }]; } },
            File: { async count() { return count; } },
            LogUser: { async findOne() { return claim; }, async create() { claim = true; } }
        },
        '../services/userAccessService': realUserAccess, '../services/orderService': {},
        '../services/telegram': { async sendTelegramMessage() { notifications++; } }, dotenv: { config() {} }
    }, env);
    const req = { user: claims, account: { ...claims, role: 'USER' }, params: { id: 'order' } };
    for (const [user, files, status] of [[{ id: 'other' }, 2, 403], [claims, 1, 409], [claims, 2, 200], [claims, 2, 200]]) {
        count = files;
        const res = response();
        await controller.uploadCompleted({ ...req, user }, res);
        assert.equal(res.statusCode, status);
    }
    assert.equal(notifications, 1);
});

test('Подтверждённая оплата записывается сервером только для найденного заказа', async () => {
    let providerCalls = 0, providerStatus = 4;
    const updates = [];
    const controller = load('controllers/euroPostController.js', {
        '../models/models': { Order: {
            async findOne({ where }) { return where.order_number === 42 ? { id: 'order', order_number: 42 } : null; },
            async update(data, { where }) { updates.push([data.isPayment, where.id]); }
        } },
        axios: { create: () => ({}), async get(url, { params }) {
            providerCalls++;
            if (url.endsWith('/status')) return { data: { Status: providerStatus } };
            assert.equal(params.AccountNo, 42);
            return { data: { Items: [{ InvoiceNo: 'invoice' }] } };
        } },
        dotenv: { config() {} }
    });
    const missing = response();
    await controller.getInvoicesPay({ body: { No: 43 } }, missing);
    assert.equal(missing.statusCode, 404);
    assert.equal(providerCalls, 0);
    await controller.getInvoicesPay({ body: { No: '42' } }, response());
    assert.deepEqual(updates, []);
    providerStatus = 6;
    await controller.getInvoicesPay({ body: { No: 42 } }, response());
    assert.deepEqual(updates, [['paid', 'order']]);
});

test('Вознаграждение меняет партнёр или сотрудник в собственном заказе; остальная цена не изменяется', async () => {
    for (const [role, owner, amount, expected, saved] of [
        ['PARTNER', claims.id, '12,30', 200, '12.30'],
        ['PARTNER', claims.id, '0', 200, '0.00'],
        ['PARTNER', claims.id, null, 200, null],
        ['PARTNER', 'other-user', '10', 403],
        ['USER', claims.id, '10', 403], ['WORKER', claims.id, '10', 200, '10.00'], ['WORKER', 'other-user', '10', 403], ['ADMIN', claims.id, '10', 403],
        ['PARTNER', claims.id, '-1', 400], ['PARTNER', claims.id, '1.005', 400], ['PARTNER', claims.id, '10000000000', 400]
    ]) {
        let committed = false;
        const transaction = { LOCK: { UPDATE: 'UPDATE' }, async rollback() {}, async commit() { committed = true; } };
        const order = { id: 'reward-order', userId: owner, price: '50', partnerReward: '5.00',
            async update(fields) { Object.assign(this, fields); } };
        const controller = load('controllers/orderController.js', {
            '../models/models': { Order: { sequelize: { async transaction() { return transaction; } }, async findByPk() { return order; } } },
            '../services/userAccessService': realUserAccess,
            '../services/orderService': {}, '../services/telegram': {}, dotenv: { config() {} }
        });
        const res = response();
        await controller.updateOrder({ user: claims, account: { ...claims, role }, params: { id: order.id }, body: { partnerReward: amount, price: '9999', userId: 'other-user' } }, res);
        assert.equal(res.statusCode, expected);
        assert.equal(committed, expected === 200);
        assert.equal(order.price, '50');
        assert.equal(order.userId, owner);
        assert.equal(order.partnerReward, expected === 200 ? saved : '5.00');
        if (expected === 200) assert.equal(res.body.partnerReward, saved);
    }
});
