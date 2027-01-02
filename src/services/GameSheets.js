// Games that other people made and that are on Harbor too: friends, records and
// achievements. Each has a sheet, harbor.json in its zip (src/social/sheet.js).
//
// games/<id>.json in the store folder: the sheet, and in `store` whose it is and
// which app. They are put with our own games (GAMES) when the store starts and
// when somebody of the staff takes the app in. To take one off again: move its
// file away and restart. What people earned there stays and comes back with it.

import { execFile } from 'child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { promisify } from 'util';
import sharp from 'sharp';
import { writeJson } from './AccountService.js';
import { APPS, GAMES } from '../social/games.js';
import { LIMITS, changes, readSheet } from '../social/sheet.js';

const run = promisify(execFile);
const OURS = new Set([...Object.keys(GAMES), ...Object.keys(APPS)]);
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);
export const SHEET = 'harbor.json', EXAMPLE = 'star-catch';      // (the template's own game)
const iconPath = award => `harbor/${award}.png`;

export class SheetError extends Error {
  constructor(faults) { super(`harbor.json: ${faults.length === 1 ? 'one thing is' : `${faults.length} things are`} not right. ${faults.slice(0, 12).join('. ')}`); this.status = 400; this.faults = faults; }
}

export class GameSheets {
  constructor(contentRoot) {
    this.dir = join(contentRoot, 'games');
    this.kept = {};                 // id -> { owner, app, at }
    if (existsSync(this.dir)) for (const f of readdirSync(this.dir).sort()) {
      if (!f.endsWith('.json')) continue;
      try {
        const { store, ...sheet } = JSON.parse(readFileSync(join(this.dir, f), 'utf8'));
        const { faults, game } = readSheet(sheet);
        if (faults.length) throw new SheetError(faults);
        if (OURS.has(sheet.id) || own(this.kept, sheet.id)) throw new Error(`there is a game "${sheet.id}" already`);
        this._put(sheet.id, game, store ?? {});
      } catch (e) { console.error(`[games] ${f}:`, e.message); }
    }
  }
  _put(id, game, store) { GAMES[id] = game; this.kept[id] = store; }
  ofApp(app) { return Object.keys(this.kept).find(id => app && this.kept[id].app === app) ?? null; }

  /** the sheet in a zip, checked: { sheet, game, icons: [achievements with a picture], news: [what is different] }, or null when there is none.
      owner: who sends it in. app: the store's entry it is a new version of, or null */
  async inZip(path, names, owner, app = null) {
    if (!names.includes(SHEET)) {
      const near = names.find(n => n.split('/').pop().toLowerCase() === SHEET);
      if (near) throw new SheetError([`it is at "${near.slice(0, 80)}". It goes at the top of the zip, next to default.xbe, in small letters`]);
      return null;
    }
    let sheet;
    try { sheet = JSON.parse((await this._take(path, SHEET, LIMITS.file)).toString('utf8').replace(/^\uFEFF/, '')); }
    catch (e) { throw new SheetError([e instanceof SyntaxError ? `that is not JSON: ${e.message.slice(0, 120)}` : `it could not be read, or it is over ${LIMITS.file / 1024} KB`]); }
    const got = this.check(sheet, owner, app), icons = [];
    for (const key of Object.keys(got.game.awards)) {
      const name = iconPath(key);
      if (!names.includes(name)) continue;
      try {
        const { format, width, height } = await sharp(await this._take(path, name, LIMITS.icon), { limitInputPixels: 4096 * 4096 }).metadata();
        if (format !== 'png' || width < 64 || height < 64) throw 0;
      } catch { throw new SheetError([`${name} should be a PNG of 64 x 64 or more, and ${LIMITS.icon / 1048576} MB at most`]); }
      icons.push(key);
    }
    return { sheet, icons, ...got };
  }
  async _take(path, name, max) { return (await run('unzip', ['-p', path, name], { maxBuffer: max, timeout: 30_000, encoding: 'buffer' })).stdout; }

  /** throws with all that is wrong with it */
  check(sheet, owner, app = null) {
    const { faults, game } = readSheet(sheet);
    if (!game) throw new SheetError(faults);
    if (sheet.id === EXAMPLE) throw new SheetError([`"${EXAMPLE}" is the example's id: give your game one of its own`]);
    const old = own(this.kept, sheet.id), before = this.ofApp(app);
    if (OURS.has(sheet.id) || (old && (old.owner !== owner || (old.app && old.app !== app)))) throw new SheetError([`the id "${sheet.id}" is another game's: pick another one`]);
    if (before && before !== sheet.id) throw new SheetError([`this app is the game "${before}" on Harbor: its id has to stay`]);
    const { gone, news } = old ? changes(GAMES[sheet.id], game) : { gone: [], news: [] };
    if (gone.length) throw new SheetError(gone);
    return { game, news };
  }

  /** the staff took it in. icons: IconService */
  async add(sheet, { owner, app, zip, pictures, icons, at = Date.now() }) {
    const { game } = this.check(sheet, owner, app), store = { owner, app, at };
    mkdirSync(this.dir, { recursive: true });
    writeJson(join(this.dir, sheet.id + '.json'), { ...sheet, store });
    this._put(sheet.id, game, store);
    for (const key of pictures ?? []) {
      try { await icons.put(sheet.id, key, await this._take(zip, iconPath(key), LIMITS.icon)); }
      catch (e) { console.error(`[games] ${sheet.id} ${key}:`, e.message); }        // (it has the plain badge then)
    }
    return game;
  }
}
/** the games we made ourselves: only these have roles on our Discord server, and badges of their own on the website */
export const isOurs = id => OURS.has(id);
