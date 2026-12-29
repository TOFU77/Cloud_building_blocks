import test from 'node:test';
import assert from 'node:assert/strict';
import { empty, add, link, list, clone, place } from '../docs/js/sim/board.js';
import { arrange, routes, shown } from '../docs/js/layout.js';
import { example, PLAY } from './helpers.js';

const ends = (s, L) => s.links.map((l) => [l.id, shown(s, L, l.from), shown(s, L, l.to)])
  .filter(([, a, b]) => a !== b).map(([id, a, b]) => ({ id, from: L.pos.get(a), to: L.pos.get(b) }));

function clearOf(paths, tiles) {
  for (const p of paths.values()) for (let i = 1; i < p.length; i++) {
    const [a, b] = [p[i - 1], p[i]];
    assert.ok(a[0] === b[0] || a[1] === b[1], '直角に曲がる');
    for (let f = 0; f <= 1; f += 0.02) {
      const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
      for (const [cx, cy] of tiles) assert.ok(Math.abs(x - cx) > 0.47 || Math.abs(y - cy) > 0.47, '部品を横切らない');
    }
  }
}

test('どの注文でも、広げた内訳は他の部品と重ならず、線は部品を横切らない', () => {
  for (const o of PLAY) for (const alt of [false, true]) {
    const s = example(o, alt), before = JSON.stringify(s);
    const L = arrange(s, list(s).find((i) => i.part === 'server').id);
    assert.equal(L.pos.size, list(s).length);
    const ps = [...L.pos.values()];
    ps.forEach((a, i) => ps.slice(i + 1).forEach((b) => assert.ok(Math.abs(a[0] - b[0]) >= 1 || Math.abs(a[1] - b[1]) >= 1)));
    const e = ends(s, L), r = routes(e, ps);
    assert.equal(r.size, e.length);
    clearOf(r, ps);
    assert.equal(JSON.stringify(s), before);
  }
});

test('50個を置いて動かしても、すべての線が追従する', () => {
  const s = empty(), ids = [];
  for (let i = 0; i < 50; i++) ids.push(add(s, i % 2 ? 's3' : 'cloudfront', { pos: [(i % 10) * 2 + 1, Math.floor(i / 10) * 3 + 1] }));
  for (let i = 0; i < 48; i += 2) assert.ok(link(s, 'request', ids[i], ids[i + 1 + (i % 4 ? 0 : 2) % 49]).ok);
  const draw = (st) => { const L = arrange(st, null), ps = [...L.pos.values()], e = ends(st, L), r = routes(e, ps); assert.equal(r.size, e.length); clearOf(r, ps); return [e, r]; };
  draw(s);
  const moved = clone(s);
  assert.ok(place(moved, 'cloudfront', { col: 26, row: 14 }, ids[0]).ok);
  const t0 = performance.now(), [e, r] = draw(moved);
  assert.ok(performance.now() - t0 < 3000);
  const l = moved.links[0], p = r.get(l.id);
  assert.ok(Math.abs(p[0][0] - 26.5) + Math.abs(p[0][1] - 14.5) === 0.5);
  assert.equal(e.length, 24);
});
