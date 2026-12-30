
 // ============================================================
 // ЕДИНЫЙ ИСТОЧНИК ПРАВ ДОСТУПА
 // Меняешь здесь — синхронно меняются и роуты, и меню.
 // ============================================================

export const MENU_GROUPS = [
    {
        title: 'Работа',
        roles: ['ADMIN', 'WORKER'],
        items: [
            { label: 'Заказы',   path: '/table',    icon: 'bi-receipt' },
            { label: 'Редактор', path: '/redactor', icon: 'bi-crop' },
            { label: 'Клиенты',  path: '/users',    icon: 'bi-people' },
            { label: 'Файлы',    path: '/cloud',    icon: 'bi-folder2-open' },
            { label: 'Tools', path: '/tools', icon: 'bi-tools' },
            { label: 'Настройки', path: '/setting', icon: 'bi-gear' },
        ],
    },
    {
        title: 'Личный кабинет',
        roles: ['GUEST', 'WORKER', 'PARTNER', 'USER'],
        items: [
            { label: 'История заказов', path: '/myOrders', icon: 'bi-bag' },
            { label: 'Подарки', path: '/gifts', icon: 'bi-gift' },
            //{ label: 'Личные данные',   path: '/myProfile', icon: 'bi-person-badge' },
            //{ label: 'Редактор',       path: '/templates', icon: 'bi-grid-1x2' },
            { label: 'Мои файлы',       path: '/myFiles', icon: 'bi-folder' },
            { label: 'Оформить заказ',  path: '/web', icon: 'bi-plus' },
        ],
    },
    {
        title: 'Личный кабинет',
        roles: ['ADMIN'],
        items: [
            { label: 'История заказов', path: '/myOrders', icon: 'bi-bag' },
            { label: 'Подарки', path: '/gifts', icon: 'bi-gift' },
            //{ label: 'Личные данные',   path: '/myProfile', icon: 'bi-person-badge' },
            { label: 'Редактор',       path: '/templates', icon: 'bi-grid-1x2' },
            { label: 'Мои файлы',       path: '/myFiles', icon: 'bi-folder' },
            { label: 'Оформить заказ',  path: '/web', icon: 'bi-plus' },
        ],
    },
    {
        title: 'Root-доступ',
        roles: ['ADMIN'],
        items: [
            { label: 'Журнал расходов', path: '/expenses', icon: 'bi-cash-stack' },
            { label: 'Статистика',      path: '/statistic', icon: 'bi-bar-chart' },
            { label: 'Логи', path: '/logs', icon: 'bi-list-ul' },
            { label: 'Бонусы', path: '/bonuses', icon: 'bi-stars' },
            { label: 'Партнёры', path: '/partners', icon: 'bi-person-badge' },
        ],
    },
];

// Дополнительные страницы, которые нужны в роутере, но не показываются в меню.
// Например, /history — доступна всем авторизованным, но пункта в меню нет.
export const EXTRA_ROUTES = [
    { path: '/history', roles: ['ADMIN', 'WORKER', 'PARTNER', 'USER'] },
    { path: '/editorTest', roles: ['ADMIN'] },
    { path: '/EditorAI', roles: ['ADMIN', 'WORKER'] },
];

// Публичные роуты (когда не авторизован)
export const PUBLIC_ROUTES = [
    { path: '/tennis', roles: ['*'] },
    { path: '/web', roles: ['*'] },
    { path: '/auth', roles: ['*'] },
    { path: '/contacts', roles: ['*'] },
];

// Страницы, видимые гостям в меню, но требующие авторизации
export const GUEST_PROTECTED_ROUTES = [
    '/myOrders',
    '/gifts',
    '/myFiles',
    '/templates'
];

export const getMenuForRole = (role) => {
    // Если роль не передана — это гость
    const effectiveRole = role || 'GUEST';

    return MENU_GROUPS.filter(
        (group) => !group.roles || group.roles.includes(effectiveRole)
    );
};

/**
 * Получить список доступных путей (path) для роли.
 * Используется в AppRouter, чтобы построить маршруты.
 * @param {string} role
 */
export const getRoutesForRole = (role) => {
    if (!role || role === 'GUEST') {
        return getPublicRoutes();
    }

    const paths = new Set(getPublicRoutes());

    MENU_GROUPS.forEach((group) => {
        if (!group.roles || group.roles.includes(role)) {
            group.items.forEach((item) => paths.add(item.path));
        }
    });

    EXTRA_ROUTES.forEach((route) => {
        if (!route.roles || route.roles.includes(role) || route.roles.includes('*')) {
            paths.add(route.path);
        }
    });

    return Array.from(paths);
};

/**
 * Получить публичные пути.
 */
export const getPublicRoutes = () => {
    return PUBLIC_ROUTES.map((r) => r.path);
};

/**
 * Получить читаемое имя раздела по пути.
 * Ищет по всем MENU_GROUPS — берёт label первого совпадающего пункта.
 */
export const getSectionTitle = (pathname) => {
    if (pathname === '/contacts') return 'Контакты';
    if (pathname === '/auth') return 'Вход';

    for (const group of MENU_GROUPS) {
        const item = group.items.find(
            (i) => pathname === i.path || pathname.startsWith(i.path + '/')
        );
        if (item) return item.label;
    }
    return null;
};
