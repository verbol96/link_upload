const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fixture(post) {
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../controllers/belpostController.js'), 'utf8'), {
        exports: module.exports, require: () => ({ post })
    });
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(data) { this.data = data; return this; } };
    return { check: module.exports.check, res };
}

test('Некорректный номер не вызывает Белпочту', async () => {
    const { check, res } = fixture(() => { throw new Error('unexpected request'); });
    await check({ body: { number: 'https://other.example/' } }, res);
    assert.equal(res.statusCode, 400);
});

test('Один запрос, нормализация номера, история от нового к старому без лишних полей', async () => {
    let calls = 0;
    const { check, res } = fixture(async (url, body, options) => {
        calls++;
        assert.equal(url, 'https://api.belpost.by/api/v1/tracking');
        assert.equal(body.number, 'BV182135407BY');
        assert.equal(options.timeout, 15000);
        assert.equal(options.maxRedirects, 0);
        return { data: { data: [{ number: body.number, steps: [
            { event: 'Принято', timestamp: 1, created_at: '2026-12-04', private: 'hidden' },
            { event: 'Вручено', timestamp: 2, place: 'Минск', place_index: '220033' }
        ] }] } };
    });
    await check({ body: { number: ' bv182135407by ' } }, res);
    assert.equal(calls, 1);
    assert.equal(res.data.history[0].event, 'Вручено');
    assert.equal(res.data.history[1].private, undefined);
});

test('Пустая история, неизвестный формат, ограничение и таймаут без повторных попыток', async () => {
    for (const [response, expected] of [
        [{ data: { data: [{ number: 'BV182135407BY', steps: [] }] } }, 200],
        [{ data: '<html>captcha</html>' }, 502],
        [Object.assign(new Error('limited'), { response: { status: 429 } }), 429],
        [new Error('timeout'), 502]
    ]) {
        let calls = 0;
        const { check, res } = fixture(async () => {
            calls++;
            if (response instanceof Error) throw response;
            return response;
        });
        await check({ body: { number: 'BV182135407BY' } }, res);
        assert.equal(res.statusCode, expected);
        assert.equal(calls, 1);
    }
});
