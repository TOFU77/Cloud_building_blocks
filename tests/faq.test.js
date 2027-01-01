import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { list, link, canLink } from '../docs/js/sim/board.js';
import { runOrder } from '../docs/js/sim/trials.js';
import { example } from './helpers.js';

const { orders } = JSON.parse(readFileSync(new URL('../docs/data/orders.json', import.meta.url), 'utf8'));
const one = (s, part, tag) => list(s).find((i) => i.part === part && (!tag || i.tag === tag));
const cut = (s, from, part) => { s.links = s.links.filter((l) => l.from !== from.id || s.inst[l.to].part !== part); };
const fails = (o, s) => { const r = runOrder(o, s); assert.equal(r.pass, false); return r.checks.filter((c) => !c.ok).map((c) => c.fail); };

test('補足は、出題者から遊ぶ人への言葉になっている', () => {
  const said = orders.filter((o) => o.faq || o.premise);
  assert.deepEqual(said.map((o) => o.id), ['01', '03', '05', '06', '07', '08', '09', '10', '11', 'M01', 'M02', 'M03', 'M04', 'M05', 'M06', 'M07', 'M08', 'M09', 'M10', 'M11', ...Array.from({ length: 18 }, (_, k) => `EX${String(k + 1).padStart(2, '0')}`)]);
  for (const o of said) for (const t of [...(o.premise || []), ...(o.faq || []).flatMap((x) => x.text)]) {
    assert.match(t, /[。]$/, t);
    assert.doesNotMatch(t, /私|ください|プレイヤー|初学者/, t);   // 依頼主の言葉や、外から遊ぶ人を呼ぶ言葉を混ぜない
  }
});

test('Diskをそのまま写す控えには、台帳から受け取るよう伝える', () => {
  const s = example('05'), b = one(s, 'backup');
  cut(s, b, 'postgres');
  assert.match(fails('05', s)[0].part, /Backup から PostgreSQL へ/);
});
test('App Logicに閲覧を記録させた人には、写真だけの要求が届かないと伝える', () => {
  const s = example('08'), web = one(s, 'nginx');
  cut(s, web, 'logs');
  link(s, 'data', one(s, 'app').id, one(s, 'logs').id);
  assert.ok(fails('08', s).some((f) => /App Logic まで届きません/.test(f.part)));
});
test('記録をDiskへ送った人には、受け取る部品が要ると伝える', () => {
  const s = example('09'), f = one(s, 'fluent'), far = s.links.filter((l) => l.from === f.id).at(-1);
  far.to = one(s, 'disk', '別媒体').id;
  assert.ok(fails('09', s).some((x) => /監視機の Linux に載せた Log Store/.test(x.part)));
});
test('公開先をNGINXにした人には、丸ごと入れ替えられないと伝える', () => {
  const s = example('11'), ci = one(s, 'actions');
  s.links.find((l) => l.from === ci.id).to = one(s, 'nginx').id;
  assert.ok(fails('11', s).some((x) => /予備機の Docker/.test(x.part)));
});
test('自分から動く部品は、動かす線を断り、わけを伝える', () => {
  const s = example('09');
  for (const p of ['backup', 'fluent']) assert.match(canLink(s, 'request', one(s, 'app').id, one(s, p).id).why, /線は要りません/);
});
