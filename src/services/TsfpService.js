// TimeSplitters: Future Perfect maps made in the game's MapMaker and sent in
// by the consoles (TSFP-Online). tsfp/index.json and tsfp/files/<code>.map in
// the store folder.
//
// A map is one of:
//   pending   works by its code, waits for somebody to look at it
//   listed    in the public list
//   unlisted  looked at and left out of the list; the code still works
//   removed   gone; only the hash is kept, so that it does not come back

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import { readFile } from 'fs/promises';
import { join } from 'path';
import { PLAN, planOf } from './TsfpPlan.js';
import { CODE_ALPHABET, randomCode, writeJson } from './AccountService.js';

export const MAP_SIZE = 0x8000;
export const CODE = new RegExp(`^[${CODE_ALPHABET}]{6}$`);
const DAY = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 90;            // not listed and not downloaded for this long: gone
const MAX_WAITING = 10_000;      // pending and unlisted together, 320 MB
export const WAITING_EACH = 40;  // and of these from one player: nobody can fill it for the others
const REPORTS_TO_HIDE = 3;       // from as many addresses

export class TsfpError extends Error {
  constructor(word, message, status = 400) { super(message); this.word = word; this.status = status; }
}

/** one line of plain text: what a console or a page may show */
export function clean(s, max) {
  return [...String(s ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]+/gu, ' ').replace(/ {2,}/g, ' ').trim()].slice(0, max).join('').trim();
}
const sha256 = data => createHash('sha256').update(data).digest('hex');
const now = () => Math.floor(Date.now() / 1000);

export class TsfpService {
  /** validate: (Buffer) => {ok, reason, name, text, story, modes, tileSet}; without it nothing is taken in */
  constructor(contentRoot, validate = null) {
    this.dir = join(contentRoot, 'tsfp');
    this.files = join(this.dir, 'files');
    this.path = join(this.dir, 'index.json');
    this.validate = validate;
    mkdirSync(this.files, { recursive: true });
    this.data = existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8'))
      : { salt: randomBytes(32).toString('hex'), maps: [] };
    this.byCode = new Map(this.data.maps.map(m => [m.code, m]));
    this.byHash = new Map(this.data.maps.map(m => [m.sha256, m]));
    this.timer = null;
    this.expire();
    this.planAgain();
    setInterval(() => this.expire(), DAY).unref();
  }

  /** the plans made before the drawing learned something new; one file at a time, nobody waits */
  async planAgain() {
    const old = this.data.maps.filter(m => m.state !== 'removed' && m.planned !== PLAN);
    for (const m of old) {
      try { m.plan = planOf(await readFile(this.file(m))); m.planned = PLAN; } catch (e) { console.error('[tsfp] plan', m.code, e.message); }
    }
    if (old.length) this.save();
  }

  save() {
    clearTimeout(this.timer); this.timer = null;
    const from = performance.now();
    writeJson(this.path, this.data);
    this.took = performance.now() - from;
  }
  // downloads and votes are written a moment later, together. The store waits while it
  // writes, so the longer that takes the less often: a hundredth of the time at most
  saveSoon() { this.timer ??= setTimeout(() => this.save(), Math.max(2000, (this.took ?? 0) * 100)); }
  file(m) { return join(this.files, `${m.code}.map`); }
  // addresses are kept only like this, to tell one voter from another
  who(ip) { return createHmac('sha256', this.data.salt).update(String(ip)).digest('hex').slice(0, 16); }

  get(code) {
    const m = this.byCode.get(String(code ?? '').toUpperCase());
    return m && m.state !== 'removed' ? m : null;
  }
  view(m) {
    const up = Object.values(m.votes).filter(v => v.v > 0).length;
    return {
      code: m.code, name: m.name, text: m.text, author: m.author, member: !!m.userId, size: m.size, sha256: m.sha256,
      up, down: Object.keys(m.votes).length - up, downloads: m.downloads, created: m.created,
      story: m.story, modes: m.modes, tileSet: m.tileSet, state: m.state, plan: m.plan ?? '',
    };
  }

  add(data, { author = '', ownerKey = null, userId = null, ip = '' }) {
    if (!this.validate) throw new TsfpError('closed', 'Map uploads are not open yet', 503);
    if (!Buffer.isBuffer(data) || data.length !== MAP_SIZE) throw new TsfpError('size', `A map is ${MAP_SIZE} bytes`);
    let seen;
    try { seen = this.validate(data); }
    catch (e) { console.error('[tsfp] the checker failed:', e.message); seen = null; }
    if (seen?.ok !== true) throw new TsfpError('invalid', clean(seen?.reason, 100) || 'That is not a map the game can load', 422);

    const hash = sha256(data);
    const old = this.byHash.get(hash);
    if (old?.state === 'removed') throw new TsfpError('removed', 'That map was removed', 403);
    if (old) {
      // sent before its console was linked, and now again by the same console:
      // it goes to the account. One that has an account keeps it
      if (userId && !old.userId && ownerKey && this.owns(old, ownerKey)) {
        old.userId = userId;
        old.author = clean(author, 24) || 'Unknown';
        this.save();
      }
      return { map: old, isNew: false };
    }
    const waiting = this.data.maps.filter(m => m.state === 'pending' || m.state === 'unlisted');
    if (waiting.length >= MAX_WAITING) throw new TsfpError('full', 'Too many maps are waiting: try again later', 503);
    // (without an account the address says who it is)
    const by = this.who(ip);
    if (waiting.filter(m => (userId ? m.userId === userId : !m.userId && m.by === by)).length >= WAITING_EACH) {
      throw new TsfpError('full', `${WAITING_EACH} of your maps are waiting for a look: more after that`, 429);   // (the game shows these words)
    }
    let code;
    do { code = randomCode(6); } while (this.byCode.has(code));
    const map = {
      code, sha256: hash, size: data.length, name: clean(seen.name, 32) || 'Untitled', text: clean(seen.text, 224),
      author: clean(author, 24) || 'Unknown', story: !!seen.story, modes: Number(seen.modes) >>> 0, tileSet: Number(seen.tileSet) >>> 0,
      plan: planOf(data), planned: PLAN, state: 'pending', created: now(), used: now(), downloads: 0, votes: {}, reports: [],
      owner: ownerKey ? sha256(ownerKey) : null, userId, by,
    };
    writeFileSync(`${this.file(map)}.new`, data);
    renameSync(`${this.file(map)}.new`, this.file(map));
    this.data.maps.push(map);
    this.byCode.set(code, map);
    this.byHash.set(hash, map);
    this.save();
    return { map, isNew: true };
  }

  /** maps from an archive, put in by the owner (tools/import-tsfp.js): through the same checker, then into the list */
  bring(data, author) {
    const { map, isNew } = this.add(data, { author });
    if (isNew) this.setState(map, 'listed');
    return { map, isNew };
  }

  read(m, count = true) {
    const data = readFileSync(this.file(m));
    if (sha256(data) !== m.sha256) throw new TsfpError('damaged', 'That map is damaged here', 500);
    if (count) { m.downloads++; m.used = now(); this.saveSoon(); }
    return data;
  }

  list({ q = '', sort = 'new', page = 1, mode = null, tile = null, story = null, state = 'listed' } = {}, perPage = 20) {
    const words = clean(q, 60).toLowerCase().split(' ').filter(Boolean);
    const has = (v) => v !== null && v !== undefined && v !== '' && Number.isInteger(Number(v));
    let maps = this.data.maps.filter(m => m.state === state)
      .filter(m => !words.length || words.every(w => `${m.name} ${m.author} ${m.text} ${m.code}`.toLowerCase().includes(w)));
    if (has(mode) && mode >= 1 && mode <= 14) maps = maps.filter(m => m.modes & (1 << Number(mode)));
    if (has(tile)) maps = maps.filter(m => m.tileSet === Number(tile));
    if (story === '0' || story === '1') maps = maps.filter(m => m.story === (story === '1'));
    // a few good votes should not beat many: every map starts with two bad ones
    const score = m => { const v = this.view(m); return v.up / (v.up + v.down + 2); };
    const byNew = (a, b) => b.created - a.created || a.code.localeCompare(b.code);
    if (sort === 'name') maps.sort((a, b) => a.name.localeCompare(b.name, 'en') || byNew(a, b));
    else if (sort === 'top') { const s = new Map(maps.map(m => [m, score(m)])); maps.sort((a, b) => s.get(b) - s.get(a) || byNew(a, b)); }
    else maps.sort(byNew);
    const total = maps.length;
    const p = Math.min(Math.max(1, parseInt(page, 10) || 1), 100000);
    return { total, page: p, pages: Math.max(1, Math.ceil(total / perPage)), maps: maps.slice((p - 1) * perPage, p * perPage) };
  }

  /** one vote per address and per key; a second one replaces the first */
  vote(m, voterKey, ip, v) {
    const who = this.who(ip), key = sha256(voterKey).slice(0, 16);
    for (const [id, old] of Object.entries(m.votes)) if (id === who || old.key === key) delete m.votes[id];
    m.votes[who] = { v: v > 0 ? 1 : -1, key };
    this.saveSoon();
  }

  report(m, ip) {
    const who = this.who(ip);
    if (m.reports.includes(who)) return;
    m.reports.push(who);
    if (m.state === 'listed' && m.reports.length >= REPORTS_TO_HIDE) m.state = 'pending';
    this.save();
  }

  owns(m, ownerKey) {
    return !!m.owner && timingSafeEqual(Buffer.from(m.owner, 'hex'), Buffer.from(sha256(ownerKey), 'hex'));
  }

  /** by an admin the hash stays, so that it cannot come back; its maker may send it again */
  remove(m, forGood) {
    rmSync(this.file(m), { force: true });
    this.byCode.delete(m.code);
    this.data.maps = this.data.maps.filter(x => x !== m);
    this.byHash.delete(m.sha256);
    if (forGood) {
      const kept = { code: m.code, sha256: m.sha256, name: m.name, state: 'removed', created: m.created, votes: {}, reports: [] };
      this.data.maps.push(kept);
      this.byCode.set(kept.code, kept);
      this.byHash.set(kept.sha256, kept);
    }
    this.save();
  }

  ofUser(userId) { return this.data.maps.filter(m => m.userId === userId && m.state !== 'removed').map(m => this.view(m)); }
  removeOwn(code, userId) {
    const m = this.get(code);
    if (!m || m.userId !== userId) return false;
    this.remove(m, false);
    return true;
  }

  setState(m, state) { m.state = state; m.reports = []; this.save(); }

  expire() {
    const before = now() - KEEP_DAYS * 24 * 60 * 60;
    for (const m of [...this.data.maps]) if (['pending', 'unlisted'].includes(m.state) && m.used < before) this.remove(m, false);
  }
}
