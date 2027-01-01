// 机の絵と構成の説明を一枚の画像にする。画像は端末の中で作り、どこにも送らない
import { REQUEST } from './describe.js';
import { lang, tr } from './lang.js';

const W = 1600, PAD = 48, FONT = "'Yu Gothic', YuGothic, 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', sans-serif";

function lines(g, text, width) {
  const out = [];
  let line = '';
  for (const ch of lang === 'en' ? text.split(/(?<= )/) : text) {   // 英語は単語の切れ目で折り返す
    if (g.measureText(line + ch).width > width) { out.push(line); line = ''; }
    line += ch;
  }
  return [...out, line];
}

export async function poster({ board, title, message, from, parts, wires, checks }) {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  const rows = [];
  const add = (text, { size = 22, color = '#fff', x = 0, gap = 10, before = 0 } = {}) => {
    g.font = `500 ${size}px ${FONT}`;
    lines(g, tr(text), W - PAD * 2 - x).forEach((t, i) => rows.push({ t, size, color, x: PAD + x + (i ? size : 0), h: size + gap, before: i ? 0 : before }));
  };
  const head = (t) => add(t, { size: 24, color: '#63ffba', before: 22 });
  head('この机の注文'); add(title); add(`${from}から、この机で仕組みを組む人への手紙：「${message}」`);
  head('部品（字下げは、上の部品の中で動いているもの）');
  parts.forEach((p) => add(`${p.depth ? '└ ' : '■ '}${p.text}`, { x: p.depth * 36 }));
  head('線（矢印は、頼む側から頼まれる側へ）');
  (wires.length ? wires : ['まだ線はない']).forEach((w) => add(w));
  if (checks.length) { head('直前の試験の結果'); checks.forEach((t) => add(t)); }
  add('Cloud building blocks（写真館の注文で学ぶ、非公式の教材）の画面です。店・住所・名前は架空です。', { size: 18, color: '#cdbcff', before: 26 });

  const bh = Math.round((board.height * W) / board.width), top = 104;
  c.width = W;
  c.height = top + bh + rows.reduce((n, r) => n + r.h + r.before, 0) + PAD;
  g.fillStyle = '#000871'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff982'; g.fillRect(0, 0, W, top);
  g.fillStyle = '#000871'; g.textBaseline = 'middle';
  g.font = `700 44px ${FONT}`;
  g.fillText(lang === 'en' ? `"${tr(REQUEST)}"` : `「${REQUEST}」`, PAD - 20, top / 2 + 2);
  g.drawImage(board, 0, top, W, bh);
  g.textBaseline = 'top';
  let y = top + bh;
  for (const r of rows) {
    y += r.before;
    g.font = `500 ${r.size}px ${FONT}`; g.fillStyle = r.color;
    g.fillText(r.t, r.x, y);
    y += r.h;
  }
  // toBlob はブラウザの手が空くまで数秒待たされることがあるので、その場で書き出す
  return (await fetch(c.toDataURL('image/png'))).blob();
}
