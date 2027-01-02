import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { translator, pick } from '../docs/js/lang.js';
import { setStore } from '../docs/js/sim/store.js';
import { PLAYABLE, VARIANTS, runOrder, runLab } from '../docs/js/sim/trials.js';
import { startOf, example, BREAK, labScene, labSolved } from '../docs/js/sim/scenes.js';
import { clone, complete, list } from '../docs/js/sim/board.js';

const dict = JSON.parse(readFileSync(new URL('../docs/data/en.json', import.meta.url), 'utf8')), tr = translator(dict);
const JA = /[぀-ヿ㐀-鿿、。「」（）：　]/, holes = (t) => (t.match(/\{\d\}/g) || []).sort().join();

test('英語：教材の文章に、訳し漏れと差し込みの食い違いがない', () => {
  const all = JSON.parse(execFileSync(process.execPath, ['--expose-internals', fileURLToPath(new URL('../tools/strings.mjs', import.meta.url))], { encoding: 'utf8', maxBuffer: 1e8 }));
  const SHOWN = (t) => !t.includes('texture2D') && t !== '日本語に切り替える (Japanese)' && t !== '英語に切り替える (English)' && t !== '{0} が {1}{2}';
  const lack = Object.entries(all).flatMap(([from, ts]) => ts.filter((t) => SHOWN(t) && !(t in dict)).map((t) => `${from}: ${t}`));
  assert.deepEqual(lack, []);
  for (const [ja, en] of Object.entries(dict)) {
    assert.equal(holes(en), holes(ja), ja);
    if (!ja.startsWith('©')) assert.doesNotMatch(en, JA, ja);
  }
});

test('英語：どの注文の試験でも、記録と判定に日本語が残らない', () => {
  const left = new Set(), see = (t) => { if (t && JA.test(tr(t))) left.add(`${t} → ${tr(t)}`); };
  const read = (r) => { for (const e of r.log) { see(e.text); see(e.clock); } for (const c of [...r.checks, ...(r.past || []).flatMap((p) => p.checks)]) { see(c.label); see(c.got); if (c.fail) for (const k of ['symptom', 'where', 'part']) see(c.fail[k]); } };
  let prev = null;
  for (const o of PLAYABLE) {
    const s = startOf(o, prev), e = example(o);
    read(runOrder(o, s)); read(runOrder(o, e));
    (BREAK[o] || []).forEach((b) => { const x = clone(e); b(x); read(runOrder(o, x)); });
    for (const l of e.links) { const x = clone(e); x.links = x.links.filter((q) => q.id !== l.id); read(runOrder(o, x)); }   // 線を一本ずつ外した机
    for (const x of [s, e]) for (const i of list(x)) see(i.tag);
    prev = e;
  }
  for (const v of VARIANTS) read(runLab(v, complete(labScene(v))));
  read(runLab('C', labSolved()));
  { const s = labScene('B'); setStore(s, 'ebs'); read(runLab('B', s)); }
  assert.deepEqual([...left], []);
});

test('英語：差し込みのある文も、中身まで訳す', () => {
  assert.equal(tr('毎秒400件を、2台で受ける。200件が待たされる'), '400 requests a second, handled by 2 machines. 200 are kept waiting');
  assert.equal(tr('Amazon EC2（夏の受付（停止中））'), 'Amazon EC2 (Summer front desk (stopped))');
  assert.equal(tr('07　千枚の見本'), '07  A Thousand Thumbnails');
  assert.equal(tr('建物Aが停電すると、予約の画面が開かない'), "When building A loses power, the booking screen doesn't open");
  assert.equal(tr('Plain English'), 'Plain English');
});

test('はじめの言葉は、前に選んだもの、なければブラウザの言語で決める', () => {
  assert.equal(pick('en', ['ja']), 'en'); assert.equal(pick('ja', ['en-US']), 'ja');
  assert.equal(pick(null, ['ja-JP', 'en']), 'ja'); assert.equal(pick(null, ['en-US', 'ja']), 'ja'); assert.equal(pick(null, ['fr']), 'en'); assert.equal(pick(null, []), 'ja');
});
