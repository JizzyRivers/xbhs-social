// "At most this many in this long", per address or whatever the key is.
export class Limiter {
  constructor(max, windowMs) {
    this.max = max;
    this.windowMs = windowMs;
    this.map = new Map();
    setInterval(() => {
      const now = Date.now();
      for (const [k, v] of this.map) if (v.until <= now) this.map.delete(k);
    }, 60_000).unref();
  }
  _entry(key) {
    const v = this.map.get(key);
    return v && v.until > Date.now() ? v : null;
  }
  full(key) { return (this._entry(key)?.count ?? 0) >= this.max; }
  add(key) {
    let v = this._entry(key);
    if (!v) this.map.set(key, v = { count: 0, until: Date.now() + this.windowMs });
    v.count++;
  }
  /** counts it; false when there were too many already */
  take(key) {
    if (this.full(key)) return false;
    this.add(key);
    return true;
  }
  clear(key) { this.map.delete(key); }
}

/** one IPv6 home has a whole /64 of addresses */
export function limitKey(ip) {
  const s = String(ip ?? '').replace(/^::ffff:/, '');
  if (!s.includes(':')) return s;
  const [head, tail] = s.split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  const all = s.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  return all.slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
