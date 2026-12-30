// 盤面の状態と操作。描画にも試験にも依存しない。
//   inst[id] = { id, part, pos:左上の[列,行] | null, host: 載せ先のid | null, cfg, tag, locked }
//   links[]  = { id, kind, from, to }
import { SPEC, spec, defaults, mountHint, KINDS, sizeOf } from './parts.js';

export const COLS = 28, ROWS = 16;

export const empty = () => ({ seq: 0, inst: {}, links: [] });
export const clone = (s) => JSON.parse(JSON.stringify(s));
// 前の版で保存した盤面に、あとから増えた設定項目を補い、大きくなった部品の重なりをほどく
export function complete(s) {
  for (const i of Object.values(s.inst)) i.cfg = { ...defaults(i.part), ...i.cfg };
  return spread(s);
}
export const list = (s) => Object.values(s.inst);
export const childrenOf = (s, id) => list(s).filter((i) => i.host === id);

export function subtree(s, id) {
  const out = [s.inst[id]];
  for (const c of childrenOf(s, id)) out.push(...subtree(s, c.id));
  return out;
}
export function rootOf(s, id) {
  let i = s.inst[id];
  while (i && i.host) i = s.inst[i.host];
  return i;
}
// 盤に置いた部品が占める範囲
export const area = (i) => ({ x: i.pos[0], y: i.pos[1], w: sizeOf(i.part), h: sizeOf(i.part) });
export const hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const under = (s, col, row, n, but = null) => list(s).filter((i) => i.pos && i.id !== but && hits(area(i), { x: col, y: row, w: n, h: n }));
export const at = (s, col, row) => under(s, col, row, 1)[0];
export const inBoard = (col, row, n = 1) => col >= 0 && row >= 0 && col + n <= COLS && row + n <= ROWS;
function spread(s) {
  for (const i of list(s)) if (i.pos && sizeOf(i.part) > 1) {
    const [col, row] = i.pos, n = sizeOf(i.part);
    if (inBoard(col, row, n) && !under(s, col, row, n, i.id).length) continue;
    const c = freeCell(s, i.pos, () => false, n, i.id);
    if (c) i.pos = [c.col, c.row];
  }
  return s;
}

export function add(s, part, opt = {}) {
  const id = `${part}-${++s.seq}`, n = sizeOf(part);
  // 指定の場所がふさがっていれば、いちばん近い空きに置く
  if (opt.pos && (!inBoard(...opt.pos, n) || under(s, ...opt.pos, n).length)) {
    const c = freeCell(s, opt.pos, () => false, n);
    if (c) opt = { ...opt, pos: [c.col, c.row] };
  }
  s.inst[id] = {
    id, part, pos: opt.pos || null, host: opt.host || null,
    cfg: { ...defaults(part), ...opt.cfg },
    ...(opt.tag && { tag: opt.tag }), ...(opt.locked && { locked: true }),
  };
  return id;
}

// 落とした先のかたまりの中で、その部品を受け入れる載せ先を探す
export function findHost(s, part, targetId, movingId = null) {
  const banned = movingId ? new Set(subtree(s, movingId).map((i) => i.id)) : new Set();
  const ok = (i) => !banned.has(i.id) && (spec(i.part).accepts || []).includes(part);
  const t = s.inst[targetId];
  if (!t || banned.has(targetId)) return { ok: false, why: '自分の上には載せられません' };
  // 触れた部品から下へ、なければ同じ機械の全体から探す
  const pool = [...subtree(s, targetId), ...subtree(s, rootOf(s, targetId).id)];
  const host = pool.find(ok);
  if (!host) {
    const need = SPEC[part]?.mount;
    return { ok: false, why: need && spec(rootOf(s, targetId).part).machine ? `先に土台が要ります。${mountHint(part)}` : 'ここには載りません' };
  }
  if (childrenOf(s, host.id).some((c) => c.part === part && c.id !== movingId)) return { ok: false, why: '同じ部品がもう載っています' };
  return { ok: true, host: host.id };
}

// 置けるかどうか。target は { col, row } か { on: id }
export function canPlace(s, part, target, movingId = null) {
  if (target.on) return findHost(s, part, target.on, movingId);
  const { col, row } = target, n = sizeOf(part);
  if (!inBoard(col, row, n)) return { ok: false, why: '盤の外です' };
  const tries = under(s, col, row, n, movingId).map((o) => findHost(s, part, o.id, movingId));
  return tries.find((r) => r.ok) || (n > 1 && tries.length ? { ok: false, why: 'ほかの部品と重なります' } : tries[0]) || { ok: true };
}

export function place(s, part, target, movingId = null) {
  const r = canPlace(s, part, target, movingId);
  if (!r.ok) return r;
  const pos = r.host ? null : [target.col, target.row];
  let id = movingId;
  if (id) {
    if (s.inst[id].host !== (r.host || null)) subtree(s, id).forEach((i) => delete i.tray);   // 載せ替えたら、広げる場所は決め直す
    Object.assign(s.inst[id], { pos, host: r.host || null });
  }
  else id = add(s, part, { pos, host: r.host });
  return { ok: true, id, host: r.host };
}

export function remove(s, id) {
  const gone = subtree(s, id);
  if (gone.some((i) => i.locked)) return false;
  const ids = new Set(gone.map((i) => i.id));
  ids.forEach((i) => delete s.inst[i]);
  s.links = s.links.filter((l) => !ids.has(l.from) && !ids.has(l.to));
  return true;
}

// 弾くのは、端子の種類か向きが合わない場合だけ。つながってから起きる故障は試験で見せる
export function canLink(s, kind, from, to) {
  const a = s.inst[from], b = s.inst[to];
  if (!a || !b || from === to) return { ok: false, why: '自分自身にはつなげません' };
  if (!(spec(a.part).out || []).includes(kind)) return { ok: false, why: `この部品から${KINDS[kind].name}の線は出せません` };
  if (!(spec(b.part).in || []).includes(kind)) {
    const why = b.part === 'linux' ? 'Linuxは通信の中継点ではありません。機械か、返事をするソフトへつなぎます'
      : b.part === 'disk' ? 'ディスクは通信に返事をしません。読むソフトから「物」の線を引きます'
      : b.part === 'backup' && kind === 'request' ? 'Backupは、毎晩決まった時刻に自分から動きます。動かすための線は要りません'
      : b.part === 'fluent' && kind === 'request' ? 'Fluent Bitは、機械が動いている間、記録を送り続けます。動かすための線は要りません'
      : `相手に${KINDS[kind].name}の受け口がありません`;
    return { ok: false, why };
  }
  if (s.links.some((l) => l.kind === kind && l.from === from && l.to === to)) return { ok: false, why: 'もうつながっています' };
  return { ok: true };
}
export function link(s, kind, from, to) {
  const r = canLink(s, kind, from, to);
  if (!r.ok) return r;
  const id = `w${++s.seq}`;
  s.links.push({ id, kind, from, to });
  return { ok: true, id };
}
export const unlink = (s, id) => { s.links = s.links.filter((l) => l.id !== id); };

export function linkTargets(s, kind, from) {
  return list(s).filter((i) => canLink(s, kind, from, i.id).ok);
}

// n マス四方が空いている、いちばん近い場所
export function freeCell(s, near = [4, 3], taken = () => false, n = 1, but = null) {
  let best = null;
  for (let row = 0; row + n <= ROWS; row++) for (let col = 0; col + n <= COLS; col++) {
    if (under(s, col, row, n, but).length || taken(col, row)) continue;
    const d = Math.hypot(col - near[0], row - near[1]);
    if (!best || d < best.d) best = { d, col, row };
  }
  return best;
}
