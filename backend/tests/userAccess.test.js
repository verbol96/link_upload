const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
function load(file, dependencies) {
    const filename = path.join(__dirname, '..', file);
    const module = { exports: {} };
    const requireFile = createRequire(filename);
    vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
        module, require: name => name in dependencies ? dependencies[name] : requireFile(name),
        process: { env: {} }, console
    });
    return module.exports;
}
const roles = ['ADMIN', 'WORKER', 'PARTNER', 'USER'];
const status = code => error => error.status === code;
function fixture() {
    const records = new Map(roles.map((role, i) => [role, {
        id: role, phone: `+37529${String(i + 1).padStart(7, '0')}`, role,
        async update(fields, options) { assert.ok(options.transaction); Object.assign(this, fields); },
        async destroy(options) { assert.ok(options.transaction); records.delete(this.id); }
    }]));
    const revoked = [], logs = [], sql = [];
    const models = {
        User: {
            async findByPk(id) { return records.get(id); },
            async findOne({ where }) { return [...records.values()].find(user => user.phone === where.phone); },
            async count() { return [...records.values()].filter(user => user.role === 'ADMIN').length; }
        },
        Token: { async destroy({ where, transaction }) { assert.ok(transaction); revoked.push(where.userId); } },
        LogUser: { async create(data, options) { assert.ok(options.transaction); logs.push(data); } },
        sequelize: {
            async transaction(callback) { return callback({ id: 'transaction' }); },
            async query(query, options) { assert.ok(options.transaction); sql.push(query); }
        }
    };
    const service = load('services/userAccessService.js', { '../models/models': models });
    return { records, models, service, revoked, logs, sql };
}

test('Матрица ролей: свой профиль всем; чужой USER/PARTNER сотруднику, остальные только ADMIN', async () => {
    for (const actor of roles) for (const target of roles) {
        const f = fixture();
        const allowed = actor === target || actor === 'ADMIN' || actor === 'WORKER' && ['USER', 'PARTNER'].includes(target);
        const operation = f.service.updateUser(actor, target, { FIO: 'Имя', userId: 'other', isAdmin: true });
        if (allowed) {
            const updated = await operation;
            assert.equal(updated.FIO, 'Имя');
            assert.equal(updated.role, target);
            assert.equal(updated.userId, undefined);
        } else await assert.rejects(operation, status(403));
    }
});

test('PARTNER/USER/WORKER не могут менять роль и номер входа даже через свой профиль', async () => {
    for (const actor of ['WORKER', 'PARTNER', 'USER']) {
        const f = fixture();
        for (const patch of [{ role: 'ADMIN' }, { role: actor }, { phone: '+375441234567' }]) {
            await assert.rejects(f.service.updateUser(actor, actor, patch), status(403));
        }
        await f.service.updateUser(actor, actor, { phone: f.records.get(actor).phone, FIO: 'Имя' });
        assert.equal(f.revoked.length, 0);
    }
});

test('ADMIN меняет роль/телефон: валидация, уникальность, отзыв refresh и аудит в транзакции', async () => {
    const f = fixture();
    await assert.rejects(f.service.updateUser('ADMIN', 'USER', { role: 'ROOT' }), status(400));
    await assert.rejects(f.service.updateUser('ADMIN', 'USER', { phone: f.records.get('PARTNER').phone }), status(409));
    await f.service.updateUser('ADMIN', 'USER', { role: 'PARTNER', phone: '+375 (44) 123-45-67' });
    assert.equal(f.records.get('USER').role, 'PARTNER');
    assert.equal(f.records.get('USER').phone, '+375441234567');
    assert.deepEqual(f.revoked, ['USER']);
    assert.equal(f.logs[0].event, 'user_security_changed');
    assert.equal(JSON.parse(f.logs[0].page).actorId, 'ADMIN');
    assert.ok(f.sql.every(query => query.includes('pg_advisory_xact_lock')));
});

test('Запрет самопонижения, удаления себя и последнего ADMIN; удаление доступно только ADMIN', async () => {
    const f = fixture();
    await assert.rejects(f.service.updateUser('ADMIN', 'ADMIN', { role: 'USER' }), status(403));
    await assert.rejects(f.service.deleteUser('ADMIN', 'ADMIN'), status(403));
    for (const actor of ['WORKER', 'PARTNER', 'USER']) await assert.rejects(f.service.deleteUser(actor, 'PARTNER'), status(403));
    const second = { ...f.records.get('ADMIN'), id: 'second-admin' };
    f.records.set(second.id, second);
    f.models.User.count = async () => 1;
    await assert.rejects(f.service.updateUser('ADMIN', second.id, { role: 'USER' }), status(409));
    await assert.rejects(f.service.deleteUser('ADMIN', second.id), status(409));
    assert.equal(await f.service.deleteUser('ADMIN', 'USER'), 1);
    assert.equal(f.records.has('USER'), false);
});

test('Служебное примечание недоступно клиенту; профильные поля проверяются без mass assignment', async () => {
    const f = fixture();
    await assert.rejects(f.service.updateUser('USER', 'USER', { aboutUser: 'x' }), status(403));
    await assert.rejects(f.service.updateUser('ADMIN', 'USER', { FIO: {} }), status(400));
    await assert.rejects(f.service.updateUser('ADMIN', 'USER', { city: 'x'.repeat(256) }), status(400));
    await assert.rejects(f.service.updateUser('USER', 'USER', { FIO: 'x' }, { staffOnly: true }), status(403));
    await f.service.updateUser('WORKER', 'PARTNER', { aboutUser: 'Примечание' });
    assert.equal(f.records.get('PARTNER').aboutUser, 'Примечание');
});


test('Пустые nullable поля существующей карточки клиента сохраняются без ошибки', async () => {
    const f = fixture();
    const user = await f.service.updateUser('ADMIN', 'USER', { FIO: null, city: null, aboutUser: null });
    assert.equal(user.FIO, null);
    assert.equal(user.city, null);
    assert.equal(user.aboutUser, null);
});

test('ADMIN сохраняет и очищает календарную дату расчёта партнёра', async () => {
    const f = fixture();
    await f.service.updateUser('ADMIN', 'PARTNER', { lastSettlementDate: '2026-01-01' });
    assert.equal(f.records.get('PARTNER').lastSettlementDate, '2026-01-01');
    await f.service.updateUser('ADMIN', 'PARTNER', { lastSettlementDate: '' });
    assert.equal(f.records.get('PARTNER').lastSettlementDate, null);
    assert.equal(f.revoked.length, 0);
});

test('Дата расчёта защищена от изменения сотрудником, клиентом и некорректных значений', async () => {
    for (const actor of ['WORKER', 'USER']) {
        const f = fixture();
        await assert.rejects(f.service.updateUser(actor, actor === 'WORKER' ? 'PARTNER' : actor, { lastSettlementDate: '2026-01-01' }), status(403));
    }
    const f = fixture();
    for (const date of ['0000-01-01', '2026-02-30', '01-01-26', '2026-01-01T12:00:00Z', 123, {}]) {
        await assert.rejects(f.service.updateUser('ADMIN', 'PARTNER', { lastSettlementDate: date }), status(400));
    }
    await assert.rejects(f.service.updateUser('ADMIN', 'USER', { lastSettlementDate: '2026-01-01' }), status(400));
});

test('Партнёр меняет только собственную дату расчёта', async () => {
    const f = fixture();
    await f.service.updateUser('PARTNER', 'PARTNER', { lastSettlementDate: '2026-02-01' }, { selfOnly: true });
    assert.equal(f.records.get('PARTNER').lastSettlementDate, '2026-02-01');
    f.records.set('other-partner', { id: 'other-partner', role: 'PARTNER', phone: '+375441234567' });
    await assert.rejects(f.service.updateUser('PARTNER', 'other-partner', { lastSettlementDate: '2026-03-01' }), status(403));
    await f.service.updateUser('PARTNER', 'PARTNER', { lastSettlementDate: null }, { selfOnly: true });
    assert.equal(f.records.get('PARTNER').lastSettlementDate, null);
});

test('Сохранение даты через личный кабинет использует только авторизованного партнёра', async () => {
    const f = fixture();
    const controller = load('controllers/authController.js', {
        '../models/models': f.models,
        '../services/userAccessService': f.service,
        '../services/orderService': { recalculateUserStats() {} },
        '../services/smsCodeService': {},
        '../services/smsService': {},
        dotenv: { config() {} }
    });
    const res = { statusCode: 200, status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } };
    await controller.dataChange({ user: { id: 'PARTNER' }, account: f.records.get('PARTNER'),
        body: { id: 'USER', userId: 'USER', role: 'ADMIN', lastSettlementDate: '2026-03-01' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(f.records.get('PARTNER').lastSettlementDate, '2026-03-01');
    assert.equal(f.records.get('PARTNER').role, 'PARTNER');
    assert.equal(f.records.get('USER').lastSettlementDate, undefined);
});

test('Дату расчёта сотрудника меняют он сам и администратор', async () => {
    const { service, records } = fixture();
    const patch = { lastSettlementDate: '2026-12-01' };
    await service.updateUser('WORKER', 'WORKER', patch, { selfOnly: true });
    assert.equal(records.get('WORKER').lastSettlementDate, patch.lastSettlementDate);
    await service.updateUser('ADMIN', 'WORKER', patch);
    assert.equal(records.get('WORKER').lastSettlementDate, patch.lastSettlementDate);
});
