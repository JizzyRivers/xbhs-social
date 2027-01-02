// Game nights: when, which game, and who comes (docs/SOCIAL.md). events.json in
// the store folder. For friends, or for everybody.

import { randomBytes } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { writeJson } from './AccountService.js';
import { SocialError } from './SocialService.js';
import { clean } from './TsfpService.js';
import { GAMES } from '../social/games.js';

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE;
const AHEAD = 90 * DAY, KEEP_PAST = 7 * DAY, OPEN_EACH = 5, MAX_ALL = 1000, MAX_GOING = 200;
export const SOON = 60 * MINUTE;
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);

export class EventService {
  constructor(contentRoot, social, now = () => Date.now()) {
    Object.assign(this, { social, now, path: join(contentRoot, 'events.json') });
    this.data = existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8')) : { events: [] };
    const there = id => !!social.accounts.user(id);
    this.data.events = this.data.events.filter(e => there(e.by));
    for (const e of this.data.events) for (const id of Object.keys(e.going)) if (!there(id)) delete e.going[id];
  }
  save() { writeJson(this.path, this.data); }
  _tidy() { this.data.events = this.data.events.filter(e => e.at + e.minutes * MINUTE > this.now() - KEEP_PAST); }
  _over(e) { return e.at + e.minutes * MINUTE <= this.now(); }
  forget(id) {
    this.data.events = this.data.events.filter(e => e.by !== id);
    for (const e of this.data.events) { delete e.going[id]; if (e.discord) e.discord = e.discord.filter(x => x !== id); }
    this.save();
  }

  _sees(e, id) {
    const by = this.social.accounts.user(e.by);
    if (!by || by.disabled) return false;
    if (id === e.by) return true;
    if (id && (this.social._blocked(e.by, id) || this.social._blocked(id, e.by))) return false;
    return e.who === 'all' || (!!id && this.social.areFriends(id, e.by));
  }
  _find(id, number) {
    const e = this.data.events.find(x => x.id === number);
    if (!e || !this._sees(e, id)) throw new SocialError('event', 'That event is gone', 404);
    return e;
  }
  /** who is told that something changed: those who said they come, and whose it is */
  _told(e) { return [e.by, ...Object.keys(e.going)]; }

  create(id, { title, text, game, gameName, at, minutes, who }) {
    this._tidy();
    const e = {
      id: randomBytes(8).toString('hex'), by: id, title: clean(title, 60), text: clean(text, 300), game: null, gameName: '',
      at: Number(at), minutes: Number(minutes), who: who === 'all' ? 'all' : 'friends', going: { [id]: this.now() }, made: this.now(),
    };
    if (e.title.length < 3) throw new SocialError('event', 'Give it a name');
    if (typeof game === 'string' && own(GAMES, game)) e.game = game;
    else if (!(e.gameName = clean(gameName, 40))) throw new SocialError('event', 'Which game?');
    if (!Number.isSafeInteger(e.at) || e.at < this.now() - 5 * MINUTE) throw new SocialError('event', 'That time has passed');
    if (e.at > this.now() + AHEAD) throw new SocialError('event', '90 days ahead at most');
    if (!Number.isInteger(e.minutes) || e.minutes < 15 || e.minutes > 720) throw new SocialError('event', 'From 15 minutes to 12 hours');
    if (this.data.events.filter(x => x.by === id && !this._over(x)).length >= OPEN_EACH) throw new SocialError('full', `${OPEN_EACH} events at a time: call one off first`);
    if (this.data.events.length >= MAX_ALL) throw new SocialError('full', 'Too many events right now', 503);
    this.data.events.push(e);
    this.save();
    this.social.changed('events', id, ...this.social.friendsOf(id));
    if (e.who === 'all') try { this.onOpen?.(e); } catch (x) { console.error('[social]', x.message); }
    return this._view(e, id);
  }
  answer(id, number, going) {
    const e = this._find(id, number);
    if (this._over(e)) throw new SocialError('event', 'That event is over', 409);
    if (going && !own(e.going, id) && Object.keys(e.going).length >= MAX_GOING) throw new SocialError('full', 'It is full', 409);
    if (going) e.going[id] ??= this.now(); else delete e.going[id];
    this.save();
    this.social.changed('events', id, ...this._told(e));
    return this._view(e, id);
  }
  /** who pressed "Interested" on Discord: what changed there since the last time changes here */
  interested(number, users) {
    const e = this.data.events.find(x => x.id === number);
    if (!e || e.who !== 'all' || this._over(e)) return;
    const was = e.discord ?? [], now = [...new Set(users)].slice(0, MAX_GOING);
    const more = now.filter(id => !was.includes(id)), less = was.filter(id => !now.includes(id));
    if (!more.length && !less.length) return;
    e.discord = now;
    this.save();
    // (the host of a night stays on it)
    for (const [list, going] of [[more, true], [less, false]]) for (const id of list) if (id !== e.by) {
      try { this.answer(id, number, going); } catch (x) { if (!(x instanceof SocialError)) throw x; }
    }
  }
  cancel(id, number, staff = false) {
    const e = staff ? this.data.events.find(x => x.id === number) : this._find(id, number);
    if (!e) throw new SocialError('event', 'That event is gone', 404);
    if (e.by !== id && !staff) throw new SocialError('event', 'That is not yours', 403);
    this.data.events = this.data.events.filter(x => x !== e);
    this.save();
    this.social.changed('events', ...this._told(e));
    return e.title;
  }
  _view(e, id) {
    const people = Object.keys(e.going).filter(x => { const u = this.social.accounts.user(x); return u && !u.disabled; });
    return {
      id: e.id, title: e.title, text: e.text, game: e.game, gameName: e.game ? GAMES[e.game]?.name : e.gameName, at: e.at, minutes: e.minutes, who: e.who,
      by: this.social._name(e.by), mine: e.by === id, going: !!id && !!own(e.going, id), count: people.length, over: this._over(e),
      // (names only for who is signed in, and nobody who is blocked)
      people: id ? people.filter(x => !this.social._blocked(x, id)).slice(0, 30).map(x => this.social._name(x)) : [],
    };
  }
  list(id = null) {
    this._tidy();
    return this.data.events.filter(e => this._sees(e, id)).sort((a, b) => a.at - b.at).map(e => this._view(e, id));
  }
  /** for a console: what this player goes to and that starts within the hour, or is on now */
  soon(id) {
    return this.data.events.filter(e => own(e.going, id) && this._sees(e, id) && !this._over(e) && e.at - this.now() <= SOON).sort((a, b) => a.at - b.at)
      .map(e => ({ id: e.id, title: e.title, minutes: Math.max(0, Math.ceil((e.at - this.now()) / MINUTE)), game: e.game ? GAMES[e.game]?.name : e.gameName }));
  }
}
