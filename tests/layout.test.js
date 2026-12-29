import test from 'node:test';
import assert from 'node:assert/strict';
import { empty, add, link, list, clone, place, canPlace, complete } from '../docs/js/sim/board.js';
import { arrange, routes, shown } from '../docs/js/layout.js';
import { example, PLAY } from './helpers.js';

const ends = (s, L) => s.links.map((l) => [l.id, shown(s, L, l.from), shown(s, L, l.to)])
  .filter(([, a, b]) => a !== b).map(([id, a, b]) => ({ id, from: L.pos.get(a), to: L.pos.get(b) }));

const apart = (a, b) => Math.abs(a[0] - b[0]) >= (a[2] + b[2]) / 2 || Math.abs(a[1] - b[1]) >= (a[2] + b[2]) / 2;
function clearOf(paths, tiles) {
  for (const p of paths.values()) for (let i = 1; i < p.length; i++) {
    const [a, b] = [p[i - 1], p[i]];
    assert.ok(a[0] === b[0] || a[1] === b[1], '直角に曲がる');
    for (let f = 0; f <= 1; f += 0.02) {
      const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
      for (const [cx, cy, n] of tiles) assert.ok(Math.abs(x - cx) > n / 2 - 0.03 || Math.abs(y - cy) > n / 2 - 0.03, '部品を横切らない');
    }
  }
}

test('どの注文でも、広げた内訳は他の部品と重ならず、線は部品を横切らない', () => {
  for (const o of PLAY) for (const alt of [false, true]) {
    const s = example(o, alt), before = JSON.stringify(s);
    const L = arrange(s);
    assert.equal(L.pos.size, list(s).length);
    const ps = [...L.pos.values()];
    ps.forEach((a, i) => ps.slice(i + 1).forEach((b) => assert.ok(apart(a, b))));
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
  list(s).find((i) => i.tag === '別媒体').pos = [1, 13];   // 伸びる先をあけておく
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

test('中身を動かすと箱がついて来て、載せていない部品だけを外へ押し出し、離したあとも並びが変わらない', () => {
  const steps = [[1.5, 0], [0, 3], [-4, 0.5], [6, 5], [0, -5], [-9, -7], [12, 2]];
  let pushed = 0, slow = 0, clamped = 0;
  for (const o of PLAY) {
    const s0 = example(o), memo = new Map(), L0 = arrange(s0, memo);
    for (const t of L0.trays) {
      const [c, r] = s0.inst[t.root].pos;
      const fix = Object.fromEntries([[t.root, [t.ax - c, t.ay - r]], ...[...t.spot].map(([id, p]) => [id, [p.x - p.ox, p.y - p.oy]])]);
      for (const id of t.spot.keys()) for (const d of steps) {
        const s = clone(s0), t0 = performance.now(), L = arrange(s, new Map(memo), { id, at: [fix[id][0] + d[0], fix[id][1] + d[1]], fix });
        slow = Math.max(slow, performance.now() - t0);
        const now = L.trays.find((q) => q.root === t.root), msg = `${o} ${id} ${d}`;
        const own = new Set([id, ...list(s).filter((i) => i.host === id && t.bands.some((b) => b.id === id)).map((i) => i.id)]);
        for (const [k, p] of L0.pos) if (!own.has(k) && !L.moved.has(k)) assert.deepEqual(L.pos.get(k), p, `${msg} で ${k} は動かない`);
        const ps = [...L.pos];
        ps.forEach(([, a], i) => ps.slice(i + 1).forEach(([, b]) => assert.ok(apart(a, b), msg)));
        for (const [k, p] of L.pos) if (!now.spot.has(k)) assert.ok(p[0] + p[2] / 2 <= now.x || p[0] - p[2] / 2 >= now.x + now.w || p[1] + p[2] / 2 <= now.y || p[1] - p[2] / 2 >= now.y + now.h, `${msg} ${k} は箱の外`);
        for (const k of L.moved.keys()) assert.ok(!s.inst[k].host && !list(s).some((i) => i.host === k));
        pushed += L.moved.size;
        const want = L0.pos.get(id), got = L.pos.get(id);
        if (got[0] - want[0] !== d[0] || got[1] - want[1] !== d[1]) clamped++;
        for (const [k, p] of now.spot) s.inst[k].tray = [p.x - p.ox, p.y - p.oy];
        s.inst[t.root].tray = [now.ax - c, now.ay - r];
        for (const [k, p] of L.moved) s.inst[k].pos = p.slice();
        const after = arrange(s, new Map(memo));
        for (const [k, p] of L.pos) assert.deepEqual(after.pos.get(k), p, `${msg} 離したあとの ${k}`);
      }
    }
  }
  assert.ok(pushed > 0);
  if (process.env.SHOW) console.log({ pushed, slow, clamped });
});

test('中身を並べ替えたあとも、部品を足せて、動かしていない部品は動かない', () => {
  const s = example('01'), srv = list(s).find((i) => i.part === 'server');
  const t = arrange(s).trays[0], c = srv.pos;
  srv.tray = [t.ax - c[0], t.ay - c[1]];
  for (const [id, p] of t.spot) s.inst[id].tray = [p.x - p.ox, p.y - p.oy];
  const before = arrange(s).pos;
  assert.ok(place(s, 'certbot', { on: srv.id }).ok);
  const after = arrange(s).pos;
  for (const [id, p] of before) assert.deepEqual(after.get(id), p);
  assert.equal(after.size, before.size + 1);
});

test('Container・S3・Diskは2x2で、重なる置き方は断り、前の版の机は重なりをほどいて開く', () => {
  const s = empty(), v = add(s, 's3', { pos: [5, 5] }), w = add(s, 'webui', { pos: [6, 6] });
  assert.notDeepEqual(s.inst[w].pos, [6, 6]);   // ふさがっていれば隣へ
  assert.equal(canPlace(s, 'disk', { col: 4, row: 4 }).ok, false);
  assert.equal(canPlace(s, 'disk', { col: 27, row: 1 }).ok, false);
  assert.ok(canPlace(s, 's3', { col: 5, row: 4 }, v).ok);
  assert.deepEqual(arrange(s).pos.get(v), [6, 6, 2]);
  for (const o of PLAY) {
    const old = example(o), big = list(old).filter((i) => i.pos && ['s3', 'disk', 'container'].includes(i.part));
    big.forEach((b) => { const n = list(old).find((i) => i.pos && i !== b && !big.includes(i)); if (n) b.pos = [n.pos[0] - 1, n.pos[1]]; });
    const ps = [...arrange(complete(old)).pos.values()];
    ps.forEach((a, i) => ps.slice(i + 1).forEach((b) => assert.ok(apart(a, b), o)));
    assert.equal(ps.length, list(old).length);
  }
});

test('線が集まる2x2の部品では、線が差し込み口を分け合わない', () => {
  for (const o of PLAY) {
    const s = example(o), L = arrange(s), e = ends(s, L), r = routes(e, [...L.pos.values()]);
    for (const [id, p] of L.pos) if (p[2] === 2) {
      const at = e.flatMap((x, k) => { const l = s.links.find((q) => q.id === x.id), w = r.get(x.id); return l.from === id ? [w[0]] : l.to === id ? [w.at(-1)] : []; }).map(String);
      assert.equal(new Set(at).size, at.length, `${o} ${id} ${at.join(' / ')}`);
    }
  }
});
