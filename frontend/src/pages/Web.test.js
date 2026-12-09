import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Web from './Web';
import { $host } from '../http';
import { login, requestSmsCode } from '../http/authApi';
import { createDir, uploadFiles } from '../http/cloudApi';
import { getSettings } from '../http/dbApi';

const mockState = {
    auth: { auth: true },
    private: { user: { FIO: 'Покупатель', phone: '+375291234567', typePost: 'E' } }
};

jest.mock('react-redux', () => ({ useSelector: selector => selector(mockState) }));
jest.mock('uuid', () => {
    let nextId = 0;
    return { v4: () => `position-${++nextId}` };
});
jest.mock('../http', () => ({ $host: { post: jest.fn() } }));
jest.mock('../http/authApi', () => ({ login: jest.fn(), requestSmsCode: jest.fn(), setLogUser: jest.fn() }));
jest.mock('../http/cloudApi', () => ({ createDir: jest.fn(), uploadFiles: jest.fn() }));
jest.mock('../http/dbApi', () => ({ getSettings: jest.fn() }));
jest.mock('../components/admin/NavBar', () => ({ NavBar: () => null }));
jest.mock('../components/web/ContactForm', () => ({ ContactForm: () => null }));
jest.mock('../components/web/PageAfterUpload', () => ({ PageAfterUpload: () => null }));
jest.mock('../components/web/PageUpload', () => ({ PageUpload: () => null }));
jest.mock('../components/web/FileForm', () => ({
    FileForm: ({ setFormats }) => (
        <button type="button" onClick={() => setFormats(formats => [{
            ...formats[0], files: [{ file: new File(['print'], 'print.jpg') }]
        }])}>Добавить фото заказа</button>
    )
}));

const giftNote = 'Добавлен фотомагнит 5×8 см в подарок';
const previousObserver = global.IntersectionObserver;
const previousCreateObjectURL = URL.createObjectURL;
const previousRevokeObjectURL = URL.revokeObjectURL;

beforeAll(() => {
    jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
    global.IntersectionObserver = class { observe() {} disconnect() {} };
    URL.createObjectURL = jest.fn(() => 'blob:gift');
    URL.revokeObjectURL = jest.fn();
});
afterAll(() => {
    window.scrollTo.mockRestore();
    global.IntersectionObserver = previousObserver;
    URL.createObjectURL = previousCreateObjectURL;
    URL.revokeObjectURL = previousRevokeObjectURL;
});

beforeEach(() => {
    jest.clearAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    getSettings.mockResolvedValue([{ title: 'а6', price: 12 }, { type: 'magnit', title: '5x8', paper: 'glossy' }]);
    $host.post.mockResolvedValue({ data: { id: 'order-id', order_number: 101 } });
    createDir.mockImplementation(async name => ({ id: name }));
    requestSmsCode.mockResolvedValue({ retryAfter: 60 });
    login.mockResolvedValue({});
});

async function openGiftPrompt(authenticated) {
    mockState.auth.auth = authenticated;
    render(<Web />);
    fireEvent.click(screen.getByRole('button', { name: 'Добавить фото заказа' }));
    await screen.findByText(/12\.00/);
    fireEvent.click(screen.getByRole('button', { name: 'Отправить заказ' }));
    return within(screen.getByRole('dialog', { name: /Вам подарок/ }));
}

test.each([true, false])('Фото магнита и примечание доходят до заказа (уже вошёл: %s)', async authenticated => {
    const prompt = await openGiftPrompt(authenticated);
    const file = new File(['gift'], 'gift.jpg', { type: 'image/jpeg' });
    fireEvent.change(prompt.getByLabelText('Выбрать фото для магнита'), { target: { files: [file] } });
    fireEvent.click(prompt.getByRole('button', { name: 'Продолжить' }));

    if (!authenticated) {
        const sms = within(await screen.findByRole('dialog'));
        expect(requestSmsCode).toHaveBeenCalledWith(mockState.private.user.phone);
        expect($host.post).not.toHaveBeenCalled();
        fireEvent.change(sms.getByLabelText('Код из SMS'), { target: { value: '1234' } });
        fireEvent.click(sms.getByRole('button', { name: 'Отправить заказ' }));
    } else {
        expect(requestSmsCode).not.toHaveBeenCalled();
    }

    await waitFor(() => expect($host.post).toHaveBeenCalledWith('api/order/uploadCompleted/order-id'));
    const [, data] = $host.post.mock.calls[0];
    const magnet = data.photo.find(position => position.type === 'magnit');
    expect(data.other).toBe(giftNote);
    expect(data.price).toBe('12.00');
    expect(magnet).toMatchObject({ format: '5x8', amount: 1, copies: 1, isGift: true });
    expect(uploadFiles).toHaveBeenCalledWith(expect.objectContaining({ file }), '5x8_glossy_копий_1', magnet.id);
});

test('Отказ от подарка отправляет заказ без магнита и примечания', async () => {
    const prompt = await openGiftPrompt(true);
    fireEvent.click(prompt.getByRole('button', { name: 'Продолжить без подарка' }));

    await waitFor(() => expect($host.post).toHaveBeenCalledWith('api/order/uploadCompleted/order-id'));
    const [, data] = $host.post.mock.calls[0];
    expect(data.other).toBe('');
    expect(data.photo.map(position => position.type)).toEqual(['photo']);
    expect(uploadFiles).toHaveBeenCalledTimes(1);
});
