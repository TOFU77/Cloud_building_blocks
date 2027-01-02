import { BoardView } from './view.js';
import { load, save, fresh } from './store.js';
import { start as startLang, toggle as toggleLang, lang, tr } from './lang.js';
import { describe, REQUEST } from './describe.js';
import { poster } from './share.js';
import { spec, cfgAt, KINDS, mountHint, levelOf, sizeOf } from './sim/parts.js';
import * as B from './sim/board.js';
import { ROLE } from './roles.js';
import { NAMES, SHELVES } from './names.js';
import { runOrder, runLab, costs, PLAYABLE, VARIANTS, LAB_ROWS, labKey, labProfiles, survives } from './sim/trials.js';
import { storeOf, setStore } from './sim/store.js';
import { bill } from './sim/move.js';
import { LOOKS, lineOf, wireOf } from './sim/wires.js';
import { pathOf } from './sim/path.js';
import { rivals, plan, swap } from './sim/swap.js';
import { lost, putBack } from './sim/restore.js';
import { baseBoxes, hasBase } from './sim/base.js';
import { settle } from './sim/zones.js';
import { presetsFor, placePreset } from './sim/presets.js';
import { SHELF, chapter, shelfFor, startOf, example, model, BREAK, labScene } from './sim/scenes.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  if (lang === 'en') { props = { ...props }; for (const k of ['textContent', 'title', 'alt', 'aria-label']) if (props[k]) props[k] = tr(props[k]); }
  const n = Object.assign(document.createElement(tag), props);
  for (const [k, v] of Object.entries(props)) if (k.includes('-') || k === 'role') n.setAttribute(k, v);
  n.append(...kids.flat().filter((k) => k != null && k !== false).map(tr));
  return n;
};
const btn = (text, onclick, className = 'mini', more = {}) => el('button', { type: 'button', textContent: text, onclick, className, ...more });
// 押すボタンの絵。文字と同じ色で描く
const ICON = {
  undo: 'M6 3L2 7l4 4M2 7h8a4 4 0 0 1 0 7H7',
  plug: 'M3 8h5M8 4v8h3a4 4 0 0 0 0-8zM15 8h-1', cut: 'M4 4l8 8M12 4l-8 8', move: 'M8 1v14M1 8h14M8 1L6 3M8 1l2 2M8 15l-2-2M8 15l2-2M1 8l2-2M1 8l2 2M15 8l-2-2M15 8l-2 2',
  dots: 'M3 8h.1M8 8h.1M13 8h.1', left: 'M10 3L5 8l5 5', right: 'M6 3l5 5-5 5', up: 'M3 10l5-5 5 5', down: 'M3 6l5 5 5-5', ok: 'M3 9l3 3 7-8', out: 'M9 3h4v4M13 3L7 9M6 4H3v9h9v-3',
  swap: 'M2 5h11l-3-3M14 11H3l3 3', eye: 'M2 12c0-5 12 1 12-8M2 12l2-2M2 12l2 2', shelf: 'M2 13h12M8 2v7M8 9L5 6M8 9l3-3', bulb: 'M6 13h4M5 9a4 4 0 1 1 6 0c-1 1-1 1-1 2H6c0-1 0-1-1-2z', list: 'M3 4h10M3 8h10M3 12h7', play: 'M4 3l9 5-9 5z', back: 'M3 7h7a3 3 0 0 1 0 6H6M3 7l3-3M3 7l3 3',
};
const push = (text, icon, onclick, more = {}) => {
  const b = btn('', onclick, 'push', more);
  b.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="${ICON[icon]}"/></svg>`;
  b.append(tr(text));
  return b;
};
const json = async (f) => {
  const r = await fetch(`data/${f}.json`, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${f}.json ${r.status}`);
  return r.json();
};

// 棚の分類は、任せる仕事の言葉で見せる
const LENS = { request: '通信', host: '実行場所', grant: '権限' };
const METRIC = {
  M01: ['写真の滞留', '件'], M02: ['古い住所が残る時間', '秒'], M03: ['店の写真ディスク', 'GB'], M04: ['海外で開き直す時間', 'ミリ秒'],
  M05: ['控えから戻す時間', '分'], M06: ['混雑時の一覧', 'ミリ秒'], M07: ['箱が止まる間、受け取れない時間', '秒'], M08: ['千枚の見本', '秒'],
  M09: ['朝の報告の遅れ', '分'], M10: ['知らせが届くまで', '秒'], M11: ['更新中に止まる時間', '秒'], M12: ['停電時の更新待ち', '分'],
};
const LAB_NAME = { A: '店内の機械', B: '機械を借りる（EC2）', C: '配信を任せる' };
const STORE_NAME = { disk: '店のDisk（ローカル）', ebs: 'EBS（クラウド）' };

let PARTS, ORDERS, LAB, ANSWERS, NOTICE, BENCH;
const D = load();
let S;                    // いまの盤面
let undo = [];
let exp = null;           // わざと壊す実験。{ backup, wrong }
let result = null, stale = false, hint = 0, playing = null, logAt = -1;
const ui = { selected: null, lens: 'request', linkKind: null, linkFrom: null, candidates: null, pulse: null, top: false, fold: false, open: new Set(), path: false, pick: null, touch: matchMedia('(pointer: coarse)').matches, card: false, pad: null };
let view, before = null, route = null;   // before: TOPや経路を押す前の視点

const orderOf = (id) => ORDERS.find((o) => o.id === id);
const nameOf = (i) => (lang === 'en' ? tr(PARTS.get(i.part).label) + (i.tag ? ` (${tr(i.tag)})` : '') : PARTS.get(i.part).label + (i.tag ? `（${i.tag}）` : ''));
// 同じ名前の部品が盤にいくつもあるときは、載っている機械の名前を添える
const fullName = (i) => {
  const root = i.host && B.rootOf(S, i.id);
  return root && B.list(S).filter((q) => q.part === i.part && q.tag === i.tag).length > 1 ? `${nameOf(root)}の${nameOf(i)}` : nameOf(i);
};
const wide = () => innerWidth > 760;
// 横に余裕がある画面では、履歴を右の枠に常設する。狭い画面では、必要なときだけ下に重ねる
const FRAME = matchMedia('(min-width: 1000px)');

// ---- 保存と読み出し ----
function openBoard() {
  if (D.lab.on) return B.complete(D.lab.boards[D.lab.variant] ||= labScene(D.lab.variant));
  if (!D.boards[D.order]) {
    D.starts[D.order] ||= startOf(D.order, D.delivered[prevOf(D.order)]);
    D.boards[D.order] = B.clone(D.starts[D.order]);
  }
  return B.complete(D.boards[D.order]);
}
const prevOf = (o) => PLAYABLE[PLAYABLE.indexOf(o) - 1];
function keep() {
  if (!exp) { if (D.lab.on) D.lab.boards[D.lab.variant] = S; else D.boards[D.order] = S; }
  save(D);
}
// 盤面を変える操作はすべてここを通す
function change(fn) {
  const before = B.clone(S), r = fn(S);
  if (r === false || r?.ok === false) { S = before; return r; }
  if (!settle(S, before)) { S = before; render(); say('移す先に、空きがありません', true); setTimeout(hush, 1800); return { ok: false, why: '移す先に、空きがありません' }; }
  undo.push(before);
  if (undo.length > 60) undo.shift();
  stopPlay(); closeResult(); stale = true;
  keep(); render(); drawHistory();
  return r;
}
function goBack() {
  if (!undo.length) return;
  stopPlay(); cancelModes(); closeResult(); stale = true;
  S = undo.pop();
  if (ui.selected && !S.inst[ui.selected]) deselect();
  keep(); render(); drawHistory();
}
// 机の部品がすべて入る所から始める。応用編は下まで使うので、下の帯の分をあける
const seeAll = () => view.reveal([...view.L.pos.keys()], S.base ? { l: 0, r: 0, t: S.zones ? 64 : 14, b: 48 } : undefined);
// 机のURL。#EX13 のようにお題の番号を、比較の机なら #lab-A を付ける。番号を付けて開けば、その机に着く
const deskName = () => (D.lab.on ? `lab-${D.lab.variant}` : D.order);
function askedDesk() {
  let h = '';
  try { h = decodeURIComponent(location.hash.slice(1)).toUpperCase(); } catch { /* 読めない識別子は、無いものとして扱う */ }
  const v = h.startsWith('LAB-') && VARIANTS.find((x) => h === `LAB-${x}`);
  return v ? { lab: v } : PLAYABLE.includes(h) ? { order: h } : null;
}
function toDesk({ lab, order: o }) {
  D.lab.on = !!lab;
  if (lab) D.lab.variant = lab; else { D.order = o; ready(o); }
}
let signed = false;
function signUrl() {
  const url = `#${deskName()}`;
  if (location.hash !== url) history[signed ? 'pushState' : 'replaceState'](null, '', url);   // 開いた直後は、履歴を増やさない
  signed = true;
}
function enter() {
  stopPlay(); cancelModes(); closeResult();
  exp = null; undo = []; logAt = -1; result = null;
  S = openBoard();
  signUrl();
  ui.selected = null;
  view.forget(); ui.spots = null;
  ui.open.clear(); ui.pick = null; before = null;
  if (!late()) ui.path = false;
  save(D); render(); drawHistory();
  recent = [];
  seeAll();
  event(D.lab.on ? `比較 ${D.lab.variant}　${LAB_NAME[D.lab.variant]}` : ui.touch ? 'RUNで試験。部品を押すと、できることが横に出ます' : 'RUNを押すと、今の机のまま試験します');
}

// ---- 描画 ----
// 部品が増えてくる注文05から、まとめて見る道具を出す
const late = () => !D.lab.on && D.order >= '05';
// 今回の経路。試験の前や、机を変えたあとは、いまの机で通る道だけを示し、足りない物は言わない
function currentPath() {
  if (!ui.path || !late()) return null;
  if (result && !stale) return pathOf(S, playing ? result.log.slice(0, logAt + 1) : result.log, playing ? logAt : ui.pick);
  const p = pathOf(S, runOrder(D.order, B.clone(S)).log.map((e) => ({ ...e, ok: true })));
  return { ...p, stop: null, end: null, note: '' };
}
function render() {
  ui.fold = ui.top && late() && !D.noFold;
  if (!ui.fold) ui.spots = null; else ui.spots ||= D.places[D.order] || view.tidy(S);   // 動かしたことがなければ、詰めて並べる
  route = currentPath();
  view.update(S, { ...ui, path: route, places: ui.spots || {}, focusLinks: focusLinks() });
  $('path').hidden = !late();
  $('path').setAttribute('aria-pressed', ui.path);
  $('foldSw').hidden = !(ui.top && late());
  $('foldSw').setAttribute('aria-checked', !D.noFold);
  const n = D.lab.on ? `比較 ${D.lab.variant}` : `${D.order} / ${ORDERS.filter((o) => o.chapter === orderOf(D.order).chapter).length}`;
  $('order').replaceChildren(n, el('small', { textContent: D.lab.on ? '写真配信' : orderOf(D.order).title }));
  $('order').setAttribute('aria-label', `${n}　注文の全文と検収条件を開く`);
  $('undo').disabled = !undo.length;
  $('lens').textContent = `表示：${LENS[ui.lens]}`;
  drawInspector();
  drawShelf();
  drawModel();
  drawMini();
}
function focusLinks() {
  if (!ui.selected || playing) return null;
  const mine = S.links.filter((l) => l.from === ui.selected || l.to === ui.selected);
  return mine.length && S.inst[ui.selected]?.host ? new Set(mine.map((l) => l.id)) : null;
}
const DBS = ['postgres', 'mysql'];
const PORT_AT = { request: [0.55, 0], data: [0.2, 0.6] };
// 1マスの部品の縁に合わせた位置を、大きな部品の縁へずらす
const atEdge = (part, at) => at.map((v) => v + (Math.sign(v) * (sizeOf(part) - 1)) / 2);
function portsOf(i) {
  if (D.lab.on) return ['s3', 'ec2'].includes(i.part) ? [] : spec(i.part).out || [];
  if (i.part === 's3' && D.order !== 'EX06') return [];   // 保管庫が自分から知らせるのは、この注文だけ
  if (D.order[0] === 'E') return (spec(i.part).out || []).filter((k) => k === 'request');
  // 配信ソフトが別のソフトへ転送するのは、注文04から
  if (['nginx', 'apache'].includes(i.part) && D.order < '04') return ['data'];
  // 受付ロジックが外へ線を出すのは、データベースを使うときだけ
  if (i.part === 'app') return D.order < '05' || i.cfg.store !== 'db' ? [] : D.order < '07' ? ['request'] : spec('app').out;
  if (i.part === 'cron' && D.order < '08') return [];
  // 移行編で初めて使う向きの端子
  if (i.part === 'container' && D.order < 'M' || i.part === 'report' && D.order < 'M09') return ['data'];
  // 店の写真ディスクは、M04で外れている
  if (['worker', ...DBS].includes(i.part) && D.order >= 'M04') return spec(i.part).out.filter((k) => k !== 'data');
  return spec(i.part).out || [];
}
const ARROW = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
// 端子の位置。台座の中の小さな絵では、絵の縁に合わせる
const portAt = (id, kind, p = view.L.pos.get(id)) => (view && view.L.box.get(id) !== p ? PORT_AT[kind].map((v) => v * p[2]) : atEdge(S.inst[id].part, PORT_AT[kind]));
// 盤に重ねる札と端子
function decorate(L) {
  const out = [];
  const put = (id, dx, dy, e, more = {}) => out.push({ id, dx, dy, el: e, ...more });
  for (const [id, p] of L.pos) {
    const i = S.inst[id], stack = B.subtree(S, id), open = L.trays.some((t) => t.root === id);
    const mini = L.box.get(id) !== p;   // 台座の中の小さな絵
    const k = el('button', { type: 'button', className: 'key', tabIndex: 0, 'aria-label': `${nameOf(i)}${stack.length > 1 && i.pos ? `、${stack.length - 1}個を載せている` : ''}`, onclick: () => tap(id) });
    k.dataset.key = id;
    k.style.pointerEvents = 'none';
    if (i.host && !ui.fold) k.addEventListener('keydown', (e) => {
      const v = ARROW[e.key];
      if (!v || ui.carry || ui.linkKind || playing) return;
      e.preventDefault();
      view.nudge(id, v);
    });
    put(id, 0, 0, k, { trim: 0.04 });
    if (i.pos && stack.length > 1 && !open && !mini) put(id, ...atEdge(i.part, [0.44, -0.42]), el('span', { className: 'chip mid count', textContent: `${stack.length}枚`, title: '載っている枚数' }));
    if (i.tag && !mini) put(id, ...atEdge(i.part, [0, -0.34]), el('span', { className: 'chip mid', textContent: i.tag }));
    if (ui.lens === 'grant') {
      cfgAt(i.part, D.lab.on ? 1 : levelOf(D.order)).filter((c) => c.grant).forEach((c, n) => {
        const v = i.cfg[c.key], t = c.options.find((o) => o[0] === v)[1];
        const wideOpen = v === 'all' || v === 'any' || (c.key === 'public' && v === 'on');
        put(id, 0, atEdge(i.part, [-0.32])[0] + n * 0.24, el('span', { className: `chip mid grant${wideOpen ? ' open' : ''}`, textContent: `${c.label.replace(/（.*/, '')}：${t}` }));
      });
    }
    if (route && id === (route.stop || route.end)) put(id, 0, p[2] / 2 - (mini ? 0 : 0.02), el('span', { className: `chip mid note${route.stop ? ' bad' : ''}`, textContent: route.note }));
    else if (mini && ui.pulse === id && ui.pulseBad) put(id, 0, 0, el('span', { className: 'chip mid note bad', textContent: '×' }));
    if (ui.touch) {   // 指では端子を出さず、部品の横の小さいボタンから引く
      if (ui.linkKind && ui.candidates.has(id)) {
        const b = el('button', { type: 'button', className: `join ${ui.linkKind}`, textContent: '＋', title: 'ここにつなぐ', 'aria-label': `${nameOf(i)}につなぐ`, onclick: () => finishLink(id) });
        put(id, p[2] / 2, 0, b);
      }
      continue;
    }
    if (ui.lens !== 'request' || ui.carry || playing || (mini && ui.selected !== id && ui.linkFrom !== id)) continue;
    portsOf(i).forEach((kind) => {
      const linked = S.links.some((l) => l.from === id && l.kind === kind);
      if ((linked || i.base) && ui.selected !== id && !(ui.linkFrom === id && ui.linkKind === kind)) return;
      const b = el('button', { type: 'button', className: `port ${kind}`, title: `${KINDS[kind].name}の線を引く`, 'aria-label': `${nameOf(i)}から${KINDS[kind].name}の線を引く`, 'aria-pressed': ui.linkFrom === id && ui.linkKind === kind });
      b.dataset.key = `${id}:${kind}`;
      portDrag(b, id, kind);
      put(id, ...portAt(id, kind, p), b);
    });
  }
  // 中身の箱の名札。箱の余白と同じく、掴むと中身ごと動く
  const grip = (id, b, near, cls) => {
    const p = L.pos.get(near), name = nameOf(S.inst[id]);
    const g = el('span', { className: `grip ${cls}`, tabIndex: 0, role: 'button', title: '掴んで移動させる', 'aria-label': `${name}の中身の箱。矢印キーで移動させる`, style: `max-width:${Math.floor(b.w * (view?.cell || 80))}px`, textContent: `${name}の中` });
    g.dataset.tray = id; g.dataset.key = `${id}:tray`;
    g.addEventListener('keydown', (e) => {
      const v = ARROW[e.key];
      if (!v || ui.carry || playing) return;
      e.preventDefault();
      view.nudge(id, v);
    });
    put(near, b.x - p[0], b.y - p[1], g, { y: 0 });
  };
  if (S.zones && !ui.fold) for (const z of S.zones.areas) out.push({ at: [z.x, z.y], dx: 0, dy: 0, y: 0, el: el('span', { className: 'baseName zone', textContent: z.name }) });
  if (!ui.fold) for (const b of baseBoxes(S, L)) out.push({ at: [b.x, b.y], dx: 0, dy: 0, y: 0, el: el('span', { className: `baseName${b.color === 'mint' ? '' : ' zone'}`, textContent: b.name }) });
  for (const b of L.blocks) out.push({ at: [b.x, b.y, b.n], dx: 0, dy: 0, trim: 0, el: el('div', { className: `block${route && !b.ids.some((x) => route.parts.has(x)) ? ' dim' : ''}`, title: '長押しで中身の一覧' }, el('b', { textContent: blockName(b) }), el('p', { textContent: b.ids.map((x) => nameOf(S.inst[x])).join('・') })) });
  if (ui.lens === 'request') for (const w of L.bundles || []) out.push({ at: w.at, dx: 0, dy: 0, el: el('button', { type: 'button', className: 'chip mid bundle', textContent: `${w.ids.length}本`, title: '束ねた線の行き先を見る', onclick: () => bundleDialog(w.ids) }) });
  if (ui.fold) for (const t of L.trays) {
    const p = [t.x - 0.08, t.y - 0.08], name = nameOf(S.inst[t.root]);
    out.push({ at: p, dx: 0, dy: 0, y: 0, el: el('button', { type: 'button', className: 'grip', textContent: `${name}を畳む`, onclick: () => openBlock(t.root, false) }) });
  } else for (const t of L.trays) {
    grip(t.root, { x: t.x - 0.08, y: t.y - 0.08, w: t.w }, t.root, '');
    for (const b of t.bands) grip(b.id, { x: b.x + 0.06, y: b.y + 0.06, w: b.w - 0.12 }, b.id, 'env');
  }
  if (view?.linkDrag && ui.linkFrom && !ui.snap) {
    const p = L.pos.get(ui.linkFrom), [, end] = view.linkDrag;
    const h = el('button', { type: 'button', className: `port ${ui.linkKind} loose`, title: '線の先を引いて、相手につなぐ', 'aria-label': '線の先' });
    portDrag(h, ui.linkFrom, ui.linkKind);
    put(ui.linkFrom, end[0] - p[0], end[1] - p[1], h, { y: 0.4 });
  }
  return out;
}

// ---- 畳んだ盤 ----
function blockName(b) {
  const root = S.inst[b.root];
  return b.work ? b.work + (root.tag ? `（${root.tag}）` : '') : root.tag || nameOf(root);
}
function openBlock(root, on = true) {
  if (on) ui.open.add(root); else ui.open.delete(root);
  render();
  view.reveal(B.subtree(S, root).map((i) => i.id));
}
function blockDialog(b) {
  dialog(el('h2', { textContent: blockName(b) }),
    el('ul', { className: 'members' }, b.ids.map((id) => el('li', {}, el('img', { src: PARTS.get(S.inst[id].part).texture, alt: '' }), el('div', {}, el('b', { textContent: nameOf(S.inst[id]) }), el('p', { className: 'sub', textContent: ROLE[S.inst[id].part] || '' }))))),
    el('div', { className: 'row' }, btn('この機械だけ開く', () => { shut(); openBlock(b.root); }, 'go'), btn('閉じる', shut, 'line')));
}
function bundleDialog(ids) {
  dialog(el('h2', { textContent: `束ねた線 ${ids.length}本` }), el('p', { className: 'lesson', textContent: '見やすいように一本にまとめて描いています。線は一本ずつ別々のままです。' }),
    el('ul', { className: 'wires' }, ids.map((id) => S.links.find((l) => l.id === id)).map((l) => el('li', {}, el('span', { className: `dot ${lineOf(S, l).look}` }), el('span', { textContent: `${fullName(S.inst[l.from])} が ${fullName(S.inst[l.to])}${lineOf(S, l).verb}` }), push('見る', 'list', () => { shut(); select(l.from, true, true); })))),
    el('div', { className: 'row' }, btn('閉じる', shut, 'go')));
}
const eye = () => ({ center: [...view.center], zoom: view.zoom });
const look = (v) => { if (!v) return; view.zoom = v.zoom; view.center = v.center; view.move(); };
function toggleTop() {
  if (playing) stopPlay();
  cancelModes();
  ui.top = !ui.top;
  if (ui.top) before = eye(); else ui.open.clear();
  $('top').setAttribute('aria-pressed', ui.top);
  view.setTop(ui.top);
  render();
  if (ui.fold) showAll(); else if (!ui.top) { look(before); before = null; }
}
function showAll() { view.zoom = 1; view.reveal([...view.L.pos.keys()], { l: 0, r: 0, t: 52, b: 40 }); }
let beforePath = null;
function showPath() { if (!route?.parts.size) return; view.zoom = Math.max(view.zoom, 0.85); bringIn([...route.parts]); }
function togglePath(on = !ui.path) {
  if (on === ui.path) { render(); return; }
  if (on) beforePath = eye(); else ui.pick = null;
  ui.path = on;
  render();
  if (!on) { look(beforePath); beforePath = null; }
}

// ---- 置換 ----
const swapsFor = (i) => (late() && D.tried[D.order] ? rivals(i.part, shelfFor(D.order)) : []);
function swapDialog(id, part = null) {
  const old = S.inst[id], name = nameOf(old);
  if (!part) {
    const list = swapsFor(old);
    if (list.length === 1) { swapDialog(id, list[0]); return; }
    dialog(el('h2', { textContent: `${name}の仕事を、どれに任せるか` }), el('ul', { className: 'members' }, list.map((p) => el('li', {}, el('img', { src: PARTS.get(p).texture, alt: '' }), el('div', {}, el('b', { textContent: PARTS.get(p).name }), fullOf(p) && el('p', { className: 'full', lang: 'en', textContent: fullOf(p) }), el('p', { className: 'sub', textContent: ROLE[p] || '' })), btn('選ぶ', () => swapDialog(id, p), 'line')))));
    return;
  }
  const p = plan(S, id, part, levelOf(D.order)), to = PARTS.get(part).name, take = new Set(p.lines.filter((l) => l.ok).map((l) => l.id));
  const say1 = (l) => { const o = S.inst[l.other]; return l.out ? `${name} が ${fullName(o)}${wireOf(l.kind, old.part, o.part).verb}` : `${fullName(o)} が ${name}${wireOf(l.kind, o.part, old.part).verb}`; };
  const costs = D.order[0] === 'M' ? swapCost(id, part, p) : [];
  dialog(
    el('h2', { textContent: `${name} から ${to} へ` }),
    el('p', { className: 'lesson', textContent: `${to}を置き、選んだ線をつなぎ替えます。${name}は残ります。中のデータは写りません。` }),
    el('h3', { textContent: '今の線' }),
    p.lines.length ? el('ul', { className: 'moves' }, p.lines.map((l) => el('li', { className: l.ok ? '' : 'ng' }, l.ok
      ? el('label', {}, el('input', { type: 'checkbox', checked: true, onchange: (e) => (e.target.checked ? take.add(l.id) : take.delete(l.id)) }), el('b', { textContent: '✓ 引き継ぐ' }), el('span', { textContent: say1(l) }))
      : el('div', {}, el('b', { textContent: '× つなげない' }), el('span', {}, say1(l), el('small', { textContent: `${l.why}。この線は${name}に残ります` })))))) : el('p', { className: 'sub', textContent: 'つながっている線はありません。' }),
    (p.set.length || p.loose) && el('h3', { textContent: '置いたあとに決めること' }),
    (p.set.length || p.loose) && el('ul', { className: 'moves' }, p.loose && el('li', { className: 'todo' }, el('div', {}, el('b', { textContent: '△ 決める' }), el('span', { textContent: `実行場所（${mountHint(part)}）` }))), p.set.map((c) => el('li', { className: 'todo' }, el('div', {}, el('b', { textContent: '△ 決める' }), el('span', {}, c.label, el('small', { textContent: `はじめは「${c.now}」` })))))),
    ...costs,
    el('div', { className: 'row' }, btn('つなぎ替える', () => {
      shut();
      const r = change((s) => swap(s, id, part, [...take]));
      event(`${name}の線${take.size}本を${PARTS.get(part).label}へつなぎ替えた`);
      select(r.id);
    }, 'go'), btn('やめる', shut, 'line')));
}
function swapCost(id, part, p) {
  const g = BENCH.stages.find((x) => x.id === D.order), t = B.clone(S);
  swap(t, id, part, p.lines.filter((l) => l.ok).map((l) => l.id));
  const a = bill(g, BENCH.loads, S), b = bill(g, BENCH.loads, t), cell = (v) => el('td', { textContent: v == null ? '未測定' : `${v.toLocaleString('ja-JP')}点` });
  return [el('h3', { textContent: '店主が払う月額（教材用の点数）' }), el('table', { className: 'cost' }, el('thead', {}, el('tr', {}, el('th', {}), el('th', { scope: 'col', textContent: '今の机' }), el('th', { scope: 'col', textContent: 'つなぎ替えた机' }))),
    el('tbody', {}, ['通常の月', '混み合う月'].map((h, k) => el('tr', {}, el('th', { scope: 'row', textContent: h }), cell(a.now?.[k]), cell(b.now?.[k]))))),
  b.left && el('p', { className: 'sub', textContent: '前の部品がまだ動いているので、その費用も含んでいます。' }),
  el('p', { className: 'sub', textContent: '速さは未測定です。RUNで確かめます。' })];
}

// ---- 配線 ----
function startLink(id, kind) {
  cancelModes(); ui.card = false;
  const c = B.linkTargets(S, kind, id);
  Object.assign(ui, { linkFrom: id, linkKind: kind, candidates: new Set(c.map((x) => x.id)) });
  if (!wide()) $('inspector').hidden = true;
  if (ui.touch) ui.selected = id;
  render();
  if (!ui.touch) say(c.length ? `${nameOf(S.inst[id])}から${KINDS[kind].name}の線。つなぐ相手を選ぶ（空いた所で取消）` : 'つなげる相手がまだ盤にありません', !c.length);
}
function finishLink(id) {
  const { linkFrom: from, linkKind: kind } = ui;
  // 機械や実行環境に落としたときは、中でつなげる相手が一つならそれを選ぶ
  const pool = ui.candidates.has(id) ? [S.inst[id]] : B.subtree(S, id).filter((i) => ui.candidates.has(i.id));
  if (pool.length > 1) { say('この中のどれにつなぎますか。部品を直接選んでください', true); return false; }
  const to = pool[0];
  if (!to) { say(B.canLink(S, kind, from, id).why, true); return false; }
  cancelModes();
  change((s) => B.link(s, kind, from, to.id));
  event(`${nameOf(S.inst[from])}と${nameOf(to)}をつないだ`);
  if (ui.touch) bringIn([from, to.id]);
  return true;
}
// 端子からでも、途中で離した線の先からでも引ける
function portDrag(b, id, kind) {
  b.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    const again = ui.linkFrom === id && ui.linkKind === kind && !view.linkDrag;
    let moved = false, aim = null;
    // 描き直しで端子の要素が消えても指を追えるように、盤が受け取る
    $('board').setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId || (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 6)) return;
      if (!moved) { moved = true; if (ui.linkFrom !== id || ui.linkKind !== kind) startLink(id, kind); }
      aim = view.aim(...view.local(ev), id, ui.candidates, portAt(id, kind));
      view.linkDrag = aim.line;
      if (aim.snap !== ui.snap) { ui.snap = aim.snap; render(); } else { view.route(); view.draw(); }
      if (aim.snap) say(`離すと${nameOf(S.inst[aim.snap])}につながる`);
      else say(ui.candidates.size ? '光っている部品の近くで離す' : 'つなげる相手がまだ盤にありません', !ui.candidates.size);
    };
    const up = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      ['pointermove', 'pointerup', 'pointercancel'].forEach((t, i) => removeEventListener(t, i ? up : move));
      if (!moved) { if (again) { cancelModes(); render(); } else if (!view.linkDrag) startLink(id, kind); return; }
      if (!ui.linkKind) return;   // 途中で Esc
      const { snap, over } = aim;
      ui.snap = null;
      if (snap) { finishLink(snap); return; }
      if (over && over !== id && finishLink(over)) return;
      // つながらなかった線は消さずに残す。続きは、線の先を引くか、相手を押す
      if (over === id) view.linkDrag = null;
      const why = over && over !== id ? $('hover').textContent : '線を残しました。光っている相手を押すか、線の先を引いてください（空いた所を押すと取消）';
      render();
      say(why, !!(over && over !== id));
    };
    ['pointermove', 'pointerup', 'pointercancel'].forEach((t, i) => addEventListener(t, i ? up : move));
  });
  b.addEventListener('click', (e) => { if (e.detail === 0) startLink(id, kind); });   // キーボードから
}

// ---- 選ぶ・置く ----
function cancelModes() {
  Object.assign(ui, { linkKind: null, linkFrom: null, candidates: null, snap: null, pad: null });
  view.linkDrag = null;
  if (ui.carry) { ui.carry = null; view.setCarry(null); }
  hush();
}
function select(id, focus = true, card = false) {
  ui.selected = id; ui.card = card; ui.pad = null;
  if (!wide()) closeResult();
  render();
  // 広い画面では、同じ機械の中身も小窓に隠れないように寄せる。結果も開いているときは、盤が縮みすぎるので選んだ部品だけにする
  const near = wide() && $('result').hidden && view.L.trays.find((t) => t.root === id || t.at.has(id));
  if (focus) bringIn(near ? [id, near.root, ...near.at.keys()] : [id]);
}
function deselect() { ui.selected = null; ui.card = false; ui.pad = null; $('inspector').hidden = true; }
function bringIn(ids) {
  const r = !$('inspector').hidden, l = !$('result').hidden;
  view.reveal(ids, wide()
    ? { l: l ? 370 : 0, r: r ? 336 : 0, t: 0, b: 0 }
    : { l: 0, r: 0, t: ui.touch ? 14 : 0, b: r || l ? view.H * 0.53 : ui.touch && ui.selected ? 80 : 0 });
}
function tap(id, info) {
  if (ui.pad) { if (info) padTo(info); return; }
  if (ui.carry) { if (info) dropCarry(info.target); return; }
  if (ui.linkKind) { if (id && !(ui.touch && id === ui.linkFrom)) finishLink(id); else { cancelModes(); render(); } return; }
  if (ui.touch && info?.tray && !ui.fold) { stopPlay(); ui.selected = null; startPad({ id: info.tray, tray: true }); return; }
  if (id) { stopPlay(); select(id); } else if (ui.selected) { deselect(); render(); }
}
function startCarry(part, id = null) {
  cancelModes();
  const q = id && S.inst[id].pos && view.L.pos.get(id), now = q && [q[0] - q[2] / 2, q[1] - q[2] / 2];
  const near = [view.center[0], view.center[1] - (wide() ? 0.5 : 1)];
  // 指では、載せられる相手がいれば、はじめからその上に出す
  const on = ui.touch && !id && spec(part).mount && [...view.L.box].find(([r]) => S.inst[r].pos && B.canPlace(S, part, { on: r }).ok);
  const c = now ? { col: now[0], row: now[1] } : on ? { col: Math.floor(on[1][0]), row: Math.floor(on[1][1]) } : view.spot(part, near.map(Math.floor));
  if (!c) return;
  ui.carry = { part, id, target: { col: c.col, row: c.row } };
  ui.card = false;
  if (!wide()) $('inspector').hidden = true;
  render();
  view.setCarry(ui.carry);
  if (ui.touch) { if (on) bringIn([on[0]]); if (id) { ui.selected = id; hush(); } drawMini(); }
}
function dropCarry(target) {
  if (!target) return;
  const { part, id } = ui.carry, r = view.can(part, target, id);
  if (!r.ok && target.on && !id && swapsFor(S.inst[target.on]).includes(part)) { cancelModes(); render(); swapDialog(target.on, part); return; }
  if (!r.ok) { say(r.why, true); return; }
  cancelModes();
  putDown(part, target, id);
}
function putDown(part, target, id) {
  if (ui.fold && !target.on) {   // 畳んだ盤での置き場所と、詳しい盤での置き場所を、別々に決める
    const at = [target.col, target.row];
    if (!(id && S.inst[id].pos)) {
      const c = view.home(part, at), r = change((s) => B.place(s, part, { col: c.col, row: c.row }, id));
      if (!r.ok) { render(); return; }
      id = r.id;
    }
    onFold({ ...view.L.spots, [id]: at });
    select(id);
    return;
  }
  const r = change((s) => B.place(s, part, target, id));
  if (!r.ok) { render(); return; }
  if (r.host) event(`${PARTS.get(part).label}を${nameOf(S.inst[r.host])}に載せた`);
  select(r.id);
}
// ---- 指のための小さいボタン。部品の横に出し、押すだけで進める ----
function startPad(pad) {
  cancelModes();
  ui.pad = pad; ui.card = false;
  render();
}
function padMove(v, straight = true) {
  const { id, key } = ui.pad, pad = ui.pad;
  if (key) view.nudgeBlock(key, v); else if (!view.nudge(id, v, straight)) say('その向きには、空きがありません', true);
  ui.pad = pad;
  drawMini();
}
// 押した所が真ん中に来るように動かす
function padTo({ x, z }) {
  const p = miniAnchor(), step = ui.pad.tray || ui.pad.key ? 1 : 0.5, v = [Math.round((x - p[0]) / step), Math.round((z - p[1]) / step)];
  const id = ui.pad.tray ? null : ui.pad.id;
  if (v[0] || v[1]) padMove(v, false);
  cancelModes(); ui.selected = id; render();
}
const blockOf = (id) => view.L.blocks.find((b) => b.ids.includes(id));
// ボタンを添える相手の、中心と幅と高さ（マス）
function miniAnchor() {
  const { carry, pad } = ui, sq = (p) => p && [p[0], p[1], p[2], p[2]];
  if (carry) { const n = sizeOf(carry.part); return [carry.target.col + n / 2, carry.target.row + n / 2, n, n]; }
  if (pad?.key) { const b = view.L.blocks.find((q) => q.key === pad.key); return b && [b.x + b.n / 2, b.y + b.n / 2, b.n, b.n]; }
  if (pad?.tray) { const t = view.L.trays.find((q) => q.root === pad.id), b = t || view.L.trays.flatMap((q) => q.bands).find((q) => q.id === pad.id); return b && [b.x + b.w / 2, b.y + b.h / 2, b.w, b.h]; }
  return sq(view.L.pos.get(pad?.id || ui.linkFrom || ui.selected));
}
// 何も動かさずに選択を外す。移動中は空いた所のタップが行き先になるので、決まった隅に逃げ道を置く
function release() { cancelModes(); deselect(); render(); }
function drawMini() {
  const box = $('mini'), list = $('pick'), i = ui.selected && S.inst[ui.selected];
  const on = ui.touch && !playing && (ui.carry || ui.pad || ui.linkKind || (i && !ui.card));
  box.hidden = !on || !!ui.linkKind; $('free').hidden = box.hidden || !!(ui.carry && !ui.carry.id);   // 棚から取った部品には「やめる」がある
  list.hidden = !(on && ui.linkKind);
  if (!on) return;
  const off = () => { const id = ui.selected || ui.pad?.id; cancelModes(); if (id && S.inst[id]) ui.selected = id; render(); };
  // 押すと入り、相手や行き先を押すと切れる。もう一度押しても切れる
  const toggle = (icon, text, live, fn, more = {}) => push(text, icon, live ? off : fn, { role: 'switch', 'aria-checked': live, ...more });
  const link = (k, live) => toggle('plug', `${portsOf(S.inst[ui.linkFrom || i.id]).length > 1 ? KINDS[k].name + 'の' : ''}接続先をタップ`, live, () => startLink(i.id, k), { 'data-kind': k });
  const move = (live, fn) => toggle('move', '移動先をタップ', live, fn);
  let kids;
  if (ui.carry && !ui.carry.id) kids = [el('p', { className: 'what' }, el('b', { textContent: PARTS.get(ui.carry.part).name }), NAMES[ui.carry.part]?.gloss || ''), btn(ui.carry.check?.host ? 'ここに載せる' : 'ここに置く', () => dropCarry(ui.carry.target), 'go'), push('やめる', 'cut', off)];
  else if (ui.carry) kids = [move(true)];
  else if (ui.linkKind) kids = [];   // 相手を隠さないよう、入り切りは下の候補の欄に出す
  else if (ui.pad) {
    const arrow = (d, name, v) => push('', d, () => padMove(v), { 'aria-label': `${name}へ動かす` }), inner = !ui.pad.key && !ui.pad.tray;
    kids = [move(true), el('div', { className: 'pad' }, arrow('left', '左', [-1, 0]), arrow('up', '上', [0, -1]), arrow('down', '下', [0, 1]), arrow('right', '右', [1, 0])), inner && push('機械の外へ出す', 'out', () => { const q = S.inst[ui.pad.id]; startCarry(q.part, q.id); })];
  } else {
    const b = ui.fold && blockOf(i.id), loose = i.pos && !b;
    kids = [...(ui.lens === 'request' ? portsOf(i) : []).map((k) => link(k, false)),
      (loose || b || !ui.fold) && move(false, () => (loose ? startCarry(i.part, i.id) : startPad(b ? { id: i.id, key: b.key } : { id: i.id }))),
      push('くわしく', 'dots', () => { ui.card = true; render(); bringIn([i.id]); })];
  }
  box.replaceChildren(...kids.filter(Boolean));
  if (ui.linkKind) list.replaceChildren(link(ui.linkKind, true), push('選択を外す', 'cut', release, { className: 'push free' }), el('span', { textContent: ui.candidates.size ? `${nameOf(S.inst[ui.linkFrom])}からつなぐ相手。ここでも選べます` : 'つなげる相手が、まだ机にありません' }), ...[...ui.candidates].map((c) => { const b = btn('', () => finishLink(c), 'mini'); b.append(el('span', { className: 'face' }, img(S.inst[c].part)), fullName(S.inst[c])); return b; }));
  placeMini();
}
function placeMini() {
  const box = $('mini');
  if (box.hidden) return;
  const p = miniAnchor();
  if (!p) { box.hidden = true; return; }
  const [x, top] = view.toScreen(p[0], p[1] - p[3] / 2), [right, low] = view.toScreen(p[0] + p[2] / 2, p[1] + p[3] / 2), left = 2 * x - right, [w, h] = [box.offsetWidth, box.offsetHeight], mid = (top + low - h) / 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), others = [...view.L.pos].filter(([id]) => id !== ui.selected).map(([, q]) => [...view.toScreen(q[0], q[1]), (q[2] * view.cell) / 2]);
  const f = $('free'), free = [f.offsetLeft, f.offsetLeft + f.offsetWidth, f.offsetTop, f.offsetTop + f.offsetHeight];
  // 下、上、右、左のうち、ほかの部品にも相手自身にもかからない所を選ぶ
  let best = null;
  for (const [ax, ay] of [[x - w / 2, low + 8], [x - w / 2, top - h - 10], [right + 8, mid], [left - w - 8, mid]]) {
    const q = [clamp(ax, 6, view.W - w - 6), clamp(ay, 6, view.H - h - 6 - ($('pick').hidden ? 0 : $('pick').offsetHeight + 6))];
    const lap = (l, r, u, d) => Math.max(0, Math.min(q[0] + w, r) - Math.max(q[0], l)) * Math.max(0, Math.min(q[1] + h, d) - Math.max(q[1], u));
    const cost = (lap(left, right, top, low) + lap(...free)) * 3 + others.reduce((n, [cx, cy, r]) => n + lap(cx - r, cx + r, cy - r, cy + r), 0);
    if (!best || cost < best.cost) best = { cost, q };
  }
  box.style.transform = `translate(${Math.round(best.q[0])}px,${Math.round(best.q[1])}px)`;
}
// 箱や中身の並びを変える。押し出された部品も動く。見た目だけの変更なので、試験の結果はそのまま残す
function onTray(pins, moved) {
  const same = (a, b) => a?.[0] === b[0] && a?.[1] === b[1];
  if (Object.entries(pins).some(([id, at]) => !same(S.inst[id].tray, at)) || moved.size) {
    undo.push(B.clone(S));
    for (const [id, at] of Object.entries(pins)) S.inst[id].tray = at;
    for (const [id, at] of moved) S.inst[id].pos = at;
    keep();
  }
  render();
}
// 畳んだ盤での置き場所だけを残す。机は変わらないので、戻すの対象にも試験の対象にもならない
function onFold(spots) { ui.spots = D.places[D.order] = spots; save(D); render(); }
function onDrop(good, raw) {
  hush();
  const shelf = $('shelf').getBoundingClientRect(), e = raw.last;
  const back = !$('shelf').hidden && e && e.clientX < shelf.right;
  if (back) { if (raw.id) putAway(raw.id); else render(); return; }
  if (raw.settled) { onTray(...raw.settled); return; }
  if (!good && !raw.id && raw.target?.on && swapsFor(S.inst[raw.target.on]).includes(raw.part)) { render(); swapDialog(raw.target.on, raw.part); return; }
  if (good) putDown(raw.part, raw.target, raw.id); else render();
}
function putAway(id) {
  const i = S.inst[id];
  if (B.subtree(S, id).some((x) => x.locked)) { render(); say(`${nameOf(i)}は注文の品なので片づけられません`, true); setTimeout(hush, 1800); return; }
  deselect();
  change((s) => B.remove(s, id));
  event(`${nameOf(i)}を棚に戻した`);
}

// ---- 部品の小窓 ----
function drawInspector() {
  const box = $('inspector'), i = ui.selected && S.inst[ui.selected];
  if (!i || (ui.touch && !ui.card) || (ui.linkKind && !wide())) { box.hidden = true; return; }
  const p = PARTS.get(i.part), order = D.lab.on ? 1 : levelOf(D.order), act = document.activeElement?.dataset?.act;
  const host = i.host && S.inst[i.host];
  const m = spec(i.part).mount;
  const kids = B.childrenOf(S, i.id);
  const act2 = (b, k) => { b.dataset.act = k; return b; };
  const body = [
    el('div', { className: 'head' },
      el('button', { type: 'button', title: '絵を大きく見る', onclick: () => enlarge(i.id) }, el('img', { src: p.texture, alt: '' })),
      el('div', {}, el('h2', { textContent: p.name }),
        fullOf(i.part) && el('p', { className: 'full', lang: 'en', textContent: fullOf(i.part) }),
        el('p', { className: 'sub', textContent: [i.tag, NAMES[i.part]?.gloss || p.group].filter(Boolean).join('　') }),
        ['server', 'ec2'].includes(i.part) && !i.tag && (D.lab.on || D.order < 'E') && el('p', { className: 'sub', textContent: '住所 192.168.0.10' })),
      btn('×', () => { if (ui.touch) ui.card = false; else deselect(); render(); }, 'close', { 'aria-label': '小窓を閉じる' })),
    el('p', { className: 'lesson', textContent: ROLE[i.part] || p.lesson }),
    trivia(i.part) && el('p', { className: 'sub', textContent: trivia(i.part) }),
    m && el('p', { className: host ? 'sub' : 'ng-text', textContent: host ? `実行場所：${nameOf(host)}` : `まだ動いていません。${mountHint(i.part)}` }),
    kids.length ? el('p', { className: 'sub', textContent: `載っているもの：${kids.map(nameOf).join('、')}` }) : null,
  ];
  if (i.base) body.push(el('p', { className: 'sub', textContent: D.lab.on ? '基本システムの部品です。3案とも同じなので、触らなくても比べられます。' : '基本システムの部品です。配線は済んでいるので、変えなくても解けます。' }));
  // 比較のB案では、写真の置き場所を一手で替えられる
  if (D.lab.on && D.lab.variant === 'B' && !i.base && ['nginx', 'disk', 'ebs'].includes(i.part)) body.push(el('div', { className: 'panel' }, el('div', { className: 'radios', role: 'radiogroup', 'aria-label': '写真の置き場所' }, el('span', { className: 'name', textContent: '写真の置き場所' }),
    Object.entries(STORE_NAME).map(([v, t]) => act2(el('button', { type: 'button', role: 'radio', 'aria-checked': storeOf(S) === v, onclick: () => storeOf(S) !== v && change((s) => setStore(s, v)) }, el('span', { className: 'bullet' }), t), `store:${v}`)))));
  const cfg = cfgAt(i.part, order);
  const set = (k, v) => { if (i.cfg[k] !== v) change((s) => { s.inst[i.id].cfg[k] = v; }); };
  if (cfg.length) body.push(el('h3', { textContent: '設定' }), el('div', { className: 'panel' }, cfg.map((c) => {
    const now = i.cfg[c.key], text = c.options.find((o) => o[0] === now)[1];
    // する・しないの設定は切り替えスイッチ、選ぶ設定はラジオボタン
    if (c.options.length === 2 && c.options[0][0] === 'off') {
      const on = now === 'on';
      const b = el('button', { type: 'button', className: 'switch', role: 'switch', 'aria-checked': on, 'aria-label': `${tr(c.label)}：${tr(text)}`, onclick: () => set(c.key, on ? 'off' : 'on') },
        el('span', { className: 'name' }, c.label, el('small', { textContent: text })), el('span', { className: 'track' }, el('span', { className: 'knob' })));
      return act2(b, c.key);
    }
    const box = el('div', { className: 'radios', role: 'radiogroup', 'aria-label': c.label }, el('span', { className: 'name', textContent: c.label }),
      c.options.map(([v, t]) => act2(el('button', { type: 'button', role: 'radio', 'aria-checked': v === now, tabIndex: v === now ? 0 : -1, onclick: () => set(c.key, v) }, el('span', { className: 'bullet' }), t), `${c.key}:${v}`)));
    box.addEventListener('keydown', (e) => {
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      const n = c.options.length, k = (c.options.findIndex((o) => o[0] === now) + d + n) % n;
      set(c.key, c.options[k][0]);
      $('inspector').querySelector(`[data-act="${c.key}:${c.options[k][0]}"]`)?.focus();
    });
    return box;
  })));
  const outs = S.links.filter((l) => l.from === i.id), ins = S.links.filter((l) => l.to === i.id);
  const ports = portsOf(i);
  if (outs.length || ins.length || ports.length) {
    body.push(el('h3', { textContent: 'つながり' }), el('ul', { className: 'wires' },
      outs.map((l) => el('li', {}, el('span', { className: `dot ${lineOf(S, l).look}` }), el('span', { textContent: `${nameOf(S.inst[l.to])}${lineOf(S, l).verb}` }),
        push('外す', 'cut', () => change((s) => B.unlink(s, l.id)), { 'aria-label': `${nameOf(S.inst[l.to])}への線を外す` }))),
      ins.map((l) => el('li', {}, el('span', { className: `dot ${lineOf(S, l).look}` }), el('span', { className: 'sub', textContent: `${nameOf(S.inst[l.from])}から来る` })))),
    el('div', { className: 'keys' }, ports.map((k) => act2(push(`${KINDS[k].name}の線を引く`, 'plug', () => startLink(i.id, k), { 'data-kind': k }), `link:${k}`))));
  }
  if (ui.linkFrom === i.id) {
    body.push(el('h3', { textContent: 'つなぐ相手' }), el('div', { className: 'keys' }, [...ui.candidates].map((c) => push(nameOf(S.inst[c]), 'plug', () => {
      const { linkKind: k } = ui; cancelModes(); change((s) => B.link(s, k, i.id, c));
    }))));
  }
  const root = B.rootOf(S, i.id).id, inBlock = ui.fold && view.L.blocks.some((b) => b.root === root), others = swapsFor(i);
  if (inBlock || others.length) body.push(el('div', { className: 'row' }, others.length > 0 && act2(push('置換', 'swap', () => swapDialog(i.id), { title: '同じ仕事を、別の部品に任せる' }), 'swap'), inBlock && act2(push('この機械だけ開く', 'list', () => openBlock(root)), 'open')));
  body.push(el('div', { className: 'row' }, push(i.host ? '取り出す' : '移動させる', 'move', () => startCarry(i.part, i.id)), !i.locked && push('棚に戻す', 'shelf', () => putAway(i.id))));
  const top = box.dataset.id === i.id ? box.scrollTop : 0;
  box.dataset.id = i.id;
  box.replaceChildren(...body.filter(Boolean));
  box.hidden = false;
  box.scrollTop = top;
  if (act) box.querySelector(`[data-act="${act}"]`)?.focus({ preventScroll: true });
}
// ---- 正式名称と役目 ----
// 正式名称。見出しと同じ名前なら出さない
const fullOf = (part) => { const f = NAMES[part]?.full; return f && f !== PARTS.get(part).name ? f : ''; };
const trivia = (part) => { const x = NAMES[part] || {}; return [x.note, x.port && `標準のポート番号は、${x.port}です。`].filter(Boolean).map(tr).join(lang === 'en' ? ' ' : ''); };
let tipTimer = 0, tipFor = null;
function hideTip() { clearTimeout(tipTimer); tipFor = null; $('tip').hidden = true; }
// 部品にマウスを載せて少し待つと、横に出る。key は同じ部品の上で動いている間は変わらない目印、box は部品の四角
function askTip(key, part, box) {
  if (key === tipFor) return;
  const open = !$('tip').hidden;
  hideTip(); tipFor = key;
  tipTimer = setTimeout(() => {
    const t = $('tip'), p = PARTS.get(part), r = box();
    if (!r) return;
    t.replaceChildren(...[el('img', { src: p.texture, alt: '', width: 256, height: 256 }), el('b', { textContent: p.name }), fullOf(part) && el('span', { className: 'full', lang: 'en', textContent: fullOf(part) }), el('em', { textContent: NAMES[part]?.gloss || '' }), el('p', { textContent: ROLE[part] || p.lesson }), trivia(part) && el('p', { className: 'sub', textContent: trivia(part) }), key[0] === '#' && spec(part).mount && el('p', { className: 'sub', textContent: mountHint(part) })].filter(Boolean));
    t.hidden = false;
    const w = t.offsetWidth, h = t.offsetHeight, x = r.right + 12 + w < innerWidth - 6 ? r.right + 12 : r.left - 12 - w;
    t.style.transform = `translate(${Math.round(Math.max(6, x))}px,${Math.round(Math.max(6, Math.min(innerHeight - h - 6, r.top - 6)))}px)`;
  }, open ? 60 : 450);   // 続けて見比べるときは、待たせない
}
function pointTip(e) {
  if (e.pointerType !== 'mouse' || e.buttons || ui.carry || ui.linkKind || view.drag || $('dialog').open) { hideTip(); return; }
  const g = e.target.closest?.('#shelf [data-part]');
  if (g) { askTip(`#${g.dataset.part}`, g.dataset.part, () => { const r = g.isConnected && g.getBoundingClientRect(); return r && { left: r.left, top: r.top, right: $('shelf').getBoundingClientRect().right }; }); return; }
  const id = e.target.closest?.('#board') && !e.target.closest('.no-board,button:not(.key)') && view.hit(...view.local(e));
  if (!id || !S.inst[id]) { hideTip(); return; }
  askTip(id, S.inst[id].part, () => $('overlay').querySelector(`.key[data-key="${id}"]`)?.getBoundingClientRect());
}
function enlarge(id) {
  const p = PARTS.get(S.inst[id].part);
  dialog(el('img', { className: 'big', src: p.texture, alt: '' }), el('h2', { textContent: p.name }), fullOf(p.id) && el('p', { className: 'full', lang: 'en', textContent: fullOf(p.id) }), el('p', { textContent: ROLE[p.id] || p.lesson }), el('p', { className: 'sub', textContent: trivia(p.id) || p.lesson }));
}

// ---- 部品棚 ----
const img = (part) => el('img', { src: PARTS.get(part).texture, alt: '' });
function drawShelf() {
  const box = $('shelf');
  $('shelfBtn').setAttribute('aria-expanded', !box.hidden);
  $('shelfEdge').hidden = box.hidden;
  if (box.hidden) return;
  const head = el('div', { className: 'histhead' }, el('h3', { textContent: '部品棚' }), btn('×', () => toggleShelf(false), 'close', { 'aria-label': '部品棚をしまう' }));
  if (D.lab.on) { box.replaceChildren(head, el('p', { textContent: 'この比較では部品を足しません。盤の部品を押して、設定を変えて試します。' })); return; }
  if (!SHELF[D.order].length) { box.replaceChildren(head, el('p', { textContent: 'この注文では部品を足しません。盤の部品の置き場所だけを変えます。' })); return; }
  const opened = D.tried[D.order], ids = opened ? shelfFor(D.order) : chapter(prevOf(D.order) || 'E') === chapter(D.order) ? shelfFor(prevOf(D.order)) : [];
  const news = new Set(opened ? SHELF[D.order] : []), sets = presetsFor(D.order, ids);
  const cat = (key, name, count, isNew, body) => {
    const on = !D.folds[key];
    return [el('button', { type: 'button', className: 'cat', 'aria-expanded': on, 'data-cat': key, onclick: () => { D.folds[key] = on; save(D); drawShelf(); box.querySelector(`[data-cat="${key}"]`).focus({ preventScroll: true }); } },
      el('span', { textContent: name }), isNew && el('span', { className: 'new', textContent: '新' }), el('small', { textContent: count })), on && body()];
  };
  const scroll = box.scrollTop;
  box.replaceChildren(...[head,
    !opened && el('p', {}, 'この注文の部品は、一度RUNで試すと並びます。　', btn('先に並べる', () => { D.tried[D.order] = true; save(D); render(); })),
    ...SHELVES.flatMap(({ short, parts }) => {
      const mine = parts.filter((i) => ids.includes(i));
      return mine.length ? cat(short, short, mine.length, mine.some((i) => news.has(i)), () => el('div', { className: 'goods' }, mine.map(good))) : [];
    }),
    ...(sets.length ? cat('sets', '組で置く', sets.length, false, () => el('div', { className: 'sets' }, el('p', { className: 'sub', textContent: '一つずつ組める人の近道です。設定と外への線は、自分で決めます。' }), sets.map(setCard))) : []),
  ].filter(Boolean));
  box.scrollTop = scroll;
  // 並びは注文が進んでも変えない。代わりに、部品が増えた所まで一度だけ送る
  const at = `${D.order}${opened ? '' : '?'}`, first = box.querySelector('.new')?.closest('.cat');
  if (box.dataset.at !== at) { box.dataset.at = at; box.scrollTop = 0; if (first) box.scrollTop = first.getBoundingClientRect().top - box.getBoundingClientRect().top - box.querySelector('.histhead').offsetHeight - 4; }
}
// 棚の札を掴むと盤まで運べ、押すだけなら次の手順へ進む。棚の上では、運んでいる絵を指に付ける
function carryable(b, parts, onTake, onPress) {
  let dragged = false;
  b.addEventListener('pointerdown', (e) => {
    dragged = false;
    if (e.button || e.pointerType === 'touch') return;   // 指では、棚の上下の送りだけにする
    let ghost = null, held = false;
    const follow = (m) => {
      const over = m.clientX < $('board').getBoundingClientRect().left || !held;
      if (over && !ghost) document.body.append((ghost = el('div', { id: 'ghost' }, parts.map(img))));
      if (ghost) { ghost.hidden = !over; ghost.style.left = `${m.clientX}px`; ghost.style.top = `${m.clientY}px`; }
    };
    const move = (m) => {
      if (m.pointerId !== e.pointerId) return;
      if (dragged) { follow(m); return; }
      if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 6) return;
      dragged = true;
      $('board').setPointerCapture(m.pointerId);   // ここから先は盤が指を追う
      cancelModes();
      held = onTake(m) !== false;
      follow(m);
    };
    const end = (m) => {
      if (m.pointerId !== e.pointerId) return;
      ['pointermove', 'pointerup', 'pointercancel'].forEach((t, i) => removeEventListener(t, i ? end : move));
      ghost?.remove();
      if (dragged && !held && m.type === 'pointerup') onPress(m);
    };
    ['pointermove', 'pointerup', 'pointercancel'].forEach((t, i) => addEventListener(t, i ? end : move));
  });
  b.addEventListener('click', () => { if (!dragged) onPress(); dragged = false; });
  return b;
}
function good(part) {
  const p = PARTS.get(part);
  return carryable(el('button', { type: 'button', 'data-part': part, 'aria-label': `${p.name}を取る` }, img(part)), [part], (m) => view.grab(part, null, m), () => startCarry(part));
}
// 組は、押せば中身を確かめてから、盤まで運べばその場所に置く
function setCard(p) {
  const parts = p.parts.map(([x]) => x);
  return carryable(el('button', { type: 'button', title: parts.map((x) => PARTS.get(x).label).join('・'), 'aria-label': `組「${p.name}」を取る` }, el('b', { textContent: p.name }), el('span', {}, parts.map(img))), parts, () => { say('離した所の近くに、組ごと置く'); return false; }, (m) => {
    hush();
    if (!m) { setDialog(p); return; }
    const r = $('board').getBoundingClientRect();
    if (m.clientX > r.left && m.clientX < r.right && m.clientY > r.top && m.clientY < r.bottom) putSet(p, view.toBoard(...view.local(m)));
  });
}
function setDialog(p) {
  const label = (k) => PARTS.get(p.parts[k][0]).label;
  dialog(el('h2', { textContent: p.name }),
    el('ul', { className: 'members' }, p.parts.map(([x, on]) => el('li', {}, img(x), el('div', {}, el('b', { textContent: PARTS.get(x).name }), el('p', { className: 'sub', textContent: (on === undefined ? '' : tr(`${label(on)}に載せる。`)) + tr(ROLE[x] || '') }))))),
    el('h3', { textContent: '組の中の線' }), el('ul', { className: 'wires' }, p.lines.map(([k, a, b]) => { const w = wireOf(k, p.parts[a][0], p.parts[b][0]); return el('li', {}, el('span', { className: `dot ${w.look}` }), el('span', { textContent: `${label(a)} が ${label(b)}${w.verb}` })); })),
    el('p', { className: 'lesson', textContent: '設定ははじめの状態で置きます。設定と、組の外への線は、置いたあとに決めます。' }),
    el('div', { className: 'row' }, btn('机に置く', () => { shut(); putSet(p, [...view.center]); }, 'go'), btn('やめる', shut, 'line')));
}
function putSet(p, near) {
  const r = change((s) => placePreset(s, p, near, view.detail?.trays || view.L.trays));
  if (!r.ok) { render(); say(r.why, true); setTimeout(hush, 1800); return; }
  bringIn(r.ids);
  event(`組「${p.name}」を置いた。設定と外への線は、これから決める`);
}
// 棚の幅。広い画面と狭い画面で別々に覚える。null で初めの幅に戻す
const shelfKey = () => (wide() ? 'wide' : 'narrow');
function setShelfWidth(w) {
  if (w === null) delete D.shelfW[shelfKey()];
  else D.shelfW[shelfKey()] = Math.round(Math.max(88, Math.min($('stage').clientWidth * (wide() ? 0.5 : 0.7), w)));
  fitShelf();
}
function fitShelf() {
  const w = D.shelfW[shelfKey()], box = $('shelf');
  if (w) box.style.setProperty('--set', `${w}px`); else box.style.removeProperty('--set');
}
function shelfEdge() {
  const h = $('shelfEdge');
  let from = null;
  h.addEventListener('pointerdown', (e) => { if (e.button || e.pointerType === 'touch') return; from = { x: e.clientX, w: $('shelf').offsetWidth }; h.setPointerCapture(e.pointerId); });
  h.addEventListener('pointermove', (e) => { if (from) setShelfWidth(from.w + e.clientX - from.x); });
  ['pointerup', 'pointercancel'].forEach((t) => h.addEventListener(t, () => { if (from) { from = null; save(D); } }));
  // 指では、押すたびに1列、2列、3列と切り替える
  h.addEventListener('click', () => { if (!ui.touch) return; const w = $('shelf').offsetWidth, next = w < 150 ? 162 : w < 220 && $('stage').clientWidth * 0.7 > 236 ? 236 : 88; setShelfWidth(next); save(D); });
  h.addEventListener('dblclick', () => {
    if (ui.touch) return; setShelfWidth(null); save(D); });
  h.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -72, ArrowRight: 72 }[e.key];   // 一つ分ずつ
    if (!d) return;
    e.preventDefault();
    setShelfWidth($('shelf').offsetWidth + d); save(D);
  });
  addEventListener('resize', fitShelf);
  fitShelf();
}
function toggleShelf(open = $('shelf').hidden) {
  $('shelf').hidden = !open;
  D.shelfOpen = open; save(D);
  if (open && !FRAME.matches) showHistory(false);
  drawShelf();
}

// ---- 模範解答 ----
// 自分の机はとっておき、机を構成例に入れ替える。納品もできる
function showModel() {
  if (exp) endExp();
  const o = D.order;
  if (!S.model) D.models[o] = B.clone(S);
  D.tried[o] = true;
  change(() => { S = B.complete(model(o, D.starts[o])); S.model = true; });
  deselect(); view.forget(); ui.spots = null; render();
  view.zoom = 1; view.reveal([...view.L.pos.keys()]);
  event('机を模範解答に替えた。RUNで、動くようすを見られる');
}
function ownDesk() {
  if (exp) endExp();
  change(() => { S = B.complete(B.clone(D.models[D.order])); });
  deselect(); view.forget(); ui.spots = null; render();
  seeAll();
  event('自分の机に戻した');
}
function drawModel() {
  const box = $('model');
  box.hidden = !S.model || !!exp || D.lab.on;
  if (box.hidden) return;
  const done = runOrder(D.order, B.clone(S)).pass;
  box.replaceChildren(el('span', { textContent: done ? '模範解答の机' : '模範解答から変えた机' }), btn('自分の机に戻す', ownDesk), ...(done ? [btn(D.delivered[D.order] ? '納品し直す' : '納品する', deliver, 'go')] : []));
}

// ---- 試験 ----
async function run() {
  if (playing) { playing.skip = true; return; }
  cancelModes(); closeResult(); deselect();
  result = D.lab.on ? runLab(D.lab.variant, S) : runOrder(D.order, S);
  hint = 0; logAt = -1; stale = false; ui.pick = null;
  if (D.lab.on) { const k = labKey(D.lab.variant, S); D.lab.tested[k] = result.pass ? 'pass' : D.lab.tested[k] || true; } else D.tried[D.order] = true;
  save(D);
  await play(result.log);
  if (!result) return;
  ui.pulse = null;
  render(); drawResult();
  const was = eye();
  bringIn([...view.L.pos.keys()]);
  if (view.zoom < 0.5 && was.zoom > view.zoom) {   // 大きな机は、結果をよけるためだけに縮めない
    look(was);
    const sick = [result, ...(result.past || [])].flatMap((r) => r.checks).find((c) => !c.ok)?.fail?.id, last = sick || result.log.findLast((e) => e.at)?.at;
    if (!wide() && S.inst[last]) bringIn([last]);
  }
}
async function play(log) {
  const me = (playing = { skip: false, stop: false });
  const alive = () => !me.skip && !me.stop;
  $('run').textContent = 'とばす';
  // 狭い画面で全部を映すと絵が読めないときは、読める大きさのまま、動いている所を追う
  const every = [...view.L.pos.keys()];
  if (wide() || view.needs(every) >= 0.5) view.reveal(every); else if (view.zoom < 0.5) view.setZoom(0.5);
  view.tracking = true;
  const wait = (ms) => new Promise((r) => { const t0 = performance.now(); const f = () => (alive() && performance.now() - t0 < ms ? setTimeout(f, 40) : r()); f(); });
  for (let k = 0; k < log.length && alive(); k++) {
    const e = log[k];
    logAt = k; event(e.text, !e.ok && !e.soft, e.clock, cast(e)); drawHistory();
    const links = e.via.map((id) => S.links.find((l) => l.id === id)).filter(Boolean);
    const pulse = e.at && S.inst[e.at] ? e.at : null, bad = !e.ok && !e.soft;
    if (pulse !== ui.pulse || ui.pulseBad !== bad || ui.path) { Object.assign(ui, { pulse, pulseBad: bad }); render(); }
    if (!links.length && pulse) await view.follow([pulse], alive);
    for (const l of links) { await view.follow(e.rev ? [l.to, l.from] : [l.from, l.to], alive); await view.flow(l.id, { rev: e.rev, ok: e.ok, fwd: e.fwd, bad }, alive); }
    await wait(links.length ? 120 : 620);
  }
  view.tracking = false;
  if (playing === me) playing = null;
  $('run').textContent = '▶ RUN';
  logAt = log.length - 1;
  if (me.stop) return;
  for (const e of log.slice(-2)) event(e.text, !e.ok && !e.soft, e.clock, cast(e));   // とばしたときも、最後の2行をそろえる
  drawHistory();
}
function stopPlay() {
  if (!playing) return;
  playing.stop = true; playing = null; result = null;
  ui.pulse = null;
  $('run').textContent = '▶ RUN';
}
function closeResult() { $('result').hidden = true; if (!playing) ui.pulse = null; }

function drawResult() {
  const box = $('result'), r = result;
  if (!r) { box.hidden = true; return; }
  const badPast = (r.past || []).filter((p) => !p.pass);
  const row = (c, pre = '') => el('li', { className: c.ok ? '' : 'ng' }, el('b', { textContent: c.ok ? '✓' : '×' }), el('div', {}, pre + c.label, el('small', { textContent: `結果：${c.got}` })));
  const fail = r.checks.find((c) => !c.ok)?.fail || badPast[0]?.checks.find((c) => !c.ok)?.fail;
  const body = [
    el('h2', {}, el('span', { textContent: r.pass ? '検収条件を満たした' : 'まだ引き渡せない' }), btn('×', () => { closeResult(); render(); }, 'close', { 'aria-label': '結果を閉じる' })),
    exp && el('p', { className: 'exp', textContent: `実験中：${exp.wrong}` }),
    el('ul', { className: 'checks' }, r.checks.map((c) => row(c)), badPast.flatMap((p) => p.checks.filter((c) => !c.ok).map((c) => row(c, `注文${p.order}　`)))),
  ];
  if (r.past?.length) body.push(el('p', { className: badPast.length ? 'ng-text' : 'sub', textContent: badPast.length ? `前の注文で動いていたもの（${badPast.map((p) => p.order).join('、')}）が止まっています。` : `注文${r.past.map((p) => p.order).join('・')}の仕事も続いています。` }));
  if (fail && !r.pass) {
    const gone = hint && !exp && !S.model ? missing() : null;
    const steps = [['起きていること', fail.symptom], ['調べる場所', fail.where], ['関係する部品', fail.part]];
    steps.slice(0, hint).forEach(([t, v]) => body.push(el('div', { className: 'hint' }, el('small', { textContent: t }), v)));
    if (hint && gone) body.push(el('div', { className: 'hint' }, el('small', { textContent: 'はじめの机との違い' }), gone.text));
    body.push(el('div', { className: 'row' },
      hint > 0 && gone && push(gone.label, 'undo', () => { change((s) => putBack(s, firstBoard(), gone.what)); event(`${gone.name}を元に戻した`); }),
      hint < 3 ? push(hint ? '次の手がかり' : '手がかりを見る', 'bulb', () => { hint++; drawResult(); }) : fail.id && S.inst[fail.id] && push(`${nameOf(S.inst[fail.id])}を開く`, 'play', () => select(fail.id, true, true)),
      !D.lab.on && SHELF[D.order].length > 0 && $('shelf').hidden && push('部品棚を開く', 'shelf', () => toggleShelf(true)),
      late() && !ui.path && push('経路を見る', 'eye', () => { closeResult(); togglePath(true); showPath(); }),
      $('history').hidden && push('履歴を読む', 'list', () => keepHistory(true))));
  }
  if (D.lab.on) body.push(...labTable());
  if (D.order[0] === 'M' && !D.lab.on) body.push(...moveTable());
  if (exp) body.push(el('div', { className: 'row' }, btn('元の机に戻す', endExp, 'go')));
  else if (r.pass && !D.lab.on) body.push(el('div', { className: 'row' }, btn(D.delivered[D.order] ? 'この机で納品し直す' : '納品する', deliver, 'go')));
  box.replaceChildren(...body.filter(Boolean));
  if (box.hidden) { box.hidden = false; box.scrollTop = 0; }
}

// 注文の始まりにあった物を片づけたり、線を移したりしたのが不合格の原因なら、それを名指しする
const firstBoard = () => (D.lab.on ? labScene(D.lab.variant) : D.starts[D.order]);
function missing() {
  const base = firstBoard(), what = D.lab.on ? lost('lab', S, base, (s) => runLab(D.lab.variant, s)) : lost(D.order, S, base);
  if (!what) return null;
  const id = what.part, name = what.link ? `${fullName(S.inst[what.link.from])} から ${fullName(S.inst[what.link.to])} への線` : nameOf(base.inst[id]);
  return { what, name, label: what.link ? '元の線を戻す' : `${name}を戻す`,
    text: `注文の始まりにあった「${name}」が、今の机にありません。下のボタンで、それだけを戻せます。${undo.length ? '「戻す」を続けて押すと、一手ずつ前の机に戻ります。' : ''}` };
}

// 移行の前と後の、費用と性能
function moveTable() {
  const g = BENCH.stages.find((x) => x.id === D.order), b = bill(g, BENCH.loads, S), num = (v) => v.toLocaleString('ja-JP');
  const [name, unit] = METRIC[g.id], tr = (h, x, y, u) => el('tr', {}, el('th', { scope: 'row', textContent: h }), el('td', { textContent: `${num(x)}${u}` }), el('td', { textContent: y === null ? '未計測' : `${num(y)}${u}` }));
  return [el('h3', { textContent: '店主が払う月額と、速さの変化（教材用の点数）' }), el('table', { className: 'cost' },
    el('thead', {}, el('tr', {}, el('th', {}), el('th', { scope: 'col', textContent: '移す前' }), el('th', { scope: 'col', textContent: '今の机' }))),
    el('tbody', {}, tr('通常の月', b.before[0], b.now && b.now[0], '点'), tr('混み合う月', b.before[1], b.now && b.now[1], '点'), tr(name, g.before, b.idle ? g.before : result.pass && !b.other ? g.after_value : null, unit))),
  b.other && el('p', { className: 'sub', textContent: 'この構成の点数は、教材では決めていません。動くかどうかだけを確かめています。' }),
  b.left && el('p', { className: 'ng-text', textContent: '前の部品がまだ動いているので、その費用も含んでいます。' })].filter(Boolean);
}

// ---- 納品とそのあと ----
function deliver() {
  const done = B.clone(S);
  if (done.model) D.byModel[D.order] = true; else delete D.byModel[D.order];
  delete done.model;
  if (playing) stopPlay();
  D.delivered[D.order] = done;
  save(D); render(); closeResult();
  afterDelivery();
}
async function afterDelivery() {
  const o = orderOf(D.order), next = PLAYABLE[PLAYABLE.indexOf(D.order) + 1];
  try { ANSWERS ||= (await json('answers')).answers; } catch { ANSWERS = null; }
  const ans = ANSWERS?.find((x) => x.id === o.id);
  dialog(
    el('h2', { textContent: `「${o.title}」を納品した` }),
    el('div', { className: 'ask' }, el('h3', { textContent: 'この教材から、あなたへの問い' }), el('p', { textContent: o.reflection })),
    ...(faq(o, 'この注文で迷いやすいところ') || []),
    ans && el('details', {}, el('summary', { textContent: '構成例と別解を見る' }), el('dl', { className: 'answer' }, el('dt', { textContent: '構成例' }), el('dd', { textContent: ans.solution }), el('dt', { textContent: /^\d|M05|M07|M12/.test(o.id) ? '別解' : '別解（考え方の紹介。この机の試験では試せません）' }), el('dd', { textContent: ans.alternative }))),
    ans && el('h3', { textContent: 'わざと壊して、症状を見る（納品した机は残ります）' }),
    ans && el('div', { className: 'keys' }, ans.failures.map((f, i) => push(f.wrong, 'play', () => startExp(i, f)))),
    el('div', { className: 'row' }, next
      ? btn(`次の注文 ${next} へ`, () => { shut(); goOrder(next); }, 'go')
      : btn('写真配信を比べる', () => { shut(); goLab('A'); }, 'go'),
    next && D.byModel[o.id] && btn('次も模範解答で見る', () => { shut(); goOrder(next, true); }, 'line'),
    btn('この机で続ける', shut, 'line')),
    el('p', { className: 'sub' }, a('この注文の解説をページで読む', `${lang === 'en' ? 'en/' : ''}guide/${o.id.toLowerCase()}/`, 'noopener')),
    next === 'EX01' && el('p', { className: 'sub', textContent: '応用編は、注文ごとに別の机です。どれからでも始められます。' }),
    next === 'M01' && el('p', { className: 'sub', textContent: '移行編は、ここまでの仕事を受け持つ部品だけに絞り、左から右へ並べた机から始まります。' }),
  );
}
function startExp(i, f) {
  shut();
  B.complete(D.delivered[D.order]);
  exp = { backup: B.clone(D.delivered[D.order]), wrong: f.wrong };
  S = B.clone(D.delivered[D.order]);
  BREAK[D.order][i](S);
  undo = [];
  render();
  run();
}
function endExp() {
  if (!exp) return;
  S = exp.backup; if (D.byModel[D.order]) S.model = true; exp = null; undo = []; stale = true;
  closeResult(); keep(); render(); drawHistory();
  event('納品した机に戻した');
}

function goOrder(o, shown = false) {
  D.lab.on = false; D.order = o;
  enter(); if (shown) showModel(); orderDialog();
}
function goLab(v) {
  D.lab.on = true; D.lab.variant = v;
  enter(); labIntro();
}

// ---- 注文の手紙 ----
// 依頼主から、作業台の前の人へ。宛名と差出人を必ず付ける
const letter = (text, client, sender) => el('div', { className: 'letter' }, el('p', { className: 'to', textContent: 'システム係のあなたへ' }), el('p', { textContent: text }), el('footer', { textContent: `${client}　${sender}より` }));
// 出題者からの補足。迷いやすいところは、読みたい人だけが開く
const faq = (o, title) => (o.faq || []).length > 0 && [el('h3', { textContent: title }), ...o.faq.map((x) => el('details', { className: 'faq' }, el('summary', { textContent: x.about }), ...x.text.map((t) => el('p', { textContent: t }))))];
// 線の見分け方。その注文までに出てくる種類だけを見せ、新しい種類が出る注文では開いておく
function lineGuide(o) {
  const all = Object.entries(LOOKS).filter(([, x]) => x.since <= o), fresh = o > '01' && all.some(([, x]) => x.since === o);
  return el('details', { open: fresh }, el('summary', { textContent: fresh ? '新しい種類の線が出てきます' : '線の見分け方' }),
    el('ul', { className: 'wires' }, all.map(([k, x]) => el('li', {}, el('span', { className: `dot ${k}` }), el('span', {}, el('b', { textContent: x.name }), x.since === o && o > '01' ? el('span', { className: 'fresh', textContent: '新' }) : '', el('small', { textContent: x.text }))))),
    el('p', { className: 'sub', textContent: '見た目は、つなぐ相手に合わせて自動で決まります。引き方は変わりません。' }));
}
function orderDialog() {
  if (D.lab.on) { labIntro(true); return; }
  const o = orderOf(D.order);
  dialog(
    el('h2', { textContent: `注文${o.id}　${o.title}` }),
    o.section && el('p', { className: 'sub', textContent: o.section }),
    letter(o.message, o.client, o.sender),
    o.premise && el('h3', { textContent: '出題者からの補足' }), o.premise && el('ul', { className: 'premise' }, o.premise.map((t) => el('li', { textContent: t }))),
    lineGuide(o.id),
    o.advice && el('h3', { textContent: '並べ方のこつ' }), o.advice && el('ol', { className: 'tips' }, o.advice.map((t) => el('li', { textContent: t }))),
    el('h3', { textContent: 'RUNを押すと教材が行う試験' }), el('p', { textContent: o.trial }),
    el('h3', { textContent: `${o.sender}に引き渡せる条件` }), el('ul', { className: 'crit' }, o.criteria.map((c) => el('li', { textContent: c }))),
    ...(faq(o, '迷ったときに開く手がかり') || []),
    el('div', { className: 'row' }, btn('作業台へ', shut, 'go'),
      S.model ? btn('自分の机に戻す', () => { shut(); ownDesk(); }) : btn('模範解答を見る', () => { shut(); showModel(); }, 'mini', { title: '机を模範解答に入れ替えます。自分の机には、いつでも戻せます' }),
      D.delivered[o.id] && btn('納品後の記録', () => { shut(); afterDelivery(); }, 'line'),
      btn('この注文を最初からやり直す', () => {
        shut();
        if (exp) endExp();
        change(() => { S = B.complete(B.clone(D.starts[D.order])); }); deselect(); view.forget(); render();
        event('注文の始まりの状態に戻した。「戻す」で取り消せます');
      }, 'line')),
    el('details', {}, el('summary', { textContent: '注文の一覧' }), orderList()));
}
// 前の注文を納品していない所へ飛んだら、前の注文までの構成例を置いた机で始める
const isReady = (o) => ['01', 'M01'].includes(o) || o[0] === 'E' || !!D.delivered[prevOf(o)];
function ready(o) { if (!isReady(o)) D.starts[o] ||= startOf(o, example(prevOf(o))); }
function orderList() {
  const item = (o) => {
    if (!PLAYABLE.includes(o.id)) return el('div', {}, `${o.id}　${o.title}`, el('span', { textContent: '準備中' }));
    const state = D.delivered[o.id] ? (D.byModel[o.id] ? '納品済（模範解答）' : '納品済') : D.boards[o.id] ? '作業中' : isReady(o.id) ? '' : '構成例から始める';
    return el('button', { type: 'button', 'aria-current': !D.lab.on && o.id === D.order, onclick: () => {
      shut();
      ready(o.id);
      goOrder(o.id);
    } }, el('span', {}, `${o.id}　${o.title}`, o.section && el('small', { textContent: o.section })), el('span', { textContent: state }));
  };
  const lab = [el('button', { type: 'button', 'aria-current': D.lab.on, onclick: () => { shut(); goLab(D.lab.variant); } }, '写真配信の比較', el('span', { textContent: '別枠の実験' }))];
  const chapters = [...new Set(ORDERS.map((o) => o.chapter))];
  return el('div', {}, chapters.flatMap((c) => [el('h3', { textContent: c }), el('div', { className: 'orders' }, ORDERS.filter((o) => o.chapter === c).map(item))]),
    el('h3', { textContent: '比べる' }), el('div', { className: 'orders' }, lab));
}
function noticeBody(title = false) {
  return [title && el('h2', { textContent: NOTICE.badge }), el('p', { className: title ? 'lesson' : '', textContent: NOTICE.body }), el('p', { className: title ? 'sub' : '', textContent: NOTICE.attribution })].filter(Boolean);
}
const a = (t, href, rel = 'noopener noreferrer') => el('a', { textContent: t, href, target: '_blank', rel });
function credit() {
  return el('div', { className: 'credit' }, el('img', { src: 'assets/mascot.png', alt: '作者のマスコット（ロボットの子犬）', width: 72, height: 72 }),
    el('p', {}, '© 2026 福田徹 · ', a('CC BY-NC 4.0', 'https://creativecommons.org/licenses/by-nc/4.0/deed.ja', 'license noopener noreferrer'),
      '。オリジナルの文章・図版・データに適用します（第三者の権利とプログラムを除く）。範囲は', a('LICENSE', 'https://github.com/TOFU77/Cloud_building_blocks/blob/main/LICENSE'), 'に記しています。部品のアイコン画像は、ChatGPTで生成したものです。'));
}
// 履歴の一番下に置く。履歴が増えると下へ押し出される
function copyright(notice = true) {
  return el('div', { className: 'copy' }, credit(),
    ...(notice ? noticeBody() : []),
    el('p', {}, '性能や費用の数値、店や住所は教材のための架空のものです。実際の設計や見積もりには、各サービスの公式資料をご確認ください。内容の正確性や継続的な提供は保証していません。'),
    el('p', {}, '読んで学べる', a('注文ごとの解説', `${lang === 'en' ? 'en/' : ''}guide/`, 'noopener'), 'と、略語を正式名称から引ける', a('部品の用語集', `${lang === 'en' ? 'en/' : ''}guide/parts/`, 'noopener'), 'もあります。'),
    el('p', {}, '研究・分析用に、回路と故障と試験結果の', a('データ（JSON・CSV）', 'open-data/', 'noopener'), 'を配布しています。'),
    el('p', {}, '使用しているもの：', a('three.js', 'vendor/LICENSE-three.txt'), '（MIT）。進みぐあいは、この端末のブラウザだけに保存します。'),
    el('p', {}, btn('進みぐあいをすべて消す', (e) => {
      const b = e.currentTarget;
      if (b.dataset.sure) { Object.assign(D, fresh()); save(D); shut(); goOrder('01'); } else { b.dataset.sure = 1; b.textContent = 'もう一度押すと、すべて消えます'; }
    })));
}

// ---- 写真配信の比較 ----
function labIntro() {
  dialog(
    el('h2', { textContent: LAB.title }),
    letter(LAB.message, '町の写真館', '店主'),
    el('p', { textContent: '3案をそれぞれRUNで試すと、比較表が埋まります。C案は設定が足りず、そのままでは写真が届きません。' }),
    el('p', { textContent: '比べるのは、アクセスが集中する写真の配り方です。A案は店のサーバのNGINXが配り、B案はNGINXをEC2へ移し、C案はCloudFrontとS3に任せます。B案では、写真の置き場所を、店のDisk（ローカル）とEBS（クラウド）とで替えて比べられます。' }),
    el('p', { textContent: '店に入った新しい写真は、店のサーバのApp Logicが、それぞれの置き場へ送ります。EBSはEC2に付いたドライブなので、EC2を通して書き込みます。' }),
    el('p', { textContent: 'ふだんの受付は、3案とも店のサーバの中で動きます。この基本システムは配線が済んでいるので、触らなくても比べられます。費用の点数にも数えません。' }),
    el('div', { className: 'row' }, VARIANTS.map((v) => btn(`${v}　${LAB_NAME[v]}`, () => { shut(); D.lab.variant = v; D.lab.on = true; enter(); }, v === D.lab.variant ? 'go' : 'line'))),
    el('h3', { textContent: '注文の一覧' }), orderList());
}
function labTable() {
  const rows = costs(LAB, D.lab.unit, labProfiles(LAB)), here = labKey(D.lab.variant, S);
  const t = el('table', { className: 'cost' },
    el('thead', {}, el('tr', {}, ['案', '通常の月', '集中の月', '10秒の滞留', '機械の故障'].map((h) => el('th', { textContent: h, scope: 'col' })))),
    el('tbody', {}, LAB_ROWS.map(({ key, v, store }, i) => {
      const r = rows[i], seen = D.lab.tested[key];
      return el('tr', { className: key === here ? 'cur' : '' }, el('td', {}, `${v} ${LAB_NAME[v].replace(/（.*/, '')}`, store && el('small', { textContent: STORE_NAME[store] })),
        el('td', { className: seen ? (r.normal.points <= 25 ? 'fine' : 'over') : '', textContent: seen ? `${r.normal.points}点` : '未試験' }),
        el('td', { textContent: seen ? `${r.busy.points}点` : '' }),
        el('td', { className: seen && r.busy.backlog ? 'over' : '', textContent: seen ? `${r.busy.backlog.toLocaleString()}件` : '' }),
        el('td', { className: seen !== 'pass' ? '' : survives(key) ? 'fine' : 'over', textContent: seen !== 'pass' ? '' : survives(key) ? '見え続ける' : '写真を失う' }));
    })));
  const out = el('span', { textContent: `保守1時間あたり ${D.lab.unit}点` });
  const range = el('input', { type: 'range', min: 0, max: 10, step: 1, value: D.lab.unit, 'aria-label': '保守1時間あたりの点', oninput: (e) => {
    D.lab.unit = +e.target.value; save(D);
    wrap.querySelector('table').replaceWith(labTable()[0].querySelector('table'));
    out.textContent = `保守1時間あたり ${D.lab.unit}点`;
  } });
  const wrap = el('div', {}, el('h3', { textContent: '写真配信だけの月の費用と、混雑した10秒' }), t, el('label', {}, out, range),
    el('p', { className: 'sub', textContent: '通常の月を25点以内に収めるのは任意の目標です。超えても、動くかどうかとは別に扱います。数値は架空です。' }),
    el('p', { className: 'sub', textContent: '「機械の故障」は、店のサーバとDiskが壊れた日の写真のようすです。ふだんの受付は店のサーバで動くので、どの案でも一緒に止まります。' }),
    el('div', { className: 'row' }, D.lab.variant === 'B' && btn(here === 'B' ? '写真をEBSに置いて試す' : '写真を店のDiskに置いて試す', () => { change((s) => setStore(s, here === 'B' ? 'ebs' : 'disk')); }, 'go'), VARIANTS.filter((v) => v !== D.lab.variant).map((v) => btn(`${v}案へ`, () => { D.lab.variant = v; enter(); }))));
  return [wrap];
}

// ---- AIに解説してもらうための画像 ----
async function makePoster() {
  await view.ready(B.list(S).map((i) => i.part));
  const chips = B.list(S).filter((i) => i.tag).map((i) => [i.id, i.tag]);
  const board = view.snapshot(S, { selected: null, lens: 'request' }, chips);
  render();
  const o = orderOf(D.order);
  return poster({
    board, ...describe(S, { names: PARTS, order: D.lab.on ? 1 : levelOf(D.order) }),
    title: D.lab.on ? `${LAB.title}　${D.lab.variant}案 ${LAB_NAME[D.lab.variant]}` : `注文${o.id} ${o.title}`,
    message: D.lab.on ? LAB.message : o.message,
    from: D.lab.on ? '町の写真館の店主' : lang === 'en' ? `${tr(o.sender)} (${tr(o.client)})` : `${o.client}の${o.sender}`,
    checks: result && !stale ? result.checks.map((c) => `${c.ok ? '○' : '×'} ${tr(c.label)}${lang === 'en' ? ` (${tr(`結果：${c.got}`)})` : `（結果：${c.got}）`}`) : [],
  });
}
let sharing = false;
async function askAI() {
  if (sharing) return;
  sharing = true;
  if (playing) stopPlay();
  cancelModes(); render();
  const image = makePoster();
  let copied = false;
  try {
    // 作り終える前に渡す。押した直後でないとコピーを許さないブラウザがあるため
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': image })]);
    copied = true;
  } catch { /* 画像のコピーに対応しない環境では、下の保存と共有を使う */ }
  try {
    const blob = await image, url = URL.createObjectURL(blob);
    const file = new File([blob], 'cloud-building-blocks.png', { type: 'image/png' });
    dialog(
      el('h2', { textContent: copied ? '画像をコピーしました' : '画像を作りました' }),
      el('p', { className: 'lesson', textContent: copied ? 'お手元のAIの入力欄にペースト（Ctrl+V）して送ると、この机の仕組みを解説してくれます。依頼文も画像に入っています。' : 'このブラウザでは画像を直接コピーできませんでした。保存か共有で、お手元のAIに渡してください。' }),
      el('img', { className: 'poster', src: url, alt: `いまの机の絵と構成、依頼文「${REQUEST}」を載せた画像` }),
      el('div', { className: 'row' }, btn('作業台へ', shut, 'go'),
        el('a', { className: 'line', href: url, download: file.name, textContent: '画像を保存' }),
        navigator.canShare?.({ files: [file] }) && btn('共有する', () => navigator.share({ files: [file] }).catch(() => {}), 'line')),
      el('p', { className: 'sub', textContent: '画像はこの端末の中で作ります。教材からAIや外部へは何も送りません。' }));
    $('dialog').addEventListener('close', () => URL.revokeObjectURL(url), { once: true });
  } catch (e) { console.error(e); say('画像を作れませんでした', true); setTimeout(hush, 2500); }
  sharing = false;
}

// ---- 知らせ・履歴・対話 ----
function say(text, bad = false) { const h = $('hover'); h.textContent = tr(text); h.className = bad ? 'bad' : ''; h.hidden = false; }
function hush() { $('hover').hidden = true; }
// 画面の狭い端末では、盤のすぐ下に直近の2行を流す
let recent = [];
// その出来事に関わった部品を、小さな絵で並べる。通信なら、頼んだ側から頼まれた側へ
function cast(e) {
  const ls = e.via.map((id) => S.links.find((l) => l.id === id)).filter(Boolean);
  let ids = ls.length ? [ls[0].from, ...ls.map((l) => l.to)] : [e.at];
  if (e.rev) ids.reverse();
  ids = ids.filter((id, k) => id && S.inst[id] && id !== ids[k - 1]);
  return { parts: ids.slice(0, 4).map((id) => S.inst[id].part), names: ids.slice(0, 4).map((id) => nameOf(S.inst[id])), kind: ls[0] && lineOf(S, ls[0]).look, bad: !e.ok && !e.soft };
}
const faces = (c) => c?.parts.length > 0 && el('span', { className: 'who', title: c.names.join(' → '), 'aria-hidden': 'true' }, c.parts.flatMap((p, k) => [k > 0 && el('i', { className: c.bad ? 'bad' : c.kind || '' }), el('span', { className: 'face' }, img(p))]));
function event(text, bad = false, clock = '', who = null) {
  text = tr(text); clock = tr(clock);
  const e = $('event'); e.replaceChildren(...[clock ? `${clock}　` : '', faces(who), text].filter(Boolean)); e.className = `event${bad ? ' bad' : ''}`;
  const now = recent.at(-1);
  if (now?.text === text && now.clock === clock) return;
  recent = [...recent, { text, bad, clock, who }].slice(-2);
  $('ticker').replaceChildren(...recent.map((r, i) => el('span', { className: `${r.bad ? 'bad' : ''}${i === recent.length - 1 ? ' new' : ''}` }, el('time', { textContent: r.clock }), faces(r.who), r.text)));
}
const line = (e, onclick) => { const b = btn('', onclick, ''); b.append(...[faces(cast(e)), e.text].filter(Boolean)); return b; };
function drawHistory() {
  const box = $('history');
  if (box.hidden) return;
  const all = result?.log || [], log = playing ? all.slice(0, logAt + 1) : all;   // 流している間は、起きたところまで見せる
  box.replaceChildren(el('div', { className: 'histhead' }, el('h3', { textContent: 'イベント履歴' }), el('div', { className: 'row', style: 'margin:0' },
    log.length && !playing && !stale ? btn('もう一度流す', async () => { const r = result; closeResult(); deselect(); await play(r.log); if (result) { ui.pulse = null; render(); drawResult(); } }) : '',
    btn('×', () => keepHistory(false), 'close', { 'aria-label': '履歴を閉じる' }))),
  log.length && stale ? el('p', { className: 'sub', textContent: '机を変える前の試験の記録です。RUNを押すと、今の机で試し直します。' }) : '',
  log.length ? el('ol', {}, log.map((e, k) => el('li', { className: `${!e.ok && !e.soft ? 'bad' : ''}${k === logAt ? ' now' : ''}` }, el('time', { textContent: e.clock }),
    line(e, () => { const l = S.links.find((x) => x.id === e.via[0]); const id = e.at || (l && (e.rev ? l.from : l.to)); if (id && S.inst[id] && !playing) { logAt = k; if (!stale) ui.pick = k; select(id); if (ui.path && !stale) showPath(); drawHistory(); } }, '')))) : el('p', { className: 'sub', textContent: 'RUNを押すと、試験で起きたことがここに順に並びます。' }),
  copyright());
  box.querySelector('.now')?.scrollIntoView({ block: 'nearest' });
}
function showHistory(on) {
  $('history').hidden = !on;
  $('event').setAttribute('aria-expanded', on);
  $('hist').setAttribute('aria-pressed', on);
  if (on && !FRAME.matches) { if (!wide()) { closeResult(); $('inspector').hidden = true; } }
  drawHistory();
}
// 右の枠を自分で閉じた人には、次も閉じたままにする
function keepHistory(on) {
  if (FRAME.matches) { D.historyClosed = !on; save(D); }
  showHistory(on);
}
function dialog(...kids) {
  const d = $('dialog');
  // 前の画面で送った位置や、指を離したあとの滑りを持ち越さないよう、送る箱ごと作り直す
  const page = el('div', { className: 'page', tabIndex: -1 }, ...kids.filter(Boolean));
  d.replaceChildren(btn('×', shut, 'close', { 'aria-label': '閉じる' }), page);
  if (!d.open) d.showModal();
  scrollTo(0, 0);
  // 下のほうのボタンに合わせると、そこまで送る端末がある。指のときは先頭に合わせる
  (ui.touch ? page : d.querySelector('.go') || d.querySelector('.close')).focus({ preventScroll: true });
  page.scrollTop = 0;
}
const shut = () => $('dialog').close();

// ---- 起動 ----
async function boot() {
  await startLang();
  $('lang').onclick = toggleLang;
  $('lang').title = lang === 'en' ? '日本語に切り替える (Japanese)' : '英語に切り替える (English)';
  const [parts, orders, notice, bench] = await Promise.all([json('parts'), json('orders'), json('notice'), json('benchmarks')]);
  BENCH = bench;
  NOTICE = notice;
  PARTS = new Map(parts.map((p) => [p.id, p]));
  ORDERS = orders.orders; LAB = orders.lab;
  if (!PLAYABLE.includes(D.order)) D.order = '01';
  // 基本システムが付く前の応用編の机は、新しい始まりに替える。納品の記録は残す
  for (const o of PLAYABLE) if (o[0] === 'E' && (D.starts[o] || D.boards[o]) && !hasBase(D.starts[o] || D.boards[o])) { delete D.starts[o]; delete D.boards[o]; delete D.models[o]; delete D.places[o]; }
  for (const v of VARIANTS) if (D.lab.boards[v] && !hasBase(D.lab.boards[v])) { delete D.lab.boards[v]; delete D.lab.tested[v]; }   // 比較の机も同じ。比べ方が変わったので、試した印も消す
  // 番号の付いたURLや、解説ページの「机の上で組んで試す」から来たとき
  const was = deskName(), asked = askedDesk();
  if (asked) toDesk(asked);
  const came = !D.lab.on && was !== deskName();   // 読み込み直しただけなら、手紙は開き直さない
  const dock = () => showHistory(FRAME.matches && !D.historyClosed);
  dock();
  FRAME.addEventListener('change', dock);
  $('shelf').hidden = !(D.shelfOpen ?? innerWidth >= 1280);
  view = new BoardView($('board'), {
    overlay: $('overlay'), decorate, onDrop, onLayout: () => { if (view) placeMini(); },
    onTray, onFold, onBlock: blockDialog, onTap: tap, onHold: enlarge, canDrag: () => !playing,
    onGrab: () => { closeResult(); $('inspector').hidden = true; },
    onHover: (c, t, follow) => (view.drag?.last && !$('shelf').hidden && view.local(view.drag.last)[0] < 0 ? say(view.drag.id ? '離すと棚に戻す' : '机の上まで運ぶ') : c.ok ? say(follow ? '枠の中で移動させる' : t?.on || c.host ? `${nameOf(S.inst[c.host])}に載せる` : 'ここに置く') : !c.ok && t?.on && view.drag && !view.drag.id && swapsFor(S.inst[t.on]).includes(view.drag.part) ? say(`離すと、${nameOf(S.inst[t.on])}からの置換を確かめる`) : say(c.why, true)),
    onView: (z) => { $('zoom').textContent = `${Math.round(z * 100)}%`; },
  });
  // 指かマウスかは、触れるたびに見分ける。両方使える端末のため
  const hand = (touch) => { ui.touch = touch; document.body.classList.toggle('touch', touch); };
  hand(ui.touch);
  addEventListener('pointerdown', (e) => { const t = e.pointerType === 'touch'; if (t !== ui.touch) { hand(t); if (!t) ui.pad = null; } }, true);
  $('free').replaceChildren(...push('選択を外す', 'cut', release).childNodes);
  $('free').onclick = release;
  addEventListener('pointermove', pointTip);
  for (const t of ['pointerdown', 'wheel', 'keydown', 'blur']) addEventListener(t, hideTip, { capture: true, passive: true });
  document.documentElement.addEventListener('pointerleave', hideTip);
  $('notice').onclick = () => dialog(...noticeBody(true), copyright(false), el('div', { className: 'row' }, btn('作業台へ', shut, 'go')));
  $('ask').onclick = askAI;
  $('run').onclick = run;
  $('undo').onclick = goBack;
  $('order').onclick = orderDialog;
  $('top').onclick = toggleTop;
  $('path').onclick = () => togglePath();
  $('foldSw').onclick = () => { D.noFold = !D.noFold; save(D); ui.open.clear(); render(); if (ui.fold) showAll(); };
  shelfEdge();
  $('shelfBtn').onclick = () => toggleShelf();
  $('event').onclick = $('hist').onclick = $('ticker').onclick = () => keepHistory($('history').hidden);
  $('lens').onclick = () => { const k = Object.keys(LENS); ui.lens = k[(k.indexOf(ui.lens) + 1) % k.length]; cancelModes(); render(); };
  $('plus').onclick = () => view.setZoom(view.zoom * 1.2);
  $('minus').onclick = () => view.setZoom(view.zoom / 1.2);
  $('fit').onclick = () => (ui.fold ? showAll() : view.fitAll());
  $('zoom').onclick = () => { view.setZoom(0.85); view.reveal(ui.selected ? [ui.selected] : [...view.L.pos.keys()]); };
  $('dialog').addEventListener('click', (e) => { if (e.target === e.currentTarget) shut(); });
  addEventListener('keydown', (e) => {
    if (e.key === 'F12' && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); if (!e.repeat) askAI(); return; }
    if ($('dialog').open) return;
    if (e.key === 'Escape') {
      if (view.drag || view.pull || view.slide) view.release(true);
      else if (ui.carry || ui.linkKind) { cancelModes(); render(); }
      else if (!$('history').hidden && !FRAME.matches) showHistory(false);
      else if (ui.selected) { deselect(); render(); }
      else if (!$('result').hidden) closeResult();
      else if (!$('shelf').hidden && !FRAME.matches) toggleShelf(false);
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); goBack(); }
    else if (ui.carry) {
      const v = ARROW[e.key], t = ui.carry.target;
      if (v && B.inBoard(t.col + v[0], t.row + v[1], sizeOf(ui.carry.part))) {
        e.preventDefault();
        ui.carry.target = { col: t.col + v[0], row: t.row + v[1] };
        view.setCarry(ui.carry);
      } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); dropCarry(t); }
    }
  }, true);
  // 戻る・進むと、URLの番号の書き替え
  addEventListener('popstate', () => {
    const to = askedDesk();
    if (!to) { signed = false; signUrl(); return; }
    const old = deskName();
    toDesk(to);
    if (old === deskName()) { signed = false; signUrl(); return; }   // 小文字で書かれた番号などを、正しい形に直す
    shut(); signed = false; enter();
    if (!D.lab.on && !D.tried[D.order]) orderDialog();
  });
  S = openBoard();
  enter();
  if (came || (!D.lab.on && !D.tried[D.order])) orderDialog();
}
boot().catch((e) => {
  console.error(e);
  document.getElementById('board').append(Object.assign(document.createElement('p'), { style: 'padding:24px;position:relative', textContent: '作業台を開けませんでした。通信か、WebGLに対応したブラウザかを確かめて、開き直してください。' }));
});
