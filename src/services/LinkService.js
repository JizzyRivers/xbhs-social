// Linking an Xbox to an account without typing a key on it: the console shows
// six letters, its owner types them on the website, and both ends work out the
// same secret. The console talks plain HTTP, so nothing secret is sent, and the
// console knows the store by its public key, which is built into the program:
// nobody in between can show it a code that is not the store's.
//
//   console                                   store
//   POST /start  its public key, a name   ->  makes a code
//          code, ticket, seal             <-
//   (the code goes in at /account/)
//   GET /poll/ticket                      ->
//          linked, key name, account, seal <-
//
//   k      = BLAKE2b-512("xbhs link\n" X25519(own secret, their public) console's public, store's public)
//   secret = the first 16 bytes of k, each one's low 5 bits a letter of the alphabet
//   seal   = the first 32 bytes of BLAKE2b-512("xbhs seal\n" bytes 32 to 63 of k, the line without its seal)
//
// The secret is the same kind as the one of a typed key (AccountService). The
// store's own key is link-key.json in its folder: lose it and every program
// that has the public one built in has to be built again.

import { createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, randomBytes } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { AccountError, CODE_ALPHABET, randomCode, writeJson } from './AccountService.js';
import { clean } from './TsfpService.js';

const WAIT_MS = 10 * 60 * 1000;
const MAX_WAITING = 500;

const publicKey = raw => createPublicKey({ key: { kty: 'OKP', crv: 'X25519', x: Buffer.from(raw).toString('base64url') }, format: 'jwk' });
const blake = (...parts) => parts.reduce((h, p) => h.update(p), createHash('blake2b512')).digest();

export class LinkService {
  constructor(contentRoot, accounts) {
    this.accounts = accounts;
    const path = join(contentRoot, 'link-key.json');
    if (!existsSync(path)) writeJson(path, generateKeyPairSync('x25519').privateKey.export({ format: 'jwk' }));
    this.key = createPrivateKey({ key: JSON.parse(readFileSync(path, 'utf8')), format: 'jwk' });
    this.public = Buffer.from(createPublicKey(this.key).export({ format: 'jwk' }).x, 'base64url');
    this.waiting = new Map();    // ticket -> one console
  }

  _tidy() { for (const [t, w] of this.waiting) if (w.until < Date.now()) this.waiting.delete(t); }
  static seal(w, line) { return `${line}\t${blake('xbhs seal\n', w.sealKey, line).subarray(0, 32).toString('hex')}`; }

  start(consoleHex, name) {
    if (!/^[0-9a-f]{64}$/i.test(consoleHex ?? '')) throw new AccountError('A public key is 64 hex digits');
    this._tidy();
    if (this.waiting.size >= MAX_WAITING) throw new AccountError('Too many at once: try again in a few minutes', 503);
    const theirs = Buffer.from(consoleHex, 'hex');
    let shared;
    try { shared = diffieHellman({ privateKey: this.key, publicKey: publicKey(theirs) }); }
    catch { throw new AccountError('That is not a public key'); }
    const k = blake('xbhs link\n', shared, theirs, this.public);
    let code;
    do { code = randomCode(6); } while ([...this.waiting.values()].some(w => w.code === code));
    const w = {
      code, name: clean(name, 30) || 'Xbox', until: Date.now() + WAIT_MS, done: null,
      secret: [...k.subarray(0, 16)].map(b => CODE_ALPHABET[b & 31]).join(''), sealKey: k.subarray(32, 64),
    };
    const ticket = randomBytes(16).toString('hex');
    this.waiting.set(ticket, w);
    return LinkService.seal(w, `code\t${code}\t${ticket}`);
  }

  poll(ticket) {
    this._tidy();
    const w = this.waiting.get(String(ticket).toLowerCase());
    if (!w) throw new AccountError('That code has run out: start again', 404);
    return w.done ? LinkService.seal(w, `linked\t${w.done.id}\t${w.done.user}`) : 'waiting';
  }

  /** somebody typed the code in on the website */
  accept(code, user) {
    this._tidy();
    const c = String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const w = [...this.waiting.values()].find(x => x.code === c && !x.done);
    if (!w) throw new AccountError('No Xbox is showing that code: check it, or start again on the Xbox', 404);
    const { id, name } = this.accounts.addKey(user, w.name, w.secret);
    w.done = { id, user: user.displayName };
    w.until = Date.now() + WAIT_MS;   // time for the console to ask, and to ask again
    return { id, name };
  }
}
