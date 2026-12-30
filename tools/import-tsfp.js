#!/usr/bin/env node
// Puts TimeSplitters maps from an archive in the list.
//   node tools/import-tsfp.js STORE_DIR FOLDER [--dry]
// FOLDER has list.json, [{ file, author }], and the maps, 32768 bytes each.
// The store must be stopped: it keeps the list in its memory and would write
// over this. Safe to run again: a map that is there already stays as it is.
import { existsSync, mkdtempSync, cpSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { basename, join } from 'path';
import { TsfpService } from '../src/services/TsfpService.js';
import { validate } from '../src/tsfp/validator.js';

const [store, folder] = process.argv.slice(2), dry = process.argv.includes('--dry');
if (!store || !folder || !existsSync(join(store, 'tsfp/index.json'))) { console.error('Usage: import-tsfp.js STORE_DIR FOLDER [--dry]   (STORE_DIR/tsfp/index.json must be there)'); process.exit(1); }
let root = store;
if (dry) { root = mkdtempSync(join(tmpdir(), 'tsfp-dry-')); cpSync(join(store, 'tsfp'), join(root, 'tsfp'), { recursive: true }); }
const tsfp = new TsfpService(root, validate), n = { new: 0, there: 0, refused: 0 };
for (const { file, author } of JSON.parse(readFileSync(join(folder, 'list.json'), 'utf8'))) {
  try {
    const { map, isNew } = tsfp.bring(readFileSync(join(folder, basename(file))), author);
    n[isNew ? 'new' : 'there']++;
    console.log(isNew ? 'new    ' : 'there  ', map.code, map.name, '-', map.author);
  } catch (e) { n.refused++; console.log('refused', file, e.message); }
}
tsfp.save();
if (dry) rmSync(root, { recursive: true });
console.log(`${dry ? 'would be: ' : ''}${n.new} new, ${n.there} there already, ${n.refused} refused`);
process.exit(n.refused ? 2 : 0);
