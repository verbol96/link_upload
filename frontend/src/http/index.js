import axios from "axios"


export const API_URL = window.location.hostname === "link1.by"
    ? "https://link1.by:8002/"
    : `http://${window.location.hostname}:8002/`;



export const $host = axios.create({
    withCredentials: true,
    baseURL: API_URL,
});

$host.interceptors.request.use((config) => {
    const token = localStorage.getItem('token');
    if (token) {
        config.headers.Authorization = `Bearer ${token}`
    }
    return config;
})

let refreshRequest = null;

const withSessionLock = task => navigator.locks?.request
    ? navigator.locks.request('link-auth-session', task)
    : task();

export function refreshSession(rejectedToken = localStorage.getItem('token')) {
    if (!refreshRequest) {
        refreshRequest = withSessionLock(async () => {
            const current = localStorage.getItem('token');
            if (rejectedToken && current && rejectedToken !== current) return { accessToken: current };
            try {
                const { data } = await $host.get('api/auth/refresh');
                if (!data?.accessToken) throw Object.assign(new Error('Необходим повторный вход'), { response: { status: 401 } });
                localStorage.setItem('token', data.accessToken);
                return data;
            } catch (error) {
                const latest = localStorage.getItem('token');
                if (error.response?.status === 401 && latest && latest !== current) return { accessToken: latest };
                if (error.response?.status === 401 && latest === current) localStorage.removeItem('token');
                throw error;
            }
        }).finally(() => { refreshRequest = null; });
    }
    return refreshRequest;
}

export async function logoutSession() {
    await refreshRequest?.catch(() => {});
    return withSessionLock(async () => {
        await $host.get('api/auth/logout');
        localStorage.clear();
    });
}

$host.interceptors.response.use(response => response, async error => {
    const request = error.config;
    const authEndpoint = /api\/auth\/(login|requestSmsCode|refresh|logout)(?:[?#]|$)/.test(request?.url || '');
    if (error.response?.status !== 401 || !request || request._isRetry || authEndpoint || !localStorage.getItem('token')) {
        throw error;
    }
    request._isRetry = true;
    try {
        const rejectedToken = request.headers?.Authorization?.replace(/^Bearer /, '');
        const { accessToken: token } = await refreshSession(rejectedToken);
        request.headers = { ...request.headers, Authorization: `Bearer ${token}` };
        return $host.request(request);
    } catch (refreshError) {
        if (refreshError.response?.status === 401) {
            throw error;
        }
        throw refreshError;
    }
});
