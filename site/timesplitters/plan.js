// A map from above, as an SVG: tsfpPlan(plan, name). The bytes of plan are
// described in src/services/TsfpPlan.js. Drawn from the map's numbers alone,
// there is nothing of the game's in it.
(() => {
  // width and depth of the 45 tile shapes, before rotation
  const SIZE = ('21 11 21 22 23 22 11 33 11 11 31 33 33 33 11 11 33 11 31 31 33 33 33 33 33 33 33 33 22 33 11 33 33 33 22 11 11 11 11 33 11 33 33 22 22').split(' ');
  // where one can walk, on the tile's own level and the one above; the others are all floor.
  // o: deadly
  const FLOOR = {
    2: 'x. .x', 4: 'x./xx/x.', 7: '.../xx./.x. xxx/..x/x.x', 15: 'x x', 19: 'xxx .x.', 20: 'xxx/xxx/xxx .x./.xx/...',
    21: 'xxx/xxx/xxx .../x../...', 25: '.../xxx/... xxx/.../xxx', 27: 'ooo/ooo/ooo .x./.x./.x.', 29: '.../.xx/... xxx/x../xxx',
    30: 'o', 32: 'xxx/xxx/xxx .x./.xx/...', 33: 'xxx/xxx/xxx x../xxx/...', 39: 'xxx/xxx/xxx .../xxx/x..',
  };
  for (const t of [13, 41]) FLOOR[t] = 'xxx/xxx/xxx .x./xxx/.x.';
  for (const t of [22, 26]) FLOOR[t] = '.../.x./.x. xxx/x.x/x.x';
  for (const t of [23, 24, 31, 42]) FLOOR[t] = 'xxx/xxx/xxx .../xxx/...';
  for (const t of [28, 44]) FLOOR[t] = 'xx/xx ../xx';

  const LEVEL = ['#a97bff', '#5b96ff', '#00e0ee', '#00ff80', '#ffb52e', '#ff6ab4'], DEADLY = '#ff3355';
  const DOT = ['#ffffff', '#ff9d00', '#ff3355', '#ffee00', '#ff00ea'];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

  // [x, y, level, deadly] of each floor cell of a tile, a quarter turn clockwise a step
  function cellsOf([type, x, y, level, rot]) {
    if (!SIZE[type]) return [];
    const [w, d] = [...SIZE[type]].map(Number), out = [];
    const floors = (FLOOR[type] ?? Array(d).fill('x'.repeat(w)).join('/')).split(' ');
    floors.forEach((rows, up) => rows.split('/').forEach((row, cy0) => [...row].forEach((c, cx0) => {
      if (c === '.') return;
      let cx = cx0, cy = cy0, wide = w, deep = d;
      for (let i = 0; i < rot; i++) { [cx, cy] = [deep - 1 - cy, cx]; [wide, deep] = [deep, wide]; }
      out.push([x + cx, y + cy, level + up, c === 'o']);
    })));
    return out;
  }

  window.tsfpPlan = (plan, name = '') => {
    let b;
    try { b = Uint8Array.from(atob(plan || ''), c => c.charCodeAt(0)); } catch { return ''; }
    if (b[0] !== 2 || !b[1] || b.length !== 4 + b[1] * 5 + b[2] * 4 + b[3] * 5) return '';
    let at = 4;
    const take = (n, size) => Array.from({ length: n }, () => [...b.slice(at, at += size)]);
    const tiles = take(b[1], 5), dots = take(b[2], 4), doors = take(b[3], 5);

    // a tile's cells on one level are one shape, with a line where it ends
    const shapes = [];
    for (const t of tiles) {
      const floors = new Map();
      for (const c of cellsOf(t)) { const k = c[2] + (c[3] ? 'o' : ''); if (!floors.has(k)) floors.set(k, []); floors.get(k).push(c); }
      for (const cells of floors.values()) shapes.push({ level: cells[0][2], deadly: cells[0][3], cells });
    }
    if (!shapes.length) return '';
    shapes.sort((p, q) => p.level - q.level);
    const all = shapes.flatMap(s => s.cells), xs = all.map(c => c[0]), ys = all.map(c => c[1]);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 + 1, h = Math.max(...ys) - y0 + 1;
    // ten units a cell; a tiny map is not blown up to fill the picture
    const W = Math.max(w, 9) * 10 + 8, H = Math.max(h, 5) * 10 + 8, dx = (W - w * 10) / 2 - x0 * 10, dy = (H - h * 10) / 2 - y0 * 10;
    const X = x => x * 10 + dx, Y = y => y * 10 + dy;
    let out = '';
    for (const { level, deadly, cells } of shapes) {
      const color = deadly ? DEADLY : LEVEL[Math.min(level, 5)], here = new Set(cells.map(c => c[0] + ',' + c[1]));
      let floor = '', edge = '';
      for (const [x, y] of cells) {
        floor += `M${X(x)} ${Y(y)}h10v10h-10z`;
        if (!here.has(`${x},${y - 1}`)) edge += `M${X(x)} ${Y(y)}h10`;
        if (!here.has(`${x},${y + 1}`)) edge += `M${X(x)} ${Y(y) + 10}h10`;
        if (!here.has(`${x - 1},${y}`)) edge += `M${X(x)} ${Y(y)}v10`;
        if (!here.has(`${x + 1},${y}`)) edge += `M${X(x) + 10} ${Y(y)}v10`;
      }
      out += `<path d="${floor}" fill="${color}" fill-opacity="${deadly ? .3 : .45}"/><path d="${edge}" stroke="${color}" stroke-width=".7" fill="none"/>`;
    }
    // doors white, windows thin; the third kind is not known
    for (const [x, y, , side, kind] of doors) {
      if (kind > 1 || side > 14) continue;
      const d = side > 10 ? (side % 2 ? `M${X(x) + 2} ${Y(y) + 2}l6 6` : `M${X(x) + 8} ${Y(y) + 2}l-6 6`)
        : side % 2 ? `M${X(x) + 2} ${Y(y)}h6` : `M${X(x)} ${Y(y) + 2}v6`;
      out += `<path d="${d}" stroke="#fff" stroke-width="${kind ? .7 : 1.8}" fill="none"/>`;
    }
    // several things in one cell stand side by side
    const inCell = new Map();
    for (const d of dots) { const k = d[1] + ',' + d[2]; if (!inCell.has(k)) inCell.set(k, []); inCell.get(k).push(d); }
    for (const list of inCell.values()) list.forEach(([what, x, y], i) => {
      const [ox, oy] = list.length === 1 ? [5, 5] : [[3, 3], [7, 7], [7, 3], [3, 7]][i % 4];
      out += `<circle cx="${X(x) + ox}" cy="${Y(y) + oy}" r="${list.length === 1 ? 2.6 : 1.9}" fill="${DOT[what] ?? '#fff'}" stroke="#000" stroke-width=".6"/>`;
    });
    const levels = new Set(all.map(c => c[2])).size;
    return `<svg class="plan" viewBox="0 0 ${W} ${H}" role="img" aria-label="Plan of ${esc(name)}: ${tiles.length} tile${tiles.length > 1 ? 's' : ''}, ${levels} level${levels > 1 ? 's' : ''}">${out}</svg>`;
  };
  window.tsfpPlanKey = ['start', 'gun', 'health', 'bag or base', 'teleporter'].map((n, i) => `<span><i style="background:${DOT[i]}"></i>${n}</span>`).join('')
    + `<span><i style="background:${DEADLY};opacity:.5;border-radius:0"></i>deadly floor</span>`;
})();
