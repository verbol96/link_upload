import { $host, refreshSession, logoutSession } from './index';
jest.mock('axios', () => ({ create: () => ({
    interceptors: { request: { use: jest.fn() }, response: { use: jest.fn() } },
    get: jest.fn(), request: jest.fn()
}) }));
const failure = $host.interceptors.response.use.mock.calls[0][1];
beforeEach(() => {
    localStorage.clear(); localStorage.setItem('token', 'old');
    $host.get.mockReset(); $host.request.mockReset();
});
test.each(['login', 'requestSmsCode', 'refresh', 'logout'])('401 от %s не вызывает refresh', async name => {
    const error = { response: { status: 401 }, config: { url: `api/auth/${name}` } };
    await expect(failure(error)).rejects.toBe(error);
    expect($host.get).not.toHaveBeenCalled();
});
test('Неудачный refresh завершает запрос без рекурсии и удаляет токен', async () => {
    $host.get.mockRejectedValue({ response: { status: 401 } });
    const error = { response: { status: 401 }, config: { url: 'api/auth/whoAmI' } };
    await expect(failure(error)).rejects.toBe(error);
    expect($host.get).toHaveBeenCalledTimes(1);
    expect($host.request).not.toHaveBeenCalled();
    expect(localStorage.getItem('token')).toBeNull();
});
test('Параллельные 401 используют один refresh и повторяют запросы с новым JWT', async () => {
    let resolve;
    $host.get.mockImplementation(() => new Promise(done => { resolve = done; }));
    $host.request.mockResolvedValue({ data: 'ok' });
    const first = failure({ response: { status: 401 }, config: { url: 'api/auth/whoAmI' } });
    const second = failure({ response: { status: 401 }, config: { url: 'api/my-files/draft' } });
    resolve({ data: { accessToken: 'new-token' } });
    await Promise.all([first, second]);
    expect($host.get).toHaveBeenCalledTimes(1);
    expect($host.request).toHaveBeenCalledTimes(2);
    expect($host.request.mock.calls[0][0].headers.Authorization).toBe('Bearer new-token');
});
test('Временная ошибка refresh не разлогинивает пользователя и сохраняет исходный статус', async () => {
    const unavailable = { response: { status: 503 } };
    $host.get.mockRejectedValue(unavailable);
    await expect(failure({ response: { status: 401 }, config: { url: 'api/auth/whoAmI' } })).rejects.toBe(unavailable);
    expect(localStorage.getItem('token')).toBe('old');
});

test('Ручной refresh и перехватчик скачивания ждут один обмен', async () => {
    let resolve;
    $host.get.mockImplementation(() => new Promise(done => { resolve = done; }));
    const first = refreshSession();
    const download = refreshSession('old');
    resolve({ data: { accessToken: 'new-token' } });
    await expect(download).resolves.toEqual({ accessToken: 'new-token' });
    await first;
    expect($host.get).toHaveBeenCalledTimes(1);
});

test('Запоздалый 401 использует уже обновлённый access без второго обмена', async () => {
    localStorage.setItem('token', 'new-token');
    await expect(refreshSession('old')).resolves.toEqual({ accessToken: 'new-token' });
    expect($host.get).not.toHaveBeenCalled();
});

test('Выход ждёт активной ротации и затем очищает сессию', async () => {
    let resolve;
    $host.get.mockImplementationOnce(() => new Promise(done => { resolve = done; }))
        .mockResolvedValueOnce({ data: 1 });
    const refresh = refreshSession();
    const logout = logoutSession();
    expect($host.get).toHaveBeenCalledTimes(1);
    resolve({ data: { accessToken: 'new-token' } });
    await refresh;
    await logout;
    expect($host.get).toHaveBeenNthCalledWith(2, 'api/auth/logout');
    expect(localStorage.getItem('token')).toBeNull();
});

test('Вкладка повторно читает access после получения Web Lock', async () => {
    let runLocked;
    Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: { request: jest.fn((name, task) => new Promise(resolve => {
            runLocked = () => resolve(task());
        })) }
    });
    try {
        const refresh = refreshSession('old');
        localStorage.setItem('token', 'token-from-other-tab');
        runLocked();
        await expect(refresh).resolves.toEqual({ accessToken: 'token-from-other-tab' });
        expect(navigator.locks.request).toHaveBeenCalledWith('link-auth-session', expect.any(Function));
        expect($host.get).not.toHaveBeenCalled();
    } finally {
        delete navigator.locks;
    }
});
