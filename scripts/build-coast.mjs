// Download gshhg-bin-2.3.7.zip from https://www.soest.hawaii.edu/pwessel/gshhg/
// node scripts/build-coast.mjs /path/to/unpacked/directory
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const sites = JSON.parse(readFileSync('src/sites/sites.json')).filter(s => s.latitude != null);
function build(file, C, TOL, out) {
  const b = readFileSync(process.argv[2] + '/' + file);
  const close = new Set();
  const cells = new Set(),
    R = 2;
  if (C > 1) {
    for (let y = -90 / C; y < 90 / C; y++) for (let x = -180 / C; x < 180 / C; x++) cells.add(y + ',' + x);
  } else for (const s of sites) for (let dy = -R; dy <= R; dy += C) for (let dx = -R; dx <= R; dx += C) {
    const y = Math.floor((s.latitude + dy) / C);
    let x = Math.floor((s.longitude + dx) / C);
    if (x >= 180 / C) x -= 360 / C;
    if (x < -180 / C) x += 360 / C;
    if (Math.abs((x + .5) * C - s.longitude) <= .45 && Math.abs((y + .5) * C - s.latitude) <= .45) close.add(y + ',' + x);
    cells.add(y + ',' + x);
  }
  const rows = new Map();
  for (const c of cells) {
    const [y, x] = c.split(',').map(Number);
    rows.set(y, [...(rows.get(y) || []), x]);
  }
  function clip(p, axis, v, keepAbove) {
    const o = [];
    const n = p.length;
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n;
      const a = p[i + axis],
        c = p[j + axis],
        ia = keepAbove ? a >= v : a <= v,
        ic = keepAbove ? c >= v : c <= v;
      if (ia) o.push(p[i], p[i + 1]);
      if (ia !== ic) {
        const t = (v - a) / (c - a);
        const q = [p[i] + (p[j] - p[i]) * t, p[i + 1] + (p[j + 1] - p[i + 1]) * t];
        q[axis] = v;
        o.push(q[0], q[1]);
      }
    }
    return o;
  }
  function simplify(p, tol) {
    const n = p.length / 2;
    if (n < 4) return p;
    const keep = new Uint8Array(n);
    let far = 0,
      fd = 0;
    const kx = Math.cos(p[1] * Math.PI / 180);
    for (let i = 1; i < n; i++) {
      const d = ((p[2 * i] - p[0]) * kx) ** 2 + (p[2 * i + 1] - p[1]) ** 2;
      if (d > fd) {
        fd = d;
        far = i;
      }
    }
    keep[0] = keep[far] = 1;
    const st = [[0, far], [far, n]];
    while (st.length) {
      const [a, z] = st.pop();
      const e = z % n;
      const ax = p[2 * a] * kx,
        ay = p[2 * a + 1],
        dx = p[2 * e] * kx - ax,
        dy = p[2 * e + 1] - ay,
        L = dx * dx + dy * dy;
      let m = -1,
        md = tol * tol;
      for (let i = a + 1; i < z; i++) {
        const x = p[2 * i] * kx - ax,
          y = p[2 * i + 1] - ay;
        let t = L ? (x * dx + y * dy) / L : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const d = (x - t * dx) ** 2 + (y - t * dy) ** 2;
        // Keep shared cell edges identical after simplification.
        if (p[2 * i] % C === 0 || p[2 * i + 1] % C === 0) {
          m = i;
          break;
        }
        if (d > md) {
          md = d;
          m = i;
        }
      }
      if (m > 0) {
        keep[m] = 1;
        st.push([a, m], [m, z]);
      }
    }
    const o = [];
    for (let i = 0; i < n; i++) if (keep[i]) o.push(p[2 * i], p[2 * i + 1]);
    return o;
  }

  // Five payload bits per printable character. A ring starts with its vertex count.
  function encode(n) {
    let v = n < 0 ? -2 * n - 1 : 2 * n,
      str = '';
    while (v >= 32) {
      str += String.fromCharCode(95 + (v & 31));
      v >>>= 5;
    }
    return str + String.fromCharCode(63 + v);
  }
  const tiles = Object.fromEntries([...cells].map(key => [key, '']));
  let o = 0;
  while (o < b.length) {
    const n = b.readInt32BE(o + 4),
      flag = b.readInt32BE(o + 8),
      lev = flag & 255,
      w = b.readInt32BE(o + 12) / 1e6,
      e = b.readInt32BE(o + 16) / 1e6,
      s = b.readInt32BE(o + 20) / 1e6,
      t = b.readInt32BE(o + 24) / 1e6;
    o += 44;
    const at = o;
    o += 8 * n;

    // Use the Antarctic ice front (5), excluding the alternative grounding line (6).
    if (lev === 6) continue;
    let hit = [];
    for (const [y, xs] of rows) if ((y + 1) * C > s && y * C < t) hit.push([y, xs]);
    if (!hit.length) continue;
    let poly = null;
    for (const [y, xs] of hit) {
      let strip = null;
      for (const x of xs) for (const sh of [0, 360, -360]) {
        const x0 = x * C + sh,
          x1 = x0 + C;
        if (x1 < w || x0 > e) continue;
        if (!poly) {
          poly = new Array(2 * n);
          let px = 0,
            wrap = 0;
          for (let i = 0; i < n; i++) {
            const lo = b.readInt32BE(at + 8 * i) / 1e6;
            if (i) {
              if (lo + wrap - px > 180) wrap -= 360;
              else if (lo + wrap - px < -180) wrap += 360;
            }
            if (!i && lo > e) wrap = -360;
            px = lo + wrap;
            poly[2 * i] = px;
            poly[2 * i + 1] = b.readInt32BE(at + 8 * i + 4) / 1e6;
          }
          // The Antarctic coastline ends at the opposite edge of the map.
          if (lev === 5 && w === -180) poly.push(-180, -90, 180, -90);
        }
        strip ??= clip(clip(poly, 1, y * C, true), 1, (y + 1) * C, false);
        if (strip.length < 6) continue;
        let q = clip(clip(strip, 0, x0, true), 0, x1, false);
        if (q.length < 6) continue;
        q = simplify(q, C < 1 && !close.has(y + ',' + x) ? .003 : TOL);
        if (q.length < 6) continue;
        const enc = [];
        let ax = 0,
          ay = 0;
        for (let i = 0; i < q.length; i += 2) {
          const ix = Math.round((q[i] - x0) * (C > 1 ? 500 : 1e4)),
            iy = Math.round((q[i + 1] - y * C) * (C > 1 ? 500 : 1e4));
          enc.push(ix - ax, iy - ay);
          ax = ix;
          ay = iy;
        }
        tiles[y + ',' + x] += encode(enc.length / 2) + enc.map(encode).join('');
      }
    }
  }
  const json = JSON.stringify(tiles);
  writeFileSync('src/map/' + out + '.json', json);
  console.log(out, json.length, gzipSync(json).length);
}
build('gshhs_f.b', 10, .006, 'world');
build('gshhs_f.b', .5, .0006, 'coast');
