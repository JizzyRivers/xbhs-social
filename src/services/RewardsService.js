// Dukes, XP, the season pass, weekly quests and what players wear (src/social/rewards.js).
// SocialService says when a match counted. rewards.json in the store folder.

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { writeJson } from './AccountService.js';
import { SocialError } from './SocialService.js';
import { GAMES } from '../social/games.js';
import { ITEMS, KINDS, LEVELS, LEVEL_MONEY, LEVEL_XP, MONEY, QUESTS, RULES, SEASONS } from '../social/rewards.js';

const DAY = 86_400_000, MONDAY = Date.UTC(2024, 0, 1);
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);

export class RewardsService {
  constructor(contentRoot, social, { seasons = SEASONS } = {}) {
    this.social = social;
    this.now = social.now;
    this.path = join(contentRoot, 'rewards.json');
    this.data = existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8')) : { players: {} };
    this._timer = null;
    this.seasons = this._dates(seasons);
    for (const id of Object.keys(this.data.players)) if (!social.accounts.user(id)) delete this.data.players[id];
  }
  /** a season with `days` and no dates starts now, once. Written at once, so a restart never moves it */
  _dates(seasons) {
    const began = this.data.began ??= {}, pauses = this.data.pauses ??= {}, all = {};
    let fresh = false;
    for (const [k, { days, waits, ...s }] of Object.entries(seasons)) {
      if (days && own(began, k) === undefined) { began[k] = this.now(); fresh = true; }
      if (waits && !own(pauses, k)) { pauses[k] = { since: this.now(), before: 0 }; fresh = true; }
      all[k] = days ? { ...s, starts: began[k], ends: began[k] + days * DAY } : s;
    }
    if (fresh) writeJson(this.path, this.data);
    return all;
  }
  save() {
    if (this._timer) return;
    this._timer = setTimeout(() => this.flush(), 2000);
    this._timer.unref();
  }
  flush() {
    if (!this._timer) return;
    clearTimeout(this._timer);
    this._timer = null;
    writeJson(this.path, this.data);
  }
  forget(id) { delete this.data.players[id]; this.save(); }

  /** their page in the book. New ones get Dukes for what they played before there were any */
  open(id) {
    const old = own(this.data.players, id);
    if (old) return old;
    let dukes = 0, xp = 0;
    const games = [];
    for (const [g, p] of Object.entries(own(this.social.data.players, id) ?? {})) {
      if (!own(GAMES, g) || !p.matches) continue;
      games.push(g);
      dukes += p.matches * RULES.match + Object.keys(p.awards).reduce((n, a) => n + (own(GAMES[g].awards, a)?.[2] ?? 0), 0);
      xp += Math.floor(p.seconds / 60) * RULES.xpMinute;
    }
    dukes = Math.min(dukes, RULES.before);
    const a = this.data.players[id] = { dukes, earned: dukes, xp, items: {}, wear: {}, passes: {}, track: null, games, until: 0, day: [0, 0], week: null };
    this.save();
    return a;
  }

  // ── Seasons ────────────────────────────────────────────────────────────────
  season() { return Object.keys(this.seasons).filter(k => this.seasons[k].starts <= this.now()).sort((a, b) => this.seasons[b].starts - this.seasons[a].starts)[0] ?? null; }
  paused(season) { return !!own(this.data.pauses, season)?.since; }
  /** when it ends: the time it was paused does not count, so while it is paused this moves along */
  ends(season) {
    const p = own(this.data.pauses, season);
    return this.seasons[season].ends + (p ? p.before + (p.since ? this.now() - p.since : 0) : 0);
  }
  /** the owner's switch. Written at once, so a crash never turns it back */
  pause(season, on) {
    if (typeof season !== 'string' || !own(this.seasons, season)) throw new SocialError('season', 'No such season', 404);
    if (on === this.paused(season)) return;
    if (on && this.now() >= this.ends(season)) throw new SocialError('season', 'That one has ended already');
    const p = this.data.pauses[season] ??= { since: null, before: 0 };
    if (on) p.since = this.now();
    else { p.before += this.now() - p.since; p.since = null; }
    writeJson(this.path, this.data);
    for (const id of Object.keys(this.data.players)) this.social.changed('rewards', id);
  }
  /** for the admin panel */
  switches() {
    return Object.entries(this.seasons).map(([id, s]) => ({ id, name: s.name, starts: s.starts, ends: this.ends(id), paused: this.paused(id), left: Math.max(0, this.ends(id) - this.now()) }));
  }
  _pass(a, season) { return own(a.passes, season) ?? (a.passes[season] = { xp: 0, level: 0, done: null }); }
  _full(a, season) { return (own(a.passes, season)?.level ?? 0) >= LEVELS; }
  /** the season their XP goes into: the one they chose, else the newest, else any that is not finished. Never a paused one */
  track(a) {
    const begun = Object.keys(this.seasons).filter(k => this.seasons[k].starts <= this.now()).sort((x, y) => this.seasons[y].starts - this.seasons[x].starts);
    return [a.track, ...begun].find(k => k && begun.includes(k) && !this.paused(k) && !this._full(a, k)) ?? null;
  }
  choose(id, season) {
    const a = this.open(id);
    if (season !== null && (typeof season !== 'string' || !own(this.seasons, season) || this.seasons[season].starts > this.now())) throw new SocialError('season', 'No such season', 404);
    if (season && this.paused(season)) throw new SocialError('season', 'That one is paused right now');
    if (season && this._full(a, season)) throw new SocialError('season', 'You finished that one already');
    a.track = season;
    this.save();
  }
  _pay(a, dukes) { a.dukes += dukes; a.earned += dukes; }
  _xp(a, xp) {
    a.xp += xp;
    while (xp > 0) {
      const season = this.track(a);
      if (!season) {
        a.spare = (a.spare ?? 0) + xp;
        this._pay(a, Math.floor(a.spare / LEVEL_XP) * RULES.spare);
        a.spare %= LEVEL_XP;
        return;
      }
      const p = this._pass(a, season), take = Math.min(xp, LEVELS * LEVEL_XP - p.xp);
      p.xp += take;
      xp -= take;
      while (p.level < Math.min(LEVELS, Math.floor(p.xp / LEVEL_XP))) {
        p.level++;
        this._pay(a, LEVEL_MONEY);
        for (const [key, it] of Object.entries(ITEMS)) if (it.pass?.[0] === season && it.pass[1] === p.level) a.items[key] ??= this.now();
        if (p.level < LEVELS) continue;
        p.done = this.now();
        if (p.done < this.ends(season)) for (const [key, it] of Object.entries(ITEMS)) if (it.timed === season) a.items[key] ??= p.done;
      }
    }
  }

  // ── Matches ────────────────────────────────────────────────────────────────
  /** one console sent a match in. What it is worth, for sure() later; half of the XP comes at once */
  match(id, { game, won, seconds, points }) {
    const a = this.open(id), t = this.now(), today = Math.floor(t / DAY);
    // nobody plays for longer than the time that went by since the last match
    const minutes = Math.min(RULES.longest, seconds / 60, Math.max(0, t - (a.until || t - RULES.longest * 60_000)) / 60_000);
    a.until = t;
    if (a.day[0] !== today) a.day = [today, 0];
    const full = Math.min(minutes, Math.max(0, RULES.fullMinutes - a.day[1]));
    a.day[1] += minutes;
    const xp = Math.round((full + (minutes - full) * RULES.after) * RULES.xpMinute), half = Math.floor(xp / 2);
    this._xp(a, half);
    this._pay(a, points);
    this._collect(id, a);
    this.save();
    return { game, won, minutes, xp, rest: xp - half };
  }
  /** another account sent the same result */
  sure(id, m, friend) {
    const a = this.open(id);
    if (!m || m.sure) return;
    m.sure = true;
    let more = m.rest + (friend ? Math.round(m.xp * RULES.friend) : 0);
    if (!a.games.includes(m.game)) { a.games.push(m.game); more += RULES.newGame; }
    this._pay(a, RULES.match + (m.won ? RULES.win : 0));
    const w = this._week(a);
    w.matches++;
    w.minutes += m.minutes;
    if (m.won) w.wins++;
    if (friend) w.friend++;
    if (!w.games.includes(m.game)) w.games.push(m.game);
    for (const q of this.quests()) {
      if (w.done.includes(q.id) || this._far(w, q) < q.n) continue;
      w.done.push(q.id);
      more += RULES.quest.xp;
      this._pay(a, RULES.quest.dukes);
    }
    this._xp(a, more);
    this.save();
    this.social.changed('rewards', id);
  }
  /** things that come by themselves */
  _collect(id, a) {
    const games = own(this.social.data.players, id) ?? {};
    for (const [key, it] of Object.entries(ITEMS)) if (it.all && !a.items[key] && own(games, it.all) && Object.keys(GAMES[it.all].awards).every(x => own(games[it.all].awards, x))) a.items[key] = this.now();
  }

  // ── The week ───────────────────────────────────────────────────────────────
  week() { return Math.floor((this.now() - MONDAY) / (7 * DAY)); }
  quests() { const w = this.week(); return [0, 1, 2].map(i => QUESTS[(w * 3 + i) % QUESTS.length]); }
  _week(a) {
    const n = this.week();
    return a.week?.n === n ? a.week : (a.week = { n, matches: 0, wins: 0, friend: 0, minutes: 0, games: [], done: [] });
  }
  _far(w, q) { return Math.min(q.n, Math.floor(q.what === 'games' ? w.games.length : w[q.what])); }

  // ── The locker ─────────────────────────────────────────────────────────────
  has(a, key) { const it = own(ITEMS, key ?? ''); return !!it && (it.price === 0 || !!own(a.items, key)); }
  buy(id, key) {
    const a = this.open(id), it = own(ITEMS, String(key));
    if (!it) throw new SocialError('item', 'There is no such thing', 404);
    if (this.has(a, key)) throw new SocialError('item', 'You have that already');
    if (!it.price) throw new SocialError('item', 'That one cannot be bought');
    if (a.dukes < it.price) throw new SocialError('dukes', `You need ${it.price - a.dukes} more ${MONEY}`);
    a.dukes -= it.price;
    a.items[key] = this.now();
    this.save();
  }
  wear(id, kind, key) {
    const a = this.open(id);
    if (!own(KINDS, String(kind))) throw new SocialError('item', 'There is no such thing', 404);
    if (key === null) delete a.wear[kind];
    else {
      if (own(ITEMS, String(key))?.kind !== kind || !this.has(a, key)) throw new SocialError('item', 'You do not have that');
      a.wear[kind] = key;
    }
    this.save();
  }
  /** what others see: {avatar, frame, background, color, title}, only what is worn */
  look(id) {
    const a = own(this.data.players, id), out = {};
    for (const [kind, key] of Object.entries(a?.wear ?? {})) {
      const it = own(ITEMS, key);
      if (it) out[kind] = kind === 'color' ? it.value : kind === 'title' ? it.name : key;
    }
    return out;
  }
  _state(a, it, key) {
    if (this.has(a, key)) return 'have';
    if (it.price) return 'buy';
    return it.timed && own(this.seasons, it.timed) && this.now() >= this.ends(it.timed) ? 'gone' : 'earn';
  }
  _how(it) {
    if (it.pass) return `${this.seasons[it.pass[0]]?.name}, level ${it.pass[1]}`;
    if (it.timed) return `Finish ${this.seasons[it.timed]?.name} before it ends`;
    if (it.all) return `Every achievement in ${GAMES[it.all].name}`;
    return null;
  }
  mine(id) {
    const a = this.open(id), week = this._week(a), track = this.track(a);
    this._collect(id, a);
    return {
      money: MONEY, dukes: a.dukes, xp: a.xp, track, levels: LEVELS, levelXp: LEVEL_XP, look: this.look(id),
      seasons: Object.entries(this.seasons).filter(([, s]) => s.starts <= this.now()).sort((x, y) => y[1].starts - x[1].starts).map(([key, s]) => {
        const p = own(a.passes, key) ?? { xp: 0, level: 0, done: null };
        const ends = this.ends(key);
        return { id: key, name: s.name, words: s.words, ends, over: this.now() >= ends, paused: this.paused(key), ...p, inTime: !!p.done && p.done < ends,
          gifts: Object.entries(ITEMS).filter(([, it]) => it.pass?.[0] === key || it.timed === key).map(([item, it]) => ({ item, level: it.pass?.[1] ?? null })) };
      }),
      quests: this.quests().map(q => ({ id: q.id, words: q.words, n: q.n, far: this._far(week, q), done: week.done.includes(q.id) })),
      weekEnds: MONDAY + (this.week() + 1) * 7 * DAY,
      items: Object.entries(ITEMS).map(([key, it]) => ({ id: key, kind: it.kind, name: it.name, value: it.value, price: it.price ?? null, how: this._how(it), state: this._state(a, it, key), worn: a.wear[it.kind] === key })),
    };
  }
}
