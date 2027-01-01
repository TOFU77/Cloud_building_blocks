// 建物や部屋。机の上の決まった範囲に置いた部品は、そこにある物として扱う。
// 置く場所は設定（cfg）が持ち、判定も設定だけを見る。盤の上の位置とは、いつも同じになるようにそろえる
import { area, hits, list, clone } from './board.js';

import { arrange } from '../layout.js';

export const ruled = (s, i) => !!s.zones && !!i.pos && !i.base && s.zones.parts.includes(i.part);
const mid = (r) => [r.x + r.w / 2, r.y + r.h / 2];
const zoneOf = (s, i) => {
  const [x, y] = mid(area(i)), far = (z) => Math.hypot(Math.max(z.x - x, 0, x - z.x - z.w), Math.max(z.y - y, 0, y - z.y - z.h));
  return s.zones.areas.reduce((a, b) => (far(b) < far(a) ? b : a)).v;
};
// 部品と、その中身の箱が収まる空きへ移す
function bring(s, i, v) {
  const z = s.zones.areas.find((a) => a.v === v), L = arrange(s), t = L.trays.find((x) => x.root === i.id), [x0, y0] = i.pos;
  const own = [area(i), ...(t ? [t] : [])].map((r) => ({ x: r.x - x0, y: r.y - y0, w: r.w, h: r.h }));
  const walls = [...list(s).filter((q) => q.pos && q.id !== i.id).map(area), ...L.trays.filter((q) => q !== t)];
  let best = null;
  for (let y = Math.ceil(z.y); y <= z.y + z.h; y++) for (let x = Math.ceil(z.x); x <= z.x + z.w; x++) {
    const rs = own.map((r) => ({ x: r.x + x, y: r.y + y, w: r.w, h: r.h }));
    if (rs.some((r) => r.x < z.x || r.y < z.y || r.x + r.w > z.x + z.w || r.y + r.h > z.y + z.h || walls.some((w) => hits(r, w)))) continue;
    const d = Math.hypot(x - z.x - (x0 - s.zones.areas.find((a) => a !== z).x), y - y0);   // 元の枠での位置に近い所
    if (!best || d < best.d) best = { d, x, y };
  }
  if (!best) return false;
  if (t && !i.tray) i.tray = [t.x - x0, t.y - y0];
  i.pos = [best.x, best.y];
  return true;
}
// 操作のあとに呼ぶ。設定を変えたなら部品を移し、部品を動かしたなら設定を直す。移す空きがなければ false
export function settle(s, before = null) {
  if (!s.zones) return true;
  for (const i of list(s)) if (ruled(s, i)) {
    const key = s.zones.key, old = before?.inst[i.id];
    if (old?.pos && old.cfg[key] !== i.cfg[key] && String(old.pos) === String(i.pos)) { if (!bring(s, i, i.cfg[key])) return false; }
    else i.cfg[key] = zoneOf(s, i);
  }
  return true;
}
// 置く場所を決めて移す
export function send(s, i, v) { const before = clone(s); i.cfg[s.zones.key] = v; settle(s, before); }
// 設定の選択肢と、枠の名前をそろえる
export const zoneCfg = (key, label, areas) => ({ key, label, options: areas.map((a) => [a.v, a.name]) });
