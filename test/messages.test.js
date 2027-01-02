// Messages, voice messages, events, Gamerscore and achievement pictures: the
// services with a clock of our own, then the website's side over the real server.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { AccountService } from '../src/services/AccountService.js';
import { SocialService, SocialError, helloSeal, sessionKey, upSeal } from '../src/services/SocialService.js';
import { MessageService, RATE, toWav } from '../src/services/MessageService.js';
import { EventService } from '../src/services/EventService.js';
import { GAMES } from '../src/social/games.js';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..'), roots = [];
const folder = () => { const d = mkdtempSync(join(tmpdir(), 'messages-')); roots.push(d); return d; };
after(() => roots.forEach(d => rmSync(d, { recursive: true, force: true })));
const PW = 'correct horse battery', HOUR = 3600_000, DAY = 24 * HOUR;
const speech = seconds => toWav(Buffer.alloc(Math.round(seconds * RATE) * 2, 7));

async function people(...names) {
  const root = folder(), accounts = new AccountService(root), clock = { t: Date.UTC(2027, 0, 1) }, now = () => clock.t;
  const social = new SocialService(root, accounts, now), id = {};
  const messages = social.messages = new MessageService(root, social, now), events = social.events = new EventService(root, social, now);
  accounts.onRemove = x => { social.forget(x); messages.forget(x); events.forget(x); };
  for (const n of names) id[n] = (await accounts.create({ username: n, password: PW })).id;
  const befriend = (a, b) => { social.ask(id[a], b); social.answer(id[b], a, true); };
  const voices = () => (existsSync(messages.dir) ? readdirSync(messages.dir).length : 0);
  return { root, accounts, social, messages, events, clock, id, befriend, voices };
}

test('messages: friends only, unread until read, seen by the other', async () => {
  const { messages, social, id, befriend } = await people('ann', 'bob', 'cat');
  assert.throws(() => messages.text(id.ann, 'bob', 'hi'), { status: 403 });
  befriend('ann', 'bob');
  messages.text(id.ann, 'bob', ' hi \n\t there\u202e 👨‍👩‍👧 ');
  assert.throws(() => messages.text(id.ann, 'bob', ' \n '), SocialError);
  assert.equal(messages.text(id.ann, 'bob', 'x'.repeat(900)).text.length, 500);
  assert.deepEqual([messages.unread(id.ann), messages.unread(id.bob), messages.unread(id.cat)], [0, 2, 0]);
  const t = messages.thread(id.bob, 'ann');
  assert.equal(t.list[0].text, 'hi there 👨‍👩‍👧');
  assert.equal(messages.thread(id.ann, 'bob').seen, 0);
  messages.read(id.bob, 'ann', t.list[0].id);
  assert.equal(messages.unread(id.bob), 1);
  messages.read(id.bob, 'ann', 10 ** 9);
  assert.deepEqual([messages.unread(id.bob), messages.thread(id.ann, 'bob').seen], [0, t.list[1].id]);
  assert.deepEqual(messages.thread(id.cat, 'ann').list, [], 'nothing of others');
  assert.throws(() => messages.remove(id.cat, t.list[0].id), { status: 404 });
  assert.throws(() => messages.remove(id.bob, t.list[0].id), { status: 403 });
  social.block(id.bob, 'ann');
  assert.throws(() => messages.text(id.ann, 'bob', 'hey'), { status: 403 });
});

test('two who write at the same moment: neither message counts as read', async () => {
  const { messages, id, befriend } = await people('ann', 'bob');
  befriend('ann', 'bob');
  const first = messages.text(id.ann, 'bob', 'want to play?');
  messages.text(id.bob, 'ann', 'on my way');            // bob was not told of ann's yet
  assert.deepEqual([messages.unread(id.ann), messages.unread(id.bob)], [1, 1]);
  assert.deepEqual(messages.news(id.bob).map(m => m.text), ['want to play?']);
  assert.equal(messages.thread(id.ann, 'bob').seen, 0);
  messages.read(id.bob, 'ann', first.id);
  assert.deepEqual([messages.unread(id.bob), messages.thread(id.ann, 'bob').seen], [0, first.id]);
});

test('thirty messages a minute, wherever they come from', async () => {
  const { messages, id, befriend, clock } = await people('ann', 'bob');
  befriend('ann', 'bob');
  for (let i = 0; i < 30; i++) messages.text(id.ann, 'bob', 'x');
  assert.throws(() => messages.text(id.ann, 'bob', 'x'), { word: 'slow', status: 429 });
  messages.text(id.bob, 'ann', 'still can');
  clock.t += 61_000;
  messages.text(id.ann, 'bob', 'x');
});

test('a conversation is emptied for one, and goes when both did', async () => {
  const { messages, id, befriend, voices } = await people('ann', 'bob');
  befriend('ann', 'bob');
  messages.text(id.ann, 'bob', 'one');
  messages.voice(id.ann, 'bob', speech(1));
  messages.clear(id.ann, 'bob');
  assert.deepEqual([messages.threads(id.ann).length, messages.thread(id.bob, 'ann').list.length, voices()], [0, 2, 1]);
  messages.clear(id.bob, 'ann');
  assert.equal(voices(), 0);
  messages.text(id.bob, 'ann', 'two');
  assert.deepEqual(messages.thread(id.ann, 'bob').list.map(m => m.text), ['two']);
});

test('voice: one kind of WAV, only for the two, gone after 30 days', async () => {
  const { messages, id, befriend, clock, voices, root, social, accounts } = await people('ann', 'bob', 'cat');
  befriend('ann', 'bob');
  const bad = b => assert.throws(() => messages.voice(id.ann, 'bob', b), SocialError);
  bad(Buffer.from('<script>'.repeat(20))); bad({}); bad(speech(0.2)); bad(speech(61)); bad(speech(2).subarray(0, 5000));
  const stereo = speech(2); stereo.writeUInt16LE(2, 22); bad(stereo);
  // what else is in the file stays behind
  const extra = Buffer.concat([speech(2).subarray(0, 36), Buffer.from('LIST\x04\x00\x00\x00evil', 'latin1'), speech(2).subarray(36)]);
  const m = messages.voice(id.ann, 'bob', extra), kept = readFileSync(messages.file(id.bob, m.id));
  assert.equal(m.voice, 2);
  assert.ok(kept.equals(speech(2)));
  assert.throws(() => messages.file(id.cat, m.id), { status: 404 });
  messages.flush();
  assert.equal(new MessageService(root, social, () => clock.t).thread(id.bob, 'ann').list[0].voice, 2, 'after a restart');
  clock.t += 31 * DAY; messages.tidy();
  assert.deepEqual([voices(), messages.thread(id.bob, 'ann').list], [0, []]);
  messages.voice(id.ann, 'bob', speech(1));
  accounts.remove(accounts.user(id.ann));
  assert.deepEqual([voices(), messages.threads(id.bob)], [0, []]);
});

test('reports: staff get that one message, also when it is deleted meanwhile', async () => {
  const { messages, id, befriend, voices } = await people('ann', 'bob', 'cat');
  befriend('ann', 'bob');
  const text = messages.text(id.ann, 'bob', 'bad'), voice = messages.voice(id.ann, 'bob', speech(1));
  messages.text(id.ann, 'bob', 'private');
  assert.throws(() => messages.report(id.ann, text.id, ''), SocialError);
  assert.throws(() => messages.report(id.cat, text.id, ''), { status: 404 });
  messages.report(id.bob, text.id, 'rude'); messages.report(id.bob, text.id, 'again'); messages.report(id.bob, voice.id, '');
  assert.deepEqual(messages.reports().map(r => [r.from, r.by, r.text, r.voice, r.why]), [['ann', 'bob', 'bad', undefined, 'rude'], ['ann', 'bob', undefined, 1, '']]);
  messages.remove(id.ann, voice.id);
  assert.ok(existsSync(messages.reportFile(voice.id)));
  messages.settle(voice.id, false); messages.settle(text.id, true);
  assert.deepEqual([voices(), messages.reports(), messages.thread(id.bob, 'ann').list.map(m => m.text)], [0, [], ['private']]);
});

test('events: who sees them, who comes, and when they are over', async () => {
  const { events, social, accounts, id, befriend, clock } = await people('ann', 'bob', 'cat');
  befriend('ann', 'bob');
  const good = { title: 'Friday night', game: 'bruteforce', at: clock.t + 2 * HOUR, minutes: 120, who: 'friends' };
  for (const x of [{ title: 'a' }, { game: 'nope' }, { game: 'constructor', gameName: '' }, { at: clock.t - HOUR }, { at: clock.t + 100 * DAY }, { at: 'soon' }, { minutes: 5 }]) assert.throws(() => events.create(id.ann, { ...good, ...x }), SocialError, JSON.stringify(x));
  const e = events.create(id.ann, good), open = events.create(id.ann, { ...good, title: 'For all', game: '', gameName: 'Halo 2', who: 'all' });
  assert.deepEqual([null, id.ann, id.bob, id.cat].map(x => events.list(x).length), [1, 2, 2, 1]);
  assert.deepEqual(events.list(null)[0].people, [], 'no names for a stranger');
  assert.equal(open.gameName, 'Halo 2');
  assert.throws(() => events.answer(id.cat, e.id, true), { status: 404 });
  assert.deepEqual(events.answer(id.bob, e.id, true).people, ['ann', 'bob']);
  assert.equal(events.answer(id.bob, e.id, false).count, 1);
  events.answer(id.bob, e.id, true);
  assert.throws(() => events.cancel(id.bob, e.id), { status: 403 });
  assert.deepEqual(events.soon(id.bob), []);
  clock.t += 90 * 60_000;
  assert.deepEqual(events.soon(id.bob).map(x => [x.title, x.minutes, x.game]), [['Friday night', 30, 'Brute Force DX']]);
  social.block(id.cat, 'ann');
  assert.equal(events.list(id.cat).length, 0);
  clock.t += 4 * HOUR;
  assert.throws(() => events.answer(id.bob, e.id, false), { status: 409 });
  events.cancel(id.cat, open.id, true);
  clock.t += 8 * DAY;
  assert.deepEqual(events.list(id.ann), []);
  events.create(id.ann, { ...good, at: clock.t + HOUR });
  accounts.remove(accounts.user(id.ann));
  assert.deepEqual(events.data.events, []);
});

test('Gamerscore, how far, and how many have it', async () => {
  const { social, id } = await people('ann', 'bob');
  const p = social._player(id.ann, 'bruteforce'), q = social._player(id.bob, 'bruteforce');
  Object.assign(p, { matches: 3, awards: { first: 5, sharp: 6 }, totals: { kills: 40 }, won: { mission: { 1: 1, 2: 1 } } });
  Object.assign(q, { matches: 1, awards: { first: 7 } });
  assert.deepEqual(social.scores(), [{ name: 'ann', score: 30, awards: 2 }, { name: 'bob', score: 10, awards: 1 }]);
  const [g] = social.achievements(id.ann), of = k => g.awards.find(a => a.id === k);
  assert.deepEqual([g.mine, g.points, g.players, of('first').have, of('sharp').have], [30, 1000, 2, 100, 50]);
  assert.deepEqual([of('hundred').progress, of('tour').progress, of('clean').progress, of('first').progress], [[40, 100], [2, 9], null, undefined]);
  assert.equal(social.achievements()[0].awards[0].progress, undefined);
  social.setSettings(id.ann, { boards: false });
  assert.deepEqual(social.scores().map(r => r.name), ['bob']);
});

test('every achievement has a picture of ours', () => {
  for (const [g, { awards }] of Object.entries(GAMES)) for (const a of Object.keys(awards)) assert.ok(existsSync(join(repo, 'site/players/icons', g, a + '.svg')), `${g}/${a}`);
  // a browser draws nothing at all when a tag has the same attribute twice
  for (const [g, { awards }] of Object.entries(GAMES)) for (const a of Object.keys(awards)) for (const [tag] of readFileSync(join(repo, 'site/players/icons', g, a + '.svg'), 'utf8').matchAll(/<[a-z][^>]*>/gi)) {
    const names = [...tag.matchAll(/\s([\w:-]+)=/g)].map(m => m[1]);
    assert.equal(new Set(names).size, names.length, `${g}/${a}: ${tag}`);
  }
});

test('a console: hears of messages and events only when it asks, and can answer', async () => {
  const { accounts, social, messages, events, id, befriend, clock } = await people('ann', 'bob');
  befriend('ann', 'bob');
  const code = accounts.addKey(accounts.user(id.bob), 'Xbox').code.replaceAll('-', ''), secret = code.slice(4), nonce = 'ab'.repeat(16);
  const hello = `hello\t${code.slice(0, 4)}\t${nonce}\t${'cd'.repeat(32)}\tbruteforce\t1`;
  const [, sid, ours] = social.hello(`${hello}\nseal\t${helloSeal(secret, hello)}\n`).split('\n')[0].split('\t'), key = sessionKey(secret, nonce, ours);
  let n = 0;
  const turn = (...lines) => { const t = [`${sid}\t${++n}`, ...lines, ''].join('\n'); return social.turn(`${t}seal\t${upSeal(key, t)}\n`).split('\n').map(l => l.split('\t')); };
  const m = messages.text(id.ann, 'bob', 'hello there'), v = messages.voice(id.ann, 'bob', speech(3));
  const e = events.create(id.bob, { title: 'Tonight', game: 'bruteforce', at: clock.t + 10 * 60_000, minutes: 60 });
  const words = a => a.map(l => l[0]);
  assert.ok(!words(turn('at\tmenu\t\t0')).some(w => ['unread', 'note', 'event'].includes(w)), 'a game that does not know them');
  const a = turn('mail');
  assert.deepEqual(a.filter(l => ['unread', 'note', 'event'].includes(l[0])), [['unread', '2'], ['note', String(m.id), 'ann', 'text', 'hello there'], ['note', String(v.id), 'ann', 'voice', '3'], ['event', e.id, 'Tonight', '10', 'Brute Force DX']]);
  assert.deepEqual(turn('say\tann\ton my way', `read\tann\t${v.id}`).filter(l => ['done', 'unread'].includes(l[0])), [['done', 'say', 'ann', 'sent'], ['unread', '0']]);
  assert.equal(messages.thread(id.ann, 'bob').list.at(-1).text, 'on my way');
  assert.equal(turn('say\tnobody\thi').find(l => l[0] === 'error')[1], 'name');
  // the longest there can be still fits a console
  for (let i = 0; i < 5; i++) messages.text(id.ann, 'bob', '\u{1F600}'.repeat(500));
  assert.ok(Buffer.byteLength(turn().map(l => l.join('\t')).join('\n')) <= 4096);
});

test('over the real server: pages, voices, live lines, staff only', async t => {
  const data = folder(), port = 20000 + Math.floor(Math.random() * 20000), base = `http://127.0.0.1:${port}/api`;
  const child = spawn(process.execPath, ['src/index.js'], { cwd: repo, env: { ...process.env, STORE_DIR: data, PORT: port, LISTEN: '127.0.0.1', NO_BROWSER: '1', ADMIN_PASSWORD: 'x'.repeat(12), GITHUB_API: 'http://127.0.0.1:1' } });
  let log = ''; child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
  try {
    for (let i = 0; ; i++) {
      if (await fetch(base + '/social/v1/games').then(r => r.ok, () => false)) break;
      if (i > 100) throw new Error(log);
      await new Promise(r => setTimeout(r, 100));
    }
    const asker = cookie => async (path, body, type = 'application/json') => fetch(base + '/social/v1' + path, { method: body ? 'POST' : 'GET', headers: { cookie, ...(body && { 'Content-Type': type }) }, body: type === 'application/json' ? body && JSON.stringify(body) : body });
    const member = async name => {
      const r = await fetch(base + '/account/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: name, password: PW }) });
      return asker(r.headers.get('set-cookie').split(';')[0]);
    };
    const made = await fetch(`http://127.0.0.1:${port}/admin/setup`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ current: 'x'.repeat(12), username: 'boss', password: PW }) });
    const ann = await member('ann'), bob = await member('bob'), nobody = asker('');
    await ann('/friends', { name: 'bob', what: 'ask' });
    assert.deepEqual([(await (await bob('/unread')).json()).count, (await (await nobody('/unread')).json()).count], [1, 0]);
    await bob('/friends', { name: 'ann', what: 'yes' });
    assert.equal((await nobody('/live')).status, 204);
    assert.equal((await ann('/messages', { name: 'bob', text: 'hi' })).status, 200);
    assert.equal((await ann('/messages', { name: 'bob', text: 'hi' }, 'text/plain').catch(() => ({ status: 415 }))).status, 415);
    const sent = await ann('/voice/bob', speech(2), 'audio/wav');
    assert.equal(sent.status, 200, await sent.clone().text());
    const { id } = await sent.json();
    assert.equal((await nobody('/voice/bob', speech(2), 'audio/wav')).status, 401);
    assert.equal((await ann('/voice/bob', speech(80), 'audio/wav')).status, 413);
    assert.equal((await ann('/voice/bob', Buffer.from('nonsense'), 'audio/wav')).status, 400);
    const heard = await bob('/voice/' + id);
    assert.deepEqual([heard.status, heard.headers.get('content-type'), heard.headers.get('cache-control'), (await heard.arrayBuffer()).byteLength], [200, 'audio/wav', 'no-store', 44 + 4 * RATE]);
    assert.equal((await nobody('/voice/' + id)).status, 401);
    assert.deepEqual((await (await bob('/threads')).json()).map(t => [t.name, t.unread, t.last.voice]), [['ann', 2, 2]]);
    assert.equal((await bob('/messages/report', { id, why: 'loud' })).status, 200);
    for (const path of ['/staff/reports', '/staff/voice/' + id]) assert.equal((await bob(path)).status, 403);
    const picture = await sharp({ create: { width: 300, height: 200, channels: 3, background: '#f00' } }).png().toBuffer();
    assert.equal((await bob('/staff/icons/bruteforce/first', picture, 'image/png')).status, 403);
    assert.equal((await nobody('/staff/icons/bruteforce/first', picture, 'image/png')).status, 403);
    // (the public copy of the social part has no admin panel, so nobody can be staff there)
    await t.test('staff', { skip: made.status === 404 && 'no admin panel here' }, async () => {
      assert.ok(made.headers.get('set-cookie') && made.status < 400, `no owner: ${made.status} ${made.headers.get('location')}`);
      const boss = asker(made.headers.get('set-cookie').split(';')[0]);
      assert.equal((await (await boss('/staff/reports')).json()).length, 1);
      assert.equal((await boss('/staff/voice/' + id)).status, 200);
      const { icon } = await (await boss('/staff/icons/bruteforce/first', picture, 'image/png')).json();
      const got = await fetch(`http://127.0.0.1:${port}${icon}`);
      assert.deepEqual([got.status, got.headers.get('content-type')], [200, 'image/webp']);
      assert.match(got.headers.get('cache-control'), /immutable/);
      assert.equal((await boss('/staff/icons/bruteforce/first', Buffer.from('<svg onload="x"/>'), 'image/png')).status, 400);
      assert.equal((await boss('/staff/icons/bruteforce/constructor', picture, 'image/png')).status, 404);
      assert.equal((await (await boss('/staff/icons/reset', { game: 'bruteforce', award: 'first' })).json()).icon.split('?')[0], '/players/icons/bruteforce/first.svg');
      assert.deepEqual(await (await boss('/staff/reports', { id, remove: true })).json(), []);
    });
    const e = await (await ann('/events', { title: 'Tonight', game: 'timesplitters', at: Date.now() + HOUR, minutes: 60, who: 'all' })).json();
    assert.equal((await (await bob('/events/answer', { id: e.id, going: true })).json()).count, 2);
    assert.equal((await bob('/events/cancel', { id: e.id })).status, 403);
    assert.equal((await (await nobody('/events')).json()).length, 1);
    assert.deepEqual(await (await nobody('/gamerscore')).json(), []);
    // a line when something changes
    const page = await bob('/live'), read = page.body.getReader();
    let text = '';
    setTimeout(() => ann('/messages', { name: 'bob', text: 'now' }), 50);
    while (!text.includes('data: messages')) { const { value, done } = await read.read(); if (done) break; text += Buffer.from(value); }
    assert.match(text, /data: messages/);
    await read.cancel();
  } finally { await new Promise(r => { child.on('close', r); child.kill(); }); }
});
