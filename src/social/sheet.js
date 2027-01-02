// A game's sheet (harbor.json): what it can send in, its records and its
// achievements. This one file checks it everywhere: in the store, on the website
// (/developers/) and in the template's tools/check.mjs. It needs nothing else.
//
// What each part means: docs/HARBOR-JSON.md

export const POINTS = 1000;
export const LIMITS = {
  file: 256 * 1024, icon: 1024 * 1024, modes: 12, maps: 300, stats: 24, boards: 12,
  least: 10, awards: 150, worth: 100,          // achievements: at least and at most so many, and what one can be worth
  name: 31, title: 48, words: 90, label: 60,   // letters; the consoles have no more room
  stat: 999_999_999, count: 1_000_000, hours: 1000,
};
const ID = /^[a-z][a-z0-9-]{1,22}[a-z0-9]$/, KEY = /^[a-z0-9][a-z0-9_-]{0,23}$/, STAT = /^[a-z][a-z0-9_]{0,15}$/;
const TAKEN = ['constructor', 'prototype', 'stop', 'gamerscore', 'harbor', 'index', 'staff', 'default', 'proteus', 'nomad', 'pharos'];
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);
const plain = o => !!o && typeof o === 'object' && !Array.isArray(o);

/** sheet: what JSON.parse gave. {faults: [words], game: as in src/social/games.js, or null when there are faults} */
export function readSheet(sheet) {
  const faults = [], bad = (where, why) => { if (faults.length < 50) faults.push(`${where}: ${why}`); };
  if (!plain(sheet)) return { faults: ['harbor.json: should be { ... }'], game: null };
  const only = (o, where, keys) => { for (const k of Object.keys(o)) if (!keys.includes(k)) bad(where, `"${k}" is not something the store knows. There is: ${keys.join(', ')}`); };
  const text = (v, where, max) => {
    if (typeof v !== 'string' || !v.trim()) bad(where, 'needs words');
    else if (v.length > max) bad(where, `${v.length} letters, and ${max} is the most the Xbox has room for`);
    else if (!/^[\x20-\x7e]+$/.test(v) || v !== v.trim()) bad(where, 'plain letters, digits and signs only (ASCII), without spaces around them');
    else return v;
    return '?';
  };
  const whole = (v, where, min, max) => { if (!Number.isInteger(v) || v < min || v > max) bad(where, `a whole number from ${min} to ${max.toLocaleString('en')}`); return v; };
  const yes = (v, where) => { if (v !== undefined && typeof v !== 'boolean') bad(where, 'true or false'); return v === true; };
  const named = (o, where, kind, max) => {
    const out = {};
    if (!plain(o) || !Object.keys(o).length) { bad(where, 'needs at least one'); return out; }
    if (Object.keys(o).length > max) bad(where, `${max} at most`);
    for (const k of Object.keys(o).slice(0, max)) if (!kind.test(k) || k in Object.prototype) bad(`${where}.${k}`, 'an id is small letters and digits, 24 at most'); else out[k] = o[k];
    return out;
  };

  only(sheet, 'harbor.json', ['$schema', 'harbor', 'id', 'name', 'modes', 'maps', 'stats', 'boards', 'achievements']);
  if (sheet.harbor !== 1) bad('harbor', 'should be 1, the version of this format');
  if (typeof sheet.id !== 'string' || !ID.test(sheet.id) || TAKEN.includes(sheet.id)) bad('id', 'small letters, digits and -, 3 to 24 of them, like "star-hop"');
  const name = text(sheet.name, 'name', LIMITS.name);

  const modes = {}, versus = [], solo = [];
  for (const [k, m] of Object.entries(named(sheet.modes, 'modes', KEY, LIMITS.modes))) {
    const where = `modes.${k}`;
    if (typeof m === 'string') { modes[k] = text(m, where, LIMITS.label); continue; }
    if (!plain(m)) { bad(where, 'its name, or { "name": ..., "solo": true }'); continue; }
    only(m, where, ['name', 'solo', 'versus']);
    modes[k] = text(m.name, where + '.name', LIMITS.label);
    if (yes(m.solo, where + '.solo')) solo.push(k);
    if (yes(m.versus, where + '.versus')) versus.push(k);
  }
  const maps = named(sheet.maps, 'maps', KEY, LIMITS.maps);
  for (const k of Object.keys(maps)) maps[k] = text(maps[k], `maps.${k}`, LIMITS.label);
  const stats = named(sheet.stats, 'stats', STAT, LIMITS.stats);
  for (const k of Object.keys(stats)) { if (k === 'wins') bad('stats.wins', 'the store counts wins itself'); whole(stats[k], `stats.${k}`, 1, LIMITS.stat); }
  for (const [part, whole2] of [['hits', 'shots'], ['heads', 'kills']]) if (own(stats, part) !== undefined && own(stats, whole2) === undefined) bad(`stats.${part}`, `is a part of "${whole2}" for the store: add that one too, or call it something else`);
  // (what the store adds up over all matches: everything but the score)
  const sums = k => k !== 'score' && (k === 'wins' || own(stats, k) !== undefined);
  const noSum = (k, where) => bad(where, k === 'score' ? 'scores are not added up over matches: use another stat' : `"${k}" is not in stats`);

  const boards = {};
  for (const [k, b] of Object.entries(named(sheet.boards, 'boards', KEY, LIMITS.boards))) {
    const where = `boards.${k}`;
    if (!plain(b)) { bad(where, 'should be { "name": ..., "best": ... } or { "name": ..., "total": ... }'); continue; }
    only(b, where, ['name', 'best', 'total', 'modes', 'won']);
    const it = boards[k] = { name: text(b.name, where + '.name', LIMITS.label) };
    if ((b.best === undefined) === (b.total === undefined)) { bad(where, 'either "best" (the best single match on each map) or "total" (everything ever), with the name of a stat'); continue; }
    if (b.total !== undefined) {
      if (!sums(b.total)) noSum(b.total, where + '.total');
      if (b.modes !== undefined || b.won !== undefined) bad(where, '"modes" and "won" are only for "best"');
      it.total = b.total;
      continue;
    }
    if (typeof b.best !== 'string' || own(stats, b.best) === undefined) bad(where + '.best', `"${b.best}" is not in stats`);
    const of = b.modes ?? Object.keys(modes);
    if (!Array.isArray(of) || !of.length || of.some(m => typeof m !== 'string' || own(modes, m) === undefined)) bad(where + '.modes', 'a list of ids from modes');
    Object.assign(it, { best: b.best, modes: of, won: yes(b.won, where + '.won') });
  }

  const awards = {};
  let sum = 0;
  const list = Array.isArray(sheet.achievements) ? sheet.achievements : [];
  if (list.length < LIMITS.least || list.length > LIMITS.awards) bad('achievements', `a list of ${LIMITS.least} to ${LIMITS.awards}, this is ${list.length}`);
  for (const [i, a] of list.slice(0, LIMITS.awards).entries()) {
    const where = `achievements[${i}]${typeof a?.id === 'string' ? ` (${a.id.slice(0, 24)})` : ''}`;
    if (!plain(a)) { bad(where, 'should be { "id", "title", "words", "points", "rule" }'); continue; }
    only(a, where, ['id', 'title', 'words', 'points', 'rule']);
    if (typeof a.id !== 'string' || !KEY.test(a.id) || a.id in Object.prototype) { bad(where, 'its id is small letters, digits, - and _, 24 at most'); continue; }
    if (own(awards, a.id)) bad(where, 'there are two with this id');
    whole(a.points, where + ' points', 1, LIMITS.worth);
    if (Number.isInteger(a.points)) sum += a.points;
    awards[a.id] = [text(a.title, where + ' title', LIMITS.title), text(a.words, where + ' words', LIMITS.words), a.points, rule(a.rule, where + ' rule')];
  }
  if (sum !== POINTS) bad('achievements', `together they have to be worth ${POINTS.toLocaleString('en')} points, and this is ${sum.toLocaleString('en')}`);

  function rule(r, where) {
    if (!plain(r)) { bad(where, 'should be { ... }, see the guide'); return {}; }
    only(r, where, ['total', 'hours', 'count', 'maps', 'of', 'each', 'match', 'accuracy', 'under', 'players', 'mode', 'won', 'map']);
    const out = {}, has = k => r[k] !== undefined, kinds = ['total', 'hours', 'count', 'maps', 'each'].filter(has), one = ['match', 'accuracy', 'under', 'players'].filter(has);
    if (kinds.length > 1) bad(where, `only one of ${kinds.join(' and ')}`);
    const kind = kinds[0] ?? (one.length ? 'match' : null);
    if (!kind) { bad(where, 'needs one of total, hours, count, maps, each, match, accuracy, under or players'); return out; }
    const not = (keys, why) => { for (const k of keys) if (has(k)) bad(where, `"${k}" does nothing next to "${kind}"${why ?? ''}`); };
    const numbers = (o, key, sums2) => {
      const got = {};
      if (!plain(o) || !Object.keys(o).length) { bad(`${where}.${key}`, 'should be { "stat": number }'); return got; }
      for (const [k, n] of Object.entries(o)) {
        if (sums2 ? !sums(k) : own(stats, k) === undefined) { noSum(sums2 ? k : k === 'score' ? 'score ' : k, `${where}.${key}`); continue; }
        got[k] = whole(n, `${where}.${key}.${k}`, sums2 ? 1 : 0, sums2 ? LIMITS.stat : own(stats, k));
      }
      return got;
    };
    const mode = needed => {
      if (!has('mode')) { if (needed) bad(where, `"${kind}" needs "mode": which mode counts`); return; }
      if (typeof r.mode !== 'string' || own(modes, r.mode) === undefined) bad(where + '.mode', `"${r.mode}" is not in modes`);
      out.mode = r.mode;
    };
    const won = () => { if (yes(r.won, where + '.won')) out.won = true; };
    const match = () => {
      if (has('match')) out.match = numbers(r.match, 'match', false);
      if (has('accuracy')) {
        const a = Array.isArray(r.accuracy) ? r.accuracy : [];
        if (a.length !== 2) bad(where + '.accuracy', 'should be [percent, least shots]');
        whole(a[0], where + '.accuracy percent', 1, 100); whole(a[1], where + '.accuracy shots', 1, own(stats, 'shots') ?? 1);
        if (own(stats, 'shots') === undefined || own(stats, 'hits') === undefined) bad(where + '.accuracy', 'needs the stats "shots" and "hits"');
        out.accuracy = a;
      }
      if (has('under')) out.under = whole(r.under, where + '.under (seconds)', 1, 86_400);
      if (has('players')) out.players = whole(r.players, where + '.players', 2, 8);
      mode(false); won();
    };
    const different = (n, key) => whole(n, `${where}.${key}`, 1, Object.keys(maps).length || 1);
    if (kind === 'total') { out.total = numbers(r.total, 'total', true); not(['of', ...one, 'mode', 'won', 'map']); }
    if (kind === 'hours') { out.hours = whole(r.hours, where + '.hours', 1, LIMITS.hours); not(['of', ...one, 'mode', 'won', 'map']); }
    if (kind === 'count') { out.count = whole(r.count, where + '.count', 1, LIMITS.count); mode(true); won(); not(['of', ...one, 'map']); }
    if (kind === 'maps') {
      out.maps = different(r.maps, 'maps'); mode(true); not([...one, 'won', 'map'], ' (it always counts maps that were won)');
      if (has('of')) {
        if (!Array.isArray(r.of) || new Set(r.of).size !== r.of.length || r.of.some(m => typeof m !== 'string' || own(maps, m) === undefined)) bad(where + '.of', 'a list of different ids from maps');
        else if (r.of.length < r.maps) bad(where + '.of', `has ${r.of.length} maps, and ${r.maps} are asked for`);
        else out.of = r.of;
      }
    }
    if (kind === 'each') { out.each = different(r.each, 'each'); match(); not(['of', 'map']); if (!one.length) bad(where, '"each" needs what to do on each map: match, accuracy, under or players'); }
    if (kind === 'match') {
      match(); not(['of']);
      if (has('map')) { if (typeof r.map !== 'string' || own(maps, r.map) === undefined) bad(where + '.map', `"${r.map}" is not in maps`); out.map = r.map; }
    }
    return out;
  }

  // strict: a level that is not in the sheet is refused, so that a mistake shows up while the game is made
  return { faults, game: faults.length ? null : { name, modes, maps, stats, boards, awards, versus, solo, strict: true } };
}

/** may this sheet take the place of the old one? Older builds of the game are still out there, and people keep what they earned */
export function changes(was, now) {
  const gone = [], news = [];
  for (const [part, called] of [['modes', 'mode'], ['maps', 'map'], ['stats', 'stat'], ['boards', 'record'], ['awards', 'achievement']]) {
    for (const k of Object.keys(was[part])) if (own(now[part], k) === undefined) gone.push(`The ${called} "${k}" is gone. People and older builds still use it: leave it in`);
    for (const k of Object.keys(now[part])) if (own(was[part], k) === undefined) news.push(`new ${called}: ${k}`);
  }
  for (const k of Object.keys(was.stats)) if (now.stats[k] < was.stats[k]) gone.push(`The most for "${k}" is lower than it was: older builds may send more`);
  for (const m of was.solo) if (!now.solo.includes(m)) gone.push(`The mode "${m}" could be played alone: leave "solo" in`);
  for (const [k, a] of Object.entries(was.awards)) {
    const b = own(now.awards, k);
    if (b && a[2] !== b[2]) news.push(`${k}: ${a[2]} points, now ${b[2]}`);
    if (b && JSON.stringify(a[3]) !== JSON.stringify(b[3])) news.push(`${k}: another rule`);
  }
  return { gone, news };
}
