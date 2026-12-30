import { Fragment, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import axios from 'axios';
import { API_URL } from '../http';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import './Tennis.css';


const baseURL = process.env.NODE_ENV === 'development' ? '/' :
    window.location.hostname === 'www.link1.by' ? 'https://link1.by:8002/' : API_URL;
const api = axios.create({ baseURL, timeout: 10000 });
const access = key => ({ headers: { 'X-Tennis-Key': key } });

function useTelegramApp() {
    useEffect(() => {
        let app;
        const updateInsets = () => {
            for (const edge of ['top', 'bottom', 'left', 'right']) {
                const inset = (app.safeAreaInset?.[edge] || 0) + (app.contentSafeAreaInset?.[edge] || 0);
                document.documentElement.style.setProperty(`--tennis-inset-${edge}`, `${inset}px`);
            }
        };
        const connect = () => {
            if (app || !window.Telegram?.WebApp) return;
            app = window.Telegram.WebApp;
            app.ready();
            app.expand();
            if (app.isVersionAtLeast('6.1')) app.setHeaderColor('#f3f6fb');
            if (app.isVersionAtLeast('8.0')) {
                updateInsets();
                app.onEvent('safeAreaChanged', updateInsets);
                app.onEvent('contentSafeAreaChanged', updateInsets);
            }
        };
        window.addEventListener('tennis-telegram-ready', connect);
        connect();
        return () => {
            window.removeEventListener('tennis-telegram-ready', connect);
            if (!app?.isVersionAtLeast('8.0')) return;
            app.offEvent('safeAreaChanged', updateInsets);
            app.offEvent('contentSafeAreaChanged', updateInsets);
            for (const edge of ['top', 'bottom', 'left', 'right']) {
                document.documentElement.style.removeProperty(`--tennis-inset-${edge}`);
            }
        };
    }, []);
}

function useTelegramDialogBack(onClose, busy = false) {
    useEffect(() => {
        const app = window.Telegram?.WebApp;
        if (!app?.isVersionAtLeast('6.1') || busy) return;
        app.BackButton.onClick(onClose);
        app.BackButton.show();
        return () => {
            app.BackButton.offClick(onClose);
            app.BackButton.hide();
        };
    }, [onClose, busy]);
}

// В старых турнирах сохранялся один итоговый счёт.
const gamesOf = score => !score ? [] : Array.isArray(score[0]) ? score : [score];

function matchResult(score) {
    let difference = 0;
    let wins = 0;
    for (const [left, right] of gamesOf(score)) {
        difference += left - right;
        wins += left > right ? 1 : -1;
    }
    return { difference, points: wins > 0 ? 2 : wins < 0 ? 0 : 1 };
}

function standings({ players, scores, matches }) {
    const rows = players.map((name, id) => ({
        id, name, played: 0, wins: 0, draws: 0, points: 0, direct: 0, difference: 0
    }));
    matches.forEach(([a, b], index) => {
        const score = scores[index];
        if (!score) return;
        const { points, difference } = matchResult(score);
        rows[a].played++;
        rows[b].played++;
        rows[a].points += points;
        rows[b].points += 2 - points;
        rows[a].difference += difference;
        rows[b].difference -= difference;
        if (points === 1) {
            rows[a].draws++;
            rows[b].draws++;
        } else rows[points === 2 ? a : b].wins++;
    });
    // Для группы с равными очками считаем очки только в матчах внутри группы.
    matches.forEach(([a, b], index) => {
        if (!scores[index] || rows[a].points !== rows[b].points) return;
        const { points } = matchResult(scores[index]);
        rows[a].direct += points;
        rows[b].direct += 2 - points;
    });
    return rows.sort((a, b) => b.points - a.points || b.direct - a.direct || b.difference - a.difference || a.id - b.id);
}

const dateTime = new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Minsk'
});

function Players({ players, refresh }) {
    const [name, setName] = useState('');
    const [editing, setEditing] = useState(null);
    const [busy, setBusy] = useState(false);

    const submit = async event => {
        event.preventDefault();
        if (busy || !name.trim()) return;
        setBusy(true);
        try {
            if (editing) await api.patch(`api/tennis/players/${editing}`, { name });
            else await api.post('api/tennis/players', { name });
            setName('');
            setEditing(null);
            refresh();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Не удалось сохранить имя');
        } finally {
            setBusy(false);
        }
    };
    return <section className="tennis-panel">
        <h2>Игроки <span className="tennis-count">{players.length}</span></h2>

        <form className="tennis-player-form" onSubmit={submit}>
            <input maxLength={24} aria-label="Имя игрока" placeholder="Имя игрока" value={name} required
                onChange={event => setName(event.target.value)} disabled={busy} />
            <button type="submit" className="tennis-primary" disabled={busy || !name.trim()}>{editing ? 'Сохранить' : 'Добавить'}</button>
        </form>
        {editing && <button className="tennis-cancel" disabled={busy} onClick={() => { setEditing(null); setName(''); }}>Отменить редактирование</button>}
        {!players.length && <p>Список пока пуст. Добавьте игроков, чтобы собрать состав турнира.</p>}
        {players.map(player => <button key={player.id} type="button" className="tennis-player"
            disabled={busy} onClick={() => { setEditing(player.id); setName(player.name); }}>
            <span>{player.name}</span><i className="bi bi-pencil" aria-hidden="true" />
        </button>)}
    </section>;
}

function Setup({ players, onCreate, onCancel }) {
    const [selected, setSelected] = useState([]);
    const [busy, setBusy] = useState(false);
    const submit = async event => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
            const { data } = await api.post('api/tennis', { players: selected });
            onCreate(data.key);
        } catch (error) {
            toast.error(error.response?.data?.message || 'Не удалось создать турнир');
        } finally {
            setBusy(false);
        }
    };
    return <form className="tennis-panel tennis-setup" onSubmit={submit}>
        <h2>Выберите игроков <span className="tennis-count">{selected.length} из {players.length}</span></h2>
        {players.map(player => <label key={player.id}>
            <input type="checkbox" checked={selected.includes(player.id)}
                disabled={busy}
                onChange={event => setSelected(event.target.checked
                    ? [...selected, player.id] : selected.filter(id => id !== player.id))} />
            <span>{player.name}</span>
        </label>)}
        <button className="tennis-primary" disabled={busy || selected.length < 2}>{busy ? 'Создаём…' : 'Начать турнир'}</button>
        <button type="button" className="tennis-cancel" disabled={busy} onClick={onCancel}>Отмена</button>
    </form>;
}

function DeleteTournament({ item, onClose, onDeleted }) {
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    useTelegramDialogBack(onClose, busy);
    const [error, setError] = useState('');
    const submit = async event => {
        event.preventDefault();
        if (busy || !password) return;
        setBusy(true);
        try {
            await api.delete('api/tennis', { ...access(item.key), data: { password } });
            onDeleted();
        } catch (err) {
            setError(err.response?.data?.message || 'Не удалось удалить турнир');
            setBusy(false);
        }
    };
    return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
        <DialogContent className="tennis-dialog max-w-sm">
            <DialogTitle>Удалить турнир?</DialogTitle>
            <DialogDescription>
                {item.name || 'Турнир'} · {dateTime.format(new Date(item.createdAt))}. Результаты матчей будут удалены.
            </DialogDescription>
            <form onSubmit={submit}>
                <input className="tennis-password" type="password" inputMode="numeric" autoComplete="off"
                    aria-label="Пароль для удаления" placeholder="Пароль для удаления" required disabled={busy}
                    value={password} onChange={event => { setPassword(event.target.value); setError(''); }} />
                {error && <p role="alert">{error}</p>}
                <button className="tennis-primary tennis-delete" disabled={busy || !password}>
                    {busy ? 'Удаляем…' : 'Удалить'}
                </button>
                <button className="tennis-cancel" type="button" disabled={busy} onClick={onClose}>Отмена</button>
            </form>
        </DialogContent>
    </Dialog>;
}

function participantLabel(count) {
    if (count % 100 >= 11 && count % 100 <= 14) return 'участников';
    if (count % 10 === 1) return 'участник';
    return [2, 3, 4].includes(count % 10) ? 'участника' : 'участников';
}

function Tournaments({ data, openRoom, openPlayers, refresh }) {
    const [creating, setCreating] = useState(false);
    const [deleting, setDeleting] = useState(null);
    if (creating) return <Setup players={data.players} onCreate={openRoom} onCancel={() => setCreating(false)} />;
    return <section className="tennis-tournaments">
        {data.players.length < 2
            ? <button className="tennis-primary" onClick={openPlayers}>Добавить игроков (минимум 2)</button>
            : <button className="tennis-primary" onClick={() => setCreating(true)}><i className="bi bi-plus-lg" aria-hidden="true" /> Новый турнир</button>}
        {['Текущие', 'Архив'].map((title, index) => {
            const tournaments = data.tournaments.filter(item => (item.archived || item.played === item.total) === Boolean(index));
            return <div key={title} className="tennis-group">
                <h3>{title}</h3>
                {!tournaments.length && <p>Пока нет турниров</p>}
                {tournaments.map(item => <div key={item.key} className="tennis-card">
                    <button type="button" className="tennis-tournament" onClick={() => openRoom(item.key)}>
                        <strong>{item.name || 'Турнир'}</strong>
                        <time dateTime={item.createdAt}>
                            {new Date(item.createdAt).toLocaleDateString('ru-RU', { timeZone: 'Europe/Minsk' })}
                        </time>
                        <span>{item.players.length} {participantLabel(item.players.length)}</span>
                    </button>
                    <button type="button" className="tennis-trash" aria-label={`Удалить: ${item.name || 'Турнир'}`}
                        onClick={() => setDeleting(item)}>
                        <i className="bi bi-trash" aria-hidden="true" />
                    </button>
                </div>)}
            </div>;
        })}
        {deleting && <DeleteTournament item={deleting} onClose={() => setDeleting(null)}
            onDeleted={() => { setDeleting(null); refresh(); }} />}
    </section>;
}

function Logs({ logs }) {
    return <section className="tennis-panel">
        <h2>Логи</h2>
        {!logs.length && <p>Изменений пока нет</p>}
        {logs.map(entry => <div key={entry.id} className="tennis-log">
            <time dateTime={entry.createdAt}>{dateTime.format(new Date(entry.createdAt))}</time>
            <span>{entry.text}</span>
        </div>)}
    </section>;
}

function ScoreEditor({ editing, matches, players, onSave, onClose }) {
    const dialogRef = useRef(null);
    const headingRef = useRef(null);
    useEffect(() => {
        const viewport = window.visualViewport;
        const panel = dialogRef.current;
        if (!viewport || !panel) return;

        const updateViewport = () => {
            const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
            panel.style.setProperty('--tennis-keyboard-inset', `${inset}px`);
            panel.style.setProperty('--tennis-viewport-height', `${viewport.height}px`);
        };
        updateViewport();
        viewport.addEventListener('resize', updateViewport);
        viewport.addEventListener('scroll', updateViewport);
        return () => {
            viewport.removeEventListener('resize', updateViewport);
            viewport.removeEventListener('scroll', updateViewport);
        };
    }, []);

    const [values, setValues] = useState(() => {
        const games = gamesOf(editing.previous);
        return [0, 1].map(game => games[game]?.map(String) || ['', '']);
    });
    const [busy, setBusy] = useState(false);
    useTelegramDialogBack(onClose, busy);
    const tied = values.some(([a, b]) => a !== '' && b !== '' && Number(a) === Number(b));
    const complete = values.flat().every(value => value !== '');
    const submit = async event => {
        event.preventDefault();
        if (!complete || tied || busy) return;
        setBusy(true);
        try {
            await onSave(values.map(game => game.map(Number)));
        } finally {
            setBusy(false);
        }
    };
    return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
        <DialogContent ref={dialogRef} className="tennis-dialog max-w-sm"
            onOpenAutoFocus={event => {
                if (!window.matchMedia('(pointer: coarse)').matches) return;
                event.preventDefault();
                headingRef.current?.focus({ preventScroll: true });
            }}>
            <DialogTitle ref={headingRef} tabIndex={-1}>Результат матча</DialogTitle>
            <DialogDescription className="sr-only">Укажите счёт каждого гейма.</DialogDescription>
            <form onSubmit={submit}>
                <div className="tennis-score-fields">
                    <span />
                    {matches[editing.match].map(id => <strong key={id}>{players[id]}</strong>)}
                    {values.map((game, gameIndex) => <div className="tennis-game" key={gameIndex}>
                        <span>{gameIndex + 1}-й гейм</span>
                        {game.map((value, side) => <input key={side} required type="number" inputMode="numeric" placeholder="–"
                            min="0" max="99" step="1" disabled={busy}
                            aria-label={`Гейм ${gameIndex + 1}, ${players[matches[editing.match][side]]}`} value={value}
                            onChange={event => {
                                const next = event.target.value;
                                setValues(current => current.map((pair, i) => i === gameIndex
                                    ? pair.map((old, j) => j === side ? next : old) : pair));
                            }} />)}
                    </div>)}
                </div>
                {tied && <p role="alert">В каждом гейме должен быть победитель. Матч может закончиться вничью.</p>}
                <button className="tennis-primary" disabled={busy || tied || !complete}>{busy ? 'Сохраняем…' : 'Сохранить счёт'}</button>
            </form>
        </DialogContent>
    </Dialog>;
}

function PlayerMatches({ playerId, data, onClose }) {
    useTelegramDialogBack(onClose);
    const { players, matches, scores } = data;
    return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
        <DialogContent className="tennis-dialog tennis-player-matches max-w-sm" aria-describedby={undefined}>
            <DialogTitle>{players[playerId]}</DialogTitle>
            <ol>
                {matches.map(([left, right], index) => {
                    if (left !== playerId && right !== playerId) return null;
                    const side = left === playerId ? 0 : 1;
                    const opponent = side === 0 ? right : left;
                    return <li key={index}>
                        <span>№{index + 1}</span>
                        <strong>{players[opponent]}</strong>
                        {scores[index] ? <b className="tennis-result">
                            {gamesOf(scores[index]).map((game, i) => {
                                const own = game[side];
                                const other = game[1 - side];
                                const outcome = own > other ? 'won' : own < other ? 'lost' : '';
                                return <span key={i} className={outcome}>{own}:{other}</span>;
                            })}
                        </b> : <span>Не сыгран</span>}
                    </li>;
                })}
            </ol>
        </DialogContent>
    </Dialog>;
}

function Tournament({ roomKey }) {
    const [addingRound, setAddingRound] = useState(false);
    const [playerId, setPlayerId] = useState(null);
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [editing, setEditing] = useState(null);
    const revision = useRef(0);

    useEffect(() => {
        let timer;
        const controller = new AbortController();
        const update = async () => {
            const current = revision.current;
            try {
                const result = await api.get('api/tennis', { ...access(roomKey), signal: controller.signal });
                if (!controller.signal.aborted && current === revision.current) {
                    setData(result.data);
                    setError('');
                }
            } catch (err) {
                if (!controller.signal.aborted && err.response?.status === 404) {
                    setData(null);
                    setEditing(null);
                    controller.abort();
                    setError('Турнир не найден');
                } else if (!controller.signal.aborted) {
                    setError(err.response?.data?.message || 'Нет связи. Повторяем запрос…');
                }
            } finally {
                if (!controller.signal.aborted) timer = setTimeout(update, 5000);
            }
        };
        update();
        return () => { controller.abort(); clearTimeout(timer); };
    }, [roomKey]);

    const save = async score => {
        try {
            const result = await api.patch('api/tennis', { ...editing, score }, access(roomKey));
            revision.current++;
            setData(result.data);
            setError('');
            setEditing(null);
        } catch (err) {
            if (err.response?.status === 409) {
                revision.current++;
                setData(err.response.data);
                setEditing(null);
                toast.info('Счёт уже изменили. Проверьте новый результат.');
            } else toast.error(err.response?.data?.message || 'Не удалось сохранить счёт');
        }
    };

    const addRound = async () => {
        if (addingRound) return;
        setAddingRound(true);
        try {
            const result = await api.post('api/tennis/rounds', { rounds: data.rounds }, access(roomKey));
            revision.current++;
            setData(result.data);
            setError('');
            toast.success(`Добавлен круг №${result.data.rounds}`);
        } catch (err) {
            if (err.response?.status === 409) {
                revision.current++;
                setData(err.response.data);
                toast.info('Турнир уже изменился. Проверьте список матчей.');
            } else toast.error(err.response?.data?.message || 'Не удалось добавить круг');
        } finally {
            setAddingRound(false);
        }
    };

    if (!data) return <p role="status">{error || 'Загружаем турнир…'}</p>;
    const { players, scores, matches } = data;
    const completed = scores.filter(Boolean).length;
    const rows = standings(data);
    return <>
        {error && <p role="alert">{error}</p>}
        <div className="tennis-layout">
            <section className="tennis-panel tennis-table">
                <h2>{data.name || (completed === matches.length ? 'Итоги турнира' : 'Таблица')}</h2>
                <table>
                    <thead><tr><th aria-label="Место" /><th>Игрок</th><th>Игры</th><th title="Победы, ничьи, поражения">В–Н–П</th><th>+/−</th><th>Очки</th></tr></thead>
                    <tbody>{rows.map((row, index) => <tr key={row.id}>
                        <td className="tennis-place">{index + 1}</td>
                        <td>
                            <button type="button" className="tennis-player-name" onClick={() => setPlayerId(row.id)}
                                aria-label={`Матчи игрока ${row.name}`}>
                                {row.name}
                            </button>
                        </td>
                        <td>{row.played}</td>
                        <td>{row.wins}–{row.draws}–{row.played - row.wins - row.draws}</td>
                        <td>{row.difference > 0 ? '+' : ''}{row.difference}</td><td>{row.points}</td>
                    </tr>)}</tbody>
                </table>
            </section>
            <section className="tennis-fixtures">
                <div className="tennis-progress">
                    <h2>Матчи</h2>
                    <span className="tennis-count">Сыграно {completed} из {matches.length}</span>
                </div>
                <div className="tennis-progress-line" aria-hidden="true">
                    <span className="played" style={{ width: `${completed / matches.length * 100}%` }} />
                </div>
                <div className="tennis-panel">
                    {matches.map(([a, b], match) => {
                        const score = scores[match];
                        const points = score && matchResult(score).points;
                        return <Fragment key={match}>
                            {data.rounds > 1 && match % data.matchesPerRound === 0 &&
                                <h3 className="tennis-round">Круг {match / data.matchesPerRound + 1}</h3>}
                            <button type="button" className="tennis-match" disabled={addingRound}
                                onClick={() => setEditing({ match, previous: score })}>
                                <span className={points === 2 ? 'winner' : ''}>{players[a]}</span>
                                <b className={score ? 'tennis-result' : 'tennis-entry'}>{score ? gamesOf(score).map((game, index) =>
                                    <span key={index}>{game.join(':')}</span>) : 'Внести'}</b>
                                <span className={points === 0 ? 'winner' : ''}>{players[b]}</span>
                            </button>
                        </Fragment>;
                    })}
                </div>
                {completed === matches.length && <button type="button" className="tennis-primary"
                    disabled={addingRound} onClick={addRound}>
                    {addingRound ? 'Добавляем…' : 'Добавить ещё один круг'}
                </button>}
            </section>
        </div>
        {playerId !== null && <PlayerMatches playerId={playerId} data={data} onClose={() => setPlayerId(null)} />}
        {editing && <ScoreEditor editing={editing} matches={matches} players={players} onClose={() => setEditing(null)} onSave={save} />}
    </>;
}

export default function Tennis() {
    useTelegramApp();
    const { hash } = useLocation();
    const navigate = useNavigate();
    const roomKey = /^#[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(hash) ? hash.slice(1) : '';
    const [tab, setTab] = useState('current');
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [version, setVersion] = useState(0);
    const refresh = () => setVersion(value => value + 1);
    const openRoom = key => {
        setTab('current');
        navigate(`/tennis#${key}`);
    };
    const tabs = [['current', 'Текущий'], ['tournaments', 'Турниры'], ['players', 'Игроки'], ['logs', 'Логи']];
    useEffect(() => {
        if (tab === 'current' && roomKey) return;
        const controller = new AbortController();
        setError('');
        const isTournamentLogs = Boolean(roomKey && tab === 'logs');
        const request = isTournamentLogs
            ? api.get('api/tennis/logs', { ...access(roomKey), signal: controller.signal })
            : api.get('api/tennis/manage', { signal: controller.signal });
        request.then(result => {
            if (!controller.signal.aborted) {
                if (isTournamentLogs) setData(previous => ({ players: [], tournaments: [], ...previous, logs: result.data }));
                else setData(result.data);
            }
        }).catch(err => {
            if (!controller.signal.aborted) setError(err.response?.data?.message || 'Не удалось загрузить данные');
        });
        return () => controller.abort();
    }, [roomKey, tab, version]);

    return <main className="tennis">
        <div className="tennis-page">
            <header><span className="tennis-ball" aria-hidden="true" /><h1>Большой теннис</h1></header>
            <>
                <nav aria-label="Разделы турнира" className="tennis-tabs">
                    {tabs.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id}
                        onClick={() => {
                            setTab(id);
                            if (roomKey && id !== 'current' && id !== 'logs') navigate('/tennis');
                        }}>{label}</button>)}
                </nav>
                {tab === 'current' && roomKey ? <Tournament key={roomKey} roomKey={roomKey} /> :
                    error ? <p role="alert">{error} <button onClick={refresh}>Повторить</button></p> :
                    !data ? <p role="status">Загрузка…</p> :
                    tab === 'current' ? (() => {
                        const current = data.tournaments.find(item => !item.archived && item.played < item.total);
                        const lastFinished = data.tournaments.find(item => !item.archived && item.played === item.total);
                        return current ? <Tournament key={current.key} roomKey={current.key} /> : <section className="tennis-panel tennis-empty-current">
                            <span className="tennis-empty-icon"><i className="bi bi-trophy" aria-hidden="true" /></span>
                            <h2>Текущего турнира пока нет</h2>
                            {lastFinished && <button className="tennis-primary" onClick={() => openRoom(lastFinished.key)}>
                                Открыть последний турнир
                            </button>}
                            <p>Добавьте игроков и создайте турнир — он появится здесь.</p>
                            <button className="tennis-primary" onClick={() => setTab(data.players.length >= 2 ? 'tournaments' : 'players')}>
                                {data.players.length >= 2 ? 'Создать турнир' : 'Добавить игроков'}
                            </button>
                        </section>;
                    })() :
                    tab === 'players' ? <Players players={data.players} refresh={refresh} /> :
                    tab === 'tournaments' ? <Tournaments data={data} refresh={refresh} openRoom={openRoom} openPlayers={() => setTab('players')} /> :
                    <Logs logs={data.logs} />}
            </>
        </div>
    </main>;
}
