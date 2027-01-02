// /api/tsfp/v1: what the game talks to, over plain HTTP, and the website's
// list. Text answers are UTF-8, one map a line, tab-separated; new columns
// only ever go at the end.
//
//   GET  /maps?sort=new|top|name&q=&page=&mode=1..14&tile=&story=0|1
//   GET  /maps/CODE          the map
//   GET  /maps/CODE/info     its line, and its text as one more column
//   POST /maps               the map as the body            -> code, state
//        X-Tsfp-Author       a name
//        X-Tsfp-Owner        64 hex digits, a key made for this map only
//        X-Tsfp-Key, X-Tsfp-Sign   a console's member account (docs/TSFP-MAPS.md)
//   POST /maps/CODE/vote     body "+1" or "-1", X-Tsfp-Voter: 64 hex digits
//   POST /maps/CODE/report
//   POST /maps/CODE/delete   X-Tsfp-Owner
//   GET  /web/maps           the list as JSON
// Errors: a status, and "error<TAB>word<TAB>message".

import express, { Router } from 'express';
import { createHash } from 'crypto';
import { MAP_SIZE, CODE, TsfpError, clean } from '../services/TsfpService.js';
import { Limiter, limitKey } from '../services/Limiter.js';

const HOUR = 60 * 60 * 1000;
const KEY = /^[0-9a-f]{64}$/i;
const COLUMNS = ['code', 'name', 'author', 'size', 'sha256', 'up', 'down', 'downloads', 'created', 'flags', 'story', 'modes', 'tileset'];

export default function tsfpRouter(tsfp, accounts, discord) {
  const router = Router();
  const limits = {
    ask: new Limiter(120, 60_000), upload: new Limiter(10, 24 * HOUR), attempt: new Limiter(30, HOUR),
    wrong: new Limiter(30, HOUR), vote: new Limiter(60, HOUR), report: new Limiter(10, 24 * HOUR), download: new Limiter(200, HOUR),
  };
  const take = (req, name) => {
    if (!limits[name].take(limitKey(req.ip))) throw new TsfpError('slow', 'Too many at once: wait a while', 429);
  };
  const text = (res, status, body) => res.status(status).type('text/plain; charset=utf-8').send(body);
  const sorry = (res, e) => {
    if (!(e instanceof TsfpError)) { console.error('[tsfp]', e); e = new TsfpError('server', 'Something went wrong here', 500); }
    text(res, e.status, `error\t${e.word}\t${clean(e.message, 120)}\n`);
  };
  const route = fn => (req, res) => { try { fn(req, res); } catch (e) { sorry(res, e); } };
  const line = m => {
    const v = tsfp.view(m);
    // flags: 1 made by a member of the site
    return [v.code, v.name, v.author, v.size, v.sha256, v.up, v.down, v.downloads, v.created, v.member ? 1 : 0, v.story ? 1 : 0, v.modes, v.tileSet].join('\t');
  };
  function find(req) {
    if (limits.wrong.full(limitKey(req.ip))) throw new TsfpError('slow', 'Too many wrong codes: wait a while', 429);
    const code = String(req.params.code).toUpperCase();
    const m = CODE.test(code) ? tsfp.get(code) : null;
    if (!m) { limits.wrong.add(limitKey(req.ip)); throw new TsfpError('code', 'No map with that code', 404); }
    return m;
  }

  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try { take(req, 'ask'); next(); } catch (e) { sorry(res, e); }
  });

  router.get('/maps', route((req, res) => {
    const r = tsfp.list(req.query);
    res.setHeader('X-Total', String(r.total));
    text(res, 200, ['# tsfp maps v1', '# ' + COLUMNS.join('\t'), ...r.maps.map(line)].join('\n') + '\n');
  }));
  router.get('/web/maps', route((req, res) => {
    const r = tsfp.list(req.query, 24);
    res.setHeader('Cache-Control', 'no-cache');   // kept, but asked for each time: the same list is not sent twice
    res.json({ ...r, maps: r.maps.map(m => tsfp.view(m)) });
  }));

  router.get('/maps/:code/info', route((req, res) => {
    const m = find(req);
    text(res, 200, `${line(m)}\t${m.text}\n`);
  }));
  router.get('/maps/:code', route((req, res) => {
    const m = find(req);
    if (req.method === 'GET') take(req, 'download');
    const data = tsfp.read(m, req.method === 'GET');
    // a browser may keep it, but asks each time: a download counts, and a removed map is gone
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('ETag', `"${m.sha256}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${m.code}.map"`);
    res.type('application/octet-stream').send(data);
  }));

  // the size and the limits are looked at before the body is read
  router.post('/maps', (req, res, next) => {
    try {
      if (Number(req.headers['content-length']) !== MAP_SIZE) throw new TsfpError('size', `A map is ${MAP_SIZE} bytes`, 413);
      if (limits.upload.full(limitKey(req.ip))) throw new TsfpError('slow', 'Ten maps a day: more tomorrow', 429);
      take(req, 'attempt');
      next();
    } catch (e) { sorry(res, e); }
  }, express.raw({ type: () => true, limit: MAP_SIZE, inflate: false }), route((req, res) => {
    if (!Buffer.isBuffer(req.body)) throw new TsfpError('size', 'Send the map as application/octet-stream');
    const ownerKey = req.headers['x-tsfp-owner'] ?? '';
    if (!KEY.test(ownerKey)) throw new TsfpError('key', 'X-Tsfp-Owner is missing');
    let member = null;
    if (req.headers['x-tsfp-key']) {
      const hash = createHash('sha256').update(req.body).digest('hex');
      member = accounts.signer(String(req.headers['x-tsfp-key']).toUpperCase(), req.headers['x-tsfp-sign'], hash);
      if (!member) throw new TsfpError('account', 'This console is not linked to an account any more', 401);
    }
    // header bytes reach us as latin1; the game writes UTF-8
    const author = Buffer.from(String(req.headers['x-tsfp-author'] ?? ''), 'latin1').toString('utf8');
    const { map, isNew } = tsfp.add(req.body, {
      author: member?.displayName ?? author, ownerKey: ownerKey.toLowerCase(), userId: member?.id ?? null, ip: limitKey(req.ip),
    });
    if (isNew) { limits.upload.add(limitKey(req.ip)); discord?.mapSent(map); }
    text(res, isNew ? 201 : 200, `${map.code}\t${map.state}\n`);
  }));

  router.post('/maps/:code/vote', express.text({ type: () => true, limit: 16 }), route((req, res) => {
    take(req, 'vote');
    const m = find(req);
    const v = { '+1': 1, 1: 1, '-1': -1 }[String(req.body ?? '').trim()];
    if (!v) throw new TsfpError('vote', 'A vote is +1 or -1');
    if (!KEY.test(req.headers['x-tsfp-voter'] ?? '')) throw new TsfpError('key', 'X-Tsfp-Voter is missing');
    tsfp.vote(m, req.headers['x-tsfp-voter'].toLowerCase(), limitKey(req.ip), v);
    const { up, down } = tsfp.view(m);
    text(res, 200, `${up}\t${down}\n`);
  }));
  router.post('/maps/:code/report', route((req, res) => {
    take(req, 'report');
    tsfp.report(find(req), limitKey(req.ip));
    text(res, 200, 'ok\n');
  }));
  router.post('/maps/:code/delete', route((req, res) => {
    const m = find(req);
    const key = req.headers['x-tsfp-owner'] ?? '';
    if (!KEY.test(key) || !tsfp.owns(m, key.toLowerCase())) {
      limits.wrong.add(limitKey(req.ip));
      throw new TsfpError('key', 'Only the console that sent it can delete it', 403);
    }
    tsfp.remove(m, false);
    text(res, 200, 'ok\n');
  }));

  router.use((_req, res) => sorry(res, new TsfpError('path', 'There is nothing here', 404)));
  // the body readers' own errors, in the same shape
  router.use((err, _req, res, _next) => sorry(res, new TsfpError('body', 'That could not be read', err.status ?? 400)));
  return router;
}

/** /api/admin/tsfp, behind the guard */
export function adminTsfpRouter(tsfp) {
  const router = Router();
  router.get('/', (req, res) => {
    const count = state => tsfp.data.maps.filter(m => m.state === state).length;
    const state = ['pending', 'listed', 'unlisted', 'removed'].includes(req.query.state) ? req.query.state : 'pending';
    const r = tsfp.list({ ...req.query, state }, 50);
    res.json({
      open: !!tsfp.validate, state, total: r.total, page: r.page, pages: r.pages,
      counts: Object.fromEntries(['pending', 'listed', 'unlisted', 'removed'].map(s => [s, count(s)])),
      maps: r.maps.map(m => ({ ...tsfp.view(m), reports: m.reports.length })),
    });
  });
  router.get('/:code/file', (req, res) => {
    const m = tsfp.get(req.params.code);
    if (!m) return res.status(404).json({ message: 'No such map' });
    res.setHeader('Content-Disposition', `attachment; filename="${m.code}.map"`);
    res.type('application/octet-stream').send(tsfp.read(m, false));
  });
  router.post('/:code/:action', (req, res) => {
    const m = tsfp.get(req.params.code);
    if (!m) return res.status(404).json({ message: 'No such map' });
    const { action } = req.params;
    if (action === 'list') tsfp.setState(m, 'listed');
    else if (action === 'unlist') tsfp.setState(m, 'unlisted');
    else if (action === 'remove') tsfp.remove(m, true);
    else return res.status(400).json({ message: 'Unknown action' });
    req.auditDetail = `${m.code} ${m.name}`;
    res.json({ ok: true });
  });
  return router;
}
