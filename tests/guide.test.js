import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { PLAYABLE } from '../docs/js/sim/trials.js';

const docs = new URL('../docs/', import.meta.url), base = 'https://tofu77.github.io/Cloud_building_blocks/';
const read = (p) => readFileSync(new URL(p, docs), 'utf8');
const guides = ['guide/', 'guide/parts/', ...PLAYABLE.map((o) => `guide/${o.toLowerCase()}/`)];
const pages = ['', ...guides, ...guides.map((p) => `en/${p}`)];

test('解説ページは注文と一対一で、題名も説明文も重ならない', () => {
  assert.equal(readdirSync(new URL('guide/', docs)).length, PLAYABLE.length + 3);   // 一覧・用語集・見た目
  const seen = new Set();
  for (const p of pages) {
    const t = read(`${p}index.html`), title = t.match(/<title>(.*?)<\/title>/)[1], about = t.match(/name="description" content="(.*?)"/)[1];
    assert.ok(!seen.has(title) && !seen.has(about), p); seen.add(title).add(about);
    assert.equal(t.match(/<h1>/g).length, 1, p);
    assert.ok(t.includes(`<link rel="canonical" href="${base}${p}">`), p);
    assert.ok(read('sitemap.xml').includes(`<loc>${base}${p}</loc>`), p);
    for (const [, j] of t.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) JSON.parse(j);
  }
});

test('解説ページのリンクと絵は、すべて行き先がある', () => {
  for (const p of pages) for (const [, u] of read(`${p}index.html`).matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (u.startsWith('http') && !u.startsWith(base)) continue;
    const to = new URL(u, base + p), path = to.pathname.replace('/Cloud_building_blocks/', '');
    const file = !path || path.endsWith('/') ? `${path}index.html` : path;
    assert.ok(existsSync(new URL(file, docs)), `${p} → ${u}`);
    if (!to.hash) continue;
    const id = to.hash.slice(1);
    assert.ok(file === 'index.html' ? PLAYABLE.includes(id) : read(file).includes(`id="${id}"`), `${p} → ${u}`);
  }
});

test('英語の解説に日本語が残らず、日本語のページと互いに行き来できる', () => {
  for (const p of guides) {
    const ja = read(`${p}index.html`), en = read(`en/${p}index.html`);
    const rest = en.replace(/<a class="lang".*?<\/a>/, '').replaceAll('福田徹', '').match(/[^<>"]*[\u3000-\u30ff\u3400-\u9fff\uff01-\uff5e][^<>"]*/);   // 著者名と、日本語へ移るリンクだけは残す
    assert.equal(rest?.[0], undefined, `en/${p}`);
    assert.ok(!/\{\d\}/.test(ja + en), p);
    assert.ok(ja.startsWith('<!DOCTYPE html>\n<html lang="ja">') && en.startsWith('<!DOCTYPE html>\n<html lang="en">'), p);
    for (const t of [ja, en]) for (const [l, u] of [['ja', p], ['en', `en/${p}`]]) assert.ok(t.includes(`hreflang="${l}" href="${base}${u}"`), p);
    const count = (t) => ['<h2', '<h3', '<li', '<dt', '<img', '<p'].map((x) => t.replace(/<p class="full"/g, '').split(x).length);   // 正式名称の行は、名前と同じなら出ない
    assert.deepEqual(count(en), count(ja), p);
  }
});
