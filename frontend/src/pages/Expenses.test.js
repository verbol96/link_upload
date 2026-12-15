import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Expenses from './Expenses';
import { $host } from '../http';
import { today } from '../lib/expenseUtils';

jest.mock('../components/expenses/ExpenseTrend', () => ({ ExpenseTrend: () => null }));
jest.mock('../http', () => ({ $host: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() } }));
jest.mock('../components/admin/NavBar', () => ({ NavBar: () => null }));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
const month = today().slice(0, 7);
const rows = [
    { id: 'paper', category: 'photopaper', amount: 10.1, expenseDate: `${month}-01`, title: 'Бумага Fujifilm', createdAt: `${month}-02T10:00:00Z` },
    { id: 'rent', category: 'rent', amount: 20.2, expenseDate: `${month}-02`, title: 'Мастерская', createdAt: `${month}-02T10:00:00Z` }
];
beforeEach(() => { jest.clearAllMocks(); $host.get.mockResolvedValue({ data: rows }); });

test('Все суммы обновляются сверху по группе и категории, сброс возвращает исходные фильтры', async () => {
    render(<Expenses />);
    await screen.findByRole('table');
    expect(screen.queryByLabelText('Поиск расходов')).toBeNull();
    expect(screen.queryByText('Журнал расходов')).toBeNull();
    expect(screen.getByTestId('period-total').textContent.replace(/\s/g, '')).toBe('30,30р');
    fireEvent.change(screen.getByLabelText('Категория расходов'), { target: { value: 'photopaper' } });
    expect(screen.getByTestId('period-total').textContent).toContain('10,10');
    expect(screen.getByTestId('production-total').textContent).toContain('10,10');
    expect(screen.getByTestId('admin-total').textContent).toContain('0,00');
    fireEvent.change(screen.getByLabelText('Группа расходов'), { target: { value: 'admin' } });
    expect(screen.getByTestId('period-total').textContent).toContain('20,20');
    expect(screen.getByTestId('production-total').textContent).toContain('0,00');
    fireEvent.change(screen.getByLabelText('Сортировка расходов'), { target: { value: 'amount_asc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
    expect(screen.getByTestId('period-total').textContent).toContain('30,30');
    expect(screen.getByLabelText('Категория расходов').value).toBe('all');
    expect(screen.getByLabelText('Сортировка расходов').value).toBe('date_desc');
    expect($host.get).toHaveBeenCalledTimes(1);
});

test('Всё время не ограничено, переключатель показывает месяц буквами, а год — цифрами', async () => {
    render(<Expenses />);
    await screen.findByRole('table');
    expect(screen.getByLabelText('Длительность периода').value).toBe('1');
    expect(screen.getByTestId('period-picker-label').textContent).toMatch(/[А-Яа-я]/);
    expect(screen.getByTestId('period-picker-label').textContent).not.toMatch(/\d/);
    fireEvent.change(screen.getByLabelText('Длительность периода'), { target: { value: 'all' } });
    await waitFor(() => expect($host.get.mock.calls.at(-1)[1].params).toEqual({}));
    expect(screen.queryByLabelText('Предыдущий период')).toBeNull();
    fireEvent.change(screen.getByLabelText('Длительность периода'), { target: { value: '12' } });
    await screen.findByRole('table');
    const year = month.slice(0, 4);
    expect(screen.getByLabelText('Год расходов').value).toBe(year);
    expect($host.get.mock.calls.at(-1)[1].params).toEqual({ from: `${year}-01-01`, to: `${year}-12-31` });
    fireEvent.click(screen.getByLabelText('Предыдущий период'));
    await waitFor(() => expect($host.get.mock.calls.at(-1)[1].params.from).toBe(`${Number(year) - 1}-01-01`));
    await screen.findByRole('table');
});

test('Три месяца показываются диапазоном и переключаются целыми периодами', async () => {
    render(<Expenses />);
    await screen.findByRole('table');
    fireEvent.change(screen.getByLabelText('Месяц расходов'), { target: { value: '2026-12' } });
    fireEvent.change(screen.getByLabelText('Длительность периода'), { target: { value: '3' } });
    expect(screen.getByTestId('period-picker-label').textContent).toBe('Декабрь 2026 — Февраль 2027');
    fireEvent.click(screen.getByLabelText('Следующий период'));
    expect(screen.getByTestId('period-picker-label').textContent).toBe('Март — Май');
    await waitFor(() => expect($host.get.mock.calls.at(-1)[1].params).toEqual({ from: '2027-03-01', to: '2027-05-31' }));
    await screen.findByRole('table');
});

test('Показать ещё 10 и показать все раскрывают список без дополнительных запросов', async () => {
    $host.get.mockResolvedValue({ data: Array.from({ length: 25 }, (_, index) => ({ ...rows[0], id: String(index) })) });
    render(<Expenses />);
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(11);
    fireEvent.click(screen.getByRole('button', { name: 'Показать ещё 10' }));
    expect(within(table).getAllByRole('row')).toHaveLength(21);
    fireEvent.click(screen.getByRole('button', { name: 'Показать все' }));
    expect(within(table).getAllByRole('row')).toHaveLength(26);
    expect(screen.getByText('Показано 25 из 25')).toBeTruthy();
    expect($host.get).toHaveBeenCalledTimes(1);
});

test('Запоздавший ответ предыдущего периода не заменяет свежие данные', async () => {
    let oldResponse;
    $host.get.mockImplementationOnce(() => new Promise(resolve => { oldResponse = resolve; })).mockResolvedValue({ data: [rows[1]] });
    render(<Expenses />);
    fireEvent.click(screen.getByLabelText('Предыдущий период'));
    await screen.findByRole('table');
    expect(screen.getByTestId('period-total').textContent).toContain('20,20');
    await act(async () => oldResponse({ data: [rows[0]] }));
    expect(screen.getByTestId('period-total').textContent).toContain('20,20');
});

test('Ошибка не выглядит пустым журналом, повторная загрузка восстанавливает список', async () => {
    $host.get.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ data: rows });
    render(<Expenses />);
    await screen.findByRole('alert');
    expect(screen.queryByText('За этот период расходов пока нет')).toBeNull();
    expect(screen.getByTestId('period-total').textContent).toBe('—');
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    await screen.findByRole('table');
    expect(screen.queryByRole('alert')).toBeNull();
});

test('В списке доступны редактирование и удаление без кнопки повтора', async () => {
    render(<Expenses />);
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: /Повторить расход/ })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Редактировать расход Бумага Fujifilm' })[0]);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByLabelText('Сумма, р').value).toBe('10.1');
    expect($host.post).not.toHaveBeenCalled();
});

test('Полный диапазон дат и сброс периода возвращают текущий месяц', async () => {
    render(<Expenses />);
    await screen.findByRole('table');
    fireEvent.change(screen.getByLabelText('Месяц расходов'), { target: { value: '2026-07' } });
    fireEvent.change(screen.getByLabelText('Длительность периода'), { target: { value: '6' } });
    expect(screen.getByText('1 июля 2026 - 31 декабря 2026')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Сбросить период'));
    expect(screen.getByLabelText('Длительность периода').value).toBe('1');
    expect(screen.getByLabelText('Месяц расходов').value).toBe(month);
    await screen.findByRole('table');
    fireEvent.change(screen.getByLabelText('Длительность периода'), { target: { value: 'all' } });
    await screen.findByRole('table');
    expect(document.querySelector('.expenses-current-period').textContent).toMatch(/^1 .+ 20\d{2} - 2 .+ 20\d{2}$/);
});

test('Мобильные группы и переключение вида сохраняют фильтры без новых запросов', async () => {
    render(<Expenses />);
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: 'Группа расходов: Все. Переключить' }));
    expect(screen.getByTestId('period-total').textContent).toContain('10,10');
    expect(screen.getByLabelText('Группа расходов').value).toBe('production');
    fireEvent.click(screen.getByRole('button', { name: 'Показать график категорий' }));
    expect(document.querySelector('.expenses-workspace').dataset.mobileView).toBe('chart');
    fireEvent.change(screen.getByLabelText('Категория расходов'), { target: { value: 'photopaper' } });
    fireEvent.click(screen.getByRole('button', { name: 'Показать список расходов' }));
    expect(document.querySelector('.expenses-workspace').dataset.mobileView).toBe('list');
    expect(screen.getByLabelText('Категория расходов').value).toBe('photopaper');
    expect($host.get).toHaveBeenCalledTimes(1);
});

test('Меню мобильного расхода открывает редактирование выбранной записи', async () => {
    render(<Expenses />);
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: 'Действия расхода Бумага Fujifilm' }));
    fireEvent.click(screen.getByRole('button', { name: 'Редактировать', exact: true }));
    expect(screen.getByLabelText('Сумма, р').value).toBe('10.1');
    expect(screen.getByLabelText('Заметка').value).toBe('Бумага Fujifilm');
    expect($host.put).not.toHaveBeenCalled();
});
