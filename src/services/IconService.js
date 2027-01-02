// The picture of each achievement. Ours are in site/players/icons; staff can put
// one from the game in its place, kept in award-icons/ in the store folder.

import { createHash } from 'crypto';
import { existsSync, readdirSync, readFileSync, rmSync } from 'fs';
import { mkdir, rename, writeFile } from 'fs/promises';
import { join } from 'path';
import sharp from 'sharp';
import { SocialError } from './SocialService.js';
import { isOurs } from './GameSheets.js';
import { GAMES } from '../social/games.js';

export const MAX_ICON = 4 * 1024 * 1024;
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);

export class IconService {
  constructor(contentRoot) {
    this.dir = join(contentRoot, 'award-icons');
    this.marks = new Map();
    if (existsSync(this.dir)) for (const f of readdirSync(this.dir)) if (f.endsWith('.webp')) this._mark(f.slice(0, -5), readFileSync(join(this.dir, f)));
  }
  _mark(key, data) { this.marks.set(key, createHash('sha256').update(data).digest('hex').slice(0, 12)); }
  _key(game, award) {
    if (!own(own(GAMES, game ?? '')?.awards ?? {}, award ?? '')) throw new SocialError('icon', 'No such achievement', 404);
    return `${game}.${award}`;
  }
  /** its address has the picture's mark in it, so it can be kept for good */
  url(game, award) {
    const mark = this.marks.get(`${game}.${award}`);
    return mark ? `/api/social/v1/icons/${game}/${award}/${mark}.webp` : isOurs(game) ? `/players/icons/${game}/${award}.svg?v=e89f2730` : `/players/icons/any.svg?v=e89f2730`;
  }
  file(game, award) {
    const key = this._key(game, award);
    if (!this.marks.has(key)) throw new SocialError('icon', 'No such picture', 404);
    return join(this.dir, key + '.webp');
  }
  async put(game, award, data) {
    const key = this._key(game, award), path = join(this.dir, key + '.webp');
    let icon;
    try {
      const it = sharp(data, { limitInputPixels: 4096 * 4096 }), { format } = await it.metadata();
      if (!['png', 'jpeg', 'webp', 'gif'].includes(format)) throw new Error(format);
      icon = await it.resize(128, 128, { fit: 'cover' }).webp({ quality: 90 }).toBuffer();
    } catch { throw new SocialError('icon', 'A PNG, JPG, GIF or WebP picture, please'); }
    await mkdir(this.dir, { recursive: true });
    await writeFile(path + '.new', icon);
    await rename(path + '.new', path);
    this._mark(key, icon);
    return this.url(game, award);
  }
  /** back to ours */
  remove(game, award) {
    const key = this._key(game, award);
    rmSync(join(this.dir, key + '.webp'), { force: true });
    this.marks.delete(key);
    return this.url(game, award);
  }
}
