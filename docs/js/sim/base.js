// 応用編の机の下に置く、依頼主がふだん使っているシステム。どの注文でも同じ部品を同じ場所に、配線を済ませて置く
import { add, link, list } from './board.js';
import { check, why } from './check.js';

const SEAT = { webui: [1, 11], dns: [4, 9], alb: [4, 11], ec2: [7, 9], rds: [13, 9], elasticache: [13, 11], s3: [15, 10] };
const NAME = { webui: 'WebUI', dns: 'Route 53', alb: 'ALB', container: 'Docker', rds: 'Amazon RDS', elasticache: 'ElastiCache', s3: 'Amazon S3' };
const INSIDE = { container: [0, 0], linux: [2.5, 0], sg: [2.5, 1.5] };
const LINES = [['webui', 'dns'], ['webui', 'alb'], ['alb', 'container'], ['container', 'rds'], ['container', 'elasticache'], ['container', 's3']];

// who: 画面を使う人。up: 主題になるので上へ出す部品 { 部品: { pos, tag, cfg, locked } }。二つに増やさず、線でつないだまま動かす
// ここの部品も線も、ほかと同じに動かせて外せる。切れたら routine が知らせる
export function lay(s, who, up = {}) {
  const id = {}, own = (part, opt) => { id[part] = add(s, part, opt); if (!up[part]) s.inst[id[part]].base = true; return id[part]; };
  for (const [part, pos] of Object.entries(SEAT)) own(part, { pos, ...(part === 'webui' && { tag: who }), ...up[part] });
  // 機械を上へ出すときは、中身も一緒に出す。場所を取るので、門番は省く
  const kin = (part, host) => { own(part, { host }); if (up.ec2) delete s.inst[id[part]].base; s.inst[id[part]].tray = INSIDE[part]; };
  kin('linux', id.ec2); kin('container', id.linux);
  if (!up.ec2) kin('sg', id.ec2);
  for (const [a, b] of LINES) tie(s, id[a], id[b]);
  s.base = true;
  return id;
}
// 基本システムの線
export function tie(s, a, b) { if (link(s, 'request', a, b).ok) s.links.at(-1).base = true; }
// もう一台の受付。同じ中身を載せ、ALB からの線と台帳への線を引く
export function second(s, id, opt) {
  const ec2 = add(s, 'ec2', opt), linux = add(s, 'linux', { host: ec2 }), box = add(s, 'container', { host: linux });
  s.inst[linux].tray = INSIDE.linux; s.inst[box].tray = INSIDE.container;
  link(s, 'request', id.alb, box); link(s, 'request', box, id.rds);
  return ec2;
}
export const hasBase = (s) => !!s.base;

// 枠で囲む範囲。L は layout.js の arrange の結果
export function baseBox(s, L) {
  const ids = list(s).filter((i) => i.base && i.pos).map((i) => i.id);
  if (!ids.length) return null;
  const rs = [...ids.map((i) => { const [x, y, n] = L.pos.get(i); return [x - n / 2, y - n / 2, x + n / 2, y + n / 2]; }), ...L.trays.filter((t) => ids.includes(t.root)).map((t) => [t.x, t.y, t.x + t.w, t.y + t.h])];
  const x = Math.min(...rs.map((r) => r[0])) - 0.4, y = Math.min(...rs.map((r) => r[1])) - 0.4;
  return { x, y, w: Math.max(...rs.map((r) => r[2])) + 0.4 - x, h: Math.max(...rs.map((r) => r[3])) + 0.4 - y };
}
// ふだんの仕事が動いているようす。切れていたら、不合格の条件を一つ返す
export function routine(m) {
  const go = (i, part) => i && m.outs(i.id, 'request').find((o) => o.to.part === part && m.running(o.to)), clock = m.clock;
  const screens = m.part('webui'), web = screens.find((i) => go(i, 'alb')) || screens.find((i) => i.base) || screens[0];
  const label = (i, part) => `${i ? m.label(i) : NAME.webui} から ${NAME[part]} へ、通信の線`;
  let lack = null;
  const ask = (i, part) => { const o = go(i, part); if (!o) lack ||= { at: i?.id, part: label(i, part) }; return o; };
  const a = ask(web, 'alb'), most = (o) => ['rds', 'elasticache', 's3'].filter((p) => go(o.to, p)).length,
    desks = a ? m.outs(a.to.id, 'request').filter((o) => o.to.part === 'container' && m.running(o.to)) : [], c = desks.sort((x, y) => most(y) - most(x))[0] || (a && ask(a.to, 'container'));   // 受付が何台あっても、いちばんつながっている一台を見る
  ask(web, 'dns');
  const ends = c ? ['rds', 'elasticache', 's3'].map((p) => ask(c.to, p)) : [];
  m.clock = 'ふだん';
  if (c) m.say(`${web.tag || 'お客さん'}の画面が、受付に頼む`, { via: [a.link.id, c.link.id], kind: 'request' });
  if (ends[0]) m.say('受付が、台帳から答えをそろえる', { via: [ends[0].link.id], kind: 'request' });
  if (lack) m.bad('基本システムが、途中で切れている', { at: lack.at, soft: true });
  m.clock = clock;
  return lack && check('ふだんの仕事も、これまでどおり続く', false, '途中で切れている', why('主題とは別に、ふだんの仕事が止まっている', '机の下の基本システム。「戻す」で一手ずつ戻せます', lack.part, lack.at));
}
