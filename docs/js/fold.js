// TOPで見る、機械ごとに畳んだ盤。部品も線も減らさず、並べ方だけを変える。描画には依存しない。
import { list, childrenOf, subtree, hits, COLS, ROWS } from './sim/board.js';
import { sizeOf } from './sim/parts.js';
import { arrange } from './layout.js';

// 一つの台座に入るのは9枚まで。それより多い機械は、受け持つ仕事で分ける
const MAX = 9;
const WORK = [
  ['受付', ['linux', 'nginx', 'apache', 'cert', 'certbot', 'sg', 'python', 'node', 'fastapi', 'uvicorn', 'express', 'app', 'container', 'compose']],
  ['台帳と控え', ['postgres', 'mysql', 'backup', 'redis']],
  ['裏方の仕事', ['rabbit', 'worker', 'cron', 'report']],
  ['見張りと記録', ['prometheus', 'grafana', 'alertmanager', 'fluent', 'logs']],
];
const workOf = (part) => (WORK.find(([, ps]) => ps.includes(part)) || ['更新'])[0];

// 機械一台分を、台座に分ける。先頭の台座には機械そのものも入る
export function blocksOf(s, root) {
  const all = subtree(s, root.id);
  if (all.length < 2) return [];
  if (all.length <= MAX) return [{ key: `${root.id}:`, root: root.id, work: '', ids: all.map((i) => i.id) }];
  const bins = new Map(WORK.map(([w]) => [w, []]).concat([['更新', []]]));
  for (const i of all) bins.get(i === root ? '受付' : workOf(i.part)).push(i.id);
  for (const [w, ids] of bins) if (ids.length === 1 && w !== '裏方の仕事' && w !== '受付') bins.get('裏方の仕事').push(...bins.get(w).splice(0));   // 一枚だけの台座は作らない
  return [...bins].filter(([, ids]) => ids.length).flatMap(([work, ids]) => {
    const n = Math.ceil(ids.length / MAX);
    return Array.from({ length: n }, (_, k) => ({ key: `${root.id}:${work}${k || ''}`, root: root.id, work: n > 1 ? `${work} ${k + 1}/${n}` : work, ids: ids.slice(k * MAX, k * MAX + MAX) }));
  });
}
export const blockSize = (count) => (count <= 4 ? 2 : 3);

const HEAD = 0.32, GAP = 0.05;
// 台座の中の絵の並び。上に機能名、下に名前の一覧を置く余地を残す
function icons(b) {
  const cols = b.n, rows = Math.ceil(b.ids.length / cols), foot = b.n === 2 ? 0.46 : 0.62, w = b.n - 0.24;
  const p = Math.min(w / cols, (b.n - HEAD - foot - 0.08) / rows), left = b.x + (b.n - p * Math.min(cols, b.ids.length)) / 2;
  return b.ids.map((id, k) => [id, [left + p * ((k % cols) + 0.5), b.y + HEAD + p * (Math.floor(k / cols) + 0.5), p - GAP]]);
}
const rect = ([x, y], n, m = 0) => ({ x: x - m, y: y - m, w: n + 2 * m, h: n + 2 * m });
function near(to, n, walls) {
  for (const m of [1, 0.5, 0]) {   // 線の通り道を、できれば1マスあける
    let best = null;
    for (let y = 0; y + n <= ROWS; y++) for (let x = 0; x + n <= COLS; x++) {
      const d = Math.hypot(x - to[0], y - to[1]);
      if ((!best || d < best.d) && !walls.some((v) => hits(rect([x, y], n, m), v))) best = { d, at: [x, y] };
    }
    if (best && (best.d < 5 || !m)) return best.at;
  }
  return to;
}
export function nearFree(L, to, n, but = null) {
  const walls = L.solid.filter((p) => p !== L.box.get(but)).map(([cx, cy, k]) => rect([cx - k / 2, cy - k / 2], k));
  const ok = to[0] >= 0 && to[1] >= 0 && to[0] + n <= COLS && to[1] + n <= ROWS && !walls.some((v) => hits(rect(to, n), v));
  if (ok) return to;
  let best = null;
  for (let y = 0; y + n <= ROWS; y++) for (let x = 0; x + n <= COLS; x++) {
    const d = Math.hypot(x - to[0], y - to[1]);
    if ((!best || d < best.d) && !walls.some((v) => hits(rect([x, y], n), v))) best = { d, at: [x, y] };
  }
  return best?.at || null;
}

// places: 畳んだ盤だけの置き場所（部品のid か 台座の key → 左上）。open: いま中を開いている機械
// pull = { key, at, fix }：掴んでいるもの。fix は掴む前の全員の場所
export function fold(s, detail, { places = {}, open = new Set(), pull = null } = {}) {
  const roots = list(s).filter((i) => i.pos), want = (k) => (pull ? (pull.key === k ? pull.at : pull.fix[k]) : places[k] || (open.has(k) && places[blocksOf(s, s.inst[k])[0]?.key]) || undefined);
  const pos = new Map(), box = new Map(), solid = [], walls = [], spots = {}, blocks = [];
  const items = [];
  for (const r of roots) {
    const bs = open.has(r.id) ? [] : blocksOf(s, r), t = detail.trays.find((q) => q.root === r.id);
    if (!bs.length) items.push({ key: r.id, n: sizeOf(r.part), home: r.pos, root: r });
    else for (const b of bs) { const n = blockSize(b.ids.length); items.push({ key: b.key, n, b: { ...b, n }, home: t ? [Math.round(t.x + (bs.length > 1 ? 0 : t.w / 2 - n / 2)), Math.round(t.y + (bs.length > 1 ? 0 : t.h / 2 - n / 2))] : r.pos }); }
  }
  // 手で置いたもの、単体の部品、台座の順。掴んでいるものは最後
  const rank = (i) => (pull?.key === i.key ? 9 : want(i.key) ? 0 : i.b ? 2 : 1);
  items.sort((a, b) => rank(a) - rank(b));
  const trays = [];
  const expand = () => {
    for (const r of roots.filter((q) => open.has(q.id))) {
      const sub = { inst: Object.fromEntries(subtree(s, r.id).map((i) => [i.id, i.id === r.id ? { ...i, pos: spots[r.id] } : i])), links: [] };
      const t = detail.trays.find((q) => q.root === r.id), memo = new Map(t ? [[r.id, [t.ax - r.pos[0], t.ay - r.pos[1]]]] : []);
      const L = arrange(sub, memo, null, walls);
      for (const q of L.trays) { trays.push(q); walls.push(q); }
      for (const [id, p] of L.pos) if (id !== r.id) { pos.set(id, p); box.set(id, p); solid.push(p); }
    }
  };
  let done = false;
  for (const i of items) {
    if (!done && rank(i) >= 2) { expand(); done = true; }
    const w = want(i.key), at = w ? nearFixed(w, i.n, walls) : i.b ? near(i.home, i.n, walls) : nearFixed(i.home, i.n, walls);
    spots[i.key] = at;
    walls.push(rect(at, i.n));
    const p = [at[0] + i.n / 2, at[1] + i.n / 2, i.n];
    solid.push(p);
    if (!i.b) { pos.set(i.key, p); box.set(i.key, p); continue; }
    const b = { ...i.b, x: at[0], y: at[1] };
    blocks.push(b);
    for (const [id, q] of icons(b)) { pos.set(id, q); box.set(id, p); }
  }
  if (!done) expand();
  return { pos, box, solid, trays, blocks, spots, moved: new Map() };
}
// だれもいない列と行を1マスまで詰める。畳んで空いた分だけ、大きく見られる
export function compact(L) {
  const all = L.solid.map(([x, y, n]) => [x - n / 2, y - n / 2, n]), out = {};
  const squeeze = (k, max) => {
    const map = [], used = (v) => all.some((r) => v >= r[k] && v < r[k] + r[2]);
    for (let v = 0, to = 0, gap = 0; v < max; v++) { map[v] = to; if (used(v)) { to++; gap = 0; } else if (gap++ < 1) to++; }
    return map;
  };
  const xs = squeeze(0, COLS), ys = squeeze(1, ROWS);
  for (const [k, [x, y]] of Object.entries(L.spots)) out[k] = [xs[x], ys[y]];
  return out;
}
function nearFixed(to, n, walls) {
  let best = null;
  for (let y = 0; y + n <= ROWS; y++) for (let x = 0; x + n <= COLS; x++) {
    const d = Math.hypot(x - to[0], y - to[1]);
    if ((!best || d < best.d) && !walls.some((v) => hits(rect([x, y], n), v))) best = { d, at: [x, y] };
  }
  return best?.at || to;
}
