// Friends, who is playing what, invites, matches, records and achievements:
// for the games that know the store (docs/SOCIAL.md) and the website. The
// people are the store's accounts; a console speaks for one with the key it got
// when it was linked (LinkService).
//
// social.json in the store folder, and logs/matches.log: every match as it was
// sent in. Who is online is only in memory.

import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { writeJson } from './AccountService.js';
import { clean } from './TsfpService.js';
import { APPS, GAMES, VERSUS, earned, fits, kindOf, progress } from '../social/games.js';

export const MAX_FRIENDS = 50;
const MAX_ASKS = 30, MAX_MET = 20, MAX_SESSIONS = 5000, MAX_CALLS = 8, KEEP_MATCHES = 200, WON = 4, ANSWER = 4000;   // bytes, as much as a console makes room for
const ONLINE_MS = 90_000, SESSION_MS = 10 * 60_000, CALL_MS = 5 * 60_000, PAIR_MS = 15 * 60_000;
const HEX32 = /^[0-9a-f]{32}$/, HEX64 = /^[0-9a-f]{64}$/, MAP = /^[a-z0-9_-]{1,24}$/;

export class SocialError extends Error {
  constructor(word, message, status = 400) { super(message); this.word = word; this.status = status; }
}
const blake = (...parts) => parts.reduce((h, p) => h.update(p), createHash('blake2b512')).digest().subarray(0, 32);
export const helloSeal = (secret, line) => blake('xbhs hello\n', secret, '\n', line).toString('hex');
export const sessionKey = (secret, theirs, ours) => blake('xbhs social\n', secret, '\n', theirs, '\n', ours);
export const upSeal = (key, text) => blake('xbhs up\n', key, text).toString('hex');
export const downSeal = (key, text) => blake('xbhs down\n', key, text).toString('hex');
const same = (a, b) => HEX64.test(a ?? '') && timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
const pairOf = (a, b) => (a < b ? `${a} ${b}` : `${b} ${a}`);
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);

export class SocialService {
  constructor(contentRoot, accounts, now = () => Date.now()) {
    this.accounts = accounts;
    this.now = now;
    this.path = join(contentRoot, 'social.json');
    this.logPath = join(contentRoot, 'logs', 'matches.log');
    this.data = existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8')) : { friends: {}, asks: {}, blocked: {}, settings: {}, players: {}, met: {}, news: [] };
    this.data.seen ??= {};       // account -> when it last played
    this.watchers = new Map();   // account -> its open pages (watch)
    this.sessions = new Map();   // id -> a console that said hello
    this.calls = new Map();      // account -> invites waiting for it
    this.matches = new Map();    // match -> who sent in what, for a while
    this._timer = null;
    this._forgetGone();
  }

  // ── Keeping ────────────────────────────────────────────────────────────────
  save() {
    if (this._timer) return;
    this._timer = setTimeout(() => this.flush(), 2000);
    this._timer.unref();
  }
  flush() {
    clearTimeout(this._timer);
    this._timer = null;
    writeJson(this.path, this.data);
  }
  _forgetGone() {
    const there = id => !!this.accounts.user(id);
    for (const part of ['asks', 'settings', 'players', 'met', 'blocked', 'seen']) for (const id of Object.keys(this.data[part])) if (!there(id)) delete this.data[part][id];
    for (const p of Object.keys(this.data.friends)) if (!p.split(' ').every(there)) delete this.data.friends[p];
    this.data.news = this.data.news.filter(n => there(n.user));
  }
  /** an account was removed */
  forget(id) {
    for (const [k, s] of this.sessions) if (s.user === id) this.sessions.delete(k);
    this.discord?.stop(id);
    this.calls.delete(id);
    this._forgetGone();
    this.save();
  }

  // ── Pages that are open ────────────────────────────────────────────────────
  /** fn(what) when something of theirs changed: friends, messages or events. Gives back how to stop, or null: too many */
  watch(id, fn) {
    const all = this.watchers.get(id) ?? new Set();
    if (all.size >= 5) return null;
    this.watchers.set(id, all.add(fn));
    return () => { all.delete(fn); if (!all.size && this.watchers.get(id) === all) this.watchers.delete(id); };
  }
  changed(what, ...ids) {
    for (const id of new Set(ids)) for (const fn of this.watchers.get(id) ?? []) try { fn(what); } catch (e) { console.error('[social]', e.message); }
  }

  settings(id) { return { presence: true, boards: true, ...own(this.data.settings, id) }; }
  setSettings(id, { presence, boards }) {
    const s = this.settings(id);
    if (typeof presence === 'boolean') s.presence = presence;
    if (typeof boards === 'boolean') s.boards = boards;
    this.data.settings[id] = s;
    this.save();
    return s;
  }
  _person(name) {
    const u = this.accounts.byName(name);
    if (!u || u.disabled) throw new SocialError('name', 'Nobody here has that name', 404);
    return u;
  }
  _name(id) { return this.accounts.user(id)?.displayName ?? '?'; }
  /** {look: what they wear}, or nothing when that is nothing */
  _look(id) { const look = this.rewards?.look(id) ?? {}; return Object.keys(look).length ? { look } : {}; }

  // ── Friends ────────────────────────────────────────────────────────────────
  areFriends(a, b) { return Object.hasOwn(this.data.friends, pairOf(a, b)); }
  friendsOf(id) {
    return Object.keys(this.data.friends).flatMap(p => { const [a, b] = p.split(' '); return a === id ? [b] : b === id ? [a] : []; })
      .filter(x => { const u = this.accounts.user(x); return u && !u.disabled; });
  }
  asksTo(id) { return Object.keys(own(this.data.asks, id) ?? {}).filter(x => this.accounts.user(x) && !this.accounts.user(x).disabled); }
  asksFrom(id) { return Object.keys(this.data.asks).filter(to => own(this.data.asks[to], id) && this.accounts.user(to)); }
  _blocked(by, who) { return (own(this.data.blocked, by) ?? []).includes(who); }

  ask(from, name) {
    const to = this._person(name).id;
    if (to === from) throw new SocialError('name', 'That is you');
    if (this.areFriends(from, to)) return 'friends';
    if (own(this.data.asks, from) && own(this.data.asks[from], to)) return this.answer(from, name, true);   // they had asked already
    this._room(from);
    // (somebody who is blocked is not told)
    if (this._blocked(to, from)) return 'asked';
    this._unblock(from, to);
    const mine = this.data.asks[to] ??= {};
    if (!own(mine, from)) {
      if (Object.keys(mine).length >= MAX_ASKS) throw new SocialError('full', 'Too many have asked there already');
      mine[from] = this.now();
      this.save();
      this.changed('friends', from, to);
    }
    return 'asked';
  }
  _room(id) { if (this.friendsOf(id).length >= MAX_FRIENDS) throw new SocialError('full', `${MAX_FRIENDS} friends at most`); }
  answer(id, name, yes) {
    const who = this._person(name).id;
    if (!own(this.data.asks, id)?.[who]) throw new SocialError('name', 'That player has not asked', 404);
    if (yes) { this._room(id); this._room(who); this.data.friends[pairOf(id, who)] = this.now(); }
    delete this.data.asks[id][who];
    if (own(this.data.asks, who)) delete this.data.asks[who][id];
    this.save();
    this.changed('friends', id, who);
    return yes ? 'friends' : 'no';
  }
  drop(id, name) {
    const who = this._person(name).id;
    delete this.data.friends[pairOf(id, who)];
    if (own(this.data.asks, who)) delete this.data.asks[who][id];
    this.calls.set(id, (this.calls.get(id) ?? []).filter(c => c.from !== who));
    this.calls.set(who, (this.calls.get(who) ?? []).filter(c => c.from !== id));
    this.save();
    this.changed('friends', id, who);
    return 'gone';
  }
  block(id, name) {
    const who = this._person(name).id;
    if (who === id) throw new SocialError('name', 'That is you');
    this.drop(id, name);
    if (own(this.data.asks, id)) delete this.data.asks[id][who];
    const list = this.data.blocked[id] ??= [];
    if (!list.includes(who)) list.push(who);
    this.save();
    return 'blocked';
  }
  _unblock(id, who) { if (own(this.data.blocked, id)) this.data.blocked[id] = this.data.blocked[id].filter(x => x !== who); }
  unblock(id, name) { this._unblock(id, this._person(name).id); this.save(); return 'gone'; }

  // ── Who is there ───────────────────────────────────────────────────────────
  _live(id) {
    let best = null;
    for (const s of this.sessions.values()) if (s.user === id && s.live && this.now() - s.seen < ONLINE_MS && (!best || (s.app === best.app ? s.seen > best.seen : !s.app))) best = s;   // (a game before a launcher)
    return best;
  }
  /** for everybody: how many play each game now. Numbers only, no names, and without those who hide */
  online() {
    const games = Object.fromEntries(Object.keys(GAMES).map(g => [g, { id: g, name: GAMES[g].name, online: 0, playing: 0, open: 0 }]));
    for (const id of new Set([...this.sessions.values()].map(s => s.user))) {
      const s = this.settings(id).presence ? this._live(id) : null;
      if (!s || s.app) continue;
      games[s.game].online++;
      if (s.state === 'playing') games[s.game].playing++;
      if (s.open) games[s.game].open++;
    }
    const list = Object.values(games);
    return { online: list.reduce((n, g) => n + g.online, 0), games: list };
  }
  /** what a friend may see */
  presence(id) {
    const s = this.settings(id).presence ? this._live(id) : null;
    return s ? { online: true, ...(s.app && { app: true }), game: s.game, gameName: (s.app ? APPS : GAMES)[s.game].name, state: s.state, text: s.text, open: s.open, key: s.key } : { online: false };
  }
  friendList(id) {
    return this.friendsOf(id).map(f => ({ id: f, name: this._name(f), ...this.presence(f) }))
      .sort((a, b) => b.online - a.online || a.name.localeCompare(b.name));
  }

  // ── A console ──────────────────────────────────────────────────────────────
  _tidy() {
    const t = this.now();
    for (const [k, s] of this.sessions) if (t - s.seen > SESSION_MS) this.sessions.delete(k);
    for (const [k, m] of this.matches) if (t - m.at > PAIR_MS) this.matches.delete(k);
    for (const [k, c] of this.calls) { const left = c.filter(x => t - x.at < CALL_MS); left.length ? this.calls.set(k, left) : this.calls.delete(k); }
  }
  /** hello TAB key TAB 32 hex TAB public key TAB game TAB version, then its seal */
  hello(body) {
    this._tidy();
    const [line, last] = String(body).trim().split('\n');
    const [word, keyId, nonce, key, game, version] = (line ?? '').split('\t');
    const [seal, value] = (last ?? '').split('\t');
    if (word !== 'hello' || seal !== 'seal' || !HEX32.test(nonce ?? '') || !HEX64.test(key ?? '')) throw new SocialError('body', 'That could not be read');
    const app = !!own(APPS, game ?? '');
    if (!app && !own(GAMES, game ?? '')) throw new SocialError('game', 'The store does not know this game', 404);
    const it = this.accounts.consoleKey(keyId);
    if (!it || !same(value, helloSeal(it.key.secret, line))) throw new SocialError('account', 'This console is not linked to an account any more', 401);
    if (this.sessions.size >= MAX_SESSIONS) throw new SocialError('full', 'Too many at once: try again later', 503);
    const id = randomBytes(8).toString('hex'), ours = randomBytes(16).toString('hex');
    const s = {
      id, user: it.user.id, keyId, key, game, app, version: clean(version ?? '', 16), secret: sessionKey(it.key.secret, nonce, ours),
      n: 0, answer: null, live: false, state: 'menu', text: '', open: false, seen: this.now(), told: new Set(),
    };
    this.sessions.set(id, s);
    return this._seal(s, `session\t${id}\t${ours}\t${it.user.displayName}\n`);
  }
  _seal(s, text) { return `${text}seal\t${downSeal(s.secret, text)}\n`; }

  /** session TAB number, lines, and the seal over all of it. The same number again gets the same answer */
  turn(body) {
    this._tidy();
    const text = String(body), cut = text.lastIndexOf('seal\t');
    const lines = text.slice(0, Math.max(cut, 0)).split('\n').filter(Boolean).map(l => l.split('\t'));
    const [id, number] = lines.shift() ?? [], s = this.sessions.get(id), n = Number(number);
    if (cut < 1 || !s) throw new SocialError('session', 'Say hello first', 401);
    if (!same(text.slice(cut + 5).trim(), upSeal(s.secret, text.slice(0, cut)))) throw new SocialError('session', 'Say hello first', 401);
    const user = this.accounts.user(s.user);
    if (!user || user.disabled || !user.keys.some(k => k.id === s.keyId)) { this.sessions.delete(id); throw new SocialError('account', 'This console is not linked to an account any more', 401); }
    if (n === s.n && s.answer) return s.answer;
    if (!Number.isInteger(n) || n <= s.n) throw new SocialError('old', 'That was said before', 409);
    s.n = n;
    s.seen = this.now();
    if (!s.app) this.data.seen[s.user] = s.seen;     // (kept with whatever is saved next)
    const was = JSON.stringify([s.live, s.state, s.text, s.open]);
    if (!s.live) {
      // only now it is sure that somebody with the key is there, and not an old hello played again
      s.live = true;
      for (const [k, o] of this.sessions) if (o !== s && o.keyId === s.keyId) this.sessions.delete(k);
    }
    const out = [`ok\t${n}`];
    const matches = [];              // (more than one when the store could not be reached for a while)
    for (const [word, ...a] of lines) {
      try {
        if (s.app && ['call', 'match', 'row'].includes(word)) continue;
        if (word === 'at' && s.app) s.text = clean(a[1] ?? '', 48);
        else if (word === 'at') { s.state = ['menu', 'lobby', 'playing'].includes(a[0]) ? a[0] : 'menu'; s.text = clean(a[1] ?? '', 48); s.open = a[2] === '1'; }
        else if (word === 'ask') out.push(`done\task\t${clean(a[0], 20)}\t${this.ask(s.user, a[0])}`);
        else if (word === 'yes' || word === 'no') out.push(`done\t${word}\t${clean(a[0], 20)}\t${this.answer(s.user, a[0], word === 'yes')}`);
        else if (word === 'drop') out.push(`done\tdrop\t${clean(a[0], 20)}\t${this.drop(s.user, a[0])}`);
        else if (word === 'call') { this.call(s, a[0], a[1], a[2]); out.push(`done\tcall\t${clean(a[0], 20)}\tsent`); }
        else if (word === 'heard') this.calls.set(s.user, (this.calls.get(s.user) ?? []).filter(c => c.id !== a[0]));
        else if (word === 'match') matches.push({ id: a[0], mode: a[1], map: a[2], won: a[3] === '1', seconds: Number(a[4]), slot: Number(a[5]), rows: [] });
        else if (word === 'row' && matches.length) matches.at(-1).rows.push(a);
        else if (word === 'mail') s.mail = true;
        else if (word === 'discord') this._discord(s, a);
        else if (word === 'looks') s.looks ??= new Map();
        else if (word === 'say' && this.messages) { this.messages.text(s.user, a[0], a[1]); out.push(`done\tsay\t${clean(a[0], 20)}\tsent`); }
        else if (word === 'read' && this.messages) this.messages.read(s.user, a[0], Number(a[1]));
        else if (word === 'bye') s.seen = 0;
      } catch (e) {
        if (!(e instanceof SocialError)) throw e;
        out.push(`error\t${e.word}\t${clean(e.message, 80)}`);
      }
    }
    for (const match of matches.slice(0, 8)) {
      try { out.push(...this.count(s, match)); }
      catch (e) { if (!(e instanceof SocialError)) throw e; out.push(`error\t${e.word}\t${clean(e.message, 80)}`); }
    }
    if (s.won?.length) out.push(...s.won.splice(0, WON));
    this._tell(s, out);
    if (!s.seen || was !== JSON.stringify([s.live, s.state, s.text, s.open])) this.changed('friends', ...this.friendsOf(s.user));
    s.answer = this._seal(s, out.join('\n') + '\n');
    return s.answer;
  }
  _discord(s, [what, on]) {
    s.discord = true;
    if (!this.discord) return;
    if (what === 'start') this.discord.start(this.accounts.user(s.user));
    else if (what === 'stop') this.discord.stop(s.user);
    else if (what === 'show') this.discord.show(s.user, on === '1');
  }
  _tell(s, out) {
    if (s.discord && this.discord) out.push(['discord', ...this.discord.line(s.user).map(x => clean(x, 80))].join('\t'));
    for (const c of this.calls.get(s.user) ?? []) if (c.to === s.key) out.push(`call\t${c.id}\t${this._name(c.from)}\t${c.game}\t${c.key}\t${c.box}`);
    for (const a of this.asksTo(s.user)) out.push(`asks\t${this._name(a)}`);
    // (only for a game that says it can show them)
    if (s.mail && this.messages) {
      out.push(`unread\t${this.messages.unread(s.user)}`);
      for (const m of this.messages.news(s.user)) out.push(`note\t${m.id}\t${m.from}\t${m.voice ? 'voice' : 'text'}\t${m.voice ? Math.round(m.voice) : clean(m.text, 120)}`);
      for (const e of [...this.events.soon(s.user), ...(this.looking?.others(s.user, s.game) ?? [])].slice(0, 2)) out.push(`event\t${e.id}\t${e.title}\t${e.minutes}\t${e.game}`);
    }
    let size = Buffer.byteLength(out.join('\n'));
    const all = this.friendList(s.user);
    let listed = all.length;
    for (const [i, f] of all.entries()) {
      const line = (f.online ? `friend\t${f.name}\t${f.game === s.game ? 1 : 2}\t${f.gameName}\t${f.state}\t${f.text}\t${f.open ? 1 : 0}\t${f.key}` : `friend\t${f.name}\t0`);
      size += Buffer.byteLength(line) + 1;
      if (size > ANSWER - 100) { out.push(`more\t${all.length - i}`); listed = i; break; }
      out.push(line);
    }
    // (only for a game that says it can draw them, and only what this console was not told yet: what has no room now comes with the next answer)
    for (const id of s.looks?.keys() ?? []) if (id !== s.user && !all.some(f => f.id === id)) s.looks.delete(id);
    if (s.looks) for (const id of [s.user, ...all.slice(0, listed).map(f => f.id)]) {
      const look = this.rewards?.look(id) ?? {}, name = this._name(id), line = `look\t${name}\t${this.faces?.id(look) ?? ''}\t${(look.color ?? '').slice(1)}\t${clean(look.title ?? '', 31)}`;
      if (line === (s.looks.get(id) ?? `look\t${name}\t\t\t`)) continue;
      size += Buffer.byteLength(line) + 1;
      if (size > ANSWER - 100) break;
      out.push(line);
      s.looks.set(id, line);
    }
  }

  /** an invite: `box` is sealed for the friend's console (`to`, the public key it said hello with), and nobody else can open it */
  call(s, name, to, box) {
    const who = this._person(name).id, there = this._live(who);
    if (!this.areFriends(s.user, who)) throw new SocialError('name', 'You are not friends', 403);
    if (!there || there.app || !this.settings(who).presence) throw new SocialError('away', 'That friend is not there', 404);
    if (there.game !== s.game) throw new SocialError('away', 'That friend is in another game', 409);
    if (there.key !== to) throw new SocialError('again', 'Try again');            // it started again meanwhile
    if (!/^[0-9a-f]{2,256}$/.test(box ?? '')) throw new SocialError('body', 'That could not be read');
    const left = (this.calls.get(who) ?? []).filter(c => c.from !== s.user);
    if (left.length >= MAX_CALLS) throw new SocialError('full', 'Too many invites there');
    left.push({ id: randomBytes(4).toString('hex'), from: s.user, to, game: s.game, key: s.key, box, at: this.now() });
    this.calls.set(who, left);
  }

  // ── Matches ────────────────────────────────────────────────────────────────
  count(s, m) {
    const g = GAMES[s.game];
    if (!HEX32.test(m.id ?? '') || !own(g.modes, m.mode ?? '') || !MAP.test(m.map ?? '')) throw new SocialError('match', 'That match could not be read');
    if (g.strict && !own(g.maps, m.map)) throw new SocialError('match', `There is no map "${m.map}" in harbor.json`);
    if (!Number.isInteger(m.seconds) || m.seconds < 0 || m.seconds > 86400) throw new SocialError('match', 'That match took too long');
    const rows = {};
    for (const [slot, list] of m.rows) {
      if (!/^[0-7]$/.test(slot) || own(rows, slot)) throw new SocialError('match', 'That match could not be read');
      const row = rows[slot] = {};
      for (const one of String(list ?? '').split(',')) {
        const [k, v] = one.split('='), most = own(g.stats, k ?? '');
        if (g.strict && most === undefined) throw new SocialError('match', `There is no stat "${k}" in harbor.json`);
        if (most === undefined || !/^\d{1,9}$/.test(v ?? '') || Number(v) > most) throw new SocialError('match', g.strict ? `"${k}" is ${v}, and harbor.json says ${most} at most` : 'Those numbers cannot be');
        row[k] = Number(v);
      }
      if ((row.heads ?? 0) > (row.kills ?? 0) || (row.hits ?? 0) > (row.shots ?? 0)) throw new SocialError('match', 'Those numbers cannot be');
    }
    const row = own(rows, String(m.slot));
    if (!row || (Object.keys(rows).length < 2 && !g.solo?.includes(m.mode))) throw new SocialError('match', 'A match has two players or more');

    this.rewards?.open(s.user);                                                   // (before this match is in the numbers)
    const id = `${s.game} ${m.id}`, p = this._player(s.user, s.game);
    if (p.last.includes(m.id)) return [`counted\t${m.id}\t0`];                    // it came twice
    // everybody in a match works out the same numbers: two accounts that say the same make it sure
    const all = this.matches.get(id) ?? { at: this.now(), by: [] };
    if (all.by.some(b => b.slot === m.slot)) throw new SocialError('match', 'Another player has that place');
    const sum = createHash('sha256').update(JSON.stringify([m.mode, m.map, (g.versus ?? VERSUS).includes(m.mode) || m.won, Object.keys(rows).sort().map(k => [k, Object.entries(rows[k]).sort()])])).digest('hex');
    const me = { user: s.user, slot: m.slot, sum };
    all.by.push(me);
    this.matches.set(id, all);
    const others = all.by.filter(b => b.user !== s.user), sure = others.some(b => b.sum === sum);

    p.last = [...p.last, m.id].slice(-KEEP_MATCHES);
    p.matches++;
    p.seconds += m.seconds;
    p.at = this.now();
    // (one winner in deathmatch: `won` is this player's own)
    for (const [k, v] of Object.entries(row)) if (k !== 'score') p.totals[k] = (p.totals[k] ?? 0) + v;
    if (m.won) p.totals.wins = (p.totals.wins ?? 0) + 1;
    for (const k of m.won ? [m.mode, m.mode + '+'] : [m.mode]) p.counts[k] = (p.counts[k] ?? 0) + 1;
    if (m.won) ((p.won[m.mode] ??= {})[m.map] ??= this.now());

    const now = { mode: m.mode, map: m.map, won: m.won, seconds: m.seconds, players: Object.keys(rows).length, row }, got = [], records = [];
    for (const [key, [, , , rule]] of Object.entries(g.awards)) {
      if (!rule.each || own(p.awards, key) || !fits(rule, now)) continue;
      const marks = (p.marks ??= {})[key] ??= [];
      if (!marks.includes(m.map)) marks.push(m.map);
    }

    const out = [`counted\t${m.id}\t1`];
    let points = 0;
    for (const [key, b] of Object.entries(g.boards)) {
      if (!b.best || !b.modes.includes(m.mode) || (b.won && !m.won)) continue;
      const slot = `${key} ${m.map}`, was = p.best[slot];
      if (!row[b.best] || (was && was.value >= row[b.best])) continue;
      const first = this.board(s.game, key, m.map)[0];
      p.best[slot] = { value: row[b.best], at: this.now(), match: m.id, sure };
      out.push(`best\t${key}\t${m.map}\t${row[b.best]}\t${was?.value ?? 0}`);
      if (!first || p.best[slot].value > first.value) records.push({ board: key, map: m.map, value: p.best[slot].value });
      if ((!first || p.best[slot].value > first.value) && this.settings(s.user).boards) this._news({ user: s.user, game: s.game, kind: 'record', board: key, map: m.map, value: p.best[slot].value });
    }
    if (sure) {
      for (const b of others) {
        const theirs = own(this.data.players, b.user)?.[s.game];
        for (const x of Object.values(theirs?.best ?? {})) if (x.match === m.id && b.sum === sum) x.sure = true;
      }
    }
    for (const [key, [name, words, worth, rule]] of Object.entries(g.awards)) {
      if (own(p.awards, key) || !earned(rule, p, now, key)) continue;
      p.awards[key] = this.now();
      points += worth;
      got.push({ key, worth, line: `won\t${key}\t${name}\t${words}\t${worth}` });
    }
    // the best ones first. A console keeps 8 things to show, so it hears of the others with its next answers (turn),
    // and the news has room for other people too
    got.sort((a, b) => b.worth - a.worth);
    (s.won ??= []).push(...got.map(a => a.line));
    // (whoever wants to tell others: it must not be able to cost somebody their match)
    if (this._shown(s.user)) try { this.onMatch?.({ user: s.user, game: s.game, awards: got.map(a => a.key), records }); } catch (e) { console.error('[social]', e.message); }
    if (this.settings(s.user).boards) for (const a of got.slice(0, 3).reverse()) this._news({ user: s.user, game: s.game, kind: 'award', award: a.key });
    if (this.rewards) {
      me.worth = this.rewards.match(s.user, { game: s.game, won: m.won, seconds: m.seconds, points });
      const agree = others.filter(x => x.sum === sum);
      if (agree.length) this.rewards.sure(s.user, me.worth, agree.some(b => this.areFriends(s.user, b.user)));
      for (const b of agree) this.rewards.sure(b.user, b.worth, this.areFriends(s.user, b.user));
    }
    for (const b of others) { this._met(s.user, b.user, s.game); this._met(b.user, s.user, s.game); }
    for (const b of others) if (!this.areFriends(s.user, b.user) && !this._blocked(b.user, s.user)) out.push(`met\t${this._name(b.user)}`);
    this._log({ at: new Date(this.now()).toISOString(), game: s.game, version: s.version, user: s.user, console: s.keyId, ...m, rows, sure });
    this.save();
    return out;
  }
  _player(user, game) {
    const mine = this.data.players[user] ??= {};
    return mine[game] ??= { matches: 0, seconds: 0, at: 0, totals: {}, counts: {}, won: {}, best: {}, awards: {}, last: [] };
  }
  _met(a, b, game) { this.data.met[a] = [{ user: b, game, at: this.now() }, ...(own(this.data.met, a) ?? []).filter(x => x.user !== b)].slice(0, MAX_MET); }
  _news(n) { this.data.news = [{ at: this.now(), ...n }, ...this.data.news].slice(0, 100); }
  _log(o) {
    try { mkdirSync(join(this.logPath, '..'), { recursive: true }); appendFileSync(this.logPath, JSON.stringify(o) + '\n', { mode: 0o600 }); }
    catch (e) { console.error('[social]', e.message); }
  }

  // ── For the website ────────────────────────────────────────────────────────
  _shown(id) { const u = this.accounts.user(id); return !!u && !u.disabled && this.settings(id).boards; }
  board(game, key, map = '', limit = 25) {
    const b = own(own(GAMES, game ?? '')?.boards ?? {}, key ?? '');
    if (!b) throw new SocialError('board', 'No such board', 404);
    const rows = [];
    for (const [user, games] of Object.entries(this.data.players)) {
      const p = games[game];
      if (!p || !this._shown(user)) continue;
      const best = b.best ? own(p.best, `${key} ${map}`) : { value: p.totals[b.total] ?? 0, at: p.at, sure: null };
      if (best && best.value > 0) rows.push({ name: this._name(user), value: best.value, at: best.at, sure: best.sure });
    }
    return rows.sort((a, b2) => b2.value - a.value || a.at - b2.at).slice(0, limit);
  }
  _score(id) {
    return Object.entries(own(this.data.players, id) ?? {}).reduce((n, [g, p]) => n + Object.keys(p.awards).reduce((k, a) => k + (own(own(GAMES, g)?.awards ?? {}, a)?.[2] ?? 0), 0), 0);
  }
  /** everybody's points, over all games */
  scores(limit = 25) {
    return Object.keys(this.data.players).filter(id => this._shown(id)).map(id => ({
      name: this._name(id), ...this._look(id), score: this._score(id), awards: Object.values(this.data.players[id]).reduce((n, p) => n + Object.keys(p.awards).length, 0),
      at: Math.max(0, ...Object.values(this.data.players[id]).flatMap(p => Object.values(p.awards))),
    })).filter(r => r.score).sort((a, b) => b.score - a.score || a.at - b.at).slice(0, limit).map(({ at: _, ...r }) => r);
  }
  /** every achievement of every game: how many players have it, and how far `id` is */
  achievements(id = null) {
    return Object.entries(GAMES).map(([game, g]) => {
      const all = Object.entries(this.data.players).filter(([u, p]) => p[game]?.matches && this._shown(u)).map(([, p]) => p[game]);
      const p = own(own(this.data.players, id ?? '') ?? {}, game);
      const awards = Object.entries(g.awards).map(([key, [title, words, points, rule]]) => ({
        id: key, title, words, points, at: p?.awards[key] ?? null, have: all.length ? Math.round(all.filter(x => own(x.awards, key)).length / all.length * 100) : null,
        kind: kindOf(rule), ...(id && !p?.awards[key] ? { progress: progress(rule, p, key) } : {}),
      }));
      return { game, name: g.name, players: all.length, matches: p?.matches ?? 0, points: awards.reduce((n, a) => n + a.points, 0), mine: awards.reduce((n, a) => n + (a.at ? a.points : 0), 0), awards };
    });
  }
  /** the maps somebody has a result on */
  maps(game, key) {
    const out = new Set();
    for (const [user, games] of Object.entries(this.data.players)) if (this._shown(user)) for (const k of Object.keys(games[game]?.best ?? {})) if (k.startsWith(key + ' ')) out.add(k.slice(key.length + 1));
    return [...out].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  }
  profile(name, viewer) {
    const u = this._person(name);
    if (!this._shown(u.id) && viewer !== u.id) throw new SocialError('name', 'Nobody here has that name', 404);
    const games = Object.entries(own(this.data.players, u.id) ?? {}).filter(([g]) => own(GAMES, g)).map(([g, p]) => ({
      game: g, name: GAMES[g].name, matches: p.matches, seconds: p.seconds, at: p.at, totals: p.totals,
      awards: Object.entries(GAMES[g].awards).map(([id, [title, words, points]]) => ({ id, title, words, points, at: p.awards[id] ?? null })),
    }));
    return {
      name: u.displayName, ...this._look(u.id), since: u.createdAt, games, me: viewer === u.id, of: Object.values(GAMES).reduce((n, g) => n + Object.values(g.awards).reduce((k, a) => k + a[2], 0), 0), points: games.reduce((n, g) => n + g.awards.reduce((k, a) => k + (a.at ? a.points : 0), 0), 0),
      friend: viewer ? this.areFriends(viewer, u.id) : false, ...(viewer && (viewer === u.id || this.areFriends(viewer, u.id)) ? { presence: this._web(this.presence(u.id)) } : {}),
    };
  }
  _web({ key, ...p }) { return p; }
  news(limit = 20) {
    return this.data.news.filter(n => this._shown(n.user) && own(GAMES, n.game)).slice(0, limit).map(n => ({
      at: n.at, name: this._name(n.user), game: n.game, gameName: GAMES[n.game].name, kind: n.kind, map: n.map, value: n.value,
      title: n.kind === 'award' ? own(GAMES[n.game].awards, n.award)?.[0] : own(GAMES[n.game].boards, n.board)?.name, award: n.award,
      points: n.kind === 'award' ? own(GAMES[n.game].awards, n.award)?.[2] : undefined,
    })).filter(n => n.title);
  }
  mine(id) {
    return {
      name: this._name(id), ...this._look(id), settings: this.settings(id), score: this._score(id),
      friends: this.friendList(id).map(({ id: f, ...p }) => ({ ...this._web(p), ...this._look(f), score: this._shown(f) ? this._score(f) : null, seen: this.settings(f).presence ? own(this.data.seen, f) ?? null : null })),
      asks: this.asksTo(id).map(x => this._name(x)), asked: this.asksFrom(id).map(x => this._name(x)),
      blocked: (own(this.data.blocked, id) ?? []).filter(x => this.accounts.user(x)).map(x => this._name(x)),
      met: (own(this.data.met, id) ?? []).filter(m => this.accounts.user(m.user) && !this.areFriends(id, m.user) && !this._blocked(id, m.user) && !this._blocked(m.user, id))
        .map(m => ({ name: this._name(m.user), game: GAMES[m.game]?.name, at: m.at })),
    };
  }
}
