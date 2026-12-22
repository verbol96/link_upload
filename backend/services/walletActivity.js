const { rows, today } = require('./wallet');

async function getWalletActivity({ pending, offset, all = false, kind }) {
    const kinds = { debit: ['debit', 'expiry'], credit: ['credit', 'refund'], certificate: ['gift_request', 'gift_payment'] };
    const filter = Object.hasOwn(kinds, kind) ? kinds[kind] : null;
    const [result] = await rows(`WITH gift_orders AS (
        SELECT o.id, o."createdAt" AS created_at, o.order_number, o."userId" AS client_id, o."FIO" AS name,
            o.phone, o.price, o."isPayment" AS payment_status, r.payload->'giftPayment' AS payment, r.payload->>'giftPaymentNotice' AS notice,
            COALESCE(r.payload->'giftPayment'->>'recipient', substring(o.other from '^Получатель: ([+]375[0-9]{9})')) AS recipient,
            COALESCE(r.payload->'giftDisplay'->>'message', NULLIF(btrim(split_part(o.other, chr(10), 2)), '')) AS comment
        FROM orders o LEFT JOIN wallet_requests r ON r.id = o.id WHERE o.origin = 'gift'
    ), gifts AS (
        SELECT g.*, recipient_user.id AS recipient_id, recipient_user."FIO" AS recipient_name,
            CASE WHEN g.payment->>'fulfilledAt' IS NOT NULL THEN 'credited'
                 WHEN g.payment_status = 'cancelled' THEN 'cancelled'
                 WHEN g.payment IS NOT NULL AND g.payment_status = 'paid' AND g.payment->>'sentAt' IS NULL THEN 'awaiting_sender'
                 WHEN g.payment IS NOT NULL AND g.payment_status = 'paid' AND recipient_user.id IS NOT NULL THEN 'ready'
                 WHEN g.payment IS NOT NULL AND g.payment_status = 'paid' THEN 'unregistered'
                 WHEN g.payment_status = 'paid' OR (g.payment_status = 'wait' AND g.notice IS NOT NULL) THEN 'verify'
                 WHEN g.payment_status = 'wait' THEN 'waiting'
                 ELSE 'requested' END AS status
        FROM gift_orders g LEFT JOIN users recipient_user ON recipient_user.phone = g.recipient
    ), ledger AS (
        SELECT (CASE WHEN $all THEN e.id ELSE COALESCE(e.request_id, e.id) END)::text AS id, g.client_id, e.action AS kind,
            MAX(e.occurred_at) AS occurred_at, SUM(e.cents)::text AS cents,
            STRING_AGG(DISTINCT CASE WHEN e.action = 'debit' AND r.payload->>'orderCheckout' = 'true'
                AND e.comment ~ '^Оплата заказа №[0-9]+$' THEN 'Оплата заказа' ELSE NULLIF(e.comment, '') END, ' / ') AS comment,
            MAX(g.source) AS source,
            MAX(e.request_id::text)::uuid AS request_id, MAX(g.expires_on)::text AS expires_on,
            BOOL_AND(e.action = 'credit' AND g.remaining > 0 AND g.expires_on >= ${today}) AS "editableTerms"
        FROM wallet_events e JOIN wallet_grants g ON g.id = e.grant_id
        LEFT JOIN wallet_requests r ON r.id = e.request_id
        GROUP BY 1, g.client_id, e.action
    ), activity AS (
        SELECT l.id || ':' || l.kind AS id, l.client_id, l.kind, l.occurred_at, l.cents, l.comment, l.source,
            u."FIO" AS name, u.phone, o.order_number, (CASE WHEN l.source = 'certificate' AND l.kind = 'credit' THEN o.id END) AS gift_order_id,
            NULL::text AS recipient, NULL::text AS status, false AS pending,
            NULL::uuid AS recipient_id, NULL::text AS recipient_name, l.id AS event_id, l.expires_on, l."editableTerms"
        FROM ledger l JOIN users u ON u.id = l.client_id
        LEFT JOIN orders o ON o.id = l.request_id AND (l.kind = 'debit' OR (l.source = 'certificate' AND o.origin = 'gift'))
        UNION ALL
        SELECT g.id::text || ':request', g.client_id, 'gift_request', g.created_at,
            CASE WHEN g.price ~ '^[0-9]{1,9}([.,][0-9]{1,2})?$' THEN (replace(g.price, ',', '.')::numeric * 100)::bigint::text END,
            g.comment, NULL, g.name, g.phone, g.order_number, g.id, g.recipient, g.status, g.status = 'verify',
            g.recipient_id, g.recipient_name, NULL, NULL, false
        FROM gifts g
        UNION ALL
        SELECT g.id::text || ':payment', g.client_id, 'gift_payment', (g.payment->>'confirmedAt')::timestamptz,
            g.payment->>'amount', g.comment, NULL, g.name, g.phone, g.order_number, g.id, g.recipient, g.status,
            g.status IN ('ready', 'unregistered'), g.recipient_id, g.recipient_name, NULL, NULL, false
        FROM gifts g WHERE g.payment IS NOT NULL
    ), page AS (
        SELECT * FROM activity WHERE (NOT $pending::boolean OR pending)
        AND ($filter::text[] IS NULL OR kind = ANY($filter::text[]))
        ORDER BY occurred_at DESC NULLS LAST, id DESC LIMIT $limit OFFSET $offset
    )
    SELECT (SELECT COUNT(*) FROM activity WHERE pending) AS "pendingCount",
        COALESCE(jsonb_agg(to_jsonb(page) ORDER BY occurred_at DESC NULLS LAST, id DESC), '[]'::jsonb) AS items
    FROM page`, { pending, offset, all, filter, limit: all ? null : 26 });
    if (all) return { items: result.items };
    return { pendingCount: result.pendingCount, items: result.items.slice(0, 25), hasMore: result.items.length > 25 };
}

module.exports = { getWalletActivity };
