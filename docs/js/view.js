// 盤面の描画と指の動き。視点と倍率はここだけが持ち、試験の判定には渡さない。
import * as T from '../vendor/three.module.js';
import { COLS, ROWS, list, subtree, rootOf, canPlace, at as cellAt } from './sim/board.js';
import { arrange, shown, routes } from './layout.js';

export const COLOR = {
  navy: 0x000871, deep: 0x04034d, violet: 0x8854f3, blue: 0x639bff, mint: 0x63ffba,
  orange: 0xff8c5c, pink: 0xff79ae, yellow: 0xfff982, white: 0xffffff, cyan: 0x5fe8ff,
};
// 線は編んだ被覆のケーブル。通信は斜めの編み目、物は縦横の網目にして、色が見分けにくくても区別できる
const WIRE = {
  request: { tip: COLOR.mint, dark: '#0f8f78', mid: '#35d9a4', light: '#b9ffe2', weave: 'braid' },
  data: { tip: COLOR.blue, dark: '#2a49b8', mid: '#639bff', light: '#d3e2ff', weave: 'net' },
};
const CABLE = 0.085;
// 線を流れるパケット。頼みごとは封筒、返事はひもを掛けた小包、失敗は警告柄の包みにして、色が見分けにくくても区別できる
const packetMats = {};
function packetMat(type) {
  if (packetMats[type]) return packetMats[type];
  const n = 128, c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = c.height = n;
  const [paper, thread, ink] = { request: ['#fff27a', '#e2c93c', '#7a5b00'], response: ['#efe6ff', '#b79cf5', '#5b2fc4'], deny: ['#ff9d70', '#e8622c', '#5a1500'] }[type];
  g.beginPath(); g.roundRect(4, 4, 120, 120, 14); g.fillStyle = '#02023a'; g.fill();
  g.beginPath(); g.roundRect(11, 11, 106, 106, 9); g.clip();
  g.fillStyle = paper; g.fillRect(0, 0, n, n);
  // 紙や布の織り目
  g.strokeStyle = thread; g.lineWidth = 2; g.globalAlpha = 0.55;
  for (let k = -n; k < n * 2; k += 9) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + n, n); g.moveTo(k + n, 0); g.lineTo(k, n); g.stroke(); }
  g.globalAlpha = 1; g.strokeStyle = ink; g.fillStyle = ink; g.lineJoin = g.lineCap = 'round'; g.lineWidth = 7;
  const path = (...p) => { g.beginPath(); p.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
  if (type === 'request') {
    path([14, 114], [50, 66]); path([114, 114], [78, 66]);
    g.beginPath(); g.moveTo(11, 14); g.lineTo(64, 76); g.lineTo(117, 14); g.closePath(); g.fillStyle = '#fffbd0'; g.fill(); g.stroke();
    g.beginPath(); g.arc(64, 72, 13, 0, 7); g.fillStyle = '#ff5f8f'; g.fill(); g.lineWidth = 5; g.stroke();
  } else if (type === 'response') {
    g.fillStyle = '#8854f3'; g.fillRect(54, 0, 20, n); g.fillRect(0, 54, n, 20);
    g.fillStyle = '#cdbcff'; g.fillRect(61, 0, 5, n); g.fillRect(0, 61, n, 5);
    g.fillStyle = '#63ffba'; g.lineWidth = 5;
    for (const d of [-1, 1]) { g.beginPath(); g.ellipse(64 + d * 17, 52, 17, 11, d * 0.5, 0, 7); g.fill(); g.stroke(); }
    g.beginPath(); g.arc(64, 60, 9, 0, 7); g.fill(); g.stroke();
  } else {
    g.lineWidth = 13; g.globalAlpha = 0.85;
    for (let k = -n; k < n * 2; k += 34) path([k, n], [k + n, 0]);
    g.globalAlpha = 1; g.beginPath(); g.arc(64, 64, 35, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 6; g.stroke();
    g.lineWidth = 12; path([50, 50], [78, 78]); path([78, 50], [50, 78]);
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  const m = new T.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false });
  m.userData.keep = true;
  return (packetMats[type] = m);
}
const wireMats = {};
function wireMat(kind, dim) {
  const key = kind + dim;
  if (wireMats[key]) return wireMats[key];
  const k = WIRE[kind], n = 64, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  g.fillStyle = k.dark; g.fillRect(0, 0, n, n);
  const strand = (color, width, dir) => {
    g.strokeStyle = color; g.lineWidth = width;
    for (let i = -n; i <= n * 2; i += n / 2) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + dir * n, n); g.stroke(); }
  };
  if (k.weave === 'braid') {
    strand(k.mid, 13, 1); strand(k.dark, 19, -1); strand(k.mid, 13, -1);
    strand(k.light, 4, -1);
    // 上下が入れ替わって見えるように、交点の半分だけ反対向きの糸を上に出す
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
      g.save(); g.beginPath(); g.rect(x * 32 + (y ? 0 : 16) - 8, y * 32 + 8, 16, 16); g.clip();
      strand(k.dark, 19, 1); strand(k.mid, 13, 1); strand(k.light, 4, 1); g.restore();
    }
  } else {
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const up = (x + y) % 2;
      g.fillStyle = up ? k.mid : k.light;
      g.fillRect(x * 16 + (up ? 1 : 4), y * 16 + (up ? 4 : 1), up ? 14 : 8, up ? 8 : 14);
    }
  }
  // 両端を暗くして、丸い断面に見せる
  const shade = g.createLinearGradient(0, 0, 0, n);
  shade.addColorStop(0, 'rgba(2,2,58,.75)'); shade.addColorStop(0.3, 'rgba(2,2,58,0)');
  shade.addColorStop(0.7, 'rgba(2,2,58,0)'); shade.addColorStop(1, 'rgba(2,2,58,.75)');
  g.fillStyle = shade; g.fillRect(0, 0, n, n);
  const t = new T.CanvasTexture(c);
  t.wrapS = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  const m = new T.MeshBasicMaterial({ map: t, side: T.DoubleSide, color: dim ? 0x55559a : 0xffffff });
  m.userData.keep = true;
  return (wireMats[key] = m);
}
const TILT = (24 * Math.PI) / 180, TILE = 0.92, FACE = 0.86, THICK = 0.2, LIFT = 0.55, LINK_Y = 0.4;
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
const GEO = {
  body: slab(TILE, 0.05, THICK), rim: slab(TILE + 0.1, 0.08, 0), shadow: slab(TILE + 0.04, 0.06, 0),
  face: new T.PlaneGeometry(FACE, FACE).rotateX(-Math.PI / 2), quad: new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
};
const MAT = {
  side: flat(0x7a4be0), top: flat(0xb99cff), shadow: flat(0x01012c, { transparent: true, opacity: 0.6, depthWrite: false }),
};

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
  makeTile(part) {
    const g = new T.Group();
    const sh = new T.Mesh(GEO.shadow, MAT.shadow); sh.position.set(0.05, 0.03, 0.12); sh.name = 'shadow';
    const rim = new T.Mesh(GEO.rim, flat(COLOR.yellow)); rim.name = 'rim'; rim.visible = false; rim.position.y = 0.05;
    const body = new T.Mesh(GEO.body, [MAT.top, MAT.side]);
    const face = new T.Mesh(GEO.face, new T.MeshBasicMaterial({ map: this.map(part) }));
    face.position.y = THICK + 0.01; face.name = 'face';
    g.add(sh, rim, body, face);
    return g;
  }

  // ---- 状態を写す ----
  update(state, ui) {
    this.state = state;
    this.ui = ui;
    this.L = arrange(state, this.memo);
    const keep = new Set(this.L.pos.keys());
    for (const [id, t] of this.tiles) if (!keep.has(id) || t.userData.part !== state.inst[id].part) {
      this.layers.tile.remove(t); t.getObjectByName('face').material.dispose(); this.tiles.delete(id);
    }
    for (const [id, [x, z]] of this.L.pos) {
      const i = state.inst[id];
      let t = this.tiles.get(id);
      if (!t) { t = this.makeTile(i.part); t.userData.part = i.part; this.tiles.set(id, t); this.layers.tile.add(t); }
      t.position.set(x, 0, z);
      t.scale.setScalar(1);
      const inside = ui.candidates && subtree(state, id).some((c) => ui.candidates.has(c.id) && (c.id === id || !this.L.pos.has(c.id)));
      const rim = t.getObjectByName('rim');
      const on = (ui.candidates ? ui.linkFrom : ui.selected) === id || ui.pulse === id;
      rim.visible = on || !!inside;
      if (ui.snap === id) t.scale.setScalar(1.08);
      rim.material.color.set(ui.snap === id || ui.linkFrom === id || (ui.selected === id && !ui.candidates) ? COLOR.yellow : ui.pulse === id ? (ui.pulseBad ? COLOR.orange : COLOR.yellow) : COLOR.mint);
      t.getObjectByName('face').material.color.set(ui.candidates && !inside && id !== ui.linkFrom ? 0x6a6a9a : 0xffffff);
    }
    this.marks();
    this.route();
    this.overlay();
    this.draw();
  }
  clear(g) { for (const c of [...g.children]) { g.remove(c); c.geometry !== GEO.quad && c.geometry?.dispose?.(); if (!c.material?.userData.keep) c.material?.dispose?.(); } }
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
    if (d?.target) {
      const { ok } = d.check;
      const on = d.target.on || (d.check.host && cellAt(this.state, d.target.col, d.target.row)?.id);
      const p = on && this.L.pos.get(shown(this.state, this.L, on));
      const [x, z] = p ? [p[0] - 0.5, p[1] - 0.5] : [d.target.col, d.target.row];
      const c = ok ? COLOR.cyan : COLOR.orange, y = p ? THICK + 0.05 : 0.02;
      this.rect(g, x, z, 1, 1, c, y, p ? 0.35 : 0.22);
      this.frame(g, x, z, 1, 1, c, y + 0.01, 0.05, 0.2);
      if (!ok) this.cross(g, x + 0.5, z + 0.5, y + 0.02);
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
      if (a !== b) ends.push({ id: l.id, kind: l.kind, from: L.pos.get(a), to: L.pos.get(b) });
    }
    const key = JSON.stringify([ends, [...L.pos.values()]]);
    if (key !== this.routeKey) {
      this.routeKey = key;
      this.paths = routes(ends, [...L.pos.values()]);
      for (const e of ends) if (!this.paths.has(e.id)) this.paths.set(e.id, [e.from, e.to]);
    }
    const g = this.layers.wire;
    this.clear(g);
    if (this.ui.lens !== 'request') return;
    for (const e of ends) this.wire(g, this.paths.get(e.id), e.kind, this.ui.focusLinks && !this.ui.focusLinks.has(e.id), { way: [e.to[0] - e.from[0], e.to[1] - e.from[1]] });
    if (this.linkDrag) this.wire(g, this.linkDrag, this.ui.linkKind, false, { lift: LINK_Y });
  }
  // 二点を結ぶ帯。u を長さ方向にとり、編み目の大きさを一定に保つ
  strip(g, a, b, w, mat, y) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.001) return;
    const nx = (-(b[1] - a[1]) / len) * (w / 2), nz = ((b[0] - a[0]) / len) * (w / 2), u = len / CABLE;
    const q = new T.BufferGeometry();
    q.setAttribute('position', new T.Float32BufferAttribute([a[0] - nx, 0, a[1] - nz, b[0] - nx, 0, b[1] - nz, b[0] + nx, 0, b[1] + nz, a[0] + nx, 0, a[1] + nz], 3));
    q.setAttribute('uv', new T.Float32BufferAttribute([0, 0, u, 0, u, 1, 0, 1], 2));
    q.setIndex([0, 1, 2, 0, 2, 3]);
    const m = new T.Mesh(q, mat);
    m.position.y = y;
    g.add(m);
  }
  wire(g, pts, kind, dim, { lift = 0, way = [1, 0] } = {}) {
    let y = 0.012 + lift;
    const len = pts.slice(1).reduce((n, p, i) => n + Math.abs(p[0] - pts[i][0]) + Math.abs(p[1] - pts[i][1]), 0);
    if (len < 0.2) {   // 隣り合う部品は、継ぎ目の上に短い線を渡す
      const [x, z] = pts[0], dx = Math.sign(Math.round(way[0])) * 0.12, dz = Math.sign(Math.round(way[1])) * 0.12;
      pts = dx ? [[x - dx, z], [x + dx, z]] : [[x, z - dz], [x, z + dz]];
      y = THICK + 0.03;
    }
    const edge = flat(0x02023a, { side: T.DoubleSide }), mat = wireMat(kind, dim), half = CABLE / 2;
    const e = pts.at(-1), p = pts.at(-2), L = Math.hypot(e[0] - p[0], e[1] - p[1]) || 1, dx = (e[0] - p[0]) / L, dz = (e[1] - p[1]) / L;
    const head = Math.min(0.15, L * 0.7);
    for (const [w, m, h] of [[CABLE + 0.035, edge, 0], [CABLE, mat, 0.003]]) {
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / n, uz = (b[1] - a[1]) / n;
        const back = i > 1 ? w / 2 : 0, fore = i < pts.length - 1 ? w / 2 : -head * 0.8;
        this.strip(g, [a[0] - ux * back, a[1] - uz * back], [b[0] + ux * fore, b[1] + uz * fore], w, m, y + h + i * 0.0002);
      }
    }
    // 差込口の形をした矢印
    const tri = (len, wide, color, h) => {
      const q = new T.BufferGeometry(), bx = e[0] - dx * len, bz = e[1] - dz * len;
      q.setAttribute('position', new T.Float32BufferAttribute([e[0], 0, e[1], bx - dz * wide, 0, bz + dx * wide, bx + dz * wide, 0, bz - dx * wide], 3));
      const m = new T.Mesh(q, flat(color, { side: T.DoubleSide }));
      m.position.y = y + h;
      g.add(m);
    };
    tri(head + 0.03, half + 0.07, 0x02023a, 0.006);
    tri(head, half + 0.035, dim ? 0x4a4a92 : WIRE[kind].tip, 0.008);
  }

  // パケットを線に沿って流す。終わるか止められるまで待つ
  async flow(linkId, { rev, bad }, alive) {
    const p = this.paths?.get(linkId);
    if (!p || this.reduced.matches || this.ui.lens !== 'request') return;
    let pts = rev ? [...p].reverse() : p;
    if (pts.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0) < 0.6) {   // 隣り合う部品では、絵の上まで動かして見せる
      const l = this.state.links.find((x) => x.id === linkId), [a, b] = [l.from, l.to].map((id) => this.L.pos.get(shown(this.state, this.L, id)));
      const at = (f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      pts = rev ? [at(0.8), at(0.2)] : [at(0.2), at(0.8)];
    }
    const seg = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]));
    const len = seg.reduce((a, b) => a + b, 0);
    const g = this.layers.fx, SIZE = 0.44;
    const shadow = this.rect(g, 0, 0, SIZE, SIZE, 0x01012c, 0, 0.5);
    const packet = new T.Mesh(GEO.quad, packetMat(bad ? 'deny' : rev ? 'response' : 'request'));
    packet.renderOrder = 2;
    g.add(packet);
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
        const [x, z0] = where(f * len), z = z0 + (THICK + 0.1) * Math.tan(this.tilt), size = SIZE * Math.min(1, 0.4 + (f * dur) / 200);
        packet.position.set(x, THICK + 0.1, z); packet.scale.set(size, 1, size);
        shadow.position.set(x + 0.05, THICK + 0.05, z + 0.07); shadow.scale.set(size, 1, size);
        this.draw();
        if (f < 1 && alive()) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
    if (bad && alive()) {
      const [x, z] = pts.at(-1);
      this.cross(g, x, z, THICK + 0.08);
      this.draw();
      await new Promise((r) => setTimeout(r, 350));
    }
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
    const before = this.toBoard(px, py);
    this.zoom = Math.min(1.6, Math.max(this.fitZoom < 0.5 ? this.fitZoom : 0.5, z));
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
  // 使っている範囲が入るように寄せる。遠すぎるときだけ縮める
  reveal(ids, pad = { l: 0, r: 0, t: 0, b: 0 }) {
    const ps = ids.map((i) => this.L.pos.get(i)).filter(Boolean);
    if (!ps.length) return;
    const x0 = Math.min(...ps.map((p) => p[0])) - 0.7, x1 = Math.max(...ps.map((p) => p[0])) + 0.7;
    const y0 = Math.min(...ps.map((p) => p[1])) - 0.8, y1 = Math.max(...ps.map((p) => p[1])) + 0.8;
    const w = Math.max(100, this.W - pad.l - pad.r), h = Math.max(100, this.H - pad.t - pad.b), c1 = this.cell / this.zoom;
    const need = Math.min(w / (x1 - x0) / c1, h / (y1 - y0) / c1);
    if (need < this.zoom) this.zoom = Math.max(0.5, need);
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
    if (this.reduced.matches) { this.tilt = to; this.move(); return; }
    const step = (t) => {
      const f = Math.min(1, (t - t0) / 220);
      this.tilt = from + (to - from) * f;
      this.move();
      if (f < 1) requestAnimationFrame(step);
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
    const xs = ps.map((p) => p[0]).concat(ts.flatMap((t) => [t.x, t.x + t.w])), ys = ps.map((p) => p[1]).concat(ts.flatMap((t) => [t.y, t.y + t.h]));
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
    for (const [id, text] of chips) {
      const p = this.L.pos.get(id);
      if (!p) continue;
      const [x, y] = this.toScreen(p[0], p[1] - 0.34, THICK), w = g.measureText(text).width + 16;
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
    for (const i of this.items || []) {
      const p = this.L.pos.get(i.id);
      if (!p) continue;
      const [x, y] = this.toScreen(p[0] + i.dx, p[1] + i.dy, i.y ?? THICK);
      i.el.style.transform = `translate(${x}px,${y}px)`;
      if (i.size) i.el.style.width = i.el.style.height = `${this.cell * i.size}px`;
    }
    this.hooks.onLayout?.();
  }

  // ---- 指の動き ----
  hit(px, py) {
    const [x, z] = this.toBoard(px, py, THICK);
    for (const [id, p] of this.L.pos) if (Math.abs(p[0] - x) <= 0.47 && Math.abs(p[1] - z) <= 0.5) return id;
    return null;
  }
  // 引いている線の先。つなげる部品が近ければ、そこに吸い付く
  aim(px, py, from, candidates, port) {
    const over = this.hit(px, py), [x, z] = this.toBoard(px, py, THICK);
    let best = over && candidates.has(over) ? over : null, d = 1.05;
    if (!best) for (const id of candidates) {
      const p = this.L.pos.get(shown(this.state, this.L, id)), n = p ? Math.hypot(p[0] - x, p[1] - z) : 9;
      if (n < d) { d = n; best = id; }
    }
    const a = this.L.pos.get(from);
    let end = this.toBoard(px, py, LINK_Y);
    if (best) {
      const p = this.L.pos.get(shown(this.state, this.L, best)), k = 0.46 / Math.max(Math.abs(a[0] - p[0]), Math.abs(a[1] - p[1]), 0.46);
      end = [p[0] + (a[0] - p[0]) * k, p[1] + (a[1] - p[1]) * k];
    }
    // 掴んだ端子から線が出る。端子とは高さが違うので、見かけの位置を合わせる
    const start = [a[0] + port[0], a[1] + port[1] + (LINK_Y - THICK) * Math.tan(this.tilt)];
    return { snap: best, over, line: [start, end] };
  }
  hitCell(x, z, moving) {
    for (const [id, p] of this.L.pos) if (!moving.has(id) && Math.abs(p[0] - x) <= 0.5 && Math.abs(p[1] - z) <= 0.5) return id;
    return this.trayAt(x, z, moving);
  }
  local(e) { const r = this.host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  target(px, py, movingId, part) {
    if (px < 0 || py < 0 || px > this.W || py > this.H) return { target: null, check: { ok: false, why: '盤の外です' } };
    const moving = movingId ? new Set(subtree(this.state, movingId).map((i) => i.id)) : new Set();
    const [x, z] = this.toBoard(px, py);
    const on = this.hitCell(x, z, moving);
    const target = on ? { on, col: Math.floor(x), row: Math.floor(z) } : { col: Math.floor(x), row: Math.floor(z) };
    return { target, check: canPlace(this.state, part, target, movingId) };
  }
  // 広げた中身の余白も、その機械の上とみなす
  trayAt(x, z, moving = new Set()) {
    return this.L.trays.find((t) => !moving.has(t.root) && x > t.x && x < t.x + t.w && z > t.y && z < t.y + t.h)?.root || null;
  }
  // 棚からも盤からも同じ手つきで掴む
  grab(part, id, e) {
    const mesh = id ? this.tiles.get(id) : this.makeTile(part);
    if (!id) this.layers.tile.add(mesh);
    this.drag = { part, id, mesh, home: mesh.position.clone(), pointer: e.pointerId };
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
    d.mesh.position.set(x, LIFT, z);
    Object.assign(d, this.target(px, py, d.id, d.part));
    this.marks();
    this.draw();
    this.hooks.onHover?.(d.check, d.target);
    this.autopan(px, py);
  }
  autopan(px, py) {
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
  release(cancel) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    clearTimeout(this.panTimer);
    this.host.classList.remove('grabbing');
    if (d.id) d.mesh.position.copy(d.home); else { this.layers.tile.remove(d.mesh); }
    const ok = !cancel && d.target && d.check.ok;
    this.hooks.onDrop(ok ? d : null, d, cancel);
  }
  setCarry(c) {
    if (this.carryMesh) { this.layers.tile.remove(this.carryMesh); this.carryMesh = null; }
    this.carry = c;
    if (c) {
      const { col, row } = c.target, moving = new Set(c.id ? subtree(this.state, c.id).map((i) => i.id) : []);
      const on = this.hitCell(col + 0.5, row + 0.5, moving);
      c.target = { col, row, ...(on && { on }) };
      c.check = canPlace(this.state, c.part, c.target, c.id);
      const m = (this.carryMesh = this.makeTile(c.part));
      m.position.set(c.target.col + 0.5, LIFT, c.target.row + 0.5);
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
      const id = this.hit(x, y);
      press = { x, y, id, c: [...this.center], moved: false, e };
      if (id) hold = setTimeout(() => { if (press && !press.moved) { stop(); this.hooks.onHold(id); } }, 550);
    });
    el.addEventListener('pointermove', (e) => {
      if (live.has(e.pointerId)) live.set(e.pointerId, this.local(e));
      if (pinch && live.size >= 2) {
        const [a, b] = [...live.values()];
        this.setZoom((pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1])) / pinch.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        return;
      }
      if (this.drag?.pointer === e.pointerId) { this.dragTo(e); return; }
      if (!press) return;
      const [x, y] = this.local(e), dx = x - press.x, dy = y - press.y;
      if (!press.moved && Math.hypot(dx, dy) < 6) return;
      press.moved = true;
      clearTimeout(hold);
      if (press.id && !this.ui.linkKind && !this.carry && this.hooks.canDrag()) {
        const id = press.id; press = null;
        this.grab(this.state.inst[id].part, id, e);
      } else { this.center = [press.c[0] - dx / this.cell, press.c[1] - dy / this.cell]; this.move(); }
    });
    const up = (e, cancel) => {
      live.delete(e.pointerId);
      if (live.size < 2) pinch = null;
      if (this.drag?.pointer === e.pointerId) { this.release(cancel); stop(); return; }
      if (press && !press.moved && !cancel) {
        const [x, z] = this.toBoard(press.x, press.y);
        this.hooks.onTap(press.id, { ...this.target(press.x, press.y, this.carry?.id, this.carry?.part || 'webui'), col: Math.floor(x), row: Math.floor(z) });
      }
      stop();
    };
    el.addEventListener('pointerup', (e) => up(e, false));
    el.addEventListener('pointercancel', (e) => up(e, true));
    el.addEventListener('wheel', (e) => {
      if (e.target.closest('.no-board')) return;
      e.preventDefault();
      const [x, y] = this.local(e);
      this.setZoom(this.zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), x, y);
    }, { passive: false });
    addEventListener('blur', () => this.release(true));
  }
}
