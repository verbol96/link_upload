const { randomUUID } = require('node:crypto');
const axios = require('axios');
const { Order, User, sequelize } = require('../models/models');
const { rows, lock, today, uuid, cents } = require('./wallet');
const { sendSms } = require('./smsService');

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const recipientFrom = other => /^Получатель:[ \t]*(\+375\d{9})[ \t]*(?:\r?\n|$)/.exec(other || '')?.[1];
const invoiceUrl = 'https://api.express-pay.by/v1/invoices/';
const invoiceConfig = params => ({ params: { token: process.env.TOKEN_PAY, ...params }, timeout: 12000 });
const getInvoices = async order => {
    try {
        const { data } = await axios.get(invoiceUrl, invoiceConfig({ AccountNo: order.order_number }));
        return data?.Items || [];
    } catch (error) {
        if (error.response?.status === 404) return [];
        throw error;
    }
};
const ownership = (order, ownerId) => {
    if (order?.origin !== 'gift' || (ownerId && order.userId !== ownerId)) fail(404, 'Сертификат не найден');
};
const readGiftPayload = async (id, tx) =>
    (await rows('SELECT payload FROM wallet_requests WHERE id = $id', { id }, tx))[0]?.payload || {};
const saveGiftPayload = (id, payload, tx) => rows(`INSERT INTO wallet_requests (id, payload) VALUES ($id, $payload::jsonb)
    ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload`, { id, payload: JSON.stringify(payload) }, tx);
const findGiftCredit = async (id, tx) => (await rows(`SELECT e.id AS event_id, g.id AS grant_id,
    g.expires_on::text AS expiry, e.comment, (g.remaining > 0 AND g.expires_on >= ${today}) AS active
    FROM wallet_events e JOIN wallet_grants g ON g.id = e.grant_id
    WHERE e.request_id = $id AND e.action = 'credit' AND g.source = 'certificate'`, { id }, tx))[0];

function giftDisplayFromOrder(order) {
    const other = (order.other || '').replace(/^Получатель:[^\r\n]*(?:\r?\n|$)/, '');
    const senderLine = /^От кого: ([^\r\n]*)(?:\r?\n|$)/.exec(other);
    const sender = senderLine ? senderLine[1].trim() : order.FIO?.trim();
    const message = other.slice(senderLine?.[0].length || 0).trim();
    return { sender: sender && sender !== order.phone ? sender : null, message };
}

function giftOrderNote(recipient, sender, message) {
    const header = [`Получатель: ${recipient}`, sender && `От кого: ${sender.replace(/\s+/g, ' ')}`].filter(Boolean).join('\n');
    const room = 254 - Array.from(header).length;
    const text = Array.from(message);
    const preview = text.length <= room ? message : text.slice(0, room - 1).join('') + '…';
    return [header, preview].filter(Boolean).join('\n');
}

function giftSms(senderName) {
    const sender = senderName?.replace(/[^\p{L}\p{M}\d \u2019'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    return `Вам подарок${sender ? ` от ${sender}` : ''}! Он будет в разделе «Подарки» на www.link1.by`;
}

async function recordGiftPaymentNotice(orderId) {
    await sequelize.transaction(async tx => {
        const order = await Order.findByPk(orderId, { transaction: tx, lock: tx.LOCK.UPDATE });
        if (order?.origin !== 'gift' || !['wait', 'paid'].includes(order.isPayment)) return;
        const payload = await readGiftPayload(order.id, tx);
        if (!payload.giftPayment && !payload.giftPaymentNotice) {
            await saveGiftPayload(order.id, { ...payload, giftPaymentNotice: new Date().toISOString() }, tx);
        }
    });
}

async function confirmGiftPayment(orderId, invoiceNo, invoiceAmount) {
    return sequelize.transaction(async tx => {
        const order = await Order.findByPk(orderId, { transaction: tx, lock: tx.LOCK.UPDATE });
        if (order?.origin !== 'gift') fail(404, 'Сертификат не найден');
        if (order.isPayment === 'cancelled') fail(409, 'Сертификат отменён');
        const recipient = recipientFrom(order.other);
        if (!recipient) fail(409, 'В заказе не указан номер получателя');
        const [request] = await rows('SELECT payload FROM wallet_requests WHERE id = $id', { id: order.id }, tx);
        if (request && !request.payload.giftPayment && !request.payload.giftInvoice && !request.payload.giftDisplay && !request.payload.giftPaymentNotice) {
            fail(409, 'Номер операции уже занят');
        }
        if (!request?.payload.giftPayment) {
            const recorded = request?.payload.giftInvoice;
            const providerAmount = String(invoiceAmount ?? '').trim().replace(/([.,]\d{2})0+$/, '$1');
            if (recorded?.number !== String(invoiceNo) && !providerAmount) fail(409, 'Платёжный сервис не вернул сумму счёта');
            const paidCents = recorded?.number === String(invoiceNo) ? recorded.amount : cents(providerAmount);
            if (paidCents === '0' || paidCents !== cents(String(order.price))) fail(409, 'Сумма счёта не совпадает с суммой сертификата');
            const payment = JSON.stringify({ amount: paidCents, recipient, confirmedAt: new Date().toISOString() });
            await rows(`INSERT INTO wallet_requests (id, payload) VALUES ($id, jsonb_build_object('giftPayment', $payment::jsonb))
                ON CONFLICT (id) DO UPDATE SET payload = wallet_requests.payload || EXCLUDED.payload`,
                { id: order.id, payment }, tx);
        }
        await order.update({ isPayment: 'paid' }, { transaction: tx });
    });
}

async function issueGiftInvoice(id, ownerId) {
    const result = await sequelize.transaction(async tx => {
        const order = await Order.findByPk(id, { transaction: tx, lock: tx.LOCK.UPDATE });
        ownership(order, ownerId);
        const payload = await readGiftPayload(id, tx);
        if (order.isPayment === 'cancelled') fail(409, 'Сертификат отменён');
        if (payload.giftPayment || payload.giftInvoice || order.isPayment === 'wait') return { existing: true };
        const expected = cents(String(order.price));
        if (BigInt(expected) < 100n || BigInt(expected) > 999999n) fail(400, 'Укажите сумму от 1 до 9 999,99 р');
        const existing = (await getInvoices(order)).at(-1);
        let invoiceNo = existing?.InvoiceNo;
        if (!invoiceNo) {
            if (payload.giftInvoiceUncertain) return { error: 'Счёт пока не найден. Проверьте его позже или обратитесь в поддержку' };
            if (order.isPayment === 'paid') fail(409, 'Сначала проверьте оплату сертификата');
            try {
                const { data } = await axios.post(invoiceUrl, {
                    AccountNo: order.order_number, Amount: order.price, Currency: '933', Info: `Подарочный сертификат №${order.order_number}`
                }, invoiceConfig());
                invoiceNo = data?.InvoiceNo;
            } catch (error) {
                if (error.response?.status >= 400 && error.response.status < 500) throw error;
            }
            if (!invoiceNo) {
                await saveGiftPayload(id, { ...payload, giftInvoiceUncertain: true }, tx);
                return { error: 'Выставление счёта ещё не подтверждено. Повторите проверку позже' };
            }
        }
        const amount = existing ? cents(String(existing.Amount ?? '').replace(/([.,]\d{2})0+$/, '$1')) : expected;
        if (amount !== expected) fail(409, 'Сумма существующего счёта отличается от номинала');
        await saveGiftPayload(id, { ...payload, giftInvoiceUncertain: false, giftInvoice: { number: String(invoiceNo), amount } }, tx);
        if (order.isPayment === 'none') await order.update({ isPayment: 'wait' }, { transaction: tx });
        return { InvoiceNo: invoiceNo };
    });
    if (result.error) fail(409, result.error);
    return result;
}

async function checkGiftInvoice(id, ownerId) {
    const order = await Order.findByPk(id);
    ownership(order, ownerId);
    const payload = await readGiftPayload(id);
    if (order.isPayment === 'cancelled') fail(409, 'Сертификат отменён');
    if (payload.giftPayment) return { Status: '3', paid: true };
    const invoices = await getInvoices(order);
    const invoice = payload.giftInvoice
        ? invoices.find(item => String(item.InvoiceNo) === payload.giftInvoice.number)
        : invoices.at(-1);
    if (!invoice?.InvoiceNo) fail(404, 'Счёт не найден');
    const { data } = await axios.get(`${invoiceUrl}${encodeURIComponent(invoice.InvoiceNo)}/status`, invoiceConfig());
    const paid = ['3', '6'].includes(String(data.Status));
    if (paid) await confirmGiftPayment(id, invoice.InvoiceNo, invoice.Amount ?? data.Amount);
    return { ...data, paid };
}

async function cancelGiftInvoice(id, ownerId) {
    return sequelize.transaction(async tx => {
        const order = await Order.findByPk(id, { transaction: tx, lock: tx.LOCK.UPDATE });
        const payload = await readGiftPayload(id, tx);
        if (!order && ownerId && payload.giftCancelled?.ownerId === ownerId) return { cancelled: true };
        ownership(order, ownerId);
        if (payload.giftPayment || order.isPayment === 'paid') fail(409, 'Оплаченный счёт нельзя отменить здесь');
        const invoices = await getInvoices(order);
        const numbers = [...new Set(invoices.map(item => item.InvoiceNo).filter(Boolean).map(String))];
        if (payload.giftInvoice?.number && !numbers.includes(payload.giftInvoice.number)) {
            numbers.push(payload.giftInvoice.number);
        }
        if (!numbers.length && (!ownerId || order.isPayment === 'wait' || payload.giftInvoiceUncertain || payload.giftPaymentNotice)) {
            fail(409, 'Не удалось подтвердить состояние счёта. Повторите позже');
        }
        const activeInvoices = [];
        for (const number of numbers) {
            const url = `${invoiceUrl}${encodeURIComponent(number)}`;
            try {
                const { data } = await axios.get(`${url}/status`, invoiceConfig());
                if (data?.Status == null || data.Status === '') fail(502, 'Платёжный сервис не вернул статус счёта');
                if (['3', '6'].includes(String(data.Status))) fail(409, 'Оплаченный сертификат нельзя отменить');
                activeInvoices.push(url);
            } catch (error) {
                if (error.response?.status !== 404 || payload.giftPaymentNotice || !ownerId) throw error;
            }
        }
        let response;
        for (const url of activeInvoices) {
            const { data } = await axios.delete(url, invoiceConfig());
            response = data;
        }
        delete payload.giftInvoice;
        delete payload.giftInvoiceUncertain;
        delete payload.giftPaymentNotice;
        if (ownerId) {
            payload.giftCancelled = { ownerId, at: new Date().toISOString() };
            await saveGiftPayload(id, payload, tx);
            await order.destroy({ transaction: tx });
            return { cancelled: true };
        }
        await saveGiftPayload(id, payload, tx);
        if (order.isPayment !== 'cancelled') await order.update({ isPayment: 'none' }, { transaction: tx });
        return response;
    });
}

async function getSentCertificates(clientId) {
    const sent = await rows(`SELECT o.id, o."createdAt" AS "createdAt", o.order_number AS "orderNumber",
        CASE WHEN o.price ~ '^[0-9]{1,9}([.,][0-9]{1,2})?$'
            THEN (replace(o.price, ',', '.')::numeric * 100)::bigint::text END AS cents,
        o."FIO", o.phone, o.other, o."isPayment" AS "isPayment", r.payload
        FROM orders o LEFT JOIN wallet_requests r ON r.id = o.id
        WHERE o.origin = 'gift' AND o."userId" = $clientId ORDER BY o."createdAt" DESC, o.id DESC`, { clientId });
    return sent.map(order => {
        const { giftPayment, giftInvoice, giftDisplay, giftInvoiceUncertain, giftPaymentNotice } = order.payload || {};
        const status = giftPayment?.sentAt || giftPayment?.fulfilledAt ? 'gifted' : order.isPayment === 'cancelled' ? 'cancelled' : giftPayment ? 'paid' : 'waiting';
        const hasInvoice = Boolean(giftInvoice || ['wait', 'paid'].includes(order.isPayment));
        const display = { ...giftDisplayFromOrder(order), ...giftDisplay };
        return {
            id: order.id, createdAt: order.createdAt, orderNumber: order.orderNumber, cents: giftPayment?.amount || order.cents || '0',
            ...display, recipient: giftPayment?.recipient || recipientFrom(order.other), status,
            sentAt: giftPayment?.sentAt || giftPayment?.fulfilledAt || null,
            smsText: status === 'paid' ? giftSms(display.sender) : null,
            invoiceNumber: hasInvoice && status === 'waiting' ? `27307-1-${order.orderNumber}` : null,
            invoicePending: Boolean(giftInvoiceUncertain),
            paymentNotice: status === 'waiting' && Boolean(giftPaymentNotice || order.isPayment === 'paid'),
            smsStatus: giftPayment?.smsStatus || null
        };
    });
}

async function getGiftForEdit(id) {
    const order = await Order.findByPk(id);
    ownership(order);
    const payload = await readGiftPayload(id);
    const payment = payload.giftPayment;
    const credit = payment?.fulfilledAt ? await findGiftCredit(id) : null;
    const recipient = payment?.recipient || recipientFrom(order.other) || '';
    const needsCredit = order.isPayment === 'paid' && payment?.sentAt && !payment.fulfilledAt;
    const canFulfill = Boolean(needsCredit && await User.findOne({ where: { phone: recipient }, attributes: ['id'] }));
    const [defaults] = await rows(`SELECT (${today} + interval '6 months')::date::text AS expiry`);
    return {
        ...giftDisplayFromOrder(order), ...payload.giftDisplay,
        recipient,
        amount: order.price, orderNumber: order.order_number,
        cents: payment?.amount,
        invoiceNumber: payload.giftInvoice || ['wait', 'paid'].includes(order.isPayment) ? `27307-1-${order.order_number}` : null,
        status: order.isPayment === 'cancelled' ? 'cancelled' : payment ? 'paid' : 'waiting',
        editableAmount: order.isPayment === 'none' && !payload.giftInvoice && !payload.giftInvoiceUncertain && !payment,
        fulfilled: Boolean(payment?.fulfilledAt),
        canFulfill,
        sent: Boolean(payment?.sentAt || payment?.fulfilledAt),
        editableTerms: !payment?.fulfilledAt || Boolean(credit?.active),
        expiresOn: credit?.expiry || payload.giftTerms?.expiresOn || defaults.expiry,
        grantComment: credit?.comment ?? payload.giftTerms?.comment ?? ''
    };
}

async function editGift(id, { sender, recipient, message, status, amount, expiresOn, grantComment }, actor) {
    if (typeof sender !== 'string' || sender.trim().length > 100 ||
        typeof message !== 'string' || message.trim().length > 180 ||
        typeof recipient !== 'string' || !/^\+375\d{9}$/.test(recipient) ||
        !['waiting', 'paid', 'cancelled'].includes(status)) fail(400, 'Проверьте данные сертификата');
    await sequelize.transaction(async tx => {
        const order = await Order.findByPk(id, { transaction: tx, lock: tx.LOCK.UPDATE });
        ownership(order);
        const payload = await readGiftPayload(id, tx);
        const previous = payload.giftPayment;
        const previousStatus = order.isPayment;
        if (order.isPayment === 'cancelled' && status !== 'cancelled') fail(409, 'Отменённый сертификат нельзя открыть повторно');
        if ((previous?.sentAt || previous?.fulfilledAt) && (status !== 'paid' || recipient !== previous.recipient)) {
            fail(409, 'После отправки нельзя изменить получателя или статус оплаты');
        }
        if (expiresOn !== undefined || grantComment !== undefined) {
            if (typeof grantComment !== 'string' || grantComment.trim().length > 500) fail(400, 'Примечание должно быть до 500 символов');
            const expiry = await giftExpiry(expiresOn, tx);
            const note = grantComment.trim();
            if (previous?.fulfilledAt) {
                await lock(tx);
                const credit = await findGiftCredit(id, tx);
                if (!credit?.active) fail(409, 'У начисления больше нет доступного остатка');
                if (credit.expiry !== expiry || credit.comment !== note) {
                    await rows('UPDATE wallet_grants SET expires_on = $expiry, comment = $note WHERE id = $id', { id: credit.grant_id, expiry, note }, tx);
                    await rows('UPDATE wallet_events SET comment = $note WHERE id = $id', { id: credit.event_id, note }, tx);
                    payload.giftTermsEdit = { actor, at: new Date().toISOString(), before: { expiry: credit.expiry, note: credit.comment } };
                }
            }
            payload.giftTerms = { expiresOn: expiresOn || null, comment: note, actor };
        }
        if (status === 'cancelled' && order.isPayment !== 'cancelled') {
            if (previous || order.isPayment === 'paid' || payload.giftInvoiceUncertain) fail(409, 'Сначала разберитесь с оплатой сертификата');
            if (payload.giftInvoice || order.isPayment === 'wait') fail(409, 'Сначала отмените счёт в заказе');
        }
        if (amount !== undefined) {
            const amountCents = cents(amount);
            if (order.isPayment !== 'none' || payload.giftInvoice || payload.giftInvoiceUncertain || previous) fail(409, 'Номинал нельзя изменить после выставления счёта');
            if (BigInt(amountCents) < 100n || BigInt(amountCents) > 999999n) fail(400, 'Укажите сумму от 1 до 9 999,99 р');
            order.price = (Number(amountCents) / 100).toFixed(2);
        }
        if (status === 'paid' && !previous) {
            payload.giftPayment = { amount: cents(String(order.price)), recipient, confirmedAt: new Date().toISOString(), confirmedBy: actor };
        } else if (status === 'paid' && !previous.fulfilledAt) {
            payload.giftPayment = { ...previous, recipient };
        } else if (status === 'waiting') {
            delete payload.giftPayment;
        }
        payload.giftDisplay = { sender: sender.trim(), message: message.trim() };
        const nextStatus = status === 'cancelled' ? 'cancelled' : status === 'paid' ? 'paid' : (payload.giftInvoice || order.isPayment === 'wait' ? 'wait' : 'none');
        if (previousStatus !== nextStatus || Boolean(previous) !== Boolean(payload.giftPayment)) {
            payload.giftStatusEdit = { actor, from: previousStatus, to: nextStatus, at: new Date().toISOString() };
        }
        await saveGiftPayload(id, payload, tx);
        await order.update({ price: order.price, other: giftOrderNote(recipient, sender.trim(), message.trim()),
            isPayment: nextStatus }, { transaction: tx });
    });
}

async function giftExpiry(expiresOn, tx, defaultIfPast = false) {
    if (expiresOn && (typeof expiresOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn) ||
        !Number.isFinite(Date.parse(expiresOn)) || expiresOn.startsWith('0000-') ||
        new Date(expiresOn).toISOString().slice(0, 10) !== expiresOn)) fail(400, 'Укажите дату сгорания');
    const [dates] = await rows(`SELECT ${today}::text AS today, $expiresOn::date::text AS expiry,
        (${today} + interval '6 months')::date::text AS fallback`,
    { expiresOn: expiresOn || null }, tx);
    if (!dates.expiry) return dates.fallback;
    if (dates.expiry >= dates.today) return dates.expiry;
    if (defaultIfPast) return dates.fallback;
    fail(400, 'Дата сгорания уже прошла');
}

async function creditSentGift(order, payload, actor, tx) {
    const payment = payload.giftPayment;
    if (payment.fulfilledAt) return { repeated: true };
    if (!payment.sentAt) fail(409, 'Отправитель ещё не отправил сертификат');
    await lock(tx);
    const recipient = await User.findOne({
        where: { phone: payment.recipient }, attributes: ['id'], transaction: tx, lock: tx.LOCK.KEY_SHARE
    });
    if (!recipient) return { awaitingRegistration: true };
    const expiry = await giftExpiry(payload.giftTerms?.expiresOn, tx, true);
    const grantId = randomUUID();
    const note = payload.giftTerms?.comment || 'Подарочный сертификат';
    await rows(`INSERT INTO wallet_grants
            (id, client_id, original, remaining, granted_at, expires_on, source, comment, actor_id)
            VALUES ($grantId, $clientId, $amount, $amount, CURRENT_TIMESTAMP, $expiry, 'certificate', $note, $actor)`,
    { grantId, clientId: recipient.id, amount: payment.amount, expiry, note, actor }, tx);
    await rows(`INSERT INTO wallet_events
            (id, grant_id, request_id, action, cents, occurred_at, comment, actor_id)
            VALUES ($id, $grantId, $orderId, 'credit', $amount, CURRENT_TIMESTAMP, $note, $actor)`,
    { id: randomUUID(), grantId, orderId: order.id, amount: payment.amount, note, actor }, tx);
    payment.fulfilledAt = new Date().toISOString();
    payload.giftDisplay ||= giftDisplayFromOrder(order);
    await saveGiftPayload(order.id, payload, tx);
    return { repeated: false };
}

async function fulfillGift(orderId, { expiresOn, comment } = {}, actor) {
    if (!uuid.test(orderId)) fail(400, 'Некорректный номер заказа');
    if (typeof comment !== 'string' || comment.trim().length > 500) fail(400, 'Примечание должно быть до 500 символов');
    return sequelize.transaction(async tx => {
        const order = await Order.findByPk(orderId, { transaction: tx, lock: tx.LOCK.UPDATE });
        ownership(order);
        const payload = await readGiftPayload(order.id, tx);
        if (!payload.giftPayment || order.isPayment !== 'paid') fail(409, 'Сначала подтвердите оплату счёта');
        if (payload.giftPayment.fulfilledAt) return { repeated: true };
        if (!payload.giftPayment.sentAt) fail(409, 'Отправитель ещё не отправил сертификат');
        payload.giftTerms = { expiresOn: await giftExpiry(expiresOn, tx), comment: comment.trim(), actor };
        const result = await creditSentGift(order, payload, actor, tx);
        if (result.awaitingRegistration) fail(409, 'Получатель ещё не зарегистрирован');
        return result;
    });
}

async function sendGift(orderId, ownerId, notify, localSms) {
    if (typeof notify !== 'boolean') fail(400, 'Выберите способ отправки');
    const sendRealSms = notify && !localSms && (process.env.STATUS === 'release' || process.env.NODE_ENV === 'production');
    const sent = await sequelize.transaction(async tx => {
        const order = await Order.findByPk(orderId, { transaction: tx, lock: tx.LOCK.UPDATE });
        ownership(order, ownerId);
        const payload = await readGiftPayload(order.id, tx);
        const payment = payload.giftPayment;
        if (!payment || order.isPayment !== 'paid') fail(409, 'Сертификат ещё не оплачен');
        if (payment.sentAt || payment.fulfilledAt) return { repeated: true, smsStatus: payment.smsStatus };
        payment.sentAt = new Date().toISOString();
        payment.smsStatus = notify ? (sendRealSms ? 'sending' : 'local') : 'skipped';
        const result = await creditSentGift(order, payload, payload.giftTerms?.actor || ownerId, tx);
        if (result.awaitingRegistration) await saveGiftPayload(order.id, payload, tx);
        const sender = (payload.giftDisplay || giftDisplayFromOrder(order)).sender;
        return { recipient: payment.recipient, sender, smsStatus: payment.smsStatus };
    });
    if (!sent.repeated && sendRealSms) {
        try {
            await sendSms(sent.recipient, giftSms(sent.sender));
            sent.smsStatus = 'sent';
        } catch {
            sent.smsStatus = 'failed';
        }
        await sequelize.transaction(async tx => {
            await Order.findByPk(orderId, { transaction: tx, lock: tx.LOCK.UPDATE });
            await rows(`UPDATE wallet_requests SET payload = jsonb_set(payload, '{giftPayment,smsStatus}', to_jsonb($status::text))
                WHERE id = $id AND payload->'giftPayment'->>'smsStatus' = 'sending'`, { id: orderId, status: sent.smsStatus }, tx);
        });
    }
    return { repeated: Boolean(sent.repeated), smsStatus: sent.smsStatus };
}

async function claimSentGifts(phone) {
    const waiting = await rows(`SELECT id FROM wallet_requests
        WHERE payload->'giftPayment'->>'recipient' = $phone
            AND payload->'giftPayment'->>'sentAt' IS NOT NULL AND payload->'giftPayment'->>'fulfilledAt' IS NULL
        ORDER BY id`, { phone });
    let claimed = 0;
    for (const { id } of waiting) {
        const result = await sequelize.transaction(async tx => {
            const order = await Order.findByPk(id, { transaction: tx, lock: tx.LOCK.UPDATE });
            if (order?.origin !== 'gift' || order.isPayment !== 'paid') return;
            const payload = await readGiftPayload(id, tx);
            const payment = payload.giftPayment;
            if (payment?.recipient !== phone || payment.fulfilledAt || !payment.sentAt) return;
            return creditSentGift(order, payload, payload.giftTerms?.actor || order.userId, tx);
        });
        if (result && !result.repeated && !result.awaitingRegistration) claimed += 1;
    }
    return claimed;
}

async function getReceivedCertificates(clientId, includeOrderId = false) {
    return rows(`SELECT g.id, ${includeOrderId ? 'o.id AS "orderId",' : ''} r.payload->'giftPayment'->>'amount' AS cents,
        CASE WHEN r.payload ? 'giftDisplay' THEN r.payload->'giftDisplay'->>'sender'
            ELSE NULLIF(NULLIF(btrim(o."FIO"), ''), o.phone) END AS sender,
        CASE WHEN r.payload ? 'giftDisplay' THEN r.payload->'giftDisplay'->>'message'
            WHEN o.other LIKE 'Получатель:%' AND strpos(o.other, chr(10)) > 0
                THEN btrim(substring(o.other from strpos(o.other, chr(10)) + 1))
            END AS message
        FROM wallet_grants g
        JOIN wallet_events e ON e.grant_id = g.id AND e.action = 'credit'
        JOIN wallet_requests r ON r.id = e.request_id
        LEFT JOIN orders o ON o.id = r.id AND o.origin = 'gift'
        WHERE g.client_id = $clientId AND g.source = 'certificate'
            AND r.payload->'giftPayment'->>'fulfilledAt' IS NOT NULL
        ORDER BY g.granted_at DESC, g.id DESC`, { clientId });
}

module.exports = { recordGiftPaymentNotice, fulfillGift, sendGift, claimSentGifts, getReceivedCertificates, giftDisplayFromOrder, giftOrderNote,
    issueGiftInvoice, checkGiftInvoice, cancelGiftInvoice, getSentCertificates, getGiftForEdit, editGift, readGiftPayload };
