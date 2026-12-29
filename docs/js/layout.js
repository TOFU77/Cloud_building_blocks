// 盤面のどこに何を描くか。座標はマス単位で、部品は [中心x, 中心y, 一辺のマス数]。描画には依存しない。
import { list, childrenOf, rootOf, area as cell, hits, COLS, ROWS } from './sim/board.js';
import { spec, sizeOf } from './sim/parts.js';

const GAP = 0.5, WIDE = 6;   // 内訳の盆は、線が見えるように半マスあけ、幅6マスで折り返して並べる

const seat = (i, x = 0, y = 0) => ({ x, y, w: sizeOf(i.part) + GAP, h: sizeOf(i.part) + GAP });
const shift = (r, [x, y]) => ({ x: r.x + x, y: r.y + y, w: r.w, h: r.h });
const bound = (rs) => {
  const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
};
// to にいちばん近く、ok を満たす半マス刻みの場所
function nearest(to, ok) {
  if (ok(to)) return to;
  let best = null, near = Infinity;
  for (let y = -ROWS; y <= ROWS; y += 0.5) for (let x = -COLS; x <= COLS; x += 0.5) {
    const d = Math.hypot(x - to[0], y - to[1]);
    if (d < near && ok([x, y])) { near = d; best = [x, y]; }
  }
  return best;
}

// 載せた部品を、土台の近くの空いた場所にいつも広げておく。箱は中身を囲む大きさに伸び縮みする。
// 手で動かした場所（inst.tray）が最優先。次に、前に広げた場所から動かさない。
// tray の基準は、機械なら土台、機械の中身なら箱の原点、実行環境（Python など）の中身ならその実行環境
// pull = { id, at, fix? }：いま掴んでいるもの。fix は掴む前の全員の場所で、箱の中身を掴んだときに渡す
function tray(s, root, others, memo, pull, walls) {
  const flat = [], groups = [];
  for (const o of childrenOf(s, root.id)) {
    flat.push(o);
    for (const c of childrenOf(s, o.id)) (spec(c.part).accepts ? groups : flat).push(c);
  }
  if (!flat.length) return null;
  const [rc, rr] = root.pos;
  walls = walls.concat(others);
  const free = (b, ax, ay) => {
    const g = { x: ax + b.x, y: ay + b.y, w: b.w, h: b.h };
    return g.x >= 0 && g.y >= 0 && g.x + g.w <= COLS && g.y + g.h <= ROWS && !walls.some((v) => hits(g, v));
  };
  const want = (i) => (pull?.id === i.id ? pull.at : pull?.fix?.[i.id] || i.tray);
  const last = want(root) || memo.get(root.id);
  const held = (i) => !!pull?.fix && pull.id === i.id;
  const byHand = pull?.fix || [...flat, ...groups].some((i) => i.tray && !groups.includes(i));

  // 部品一つか、実行環境とその中身のひとかたまり。rects は自分の原点からの位置
  const unit = (i) => {
    const rects = new Map([[i.id, seat(i)]]);
    if (groups.includes(i)) {
      const kids = childrenOf(s, i.id).filter((k) => !held(k)), open = (k) => (at) => ![...rects.values()].some((q) => hits(seat(k, ...at), q));
      for (const k of [...kids.filter(want), ...kids.filter((q) => !want(q))]) {
        let at = want(k) ? nearest(want(k), open(k)) : [0, 0];
        while (!open(k)(at)) at = [at[0] + 0.5, at[1]];
        rects.set(k.id, seat(k, ...at));
      }
    }
    return { i, rects, at: null };
  };
  const done = [], area = (u) => shift(bound([...u.rects.values()]), u.at);
  // 箱が今の場所のまま伸びられる範囲で、望む場所にいちばん近い所を選ぶ
  const seek = (to, box, rest) => {
    for (const strict of last && (pull?.fix || !byHand) ? [true, false] : [false]) {
      const at = nearest(to, (p) => {
        const c = shift(box, p);
        if (rest.some((q) => hits(c, q))) return false;
        const b = bound([...rest, c]);
        return b.w <= COLS && b.h <= ROWS && (!strict || free(b, rc + last[0], rr + last[1]));
      });
      if (at) return at;
    }
    return null;
  };
  const settle = (u) => {
    const rest = done.map(area), box = bound([...u.rects.values()]), open = (p) => !rest.some((q) => hits(shift(box, p), q));
    if (want(u.i)) u.at = seek(want(u.i), box, rest);
    if (!u.at && groups.includes(u.i)) {
      const all = bound(rest);
      u.at = [0, all.y + all.h];
      while (!open(u.at)) u.at = [0, u.at[1] + 0.5];
    }
    for (let y = 0; !u.at; y += 0.5) for (let x = 0; !u.at && x + box.w <= WIDE; x += 0.5) if (open([x, y])) u.at = [x, y];
    done.push(u);
  };
  // 動かしていない部品を先に並べると、動かした領域がこれまでどおり空いた所に収まる。掴んでいるものは最後
  const all = [...flat, ...groups].map(unit), rank = (u) => (held(u.i) ? 9 : (groups.includes(u.i) ? 2 : 0) + (want(u.i) ? 0 : 1));
  if (byHand) all.sort((a, b) => rank(a) - rank(b));
  else all.sort((a, b) => groups.includes(a.i) - groups.includes(b.i) || !want(a.i) - !want(b.i));
  all.forEach(settle);

  // 実行環境の中身を掴んでいるときは、その領域も一緒に伸びる
  const mine = pull?.fix && done.find((u) => s.inst[pull.id].host === u.i.id && groups.includes(u.i));
  if (mine) {
    const rest = done.filter((u) => u !== mine).map(area), sibs = [...mine.rects.values()];
    const fits = (p) => {
      const c = seat(s.inst[pull.id], ...p);
      if (sibs.some((q) => hits(c, q))) return false;
      const band = shift(bound([...sibs, c]), mine.at);
      return !rest.some((q) => hits(band, q)) && free(bound([...rest, band]), rc + last[0], rr + last[1]);
    };
    const p = nearest(pull.at, fits) || pull.fix[pull.id];
    mine.rects.set(pull.id, seat(s.inst[pull.id], ...p));
  }

  const box = bound(done.map(area));
  let best = null;
  for (let y = -ROWS; y <= ROWS * 2; y++) for (let x = -COLS; x <= COLS * 2; x++) {
    const d = last ? Math.hypot(x - rc - last[0], y - rr - last[1])
      : Math.hypot(x + box.x + Math.ceil(box.w) / 2 - rc - 0.5, (y + box.y + Math.ceil(box.h) / 2 - rr - 0.5) * 1.3) + (y < rr ? 0.4 : 0);
    if ((!best || d < best.d) && free(box, x, y)) best = { d, x, y };
  }
  if (!best) return null;
  memo.set(root.id, [best.x - rc, best.y - rr]);
  // spot: それぞれの左上と、tray の基準にする原点
  const at = new Map(), spot = new Map();
  for (const u of done) for (const [id, r] of u.rects) {
    const ox = best.x + (id === u.i.id ? 0 : u.at[0]), oy = best.y + (id === u.i.id ? 0 : u.at[1]);
    const x = best.x + u.at[0] + r.x, y = best.y + u.at[1] + r.y;
    spot.set(id, { x, y, ox, oy });
    at.set(id, [x + r.w / 2, y + r.h / 2, r.w - GAP]);
  }
  return {
    root: root.id, at, spot, ax: best.x, ay: best.y, x: best.x + box.x, y: best.y + box.y, w: box.w, h: box.h,
    bands: groups.map((g) => ({ id: g.id, ...shift(area(done.find((u) => u.i === g)), [best.x, best.y]) })),
  };
}

const centre = (i, [x, y]) => { const n = sizeOf(i.part); return [x + n / 2, y + n / 2, n]; };

// pos: 部品の中心と一辺。moved: 伸びた箱に押し出された、何も載せていない部品の新しいマス
// more: ほかに避ける範囲
export function arrange(s, memo = new Map(), pull = null, more = []) {
  const pos = new Map(), moved = new Map(), trays = [];
  const roots = list(s).filter((i) => i.pos), mine = pull?.fix && rootOf(s, pull.id);
  for (const i of roots) pos.set(i.id, centre(i, i.pos));
  const loose = mine ? roots.filter((i) => i !== mine && !childrenOf(s, i.id).length) : [];
  // 中身を掴んでいる機械は最後に広げ、よその箱を動かさない
  for (const root of mine ? [...roots.filter((i) => i !== mine), mine] : roots) {
    const walls = roots.filter((i) => root !== mine || !loose.includes(i)).map(cell).concat(more);
    const t = tray(s, root, trays, memo, pull, walls);
    if (!t) continue;
    trays.push(t);
    for (const [id, p] of t.at) pos.set(id, p);
  }
  const box = mine && trays.find((t) => t.root === mine.id);
  if (box) {
    const out = loose.filter((i) => hits(cell(i), box)), taken = roots.filter((i) => !out.includes(i)).map(cell);
    for (const i of out) {
      let best = null;
      const n = sizeOf(i.part);
      for (let y = 0; y + n <= ROWS; y++) for (let x = 0; x + n <= COLS; x++) {
        const d = Math.hypot(x - i.pos[0], y - i.pos[1]), c = { x, y, w: n, h: n };
        if ((!best || d < best.d) && ![...taken, ...trays].some((q) => hits(c, q))) best = { d, c };
      }
      if (!best) continue;
      taken.push(best.c);
      moved.set(i.id, [best.c.x, best.c.y]);
      pos.set(i.id, centre(i, [best.c.x, best.c.y]));
    }
  }
  return { pos, trays, moved, box: pos, solid: [...pos.values()], blocks: [] };
}
// いま広がっている並びを、そのまま置き場所として覚えさせる
export function pin(s) {
  for (const t of arrange(s).trays) {
    const [c, r] = s.inst[t.root].pos;
    s.inst[t.root].tray = [t.ax - c, t.ay - r];
    for (const [id, p] of t.spot) s.inst[id].tray = [p.x - p.ox, p.y - p.oy];
  }
  return s;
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

// prev: 前に引いた結果。両端が動かず、通り道もふさがれていない線は、前の形のまま残す
// ends: [{ id, from:[x,y], to:[x,y] }]、tiles: 部品の中心と一辺の一覧 → Map(id → 折れ点の列)
export function routes(ends, tiles, prev = null) {
  const cost = new Float32Array(GW * GH).fill(1);
  for (const [cx, cy, n = 1] of tiles) {
    const h = n / 2;
    for (let y = Math.round((cy - h) * Q); y <= (cy + h) * Q; y++) for (let x = Math.round((cx - h) * Q); x <= (cx + h) * Q; x++) {
      const edge = Math.abs(x / Q - cx) === h || Math.abs(y / Q - cy) === h;
      const k = y * GW + x;
      if (!edge) cost[k] = Infinity; else if (cost[k] < 3) cost[k] = 3;
    }
  }
  const used = new Float32Array(GW * GH), taken = new Set();   // taken: もう線が挿さっている口
  const out = new Map(), raw = (out.raw = new Map()), sum = (path) => path.reduce((n, k) => n + cost[k], 0), sig = (e) => String([e.from, e.to]);
  const kept = new Map(ends.map((e) => [e.id, prev?.raw.get(e.id)]).filter(([, r], i) => r && r.sig === sig(ends[i]) && sum(r.path) <= r.sum));
  for (const e of [...ends.filter((q) => kept.has(q.id)), ...ends.filter((q) => !kept.has(q.id))]) {
    const path = kept.get(e.id)?.path || search(e.from, e.to, cost, used, taken);
    if (!path) continue;
    raw.set(e.id, { sig: sig(e), path, sum: sum(path) });
    for (const n of path) used[n] += 9;
    taken.add(path[0]).add(path.at(-1));
    out.set(e.id, corners(path));
  }
  return out;
}
// 線が出入りできる場所。1マスの部品は各辺の中央、大きな部品は各辺に半マスおき（2マスで3か所、3マスで5か所）
const SLOTS = { 1: [0], 2: [0, -0.5, 0.5], 3: [0, -0.5, 0.5, -1, 1] };
const mids = ([cx, cy, n = 1]) => SLOTS[n].flatMap((o) => DIRS.map(([dx, dy], d) => [Math.round((cx + (dx * n) / 2 + dy * o) * Q), Math.round((cy + (dy * n) / 2 + dx * o) * Q), d]));

function search(from, to, cost, used, taken) {
  const shared = (n) => (taken.has(n) ? 25 : 0);
  const dist = new Map(), prev = new Map(), heap = new Heap();
  const goal = new Map(mids(to).map(([x, y, d]) => [y * GW + x, (d + 2) % 4]));
  for (const [x, y, d] of mids(from)) {
    const k = (y * GW + x) * 4 + d;
    const c = used[y * GW + x] + shared(y * GW + x);
    dist.set(k, c); heap.push(c, k);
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
      const nc = c + cost[m] + used[m] + (nd === d ? 0 : 1.5) + (goal.has(m) ? shared(m) : 0), nk = m * 4 + nd;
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
