// Sessions that outlive a restart: express-session's own store forgets every
// login when the store restarts. Kept in memory, written to sessions.json;
// the ids are stored hashed, so the file cannot be used to sign in.

import session from 'express-session';
import { createHash } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { writeJson } from './AccountService.js';

const hashed = sid => createHash('sha256').update(sid).digest('hex');

export class FileSessionStore extends session.Store {
  constructor(path) {
    super();
    this.path = path;
    this.map = new Map();
    this.timer = null;
    if (existsSync(path)) {
      try { this.map = new Map(Object.entries(JSON.parse(readFileSync(path, 'utf8')))); }
      catch (e) { console.warn('[sessions] starting with none:', e.message); }
    }
    this.clean();
    setInterval(() => this.clean(), 60 * 60 * 1000).unref();
  }
  clean() {
    for (const [id, s] of this.map) if (!(s.expires > Date.now())) this.map.delete(id);
  }
  later() {
    this.timer ??= setTimeout(() => this.flush(), 500);
    this.timer.unref?.();
  }
  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    try { writeJson(this.path, Object.fromEntries(this.map)); }
    catch (e) { console.error('[sessions]', e.message); }
  }
  get(sid, cb) {
    const s = this.map.get(hashed(sid));
    cb(null, s && s.expires > Date.now() ? structuredClone(s.data) : null);
  }
  set(sid, data, cb) {
    const expires = data.cookie?.expires ? new Date(data.cookie.expires).getTime() : Date.now() + 8 * 60 * 60 * 1000;
    this.map.set(hashed(sid), { expires, data: JSON.parse(JSON.stringify(data)) });
    this.later();
    cb?.(null);
  }
  touch(sid, data, cb) { this.set(sid, data, cb); }
  destroy(sid, cb) {
    this.map.delete(hashed(sid));
    this.later();
    cb?.(null);
  }
  /** signs an account out everywhere, but for one session */
  destroyUser(userId, exceptSid = null) {
    const keep = exceptSid ? hashed(exceptSid) : null;
    for (const [id, s] of this.map) if (s.data.userId === userId && id !== keep) this.map.delete(id);
    this.later();
  }
}
