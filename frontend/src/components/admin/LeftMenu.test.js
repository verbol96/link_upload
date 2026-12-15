import { act, fireEvent, render, screen } from '@testing-library/react';
import { LeftMenu } from './LeftMenu';
import { logout } from '../../http/authApi';
import privatePageReducer from '../../store/privatePageReducer';

const mockState = { order: { leftMenu: true }, auth: { auth: true }, private: { user: { role: 'ADMIN', FIO: 'Иванов' } } };
const mockDispatch = jest.fn();
jest.mock('react-redux', () => ({ useSelector: fn => fn(mockState), useDispatch: () => mockDispatch }));
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn(), useLocation: () => ({ pathname: '/web' }) }));
jest.mock('../../http/authApi', () => ({ logout: jest.fn() }));
jest.mock('../../ui/sheet', () => {
    const content = ({ children }) => children;
    return { Sheet: content, SheetContent: content, SheetHeader: content, SheetTitle: content, SheetDescription: content };
});

afterEach(() => jest.restoreAllMocks());

test('Выход ждёт очистки сессии и скрывает даже запоздавший профиль', async () => {
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    let finish;
    logout.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    mockDispatch.mockImplementation(action => {
        if (action.type === 'authStatus') mockState.auth.auth = action.paylods;
        mockState.private = privatePageReducer(mockState.private, action);
    });
    const { rerender } = render(<LeftMenu />);
    fireEvent.click(screen.getByText('Выйти'));
    expect(mockState.auth.auth).toBe(true);
    await act(async () => { finish(); });
    expect(mockState.auth.auth).toBe(false);
    expect(mockState.private).toEqual({ user: {}, order: [] });
    mockState.private.user = { role: 'ADMIN', FIO: 'Иванов' };
    rerender(<LeftMenu />);
    expect(screen.queryByText('Иванов')).toBeNull();
    expect(screen.queryByText('Выйти')).toBeNull();
    expect(screen.queryByText('Root-доступ')).toBeNull();
});
