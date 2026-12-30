// Messages between friends, typed or spoken (docs/SOCIAL.md).
//
// messages.json in the store folder, and voice/: a spoken one is a WAV of one
// kind only, written here from the samples that came in, so every browser can
// play it and nothing else can hide in the file.

import { randomBytes } from 'crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { writeJson } from './AccountService.js';
import { SocialError } from './SocialService.js';

export const MAX_TEXT = 500, MAX_SECONDS = 60, RATE = 16000;
export const MAX_VOICE = 44 + MAX_SECONDS * RATE * 2 + 4096;    // bytes, with room for what a recorder adds
const A_MINUTE = 30;       // messages from one player, from the website and their consoles together
const KEEP = 300, VOICE_FOR = 30 * 24 * 60 * 60_000, VOICES_EACH = 50, VOICE_ALL = 2 * 1024 ** 3, MAX_REPORTS = 500;
const pairOf = (a, b) => (a < b ? `${a} ${b}` : `${b} ${a}`);
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);
// (as clean() in TsfpService, but the joiner stays: many emoji are made with it)
const words = s => [...String(s ?? '').replace(/(?!\u200d)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]+/gu, ' ').replace(/ {2,}/g, ' ').trim()].slice(0, MAX_TEXT).join('').trim();

/** the samples in a WAV of 16 bits, one channel, 16 kHz; anything else is refused */
export function samples(wav) {
  const no = () => new SocialError('voice', 'That recording could not be read');
  if (!Buffer.isBuffer(wav) || wav.length < 44 || wav.toString('latin1', 0, 4) !== 'RIFF' || wav.toString('latin1', 8, 12) !== 'WAVE') throw no();
  let right = false;
  for (let at = 12; at + 8 <= wav.length;) {
    const what = wav.toString('latin1', at, at + 4), size = wav.readUInt32LE(at + 4), from = at + 8;
    if (from + size > wav.length) throw no();
    if (what === 'fmt ') right = size >= 16 && wav.readUInt16LE(from) === 1 && wav.readUInt16LE(from + 2) === 1 && wav.readUInt32LE(from + 4) === RATE && wav.readUInt16LE(from + 14) === 16;
    if (what === 'data') {
      if (!right || size % 2) throw no();
      if (size < RATE) throw new SocialError('voice', 'That was too short');
      if (size > MAX_SECONDS * RATE * 2) throw new SocialError('voice', `${MAX_SECONDS} seconds at most`);
      return wav.subarray(from, from + size);
    }
    at = from + size + (size % 2);
  }
  throw no();
}
export function toWav(data) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8, 'latin1');
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36, 'latin1'); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

export class MessageService {
  constructor(contentRoot, social, now = () => Date.now()) {
    Object.assign(this, { social, now, path: join(contentRoot, 'messages.json'), dir: join(contentRoot, 'voice') });
    this.data = existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8')) : { next: 1, pairs: {}, reports: [] };
    this._timer = null;
    this.lately = new Map();     // account -> when it wrote, the last minute
    for (const p of Object.keys(this.data.pairs)) for (const id of p.split(' ')) if (!social.accounts.user(id)) this._dropPair(p);
    this.tidy();
    setInterval(() => this.tidy(), 60 * 60_000).unref();
  }
  save() {
    if (this._timer) return;
    this._timer = setTimeout(() => this.flush(), 1000);
    this._timer.unref();
  }
  flush() { clearTimeout(this._timer); this._timer = null; writeJson(this.path, this.data); }

  /** old recordings go, and files nothing points to (the store stopped in between) */
  tidy() {
    this.lately?.clear();
    const t = this.now(), wanted = new Set(this.data.reports.map(r => r.file).filter(Boolean));
    let gone = false;
    for (const p of Object.values(this.data.pairs)) {
      const left = p.list.filter(m => !m.file || t - m.at < VOICE_FOR);
      if (left.length !== p.list.length) { p.list = left; gone = true; }
      for (const m of p.list) if (m.file) wanted.add(m.file);
    }
    if (existsSync(this.dir)) for (const f of readdirSync(this.dir)) if (/^[0-9a-f]{32}\.wav$/.test(f) && !wanted.has(f)) rmSync(join(this.dir, f), { force: true });
    if (gone) this.save();
  }
  _rm(m) { if (m.file && !this.data.reports.some(r => r.file === m.file)) rmSync(join(this.dir, m.file), { force: true }); }
  _dropPair(key) { const p = own(this.data.pairs, key); if (!p) return; delete this.data.pairs[key]; p.list.forEach(m => this._rm(m)); this.save(); }
  /** an account was removed */
  forget(id) {
    const theirs = this.data.reports.filter(r => r.from === id || r.by === id);
    this.data.reports = this.data.reports.filter(r => !theirs.includes(r));
    theirs.forEach(r => this._rm(r));
    for (const p of Object.keys(this.data.pairs)) if (p.split(' ').includes(id)) this._dropPair(p);
    this.save();
  }

  // ── Sending ────────────────────────────────────────────────────────────────
  _to(from, name) {
    const to = this.social._person(name).id;
    if (!this.social.areFriends(from, to)) throw new SocialError('name', 'You can only write to friends', 403);
    return to;
  }
  _slow(from) {
    const t = this.now(), mine = (this.lately.get(from) ?? []).filter(x => t - x < 60_000);
    if (mine.length >= A_MINUTE) throw new SocialError('slow', 'Too many at once: wait a while', 429);
    this.lately.set(from, [...mine, t]);
  }
  _add(from, to, what) {
    const p = this.data.pairs[pairOf(from, to)] ??= { list: [], read: {}, from: {} };
    const m = { id: this.data.next++, from, at: this.now(), ...what };
    p.list.push(m);
    p.read[from] = m.id;            // who answers has seen what came before
    while (p.list.length > KEEP) this._rm(p.list.shift());
    this.save();
    this.social.changed('messages', from, to);
    return this._view(m, from);
  }
  text(from, name, text) {
    const to = this._to(from, name), t = words(text);
    if (!t) throw new SocialError('text', 'There is nothing in it');
    this._slow(from);
    return this._add(from, to, { text: t });
  }
  voice(from, name, wav) {
    const to = this._to(from, name), data = samples(wav);
    const all = Object.values(this.data.pairs).flatMap(p => p.list).filter(m => m.file);
    if (all.filter(m => m.from === from).length >= VOICES_EACH) throw new SocialError('full', `${VOICES_EACH} voice messages at most: delete an old one first`);
    if (all.reduce((n, m) => n + m.seconds * RATE * 2, 0) + data.length > VOICE_ALL) throw new SocialError('full', 'There is no room for voice messages right now', 503);
    const file = randomBytes(16).toString('hex') + '.wav';
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    writeFileSync(join(this.dir, file), toWav(data), { mode: 0o600 });
    return this._add(from, to, { file, seconds: Math.round(data.length / RATE / 2 * 10) / 10 });
  }

  // ── Reading ────────────────────────────────────────────────────────────────
  _view(m, viewer) { return { id: m.id, mine: m.from === viewer, at: m.at, ...(m.file ? { voice: m.seconds } : { text: m.text }) }; }
  _pairs(id) {
    return Object.entries(this.data.pairs).flatMap(([k, p]) => {
      const [a, b] = k.split(' ');
      if (a !== id && b !== id) return [];
      const after = own(p.from ?? {}, id) ?? 0;
      return [{ p, other: a === id ? b : a, list: p.list.filter(m => m.id > after), read: own(p.read, id) ?? 0 }];
    });
  }
  _new({ other, list, read }) { return list.filter(m => m.from === other && m.id > read); }
  unread(id) { return this._pairs(id).reduce((n, t) => n + this._new(t).length, 0); }
  threads(id) {
    return this._pairs(id).filter(t => t.list.length && this.social.accounts.user(t.other)).map(t => ({
      name: this.social._name(t.other), friend: this.social.areFriends(id, t.other), unread: this._new(t).length, last: this._view(t.list.at(-1), id),
    })).sort((a, b) => b.last.id - a.last.id);
  }
  thread(id, name, before = Infinity) {
    const who = this.social._person(name).id, t = this._pairs(id).find(x => x.other === who);
    const list = (t?.list ?? []).filter(m => m.id < before);
    return {
      name: this.social._name(who), friend: this.social.areFriends(id, who), more: list.length > 50,
      seen: (t && own(t.p.read, who)) ?? 0, list: list.slice(-50).map(m => this._view(m, id)),
    };
  }
  read(id, name, upTo) {
    const who = this.social._person(name).id, p = own(this.data.pairs, pairOf(id, who)), last = p?.list.at(-1)?.id ?? 0;
    const to = Math.min(Number.isInteger(upTo) ? upTo : last, last);
    if (p && to > (own(p.read, id) ?? 0)) { p.read[id] = to; this.save(); this.social.changed('messages', id, who); }
  }
  /** for a console: the newest that were not seen, the oldest of them first */
  news(id, most = 3) {
    return this._pairs(id).flatMap(t => this._new(t)).sort((a, b) => a.id - b.id).slice(-most).map(m => ({ ...this._view(m, id), from: this.social._name(m.from) }));
  }
  _find(id, number) {
    for (const t of this._pairs(id)) { const m = t.list.find(x => x.id === number); if (m) return { ...t, m }; }
    throw new SocialError('message', 'That message is gone', 404);
  }
  file(id, number) {
    const { m } = this._find(id, number);
    if (!m.file) throw new SocialError('message', 'That message is gone', 404);
    return join(this.dir, m.file);
  }
  /** own ones only, and gone for both */
  remove(id, number) {
    const { p, m, other } = this._find(id, number);
    if (m.from !== id) throw new SocialError('message', 'That is not yours', 403);
    p.list = p.list.filter(x => x !== m);
    this._rm(m);
    this.save();
    this.social.changed('messages', id, other);
  }
  /** empties it on this side; the friend keeps theirs */
  clear(id, name) {
    const p = own(this.data.pairs, pairOf(id, this.social._person(name).id));
    if (!p?.list.length) return;
    (p.from ??= {})[id] = p.read[id] = p.list.at(-1).id;
    const both = Math.min(...Object.keys(this.data.pairs).find(k => this.data.pairs[k] === p).split(' ').map(x => own(p.from, x) ?? 0));
    p.list.filter(m => m.id <= both).forEach(m => this._rm(m));
    p.list = p.list.filter(m => m.id > both);
    this.save();
    this.social.changed('messages', id);
  }

  // ── Reports ────────────────────────────────────────────────────────────────
  // Staff see a message only when who got it reports it: that one, no others.
  report(id, number, why) {
    const { m } = this._find(id, number);
    if (m.from === id) throw new SocialError('message', 'That is your own');
    if (this.data.reports.some(r => r.id === m.id)) return;
    if (this.data.reports.length >= MAX_REPORTS) throw new SocialError('full', 'Too many reports are waiting: tell us on Discord', 503);
    this.data.reports.push({ id: m.id, from: m.from, by: id, at: this.now(), sent: m.at, why: words(why).slice(0, 200), ...(m.file ? { file: m.file, seconds: m.seconds } : { text: m.text }) });
    this.save();
  }
  reports() {
    return this.data.reports.map(r => ({ id: r.id, from: this.social._name(r.from), by: this.social._name(r.by), at: r.at, sent: r.sent, why: r.why, text: r.text, voice: r.seconds }));
  }
  reportFile(number) {
    const r = this.data.reports.find(x => x.id === number);
    if (!r?.file) throw new SocialError('message', 'That report is gone', 404);
    return join(this.dir, r.file);
  }
  /** remove: the message goes too */
  settle(number, remove) {
    const r = this.data.reports.find(x => x.id === number);
    if (!r) throw new SocialError('message', 'That report is gone', 404);
    this.data.reports = this.data.reports.filter(x => x !== r);
    const p = own(this.data.pairs, pairOf(r.from, r.by)), m = p?.list.find(x => x.id === number);
    if (remove && m) p.list = p.list.filter(x => x !== m);
    if (remove || !m) this._rm(r);
    this.save();
    this.social.changed('messages', r.from, r.by);
    return this.social._name(r.from);
  }
}
