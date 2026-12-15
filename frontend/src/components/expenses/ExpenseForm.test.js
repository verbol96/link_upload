import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ExpenseForm } from './ExpenseForm';
import { $host } from '../../http';
import { today } from '../../lib/expenseUtils';
import { toast } from 'sonner';
jest.mock('../../http', () => ({ $host: { post: jest.fn(), put: jest.fn() } }));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
beforeEach(() => { jest.clearAllMocks(); });

test('Добавление сохраняет категорию, дату и сумму, закрывает форму', async () => {
    const saved = jest.fn();
    const close = jest.fn();
    $host.post.mockResolvedValue({ data: { id: 'saved' } });
    render(<ExpenseForm mode="add" onClose={close} onSaved={saved} />);
    fireEvent.change(screen.getByLabelText('Категория'), { target: { value: 'rent' } });
    fireEvent.change(screen.getByLabelText('Дата расхода'), { target: { value: '2026-11-30' } });
    fireEvent.change(screen.getByLabelText('Сумма, р'), { target: { value: '25,50' } });
    fireEvent.change(screen.getByLabelText('Заметка'), { target: { value: ' Аренда ' } });
    expect(screen.queryByRole('button', { name: 'Сохранить и добавить ещё' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(saved).toHaveBeenCalled());
    expect($host.post).toHaveBeenCalledWith('api/expense/add', { category: 'rent', expenseDate: '2026-11-30', amount: '25.50', title: 'Аренда' });
    expect(screen.getByLabelText('Категория').value).toBe('rent');
    expect(screen.getByLabelText('Дата расхода').value).toBe('2026-11-30');
    expect(close).toHaveBeenCalledTimes(1);
});

test('Двойное нажатие не создаёт дубликат; ошибка сохраняет введённые данные', async () => {
    let reject;
    $host.post.mockImplementation(() => new Promise((resolve, fail) => { reject = fail; }));
    render(<ExpenseForm mode="add" onClose={jest.fn()} onSaved={jest.fn()} />);
    fireEvent.change(screen.getByLabelText('Сумма, р'), { target: { value: '10' } });
    const button = screen.getByRole('button', { name: 'Сохранить' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect($host.post).toHaveBeenCalledTimes(1);
    await act(async () => reject(new Error('offline')));
    expect(screen.getByLabelText('Сумма, р').value).toBe('10');
    expect(toast.error).toHaveBeenCalled();
});

test('Редактирование использует дату покупки и PUT, неверная сумма не отправляется', async () => {
    const close = jest.fn();
    $host.put.mockResolvedValue({ data: { id: 'old' } });
    render(<ExpenseForm mode="edit" expense={{ id: 'old', category: 'rent', amount: '12.30', expenseDate: '2026-11-30', createdAt: `${today()}T10:00:00Z` }} onClose={close} onSaved={jest.fn()} />);
    expect(screen.getByLabelText('Дата расхода').value).toBe('2026-11-30');
    fireEvent.change(screen.getByLabelText('Сумма, р'), { target: { value: '1.005' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect($host.put).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Сумма, р'), { target: { value: '12.30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect($host.put.mock.calls[0][0]).toBe('api/expense/update/old');
});
