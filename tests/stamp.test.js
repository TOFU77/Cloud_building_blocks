import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const docs = new URL('../docs/', import.meta.url);
test('index.html の読み込み先の印が、いまのファイルと合っている（ずれたら tools/stamp.py を実行）', () => {
  const html = readFileSync(new URL('index.html', docs), 'utf8');
  const files = readdirSync(new URL('js/', docs), { recursive: true }).map((f) => `js/${f.replaceAll('\\', '/')}`).filter((f) => f.endsWith('.js'));
  for (const f of [...files, 'css/style.css']) {
    const mark = createHash('sha256').update(readFileSync(new URL(f, docs), 'utf8').replaceAll('\r\n', '\n')).digest('hex').slice(0, 8);
    assert.ok(html.includes(`${f}?v=${mark}`), f);
  }
});
