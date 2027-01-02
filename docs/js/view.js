// 盤面の描画と指の動き。視点と倍率はここだけが持ち、試験の判定には渡さない。
import { tr } from './lang.js';
import { baseBoxes } from './sim/base.js';
import * as T from '../vendor/three.module.js';
import { COLS, ROWS, list, subtree, rootOf, canPlace, freeCell, area, at as cellAt } from './sim/board.js';
import { sizeOf } from './sim/parts.js';
import { lineOf, wireOf } from './sim/wires.js';
import { arrange, shown, routes } from './layout.js';
import { fold, nearFree, compact } from './fold.js';

export const COLOR = {
  navy: 0x000871, deep: 0x04034d, violet: 0x8854f3, blue: 0x639bff, mint: 0x63ffba,
  orange: 0xff8c5c, pink: 0xff79ae, yellow: 0xfff982, white: 0xffffff, cyan: 0x5fe8ff,
};
// 線は clement8 の絵を使う。頼む線はミントの管、読み書きは青い編み線、預ける線は透明管、合図は桃色。先端のプラグが、頼まれる側に挿さる
const CABLE = 0.12, PX = CABLE / 39;   // 素材1pxの、盤の上での長さ
const TIP = { request: COLOR.mint, data: COLOR.blue, cue: 0xffa3c8, queue: 0xd3b8ff };
const kit = {};
let onKit = () => {};
function kitMat(name, dim = false) {
  const key = name + dim;
  if (kit[key]) return kit[key];
  const t = new T.TextureLoader().load(`assets/kit/${name}.webp`, () => onKit());
  t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  if (name.endsWith('body')) t.wrapS = T.RepeatWrapping;
  const m = new T.MeshBasicMaterial({ map: t, side: T.DoubleSide, transparent: true, depthWrite: false, color: dim ? 0x55559a : 0xffffff });
  m.userData.keep = true;
  return (kit[key] = m);
}
const PACKETS = ['blank', 'stamp', 'ok-hit', 'ok', 'ng-hit', 'ng', 'fwd-hit', 'fwd'];
const TILT = (24 * Math.PI) / 180, EDGE = 0.04, FACE = 0.86, THICK = 0.2, LIFT = 0.55, LINK_Y = 0.4;
const flat = (color, o = {}) => new T.MeshBasicMaterial({ color, ...o });

function roundRect(w, r) {
  const s = new T.Shape(), h = w / 2;
  s.moveTo(-h + r, -h); s.lineTo(h - r, -h); s.quadraticCurveTo(h, -h, h, -h + r);
  s.lineTo(h, h - r); s.quadraticCurveTo(h, h, h - r, h); s.lineTo(-h + r, h);
  s.quadraticCurveTo(-h, h, -h, h - r); s.lineTo(-h, -h + r); s.quadraticCurveTo(-h, -h, -h + r, -h);
  return s;
}
function slab(w, r, depth) {
  const g = depth ? new T.ExtrudeGeometry(roundRect(w, r), { depth, bevelEnabled: false, curveSegments: 3 }) : new T.ShapeGeometry(roundRect(w, r), 3);
  g.rotateX(-Math.PI / 2);
  return g;
}
// EDGE はマスの縁から部品の縁までの隙間。絵はどの部品も同じ大きさで、大きな部品は台座だけが広い
const GEO = { card: slab(1 - 2 * EDGE, 0.05, 0), face: new T.PlaneGeometry(FACE, FACE).rotateX(-Math.PI / 2), quad: new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2) };
for (const n of [1, 2, 3]) {
  const w = n - 2 * EDGE;
  GEO[n] = { body: slab(w, 0.05, THICK), rim: slab(w + 0.1, 0.08, 0), shadow: slab(w + 0.04, 0.06, 0), plate: slab(w - 0.08, 0.04, 0) };
}
const over = ([cx, cz, n], x, z, slack = 0) => Math.abs(cx - x) <= n / 2 - slack && Math.abs(cz - z) <= n / 2;
const MAT = {
  side: flat(0x7a4be0), top: flat(0xb99cff), plate: flat(0x1a1580), held: flat(COLOR.yellow), shadow: flat(0x01012c, { transparent: true, opacity: 0.6, depthWrite: false }),
};

// 折れ線の、長さで見た真ん中
function middle(pts) {
  const seg = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]));
  let d = seg.reduce((a, b) => a + b, 0) / 2, i = 0;
  while (i < seg.length - 1 && d > seg[i]) d -= seg[i++];
  const f = seg[i] ? d / seg[i] : 0;
  return [0, 1].map((k) => pts[i][k] + (pts[i + 1][k] - pts[i][k]) * f);
}

// 部品の絵をくっきり縮める。ふつうの縮め方は、先に作った小さな絵を混ぜるのでぼやける。
// 一段細かい絵を、1ピクセルの中の4か所で読んで平均し、輪郭を少しだけ立てる
function crisp(shader) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
    vec2 px = dFdx(vMapUv), py = dFdy(vMapUv);
    vec3 fine = 0.25 * (texture2D(map, vMapUv + 0.125 * px + 0.375 * py, -1.0).rgb + texture2D(map, vMapUv - 0.125 * px - 0.375 * py, -1.0).rgb
      + texture2D(map, vMapUv + 0.375 * px - 0.125 * py, -1.0).rgb + texture2D(map, vMapUv - 0.375 * px + 0.125 * py, -1.0).rgb);
    vec3 soft = texture2D(map, vMapUv, 0.5).rgb;
    float shrink = clamp(log2(max(length(px), length(py)) * float(textureSize(map, 0).x)), 0.0, 1.0);   // 等倍より大きく見せるときは、立てない
    diffuseColor.rgb *= clamp(fine + SHARP * shrink * (fine - soft), 0.0, 1.0);`.replace('SHARP', '0.3'));
}

export class BoardView {
  constructor(host, hooks) {
    this.host = host;
    this.hooks = hooks;
    this.zoom = 0.85;
    this.tilt = TILT;
    this.center = [7, 4];
    this.drag = null;
    this.memo = new Map();   // 中身を広げた場所
    this.tiles = new Map();
    this.slide = null;       // 畳んだ盤で掴んでいるもの
    this.last = {};          // 前に引いた線の形
    this.wires = new Map();
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const r = (this.gl = new T.WebGLRenderer({ antialias: true }));
    r.setClearColor(COLOR.deep);
    r.domElement.setAttribute('aria-hidden', 'true');
    host.prepend(r.domElement);
    this.scene = new T.Scene();
    this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 1, 200);
    this.cam.up.set(0, 0, -1);
    this.loader = new T.TextureLoader();
    onKit = () => this.draw();
    PACKETS.forEach((n) => kitMat(`packet-${n}`));
    this.maps = new Map();
    this.layers = { wire: new T.Group(), tile: new T.Group(), mark: new T.Group(), fx: new T.Group() };
    this.ground();
    Object.values(this.layers).forEach((g) => this.scene.add(g));
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    this.pointers();
  }

  // ---- 盤 ----
  ground() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#06055a'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#0b0a6b';
    for (let y = 0; y < 128; y += 8) for (let x = (y / 8) % 2 * 4; x < 128; x += 8) g.fillRect(x, y, 2, 2);
    g.fillStyle = '#5a3fc4'; g.fillRect(0, 0, 128, 1); g.fillRect(0, 127, 128, 1); g.fillRect(0, 0, 1, 128); g.fillRect(127, 0, 1, 128);
    g.fillStyle = '#cdbcff';
    for (const [x, y] of [[0, 0], [128, 0], [0, 128], [128, 128]]) { g.fillRect(x - 6, y - 1.5, 12, 3); g.fillRect(x - 1.5, y - 6, 3, 12); }
    const t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(COLS, ROWS); t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 8;
    const m = new T.Mesh(new T.PlaneGeometry(COLS, ROWS).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: t }));
    m.position.set(COLS / 2, 0, ROWS / 2);
    this.scene.add(m);
    const b = 0.14;
    for (const [x, z, w, d] of [[COLS / 2, -b / 2, COLS + 2 * b, b], [COLS / 2, ROWS + b / 2, COLS + 2 * b, b], [-b / 2, ROWS / 2, b, ROWS], [COLS + b / 2, ROWS / 2, b, ROWS]]) {
      const e = new T.Mesh(new T.BoxGeometry(w, 0.3, d), [MAT.side, MAT.side, MAT.top, MAT.side, MAT.side, MAT.side]);
      e.position.set(x, 0, z);
      this.scene.add(e);
    }
  }
  map(part) {
    if (!this.maps.has(part)) {
      let done;
      const ready = new Promise((r) => { done = r; });
      const t = this.loader.load(`assets/faces/${part}.webp`, () => { this.draw(); done(); }, undefined, done);
      t.userData.ready = ready;
      t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
      this.maps.set(part, t);
    }
    return this.maps.get(part);
  }
  makeTile(part, mini = false) {
    const big = mini ? 1 : sizeOf(part), g = new T.Group(), geo = GEO[big];
    const sh = new T.Mesh(geo.shadow, MAT.shadow); sh.position.set(0.05, 0.03, 0.12); sh.name = 'shadow';
    const rim = new T.Mesh(geo.rim, flat(COLOR.yellow)); rim.name = 'rim'; rim.visible = false; rim.position.y = 0.05;
    const body = new T.Mesh(geo.body, [MAT.top, MAT.side]);
    const face = new T.Mesh(GEO.face, new T.MeshBasicMaterial({ map: this.map(part) })); face.material.onBeforeCompile = crisp;
    face.position.y = THICK + 0.01; face.name = 'face';
    g.add(sh, rim, body, face);
    if (big > 1) { const plate = new T.Mesh(geo.plate, MAT.plate); plate.position.y = THICK + 0.004; const card = new T.Mesh(GEO.card, MAT.top); card.position.y = THICK + 0.007; g.add(plate, card); }
    return g;
  }

  // ---- 状態を写す ----
  update(state, ui) {
    this.state = state;
    this.ui = ui;
    this.detail = arrange(state, this.memo, this.pull);
    this.L = ui.fold ? fold(state, this.detail, { places: ui.places, open: ui.open, pull: this.slide }) : this.detail;
    const mini = new Set(this.L.blocks.flatMap((b) => b.ids));
    const lit = ui.path && new Set([...ui.path.parts].flatMap((id) => [id, rootOf(state, id)?.id]));
    const keep = new Set(this.L.pos.keys());
    for (const [id, t] of this.tiles) if (!keep.has(id) || t.userData.part !== state.inst[id].part || t.userData.mini !== mini.has(id)) {
      this.layers.tile.remove(t); t.getObjectByName('face').material.dispose(); this.tiles.delete(id);
    }
    for (const [id, [x, z, n]] of this.L.pos) {
      const i = state.inst[id];
      let t = this.tiles.get(id);
      if (!t) { t = this.makeTile(i.part, mini.has(id)); t.userData.part = i.part; t.userData.mini = mini.has(id); this.tiles.set(id, t); this.layers.tile.add(t); }
      const size = mini.has(id) ? n : 1;
      t.position.set(x, mini.has(id) ? THICK : 0, z);
      t.scale.setScalar(size);
      const inside = ui.candidates && subtree(state, id).some((c) => ui.candidates.has(c.id) && (c.id === id || !this.L.pos.has(c.id)));
      const rim = t.getObjectByName('rim');
      const on = (ui.candidates ? ui.linkFrom : ui.selected) === id || ui.pulse === id;
      rim.visible = on || !!inside;
      if (ui.snap === id) t.scale.setScalar(size * 1.08);
      rim.material.color.set(ui.snap === id || ui.linkFrom === id || (ui.selected === id && !ui.candidates) ? COLOR.yellow : ui.pulse === id ? (ui.pulseBad ? COLOR.orange : COLOR.yellow) : COLOR.mint);
      t.getObjectByName('face').material.color.set((ui.candidates && !inside && id !== ui.linkFrom) || (lit && !ui.candidates && !lit.has(id)) ? 0x6a6a9a : 0xffffff);
    }
    this.marks();
    this.route();
    this.overlay();
    this.draw();
  }
  clear(g) { for (const c of [...g.children]) { g.remove(c); if (c.userData.keep) continue; c.geometry !== GEO.quad && c.geometry?.dispose?.(); if (!c.material?.userData.keep) c.material?.dispose?.(); } }
  rect(g, x, z, w, h, color, y, opacity = 1) {
    const m = new T.Mesh(GEO.quad, flat(color, { transparent: opacity < 1, opacity, depthWrite: opacity === 1 }));
    m.scale.set(w, 1, h); m.position.set(x + w / 2, y, z + h / 2);
    g.add(m);
    return m;
  }
  frame(g, x, z, w, h, color, y, t = 0.04, dash = 0) {
    const bars = [[x, z, w, t, 0], [x, z + h - t, w, t, 0], [x, z, t, h, 1], [x + w - t, z, t, h, 1]];
    for (const [a, b, c, d, v] of bars) {
      if (!dash) { this.rect(g, a, b, c, d, color, y); continue; }
      const len = v ? d : c, n = Math.max(2, Math.round(len / dash));
      for (let k = 0; k < n; k++) {
        const o = (len * k) / n, l = (len / n) * 0.6;
        this.rect(g, a + (v ? 0 : o), b + (v ? o : 0), v ? c : l, v ? l : d, color, y);
      }
    }
  }
  marks() {
    const g = this.layers.mark;
    this.clear(g);
    if (this.state.zones && !this.ui.fold) for (const z of this.state.zones.areas) { this.rect(g, z.x, z.y, z.w, z.h, 0x3a1f5c, 0.001, 0.7); this.frame(g, z.x, z.y, z.w, z.h, COLOR.yellow, 0.003, 0.04, 0.3); }   // 建物や部屋
    for (const b0 of this.ui.fold ? [] : baseBoxes(this.state, this.L)) {   // 基本システム。比較の机では、店の中とAWS
      this.rect(g, b0.x, b0.y, b0.w, b0.h, b0.color === 'mint' ? 0x151060 : 0x3a1f5c, 0.002, 0.85); this.frame(g, b0.x, b0.y, b0.w, b0.h, COLOR[b0.color], 0.003, 0.04, 0.3);
    }
    for (const b of this.L.blocks) {
      const c = [b.x + b.n / 2, b.y + b.n / 2], put = (geo, mat, y, dx = 0, dz = 0) => { const m = new T.Mesh(geo, mat); m.userData.keep = true; m.position.set(c[0] + dx, y, c[1] + dz); g.add(m); };
      put(GEO[b.n].shadow, MAT.shadow, 0.03, 0.05, 0.12);
      if (this.slide?.key === b.key) put(GEO[b.n].rim, MAT.held, 0.05);
      put(GEO[b.n].body, [MAT.top, MAT.side], 0);
      put(GEO[b.n].plate, MAT.plate, THICK + 0.004);
    }
    for (const t of this.L.trays) {
      const root = this.L.pos.get(t.root);
      const m = 0.08;
      this.rect(g, t.x - m, t.y - m, t.w + 2 * m, t.h + 2 * m, 0x2b1b96, 0.004, 0.9);
      this.frame(g, t.x - m, t.y - m, t.w + 2 * m, t.h + 2 * m, COLOR.violet, 0.008, 0.05);
      for (const b of t.bands) {
        this.rect(g, b.x + 0.06, b.y + 0.06, b.w - 0.12, b.h - 0.12, 0x4a30bd, 0.006, 0.9);
        this.frame(g, b.x + 0.06, b.y + 0.06, b.w - 0.12, b.h - 0.12, COLOR.pink, 0.009, 0.025, 0.2);
      }
      // 盆と機械を破線で結び、所属を示す
      const near = [Math.min(Math.max(root[0], t.x), t.x + t.w), Math.min(Math.max(root[1], t.y), t.y + t.h)];
      const n = 24;
      for (let k = 0; k < n; k++) if (k % 2 === 0) {
        const f = k / n, x = root[0] + (near[0] - root[0]) * f, z = root[1] + (near[1] - root[1]) * f;
        this.rect(g, x - 0.03, z - 0.03, 0.06, 0.06, COLOR.violet, 0.007);
      }
    }
    const d = this.drag || this.carry;
    if (d?.follow) {
      const [x, z, n] = this.L.pos.get(d.id);
      this.rect(g, x - n / 2, z - n / 2, n, n, COLOR.cyan, 0.02, 0.22);
      this.frame(g, x - n / 2, z - n / 2, n, n, COLOR.cyan, 0.03, 0.05, 0.2);
    }
    if (d?.target) {
      const { ok } = d.check;
      const on = d.target.on || (!this.ui.fold && d.check.host && cellAt(this.state, d.target.col, d.target.row)?.id);
      const p = on && this.L.pos.get(shown(this.state, this.L, on));
      const n = p ? p[2] : sizeOf(d.part), [x, z] = p ? [p[0] - n / 2, p[1] - n / 2] : [d.target.col, d.target.row];
      const c = ok ? COLOR.cyan : COLOR.orange, y = p ? THICK + 0.05 : 0.02;
      this.rect(g, x, z, n, n, c, y, p ? 0.35 : 0.22);
      this.frame(g, x, z, n, n, c, y + 0.01, 0.05, 0.2);
      if (!ok) this.cross(g, x + n / 2, z + n / 2, y + 0.02);
    }
  }
  cross(g, x, z, y) {
    for (const a of [Math.PI / 4, -Math.PI / 4]) {
      const m = this.rect(g, x - 0.3, z - 0.05, 0.6, 0.1, COLOR.orange, y);
      m.rotation.y = a;
    }
  }

  // ---- 配線 ----
  route() {
    const s = this.state, L = this.L, ends = [];
    for (const l of s.links) {
      const a = shown(s, L, l.from), b = shown(s, L, l.to);
      if (a !== b && L.box.get(a) !== L.box.get(b)) ends.push({ id: l.id, kind: lineOf(this.state, l).look, from: L.box.get(a), to: L.box.get(b), ids: [l.id] });
    }
    // 畳んだ盤では、同じ台座どうしを結ぶ同じ種類の線を、一本に束ねて描く。線そのものは別々のまま
    if (this.ui.fold) for (let k = 0; k < ends.length; k++) for (let j = ends.length - 1; j > k; j--) if (ends[k].kind === ends[j].kind && ends[k].from === ends[j].from && ends[k].to === ends[j].to) ends[k].ids.push(...ends.splice(j, 1)[0].ids);
    const key = JSON.stringify([ends, L.solid]);
    if (key !== this.routeKey) {
      this.routeKey = key;
      const mode = this.ui.fold ? 'fold' : 'flat', drawn = (this.last[mode] = routes(ends, L.solid, this.last[mode]));
      this.paths = new Map();
      for (const e of ends) for (const id of e.ids) this.paths.set(id, drawn.get(e.id) || [e.from, e.to]);
    }
    const g = this.layers.wire;
    this.clear(g);
    if (this.ui.lens !== 'request') return;
    L.bundles = ends.filter((e) => e.ids.length > 1).map((e) => ({ ids: e.ids, at: middle(this.paths.get(e.id)) }));
    const f = this.ui.focusLinks, r = this.ui.path?.links, dim = (e) => (f ? !e.ids.some((id) => f.has(id)) : r ? !e.ids.some((id) => r.has(id)) : false);
    for (const e of [...ends].sort((a, b) => dim(b) - dim(a))) this.wire(g, this.paths.get(e.id), e.kind, dim(e), { way: [e.to[0] - e.from[0], e.to[1] - e.from[1]], plugged: [e.from, e.to] });
    if (this.linkDrag) this.wire(g, this.linkDrag, this.ui.snap ? wireOf(this.ui.linkKind, this.state.inst[this.ui.linkFrom].part, this.state.inst[this.ui.snap].part).look : this.ui.linkKind, false, { lift: LINK_Y });
  }
  // 二点を結ぶ帯。u を長さ方向にとり、編み目の大きさを一定に保つ
  sprite(g, name, dim, c, ux, uz, w, h, y) {
    const q = new T.BufferGeometry(), x = (a, b) => [c[0] + ux * a * w / 2 - uz * b * h / 2, 0, c[1] + uz * a * w / 2 + ux * b * h / 2];
    q.setAttribute('position', new T.Float32BufferAttribute([...x(-1, 1), ...x(1, 1), ...x(1, -1), ...x(-1, -1)], 3));
    q.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    q.setIndex([0, 1, 2, 0, 2, 3]);
    const m = new T.Mesh(q, kitMat(name, dim));
    m.position.y = y; m.renderOrder = 1.2;
    g.add(m);
  }
  // 折れ線に沿った一本の帯。角は丸め、模様を途切れさせない
  ribbon(g, pts, name, dim, y) {
    const line = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]], la = Math.hypot(b[0] - a[0], b[1] - a[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const r = Math.min(0.13, la / 2, lc / 2);
      if (r < 0.01) continue;
      const p = [b[0] - (b[0] - a[0]) / la * r, b[1] - (b[1] - a[1]) / la * r], q = [b[0] + (c[0] - b[0]) / lc * r, b[1] + (c[1] - b[1]) / lc * r];
      for (let k = 0; k <= 6; k++) { const t = k / 6, u = 1 - t; line.push([0, 1].map((n) => u * u * p[n] + 2 * u * t * b[n] + t * t * q[n])); }
    }
    line.push(pts.at(-1));
    const path = line.filter((q, i) => !i || Math.hypot(q[0] - line[i - 1][0], q[1] - line[i - 1][1]) > 0.001);
    if (path.length < 2) return;
    const pos = [], uv = [], idx = [];
    let d = 0;
    path.forEach((q, i) => {
      const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / n * CABLE / 2, nz = (b[0] - a[0]) / n * CABLE / 2;
      if (i) d += Math.hypot(q[0] - path[i - 1][0], q[1] - path[i - 1][1]);
      pos.push(q[0] + nx, 0, q[1] + nz, q[0] - nx, 0, q[1] - nz);
      uv.push(d / (96 * PX), 0, d / (96 * PX), 1);
      if (i) idx.push(i * 2 - 2, i * 2, i * 2 + 1, i * 2 - 2, i * 2 + 1, i * 2 - 1);
    });
    const q = new T.BufferGeometry();
    q.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    q.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    q.setIndex(idx);
    const m = new T.Mesh(q, kitMat(name, dim));
    m.position.y = y; m.renderOrder = 1;
    g.add(m);
  }
  // 両端を部品の縁にぴったり付ける。プラグは金具だけが隠れ、本体は見えたままにする
  plugIn(pts, [from, to]) {
    const seat = (e, c, deep) => {
      const v = [e[0] - c[0], e[1] - c[1]], side = Math.abs(v[0]) > Math.abs(v[1]);   // どの辺から入るか
      const o = side ? [Math.sign(v[0]), 0] : [0, Math.sign(v[1])];
      // 斜め上から見ると、上の辺は厚みの分だけ奥へずれて見える
      const r = c[2] / 2 - EDGE - deep + (o[1] < 0 ? THICK * Math.tan(this.tilt) : 0);
      return { p: side ? [c[0] + o[0] * r, e[1]] : [e[0], c[1] + o[1] * r], side };
    };
    const a = seat(pts[0], from, 0.045), b = seat(pts.at(-1), to, 35 * PX), n = pts.length;
    const straight = (p, q, side) => Math.abs(side ? p[1] - q[1] : p[0] - q[0]) < 0.001;
    return [a.p, ...(straight(pts[0], pts[1], a.side) ? [] : [pts[0]]), ...pts.slice(1, -1), ...(straight(pts[n - 2], pts[n - 1], b.side) ? [] : [pts[n - 1]]), b.p];
  }
  wire(g, pts, kind, dim, { lift = 0, way = [1, 0], plugged = null } = {}) {
    let y = 0.012 + lift;
    const len = pts.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
    if (len < 0.2) {   // 隣り合う部品は、継ぎ目の上に短い線を渡す
      const [x, z] = pts[0], side = Math.abs(way[0]) > Math.abs(way[1]), dx = side ? Math.sign(way[0]) * 0.2 : 0, dz = side ? 0 : Math.sign(way[1]) * 0.2;
      pts = dx ? [[x - dx, z], [x + dx, z]] : [[x, z - dz], [x, z + dz]];
      y = THICK + 0.03;
    } else if (plugged) pts = this.plugIn(pts, plugged);
    const dir = (a, b) => { const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / n, (b[1] - a[1]) / n, n]; };
    const [sx, sz, sl] = dir(pts[0], pts[1]), [ex, ez, el] = dir(pts.at(-2), pts.at(-1)), one = pts.length === 2 ? 0.6 : 1;
    // 短い線では、口金とプラグを線の長さに収める
    const k = Math.min(1, (el * one) / (101 * PX + 0.02)), pw = 101 * PX * k, ph = 92 * PX * k, cw = Math.min(46 * PX, sl * (sl < 0.2 ? 0.9 : 0.35)), e = pts.at(-1), a = pts[0];
    const body = [...pts];
    body[body.length - 1] = [e[0] - ex * pw * 0.9, e[1] - ez * pw * 0.9];
    this.ribbon(g, body, `${kind}-body`, dim, y);
    this.sprite(g, `${kind}-cap`, dim, [a[0] + sx * cw / 2, a[1] + sz * cw / 2], sx, sz, cw, 54 * PX, y + 0.003);
    this.sprite(g, `${kind}-plug`, dim, [e[0] - ex * pw / 2, e[1] - ez * pw / 2], ex, ez, pw, ph, y + 0.004);
    // 長い線には、向きの矢印も添える
    const best = body.slice(1).map((q, i) => [...dir(body[i], q), body[i], q]).sort((p, q) => q[2] - p[2])[0];
    if (best[2] < 0.8) return;
    const [ux, uz, , p, q] = best, c = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const tri = (r, color, h) => {
      const t = new T.BufferGeometry();
      t.setAttribute('position', new T.Float32BufferAttribute([c[0] + ux * r, 0, c[1] + uz * r, c[0] - ux * r * 0.7 - uz * r, 0, c[1] - uz * r * 0.7 + ux * r, c[0] - ux * r * 0.7 + uz * r, 0, c[1] - uz * r * 0.7 - ux * r], 3));
      const m = new T.Mesh(t, flat(color, { side: T.DoubleSide, transparent: true, depthWrite: false }));
      m.position.y = y + h; m.renderOrder = 1 + h * 100;
      g.add(m);
    };
    tri(0.15, 0x02023a, 0.005);
    tri(0.095, dim ? 0x4a4a92 : TIP[kind], 0.006);
  }

  // 書類を線に沿って流す。返事や転送は、送り出す側で判を押してから出る。終わるか止められるまで待つ
  async flow(linkId, { rev, ok, fwd, bad }, alive) {
    let p = this.paths?.get(linkId);
    const l = this.state.links.find((x) => x.id === linkId), inner = !p && l && this.L.pos.has(l.from) && this.L.pos.has(l.to);
    if (inner) p = [this.L.pos.get(l.from), this.L.pos.get(l.to)].map((q) => q.slice(0, 2));   // 台座の中のやりとりは、絵から絵へ
    if (!p || this.reduced.matches || this.ui.lens !== 'request') return;
    let pts = rev ? [...p].reverse() : p;
    if (!inner && pts.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0) < 0.6) {   // 隣り合う部品では、絵の上まで動かして見せる
      const [a, b] = [l.from, l.to].map((id) => this.L.pos.get(shown(this.state, this.L, id)));
      const at = (f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      pts = rev ? [at(0.8), at(0.2)] : [at(0.2), at(0.8)];
    }
    const seg = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]));
    const len = seg.reduce((a, b) => a + b, 0);
    const g = this.layers.fx, SIZE = inner ? 0.36 : 0.66, high = inner ? 0.6 : THICK + 0.1, lean = high * Math.tan(this.tilt);
    const packet = new T.Mesh(GEO.quad, kitMat('packet-blank'));
    packet.renderOrder = 3; packet.scale.set(SIZE, 1, SIZE);
    g.add(packet);
    const put = ([x, z]) => packet.position.set(x, high, z + lean);
    const show = async (name, ms) => {
      if (!alive()) return;
      packet.material = kitMat(`packet-${name}`); this.draw();
      for (const t = performance.now(); alive() && performance.now() - t < ms;) await new Promise((r) => setTimeout(r, 30));
    };
    const stamp = async (m) => { await show('blank', 120); await show('stamp', 200); await show(`${m}-hit`, 180); await show(m, 0); };
    put(pts[0]);
    const mark = rev ? (ok ? 'ok' : 'ng') : fwd ? 'fwd' : null;
    if (mark) await stamp(mark);
    const where = (d) => {
      d = Math.max(0, Math.min(len, d));
      for (let i = 0; i < seg.length; i++) {
        if (d <= seg[i] || i === seg.length - 1) { const f = seg[i] ? d / seg[i] : 0; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]; }
        d -= seg[i];
      }
      return pts[0];
    };
    const dur = Math.min(3200, 640 + len * 260),   // 目で追える速さ。1マスに約0.26秒
       t0 = performance.now();
    await new Promise((done) => {
      const step = (t) => {
        const f = Math.min(1, (t - t0) / dur);
        const at = where(f * len);
        put(at); this.chase(at);
        this.draw();
        if (f < 1 && alive()) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
    if (bad && !rev) await stamp('ng');
    if (bad) await show('ng', 450);
    this.clear(g);
    this.draw();
  }

  // ---- 視点 ----
  resize() {
    const r = this.host.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.W = r.width; this.H = r.height;
    this.gl.setPixelRatio(Math.min(2, devicePixelRatio));
    this.gl.setSize(this.W, this.H);
    this.move();
  }
  get cell() { return (Math.max(66, Math.min(this.W / 14, this.H / 8)) / 0.85) * this.zoom; }
  toScreen(x, z, y = 0) { return [this.W / 2 + (x - this.center[0]) * this.cell, this.H / 2 + (z - this.center[1] - y * Math.tan(this.tilt)) * this.cell]; }
  toBoard(px, py, y = 0) { return [(px - this.W / 2) / this.cell + this.center[0], (py - this.H / 2) / this.cell + this.center[1] + y * Math.tan(this.tilt)]; }
  move() {
    const hw = this.W / 2 / this.cell, hh = this.H / 2 / this.cell;
    // 小窓に隠れた端の部品も見えるように、盤の外まで少し動かせる
    const clamp = (v, half, max, m) => (half * 2 >= max + 2 * m ? max / 2 : Math.min(max + m - half, Math.max(half - m, v)));
    this.center = [clamp(this.center[0], hw, COLS, Math.max(0.6, Math.min(hw, 400 / this.cell))), clamp(this.center[1], hh, ROWS, Math.max(0.6, hh))];
    this.draw();
    this.placeOverlay();
    this.hooks.onView?.(this.zoom);
  }
  setZoom(z, px = this.W / 2, py = this.H / 2) {
    this.tracking = false;
    const before = this.toBoard(px, py);
    this.zoom = Math.min(1.6, Math.max(this.fitZoom < 0.38 ? this.fitZoom : 0.38, z));
    const after = this.toBoard(px, py);
    this.center = [this.center[0] + before[0] - after[0], this.center[1] + before[1] - after[1]];
    this.move();
  }
  fitAll() {
    const c = this.cell / this.zoom;
    this.fitZoom = Math.min(this.W / (COLS + 1.2) / c, this.H / (ROWS + 1.2) / c);
    this.center = [COLS / 2, ROWS / 2];
    this.setZoom(this.fitZoom);
  }
  // ---- 試験中のカメラ ----
  // 起きていることが画面の外なら、そこまで送る。手で盤を動かしたら、その試験の間は追わない
  // ids がまとめて入るなら全部を、入らなければ先頭を映す
  async follow(ids, alive) {
    if (!this.tracking) return;
    const ps = ids.map((i) => this.L.pos.get(shown(this.state, this.L, i))).filter(Boolean);
    if (!ps.length) return;
    const span = (k) => Math.max(...ps.map((p) => p[k])) - Math.min(...ps.map((p) => p[k])), c = this.cell;
    const all = span(0) + 2 < this.W / c && span(1) + 2 < this.H / c;
    const to = this.keepIn(all ? ps : [ps[0]], 1), from = [...this.center];
    if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 0.05) return;
    const t0 = performance.now(), dur = this.reduced.matches ? 0 : 320;
    await new Promise((done) => {
      const step = (t) => {
        const f = dur ? Math.min(1, Math.max(0, (t - t0) / dur)) : 1, e = f * f * (3 - 2 * f);
        if (!this.tracking || !alive()) { done(); return; }
        this.center = [from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e];
        this.move();
        if (f < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
  }
  // 点が縁から m マスより内に入る、いちばん近い中心
  keepIn(ps, m) {
    return [this.W, this.H].map((size, k) => {
      const half = Math.max(0, size / 2 / this.cell - m), lo = Math.min(...ps.map((p) => p[k])), hi = Math.max(...ps.map((p) => p[k]));
      return Math.max(hi - half, Math.min(lo + half, this.center[k]));
    });
  }
  chase(p) {
    if (!this.tracking) return;
    const to = this.keepIn([p], Math.min(2.2, this.W / this.cell / 4));
    if (to[0] === this.center[0] && to[1] === this.center[1]) return;
    this.center = [this.center[0] + (to[0] - this.center[0]) * 0.14, this.center[1] + (to[1] - this.center[1]) * 0.14];
    this.move();
  }
  // 全部を映すのに要る拡大率
  needs(ids) {
    const ps = ids.map((i) => this.L.box.get(i)).filter(Boolean), c1 = this.cell / this.zoom;
    const w = (k) => Math.max(...ps.map((p) => p[k] + p[2] / 2)) - Math.min(...ps.map((p) => p[k] - p[2] / 2)) + 0.8;
    return ps.length ? Math.min(this.W / w(0), this.H / w(1)) / c1 : 1;
  }
  // 使っている範囲が入るように寄せる。遠すぎるときだけ縮める
  reveal(ids, pad = { l: 0, r: 0, t: 0, b: 0 }) {
    const ps = ids.map((i) => this.L.box.get(i)).filter(Boolean);
    if (!ps.length) return;
    const lo = (k) => Math.min(...ps.map((p) => p[k] - p[2] / 2)), hi = (k) => Math.max(...ps.map((p) => p[k] + p[2] / 2));
    const x0 = lo(0) - 0.4, x1 = hi(0) + 0.45, y0 = lo(1) - 0.3, y1 = hi(1) + 0.3;
    const w = Math.max(100, this.W - pad.l - pad.r), h = Math.max(100, this.H - pad.t - pad.b), c1 = this.cell / this.zoom;
    const need = Math.min(w / (x1 - x0) / c1, h / (y1 - y0) / c1);
    if (need < this.zoom) this.zoom = Math.max(0.38, need);
    const c = this.cell;
    const fit = (cen, lo, hi, a, b) => {
      const left = cen - a / c, right = cen + b / c;
      if (hi - lo > right - left || lo < left) return cen + lo - left;
      return hi > right ? cen + hi - right : cen;
    };
    this.center = [fit(this.center[0], x0, x1, this.W / 2 - pad.l, this.W / 2 - pad.r), fit(this.center[1], y0, y1, this.H / 2 - pad.t, this.H / 2 - pad.b)];
    this.move();
  }
  setTop(on) {
    const to = on ? 0 : TILT, from = this.tilt, t0 = performance.now();
    if (this.reduced.matches) { this.tilt = to; this.move(); this.route(); return; }
    const step = (t) => {
      const f = Math.min(1, (t - t0) / 220);
      this.tilt = from + (to - from) * f;
      this.move();
      if (f < 1) requestAnimationFrame(step); else this.route();
    };
    requestAnimationFrame(step);
  }
  draw() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      if (this.W) this.paint();
    });
  }
  paint() {
    const hw = this.W / 2 / this.cell, k = Math.cos(this.tilt), hh = (this.H / 2 / this.cell) * k;
    const [x, z] = this.center, c = this.cam;
    c.left = -hw; c.right = hw; c.top = hh; c.bottom = -hh;
    c.position.set(x, 60 * k, z + 60 * Math.sin(this.tilt));
    c.lookAt(x, 0, z);
    c.updateProjectionMatrix();
    this.gl.render(this.scene, c);
  }

  // 使っている範囲だけを、別の大きさで一枚に描く。画面の視点は変えない
  async ready(parts) { await Promise.all(parts.map((p) => this.map(p).userData.ready)); }
  snapshot(state, ui, chips) {
    const old = { W: this.W, H: this.H, center: this.center, zoom: this.zoom, tilt: this.tilt, state: this.state, ui: this.ui, r: this.gl.getPixelRatio() };
    this.update(state, ui);
    const ps = [...this.L.pos.values()], ts = this.L.trays;
    const ext = (k) => ps.flatMap((p) => [p[k] - (p[2] - 1) / 2, p[k] + (p[2] - 1) / 2]);
    const xs = ext(0).concat(ts.flatMap((t) => [t.x, t.x + t.w])), ys = ext(1).concat(ts.flatMap((t) => [t.y, t.y + t.h]));
    const x0 = Math.min(...xs) - 0.9, x1 = Math.max(...xs) + 0.9, y0 = Math.min(...ys) - 0.9, y1 = Math.max(...ys) + 0.9;
    const px = Math.min(150, 1600 / (x1 - x0), 1100 / (y1 - y0));
    this.gl.setPixelRatio(1);
    this.W = Math.max(1600, Math.round((x1 - x0) * px)); this.H = Math.round((y1 - y0) * px);
    this.zoom = 1; this.zoom = px / this.cell;
    this.center = [(x0 + x1) / 2, (y0 + y1) / 2];
    this.gl.setSize(this.W, this.H, false);
    this.paint();
    const c = document.createElement('canvas');
    c.width = this.W; c.height = this.H;
    const g = c.getContext('2d');
    g.drawImage(this.gl.domElement, 0, 0);
    g.font = "700 20px 'Yu Gothic', YuGothic, sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const [id, ja] of chips) {
      const text = tr(ja);
      const p = this.L.pos.get(id);
      if (!p) continue;
      const [x, y] = this.toScreen(p[0], p[1] - (p[2] - 1) / 2 - 0.34, THICK), w = g.measureText(text).width + 16;
      g.fillStyle = '#cdbcff'; g.fillRect(x - w / 2 - 2, y - 15, w + 4, 30);
      g.fillStyle = '#000871'; g.fillRect(x - w / 2, y - 13, w, 26);
      g.fillStyle = '#fff'; g.fillText(text, x, y + 1);
    }
    Object.assign(this, { W: old.W, H: old.H, center: old.center, zoom: old.zoom, tilt: old.tilt });
    this.gl.setPixelRatio(old.r);
    this.gl.setSize(this.W, this.H);
    this.update(old.state, old.ui);
    this.paint();
    return c;
  }

  // ---- 盤に重ねるHTML（枚数、札、端子、キーボード用の名前） ----
  overlay() {
    const box = this.hooks.overlay, items = this.hooks.decorate(this.L);
    const had = document.activeElement?.dataset?.key;
    box.replaceChildren(...items.map((i) => i.el));
    if (had) box.querySelector(`[data-key="${had}"]`)?.focus({ preventScroll: true });
    this.items = items;
    this.placeOverlay();
  }
  placeOverlay() {
    this.hooks.overlay.style.setProperty('--cell', `${this.cell}px`);
    this.hooks.overlay.style.setProperty('--z', Math.min(1, Math.max(0.6, this.zoom / 0.8)));   // 縮めたときは、札も小さくする
    for (const i of this.items || []) {
      const p = i.at || this.L.pos.get(i.id);
      if (!p) continue;
      const [x, y] = this.toScreen(p[0] + i.dx, p[1] + i.dy, i.y ?? THICK);
      i.el.style.transform = `translate(${x}px,${y}px)`;
      if (i.trim != null) i.el.style.width = i.el.style.height = `${this.cell * (p[2] - i.trim)}px`;
    }
    this.hooks.onLayout?.();
  }

  // ---- 指の動き ----
  hit(px, py) {
    const [x, z] = this.toBoard(px, py, THICK);
    for (const [id, p] of this.L.pos) if (over(p, x, z, 0.03)) return id;
    return null;
  }
  // 指は太いので、少し外れても近くの部品を選ぶ
  // 線の相手を選んでいるときは、つなげる部品だけから選ぶ
  nearHit(px, py, only = null) {
    const [x, z] = this.toBoard(px, py, THICK);
    let best = null, d = (only ? 20 : 16) / this.cell;
    for (const [id, p] of this.L.pos) {
      if (only && !only.has(id)) continue;
      const n = Math.max(Math.abs(p[0] - x), Math.abs(p[1] - z)) - p[2] / 2;
      if (n < d) { d = n; best = id; }
    }
    return best;
  }
  // 引いている線の先。つなげる部品が近ければ、そこに吸い付く
  aim(px, py, from, candidates, port) {
    const touch = this.hit(px, py), [x, z] = this.toBoard(px, py, THICK);
    let best = touch && candidates.has(touch) ? touch : null, d = 1.05;
    if (!best) for (const id of candidates) {
      const p = this.L.pos.get(shown(this.state, this.L, id)), n = p ? Math.hypot(p[0] - x, p[1] - z) - (p[2] - 1) / 2 : 9;
      if (n < d) { d = n; best = id; }
    }
    const a = this.L.pos.get(from);
    let end = this.toBoard(px, py, LINK_Y);
    if (best) {
      const p = this.L.pos.get(shown(this.state, this.L, best)), r = p[2] / 2 - EDGE, k = r / Math.max(Math.abs(a[0] - p[0]), Math.abs(a[1] - p[1]), r);
      end = [p[0] + (a[0] - p[0]) * k, p[1] + (a[1] - p[1]) * k];
    }
    // 掴んだ端子から線が出る。端子とは高さが違うので、見かけの位置を合わせる
    const start = [a[0] + port[0], a[1] + port[1] + (LINK_Y - THICK) * Math.tan(this.tilt)];
    return { snap: best, over: touch, line: [start, end] };
  }
  hitCell(x, z, moving) {
    for (const [id, p] of this.L.pos) if (!moving.has(id) && over(p, x, z)) return id;
    return this.trayAt(x, z, moving);
  }
  local(e) { const r = this.host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  target(px, py, movingId, part) {
    if (px < 0 || py < 0 || px > this.W || py > this.H) return { target: null, check: { ok: false, why: '盤の外です' } };
    const moving = movingId ? new Set(subtree(this.state, movingId).map((i) => i.id)) : new Set();
    const [x, z] = this.toBoard(px, py);
    const on = this.hitCell(x, z, moving);
    const n = sizeOf(part), cell = [Math.round(x - n / 2), Math.round(z - n / 2)];
    let target = { ...(on && { on }), col: cell[0], row: cell[1] };
    if (!on && (n > 1 || this.ui.fold) && !this.can(part, target, movingId).ok) {   // 大きな部品の端がかかるだけなら、すぐ隣の空きに寄せる
      const c = this.ui.fold ? nearFree(this.L, cell, n, movingId) : Object.values(freeCell(this.state, cell, () => false, n, movingId) || {}).slice(1);
      if (c?.length && Math.hypot(c[0] - cell[0], c[1] - cell[1]) < 2) target = { col: c[0], row: c[1] };
    }
    return { target, check: this.can(part, target, movingId) };
  }
  // 広げた中身の余白も、その機械の上とみなす
  trayAt(x, z, moving = new Set()) {
    return this.L.trays.find((t) => !moving.has(t.root) && x > t.x && x < t.x + t.w && z > t.y && z < t.y + t.h)?.root || this.blockAt(x, z)?.root || null;
  }
  blockAt(x, z) { return this.L.blocks.find((b) => x > b.x && x < b.x + b.n && z > b.y && z < b.y + b.n) || null; }
  // 置けるかどうか。畳んだ盤では、見えている並びで決める
  can(part, target, id = null) {
    if (!this.ui.fold || target.on) return canPlace(this.state, part, target, id);
    const at = nearFree(this.L, [target.col, target.row], sizeOf(part), id);
    return at && at[0] === target.col && at[1] === target.row ? { ok: true } : { ok: false, why: 'ほかの部品と重なります' };
  }
  // 棚から取った部品の、最初の置き場所
  spot(part, near) {
    const n = sizeOf(part);
    if (this.ui.fold) { const at = nearFree(this.L, near, n); return at && { col: at[0], row: at[1] }; }
    return freeCell(this.state, near, (col, row) => this.trayAt(col + n / 2, row + n / 2), n);
  }
  // 畳んだ盤で置いた部品の、詳しい盤での置き場所
  home(part, near) {
    const n = sizeOf(part), box = (c, r) => this.detail.trays.some((t) => c < t.x + t.w && t.x < c + n && r < t.y + t.h && t.y < r + n);
    return freeCell(this.state, near, box, n) || freeCell(this.state, near, () => false, n);
  }
  tidy(state) { return compact(fold(state, arrange(state, this.memo))); }
  forget() { this.memo.clear(); this.last = {}; this.slide = null; }
  // 棚からも盤からも同じ手つきで掴む
  grab(part, id, e) {
    const mesh = id ? this.tiles.get(id) : this.makeTile(part);
    if (!id) this.layers.tile.add(mesh);
    this.drag = { part, id, mesh, home: mesh.position.clone(), pointer: e.pointerId };
    if (id && this.state.inst[id].host) this.drag.inner = { ...this.held(id), id };   // 箱の中身は、箱の中で動く
    mesh.scale.setScalar(1.08);
    mesh.getObjectByName('rim').visible = true;
    mesh.getObjectByName('rim').material.color.set(COLOR.yellow);
    this.host.classList.add('grabbing');
    this.hooks.onGrab?.(part, id);
    this.dragTo(e);
  }
  dragTo(e) {
    const d = this.drag, [px, py] = this.local(e);
    d.last = e;
    const [x, z] = this.toBoard(px, py);
    if (d.inner) this.dragInner(d, px, py, x, z);
    else {
      d.mesh.position.set(x, LIFT, z);
      Object.assign(d, this.target(px, py, d.id, d.part));
    }
    this.marks();
    this.draw();
    this.hooks.onHover?.(d.check, d.target, d.follow);
    this.autopan(px, py);
  }
  // 箱の中身を掴んでいる間は、箱のほうがついて来る。別の載せ先に重ねたときだけ、載せ替えになる
  dragInner(d, px, py, x, z) {
    const h = d.inner, on = this.otherHost(d, x, z), outside = px < 0 || py < 0 || px > this.W || py > this.H;
    d.follow = !on && !outside;
    d.target = on ? { on } : null;
    d.check = on ? canPlace(this.state, d.part, d.target, d.id) : { ok: !outside, why: '盤の外です' };
    const snap = (v) => Math.round(v / h.step) * h.step, half = (this.L.pos.get(d.id)[0] - this.held(d.id).x);
    const at = d.follow ? [snap(x - half - h.ox), snap(z - half - h.oy)] : h.fix[d.id];
    if (this.pull?.at[0] !== at[0] || this.pull?.at[1] !== at[1]) {
      this.pull = { ...h, at };
      this.update(this.state, this.ui);
    }
    const p = this.L.pos.get(d.id), close = d.follow && Math.hypot(p[0] - x, p[1] - z) < 0.75;
    d.mesh.position.set(close ? p[0] : x, LIFT, close ? p[1] : z);
    d.mesh.scale.setScalar(1.08);
    const rim = d.mesh.getObjectByName('rim');
    rim.visible = true; rim.material.color.set(COLOR.yellow);
  }
  otherHost(d, x, z) {
    const s = this.state, own = this.L.trays.find((t) => t.spot.has(d.id)), inside = (b) => x > b.x && x < b.x + b.w && z > b.y && z < b.y + b.h;
    const other = this.L.trays.find((t) => t !== own && inside(t));
    if (other) return [...other.at].find(([, p]) => over(p, x, z))?.[0] || other.bands.find(inside)?.id || other.root;
    // 押し出される前のマスで見る。受け入れない部品なら、載せずに押し出す
    const under = Object.values(s.inst).find((i) => i.pos && i.id !== own.root && inside(area(i)));
    if (under && (canPlace(s, d.part, { on: under.id }, d.id).ok || this.L.trays.some((t) => t.root === under.id))) return under.id;
    // 同じ機械の中の、別の実行環境
    const band = own.bands.find(inside)?.id;
    if (!band || band === s.inst[d.id].host || subtree(s, d.id).some((i) => i.id === band)) return null;
    const r = canPlace(s, d.part, { on: band }, d.id);
    return r.ok && r.host === band ? band : null;
  }
  autopan(px, py) {
    if (px < 0) return;   // まだ棚の上
    const m = 36, v = [px < m ? -1 : px > this.W - m ? 1 : 0, py < m ? -1 : py > this.H - m ? 1 : 0];
    clearTimeout(this.panTimer);
    if (!(v[0] || v[1]) || px < 0 || py < 0 || px > this.W || py > this.H) return;
    this.panTimer = setTimeout(() => {
      if (!this.drag) return;
      this.center = [this.center[0] + v[0] * 0.12, this.center[1] + v[1] * 0.12];
      this.move();
      this.dragTo(this.drag.last);
    }, 30);
  }
  // 広げた中身の箱を、マス目に合わせて動かす。ふさがっている所では、いちばん近い空きに収まる
  // id は機械（箱ごと動く）か、実行環境（箱の中の赤紫の領域だけが動く）
  held(id) {
    for (const t of this.L.trays) {
      if (t.root === id) { const [c, r] = this.state.inst[id].pos; return { x: t.ax, y: t.ay, ox: c, oy: r, step: 1 }; }
      if (t.spot.has(id)) return { ...t.spot.get(id), step: 0.5, fix: this.pins(t) };
    }
    return null;
  }
  // 箱と中身全員の、いまの場所
  pins(t) {
    const [c, r] = this.state.inst[t.root].pos;
    return Object.fromEntries([[t.root, [t.ax - c, t.ay - r]], ...[...t.spot].map(([id, p]) => [id, [p.x - p.ox, p.y - p.oy]])]);
  }
  // いま見えている並びを、保存する形で渡す
  settled({ id, fix }) {
    const t = this.L.trays.find((q) => q.root === id || q.spot.has(id));
    return [fix ? this.pins(t) : { [id]: this.offset(id) }, this.L.moved];
  }
  // 矢印キーで動かす
  nudge(id, v, straight = false) {   // v はその物の歩幅で何歩か。straight なら、横へそれずに進める所だけ
    const h = this.held(id), at = this.offset(id);
    // straight では、すぐ隣がふさがっていれば、同じ向きの先にある空きを探す。どこも無ければ動かさない
    for (let k = 0; ; k++) {
      if (k > 12) { this.pull = null; this.update(this.state, this.ui); return false; }
      this.pull = { ...h, id, at: [at[0] + (v[0] + Math.sign(v[0]) * k) * h.step, at[1] + (v[1] + Math.sign(v[1]) * k) * h.step] };
      this.update(this.state, this.ui);
      const to = this.offset(id);
      if (!straight || ((to[0] - at[0]) * v[0] + (to[1] - at[1]) * v[1] > 0 && (v[0] ? to[1] === at[1] : to[0] === at[0]))) break;
    }
    const now = this.settled(this.pull);
    this.pull = null;
    this.hooks.onTray(...now);
    return true;
  }
  // 畳んだ盤の台座を動かす
  nudgeBlock(key, v) {
    const at = this.L.spots[key];
    this.slide = { key, at: [at[0] + v[0], at[1] + v[1]], fix: { ...this.L.spots } };
    this.update(this.state, this.ui);
    const spots = this.L.spots;
    this.slide = null;
    this.hooks.onFold(spots);
  }
  offset(id) { const h = this.held(id); return [h.x - h.ox, h.y - h.oy]; }
  boxAt(x, z) {
    const inside = (b) => x > b.x && x < b.x + b.w && z > b.y && z < b.y + b.h;
    const t = this.L.trays.find(inside);
    return t ? t.bands.find(inside)?.id || t.root : null;
  }
  pullTo(e) {
    const p = this.pull, [x, z] = this.toBoard(...this.local(e)), n = p.step;
    const at = [Math.round((x + p.dx) / n) * n - p.ox, Math.round((z + p.dz) / n) * n - p.oy];
    if (at[0] === p.at[0] && at[1] === p.at[1]) return;
    p.at = at;
    this.update(this.state, this.ui);
  }
  // 畳んだ盤で、台座や単体の部品を動かす。詳しい盤の並びは変えない
  slideTo(e) {
    const s = this.slide, [x, z] = this.toBoard(...this.local(e)), at = [Math.round(x + s.dx), Math.round(z + s.dz)];
    if (at[0] === s.at[0] && at[1] === s.at[1]) return;
    s.at = at;
    this.update(this.state, this.ui);
  }
  release(cancel) {
    if (this.slide) {
      const spots = this.L.spots;
      this.slide = null;
      this.host.classList.remove('grabbing');
      if (cancel) this.update(this.state, this.ui); else this.hooks.onFold(spots);
      return;
    }
    if (this.pull && !this.drag) {
      const now = this.settled(this.pull);
      this.pull = null;
      this.host.classList.remove('grabbing');
      if (cancel) this.update(this.state, this.ui); else this.hooks.onTray(...now);
      return;
    }
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    clearTimeout(this.panTimer);
    this.host.classList.remove('grabbing');
    if (d.id) d.mesh.position.copy(d.home); else { this.layers.tile.remove(d.mesh); }
    if (d.follow && !cancel) d.settled = this.settled(this.pull);
    this.pull = null;
    const ok = !cancel && d.target && d.check.ok;
    this.hooks.onDrop(ok ? d : null, d, cancel);
  }
  setCarry(c) {
    if (this.carryMesh) { this.layers.tile.remove(this.carryMesh); this.carryMesh = null; }
    this.carry = c;
    if (c) {
      const { col, row } = c.target, moving = new Set(c.id ? subtree(this.state, c.id).map((i) => i.id) : []);
      const n = sizeOf(c.part), h = n / 2;
      // 大きな部品は、覆っているマスのどれかに載せ先があれば、そこを選ぶ
      const ons = [[h, h], ...(n > 1 ? [[0.5, 0.5], [1.5, 0.5], [0.5, 1.5], [1.5, 1.5]] : [])].map(([a, b]) => this.hitCell(col + a, row + b, moving)).filter(Boolean);
      const on = ons.find((q) => canPlace(this.state, c.part, { on: q }, c.id).ok) || this.hitCell(col + h, row + h, moving);
      c.target = { col, row, ...(on && { on }) };
      c.check = this.can(c.part, c.target, c.id);
      const m = (this.carryMesh = this.makeTile(c.part));
      m.position.set(c.target.col + h, LIFT, c.target.row + h);
      m.scale.setScalar(1.08);
      m.getObjectByName('rim').visible = true;
      this.layers.tile.add(m);
      this.hooks.onHover?.(c.check, c.target);
    }
    this.marks();
    this.draw();
  }
  pointers() {
    const el = this.host, live = new Map();
    let press = null, pinch = null, hold = 0;
    const stop = () => { clearTimeout(hold); press = null; };
    el.addEventListener('pointerdown', (e) => {
      if (e.button || e.target.closest('button,.no-board')) return;
      live.set(e.pointerId, this.local(e));
      el.setPointerCapture(e.pointerId);
      if (live.size === 2) {
        stop(); this.release(true);
        const [a, b] = [...live.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: this.zoom };
        return;
      }
      const [x, y] = this.local(e);
      const finger = e.pointerType === 'touch';   // 指のドラッグは机を動かすだけ。部品はタップと小さいボタンで扱う
      const only = finger && this.ui.linkKind ? this.ui.candidates : null, on = this.hit(x, y);
      const id = (finger && !this.carry && !only?.has(on) && (only || !on) && this.nearHit(x, y, only)) || on || null;
      const tray = e.target.closest('.grip')?.dataset.tray || (!id && this.boxAt(...this.toBoard(x, y)));
      press = { x, y, id: e.target.closest('.grip') ? null : id, tray, c: [...this.center], moved: false, e, finger, grip: !!e.target.closest('.grip') };
      if (press.id) hold = setTimeout(() => { if (press && !press.moved) { stop(); this.hooks.onHold(id); } }, 550);
      press.block = this.blockAt(...this.toBoard(x, y));
      if (!press.id && press.block) { press.id = press.block.root; hold = setTimeout(() => { if (press && !press.moved) { const b = press.block; stop(); this.hooks.onBlock(b); } }, 550); }
    });
    el.addEventListener('pointermove', (e) => {
      if (live.has(e.pointerId)) live.set(e.pointerId, this.local(e));
      if (pinch && live.size >= 2) {
        const [a, b] = [...live.values()];
        this.setZoom((pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1])) / pinch.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        return;
      }
      if (this.drag?.pointer === e.pointerId) { this.dragTo(e); return; }
      if (this.pull?.pointer === e.pointerId) { this.pullTo(e); return; }
      if (this.slide?.pointer === e.pointerId) { this.slideTo(e); return; }
      if (!press) return;
      const [x, y] = this.local(e), dx = x - press.x, dy = y - press.y;
      if (!press.moved && Math.hypot(dx, dy) < 6) return;
      press.moved = true;
      clearTimeout(hold);
      const key = this.ui.fold && (press.block?.key || (press.id && this.state.inst[press.id].pos ? press.id : null));
      if (this.ui.fold && !key) { press.id = press.tray = null; }   // 開いた機械の中身は、詳しい盤で並べる
      if (press.finger) { this.tracking = false; this.center = [press.c[0] - dx / this.cell, press.c[1] - dy / this.cell]; this.move(); return; }
      if (key && !this.ui.linkKind && !this.carry && this.hooks.canDrag()) {
        const at = this.L.spots[key], [bx, bz] = this.toBoard(press.x, press.y);
        this.slide = { key, at, fix: { ...this.L.spots }, pointer: e.pointerId, dx: at[0] - bx, dz: at[1] - bz };
        press = null;
        this.host.classList.add('grabbing');
        this.slideTo(e);
      } else if (press.id && !this.ui.linkKind && !this.carry && this.hooks.canDrag()) {
        const id = press.id; press = null;
        this.grab(this.state.inst[id].part, id, e);
      } else if (press.tray && !this.ui.linkKind && !this.carry && this.hooks.canDrag()) {
        const h = this.held(press.tray), [bx, bz] = this.toBoard(press.x, press.y);
        this.pull = { ...h, id: press.tray, pointer: e.pointerId, dx: h.x - bx, dz: h.y - bz, at: this.offset(press.tray) };
        press = null;
        this.host.classList.add('grabbing');
        this.pullTo(e);
      } else { this.tracking = false; this.center = [press.c[0] - dx / this.cell, press.c[1] - dy / this.cell]; this.move(); }
    });
    const up = (e, cancel) => {
      live.delete(e.pointerId);
      if (live.size < 2) pinch = null;
      if ((this.drag || this.pull || this.slide)?.pointer === e.pointerId) { this.release(cancel); stop(); return; }
      if (press && !press.moved && !cancel) {
        const [x, z] = this.toBoard(press.x, press.y);
        this.hooks.onTap(press.id, { ...this.target(press.x, press.y, this.carry?.id, this.carry?.part || 'webui'), col: Math.floor(x), row: Math.floor(z), x, z, tray: press.grip ? press.tray : null, block: press.block });
      }
      stop();
    };
    el.addEventListener('pointerup', (e) => up(e, false));
    el.addEventListener('pointercancel', (e) => up(e, true));
    // 盤を押した指を離すと、その下に小さいボタンが出ることがある。同じタップがボタンまで押さないようにする
    el.addEventListener('touchend', (e) => { if (e.cancelable && !e.target.closest('button,a,.no-board')) e.preventDefault(); }, { passive: false });
    el.addEventListener('wheel', (e) => {
      if (e.target.closest('.no-board')) return;
      e.preventDefault();
      const [x, y] = this.local(e);
      this.setZoom(this.zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), x, y);
    }, { passive: false });
    addEventListener('blur', () => this.release(true));
  }
}
