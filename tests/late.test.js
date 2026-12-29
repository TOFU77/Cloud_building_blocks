import test from 'node:test';
import assert from 'node:assert/strict';
import { list, place } from '../docs/js/sim/board.js';
import { arrange, routes } from '../docs/js/layout.js';
import { fold, compact } from '../docs/js/fold.js';
import { pathOf, errands } from '../docs/js/sim/path.js';
import { rivals, plan, swap } from '../docs/js/sim/swap.js';
import { runOrder } from '../docs/js/sim/trials.js';
import { startOf, shelfFor } from '../docs/js/sim/scenes.js';
import { example, PLAY } from './helpers.js';

const apart = (a, b) => Math.abs(a[0] - b[0]) >= (a[2] + b[2]) / 2 || Math.abs(a[1] - b[1]) >= (a[2] + b[2]) / 2;
const partOf = (s, id) => s.inst[id]?.part;

test('畳んでも部品は一つも減らず、台座は2x2か3x3で重ならず、盤面は変わらない', () => {
  for (const o of PLAY) {
    const s = example(o), before = JSON.stringify(s), L = fold(s, arrange(s));
    assert.deepEqual(new Set(L.pos.keys()), new Set(Object.keys(s.inst)), o);
    L.solid.forEach((a, i) => { assert.ok(a[0] - a[2] / 2 >= 0 && a[1] + a[2] / 2 <= 16 && a[0] + a[2] / 2 <= 28); L.solid.slice(i + 1).forEach((b) => assert.ok(apart(a, b), o)); });
    for (const b of L.blocks) {
      assert.ok([2, 3].includes(b.n) && b.ids.length <= 9);
      for (const id of b.ids) { const [x, y, n] = L.pos.get(id); assert.ok(x - n / 2 >= b.x && x + n / 2 <= b.x + b.n && y - n / 2 >= b.y + 0.3 && y + n / 2 <= b.y + b.n - 0.4 && n >= 0.4, `${o} ${b.key}`); }
    }
    const ends = s.links.map((l) => ({ id: l.id, from: L.box.get(l.from), to: L.box.get(l.to) })).filter((e) => e.from !== e.to);
    assert.equal(routes(ends, L.solid).size, ends.length, o);
    assert.equal(JSON.stringify(s), before);
  }
});
test('一台だけ開くと中身が元の大きさで並び、ほかは畳んだまま', () => {
  for (const o of ['11', 'M05', 'M10']) {
    const s = example(o), D = arrange(s);
    for (const t of D.trays) {
      const L = fold(s, D, { open: new Set([t.root]) });
      assert.deepEqual(new Set(L.pos.keys()), new Set(Object.keys(s.inst)), `${o} ${t.root}`);
      assert.ok(!L.blocks.some((b) => b.root === t.root));
      L.solid.forEach((a, i) => L.solid.slice(i + 1).forEach((b) => assert.ok(apart(a, b), `${o} ${t.root}`)));
    }
  }
});
test('畳んだ盤で台座を動かしても、ほかの台座は動かない', () => {
  const s = example('M07'), D = arrange(s), L = fold(s, D), b = L.blocks[0];
  const M = fold(s, D, { pull: { key: b.key, at: [20, 13], fix: L.spots } });
  for (const [k, p] of Object.entries(L.spots)) if (k !== b.key) assert.deepEqual(M.spots[k], p);
  assert.deepEqual(fold(s, D, { places: M.spots }).spots, M.spots);
});
test('今回の経路：同じ写真の二度目は配信拠点で止まり、HITと分かる', () => {
  const s = example('M04'), { log } = runOrder('M04', s);
  const at = (t) => log.findIndex((e) => e.clock === t);
  const a = pathOf(s, log, at('0秒')), b = pathOf(s, log, at('5秒'));
  assert.equal(partOf(s, a.end), 's3'); assert.equal(a.note, '✓ ここまで');
  assert.equal(partOf(s, b.end), 'cloudfront'); assert.match(b.note, /HIT/);
  assert.ok(![...b.parts].some((id) => partOf(s, id) === 's3'));
  assert.equal(errands(example('04'), runOrder('04', example('04')).log).length, 3);
});
test('今回の経路：止まった注文では、最初に止まった部品を示す。全注文で盤にある部品と線だけを返す', () => {
  for (const o of PLAY) for (const s of [startOf(o, o[0] === 'E' || o === '01' || o === 'M01' ? null : example(PLAY[PLAY.indexOf(o) - 1])), example(o)]) {
    const { log } = runOrder(o, s), bad = log.find((e) => !e.ok && !e.soft), p = pathOf(s, log);
    if (bad?.at) assert.equal(p.stop, bad.at, o); if (!bad) assert.equal(p.stop, null);
    for (const id of p.parts) assert.ok(s.inst[id]); for (const id of p.links) assert.ok(s.links.some((l) => l.id === id));
    log.forEach((_, k) => assert.ok(pathOf(s, log, k)));
  }
});
test('置換：PostgreSQLからRDSへ、合う線だけを引き継ぎ、前の部品とデータは残る', () => {
  const s = startOf('M05', example('M04')), old = list(s).find((i) => i.part === 'postgres'), before = JSON.stringify(s);
  assert.deepEqual(rivals('postgres', shelfFor('M05')), ['rds']);
  const p = plan(s, old.id, 'rds', 16);
  assert.equal(JSON.stringify(s), before);
  assert.ok(p.lines.some((l) => l.ok)); assert.ok(p.lines.some((l) => !l.ok || l.out) || p.lines.every((l) => !l.out));
  assert.ok(p.set.some((c) => c.label === '台帳を写すとき'));
  const n = s.links.length, r = swap(s, old.id, 'rds', p.lines.filter((l) => l.ok).map((l) => l.id));
  assert.equal(s.links.length, n); assert.ok(s.inst[old.id]); assert.equal(s.inst[r.id].part, 'rds');
  assert.equal(s.links.filter((l) => l.to === r.id).length, p.lines.filter((l) => l.ok && !l.out).length);
  assert.equal(runOrder('M05', s).pass, false);   // つないだだけでは、感想は写っていない
  Object.assign(s.inst[r.id].cfg, { sync: 'stop', backup: 'on' });
  assert.equal(runOrder('M05', s).pass, true);
});
test('配線：関係のない部品を足したり動かしたりしても、ほかの線は動かない', () => {
  for (const o of ['11', 'M07', 'M10', 'M12']) {
    const s = example(o), memo = new Map(), draw = (prev) => { const L = arrange(s, memo), e = s.links.map((l) => ({ id: l.id, from: L.pos.get(l.from), to: L.pos.get(l.to) })); return [routes(e, L.solid, prev), L]; };
    const [a, La] = draw(null), i = list(s).find((q) => q.pos && list(s).every((c) => c.host !== q.id) && s.links.some((l) => l.to === q.id || l.from === q.id));
    const t0 = performance.now(), at = s.inst[i.id].pos;
    assert.ok(place(s, i.part, { col: 27, row: 15 }, i.id).ok || place(s, i.part, { col: 26, row: 14 }, i.id).ok, `${o} ${i.id}`);
    const [b, Lb] = draw(a);
    assert.ok(performance.now() - t0 < 400);
    let same = 0, all = 0;
    for (const l of s.links) if (l.from !== i.id && l.to !== i.id && String(La.pos.get(l.from)) === String(Lb.pos.get(l.from)) && String(La.pos.get(l.to)) === String(Lb.pos.get(l.to))) { all++; same += String(a.get(l.id)) === String(b.get(l.id)); }
    assert.ok(all && same >= all - 2, `${o} ${same}/${all}`);
    s.inst[i.id].pos = at;
  }
});

test('詰めて並べても、台座は重ならず、元の並び順が保たれる', () => {
  for (const o of PLAY) {
    const s = example(o), D = arrange(s), L = fold(s, D), at = compact(L), M = fold(s, D, { places: at });
    assert.deepEqual(M.spots, at, o);
    M.solid.forEach((a, i) => M.solid.slice(i + 1).forEach((b) => assert.ok(apart(a, b), o)));
    if (process.env.SHOW) console.log(o, 'x', Math.max(...L.solid.map((p) => p[0] + p[2] / 2)), '→', Math.max(...M.solid.map((p) => p[0] + p[2] / 2)), 'y', Math.max(...L.solid.map((p) => p[1] + p[2] / 2)), '→', Math.max(...M.solid.map((p) => p[1] + p[2] / 2)));
  }
});
