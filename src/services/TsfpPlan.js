// What a plan of a map needs, from the map file, as base64 for
// site/timesplitters/plan.js to draw. Only for a map the checker has passed.
//
//   PLAN, tiles, dots, doors               one byte each
//   a tile   type, x, y, level, rotation
//   a dot    what, x, y, level             (DOTS below)
//   a door   x, y, level, side, kind
//
// x grows to the right and y downwards, as on the MapMaker's screen; levels are
// 2 up from the file's (2 is the ground). What the bytes of the file mean was
// worked out by TSFP-Online; the doors are from the code only.

const HEADER = 0xC77668, TILES = 0xC77669, END = 0xC7766A, DOOR = 0xC7766B;
export const PLAN = 2;       // raise it when the bytes change: the plans are made again

// the items worth a dot: 0 start, 1 gun, 2 health or armour, 3 bag or base, 4 teleporter.
// (Not the characters, zones and switches: they would give a story away)
const DOTS = new Map([[0, [0, 1, 2, 3, 4]], [1, [17, 18, 19, 20, 21, 22]], [2, [35, 36, 37, 38]], [3, [15, 16, 33, 34]], [4, [10, 11, 12, 13, 14]]]
  .flatMap(([dot, types]) => types.map(t => [t, dot])));

export function planOf(b) {
  try {
    const tiles = [], dots = [], doors = [];
    let numTiles = 0;
    for (let at = 8; ;) {
      const tag = b.readUInt32LE(at), size = b.readInt32LE(at + 4), o = at + 8;
      if (tag === END) break;
      if (size <= 0) return '';
      if (tag === HEADER) numTiles = b.readInt32LE(o + 4);
      if (tag === TILES) readTiles(b, o, Math.min(numTiles, 200), tiles, dots);
      if (tag === DOOR && doors.length < 250) doors.push([b[o], b[o + 2], b.readInt8(o + 1) + 2, b[o + 3], b[o + 4]]);
      at = o + size;
    }
    if (!tiles.length) return '';
    return Buffer.from([PLAN, tiles.length, dots.length, doors.length, ...tiles.flat(), ...dots.flat(), ...doors.flat()]).toString('base64');
  } catch { return ''; }
}

function readTiles(b, at, count, tiles, dots) {
  const seen = new Set();
  for (let i = 0; i < count; i++) {
    const x = b[at + 4], y = b[at + 5], level = b.readInt8(at + 6) + 2;
    tiles.push([b[at], x, y, level, b[at + 7] & 3]);
    let items = b.readUInt16LE(at + 0x1E);
    at += b.readInt16LE(at + 0x24);
    for (; items; items--) {
      const dot = DOTS.get(b.readInt16LE(at + 0x0E));
      const d = [dot, x + b[at + 0x15], y + b[at + 0x16], level + b[at + 0x17]];
      if (dot !== undefined && !seen.has(d.join()) && dots.length < 250) { seen.add(d.join()); dots.push(d); }
      at += 24 + b[at + 0x14] * 4;
    }
  }
}
