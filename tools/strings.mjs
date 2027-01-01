// 教材本体に出てくる日本語を、全部集める。英語版（docs/data/en.json）の訳し漏れを調べるのに使う
//   node --expose-internals tools/strings.mjs   … { 出どころ: [文字列] } を書き出す。差し込みは {0} {1} …
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
const acorn = createRequire(import.meta.url)('internal/deps/acorn/acorn/dist/acorn');
const docs = new URL('../docs/', import.meta.url), JA = /[぀-ヿ㐀-鿿]/;
const text = (p) => readFileSync(new URL(p, docs), 'utf8');

function fromCode(src) {
  const out = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.type === 'Literal' && typeof n.value === 'string') out.push(n.value);
    if (n.type === 'TemplateLiteral') out.push(n.quasis.map((q, i) => (i ? `{${i - 1}}` : '') + q.value.cooked).join(''));
    for (const k in n) if (k !== 'type' && n[k] && typeof n[k] === 'object') walk(n[k]);
  };
  walk(acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module' }));
  return out;
}
const fromData = (o) => (typeof o === 'string' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(fromData) : []);
function fromPage(html) {
  const body = html.slice(html.indexOf('<body>')).replace(/<script[\s\S]*?<\/script>/g, '');
  return [...[...body.matchAll(/(?:title|aria-label|alt)="([^"]*)"/g)].map((m) => m[1]), ...body.replace(/<[^>]+>/g, '\n').split('\n').map((t) => t.trim())];
}
const seen = new Set(), all = {};
const keep = (from, list) => { const q = [...new Set(list)].filter((t) => JA.test(t) && !seen.has(t)); q.forEach((t) => seen.add(t)); if (q.length) all[from] = q; };
for (const n of ['orders', 'answers', 'parts', 'notice', 'benchmarks']) keep(`data/${n}`, fromData(JSON.parse(text(`data/${n}.json`))));
for (const d of ['js/', 'js/sim/']) for (const f of readdirSync(new URL(d, docs)).filter((x) => x.endsWith('.js')).sort()) keep(d + f, fromCode(text(d + f)));
keep('index.html', fromPage(text('index.html')));
console.log(JSON.stringify(all, null, 1));
