// What people wear, for the games: the pictures, and the `look` lines a console gets.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AccountService } from '../src/services/AccountService.js';
import { SocialService, helloSeal, sessionKey, upSeal } from '../src/services/SocialService.js';
import { FaceService, dxt1 } from '../src/services/FaceService.js';

const roots = [];
after(() => roots.forEach(d => rmSync(d, { recursive: true, force: true })));

test('DXT1: one color, two colors, and never the order that means a hole', () => {
  const flat = Buffer.alloc(64, 255);                                   // 4 x 4 white
  assert.equal(dxt1(flat, 4).toString('hex'), 'ffffffff00000000');
  const two = Buffer.alloc(64, 255);
  for (let i = 0; i < 8; i++) two.fill(0, i * 4, i * 4 + 3);            // the upper half black
  assert.equal(dxt1(two, 4).toString('hex'), 'ffff000055550000');
  const noise = randomBytes(64 * 64 * 4), out = dxt1(noise, 64);
  assert.equal(out.length, 2048);
  for (let i = 0; i < 2048; i += 8) assert.ok(out.readUInt16LE(i) > out.readUInt16LE(i + 2) || out.readUInt32LE(i + 4) === 0);
});

test('the pictures', async () => {
  const faces = await new FaceService().load();
  assert.equal(faces.id({}), ''); assert.equal(faces.id({ frame: 'steel' }), '', 'a frame alone is no picture');
  const id = faces.id({ avatar: 'duke' }), framed = faces.id({ avatar: 'duke', frame: 'steel' });
  assert.match(id, /^[0-9a-f]{16}$/); assert.notEqual(id, framed);
  const text = faces.text(id + '\n'), data = Buffer.from(text, 'base64');
  assert.equal(text.length, 2732); assert.equal(data.length, 2048);
  assert.equal(createHash('blake2b512').update(data).digest('hex').slice(0, 16), id, 'a console can check it');
  for (const bad of ['', '0'.repeat(16), '../x']) assert.throws(() => faces.text(bad), { word: 'face', status: 404 });
});

async function people(count) {
  const root = mkdtempSync(join(tmpdir(), 'faces-')); roots.push(root);
  const accounts = new AccountService(root), clock = { t: Date.UTC(2027, 0, 1) }, social = new SocialService(root, accounts, () => clock.t);
  const worn = new Map(), users = [];
  social.rewards = { look: id => worn.get(id) ?? {}, open() {} };
  social.faces = { id: look => (look.avatar ? look.avatar.padEnd(16, '0') : '') };
  for (let i = 0; i < count; i++) users.push(await accounts.create({ username: `player_with_name_${String(i).padStart(2, '0')}`, password: 'correct horse battery' }));
  for (const u of users.slice(1)) { social.ask(users[0].id, u.username); social.answer(u.id, users[0].username, true); }
  const code = accounts.addKey(users[0], 'Xbox').code.replaceAll('-', '');
  const xbox = {
    n: 0,
    hello() {
      const nonce = randomBytes(16).toString('hex'), line = `hello\t${code.slice(0, 4)}\t${nonce}\t${randomBytes(32).toString('hex')}\tbruteforce\t1`;
      const [, id, ours] = social.hello(`${line}\nseal\t${helloSeal(code.slice(4), line)}\n`).split('\n')[0].split('\t');
      Object.assign(this, { id, n: 0, key: sessionKey(code.slice(4), nonce, ours) });
    },
    send(n, ...lines) { const text = [`${this.id}\t${n}`, ...lines, ''].join('\n'); return social.turn(`${text}seal\t${upSeal(this.key, text)}\n`); },
    looks(...lines) { return this.send(++this.n, ...lines).split('\n').filter(l => l.startsWith('look\t')).map(l => l.split('\t').slice(1)); },
  };
  xbox.hello();
  return { social, worn, users, xbox, name: i => users[i].username };
}

test('look: only for a game that asks, once, and again when it changed', async () => {
  const { worn, users: [me, bob], xbox, name, social } = await people(3);
  worn.set(bob.id, { avatar: 'ace', color: '#ffb52e', title: 'Deck crew' });
  assert.deepEqual(xbox.looks(), []);
  assert.deepEqual(xbox.looks('looks'), [[name(1), 'ace0000000000000', 'ffb52e', 'Deck crew']], 'and nothing about those who wear nothing');
  assert.deepEqual(xbox.looks('looks'), []);
  worn.set(me.id, { title: 'Player 2' });
  const answer = xbox.send(++xbox.n, 'looks');
  assert.match(answer, new RegExp(`^look\t${name(0)}\t\t\tPlayer 2$`, 'm'));
  assert.equal(xbox.send(xbox.n, 'looks'), answer, 'the answer got lost: the same again');
  worn.delete(bob.id);
  assert.deepEqual(xbox.looks('looks'), [[name(1), '', '', '']], 'taken off');
  // no friend for a while, and then again
  worn.set(bob.id, { color: '#ffffff' }); assert.equal(xbox.looks('looks').length, 1);
  social.drop(me.id, bob.username); assert.deepEqual(xbox.looks('looks'), []);
  social.ask(me.id, bob.username); social.answer(bob.id, me.username, true);
  assert.equal(xbox.looks('looks').length, 1);
  xbox.hello(); assert.equal(xbox.looks('looks').length, 2, 'a new session starts over');
});

test('look: fifty friends dressed up do not fit in one answer, and all come', async () => {
  const { worn, users, xbox } = await people(51);
  for (const u of users) worn.set(u.id, { avatar: 'ace', color: '#ffb52e', title: 'Finished Midway in time' });
  const seen = new Set();
  for (let i = 0; i < 4; i++) {
    const answer = xbox.send(++xbox.n, 'looks');
    assert.ok(Buffer.byteLength(answer) < 4400, 'fits into a console');
    for (const l of answer.split('\n')) if (l.startsWith('look\t')) { assert.ok(!seen.has(l)); seen.add(l); }
  }
  assert.equal(seen.size, 51);
});
