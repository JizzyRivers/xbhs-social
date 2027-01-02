// What somebody wears, as one small picture for the games: avatar and frame
// together, 64 x 64 in DXT1, which is what an Xbox draws from as it is. A
// picture's id is the start of its own BLAKE2b, so a console can check what it
// got, and keep it for good.

import { createHash } from 'crypto';
import { readFile } from 'fs/promises';
import { join } from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import { ITEMS } from '../social/rewards.js';
import { SocialError } from './SocialService.js';

export const FACE = 64;
const ART = fileURLToPath(new URL('../../site/players/cosmetics', import.meta.url));

const to565 = ([r, g, b]) => Math.round(r * 31 / 255) << 11 | Math.round(g * 63 / 255) << 5 | Math.round(b * 31 / 255);
const from565 = c => { const r = c >> 11, g = c >> 5 & 63, b = c & 31; return [r << 3 | r >> 2, g << 2 | g >> 4, b << 3 | b >> 2]; };
const far = (a, b) => (a[0] - b[0]) ** 2 * 3 + (a[1] - b[1]) ** 2 * 6 + (a[2] - b[2]) ** 2;

/** the two ends as given, each of the 16 pixels to the nearest of the four colors between them */
function fit(pixels, a, b) {
  let c0 = to565(a), c1 = to565(b);
  if (c0 < c1) [c0, c1] = [c1, c0];                  // (the other way round would mean three colors and a hole)
  const p = from565(c0), q = from565(c1), mix = (n, m) => p.map((v, i) => Math.floor((v * n + q[i] * m) / 3));
  const table = c0 === c1 ? [p] : [p, q, mix(2, 1), mix(1, 2)], picks = [];
  let wrong = 0;
  for (const x of pixels) {
    let best = 0, least = Infinity;
    table.forEach((t, i) => { const d = far(x, t); if (d < least) { least = d; best = i; } });
    picks.push(best);
    wrong += least;
  }
  return { c0, c1, picks, wrong };
}
function block(pixels) {
  // the line through the colors that spreads them most
  const mean = [0, 1, 2].map(i => pixels.reduce((n, p) => n + p[i], 0) / 16);
  const cov = [0, 1, 2].map(i => [0, 1, 2].map(j => pixels.reduce((n, p) => n + (p[i] - mean[i]) * (p[j] - mean[j]), 0)));
  let axis = cov.reduce((a, b) => (Math.hypot(...b) > Math.hypot(...a) ? b : a));
  for (let i = 0; i < 8; i++) { axis = cov.map(r => r[0] * axis[0] + r[1] * axis[1] + r[2] * axis[2]); const l = Math.hypot(...axis) || 1; axis = axis.map(v => v / l); }
  const along = pixels.map(p => p.reduce((n, v, i) => n + (v - mean[i]) * axis[i], 0));
  const end = t => mean.map((v, i) => Math.min(255, Math.max(0, v + axis[i] * t)));
  let best = fit(pixels, end(Math.max(...along)), end(Math.min(...along)));
  // and the two ends that suit these picks best, as long as that helps
  for (let i = 0; i < 4 && best.wrong; i++) {
    const share = [1, 0, 2 / 3, 1 / 3];
    let aa = 0, ab = 0, bb = 0; const ax = [0, 0, 0], bx = [0, 0, 0];
    best.picks.forEach((k, n) => { const s = share[k], t = 1 - s; aa += s * s; ab += s * t; bb += t * t; pixels[n].forEach((v, c) => { ax[c] += s * v; bx[c] += t * v; }); });
    const det = aa * bb - ab * ab;
    if (Math.abs(det) < 1e-6) break;
    const cap = v => Math.min(255, Math.max(0, v));
    const next = fit(pixels, ax.map((v, c) => cap((v * bb - bx[c] * ab) / det)), bx.map((v, c) => cap((v * aa - ax[c] * ab) / det)));
    if (next.wrong >= best.wrong) break;
    best = next;
  }
  return best;
}
/** RGBA without holes to DXT1 */
export function dxt1(rgba, size) {
  const out = Buffer.alloc(size * size / 2);
  let at = 0;
  for (let y = 0; y < size; y += 4) for (let x = 0; x < size; x += 4) {
    const pixels = [];
    for (let i = 0; i < 16; i++) { const o = ((y + (i >> 2)) * size + x + (i & 3)) * 4; pixels.push([rgba[o], rgba[o + 1], rgba[o + 2]]); }
    const { c0, c1, picks } = block(pixels);
    out.writeUInt16LE(c0, at); out.writeUInt16LE(c1, at + 2);
    out.writeUInt32LE(picks.reduce((n, k, i) => (n | k << i * 2) >>> 0, 0), at + 4);
    at += 8;
  }
  return out;
}

export class FaceService {
  constructor() {
    this.ids = new Map();      // "avatar frame" -> id, or '' while it is not there
    this.pictures = new Map(); // id -> DXT1
  }
  /** draws all there are, once at the start: later nothing has to wait for a picture */
  async load() {
    const raw = async (kind, key) => sharp(await readFile(join(ART, `${kind}-${key}.svg`))).resize(FACE, FACE).ensureAlpha().raw().toBuffer();
    const all = kind => Promise.all(Object.entries(ITEMS).filter(([, it]) => it.kind === kind).map(async ([key]) => [key, await raw(kind, key)]));
    const [avatars, frames] = await Promise.all([all('avatar'), all('frame')]);
    for (const [a, under] of avatars) for (const [f, over] of [['', null], ...frames]) {
      const both = Buffer.from(under);
      if (over) for (let i = 0; i < both.length; i += 4) for (let c = 0; c < 3; c++) both[i + c] = Math.round((over[i + c] * over[i + 3] + under[i + c] * (255 - over[i + 3])) / 255);
      const data = dxt1(both, FACE), id = createHash('blake2b512').update(data).digest('hex').slice(0, 16);
      this.pictures.set(id, data);
      this.ids.set(`${a} ${f}`, id);
      await new Promise(done => setImmediate(done));     // (the store goes on answering)
    }
    return this;
  }
  /** a look's picture: its id, or '' when there is no avatar */
  id(look) { return look.avatar ? this.ids.get(`${look.avatar} ${look.frame ?? ''}`) ?? '' : ''; }
  /** as text: all that a console's answer has room for */
  text(id) {
    const data = this.pictures.get(String(id).trim());
    if (!data) throw new SocialError('face', 'No such picture', 404);
    return data.toString('base64');
  }
}
