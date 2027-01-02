// 写真配信の比較で使う、写真の置き場。配る側が読む線と、店のサーバが写真を送る線を、そろえて扱う
import { link, list } from './board.js';
import { check, why } from './check.js';

const STORES = ['disk', 'ebs'], NAME = { disk: 'Disk', ebs: 'EBS', s3: 'S3' };
const web = (s) => list(s).find((i) => i.part === 'nginx' && !i.base), app = (s) => list(s).find((i) => i.part === 'app');
const shelf = (s, part) => list(s).find((i) => i.part === part && i.tag === '写真入り');

// B案の机で、EC2のNGINXが写真を読む先
export function storeOf(s) {
  const w = web(s), l = w && s.links.find((x) => x.from === w.id && STORES.includes(s.inst[x.to].part) && !s.inst[x.to].base);
  return l ? s.inst[l.to].part : null;
}
// 読む線と送る線を、まとめてつなぎ替える。EBSはEC2に付いたドライブなので、店からはEC2に頼んで書き込んでもらう
export function setStore(s, part) {
  const w = web(s), a = app(s), to = shelf(s, part), ec2 = list(s).find((i) => i.part === 'ec2');
  if (!w || !to) return false;
  const old = new Set([...STORES.map((x) => shelf(s, x)?.id), ec2?.id]);
  s.links = s.links.filter((l) => !([w.id, a?.id].includes(l.from) && old.has(l.to)));
  if (a) { if (part === 'ebs') link(s, 'request', a.id, ec2.id); else link(s, 'data', a.id, to.id); }
  return link(s, 'data', w.id, to.id);
}
// 店に入った新しい写真が、配る側の読む置き場まで届くか
export function feed(m, part) {
  const a = m.part('app').find((i) => m.running(i)), to = part && shelf(m.s, part), clock = m.clock;
  const first = a && m.outs(a.id, part === 'disk' ? 'data' : 'request').find((o) => (part === 'ebs' ? o.to.part === 'ec2' : o.to === to));
  const last = part === 'ebs' && first ? m.outs(web(m.s).id, 'data').find((o) => o.to === to) : null, ok = !!first && (part !== 'ebs' || !!last);
  m.clock = '前の日';
  if (ok) {
    m.say({ disk: '店に入った新しい写真を、受付のプログラムが店のDiskにしまう', ebs: '店に入った新しい写真を、受付のプログラムがEC2へ送る', s3: '店に入った新しい写真を、受付のプログラムが保管庫へ送る' }[part], { via: [first.link.id], kind: 'request' });
    if (last) m.say('EC2が、受け取った写真をEBSに書き込む', { via: [last.link.id], kind: 'request' });
  } else m.bad('店に入った新しい写真を、置き場へ送れない', { at: a?.id });
  m.clock = clock;
  return check('新しい写真が、配る側の置き場に届く', ok, ok ? NAME[part] : '届かない',
    why('店に新しい写真を入れても、お客さんの画面に出てこない', '店のサーバから、写真の置き場へ向かう線', part === 'ebs' ? 'App Logic から EC2 へ、通信の線' : part === 's3' ? 'App Logic から Amazon S3 へ、通信の線' : 'App Logic から写真入りの Disk へ、物の線', a?.id));
}
