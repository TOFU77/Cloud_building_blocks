// 棚から一度に置ける組。部品と、組の中の線だけをそろえる。設定と、外への線は、置いた人が決める
import { add, area, clone, empty, freeCell, hits, link, list, COLS, ROWS } from './board.js';
import { flow } from './flow.js';
import { arrange } from '../layout.js';

// parts: [部品, 載せ先の番号]。lines: [種類, 出る番号, 着く番号]。after: 自分で組み終えている注文
export const PRESETS = [
  { id: 'outpost', name: '外の受付', after: 'M02', parts: [['ec2'], ['linux', 0], ['sg', 0], ['container', 1], ['cert', 1]], lines: [['data', 3, 4]] },
  { id: 'edge', name: '写真の配信', after: 'M04', parts: [['cloudfront'], ['s3'], ['acm'], ['iam']], lines: [['request', 0, 1], ['request', 0, 2], ['request', 3, 1]] },
  { id: 'proof', name: '見本作り', after: 'M08', parts: [['queue'], ['lambda']], lines: [['request', 0, 1]] },
  { id: 'morning', name: '朝の報告', after: 'M09', parts: [['schedule'], ['lambda'], ['report', 1]], lines: [['request', 0, 1]] },
  { id: 'rolling', name: '入れ替わる受付', after: 'M11', parts: [['alb'], ['ecs'], ['ecr'], ['fargate'], ['container', 3]], lines: [['request', 1, 2], ['request', 1, 3], ['request', 0, 3]] },
];
// 移行編では自分で組んだ注文の次から、応用編では部品がそろう注文でいつでも
export const presetsFor = (order, shelf) => PRESETS.filter((p) => order > 'E' && (order[0] === 'E' || order > p.after) && p.parts.every(([x]) => shelf.includes(x)));

function build(p) {
  const s = empty(), ids = [];
  for (const [part, on] of p.parts) ids.push(add(s, part, on === undefined ? { pos: [ids.length * 3, 0] } : { host: ids[on] }));
  for (const [kind, a, b] of p.lines) link(s, kind, ids[a], ids[b]);
  flow(s);
  const L = arrange(s), rs = [...list(s).filter((i) => i.pos).map(area), ...L.trays], x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
  return { s, x, y, w: Math.ceil(Math.max(...rs.map((r) => r.x + r.w)) - x), h: Math.ceil(Math.max(...rs.map((r) => r.y + r.h)) - y) };
}
// near を中心にして、ひとかたまりで入る空きに置く。trays は、いま広がっている中身の範囲
export function placePreset(s, p, near, trays = arrange(s).trays) {
  const b = build(p), walls = [...list(s).filter((i) => i.pos).map(area), ...trays], ids = new Map();
  let best = null;
  for (let y = 0; y + b.h <= ROWS; y++) for (let x = 0; x + b.w <= COLS; x++) {
    const d = Math.hypot(x + b.w / 2 - near[0], y + b.h / 2 - near[1]);
    if ((!best || d < best.d) && !walls.some((r) => hits({ x, y, w: b.w, h: b.h }, r))) best = { d, x, y };
  }
  if (!best && !freeCell(s, near)) return { ok: false, why: '盤に空きがありません' };
  for (const i of list(b.s)) {
    const pos = i.pos && (best ? [i.pos[0] - b.x + best.x, i.pos[1] - b.y + best.y] : near.map(Math.floor));
    const id = add(s, i.part, i.host ? { host: ids.get(i.host) } : { pos });
    if (i.tray && best) s.inst[id].tray = clone(i.tray);
    ids.set(i.id, id);
  }
  for (const l of b.s.links) link(s, l.kind, ids.get(l.from), ids.get(l.to));
  return { ok: true, ids: [...ids.values()] };
}
