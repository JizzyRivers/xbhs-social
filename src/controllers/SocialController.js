// /api/social/v1: hello and turn are for the games, over plain HTTP and sealed
// with the console's key (docs/SOCIAL.md); the rest is JSON for the website.

import express, { Router } from 'express';
import { SocialError } from '../services/SocialService.js';
import { requireSafeLine } from '../middleware/adminAuth.js';
import { Limiter, limitKey } from '../services/Limiter.js';
import { GAMES } from '../social/games.js';
import { MAX_VOICE } from '../services/MessageService.js';
import { MAX_ICON } from '../services/IconService.js';
import { clean } from '../services/TsfpService.js';

export default function socialRouter(social, auth, icons, accounts) {
  const { messages, events } = social;
  const router = Router();
  const HOUR = 60 * 60 * 1000;
  const hellos = new Limiter(60, HOUR), turns = new Limiter(240, 60_000), wrong = new Limiter(30, HOUR), reads = new Limiter(240, 60_000), faces = new Limiter(240, 60_000), asks = new Limiter(30, HOUR);
  const voices = new Limiter(60, HOUR), plans = new Limiter(20, 24 * HOUR), reports = new Limiter(20, 24 * HOUR);
  const text = (res, status, body) => res.status(status).type('text/plain; charset=utf-8').send(body);
  const word = (res, e) => {
    if (!(e instanceof SocialError)) { console.error('[social]', e); e = new SocialError('server', 'Something went wrong here', 500); }
    text(res, e.status, `error\t${e.word}\t${clean(e.message, 80)}\n`);
  };
  const slow = () => new SocialError('slow', 'Too many at once: wait a while', 429);
  router.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

  const game = (path, limit, fn) => router.post(path, express.text({ type: () => true, limit: 4096 }), (req, res) => {
    const ip = limitKey(req.ip);
    try {
      if (!limit.take(ip) || wrong.full(ip)) throw slow();
      if (typeof req.body !== 'string') throw new SocialError('body', 'That could not be read');
      text(res, 200, fn(req.body));
    } catch (e) {
      if (e.word === 'account') wrong.add(ip);
      word(res, e);
    }
  });
  game('/hello', hellos, b => social.hello(b));
  game('/turn', turns, b => social.turn(b));
  // one of the pictures from the `look` lines. No secret, so without a seal: its id says whether it arrived whole
  game('/face', faces, b => { if (!social.faces) throw new SocialError('path', 'There is nothing here', 404); return social.faces.text(b); });

  // ── The website ────────────────────────────────────────────────────────────
  const web = (fn, member = false) => async (req, res) => {
    try {
      if (!reads.take(limitKey(req.ip))) throw slow();
      const user = auth.sessionUser(req);
      if (member && !user) throw new SocialError('account', 'Sign in first', 401);
      const answer = await fn(req, user, res);
      if (!res.headersSent) res.json(answer ?? {});
    } catch (e) {
      if (!(e instanceof SocialError)) console.error('[social]', e);
      res.status(e instanceof SocialError ? e.status : 500).json({ message: e instanceof SocialError ? e.message : 'Something went wrong' });
    }
  };
  // (from our own pages only: another site's form cannot send JSON)
  const ours = [requireSafeLine, (req, res, next) => (/^application\/json\b/i.test(req.headers['content-type'] ?? '') ? next() : res.status(415).json({ message: 'JSON only' }))];

  router.get('/games', web(() => Object.entries(GAMES).map(([id, g]) => ({
    id, name: g.name, modes: g.modes, maps: g.maps ?? {}, boards: Object.entries(g.boards).map(([key, b]) => ({ id: key, name: b.name, maps: b.best ? social.maps(id, key) : null })),
    awards: Object.entries(g.awards).map(([key, [title, words, points]]) => ({ id: key, title, words, points, icon: icons.url(id, key) })),
  }))));
  router.get('/boards/:game/:board', web(req => social.board(req.params.game, req.params.board, String(req.query.map ?? ''))));
  router.get('/players/:name', web((req, user) => social.profile(req.params.name, user?.id)));
  router.get('/online', web(() => social.online()));
  router.get('/news', web(() => social.news()));
  router.get('/gamerscore', web(() => social.scores()));
  router.get('/achievements', web((_req, user) => social.achievements(user?.id)));
  router.get('/icons/:game/:award/:mark', web((req, _user, res) => {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.type('image/webp').sendFile(icons.file(req.params.game, req.params.award), { cacheControl: false });
    return new Promise(done => res.on('close', done));
  }));
  const boss = user => accounts.can(user, 'social.manage');
  const mine = user => ({ ...social.mine(user.id), unread: messages.unread(user.id), staff: boss(user) });
  router.get('/me', web((_req, user) => mine(user), true));
  // what the menu shows on every page: nobody signed in has nothing waiting
  router.get('/unread', web((_req, user) => ({ count: user ? messages.unread(user.id) + social.asksTo(user.id).length : 0 })));

  // a line whenever something changed; the page then asks for it as usual
  router.get('/live', (req, res) => {
    const user = auth.sessionUser(req);
    const stop = user && social.watch(user.id, what => res.write(`data: ${what}\n\n`));
    if (!stop) return res.status(204).end();       // (tells the browser not to try again)
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    res.write(': hello\n\n');
    const beat = setInterval(() => res.write(': \n\n'), 25_000), end = setTimeout(() => res.end(), HOUR);
    res.on('close', () => { clearInterval(beat); clearTimeout(end); stop(); });
  });
  router.post('/settings', ours, web((req, user) => social.setSettings(user.id, req.body ?? {}), true));
  router.post('/friends', ours, web((req, user) => {
    const { name, what } = req.body ?? {};
    if (what === 'ask' && !asks.take(user.id)) throw slow();
    const to = { ask: () => social.ask(user.id, name), yes: () => social.answer(user.id, name, true), no: () => social.answer(user.id, name, false), drop: () => social.drop(user.id, name), block: () => social.block(user.id, name), unblock: () => social.unblock(user.id, name) };
    if (typeof name !== 'string' || !Object.hasOwn(to, String(what))) throw new SocialError('body', 'That could not be read');
    return { state: to[what](), ...mine(user) };
  }, true));

  // ── Dukes, the season, the locker ──────────────────────────────────────────
  const rewards = fn => web((req, user) => {
    if (!social.rewards) throw new SocialError('path', 'There is nothing here', 404);
    fn?.(req.body ?? {}, user.id);
    return social.rewards.mine(user.id);
  }, true);
  router.get('/rewards', rewards());
  router.post('/rewards/buy', ours, rewards((b, id) => social.rewards.buy(id, b.item)));
  router.post('/rewards/wear', ours, rewards((b, id) => social.rewards.wear(id, b.kind, b.item ?? null)));
  router.post('/rewards/season', ours, rewards((b, id) => social.rewards.choose(id, b.season ?? null)));

  // ── Messages ───────────────────────────────────────────────────────────────
  const sound = (res, path) => {
    // (private: neither Cloudflare nor a shared computer keeps it)
    res.setHeader('Content-Type', 'audio/wav');
    return new Promise(done => { res.on('close', done); res.sendFile(path, { cacheControl: false, dotfiles: 'allow' }, () => done()); });
  };
  const id = req => Number(req.body?.id ?? req.params.id);
  router.get('/threads', web((_req, user) => messages.threads(user.id), true));
  router.get('/threads/:name', web((req, user) => messages.thread(user.id, req.params.name, Number(req.query.before) || undefined), true));
  router.get('/voice/:id', web((req, user, res) => sound(res, messages.file(user.id, id(req))), true));
  router.post('/messages', ours, web((req, user) => messages.text(user.id, req.body?.name, req.body?.text), true));
  const signedIn = (req, res, next) => (auth.sessionUser(req) ? next() : res.status(401).json({ message: 'Sign in first' }));
  router.post('/voice/:name', requireSafeLine, signedIn, express.raw({ type: 'audio/wav', limit: MAX_VOICE }), web((req, user) => {
    if (!voices.take(user.id)) throw slow();
    return messages.voice(user.id, req.params.name, req.body);
  }, true));
  router.post('/messages/read', ours, web((req, user) => { messages.read(user.id, req.body?.name, req.body?.id); return { unread: messages.unread(user.id) }; }, true));
  router.post('/messages/delete', ours, web((req, user) => messages.remove(user.id, id(req)), true));
  router.post('/messages/clear', ours, web((req, user) => messages.clear(user.id, req.body?.name), true));
  router.post('/messages/report', ours, web((req, user) => {
    if (!reports.take(user.id)) throw slow();
    messages.report(user.id, id(req), req.body?.why);
  }, true));

  // ── Events ─────────────────────────────────────────────────────────────────
  router.get('/events', web((_req, user) => events.list(user?.id)));
  router.post('/events', ours, web((req, user) => {
    if (!plans.take(user.id)) throw slow();
    return events.create(user.id, req.body ?? {});
  }, true));
  router.post('/events/answer', ours, web((req, user) => events.answer(user.id, req.body?.id, req.body?.going === true), true));
  router.post('/events/cancel', ours, web((req, user) => {
    const own = events.data.events.find(e => e.id === req.body?.id)?.by === user.id;
    const title = events.cancel(user.id, req.body?.id, boss(user));
    if (!own) accounts.audit(user, req.ip, 'event called off', title);
  }, true));

  // ── Looking for a game ─────────────────────────────────────────────────────
  const looking = fn => web((req, user) => {
    if (!social.looking) throw new SocialError('path', 'There is nothing here', 404);
    return fn(req.body ?? {}, user.id);
  }, true);
  router.get('/looking', web((_req, user) => { if (!social.looking) throw new SocialError('path', 'There is nothing here', 404); return social.looking.view(user?.id); }));
  router.post('/looking', ours, looking((b, id) => { if (!plans.take(id)) throw slow(); return social.looking.look(id, b); }));
  router.post('/looking/stop', ours, looking((_b, id) => social.looking.end(id)));
  router.post('/looking/auto', ours, looking((b, id) => social.looking.setAuto(id, b.on === true)));
  router.post('/looking/in', ours, looking((b, id) => { if (!asks.take(id)) throw slow(); return { said: social.looking.reach(id, b.id) }; }));

  // ── Staff ──────────────────────────────────────────────────────────────────
  const staff = fn => web((req, user, res) => {
    if (!boss(user)) throw new SocialError('account', 'Your role does not allow that', 403);
    return fn(req, user, res);
  }, true);
  const staffOnly = (req, res, next) => (boss(auth.sessionUser(req)) ? next() : res.status(403).json({ message: 'Your role does not allow that' }));
  router.get('/staff/reports', staff(() => messages.reports()));
  router.get('/staff/voice/:id', staff((req, _user, res) => sound(res, messages.reportFile(id(req)))));
  router.post('/staff/reports', ours, staff((req, user) => {
    const from = messages.settle(id(req), req.body?.remove === true);
    accounts.audit(user, req.ip, req.body?.remove === true ? 'reported message removed' : 'reported message left', `from ${from}`);
    return messages.reports();
  }));
  router.post('/staff/icons/:game/:award', requireSafeLine, staffOnly, express.raw({ type: ['image/png', 'image/jpeg', 'image/gif', 'image/webp'], limit: MAX_ICON }), staff(async (req, user) => {
    const { game: g, award } = req.params;
    if (!Buffer.isBuffer(req.body)) throw new SocialError('icon', 'A PNG, JPG, GIF or WebP picture, please');
    const icon = await icons.put(g, award, req.body);
    accounts.audit(user, req.ip, 'achievement picture', `${g} ${award}`);
    return { icon };
  }));
  router.post('/staff/icons/reset', ours, staff((req, user) => {
    const icon = icons.remove(req.body?.game, req.body?.award);
    accounts.audit(user, req.ip, 'achievement picture back to ours', `${req.body.game} ${req.body.award}`);
    return { icon };
  }));
  router.use((_req, res) => word(res, new SocialError('path', 'There is nothing here', 404)));
  router.use((err, req, res, next) => (/^\/(voice|staff)\//.test(req.path) ? res.status(err.status ?? 400).json({ message: err.status === 413 ? 'That file is too big' : 'That could not be read' }) : next(err)));
  router.use((err, _req, res, _next) => word(res, new SocialError('body', 'That could not be read', err.status ?? 400)));
  return router;
}
