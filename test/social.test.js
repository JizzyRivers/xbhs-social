// Friends, activity, invites, matches, records and awards, the way a console
// talks: SocialService with a clock of our own, then over the real server.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AccountService } from '../src/services/AccountService.js';
import { GAMES, fits } from '../src/social/games.js';
import { SocialService, SocialError, helloSeal, sessionKey, upSeal, downSeal } from '../src/services/SocialService.js';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..'), roots = [];
const folder = () => { const d = mkdtempSync(join(tmpdir(), 'social-')); roots.push(d); return d; };
after(() => roots.forEach(d => rmSync(d, { recursive: true, force: true })));
const PW = 'correct horse battery';

/** what the program on the Xbox does */
class Console {
  constructor(send, code, game = 'bruteforce') {
    const c = code.replaceAll('-', '');
    Object.assign(this, { send, keyId: c.slice(0, 4), secret: c.slice(4), game, key: randomBytes(32).toString('hex'), n: 0 });
  }
  open(answer) {
    const cut = answer.lastIndexOf('seal\t');
    assert.equal(answer.slice(cut + 5).trim(), downSeal(this.session, answer.slice(0, cut)), 'the answer has the store\'s seal');
    return answer.slice(0, cut).trim().split('\n').map(l => l.split('\t'));
  }
  helloBody(nonce) { const line = `hello\t${this.keyId}\t${nonce}\t${this.key}\t${this.game}\t1`; return `${line}\nseal\t${helloSeal(this.secret, line)}\n`; }
  async hello() {
    const nonce = randomBytes(16).toString('hex'), answer = await this.send('hello', this.helloBody(nonce));
    const [, id, ours, name] = answer.split('\n')[0].split('\t');
    this.id = id; this.n = 0; this.session = sessionKey(this.secret, nonce, ours); this.open(answer);
    return name;
  }
  body(lines, n = ++this.n) { const text = [`${this.id}\t${n}`, ...lines, ''].join('\n'); return `${text}seal\t${upSeal(this.session, text)}\n`; }
  async turn(...lines) { return this.open(await this.send('turn', this.body(lines))); }
}
const of = (answer, word) => answer.filter(l => l[0] === word).map(l => l.slice(1));
const match = (id, slot, { mode = 'mission', map = '1', won = 1, rows } = {}) => [`match\t${id}\t${mode}\t${map}\t${won}\t600\t${slot}`, ...rows.map((r, i) => `row\t${i}\t${r}`)];
const ROWS = ['score=30,kills=30,heads=11,lost=0,shots=100,hits=60', 'score=12,kills=12,heads=2,lost=1,shots=80,hits=20'];
const newId = () => randomBytes(16).toString('hex');

async function people(...names) {
  const root = folder(), accounts = new AccountService(root), clock = { t: Date.UTC(2027, 0, 1) };
  const social = new SocialService(root, accounts, () => clock.t), who = {};
  accounts.onRemove = id => social.forget(id);
  const send = async (what, body) => (what === 'hello' ? social.hello(body) : social.turn(body));
  for (const n of names) {
    const u = await accounts.create({ username: n, password: PW });
    who[n] = { user: u, id: u.id, xbox: new Console(send, accounts.addKey(u, 'Xbox').code) };
  }
  return { root, accounts, social, clock, who, send };
}
const befriend = (social, a, b) => { social.ask(a.id, b.user.username); assert.equal(social.answer(b.id, a.user.username, true), 'friends'); };

test('friends: asked, taken, dropped, blocked', async () => {
  const { social, who: { ann, bob, cat } } = await people('ann', 'bob', 'cat');
  assert.equal(social.ask(ann.id, 'BOB'), 'asked');
  assert.throws(() => social.answer(ann.id, 'bob', true), SocialError, 'nobody says yes for another');
  assert.deepEqual(social.mine(bob.id).asks, ['ann']);
  assert.equal(social.ask(bob.id, 'ann'), 'friends', 'both asked: friends');
  assert.deepEqual([social.mine(ann.id).friends.map(f => f.name), social.mine(bob.id).asks], [['bob'], []]);
  assert.throws(() => social.ask(ann.id, 'ann'), /That is you/);
  assert.throws(() => social.ask(ann.id, 'nobody'), /Nobody/);
  social.block(ann.id, 'cat');
  assert.equal(social.ask(cat.id, 'ann'), 'asked', 'who is blocked is not told');
  assert.deepEqual(social.mine(ann.id).asks, []);
  social.block(bob.id, 'ann');
  assert.equal(social.areFriends(ann.id, bob.id), false);
});

test('a console: only with its key, each thing said once', async () => {
  const { accounts, social, send, who: { ann, bob } } = await people('ann', 'bob');
  assert.equal(await ann.xbox.hello(), 'ann');
  assert.deepEqual((await ann.xbox.turn('at\tmenu\t\t0'))[0], ['ok', '1']);
  const thief = new Console(send, ann.xbox.keyId + 'A'.repeat(16));
  await assert.rejects(thief.hello(), { word: 'account' });
  // the same words again: the same answer; an older one: no
  const b2 = ann.xbox.body(['ask\tbob']), first = await send('turn', b2);
  assert.equal(await send('turn', b2), first);
  await ann.xbox.turn();
  await assert.rejects(send('turn', b2), { word: 'old' });
  await assert.rejects(send('turn', ann.xbox.body(['ask\tbob']).replace('bob', 'bib')), { word: 'session' });
  assert.deepEqual(social.mine(bob.id).asks, ['ann']);
  // somebody plays the hello again that they heard: it does not push the console out
  const nonce = randomBytes(16).toString('hex');
  await send('hello', ann.xbox.helloBody(nonce));
  assert.equal(of(await ann.xbox.turn(), 'ok').length, 1);
  accounts.removeKey(ann.user, ann.xbox.keyId);
  await assert.rejects(ann.xbox.turn(), { word: 'account' });
});

test('activity and invites: friends only, and only while it lasts', async () => {
  const { social, clock, who: { ann, bob, cat } } = await people('ann', 'bob', 'cat');
  befriend(social, ann, bob);
  for (const p of [ann, bob, cat]) await p.xbox.hello();
  await ann.xbox.turn('at\tplaying\tMission 3\t1');
  let seen = of(await bob.xbox.turn(), 'friend');
  assert.deepEqual(seen, [['ann', '1', 'Brute Force DX', 'playing', 'Mission 3', '1', ann.xbox.key]]);
  assert.deepEqual(of(await cat.xbox.turn(), 'friend'), []);
  assert.deepEqual(social.profile('ann').presence, undefined, 'the public page does not say who is there');

  assert.equal(of(await cat.xbox.turn(`call\tann\t${ann.xbox.key}\tabcd`), 'error')[0][0], 'name', 'strangers cannot invite');
  assert.deepEqual(of(await ann.xbox.turn(`call\tbob\t${bob.xbox.key}\tabcd`), 'done'), [['call', 'bob', 'sent']]);
  const [call] = of(await bob.xbox.turn(), 'call');
  assert.deepEqual(call.slice(1), ['ann', 'bruteforce', ann.xbox.key, 'abcd']);
  assert.equal(of(await bob.xbox.turn('heard\t' + call[0]), 'call').length, 0);
  await ann.xbox.turn(`call\tbob\t${bob.xbox.key}\tabcd`);
  clock.t += 5 * 60_000 + 1;
  assert.equal(of(await bob.xbox.turn(), 'call').length, 0, 'five minutes, then it is gone');
  assert.deepEqual(of(await bob.xbox.turn(), 'friend'), [['ann', '0']], 'no word for a while: not there');

  await ann.xbox.turn('at\tmenu\t\t0');
  social.setSettings(ann.id, { presence: false });
  assert.deepEqual(of(await bob.xbox.turn(), 'friend'), [['ann', '0']], 'hidden when they want to be');
  social.setSettings(ann.id, { presence: true });
  assert.equal(of(await bob.xbox.turn(), 'friend')[0][1], '1');
  await ann.xbox.turn('bye');
  assert.deepEqual(of(await bob.xbox.turn(), 'friend'), [['ann', '0']]);
});

test('a match: counted once, sure when both say the same, records and awards', async () => {
  const { root, social, who: { ann, bob } } = await people('ann', 'bob');
  await ann.xbox.hello(); await bob.xbox.hello();
  const id = newId();
  const a = await ann.xbox.turn(...match(id, 0, { rows: ROWS }));
  assert.deepEqual(of(a, 'counted'), [[id, '1']]);
  const has = (who, ...keys) => keys.map(k => !!social._player(who.id, 'bruteforce').awards[k]);
  assert.equal(of(a, 'won').length, 4, 'the rest comes with the next answers');
  assert.deepEqual(has(ann, 'first', 'clean', 'sharp', 'level-1', 'hundred'), [true, true, true, true, false]);
  assert.deepEqual(of(a, 'best'), [['mission', '1', '30', '0']]);
  assert.equal(social.board('bruteforce', 'mission', '1')[0].sure, false);
  const b = await bob.xbox.turn(...match(id, 1, { rows: ROWS }));
  assert.deepEqual(of(b, 'met'), [['ann']]);
  assert.deepEqual(has(bob, 'first', 'level-1', 'clean', 'sharp'), [true, true, false, false], 'lost one, and two headshots');
  assert.deepEqual(social.board('bruteforce', 'mission', '1').map(r => [r.name, r.value, r.sure]), [['ann', 30, true], ['bob', 12, true]]);
  assert.deepEqual(of(await ann.xbox.turn(...match(id, 0, { rows: ROWS })), 'counted'), [[id, '0']]);
  assert.equal(social.board('bruteforce', 'kills')[0].value, 30, 'not twice');
  assert.deepEqual(social.mine(ann.id).met.map(m => m.name), ['bob']);
  // a lost mission counts its kills, and is no record
  const lost = await ann.xbox.turn(...match(newId(), 0, { won: 0, rows: ['score=90,kills=90,heads=0,lost=2', 'score=1,kills=1,heads=0,lost=1'] }));
  assert.deepEqual([of(lost, 'best'), has(ann, 'hundred')], [[], [true]]);
  social.flush();
  assert.equal(readFileSync(join(root, 'logs', 'matches.log'), 'utf8').trim().split('\n').length, 3);
});

test('achievements: each game has 1,000 points, a badge for each, and words a console has room for', () => {
  for (const [game, g] of Object.entries(GAMES)) {
    assert.equal(Object.values(g.awards).reduce((n, a) => n + a[2], 0), 1000, game);
    assert.equal(new Set(Object.values(g.awards).map(a => a[0])).size, Object.keys(g.awards).length, `${game}: a title twice`);
    for (const [key, [title, words, , rule]] of Object.entries(g.awards)) {
      assert.ok(key.length < 32 && title.length <= 48 && words.length <= 90, `${game} ${key}`);
      assert.ok(existsSync(new URL(`../site/players/icons/${game}/${key}.svg`, import.meta.url)), `${game} ${key} has a badge`);
      if (rule.mode) assert.ok(Object.hasOwn(g.modes, rule.mode), key);
      for (const m of [...(rule.of ?? []), ...(rule.map ? [rule.map] : [])]) assert.ok(Object.hasOwn(g.maps, m), `${game} ${key} ${m}`);
      for (const k of Object.keys({ ...rule.match, ...rule.total, ...(rule.accuracy && { shots: 1, hits: 1 }) })) assert.ok(Object.hasOwn(g.stats, k), `${game} ${key} ${k}`);
      if (rule.of) assert.ok(rule.maps <= new Set(rule.of).size, key);
    }
  }
});

test('many achievements at once: a few with each answer, none lost, and the news keeps room', async () => {
  const { social, who: { ann } } = await people('ann');
  await ann.xbox.hello();
  const p = social._player(ann.id, 'bruteforce');
  Object.assign(p, { seconds: 40 * 3600, totals: { kills: 5000, heads: 1000 }, won: { mission: Object.fromEntries(Object.keys(GAMES.bruteforce.maps).map(m => [m, 1])) }, counts: { mission: 60, 'mission+': 60 } });
  const told = [], first = await ann.xbox.turn(...match(newId(), 0, { rows: ROWS }));
  let some = of(first, 'won');
  assert.equal(some.length, 4);
  assert.equal(some[0][0], 'campaign', 'the best ones first');
  while (some.length) { assert.ok(some.length <= 4); told.push(...some.map(w => w[0])); some = of(await ann.xbox.turn(), 'won'); }
  assert.deepEqual([...told].sort(), Object.keys(p.awards).sort());
  assert.ok(told.length > 25, String(told.length));
  assert.equal(social.news().filter(n => n.kind === 'award').length, 3);
});

test('the rules: on different maps, in time, on target, with how many, on one map', () => {
  const row = { kills: 1, shots: 100, hits: 65, lost: 0 }, m = { mode: 'x', map: 'a', won: true, seconds: 299, players: 4, row };
  assert.ok(fits({ under: 300 }, m) && !fits({ under: 299 }, m) && !fits({ under: 300 }, { ...m, seconds: 0 }));
  assert.ok(fits({ accuracy: [65, 100] }, m) && !fits({ accuracy: [66, 100] }, m) && !fits({ accuracy: [65, 101] }, m) && !fits({ accuracy: [50, 0] }, { ...m, row: { shots: 10 } }));
  assert.ok(fits({ players: 4 }, m) && !fits({ players: 5 }, m) && fits({ map: 'a' }, m) && !fits({ map: 'b' }, m));
  assert.ok(!fits({ won: true }, { ...m, won: false }) && !fits({ mode: 'y' }, m));
});

test('on each of so many maps: the same map counts once, and only when it was done right', async () => {
  const { social, who: { ann } } = await people('ann');
  await ann.xbox.hello();
  const clean = 'score=1,kills=1,heads=0,lost=0', not = 'score=1,kills=1,heads=0,lost=1', play = (map, row, won = 1) => ann.xbox.turn(...match(newId(), 0, { map, won, rows: [row, clean] }));
  for (const m of ['1', '1', '2', '3', '4']) await play(m, clean);
  await play('5', not); await play('5', clean, 0);
  const p = social._player(ann.id, 'bruteforce'), far = () => social.achievements(ann.id).find(g => g.game === 'bruteforce').awards.find(a => a.id === 'clean5');
  assert.deepEqual([p.awards.clean5, far().progress], [undefined, [4, 5]]);
  await play('5', clean);
  assert.ok(p.awards.clean5 && far().at);
});

test('deathmatch: one wins, the other does not, and it is still sure', async () => {
  const { social, who: { ann, bob } } = await people('ann', 'bob');
  await ann.xbox.hello(); await bob.xbox.hello();
  const id = newId(), rows = ['score=3,kills=3,heads=2', 'score=1,kills=1,heads=0'];
  await ann.xbox.turn(...match(id, 0, { mode: 'deathmatch', map: 'x', won: 1, rows }));
  await bob.xbox.turn(...match(id, 1, { mode: 'deathmatch', map: 'x', won: 0, rows }));
  assert.deepEqual(social.board('bruteforce', 'wins').map(r => [r.name, r.value]), [['ann', 1]]);
  assert.match(readFileSync(social.logPath, 'utf8').trim().split('\n')[1], /"sure":true/);
});

test('numbers that cannot be are refused, and nothing of them stays', async () => {
  const { social, who: { ann, bob } } = await people('ann', 'bob');
  await ann.xbox.hello(); await bob.xbox.hello();
  const bad = async o => of(await ann.xbox.turn(...match(newId(), 0, o)), 'error')[0]?.[0];
  assert.equal(await bad({ rows: ['kills=99999', 'kills=1'] }), 'match');
  assert.equal(await bad({ rows: ['kills=1,heads=2', 'kills=1'] }), 'match');
  assert.equal(await bad({ rows: ['kills=1'] }), 'match', 'alone');
  assert.equal(await bad({ rows: ['constructor=1', 'kills=1'] }), 'match');
  assert.equal(await bad({ rows: ['kills=-1', 'kills=1'] }), 'match');
  assert.equal(await bad({ map: '../x', rows: ROWS }), 'match');
  assert.equal(await bad({ mode: 'toString', rows: ROWS }), 'match');
  assert.deepEqual(social.board('bruteforce', 'kills'), []);
  // two who claim the same place, and one who tells it otherwise
  const id = newId();
  await ann.xbox.turn(...match(id, 0, { rows: ROWS }));
  assert.equal(of(await bob.xbox.turn(...match(id, 0, { rows: ROWS })), 'error')[0][0], 'match');
  await bob.xbox.turn(...match(id, 1, { rows: [ROWS[0], ROWS[1].replace('kills=12', 'kills=900')] }));
  assert.ok(social.board('bruteforce', 'mission', '1').every(r => !r.sure));
});

test('kept over a restart; gone with the account; off the boards when they want', async () => {
  const { root, accounts, social, who: { ann, bob } } = await people('ann', 'bob');
  befriend(social, ann, bob);
  await ann.xbox.hello();
  await ann.xbox.turn(...match(newId(), 0, { rows: ROWS }));
  social.setSettings(ann.id, { boards: false });
  assert.deepEqual([social.board('bruteforce', 'kills'), social.news()], [[], []]);
  assert.throws(() => social.profile('ann'), /Nobody/);
  assert.equal(social.profile('ann', ann.id).games[0].matches, 1, 'their own page');
  social.setSettings(ann.id, { boards: true });
  social.flush();
  const again = new SocialService(root, accounts);
  assert.deepEqual([again.board('bruteforce', 'kills')[0].value, again.mine(bob.id).friends[0].name], [30, 'ann']);
  accounts.remove(ann.user);
  assert.deepEqual([social.mine(bob.id).friends, social.board('bruteforce', 'kills'), Object.keys(social.data.players)], [[], [], []]);
});

test('many friends: the answer still fits a console', async () => {
  const { social, accounts, who: { ann } } = await people('ann');
  const hash = ann.user.hash;
  for (let i = 0; i < 50; i++) {
    const u = { ...ann.user, id: 'id' + i, username: 'a-long-name-here-' + i, displayName: 'a-long-name-here-' + i, hash, keys: [] };
    accounts.data.users.push(u);
    const c = new Console(async (w, b) => (w === 'hello' ? social.hello(b) : social.turn(b)), accounts.addKey(u, 'x').code);
    social.data.friends[[ann.id, u.id].sort().join(' ')] = 1;
    await c.hello(); await c.turn('at\tplaying\t' + 'x'.repeat(48) + '\t1');
  }
  await ann.xbox.hello();
  // and with a whole career's achievements waiting
  Object.assign(social._player(ann.id, 'bruteforce'), { seconds: 90 * 3600, totals: { kills: 9000, heads: 9000 }, won: { mission: Object.fromEntries(Object.keys(GAMES.bruteforce.maps).map(m => [m, 1])) } });
  const raw = social.turn(ann.xbox.body(match(newId(), 0, { rows: ROWS })));
  assert.ok(Buffer.byteLength(raw) <= 4096, String(raw.length));
  const answer = ann.xbox.open(raw);
  assert.equal(of(answer, 'won').length, 4);
  assert.ok(Number(of(answer, 'more')[0][0]) > 0);
});

test('how many play now: numbers, no names, not those who hide', async () => {
  const { social, clock, who: { ann, bob, cat } } = await people('ann', 'bob', 'cat');
  assert.equal(social.online().online, 0);
  for (const p of [ann, bob, cat]) await p.xbox.hello();
  await ann.xbox.turn('at\tplaying\tLevel 1\t1');
  await bob.xbox.turn('at\tmenu\t\t0');
  await cat.xbox.turn('at\tplaying\tLevel 2\t0');
  social.setSettings(cat.id, { presence: false });
  const now = social.online(), game = now.games.find(g => g.id === 'bruteforce');
  assert.equal(now.online, 2);
  assert.deepEqual(game, { id: 'bruteforce', name: 'Brute Force DX', online: 2, playing: 1, open: 1 });
  assert.doesNotMatch(JSON.stringify(now), /ann|bob|cat|Level/);
  clock.t += 10 * 60 * 1000;
  assert.equal(social.online().online, 0);
});

test('over the real server: linked key, website, and another site shut out', async () => {
  const data = folder(), port = 20000 + Math.floor(Math.random() * 20000), base = `http://127.0.0.1:${port}/api`;
  const child = spawn(process.execPath, ['src/index.js'], { cwd: repo, env: { ...process.env, STORE_DIR: data, PORT: port, LISTEN: '127.0.0.1', NO_BROWSER: '1', ADMIN_PASSWORD: 'x'.repeat(12), GITHUB_API: 'http://127.0.0.1:1' } });
  let log = ''; child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
  try {
    for (let i = 0; ; i++) {
      if (await fetch(base + '/social/v1/games').then(r => r.ok, () => false)) break;
      if (i > 100) throw new Error(log);
      await new Promise(r => setTimeout(r, 100));
    }
    const member = async name => {
      const r = await fetch(base + '/account/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: name, password: PW }) });
      assert.equal(r.status, 201, await r.clone().text());
      const cookie = r.headers.get('set-cookie').split(';')[0];
      const call = async (path, body, type = 'application/json') => { const q = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { cookie, 'Content-Type': type }, body: body && JSON.stringify(body) }); return { status: q.status, body: await q.json().catch(() => null) }; };
      const { body } = await call('/account/consoles', { name: 'Xbox' });
      const xbox = new Console(async (what, b) => { const q = await fetch(`${base}/social/v1/${what}`, { method: 'POST', body: b }); const t = await q.text(); if (!q.ok) throw new Error(t); return t; }, body.code);
      return { call, xbox };
    };
    const ann = await member('ann'), bob = await member('bob');
    assert.equal((await fetch(base + '/social/v1/me')).status, 401);
    assert.equal((await ann.call('/social/v1/friends', { name: 'bob', what: 'ask' }, 'text/plain')).status, 415);
    assert.equal((await ann.call('/social/v1/friends', { name: 'bob', what: 'ask' })).body.state, 'asked');
    assert.equal(await bob.xbox.hello(), 'bob');
    assert.deepEqual(of(await bob.xbox.turn('yes\tann'), 'done'), [['yes', 'ann', 'friends']]);
    await ann.xbox.hello();
    await ann.xbox.turn('at\tlobby\tWaiting for a friend\t1');
    const [{ seen, ...friend }] = (await bob.call('/social/v1/me')).body.friends;
    assert.ok(Date.now() - seen < 60_000);
    assert.deepEqual(friend, { name: 'ann', online: true, game: 'bruteforce', gameName: 'Brute Force DX', state: 'lobby', text: 'Waiting for a friend', open: true, score: 0 });
    await ann.xbox.turn(...match(newId(), 0, { rows: ROWS }));
    const board = await (await fetch(base + '/social/v1/boards/bruteforce/mission?map=1')).json();
    assert.deepEqual(board.map(r => [r.name, r.value]), [['ann', 30]]);
    assert.equal((await (await fetch(base + '/social/v1/news')).json()).length, 4);
    assert.equal((await fetch(base + '/social/v1/players/ann')).status, 200);
    // Dukes and the locker (the public copy has none)
    if (existsSync(join(repo, 'src/services/RewardsService.js'))) {
      assert.equal((await fetch(base + '/social/v1/rewards')).status, 401);
      assert.ok((await ann.call('/social/v1/rewards')).body.dukes > 0, 'the achievements paid');
      assert.equal((await ann.call('/social/v1/rewards/buy', { item: 'moon' })).status, 400);
      assert.deepEqual((await ann.call('/social/v1/rewards/wear', { kind: 'avatar', item: 'duke' })).body.look, { avatar: 'duke' });
      assert.equal((await ann.call('/social/v1/rewards/wear', { kind: 'avatar', item: 'orb' }, 'text/plain')).status, 415);
      assert.deepEqual((await (await fetch(base + '/social/v1/players/ann')).json()).look, { avatar: 'duke' });
    }
    assert.equal((await fetch(base + '/social/v1/boards/constructor/kills')).status, 404);
  } finally { await new Promise(r => { child.on('close', r); child.kill(); }); }
});
