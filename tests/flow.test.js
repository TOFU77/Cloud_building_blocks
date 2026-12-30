import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange } from '../docs/js/layout.js';
import { model, startOf } from '../docs/js/sim/scenes.js';
import { PLAYABLE, runOrder } from '../docs/js/sim/trials.js';
import { PRESETS, presetsFor, placePreset } from '../docs/js/sim/presets.js';
import { shelfFor } from '../docs/js/sim/scenes.js';
import { clone, list, hits, area, empty, rootOf, COLS, ROWS } from '../docs/js/sim/board.js';
import { example } from './helpers.js';

const bare = (s) => JSON.stringify([list(s).map(({ pos, tray, ...i }) => i), s.links]);

test('模範解答は、どの注文でも合格し、納品すれば次の注文へ進める', () => {
  let prev = null;
  for (const o of PLAYABLE) {
    const start = startOf(o, prev && clone(prev)), m = model(o, start);
    assert.ok(runOrder(o, m).pass, o);
    if (o !== '12') assert.equal(runOrder(o, start).pass, false, `${o} の始まり`);   // 模範解答の11は、はじめから左から右に並んでいる
    prev = m;
  }
});

test('注文12は、置き場所のほかを何も変えずに、線を右へそろえる', () => {
  const s = startOf('12', example('11')), m = model('12', s);
  assert.equal(bare(m), bare(s));
  assert.deepEqual(runOrder('12', s).checks.map((c) => c.ok), [false, true, true]);
  const less = clone(m);
  less.links.pop();
  assert.equal(runOrder('12', less).checks[2].ok, false);
  const cfg = clone(m);
  list(cfg).find((i) => i.part === 'app').cfg.check = 'off';
  assert.equal(runOrder('12', cfg).checks[2].ok, false);
});

test('注文12は、真上・真下と、末端の部品への左向きを認め、途中で戻る線だけを断る', () => {
  const m = model('12', startOf('12', example('11'))), at = (s, f) => list(s).find(f), ok = (s) => runOrder('12', s).checks[0].ok;
  const put = (f, x, y) => { const s = clone(m), i = at(s, f); i.pos = [x, y]; return s; };
  const web = at(m, (i) => i.part === 'webui'), shop = at(m, (i) => i.id === rootOf(m, at(m, (q) => q.part === 'nginx').id).id);
  const photo = (i) => i.tag === '写真入り', edge = [[0, 0], [0, ROWS - 2], [COLS - 2, 0], [COLS - 2, ROWS - 2], [Math.floor(COLS / 2), ROWS - 2]];
  for (const [x, y] of edge) assert.ok(ok(put(photo, x, y)), `Disk ${x},${y}`);
  // 端末の真下に置いた名前の係も、そのまま左へ送った係も末端
  for (const x of [web.pos[0], 0]) assert.ok(ok(put((i) => i.part === 'resolver', x, ROWS - 1)), `DNS ${x}`);
  // 仕事の途中の機械は、左へ戻ってはいけない
  assert.equal(ok(put((i) => i.id === web.id, COLS - 1, 0)), false);
  assert.ok(shop.pos[0] > web.pos[0]);
  // ソフトではなく機械につないだ線も、機械の中で仕事が続くなら末端ではない
  const t = put((i) => i.id === web.id, COLS - 1, 0);
  t.links.filter((l) => l.from === web.id).forEach((l) => { if (rootOf(t, l.to).id === shop.id) l.to = shop.id; });
  assert.equal(ok(t), false);
  // 末端だった物が先へ頼むようになれば、もう末端ではない
  const s = put(photo, 0, ROWS - 2);
  s.links.push({ id: 'w-x', kind: 'request', from: at(s, photo).id, to: web.id });
  assert.equal(ok(s), false);
});

test('並べ直した机では、部品も枠も重ならない', () => {
  for (const o of PLAYABLE) {
    const s = model(o), L = arrange(s);
    assert.equal(L.pos.size, list(s).length, o);
    const rs = [...list(s).filter((i) => i.pos).map(area), ...L.trays];
    rs.forEach((a, k) => rs.slice(k + 1).forEach((b) => assert.ok(!hits(a, b), o)));
  }
});

test('組は、中の線だけをつないで、机の部品に重ならずに置ける', () => {
  assert.deepEqual(presetsFor('M02', shelfFor('M02')), []);
  assert.deepEqual(presetsFor('M12', shelfFor('M12')).map((p) => p.id), PRESETS.map((p) => p.id));
  assert.deepEqual(presetsFor('11', shelfFor('11')), []);
  for (const p of PRESETS) for (const s0 of [empty(), model('M12'), model('M03')]) {
    const s = clone(s0), old = arrange(s).pos, r = placePreset(s, p, [14, 8]);
    assert.ok(r.ok);
    assert.equal(r.ids.length, p.parts.length);
    assert.equal(s.links.length, s0.links.length + p.lines.length);
    assert.deepEqual(r.ids.map((id) => s.inst[id].part), p.parts.map(([x]) => x));
    const L = arrange(s), rs = [...list(s).filter((i) => i.pos).map(area), ...L.trays];
    for (const [id, q] of old) assert.deepEqual(L.pos.get(id), q, `${p.id} ${id}`);
    rs.forEach((a, k) => rs.slice(k + 1).forEach((b) => assert.ok(!hits(a, b), p.id)));
  }
});
