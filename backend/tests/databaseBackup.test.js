const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const { Writable } = require('node:stream');
const { createHash } = require('node:crypto');

function load(file, dependencies) {
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
        module, exports: module.exports, __dirname: path.join(__dirname, '../scripts'),
        require: name => name in dependencies ? dependencies[name] : require(name),
        process: { env: {}, ...dependencies.process },
        console: { log() {}, error() {} }
    });
    return module.exports;
}

function fixture() {
    const transaction = {};
    const calls = [];
    const sequelize = {
        models: {},
        define(name) {
            const model = {
                name, hasMany() {}, belongsTo() {},
                async findAll(options) {
                    assert.equal(options.raw, true);
                    assert.equal(options.transaction, transaction);
                    return [{ id: `${name}-id`, other: 'Примечание', cropData: { x: 1 } }];
                },
                async destroy() { calls.push(['delete', name]); },
                async bulkCreate(rows) { calls.push(['insert', name, rows]); }
            };
            this.models[name] = model;
            return model;
        },
        async transaction(options, callback) {
            if (typeof options === 'function') return options(transaction);
            assert.equal(options.isolationLevel, 'REPEATABLE READ');
            assert.equal(options.readOnly, true);
            return callback(transaction);
        },
        async query() { calls.push(['sequence']); }
    };
    const models = load('models/models.js', { '../db': sequelize });
    const service = load('services/databaseBackup.js', { '../models/models': models });
    return { sequelize, models, service, calls };
}

const dotenv = { config() {} };
test('Все актуальные модели экспортируются и JSON принимается существующим восстановлением', async () => {
    const { models, service, calls } = fixture();
    const data = JSON.parse(JSON.stringify(await service.createDatabaseBackup()));
    assert.equal(Object.keys(data).length, 15);
    assert.deepEqual(Object.keys(data).sort(), Object.values(models.sequelize.models).map(m => m.name).sort());
    const controller = load('controllers/settingsController.js', {
        '../models/models': models, '../services/databaseBackup': service, dotenv
    });
    const response = { json(value) { assert.equal(value, 'everything is okey'); } };
    await controller.setCopyDB({ body: { file: data } }, response);
    const keys = Object.keys(data);
    assert.deepEqual(calls.filter(c => c[0] === 'delete').map(c => c[1]), [...keys].reverse());
    for (const [, key, rows] of calls.filter(c => c[0] === 'insert')) {
        assert.equal(JSON.stringify(rows), JSON.stringify(data[key]));
    }
    assert.equal(calls.at(-1)[0], 'sequence');
    await controller.getCopyBD({}, {
        attachment(name) { assert.equal(name, 'DB.json'); return this; },
        json(value) { assert.equal(JSON.stringify(value), JSON.stringify(data)); }
    });
});

test('Новая модель и ошибка чтения прерывают экспорт', async () => {
    const { sequelize, service } = fixture();
    sequelize.models.future = { name: 'future' };
    await assert.rejects(service.createDatabaseBackup(), /future/);
    delete sequelize.models.future;
    sequelize.models.order.findAll = async () => { throw new Error('read failed'); };
    await assert.rejects(service.createDatabaseBackup(), /read failed/);
});

const { remoteScript } = require('../scripts/backupDatabase');
test('Удалённая публикация: SHA-256, три копии, посторонние файлы и отказ при повреждении', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'link-remote-test-'));
    try {
        fs.writeFileSync(path.join(dir, 'unrelated.json'), '{}');
        const checksum = createHash('sha256').update('{}').digest('hex');
        // На macOS нет util-linux flock; проверяем остальную bash-логику локально.
        const script = 'flock() { return 0; }\n' + remoteScript;
        for (let i = 1; i <= 5; i++) {
            const name = `link-db-2026-12-0${i}.json`;
            fs.writeFileSync(path.join(dir, name + '.part'), '{}');
            const result = spawnSync('bash', ['-s', '--', dir, name, checksum], { input: script, encoding: 'utf8' });
            assert.equal(result.status, 0, result.stderr);
        }
        const before = fs.readdirSync(dir).filter(name => name.endsWith('.json'));
        assert.deepEqual(before, ['link-db-2026-12-03.json', 'link-db-2026-12-04.json', 'link-db-2026-12-05.json', 'unrelated.json']);
        fs.writeFileSync(path.join(dir, 'link-db-broken.json.part'), 'broken');
        const failed = spawnSync('bash', ['-s', '--', dir, 'link-db-broken.json', checksum], { input: script });
        assert.notEqual(failed.status, 0);
        assert.deepEqual(fs.readdirSync(dir).filter(name => name.endsWith('.json')), before);
        for (const prefix of [
            'flock() { return 1; }\n',
            'flock() { return 0; }\nmv() { return 1; }\n',
            'flock() { return 0; }\n'
        ]) {
            const name = 'link-db-2026-12-06.json';
            const partial = path.join(dir, name + '.part');
            fs.writeFileSync(partial, '{}');
            if (prefix === 'flock() { return 0; }\n') fs.unlinkSync(partial);
            const failedPublish = spawnSync('bash', ['-s', '--', dir, name, checksum], {
                input: prefix + remoteScript
            });
            assert.notEqual(failedPublish.status, 0);
            assert.deepEqual(fs.readdirSync(dir).filter(name => name.endsWith('.json')), before);
        }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

for (const failedCommand of [null, 'scp', 'ssh']) {
    test(`CLI: ${failedCommand || 'успех'} — очистка только после подтверждения VPS`, async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'link-cli-test-'));
        let closed = false;
        const commands = [];
        const script = load('scripts/backupDatabase.js', {
            dotenv,
            process: { env: { DB_BACKUP_SSH_HOST: 'backup-vps', DB_BACKUP_REMOTE_DIR: '/srv/link-db', DB_BACKUP_LOCAL_DIR: dir } },
            '../models/models': { sequelize: { async close() { closed = true; } } },
            '../services/databaseBackup': { async createDatabaseBackup() { return { user: [] }; } },
            child_process: {
                spawn(command, args) {
                    commands.push(command);
                    assert.ok(args.includes('StrictHostKeyChecking=yes'));
                    const child = new EventEmitter();
                    child.stdin = new Writable({ write(chunk, encoding, done) { done(); } });
                    setImmediate(() => child.emit('close', command === failedCommand ? 1 : 0));
                    return child;
                }
            }
        });
        try {
            if (failedCommand) await assert.rejects(script.backupDatabase(), new RegExp(failedCommand));
            else await script.backupDatabase();
            assert.equal(closed, true);
            assert.deepEqual(commands, failedCommand === 'scp' ? ['scp'] : ['scp', 'ssh']);
            assert.equal(fs.readdirSync(dir).length, failedCommand ? 1 : 0);
        } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    });
}

test('Обе операции бэкапа доступны только с валидным JWT и актуальной ролью ADMIN', async () => {
    const jwt = require('jsonwebtoken');
    const key = 'local-backup-test-key';
    const auth = load('middleware/authMiddlware.js', {
        process: { env: { ACCESS_KEY: key } },
        '../models/models': { User: { async findByPk() { return { id: 'test-user', phone: 'test-phone' }; } } }
    });
    let role = 'ADMIN';
    let dbFailure = false;
    const admin = load('middleware/adminMiddleware.js', {
        '../models/models': { User: { async findByPk(id, options) {
            assert.equal(id, 'test-user');
            assert.equal(JSON.stringify(options.attributes), JSON.stringify(['id', 'role']));
            if (dbFailure) throw new Error('DB unavailable');
            return role ? { role } : null;
        } } }
    });
    let called = 0;
    const handler = () => { called++; };
    const controller = new Proxy({}, { get: () => handler });
    const router = load('routes/settingsRouter.js', {
        '../controllers/settingsController': controller,
        '../middleware/authMiddlware': auth,
        '../middleware/adminMiddleware': admin
    });
    const valid = jwt.sign({ id: 'test-user', phone: 'test-phone', role: 'ADMIN' }, key, { expiresIn: '1h' });
    const invalid = jwt.sign({ id: 'test-user', phone: 'test-phone' }, 'wrong-key');
    const expired = jwt.sign({ id: 'test-user', phone: 'test-phone' }, key, { expiresIn: -1 });
    for (const routePath of ['/getCopyBD', '/setCopyDB']) {
        const route = router.stack.find(layer => layer.route?.path === routePath).route;
        assert.equal(route.stack.length, 3);
        for (const [authorization, dbRole, expected] of [
            [undefined, 'ADMIN', 401], ['', 'ADMIN', 401], ['Basic abc', 'ADMIN', 401],
            ['Bearer', 'ADMIN', 401], [`Bearer ${invalid}`, 'ADMIN', 401],
            [`Bearer ${expired}`, 'ADMIN', 401],
            ...['USER', 'WORKER', 'PARTNER', null].map(r => [`Bearer ${valid}`, r, 403]),
            [`Bearer ${valid}`, 'ADMIN', 200]
        ]) {
            role = dbRole;
            const before = called;
            const req = { headers: { authorization } };
            let status = 200;
            const res = { status(code) { status = code; return this; }, json() {} };
            for (const layer of route.stack) {
                let nextCalled = false;
                await layer.handle(req, res, () => { nextCalled = true; });
                if (!nextCalled) break;
            }
            assert.equal(status, expected);
            assert.equal(called - before, expected === 200 ? 1 : 0);
        }
        dbFailure = true;
        let status;
        await admin({ user: { id: 'test-user' } }, {
            status(code) { status = code; return this; }, json() {}
        }, () => assert.fail('Ошибка БД не должна давать доступ'));
        assert.equal(status, 500);
        dbFailure = false;
    }
});

test('Все операции восстановления используют одну транзакцию; ошибка выходит в managed transaction', async () => {
    const { models, service, sequelize } = fixture();
    const data = JSON.parse(JSON.stringify(await service.createDatabaseBackup()));
    const tx = {};
    const methods = [];
    for (const [, model] of service.backupModels) {
        for (const method of ['destroy', 'bulkCreate']) {
            const original = model[method];
            methods.push([model, method, original]);
            model[method] = async (...args) => {
                assert.equal(args.at(-1).transaction, tx);
                return original(...args);
            };
        }
    }
    const controller = load('controllers/settingsController.js', {
        '../models/models': models, '../services/databaseBackup': service, dotenv
    });
    let committed, rolledBack, callbackFailed;
    sequelize.transaction = async callback => {
        try {
            const value = await callback(tx);
            committed = true;
            return value;
        } catch (error) {
            callbackFailed = true;
            rolledBack = true;
            throw error;
        }
    };
    sequelize.query = async (sql, options) => { assert.equal(options.transaction, tx); };
    for (const [model, method] of methods) {
        const original = model[method];
        committed = rolledBack = callbackFailed = false;
        model[method] = async () => { throw new Error('injected failure'); };
        let status;
        await controller.setCopyDB({ body: { file: data } }, {
            status(code) { status = code; return this; }, json() {}
        });
        assert.equal(status, 500);
        assert.equal(committed, false);
        assert.equal(callbackFailed, true);
        assert.equal(rolledBack, true);
        model[method] = original;
    }
    // Включая ошибку последнего SQL-запроса, после вставок всех моделей.
    sequelize.query = async () => { throw new Error('sequence failed'); };
    committed = rolledBack = callbackFailed = false;
    let status;
    await controller.setCopyDB({ body: { file: data } }, {
        status(code) { status = code; return this; }, json() {}
    });
    assert.equal(status, 500);
    assert.equal(rolledBack, true);
    assert.equal(committed, false);
});

test('Восстановление вставляет все таблицы и разбивает более 1000 строк на порции', async () => {
    const { models, service, calls } = fixture();
    const data = JSON.parse(JSON.stringify(await service.createDatabaseBackup()));
    data.myFileItem = Array.from({ length: 1001 }, (_, i) => ({ id: `item-${i}` }));
    const controller = load('controllers/settingsController.js', {
        '../models/models': models, '../services/databaseBackup': service, dotenv
    });
    await controller.setCopyDB({ body: { file: data } }, {
        json(value) { assert.equal(value, 'everything is okey'); }
    });
    const inserts = calls.filter(c => c[0] === 'insert');
    assert.equal(new Set(inserts.map(c => c[1])).size, 15);
    assert.deepEqual(inserts.filter(c => c[1] === 'myFileItem').map(c => c[2].length), [1000, 1]);
});

test('Старые бэкапы расходов восстанавливают день создания по Минску, новая дата сохраняется', async () => {
    const { models, service, calls } = fixture();
    const data = await service.createDatabaseBackup();
    data.expense = [
        { id: 'legacy', category: 'rent', amount: 12.3, createdAt: '2026-11-30T22:00:00Z' },
        { id: 'new', category: 'rent', amount: 12.3, expenseDate: '2026-10-10', createdAt: '2026-12-01T10:00:00Z' }
    ];
    const controller = load('controllers/settingsController.js', {
        '../models/models': models, '../services/databaseBackup': service, dotenv
    });
    await controller.setCopyDB({ body: { file: data } }, { json() {}, status() { assert.fail('restore failed'); } });
    const rows = calls.find(([operation, key]) => operation === 'insert' && key === 'expense')[2];
    assert.equal(rows[0].expenseDate, '2026-12-01');
    assert.equal(rows[1].expenseDate, '2026-10-10');
    assert.equal(data.expense[0].expenseDate, undefined);
});

test('JSON сохраняет даты, копейки и различие между нулевой и незаполненной выплатой', async () => {
    // Реальные модели и bulkCreate, без подключения к PostgreSQL.
    const { Sequelize } = require('sequelize');
    const sequelize = new Sequelize({ dialect: 'postgres', logging: false });
    const models = load('models/models.js', { '../db': sequelize });
    const service = load('services/databaseBackup.js', { '../models/models': models });
    const controller = load('controllers/settingsController.js', {
        '../models/models': models, '../services/databaseBackup': service, dotenv
    });
    const source = {
        user: [{ role: 'PARTNER', lastSettlementDate: '2026-12-01' }, { role: 'WORKER', lastSettlementDate: null }],
        order: [{ partnerReward: '12.30' }, { partnerReward: '0.00' }, { partnerReward: null }],
        expense: [{ category: 'rent', expenseDate: '2026-11-30', amount: '1234.56' }]
    };
    const restored = {};
    const db = sequelize.getQueryInterface();
    sequelize.transaction = async (options, callback) => (callback || options)({});
    sequelize.query = async sql => { assert.match(sql, /setval|pg_advisory_xact_lock/); };
    db.select = async (model, table, options) => (source[model.name] || []).map(row =>
        Object.fromEntries(Object.entries(row).filter(([field]) => options.attributes.includes(field)))
    );
    db.bulkDelete = async () => 0;
    db.bulkInsert = async (table, rows) => { restored[table] = rows; return []; };

    const file = JSON.parse(JSON.stringify(await service.createDatabaseBackup()));
    await controller.setCopyDB({ body: { file } }, {
        status(code) { assert.fail('Ошибка импорта: ' + code); },
        json(value) { assert.equal(value, 'everything is okey'); }
    });
    for (const [key, rows] of Object.entries(source)) {
        const inserted = restored[sequelize.models[key].getTableName()];
        assert.equal(inserted.length, rows.length);
        rows.forEach((row, i) => {
            for (const [field, value] of Object.entries(row)) {
                assert.equal(inserted[i][field], value, key + '.' + field);
            }
        });
    }
});
