// 机の並べ直し。線は頼む側から頼まれる側へ出るので、頼む側を左、頼まれる側を右に置く。部品・設定・線は変えない
import { list, childrenOf, rootOf, COLS, ROWS } from './board.js';
import { spec, sizeOf } from './parts.js';

const PAD = 0.5;   // 機械の中の部品のすきま。layout.js の並べ方と同じ
const sum = (a) => a.reduce((x, y) => x + y, 0);

// 線に沿った段の番号。輪になった線は、戻る一本を数えない
function ranks(ids, edges) {
  const out = new Map(ids.map((i) => [i, []])), seen = new Map(), keep = [];
  for (const [a, b] of edges) if (a !== b && out.has(a) && out.has(b) && !out.get(a).includes(b)) out.get(a).push(b);
  const walk = (i) => { seen.set(i, 1); for (const j of out.get(i)) { if (seen.get(j) === 1) continue; keep.push([i, j]); if (!seen.has(j)) walk(j); } seen.set(i, 2); };
  ids.forEach((i) => seen.has(i) || walk(i));
  const r = new Map(ids.map((i) => [i, 0]));
  for (let n = 0; n < ids.length; n++) for (const [a, b] of keep) r.set(b, Math.max(r.get(b), r.get(a) + 1));
  // 頼むだけの部品は、相手のすぐ左まで寄せる
  for (const i of ids) if (!keep.some(([, b]) => b === i) && keep.some(([a]) => a === i)) r.set(i, Math.min(...keep.filter(([a]) => a === i).map(([, b]) => r.get(b))) - 1);
  return { r, keep };
}
// units: [{ id, w, h }] を段ごとの列に積む。tall を超える列は、次の列に分ける
function columns(units, edges, tall, gap, rowGap) {
  const { r, keep } = ranks(units.map((u) => u.id), edges), linked = new Set(keep.flat());
  const cols = [], high = (c) => sum(c.map((u) => u.h)) + rowGap * Math.max(0, c.length - 1);
  for (const k of [...new Set([...linked].map((i) => r.get(i)))].sort((a, b) => a - b)) {
    let col = [];
    for (const u of units.filter((q) => linked.has(q.id) && r.get(q.id) === k)) {
      if (col.length && high([...col, u]) > tall) { cols.push(col); col = []; }
      col.push(u);
    }
    cols.push(col);
  }
  if (!cols.length) cols.push([]);
  // 線のない部品は、すいている列へ
  for (const u of units.filter((q) => !linked.has(q.id))) {
    const open = cols.filter((c) => high([...c, u]) <= tall && (!c.length || Math.max(...c.map((q) => q.w)) >= u.w));
    if (open.length) open.reduce((a, b) => (high(b) < high(a) ? b : a)).push(u); else cols.push([u]);
  }
  // 相手の高さに近い順に積むと、線の交わりが減る
  const y = new Map(), set = () => cols.forEach((c) => { let at = -high(c) / 2; for (const u of c) { y.set(u.id, at + u.h / 2); at += u.h + rowGap; } });
  set();
  for (let n = 0; n < 6; n++) {
    for (const c of cols) {
      const want = new Map(c.map((u) => { const q = keep.filter((e) => e.includes(u.id)).map(([a, b]) => y.get(a === u.id ? b : a)); return [u.id, q.length ? sum(q) / q.length : y.get(u.id)]; }));
      c.sort((a, b) => want.get(a.id) - want.get(b.id));
    }
    set();
  }
  const at = new Map(), H = Math.max(...cols.map(high));
  let x = 0;
  for (const c of cols) {
    let top = (H - high(c)) / 2;
    for (const u of c) { at.set(u.id, [x, top]); top += u.h + rowGap; }
    x += Math.max(...c.map((u) => u.w)) + gap;
  }
  return { at, w: x - gap, h: H };
}

function plan(s, tall, gap, height) {
  const tray = new Map(), roots = list(s).filter((i) => i.pos), size = new Map();
  for (const root of roots) {
    const flat = childrenOf(s, root.id).flatMap((o) => [o, ...childrenOf(s, o.id)]);
    if (!flat.length) { size.set(root.id, [sizeOf(root.part), sizeOf(root.part)]); continue; }
    const owner = new Map(), units = flat.map((i) => {
      const kids = spec(i.part).accepts && i.host !== root.id ? childrenOf(s, i.id) : [];
      [i, ...kids].forEach((q) => owner.set(q.id, i.id));
      if (!kids.length) return { id: i.id, w: sizeOf(i.part) + PAD, h: sizeOf(i.part) + PAD };
      // 実行環境の中は、頼まれる物を左の列、頼む物を右の列に
      const y = [1.5, 0];
      for (const k of [...kids].sort((a, b) => !!spec(a.part).out - !!spec(b.part).out)) {
        const c = spec(k.part).in || y[0] <= y[1] ? 0 : 1;
        tray.set(k.id, [c * 1.5, y[c]]); y[c] += 1.5;
      }
      return { id: i.id, w: y[1] ? 3 : 1.5, h: Math.max(...y) };
    });
    const edges = s.links.map((l) => [owner.get(l.from), owner.get(l.to)]).filter(([a, b]) => a && b);
    const c = columns(units, edges, tall, 0, 0);
    for (const [id, [x, y]] of c.at) tray.set(id, [x, Math.round(y * 2) / 2]);
    tray.set(root.id, [0, 1]);
    size.set(root.id, [Math.ceil(c.w), 1 + Math.ceil(c.h)]);
  }
  const edges = s.links.map((l) => [rootOf(s, l.from).id, rootOf(s, l.to).id]);
  const c = columns(roots.map((i) => ({ id: i.id, w: size.get(i.id)[0], h: size.get(i.id)[1] })), edges, height, gap, 1);
  const pos = new Map([...c.at].map(([id, [x, y]]) => [id, [Math.round(x), Math.round(y)]]));
  let wire = 0;
  for (const l of s.links) {
    const [a, b] = [l.from, l.to].map((id) => {
      const r = rootOf(s, id), p = pos.get(r.id);
      if (r.id === id) return p;
      let q = [p[0], p[1] + 1];
      for (let i = s.inst[id]; i && i !== r; i = s.inst[i.host]) if (tray.has(i.id) && i.part !== 'linux') q = [q[0] + tray.get(i.id)[0], q[1] + tray.get(i.id)[1]];
      return q;
    });
    wire += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
  }
  return { pos, tray, w: c.w, h: c.h, wire };
}

// 盤に収まる並べ方のうち、線がいちばん短いものを選ぶ。at は左上、w と h は使ってよい広さ
export function flow(s, { w = COLS, h = ROWS, at = [0, 0] } = {}) {
  let best = null;
  for (const gap of [2, 1]) for (const tall of [3, 4.5, 6, 7.5, 9, 12]) for (const height of [6, 8, 10, 12, 14, 16]) {
    const p = plan(s, tall, gap, height);
    if (p.w > w || p.h > h) continue;
    const score = p.wire + Math.max(p.w / w, p.h / h) * 60;
    if (!best || score < best.score) best = { ...p, score };
  }
  if (!best) return s;
  const x = at[0] + (w - best.w > 1 && at[0] === 0 ? 1 : 0), y = at[1] + Math.min(1, Math.floor(h - best.h));
  for (const i of list(s)) {
    if (best.pos.has(i.id)) i.pos = best.pos.get(i.id).map((v, k) => v + (k ? y : x));
    if (best.tray.has(i.id)) i.tray = best.tray.get(i.id); else delete i.tray;
  }
  return s;
}
