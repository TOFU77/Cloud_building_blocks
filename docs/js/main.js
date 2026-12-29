import { BoardView, COLOR } from './view.js';
import { load, save, fresh } from './store.js';
import { describe, REQUEST } from './describe.js';
import { poster } from './share.js';
import { spec, KINDS, mountHint } from './sim/parts.js';
import * as B from './sim/board.js';
import { runOrder, runLab, costs, PLAYABLE, VARIANTS } from './sim/trials.js';
import { SHELF, shelfFor, startOf, example, BREAK, labScene } from './sim/scenes.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const [k, v] of Object.entries(props)) if (k.includes('-') || k === 'role') n.setAttribute(k, v);
  n.append(...kids.flat().filter((k) => k != null && k !== false));
  return n;
};
const btn = (text, onclick, className = 'mini', more = {}) => el('button', { type: 'button', textContent: text, onclick, className, ...more });
const json = async (f) => {
  const r = await fetch(`data/${f}.json`);
  if (!r.ok) throw new Error(`${f}.json ${r.status}`);
  return r.json();
};

// 棚の分類は、任せる仕事の言葉で見せる
const GROUP = {
  計算機: '動かす', 配信: '返事をする', 名前と証明書: '名乗る', アプリ: '受け付ける',
  永続化: '残す', データベース: '台帳に残す', 定時処理: '時刻に動かす',
};
const LENS = { request: '通信', host: '実行場所', grant: '権限' };
const LAB_NAME = { A: '店内の機械', B: '機械を借りる（EC2）', C: '配信を任せる' };

let PARTS, ORDERS, LAB, ANSWERS, NOTICE;
const D = load();
let S;                    // いまの盤面
let undo = [];
let exp = null;           // わざと壊す実験。{ backup, wrong }
let result = null, stale = false, hint = 0, playing = null, shelfTab = null, logAt = -1;
const ui = { selected: null, expanded: null, lens: 'request', linkKind: null, linkFrom: null, candidates: null, pulse: null };
let view;

const orderOf = (id) => ORDERS.find((o) => o.id === id);
const nameOf = (i) => PARTS.get(i.part).label + (i.tag ? `（${i.tag}）` : '');
const wide = () => innerWidth > 760;

// ---- 保存と読み出し ----
function openBoard() {
  if (D.lab.on) return (D.lab.boards[D.lab.variant] ||= labScene(D.lab.variant));
  if (!D.boards[D.order]) {
    D.starts[D.order] ||= startOf(D.order, D.delivered[prevOf(D.order)]);
    D.boards[D.order] = B.clone(D.starts[D.order]);
  }
  return D.boards[D.order];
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
  undo.push(before);
  if (undo.length > 60) undo.shift();
  stopPlay(); closeResult(); stale = true;
  keep(); render();
  return r;
}
function goBack() {
  if (!undo.length) return;
  stopPlay(); cancelModes(); closeResult(); stale = true;
  S = undo.pop();
  if (ui.selected && !S.inst[ui.selected]) deselect();
  keep(); render();
}
function enter() {
  stopPlay(); cancelModes(); closeResult();
  exp = null; undo = []; logAt = -1; result = null;
  S = openBoard();
  Object.assign(ui, { selected: null, expanded: null });
  shelfTab = null;
  save(D); render();
  view.reveal(B.list(S).filter((i) => i.pos).map((i) => i.id));
  event(D.lab.on ? `比較 ${D.lab.variant}　${LAB_NAME[D.lab.variant]}` : 'RUNを押すと、今の机のまま試験します');
}

// ---- 描画 ----
function render() {
  if (ui.expanded && !S.inst[ui.expanded]) ui.expanded = null;
  let expanded = ui.expanded;
  if (ui.lens === 'host' && !expanded) expanded = B.list(S).find((i) => spec(i.part).machine)?.id || null;
  view.update(S, { ...ui, expanded, focusLinks: focusLinks() });
  const n = D.lab.on ? `比較 ${D.lab.variant}` : `${D.order} / ${ORDERS.filter((o) => o.chapter === orderOf(D.order).chapter).length}`;
  $('order').replaceChildren(n, el('small', { textContent: D.lab.on ? '写真配信' : orderOf(D.order).title }));
  $('order').setAttribute('aria-label', `${n}　注文の全文と検収条件を開く`);
  $('undo').disabled = !undo.length;
  $('lens').textContent = `表示：${LENS[ui.lens]}`;
  drawInspector();
  drawShelf();
}
function focusLinks() {
  if (!ui.selected || playing) return null;
  const mine = S.links.filter((l) => l.from === ui.selected || l.to === ui.selected);
  return mine.length && S.inst[ui.selected]?.host ? new Set(mine.map((l) => l.id)) : null;
}
function portsOf(i) {
  // 受付ロジックが外へ線を出すのは、データベースを使うときだけ
  return i.part === 'app' && i.cfg.store !== 'db' ? [] : spec(i.part).out || [];
}
function decorate(L) {
  const out = [];
  const put = (id, dx, dy, e, more = {}) => out.push({ id, dx, dy, el: e, ...more });
  for (const [id, p] of L.pos) {
    const i = S.inst[id], stack = B.subtree(S, id), open = L.tray?.root === id;
    const k = el('button', { type: 'button', className: 'key', tabIndex: 0, 'aria-label': `${nameOf(i)}${stack.length > 1 && i.pos ? `、${stack.length - 1}個を載せている` : ''}`, onclick: () => tap(id) });
    k.dataset.key = id;
    k.style.pointerEvents = 'none';
    put(id, 0, 0, k, { size: 0.96 });
    if (i.pos && stack.length > 1 && !open) put(id, 0.44, -0.42, el('span', { className: 'chip mid count', textContent: `${stack.length}枚`, title: '載っている枚数' }));
    if (i.tag) put(id, 0, -0.34, el('span', { className: 'chip mid', textContent: i.tag }));
    if (ui.lens === 'grant') {
      (spec(i.part).cfg || []).filter((c) => c.grant).forEach((c, n) => {
        const v = i.cfg[c.key], t = c.options.find((o) => o[0] === v)[1];
        const wideOpen = v === 'all' || v === 'any' || (c.key === 'public' && v === 'on');
        put(id, 0, -0.32 + n * 0.24, el('span', { className: `chip mid grant${wideOpen ? ' open' : ''}`, textContent: `${c.label.replace(/（.*/, '')}：${t}` }));
      });
    }
    if (ui.lens !== 'request' || ui.carry || playing) continue;
    portsOf(i).forEach((kind) => {
      const linked = S.links.some((l) => l.from === id && l.kind === kind);
      if (linked && ui.selected !== id && !(ui.linkFrom === id && ui.linkKind === kind)) return;
      const b = el('button', { type: 'button', className: `port ${kind}`, title: `${KINDS[kind].name}の線を引く`, 'aria-label': `${nameOf(i)}から${KINDS[kind].name}の線を引く`, 'aria-pressed': ui.linkFrom === id && ui.linkKind === kind });
      b.dataset.key = `${id}:${kind}`;
      portDrag(b, id, kind, p);
      put(id, kind === 'request' ? 0.55 : 0.2, kind === 'request' ? 0 : 0.6, b);
    });
  }
  return out;
}

// ---- 配線 ----
function startLink(id, kind) {
  cancelModes();
  const c = B.linkTargets(S, kind, id);
  Object.assign(ui, { linkFrom: id, linkKind: kind, candidates: new Set(c.map((x) => x.id)) });
  if (!wide()) $('inspector').hidden = true;
  render();
  say(c.length ? `${nameOf(S.inst[id])}から${KINDS[kind].name}の線。つなぐ相手を選ぶ（空いた所で取消）` : 'つなげる相手がまだ盤にありません', !c.length);
}
function finishLink(id) {
  const { linkFrom: from, linkKind: kind } = ui;
  const collapsed = S.inst[id].pos && view.L.tray?.root !== id;
  const pool = (collapsed ? B.subtree(S, id) : [S.inst[id]]).filter((i) => ui.candidates.has(i.id));
  let to = pool.find((i) => i.id === id) || (pool.length === 1 && pool[0]);
  if (!to && pool.length > 1) { ui.expanded = id; render(); say('この中のどれにつなぎますか'); return; }
  if (!to) { say(B.canLink(S, kind, from, id).why, true); return; }
  cancelModes();
  change((s) => B.link(s, kind, from, to.id));
  event(`${nameOf(S.inst[from])}と${nameOf(to)}をつないだ`);
}
function portDrag(b, id, kind, from) {
  let start = null, moved = false;
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    start = [e.clientX, e.clientY]; moved = false;
    const again = ui.linkFrom === id && ui.linkKind === kind;
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - start[0], ev.clientY - start[1]) < 6) return;
      if (!moved) { moved = true; startLink(id, kind); }
      view.linkDrag = [from, view.toBoard(...view.local(ev))];
      view.route(); view.draw();
    };
    const up = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      view.linkDrag = null;
      if (!moved) { if (again) { cancelModes(); render(); } else startLink(id, kind); return; }
      const hit = ev.type === 'pointerup' && view.hit(...view.local(ev));
      if (hit && hit !== id) finishLink(hit); else { cancelModes(); render(); }
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
  b.addEventListener('click', (e) => { if (e.detail === 0) startLink(id, kind); });   // キーボードから
}

// ---- 選ぶ・置く ----
function cancelModes() {
  Object.assign(ui, { linkKind: null, linkFrom: null, candidates: null });
  if (ui.carry) { ui.carry = null; view.setCarry(null); }
  hush();
}
const isStack = (id) => B.childrenOf(S, id).length > 0;
function select(id, focus = true) {
  const root = B.rootOf(S, id);
  ui.selected = id;
  ui.expanded = isStack(root.id) ? root.id : null;
  if (!wide()) { closeResult(); $('shelf').hidden = true; }
  render();
  if (focus) bringIn(view.L.tray ? [id, ...view.L.tray.at.keys()] : [id]);
}
function deselect() { ui.selected = null; ui.expanded = null; $('inspector').hidden = true; }
function bringIn(ids) {
  const r = !$('inspector').hidden, l = !$('result').hidden;
  view.reveal(ids, wide()
    ? { l: l ? 370 : 0, r: r ? 336 : 0, t: 0, b: $('shelf').hidden ? 0 : $('shelf').offsetHeight }
    : { l: 0, r: 0, t: 0, b: r || l ? view.H * 0.53 : $('shelf').hidden ? 0 : $('shelf').offsetHeight });
}
function tap(id, info) {
  if (ui.carry) { if (info) dropCarry(info.target); return; }
  if (ui.linkKind) { if (id) finishLink(id); else { cancelModes(); render(); } return; }
  if (id) { stopPlay(); select(id); } else if (ui.selected || ui.expanded) { deselect(); render(); }
}
function startCarry(part, id = null) {
  cancelModes();
  const now = id && S.inst[id].pos;
  const near = [view.center[0], view.center[1] - (wide() ? 0.5 : 1)];
  const c = now ? { col: now[0], row: now[1] } : B.freeCell(S, near.map(Math.floor));
  ui.carry = { part, id, target: { col: c.col, row: c.row } };
  if (!wide()) $('inspector').hidden = true;
  render();
  view.setCarry(ui.carry);
}
function dropCarry(target) {
  if (!target) return;
  const { part, id } = ui.carry, r = B.canPlace(S, part, target, id);
  if (!r.ok) { say(r.why, true); return; }
  cancelModes();
  putDown(part, target, id);
}
function putDown(part, target, id) {
  const r = change((s) => B.place(s, part, target, id));
  if (!r.ok) { render(); return; }
  if (r.host) event(`${PARTS.get(part).label}を${nameOf(S.inst[r.host])}に載せた`);
  select(r.id);
}
function onDrop(good, raw) {
  hush();
  const shelf = $('shelf').getBoundingClientRect(), e = raw.last;
  const back = !$('shelf').hidden && e && e.clientY > shelf.top && e.clientY < shelf.bottom;
  if (back) { if (raw.id) putAway(raw.id); else render(); return; }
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
  if (!i || (ui.linkKind && !wide())) { box.hidden = true; return; }
  const p = PARTS.get(i.part), order = D.lab.on ? 1 : +D.order, act = document.activeElement?.dataset?.act;
  const host = i.host && S.inst[i.host];
  const m = spec(i.part).mount;
  const kids = B.childrenOf(S, i.id);
  const act2 = (b, k) => { b.dataset.act = k; return b; };
  const body = [
    el('div', { className: 'head' },
      el('button', { type: 'button', title: '絵を大きく見る', onclick: () => enlarge(i.id) }, el('img', { src: p.texture, alt: '' })),
      el('div', {}, el('h2', { textContent: p.name }),
        el('p', { className: 'sub', textContent: i.tag || p.group }),
        spec(i.part).machine && el('p', { className: 'sub', textContent: '住所 192.168.0.10' })),
      btn('×', () => { deselect(); render(); }, 'close', { 'aria-label': '小窓を閉じる' })),
    el('p', { className: 'lesson', textContent: p.lesson }),
    m && el('p', { className: host ? 'sub' : 'ng-text', textContent: host ? `実行場所：${nameOf(host)}` : `まだ動いていません。${mountHint(i.part)}` }),
    kids.length ? el('p', { className: 'sub', textContent: `載っているもの：${kids.map(nameOf).join('、')}` }) : null,
  ];
  for (const c of (spec(i.part).cfg || []).filter((x) => x.since <= order)) {
    body.push(el('h3', { textContent: c.label }), el('div', { className: 'seg', role: 'group', 'aria-label': c.label },
      c.options.map(([v, t]) => act2(btn(t, () => { if (i.cfg[c.key] !== v) change((s) => { s.inst[i.id].cfg[c.key] = v; }); }, '', { 'aria-pressed': i.cfg[c.key] === v }), `${c.key}:${v}`))));
  }
  const outs = S.links.filter((l) => l.from === i.id), ins = S.links.filter((l) => l.to === i.id);
  const ports = portsOf(i);
  if (outs.length || ins.length || ports.length) {
    body.push(el('h3', { textContent: 'つながり' }), el('ul', { className: 'wires' },
      outs.map((l) => el('li', {}, el('span', { className: `dot ${l.kind}` }), el('span', { textContent: `${nameOf(S.inst[l.to])}${KINDS[l.kind].verb}` }),
        btn('外す', () => change((s) => B.unlink(s, l.id)), 'mini', { 'aria-label': `${nameOf(S.inst[l.to])}への線を外す` }))),
      ins.map((l) => el('li', {}, el('span', { className: `dot ${l.kind}` }), el('span', { className: 'sub', textContent: `${nameOf(S.inst[l.from])}から来る` })))),
    el('div', { className: 'seg' }, ports.map((k) => act2(btn(`${KINDS[k].name}の線を引く`, () => startLink(i.id, k), ''), `link:${k}`))));
  }
  if (ui.linkFrom === i.id) {
    body.push(el('h3', { textContent: 'つなぐ相手' }), el('div', { className: 'seg' }, [...ui.candidates].map((c) => btn(nameOf(S.inst[c]), () => {
      const { linkKind: k } = ui; cancelModes(); change((s) => B.link(s, k, i.id, c));
    }, ''))));
  }
  body.push(el('div', { className: 'row' }, btn('動かす', () => startCarry(i.part, i.id)), !i.locked && btn('棚に戻す', () => putAway(i.id))));
  const top = box.dataset.id === i.id ? box.scrollTop : 0;
  box.dataset.id = i.id;
  box.replaceChildren(...body.filter(Boolean));
  box.hidden = false;
  box.scrollTop = top;
  if (act) box.querySelector(`[data-act="${act}"]`)?.focus({ preventScroll: true });
}
function enlarge(id) {
  const p = PARTS.get(S.inst[id].part);
  dialog(el('img', { className: 'big', src: p.texture, alt: '' }), el('h2', { textContent: p.name }), el('p', { textContent: p.lesson }));
}

// ---- 部品棚 ----
function drawShelf() {
  const box = $('shelf');
  $('shelfBtn').setAttribute('aria-expanded', !box.hidden);
  if (box.hidden) return;
  if (D.lab.on) { box.replaceChildren(el('div', { className: 'goods' }, el('p', { textContent: 'この比較では部品を足しません。盤の部品を押して、設定を変えて試します。' }))); return; }
  const opened = D.tried[D.order], ids = opened ? shelfFor(D.order) : shelfFor(prevOf(D.order) || '00');
  const note = !opened && el('p', {}, 'この注文の部品は、一度RUNで試すと並びます。　', btn('先に並べる', () => { D.tried[D.order] = true; save(D); render(); }));
  const groups = [...new Set(ids.map((i) => PARTS.get(i).group))];
  const news = new Set(opened ? SHELF[D.order].map((i) => PARTS.get(i).group) : []);
  if (!groups.includes(shelfTab)) shelfTab = groups.find((g) => news.has(g)) || groups[0];
  const scroll = box.querySelector('.goods')?.scrollLeft || 0;
  box.replaceChildren(...[
    groups.length && el('div', { className: 'tabs' }, groups.map((g) => btn(GROUP[g] || g, () => { shelfTab = g; drawShelf(); }, news.has(g) ? 'new' : '', { 'aria-pressed': g === shelfTab }))),
    el('div', { className: 'goods' }, ids.filter((i) => PARTS.get(i).group === shelfTab).map(good), note),
  ].filter(Boolean));
  box.querySelector('.goods').scrollLeft = scroll;
}
function good(part) {
  const p = PARTS.get(part);
  const b = el('button', { type: 'button', title: `${p.name}。${mountHint(part)}`, 'aria-label': `${p.name}を取る` }, el('img', { src: p.texture, alt: '' }));
  let dragged = false;
  b.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    dragged = false;
    const move = (m) => {
      if (m.pointerId !== e.pointerId || Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 6) return;
      end(); dragged = true;
      b.setPointerCapture(m.pointerId);
      cancelModes();
      view.grab(part, null, m);
    };
    const end = () => ['pointermove', 'pointerup', 'pointercancel'].forEach((t, i) => removeEventListener(t, i ? end : move));
    ['pointermove', 'pointerup', 'pointercancel'].forEach((t, i) => addEventListener(t, i ? end : move));
  });
  b.addEventListener('click', () => { if (!dragged) startCarry(part); dragged = false; });
  return b;
}
function toggleShelf(open = $('shelf').hidden) {
  $('shelf').hidden = !open;
  $('history').hidden = true;
  $('event').setAttribute('aria-expanded', 'false');
  if (!wide()) closeResult();
  drawShelf();
}

// ---- 試験 ----
async function run() {
  if (playing) { playing.skip = true; return; }
  cancelModes(); closeResult(); deselect();
  result = D.lab.on ? runLab(D.lab.variant, S) : runOrder(D.order, S);
  hint = 0; logAt = -1; stale = false;
  const first = !D.lab.on && !D.tried[D.order];
  if (D.lab.on) D.lab.tested[D.lab.variant] = true; else D.tried[D.order] = true;
  save(D);
  await play(result.log);
  if (!result) return;
  if (first) shelfTab = null;
  ui.pulse = null; ui.expanded = null;
  render(); drawResult();
  bringIn(B.list(S).filter((i) => i.pos).map((i) => i.id));
}
async function play(log) {
  const me = (playing = { skip: false, stop: false });
  const alive = () => !me.skip && !me.stop;
  $('run').textContent = 'とばす';
  const wait = (ms) => new Promise((r) => { const t0 = performance.now(); const f = () => (alive() && performance.now() - t0 < ms ? setTimeout(f, 40) : r()); f(); });
  for (let k = 0; k < log.length && alive(); k++) {
    const e = log[k];
    logAt = k; event(e.text, !e.ok && !e.soft, e.clock); drawHistory();
    const links = e.via.map((id) => S.links.find((l) => l.id === id)).filter(Boolean);
    const inside = links.flatMap((l) => [l.from, l.to]).concat(e.at || []).map((i) => S.inst[i]).filter((i) => i?.host);
    const root = inside.length ? B.rootOf(S, inside[0].id).id : ui.expanded;
    const pulse = e.at && S.inst[e.at] ? e.at : null, bad = !e.ok && !e.soft;
    if (root !== ui.expanded || pulse !== ui.pulse || ui.pulseBad !== bad) {
      const opened = root !== ui.expanded;
      Object.assign(ui, { expanded: root, pulse, pulseBad: bad });
      render();
      if (opened) view.reveal([...view.L.pos.keys()]);
    }
    for (const l of links) await view.flow(l.id, { rev: e.rev, bad, color: bad ? COLOR.orange : e.rev ? COLOR.white : COLOR.yellow }, alive);
    await wait(links.length ? 120 : 620);
  }
  if (playing === me) playing = null;
  $('run').textContent = '▶ RUN';
  logAt = log.length - 1;
  if (me.stop) return;
  const last = log.at(-1);
  if (last) event(last.text, !last.ok && !last.soft, last.clock);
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
    const steps = [['起きていること', fail.symptom], ['調べる場所', fail.where], ['関係する部品', fail.part]];
    steps.slice(0, hint).forEach(([t, v]) => body.push(el('div', { className: 'hint' }, el('small', { textContent: t }), v)));
    body.push(el('div', { className: 'row' },
      hint < 3 ? btn(hint ? '次の手がかり' : '手がかりを見る', () => { hint++; drawResult(); }) : fail.id && S.inst[fail.id] && btn(`${nameOf(S.inst[fail.id])}を開く`, () => select(fail.id)),
      !D.lab.on && btn('部品棚を開く', () => toggleShelf(true)),
      btn('履歴を読む', () => showHistory(true))));
  }
  if (D.lab.on) body.push(...labTable());
  if (exp) body.push(el('div', { className: 'row' }, btn('元の机に戻す', endExp, 'go')));
  else if (r.pass && !D.lab.on) body.push(el('div', { className: 'row' }, btn(D.delivered[D.order] ? 'この机で納品し直す' : '納品する', deliver, 'go')));
  box.replaceChildren(...body.filter(Boolean));
  box.hidden = false;
}

// ---- 納品とそのあと ----
function deliver() {
  D.delivered[D.order] = B.clone(S);
  save(D); render(); closeResult();
  afterDelivery();
}
async function afterDelivery() {
  const o = orderOf(D.order), next = PLAYABLE[PLAYABLE.indexOf(D.order) + 1];
  try { ANSWERS ||= (await json('answers')).answers; } catch { ANSWERS = null; }
  const a = ANSWERS?.find((x) => x.id === o.id);
  dialog(
    el('h2', { textContent: `「${o.title}」を納品した` }),
    el('p', { className: 'letter', textContent: o.reflection }),
    a && el('details', {}, el('summary', { textContent: '構成例と別解を見る' }), el('dl', { className: 'answer' }, el('dt', { textContent: '構成例' }), el('dd', { textContent: a.solution }), el('dt', { textContent: '別解' }), el('dd', { textContent: a.alternative }))),
    a && el('h3', { textContent: 'わざと壊して、症状を見る（納品した机は残ります）' }),
    a && el('div', { className: 'seg' }, a.failures.map((f, i) => btn(f.wrong, () => startExp(i, f), ''))),
    el('div', { className: 'row' }, next
      ? btn(`次の注文 ${next} へ`, () => { shut(); goOrder(next); }, 'go')
      : btn('写真配信を比べる', () => { shut(); goLab('A'); }, 'go'),
    btn('この机で続ける', shut, 'line')),
    !next && el('p', { className: 'sub', textContent: '注文06以降は準備中です。' }),
  );
}
function startExp(i, f) {
  shut();
  exp = { backup: B.clone(D.delivered[D.order]), wrong: f.wrong };
  S = B.clone(D.delivered[D.order]);
  BREAK[D.order][i](S);
  undo = [];
  render();
  run();
}
function endExp() {
  if (!exp) return;
  S = exp.backup; exp = null; undo = []; stale = true;
  closeResult(); keep(); render();
  event('納品した机に戻した');
}

function goOrder(o) {
  D.lab.on = false; D.order = o;
  enter(); orderDialog();
}
function goLab(v) {
  D.lab.on = true; D.lab.variant = v;
  enter(); labIntro();
}

// ---- 注文の手紙 ----
function orderDialog() {
  if (D.lab.on) { labIntro(true); return; }
  const o = orderOf(D.order);
  dialog(
    el('h2', { textContent: `注文${o.id}　${o.title}` }),
    el('div', { className: 'letter' }, el('p', { textContent: o.message }), el('footer', { textContent: o.client })),
    el('h3', { textContent: '試験' }), el('p', { textContent: o.trial }),
    el('h3', { textContent: '検収条件' }), el('ul', { className: 'crit' }, o.criteria.map((c) => el('li', { textContent: c }))),
    el('div', { className: 'row' }, btn('作業台へ', shut, 'go'),
      D.delivered[o.id] && btn('納品後の記録', () => { shut(); afterDelivery(); }, 'line'),
      btn('この注文を最初からやり直す', () => {
        shut();
        if (exp) endExp();
        change(() => { S = B.clone(D.starts[D.order]); }); deselect(); render();
        event('注文の始まりの状態に戻した。「戻す」で取り消せます');
      }, 'line')),
    el('details', {}, el('summary', { textContent: '注文の一覧' }), orderList()), copyright());
}
function orderList() {
  const item = (o) => {
    if (!PLAYABLE.includes(o.id)) return el('div', {}, `${o.id}　${o.title}`, el('span', { textContent: '準備中' }));
    const ready = o.id === '01' || D.delivered[prevOf(o.id)];
    const state = D.delivered[o.id] ? '納品済' : D.boards[o.id] ? '作業中' : ready ? '' : '構成例から始める';
    return el('button', { type: 'button', 'aria-current': !D.lab.on && o.id === D.order, onclick: () => {
      shut();
      if (!ready) D.starts[o.id] ||= startOf(o.id, example(prevOf(o.id)));
      goOrder(o.id);
    } }, `${o.id}　${o.title}`, el('span', { textContent: state }));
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
      '。オリジナルの文章・図版・データに適用します（第三者の権利とプログラムを除く）。範囲は', a('LICENSE', 'https://github.com/TOFU77/Cloud_building_blocks/blob/main/LICENSE'), 'に記しています。'));
}
function copyright() {
  return el('div', { className: 'copy' }, credit(),
    ...noticeBody(),
    el('p', {}, '性能や費用の数値、店や住所は教材のための架空のものです。実際の設計や見積もりには、各サービスの公式資料をご確認ください。内容の正確性や継続的な提供は保証していません。'),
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
    el('div', { className: 'letter' }, el('p', { textContent: LAB.message }), el('footer', { textContent: '町の写真館' })),
    el('p', { textContent: '3案をそれぞれRUNで試すと、比較表が埋まります。C案は設定が足りず、そのままでは写真が届きません。' }),
    el('div', { className: 'row' }, VARIANTS.map((v) => btn(`${v}　${LAB_NAME[v]}`, () => { shut(); D.lab.variant = v; D.lab.on = true; enter(); }, v === D.lab.variant ? 'go' : 'line'))),
    el('h3', { textContent: '注文の一覧' }), orderList(), copyright());
}
function labTable() {
  const rows = costs(LAB, D.lab.unit);
  const t = el('table', { className: 'cost' },
    el('thead', {}, el('tr', {}, ['案', '通常の月', '集中の月', '10秒の滞留'].map((h) => el('th', { textContent: h, scope: 'col' })))),
    el('tbody', {}, VARIANTS.map((v, i) => {
      const r = rows[i], seen = D.lab.tested[v];
      return el('tr', { className: v === D.lab.variant ? 'cur' : '' }, el('td', { textContent: `${v} ${LAB_NAME[v].replace(/（.*/, '')}` }),
        el('td', { className: seen ? (r.normal.points <= 25 ? 'fine' : 'over') : '', textContent: seen ? `${r.normal.points}点` : '未試験' }),
        el('td', { textContent: seen ? `${r.busy.points}点` : '' }),
        el('td', { className: seen && r.busy.backlog ? 'over' : '', textContent: seen ? `${r.busy.backlog.toLocaleString()}件` : '' }));
    })));
  const out = el('span', { textContent: `保守1時間あたり ${D.lab.unit}点` });
  const range = el('input', { type: 'range', min: 0, max: 10, step: 1, value: D.lab.unit, 'aria-label': '保守1時間あたりの点', oninput: (e) => {
    D.lab.unit = +e.target.value; save(D);
    wrap.querySelector('table').replaceWith(labTable()[0].querySelector('table'));
    out.textContent = `保守1時間あたり ${D.lab.unit}点`;
  } });
  const wrap = el('div', {}, el('h3', { textContent: '写真配信だけの月の費用と、混雑した10秒' }), t, el('label', {}, out, range),
    el('p', { className: 'sub', textContent: '通常の月を25点以内に収めるのは任意の目標です。超えても、動くかどうかとは別に扱います。数値は架空です。' }),
    el('div', { className: 'row' }, VARIANTS.filter((v) => v !== D.lab.variant).map((v) => btn(`${v}案へ`, () => { D.lab.variant = v; enter(); }))));
  return [wrap];
}

// ---- AIに解説してもらうための画像 ----
async function makePoster() {
  await view.ready(B.list(S).map((i) => i.part));
  const machine = B.list(S).find((i) => spec(i.part).machine && isStack(i.id))?.id || null;
  const chips = B.list(S).filter((i) => i.tag).map((i) => [i.id, i.tag]);
  const board = view.snapshot(S, { selected: null, expanded: machine, lens: 'request' }, chips);
  render();
  const o = orderOf(D.order);
  return poster({
    board, ...describe(S, { names: PARTS, order: D.lab.on ? 1 : +D.order }),
    title: D.lab.on ? `${LAB.title}　${D.lab.variant}案 ${LAB_NAME[D.lab.variant]}` : `注文${o.id} ${o.title}`,
    message: D.lab.on ? LAB.message : o.message,
    checks: result && !stale ? result.checks.map((c) => `${c.ok ? '○' : '×'} ${c.label}（結果：${c.got}）`) : [],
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
function say(text, bad = false) { const h = $('hover'); h.textContent = text; h.className = bad ? 'bad' : ''; h.hidden = false; }
function hush() { $('hover').hidden = true; }
function event(text, bad = false, clock = '') { const e = $('event'); e.textContent = (clock ? `${clock}　` : '') + text; e.className = `event${bad ? ' bad' : ''}`; }
function drawHistory() {
  const box = $('history');
  if (box.hidden) return;
  const log = result?.log || [];
  box.replaceChildren(el('div', { className: 'histhead' }, el('h3', { textContent: 'イベント履歴' }), el('div', { className: 'row', style: 'margin:0' },
    log.length && !playing && !stale ? btn('もう一度流す', async () => { const r = result; closeResult(); deselect(); await play(r.log); if (result) { ui.pulse = null; render(); drawResult(); } }) : '',
    btn('×', () => showHistory(false), 'close', { 'aria-label': '履歴を閉じる' }))),
  log.length ? el('ol', {}, log.map((e, k) => el('li', { className: `${!e.ok && !e.soft ? 'bad' : ''}${k === logAt ? ' now' : ''}` }, el('time', { textContent: e.clock }),
    btn(e.text, () => { const l = S.links.find((x) => x.id === e.via[0]); const id = e.at || (l && (e.rev ? l.from : l.to)); if (id && S.inst[id] && !playing) { logAt = k; select(id); drawHistory(); } }, '')))) : el('p', { className: 'sub', textContent: '試験をすると、起きたことがここに残ります。' }));
  box.querySelector('.now')?.scrollIntoView({ block: 'nearest' });
}
function showHistory(on) {
  $('history').hidden = !on;
  $('event').setAttribute('aria-expanded', on);
  if (on) { $('shelf').hidden = true; $('shelfBtn').setAttribute('aria-expanded', 'false'); if (!wide()) { closeResult(); $('inspector').hidden = true; } }
  drawHistory();
}
function dialog(...kids) {
  const d = $('dialog');
  d.replaceChildren(btn('×', shut, 'close', { 'aria-label': '閉じる' }), ...kids.filter(Boolean));
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  (d.querySelector('.go') || d.querySelector('.close')).focus({ preventScroll: true });
}
const shut = () => $('dialog').close();

// ---- 起動 ----
async function boot() {
  const [parts, orders, notice] = await Promise.all([json('parts'), json('orders'), json('notice')]);
  NOTICE = notice;
  PARTS = new Map(parts.map((p) => [p.id, p]));
  ORDERS = orders.orders; LAB = orders.lab;
  if (!PLAYABLE.includes(D.order)) D.order = '01';
  view = new BoardView($('board'), {
    overlay: $('overlay'), decorate, onDrop,
    onTap: tap, onHold: enlarge, canDrag: () => !playing,
    onGrab: () => { closeResult(); $('inspector').hidden = true; if (ui.expanded && ui.expanded === view.drag.id) { ui.expanded = null; } },
    onHover: (c, t) => (c.ok ? say(t?.on || c.host ? `${nameOf(S.inst[c.host])}に載せる` : 'ここに置く') : say(c.why, true)),
    onView: (z) => { $('zoom').textContent = `${Math.round(z * 100)}%`; },
  });
  $('notice').onclick = () => dialog(...noticeBody(true), el('div', { className: 'copy' }, credit()), el('div', { className: 'row' }, btn('作業台へ', shut, 'go')));
  $('ask').onclick = askAI;
  $('run').onclick = run;
  $('undo').onclick = goBack;
  $('order').onclick = orderDialog;
  $('top').onclick = (e) => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); view.setTop(on); };
  $('shelfBtn').onclick = () => toggleShelf();
  $('event').onclick = () => showHistory($('history').hidden);
  $('lens').onclick = () => { const k = Object.keys(LENS); ui.lens = k[(k.indexOf(ui.lens) + 1) % k.length]; cancelModes(); render(); };
  $('plus').onclick = () => view.setZoom(view.zoom * 1.2);
  $('minus').onclick = () => view.setZoom(view.zoom / 1.2);
  $('fit').onclick = () => view.fitAll();
  $('zoom').onclick = () => { view.setZoom(0.85); view.reveal(ui.selected ? [ui.selected] : B.list(S).filter((i) => i.pos).map((i) => i.id)); };
  $('dialog').addEventListener('click', (e) => { if (e.target === e.currentTarget) shut(); });
  addEventListener('keydown', (e) => {
    if (e.key === 'F12' && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); if (!e.repeat) askAI(); return; }
    if ($('dialog').open) return;
    if (e.key === 'Escape') {
      if (view.drag) view.release(true);
      else if (ui.carry || ui.linkKind) { cancelModes(); render(); }
      else if (!$('history').hidden) showHistory(false);
      else if (ui.selected) { deselect(); render(); }
      else if (!$('result').hidden) closeResult();
      else if (!$('shelf').hidden) toggleShelf(false);
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); goBack(); }
    else if (ui.carry) {
      const v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], t = ui.carry.target;
      if (v && B.inBoard(t.col + v[0], t.row + v[1])) {
        e.preventDefault();
        ui.carry.target = { col: t.col + v[0], row: t.row + v[1] };
        view.setCarry(ui.carry);
      } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); dropCarry(t); }
    }
  }, true);
  S = openBoard();
  enter();
  if (!D.lab.on && !D.tried[D.order]) orderDialog();
}
boot().catch((e) => {
  console.error(e);
  document.getElementById('board').append(Object.assign(document.createElement('p'), { style: 'padding:24px;position:relative', textContent: '作業台を開けませんでした。通信か、WebGLに対応したブラウザかを確かめて、開き直してください。' }));
});
