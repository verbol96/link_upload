import React from 'react';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { SendGroup } from './SendGroup';
import { PageAfterUpload } from './PageAfterUpload';
import { requestSmsCode, login, whoAmI } from '../../http/authApi';
import { getOneUser } from '../../http/dbApi';
import { toast } from 'sonner';
const mockDispatch = jest.fn();
const mockNavigate = jest.fn();
jest.mock('react-redux', () => ({ useDispatch: () => mockDispatch, useSelector: selector => selector({ auth: { auth: false } }) }));
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }));
jest.mock('../../http/authApi', () => ({ requestSmsCode: jest.fn(), login: jest.fn(), whoAmI: jest.fn() }));
jest.mock('../../http/dbApi', () => ({ getOneUser: jest.fn() }));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));
const phone = '+375291234567';
beforeEach(() => {
    jest.clearAllMocks(); localStorage.clear();
    requestSmsCode.mockResolvedValue({ retryAfter: 60, expiresIn: 300 });
    login.mockResolvedValue({ user: { id: 'user-id', phone }, accessToken: 'token' });
    whoAmI.mockResolvedValue({ id: 'user-id', phone });
    getOneUser.mockResolvedValue({ user: { id: 'user-id', phone }, orders: [] });
});
async function openSms(upload = jest.fn()) {
    render(<SendGroup phone={phone} upload={upload} isAuth={false} setIsValid={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Отправить заказ/ }));
    return { upload, dialog: await screen.findByRole('dialog') };
}
test('Гостевой заказ проверяет код сервером до upload, включая localhost', async () => {
    const { upload, dialog } = await openSms();
    expect(requestSmsCode).toHaveBeenCalledWith(phone);
    const input = within(dialog).getByLabelText('Код из SMS');
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { value: '1234' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отправить заказ' }));
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    expect(login).toHaveBeenCalledWith(phone, '1234');
    expect(login.mock.invocationCallOrder[0]).toBeLessThan(upload.mock.invocationCallOrder[0]);
});
test('Неверный код не вызывает upload', async () => {
    login.mockRejectedValue({ response: { status: 401, data: { message: 'Неверный код' } } });
    const { upload, dialog } = await openSms();
    fireEvent.change(within(dialog).getByLabelText('Код из SMS'), { target: { value: '1234' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отправить заказ' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Неверный код'));
    expect(upload).not.toHaveBeenCalled();
});
test('При отказе отправки код не считается отправленным', async () => {
    requestSmsCode.mockRejectedValue({ response: { status: 502, data: { message: 'Ошибка SMS' } } });
    render(<SendGroup phone={phone} upload={jest.fn()} isAuth={false} setIsValid={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Отправить заказ/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Ошибка SMS'));
    expect(screen.queryByRole('dialog')).toBeNull();
});
test('Параллельные клики не отправляют два SMS', async () => {
    let resolve;
    requestSmsCode.mockImplementation(() => new Promise(done => { resolve = done; }));
    render(<SendGroup phone={phone} upload={jest.fn()} isAuth={false} setIsValid={jest.fn()} />);
    const button = screen.getByRole('button', { name: /Отправить заказ/ });
    fireEvent.click(button); fireEvent.click(button);
    expect(requestSmsCode).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ retryAfter: 60 }));
});
test('Авторизованный пользователь оформляет без дополнительной SMS', () => {
    const upload = jest.fn();
    render(<SendGroup phone={phone} upload={upload} isAuth setIsValid={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Отправить заказ/ }));
    expect(upload).toHaveBeenCalledTimes(1);
    expect(requestSmsCode).not.toHaveBeenCalled();
    expect(login).not.toHaveBeenCalled();
});
test('При повторе загрузки существующий JWT используется без повторного кода', () => {
    localStorage.setItem('token', 'verified-checkout-jwt');
    const upload = jest.fn();
    render(<SendGroup phone={phone} upload={upload} isAuth={false} setIsValid={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Отправить заказ/ }));
    expect(upload).toHaveBeenCalledTimes(1);
    expect(login).not.toHaveBeenCalled();
    expect(requestSmsCode).not.toHaveBeenCalled();
});
test('Экран завершения не входит по телефону, открывает заказы текущей сессии', async () => {
    render(<PageAfterUpload amountPhoto={2} phone="+375441234567" />);
    await waitFor(() => expect(mockDispatch).toHaveBeenCalledWith({ type: 'authStatus', paylods: true }));
    expect(login).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Посмотреть заказ/ }));
    await waitFor(() => expect(getOneUser).toHaveBeenCalledWith(phone));
    expect(mockNavigate).toHaveBeenCalledWith('/myOrders');
});

test('В гостевом заказе локальный код подставляется и проверяется сервером', async () => {
    requestSmsCode.mockResolvedValue({ retryAfter: 60, devCode: '1234' });
    const { upload, dialog } = await openSms();
    expect(within(dialog).getByLabelText('Код из SMS').value).toBe('1234');
    expect(upload).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отправить заказ' }));
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    expect(login).toHaveBeenCalledWith(phone, '1234');
});
