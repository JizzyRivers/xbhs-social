'use strict';
/* Checks a MapMaker map of TimeSplitters: Future Perfect (Xbox) before anybody loads it.

   const { validate } = require('./validate');
   validate(buffer) -> { ok: true, version, name, text, story, modes, tileSet, tiles, items }
                    -> { ok: false, version, reason }

   The game trusts every number in a map file: a count that is too large writes over its memory. So this accepts only what the
   MapMaker itself can write: exact sizes, the known chunks in the order in which it writes them, and every index inside its table.
   The console runs the same rules in C (src/online_map.c). When a rule changes, change both and raise VERSION.

   Input: the bytes that the map uses, header.size of them, or a whole file of 32768 bytes with nothing but zeros behind the map (the
   game leaves old memory there: clear it before sending). Numbers are little endian.
   Texts are Latin-1, ended by a zero inside their field, without control characters but the new line: the game takes some as codes for
   sizes and pictures, and copies the digits behind them without a limit. In the result, control characters and 0x80 to 0x9F (of which the game has some
   of its own) are spaces, so there is no tab or new line in it; escape it for HTML all the same. modes: bit n is set when
   mode n, 1 to 14, of the MapMaker's list can be played on the map. No dependencies, no state, does not throw. */

const VERSION = 4;
const WHOLE = 0x8000, MAX_FILE = 0x7FE0, MAGIC = 0xC77667, FORMAT = 301;
const HEADER = 0xC77668, TILES = 0xC77669, ENTRY = 0xC7766B, OBJECT = 0xC7766C, ACTION = 0xC7766D, OBJECTIVE = 0xC7766E,
  GROUP = 0xC7766F, USERS = 0xC77670, SCORE = 0xC77671, COLOURS = 0xC77672, TEXTS = 0xC77673, LIGHTS = 0xC77674,
  PLACES = 0xC77675, END = 0xC7766A;

/* the order in which the game writes them, the fixed size (0: checked below), and how many there may be */
const CHUNKS = new Map([
  [HEADER, [0, 988, 1]], [COLOURS, [1, 256, 1]], [TEXTS, [2, 0, 1]], [LIGHTS, [3, 0, 1]], [PLACES, [4, 0, 1]], [TILES, [5, 0, 1]],
  [ENTRY, [6, 32, 50]], [OBJECT, [7, 0, 50]], [ACTION, [8, 192, 130]], [OBJECTIVE, [9, 544, 30]], [GROUP, [10, 144, 100]],
  [USERS, [11, 8, 1]], [SCORE, [12, 16, 1]],
]);

/* the 45 tile shapes: width, depth, height, bytes in the file, and what one adds to the three limits of a map */
const SHAPES = [
  [2,1,1,56,2,2,2],[1,1,1,56,1,1,1],[2,1,2,56,2,0,1],[2,2,1,72,4,4,9],[2,3,1,64,4,4,9],[2,2,1,120,4,0,6],[1,1,1,72,1,1,1],
  [3,3,2,136,9,9,25],[1,1,1,72,1,1,1],[1,1,1,56,1,1,1],[3,1,1,104,3,3,5],[3,3,2,136,9,9,0],[3,3,1,136,9,9,24],[3,3,2,168,14,14,46],
  [1,1,1,64,1,1,1],[1,1,2,56,2,0,0],[3,3,1,136,9,9,29],[1,1,1,72,1,1,1],[3,1,1,72,3,3,5],[3,1,2,80,7,0,7],[3,3,2,152,13,12,34],
  [3,3,2,144,10,8,26],[3,3,2,144,9,7,19],[3,3,2,152,12,12,34],[3,3,2,152,12,12,40],[3,3,2,136,9,9,21],[3,3,2,144,9,7,19],
  [3,3,2,56,3,3,5],[2,2,2,72,9,5,16],[3,3,2,144,9,7,19],[1,1,1,40,0,0,0],[3,3,2,152,12,12,33],[3,3,2,152,13,12,33],
  [3,3,2,152,14,11,29],[2,2,1,72,4,4,10],[1,1,1,72,1,1,1],[1,1,1,72,1,1,1],[1,1,1,56,1,1,1],[1,1,1,64,1,1,1],[3,3,2,152,14,11,37],
  [1,1,1,72,1,1,1],[3,3,2,248,14,14,46],[3,3,2,200,12,12,40],[2,2,1,120,4,0,6],[2,2,2,72,9,5,16],
];
/* The path nodes of a level come from its tiles: the third column from the end is how many a shape brings, the last but one its nodes for
   items, and this how many links between them. BELOW: shapes with a way down, which bring nothing unless it is open (OPEN in the tile's
   bits). STAIRS bring 1, 4 or 5 nodes, by those bits, and none for items. The game uses the numbers of nodes in the file unchecked. */
const LINKS = [1,0,1,6,5,8,0,16,0,0,2,19,19,32,0,1,20,0,2,7,22,18,13,22,28,12,13,2,10,12,0,21,21,19,6,0,0,0,0,26,0,32,28,8,10];
const BELOW = new Set([6, 13, 16, 17, 24, 39, 40]), STAIRS = new Set([5, 43]), OPEN = 0x9000000;
const MAX_NODES = 2400, MAX_LINKS = 4400, TILE_LINKS = 32, TILE_NODES = 32;
const MAX_TILES = 200, MAX_COST = [2400, 1024, 4400], MAX_THINGS = 50;

/* the category of each of the 80 items, and how many of a category a map may have */
const CATEGORY = [0,0,0,0,0,1,1,2,2,3,14,15,16,17,18,4,5,8,8,8,8,8,8,9,9,9,9,9,9,10,11,12,13,22,23,19,19,20,20,21,21,21,21,35,
  33,33,33,33,33,33,29,29,29,27,27,28,30,30,30,30,30,30,30,30,30,30,31,25,6,32,34,34,36,26,26,26,26,31,31,31];
const MAX_OF = [32,32,16,1,1,1,4,1,32,32,2,2,2,2,2,2,2,2,2,16,16,12,1,16,50,20,20,8,8,8,10,32,20,66,66,4,4];

/* the bit of the header's first number that allows the modes 1 to 14 of the MapMaker's list; mode 1 is the story */
const MODES = [0, 0x80, 4, 4, 2, 1, 4, 4, 4, 4, 0x40, 8, 0x30, 4, 4];

class Bad extends Error {}
const need = (good, reason) => { if (!good) throw new Bad(reason); };

function check(b) {
  if (b.length === WHOLE) {
    const used = b.readInt32LE(16 + 0x248);
    need(used >= 1004 && used <= MAX_FILE, 'size');
    need(b.subarray(used).every(x => x === 0), 'padding');
    b = b.subarray(0, used);
  }
  need(b.length >= 1004 && b.length <= MAX_FILE, 'size');
  const i32 = o => b.readInt32LE(o), u32 = o => b.readUInt32LE(o), i16 = o => b.readInt16LE(o), u16 = o => b.readUInt16LE(o);
  const within = (v, lo, hi, reason) => { need(v >= lo && v <= hi, reason); return v; };
  const text = (o, n, reason) => { const e = b.indexOf(0, o); need(e >= 0 && e < o + n && b.subarray(o, e).every(c => (c >= 32 && c !== 127) || c === 10), reason); return b.toString('latin1', o, e).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').trim(); };
  const share = (o, reason) => need(Math.abs(b.readFloatLE(o)) <= 1.02, reason);                    // a slider: it stops one step late, at -0.01 and 1.01. Not NaN either

  need(u32(0) === MAGIC && i32(4) === FORMAT, 'not a map');

  // the chunks: only known ones, in order, each inside the file, the end exactly at the end
  const list = new Map([...CHUNKS.keys()].map(k => [k, []]));
  let at = 8, last = -1;
  for (;;) {
    need(at + 8 <= b.length, 'chunks');
    const tag = u32(at), size = i32(at + 4);
    if (tag === END) { need(size === at && at + 8 === b.length, 'end'); break; }
    const rule = CHUNKS.get(tag);
    need(rule, 'unknown chunk');
    need(rule[0] >= last, 'chunk order'); last = rule[0];
    need(size > 0 && size <= b.length - at - 8, 'chunk size');
    need(!rule[1] || size === rule[1], 'chunk size');
    const same = list.get(tag);
    need(same.length < rule[2], 'too many chunks');
    same.push({ at: at + 8, size });
    at += 8 + size;
  }
  for (const k of [HEADER, COLOURS, TILES, USERS, SCORE]) need(list.get(k).length === 1, 'missing chunk');
  const entries = list.get(ENTRY), objects = list.get(OBJECT), actions = list.get(ACTION), objectives = list.get(OBJECTIVE), groups = list.get(GROUP);

  // header
  const h = list.get(HEADER)[0].at;
  const numTiles = within(i32(h + 4), 1, MAX_TILES, 'tile count');
  const tileSet = within(u16(h + 0x0A), 1, 5, 'tile set');
  within(i16(h + 0x0E), -1, 57, 'music');
  { const sky = i16(h + 0x10); need(sky === -1 || sky === 0 || (sky >= 58 && sky <= 67), 'sky'); }
  within(b[h + 0x12], 0, 3, 'weather');
  const cast = i16(h + 0x14); need((cast >= 2 && cast <= 11) || cast === 17, 'character set');       // 17: the ten of the map itself
  need(b[h + 0x16] === 10, 'character count');
  for (let i = 0; i < 10; i++) within(i16(h + 0x18 + i * 4), -1, 176, 'character');
  const arms = i16(h + 0x40); need((arms >= 1 && arms <= 9) || arms === 15, 'weapon set');            // 15: the six of the map itself
  need(b[h + 0x42] === 6, 'weapon count');
  for (let i = 0; i < 6; i++) within(i16(h + 0x44 + i * 2), 0, 69, 'weapon');
  const name = text(h + 0x62, 32, 'name'), about = text(h + 0x82, 224, 'text');
  text(h + 0x162, 224, 'text');
  need(b[h + 0x242] === 0, 'layout');
  const flags = u32(h + 0x244);
  need(flags < 0x40000, 'flags');
  need(i32(h + 0x248) === b.length, 'size');

  // tiles, and the items on them
  const counts = new Array(MAX_OF.length).fill(0), cost = [0, 0, 0];
  const tiles = list.get(TILES)[0], end = tiles.at + tiles.size;
  let items = 0, things = entries.length, nodes = 0, spots = 0, links = 0;                        // spots: nodes for items
  const itemNodes = [], tileLinks = [];
  at = tiles.at;
  for (let i = 0; i < numTiles; i++) {
    need(at + 40 <= end, 'tiles');
    const form = within(i32(at), 0, SHAPES.length - 1, 'tile type'), shape = SHAPES[form], open = u32(at + 8) & OPEN;
    const rot = within(b[at + 7], 0, 3, 'tile rotation'), wide = rot & 1 ? shape[1] : shape[0], deep = rot & 1 ? shape[0] : shape[1];
    within(b.readInt8(at + 4), 0, 40 - wide, 'tile place');
    within(b.readInt8(at + 5), 0, 40 - deep, 'tile place');
    within(b.readInt8(at + 6), -2, 4 - shape[2], 'tile place');
    share(at + 0x14, 'light'); share(at + 0x18, 'light');
    within(b[at + 0x22], 0, 3, 'light');
    need(b[at + 0x23] < 2 && i16(at + 0x24) === shape[3], 'tile');
    cost.forEach((_, k) => { cost[k] += shape[4 + k]; });
    if (STAIRS.has(form)) { nodes += open === OPEN ? 5 : open ? 4 : 1; links += LINKS[form]; }
    else if (open || !BELOW.has(form)) { nodes += shape[4]; spots += shape[5]; links += LINKS[form]; }
    const numLinks = u16(at + 0x20);
    need(numLinks <= TILE_LINKS && 40 + numLinks * 8 <= shape[3], 'tile links');
    for (let k = 0; k < numLinks; k++) tileLinks.push([at + 40 + k * 8, at + 42 + k * 8]);
    let n = u16(at + 0x1E), here = 0;
    at += shape[3];
    need(at <= end, 'tiles');
    for (; n; n--) {
      need(at + 28 <= end, 'items');
      const type = within(i16(at + 0x0E), 0, CATEGORY.length - 1, 'item type');
      const own = within(b[at + 0x14], 1, 64, 'item nodes');
      need((here += own) <= TILE_NODES, 'item nodes');
      need(b[at + 0x15] < Math.max(shape[0], shape[1]) && b[at + 0x16] < Math.max(shape[0], shape[1]) && b[at + 0x17] < shape[2], 'item place');
      need(u16(at + 0x10) < 8, 'item direction');
      within(i16(at + 0x12), -1, groups.length - 1, 'item group');
      if (type >= 50 && type <= 55) {
        share(at, 'item');
        if (type >= 53) share(at + 4, 'item');
        within(type >= 53 ? i16(at + 8) : i32(at + 4), 0, 69, 'item weapon');
      } else if (type >= 5 && type <= 8) within(i32(at), -1, 8, 'item number');
      need(++counts[CATEGORY[type]] <= MAX_OF[CATEGORY[type]], 'too many of an item');
      items++; if (type > 9) things++;
      at += 24 + own * 4;
      need(at <= end, 'items');
      itemNodes.push([at - own * 4, type]);
    }
  }
  need(at === end, 'tiles');
  need(things <= MAX_THINGS, 'too many items');
  need(cost.every((c, k) => c <= MAX_COST[k]), 'too much map');

  // the numbers of nodes: 1001 and up for a way, 9001 and up for a place of an item
  need(nodes <= MAX_NODES, 'too much map');
  const isWay = v => v >= 1001 && v <= 1000 + nodes, isSpot = v => v >= 9001 && v <= 9000 + spots;
  for (const [o, type] of itemNodes) need(isSpot(i32(o)) || (isWay(i32(o)) && !(type >= 50 && type <= 55)), 'item node');
  const known = new Set();
  let pairs = 0;
  for (const [a, c] of tileLinks) {
    need(isWay(u16(a)) && isWay(u16(c)), 'tile link');
    if (known.has(u16(c) * 65536 + u16(a))) continue;                       // the same way from its other end
    need(++pairs <= numTiles * 16, 'too many links');
    known.add(u16(a) * 65536 + u16(c));
  }
  need(links + pairs + 5 <= MAX_LINKS, 'too many links');                   // 5: between pairs of teleporters

  for (const { at: o } of entries) {                                        // doors
    within(b.readInt8(o), 0, 39, 'door'); within(b.readInt8(o + 1), -2, 3, 'door'); within(b.readInt8(o + 2), 0, 39, 'door');
    within(b[o + 3], 0, 14, 'door'); within(b[o + 4], 0, 2, 'door');
    within(i16(o + 8), -1, groups.length - 1, 'door');
  }
  objects.forEach(({ at: o, size }, i) => {                                 // characters
    need(size >= 68, 'character');
    text(o, 32, 'character name');
    need(b[o + 0x20] < 6 && i16(o + 0x22) === i, 'character');
    const look = within(u16(o + 0x24), 0, 9, 'character look');
    need(cast !== 17 || i16(h + 0x18 + look * 4) >= 0, 'character look'); within(i16(o + 0x26), -1, 5, 'character weapon');
    within(i16(o + 0x2A), -1, CATEGORY.length - 1, 'character item');
    const n = within(u16(o + 0x2C), 0, 8, 'character places');
    need(size >= 68 + n * 4 && size <= 112, 'character');
    need(b[o + 0x30] < 8 && u32(o + 0x34) < 8 && u16(o + 0x42) < 50, 'character');
    for (let k = 0; k < n; k++) { need(b[o + 0x46 + k * 4] < numTiles, 'character place'); need(isWay(u16(o + 0x44 + k * 4)) || isSpot(u16(o + 0x44 + k * 4)), 'character node'); }
  });

  // the script
  const kinds = [0, 0, 0];
  let messages = 0;
  for (const { at: o } of actions) {
    const kind = within(i32(o), 0, 2, 'action'), type = within(i32(o + 4), 0, 15, 'action type');
    need(++kinds[kind] <= [30, 50, 50][kind], 'too many actions');
    if (kind === 2 && type === 7) need(++messages <= 45, 'too many messages');
    within(i32(o + 8), 0, 25, 'action verb');
    if (kind && type === 2) within(i16(o + 0x0E), 0, objects.length - 1, 'action target');
    else within(i16(o + 0x0E), -1, objects.length - 1, 'action target');
    within(i16(o + 0x0C), kind && type !== 2 && type !== 8 ? 0 : -1, groups.length - 1, 'action group');
    if (kind && type === 1) need(i32(o + 0x10) <= 8000 || isSpot(i32(o + 0x10)), 'action node');
    if (kind && type >= 3 && type <= 5) need(i32(groups[i16(o + 0x0C)].at + 0x80) === type, 'action group');       // areas, clocks, counters: room for as many as there are groups
    const part = i32(o + 0xAC); need(part === -1 || (part >= 1 && part <= 8), 'action section');
    text(o + 0x20, 64, 'action text'); text(o + 0x60, 64, 'action text');
    within(i32(o + 0xA4), -1, objectives.length - 1, 'action objective');
  }
  for (const { at: o } of objectives) {
    within(i32(o), -1, actions.length - 1, 'objective'); within(b[o + 4], 0, 1, 'objective type');
    const n = within(i32(o + 0x50), 0, 10, 'conditions'), m = within(i32(o + 0x88), 0, 50, 'results');
    for (let k = 0; k < n; k++) { within(i32(o + 0x54 + k * 4), 0, actions.length - 1, 'condition'); within(b[o + 0x7C + k], 0, 3, 'condition'); }
    for (let k = 0; k < m; k++) within(i32(o + 0x8C + k * 4), 0, actions.length - 1, 'result');
  }
  let texts = 0, lights = 0, places = 0;
  const shown = { 4: 0, 5: 0 };                                              // clocks and counters on the screen
  for (const { at: o } of groups) {
    text(o, 32, 'group name');
    const kind = within(i32(o + 0x80), 0, 15, 'group kind'), index = i16(o + 0x74), count = b[o + 0x76];
    within(i32(o + 0x84), -1, CATEGORY.length - 1, 'group item');
    if (kind === 4 || kind === 5) need(i32(o + 0x88) !== 1 || ++shown[kind] <= 8, 'too many clocks');
    if (kind === 15) within(i32(o + 0x7C), 0, actions.length - 1, 'group action');
    if (kind === 7 || kind === 9 || kind === 14) {
      within(count, 0, 3, 'group'); need(index >= 0 && index % 64 === 0 && index + count * 64 <= 19200, 'group text'); texts += count;
    } else if (kind === 10) {
      within(index, 0, 99, 'group light'); lights += within(count, 0, 1, 'group');
      const n = within(i32(o + 0x70), 0, 10, 'group tiles');
      for (let k = 0; k < n; k++) within(i32(o + 0x24 + k * 8), 1, numTiles, 'group tile');
    } else if (kind === 3) {
      const n = within(i32(o + 0x20), 0, 9, 'group tiles');
      within(index, 0, 500 - 9, 'group place'); places += n;
      for (let k = 0; k < n; k++) within(i32(o + 0x24 + k * 8), 0, numTiles - 1, 'group tile');
    }
  }
  const sizeOf = k => (list.get(k)[0] || { size: 0 }).size, up = n => (n + 15) & ~15;
  need(sizeOf(TEXTS) === up(texts * 64) && texts <= 300, 'texts');
  need(sizeOf(LIGHTS) === up(lights * 20), 'lights');
  need(sizeOf(PLACES) === places * 8 && places <= 375, 'places');
  for (let k = 0; k < texts; k++) text(list.get(TEXTS)[0].at + k * 64, 64, 'texts');

  // what can be played: the game's own answer (one bit for a group of modes) without the modes that the author has switched off
  const able = u32(h);
  let modes = 0;
  MODES.forEach((bits, k) => { if (able & bits && !(flags >> k & 1)) modes |= 1 << k; });
  return { name, text: about, story: !!(modes & 2), modes, tileSet, tiles: numTiles, items };
}

function validate(buffer) {
  try {
    return { ok: true, version: VERSION, ...check(buffer) };
  } catch (e) {
    return { ok: false, version: VERSION, reason: e instanceof Bad ? e.message : 'unreadable' };
  }
}

module.exports = { validate, VERSION, MAX_FILE };
