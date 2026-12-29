// 盤面のどこに何を描くか。座標はマス単位（部品の中心）。描画には依存しない。
import { list, childrenOf, rootOf, COLS, ROWS } from './sim/board.js';
import { spec } from './sim/parts.js';

const PITCH = 1.5, WIDE = 4;   // 内訳の盆は、線が見えるように1.5マスおきに並べる

const hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// 載せた部品を、土台の近くの空いた場所にいつも広げておく。
// 手で動かした場所（inst.tray）が最優先。次に、前に広げた場所から動かさない。
// 機械の tray は土台からのずれ、実行環境（Python など）の tray は箱の原点からのずれ。箱は中身を囲む大きさに伸び縮みする
function tray(s, root, others, memo, pull) {
  const flat = [], groups = [];
  for (const o of childrenOf(s, root.id)) {
    flat.push(o);
    for (const c of childrenOf(s, o.id)) (spec(c.part).accepts ? groups : flat).push(c);
  }
  if (!flat.length) return null;
  const [rc, rr] = root.pos;
  const walls = list(s).filter((i) => i.pos).map((i) => ({ x: i.pos[0], y: i.pos[1], w: 1, h: 1 })).concat(others);
  const free = (b, ax, ay) => {
    const g = { x: ax + b.x, y: ay + b.y, w: b.w, h: b.h };
    return g.x >= 0 && g.y >= 0 && g.x + g.w <= COLS && g.y + g.h <= ROWS && !walls.some((v) => hits(g, v));
  };
  const cells = flat.map((i, k) => ({ x: (k % WIDE) * PITCH, y: Math.floor(k / WIDE) * PITCH, w: PITCH, h: PITCH }));
  const last = pull?.id === root.id ? pull.at : root.tray || memo.get(root.id);
  const bound = (rs) => {
    const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
    return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
  };

  // 実行環境ごとの領域。動かしたものを先に置き、掴んでいるものは他を押しのけないよう後にする
  const want = (g) => (pull?.id === g.id ? pull.at : g.tray);
  const order = [...groups].sort((a, b) => (want(a) ? 0 : 1) - (want(b) ? 0 : 1) || (a.id === pull?.id) - (b.id === pull?.id));
  const placed = [...cells], bandOf = new Map();
  for (const g of order) {
    const size = { w: (1 + childrenOf(s, g.id).length) * PITCH, h: PITCH }, to = want(g);
    const open = (r) => !placed.some((q) => hits(r, q));
    let r = null;
    if (to) {
      // 箱が今の場所のまま伸びられる範囲で、望む場所にいちばん近い所を選ぶ
      for (const strict of last ? [true, false] : [false]) {
        let near = Infinity;
        for (let y = -ROWS; y <= ROWS; y += 0.5) for (let x = -COLS; x <= COLS; x += 0.5) {
          const d = Math.hypot(x - to[0], y - to[1]);
          if (d >= near) continue;
          const c = { x, y, ...size };
          if (!open(c)) continue;
          const b = bound([...placed, c]);
          if (b.w > COLS || b.h > ROWS || (strict && !free(b, rc + last[0], rr + last[1]))) continue;
          near = d; r = c;
        }
        if (r) break;
      }
    }
    if (!r) { r = { x: 0, y: bound(cells).h, ...size }; while (!open(r)) r = { ...r, y: r.y + 0.5 }; }
    placed.push(r); bandOf.set(g.id, r);
  }

  const box = bound(placed);
  let best = null;
  for (let y = -ROWS; y <= ROWS * 2; y++) for (let x = -COLS; x <= COLS * 2; x++) {
    const d = last ? Math.hypot(x - rc - last[0], y - rr - last[1])
      : Math.hypot(x + box.x + Math.ceil(box.w) / 2 - rc - 0.5, (y + box.y + Math.ceil(box.h) / 2 - rr - 0.5) * 1.3) + (y < rr ? 0.4 : 0);
    if ((!best || d < best.d) && free(box, x, y)) best = { d, x, y };
  }
  if (!best) return null;
  memo.set(root.id, [best.x - rc, best.y - rr]);
  const at = new Map(), centre = (r, k = 0) => [best.x + r.x + PITCH * (k + 0.5), best.y + r.y + PITCH / 2];
  flat.forEach((i, k) => at.set(i.id, centre(cells[k])));
  for (const g of groups) [g, ...childrenOf(s, g.id)].forEach((i, k) => at.set(i.id, centre(bandOf.get(g.id), k)));
  return {
    root: root.id, at, ax: best.x, ay: best.y, x: best.x + box.x, y: best.y + box.y, w: box.w, h: box.h,
    bands: groups.map((g) => { const r = bandOf.get(g.id); return { id: g.id, x: best.x + r.x, y: best.y + r.y, w: r.w, h: r.h }; }),
  };
}

export function arrange(s, memo = new Map(), pull = null) {
  const pos = new Map();
  for (const i of list(s)) if (i.pos) pos.set(i.id, [i.pos[0] + 0.5, i.pos[1] + 0.5]);
  const trays = [];
  for (const root of list(s)) {
    const t = root.pos && tray(s, root, trays, memo, pull);
    if (!t) continue;
    trays.push(t);
    for (const [id, p] of t.at) pos.set(id, p);
  }
  return { pos, trays };
}
// 盤が埋まって広げられないときだけ、中身はいちばん下の土台で代表する
export const shown = (s, L, id) => (L.pos.has(id) ? id : rootOf(s, id).id);

// ---- 配線の経路。1/4マスの格子を、部品を避けて直角に進む ----
const Q = 4, GW = COLS * Q + 1, GH = ROWS * Q + 1;
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

class Heap {
  constructor() { this.a = []; }
  push(k, v) {
    const a = this.a; let i = a.push([k, v]) - 1;
    while (i && a[(i - 1) >> 1][0] > a[i][0]) { const p = (i - 1) >> 1; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        let m = i; const l = 2 * i + 1;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (l + 1 < a.length && a[l + 1][0] < a[m][0]) m = l + 1;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

// ends: [{ id, from:[x,y], to:[x,y] }]、tiles: 部品の中心の一覧 → Map(id → 折れ点の列)
export function routes(ends, tiles) {
  const cost = new Float32Array(GW * GH).fill(1);
  for (const [cx, cy] of tiles) {
    for (let y = Math.round((cy - 0.5) * Q); y <= (cy + 0.5) * Q; y++) for (let x = Math.round((cx - 0.5) * Q); x <= (cx + 0.5) * Q; x++) {
      const edge = Math.abs(x / Q - cx) === 0.5 || Math.abs(y / Q - cy) === 0.5;
      const n = y * GW + x;
      if (!edge) cost[n] = Infinity; else if (cost[n] < 3) cost[n] = 3;
    }
  }
  const used = new Float32Array(GW * GH);
  const out = new Map();
  for (const e of ends) {
    const path = search(e.from, e.to, cost, used);
    if (!path) continue;
    for (const n of path) used[n] += 9;
    out.set(e.id, corners(path));
  }
  return out;
}
const mids = ([cx, cy]) => DIRS.map(([dx, dy], d) => [Math.round((cx + dx / 2) * Q), Math.round((cy + dy / 2) * Q), d]);

function search(from, to, cost, used) {
  const dist = new Map(), prev = new Map(), heap = new Heap();
  const goal = new Map(mids(to).map(([x, y, d]) => [y * GW + x, (d + 2) % 4]));
  for (const [x, y, d] of mids(from)) {
    const k = (y * GW + x) * 4 + d;
    dist.set(k, used[y * GW + x]); heap.push(used[y * GW + x], k);
  }
  while (heap.a.length) {
    const [c, k] = heap.pop();
    if (c > dist.get(k)) continue;
    const n = k >> 2, d = k & 3;
    if (goal.has(n) && goal.get(n) === d) {
      const path = [];
      for (let q = k; q !== undefined; q = prev.get(q)) path.push(q >> 2);
      return path.reverse();
    }
    const x = n % GW, y = (n / GW) | 0;
    for (let nd = 0; nd < 4; nd++) {
      if (nd === (d + 2) % 4) continue;
      const nx = x + DIRS[nd][0], ny = y + DIRS[nd][1];
      if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
      const m = ny * GW + nx;
      if (cost[m] === Infinity) continue;
      const nc = c + cost[m] + used[m] + (nd === d ? 0 : 1.5), nk = m * 4 + nd;
      if (nc < (dist.get(nk) ?? Infinity)) { dist.set(nk, nc); prev.set(nk, k); heap.push(nc, nk); }
    }
  }
  return null;
}
function corners(path) {
  const p = path.map((n) => [(n % GW) / Q, ((n / GW) | 0) / Q]);
  return p.filter((q, i) => {
    if (!i || i === p.length - 1) return true;
    const a = p[i - 1], b = p[i + 1];
    return !((a[0] === q[0] && b[0] === q[0]) || (a[1] === q[1] && b[1] === q[1]));
  });
}
