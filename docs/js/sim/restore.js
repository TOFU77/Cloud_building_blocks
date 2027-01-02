// 注文の始まりにあったのに、今の机にない物を探す。戻すと不合格の条件が一つでも満たされる物だけを返す
import { clone, freeCell } from './board.js';
import { sizeOf } from './parts.js';
import { runOrder } from './trials.js';

const kin = (base, id) => [id, ...Object.values(base.inst).filter((i) => i.host === id).flatMap((i) => kin(base, i.id))];

// what: { part: id } なら載っていた物と線ごと、{ link } なら線だけを戻す
export function putBack(s, base, what) {
  if (what.link) { s.links.push({ ...what.link, id: `w${++s.seq}` }); return s; }
  const ids = kin(base, what.part).filter((id) => !s.inst[id]);
  for (const id of ids) {
    const i = (s.inst[id] = clone(base.inst[id]));
    if (i.pos) { const c = freeCell(s, i.pos, () => false, sizeOf(i.part), id); if (c) i.pos = [c.col, c.row]; }
  }
  for (const l of base.links) if ((ids.includes(l.from) || ids.includes(l.to)) && s.inst[l.from] && s.inst[l.to]) s.links.push({ ...l, id: `w${++s.seq}` });
  return s;
}
const same = (s, base, id) => s.inst[id]?.part === base.inst[id].part;
export function lost(order, s, base, run = (x) => runOrder(order, x)) {
  if (!base) return null;
  const fails = (r) => [r, ...r.past].flatMap((x) => x.checks.filter((c) => !c.ok).map((c) => `${x.order}|${c.label}`));
  const now = fails(run(clone(s)));
  if (!now.length) return null;
  // 応用編と比較の始まりは、わざと条件を満たさない組み方。戻すよう勧めるのは、基本システムの分だけ
  const ours = (x) => !base.base || x.base;
  const links = base.links.filter((l) => ours(l) && same(s, base, l.from) && same(s, base, l.to) && !s.links.some((k) => k.kind === l.kind && k.from === l.from && k.to === l.to));
  const parts = Object.values(base.inst).filter((i) => ours(i) && !s.inst[i.id] && (!i.host || same(s, base, i.host)));
  for (const what of [...links.map((link) => ({ link })), ...parts.map((i) => ({ part: i.id }))]) {
    const then = fails(run(putBack(clone(s), base, what)));
    if (then.length < now.length && then.every((f) => now.includes(f))) return what;
  }
  return null;
}
