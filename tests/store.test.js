import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renumber } from '../docs/js/store.js';
import { PLAYABLE } from '../docs/js/sim/trials.js';

test('応用編の番号を振り直しても、机と納品の記録は同じ題に付いていく。二度は移さない', () => {
  const ex = PLAYABLE.filter((o) => o[0] === 'E'), same = (o) => Object.fromEntries(o.map((k) => [k, k]));
  const d = renumber({ order: 'EX10', boards: same([...ex, '01', 'M07']), delivered: same(ex), starts: {}, tried: {} });
  assert.equal(d.order, 'EX02');
  assert.deepEqual(Object.keys(d.boards).sort(), ['01', ...ex, 'M07'].sort());   // 欠けも重なりもない
  assert.equal(d.boards['01'], '01'); assert.equal(d.boards.M07, 'M07');
  assert.deepEqual([d.boards.EX17, d.delivered.EX12, d.boards.EX14, d.boards.EX18], ['EX11', 'EX14', 'EX15', 'EX18']);
  assert.deepEqual(renumber(d), d);
  // 設計資料からの読み替えとも一致する
  const { renumber: num } = JSON.parse(readFileSync(new URL('../tools/junjo.json', import.meta.url), 'utf8'));
  for (const [a, b] of Object.entries(num)) assert.equal(d.boards[b], a);
});

test('応用編の節は、番号の順に切れ目なく並ぶ', () => {
  const { orders } = JSON.parse(readFileSync(new URL('../docs/data/orders.json', import.meta.url), 'utf8')), names = orders.filter((o) => o.id[0] === 'E').map((o) => o.section);
  assert.ok(names.every(Boolean));
  assert.equal(names.filter((n, i) => n !== names[i - 1]).length, new Set(names).size);
});
