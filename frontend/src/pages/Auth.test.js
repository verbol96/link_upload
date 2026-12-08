import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Auth } from './Auth';
import { login, requestSmsCode } from '../http/authApi';
import { getOneUser } from '../http/dbApi';
import { toast } from 'sonner';
const mockDispatch = jest.fn();
const mockNavigate = jest.fn();
jest.mock('react-redux', () => ({ useDispatch: () => mockDispatch }));
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate, useLocation: () => ({ state: null }) }));
jest.mock('../components/admin/NavBar', () => ({ NavBar: () => null }));
jest.mock('../http/authApi', () => ({ login: jest.fn(), requestSmsCode: jest.fn(), setLogUserData: jest.fn() }));
jest.mock('../http/dbApi', () => ({ getOneUser: jest.fn() }));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));
beforeEach(() => {
    jest.clearAllMocks();
    requestSmsCode.mockResolvedValue({ retryAfter: 60 });
    login.mockResolvedValue({ user: { id: 'user' }, accessToken: 'token' });
    getOneUser.mockResolvedValue({ user: { id: 'user' }, orders: [] });
});
async function requestCode() {
    render(<Auth />);
    fireEvent.change(screen.getByPlaceholderText('+375 (__) ___-__-__'), { target: { value: '+375 (29) 123-45-67' } });
    fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
    return screen.findByPlaceholderText('••••');
}
test('Пока отправка не подтверждена, кнопка показывает ожидание и блокирует повторный запрос', async () => {
    let accept;
    requestSmsCode.mockImplementationOnce(() => new Promise(resolve => { accept = resolve; }));
    const input = requestCode();

    const pending = screen.getByRole('button', { name: 'Отправляем SMS…' });
    expect(pending.disabled).toBe(true);
    expect(screen.queryByPlaceholderText('••••')).toBeNull();
    expect(requestSmsCode).toHaveBeenCalledTimes(1);

    accept({ retryAfter: 60 });
    expect((await input).value).toBe('');
});

test('Без локального кода ответ сервера оставляет поле пустым', async () => {
    const input = await requestCode();
    expect(input.value).toBe('');
    expect(requestSmsCode).toHaveBeenCalledWith('+375291234567');
    fireEvent.change(input, { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    await waitFor(() => expect(login).toHaveBeenCalledWith('+375291234567', '1234'));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/myOrders', { replace: true }));
});
test('Отказ сервера при проверке кода не авторизует пользователя', async () => {
    login.mockRejectedValue({ response: { status: 401, data: { message: 'Неверный код' } } });
    const input = await requestCode();
    fireEvent.change(input, { target: { value: '9999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Неверный код'));
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
});

test('Локальный код подставляется в форму и передаётся серверу при входе', async () => {
    requestSmsCode.mockResolvedValue({ retryAfter: 60, devCode: '1234' });
    const input = await requestCode();
    expect(input.value).toBe('1234');
    expect(login).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    await waitFor(() => expect(login).toHaveBeenCalledWith('+375291234567', '1234'));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/myOrders', { replace: true }));
});
