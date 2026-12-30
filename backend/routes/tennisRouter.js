const { Router } = require('express');
const { randomUUID } = require('node:crypto');
const { Settings, sequelize } = require('../models/models');

const router = Router();
const tournament = { type: 'feature', title: 'tennis_tournament' };
const player = { type: 'feature', title: 'tennis_player' };
const log = { type: 'feature', title: 'tennis_log' };
const member = { type: 'feature', title: 'tennis_member' };
const resultRow = { type: 'feature', title: 'tennis_score' };
const details = { type: 'feature', title: [member.title, resultRow.title] };
const fivePlayerPairs = [[0, 1], [2, 3], [0, 2], [3, 4], [0, 3], [1, 4], [0, 4], [1, 2], [1, 3], [2, 4]];

function schedule(count) {
    if (count === 5) return fivePlayerPairs;
    const ring = Array.from({ length: count }, (_, index) => index);
    if (count % 2) ring.push(null);
    const pairs = [];
    for (let round = 1; round < ring.length; round++) {
        for (let i = 0; i < ring.length / 2; i++) {
            const a = ring[i];
            const b = ring[ring.length - 1 - i];
            if (a !== null && b !== null) pairs.push([a, b]);
        }
        ring.splice(1, 0, ring.pop());
    }
    return pairs;
}


const isId = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const nameMap = players => new Map(players.map(row => [row.id, row.name]));
const roster = row => {
    const data = JSON.parse(row.name);
    return Array.isArray(data) ? { players: data } : data;
};
// Старые турниры хранят состав и счёт в самой записи. Новые используют отдельные строки.
function publicData(row, names, records = []) {
    const { name, players: ids = [], rounds = 1 } = roster(row);
    const scores = row.price ? JSON.parse(row.price) : [];
    for (const record of records) {
        const [index, value] = JSON.parse(record.price);
        if (record.title === member.title) ids[index] = value;
        else scores[index] = value;
    }
    const pairs = schedule(ids.length);
    const matches = Array.from({ length: rounds }, () => pairs).flat();
    return {
        name, matches, rounds, matchesPerRound: pairs.length,
        players: ids.map(id => names.get(id) ?? id),
        scores: matches.map((_, index) => scores[index] ?? null),
        createdAt: row.createdAt
    };
}


const logEntry = row => ({ id: row.id, text: row.name, createdAt: row.createdAt });
const addLog = (text, tournamentId, transaction) =>
    Settings.create({ ...log, name: text, price: tournamentId }, { transaction });
const scoreText = score => (Array.isArray(score[0]) ? score : [score]).map(game => game.join(':')).join(', ');
const validGame = game => Array.isArray(game) && game.length === 2 &&
    game.every(value => Number.isInteger(value) && value >= 0 && value <= 99) && game[0] !== game[1];
const validScore = score => Array.isArray(score) && score.length === 2 && score.every(validGame);

const handle = fn => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        await fn(req, res);
    } catch (error) {
        console.error('[Tennis]', error.message);
        res.status(500).json({ message: 'Не удалось сохранить или загрузить турнир' });
    }
};

async function createInitialPlayers() {
    await sequelize.transaction(async transaction => {
        await sequelize.query('SELECT pg_advisory_xact_lock(72419105)', { transaction });
        const existing = await Settings.findOne({
            where: { type: 'feature', title: [player.title, log.title] },
            transaction
        });
        if (existing) return;

        const initial = Array.from({ length: 5 }, (_, i) => ({
            ...player, name: `Выбери имя ${i + 1}`
        }));
        await Settings.bulkCreate(initial, { transaction });
        await addLog('Создан начальный список игроков: Выбери имя 1–5', null, transaction);
    });
}

const loadRecords = () => Settings.findAll({
    where: { type: 'feature', title: [player.title, tournament.title, log.title, ...details.title] },
    order: [['createdAt', 'DESC'], ['id', 'DESC']]
});

router.get('/manage', handle(async (req, res) => {
    let records = await loadRecords();
    // После ручной очистки остаётся запись в журнале, поэтому список не заполняется повторно.
    if (!records.some(row => row.title === player.title || row.title === log.title)) {
        await createInitialPlayers();
        records = await loadRecords();
    }
    const players = records.filter(row => row.title === player.title);
    players.sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true }));
    const names = nameMap(players);
    const created = new Set(records.filter(row => row.title === log.title &&
        row.name.startsWith('Создан турнир:')).map(row => row.price));
    const byTournament = new Map();
    for (const record of records) {
        if (!details.title.includes(record.title)) continue;
        if (!byTournament.has(record.name)) byTournament.set(record.name, []);
        byTournament.get(record.name).push(record);
    }
    res.json({

        players: players.map(({ id, name }) => ({ id, name })),
        tournaments: records.filter(row => row.title === tournament.title).map(row => {
            const data = publicData(row, names, byTournament.get(row.id));
            // Старые турниры с именами вместо ID создавались без записи в журнале.
            const archived = data.rounds === 1 && Boolean(row.price) && !created.has(row.id) && !roster(row).players.some(isId);
            return { key: row.id, name: data.name, players: data.players, createdAt: data.createdAt,
                played: data.scores.filter(Boolean).length, total: data.matches.length, archived };
        }),
        logs: records.filter(row => row.title === log.title).map(logEntry)
    });
}));

const savePlayer = handle(async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const id = req.params.id;
    if (!name || name.length > 24 || /[\u0000-\u001f]/.test(name) || (id && !isId(id))) {
        return res.status(400).json({ message: 'Введите имя до 24 символов' });
    }
    const result = await sequelize.transaction(async transaction => {
        await sequelize.query('SELECT pg_advisory_xact_lock(72419105)', { transaction });
        const players = await Settings.findAll({ where: player, transaction });
        const existing = players.find(row => row.id === id);
        if (id && !existing) return 'Игрок не найден';
        if (players.some(row => row.id !== id && row.name.toLowerCase() === name.toLowerCase())) {
            return 'Игрок с таким именем уже есть';
        }
        if (existing?.name === name) return null;
        const text = existing ? `Имя игрока изменено: ${existing.name} → ${name}` : `Добавлен игрок: ${name}`;
        if (existing) await existing.update({ name }, { transaction });
        else await Settings.create({ ...player, name }, { transaction });
        await addLog(text, null, transaction);
        return null;
    });
    if (result) return res.status(409).json({ message: result });
    res.json({ saved: true });
});

router.post('/players', savePlayer);
router.delete('/players', handle(async (req, res) => {
    const result = await sequelize.transaction(async transaction => {
        await sequelize.query('SELECT pg_advisory_xact_lock(72419105)', { transaction });
        const players = await Settings.findAll({ where: player, transaction });
        if (!players.length) return 0;
        const names = nameMap(players);
        const members = await Settings.findAll({ where: member, transaction });
        for (const entry of members) {
            const [index, id] = JSON.parse(entry.price);
            if (names.has(id)) await entry.update({ price: JSON.stringify([index, names.get(id)]) }, { transaction });
        }
        const tournaments = await Settings.findAll({ where: tournament, transaction });
        for (const row of tournaments) {
            if (!row.price) continue;
            const { players: ids, ...metadata } = roster(row);
            const snapshot = ids.map(id => names.get(id) ?? id);
            if (JSON.stringify(snapshot) !== JSON.stringify(ids)) {
                await row.update({ name: JSON.stringify({ ...metadata, players: snapshot }) }, { transaction });
            }
        }
        await Settings.destroy({ where: player, transaction });
        await addLog(`Список игроков очищен (${players.length})`, null, transaction);
        return players.length;
    });
    res.json({ deleted: result });
}));
router.patch('/players/:id', savePlayer);

router.post('/', handle(async (req, res) => {
    const ids = req.body?.players;
    const name = req.body?.name ?? '';
    if (typeof name !== 'string' || name.length > 24 || /[\u0000-\u001f"\\]/.test(name)) {
        return res.status(400).json({ message: 'Укажите название до 24 символов без кавычек и обратной косой черты' });
    }
    if (!Array.isArray(ids) || ids.length < 2 || !ids.every(isId) || new Set(ids).size !== ids.length) {
        return res.status(400).json({ message: 'Выберите минимум двух разных игроков' });
    }
    const result = await sequelize.transaction(async transaction => {
        await sequelize.query('SELECT pg_advisory_xact_lock(72419105)', { transaction });
        const names = nameMap(await Settings.findAll({ where: { ...player, id: ids }, transaction }));
        if (names.size !== ids.length) return null;
        const row = await Settings.create({
            ...tournament, id: randomUUID(), name: JSON.stringify({ name: name.trim() }), price: null
        }, { transaction });
        const members = await Settings.bulkCreate(ids.map((id, index) => ({
            ...member, name: row.id, price: JSON.stringify([index, id])
        })), { transaction });
        const data = publicData(row, names, members);
        await addLog(`Создан турнир: ${name.trim() || 'Без названия'} · участников: ${ids.length}`, row.id, transaction);

        return { key: row.id, ...data };
    });
    if (!result) return res.status(409).json({ message: 'Обновите список игроков' });
    res.status(201).json(result);
}));

router.use((req, res, next) => {
    const id = req.get('X-Tennis-Key');
    if (!isId(id)) {
        return res.status(404).json({ message: 'Откройте ссылку на турнир' });
    }
    req.tournament = { ...tournament, id };
    next();
});

router.get('/', handle(async (req, res) => {
    const row = await Settings.findOne({ where: req.tournament });
    if (!row) return res.status(404).json({ message: 'Турнир не найден' });
    const names = nameMap(await Settings.findAll({ where: player }));
    const records = await Settings.findAll({ where: { ...details, name: row.id } });
    res.json(publicData(row, names, records));
}));

router.post('/rounds', handle(async (req, res) => {
    const result = await sequelize.transaction(async transaction => {
        const row = await Settings.findOne({
            where: req.tournament, transaction, lock: transaction.LOCK.UPDATE
        });
        if (!row) return null;
        const names = nameMap(await Settings.findAll({ where: player, transaction }));
        const records = await Settings.findAll({ where: { ...details, name: row.id }, transaction });
        const data = publicData(row, names, records);
        if (req.body?.rounds !== data.rounds || !data.scores.length || !data.scores.every(Boolean)) {
            return { conflict: true, ...data };
        }
        const rounds = data.rounds + 1;
        await row.update({ name: JSON.stringify({ ...roster(row), rounds }) }, { transaction });
        await addLog(`Добавлен круг №${rounds} · матчей: ${data.matchesPerRound}`, row.id, transaction);
        return publicData(row, names, records);
    });
    if (!result) return res.status(404).json({ message: 'Турнир не найден' });
    res.status(result.conflict ? 409 : 201).json(result);
}));

router.delete('/', handle(async (req, res) => {
    if (req.body?.password !== '1') {
        return res.status(403).json({ message: 'Неверный пароль' });
    }
    const deleted = await sequelize.transaction(async transaction => {
        const row = await Settings.findOne({
            where: req.tournament, transaction, lock: transaction.LOCK.UPDATE
        });
        if (!row) return false;
        const name = roster(row).name || 'Турнир';
        const date = row.createdAt.toLocaleDateString('ru-RU', { timeZone: 'Europe/Minsk' });
        await Settings.destroy({ where: { ...details, name: row.id }, transaction });
        await row.destroy({ transaction });
        await addLog(`Удалён турнир «${name}» от ${date}`, row.id, transaction);
        return true;
    });
    if (!deleted) return res.status(404).json({ message: 'Турнир уже удалён' });
    res.status(204).end();
}));

router.get('/logs', handle(async (req, res) => {
    const rows = await Settings.findAll({
        where: { ...log, price: req.tournament.id },
        order: [['createdAt', 'DESC'], ['id', 'DESC']]
    });
    res.json(rows.map(logEntry));
}));

router.patch('/', handle(async (req, res) => {
    const { match, score, previous } = req.body || {};
    if (!Number.isInteger(match) || match < 0 || !validScore(score) ||
        (previous !== null && !validScore(previous) && !validGame(previous))) {
        return res.status(400).json({ message: 'Укажите счёт обоих геймов. В каждом должен быть победитель.' });
    }
    const result = await sequelize.transaction(async transaction => {
        const row = await Settings.findOne({
            where: req.tournament, transaction, lock: transaction.LOCK.UPDATE
        });
        if (!row) return null;
        const names = nameMap(await Settings.findAll({ where: player, transaction }));
        const records = await Settings.findAll({ where: { ...details, name: row.id }, transaction });
        const data = publicData(row, names, records);
        if (match >= data.matches.length) return { invalid: true };

        if (JSON.stringify(data.scores[match]) !== JSON.stringify(previous)) {
            return { conflict: true, ...data };
        }
        if (JSON.stringify(previous) === JSON.stringify(score)) return data;
        data.scores[match] = score;
        if (row.price && match < data.matchesPerRound) {
            await row.update({ price: JSON.stringify(data.scores.slice(0, data.matchesPerRound)) }, { transaction });
        } else {
            const existing = records.find(entry => entry.title === resultRow.title && JSON.parse(entry.price)[0] === match);
            const price = JSON.stringify([match, score]);
            if (existing) await existing.update({ price }, { transaction });
            else await Settings.create({ ...resultRow, name: row.id, price }, { transaction });
        }
        const [left, right] = data.matches[match].map(index => data.players[index]);

        const change = previous ? `${scoreText(previous)} → ${scoreText(score)}` : scoreText(score);
        await addLog(`${left} — ${right}: ${change}`, row.id, transaction);
        if (!previous && data.scores.every(Boolean)) await addLog('Турнир завершён', row.id, transaction);
        return data;
    });
    if (!result) return res.status(404).json({ message: 'Турнир не найден' });
    if (result.invalid) return res.status(400).json({ message: 'Матч не найден' });
    res.status(result.conflict ? 409 : 200).json(result);
}));

module.exports = router;
