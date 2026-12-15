import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PartnerReward } from './PartnerReward';
import { $host } from '../../http';
import { toast } from 'sonner';
const mockDispatch = jest.fn();
jest.mock('react-redux', () => ({ useDispatch: () => mockDispatch }));
jest.mock('../../http', () => ({ $host: { put: jest.fn() } }));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));
const order = { id: 'mine', partnerReward: '5.00' };
beforeEach(() => { jest.clearAllMocks(); });

test('Сохраняется отдельная сумма с копейками и обновляется заказ в Redux', async () => {
    $host.put.mockResolvedValue({ data: { partnerReward: '12.30' } });
    render(<PartnerReward order={order} />);
    fireEvent.click(screen.getByLabelText('Изменить вознаграждение'));
    fireEvent.change(screen.getByLabelText('Сумма вознаграждения, р'), { target: { value: '12,30' } });
    fireEvent.click(screen.getByLabelText('Сохранить вознаграждение'));
    await waitFor(() => expect(screen.queryByLabelText('Сумма вознаграждения, р')).toBeNull());
    expect($host.put).toHaveBeenCalledWith('api/order/updateOrder/mine', { partnerReward: '12.30' });
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'UPDATE_ORDER', payload: { orderId: 'mine', data: { partnerReward: '12.30' } } });
});

test('Неверная сумма не отправляется, двойной клик не дублирует запрос, ошибка сохраняет ввод', async () => {
    let reject;
    $host.put.mockImplementation(() => new Promise((resolve, fail) => { reject = fail; }));
    render(<PartnerReward order={order} />);
    fireEvent.click(screen.getByLabelText('Изменить вознаграждение'));
    const field = screen.getByLabelText('Сумма вознаграждения, р');
    const save = screen.getByLabelText('Сохранить вознаграждение');
    fireEvent.change(field, { target: { value: '-1' } });
    fireEvent.click(save);
    expect($host.put).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: '10' } });
    fireEvent.click(save);
    fireEvent.click(save);
    expect($host.put).toHaveBeenCalledTimes(1);
    await act(async () => reject(new Error('offline')));
    expect(field.value).toBe('10');
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
});
