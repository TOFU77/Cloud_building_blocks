// 日本語と英語の切り替え。教材の中身は日本語のまま動かし、画面に出す直前に英語へ置き換える。
// 訳は data/en.json（日本語の文 → 英語の文）。{0} {1} は差し込む所。日本語の画面では、訳を読み込まない
const KEY = 'cloud-building-blocks:lang', JA = /[぀-ヿ㐀-鿿]/;
const store = { get: () => { try { return localStorage.getItem(KEY); } catch { return null; } }, set: (v) => { try { localStorage.setItem(KEY, v); } catch { /* 保存できない端末では、その場だけ切り替える */ } } };

// 前に選んだ言葉。なければ、ブラウザの言語が日本語かどうかで決める
export const pick = (saved, langs) => (saved === 'en' || saved === 'ja' ? saved : langs.some((l) => /^ja\b/i.test(l)) || !langs.length ? 'ja' : 'en');

// 訳の一覧から、置き換えの関数を作る
export function translator(dict) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), memo = new Map();
  const forms = Object.entries(dict).filter(([ja]) => /\{\d\}/.test(ja)).map(([ja, en]) => {
    const order = [], bits = ja.split(/\{(\d)\}/);
    const re = bits.map((b, i) => (i % 2 ? (order.push(+b), '([\\s\\S]*?)') : esc(b))).join('');
    return { re: new RegExp(`^${re}$`), order, en, size: bits.filter((b, i) => !(i % 2)).join('').length, head: bits[0], tail: bits.at(-1) };
  }).sort((a, b) => b.size - a.size);
  // 差し込みのない文のつなぎ目。括弧や読点で区切り、両側を別々に訳す
  const MARK = { '（': ' (', '）': ')', '：': ': ', '、': ', ', '。': '. ', '＝': ' = ', '「': '"', '」': '"', '　': '  ', '・': ' · ', '／': ' / ' };
  // 大きな切れ目（空白、文の終わり、見出しと中身）から順に試し、日本語が残らなくなった所で決める
  const CUTS = [/(　)/, /(?<=。)/, /(：)/, /([（）：、。＝「」　・／]|\s→\s|^[○×✓△] )/];
  const pieces = (t) => {
    let out = t;
    for (const cut of CUTS) {
      const ps = t.split(cut).filter(Boolean);
      if (ps.length < 2) continue;
      out = ps.map((p) => MARK[p] ?? tr(p)).join(cut === CUTS[1] ? ' ' : '').replace(/ {3,}/g, '  ');
      if (!JA.test(out)) break;
    }
    return out;
  };
  function work(t) {
    if (Object.hasOwn(dict, t)) return dict[t];
    const core = t.trim();
    if (core !== t && Object.hasOwn(dict, core)) return t.replace(core, () => dict[core]);
    const held = /^([^（]+)（([\s\S]+)）$/.exec(t);   // 名前（札）
    if (held) { const out = `${tr(held[1])} (${tr(held[2])})`; if (!JA.test(out)) return out; }
    let best = null;
    for (const f of forms) {
      if (!t.startsWith(f.head) || !t.endsWith(f.tail)) continue;
      const m = f.re.exec(t);
      if (!m || m.slice(1).some((x) => !Object.hasOwn(dict, x) && (x.trim().includes('　') || /。./.test(x.replace(/^。/, ''))))) continue;   // 二つの文にまたがる当たり方は、語順が崩れるので使わない
      const got = {}, raw = {}; f.order.forEach((n, i) => { raw[n] = m[i + 1]; got[n] = tr(raw[n]); });
      // 文の途中に入る語は、頭を小文字にする（製品名や人の名前は、そのまま）
      const out = f.en.replace(/\{(\d)\}/g, (_, n, at) => (/[a-z] $/.test(f.en.slice(0, at)) && /^[A-Z][a-z]* ?/.test(got[n]) && !/^(Ms|Mt)\./.test(got[n]) && !raw[n].includes(got[n].split(/[ ']/)[0]) ? got[n][0].toLowerCase() + got[n].slice(1) : got[n]));
      const top = /^\{(\d)\}/.exec(f.en), done = top && JA.test(raw[top[1]]) ? out[0].toUpperCase() + out.slice(1) : out;
      if (!JA.test(done)) return done;
      best ??= done;
    }
    const cut = pieces(t);
    return !JA.test(cut) || best === null ? cut : best;
  }
  function tr(t) {
    if (typeof t !== 'string' || !/[぀-ヿ㐀-鿿（）：、。「」　]/.test(t)) return t;
    if (!memo.has(t)) { memo.set(t, t); memo.set(t, work(t)); }   // 自分自身を呼び続けないよう、先に元の文を入れておく
    return memo.get(t);
  }
  return tr;
}

export let lang = 'ja';
let now = (t) => t;
export const tr = (t) => now(t);
export const toggle = () => { store.set(lang === 'en' ? 'ja' : 'en'); location.reload(); };

// 画面を組み立てる前に呼ぶ
export async function start() {
  // 英語の解説ページから来た人（?lang=en）には、その言葉で開く。住所の欄からは消しておく
  const ask = new URLSearchParams(location.search).get('lang');
  if (ask === 'en' || ask === 'ja') { store.set(ask); history.replaceState(null, '', location.pathname + location.hash); }
  lang = pick(ask ?? store.get(), navigator.languages?.length ? navigator.languages : [navigator.language].filter(Boolean));
  if (lang !== 'en') return;
  try {
    const r = await fetch('data/en.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(`en.json ${r.status}`);
    now = translator(await r.json());
  } catch (e) { console.error(e); lang = 'ja'; return; }   // 訳を読めなければ、日本語で始める
  document.documentElement.lang = 'en';
  document.body.classList.add('en');
  for (const a of document.querySelectorAll('a[href^="guide/"]')) a.setAttribute('href', `en/${a.getAttribute('href')}`);   // 解説は、英語のページへつなぐ
  document.title = 'Cloud building blocks | Build and learn how AWS and servers work (unofficial)';
  // 作ったあとから足される文字も、描かれる前に置き換える
  const NAMES = ['title', 'aria-label', 'alt'];
  const word = (n) => { const t = tr(n.data); if (t !== n.data) n.data = t; };
  const names = (e) => { for (const k of NAMES) { const v = e.getAttribute?.(k); if (v) { const t = tr(v); if (t !== v) e.setAttribute(k, t); } } };
  const sweep = (n) => {
    if (n.nodeType === 3) { if (n.parentNode?.nodeName !== 'SCRIPT') word(n); return; }
    if (n.nodeType !== 1 || n.nodeName === 'SCRIPT') return;
    names(n); n.childNodes.forEach(sweep);
  };
  sweep(document.body);
  new MutationObserver((ms) => { for (const m of ms) { if (m.type === 'attributes') names(m.target); else if (m.type === 'characterData') word(m.target); else m.addedNodes.forEach(sweep); } })
    .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: NAMES });
}
