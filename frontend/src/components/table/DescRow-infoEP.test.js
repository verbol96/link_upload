import { fireEvent, render, screen, within } from '@testing-library/react';
import MyModalComponent from './DescRow-infoEP';
import { checkOrderEP, getOrderHistoryEP } from '../../http/epApi';

jest.mock('../../http/epApi', () => ({ checkOrderEP: jest.fn(), getOrderHistoryEP: jest.fn() }));

beforeEach(() => jest.clearAllMocks());

test('Компактная история сохраняет все события, сведения об отправлении раскрываются отдельно', async () => {
    checkOrderEP.mockResolvedValue({
        receiver: { surname: 'Иванов', name: 'Иван', phone_number: '375291234567' },
        stores: { finish: { name: 'Отделение Минск' } },
        status: { name: 'Доставлено' }, weight: 0.5, payment_amount: 25
    });
    getOrderHistoryEP.mockResolvedValue([
        { id: 1, created_at: '2026-12-01 09:00:00', status_to: { name: 'Принято' }, info: 'Гродно' },
        { id: 2, created_at: '2026-12-02 12:30:00', status_to: { name: 'Доставлено' }, info: 'Минск' }
    ]);
    render(<MyModalComponent isOpen closeModal={jest.fn()} codeOutside="123456789" />);
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('columnheader').map(el => el.textContent)).toEqual(['Дата и время', 'Статус', 'Описание']);
    expect(within(table).getAllByRole('cell').map(el => el.textContent)).toEqual([
        '02.12.2026 (12:30)', 'Доставлено', 'Минск', '01.12.2026 (09:00)', 'Принято', 'Гродно'
    ]);
    const summary = screen.getByText('Доставлено', { selector: 'summary span.font-semibold' }).closest('summary');
    const details = summary.closest('details');
    expect(details.open).toBe(false);
    fireEvent.click(summary);
    expect(details.open).toBe(true);
    expect(within(details).getByText('+375291234567')).toBeTruthy();
    expect(within(details).getByText('Отделение Минск')).toBeTruthy();
    expect(checkOrderEP).toHaveBeenCalledTimes(1);
    expect(getOrderHistoryEP).toHaveBeenCalledTimes(1);
});

test('Ошибка данных отправления не скрывает историю', async () => {
    checkOrderEP.mockRejectedValue(new Error('offline'));
    getOrderHistoryEP.mockResolvedValue([{ id: 1, created_at: '2026-12-01 09:00:00', status_to: { name: 'Принято' } }]);
    render(<MyModalComponent isOpen closeModal={jest.fn()} codeOutside="123456789" />);
    expect(await screen.findByText('Принято')).toBeTruthy();
    expect(await screen.findByText('Не удалось получить информацию об отправлении')).toBeTruthy();
});

test('Закрытая модалка не запрашивает статусы', () => {
    render(<MyModalComponent isOpen={false} closeModal={jest.fn()} codeOutside="123456789" />);
    expect(checkOrderEP).not.toHaveBeenCalled();
    expect(getOrderHistoryEP).not.toHaveBeenCalled();
});
