import { fireEvent, render, screen } from '@testing-library/react';
import { getRoutesForRole } from '../routes/access';
import { $host } from '../http';
import Partners from './Partners';

jest.mock('../components/admin/NavBar', () => ({ NavBar: () => null }));
jest.mock('../http', () => ({ $host: { get: jest.fn(), put: jest.fn() } }));

test('Страница партнёров доступна только администратору', () => {
    expect(getRoutesForRole('ADMIN')).toContain('/partners');
    for (const role of ['WORKER', 'PARTNER', 'USER', 'GUEST']) {
        expect(getRoutesForRole(role)).not.toContain('/partners');
    }
});

test('После изменения даты сотрудника обновляются итоги периода', async () => {
    const row = { id: 'worker', role: 'WORKER', FIO: 'Иванов', balance: '10', orderCount: 2, rewardCount: 1, orderSum: '100' };
    $host.get.mockResolvedValueOnce({ data: [row] }).mockResolvedValueOnce({
        data: [{ ...row, lastSettlementDate: '2026-12-01', balance: '3', orderCount: 1, rewardCount: 0, orderSum: '30' }]
    });
    $host.put.mockResolvedValueOnce({});
    render(<Partners />);
    await screen.findByText('10,00 р');
    screen.getByText('2 (1)');
    fireEvent.click(screen.getByLabelText('Изменить дату расчёта'));
    fireEvent.change(screen.getByLabelText('Последний расчёт'), { target: { value: '2026-12-01' } });
    fireEvent.click(screen.getByLabelText('Сохранить дату'));
    await screen.findByText('01.12.2026');
    expect($host.put).toHaveBeenCalledWith('api/auth/clientUpdate/worker', { lastSettlementDate: '2026-12-01' });
    screen.getByText('3,00 р');
    screen.getByText('30,00 р');
    screen.getByText('1 (0)');
});
