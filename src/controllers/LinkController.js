// /api/link/v1: what a console asks when it wants to be linked (LinkService,
// LINKING.md in github.com/JizzyRivers/xboxgames-online). Text like /api/tsfp/v1: tab-separated, errors are a status
// and "error<TAB>word<TAB>message".

import express, { Router } from 'express';
import { Limiter, limitKey } from '../services/Limiter.js';

export default function linkRouter(links) {
  const router = Router();
  const starts = new Limiter(20, 60 * 60 * 1000), asks = new Limiter(120, 60_000);
  const text = (res, status, body) => res.status(status).set('Cache-Control', 'no-store').type('text/plain; charset=utf-8').send(body + '\n');
  const sorry = (res, e) => {
    if (!e.status) console.error('[link]', e);
    const word = { 404: 'code', 429: 'slow', 503: 'full' }[e.status] ?? (e.status ? 'key' : 'server');
    text(res, e.status ?? 500, `error\t${word}\t${e.status ? e.message : 'Something went wrong here'}`);
  };
  const slow = res => text(res, 429, 'error\tslow\tToo many at once: wait a while');

  router.use((req, res, next) => (asks.take(limitKey(req.ip)) ? next() : slow(res)));
  router.get('/key', (_req, res) => text(res, 200, links.public.toString('hex')));
  router.post('/start', express.text({ type: () => true, limit: 256 }), (req, res) => {
    if (!starts.take(limitKey(req.ip))) return slow(res);
    const [key, name] = String(typeof req.body === 'string' ? req.body : '').trim().split('\t');
    try { text(res, 201, links.start(key, name)); } catch (e) { sorry(res, e); }
  });
  router.get('/poll/:ticket', (req, res) => {
    try { text(res, 200, links.poll(req.params.ticket)); } catch (e) { sorry(res, e); }
  });
  router.use((_req, res) => text(res, 404, 'error\tpath\tThere is nothing here'));
  router.use((err, _req, res, _next) => text(res, err.status ?? 400, 'error\tkey\tThat could not be read'));
  return router;
}
