// Dukes, XP, seasons, quests and the locker, with a clock of our own.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AccountService } from '../src/services/AccountService.js';
import { SocialService } from '../src/services/SocialService.js';
import { RewardsService } from '../src/services/RewardsService.js';
import { GAMES } from '../src/social/games.js';
import { ITEMS, KINDS, LEVELS, LEVEL_MONEY, LEVEL_XP, RULES, SEASONS } from '../src/social/rewards.js';

const roots = [], DAY = 86_400_000, START = Date.UTC(2027, 0, 4);
after(() => roots.forEach(d => rmSync(d, { recursive: true, force: true })));
const seasons = { midway: { name: 'Midway', words: '', starts: START, ends: START + 70 * DAY }, two: { name: 'Two', words: '', starts: START + 80 * DAY, ends: START + 150 * DAY } };
async function people(...names) {
  const root = mkdtempSync(join(tmpdir(), 'rewards-')); roots.push(root);
  const accounts = new AccountService(root), clock = { t: START + DAY }, social = new SocialService(root, accounts, () => clock.t), id = {};
  for (const n of names) id[n] = (await accounts.create({ username: n, password: 'correct horse battery' })).id;
  const rewards = social.rewards = new RewardsService(root, social, { seasons });
  let n = 0;
  const send = (who, slot, match, { won = true, seconds = 1200, game = 'bruteforce', mode = 'mission', kills = 5 } = {}) =>
    social.count({ user: id[who], game, keyId: 'x', version: '1' }, { id: match, mode, map: '1', won, seconds, slot, rows: [['0', `kills=${kills}${game === 'bruteforce' ? ',lost=1' : ''}`], ['1', `kills=3${game === 'bruteforce' ? ',lost=1' : ''}`]] });
  const next = () => String(++n).padStart(32, '0');
  /** both play, both send */
  const play = (a, b, how = {}) => { clock.t += (how.seconds ?? 1200) * 1000; const m = next(); send(a, 0, m, how); send(b, 1, m, how); };
  return { root, accounts, social, rewards, clock, id, send, next, play, of: who => rewards.data.players[id[who]] };
}

test('the list itself holds together', () => {
  for (const [key, it] of Object.entries(ITEMS)) {
    assert.ok(Object.hasOwn(KINDS, it.kind), key);
    assert.equal(['price', 'pass', 'timed', 'all'].filter(k => it[k] !== undefined).length, 1, `${key} has one way to get it`);
    if (['avatar', 'frame', 'background'].includes(it.kind)) assert.ok(existsSync(new URL(`../site/players/cosmetics/${it.kind}-${key}.svg`, import.meta.url)), `${key} has a picture`);
    if (it.pass) assert.ok(SEASONS[it.pass[0]] && it.pass[1] >= 1 && it.pass[1] <= LEVELS, key);
    if (it.timed) assert.ok(SEASONS[it.timed], key);
    if (it.all) assert.ok(GAMES[it.all], key);
  }
});

test('one console alone gets half the XP and no Dukes for the match; the second makes it whole', async () => {
  const p = await people('ann', 'bob');
  const m = p.next();
  p.send('ann', 0, m, { kills: 1 });
  const first = GAMES.bruteforce.awards.first[2] + GAMES.bruteforce.awards['level-1'][2];
  assert.deepEqual([p.of('ann').xp, p.of('ann').dukes], [100, first], '20 minutes: 200 XP, half now; the achievements pay');
  p.send('bob', 1, m, { kills: 1 });
  assert.deepEqual([p.of('ann').xp, p.of('ann').dukes], [200 + RULES.newGame, first + RULES.match + RULES.win + LEVEL_MONEY], 'and level 1 pays');
  assert.equal(p.of('bob').xp, 200 + RULES.newGame);
  p.send('bob', 1, m, { kills: 1 });
  assert.equal(p.of('bob').xp, 200 + RULES.newGame, 'the same match again gives nothing');
});

test('two that do not agree get nothing more', async () => {
  const p = await people('ann', 'bob'), m = p.next();
  p.send('ann', 0, m, { kills: 1 });
  p.send('bob', 1, m, { kills: 400 });
  assert.equal(p.of('ann').xp, 100);
  assert.equal(p.of('bob').xp, 100);
});

test('a friend gives a quarter more', async () => {
  const p = await people('ann', 'bob');
  p.social.ask(p.id.ann, 'bob'); p.social.answer(p.id.bob, 'ann', true);
  p.play('ann', 'bob');
  assert.equal(p.of('ann').xp, 200 + 50 + RULES.newGame);
});

test('nobody plays longer than time goes by, and a long day counts less', async () => {
  const p = await people('ann', 'bob');
  p.play('ann', 'bob');
  const was = p.of('ann').xp;
  for (let i = 0; i < 5; i++) { const m = p.next(); p.send('ann', 0, m, { seconds: 7200 }); p.send('bob', 1, m, { seconds: 7200 }); }
  assert.ok(p.of('ann').xp - was <= RULES.quest.xp * 3, 'five matches of two hours in no time: no minutes');
  p.clock.t = START + 9 * DAY;
  p.play('ann', 'bob', { seconds: 7200 });
  const a = p.of('ann').day[1];
  assert.equal(a, 120);
  const x = p.rewards.match(p.id.ann, { game: 'bruteforce', won: false, seconds: 7200, points: 0 });
  assert.equal(x.xp, 0, 'no time went by');
  p.clock.t += 120 * 60_000;
  assert.equal(p.rewards.match(p.id.ann, { game: 'bruteforce', won: false, seconds: 7200, points: 0 }).xp, 60 * 10 + 60 * 10 * RULES.after);
});

test('finished before the end: the special ones. Finished later: never', async () => {
  const p = await people('ann', 'bob', 'cat'), all = LEVELS * LEVEL_XP;
  const give = (who, xp) => p.rewards._xp(p.rewards.open(p.id[who]), xp), has = (who, k) => p.rewards.has(p.of(who), k);
  give('ann', all); give('bob', all - 1); give('cat', 10);
  assert.ok(has('ann', 'wings') && has('ann', 'ace') && has('ann', 'sunrise') && has('ann', 'before') && has('ann', 'veteran'));
  assert.equal(has('bob', 'wings'), false);
  const state = who => p.rewards.mine(p.id[who]).items.find(i => i.id === 'wings').state;
  assert.equal(state('bob'), 'earn');
  p.clock.t = seasons.midway.ends;                        // the very moment it ends
  assert.deepEqual([state('ann'), state('bob')], ['have', 'gone']);
  give('bob', 1);
  assert.ok(p.of('bob').passes.midway.done && has('bob', 'veteran'), 'the season itself can still be finished');
  assert.equal(has('bob', 'wings'), false, 'but not the special ones');
  assert.throws(() => p.rewards.buy(p.id.bob, 'wings'), /cannot be bought/);
  assert.throws(() => p.rewards.wear(p.id.bob, 'frame', 'wings'), /do not have/);
  assert.equal(p.rewards.mine(p.id.ann).seasons[0].inTime, true);
  assert.equal(p.rewards.mine(p.id.bob).seasons[0].inTime, false);
});

test('an old season can be chosen, and XP goes on to the next when one is full', async () => {
  const p = await people('ann'), a = p.rewards.open(p.id.ann);
  assert.throws(() => p.rewards.choose(p.id.ann, 'two'), /No such season/, 'not begun yet');
  p.clock.t = seasons.two.starts;
  assert.equal(p.rewards.track(a), 'two', 'the newest by itself');
  p.rewards.choose(p.id.ann, 'midway');
  p.rewards._xp(a, LEVELS * LEVEL_XP + 650);
  assert.deepEqual([a.passes.midway.level, a.passes.two.level, a.passes.two.xp], [LEVELS, 2, 650]);
  const was = a.dukes;
  p.rewards._xp(a, LEVELS * LEVEL_XP - 650 + LEVEL_XP * 2);
  assert.equal(a.dukes - was, (LEVELS - 2) * 50 + 2 * RULES.spare, 'with nothing left to fill it becomes Dukes');
  assert.throws(() => p.rewards.choose(p.id.ann, 'midway'), /finished/);
});

test('buying and wearing', async () => {
  const p = await people('ann', 'bob'), { ann, bob } = p.id;
  assert.throws(() => p.rewards.buy(ann, 'jewel'), /more Dukes/);
  p.rewards.open(ann).dukes = 200;
  p.rewards.buy(ann, 'jewel');
  assert.equal(p.of('ann').dukes, 50);
  assert.throws(() => p.rewards.buy(ann, 'jewel'), /already/);
  assert.equal(p.of('ann').dukes, 50);
  for (const bad of ['__proto__', 'constructor', undefined, {}]) assert.throws(() => p.rewards.buy(ann, bad), /no such thing/);
  p.rewards.wear(ann, 'avatar', 'jewel'); p.rewards.wear(ann, 'title', 'player2');
  assert.throws(() => p.rewards.wear(ann, 'frame', 'jewel'), /do not have/, 'an avatar is no frame');
  assert.throws(() => p.rewards.wear(ann, '__proto__', 'jewel'), /no such thing/);
  assert.deepEqual(p.social.profile('ann', bob).look, { avatar: 'jewel', title: 'Player 2' });
  p.social.ask(ann, 'bob'); p.social.answer(bob, 'ann', true);
  assert.equal(p.social.mine(bob).friends[0].look.avatar, 'jewel');
  p.rewards.wear(ann, 'avatar', null);
  assert.deepEqual(p.social.profile('ann', bob).look, { title: 'Player 2' });
});

test('three quests a week, each paid once, new ones on Monday', async () => {
  const p = await people('ann', 'bob');
  p.social.ask(p.id.ann, 'bob'); p.social.answer(p.id.bob, 'ann', true);
  for (let w = 0; w < 7; w++) {
    p.clock.t = START + (w * 7 + 1) * DAY;
    assert.equal(new Set(p.rewards.quests().map(q => q.id)).size, 3);
    for (let i = 0; i < 6; i++) p.play('ann', 'bob', { game: i % 2 ? 'bruteforce' : 'gauntlet', mode: i % 2 ? 'mission' : 'level', seconds: 1500 });
    assert.deepEqual(p.of('ann').week.done.length, 3, `week ${w}`);
  }
  p.clock.t = START + 49 * DAY;
  assert.ok(p.rewards.mine(p.id.ann).quests.every(q => q.far === 0 && !q.done));
});

test('what was played before counts, up to a limit, and once', async () => {
  const p = await people('ann', 'bob');
  const old = p.social._player(p.id.ann, 'bruteforce');
  Object.assign(old, { matches: 7, seconds: 3600, awards: { first: 1 } });
  assert.deepEqual([p.rewards.open(p.id.ann).dukes, p.of('ann').xp], [80, 600]);
  assert.equal(p.rewards.open(p.id.ann).dukes, 80);
  p.social._player(p.id.bob, 'bruteforce').matches = 9999;
  assert.equal(p.rewards.open(p.id.bob).dukes, RULES.before);
});

test('it is kept, and goes with the account', async () => {
  const p = await people('ann', 'bob');
  p.play('ann', 'bob');
  p.rewards.flush();
  const again = new RewardsService(p.root, p.social, { seasons });
  assert.deepEqual(again.data, JSON.parse(JSON.stringify(p.rewards.data)));
  p.rewards.forget(p.id.ann); p.rewards.flush();
  assert.equal(readFileSync(join(p.root, 'rewards.json'), 'utf8').includes(p.id.ann), false);
});

test('a paused season takes no XP and loses no days, also over a restart, until it is turned on', async () => {
  const p = await people('ann', 'bob'), wait = { midway: { name: 'Midway', words: '', days: 70, waits: true } }, give = (r, who, xp) => r._xp(r.open(p.id[who]), xp);
  // it ran for a while without `waits`, as on the live store
  const ran = new RewardsService(p.root, p.social, { seasons: { midway: { name: 'Midway', words: '', days: 70 } } });
  const began = p.clock.t;
  give(ran, 'ann', 650); ran.flush(); ran._timer = 1; ran.flush();
  p.clock.t += 2 * DAY;
  let r = p.social.rewards = new RewardsService(p.root, p.social, { seasons: wait });
  assert.deepEqual([r.paused('midway'), r.seasons.midway.starts, r.data.players[p.id.ann].passes.midway.level], [true, began, 2], 'paused by itself, the start and the level stay');
  const a = r.data.players[p.id.ann], dukes = a.dukes;
  give(r, 'ann', 600);
  assert.deepEqual([a.passes.midway.xp, a.xp, a.dukes - dukes], [650, 1250, 2 * RULES.spare], 'XP counts, but not in the season');
  assert.throws(() => r.choose(p.id.ann, 'midway'), /paused/);
  p.clock.t += 100 * DAY; r._timer = 1; r.flush();
  r = p.social.rewards = new RewardsService(p.root, p.social, { seasons: wait });
  const s = r.mine(p.id.ann).seasons[0];
  assert.deepEqual([s.paused, s.over, s.ends - p.clock.t], [true, false, 68 * DAY], 'longer than the season itself, and no day is gone');
  assert.equal(r.mine(p.id.ann).items.find(i => i.id === 'wings').state, 'earn');
  assert.throws(() => r.pause('__proto__', false), /No such season/);
  r.pause('midway', false); r.pause('midway', false);
  assert.equal(r.switches()[0].left, 68 * DAY);
  p.clock.t += DAY;
  r = p.social.rewards = new RewardsService(p.root, p.social, { seasons: wait });
  assert.deepEqual([r.paused('midway'), r.switches()[0].left], [false, 67 * DAY], 'a restart does not pause it again');
  give(r, 'ann', LEVELS * LEVEL_XP);
  assert.ok(r.has(r.data.players[p.id.ann], 'wings'), 'after the first end, but in time');
  p.clock.t += 67 * DAY;
  assert.equal(r.mine(p.id.ann).seasons[0].over, true);
  assert.throws(() => r.pause('midway', true), /ended already/);
  give(r, 'bob', LEVELS * LEVEL_XP);
  assert.equal(r.has(r.data.players[p.id.bob], 'wings'), false);
});

test('a season without dates starts when the store first runs with it, and a restart does not move it', async () => {
  const p = await people('ann'), first = p.clock.t, open = { midway: { name: 'Midway', words: '', days: 70 } };
  const a = new RewardsService(p.root, p.social, { seasons: open });
  assert.deepEqual(a.seasons.midway, { name: 'Midway', words: '', starts: first, ends: first + 70 * DAY });
  assert.equal(a.season(), 'midway');
  p.clock.t += 5 * DAY;
  const b = new RewardsService(p.root, p.social, { seasons: open });
  assert.equal(b.seasons.midway.starts, first);
  assert.equal(open.midway.starts, undefined);
  assert.equal(new RewardsService(p.root, p.social).seasons.midway.starts, first);
});
