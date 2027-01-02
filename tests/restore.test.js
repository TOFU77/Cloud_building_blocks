import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { list, clone, link, add, remove } from '../docs/js/sim/board.js';
import { plan, swap } from '../docs/js/sim/swap.js';
import { lost, putBack } from '../docs/js/sim/restore.js';
import { storeOf, setStore } from '../docs/js/sim/store.js';
import { runOrder, runLab, PLAYABLE, labKey } from '../docs/js/sim/trials.js';
import { startOf, labScene, labSolved } from '../docs/js/sim/scenes.js';
import { SPEC, levelOf } from '../docs/js/sim/parts.js';
import { NAMES, SHELVES } from '../docs/js/names.js';
import { ruled, send, settle } from '../docs/js/sim/zones.js';
import { example } from './helpers.js';

const one = (s, part) => list(s).find((i) => i.part === part);
const M07 = () => startOf('M07', example('M06'));

test('注文M07でRabbitMQを置換すると、失った線を名指しし、戻せば合格する', () => {
  for (const to of ['queue', 'mq']) {
    const base = M07(), s = clone(base), old = one(s, 'rabbit').id;
    swap(s, old, to, plan(s, old, to, levelOf('M07')).lines.filter((l) => l.ok).map((l) => l.id));
    assert.equal(runOrder('M07', s).pass, false);
    const what = lost('M07', s, base);
    assert.equal(s.inst[what.link.from].part, 'worker');
    assert.equal(s.inst[what.link.to].part, 'rabbit');
    assert.ok(runOrder('M07', putBack(s, base, what)).pass, to);
  }
});

test('RabbitMQを棚に戻してしまったときは、部品と線をまとめて戻す', () => {
  const base = M07(), s = clone(base), old = one(s, 'rabbit').id;
  swap(s, old, 'queue', plan(s, old, 'queue', levelOf('M07')).lines.filter((l) => l.ok).map((l) => l.id));
  s.links = s.links.filter((l) => l.from !== old && l.to !== old); delete s.inst[old];
  const what = lost('M07', s, base);
  assert.equal(what.part, old);
  assert.ok(runOrder('M07', putBack(s, base, what)).pass);
});

test('失った物が原因でない不合格では、何も言わない', () => {
  let prev = null;
  for (const o of PLAYABLE) {
    const base = startOf(o, prev && clone(prev));
    assert.equal(lost(o, clone(base), base), null, o);   // 始まりの机のまま
    prev = example(o);
    assert.equal(lost(o, clone(prev), base), null, o);   // 合格した机
  }
});

test('机に出る部品には、正式名称と一言の役目がある', () => {
  assert.deepEqual(Object.keys(NAMES).sort(), Object.keys(SPEC).sort());
  for (const [id, x] of Object.entries(NAMES)) assert.ok(x.full && x.gloss && !/。/.test(x.gloss) && (!x.note || /。$/.test(x.note)), id);
});

test('部品棚と用語集の並びに、どの部品も一度だけ出る', () => {
  const all = SHELVES.flatMap((x) => x.parts);
  assert.deepEqual([...all].sort(), Object.keys(NAMES).sort());
});

test('画面：リンクを作る a() を、同じ名前の変数で隠さない', () => {
  const src = readFileSync(new URL('../docs/js/main.js', import.meta.url), 'utf8');
  for (const f of src.split(/\n(?=(?:async )?function )/)) if (/^\s+(?:const|let) a = /m.test(f.split(/\n}/)[0])) assert.doesNotMatch(f.split(/\n}/)[0], /(?<![\w.])a\('/, f.slice(0, 40));
});

test('応用編：始まりは素の組み方で不合格。基本システムは動いていて、切ると知らせ、そこだけ戻せる', () => {
  for (const o of PLAYABLE.filter((x) => x[0] === 'E')) {
    const base = startOf(o), good = example(o), fails = runOrder(o, base).checks.filter((c) => !c.ok);
    assert.ok(base.base && fails.length, o);
    assert.ok(!fails.some((c) => /ふだんの仕事/.test(c.label)), o);
    for (const l of base.links.filter((x) => x.base)) {
      const s = clone(good); s.links = s.links.filter((x) => x.id !== l.id);
      const r = runOrder(o, s), edge = base.inst[l.to].part === 'cloudfront';   // 配信拠点への線は、基本システムの外
      if (edge) continue;
      assert.equal(r.pass, false, `${o} ${l.from} ${l.to}`);
      assert.equal(lost(o, s, base)?.link.id, l.id, o);
      assert.ok(runOrder(o, putBack(s, base, lost(o, s, base))).pass, o);
    }
    for (const i of list(base).filter((x) => x.base)) { const s = clone(good); assert.ok(remove(s, i.id), `${o} ${i.id}`); runOrder(o, s); }
  }
});

test('建物と部屋：設定を変えると部品が枠へ移り、部品を動かすと設定が変わる', () => {
  for (const o of ['EX13', 'EX14']) for (const s of [startOf(o), example(o)]) {
    const { key, areas } = s.zones, inside = (i) => areas.find((a) => i.pos[0] >= a.x && i.pos[1] >= a.y && i.pos[0] + 1 <= a.x + a.w && i.pos[1] + 1 <= a.y + a.h)?.v;
    for (const i of list(s)) if (ruled(s, i)) assert.equal(inside(i), i.cfg[key], `${o} ${i.id}`);
    for (const id of list(s).filter((i) => ruled(s, i)).map((i) => i.id)) {
      const t = clone(s), i = t.inst[id], v = areas.find((a) => a.v !== i.cfg[key]).v, home = [...i.pos];
      send(t, i, v);
      if (String(i.pos) !== String(home)) assert.equal(inside(i), v, `${o} ${id}`);
      const u = clone(s); u.inst[id].pos = [areas.find((a) => a.v === v).x + 2 | 0, 3]; settle(u, s);
      assert.equal(u.inst[id].cfg[key], v);
    }
  }
});

test('写真配信の比較：店のサーバと中の基本システムは3案とも同じで、替わるのは写真の配り方だけ。B案はDiskでもEBSでも届く', () => {
  const shape = (s) => list(s).filter((i) => i.base).map((i) => [i.part, String(i.pos), String(i.tray), JSON.stringify(i.cfg)]);
  const rest = { A: 'webui,disk', B: 'webui,ec2,linux,nginx,disk,ebs', C: 'webui,cloudfront,s3' }, day = { A: false, B: false, C: true };
  for (const v of ['A', 'B', 'C']) {
    const base = labScene(v), good = v === 'C' ? labSolved() : labScene(v), run = (s) => runLab(v, s);
    assert.deepEqual(shape(base), shape(labScene('A')), v);
    assert.equal(list(base).filter((i) => !i.base).map((i) => i.part).join(), rest[v]);
    const r = run(good);
    assert.ok(r.pass, v);
    assert.equal(r.log.find((e) => e.clock === '故障の日').ok, day[v], v);
    for (const l of base.links.filter((x) => x.base)) {
      const s = clone(good); s.links = s.links.filter((x) => x.id !== l.id);
      assert.equal(run(s).pass, false, `${v} ${l.from} ${l.to}`);
      assert.equal(lost('lab', s, base, run)?.link.id, l.id, v);
      assert.ok(run(putBack(s, base, lost('lab', s, base, run))).pass, v);
    }
    const s = clone(good); s.links = s.links.filter((l) => l.base);   // 写真の線だけを外すと、写真だけが届かない
    assert.equal(run(s).checks[0].ok, false, v);
    assert.ok(!run(s).checks.some((c) => /ふだんの仕事/.test(c.label)), v);
  }
  for (const [v, part] of [['A', 'disk'], ['B', 'disk'], ['B', 'ebs'], ['C', 's3']]) {   // 店から写真を送る線を切ると、写真は見えても、新しい写真が届かない
    const s = v === 'C' ? labSolved() : labScene(v); if (v === 'B') setStore(s, part);
    const app = list(s).find((i) => i.part === 'app'); assert.ok(runLab(v, s).pass, v + part);
    s.links = s.links.filter((l) => l.base || l.from !== app.id);
    assert.deepEqual(runLab(v, s).checks.filter((c) => !c.ok).map((c) => c.label), ['新しい写真が、配る側の置き場に届く'], v + part);
  }
  const b = labScene('B');
  assert.equal(labKey('B', b), 'B'); setStore(b, 'ebs'); assert.equal(labKey('B', b), 'B+ebs');
  const r = runLab('B', b); assert.ok(r.pass); assert.ok(r.log.find((e) => e.clock === '故障の日').ok);
  setStore(b, 'disk'); assert.equal(storeOf(b), 'disk'); assert.ok(runLab('B', b).pass);
});
