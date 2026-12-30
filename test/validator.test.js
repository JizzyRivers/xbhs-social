// The game's own map checker behind the store's door, with the smallest map it takes
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import './window.js';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TsfpService } from '../src/services/TsfpService.js';
import { validate } from '../src/tsfp/validator.js';
import { planOf } from '../src/services/TsfpPlan.js';
import '../site/timesplitters/plan.js';

const dir = mkdtempSync(join(tmpdir(), 'tsfp-test-'));
after(() => rmSync(dir, { recursive: true, force: true }));

function smallest({ name = 'One Room', text = 'Nothing in it', able = 0x85, off = [2], tiles = [{}] } = {}) {
  const b = Buffer.alloc(0x8000);
  let at = 0;
  const int = v => { b.writeUInt32LE(v, at); at += 4; };
  const chunk = (tag, size) => { int(tag); int(size); const o = at; at += size; return o; };
  int(0xC77667); int(301);
  const h = chunk(0xC77668, 988);
  chunk(0xC77672, 256);
  const tile = chunk(0xC77669, tiles.reduce((n, t) => n + 56 + (t.items?.length ?? 0) * 28, 0));
  chunk(0xC77670, 8);
  chunk(0xC77671, 16);
  const end = at;
  int(0xC7766A); int(end);
  b.writeInt32LE(tiles.length, h + 4);
  b.writeUInt16LE(3, h + 0x0A);          // tile set
  b.writeInt16LE(2, h + 0x14);           // characters
  b[h + 0x16] = 10;
  b.writeInt16LE(1, h + 0x40);           // weapons
  b[h + 0x42] = 6;
  b.write(name, h + 0x62, 31, 'latin1');
  b.write(text, h + 0x82, 223, 'latin1');
  b.writeUInt32LE(able, h);              // story, bagtag and the deathmatch group
  b.writeUInt32LE(off.reduce((a, n) => a | 1 << n, 1), h + 0x244);   // modes switched off; bit 0 is always there
  b.writeInt32LE(at, h + 0x248);
  let o = tile;
  for (const { type = 1, x = 0, y = 0, level = 0, rot = 0, items = [] } of tiles) {   // shapes of 56 bytes only: 0, 1, 2, 9, 15, 27, 37
    b.writeInt32LE(type, o);
    b[o + 4] = x; b[o + 5] = y; b.writeInt8(level, o + 6); b[o + 7] = rot;
    b.writeUInt16LE(items.length, o + 0x1E);
    b.writeInt16LE(56, o + 0x24);
    o += 56;
    for (const item of items) {
      const [kind, ix = 0, iy = 0, up = 0] = [item].flat();
      b.writeInt16LE(kind, o + 0x0E); b.writeInt16LE(-1, o + 0x12); b[o + 0x14] = 1; b[o + 0x15] = ix; b[o + 0x16] = iy; b[o + 0x17] = up; b.writeInt32LE(9001, o + 24);
      o += 28;
    }
  }
  return { b, h, tile, used: at };
}

test('a real map goes in, with what the checker read from it', () => {
  const store = new TsfpService(dir, validate);
  const { b } = smallest({ name: 'Café\nBar\x85' });
  assert.equal(validate(b).reason, undefined);
  const { map, isNew } = store.add(b, { author: 'Harry', ownerKey: 'k', ip: '1' });
  assert.ok(isNew);
  assert.deepEqual([map.name, map.text, map.story, map.tileSet, map.state], ['Café Bar', 'Nothing in it', true, 3, 'pending']);
  store.setState(map, 'listed');
  // 2 is switched off, the shape of the map rules out the rest
  assert.deepEqual(Array.from({ length: 14 }, (_, i) => i + 1).filter(mode => store.list({ mode }).total), [1, 3, 5, 6, 7, 8, 9, 13, 14]);
});

test('as players make them: no description, story only, a light slider one step past its end', () => {
  const store = new TsfpService(dir, validate);
  const m = smallest({ name: 'Plain', text: '', able: 0x80, off: [] });
  m.b.writeFloatLE(1.01, m.tile + 0x14);
  m.b.writeFloatLE(-0.01, m.tile + 0x18);
  const { map } = store.add(m.b, {});
  assert.deepEqual([map.text, map.modes, map.story], ['', 2, true]);
});

test('the plan: tiles, dots and doors, turned and to scale', () => {
  const m = smallest({ tiles: [{ type: 27, x: 10, y: 5, items: [0, 17, 57, 0] }, { type: 2, x: 13, y: 5, rot: 1, items: [[35, 0, 1, 1]] }, { type: 1, x: 39, y: 39, level: -2, rot: 3 }] });
  const plan = planOf(m.b);
  assert.deepEqual([...Buffer.from(plan, 'base64')], [2, 3, 3, 0,
    27, 10, 5, 2, 0, 2, 13, 5, 2, 1, 1, 39, 39, 0, 3,
    0, 10, 5, 2, 1, 10, 5, 2, 2, 13, 6, 3]);                     // the character is no dot, the second start is the first
  const svg = window.tsfpPlan(plan, '<b>"x"');
  assert.match(svg, /viewBox="0 0 308 358"/);                    // 30 by 35 cells
  assert.equal(svg.match(/<circle/g).length, 3);
  assert.ok(!svg.includes('<b>'));
  assert.match(svg, /3 tiles, 3 levels/);
  // the ramp points right; a quarter turn clockwise and it goes down: low end at 13,5, high end at 13,6
  const at = (x, y) => `M${(x - 10) * 10 + 4} ${(y - 5) * 10 + 4}h10v10h-10z`;
  assert.ok(svg.includes(`<path d="${at(13, 5)}" fill="#00e0ee"`) && svg.includes(`<path d="${at(13, 6)}" fill="#00ff80"`));
  assert.ok(svg.includes(`<path d="${at(11, 5)}${at(11, 6)}${at(11, 7)}" fill="#00ff80"`));    // the way over the pit
  assert.ok(svg.includes('fill="#ff3355" fill-opacity="0.3"'));
  for (const bad of ['', undefined, '%%%', 'AAAA', '//////8=', plan.slice(0, -4)]) assert.equal(window.tsfpPlan(bad), '');
  assert.equal(planOf(Buffer.alloc(0x8000)), '');
  assert.equal(planOf(Buffer.alloc(10)), '');
});

test('every shape in every direction stays inside its box', () => {
  const sizes = readFileSync(new URL('../src/tsfp/validator.cjs', import.meta.url), 'utf8').match(/const SHAPES = \[([\s\S]*?)\n\];/)[1].match(/\[[\d,]+\]/g).map(s => JSON.parse(s));
  assert.equal(sizes.length, 45);
  sizes.forEach(([w, d, h], type) => [0, 1, 2, 3].forEach(rot => {
    const svg = window.tsfpPlan(Buffer.from([2, 1, 0, 0, type, 0, 0, 0, rot]).toString('base64'));
    const cells = [...svg.matchAll(/M([\d.]+) ([\d.]+)h10v10h-10z/g)], xs = cells.map(c => +c[1]), ys = cells.map(c => +c[2]);
    const wide = (Math.max(...xs) - Math.min(...xs)) / 10 + 1, deep = (Math.max(...ys) - Math.min(...ys)) / 10 + 1;
    assert.deepEqual([wide, deep], rot & 1 ? [d, w] : [w, d], `shape ${type} turned ${rot}`);
    assert.ok(+/(\d) level/.exec(svg)[1] <= h, `shape ${type}`);
  }));
});

test('plans of an older kind are made again', async () => {
  const store = new TsfpService(dir, validate);
  const { map } = store.add(smallest({ name: 'Older' }).b, {});
  const right = map.plan;
  Object.assign(map, { plan: 'AAAA', planned: 1 });
  store.save();
  const later = new TsfpService(dir, validate);
  await later.planAgain();
  assert.equal(later.get(map.code).plan, right);
});

test('a damaged one stays out', () => {
  const store = new TsfpService(dir, validate);
  const refused = (change, reason) => {
    const m = smallest({ name: 'Bad' });
    change(m);
    assert.throws(() => store.add(m.b, {}), e => e.word === 'invalid' && e.message === reason, reason);
  };
  refused(({ b }) => b.fill(0), 'size');
  refused(({ b }) => { b[0] ^= 1; }, 'not a map');
  refused(({ b }) => { b[0x7FFF] = 1; }, 'padding');                          // old memory behind the map
  refused(({ b, h }) => b.writeInt32LE(100000, h + 4), 'tile count');
  refused(({ b, tile }) => b.writeInt32LE(45, tile), 'tile type');
  refused(({ b, tile }) => { b[tile + 4] = 40; }, 'tile place');
  refused(({ b, tile }) => b.writeFloatLE(1.5, tile + 0x14), 'light');
  refused(({ b, tile }) => b.writeFloatLE(NaN, tile + 0x18), 'light');
  refused(({ b, h }) => { b[h + 0x62] = 9; }, 'name');                         // the game takes control characters as codes
  refused(({ b, tile }) => { b[tile + 0x20] = 3; }, 'tile links');            // room for two
  refused(({ b, tile }) => { b[tile + 0x20] = 1; }, 'tile link');             // from node 0 to node 0
  refused(({ b, h }) => b.fill(65, h + 0x62, h + 0x82), 'name');               // no zero at the end
  // the store wants the whole 32768 bytes, whatever the checker says
  const { b, used } = smallest();
  assert.equal(validate(b.subarray(0, used)).ok, true);
  assert.throws(() => store.add(b.subarray(0, used), {}), e => e.word === 'size');
});
