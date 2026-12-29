// 研究用データの元になる、回路（部品と線）と試験結果を標準出力へ書く。tools/open_data.py から呼ぶ
import { example, startOf, BREAK, SHELF } from '../docs/js/sim/scenes.js';
import { PLAYABLE, runOrder } from '../docs/js/sim/trials.js';
import { clone, list, rootOf } from '../docs/js/sim/board.js';
import { SPEC, defaults, sizeOf } from '../docs/js/sim/parts.js';
import { lineOf, LOOKS } from '../docs/js/sim/wires.js';
import { arrange } from '../docs/js/layout.js';
import { ROLE } from '../docs/js/roles.js';

const shape = (s) => JSON.stringify([list(s).map((i) => [i.id, i.part, i.host, i.cfg]), s.links.map((l) => [l.kind, l.from, l.to])]);
const circuits = [], used = new Set(Object.values(SHELF).flat());
for (const o of PLAYABLE) {
  const prev = PLAYABLE[PLAYABLE.indexOf(o) - 1], good = example(o), other = example(o, true);
  const set = [['start', startOf(o, prev && example(prev))], ['reference', good]];
  if (shape(other) !== shape(good)) set.push(['alternative', other]);
  BREAK[o].forEach((f, k) => { const s = clone(good); f(s); set.push([`fault${k + 1}`, s]); });
  for (const [variant, s] of set) {
    const r = runOrder(o, s);
    const at = o === '12' ? arrange(s).pos : new Map();   // 置き場所が合否を決めるのは12だけ
    list(s).forEach((i) => used.add(i.part));
    circuits.push({
      order: o, variant, passed: r.pass,
      broken: r.past.filter((p) => !p.pass).map((p) => p.order),
      nodes: list(s).map((i) => ({ id: i.id, part: i.part, tag: i.tag || null, host: i.host, given: !!i.locked, x: at.get(i.id)?.[0] ?? null, y: at.get(i.id)?.[1] ?? null, cfg: i.cfg })),
      edges: s.links.map((l) => ({ id: l.id, kind: l.kind, ...lineOf(s, l), from: l.from, to: l.to, over: rootOf(s, l.from).id !== rootOf(s, l.to).id })),
      checks: r.checks.map((c) => ({ label: c.label, ok: c.ok, got: c.got, symptom: c.fail?.symptom || null, where: c.fail?.where || null, fix: c.fail?.part || null, at: c.fail?.id || null })),
      log: r.log.map((e) => ({ clock: e.clock, text: e.text, ok: e.ok, soft: !!e.soft, back: !!e.rev, via: e.via, at: e.at || null })),
    });
  }
}
const parts = Object.fromEntries(Object.entries(SPEC).map(([id, x]) => [id, { mount: x.mount || null, accepts: x.accepts || [], in: x.in || [], out: x.out || [], size: sizeOf(id), role: ROLE[id] || null, used: used.has(id), initial: defaults(id), cfg: (x.cfg || []).map(({ key, label, options, grant }) => ({ key, label, options, grant: !!grant })) }]));
process.stdout.write(JSON.stringify({ circuits, parts, looks: LOOKS }));
