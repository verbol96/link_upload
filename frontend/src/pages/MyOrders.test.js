import { act, fireEvent, render, waitFor, screen, within } from '@testing-library/react';
import MyOrders from './MyOrders';
import { getSettings } from '../http/dbApi';
import { $host } from '../http';
import privatePageReducer from '../store/privatePageReducer';
import { toast } from 'sonner';

const mockState = { private: { user: {}, order: [] } };
const mockDispatch = jest.fn(action => { mockState.private = privatePageReducer(mockState.private, action); });
jest.mock('react-redux', () => ({ useSelector: selector => selector(mockState), useDispatch: () => mockDispatch }));
jest.mock('../http', () => ({ $host: { put: jest.fn() } }));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('../components/admin/NavBar', () => ({ NavBar: () => null }));
jest.mock('../components/myOrders/Order', () => ({ Order: ({ order }) => <div>{order.id}</div> }));
jest.mock('../http/dbApi', () => ({ getSettings: jest.fn() }));

beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockImplementation(action => { mockState.private = privatePageReducer(mockState.private, action); });
    $host.put.mockResolvedValue({ data: [1] });
    getSettings.mockResolvedValue([]);
    mockState.private.user = { id: 'partner', role: 'PARTNER', lastSettlementDate: '2026-01-01' };
    mockState.private.order = [
        { id: 'До границы', createdAt: '2025-12-31T20:59:59Z', status: 1 },
        { id: 'Ровно граница', createdAt: '2025-12-31T21:00:00Z', status: 6 },
        { id: 'После границы', createdAt: '2026-01-02T12:00:00Z', status: 6 }
    ];
});

test('Партнёру заказы делятся по календарной дате Минска независимо от статуса', async () => {
    await act(async () => { render(<MyOrders />); });
    const current = await screen.findByRole('region', { name: 'С 01.01.2026' });
    expect(screen.queryByRole('region', { name: 'До 01.01.2026' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Показать архив' }));
    const previous = screen.getByRole('region', { name: 'До 01.01.2026' });
    expect(within(current).getByText('Ровно граница')).toBeTruthy();
    expect(within(current).getByText('После границы')).toBeTruthy();
    expect(within(previous).getByText('До границы')).toBeTruthy();
    expect(within(previous).queryByText('Ровно граница')).toBeNull();
});

test('Без даты расчёта все заказы партнёра остаются в одном разделе', async () => {
    mockState.private.user.lastSettlementDate = null;
    await act(async () => { render(<MyOrders />); });
    const current = await screen.findByRole('region', { name: 'Без расчёта' });
    expect(within(current).getByText('До границы')).toBeTruthy();
    expect(within(current).getByText('Ровно граница')).toBeTruthy();
    expect(screen.queryByRole('region', { name: /До / })).toBeNull();
});

test('У обычного клиента сохраняется разделение на текущие и архив по статусу', async () => {
    mockState.private.user.role = 'USER';
    await act(async () => { render(<MyOrders />); });
    const current = await screen.findByRole('region', { name: 'Текущие заказы' });
    expect(within(current).getByText('До границы')).toBeTruthy();
    const archive = screen.getByRole('region', { name: 'Архив заказов' });
    expect(within(archive).getByText('Ровно граница')).toBeTruthy();
});

test('Поиск фильтрует текущие заказы и архив без дополнительных запросов', async () => {
    mockState.private.order[2].order_number = 12345;
    await act(async () => { render(<MyOrders />); });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Поиск заказов' }), { target: { value: '12345' } });
    expect(screen.getByText('После границы')).toBeTruthy();
    expect(screen.queryByText('Ровно граница')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Показать архив' }));
    expect(screen.getByText('До границы')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Показать архив' }));
    expect(screen.queryByText('До границы')).toBeNull();
});

test('Партнёр сохраняет дату и сразу получает новое разделение заказов', async () => {
    await act(async () => { render(<MyOrders />); });
    fireEvent.click(screen.getByLabelText('Изменить дату расчёта'));
    fireEvent.change(screen.getByLabelText('Дата расчёта'), { target: { value: '2026-01-03' } });
    fireEvent.click(screen.getByLabelText('Сохранить дату расчёта'));
    await waitFor(() => expect(screen.queryByLabelText('Дата расчёта')).toBeNull());
    expect($host.put).toHaveBeenCalledWith('api/auth/dataChange', { lastSettlementDate: '2026-01-03' });
    expect(screen.getByText('03.01.2026')).toBeTruthy();
    expect(screen.getByText('Заказов с даты расчёта пока нет')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Показать архив' }));
    expect(screen.getByText('После границы')).toBeTruthy();
});

test('Ошибка сохранения не меняет дату, отмена сохраняет прежнюю границу', async () => {
    $host.put.mockRejectedValue(new Error('offline'));
    await act(async () => { render(<MyOrders />); });
    fireEvent.click(screen.getByLabelText('Изменить дату расчёта'));
    fireEvent.change(screen.getByLabelText('Дата расчёта'), { target: { value: '2026-01-03' } });
    fireEvent.click(screen.getByLabelText('Сохранить дату расчёта'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(mockState.private.user.lastSettlementDate).toBe('2026-01-01');
    fireEvent.click(screen.getByLabelText('Отменить изменение даты'));
    expect(screen.getByText('01.01.2026')).toBeTruthy();
});

test('Баланс считает только новый период и не зависит от поиска и показа архива', async () => {
    mockState.private.order[0].partnerReward = '99.99';
    mockState.private.order[1].partnerReward = '10.10';
    mockState.private.order[2].partnerReward = '20.20';
    await act(async () => { render(<MyOrders />); });
    expect(screen.getByTestId('partner-balance').textContent).toContain('30,30');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'нет такого заказа' } });
    expect(screen.getByTestId('partner-balance').textContent).toContain('30,30');
    fireEvent.click(screen.getByRole('button', { name: 'Показать архив' }));
    expect(screen.getByTestId('partner-balance').textContent).toContain('30,30');
    fireEvent.click(screen.getByLabelText('Изменить дату расчёта'));
    fireEvent.change(screen.getByLabelText('Дата расчёта'), { target: { value: '2026-01-03' } });
    fireEvent.click(screen.getByLabelText('Сохранить дату расчёта'));
    await waitFor(() => expect(screen.getByTestId('partner-balance').textContent).toContain('0,00'));
});
