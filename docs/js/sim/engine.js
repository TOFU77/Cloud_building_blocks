// 一回の試験の中で起きることを追いかける。盤面は読むだけで変えない。
import { list, childrenOf, rootOf } from './board.js';
import { spec } from './parts.js';

export const SHOP_IP = '192.168.0.10', OLD_IP = '192.168.0.99', NAME = 'gallery.test';
const DAY90 = 90;

export class Sim {
  constructor(state, order = '01') {
    this.s = state;
    this.order = order;
    this.mute = false;   // 同じことの繰り返しは、履歴に書かない
    this.caches = {};   // 一覧の控え
    this.reads = 0;     // 一覧のためにデータベースを引いた回数
    this.access = [];   // 閲覧の記録
    this.tickets = null; // 見本作りの受付票
    this.log = [];
    this.clock = '00:00';
    this.day = 0;
    this.mem = {};      // アプリのメモリ
    this.rows = {};     // データベースの中身
    this.copies = {};   // 媒体ごとの控え
    this.lost = new Set();
    this.cache = {};    // 配信拠点の控え
    this.seconds = 0;
    this.origin = 0;
    this.seq = 0;
    // 証明書の番号。保存されている版と、配信ソフトが提示している版は別に進む
    this.certs = {};
  }

  // ---- 道具 ----
  part(...names) { return list(this.s).filter((i) => names.includes(i.part)); }
  outs(id, kind) {
    return this.s.links.filter((l) => l.from === id && l.kind === kind)
      .map((l) => ({ link: l, to: this.s.inst[l.to] }));
  }
  say(text, o = {}) {
    if (this.mute) return;
    this.log.push({ clock: this.clock, text, ok: true, via: [], ...o });
  }
  bad(text, o = {}) { this.say(text, { ok: false, ...o }); }
  fail(status, symptom, where, part, id) {
    return { status, body: null, fail: { symptom, where, part, id } };
  }
  shop() { return this.part('server', 'ec2')[0]; }
  root(i) { return rootOf(this.s, i.id); }
  label(i) { return label(i); }
  // ソフトが動く場所にあるか
  running(i) {
    const m = spec(i.part).mount;
    if (!m) return true;
    if (!i.host) return false;
    const root = rootOf(this.s, i.id);
    return !!spec(root.part).machine;
  }

  // ---- 名前 ----
  resolve(client) {
    if (client.cfg.dns === 'stale') {
      this.bad(`端末に残っていた旧い回答を使用：${NAME} は ${OLD_IP}`, { at: client.id });
      return { ip: OLD_IP, why: { symptom: 'この端末だけ別の店が開く', where: '端末に残った回答と、その残り時間', part: 'WebUI の「名前の控え」', id: client.id } };
    }
    const d = this.outs(client.id, 'request').find((o) => o.to.part === 'resolver');
    if (!d) {
      this.bad(`${NAME} がどこか、聞く相手がいない`, { at: client.id });
      return { why: { symptom: '名前では開けない', where: '端末が名前を尋ねる先', part: 'DNS Server（端末から通信の線）', id: client.id } };
    }
    this.say(`${NAME} の住所を尋ねる`, { via: [d.link.id], kind: 'request' });
    const rec = d.to.cfg.record;
    if (rec === 'none') {
      this.bad('その名前は登録されていない', { via: [d.link.id], rev: true, at: d.to.id });
      return { why: { symptom: '名前では開けない', where: 'DNSの登録内容', part: 'DNS Server の「登録先」', id: d.to.id } };
    }
    if (rec === 'cname') this.say('gallery.test は shop.test の別名。続けて引く', { at: d.to.id });
    const ip = rec === 'old' ? OLD_IP : SHOP_IP;
    this.say(`回答：${ip}`, { via: [d.link.id], rev: true, kind: 'response' });
    return { ip, why: { symptom: '別の店が開く', where: '返ってきた住所と、展示機の住所', part: 'DNS Server の「登録先」', id: d.to.id } };
  }

  // ---- 端末からの要求 ----
  fetch(path, { by = 'ip', tls = false, method = 'GET', body = null } = {}) {
    const client = this.part('webui')[0];
    let ip = SHOP_IP;
    if (by === 'name') {
      const r = this.resolve(client);
      if (!r.ip) return { status: 0, fail: r.why };
      ip = r.ip;
      if (ip !== SHOP_IP) {
        this.bad(`${ip} の別の店が返事をした`, { at: client.id });
        return { status: 200, body: '別の店', fail: r.why };
      }
    }
    const route = this.outs(client.id, 'request')
      .find((o) => !['resolver', 'ca'].includes(o.to.part));
    if (!route) {
      this.bad(`${method} ${path}　要求の行き先がない`, { at: client.id });
      return this.fail(0, '端末の画面に何も出ない', '端末から出る通信の線', '店内機、または返事をするソフト', client.id);
    }
    const via = [route.link.id];
    this.say(`${method} ${path}${body !== null ? `　「${body}」` : ''}`, { via, kind: 'request' });
    const res = this.serve(route.to, { path, tls, method, body });
    this.reply(res, path, via);
    return res;
  }
  reply(res, path, via) {
    const good = res.status >= 200 && res.status < 300;
    this.say(res.status ? `${res.status}　${path}${res.note ? `　${res.note}` : ''}` : `応答なし　${path}`,
      { via, rev: true, kind: good ? 'response' : 'deny', ok: good, soft: res.expected });
  }

  serve(target, req) {
    if (target.part === 'cloudfront') return this.edge(target, req);
    if (target.part === 's3') return this.bucket(target, req, null);
    let soft = target;
    if (spec(target.part).machine) {
      soft = this.part('nginx', 'apache').find((i) => i.host && rootOf(this.s, i.id).id === target.id);
      if (!soft) {
        const os = childrenOf(this.s, target.id).some((c) => c.part === 'linux');
        this.bad(os ? '機械には届いたが、返事をするソフトがいない' : '機械には届いたが、中で何も動いていない', { at: target.id });
        return this.fail(0, '機械まで届くのに返事がない', '機械に載っているもの',
          os ? 'NGINX か Apache' : 'Linux と、その上の配信ソフト', target.id);
      }
    }
    if (!this.running(soft)) {
      this.bad(`${label(soft)}は盤に置いてあるだけで動いていない`, { at: soft.id });
      return this.fail(0, 'ソフトはあるのに返事がない', 'ソフトの実行場所', 'Linuxを載せた機械', soft.id);
    }
    if (['uvicorn', 'node'].includes(soft.part)) return this.runtime(soft, req);
    if (!['nginx', 'apache'].includes(soft.part)) {
      this.bad(`${label(soft)}は写真の要求を受け付けない`, { at: soft.id });
      return this.fail(0, '相手が要求を理解しない', '端末からつないだ相手', 'NGINX か Apache', soft.id);
    }
    if (req.tls) {
      const bad = this.handshake(soft);
      if (bad) return bad;
    }
    return req.path.startsWith('/api') ? this.proxy(soft, req) : this.files(soft, req);
  }

  files(soft, { path, method }) {
    if (method !== 'GET') return this.fail(405, '投稿が断られる', '投稿の転送先', `${label(soft)} の「/api の行き先」`, soft.id);
    const d = this.outs(soft.id, 'data').find((o) => ['disk', 'ebs'].includes(o.to.part) && o.to.tag === '写真入り');
    if (!d) {
      this.bad('公開する写真がどこにあるか決まっていない', { at: soft.id });
      return this.fail(404, '返事は来るが写真がない', '配信ソフトが読む先', `${label(soft)} から写真入りの Disk へ、物の線`, soft.id);
    }
    const root = soft.cfg.root;
    this.say(`公開する場所から ${path} を探す`, { via: [d.link.id], kind: 'request' });
    const photo = path === '/fuji.jpg';
    if (photo ? root !== 'empty' : root === 'all') {
      this.say('見つかった', { via: [d.link.id], rev: true, kind: 'response' });
      if (photo) this.record(soft, path);
      return { status: 200, body: photo ? '富士山' : '店主の私的なメモ' };
    }
    this.say('その場所には無い', { via: [d.link.id], rev: true, kind: photo ? 'deny' : 'response', ok: !photo });
    return { ...this.fail(404, '写真だけ404になる', '要求したパスと、公開している場所', `${label(soft)} の「公開する場所」`, soft.id), expected: !photo };
  }

  record(soft, path) {
    const l = this.outs(soft.id, 'data').find((o) => o.to.part === 'logs' && this.running(o.to));
    if (!l) return;
    this.access.push({ path, at: this.clock, day: this.day, logs: l.to.id });
    if (this.order >= '08') this.say('閲覧を1件記録', { via: [l.link.id], kind: 'request' });
  }

  // ---- 証明書 ----
  certOf(soft) { return this.outs(soft.id, 'data').find((o) => o.to.part === 'cert'); }
  issuer(cert) {
    return this.part('certbot').find((c) => this.running(c)
      && this.outs(c.id, 'data').some((o) => o.to.id === cert.id)
      && this.outs(c.id, 'request').some((o) => o.to.part === 'ca'));
  }
  certState(cert) { return (this.certs[cert.id] ||= { saved: 1, savedFrom: 0, shown: 1, shownFrom: 0 }); }
  handshake(soft) {
    const c = this.certOf(soft);
    if (!c) {
      this.bad('安全な接続の窓口が開いていない（証明書がない）', { at: soft.id });
      return { ...this.fail(0, '安全な接続ができない', '配信ソフトが提示する証明書', `${label(soft)} から TLS Cert へ、物の線`, soft.id), tls: 'none' };
    }
    const cert = c.to;
    if (!this.running(cert) || !this.issuer(cert)) {
      this.bad('証明書の札はあるが、認証局の署名がない', { via: [c.link.id], at: cert.id });
      return { ...this.fail(0, '信頼できない証明書だと警告が出る', '証明書をもらう手続き', 'Certbot（認証局へ通信、証明書へ物の線）', cert.id), tls: 'untrusted' };
    }
    if (cert.cfg.name !== 'gallery') {
      const n = cert.cfg.name === 'other' ? 'old-shop.test' : '未記入';
      this.bad(`警告：証明書の名前は「${n}」。開いたのは ${NAME}`, { via: [c.link.id], at: cert.id });
      return { ...this.fail(0, '名前が一致しないと警告が出る', '提示された証明書に書かれた名前', 'TLS Cert の「証明する名前」', cert.id), tls: 'name' };
    }
    const st = this.certState(cert);
    if (this.day >= st.shownFrom + DAY90) {
      const renewed = st.saved > st.shown;
      this.bad(`警告：提示された証明書 第${st.shown}号は期限切れ（保存版は第${st.saved}号）`, { via: [c.link.id], at: soft.id });
      const cb = this.issuer(cert);
      return { ...this.fail(0, '期限が切れたと警告が出る', '保存した証明書と、提示している証明書の番号',
        renewed ? 'Certbot の「更新後の読み直し」' : 'Certbot の「自動更新」', cb.id), tls: 'expired' };
    }
    this.say(`証明書 第${st.shown}号を提示。${NAME}、期限内`, { via: [c.link.id], at: soft.id, kind: 'response' });
    return null;
  }
  renewal() {
    for (const cert of this.part('cert')) {
      const cb = this.issuer(cert);
      if (!cb) continue;
      const cron = this.part('cron').find((c) => this.running(c) && c.cfg.job !== 'none' && rootOf(this.s, c.id).id === rootOf(this.s, cb.id).id);
      const st = this.certState(cert);
      const ca = this.outs(cb.id, 'request').find((o) => o.to.part === 'ca');
      const w = this.outs(cb.id, 'data').find((o) => o.to.id === cert.id);
      if (cb.cfg.renew !== 'on' && !cron) {
        this.bad('60日目。更新は予定されていない', { at: cb.id });
        continue;
      }
      this.say('60日目。認証局に新しい証明書を頼む', { via: [ca.link.id], kind: 'request' });
      st.saved++; st.savedFrom = this.day;
      this.say(`第${st.saved}号を保存`, { via: [w.link.id], kind: 'response' });
      if (cb.cfg.reload === 'on' || cron?.cfg.job === 'both') {
        st.shown = st.saved; st.shownFrom = st.savedFrom;
        this.say(`配信ソフトが読み直し、第${st.shown}号に切り替え`, { at: cert.id });
      } else this.bad('配信ソフトはまだ前の証明書を持ったまま', { at: cert.id });
    }
  }

  // ---- 感想の受付 ----
  proxy(soft, req) {
    if (soft.cfg.api !== 'proxy') {
      this.bad('/api も写真と同じ窓口に回された', { at: soft.id });
      return this.fail(req.method === 'GET' ? 404 : 405, '感想の投稿が失敗する', '/api の転送先', `${label(soft)} の「/api の行き先」`, soft.id);
    }
    const up = this.outs(soft.id, 'request').find((o) => ['uvicorn', 'node'].includes(o.to.part));
    if (!up) {
      this.bad('転送したいが、受付の相手がつながっていない', { at: soft.id });
      return this.fail(502, '入口は応答するが、奥へ進めない', '配信ソフトから受付への線', `${label(soft)} から Uvicorn か Node.js へ、通信の線`, soft.id);
    }
    this.say('受付へ転送', { via: [up.link.id], kind: 'request', fwd: true });
    const r = this.runtime(up.to, req);
    this.say(`${r.status}　${r.note || ''}`, { via: [up.link.id], rev: true, kind: r.status < 400 ? 'response' : 'deny', ok: r.status < 400, soft: r.expected });
    return r;
  }
  runtime(i, req) {
    const no = (symptom, where, part, id) => {
      this.bad(symptom, { at: id });
      return this.fail(502, '入口は応答するが、受付から返事がない', where, part, id);
    };
    if (!this.running(i)) return no(`${label(i)}に実行場所がない`, '受付ソフトの実行場所', i.part === 'uvicorn' ? 'Linuxに載せた Python' : 'Linux', i.id);
    const env = i.part === 'uvicorn' ? i.host : i.id;
    const kids = childrenOf(this.s, env);
    const app = kids.find((c) => c.part === 'app');
    const lib = i.part === 'uvicorn' ? 'fastapi' : 'express';
    if (!kids.some((c) => c.part === lib)) return no('起動に必要なライブラリが見つからない', '受付の実行環境に載っている部品', lib === 'fastapi' ? 'FastAPI' : 'Express', env);
    if (!app) return no('起動しても、読み込む受付ロジックがない', '受付の実行環境に載っている部品', 'App Logic', env);
    if (i.cfg.run !== 'on') return no('ライブラリは置いてあるが、待ち受けていない', '待受プロセスの状態', `${label(i)} の「待受プロセス」`, i.id);
    if (!req.path.startsWith('/api')) return this.fail(404, '写真が見つからない', '端末からつないだ相手', 'NGINX か Apache', i.id);
    return this.handle(app, req);
  }
  handle(app, { method, body, path }) {
    if (path.startsWith('/api/originals')) return this.accept(app);
    if (method === 'POST' && !body.trim() && app.cfg.check === 'on') {
      this.say('空欄なので断る', { at: app.id });
      return { status: 422, note: '空欄は受け付けない', byApp: true, expected: true };
    }
    let store = null;
    if (app.cfg.store === 'db') {
      const d = this.outs(app.id, 'request').find((o) => ['postgres', 'mysql'].includes(o.to.part));
      if (!d || !this.running(d.to)) {
        this.bad('データベースにつながらない', { at: app.id });
        return this.fail(500, '受付が感想を保存できない', '受付ロジックからデータベースへの線', 'App Logic から PostgreSQL か MySQL へ、通信の線', app.id);
      }
      store = d;
    }
    const via = store ? [store.link.id] : [];
    const rows = store ? (this.rows[store.to.id] ||= []) : (this.mem[app.id] ||= []);
    const where = store ? label(store.to) : 'メモリ';
    const kept = this.shelfOf(app);
    if (kept?.fail) return kept.fail;
    if (method === 'POST') {
      rows.push(body);
      this.say(`${where}に書き込む`, { via, at: app.id, kind: 'request' });
      if (store) {
        const m = this.outs(store.to.id, 'data').find((o) => o.to.part === 'disk');
        if (m) this.say('ディスクに確定', { via: [m.link.id], kind: 'request' });
      }
      if (kept && Object.keys(kept.box).length) {
        if (app.cfg.purge === 'on') {
          Object.keys(kept.box).forEach((k) => delete kept.box[k]);
          this.say(`${kept.name}の控えを捨てる`, { via: kept.via, at: app.id, kind: 'request' });
        } else this.say(`${kept.name}の控えは、感想が増える前のまま`, { at: app.id });
      }
      return { status: 201, note: '受付済', byApp: true };
    }
    const key = app.cfg.cacheKey === 'photo' ? 'fuji' : `見た人${++this.seq}`;
    if (kept?.box[key]) {
      this.say(`${kept.name}に控えがある。そのまま返す`, { via: kept.via, at: app.id, kind: 'request' });
      return { status: 200, note: `一覧${kept.box[key].length}件`, body: [...kept.box[key]], byApp: true };
    }
    if (store) this.reads++;
    this.say(`${where}から読む`, { via, at: app.id, kind: 'request' });
    if (kept) {
      kept.box[key] = [...rows];
      this.say(`${kept.name}に控えを置く`, { via: kept.via, at: app.id, kind: 'request' });
    }
    return { status: 200, note: `一覧${rows.length}件`, body: [...rows], byApp: true };
  }
  // 受付ロジックが一覧の控えを置く場所
  shelfOf(app) {
    const c = app.cfg.cache;
    if (!c || c === 'none') return null;
    if (c === 'memory') return { name: 'アプリのメモリ', box: (this.caches[app.id] ||= {}), via: [] };
    const r = this.outs(app.id, 'request').find((o) => o.to.part === 'redis');
    if (!r || !this.running(r.to)) {
      this.bad('控えを置く Redis につながらない', { at: app.id });
      return { fail: this.fail(500, '受付が一覧の控えを使えない', '受付ロジックから Redis への線', 'App Logic から、Linuxに載せた Redis へ、通信の線', app.id) };
    }
    return { name: 'Redis', box: (this.caches[r.to.id] ||= {}), via: [r.link.id] };
  }
  // 原版の受付。預かって受付票を残すところまでを、返事の前に済ませる
  accept(app) {
    if (app.cfg.jobs === 'now') {
      this.bad('千枚を受け取ったその場で、見本を作り始める', { at: app.id });
      return this.fail(504, '千枚の見本ができるまで、10分間返事が来ない', '受付ロジックが、見本作りをだれに頼むか', 'App Logic の「見本作り」と、RabbitMQ か データベース', app.id);
    }
    const d = this.outs(app.id, 'data').find((o) => o.to.part === 'disk');
    if (!d) {
      this.bad('預かった原版をしまう場所がない', { at: app.id });
      return this.fail(500, '受付が原版を預かれない', '受付ロジックが原版をしまう先', 'App Logic から Disk へ、物の線', app.id);
    }
    this.say('原版1000枚をディスクにしまう', { via: [d.link.id], kind: 'request' });
    const table = app.cfg.jobs === 'table';
    const q = this.outs(app.id, 'request').find((o) => (table ? ['postgres', 'mysql'] : ['rabbit']).includes(o.to.part));
    if (!q || !this.running(q.to)) {
      this.bad('受付票を置く相手がいない', { at: app.id });
      return this.fail(500, '受付が見本作りを頼めない', '受付票を置く先', table ? 'App Logic からデータベースへ、通信の線' : 'App Logic から、Linuxに載せた RabbitMQ へ、通信の線', app.id);
    }
    this.originals = 1000;
    this.tickets = { box: q.to, n: 1000, safe: table ? this.outs(q.to.id, 'data').some((o) => o.to.part === 'disk') : q.to.cfg.keep === 'disk' };
    this.say(`${label(q.to)}に受付票を1000枚入れる`, { via: [q.link.id], kind: 'request' });
    return { status: 202, note: '1000枚を受け付けた', byApp: true };
  }
  database() {
    const app = this.part('app')[0];
    return app && app.cfg.store === 'db'
      ? this.outs(app.id, 'request').find((o) => ['postgres', 'mysql'].includes(o.to.part))?.to : null;
  }

  // ---- 電源と媒体 ----
  powerCycle() {
    const box = this.shop();
    this.bad('閉店。店内機の電源を切る', { at: box?.id, soft: true });
    this.say('メモリ解放', { at: box?.id });
    this.mem = {};
    this.caches = {};
    for (const db of this.part('postgres', 'mysql')) {
      if (!this.outs(db.id, 'data').some((o) => o.to.part === 'disk')) delete this.rows[db.id];
    }
    this.say('翌朝、再起動', { at: box?.id });
  }
  backup() {
    let done = false;
    for (const b of this.part('backup').filter((i) => this.running(i))) {
      const o = this.outs(b.id, 'data');
      const src = o.find((x) => ['postgres', 'mysql'].includes(x.to.part));
      const dst = o.filter((x) => x.to.part === 'disk');
      if (!src || !dst.length) continue;
      this.say('データベースの中身を読み出す', { via: [src.link.id], kind: 'request' });
      for (const d of dst) {
        this.copies[d.to.id] = [...(this.rows[src.to.id] || [])];
        this.say(`控えを${d.to.tag || '媒体'}に書く`, { via: [d.link.id], kind: 'request' });
        done = true;
      }
    }
    if (!done) this.bad('控えは取られていない', { at: this.part('backup')[0]?.id });
    return done;
  }
  loseMedia(id) {
    this.lost.add(id);
    delete this.copies[id];
    for (const db of this.part('postgres', 'mysql')) {
      if (this.outs(db.id, 'data').some((o) => o.to.id === id)) delete this.rows[db.id];
    }
    this.bad('データベースのディスクが故障。中身は読めない', { at: id, soft: true });
  }

  // ---- 写真配信（最終章の先行実験） ----
  bucket(s3, { path }, edge) {
    const open = s3.cfg.public === 'on' || s3.cfg.policy === 'any';
    const allowed = open || (edge && edge.cfg.oac === 'on' && s3.cfg.policy === 'this');
    if (!allowed) {
      this.bad(edge ? '保管庫が配信元からの読出しを断った' : '保管庫が匿名の読出しを断った', { at: s3.id, soft: !edge });
      const part = !edge ? 'CloudFront を通す' : edge.cfg.oac !== 'on' ? 'CloudFront の「OAC」' : 'Amazon S3 の「読出しの許可」';
      return this.fail(403, '写真が拒否される', '保管庫が、だれに読出しを許しているか', part, edge && edge.cfg.oac !== 'on' ? edge.id : s3.id);
    }
    this.origin++;
    return { status: 200, body: path === '/fuji.jpg' ? '富士山' : null };
  }
  edge(cf, req) {
    const TTL = 60, hit = this.cache[req.path];
    if (hit && this.seconds < hit.until) {
      this.say('HIT　拠点の控えから返す', { at: cf.id });
      return { status: 200, body: hit.body, note: 'HIT', cache: 'HIT' };
    }
    this.say(hit ? 'MISS　控えの期限切れ。保管庫へ取りに行く' : 'MISS　控えがない。保管庫へ取りに行く', { at: cf.id });
    const o = this.outs(cf.id, 'request').find((x) => x.to.part === 's3');
    if (!o) return { ...this.fail(502, '配信拠点が写真を取りに行けない', '配信拠点の元の置き場', 'CloudFront から Amazon S3 へ、通信の線', cf.id), cache: 'MISS' };
    this.say('保管庫へ要求', { via: [o.link.id], kind: 'request' });
    const r = this.bucket(o.to, req, cf);
    this.say(String(r.status), { via: [o.link.id], rev: true, kind: r.status === 200 ? 'response' : 'deny', ok: r.status === 200 });
    if (r.status === 200) this.cache[req.path] = { until: this.seconds + TTL, body: r.body };
    return { ...r, note: 'MISS', cache: 'MISS' };
  }
}

const LABEL = { redis: 'Redis', rabbit: 'RabbitMQ', worker: 'Worker', logs: 'Log Store', report: 'Report', prometheus: 'Prometheus', grafana: 'Grafana',
  alertmanager: 'Alertmanager', fluent: 'Fluent Bit', container: 'Docker', compose: 'Compose', actions: 'Actions', jenkins: 'Jenkins', github: 'GitHub', nginx: 'NGINX', apache: 'Apache', uvicorn: 'Uvicorn', node: 'Node.js', postgres: 'PostgreSQL', mysql: 'MySQL',
  webui: 'WebUI', alb: 'ALB', resolver: 'DNS Server', ca: 'CA', cert: 'TLS Cert', certbot: 'Certbot', app: 'App Logic', disk: 'Disk', backup: 'Backup', image: 'OCI Image', dockerfile: 'Dockerfile', git: 'Git', server: 'Local Server', pc: 'Local PC' };
const label = (i) => LABEL[i.part] || i.part;
