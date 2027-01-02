// Games that other people made: the check of harbor.json, and what the store
// does with one. From the zip to the achievement on somebody's console.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { AccountService } from '../src/services/AccountService.js';
import { GameSheets, SheetError } from '../src/services/GameSheets.js';
import { IconService } from '../src/services/IconService.js';
import { SocialService, downSeal, helloSeal, sessionKey, upSeal } from '../src/services/SocialService.js';
import { GAMES } from '../src/social/games.js';
import { changes, readSheet } from '../src/social/sheet.js';
import { zip } from './zip.js';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..'), root = mkdtempSync(join(tmpdir(), 'sheets-'));
after(() => rmSync(root, { recursive: true, force: true }));
const sheet = JSON.parse(readFileSync(join(repo, 'test/harbor.json'), 'utf8'));
const copy = change => { const s = structuredClone(sheet); change?.(s); return s; };
const faults = change => readSheet(copy(change)).faults;

test('the website has the same check as the store', () => {
  const lf = f => readFileSync(join(repo, f), 'utf8').replaceAll('\r\n', '\n');
  assert.equal(lf('site/developers/sheet.js'), lf('src/social/sheet.js'), 'cp src/social/sheet.js site/developers/sheet.js');
  assert.deepEqual(readSheet(JSON.parse(lf('site/developers/example.json'))).faults, []);
});

test('a sheet: what is right, and what is said about the rest', () => {
  assert.deepEqual(faults(), []);
  const rule = r => s => { s.achievements[0].rule = r; };
  for (const [change, words] of [
    [s => { s.achievements[0].points++; }, /worth 1,000 points, and this is 1,001/],
    [s => { s.achievements.length = 9; }, /a list of 10 to 150/],
    [s => { s.achievements[0].points = 110; }, /from 1 to 100/],
    [s => { s.achievements[1].id = s.achievements[0].id; }, /two with this id/],
    [s => { s.achievements[0].title = 'x'.repeat(49); }, /49 letters, and 48/],
    [s => { s.achievements[0].words = 'caf\u00e9'; }, /ASCII/],
    [s => { s.achievements[0].words = 'a\tb'; }, /ASCII/],
    [s => { s.achievements[0].id = 'constructor'; }, /its id/],
    [s => { s.id = 'Star Catch'; }, /^id:/], [s => { s.id = '__proto__'; }, /^id:/], [s => { s.id = 'stop'; }, /^id:/], [s => { delete s.harbor; }, /^harbor:/],
    [s => { s.extra = 1; }, /"extra" is not something/],
    [s => { s.stats.wins = 5; }, /counts wins itself/], [s => { s.stats.hits = 5; }, /part of "shots"/],
    [s => { s.boards.stars.total = 'score'; }, /not added up/], [s => { s.boards.best.modes = ['x']; }, /ids from modes/], [s => { s.boards.best.total = 'stars'; }, /either "best"/],
    [rule({}), /needs one of/], [rule(null), /should be/], [rule({ total: { score: 5 } }), /not added up/], [rule({ total: { stars: 5 }, won: true }), /"won" does nothing/],
    [rule({ count: 3 }), /needs "mode"/], [rule({ count: 3, hours: 3 }), /only one of/], [rule({ maps: 4, mode: 'solo' }), /from 1 to 3/],
    [rule({ maps: 2, of: ['meadow'], mode: 'solo' }), /has 1 maps/], [rule({ each: 2, won: true }), /what to do on each map/], [rule({ match: { stars: 501 } }), /from 0 to 500/],
    [rule({ match: { moons: 1 } }), /"moons" is not in stats/], [rule({ accuracy: [50, 10] }), /needs the stats/], [rule({ match: { stars: 1 }, map: 'moon' }), /not in maps/],
    [s => { s.modes.solo.solo = 'yes'; }, /true or false/],
  ]) assert.match(faults(change).join('\n'), words, String(change));
  for (const no of [null, [], 'x', 5, {}]) assert.ok(readSheet(no).faults.length);
  // whatever somebody sends, it is an answer and not a crash
  const junk = [null, 5, 'x', [], [1], {}, { a: 1 }, true, -1, 1e99, '__proto__'];
  for (const key of Object.keys(sheet)) for (const v of junk) readSheet({ ...copy(), [key]: v });
  for (const key of ['modes', 'maps', 'stats', 'boards']) for (const v of junk) readSheet(copy(s => { s[key][Object.keys(s[key])[0]] = v; }));
  for (const key of ['total', 'hours', 'count', 'maps', 'of', 'each', 'match', 'accuracy', 'under', 'players', 'mode', 'won', 'map']) for (const v of junk) { readSheet(copy(rule({ [key]: v }))); readSheet(copy(rule({ maps: 1, [key]: v }))); }
  readSheet(copy(s => { s.achievements = junk; }));
  // what our own games have would be taken too
  for (const id of ['halo', 'gauntlet', 'bruteforce', 'timesplitters']) {
    const g = GAMES[id], asSheet = {
      harbor: 1, id: 'other-' + id.slice(0, 5), name: g.name, modes: g.modes, maps: g.maps, stats: g.stats, boards: g.boards,
      achievements: Object.entries(g.awards).map(([key, [title, words, points, r]]) => ({ id: key, title, words, points, rule: r })),
    };
    assert.deepEqual(readSheet(asSheet).faults, [], id);
  }
});

test('a newer sheet may add things, and take nothing away', () => {
  const g = change => readSheet(copy(change)).game, was = g();
  assert.deepEqual(changes(was, was), { gone: [], news: [] });
  const more = changes(was, g(s => { s.maps.moon = '4. Moon'; s.achievements[0].points -= 5; s.achievements.push({ id: 'moon', title: 'Moon', words: 'Win on the moon', points: 5, rule: { match: { stars: 1 }, map: 'moon', won: true } }); }));
  assert.deepEqual([more.gone.length, more.news], [0, ['new map: moon', 'new achievement: moon', `${sheet.achievements[0].id}: 10 points, now 5`]]);
  assert.match(changes(was, g(s => { const [a] = s.achievements.splice(0, 1); s.achievements[0].points += a.points; })).gone.join(), /achievement "first" is gone/);
  assert.match(changes(was, g(s => { s.stats.stars = 499; for (const a of s.achievements) if (a.rule.match?.stars > 499) a.rule.match.stars = 1; })).gone.join(), /most for "stars" is lower/);
  assert.match(changes(was, g(s => { s.modes.solo.solo = false; })).gone.join(), /played alone/);
});

const png = size => sharp({ create: { width: size, height: size, channels: 3, background: '#c84' } }).png().toBuffer();
const packed = async (files, name = randomBytes(4).toString('hex')) => { const path = join(root, name + '.zip'); writeFileSync(path, zip(files)); return [path, execFileSync('unzip', ['-Z1', path]).toString().split('\n').filter(Boolean)]; };

// (Windows has none)
const unzip = spawnSync('unzip', ['-v']).status === 0;
test('out of a zip, kept, and there again after a restart', { skip: !unzip && 'no unzip here' }, async () => {
  const data = join(root, 'data'), icons = new IconService(data), games = new GameSheets(data), mine = JSON.stringify(copy(s => { s.id = 'sky-game'; s.name = 'Sky Game'; }));
  const [path, names] = await packed({ 'default.xbe': 'XBEH', 'harbor.json': '\uFEFF' + mine, 'harbor/first.png': await png(128), 'harbor/nobody.png': 'x' });
  const it = await games.inZip(path, names, 'u1');
  assert.deepEqual([it.icons, it.news, it.sheet.id], [['first'], [], 'sky-game']);
  assert.equal(await games.inZip(...await packed({ 'default.xbe': 'X' }), 'u1'), null);
  for (const [files, words] of [
    [{ 'harbor.json': '{' }, /not JSON/], [{ 'game/harbor.json': mine }, /top of the zip/], [{ 'harbor.json': JSON.stringify(sheet) }, /the example's id/],
    [{ 'harbor.json': JSON.stringify(copy(s => { s.id = 'halo'; })) }, /another game's/], [{ 'harbor.json': ' '.repeat(300_000) + mine }, /could not be read/],
    [{ 'harbor.json': mine, 'harbor/first.png': 'not a picture' }, /first\.png should be a PNG/], [{ 'harbor.json': mine, 'harbor/first.png': await png(32) }, /64 x 64/],
  ]) await assert.rejects(async () => games.inZip(...await packed(files), 'u1'), e => e instanceof SheetError && words.test(e.message));

  assert.ok(!GAMES['sky-game'], 'not before somebody has looked at it');
  await games.add(it.sheet, { owner: 'u1', app: 'app1', zip: path, pictures: it.icons, icons });
  assert.equal(GAMES['sky-game'].name, 'Sky Game');
  assert.match(icons.url('sky-game', 'first'), /^\/api\/social\/v1\/icons\/sky-game\/first\/\w+\.webp$/);
  assert.match(icons.url('sky-game', 'ten'), /^\/players\/icons\/any\.svg\?v=\w+$/);
  assert.ok(existsSync(join(repo, 'site', icons.url('sky-game', 'ten').split('?')[0])));
  // it is theirs, and one app is one game
  const other = copy(s => { s.id = 'sky-two'; });
  assert.throws(() => games.check(it.sheet, 'u2', 'app2'), /another game's/);
  assert.throws(() => games.check(it.sheet, 'u1', null), /another game's/);
  assert.throws(() => games.check(other, 'u1', 'app1'), /its id has to stay/);
  games.check(it.sheet, 'u1', 'app1');

  delete GAMES['sky-game'];
  writeFileSync(join(data, 'games/bad.json'), '{'); writeFileSync(join(data, 'games/halo.json'), JSON.stringify(copy(s => { s.id = 'halo'; })));
  const ours = GAMES.halo, again = new GameSheets(data);
  assert.deepEqual([Object.keys(again.kept), GAMES['sky-game'].name, GAMES.halo === ours], [['sky-game'], 'Sky Game', true]);
});

test('played: alone, together, records and achievements', async () => {
  // a developer's own, without any store around it
  const data = mkdtempSync(join(root, 'play-'));
  mkdirSync(join(data, 'games'));
  writeFileSync(join(data, 'games/star-catch.json'), JSON.stringify(sheet));
  new GameSheets(data);
  const accounts = new AccountService(data), clock = { t: Date.UTC(2027, 0, 2) }, social = new SocialService(data, accounts, () => clock.t);
  assert.ok(GAMES['star-catch']);
  const join2 = async name => {
    const user = await accounts.create({ username: name, password: 'correct horse battery' }), c = accounts.addKey(user, 'Xbox').code.replaceAll('-', ''), nonce = randomBytes(16).toString('hex');
    const line = `hello\t${c.slice(0, 4)}\t${nonce}\t${randomBytes(32).toString('hex')}\tstar-catch\t1.0`, hi = social.hello(`${line}\nseal\t${helloSeal(c.slice(4), line)}\n`).split('\n')[0].split('\t');
    const key = sessionKey(c.slice(4), nonce, hi[2]);
    let n = 0;
    return { user, turn: (...lines) => { const text = [`${hi[1]}\t${++n}`, ...lines, ''].join('\n'), a = social.turn(`${text}seal\t${upSeal(key, text)}\n`), cut = a.lastIndexOf('seal\t'); assert.equal(a.slice(cut + 5).trim(), downSeal(key, a.slice(0, cut))); return a; } };
  };
  const ann = await join2('ann'), bob = await join2('bob'), id = () => randomBytes(16).toString('hex');
  const round = (who, mode, map, won, rows, slot = 0, m = id()) => who.turn(`match\t${m}\t${mode}\t${map}\t${won}\t60\t${slot}`, ...rows.map((r, i) => `row\t${i}\t${r}`));
  const first = round(ann, 'solo', 'meadow', 1, ['score=900,stars=12,gold=1,bumps=0']);
  for (const key of ['first', 'ten', 'clean', 'meadow']) assert.match(first, new RegExp(`won\t${key}\t`));
  assert.match(first, /best\tbest\tmeadow\t900\t0/);
  // what is not in the sheet is said so that somebody can find it
  assert.match(round(ann, 'solo', 'moon', 1, ['stars=1']), /error\tmatch\tThere is no map "moon"/);
  assert.match(round(ann, 'solo', 'meadow', 1, ['moons=1']), /error\tmatch\tThere is no stat "moons"/);
  assert.match(round(ann, 'solo', 'meadow', 1, ['stars=501']), /"stars" is 501, and harbor\.json says 500 at most/);
  assert.match(round(ann, 'duel', 'meadow', 1, ['stars=1']), /two players or more/);
  // a duel: each says who won for themselves, and it still agrees
  const m = id(), rows = ['score=500,stars=20,gold=0,bumps=1', 'score=300,stars=9,gold=0,bumps=0'];
  assert.match(round(ann, 'duel', 'harbor', 1, rows, 0, m), /won\twin\t/);
  assert.doesNotMatch(round(bob, 'duel', 'harbor', 0, rows, 1, m), /won\twin\t/);
  assert.equal(social.board('star-catch', 'duels', 'harbor')[0].sure, true);
  assert.equal(social.achievements().find(g => g.game === 'star-catch').points, 1000);
  assert.ok(social.profile('ann').games.some(g => g.name === 'Star Catch'));
  assert.ok(social.news().some(n => n.gameName === 'Star Catch'));
});
