import { expenseShortPeriodLabel, expensePeriodLabel, expenseDay, getExpenseRange, normalizeExpenseAmount, shiftMonth, totalCents } from './expenseUtils';

test('Месяц, квартальный диапазон, високосный февраль и всё время', () => {
    expect(getExpenseRange('2026-12', '1')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(getExpenseRange('2026-12', '3')).toEqual({ from: '2026-12-01', to: '2027-02-28' });
    expect(getExpenseRange('2024-02', '1').to).toBe('2024-02-29');
    expect(getExpenseRange('2026-12', 'all')).toEqual({});
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
});
test('Денежный ввод с запятой и точкой без скрытого округления', () => {
    expect(normalizeExpenseAmount('12,50')).toBe('12.50');
    expect(normalizeExpenseAmount('0.01')).toBe('0.01');
    for (const bad of ['', 'NaN', 'Infinity', '-1', '0', '1.005', '1e4', '10000000000']) expect(normalizeExpenseAmount(bad)).toBeNull();
    expect(totalCents([{ amount: '0.10' }, { amount: '0.20' }])).toBe(30);
});
test('Дата расхода имеет приоритет, старые записи показываются по Минску', () => {
    expect(expenseDay({ expenseDate: '2026-11-30', createdAt: '2026-12-01T10:00:00Z' })).toBe('2026-11-30');
    expect(expenseDay({ createdAt: '2026-11-30T22:00:00Z' })).toBe('2026-12-01');
});

test('Подписи периода и календарный год не зависят от выбранного месяца', () => {
    expect(expensePeriodLabel('2026-12', '1')).toBe('Декабрь');
    expect(expensePeriodLabel('2026-12', '1', true)).toBe('Декабрь 2026');
    expect(expensePeriodLabel('2026-03', '6')).toBe('Март — Август');
    expect(expensePeriodLabel('2026-12', '3')).toBe('Декабрь 2026 — Февраль 2027');
    expect(expensePeriodLabel('2026-12', '12')).toBe('2026');
    expect(getExpenseRange('2026-12', '12')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
});

test('Короткие подписи переключателя содержат месяц и двухзначный год', () => {
    expect(expenseShortPeriodLabel('2026-12', '1')).toBe('дек 26');
    expect(expenseShortPeriodLabel('2026-12', '2')).toBe('дек 26 — янв 27');
    expect(expenseShortPeriodLabel('2026-12', '3')).toBe('дек 26 — февр 27');
    expect(expenseShortPeriodLabel('2026-12', '12')).toBe('2026');
});
