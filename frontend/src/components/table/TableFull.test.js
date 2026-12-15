import { fireEvent, render, screen } from '@testing-library/react';
import { TableFull } from './TableFull';
import { $host } from '../../http/index';

const mockDispatch = jest.fn();
const mockState = {
    private: { user: { role: 'ADMIN' } },
    order: { order: [] }
};
jest.mock('react-redux', () => ({
    useDispatch: () => mockDispatch,
    useSelector: selector => selector(mockState)
}));
jest.mock('../../http/index', () => ({ $host: { get: jest.fn() } }));
jest.mock('./TableRow', () => ({ TableRow: ({ order }) => <div data-testid="order">{order.FIO}</div> }));
jest.mock('./TableFooter', () => ({ TableFooter: ({ filteredOrders }) => <div data-testid="count">{filteredOrders.length}</div> }));

const order = (FIO, createdAt, price = 1) => ({
    id: FIO, FIO, createdAt, price, status: 1, typePost: 'E', photos: [], user: {}
});
const names = () => screen.queryAllByTestId('order').map(el => el.textContent);

beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-12T12:00:00+03:00'));
    mockState.order.order = [
        order('Вчера', '2026-12-11T23:59:59+03:00', 30),
        order('Утром', '2026-12-12T00:00:00+03:00', 10),
        order('Вечером', '2026-12-12T23:59:59+03:00', 20),
        order('Завтра', '2026-12-13T00:00:00+03:00', 40)
    ];
    $host.get.mockResolvedValue({ data: { orders: [], users: [], settings: [] } });
});
afterEach(() => jest.useRealTimers());

test('Фильтр выключен по умолчанию, включается за сегодня, листает дни и сбрасывается', async () => {
    render(<TableFull />);
    await screen.findByText('Утром');
    const normal = names();
    const toggle = screen.getByRole('button', { name: 'Фильтр заказов за день' });
    const prev = screen.getByRole('button', { name: 'Предыдущий день' });
    const next = screen.getByRole('button', { name: 'Следующий день' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(true);
    fireEvent.click(toggle);
    expect(names()).toEqual(['Вечером', 'Утром']);
    expect(screen.getByTestId('count').textContent).toBe('2');
    fireEvent.click(prev);
    expect(names()).toEqual(['Вчера']);
    fireEvent.click(next);
    fireEvent.click(next);
    expect(names()).toEqual(['Завтра']);
    fireEvent.click(next);
    expect(names()).toEqual([]);
    fireEvent.click(toggle);
    expect(names()).toEqual(normal);
    fireEvent.click(toggle);
    expect(names()).toEqual(['Вечером', 'Утром']);
    expect($host.get).toHaveBeenCalledTimes(1);
});

test('День работает вместе с сортировкой по цене и поиском', async () => {
    render(<TableFull />);
    await screen.findByText('Утром');
    fireEvent.click(screen.getByRole('button', { name: 'Фильтр заказов за день' }));
    fireEvent.click(screen.getByTitle('Сортировать по цене (от большей к меньшей)'));
    expect(names()).toEqual(['Вечером', 'Утром']);
    fireEvent.change(screen.getByPlaceholderText('Поиск'), { target: { value: 'Утром' } });
    expect(names()).toEqual(['Утром']);
});

test('Стрелки корректно переходят через границу года', async () => {
    jest.setSystemTime(new Date('2027-01-01T00:30:00+03:00'));
    mockState.order.order = [order('Декабрь', '2026-12-31T23:59:00+03:00'), order('Январь', '2027-01-01T00:10:00+03:00')];
    render(<TableFull />);
    await screen.findByText('Январь');
    fireEvent.click(screen.getByRole('button', { name: 'Фильтр заказов за день' }));
    expect(names()).toEqual(['Январь']);
    fireEvent.click(screen.getByRole('button', { name: 'Предыдущий день' }));
    expect(names()).toEqual(['Декабрь']);
    fireEvent.click(screen.getByRole('button', { name: 'Следующий день' }));
    expect(names()).toEqual(['Январь']);
});

test.each(['glossy', 'lustre'])('Фильтр %s учитывает бумагу только фотографий', async paper => {
    mockState.order.order = [
        { ...order('Фотографии', '2026-12-12T10:00:00+03:00'), photos: [{ type: 'photo', paper }] },
        ...['magnit', 'holst', 'poster'].map(type => ({ ...order(type, '2026-12-12T10:00:00+03:00'), photos: [{ type, paper }] })),
        { ...order('Смешанный', '2026-12-12T10:00:00+03:00'), photos: [{ type: 'photo', paper: paper === 'glossy' ? 'lustre' : 'glossy' }, { type: 'magnit', paper }] }
    ];
    render(<TableFull />);
    await screen.findByText('Фотографии');
    fireEvent.click(screen.getByRole('button', { name: paper, exact: true }));
    expect(names()).toEqual(['Фотографии']);
    fireEvent.click(screen.getByRole('button', { name: paper, exact: true }));
    expect(names()).toHaveLength(5);
});
