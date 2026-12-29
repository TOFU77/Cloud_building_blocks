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
    const L = arrange(s);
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
  const draw = (st) => { const L = arrange(st), ps = [...L.pos.values()], e = ends(st, L), r = routes(e, ps); assert.equal(r.size, e.length); clearOf(r, ps); return [e, r]; };
  draw(s);
  const moved = clone(s);
  assert.ok(place(moved, 'cloudfront', { col: 26, row: 14 }, ids[0]).ok);
  const t0 = performance.now(), [e, r] = draw(moved);
  assert.ok(performance.now() - t0 < 3000);
  const l = moved.links[0], p = r.get(l.id);
  assert.ok(Math.abs(p[0][0] - 26.5) + Math.abs(p[0][1] - 14.5) === 0.5);
  assert.equal(e.length, 24);
});

test('載せた部品はいつも見え、足しても機械を動かしても、広げた場所は土台から離れない', () => {
  const s = example('01'), memo = new Map(), srv = list(s).find((i) => i.part === 'server');
  const nginx = list(s).find((i) => i.part === 'nginx').id;
  const a = arrange(s, memo).pos.get(nginx);
  assert.ok(a);
  assert.deepEqual(arrange(s, memo).pos.get(nginx), a);
  assert.ok(place(s, 'certbot', { on: srv.id }).ok);
  assert.deepEqual(arrange(s, memo).pos.get(nginx), a);
  assert.ok(place(s, 'server', { col: 14, row: 8 }, srv.id).ok);
  const b = arrange(s, memo).pos.get(nginx);
  assert.deepEqual([b[0] - a[0], b[1] - a[1]], [10, 6]);
});

test('中身の箱は手で動かした場所に留まり、ふさがっていれば近くの空きに収まる', () => {
  const s = example('01'), srv = list(s).find((i) => i.part === 'server');
  srv.tray = [8, 5];
  const t = arrange(s).trays[0];
  assert.deepEqual([t.x - srv.pos[0], t.y - srv.pos[1]], [8, 5]);
  srv.tray = [0, 0];   // 土台の真上には置けない
  const u = arrange(s).trays[0];
  assert.ok(!(srv.pos[0] >= u.x && srv.pos[0] < u.x + u.w && srv.pos[1] >= u.y && srv.pos[1] < u.y + u.h));
  srv.tray = [99, 99];   // 盤の外には出ない
  const v = arrange(s).trays[0];
  assert.ok(v.x + v.w <= 28 && v.y + v.h <= 16);
});

test('実行環境の領域は箱の中で動かせ、箱はそれを囲み、中の部品と重ならない', () => {
  const s = example('05'), py = list(s).find((i) => i.part === 'python');
  const before = arrange(s).trays[0], b0 = before.bands[0];
  const memo = new Map([[before.root, [before.ax - s.inst[before.root].pos[0], before.ay - s.inst[before.root].pos[1]]]]);
  for (const at of [[0, 4.5], [1, 6], [0, 0], [-40, 3], [3, 1.5]]) {
    py.tray = at;
    const { trays: [t], pos } = arrange(s, new Map(memo)), b = t.bands[0];
    assert.ok(b.x >= t.x && b.y >= t.y && b.x + b.w <= t.x + t.w && b.y + b.h <= t.y + t.h);
    const inBand = new Set([py.id, ...list(s).filter((i) => i.host === py.id).map((i) => i.id)]);
    for (const [id, p] of pos) if (!inBand.has(id)) assert.ok(p[0] <= b.x || p[0] >= b.x + b.w || p[1] <= b.y || p[1] >= b.y + b.h, id);
  }
  py.tray = [0, 4.5];
  assert.equal(arrange(s, new Map(memo)).trays[0].bands[0].y - before.ay, 4.5);
  delete py.tray;
  assert.deepEqual(arrange(s, new Map(memo)).trays[0].bands[0], b0);
});
