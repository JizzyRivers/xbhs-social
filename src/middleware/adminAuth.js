// Who may do what in /api/admin. One table, checked before any admin route
// runs: a route that is not in it is the owner's alone, so a new one is never
// open by mistake.

import { randomBytes, timingSafeEqual } from 'crypto';
import { Limiter, limitKey } from '../services/Limiter.js';

const TOKEN_TTL_MS = 8 * 60 * 60 * 1000;
const STAFF = [];          // anybody who works here

const RULES = [
  ['GET',    /^\/api\/admin\/(token|me|permissions)$/, STAFF],
  ['*',      /^\/api\/admin\/uploads(\/|$)/, ['versions.edit', 'apps.edit', 'halo.manage']],
  ['GET',    /^\/api\/admin\/(apps|resolve)(\/|$)/, ['apps.view']],
  ['GET',    /^\/api\/admin\/categories$/, ['apps.view', 'apps.create', 'categories.edit']],
  ['POST',   /^\/api\/admin\/apps$/, ['apps.create']],
  ['PATCH',  /^\/api\/admin\/apps\/[^/]+$/, ['apps.edit']],
  ['DELETE', /^\/api\/admin\/apps\/[^/]+$/, ['apps.delete']],
  ['*',      /^\/api\/admin\/apps\/[^/]+\/(cover|screenshot)$/, ['apps.edit']],
  ['POST',   /^\/api\/admin\/apps\/[^/]+\/versions$/, ['versions.edit']],
  ['PATCH',  /^\/api\/admin\/versions\/[^/]+$/, ['versions.edit']],
  ['DELETE', /^\/api\/admin\/versions\/[^/]+$/, ['versions.delete']],
  ['*',      /^\/api\/admin\/categories(\/|$)/, ['categories.edit']],
  ['GET',    /^\/api\/admin\/(maps|archive|mirror)(\/|$)/, ['halo.view']],
  ['*',      /^\/api\/admin\/(maps|archive|mirror)(\/|$)/, ['halo.manage']],
  ['*',      /^\/api\/admin\/submissions(\/|$)/, ['apps.review']],
  ['*',      /^\/api\/admin\/discord(\/|$)/, ['discord.manage']],
  ['*',      /^\/api\/admin\/mail(\/|$)/, ['mail.manage']],
  ['*',      /^\/api\/admin\/tsfp(\/|$)/, ['tsfp.review']],
  ['GET',    /^\/api\/admin\/stats$/, ['stats.view']],
  ['*',      /^\/api\/admin\/stats(\/|$)/, ['stats.manage']],
  ['GET',    /^\/api\/admin\/(access-log(\/|$)|log-config$)/, ['log.view']],
  ['*',      /^\/api\/admin\/(access-log|log-config)(\/|$)/, ['log.manage']],
  ['GET',    /^\/api\/admin\/(banned-ips|rate-limited-ips|rate-limits)$/, ['access.view']],
  ['*',      /^\/api\/admin\/(banned-ips|rate-limited-ips)(\/|$)/, ['access.ban']],
  ['*',      /^\/api\/admin\/rate-limits(\/|$)/, ['access.config']],
  ['GET',    /^\/api\/status\/config$/, ['access.view']],
  ['*',      /^\/api\/status\/config$/, ['access.config']],
  ['*',      /^\/api\/refresh$/, ['apps.edit']],
  ['GET',    /^\/api\/admin\/audit$/, ['audit.view']],
  ['GET',    /^\/api\/admin\/roles$/, ['users.manage', 'roles.manage']],
  ['*',      /^\/api\/admin\/roles(\/|$)/, ['roles.manage']],
  ['*',      /^\/api\/admin\/(users|account-settings)(\/|$)/, ['users.manage']],
];

/** the permissions one of which is needed; [] for any staff; null: the owner */
export function neededFor(method, path) {
  const m = method === 'HEAD' ? 'GET' : method;
  const p = (path.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1')).toLowerCase();
  const rule = RULES.find(([rm, rp]) => (rm === '*' || rm === m) && rp.test(p));
  return rule ? rule[2] : null;
}

const same = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};

export class AdminAuth {
  constructor({ accounts, sessions, ipService, legacyPassword }) {
    Object.assign(this, { accounts, sessions, ipService, legacyPassword });
    this.tokens = new Map();   // token -> { expiresAt, userId (null: the shared password's) }
    this.failures = new Limiter(5, 15 * 60 * 1000);
    this.lockouts = new Limiter(3, 24 * 60 * 60 * 1000);
    setInterval(() => {
      const now = Date.now();
      for (const [t, e] of this.tokens) if (now > e.expiresAt) this.tokens.delete(t);
    }, 60 * 60 * 1000).unref();
    // the routers' own checks, from when there was one password
    this.validateAdminToken = token => !!this.entry(token);
    this.adminAuthCheck = this.adminAuthCheck.bind(this);
    this.guard = this.guard.bind(this);
    this.requirePage = this.requirePage.bind(this);
  }

  /** the shared password is only for making the owner's account */
  legacyOpen() { return !this.accounts.hasOwner() && !!this.legacyPassword; }
  legacyRight(password) { return this.legacyOpen() && same(password, this.legacyPassword); }

  // ── Tokens ─────────────────────────────────────────────────────────────────
  issue(userId) {
    const token = randomBytes(32).toString('hex');
    this.tokens.set(token, { expiresAt: Date.now() + TOKEN_TTL_MS, userId });
    return token;
  }
  entry(token) {
    const e = this.tokens.get(String(token ?? ''));
    if (!e || Date.now() > e.expiresAt) return null;
    return this.accounts.isStaff(this.accounts.user(e.userId)) ? e : null;
  }
  revoke(token) { this.tokens.delete(token); }
  /** signs somebody out of the panel and the site */
  signOut(userId, exceptSid = null, exceptToken = null) {
    for (const [t, e] of this.tokens) if (e.userId === userId && t !== exceptToken) this.tokens.delete(t);
    this.sessions.destroyUser(userId, exceptSid);
  }

  // ── Wrong passwords: five, then 15 minutes ─────────────────────────────────
  // Signing in right does not clear the count: somebody guessing could sign in
  // to an account of their own in between. Three lockouts in a day at the admin
  // page get the address banned; at the members' page they do not.
  locked(ip) { return this.failures.full(limitKey(ip)); }
  failed(ip, atAdmin = false) {
    const key = limitKey(ip);
    this.failures.add(key);
    if (!atAdmin || !this.failures.full(key)) return;
    this.lockouts.add(key);
    if (this.lockouts.full(key) && !isLocal(ip)) {
      this.ipService.addBan(ip, 'Permanently banned: repeated wrong admin passwords');
      this.accounts.audit(null, ip, 'address banned', 'repeated wrong admin passwords');
      this.failures.clear(key);
      this.lockouts.clear(key);
    }
  }
  forgive(ip) { this.failures.clear(limitKey(ip)); this.lockouts.clear(limitKey(ip)); }

  // ── Checks ─────────────────────────────────────────────────────────────────
  sessionUser(req) {
    const user = this.accounts.user(req.session?.userId);
    return user && !user.disabled ? user : null;
  }

  requirePage(req, res, next) {
    if (this.accounts.isStaff(this.sessionUser(req))) return next();
    res.redirect('/admin/login?next=' + encodeURIComponent(req.originalUrl));
  }

  adminAuthCheck(req, res) {
    if (req.user) return true;       // (the guard has been here)
    res.status(401).json({ message: 'Invalid credentials' });
    return false;
  }

  guard(req, res, next) {
    const path = req.baseUrl + req.path;
    if (/^\/api\/status\/?$/i.test(path)) return next();   // the Xbox app asks this one
    let user = null;
    // the token's own page load is the only call that goes by the cookie: a
    // header cannot be sent from another site, a cookie could
    if (/^\/api\/admin\/token\/?$/i.test(path)) user = this.sessionUser(req);
    else user = this.accounts.user(this.entry(req.headers['x-admin-token'])?.userId);
    if (!this.accounts.isStaff(user)) return res.status(401).json({ message: 'Invalid credentials' });
    const needed = neededFor(req.method, path);
    if (!user.isOwner && (needed === null || (needed.length && !this.accounts.can(user, ...needed)))) {
      return res.status(403).json({ message: 'Your role does not allow that' });
    }
    req.user = user;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !/\/uploads(\/|$)/i.test(path)) {
      res.on('finish', () => {
        if (res.statusCode < 400) this.accounts.audit(user, req.ip, `${req.method} ${path.replace(/^\/api\/(admin\/)?/i, '')}`, req.auditDetail ?? '');
      });
    }
    next();
  }
}

export function isLocal(ip) {
  const s = String(ip ?? '').replace(/^::ffff:/, '');
  return s === '::1' || /^127\./.test(s);
}
export function isPrivate(ip) {
  const s = String(ip ?? '').replace(/^::ffff:/, '');
  return isLocal(s) || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|f[cd][0-9a-f]{2}:|fe80:)/i.test(s);
}
/** passwords only over https, or from the house */
export function requireSafeLine(req, res, next) {
  if (req.secure || isPrivate(req.ip)) return next();
  res.status(403).json({ message: 'Use https://xboxhomebrew.store for this' });
}
