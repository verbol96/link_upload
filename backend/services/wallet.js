const { randomUUID } = require('node:crypto');
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../models/models');

const today = "(CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Minsk')::date";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const rows = (sql, bind = {}, transaction) => sequelize.query(sql, { bind, transaction, type: QueryTypes.SELECT });
const lock = transaction => rows('SELECT pg_advisory_xact_lock(72419104)', {}, transaction);
const checkoutEnabled = () => process.env.STATUS === 'release' ||
    (process.env.STATUS === 'local' && process.env.NODE_ENV !== 'production');

function cents(value) {
    if (typeof value !== 'string' || !/^\d{1,9}(?:[.,]\d{1,2})?$/.test(value.trim())) {
        fail(400, 'Укажите сумму с точностью до копейки');
    }
    const [whole, fraction = ''] = value.trim().replace(',', '.').split('.');
    const result = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
    return String(result);
}

const money = amount => `${amount / 100n}.${String(amount % 100n).padStart(2, '0')}`;

async function event(transaction, grantId, action, amount, operation = {}) {
    await rows(`INSERT INTO wallet_events
        (id, grant_id, request_id, debit_id, action, cents, occurred_at, comment, actor_id)
        VALUES ($id, $grantId, $requestId, $debitId, $action, $amount, CURRENT_TIMESTAMP, $comment, $actor)`, {
        id: randomUUID(), grantId, action, amount, requestId: operation.id ?? null,
        debitId: operation.debitId ?? null, comment: operation.comment ?? '', actor: operation.actor ?? null
    }, transaction);
}

async function expireLocked(transaction) {
    await rows(`WITH expired AS (
        SELECT id, remaining FROM wallet_grants WHERE remaining > 0 AND expires_on < ${today}
    ), closed AS (
        UPDATE wallet_grants g SET remaining = 0 FROM expired e WHERE g.id = e.id
        RETURNING g.id, e.remaining
    )
    INSERT INTO wallet_events (id, grant_id, action, cents, occurred_at, comment)
    SELECT gen_random_uuid(), id, 'expiry', remaining, CURRENT_TIMESTAMP, '' FROM closed`,
    {}, transaction);
}

async function expire() {
    const [pending] = await rows(`SELECT EXISTS (SELECT 1 FROM wallet_grants
        WHERE remaining > 0 AND expires_on < ${today}) AS found`);
    if (pending.found) await sequelize.transaction(async tx => {
        await lock(tx);
        await expireLocked(tx);
    });
}

async function spendOnOrder(order, limit, transaction) {
    const price = BigInt(cents(String(order.price)));
    let remaining = price < limit ? price : limit;
    if (!remaining) return;

    await lock(transaction);
    await expireLocked(transaction);
    const grants = await rows(`SELECT id, remaining FROM wallet_grants
        WHERE client_id = $id AND remaining > 0 AND expires_on >= ${today}
        ORDER BY expires_on, granted_at, id`, { id: order.userId }, transaction);
    if (!grants.length) return;
    const id = order.id;
    await rows("INSERT INTO wallet_requests (id, payload) VALUES ($id, '{\"orderCheckout\":true}'::jsonb)", { id }, transaction);
    let spent = 0n;
    for (const grant of grants) {
        const available = BigInt(grant.remaining);
        const taken = available < remaining ? available : remaining;
        await rows('UPDATE wallet_grants SET remaining = remaining - $amount WHERE id = $id',
            { amount: String(taken), id: grant.id }, transaction);
        await event(transaction, grant.id, 'debit', String(taken), { id, comment: 'Оплата заказа' });
        spent += taken;
        remaining -= taken;
        if (!remaining) break;
    }
    await order.update({ price: money(price - spent) }, { transaction });
    return String(spent);
}

async function orderBonusPayment(id, transaction) {
    const [payment] = await rows(`SELECT COALESCE(SUM(e.cents), 0)::text AS spent
        FROM wallet_events e JOIN wallet_requests r ON r.id = e.request_id
        WHERE r.id = $id AND r.payload->>'orderCheckout' = 'true' AND e.action = 'debit'`, { id }, transaction);
    return payment.spent;
}

async function orderBonusNotes(orderIds) {
    if (!orderIds.length) return new Map();
    try {
        const payments = await rows(`SELECT e.request_id AS id, SUM(e.cents)::text AS spent
            FROM wallet_events e JOIN wallet_requests r ON r.id = e.request_id
            WHERE e.request_id = ANY($orderIds::uuid[]) AND r.payload->>'orderCheckout' = 'true' AND e.action = 'debit'
            GROUP BY e.request_id`, { orderIds });
        return new Map(payments.map(({ id, spent }) => [id, `Списано бонусов: ${money(BigInt(spent)).replace('.', ',')} р`]));
    } catch (error) {
        const postgresError = error.original || error.parent;
        if (!['42501', '42P01'].includes(postgresError?.code)) throw error;
        console.error('[Wallet] Не удалось загрузить примечания к заказам:', postgresError.message);
        return new Map();
    }
}

async function refundOrderBonuses(order, transaction) {
    await lock(transaction);
    const debits = await rows(`SELECT e.id, e.grant_id, e.cents - COALESCE(
        (SELECT SUM(r.cents) FROM wallet_events r WHERE r.debit_id = e.id), 0) AS refundable
        FROM wallet_events e JOIN wallet_requests r ON r.id = e.request_id
        WHERE r.id = $id AND r.payload->>'orderCheckout' = 'true' AND e.action = 'debit'`, { id: order.id }, transaction);
    for (const debit of debits) {
        if (BigInt(debit.refundable) <= 0n) continue;
        await rows('UPDATE wallet_grants SET remaining = remaining + $amount WHERE id = $id',
            { amount: debit.refundable, id: debit.grant_id }, transaction);
        await event(transaction, debit.grant_id, 'refund', debit.refundable, {
            debitId: debit.id, comment: `Удаление заказа №${order.order_number}`
        });
    }
    if (debits.length) await expireLocked(transaction);
}

async function mutate(action, body, actor) {
    const { id, expiresOn, debitId } = body;
    if (typeof id !== 'string' || !uuid.test(id)) fail(400, 'Некорректный ключ операции');
    const amount = cents(body.amount);
    if (amount === '0') fail(400, 'Сумма должна быть больше нуля');
    const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
    if (!comment || comment.length > 500) fail(400, 'Укажите комментарий до 500 символов');
    if (action === 'credit' && expiresOn !== undefined && (
        typeof expiresOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn) ||
        !Number.isFinite(Date.parse(expiresOn)) || expiresOn.startsWith('0000-') ||
        new Date(expiresOn).toISOString().slice(0, 10) !== expiresOn
    )) fail(400, 'Некорректная дата окончания');
    if (action === 'refund' && (typeof debitId !== 'string' || !uuid.test(debitId))) fail(400, 'Некорректное списание');
    const supplied = action === 'refund' ? [] : body.clientIds;
    if (!Array.isArray(supplied) || supplied.length > 1 ||
        (action !== 'refund' && !supplied.length) || supplied.some(value => typeof value !== 'string' || !uuid.test(value))) {
        fail(400, 'Некорректный список клиентов');
    }
    const clientIds = [...new Set(supplied.map(value => value.toLowerCase()))].sort();
    const operation = { id, actor, comment, debitId: action === 'refund' ? debitId : null };
    const payload = JSON.stringify([action, actor, clientIds, amount, expiresOn ?? null, comment, operation.debitId]);

    return sequelize.transaction(async tx => {
        await lock(tx);
        const [existing] = await rows('SELECT payload = $payload::jsonb AS same FROM wallet_requests WHERE id = $id', { id, payload }, tx);
        if (existing) {
            if (!existing.same) fail(409, 'Ключ уже использован для другой операции');
            return { repeated: true };
        }
        await expireLocked(tx);
        await rows('INSERT INTO wallet_requests (id, payload) VALUES ($id, $payload::jsonb)', { id, payload }, tx);
        if (action === 'credit') {
            const clients = await rows('SELECT id FROM users WHERE id = ANY($clientIds::uuid[]) FOR KEY SHARE', { clientIds }, tx);
            if (clients.length !== clientIds.length) fail(404, 'Один из клиентов не найден');
            const [date] = await rows(`SELECT COALESCE($expiresOn::date, (${today} + interval '6 months')::date)::text AS expiry,
                ${today}::text AS today`, { expiresOn: expiresOn ?? null }, tx);
            if (date.expiry < date.today) fail(400, 'Срок действия уже закончился');
            for (const clientId of clientIds) {
                const grantId = randomUUID();
                await rows(`INSERT INTO wallet_grants
                    (id, client_id, original, remaining, granted_at, expires_on, source, comment, actor_id)
                    VALUES ($grantId, $clientId, $amount, $amount, CURRENT_TIMESTAMP, $expiry, 'manual', $comment, $actor)`,
                { grantId, clientId, amount, expiry: date.expiry, comment, actor }, tx);
                await event(tx, grantId, 'credit', amount, operation);
            }
        } else if (action === 'debit') {
            const grants = await rows(`SELECT id, remaining FROM wallet_grants
                WHERE client_id = $clientId AND remaining > 0 AND expires_on >= ${today}
                ORDER BY expires_on, granted_at, id`, { clientId: clientIds[0] }, tx);
            let needed = BigInt(amount);
            for (const grant of grants) {
                if (!needed) break;
                const remainder = BigInt(grant.remaining);
                const taken = remainder < needed ? remainder : needed;
                await rows('UPDATE wallet_grants SET remaining = remaining - $amount WHERE id = $id',
                    { amount: String(taken), id: grant.id }, tx);
                await event(tx, grant.id, 'debit', String(taken), operation);
                needed -= taken;
            }
            if (needed) fail(409, 'Недостаточно доступных средств');
        } else {
            const [debit] = await rows(`SELECT e.grant_id, e.cents - COALESCE(
                (SELECT SUM(r.cents) FROM wallet_events r WHERE r.debit_id = e.id), 0) AS refundable
                FROM wallet_events e LEFT JOIN wallet_requests r ON r.id = e.request_id
                WHERE e.id = $debitId AND e.action = 'debit'
                    AND (r.payload->>'orderCheckout') IS DISTINCT FROM 'true'`, { debitId }, tx);
            if (!debit) fail(404, 'Списание не найдено');
            if (BigInt(debit.refundable) < BigInt(amount)) fail(409, 'Сумма превышает остаток к возврату');
            await rows('UPDATE wallet_grants SET remaining = remaining + $amount WHERE id = $id',
                { amount, id: debit.grant_id }, tx);
            await event(tx, debit.grant_id, 'refund', amount, operation);
            await expireLocked(tx);
        }
        return { repeated: false };
    });
}

async function editOperation(eventId, body, actor) {
    const { id, expiresOn } = body;
    if (!uuid.test(eventId) || typeof id !== 'string' || !uuid.test(id)) fail(400, 'Некорректный ключ операции');
    if (typeof body.comment !== 'string' || body.comment.trim().length > 500) fail(400, 'Примечание должно быть до 500 символов');
    const comment = body.comment.trim();
    const changesTerms = body.amount !== undefined || expiresOn !== undefined;
    const amount = changesTerms ? cents(body.amount) : null;
    if (changesTerms) {
        if (amount === '0') fail(400, 'Сумма должна быть больше нуля');
        if (typeof expiresOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn) ||
            !Number.isFinite(Date.parse(expiresOn)) || expiresOn.startsWith('0000-') ||
            new Date(expiresOn).toISOString().slice(0, 10) !== expiresOn) fail(400, 'Некорректная дата сгорания');
    }

    const edit = JSON.stringify({ eventId, actor, amount, expiresOn: expiresOn ?? null, comment });
    return sequelize.transaction(async tx => {
        await lock(tx);
        const [request] = await rows("SELECT payload->'edit' = $edit::jsonb AS same FROM wallet_requests WHERE id = $id", { id, edit }, tx);
        if (request) {
            if (!request.same) fail(409, 'Ключ уже использован для другой операции');
            return { repeated: true };
        }
        const [entry] = await rows(`SELECT e.action, e.cents::text, e.comment, g.id AS grant_id,
            g.original::text, g.remaining::text, g.expires_on::text, ${today}::text AS today
            FROM wallet_events e JOIN wallet_grants g ON g.id = e.grant_id WHERE e.id = $eventId`, { eventId }, tx);
        if (!entry) fail(404, 'Операция не найдена');
        if (changesTerms) {
            if (entry.action !== 'credit' || entry.expires_on < entry.today || BigInt(entry.remaining) === 0n) {
                fail(409, 'У этой операции можно изменить только примечание');
            }
            if (expiresOn < entry.today) fail(400, 'Дата сгорания уже прошла');
            const spent = BigInt(entry.original) - BigInt(entry.remaining);
            if (BigInt(amount) < spent) fail(409, 'Сумма меньше уже использованных бонусов');
            await rows(`UPDATE wallet_grants
                SET original = $amount, remaining = $remaining, expires_on = $expiresOn
                WHERE id = $grantId`, { amount, remaining: String(BigInt(amount) - spent), expiresOn, grantId: entry.grant_id }, tx);
        }
        if (entry.action === 'credit') {
            await rows('UPDATE wallet_grants SET comment = $comment WHERE id = $grantId', { comment, grantId: entry.grant_id }, tx);
        }
        await rows('UPDATE wallet_events SET comment = $comment, cents = COALESCE($amount::bigint, cents) WHERE id = $eventId',
            { comment, amount, eventId }, tx);
        const before = JSON.stringify({ comment: entry.comment, amount: entry.cents, expiresOn: entry.expires_on });
        await rows("INSERT INTO wallet_requests (id, payload) VALUES ($id, jsonb_build_object('edit', $edit::jsonb, 'before', $before::jsonb))",
            { id, edit, before }, tx);
        return { repeated: false };
    });
}

module.exports = { rows, mutate, editOperation, expire, today, uuid, lock, cents, checkoutEnabled, spendOnOrder, orderBonusPayment, orderBonusNotes, refundOrderBonuses };
