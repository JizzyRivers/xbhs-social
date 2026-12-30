// Accounts: one list for the people who run the store and the members who
// share maps. A member has no role; staff have one; the owner is above roles.
// (Individual admins, ranked roles and granting only what you hold yourself
// are ideas from Team Resurgent's v2 store, written new for this one's files.)
//
// accounts.json in the store folder, readable by the store's user only.

import { randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual, createHash } from 'crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';

export const PERMISSIONS = {
  'apps.view':       ['Apps', 'See the apps, versions and categories'],
  'apps.create':     ['Apps', 'Add apps'],
  'apps.edit':       ['Apps', 'Edit apps, covers and screenshots'],
  'apps.delete':     ['Apps', 'Delete apps'],
  'versions.edit':   ['Apps', 'Add and edit versions'],
  'versions.delete': ['Apps', 'Delete versions'],
  'categories.edit': ['Apps', 'Add, rename and delete categories'],
  'halo.view':       ['Maps', 'See the Halo map packs, archive and mirror'],
  'halo.manage':     ['Maps', 'Import packs, edit the archive, run the mirror'],
  'apps.review':     ['Apps', 'Approve and reject apps members send in'],
  'tsfp.review':     ['Maps', 'Approve, hide and remove TimeSplitters maps'],
  'stats.view':      ['Store', 'See the statistics'],
  'stats.manage':    ['Store', 'Import and reset the statistics'],
  'log.view':        ['Store', 'Read and download the access log'],
  'log.manage':      ['Store', 'Clean up the access log, choose what it keeps'],
  'access.view':     ['Store', 'See bans, limits and the store status'],
  'access.ban':      ['Store', 'Ban and unban addresses'],
  'access.config':   ['Store', 'Change the store status and the limits'],
  'discord.manage':  ['Store', 'Set where the store writes on Discord'],
  'mail.manage':     ['Store', 'Turn mail to members on and off'],
  'users.manage':    ['People', 'Add, change and disable accounts ranked below'],
  'roles.manage':    ['People', 'Add and change roles ranked below'],
  'social.manage':   ['People', 'See reported messages, call off events, change achievement pictures'],
  'audit.view':      ['People', 'Read who changed what'],
};
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS);

// the ones there were before accounts.json kept the list it knows
const OLD_PERMISSIONS = ALL_PERMISSIONS.filter(p => !['apps.review', 'discord.manage', 'mail.manage', 'social.manage'].includes(p));

const SEED_ROLES = [
  { name: 'Admin', rank: 10, permissions: ALL_PERMISSIONS },
  { name: 'Store Editor', rank: 20, permissions: ['apps.view', 'apps.create', 'apps.edit', 'apps.review', 'versions.edit', 'categories.edit', 'halo.view', 'stats.view'] },
  { name: 'Map Moderator', rank: 30, permissions: ['tsfp.review', 'halo.view'] },
];

export const MIN_PASSWORD = 10;
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
// what a person types on a console: no I, O, 0 or 1, as the relay's room codes
export const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const KEY_LENGTH = 20;     // 4 name the key, 16 are the secret (80 bits)
const MAX_KEYS = 5;
const CONFIRM_FOR = 48 * 60 * 60 * 1000, RESET_FOR = 60 * 60 * 1000;
// what is in a mailed link is as good as a password: only its hash is kept
const hashToken = t => createHash('sha256').update(String(t ?? '')).digest('hex');

export class AccountError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function randomCode(length) {
  let out = '';
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

// Each hash takes 32 MB for a moment: two at a time, the rest wait their turn
let hashing = 0;
const waiting = [];
async function stretch(password, salt) {
  if (hashing >= 2) {
    if (waiting.length >= 50) throw new AccountError('Busy, try again in a moment', 503);
    await new Promise(go => waiting.push(go));
  }
  hashing++;
  try {
    return await new Promise((ok, fail) => scrypt(password, salt, 32, SCRYPT, (e, k) => e ? fail(e) : ok(k)));
  } finally {
    hashing--;
    waiting.shift()?.();
  }
}
async function hashPassword(password) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${(await stretch(password, salt)).toString('hex')}`;
}
async function checkPassword(password, stored) {
  const [, salt, hash] = (stored ?? `scrypt$${'00'.repeat(16)}$${'00'.repeat(32)}`).split('$');
  const same = timingSafeEqual(await stretch(password, Buffer.from(salt, 'hex')), Buffer.from(hash, 'hex'));
  return same && !!stored;   // an unknown name takes as long as a wrong password
}

export function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const next = `${path}.new`;
  writeFileSync(next, JSON.stringify(value, null, 1), { mode: 0o600 });
  renameSync(next, path);
}

export class AccountService {
  constructor(contentRoot) {
    this.path = join(contentRoot, 'accounts.json');
    this.auditPath = join(contentRoot, 'logs', 'audit.log');
    // a file that is there but cannot be read must stop the store: starting
    // with no accounts would offer the owner's place again
    this.data = existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8')) : null;
    if (!this.data) {
      this.data = {
        users: [], settings: { registration: true },
        roles: SEED_ROLES.map(r => ({ id: randomUUID(), ...r, permissions: [...r.permissions] })),
      };
    }
    // roles that could do everything still can when something new comes along
    const added = ALL_PERMISSIONS.filter(p => !(this.data.known ?? OLD_PERMISSIONS).includes(p));
    if (added.length || !this.data.known) {
      for (const r of this.data.roles) {
        if (ALL_PERMISSIONS.every(p => added.includes(p) || r.permissions.includes(p))) r.permissions = [...ALL_PERMISSIONS];
      }
      this.data.known = [...ALL_PERMISSIONS];
      if (this.data.users.length) this.save();
    }
    this._claiming = false;
  }

  save() { writeJson(this.path, this.data); }

  hasOwner() { return this.data.users.some(u => u.isOwner); }
  user(id) { return this.data.users.find(u => u.id === id) ?? null; }
  byName(name) { return this.data.users.find(u => u.username === String(name ?? '').trim().toLowerCase()) ?? null; }
  role(id) { return this.data.roles.find(r => r.id === id) ?? null; }

  isStaff(u) { return !!u && !u.disabled && (!!u.isOwner || !!this.role(u.roleId)); }
  can(u, ...anyOf) {
    if (!u || u.disabled) return false;
    if (u.isOwner) return true;
    const mine = this.role(u.roleId)?.permissions ?? [];
    return anyOf.some(p => mine.includes(p));
  }
  rank(u) { return u?.isOwner ? 0 : this.role(u?.roleId)?.rank ?? Infinity; }

  view(u) {
    const role = this.role(u.roleId);
    return {
      id: u.id, username: u.username, displayName: u.displayName, isOwner: !!u.isOwner, disabled: !!u.disabled,
      roleId: role?.id ?? null, roleName: u.isOwner ? 'Owner' : role?.name ?? null,
      permissions: u.isOwner ? ALL_PERMISSIONS : role?.permissions ?? [],
      createdAt: u.createdAt, lastLoginAt: u.lastLoginAt ?? null,
    };
  }

  static checkName(name) {
    const shown = String(name ?? '').trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{2,19}$/.test(shown)) {
      throw new AccountError('The name needs 3 to 20 letters, digits, - or _');
    }
    return shown;
  }
  static checkNewPassword(password) {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
      throw new AccountError(`The password needs at least ${MIN_PASSWORD} characters`);
    }
    if (password.length > 200) throw new AccountError('That password is too long');
  }

  async create({ username, password, roleId = null, isOwner = false }) {
    const shown = AccountService.checkName(username);
    AccountService.checkNewPassword(password);
    const taken = () => { if (this.byName(shown)) throw new AccountError('That name is taken', 409); };
    taken();
    const hash = await hashPassword(password);
    taken();   // (somebody else may have had it meanwhile)
    const user = {
      id: randomUUID(), username: shown.toLowerCase(), displayName: shown, hash, isOwner, roleId,
      disabled: false, createdAt: new Date().toISOString(), lastLoginAt: null, keys: [],
    };
    this.data.users.push(user);
    this.save();
    return user;
  }

  async createOwner(username, password) {
    if (this.hasOwner() || this._claiming) throw new AccountError('The store has an owner already', 409);
    this._claiming = true;
    try { return await this.create({ username, password, isOwner: true }); }
    finally { this._claiming = false; }
  }

  async login(username, password) {
    const user = this.byName(username);
    const right = await checkPassword(String(password ?? '').slice(0, 200), user?.hash);
    if (!right || user.disabled) return null;
    user.lastLoginAt = new Date().toISOString();
    this.save();
    return user;
  }

  async setPassword(user, password) {
    AccountService.checkNewPassword(password);
    user.hash = await hashPassword(password);
    // links from before are worth nothing now, whoever asked for them
    delete user.reset;
    delete user.newEmail;
    this.save();
  }

  // ── Email ──────────────────────────────────────────────────────────────────
  // user.email is one its owner confirmed; until then it waits in newEmail and
  // is good for nothing. More than one account may have the same address.
  askEmail(user, address) {
    const token = randomBytes(32).toString('hex');
    user.newEmail = { address, hash: hashToken(token), until: Date.now() + CONFIRM_FOR };
    this.save();
    return token;
  }
  /** gives { user, old }: the address it had before, if that was another one */
  confirmEmail(token) {
    const hash = hashToken(token);
    const user = this.data.users.find(u => u.newEmail?.hash === hash);
    if (!user || user.disabled || Date.now() > user.newEmail.until) throw new AccountError('That link does not work any more: ask for a new one on your account page', 410);
    const old = user.email && user.email.toLowerCase() !== user.newEmail.address.toLowerCase() ? user.email : null;
    user.email = user.newEmail.address;
    delete user.newEmail;
    delete user.reset;     // (it went to the old address)
    this.save();
    return { user, old };
  }
  removeEmail(user) {
    delete user.email;
    delete user.newEmail;
    delete user.reset;
    this.save();
  }
  /** accounts by name or confirmed address, that a new password can be sent to */
  recoverable(who) {
    const s = String(who ?? '').trim().toLowerCase();
    if (!s) return [];
    return this.data.users.filter(u => !u.disabled && u.email && (u.username === s || u.email.toLowerCase() === s)).slice(0, 5);
  }
  startReset(user) {
    const token = randomBytes(32).toString('hex');
    user.reset = { hash: hashToken(token), until: Date.now() + RESET_FOR };
    this.save();
    return token;
  }
  async finishReset(token, password) {
    AccountService.checkNewPassword(password);
    const hash = hashToken(token);
    const user = this.data.users.find(u => u.reset?.hash === hash);
    if (!user || user.disabled || Date.now() > user.reset.until) throw new AccountError('That link does not work any more: ask for a new one', 410);
    delete user.reset;     // (once, also when two come at the same time)
    await this.setPassword(user, password);
    return user;
  }

  remove(user) {
    this.data.users = this.data.users.filter(u => u !== user);
    this.save();
    this.onRemove?.(user.id);
  }

  // ── Consoles ───────────────────────────────────────────────────────────────
  // A console signs its uploads with a key that was shown on the website and
  // typed in on the console: it never travels over the console's plain HTTP.
  // Or the console and the store agree on one between them (LinkService).
  addKey(user, name, secret = randomCode(KEY_LENGTH - 4)) {
    if (user.keys.length >= MAX_KEYS) throw new AccountError(`${MAX_KEYS} consoles at most: remove one first`);
    let id;
    do { id = randomCode(4); } while (this.data.users.some(u => u.keys.some(k => k.id === id)));
    const key = {
      id, secret, name: String(name ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 30) || 'Xbox',
      createdAt: new Date().toISOString(), lastUsedAt: null,
    };
    user.keys.push(key);
    this.save();
    return { id, name: key.name, code: (id + secret).replace(/(.{4})(?=.)/g, '$1-') };
  }
  renameKey(user, id, name) {
    const key = user.keys.find(k => k.id === id);
    if (!key) throw new AccountError('No such console', 404);
    key.name = String(name ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 30);
    if (!key.name) key.name = 'Xbox';
    this.save();
    return { id, name: key.name };
  }
  removeKey(user, id) {
    const before = user.keys.length;
    user.keys = user.keys.filter(k => k.id !== id);
    if (user.keys.length === before) throw new AccountError('No such console', 404);
    this.save();
  }
  /** a console's key and whose it is, or null */
  consoleKey(id) {
    for (const user of this.data.users) {
      const key = user.keys.find(k => k.id === id);
      if (key) return user.disabled ? null : { user, key };
    }
    return null;
  }
  /** the account whose console signed this, or null. sha256 is the map's, in hex */
  signer(keyId, signature, sha256) {
    for (const user of this.data.users) {
      const key = user.keys.find(k => k.id === keyId);
      if (!key || user.disabled) continue;
      const right = signUpload(key.secret, sha256);
      if (!/^[0-9a-f]{64}$/i.test(signature ?? '') || !timingSafeEqual(Buffer.from(signature, 'hex'), right)) return null;
      key.lastUsedAt = new Date().toISOString();
      this.save();
      return user;
    }
    return null;
  }

  // ── Audit ──────────────────────────────────────────────────────────────────
  audit(user, ip, action, detail = '') {
    try {
      mkdirSync(dirname(this.auditPath), { recursive: true });
      appendFileSync(this.auditPath, JSON.stringify({
        ts: new Date().toISOString(), user: user?.username ?? '-', ip, action, detail: String(detail).slice(0, 300),
      }) + '\n', { mode: 0o600 });
    } catch (e) { console.error('[audit]', e.message); }
  }
  auditTail(limit = 200) {
    if (!existsSync(this.auditPath)) return [];
    return readFileSync(this.auditPath, 'utf8').trim().split('\n').slice(-limit).reverse()
      .flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
  }
}

/** BLAKE2b-512("tsfp upload\n" secret "\n" sha256), the first 32 bytes.
 *  secret: the 16 characters after the key's name, capitals, no dashes */
export function signUpload(secret, sha256) {
  return createHash('blake2b512').update(`tsfp upload\n${secret}\n${sha256.toLowerCase()}`).digest().subarray(0, 32);
}
