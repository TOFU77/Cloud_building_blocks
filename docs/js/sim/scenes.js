// 注文の始まりの盤面、構成例、わざと壊す実験
import { empty, clone, complete, add, area, freeCell, hits, link, list, unlink } from './board.js';
import { arrange } from '../layout.js';
import { sizeOf } from './parts.js';
import { LATER as BASIC } from './later.js';
import { MOVE, desk } from './move.js';
import { EXTRA } from './extra.js';
import { layShop } from './base.js';
import { setStore } from './store.js';
import { flow } from './flow.js';

const LATER = { ...BASIC, ...MOVE, ...EXTRA };
// 棚は章ごと。応用編は一つの注文ごとに閉じている
export const chapter = (o) => (o[0] === 'E' ? o : o[0] === 'M' ? 'M' : '');

const one = (s, ...parts) => list(s).find((i) => parts.includes(i.part));
const all = (s, ...parts) => list(s).filter((i) => parts.includes(i.part));

// その注文で棚に並ぶ部品。別解の部品も同じときに開く
export const SHELF = {
  '01': ['linux', 'nginx', 'apache'],
  '02': ['resolver'],
  '03': ['certbot', 'cert', 'cron'],
  '04': ['python', 'fastapi', 'uvicorn', 'node', 'express', 'app'],
  '05': ['postgres', 'mysql', 'backup', 'disk'],
  ...Object.fromEntries(Object.entries(LATER).map(([o, x]) => [o, x.shelf])),
};
export function shelfFor(order) {
  return [...new Set(Object.keys(SHELF).sort().filter((o) => o <= order && chapter(o) === chapter(order)).flatMap((o) => SHELF[o]))];
}

function free(s, col, row) {
  while (list(s).some((i) => i.pos && i.pos[0] === col && i.pos[1] === row)) col++;
  return [col, row];
}

// 前の注文の納品物を複製し、その日に届く物を足す
export function startOf(order, delivered) {
  if (order === '01') {
    const s = empty();
    add(s, 'webui', { pos: [1, 2], locked: true });
    add(s, 'server', { pos: [4, 2], locked: true });
    add(s, 'disk', { pos: [4, 5], tag: '写真入り', locked: true });
    return s;
  }
  if (order === 'M01') return desk();
  if (EXTRA[order]) { const x = empty(); EXTRA[order].start(x); return x; }
  const s = complete(clone(delivered));
  if (order === '03') add(s, 'ca', { pos: free(s, 7, 2), locked: true });
  if (order === '05') add(s, 'disk', { pos: free(s, 7, 5), tag: '別媒体', locked: true });
  LATER[order]?.start?.(s);
  return aside(s, delivered);
}
// 届いた物が、広げてある機械の中身に重ならないように、近くの空きへよける
function aside(s, old) {
  const fresh = list(s).filter((i) => i.pos && !old.inst[i.id]);
  if (!fresh.length) return s;
  const { trays } = arrange({ ...s, inst: Object.fromEntries(list(s).filter((i) => old.inst[i.id]).map((i) => [i.id, i])) });
  for (const i of fresh) {
    const n = sizeOf(i.part), over = (x, y) => trays.some((t) => hits({ x, y, w: n, h: n }, t));
    if (!over(...i.pos)) continue;
    const c = freeCell(s, i.pos, over, n, i.id);
    if (c) i.pos = [c.col, c.row];
  }
  return s;
}

// 構成例。alt は検収手引きの別解
export function example(order, alt = false) {
  if (EXTRA[order]) { const x = startOf(order); EXTRA[order].solve(x, alt); return x; }
  if (chapter(order) === 'M') {
    let s = null;
    for (const o of Object.keys(MOVE).sort().filter((x) => x <= order)) { s = startOf(o, s); MOVE[o].solve(s, alt); }
    return flow(s);
  }
  let s = startOf('01');
  const linux = add(s, 'linux', { host: one(s, 'server').id });
  const photos = one(s, 'disk').id;
  const web = add(s, alt ? 'apache' : 'nginx', { host: linux, cfg: { root: 'public' } });
  link(s, 'request', one(s, 'webui').id, alt ? one(s, 'server').id : web);
  link(s, 'data', web, photos);
  if (order >= '02') {
    s = startOf('02', s);
    const d = add(s, 'resolver', { pos: free(s, 1, 5), cfg: { record: alt ? 'cname' : 'a' } });
    link(s, 'request', one(s, 'webui').id, d);
  }
  if (order >= '03') {
    s = startOf('03', s);
    const cert = add(s, 'cert', { host: linux, cfg: { name: 'gallery' } });
    const cb = add(s, 'certbot', { host: linux, cfg: alt ? {} : { renew: 'on', reload: 'on' } });
    if (alt) add(s, 'cron', { host: linux, cfg: { job: 'both' } });
    link(s, 'request', cb, one(s, 'ca').id);
    link(s, 'data', cb, cert);
    link(s, 'data', web, cert);
  }
  if (order >= '04') {
    s = startOf('04', s);
    one(s, 'nginx', 'apache').cfg.api = 'proxy';
    const rt = add(s, alt ? 'node' : 'python', { host: linux, cfg: alt ? { run: 'on' } : {} });
    add(s, alt ? 'express' : 'fastapi', { host: rt });
    add(s, 'app', { host: rt, cfg: { check: 'on' } });
    const wait = alt ? rt : add(s, 'uvicorn', { host: rt, cfg: { run: 'on' } });
    link(s, 'request', web, wait);
  }
  if (order >= '05') {
    s = startOf('05', s);
    const app = one(s, 'app');
    app.cfg.store = 'db';
    const db = add(s, alt ? 'mysql' : 'postgres', { host: linux });
    link(s, 'request', app.id, db);
    link(s, 'data', db, photos);
    const b = add(s, 'backup', { host: linux });
    link(s, 'data', b, db);
    link(s, 'data', b, all(s, 'disk').find((d) => d.tag === '別媒体').id);
  }
  for (const o of Object.keys(BASIC).sort().filter((x) => x <= order)) {
    s = startOf(o, s);
    LATER[o].solve(s, alt);
  }
  return s;
}

// 構成例を、左から右へ読めるように並べた机。注文12は、その人の机をそのまま並べ直す
export const model = (order, start) => EXTRA[order] ? example(order) : flow(order === '12' && start ? clone(start) : example(order));

// answers.json の failures と同じ順。合格した盤面に一つだけ故障を入れる
export const BREAK = {
  '01': [
    (s) => all(s, 'nginx', 'apache').forEach((i) => { i.cfg.root = 'empty'; }),
    (s) => all(s, 'nginx', 'apache').forEach((i) => { i.cfg.root = 'all'; }),
  ],
  '02': [
    (s) => all(s, 'resolver').forEach((i) => { i.cfg.record = 'old'; }),
    (s) => all(s, 'webui').forEach((i) => { i.cfg.dns = 'stale'; }),
  ],
  '03': [
    (s) => all(s, 'cert').forEach((i) => { i.cfg.name = 'other'; }),
    (s) => {
      all(s, 'certbot').forEach((i) => { i.cfg.renew = 'on'; i.cfg.reload = 'off'; });
      all(s, 'cron').forEach((i) => { if (i.cfg.job === 'both') i.cfg.job = 'renew'; });
    },
  ],
  '04': [
    (s) => all(s, 'uvicorn', 'node').forEach((i) => { i.cfg.run = 'off'; }),
    (s) => all(s, 'nginx', 'apache').forEach((i) => { i.cfg.api = 'static'; }),
  ],
  '05': [
    (s) => all(s, 'app').forEach((i) => { i.cfg.store = 'memory'; }),
    (s) => {
      const media = new Set(all(s, 'disk').map((i) => i.id));
      const dbs = new Set(all(s, 'postgres', 'mysql').map((i) => i.id));
      const used = s.links.find((l) => dbs.has(l.from) && media.has(l.to));
      for (const b of all(s, 'backup')) {
        s.links.filter((l) => l.from === b.id && media.has(l.to)).forEach((l) => unlink(s, l.id));
        if (used) link(s, 'data', b.id, used.to);
      }
    },
  ],
};

for (const [o, x] of Object.entries(LATER)) BREAK[o] = x.breaks;

// 写真配信の比較。店のサーバと、その中の基本システムは3案とも同じ。アクセスが集中する写真の配り方だけを、上で替える
export function labScene(v) {
  const s = empty(), { webui, nginx, app } = layShop(s), photos = { tag: '写真入り', locked: true };
  // app から出る線は、店に入った新しい写真を、写真の置き場へ送る道
  if (v === 'A') { const disk = add(s, 'disk', { pos: [19, 10], ...photos }); link(s, 'data', nginx, disk); link(s, 'data', app, disk); }
  if (v === 'B') {
    const ec2 = add(s, 'ec2', { pos: [7, 1], locked: true }), linux = add(s, 'linux', { host: ec2 }), web = add(s, 'nginx', { host: linux, tag: '写真用', cfg: { root: 'public' } });
    Object.assign(s.inst[ec2], { tray: [0, 1] }); Object.assign(s.inst[linux], { tray: [0, 0] }); Object.assign(s.inst[web], { tray: [2, 0] });
    link(s, 'request', webui, web);
    add(s, 'disk', { pos: [22, 7], ...photos });
    add(s, 'ebs', { pos: [15, 2], ...photos });   // 同じ写真を写してあるクラウド側のドライブ。線をつなぎ替えて比べる
    setStore(s, 'disk');
  }
  if (v === 'C') {
    const edge = add(s, 'cloudfront', { pos: [8, 2], locked: true }), store = add(s, 's3', { pos: [15, 2], ...photos });
    link(s, 'request', webui, edge);
    link(s, 'request', edge, store);
    link(s, 'request', app, store);
  }
  return s;
}
export function labSolved() {
  const s = labScene('C');
  one(s, 'cloudfront').cfg.oac = 'on';
  one(s, 's3').cfg.policy = 'this';
  return s;
}
