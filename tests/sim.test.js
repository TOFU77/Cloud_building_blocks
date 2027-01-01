import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as B from '../docs/js/sim/board.js';
import { runOrder, runLab, costs, PLAYABLE } from '../docs/js/sim/trials.js';
import { example, startOf, BREAK, labScene, labSolved, shelfFor } from '../docs/js/sim/scenes.js';
import { SPEC } from '../docs/js/sim/parts.js';
import { ROLE } from '../docs/js/roles.js';
import { bill } from '../docs/js/sim/move.js';

const json = (f) => JSON.parse(readFileSync(new URL(`../docs/data/${f}.json`, import.meta.url), 'utf8'));
const answers = json('answers').answers, { orders, lab } = json('orders'), parts = json('parts');
const why = (r) => JSON.stringify([r, ...(r.past || [])].flatMap((x) => x.checks.filter((c) => !c.ok)));

for (const o of PLAYABLE) {
  for (const alt of [false, true]) {
    const name = alt ? '別解' : '構成例';
    test(`${o} ${name}は合格する`, () => {
      const r = runOrder(o, example(o, alt));
      assert.ok(r.pass, why(r));
    });
    answers.find((a) => a.id === o).failures.forEach((f, i) => {
      test(`${o} ${name}に「${f.wrong}」→ 不合格、修理で合格`, () => {
        const good = example(o, alt), bad = B.clone(good);
        BREAK[o][i](bad);
        const r = runOrder(o, bad);
        assert.equal(r.checks.every((c) => c.ok), false);
        for (const c of r.checks) if (!c.ok) assert.ok(c.fail?.symptom && c.fail.where && c.fail.part, c.label);
        assert.ok(runOrder(o, good).pass);
      });
    });
  }
  test(`${o} 開始時の盤面は不合格で、手がかりが出る`, () => {
    const prev = PLAYABLE[PLAYABLE.indexOf(o) - 1];
    const r = runOrder(o, startOf(o, prev && example(prev)));
    assert.equal(r.pass, false);
    for (const c of r.checks) if (!c.ok) assert.ok(c.fail?.symptom && c.fail.where && c.fail.part, c.label);
    for (const p of r.past) assert.ok(p.pass, why(p));
  });
}

test('故障の症状が検収手引きと一致する', () => {
  const run = (o, i) => { const s = example(o); BREAK[o][i](s); return runOrder(o, s); };
  const got = (r) => r.checks.map((c) => c.got);
  assert.deepEqual(got(run('01', 0)), ['404', '写真が先']);
  assert.equal(got(run('01', 1))[1], 'メモも200');
  assert.equal(got(run('02', 0))[0], '別の店が開いた');
  assert.equal(run('03', 1).checks[2].ok, false);
  assert.equal(run('03', 1).checks[0].ok, true);
  assert.equal(got(run('04', 0))[1], '502');
  assert.equal(got(run('04', 1))[1], '405');
  assert.equal(got(run('05', 0))[0], '一覧0件');
  assert.deepEqual(got(run('05', 1)), ['一覧2件', '復元できない']);
});

test('05 保存喪失の履歴に、受付済・メモリ解放・再起動・一覧0件が残る', () => {
  const text = runOrder('05', startOf('05', example('04'))).log.map((l) => l.text).join('\n');
  for (const w of ['受付済', 'メモリ解放', '再起動', '一覧0件']) assert.match(text, new RegExp(w));
});

test('ディスクにつないでいないデータベースは電源断で空になる', () => {
  const s = example('05'), db = B.list(s).find((i) => i.part === 'postgres');
  s.links = s.links.filter((l) => l.from !== db.id);
  assert.equal(runOrder('05', s).checks[0].got, '一覧0件');
});

test('写真配信 C は署名と許可の両方で合格し、公開すると直接取得で不合格', () => {
  assert.equal(runLab('C', labScene('C')).pass, false);
  assert.ok(runLab('C', labSolved()).pass);
  assert.equal(runLab('C', labSolved()).checks[1].got, 'MISS、HIT、MISS');
  for (const [part, key, v] of [['cloudfront', 'oac', 'off'], ['s3', 'policy', 'none'], ['s3', 'policy', 'any'], ['s3', 'public', 'on']]) {
    const s = labSolved();
    B.list(s).find((i) => i.part === part).cfg[key] = v;
    assert.equal(runLab('C', s).pass, false, `${part}.${key}=${v}`);
  }
  assert.ok(runLab('A', labScene('A')).pass);
  assert.ok(runLab('B', labScene('B')).pass);
});

test('費用と滞留がREADMEの表と一致し、保守単価0でも計算できる', () => {
  const t = costs(lab).map((r) => [r.normal.points, r.busy.points, r.busy.backlog]);
  assert.deepEqual(t, [[18.1, 28, 1300], [29.2, 49, 700], [24, 222, 0]]);
  assert.deepEqual(costs(lab, 0).map((r) => r.normal.points), [8.1, 24.2, 22]);
});

test('配線は種類と向きだけで弾く', () => {
  const s = startOf('01'), id = (p) => B.list(s).find((i) => i.part === p).id;
  assert.equal(B.link(s, 'request', id('webui'), id('disk')).ok, false);
  assert.equal(B.link(s, 'data', id('disk'), id('server')).ok, false);
  assert.ok(B.link(s, 'request', id('webui'), id('server')).ok);
  assert.equal(B.link(s, 'request', id('webui'), id('server')).ok, false);
});

test('移動しても配線と所属が残り、置けない場所では何も変わらない', () => {
  const s = example('05'), srv = B.list(s).find((i) => i.part === 'server');
  const links = JSON.stringify(s.links), hosts = B.list(s).map((i) => i.host).join();
  assert.ok(B.place(s, 'server', { col: 20, row: 10 }, srv.id).ok);
  assert.equal(JSON.stringify(s.links), links);
  assert.equal(B.list(s).map((i) => i.host).join(), hosts);
  const before = JSON.stringify(s);
  assert.equal(B.place(s, 'server', { col: 99, row: 0 }, srv.id).ok, false);
  assert.equal(B.place(s, 'server', { on: B.list(s).find((i) => i.part === 'nginx').id }, srv.id).ok, false);
  assert.equal(JSON.stringify(s), before);
});

test('載せる順序と重複', () => {
  const s = startOf('01'), srv = B.list(s).find((i) => i.part === 'server').id;
  assert.equal(B.place(s, 'nginx', { on: srv }).ok, false);
  const l = B.place(s, 'linux', { on: srv });
  assert.equal(B.place(s, 'nginx', { on: srv }).host, l.id);
  assert.equal(B.place(s, 'nginx', { on: srv }).ok, false);
  assert.equal(B.remove(s, srv), false);
});

test('棚と盤面の部品はすべて定義と絵を持つ', () => {
  const ids = new Set(parts.map((p) => p.id));
  for (const p of [...shelfFor('05'), ...Object.keys(SPEC)]) assert.ok(ids.has(p) && SPEC[p], p);
  assert.equal(orders.filter((o) => o.chapter === '基礎編').length, 12);
  assert.ok(orders.every((o) => answers.some((a) => a.id === o.id)));
});

test('06〜11の故障の症状が検収手引きと一致する', () => {
  const run = (o, i) => { const s = example(o); BREAK[o][i](s); return runOrder(o, s).checks.map((c) => c.got); };
  assert.deepEqual(run('06', 0), ['1回', '一覧1件']);
  assert.equal(run('06', 1)[0], '101回');
  assert.equal(run('07', 0)[1], '999枚');
  assert.equal(run('07', 1)[1], '1001枚');
  assert.equal(run('08', 0)[0], '15:00');
  assert.equal(run('08', 1)[1], '4件');
  assert.equal(run('09', 0)[0], '知らせなし');
  assert.equal(run('09', 1)[0], '知らせなし');
  assert.equal(run('10', 1)[1], '0件');
  assert.equal(run('11', 0)[0], '2回公開');
  assert.equal(run('11', 1)[1], '指紋が違う');
});

test('前の版で保存した盤面でも、増えた設定項目が補われる', () => {
  const s = example('05');
  for (const i of B.list(s)) for (const k of ['cache', 'cacheKey', 'purge', 'jobs', 'daily']) delete i.cfg[k];
  const n = startOf('06', s);
  assert.equal(B.list(n).find((i) => i.part === 'app').cfg.cache, 'none');
  assert.ok(runOrder('06', n).past.every((p) => p.pass));
});

test('移行編の故障の症状と月額が、検収手引きと移行台帳に一致する', () => {
  const got = (o, i) => { const s = example(o); BREAK[o][i](s); return runOrder(o, s).checks.map((c) => c.got).join(); };
  const want = { M02: ['600秒', '3件'], M03: ['見えない', '読めてしまう'], M04: ['403', '古い一覧'], M05: ['足りない', '再開できない'], M06: ['食い違う', '100回'],
    M07: ['990枚', '999枚'], M08: ['600秒', '1001枚'], M09: ['15:00', '速報2件'], M10: ['知らせなし', '読めない'], M11: ['45件', '指紋が違う'], M12: ['更新が止まる', '1台分が残る'] };
  for (const [o, w] of Object.entries(want)) w.forEach((x, i) => assert.ok(got(o, i).includes(x), `${o} ${i}: ${got(o, i)}`));
  const b = json('benchmarks');
  for (const g of b.stages) {
    assert.deepEqual(bill(g, b.loads, example(g.id)).now, g.after_cost, g.id);
    assert.deepEqual(bill(g, b.loads, startOf(g.id, g.id === 'M01' ? null : example(PLAYABLE[PLAYABLE.indexOf(g.id) - 1]))).now, g.before_cost, g.id);
  }
});

test('応用編の故障の症状が検収手引きと一致する', () => {
  const got = (o, i) => { const s = example(o); BREAK[o][i](s); return runOrder(o, s).checks.map((c) => c.got).join(); };
  const want = { EX01: ['開けてしまう', '2回'], EX03: ['1件公開', '昨日の版'], EX06: ['増え続ける', '3点'], EX05: ['1件教えた', '102点'], EX08: ['日がずれる', '二重'], EX07: ['999枚', '1001枚'],
    EX10: ['3件', '未確認'], EX11: ['0', '2件'], EX09: ['15分で停止', '1つ残る'], EX02: ['新作だけ403', '読めてしまう'], EX17: ['102点', '失敗'], EX04: ['2行', '7・3・0'], EX13: ['0回', '台帳ごと止まる'], EX12: ['64点', '受けられない'], EX14: ['止まる', '探せない'], EX15: ['書き換わる', '使える'], EX16: ['隣の写真が見える', '見えてしまう'], EX18: ['48点', '超えてから'] };
  for (const [o, w] of Object.entries(want)) w.forEach((x, i) => assert.ok(got(o, i).includes(x), `${o} ${i}: ${got(o, i)}`));
});

test('棚の部品は、どの注文でも絵と説明を持つ。注文は42件', () => {
  const ids = new Set(parts.map((p) => p.id));
  for (const o of PLAYABLE) for (const p of shelfFor(o)) assert.ok(ids.has(p) && SPEC[p] && ROLE[p], `${o} ${p}`);
  assert.deepEqual(PLAYABLE, orders.map((o) => o.id));
});
