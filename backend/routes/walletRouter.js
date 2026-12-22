const { Router } = require('express');
const auth = require('../middleware/authMiddlware');
const admin = require('../middleware/adminMiddleware');
const { rows, mutate, editOperation, expire, today, uuid, checkoutEnabled } = require('../services/wallet');
const { Order, User, sequelize } = require('../models/models');
const { recalculateUserStats } = require('../services/orderService');
const { fulfillGift, sendGift, claimSentGifts, getReceivedCertificates, giftOrderNote, getSentCertificates, issueGiftInvoice, checkGiftInvoice, cancelGiftInvoice, getGiftForEdit, editGift } = require('../services/giftFulfillment');
const { getWalletActivity } = require('../services/walletActivity');

const router = Router();
router.use(auth);

const handle = fn => async (req, res) => {
    try {
        res.json(await fn(req));
    } catch (error) {
        if (!error.status) console.error('Ошибка управления средствами:', error.message);
        res.status(error.status || 500).json({ message: error.status ? error.message : 'Не удалось обработать операцию' });
    }
};
const pageNumber = value => Math.min(1000000, Math.max(1, parseInt(value, 10) || 1));
const sorts = { name: 'name', bonus: 'balance', total: 'balance', expiry: 'expiry', last: 'last_credit' };

// Кабинет получает только собственные данные, включая источник и комментарий в истории.
router.get('/me', handle(async ({ user, query }) => {
    const id = user.id;
    const offset = (pageNumber(query.page) - 1) * 25;
    const [balances, history] = await Promise.all([
        rows('SELECT balance::text AS balance FROM wallet_balances WHERE client_id = $id', { id }),
        rows(`SELECT e.id, e.action, e.cents::text AS cents, e.occurred_at,
            CASE WHEN e.action = 'debit' AND r.payload->>'orderCheckout' = 'true' AND e.comment ~ '^Оплата заказа №[0-9]+$'
                THEN 'Оплата заказа' ELSE e.comment END AS comment,
            CASE WHEN e.action IN ('credit', 'refund') AND g.remaining > 0
                AND g.expires_on >= ${today} THEN g.expires_on - ${today} END AS "daysUntilExpiry"
            FROM wallet_events e JOIN wallet_grants g ON g.id = e.grant_id
            LEFT JOIN wallet_requests r ON r.id = e.request_id
            WHERE g.client_id = $id ORDER BY e.occurred_at DESC, e.id DESC LIMIT 26 OFFSET $offset`, { id, offset })
    ]);
    return { balance: balances[0] || { balance: '0' }, history: history.slice(0, 25), hasMore: history.length > 25 };
}));

router.get('/me/certificates', handle(({ user }) => getReceivedCertificates(user.id)));
router.get('/me/sent-certificates', handle(({ user }) => getSentCertificates(user.id)));
router.post('/me/claim-gifts', handle(async ({ user }) => {
    return { claimed: await claimSentGifts(user.phone) };
}));

const giftOrderId = value => {
    if (!uuid.test(value)) throw Object.assign(new Error('Сертификат не найден'), { status: 404 });
    return value;
};
router.post('/gift-orders/:id/invoice', handle(({ params, user }) => issueGiftInvoice(giftOrderId(params.id), user.id)));
router.post('/gift-orders/:id/check-payment', handle(({ params, user }) => checkGiftInvoice(giftOrderId(params.id), user.id)));
router.post('/gift-orders/:id/send', handle(req => sendGift(giftOrderId(req.params.id), req.user.id, req.body?.notify, req.app.locals.localSms)));
router.post('/gift-orders/:id/cancel', handle(async ({ params, user }) => {
    const result = await cancelGiftInvoice(giftOrderId(params.id), user.id);
    await recalculateUserStats(user.id);
    return result;
}));

router.post('/gift-orders', handle(async ({ body, user }) => {
    const { id, amount, recipientPhone, comment = '', senderName } = body || {};
    const reject = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
    if (typeof id !== 'string' || !uuid.test(id)) reject('Некорректный номер заявки');
    if (typeof amount !== 'string' || !/^\d{1,4}(?:[.,]\d{1,2})?$/.test(amount) || Number(amount.replace(',', '.')) < 1) {
        reject('Укажите сумму подарка от 1 до 9 999,99 р');
    }
    if (typeof recipientPhone !== 'string' || !/^\+375\d{9}$/.test(recipientPhone)) reject('Укажите телефон получателя в формате +375');
    if (typeof comment !== 'string' || comment.trim().length > 180) reject('Примечание должно быть до 180 символов');
    if (senderName !== undefined && (typeof senderName !== 'string' || !senderName.trim() || senderName.trim().length > 100)) reject('Укажите, от кого сертификат');

    const sender = await User.findByPk(user.id, { attributes: ['FIO'] });
    const display = { sender: senderName?.trim() || sender?.FIO?.trim() || null, message: comment.trim() };
    const order = await sequelize.transaction(async tx => {
        const [gift, created] = await Order.findOrCreate({
            where: { id },
            defaults: {
                userId: user.id,
                FIO: sender?.FIO || user.phone,
                phone: user.phone,
                origin: 'gift',
                status: 0,
                price: Number(amount.replace(',', '.')).toFixed(2),
                price_deliver: '0',
                other: giftOrderNote(recipientPhone, display.sender, display.message)
            },
            transaction: tx
        });
        if (gift.userId !== user.id || gift.origin !== 'gift') reject('Номер заявки уже занят', 409);
        if (created) {
            await rows(`INSERT INTO wallet_requests (id, payload)
                VALUES ($id, jsonb_build_object('giftDisplay', $display::jsonb))`,
            { id: gift.id, display: JSON.stringify(display) }, tx);
        }
        return gift;
    });
    await recalculateUserStats(user.id);
    let invoiceError;
    try {
        await issueGiftInvoice(order.id, user.id);
    } catch (error) {
        invoiceError = error.status ? error.message : 'Заказ создан. Счёт пока не удалось выставить';
    }
    return { id: order.id, orderNumber: order.order_number, invoiceError };
}));

router.get('/checkout', handle(async ({ user }) => {
    if (!checkoutEnabled()) return { enabled: false };
    const [wallet] = await rows('SELECT balance::text AS balance FROM wallet_balances WHERE client_id = $id', { id: user.id });
    return { enabled: true, balance: wallet?.balance ?? '0' };
}));

router.use(admin);

router.get('/activity', handle(({ query }) => getWalletActivity({
    pending: query.pending === '1', offset: (pageNumber(query.page) - 1) * 25,
    all: query.all === '1', kind: query.kind
})));

router.post('/gift-orders/:id/fulfill', handle(req => fulfillGift(req.params.id, req.body || {}, req.user.id)));
router.get('/gift-orders/:id', handle(req => getGiftForEdit(giftOrderId(req.params.id))));
router.put('/gift-orders/:id', handle(async req => {
    await editGift(giftOrderId(req.params.id), req.body || {}, req.user.id);
    return { saved: true };
}));

router.get('/summary', handle(async () => {
    const [summary] = await rows(`SELECT COALESCE(SUM(balance), 0)::text AS balance,
        COUNT(*) FILTER (WHERE balance > 0) AS clients,
        (SELECT COALESCE(SUM(remaining), 0)::text FROM wallet_grants
         WHERE expires_on BETWEEN ${today} AND ${today} + 30) AS expiring,
        (${today} + interval '6 months')::date::text AS "defaultExpiry"
        FROM wallet_balances`);
    return summary;
}));

router.get('/clients', handle(async ({ query }) => {
    const search = String(query.search || '').trim().slice(0, 100);
    const days = ['7', '30', '90'].includes(query.days) ? Number(query.days) : null;
    const page = pageNumber(query.page);
    const column = Object.hasOwn(sorts, query.sort) ? sorts[query.sort] : 'balance';
    const direction = query.direction === 'asc' ? 'ASC' : 'DESC';
    const [result] = await rows(`WITH filtered AS (
        SELECT u.id, COALESCE(u."FIO", '') AS name, u.phone, COALESCE(b.balance, 0) AS balance, b.expiry, b.last_credit
        FROM users u LEFT JOIN wallet_balances b ON u.id = b.client_id
        WHERE ($allClients::boolean OR ($includeZero::boolean AND b.client_id IS NOT NULL) OR b.balance > 0)
          AND ($days::int IS NULL OR b.expiry <= ${today} + $days::int)
          AND (strpos(lower(COALESCE(u."FIO", '')), lower($search)) > 0 OR $search = ''
               OR ($digits <> '' AND strpos(regexp_replace(COALESCE(u.phone, ''), '[^0-9]', '', 'g'), $digits) > 0))
    ), page AS (
        SELECT *, row_number() OVER (ORDER BY ${column} ${direction} NULLS LAST, id) AS position
        FROM filtered ORDER BY position LIMIT $limit OFFSET $offset
    )
    SELECT (SELECT COUNT(*) FROM filtered) AS total,
        COALESCE(jsonb_agg(to_jsonb(page) || jsonb_build_object('balance', balance::text) ORDER BY position), '[]') AS items
    FROM page`, { search, digits: search.replace(/\D/g, ''), days, includeZero: query.zero === '1', allClients: query.zero === 'all',
        limit: query.all === '1' ? null : 25, offset: query.all === '1' ? 0 : (page - 1) * 25 });
    return result;
}));

router.get('/clients/:id', handle(async ({ params, query }) => {
    const { id } = params;
    if (!uuid.test(id)) throw Object.assign(new Error('Клиент не найден'), { status: 404 });
    await expire();
    const [client] = await rows(`SELECT u.id, u."FIO" AS name, u.phone, COALESCE(b.balance, 0)::text AS balance
        FROM users u LEFT JOIN wallet_balances b ON b.client_id = u.id WHERE u.id = $id`, { id });
    if (!client) throw Object.assign(new Error('Клиент не найден'), { status: 404 });
    const grants = await rows(`SELECT id, original::text AS original, remaining::text AS remaining, granted_at, expires_on, source, comment FROM wallet_grants WHERE client_id = $id AND remaining > 0
        AND expires_on >= ${today} ORDER BY expires_on, granted_at, id`, { id });
    const history = await rows(`SELECT e.id, e.action, e.cents::text AS cents, e.occurred_at, e.grant_id,
        e.request_id, e.debit_id, e.actor_id,
        CASE WHEN e.action = 'debit' AND request.payload->>'orderCheckout' = 'true' AND e.comment ~ '^Оплата заказа №[0-9]+$'
            THEN 'Оплата заказа' ELSE e.comment END AS comment,
        g.source, g.expires_on::text AS expires_on, a."FIO" AS actor_name,
        g.remaining::text AS remaining,
        (e.action = 'credit' AND g.remaining > 0 AND g.expires_on >= ${today}) AS "editableTerms",
        CASE WHEN e.action = 'debit' AND (request.payload->>'orderCheckout') IS DISTINCT FROM 'true' THEN (e.cents - COALESCE(
            (SELECT SUM(r.cents) FROM wallet_events r WHERE r.debit_id = e.id), 0))::text END AS refundable
        FROM wallet_events e JOIN wallet_grants g ON g.id = e.grant_id LEFT JOIN users a ON a.id = e.actor_id
        LEFT JOIN wallet_requests request ON request.id = e.request_id
        WHERE g.client_id = $id ORDER BY e.occurred_at DESC, e.id DESC LIMIT $limit OFFSET $offset`,
    { id, limit: query.all === '1' ? null : 26, offset: query.all === '1' ? 0 : (pageNumber(query.page) - 1) * 25 });
    const [received, sent] = query.certificates === '1'
        ? await Promise.all([getReceivedCertificates(id, true), getSentCertificates(id)])
        : [undefined, undefined];
    return { client, grants, history: query.all === '1' ? history : history.slice(0, 25), hasMore: query.all !== '1' && history.length > 25, received, sent };
}));

for (const action of ['credit', 'debit', 'refund']) {
    router.post('/' + action, handle(req => mutate(action, req.body || {}, req.user.id)));
}

router.put('/events/:id', handle(req => editOperation(req.params.id, req.body || {}, req.user.id)));

module.exports = router;
