const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const values = require('../services/expenseValues');

function fixture() {
    const calls = [];
    const rows = [];
    const make = data => ({ ...data, toJSON() { const { toJSON, update, destroy, ...row } = this; return row; }, async update(patch) { calls.push(['update', patch]); Object.assign(this, patch); }, async destroy() { calls.push(['destroy']); } });
    const Expense = {
        async findAll(options) { calls.push(['findAll', options]); return rows; },
        async create(data) { calls.push(['create', data]); return make({ id: 'test-id', ...data }); },
        async findByPk(id) { return rows.find(row => row.id === id); }
    };
    const Op = { gte: Symbol('gte'), lte: Symbol('lte') };
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../controllers/expenseController.js'), 'utf8'), {
        module, require: name => name === '../models/models' ? { Expense } : name === 'sequelize' ? { Op } : values,
        console: { error() {} }
    });
    const res = { code: 200, status(code) { this.code = code; return this; }, json(data) { this.data = data; return this; } };
    return { controller: module.exports, calls, rows, make, res, Op };
}

test('Валидация суммы и даты не пропускает NaN, бесконечность, лишние копейки и несуществующие дни', () => {
    assert.equal(values.amount('12,5'), '12.50');
    assert.equal(values.amount('0.01'), '0.01');
    assert.equal(values.expenseDate('2024-02-29'), '2024-02-29');
    for (const bad of [NaN, Infinity, null, [], {}, '', 'abc', '1e2', '1.005', 0, -1, '10000000000']) assert.throws(() => values.amount(bad), error => error.status === 400);
    for (const bad of ['2026-02-29', '2026-13-01', '', null]) assert.throws(() => values.expenseDate(bad));
});

test('Добавление и редактирование сохраняет дату покупки отдельно от создания, API суммы остаётся числом', async () => {
    const f = fixture();
    await f.controller.add({ body: { category: 'rent', amount: '120,50', title: ' аренда ', expenseDate: '2026-11-30' } }, f.res);
    assert.equal(f.res.code, 200);
    assert.equal(f.res.data.amount, 120.5);
    assert.equal(f.res.data.expenseDate, '2026-11-30');
    assert.equal(f.calls[0][1].amount, '120.50');
    f.rows.push(f.make({ id: 'test-id', amount: '120.50', expenseDate: '2026-11-30', createdAt: '2026-12-12T10:00:00Z' }));
    await f.controller.update({ params: { id: 'test-id' }, body: { amount: '0.20', expenseDate: '2026-10-10' } }, f.res);
    assert.equal(f.res.data.createdAt, '2026-12-12T10:00:00Z');
    assert.equal(f.res.data.expenseDate, '2026-10-10');
    assert.equal(f.res.data.amount, 0.2);
});

test('Старое добавление без даты получает сегодня, неверные суммы не записываются', async () => {
    const f = fixture();
    await f.controller.add({ body: { category: 'rent', amount: 10 } }, f.res);
    assert.equal(f.res.data.expenseDate, values.today());
    const count = f.calls.length;
    await f.controller.add({ body: { category: 'rent', amount: 'Infinity' } }, f.res);
    assert.equal(f.res.code, 400);
    assert.equal(f.calls.length, count);
});

test('Период фильтрует дату расхода, всё время не устанавливает границы, старый ISO совместим', async () => {
    const f = fixture();
    await f.controller.getAll({ query: { from: '2026-12-01', to: '2026-12-31' } }, f.res);
    const where = f.calls[0][1].where;
    assert.equal(where.expenseDate[f.Op.gte], '2026-12-01');
    assert.equal(where.expenseDate[f.Op.lte], '2026-12-31');
    assert.equal(where.createdAt, undefined);
    await f.controller.getAll({ query: {} }, f.res);
    assert.equal(f.calls[1][1].where.expenseDate, undefined);
    await f.controller.getAll({ query: { from: '2026-11-30T21:00:00.000Z' } }, f.res);
    assert.equal(f.calls[2][1].where.expenseDate[f.Op.gte], '2026-12-01');
    await f.controller.getAll({ query: { from: '2026-12-31', to: '2026-12-01' } }, f.res);
    assert.equal(f.res.code, 400);
});

test('Статистика суммирует копейки точно', async () => {
    const f = fixture();
    f.rows.push(f.make({ category: 'photopaper', amount: '0.10' }), f.make({ category: 'photopaper', amount: '0.20' }), f.make({ category: 'rent', amount: '0.20' }));
    await f.controller.getStats({ query: {} }, f.res);
    assert.equal(f.res.data.total, 0.5);
    assert.equal(f.res.data.totalProduction, 0.3);
    assert.equal(f.res.data.totalAdmin, 0.2);
    assert.equal(f.res.data.byCategory[0].value, 0.3);
});
