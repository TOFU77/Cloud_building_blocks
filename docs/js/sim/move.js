// 移行編。店内の機械から、外のサービスへ役割を一つずつ移す。
// 机は、基礎編の納品物を教材が基準の形に並べ直したもの（移行台帳の「試験用の前提」）から始まる
import { empty, add, link, list, remove, place } from './board.js';
import { check, why } from './check.js';
import { flow } from './flow.js';

const all = (s, ...parts) => list(s).filter((i) => parts.includes(i.part));
const one = (s, ...parts) => all(s, ...parts)[0];
const tagged = (s, tag) => list(s).find((i) => i.tag === tag);
const on = (s, host, part) => list(s).find((i) => i.host === host && i.part === part);
const set = (key, value, ...parts) => (s) => all(s, ...parts).forEach((i) => { i.cfg[key] = value; });
const rootId = (s, i) => { while (i.host) i = s.inst[i.host]; return i.id; };
const outside = (s) => all(s, 'container').filter((c) => ['ec2', 'fargate'].includes(s.inst[rootId(s, c)].part));
const cut = (s, from, ...parts) => { s.links = s.links.filter((l) => !(l.from === from && parts.includes(s.inst[l.to].part))); };
function drop(s, i) { if (i) { list(s).forEach((x) => { if (rootId(s, x) === i.id) delete x.locked; }); remove(s, i.id); } }
function free(s, col, row) {
  while (list(s).some((i) => i.pos && i.pos[0] === col && i.pos[1] === row)) col++;
  return [col, row];
}

function shop(s, pos = [5, 2]) {
  const box = add(s, 'server', { pos: free(s, ...pos), tag: '展示機', locked: true });
  return add(s, 'linux', { host: box, locked: true });
}
function desk() {
  const s = empty();
  const web = add(s, 'webui', { pos: [1, 2], locked: true }), name = add(s, 'resolver', { pos: [1, 5], locked: true, cfg: { record: 'a' } });
  const os = shop(s), put = (part, cfg = {}) => add(s, part, { host: os, cfg });
  const disk = add(s, 'disk', { pos: [3, 5], tag: '写真入り', locked: true });
  const img = add(s, 'image', { pos: [14, 1], tag: '展示一式', locked: true, cfg: { tag: 'digest' } });
  const c = put('container', { vol: 'volume', boot: 'written', store: 'main' }), cert = put('cert', { name: 'gallery' });
  const db = put('postgres'), redis = put('redis'), rabbit = put('rabbit', { keep: 'disk' }), w = put('worker', { ack: 'after', name: 'id' });
  const cron = put('cron', { daily: 'jst6' }), rep = put('report', { mode: 'replace' }), logs = put('logs');
  const ci = put('actions', { when: 'main', test: 'stop', art: 'same' });
  const eye = add(s, 'server', { pos: [1, 10], tag: '監視機', locked: true }), os2 = add(s, 'linux', { host: eye, locked: true });
  const p = add(s, 'prometheus', { host: os2, cfg: { rule: 'down' } }), a = add(s, 'alertmanager', { host: os2, cfg: { to: 'phone' } });
  const hub = add(s, 'github', { pos: [10, 13], locked: true });
  add(s, 'vpc', { pos: [16, 1], tag: '店とつながる', locked: true });
  [[web, name], [web, s.inst[os].host], [c, db], [c, redis], [c, rabbit], [w, rabbit], [cron, rep], [hub, ci], [ci, c], [p, s.inst[os].host], [p, a]].forEach(([x, y]) => link(s, 'request', x, y));
  [[c, img], [c, disk], [c, cert], [c, logs], [db, disk], [w, disk], [rep, logs]].forEach(([x, y]) => link(s, 'data', x, y));
  // 注文12で教えた並べ方。店の機械を左に寄せ、右半分を、これから来る外の機械のためにあけておく
  flow(s, { w: 17 });
  s.inst[img].pos = [24, 2]; one(s, 'vpc').pos = [24, 5];
  return s;
}

// 盤面から、いまの仕事の流れを読む
function world(m) {
  const s = m.s, dns = m.part('dns')[0], alb = m.part('alb')[0];
  const where = (i) => m.root(i).part;
  const cons = m.part('container').filter((c) => m.running(c));
  const to = (i, kind, ...parts) => i && m.outs(i.id, kind).find((o) => parts.includes(o.to.part) && (o.to.host ? m.running(o.to) : true));
  const target = dns ? dns.cfg.target : 'shop';
  const behind = alb && m.outs(alb.id, 'request').find((o) => o.to.part === 'fargate');
  const live = target === 'shop' ? cons.filter((c) => where(c) === 'server')
    : target === 'ec2' ? cons.filter((c) => where(c) === 'ec2')
      : behind ? cons.filter((c) => m.root(c).id === behind.to.id) : [];
  return { s, m, dns, alb, target, live, cons, to, where, behind, web: m.part('webui')[0] };
}
const NAME = { rds: 'RDS', postgres: 'PostgreSQL', mysql: 'MySQL', elasticache: 'ElastiCache', redis: 'Redis', queue: 'SQS', mq: 'Amazon MQ', rabbit: 'RabbitMQ' };
const QUEUE = ['queue', 'mq'], DB = ['postgres', 'mysql'];
const noEntry = (w) => why('お客さんが、だれにも案内されない', '名前の案内先と、そこで動いている受付', w.target === 'alb' ? 'Route 53 の「案内する先」、ALB から Fargate への線、Fargate に載せた Docker' : 'Route 53 の「案内する先」と、EC2 の Docker', w.dns?.id);
const via = (o) => (o ? [o.link.id] : []);

// 見本作りの実行者。店の Worker か、待ち行列につないだ Lambda
function makers(w) {
  const q = w.m.part(...QUEUE).find((x) => w.live.some((c) => w.to(c, 'request', x.part)?.to.id === x.id));
  const worker = w.m.part('worker').find((i) => w.m.running(i));
  const pull = q && worker && w.m.outs(worker.id, 'request').find((o) => o.to.id === q.id);
  const push = q && w.m.outs(q.id, 'request').find((o) => o.to.part === 'lambda');
  return { q, worker, pull, push };
}

const ORDER = {
  M01: {
    shelf: ['ec2', 'sg', 'linux', 'container', 'ebs'],
    solve(s) {
      const box = add(s, 'ec2', { pos: free(s, 16, 5) }), os = add(s, 'linux', { host: box });
      add(s, 'sg', { host: box, cfg: { open: 'check' } });
      const c = add(s, 'container', { host: os, cfg: { vol: 'volume', batch: 'off' } }), ebs = add(s, 'ebs', { pos: free(s, 23, 5), cfg: { copy: 'copy' } });
      link(s, 'request', box, one(s, 'vpc').id);
      link(s, 'data', c, one(s, 'image').id);
      link(s, 'data', c, ebs);
    },
    run(m) {
      const w = world(m), box = m.part('ec2')[0], c = w.cons.find((x) => w.where(x) === 'ec2');
      const img = w.to(c, 'data', 'image'), ebs = w.to(c, 'data', 'ebs'), net = box && w.to(box, 'request', 'vpc'), sg = box && on(m.s, box.id, 'sg');
      m.clock = '予備機';
      let no = null, up = false, same = false, lose = null;
      if (!box) { m.bad('店の外に、動く機械がない', { at: m.part('vpc')[0].id }); no = why('店の外では、何も動いていない', '展示機の代わりになる、外の機械', 'Amazon EC2（Linux と Docker を載せる）', m.part('vpc')[0].id); }
      else if (!c) { m.bad('機械はあるが、展示一式を動かすものがない', { at: box.id }); no = why('外の機械が、何も返事をしない', '外の機械に載っているもの', 'EC2 に載せた Linux と、その上の Docker', box.id); }
      else if (!img) { m.bad('Dockerが動かす物が決まっていない', { at: c.id }); no = why('外の機械で、展示が起動しない', 'Dockerが取り出す成果物', 'EC2 の Docker から OCI Image へ、物の線', c.id); }
      else {
        m.say('展示一式を取り出して起動', { via: via(img), rev: true, kind: 'response', at: c.id });
        if (img.to.cfg.tag !== 'digest') { m.bad('店で動いている11の版と、違う版が来た', { at: img.to.id }); no = why('外の機械だけ、展示の動きが違う', '店の版の指紋と、外の版の指紋', 'OCI Image の「版の指定」', img.to.id); }
        else if (!net) { m.bad('外の機械が、どの網にもつながっていない', { at: box.id }); no = why('検査用の端末から、外の機械に届かない', '外の機械がつながっている網', 'EC2 から VPC へ、通信の線', box.id); }
        else if (!sg || sg.cfg.open === 'none') { m.bad('入口の番が、だれも通さない', { at: sg?.id || box.id }); no = why('検査用の端末が、入口で断られる', '外の機械に入ってよい相手', 'EC2 に付けた Security Group の「通す相手」', sg?.id || box.id); }
        else up = true;
        const keep = c.cfg.vol === 'volume' && ebs;
        if (ebs) m.say(ebs.to.cfg.copy === 'copy' ? '店の写真と感想2件を写す' : '写しが入っていない', { via: via(ebs), kind: 'request', ok: ebs.to.cfg.copy === 'copy' });
        m.bad('予備機を止めて、もう一度動かす', { at: box.id, soft: true });
        same = !!(keep && ebs.to.cfg.copy === 'copy');
        if (same) m.say('写真と感想2件を、外付けのディスクから読む', { via: via(ebs), rev: true, kind: 'response' });
        else m.bad('写真も感想も残っていない', { at: c.id });
        lose = why('外の機械を動かし直すと、写真と感想がない', '写真と感想を置いている場所', c.cfg.vol !== 'volume' ? 'EC2 の Docker の「感想と写真の置き場所」' : !ebs ? 'EC2 の Docker から Amazon EBS へ、物の線' : 'Amazon EBS の「中身」', ebs?.to.id || c.id);
      }
      if (up) { m.clock = '毎秒150件'; m.say('毎秒80件ずつ返す。10秒で700件が残る', { at: c.id }); }
      const twice = c && c.cfg.batch !== 'off';
      if (c) { m.clock = '06:00'; m.say(twice ? '店と予備機の両方が、朝の報告を送る' : '朝の報告は、店の展示機だけが送る', { at: c.id, ok: !twice }); }
      return [
        check('お客さんと定時の仕事は、まだ店の展示機が受け持つ', !twice, twice ? '報告が2通' : '展示機だけ', why('店主に、同じ朝の報告が2通届く', '決まった時刻の仕事をしている機械', 'EC2 の Docker の「決まった時刻の仕事」', c?.id)),
        check('写真と感想2件が、動かし直しても同じ', same, same ? '一致' : '一致しない', no && !c ? no : lose || no),
        check('同じ版が動き、滞留は700件以下', up, up ? '700件' : '測れない', no),
      ];
    },
    breaks: [set('tag', 'latest', 'image'), (s) => outside(s).forEach((c) => { c.cfg.vol = 'layer'; })],
  },

  M02: {
    shelf: ['cert'],
    start(s) {
      const old = one(s, 'resolver'), pos = old.pos;
      drop(s, old);
      link(s, 'request', one(s, 'webui').id, add(s, 'dns', { pos, locked: true }));
    },
    solve(s) {
      const c = outside(s)[0], os = c.host, cert = add(s, 'cert', { host: os, cfg: { name: 'gallery' } });
      c.cfg.store = 'main';
      link(s, 'request', c.id, one(s, ...DB).id);
      link(s, 'request', c.id, one(s, 'rabbit').id);
      link(s, 'data', c.id, cert);
      set('open', 'all', 'sg')(s);
      Object.assign(one(s, 'dns').cfg, { target: 'ec2', ttl: '60', early: 'before' });
    },
    run(m) {
      const w = world(m), d = w.dns, old = w.cons.find((c) => w.where(c) === 'server'), moved = d.cfg.target !== 'shop', c = moved ? w.live[0] : null;
      const ask = w.to(w.web, 'request', 'dns');
      m.clock = '切替前';
      m.say('古い住所を知っている端末から、感想が1件届く', { via: old ? m.s.links.filter((l) => l.from === w.web.id && l.to === m.root(old).id).map((l) => l.id) : [], kind: 'request' });
      m.say('店の台帳に書く。これで3件', { via: via(w.to(old, 'request', ...DB)), kind: 'request' });
      m.clock = '切替日';
      m.say('gallery.test の住所を尋ねる', { via: via(ask), kind: 'request' });
      m.say(moved ? '新しい住所を答える' : '答えは、まだ店の展示機', { via: via(ask), rev: true, kind: 'response', ok: moved });
      let sec = null, n = 4, same = true, no = null;
      if (moved) {
        sec = d.cfg.ttl === '60' && d.cfg.early === 'before' ? 60 : 600;
        m.say(`古い答えを持つ端末が、新しい住所に替わるまで${sec}秒`, { at: w.web.id, ok: sec <= 60 });
        const box = c && m.root(c), sg = box && on(m.s, box.id, 'sg'), cert = w.to(c, 'data', 'cert'), db = w.to(c, 'request', ...DB), q = w.to(c, 'request', 'rabbit');
        const refuse = (text, y) => { m.bad(text, { at: y.id }); n = 3; same = false; no = y; };
        if (!c) refuse('案内された先で、受付が動いていない', noEntry(w));
        else if (sg?.cfg.open !== 'all') refuse('入口の番が、お客さんを断る', why('新しい住所に着いたお客さんが、入口で断られる', '外の機械に入ってよい相手', 'Security Group の「通す相手」', sg?.id || box.id));
        else if (!cert || cert.to.cfg.name !== 'gallery') refuse('証明書を見せられず、お客さんの画面に警告が出る', why('新しい住所では、安全でないと警告が出る', '外の機械が見せる証明書', cert ? 'TLS Cert の「証明する名前」' : 'EC2 の Linux に載せた TLS Cert と、Docker からの物の線', cert?.to.id || c.id));
        else if (c.cfg.store !== 'main') { m.bad('写してきた台帳に書く。店の台帳には届かない', { at: c.id }); n = 3; same = false; no = why('感想が1件、店の台帳にない', '二つの入口が、それぞれ書いている台帳', 'EC2 の Docker の「感想を書く台帳」', c.id); }
        else if (!db) refuse('店の台帳につながらない', why('新しい住所で書いた感想が残らない', '外の受付から、店の台帳への線', 'EC2 の Docker から PostgreSQL へ、通信の線', c.id));
        else {
          m.say('新しい住所から、感想が1件届く。同じ台帳に書いて4件', { via: via(db), kind: 'request' });
          if (q) m.say('見本の依頼も、同じ受付箱に入れる', { via: via(q), kind: 'request' });
          else { m.bad('見本の依頼を入れる箱がない', { at: c.id }); same = false; no = why('新しい住所から頼んだ見本が、できてこない', '外の受付から、受付箱への線', 'EC2 の Docker から RabbitMQ へ、通信の線', c.id); }
        }
      } else no = null;
      return [
        check('感想が4件とも残る', n === 4, `${n}件`, no),
        check('どちらの住所で書いても、同じ台帳に入る', same, same ? '同じ台帳' : '別々', no),
        check('60秒以内に、新しい住所へ替わる', sec === 60, sec ? `${sec}秒` : '替わらない', sec
          ? why('お客さんが10分間、古い住所へ行ってしまう', '端末が前の答えを覚えている時間', 'Route 53 の「答えを覚えておく時間」と「時間を短くするのは」', d.id)
          : why('名前で開くと、まだ店の展示機につながる', '名前の案内役が答える住所', 'Route 53 の「案内する先」', d.id)),
      ];
    },
    still(m) {
      const w = world(m);
      return [check('案内状の名前で、外の受付に届く', w.target !== 'shop' && w.live.length, w.live.length ? '届く' : '届かない', noEntry(w))];
    },
    breaks: [set('early', 'same', 'dns'), (s) => outside(s).forEach((c) => { c.cfg.store = 'copy'; })],
  },

  M03: {
    shelf: ['s3', 'iam'],
    solve(s) {
      const v = add(s, 's3', { pos: free(s, 13, 9), cfg: { sync: 'diff' } });
      link(s, 'request', add(s, 'iam', { pos: free(s, 13, 12), cfg: { allow: 'app' } }), v);
      for (const i of [...outside(s), ...all(s, 'worker')]) { i.cfg.photo = 'object'; link(s, 'request', i.id, v); }
    },
    run(m) {
      const w = world(m), v = m.part('s3')[0], iam = v && m.part('iam').find((i) => w.to(i, 'request', 's3')), c = w.live[0];
      const { worker, pull } = makers(w), users = [...w.live, ...(worker && (pull || w.to(worker, 'request', 'rabbit')) ? [worker] : [])];
      m.clock = '1日目';
      if (!v) m.bad('原版を預ける場所がない', { at: w.web.id });
      else { m.say('原版1万枚を写す', { at: v.id }); m.say(v.cfg.sync === 'diff' ? '写したあとに増えた1枚も写す' : '写したあとに増えた1枚は、店のディスクにしかない', { at: v.id, ok: v.cfg.sync === 'diff' }); }
      m.clock = '2日目';
      m.bad('店の古い写真ディスクを外す', { at: tagged(m.s, '写真入り')?.id, soft: true });
      const n = !v ? 0 : v.cfg.sync === 'diff' ? 10001 : 10000;
      let see = false, no;
      const stray = users.find((i) => i.cfg.photo !== 'object'), apart = users.find((i) => !w.to(i, 'request', 's3'));
      const who = (i) => (i.part === 'worker' ? 'Worker' : 'EC2 の Docker');
      if (!v) no = why('古いディスクを外すと、写真がどこにもない', '原版と見本を預ける場所', 'Amazon S3', w.web.id);
      else if (!c) no = noEntry(w);
      else if (stray) { m.bad('外したディスクの場所を、まだ探している。404', { at: stray.id }); no = why('感想は出るのに、写真だけ404になる', '写真を探している場所', `${who(stray)} の「写真の探し方」`, stray.id); }
      else if (apart) { m.bad('保管庫につながっていない', { at: apart.id }); no = why('写真を取りに行けない', '写真を使う部品から、保管庫への線', `${who(apart)} から Amazon S3 へ、通信の線`, apart.id); }
      else if (!iam || iam.cfg.allow === 'none') { m.bad('403　許可がないので渡せない', { at: v.id }); no = why('保管庫が、受付にも写真を渡さない', '保管庫を使ってよい人の決まり', 'AWS IAM の「保管庫を使ってよい人」と、Amazon S3 への通信の線', iam?.id || v.id); }
      else {
        see = true;
        const o = w.to(c, 'request', 's3');
        m.say('見本を番号で頼む', { via: via(o), kind: 'request' });
        m.say('200　見本', { via: via(o), rev: true, kind: 'response' });
      }
      const open = v && (v.cfg.public === 'on' || v.cfg.policy === 'any' || iam?.cfg.allow === 'any');
      if (v) m.say(open ? '通りがかりの人が、原版を直接読めてしまう' : '通りがかりの人が原版を頼む。403で断る', { at: v.id, ok: !open });
      return [
        check('原版10001枚が、保管庫にそろう', n === 10001, `${n}枚`, v ? why('原版が1枚足りない', '写し始めたあとに増えた原版', 'Amazon S3 の「原版の写し方」', v.id) : no),
        check('古いディスクを外しても、見本が見える', see, see ? '200' : '見えない', no),
        check('原版は、知らない人には渡さない', v && !open, !v ? '預け先がない' : open ? '読めてしまう' : '403', v ? why('お客さんでない人まで、原版を読める', 'だれに読むことを許しているか', iam?.cfg.allow === 'any' ? 'AWS IAM の「保管庫を使ってよい人」' : 'Amazon S3 の「公開」と「読出しの許可」', iam?.cfg.allow === 'any' ? iam.id : v.id) : no),
      ];
    },
    breaks: [(s) => outside(s).forEach((c) => { c.cfg.photo = 'path'; }), set('allow', 'any', 'iam')],
  },

  M04: {
    shelf: ['cloudfront', 'acm'],
    start(s) { drop(s, tagged(s, '写真入り')); },
    solve(s) {
      const v = one(s, 's3'), cf = add(s, 'cloudfront', { pos: free(s, 10, 9), cfg: { oac: 'on', talk: 'pass', log: 'on' } });
      v.cfg.policy = 'this';
      link(s, 'request', one(s, 'webui').id, cf);
      link(s, 'request', cf, v.id);
      link(s, 'request', cf, add(s, 'acm', { pos: free(s, 10, 11), cfg: { region: 'virginia' } }));
    },
    run(m) {
      const w = world(m), go = w.to(w.web, 'request', 'cloudfront'), cf = go?.to, acm = w.to(cf, 'request', 'acm'), v = m.part('s3')[0];
      const got = [];
      let no = null;
      if (!cf) { m.bad('海外のお客さんが、毎回遠くの機械まで取りに来る。480ミリ秒', { at: w.web.id }); no = why('海外では、同じ写真を開き直しても遅い', '海外のお客さんが写真を受け取る場所', 'CloudFront（端末から通信の線、Amazon S3 へ通信の線）', w.web.id); }
      else if (!acm || acm.to.cfg.region !== 'virginia') { m.bad('配信拠点が、見せられる証明書を持っていない', { via: via(go), at: cf.id }); no = why('海外のお客さんの画面に、安全でないと警告が出る', '配信拠点が使う証明書と、それを出した場所', acm ? 'AWS ACM の「証明書を出す場所」' : 'CloudFront から AWS ACM へ、通信の線', acm?.to.id || cf.id); }
      else for (const t of [0, 5, 61]) {
        m.seconds = t; m.clock = `${t}秒`;
        m.say('GET /fuji.jpg', { via: via(go), kind: 'request' });
        const r = m.edge(cf, { path: '/fuji.jpg' });
        got.push(r);
        m.say(`${r.status}　${r.cache}`, { via: via(go), rev: true, kind: r.status === 200 ? 'response' : 'deny', ok: r.status === 200 });
        if (t === 5) m.say('この間に、感想が1件増える', { at: w.live[0]?.id });
      }
      const seq = got.map((r) => r.cache).join('、'), bad = got.find((r) => r.status !== 200), hit = got.length === 3 && !bad;
      const fresh = cf ? cf.cfg.talk === 'pass' && w.live.length : w.live.length;
      if (cf) m.say(fresh ? '感想の一覧は、控えずに受付から最新を返す' : '感想の一覧まで控えから返す。増えた1件が見えない', { at: cf.id, ok: !!fresh });
      const direct = m.bucket(v, { path: '/fuji.jpg' }, null), log = cf?.cfg.log === 'on';
      if (cf) m.say(log ? 'だれが何を見たかを、別の場所に残す' : '見られた記録が残っていない', { at: cf.id, ok: log });
      return [
        check('0・5・61秒で MISS、HIT、MISS', hit && seq === 'MISS、HIT、MISS', bad ? String(bad.status) : seq || '480ミリ秒', no || bad?.fail),
        check('感想は、いつも最新が見える', fresh, fresh ? '最新' : '古い一覧', w.live.length ? why('書いたばかりの感想が、60秒たつまで見えない', '配信拠点が控えている物', 'CloudFront の「感想の一覧」', cf?.id) : noEntry(w)),
        check('保管庫を直接のぞくと断られる', direct.status === 403, String(direct.status), why('保管庫が、だれでも読める', '保管庫の公開範囲', 'Amazon S3 の「公開」と「読出しの許可」', v.id)),
        check('見られた記録が残る', log, log ? '残る' : '残らない', no && !cf ? no : why('お客さんが何を見たか、あとから数えられない', '配信拠点が記録を残しているか', 'CloudFront の「見られた記録」', cf?.id)),
      ];
    },
    breaks: [set('policy', 'none', 's3'), set('talk', 'cache', 'cloudfront')],
  },

  M05: {
    shelf: ['rds'],
    solve(s, alt) {
      const db = add(s, 'rds', { pos: free(s, 25, 8), cfg: { sync: alt ? 'follow' : 'stop', backup: 'on' } });
      for (const c of all(s, 'container')) { cut(s, c.id, ...DB); link(s, 'request', c.id, db); }
    },
    run(m) {
      const w = world(m), db = m.part('rds')[0], c = w.live[0], stray = w.cons.find((x) => w.to(x, 'request', ...DB)), lone = w.live.find((x) => !w.to(x, 'request', 'rds'));
      const here = (x) => (w.where(x) === 'server' ? '展示機の Docker' : `${w.where(x) === 'ec2' ? 'EC2' : 'Fargate'} の Docker`);
      let no = null;
      m.clock = '引っ越し';
      if (!db) { m.bad('台帳は、まだ店の機械の中', { at: m.part(...DB)[0]?.id }); no = why('店の機械を返すと、感想の台帳もなくなる', '感想の台帳を預ける先', 'Amazon RDS', m.part(...DB)[0]?.id || w.web.id); }
      else {
        m.say(db.cfg.sync === 'run' ? '受付を続けたまま、一度だけ写す' : db.cfg.sync === 'stop' ? '書込みを止め、最後の1件まで写す' : '増えた分も写し続け、最後に短く止める', { at: db.id });
        if (db.cfg.sync === 'run') m.bad('写している間に届いた1件が、店の台帳にだけ残った', { at: db.id });
        if (!c) no = noEntry(w);
        else if (lone) { m.bad('受付が、新しい台帳につながっていない', { at: lone.id }); no = why('受付が、感想を書けない', '受付が使っている台帳', `${here(lone)} から Amazon RDS へ、通信の線`, lone.id); }
        else if (stray) { m.bad('古い台帳を見ている受付が残っている', { via: via(w.to(stray, 'request', ...DB)), at: stray.id }); no = why('開く画面によって、感想の数が違う', 'それぞれの受付がつながっている台帳', `${here(stray)} から PostgreSQL への線を外し、Amazon RDS へつなぐ`, stray.id); }
        else m.say('書込みを再開。感想を1件追加', { via: via(w.to(c, 'request', 'rds')), kind: 'request' });
      }
      const whole = db && db.cfg.sync !== 'run' && !lone, open = db && c && !lone && !stray, back = db?.cfg.backup === 'on';
      if (db) { m.clock = '復元の練習'; m.say(back ? '控えから別の台帳を作る。25分で同じ中身に戻った' : '戻すための控えがない', { at: db.id, ok: back }); }
      return [
        check('前の感想と、足した1件がそろう', whole, whole ? '全部そろう' : db ? '足りない' : '店の中', db && db.cfg.sync === 'run' ? why('引っ越しの間に届いた感想が、1件ない', '写し終えた最後の番号と、店の台帳の最後の番号', 'Amazon RDS の「台帳を写すとき」', db.id) : no),
        check('どの受付も、新しい台帳に書く', open, open ? '再開' : '再開できない', no),
        check('控えから30分以内に戻せる', back, back ? '25分' : '戻せない', db ? why('台帳が壊れると、元に戻せない', '台帳の控えがあるか', 'Amazon RDS の「自動の控え」', db.id) : no),
      ];
    },
    breaks: [set('sync', 'run', 'rds'), (s) => { const c = all(s, 'container')[0]; let db = one(s, ...DB); db ||= s.inst[add(s, 'postgres', { host: one(s, 'linux').id })]; cut(s, c.id, 'rds'); link(s, 'request', c.id, db.id); }],
  },

  M06: {
    shelf: ['elasticache'],
    start(s) {
      const src = outside(s)[0], box = add(s, 'ec2', { pos: free(s, 16, 11), tag: '受付2' }), os = add(s, 'linux', { host: box });
      add(s, 'sg', { host: box, cfg: { open: 'all' } });
      const c = add(s, 'container', { host: os, cfg: { ...src.cfg } }), cert = add(s, 'cert', { host: os, cfg: { name: 'gallery' } });
      link(s, 'request', box, one(s, 'vpc').id);
      link(s, 'data', c, cert);
      for (const l of [...s.links].filter((x) => x.from === src.id && ['image', 'rds', 's3', 'rabbit'].includes(s.inst[x.to].part))) link(s, l.kind, c, l.to);
    },
    solve(s) {
      const e = add(s, 'elasticache', { pos: free(s, 25, 12) });
      for (const c of outside(s)) { c.cfg.cache = 'shared'; link(s, 'request', c.id, e); }
    },
    run(m) {
      const w = world(m), cs = w.live, box = (c) => w.to(c, 'request', 'elasticache') || w.to(c, 'request', 'redis');
      const own = cs.find((c) => c.cfg.cache === 'own'), lone = cs.find((c) => c.cfg.cache !== 'own' && !box(c)), each = cs.find((c) => c.cfg.cache === 'each');
      const apart = new Set(cs.map((c) => box(c)?.to.id)).size > 1, slow = cs.find((c) => box(c)?.to.part === 'redis');
      m.clock = '混雑';
      let no = null, reads = 2;
      if (!cs.length) no = noEntry(w);
      else if (lone) { m.bad('共有の控えにつながらない', { at: lone.id }); no = why('受付が、一覧の控えを使えない', '受付から、共有の控えへの線', 'EC2 の Docker から ElastiCache へ、通信の線', lone.id); }
      else {
        cs.slice(0, 2).forEach((c, k) => m.say(`${k + 1}台目の受付に、一覧を頼む`, { via: c.cfg.cache === 'own' ? [] : via(box(c)), at: c.id, kind: 'request' }));
        if (each) reads = 100;
        m.say(`二台に交互に、合わせて100回。台帳を引いたのは${reads}回`, { at: m.part('rds')[0]?.id, ok: reads <= 2 });
        m.say('感想を1件追加し、つながった受付の控えを捨てる', { at: cs[0].id });
        if (own && cs.length > 1) { m.bad('もう一台は、自分のメモリの古い一覧を返す', { at: cs[1].id }); no = why('つながった受付によって、感想が見えたり見えなかったりする', '一覧の控えを、それぞれどこに置いているか', 'EC2 の Docker の「一覧の控え」（二台とも）', own.id); }
        else if (apart) { m.bad('もう一台は、別の控えの古い一覧を返す', { via: via(box(cs[1])), at: cs[1].id }); no = why('片方の受付だけ、一覧が古い', '二台の受付がつながっている控え', '二台とも、同じ ElastiCache へ通信の線', slow?.id || cs[1].id); }
        else m.say('どちらの受付も、増えた1件を返す', { at: cs.at(-1).id });
      }
      const same = cs.length && !no, ms = !cs.length || lone || own || slow ? 320 : each ? 320 : 65;
      m.say(`混雑時の一覧は${ms}ミリ秒`, { at: cs[0]?.id, ok: ms <= 100 });
      return [
        check('どちらの受付からも、同じ最新の感想', same, same ? '同じ' : '食い違う', no),
        check('一覧のために台帳を引くのは2回まで', !lone && cs.length && reads <= 2, lone ? '読めない' : `${reads}回`, no || why('控えを置いたのに、毎回台帳まで届く', '控えに付けている名前', 'EC2 の Docker の「一覧の控え」', each?.id)),
        check('混雑しても100ミリ秒以内', ms <= 100, `${ms}ミリ秒`, no || why('混雑すると、一覧が出るまで待たされる', '控えを置いている場所と、台帳を引く回数', slow ? 'ElastiCache（店の Redis の代わり）' : 'EC2 の Docker の「一覧の控え」', (slow || each)?.id)),
      ];
    },
    breaks: [
      (s) => { const c = outside(s).at(-1); let r = one(s, 'redis'); r ||= s.inst[add(s, 'redis', { host: c.host })]; cut(s, c.id, 'elasticache'); link(s, 'request', c.id, r.id); },
      set('cache', 'each', 'container'),
    ],
  },
};

ORDER.M07 = {
  shelf: ['queue', 'mq'],
  solve(s, alt) {
    const q = add(s, alt ? 'mq' : 'queue', { pos: free(s, 10, 6) });
    for (const c of outside(s)) link(s, 'request', c.id, q);
    link(s, 'request', one(s, 'worker').id, q);
  },
  run(m) {
    const w = world(m), { q, worker, pull, push } = makers(w), lone = w.live.find((c) => !w.to(c, 'request', ...QUEUE)), rabbit = m.part('rabbit')[0];
    const past = m.order !== 'M07', rest = past || (worker && w.to(worker, 'request', 'rabbit'));   // 残り10件は、この注文の日に片づく
    const c = w.live[0], ok = c && q && !lone;
    let no = null, n = 0;
    m.clock = '引き継ぎ';
    if (!past) m.say(rest ? '店の受付箱に残った10件を、Workerが先に片づける' : '店の受付箱に残っていた10件が、行方知れず', { via: rest ? via(w.to(worker, 'request', 'rabbit')) : [], at: worker?.id, ok: !!rest });
    m.bad('店の受付箱を止める', { at: rabbit?.id, soft: true });
    if (!c) no = noEntry(w);
    else if (!ok) { m.bad('受付票を入れる箱がない', { at: (lone || c).id }); no = why('店の受付箱が止まると、依頼を受け取れない', '受付が、依頼を入れている箱', '外の受付（Docker）から Amazon SQS へ、通信の線', (lone || c).id); }
    else {
      m.say(`新しい990件を、${NAME[q.part]}が受け取る`, { via: via(w.to(c, 'request', q.part)), kind: 'request' });
      if (!pull && !push) { m.bad('受付票を取りに来る人がいない', { at: q.id }); no = why('依頼はたまるのに、見本ができない', '新しい箱から受付票を取る部品', `Worker から ${NAME[q.part]} へ、通信の線`, worker?.id || q.id); }
      else {
        const who = push ? push.to : worker, lost = !push && who.cfg.ack === 'before', twice = who.cfg.name === 'new';
        m.say('受付票を受け取り、見本を作る', { via: via(push || pull), kind: 'request' });
        m.bad('途中で一度止まり、1件が配り直される', { at: who.id, soft: true });
        n = 990 + (rest ? 10 : 0) - (lost ? 1 : 0) + (twice ? 1 : 0);
        m.say(`見本は${n}枚`, { at: who.id, ok: n === 1000 });
        no = !rest ? why('見本が990枚で止まる', '店の受付箱に残っている数', 'Worker から RabbitMQ への線（残りを片づけるまで外さない）', worker?.id)
          : lost ? why('途中で止まったとき、見本が1枚欠ける', '受付票を消すとき', 'Worker の「終わりました」と言うとき', who.id)
            : why('見本が1枚多い', '配り直された受付票から作った見本の名前', `${push ? 'AWS Lambda' : 'Worker'} の「見本に付ける名前」`, who.id);
      }
    }
    return [
      check('店の箱に残った10件も片づく', rest, rest ? '10件' : '0件', no || why('見本が990枚で止まる', '店の受付箱に残っている数', 'Worker から RabbitMQ への線', worker?.id)),
      check('見本がちょうど1000枚', n === 1000, `${n}枚`, no),
      check('店の箱が止まっていても、依頼を受け取る', ok, ok ? '受け取る' : '受け取れない', no),
    ];
  },
  breaks: [
    (s) => { const w = one(s, 'worker'); if (w) cut(s, w.id, 'rabbit'); drop(s, one(s, 'rabbit')); },
    set('ack', 'before', 'worker'),
  ],
};

ORDER.M08 = {
  shelf: ['lambda'],
  solve(s) {
    const l = add(s, 'lambda', { pos: free(s, 10, 8), cfg: { slots: '5', name: 'id' } }), q = one(s, ...QUEUE);
    link(s, 'request', q.id, l);
    link(s, 'request', l, one(s, 's3').id);
    const w = one(s, 'worker');
    if (w) cut(s, w.id, ...QUEUE);
  },
  run(m) {
    const w = world(m), { q, worker, pull, push } = makers(w), l = push?.to, out = w.to(l, 'request', 's3');
    let sec = 600, n = 1000, no = null;
    m.clock = '千枚';
    if (!q) { no = noEntry(w); n = 0; }
    else if (!l) { m.bad('Worker1人が、毎分100枚ずつ作る。600秒', { at: worker?.id || q.id }); no = why('千枚の見本ができるまで、10分かかる', '同時に見本を作っている数', `AWS Lambda（${NAME[q.part]} から通信の線）`, q.id); }
    else if (!out) { m.bad('作った見本をしまう場所がない', { at: l.id }); n = 0; no = why('Lambdaは動くのに、見本がどこにもない', '見本をしまう先', 'AWS Lambda から Amazon S3 へ、通信の線', l.id); }
    else {
      const k = Number(l.cfg.slots);
      sec = 600 / k; n = 1000 + (l.cfg.name === 'new' ? 1 : 0);
      m.say(`受付票が届き、${k}つ同時に動き出す`, { via: via(push), kind: 'request' });
      m.say('見本を保管庫の別の場所にしまう', { via: via(out), kind: 'request' });
      m.clock = `${sec}秒`;
      m.say(`見本は${n}枚`, { at: l.id, ok: n === 1000 });
      no = sec > 120 ? why('千枚の見本ができるまで、10分かかる', '同時に動いている数', 'AWS Lambda の「同時に動く数」', l.id)
        : why('見本が1枚多い', '配り直された受付票から作った見本の名前', 'AWS Lambda の「見本に付ける名前」', l.id);
    }
    const idle = l && !pull;
    if (l) m.say(idle ? '仕事が終わると、動いている物は0になる' : '仕事が終わっても、店のWorkerが箱の前で待ち続ける', { at: idle ? l.id : worker.id, via: idle ? [] : via(pull), ok: idle });
    return [
      check('120秒以内に、千枚そろう', l && out && sec <= 120, `${sec}秒`, no),
      check('見本がちょうど1000枚', n === 1000, `${n}枚`, no),
      check('仕事が終わったら、動いている物は0', idle, idle ? '0' : '1人待っている', l ? why('仕事のない夜も、機械が待っている', '待ち行列を見に来ている部品', `Worker から ${NAME[q.part]} への線を外す`, worker?.id) : no),
    ];
  },
  breaks: [
    (s) => s.links.filter((l) => QUEUE.includes(s.inst[l.from].part)).forEach((l) => { s.inst[l.to].cfg.slots = '1'; }),
    (s) => s.links.filter((l) => QUEUE.includes(s.inst[l.from].part)).forEach((l) => { s.inst[l.to].cfg.name = 'new'; }),
  ],
};

ORDER.M09 = {
  shelf: ['schedule', 'report'],
  solve(s) {
    const l = add(s, 'lambda', { pos: free(s, 5, 10), cfg: { slots: '1', name: 'id' } }), r = add(s, 'report', { host: l, cfg: { mode: 'replace', src: 'edge' } });
    link(s, 'request', add(s, 'schedule', { pos: free(s, 7, 13), cfg: { tz: 'tokyo' } }), l);
    link(s, 'request', r, one(s, 's3').id);
    set('daily', 'none', 'cron')(s);
  },
  run(m) {
    const w = world(m), t = m.part('schedule')[0], go = w.to(t, 'request', 'lambda'), rep = go && on(m.s, go.to.id, 'report'), src = w.to(rep, 'request', 's3');
    const old = m.part('cron').find((c) => m.running(c) && c.cfg.daily !== 'none' && w.to(c, 'request', 'report'));
    const log = m.part('cloudfront')[0]?.cfg.log === 'on';
    let no = null, a = null, b = null;
    m.clock = '前の日';
    m.say('10回見られ、8回は配信拠点が控えから返した', { at: m.part('cloudfront')[0]?.id });
    m.bad('店の時計を止める', { at: old?.id || m.part('cron')[0]?.id, soft: true });
    const utc = t?.cfg.tz === 'utc';
    if (!go) { m.clock = '06:00'; m.bad('朝6時になっても、だれも集計を始めない', { at: t?.id || w.web.id }); no = why('店の時計を止めると、朝の報告が来ない', '店の外で、集計を始めさせる部品', 'Scheduler から AWS Lambda へ、通信の線', t?.id || m.part('cron')[0]?.id); }
    else {
      m.clock = utc ? '15:00' : '06:00';
      m.say(utc ? 'UTCの6時。日本ではもう午後3時' : '日本時間の朝6時。集計を始める', { via: via(go), kind: 'request', ok: !utc });
      if (!rep || !src || !log) { m.bad(!rep ? '起こされたが、数える仕事が書かれていない' : '数える記録がない', { at: go.to.id }); no = !rep ? why('時刻どおり起きるのに、報告ができない', 'Lambdaに載っている仕事', 'AWS Lambda に載せた Report', go.to.id) : why('報告が0件になる', '見られた記録の置き場所', src ? 'CloudFront の「見られた記録」' : 'Report から Amazon S3 へ、通信の線', rep.id); }
      else {
        const base = rep.cfg.src === 'edge' ? 10 : 2, k = rep.cfg.mode === 'add' ? 2 : 1;
        a = base * k; b = rep.cfg.src === 'edge' ? base * k + (k === 2 ? 11 : 1) : a;
        m.say(`前の日の分だけを数える。速報${a}件`, { via: via(src), kind: 'request' });
        m.clock = '09:00';
        m.say(`遅れて届いた1件を入れて数え直す。確定${b}件`, { via: via(src), kind: 'request' });
        no = rep.cfg.src !== 'edge' ? why('10回見られたのに、報告は2件', '配信拠点が控えから返した8回は、どこに残っているか', 'Report の「数える記録」', rep.id)
          : why('数え直すたびに、報告の数が増える', '同じ日の報告を、書き直しているか', 'Report の「同じ日の報告がもうあるとき」', rep.id);
      }
    }
    if (old) m.bad('店のcronも動いていて、同じ日の報告がもう1つできる', { at: old.id });
    const sheets = a === null ? 0 : (old ? 2 : 1);
    return [
      check('日本時間の朝6時に始まる', go && !utc, !go ? '始まらない' : utc ? '15:00' : '06:00', go ? why('報告が、日本の午後3時に届く', '時計が、どこの国の時刻で動いているか', 'Scheduler の「始める時刻」', t.id) : no),
      check('速報10件、確定11件', a === 10 && b === 11, a === null ? '報告なし' : `速報${a}件、確定${b}件`, no),
      check('同じ日の報告は1つ', sheets === 1, sheets ? `${sheets}つ` : '報告なし', old && go ? why('同じ日の報告が、2通届く', '集計を始めさせる時計の数', '店の cron の「毎朝の仕事」', old.id) : no),
    ];
  },
  breaks: [set('tz', 'utc', 'schedule'), set('src', 'origin', 'report')],
};

ORDER.M10 = {
  shelf: ['cloudwatch'],
  solve(s) {
    link(s, 'request', add(s, 'cloudwatch', { pos: free(s, 1, 8), cfg: { probe: 'out', to: 'phone', log: 'on' } }), one(s, 'dns').id);
  },
  run(m) {
    const w = world(m), cw = m.part('cloudwatch')[0], go = w.to(cw, 'request', 'dns'), eye = m.part('prometheus')[0];
    let sec = null, no;
    m.clock = '03:00:00';
    m.bad('店全体が停電。続いて、外の受付も止まる', { at: tagged(m.s, '展示機')?.id || w.live[0]?.id, soft: true });
    if (!cw) { m.bad('見張り役も店の中。一緒に止まった', { at: eye?.id }); no = why('停電している間、何も鳴らない', '見張り役が動いている場所', 'CloudWatch', eye?.id || w.web.id); }
    else if (!go) { m.bad('何を確かめればよいか、決まっていない', { at: cw.id }); no = why('受付が止まっても、気づかない', '見張り役が確かめに行く相手', 'CloudWatch から Route 53 へ、通信の線（お客さんと同じ名前で確かめる）', cw.id); }
    else if (cw.cfg.probe !== 'out') { m.bad('確かめに行く人が店の中。停電で動けない', { at: cw.id }); no = why('停電している間、何も鳴らない', '確かめに行く人がいる場所', 'CloudWatch の「確かめに行く場所」', cw.id); }
    else {
      for (const [n, t] of [[1, '03:00:30'], [2, '03:01:00']]) { m.clock = t; m.bad(`${n}回目の確認。返事がない`, { via: via(go), at: cw.id, soft: true }); }
      if (cw.cfg.to !== 'phone') { m.bad('知らせる相手が決まっていない', { at: cw.id }); no = why('故障に気づいたのに、店主に知らせが来ない', '知らせの届け先', 'CloudWatch の「知らせる相手」', cw.id); }
      else { sec = 75; m.clock = '03:01:15'; m.say('店主の電話が鳴る', { at: cw.id }); }
    }
    const log = cw?.cfg.log === 'on', well = sec !== null;
    if (cw) m.say(log ? '止まる直前の記録が、店の外で読める' : '403　記録を送ることが許されていない', { at: cw.id, ok: log });
    if (well) { m.clock = '05:00'; m.say('受付が動き出す。「正常」に戻る', { via: via(go), rev: true, kind: 'response' }); }
    return [
      check('120秒以内に、店主に知らせる', sec !== null, sec ? `${sec}秒` : '知らせなし', no),
      check('止まる直前の記録を読める', log, log ? '読める' : '読めない', cw ? why('知らせは来るのに、止まる直前の記録がない', '記録を送ったときの返事', 'CloudWatch の「記録の受け取り」', cw.id) : no),
      check('直ったら、正常に戻ったと分かる', well, well ? '正常' : '分からない', no),
    ];
  },
  breaks: [set('probe', 'shop', 'cloudwatch'), set('log', 'off', 'cloudwatch')],
};

const NEED = [['rds', '台帳', 'Amazon RDS'], ['elasticache', '一覧の控え', 'ElastiCache'], ['s3', '写真', 'Amazon S3']];
ORDER.M11 = {
  shelf: ['ecr', 'ecs', 'fargate', 'alb'],
  solve(s) {
    // 受付のコンテナは、線を付けたまま Fargate に載せ替える
    const c = outside(s)[0], fg = add(s, 'fargate', { pos: free(s, 20, 13) });
    place(s, 'container', { on: fg }, c.id);
    all(s, 'ec2').forEach((i) => drop(s, i));
    drop(s, one(s, 'ebs'));
    const ecr = add(s, 'ecr', { pos: free(s, 16, 13), cfg: { tag: 'digest' } }), ecs = add(s, 'ecs', { pos: free(s, 18, 13), cfg: { swap: 'healthy' } }), alb = add(s, 'alb', { pos: free(s, 16, 8) });
    [[one(s, 'actions').id, ecr], [ecs, ecr], [ecs, fg], [alb, fg]].forEach(([x, y]) => link(s, 'request', x, y));
    one(s, 'dns').cfg.target = 'alb';
  },
  run(m) {
    const w = world(m), hub = m.part('github')[0], ci = m.part('actions', 'codebuild').find((i) => m.running(i) && m.outs(hub.id, 'request').some((o) => o.to.id === i.id) && w.to(i, 'request', 'ecr'));
    const send = w.to(ci, 'request', 'ecr'), ecr = send?.to || m.part('ecr')[0], ecs = m.part('ecs')[0], pull = w.to(ecs, 'request', 'ecr'), start = w.to(ecs, 'request', 'fargate'), c = w.target === 'alb' ? w.live[0] : null;
    const lack = c && NEED.find(([p]) => !w.to(c, 'request', p)), idle = c && !lack && !w.to(c, 'request', ...QUEUE);
    let no = null;
    const stop = (text, y) => { m.bad(text, { at: y.id }); no = y; };
    m.clock = '合格版';
    if (!ci) stop('合格した版を、預ける場所がない', why('新しい版が、入れ替え役に渡らない', '合格した版を預ける場所', 'Actions から Amazon ECR へ、通信の線', m.part('actions')[0]?.id || hub.id));
    else if (!ecs || !pull) stop('預けた版を、だれも取り出さない', why('新しい版を預けたのに、何も替わらない', '版を取り出して動かす役', 'Amazon ECS から Amazon ECR へ、通信の線', ecs?.id || ecr.id));
    else if (!start) stop('動かす場所が決まっていない', why('新しい版を、動かす場所がない', '入れ替え役が使う場所', 'Amazon ECS から Fargate へ、通信の線', ecs.id));
    else if (w.target !== 'alb' || !w.behind) stop('お客さんは、まだ前の機械へ案内されている', why('新しい版を動かしたのに、お客さんに届かない', 'お客さんを、元気な受付へ回す入口', 'ALB から Fargate への通信の線と、Route 53 の「案内する先」', w.alb?.id || w.dns.id));
    else if (!c) stop('Fargateに、受付が載っていない', why('動かす場所はあるのに、受付がない', 'Fargateに載っているもの', 'EC2 の Docker を、線を付けたまま Fargate へ載せ替える', w.behind.to.id));
    else if (lack || idle) stop(`受付が、${lack ? lack[1] : '受付箱'}につながっていない`, why('新しい受付が、いつもの仕事をできない', '受付から、台帳・控え・写真・受付箱への線', `Fargate の Docker から ${lack ? lack[2] : 'Amazon SQS'} へ、通信の線`, c.id));
    else {
      m.say('合格した版を預ける', { via: via(send), kind: 'request' });
      m.say('版を取り出す', { via: via(pull), rev: true, kind: 'response' });
      m.say('新しい版を、今の版の隣で動かす', { via: via(start), kind: 'request' });
    }
    const wired = !no, calm = ecs?.cfg.swap === 'healthy', same = ecr?.cfg.tag === 'digest';
    if (wired) {
      if (!same) m.bad('取り出したのは、試していない別の版だった', { at: ecr.id });
      m.say(calm ? '元気だと確かめてから、お客さんを回す' : '今の版を先に止めた。45秒間、だれも返事をしない', { via: calm ? via(m.outs(w.alb.id, 'request')[0] && { link: m.outs(w.alb.id, 'request')[0].link }) : [], at: calm ? w.alb.id : ecs.id, ok: calm, kind: 'request' });
      m.clock = '不調な版';
      m.bad('次の版は、動き出してすぐ調子を崩す', { at: ecs.id, soft: true });
      m.say(calm ? '元気でないので、お客さんを回さない。今の版を続ける' : 'お客さんが、不調な版に当たってしまう', { at: calm ? w.alb.id : c.id, ok: calm });
    }
    const swap = why('入れ替える間、お客さんの画面が止まる', '今の版を止めるときと、新しい版が返事を始めるとき', 'Amazon ECS の「入れ替え方」', ecs?.id);
    return [
      check('不調な版は、お客さんに見せない', wired && calm, wired ? (calm ? '0件' : '見せてしまう') : '入れ替えられない', no || swap),
      check('合格した版そのものが動く', wired && same, wired ? (same ? '同じ指紋' : '指紋が違う') : '入れ替えられない', no || why('試した版と、動いている版が違う', '合格した版の指紋と、取り出した版の指紋', 'Amazon ECR の「版の指定」', ecr?.id)),
      check('入れ替える間も、受付の失敗は0件', wired && calm, wired ? (calm ? '0件' : '45件') : '入れ替えられない', no || swap),
    ];
  },
  breaks: [set('swap', 'stop', 'ecs'), set('tag', 'latest', 'ecr')],
};

const RETURN = ['M03', 'M05', 'M09'];
ORDER.M12 = {
  shelf: ['actions', 'codebuild'],
  start(s) { for (const i of list(s)) if (s.inst[rootId(s, i)].part === 'server') delete i.locked; },
  solve(s, alt) {
    all(s, 'server').forEach((i) => drop(s, i));
    const hub = one(s, 'github'), ci = alt ? add(s, 'codebuild', { pos: free(s, 13, 13) }) : add(s, 'actions', { host: hub.id, cfg: { when: 'main', test: 'stop', art: 'same' } });
    link(s, 'request', hub.id, ci);
    link(s, 'request', ci, one(s, 'ecr').id);
  },
  run(m) {
    const w = world(m), hub = m.part('github')[0], old = m.part('server');
    m.clock = '閉店後';
    m.bad('店の電源を全部切る', { at: old[0]?.id || w.web.id, soft: true });
    const cis = m.part('actions', 'codebuild').filter((i) => m.running(i) && m.outs(hub.id, 'request').some((o) => o.to.id === i.id) && w.to(i, 'request', 'ecr'));
    const ci = cis.find((i) => w.where(i) !== 'server'), stuck = m.part('actions').find((i) => w.where(i) === 'server');
    // 電源を切った店の部品に、まだ頼っている線
    const need = [...w.live, ...m.part('lambda', ...QUEUE, 'ecs', 'alb', 'cloudfront', 'cloudwatch', 'schedule')];
    const lean = need.filter((i) => m.s.links.some((l) => l.from === i.id && l.kind === 'request' && w.where(m.s.inst[l.to]) === 'server' && !(i.part === 'container' && ['redis', 'rabbit'].includes(m.s.inst[l.to].part))));
    const tied = lean.length + (ci ? 0 : 1);
    const quiet = m.mute;
    m.mute = true;
    const again = RETURN.flatMap((o) => ORDER[o].run(m)), bell = ORDER.M10.run(m);
    m.mute = quiet;
    const wrong = again.find((c) => !c.ok), deaf = bell.find((c) => !c.ok);
    m.clock = '23:00';
    if (ci) m.say('校了した版を、店の外の実行機が試して公開', { via: via(m.outs(hub.id, 'request').find((o) => o.to.id === ci.id) || w.to(ci, 'request', 'ecr')), at: ci.id, kind: 'request' });
    else m.bad('更新の仕事が、止まった実行機を待ち続ける', { at: stuck?.id || hub.id });
    m.clock = '06:00';
    m.say(wrong ? '朝の仕事が続いていない' : '朝の報告が届く。写真も感想もそろっている', { at: m.part('schedule')[0]?.id, ok: !wrong });
    m.clock = '繁忙月';
    m.say(old.length ? '返すはずの機械の契約が残っている' : '返した機械の費用がなくなる', { at: old[0]?.id || w.web.id, ok: !old.length });
    const runner = why('報告は届くのに、更新だけが止まる', '更新の仕事を動かしている機械', 'GitHub に載せた Actions（または AWS CodeBuild）と、そこから Amazon ECR への通信の線', stuck?.id || hub.id);
    return [
      check('店の機械に頼っている仕事が残っていない', !tied, tied ? `${tied}か所` : '0か所', !ci ? runner : why('外の部品が、止まった店の機械を待っている', '店の機械へ伸びている線', '外の部品から店の機械への線', lean[0]?.id)),
      check('写真・感想・朝の報告が、前と同じ', !wrong, wrong ? wrong.got : '一致', wrong?.fail),
      check('更新と知らせが、店の外だけで動く', ci && !deaf, ci ? (deaf ? '知らせが来ない' : '動く') : '更新が止まる', !ci ? runner : deaf?.fail),
      check('返す機械の費用が残っていない', !old.length, old.length ? `${old.length}台分が残る` : '0台', why('機械を使っていないのに、毎月の費用がかかる', '盤に残っている、店の機械', 'Local Server（展示機と監視機）を棚に戻す', old[0]?.id)),
    ];
  },
  breaks: [
    (s) => {
      const os = shop(s), hub = one(s, 'github'), ecr = one(s, 'ecr').id;
      all(s, 'actions', 'codebuild').forEach((i) => drop(s, i));
      const ci = add(s, 'actions', { host: os });
      link(s, 'request', hub.id, ci); link(s, 'request', ci, ecr);
    },
    (s) => { shop(s); },
  ],
};
ORDER.M01.start = null;

// 前の契約が残っていると、その分の費用は減らない
const LEFT = {
  M05: (s) => !!one(s, ...DB) && s.links.some((l) => DB.includes(s.inst[l.to].part) && s.inst[l.from].part === 'container'),
  M08: (s) => s.links.some((l) => s.inst[l.from].part === 'worker' && QUEUE.includes(s.inst[l.to].part)),
  M09: (s) => all(s, 'cron').some((c) => c.cfg.daily !== 'none'),
  M11: (s) => !!one(s, 'ec2'),
  M12: (s) => !!one(s, 'server'),
};
// その段階で移す先が、もう盤にあるか
const MOVED = {
  M01: (s) => !!one(s, 'ec2'), M02: (s) => one(s, 'dns').cfg.target !== 'shop', M03: (s) => !!one(s, 's3'), M04: (s) => !!one(s, 'cloudfront'),
  M05: (s) => !!one(s, 'rds'), M06: (s) => !!one(s, 'elasticache'), M07: (s) => !!one(s, ...QUEUE), M08: (s) => !!one(s, 'lambda'),
  M09: (s) => !!one(s, 'schedule'), M10: (s) => !!one(s, 'cloudwatch'), M11: (s) => !!one(s, 'fargate'), M12: (s) => !one(s, 'server') || all(s, 'actions', 'codebuild').some((i) => s.inst[rootId(s, i)].part !== 'server'),
};
export const monthly = ([fixed, hours, rate], load, unit = 5) => fixed + hours * unit + rate * load;
export function bill(stage, loads, s) {
  const before = stage.before_cost;
  if (!MOVED[stage.id](s)) return { left: false, now: before, before, idle: true };
  // 教材が点数を決めているのは基準の構成だけ。別解には当てはめない
  if (one(s, 'mq', 'codebuild')) return { left: false, now: null, before, other: true };
  const left = !!LEFT[stage.id]?.(s);
  const cost = left ? stage.after.map((v, k) => v + stage.remove[k]) : stage.after;
  return { left, now: loads.map((l) => monthly(cost, l)), before };
}

export { desk };
export const MOVE = ORDER;
