// 部品の置換。線を引き継げるかどうかを先に調べ、前の部品は残したまま、新しい部品へつなぎ替える。
import { add, area, canLink, clone, findHost, freeCell, link, rootOf } from './board.js';
import { cfgAt, sizeOf, spec } from './parts.js';

// 同じ仕事を任せられる部品
const SAME = [
  ['postgres', 'mysql', 'rds'], ['redis', 'elasticache'], ['rabbit', 'queue', 'mq'], ['nginx', 'apache'], ['resolver', 'dns'],
  ['actions', 'jenkins', 'codebuild'], ['cron', 'schedule'], ['disk', 'ebs', 's3'], ['worker', 'lambda'], ['prometheus', 'cloudwatch'],
];
export const rivals = (part, shelf) => (SAME.find((g) => g.includes(part)) || []).filter((p) => p !== part && shelf.includes(p));

// 新しい部品をどこに置くか。同じ機械に載るならそこへ、載らなければ前の部品の近くへ
function put(s, old, part) {
  const host = spec(part).mount && old.host ? findHost(s, part, old.host) : null;
  if (host?.ok) return add(s, part, { host: host.host });
  const root = rootOf(s, old.id), n = sizeOf(part), a = area(root), c = freeCell(s, [a.x + a.w + 1, a.y + a.h + 1], () => false, n);
  return add(s, part, { pos: [c.col, c.row] });
}

// lines: 前の部品につながる線と、引き継げるかどうか。set: 置いたあとに決め直すこと
export function plan(s, id, part, level) {
  const t = clone(s), old = t.inst[id], to = put(t, old, part);
  const lines = t.links.filter((l) => l.from === id || l.to === id).map((l) => {
    const out = l.from === id, r = canLink(t, l.kind, out ? to : l.from, out ? l.to : to);
    return { id: l.id, kind: l.kind, out, other: out ? l.to : l.from, ok: r.ok, why: r.ok ? '' : r.why };
  });
  return { lines, set: cfgAt(part, level).map((c) => ({ label: c.label, now: c.options[0][1] })), loose: !!spec(part).mount && !t.inst[to].host };
}
// take: 引き継ぐ線のid
export function swap(s, id, part, take) {
  const to = put(s, s.inst[id], part);
  for (const l of s.links.filter((x) => take.includes(x.id))) {
    s.links = s.links.filter((x) => x !== l);
    link(s, l.kind, l.from === id ? to : l.from, l.to === id ? to : l.to);
  }
  return { ok: true, id: to };
}
