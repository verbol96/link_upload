import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BelpostTracking } from './BelpostTracking';
import { $host } from '../../http';

jest.mock('../../http', () => ({ $host: { post: jest.fn() } }));
jest.mock('../../ui/button', () => ({ Button: ({ children, variant, size, ...props }) => <button {...props}>{children}</button> }));

beforeEach(() => jest.clearAllMocks());

test('Запрашивает историю только по клику и блокирует повторные клики', async () => {
    let complete;
    $host.post.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    render(<BelpostTracking number="bv182135407by" />);
    expect($host.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Проверить' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    const pending = screen.getByRole('button', { name: 'Проверяем…', hidden: true });
    expect(pending.disabled).toBe(true);
    fireEvent.click(pending);
    expect($host.post).toHaveBeenCalledTimes(1);
    expect($host.post).toHaveBeenCalledWith('api/order/belpost/check', { number: 'BV182135407BY' });
    complete({ data: { number: 'BV182135407BY', history: [{ event: 'Вручено', date: '2026-12-08 15:59', place: 'Минск' }] } });
    expect(await screen.findByText('Вручено')).toBeTruthy();
    expect(within(screen.getByRole('dialog')).getByText('Вручено')).toBeTruthy();
    expect(screen.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(['Дата и время', 'Статус', 'Место']);
    expect(screen.getAllByRole('cell').map(cell => cell.textContent)).toEqual(['08.12.2026 (15:59)', 'Вручено', 'Минск']);
    expect(screen.getByRole('button', { name: 'Проверить', hidden: true }).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect($host.post).toHaveBeenCalledTimes(1);
});

test('Без трек-номера доступна только печать, она не запрашивает статусы', () => {
    const print = jest.fn();
    render(<BelpostTracking number="" onPrint={print} />);
    expect(screen.queryByRole('button', { name: 'Проверить' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Печать ярлыка' }));
    expect(print).toHaveBeenCalledTimes(1);
    expect($host.post).not.toHaveBeenCalled();
});

test('Печать и проверка находятся рядом, пустая история показана в модалке', async () => {
    $host.post.mockResolvedValue({ data: { number: 'BV182135407BY', history: [] } });
    const print = jest.fn();
    render(<BelpostTracking number="BV182135407BY" onPrint={print} />);
    const printButton = screen.getByRole('button', { name: 'Печать ярлыка' });
    const checkButton = screen.getByRole('button', { name: 'Проверить' });
    expect(printButton.parentElement).toBe(checkButton.parentElement);
    fireEvent.click(printButton);
    expect(print).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(checkButton);
    expect(await screen.findByText('История отправления пока отсутствует')).toBeTruthy();
});

test('Показывает ограничение запросов без автоматического повтора', async () => {
    $host.post.mockRejectedValue({ response: { data: { message: 'Белпочта ограничила запросы. Попробуйте позже' } } });
    render(<BelpostTracking number="BV182135407BY" />);
    fireEvent.click(screen.getByRole('button', { name: 'Проверить' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('ограничила'));
    expect($host.post).toHaveBeenCalledTimes(1);
});
