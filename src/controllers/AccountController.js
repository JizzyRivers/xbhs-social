// /api/account: members' own accounts (site/account/). The same accounts sign
// in to /admin when they have a role. With mail on (MailService) somebody with a
// confirmed address gets a new password by mail; for the others somebody who may
// manage users sets one.

import { Router } from 'express';
import { MIN_PASSWORD, AccountError } from '../services/AccountService.js';
import { requireSafeLine } from '../middleware/adminAuth.js';
import { Limiter, limitKey } from '../services/Limiter.js';
import { checkEmail } from '../services/MailService.js';

export default function accountRouter(accounts, auth, tsfp, links, mail, discordLinks, presence) {
  const router = Router();
  const codes = new Limiter(15, 15 * 60 * 1000);
  const signUps = new Limiter(3, 24 * 60 * 60 * 1000);
  const HOUR = 60 * 60 * 1000;
  const confirms = new Limiter(5, HOUR), asked = new Limiter(5, HOUR), resets = new Limiter(3, HOUR);

  router.use(requireSafeLine);
  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    // only our own page's requests: a form on another site cannot send JSON
    if (req.method === 'POST' && !/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return res.status(415).json({ message: 'JSON only' });
    next();
  });
  const route = fn => async (req, res) => {
    try { await fn(req, res); }
    catch (e) {
      if (!(e instanceof AccountError)) console.error('[account]', e);
      res.status(e.status ?? 500).json({ message: e instanceof AccountError ? e.message : 'Something went wrong' });
    }
  };
  const signedIn = (req, res, next) => {
    req.user = auth.sessionUser(req);
    return req.user ? next() : res.status(401).json({ message: 'Sign in first' });
  };

  function me(user) {
    return {
      username: user.displayName, staff: accounts.isStaff(user), role: accounts.view(user).roleName, createdAt: user.createdAt,
      consoles: user.keys.map(({ id, name, createdAt, lastUsedAt }) => ({ id, name, createdAt, lastUsedAt })),
      maps: tsfp.ofUser(user.id), discordOn: !!discordLinks?.on, discord: discordLinks?.view(user.id) ?? null, presence: presence?.view(user.id) ?? { on: false }, email: user.email ?? null,
      newEmail: user.newEmail && Date.now() < user.newEmail.until ? user.newEmail.address : null,
    };
  }
  const askToConfirm = (user, address) => {
    if (!confirms.take(user.id)) throw new AccountError('Too many mails: try again in an hour', 429);
    mail.confirm(address, user, accounts.askEmail(user, address));
  };
  const mailOn = () => { if (!mail.on) throw new AccountError('The store sends no mail right now', 503); };
  // a new id at sign-in, so one set beforehand is worth nothing
  const begin = (req, user) => new Promise((ok, fail) => req.session.regenerate(e => {
    if (e) return fail(e);
    req.session.userId = user.id;
    ok();
  }));

  router.get('/', (req, res) => {
    const user = auth.sessionUser(req);
    res.json({ registration: accounts.data.settings.registration, minPassword: MIN_PASSWORD, mail: mail.on, emailNeeded: mail.needed, account: user ? me(user) : null });
  });

  router.post('/register', route(async (req, res) => {
    if (!accounts.data.settings.registration) throw new AccountError('New accounts are closed right now', 403);
    if (signUps.full(limitKey(req.ip))) throw new AccountError('Too many new accounts from your address: try tomorrow', 429);
    const address = mail.on && (mail.needed || req.body?.email) ? checkEmail(req.body?.email) : null;
    const user = await accounts.create({ username: req.body?.username, password: req.body?.password });
    signUps.add(limitKey(req.ip));
    if (address) askToConfirm(user, address);
    accounts.audit(user, req.ip, 'account made');
    await begin(req, user);
    res.status(201).json(me(user));
  }));

  router.post('/login', route(async (req, res) => {
    if (auth.locked(req.ip)) throw new AccountError('Too many wrong passwords: wait 15 minutes', 429);
    const user = await accounts.login(req.body?.username, req.body?.password);
    if (!user) { auth.failed(req.ip); throw new AccountError('Wrong name or password', 401); }
    await begin(req, user);
    res.json(me(user));
  }));

  router.post('/logout', (req, res) => {
    auth.revoke(req.session?.adminToken);
    req.session.destroy(() => res.json({ ok: true }));
  });

  router.post('/password', signedIn, route(async (req, res) => {
    if (auth.locked(req.ip)) throw new AccountError('Too many wrong passwords: wait 15 minutes', 429);
    if (!await accounts.login(req.user.username, req.body?.current)) { auth.failed(req.ip); throw new AccountError('That is not your current password', 403); }
    await accounts.setPassword(req.user, req.body?.password);
    auth.signOut(req.user.id, req.sessionID, req.session.adminToken);
    accounts.audit(req.user, req.ip, 'own password changed');
    mail.passwordChanged(req.user);
    res.json({ ok: true });
  }));

  // ── Mail ───────────────────────────────────────────────────────────────────
  // the password again: whoever has the address can get the account
  router.post('/email', signedIn, route(async (req, res) => {
    const address = req.body?.email ? checkEmail(req.body.email) : null;
    if (address) mailOn();
    if (auth.locked(req.ip)) throw new AccountError('Too many wrong passwords: wait 15 minutes', 429);
    if (!await accounts.login(req.user.username, req.body?.current)) { auth.failed(req.ip); throw new AccountError('That is not your password', 403); }
    if (address) askToConfirm(req.user, address);
    else {
      const old = req.user.email;
      accounts.removeEmail(req.user);
      mail.addressChanged(old, req.user);
    }
    accounts.audit(req.user, req.ip, address ? 'email address to confirm' : 'email address removed');
    res.json(me(req.user));
  }));
  router.post('/email/again', signedIn, route((req, res) => {
    mailOn();
    const address = me(req.user).newEmail;
    if (!address) throw new AccountError('There is no address to confirm: put it in again');
    askToConfirm(req.user, address);
    res.json({ ok: true });
  }));
  router.post('/confirm', route((req, res) => {
    const { user, old } = accounts.confirmEmail(req.body?.token);
    accounts.audit(user, req.ip, 'email address confirmed');
    mail.addressChanged(old, user);
    res.json({ username: user.displayName });
  }));
  // the same answer whether there is such an account or not
  router.post('/forgot', route((req, res) => {
    mailOn();
    if (!asked.take(limitKey(req.ip))) throw new AccountError('Too many tries: wait an hour', 429);
    for (const user of accounts.recoverable(req.body?.who)) {
      if (!resets.take(user.id)) continue;
      mail.reset(user, accounts.startReset(user));
      accounts.audit(user, req.ip, 'new password asked for');
    }
    res.json({ ok: true });
  }));
  router.post('/reset', route(async (req, res) => {
    const user = await accounts.finishReset(req.body?.token, req.body?.password);
    auth.signOut(user.id);
    accounts.audit(user, req.ip, 'new password by mail');
    mail.passwordChanged(user);
    res.json({ username: user.displayName });
  }));

  router.post('/consoles', signedIn, route((req, res) => res.status(201).json(accounts.addKey(req.user, req.body?.name))));
  // the code an Xbox shows
  router.post('/link', signedIn, route((req, res) => {
    if (codes.full(req.user.id)) throw new AccountError('Too many wrong codes: wait 15 minutes', 429);
    try { res.status(201).json(links.accept(req.body?.code, req.user)); }
    catch (e) { if (e.status === 404) codes.add(req.user.id); throw e; }
  }));
  // the code /link shows on Discord: first whose it is, then, when they said yes, it is linked
  const discord = fn => route((req, res) => {
    if (!discordLinks) throw new AccountError('There is nothing here', 404);
    if (codes.full(req.user.id)) throw new AccountError('Too many wrong codes: wait 15 minutes', 429);
    try { res.json(fn(req)); }
    catch (e) { if (e.status === 404) codes.add(req.user.id); throw e; }
  });
  router.post('/discord/look', signedIn, discord(req => discordLinks.look(req.body?.code)));
  router.post('/discord', signedIn, discord(req => discordLinks.accept(req.body?.code, req.user)));
  // or Discord says itself who they are, and we may show what they play
  const playing = fn => route(async (req, res) => {
    if (!presence?.on) throw new AccountError('There is nothing here', 404);
    res.json(await fn(req));
  });
  router.post('/discord/connect', signedIn, playing(req => presence.begin(req.user)));
  router.post('/discord/connected', signedIn, playing(req => presence.finish(req.user, req.body)));
  router.post('/discord/show', signedIn, playing(req => presence.setShow(req.user.id, req.body?.show === true)));
  router.delete('/discord', signedIn, route((req, res) => { discordLinks?.forget(req.user.id); res.json({ ok: true }); }));

  router.post('/consoles/:id', signedIn, route((req, res) => res.json(accounts.renameKey(req.user, req.params.id, req.body?.name))));
  router.delete('/consoles/:id', signedIn, route((req, res) => { accounts.removeKey(req.user, req.params.id); res.json({ ok: true }); }));

  router.delete('/maps/:code', signedIn, route((req, res) => {
    if (!tsfp.removeOwn(req.params.code, req.user.id)) throw new AccountError('No such map of yours', 404);
    res.json({ ok: true });
  }));

  return router;
}
