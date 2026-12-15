import { render, screen, waitFor } from '@testing-library/react';
import { ExpenseTrend } from './ExpenseTrend';
import { $host } from '../../http';
import { getExpenseRange, shiftMonth, today } from '../../lib/expenseUtils';
jest.mock('../../http', () => ({ $host: { get: jest.fn() } }));

test('График суммирует копейки по месяцам и загружает шесть последних месяцев', async () => {
    const month = today().slice(0, 7);
    $host.get.mockResolvedValue({ data: [
        { expenseDate: `${month}-01`, amount: '10.10' },
        { expenseDate: `${month}-02`, amount: '20.20' },
        { expenseDate: `${shiftMonth(month, -6)}-01`, amount: '999.99' }
    ] });
    render(<ExpenseTrend reload={0} />);
    await waitFor(() => expect(document.querySelectorAll('.expenses-trend-month')).toHaveLength(6));
    expect($host.get.mock.calls[0][1].params).toEqual(getExpenseRange(shiftMonth(month, -5), '6'));
    expect(document.querySelector('.expenses-trend-month:last-child').title).toContain('30,30 р');
    expect(document.querySelectorAll('.expenses-trend-month')[0].title).toContain('0,00 р');
});

test('Ошибка графика не выдаёт нулевые расходы', async () => {
    $host.get.mockRejectedValue(new Error('offline'));
    render(<ExpenseTrend reload={0} />);
    expect(await screen.findByRole('button', { name: /Не удалось загрузить/ })).toBeTruthy();
    expect(document.querySelector('.expenses-trend-chart')).toBeNull();
});
