const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mergedPartnerReward } = require('../services/partnerReward');
const main = { userId: 'partner', partnerReward: '10.10', createdAt: '2026-01-02T00:00:00+03:00' };
const joined = { userId: 'partner', partnerReward: '20.20', createdAt: '2026-01-03T00:00:00+03:00' };
test('Объединение сохраняет вознаграждение в одном расчётном периоде с точностью до копейки', () => {
    assert.equal(mergedPartnerReward(main, joined, '2026-01-01'), '30.30');
    assert.equal(mergedPartnerReward({ ...main, partnerReward: null }, joined, null), '20.20');
    assert.equal(mergedPartnerReward({ ...main, partnerReward: null }, { ...joined, partnerReward: null }, null), undefined);
});
test('Объединение не переносит начисления между партнёрами или расчётными периодами', () => {
    assert.throws(() => mergedPartnerReward(main, { ...joined, userId: 'other' }, null), error => error.status === 409);
    assert.throws(() => mergedPartnerReward(main, { ...joined, createdAt: '2025-12-31T12:00:00+03:00' }, '2026-01-01'), error => error.status === 409);
});
