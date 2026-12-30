// 注文06から。一つの注文を { shelf 棚に並ぶ部品, start 届く物, solve 構成例, run 試験, breaks わざと壊す実験 } にまとめる
import { COLS, add, freeCell, link, list, rootOf } from './board.js';
import { check, show, why } from './check.js';
import { flow } from './flow.js';
import { defaults } from './parts.js';
import { arrange, pin } from '../layout.js';

const all = (s, ...parts) => list(s).filter((i) => parts.includes(i.part));
const one = (s, ...parts) => all(s, ...parts)[0];
const tagged = (s, tag) => list(s).find((i) => i.tag === tag);
const linuxOn = (s, machine) => list(s).find((i) => i.part === 'linux' && i.host === machine.id).id;
const shopLinux = (s) => linuxOn(s, one(s, 'server'));
const set = (key, value, ...parts) => (s) => all(s, ...parts).forEach((i) => { i.cfg[key] = value; });
const DB = ['postgres', 'mysql'], WEB = ['nginx', 'apache'];

function free(s, col, row) {
  while (list(s).some((i) => i.pos && i.pos[0] === col && i.pos[1] === row)) col++;
  return [col, row];
}
// その日に届く、Linux入りの機械
function machine(s, tag, col, row) {
  const id = add(s, 'server', { pos: free(s, col, row), tag, locked: true });
  add(s, 'linux', { host: id, locked: true });
}

// 並べ替えの前と後で同じはずのもの。部品・載せ先・設定・線を、置き場所を除いて書き出す
function makeup(s) {
  const name = (id) => { const i = s.inst[id], d = defaults(i.part); return [i.part, i.tag || '', ...Object.keys(i.cfg).filter((k) => i.cfg[k] !== d[k]).sort().map((k) => `${k}=${i.cfg[k]}`), i.host ? name(i.host) : ''].join('/'); };
  return [...Object.keys(s.inst).map(name), ...s.links.map((l) => [l.kind, name(l.from), name(l.to)].join('>'))].sort();
}
// 線の向き。左へ戻るのは、真上・真下でもなく、相手がそこから先へ線を出している（末端でない）とき。
// 見張りの線は仕事の流れではないので数えない
function heading(m) {
  const { pos } = arrange(m.s), onward = new Set();
  // 中の部品が線を出している機械も、末端ではない
  for (const l of m.s.links) for (let i = m.s.inst[l.from]; i; i = m.s.inst[i.host]) onward.add(i.id);
  // 大きさの違う部品は中心がそろわないので、大きいほうの幅に相手の中心が入れば真上・真下とみなす
  const turn = (l) => {
    const a = pos.get(l.from), b = pos.get(l.to), dx = b[0] - a[0], half = Math.max(a[2], b[2]) / 2;
    return Math.abs(dx) <= half ? 'straight' : dx > 0 ? 'right' : onward.has(l.to) ? 'back' : 'end';
  };
  return m.s.links.filter((l) => !['prometheus', 'grafana'].includes(m.s.inst[l.from].part) && pos.has(l.from) && pos.has(l.to))
    .map((l) => ({ l, a: m.s.inst[l.from], b: m.s.inst[l.to], turn: turn(l), x: pos.get(l.from)[0] }))
    .map((q) => ({ ...q, over: m.root(q.a).id !== m.root(q.b).id })).sort((p, q) => p.x - q.x);
}

export const LATER = {
  '06': {
    shelf: ['redis'],
    solve(s, alt) {
      const app = one(s, 'app');
      Object.assign(app.cfg, { cache: alt ? 'memory' : 'redis', cacheKey: 'photo', purge: 'on' });
      if (!alt) link(s, 'request', app.id, add(s, 'redis', { host: shopLinux(s) }));
    },
    run(m) {
      const get = () => m.fetch('/api/comments'), app = m.part('app')[0];
      m.clock = '開場';
      m.fetch('/api/comments', { method: 'POST', body: '雪がきれい' });
      m.reads = 0;
      const first = get(), second = get();
      m.mute = true;
      const rest = Array.from({ length: 98 }, get);
      m.mute = false;
      const same = [first, second, ...rest].every((r) => r.status === 200);
      m.say(`同じ一覧を、合わせて100回表示。データベースを引いたのは${m.reads}回`, { at: app?.id, ok: m.reads <= 1, soft: true });
      const p = m.fetch('/api/comments', { method: 'POST', body: '来年も見たい' });
      const l = get();
      const n = Array.isArray(l.body) ? l.body.length : null, bad = first.fail || p.fail || l.fail;
      const busy = !app || app.cfg.cache === 'none' || app.cfg.store !== 'db'
        ? why('お客さんが見るたびに、感想の台帳を引いている', '受付ロジックが一覧を持ってくる場所', 'App Logic の「一覧の控え」と Redis', app?.id)
        : why('控えを置いたのに、100回とも台帳まで届いている', '控えに付けている名前', 'App Logic の「控えに付ける名前」', app.id);
      return [
        check('一覧のために台帳を引くのは2回まで', same && app?.cfg.store === 'db' && m.reads <= 2, same ? `${m.reads}回` : show(first), bad || busy),
        check('書いた感想が、すぐ一覧に出る', n === 2, n === null ? show(l) : `一覧${n}件`,
          bad || why('感想は届いたのに、一覧は古いまま', '台帳の中身と、画面に出た一覧の違い', 'App Logic の「感想が増えたら、控えを」', app?.id)),
      ];
    },
    breaks: [set('purge', 'off', 'app'), set('cacheKey', 'each', 'app')],
  },

  '07': {
    shelf: ['rabbit', 'worker'],
    solve(s, alt) {
      const app = one(s, 'app'), disk = tagged(s, '写真入り').id;
      app.cfg.jobs = alt ? 'table' : 'queue';
      link(s, 'data', app.id, disk);
      const box = alt ? one(s, ...DB).id : add(s, 'rabbit', { host: shopLinux(s), cfg: { keep: 'disk' } });
      if (!alt) link(s, 'request', app.id, box);
      const w = add(s, 'worker', { host: shopLinux(s), cfg: { ack: 'after', name: 'id' } });
      link(s, 'request', w, box);
      link(s, 'data', w, disk);
    },
    run(m) {
      m.clock = '14:00';
      const r = m.fetch('/api/originals', { method: 'POST', body: '原版1000枚' });
      const got = r.status === 202, t = m.tickets, w = m.part('worker').find((i) => m.running(i));
      let samples = 0, note = r.fail;
      if (got) {
        m.clock = '14:01';
        m.bad(`${m.label(t.box)}が一度止まり、すぐ動き出す`, { at: t.box.id, soft: true });
        const q = w && m.outs(w.id, 'request').find((o) => o.to.id === t.box.id);
        const d = w && m.outs(w.id, 'data').find((o) => o.to.part === 'disk');
        if (!t.safe) {
          m.bad('受付票が1枚も残っていない', { at: t.box.id });
          note = why('受け付けたはずの千枚が、どこにもない', '受付票の置き場所', t.box.part === 'rabbit' ? 'RabbitMQ の「受付票の置き場所」' : 'データベースから Disk へ、物の線', t.box.id);
        } else if (!q) {
          m.bad('受付票を取りに来る人がいない', { at: t.box.id });
          note = why('受付票がたまったまま、見本ができない', '受付票を取りに行く部品', `Worker（Linuxに載せて、${m.label(t.box)} へ通信の線）`, w?.id || t.box.id);
        } else if (!d) {
          m.bad('Workerが、原版を読めない', { at: w.id });
          note = why('Workerが動いているのに、見本ができない', 'Workerが読み書きする場所', 'Worker から Disk へ、物の線', w.id);
        } else {
          const lost = w.cfg.ack === 'before', twice = !lost;
          m.say('Workerが受付票を1枚ずつ取り、毎分100枚の見本を作る', { via: [q.link.id], kind: 'request' });
          m.say('原版を読み、見本を保存', { via: [d.link.id], kind: 'request' });
          m.clock = '14:05';
          m.bad('500枚目を作っている途中で、Workerが止まる', { at: w.id, soft: true });
          m.say(lost ? '500枚目は「終わりました」と伝えたあと。受付票はもうない' : '500枚目の受付票が残っている。もう一度取り直す', { via: [q.link.id], ok: !lost });
          m.clock = '14:07';
          if (twice) m.say('700枚目の受付票が、もう一度届く', { via: [q.link.id], rev: true, kind: 'response' });
          samples = 1000 - (lost ? 1 : 0) + (twice && w.cfg.name === 'new' ? 1 : 0);
          if (twice) m.say(w.cfg.name === 'new' ? '700枚目の見本を、別の名前でもう1枚保存' : '700枚目は同じ番号に上書き。見本は増えない', { via: [d.link.id], ok: w.cfg.name !== 'new' });
          m.clock = '14:11';
          m.say(`見本は${samples}枚`, { at: w.id, ok: samples === 1000 });
          note = lost ? why('見本が1枚足りない', '原版の番号と、できた見本の番号', 'Worker の「終わりました」と言うとき', w.id)
            : why('見本が1枚多い', '同じ原版から作った見本の数', 'Worker の「見本に付ける名前」', w.id);
        }
      }
      return [
        check('千枚を預かって、すぐ返事をする', got, got ? '202　受付済' : show(r), r.fail),
        check('10分後、見本がちょうど1000枚', samples === 1000, got ? `${samples}枚` : '受付が先', note),
        check('原版1000枚が残っている', got && m.originals === 1000, got ? '1000枚' : '受付が先', r.fail),
      ];
    },
    breaks: [set('ack', 'before', 'worker'), set('name', 'new', 'worker')],
  },

  '08': {
    shelf: ['logs', 'report', 'cron'],
    solve(s) {
      const linux = shopLinux(s), logs = add(s, 'logs', { host: linux }), rep = add(s, 'report', { host: linux, cfg: { mode: 'replace' } });
      let cron = one(s, 'cron')?.id;
      cron ||= add(s, 'cron', { host: linux });
      s.inst[cron].cfg.daily = 'jst6';
      link(s, 'data', one(s, ...WEB).id, logs);
      link(s, 'request', cron, rep);
      link(s, 'data', rep, logs);
      link(s, 'data', rep, tagged(s, '写真入り').id);
    },
    run(m) {
      const web = m.part(...WEB)[0];
      m.clock = '23:59';
      const a = m.fetch('/fuji.jpg');
      m.fetch('/fuji.jpg');
      m.day = 1; m.clock = '00:00';
      m.fetch('/fuji.jpg');
      const cron = m.part('cron').find((c) => m.running(c) && c.cfg.daily !== 'none' && m.outs(c.id, 'request').some((o) => o.to.part === 'report'));
      const go = cron && m.outs(cron.id, 'request').find((o) => o.to.part === 'report'), rep = go?.to;
      const src = rep && m.running(rep) && m.outs(rep.id, 'data').find((o) => o.to.part === 'logs');
      const dst = rep && m.running(rep) && m.outs(rep.id, 'data').find((o) => o.to.part === 'disk');
      let time = null, count = null, sheets = 0, note = a.fail;
      if (!note && !m.access.length) {
        m.bad('お客さんが見た記録が、どこにも残っていない', { at: web?.id });
        const app = m.part('app').find((i) => m.outs(i.id, 'data').some((o) => o.to.part === 'logs'));
        note = app ? why('写真だけを見たお客さんの閲覧が、記録に残らない', '写真だけの要求が、どの部品まで届くか', `${web ? m.label(web) : '配信ソフト'} から Log Store へ、物の線。写真だけの要求は、App Logic まで届きません`, web?.id)
          : why('報告のもとになる記録がない', '配信ソフトが閲覧を書き残す先', `${web ? m.label(web) : '配信ソフト'} から、Linuxに載せた Log Store へ、物の線`, web?.id);
      }
      if (!cron) {
        m.clock = '06:00';
        m.bad('朝6時になっても、だれも集計を始めない', { at: m.part('cron')[0]?.id });
        note ||= why('朝になっても報告が来ない', '集計を始める時計', 'cron の「毎朝の仕事」と、cron から Report へ、通信の線', m.part('cron')[0]?.id);
      } else {
        const utc = cron.cfg.daily === 'utc6';
        time = m.clock = utc ? '15:00' : '06:00';
        m.say(utc ? 'UTCの6時。日本ではもう午後3時' : '日本時間の朝6時', { at: cron.id, ok: !utc });
        m.say('集計を始める', { via: [go.link.id], kind: 'request' });
        if (!src || !dst) {
          m.bad(!src ? 'Reportが読む記録がない' : 'Reportが報告を書く場所がない', { at: rep.id });
          note ||= why('集計は始まったのに、報告ができない', 'Reportが読む記録と、書く場所', !src ? 'Report から Log Store へ、物の線' : 'Report から Disk へ、物の線', rep.id);
        } else {
          const rows = m.access.filter((x) => x.logs === src.to.id && x.day === 0).length;
          m.say(`前の日の閲覧だけを数える。${rows}件`, { via: [src.link.id], kind: 'request' });
          m.say('その日の報告を保存', { via: [dst.link.id], kind: 'request' });
          const add2 = rep.cfg.mode === 'add';
          m.say('念のため、同じ日の集計をもう一度', { via: [go.link.id], kind: 'request' });
          m.say(add2 ? '前の報告に、もう一度足してしまう' : '同じ日の報告を書き直す', { via: [dst.link.id], ok: !add2 });
          count = add2 ? rows * 2 : rows; sheets = add2 ? 2 : 1;
          note ||= add2 ? why(`2件しか見られていないのに、報告は${count}件`, '集計をやり直した前と後の報告', 'Report の「同じ日の報告がもうあるとき」', rep.id)
            : why('記録があるのに、数が合わない', '配信ソフトが書く記録と、Reportが読む記録', '同じ Log Store を使う線', rep.id);
        }
      }
      const late = cron && why('報告が、日本の午後3時に届く', '時計が、どこの国の時刻で動いているか', 'cron の「毎朝の仕事」', cron.id);
      return [
        check('日本時間の朝6時に始まる', time === '06:00', time || '始まらない', late || note),
        check('前の日の2件だけを数える', count === 2, count === null ? '報告なし' : `${count}件`, note),
        check('やり直しても、同じ日の報告は1つ', sheets === 1, sheets ? (sheets === 1 ? '1つ' : '2回分') : '報告なし', note),
      ];
    },
    breaks: [set('daily', 'utc6', 'cron'), set('mode', 'add', 'report')],
  },

  '09': {
    shelf: ['prometheus', 'alertmanager', 'grafana', 'fluent'],
    start(s) { machine(s, '監視機', 1, 9); },
    solve(s, alt) {
      const shop = one(s, 'server'), box = linuxOn(s, tagged(s, '監視機'));
      const p = add(s, 'prometheus', { host: box, cfg: { rule: 'down' } }), a = add(s, 'alertmanager', { host: box, cfg: { to: 'phone' } });
      link(s, 'request', p, shop.id);
      link(s, 'request', p, a);
      if (!alt) link(s, 'request', add(s, 'grafana', { host: box }), p);
      const f = add(s, 'fluent', { host: shopLinux(s) }), store = add(s, 'logs', { host: box });
      link(s, 'data', f, one(s, 'logs').id);
      link(s, 'data', f, store);
    },
    run(m) {
      const shop = m.shop(), away = (i) => m.running(i) && m.root(i).id !== shop.id;
      m.clock = '02:59';
      m.fetch('/fuji.jpg');
      const f = m.part('fluent').find((i) => m.running(i) && m.root(i).id === shop.id);
      const out = f ? m.outs(f.id, 'data').filter((o) => o.to.part === 'logs' && m.running(o.to)) : [];
      const src = out.find((o) => m.root(o.to).id === shop.id), dst = out.find((o) => m.root(o.to).id !== shop.id);
      let lines = 0, lost = why('止まる直前の記録が、展示機と一緒に見えなくなる', '記録を送り出す部品', '展示機の Fluent Bit（Log Store を読む線と、監視機の Log Store へ書く線）', f?.id || shop.id);
      if (src && dst) {
        lines = m.access.filter((x) => x.logs === src.to.id).length;
        m.say('記録を展示機のLog Storeから読む', { via: [src.link.id], kind: 'request' });
        m.say(`別の機械のLog Storeへ${lines}件送る`, { via: [dst.link.id], kind: 'request' });
        if (!lines) lost = why('送る記録が1件もない', '配信ソフトが書く記録と、Fluent Bitが読む記録', '同じ Log Store を使う線', f.id);
      } else {
        m.bad('直前の記録は、展示機の中にしかない', { at: f?.id || shop.id });
        if (f && m.outs(f.id, 'data').some((o) => o.to.part === 'disk')) lost = why('送った記録を、受け取って整理する部品がない', '記録の届け先', '監視機の Linux に載せた Log Store。Disk は、別の機械から届く記録を受け取れません', f.id);
        else if (!f && m.part('fluent').some((i) => m.running(i))) lost = why('記録を送り出す部品が、展示機の外にいる', 'Fluent Bit が動いている機械', '展示機の Linux に載せた Fluent Bit', m.part('fluent')[0].id);
      }

      m.clock = '03:00:00';
      m.bad('展示機が止まる', { at: shop.id, soft: true });
      const eyes = m.part('prometheus').filter((i) => m.running(i) && m.outs(i.id, 'request').some((o) => m.root(o.to).id === shop.id));
      const eye = eyes.find(away) || eyes[0];
      let sec = null, silent;
      if (!eye) {
        m.bad('展示機を見張っている部品がない', { at: shop.id });
        silent = why('朝まで、だれも故障に気づかない', '展示機の返事を確かめる部品', '監視機の Prometheus から、展示機（Local Server）へ通信の線', shop.id);
      } else if (!away(eye)) {
        m.bad('見張り役も同じ機械の中。一緒に止まった', { at: eye.id });
        silent = why('故障している間、何も鳴らない', '見張り役が動いている機械', 'Prometheus と Alertmanager を、監視機に載せる', eye.id);
      } else {
        const w = m.outs(eye.id, 'request').find((o) => m.root(o.to).id === shop.id);
        for (const [n, t] of [[1, '03:00:30'], [2, '03:01:00']]) {
          m.clock = t;
          m.bad(`${n}回目の確認。返事がない`, { via: [w.link.id], at: eye.id, soft: true });
        }
        for (const g of m.part('grafana').filter(away)) if (m.outs(g.id, 'request').some((o) => o.to.id === eye.id)) m.say('グラフの線が、ここで途切れる', { at: g.id });
        const a = m.outs(eye.id, 'request').find((o) => o.to.part === 'alertmanager');
        if (eye.cfg.rule !== 'down') {
          m.bad('返事がないことは記録した。知らせる決まりがない', { at: eye.id });
          silent = why('グラフが途切れるだけで、知らせが来ない', '返事がないときに何をするか', 'Prometheus の「返事がないときの決まり」', eye.id);
        } else if (!a || !m.running(a.to)) {
          m.bad('知らせを配る相手がつながっていない', { at: eye.id });
          silent = why('故障には気づいたのに、知らせが来ない', '見張り役から、知らせを配る部品への線', 'Prometheus から Alertmanager へ、通信の線', eye.id);
        } else if (!away(a.to)) {
          m.bad('知らせを配る部品が、止まった機械の中にいる', { via: [a.link.id], at: a.to.id });
          silent = why('故障している間、何も鳴らない', '知らせを配る部品が動いている機械', 'Alertmanager を監視機に載せる', a.to.id);
        } else {
          m.say('展示機が止まったと伝える', { via: [a.link.id], kind: 'request' });
          if (a.to.cfg.to !== 'phone') {
            m.bad('知らせる相手が決まっていない', { at: a.to.id });
            silent = why('グラフが途切れるだけで、知らせが来ない', '知らせの届け先', 'Alertmanager の「知らせる相手」', a.to.id);
          } else {
            sec = 75; m.clock = '03:01:15';
            m.say('店主の電話が鳴る', { at: a.to.id });
          }
        }
      }
      return [
        check('止まってから120秒以内に、店主に知らせる', sec !== null && sec <= 120, sec ? `${sec}秒` : '知らせなし', silent),
        check('止まる直前の記録を、別の機械で読める', lines > 0, lines ? '直前まで読める' : '読めない', lost),
      ];
    },
    breaks: [
      set('to', 'none', 'alertmanager'),
      (s) => { const l = shopLinux(s); all(s, 'prometheus', 'alertmanager').forEach((i) => { i.host = l; }); },
    ],
  },

  '10': {
    shelf: ['container', 'image', 'dockerfile', 'compose'],
    start(s) { machine(s, '予備機', 15, 2); },
    solve(s, alt) {
      const box = linuxOn(s, tagged(s, '予備機')), p = tagged(s, '予備機').pos;
      const img = add(s, 'image', { pos: free(s, p[0] + 3, p[1]), cfg: { tag: 'digest' } });
      const d = add(s, 'container', { host: box, cfg: { vol: 'volume', boot: alt ? 'written' : 'hand' } });
      link(s, 'data', d, img);
      link(s, 'data', d, tagged(s, '写真入り').id);
      if (alt) return;
      add(s, 'compose', { host: box });
      link(s, 'data', add(s, 'dockerfile', { pos: free(s, p[0] + 5, p[1]), cfg: { deps: 'pinned' } }), img);
    },
    run(m) {
      const spare = list(m.s).find((i) => i.tag === '予備機'), d = m.part('container').find((i) => m.running(i) && m.root(i).id === spare.id);
      m.clock = '1日目';
      m.say('新しい感想欄を、空の予備機に入れる', { at: spare.id });
      const pull = d && m.outs(d.id, 'data').find((o) => o.to.part === 'image'), img = pull?.to;
      const file = img && m.part('dockerfile').find((f) => m.outs(f.id, 'data').some((o) => o.to.id === img.id));
      let up = false, kept = 0, no, lose;
      if (!d) {
        m.bad('感想欄を動かす入れ物がない', { at: spare.id });
        no = why('予備機では、感想欄が動かない', '予備機で、同じ版をそのまま動かす部品', '予備機のLinuxに載せた Docker', spare.id);
      } else if (!img) {
        m.bad('Dockerはあるが、動かす物がない', { at: d.id });
        no = why('Dockerが、何も起動できない', 'Dockerが取りに行く成果物', 'Docker から OCI Image へ、物の線', d.id);
      } else if (img.cfg.tag !== 'digest' && !file) {
        m.bad('イメージの中身が、まだ作られていない', { at: img.id });
        no = why('イメージが空で、起動できない', 'イメージの作り方', 'Dockerfile から OCI Image へ、物の線。または、できあがった版を指紋で指定', img.id);
      } else {
        if (file) m.say(file.cfg.deps === 'pinned' ? '書いてある通りの部品で、イメージを作る' : 'そのとき新しい部品で、イメージを作る', { via: m.outs(file.id, 'data').filter((o) => o.to.id === img.id).map((o) => o.link.id), kind: 'request' });
        m.say(img.cfg.tag === 'digest' ? '指紋 sha256:7c1e… の版を取り出す' : 'latest の版を取り出す', { via: [pull.link.id], rev: true, kind: 'response' });
        const auto = d.cfg.boot === 'written' || m.part('compose').some((c) => c.host === d.host);
        const same = img.cfg.tag === 'digest';
        const disk = d.cfg.vol === 'volume' && m.outs(d.id, 'data').find((o) => o.to.part === 'disk');
        m.say('起動。これまでの感想2件と写真を読み込む', { via: disk ? [disk.link.id] : [], at: d.id, kind: 'request' });
        m.clock = '2日目';
        m.bad('コンテナを消して、もう一度作る', { at: d.id, soft: true });
        if (!same) {
          m.bad('latest が、昨日と違う版を指していた', { via: [pull.link.id], rev: true, at: d.id });
          no = why('予備機だけ、感想欄の動きが違う', '展示機の版の指紋と、予備機の版の指紋', 'OCI Image の「版の指定」', img.id);
        } else if (!auto) {
          m.bad('手で打った起動の設定が、昨日と違っていた', { at: d.id });
          no = why('作り直すと、同じようには起動しない', '起動の設定を、どこに書き残しているか', 'Compose、または Docker の「起動の設定」', d.id);
        } else { up = true; m.say('昨日と同じ指紋の版が、同じ設定で起動', { at: d.id }); }
        kept = disk ? 2 : 0;
        if (disk) m.say('外のディスクから、感想2件と写真を読む', { via: [disk.link.id], kind: 'request' });
        else m.bad('感想と写真は、消したコンテナの中にあった', { at: d.id });
        lose = why('作り直すと、感想と写真が消える', '感想と写真を書き込んでいる場所', d.cfg.vol === 'volume' ? 'Docker から Disk へ、物の線' : 'Docker の「感想と写真の置き場所」と、Disk への物の線', d.id);
      }
      return [
        check('予備機でも、作り直しても、同じ版が動く', up, up ? '同じ指紋' : '動きが違う', no),
        check('作り直したあとも、感想2件と写真が残る', kept === 2, d && img ? (kept ? '2件と写真' : '0件') : '起動が先', lose || no),
      ];
    },
    breaks: [set('tag', 'latest', 'image'), set('vol', 'layer', 'container')],
  },

  '11': {
    shelf: ['git', 'github', 'actions', 'jenkins'],
    start(s) {
      add(s, 'pc', { pos: free(s, 15, 9), tag: '店主', locked: true });
      machine(s, '実行機', 19, 9);
    },
    solve(s, alt) {
      const git = add(s, 'git', { host: one(s, 'pc').id }), hub = add(s, 'github', { pos: free(s, 17, 9) });
      const ci = add(s, alt ? 'jenkins' : 'actions', { host: linuxOn(s, tagged(s, '実行機')), cfg: { when: 'main', test: 'stop', art: 'same' } });
      link(s, 'data', git, hub);
      link(s, 'request', hub, ci);
      link(s, 'request', ci, one(s, 'container').id);
    },
    run(m) {
      const pc = m.part('pc')[0], git = m.part('git').find((i) => m.running(i));
      const push = git && m.outs(git.id, 'data').find((o) => o.to.part === 'github'), hub = push?.to;
      const tell = hub && m.outs(hub.id, 'request').find((o) => ['actions', 'jenkins'].includes(o.to.part)), ci = tell?.to;
      const far = ci && m.root(ci).part === 'github';   // 貸してもらう実行機からは、店内の機械に届かない
      const ship = ci && !far && m.running(ci) && m.outs(ci.id, 'request').find((o) => o.to.part === 'container');
      const out = [];
      let note = null;
      m.clock = '22:00';
      if (!push) {
        m.bad('原稿は、店主のPCの中にしかない', { at: pc.id });
        note = why('直した原稿が、PCから外へ出ていかない', '店主のPCから、原稿の置き場所への流れ', '店主のPCに載せた Git と、Git から GitHub へ、物の線', pc.id);
      } else if (!tell) {
        m.say('原稿をGitHubに届ける', { via: [push.link.id], kind: 'request' });
        m.bad('届いたことを、だれにも知らせていない', { at: hub.id });
        note = why('原稿は届いたのに、公開が始まらない', 'GitHubが、届いたことを知らせる相手', 'GitHub から Actions か Jenkins へ、通信の線', hub.id);
      } else if (!ship) {
        m.say('原稿をGitHubに届ける', { via: [push.link.id], kind: 'request' });
        m.bad(far ? 'GitHubの実行機から、店の中の機械には届かない' : m.running(ci) ? '公開する先がつながっていない' : `${m.label(ci)}を動かす機械がない`, { at: ci.id });
        note = far ? why('テストは終わったのに、公開されない', '公開の仕事を動かす機械から、店の機械に届くか', `実行機のLinuxに載せた ${m.label(ci)}`, ci.id)
          : m.running(ci) && m.outs(ci.id, 'request').some((o) => ['nginx', 'apache'].includes(o.to.part)) ? why('配信ソフトに渡しても、表示するプログラムは古いまま', '合格した OCI Image を、丸ごと入れ替えられる部品', `${m.label(ci)} から、予備機の Docker へ、通信の線`, ci.id)
          : m.running(ci) ? why('テストは終わったのに、公開されない', '公開の仕事が、できた物を渡す相手', `${m.label(ci)} から Docker へ、通信の線`, ci.id)
          : why('公開の仕事が、動き出さない', '公開の仕事を動かす機械', `実行機のLinuxに載せた ${m.label(ci)}`, ci.id);
      } else {
        const jobs = [['22:00', '下書き', '下書きの枝', true, false], ['22:20', '誤字のある校了版', '校了の枝', false, true], ['22:40', '直した校了版', '校了の枝', true, true]];
        jobs.forEach(([t, name, branch, pass, final], i) => {
          m.clock = t;
          m.say(`店主が「${name}」を${branch}に届ける`, { via: [push.link.id], kind: 'request' });
          if (i === 2) { m.clock = '22:41'; m.say('店主がPCを閉じて帰る', { at: pc.id }); }
          m.say('届いたと知らせる', { via: [tell.link.id], kind: 'request' });
          if (ci.cfg.when === 'main' && !final) { m.say('校了の枝ではないので、何もしない', { at: ci.id }); return; }
          m.say(pass ? 'テストに合格' : 'テストに落ちた', { at: ci.id, ok: pass, soft: true });
          if (!pass && ci.cfg.test === 'stop') { m.say('落ちた版は公開しない', { at: ci.id }); return; }
          const other = ci.cfg.art === 'rebuild';
          if (other) m.bad('公開の直前に作り直す。部品が一つ新しくなった', { at: ci.id });
          out.push({ name, other });
          m.say(`「${name}」を公開`, { via: [ship.link.id], kind: 'request', ok: pass && final });
        });
      }
      const names = out.map((x) => x.name), last = out.at(-1), draft = names.includes('下書き'), id = ci?.id;
      return [
        check('公開されるのは、合格した校了版の1回だけ', out.length === 1 && last.name === '直した校了版', out.length ? `${out.length}回公開` : '公開なし',
          note || (draft ? why('店主の下書きまで、お客さんに見えてしまう', '公開の仕事が動き出すきっかけ', `${ci && m.label(ci)} の「動き出すのは」`, id)
            : why('テストに落ちた版が、お客さんに見えてしまう', 'テストに落ちたあとの動き', `${ci && m.label(ci)} の「テストに落ちたら」`, id))),
        check('公開した物が、テストに合格した物と同じ', last && !last.other, last ? (last.other ? '指紋が違う' : '同じ指紋') : '公開が先',
          note || why('合格した版と、公開された版が違う', 'テストした物の指紋と、公開した物の指紋', `${ci && m.label(ci)} の「公開する物」`, id)),
        check('店主がPCを閉じたあとも、公開まで進む', last?.name === '直した校了版', last ? '公開された' : '進まない', note),
      ];
    },
    breaks: [set('when', 'any', 'actions', 'jenkins'), set('art', 'rebuild', 'actions', 'jenkins')],
  },

  // 部品も線も変えず、置き場所だけを直す注文
  '12': {
    shelf: [],
    start(s) { pin(s); s.base = makeup(s); },
    solve: flow,
    run(m) {
      const all = heading(m), over = all.filter((q) => q.over), inner = all.filter((q) => !q.over), back = over.filter((q) => q.turn === 'back'), bend = inner.filter((q) => q.turn === 'back');
      const WAY = { right: '右へ進む', straight: '真上か真下へ進む', end: '左へ進むが、末端なのでよい', back: '左へ戻る' };
      const name = (i) => (i.tag ? `${m.label(i)}（${i.tag}）` : m.label(i)), way = (q) => `${name(q.a)} から ${name(q.b)}`;
      const need = Math.ceil(inner.length * 0.7), good = inner.length - bend.length, few = good < need;
      m.clock = '机の上';
      m.say('左端から、線に沿って仕事を追う', { at: m.part('webui')[0]?.id });
      for (const q of over) m.say(`${way(q)}　${WAY[q.turn]}`, { via: [q.l.id], kind: 'request', ok: q.turn !== 'back' });
      m.clock = '枠の中';
      m.say(`${inner.length}本のうち${good}本が、左へ戻らずに進む`, { at: m.part('server')[0]?.id, ok: !few });
      for (const q of bend) m.say(`${way(q)}　${WAY.back}`, { via: [q.l.id], kind: 'request', ok: false, soft: !few });
      m.clock = '照合';
      const now = makeup(m.s), base = [...(m.s.base || now)], more = now.filter((x) => { const k = base.indexOf(x); if (k >= 0) base.splice(k, 1); return k < 0; });
      const same = !more.length && !base.length;
      m.say(same ? '部品・設定・線は、並べ替える前と同じ' : '並べ替える前と、部品か設定か線が違う', { at: m.part('server')[0]?.id, ok: same });
      const part = (q) => `${name(q.a)} を左へ、または ${name(q.b)} を右へ`;
      return [
        check('機械をまたぐ線が、途中で左へ戻らない', !back.length, back.length ? `${back.length}本が左へ戻る` : `${over.length}本とも戻らない`,
          back[0] && why('店主が左から読んでも、途中で左へ引き返してしまう', `${way(back[0])} への線`, part(back[0]), back[0].a.id)),
        check('機械の中の線も、7割は左へ戻らない', !few, `${inner.length}本のうち${good}本`,
          bend[0] && why('機械の中で、仕事の順番が読み取れない', `${way(bend[0])} への線`, part(bend[0]), bend[0].a.id)),
        check('部品・設定・線は、並べ替える前と同じ', same, same ? '同じ' : '違う',
          why('並べ替えただけのはずが、仕事の中身まで変わった', '並べ替える前の机との違い', '「戻す」で、外した線や変えた設定を元に戻す', m.part('server')[0]?.id)),
      ];
    },
    breaks: [
      (s) => { const i = rootOf(s, one(s, 'git').id), c = freeCell(s, [COLS - 1, 0], () => false, 1, i.id); i.pos = [c.col, c.row]; },
      (s) => { const w = all(s, 'worker')[0]; s.links = s.links.filter((l) => l.from !== w.id || s.inst[l.to].part === 'disk'); },
    ],
  },
};
