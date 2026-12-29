// 応用編。依頼主ごとに独立した机で、前の注文は引き継がない
import { SPEC, levelOf } from './parts.js';
import { empty, add, link, list, remove, place } from './board.js';
import { check, why } from './check.js';

const all = (s, ...parts) => list(s).filter((i) => parts.includes(i.part));
const one = (s, ...parts) => all(s, ...parts)[0];
const tagged = (s, tag) => list(s).find((i) => i.tag === tag);
const set = (key, value, ...parts) => (s) => all(s, ...parts).forEach((i) => { i.cfg[key] = value; });
const wire = (s, ...pairs) => pairs.forEach(([a, b]) => link(s, 'request', a.id || a, b.id || b));
const cut = (s, a, b) => { s.links = s.links.filter((l) => !(l.from === a.id && l.to === b.id)); };
const fixed = (s, part, pos, tag, cfg) => add(s, part, { pos, tag, cfg, locked: true });
const via = (o) => (o ? [o.link.id] : []);
const to = (m, i, part, ok = () => true) => i && m.outs(i.id, 'request').find((o) => o.to.part === part && ok(o.to));

// 線を順にたどる。途切れた所で止まり、そこを手がかりにする。道は [部品, 履歴の文, 足りないときの症状, 調べる場所, 関係する部品, 条件]
function walk(m, from, steps) {
  const at = [from];
  for (const [part, text, symptom, where, need, ok] of steps) {
    const i = at.at(-1), o = to(m, i, part, ok);
    if (!o) { m.bad(symptom, { at: i.id }); return { at, fail: why(symptom, where, need, i.id) }; }
    m.say(text, { via: via(o), kind: 'request' });
    at.push(o.to);
  }
  return { at, fail: null };
}

export const EXTRA = {
  EX01: {
    cfg: {
      cloudfront: [
        { key: 'x1keep', label: '同じ写真の控え', options: [['off', '毎回取りに行く'], ['on', '60秒とっておく']] },
        { key: 'x1sign', label: '保管庫への署名（OAC）', options: [['off', '付けない'], ['on', '付ける']] }],
      s3: [{ key: 'x1open', label: '写真を渡す相手', grant: true, options: [['none', 'いない'], ['cf', 'この配信拠点だけ'], ['any', 'だれでも']] }],
    },
    shelf: ['cloudfront', 's3'],
    start: (s) => fixed(s, 'webui', [2, 3], 'ご家族'),
    solve(s) {
      const cf = add(s, 'cloudfront', { pos: [6, 3], cfg: { x1keep: 'on', x1sign: 'on' } });
      wire(s, [one(s, 'webui'), cf], [cf, add(s, 's3', { pos: [10, 3], cfg: { x1open: 'cf' } })]);
    },
    run(m) {
      const r = walk(m, m.part('webui')[0], [
        ['cloudfront', '写真を頼む', 'ご家族の端末が、写真を頼む相手がいない', '端末から出る通信の線', 'CloudFront へ、通信の線'],
        ['s3', '控えがないので、保管庫へ取りに行く', '配信拠点が、写真を取りに行けない', '配信拠点の元の置き場', 'CloudFront から Amazon S3 へ、通信の線']]);
      const [web, cf, v] = r.at, store = v || m.part('s3')[0], ok = !r.fail && (v.cfg.x1open === 'any' || (v.cfg.x1open === 'cf' && cf.cfg.x1sign === 'on'));
      let reads = 0, no = r.fail;
      if (!r.fail && !ok) { m.bad('403　保管庫が渡さない', { at: v.id }); no = why('ご家族の画面で、写真が403になる', '保管庫が写真を渡す相手と、配信拠点の署名', v.cfg.x1open === 'none' ? 'Amazon S3 の「写真を渡す相手」' : 'CloudFront の「保管庫への署名」', v.cfg.x1open === 'none' ? v.id : cf.id); }
      if (ok) {
        const keep = cf.cfg.x1keep === 'on';
        reads = keep ? 1 : 2;
        m.say('200　1回目の写真', { via: via(to(m, web, 'cloudfront')), rev: true, kind: 'response' });
        m.clock = '5秒';
        m.say('同じ写真を、もう一度頼む', { via: via(to(m, web, 'cloudfront')), kind: 'request' });
        if (!keep) m.say('控えていないので、また保管庫へ取りに行く', { via: via(to(m, cf, 's3')), kind: 'request', ok: false });
        m.say(keep ? '200　控えから返す' : '200　2回目の写真', { via: via(to(m, web, 'cloudfront')), rev: true, kind: 'response' });
      }
      const open = store?.cfg.x1open === 'any';
      if (store) m.say(open ? '端末から保管庫を直接開けてしまう' : '端末から保管庫を直接開く。403で断る', { at: store.id, ok: !open });
      return [
        check('写真が2回とも見える', ok, ok ? '2回' : '見えない', no),
        check('保管庫まで取りに行くのは1回', reads === 1, `${reads}回`, no || why('同じ写真なのに、毎回遠くまで取りに行く', '配信拠点が写真をとっておくか', 'CloudFront の「同じ写真の控え」', cf?.id)),
        check('保管庫を直接開くと断られる', store && !open, !store ? '保管庫がない' : open ? '開けてしまう' : '403', store ? why('ご家族の端末が、保管庫を直接開けてしまう', '写真を渡す相手', 'Amazon S3 の「写真を渡す相手」', store.id) : no),
      ];
    },
    breaks: [set('x1open', 'any', 's3'), set('x1keep', 'off', 'cloudfront')],
  },

  EX02: {
    cfg: {
      actions: [
        { key: 'x2when', label: '動き出すのは', options: [['any', 'どの枝に届いても'], ['main', '本番の枝に届いたときだけ']] },
        { key: 'x2key', label: '保管庫に入る方法', grant: true, options: [['long', 'ずっと使える鍵を書いておく'], ['short', 'その都度、短い許可をもらう']] }],
      cloudfront: [{ key: 'x2url', label: '記事の住所', options: [['same', '新しい版も、同じ住所に上書き'], ['ver', '版ごとに新しい住所を案内']] }],
    },
    shelf: ['actions', 's3', 'cloudfront'],
    start: (s) => fixed(s, 'github', [3, 3]),
    solve(s) {
      const hub = one(s, 'github'), ci = add(s, 'actions', { host: hub.id, cfg: { x2when: 'main', x2key: 'short' } }), v = add(s, 's3', { pos: [11, 3] });
      wire(s, [hub, ci], [ci, v], [add(s, 'cloudfront', { pos: [15, 3], cfg: { x2url: 'ver' } }), v]);
    },
    run(m) {
      const hub = m.part('github')[0];
      m.clock = '20:00';
      m.say('編集長が、下書きと本番の原稿を届けて、パソコンを閉じる', { at: hub.id });
      const r = walk(m, hub, [
        ['actions', '届いたと知らせる', '原稿は届いたのに、だれも公開を始めない', '原稿が届いたことを知らせる相手', 'GitHub に載せた Actions へ、通信の線', (i) => m.running(i)],
        ['s3', '記事を置く', '公開の仕事が、記事を置く場所を知らない', '記事を置く先', 'Actions から Amazon S3 へ、通信の線']]);
      const [, ci, v] = r.at, cf = v && m.part('cloudfront').find((c) => to(m, c, 's3', (x) => x.id === v.id));
      let no = r.fail;
      if (v && !cf) { m.bad('読者が、記事を受け取る場所がない', { at: v.id }); no = why('記事は置いたのに、読者に届かない', '読者に記事を返す配信拠点', 'CloudFront から Amazon S3 へ、通信の線', v.id); }
      const draft = ci?.cfg.x2when === 'any' && v, fresh = !no && cf.cfg.x2url === 'ver', safe = ci?.cfg.x2key === 'short';
      if (draft) m.bad('下書きまで公開した', { at: ci.id });
      if (!no) { m.clock = '翌朝'; m.say(fresh ? '読者が新しい版を開く' : '同じ住所なので、配信拠点が昨日の控えを返す', { at: cf.id, ok: fresh }); }
      return [
        check('下書きは公開しない', !no && !draft, draft ? '1件公開' : no ? '公開が先' : '0件', no || why('読者に、編集長の下書きが見える', '公開の仕事が動き出すきっかけ', 'Actions の「動き出すのは」', ci?.id)),
        check('翌朝、読者が新しい版を読める', fresh, fresh ? '新版' : no ? '公開が先' : '昨日の版', no || why('朝になっても、昨日の記事のまま', '配信拠点の控えと、記事の住所', 'CloudFront の「記事の住所」', cf?.id)),
        check('ずっと使える鍵を書いていない', safe, ci ? (safe ? 'なし' : '鍵がある') : '公開が先', ci ? why('鍵を写し取られると、いつまでも保管庫に入られる', '公開の仕事が、保管庫に入る方法', 'Actions の「保管庫に入る方法」', ci.id) : no),
      ];
    },
    breaks: [set('x2when', 'any', 'actions'), set('x2url', 'same', 'cloudfront')],
  },

  EX03: {
    cfg: {
      s3: [{ key: 'x3call', label: '届いたら知らせるのは', options: [['all', 'どの写真でも'], ['in', '原版だけ']] }],
      lambda: [{ key: 'x3name', label: '見本に付ける名前', options: [['new', '作るたびに新しい名前'], ['id', '原版と同じ番号']] }],
    },
    shelf: ['lambda', 's3'],
    start: (s) => fixed(s, 's3', [3, 3], '原版'),
    solve(s) {
      const l = add(s, 'lambda', { pos: [7, 3], cfg: { x3name: 'id' } }), src = tagged(s, '原版');
      src.cfg.x3call = 'in';
      wire(s, [src, l], [l, add(s, 's3', { pos: [11, 3] })]);
    },
    run(m) {
      const src = tagged(m.s, '原版');
      m.say('今日の原版が2点届く', { at: src.id });
      const r = walk(m, src, [
        ['lambda', '置き場所を書いた通知を送る', '写真が届いても、だれも縮小を始めない', '写真が届いたことを知らせる相手', 'Amazon S3（原版）から AWS Lambda へ、通信の線'],
        ['s3', '見本をしまう', '作った見本を、しまう場所がない', '見本をしまう先', 'AWS Lambda から Amazon S3 へ、通信の線']]);
      const [, l, out] = r.at, loop = !r.fail && (out.id === src.id ? src : out).cfg.x3call === 'all' && (out.id === src.id || to(m, out, 'lambda'));
      let n = 0;
      if (!r.fail) {
        n = l.cfg.x3name === 'id' ? 2 : 3;
        m.say('片方の通知が、もう一度届く', { via: via(to(m, src, 'lambda')), kind: 'request' });
        m.say(n === 2 ? '同じ番号に書き直す。見本は増えない' : '別の名前で、もう1枚できた', { at: out.id, ok: n === 2 });
        if (loop) m.bad('見本が届いたと知らせ、見本から見本を作り始める', { at: out.id });
      }
      return [
        check('原版2点がそのまま残る', !r.fail, r.fail ? '縮小が先' : '2点', r.fail),
        check('見本はちょうど2点', n === 2 && !loop, loop ? '増え続ける' : `${n}点`, r.fail || (loop ? why('見本から見本ができて、止まらない', '縮小を始めさせる知らせ', 'Amazon S3 の「届いたら知らせるのは」', src.id) : why('見本が1点多い', '同じ原版から作った見本の名前', 'AWS Lambda の「見本に付ける名前」', l?.id))),
        check('見本が届いても、縮小は始まらない', !r.fail && !loop, r.fail ? '縮小が先' : loop ? '始まる' : '0回', r.fail || why('機械が、見本からまた見本を作る', '縮小を始めさせる知らせ', 'Amazon S3 の「届いたら知らせるのは」、または見本を別の保管庫にしまう', src.id)),
      ];
    },
    breaks: [
      (s) => { const src = tagged(s, '原版'), l = one(s, 'lambda'); src.cfg.x3call = 'all'; all(s, 's3').forEach((v) => cut(s, l, v)); wire(s, [l, src]); },
      set('x3name', 'new', 'lambda'),
    ],
  },

  EX04: {
    cfg: { lambda: [
      { key: 'x4pass', label: '照会券', options: [['off', '確かめない'], ['on', '先に確かめる']] },
      { key: 'x4find', label: '記録の探し方', options: [['scan', '全員分を取り出してから探す'], ['key', 'その受付番号だけを引く']] }] },
    shelf: ['api', 'lambda', 'dynamodb', 'ec2'],
    start: (s) => fixed(s, 'webui', [2, 3], 'お客さん'),
    solve(s) {
      const a = add(s, 'api', { pos: [6, 3] }), l = add(s, 'lambda', { pos: [10, 3], cfg: { x4pass: 'on', x4find: 'key' } });
      wire(s, [one(s, 'webui'), a], [a, l], [l, add(s, 'dynamodb', { pos: [14, 3] })]);
    },
    run(m) {
      const r = walk(m, m.part('webui')[0], [
        ['api', '受付番号と照会券を送る', 'お客さんの問い合わせを、受ける窓口がない', '端末から出る通信の線', 'API Gateway へ、通信の線'],
        ['lambda', '番号を調べる仕事を始める', '窓口は開いたのに、調べる人がいない', '窓口の奥で動く仕事', 'API Gateway から AWS Lambda へ、通信の線'],
        ['dynamodb', '修理の記録を引く', '調べる人が、記録を持っていない', '修理の記録を置く場所', 'AWS Lambda から DynamoDB へ、通信の線']]);
      const l = r.at[2], single = !r.fail && l.cfg.x4find === 'key', pass = !r.fail && l.cfg.x4pass === 'on', extra = m.part('ec2').length, cost = 2 + extra * 100;
      if (!r.fail) {
        m.say(single ? '「引渡しできます」と1件だけ返す' : '全員分の記録を取り出した。ほかの人の分まで持ち出せる', { at: l.id, ok: single });
        m.say(pass ? '無効な券には、何も教えない' : '無効な券でも、修理の様子を教えてしまう', { at: l.id, ok: pass });
      }
      if (extra) m.bad('常に動く機械の費用が、毎月かかる', { at: m.part('ec2')[0].id });
      return [
        check('正しい状態を1件だけ返す', single, r.fail ? '返らない' : single ? '1件' : '全員分', r.fail || why('ほかのお客さんの分まで取り出している', '記録の探し方', 'AWS Lambda の「記録の探し方」', l?.id)),
        check('無効な券には、何も教えない', pass, r.fail ? '返らない' : pass ? '0件' : '1件教えた', r.fail || why('券がなくても、修理の様子が分かってしまう', '記録を引く前の確認', 'AWS Lambda の「照会券」', l?.id)),
        check('月の計算費が5点以内', !r.fail && cost <= 5, r.fail ? '返らない' : `${cost}点`, r.fail || why('月1万回なのに、計算費が高い', '使わない間も動いている機械', 'Amazon EC2 を棚に戻す', m.part('ec2')[0]?.id)),
      ];
    },
    breaks: [set('x4pass', 'off', 'lambda'), (s) => add(s, 'ec2', { pos: [10, 7] })],
  },

  EX05: {
    cfg: {
      schedule: [{ key: 'x5tz', label: '始める時刻', options: [['utc', 'UTCの6時'], ['tokyo', '日本時間の6時']] }],
      lambda: [
        { key: 'x5day', label: '前の日の区切り', options: [['utc', 'UTCの0時'], ['jst', '日本時間の0時']] },
        { key: 'x5join', label: '店の突き合わせ', options: [['name', '店名で'], ['id', '店番号で']] },
        { key: 'x5file', label: '同じ日の表がもうあるとき', options: [['add', '下に書き足す'], ['replace', '作り直して置き換える']] }],
    },
    shelf: ['schedule', 'lambda', 's3'],
    start: (s) => fixed(s, 'rds', [10, 6], '売上と店舗台帳'),
    solve(s) {
      const t = add(s, 'schedule', { pos: [2, 3], cfg: { x5tz: 'tokyo' } }), l = add(s, 'lambda', { pos: [6, 3], cfg: { x5day: 'jst', x5join: 'id', x5file: 'replace' } });
      wire(s, [t, l], [l, one(s, 'rds')], [l, add(s, 's3', { pos: [10, 3] })]);
    },
    run(m) {
      const t = m.part('schedule')[0], db = m.part('rds')[0];
      let l, no;
      if (!t) { m.clock = '06:00'; m.bad('朝6時になっても、だれも表を作り始めない', { at: db.id }); no = why('朝になっても、売上の表が届かない', '決まった時刻に仕事を始めさせる部品', 'Scheduler', db.id); }
      else {
        m.clock = t.cfg.x5tz === 'tokyo' ? '06:00' : '15:00';
        const r = walk(m, t, [
          ['lambda', '表を作る仕事を始める', '時刻になっても、始める仕事がない', '時計が起こす相手', 'Scheduler から AWS Lambda へ、通信の線'],
          ['rds', '売上と店舗台帳を読む', '表を作る人が、売上を読めない', '売上と台帳を読む先', 'AWS Lambda から Amazon RDS へ、通信の線']]);
        l = r.at[1]; no = r.fail;
        if (!no) {
          const o = to(m, l, 's3');
          if (o) m.say('その日の表を保存', { via: via(o), kind: 'request' });
          else { m.bad('できた表を、しまう場所がない', { at: l.id }); no = why('表を作ったのに、どこにもない', '表をしまう先', 'AWS Lambda から Amazon S3 へ、通信の線', l.id); }
        }
      }
      const on6 = !no && t.cfg.x5tz === 'tokyo', day = !no && l.cfg.x5day === 'jst', id = !no && l.cfg.x5join === 'id', file = !no && l.cfg.x5file === 'replace';
      if (!no) {
        m.say(day ? '日本の前の日の売上だけを選ぶ' : '日本の朝9時までの売上が、前の日に混ざる', { at: l.id, ok: day });
        m.say(id ? '店名が変わっても、同じ店番号でまとめる' : '店名を変えた店が、2つに分かれる', { at: l.id, ok: id });
        m.say('同じ日の仕事を、もう一度', { via: via(to(m, t, 'lambda')), kind: 'request' });
        m.say(file ? '同じ日の表を置き換える' : '同じ表の下に、同じ売上を書き足す', { at: l.id, ok: file });
      }
      return [
        check('日本時間の朝6時に、前の日の分だけを選ぶ', on6 && day, no ? '表がない' : !on6 ? '15:00' : day ? '前の日だけ' : '日がずれる', no || (!on6 ? why('表が、午後3時に届く', '時計が、どこの国の時刻で動いているか', 'Scheduler の「始める時刻」', t.id) : why('夜中の売上が、別の日に入る', '1日の区切りの時刻', 'AWS Lambda の「前の日の区切り」', l.id))),
        check('店名が変わっても、同じ店として数える', id, no ? '表がない' : id ? '同じ店' : '2店に分かれる', no || why('店名を変えた店が、別の店になる', '売上と台帳を突き合わせる項目', 'AWS Lambda の「店の突き合わせ」', l?.id)),
        check('やり直しても、表は1つで二重にならない', file, no ? '表がない' : file ? '1つ' : '二重', no || why('同じ売上が、2回ずつ数えられる', 'やり直した前と後の表', 'AWS Lambda の「同じ日の表がもうあるとき」', l?.id)),
      ];
    },
    breaks: [set('x5day', 'utc', 'lambda'), set('x5file', 'add', 'lambda')],
  },

  EX06: {
    cfg: {
      api: [{ key: 'x6ack', label: '参加者に「受け取りました」と言うのは', options: [['before', '届いたらすぐ'], ['after', '受付票を残してから']] }],
      worker: [
        { key: 'x6rate', label: '印刷の速さ', options: [['free', '来た分だけ一度に'], ['100', '毎分100枚まで']] },
        { key: 'x6dup', label: '同じ受付IDがまた来たら', options: [['again', 'もう一度刷る'], ['skip', '刷り終えていれば飛ばす']] }],
    },
    shelf: ['api', 'queue'],
    start(s) {
      fixed(s, 'webui', [2, 3], '参加者');
      const os = add(s, 'linux', { host: fixed(s, 'server', [13, 3], '印刷所'), locked: true });
      add(s, 'worker', { host: os, locked: true });
    },
    solve(s) {
      const a = add(s, 'api', { pos: [6, 3], cfg: { x6ack: 'after' } }), q = add(s, 'queue', { pos: [10, 3] }), w = one(s, 'worker');
      Object.assign(w.cfg, { x6rate: '100', x6dup: 'skip' });
      wire(s, [one(s, 'webui'), a], [a, q], [w, q]);
    },
    run(m) {
      const w = m.part('worker')[0];
      m.clock = '12:00';
      const r = walk(m, m.part('webui')[0], [
        ['api', '申込書が千件届く', '参加者の申込書を、受ける窓口がない', '端末から出る通信の線', 'API Gateway へ、通信の線'],
        ['queue', '受付票を1000枚残す', '受け取った申込書を、ためておく場所がない', '印刷を待つ間の置き場所', 'API Gateway から Amazon SQS へ、通信の線']]);
      const [, a, q] = r.at, pull = q && to(m, w, 'queue', (x) => x.id === q.id);
      let no = r.fail;
      if (q && !pull) { m.bad('受付票を取りに来る人がいない', { at: q.id }); no = why('受付票がたまったまま、印刷が始まらない', '印刷所が受付票を取りに行く先', 'Worker から Amazon SQS へ、通信の線', w.id); }
      const safe = !r.fail && a.cfg.x6ack === 'after', slow = !no && w.cfg.x6rate === '100';
      let n = 0;
      if (!r.fail) m.say(safe ? '受付票を残してから「受け取りました」と返す' : '返事のあとで窓口が止まり、1件が残らなかった', { at: a.id, ok: safe });
      if (!no) {
        n = 1000 - (safe ? 0 : 1) + (w.cfg.x6dup === 'again' ? 1 : 0);
        m.say(slow ? '毎分100枚ずつ刷る' : '千枚を一度に送り、印刷機が詰まる', { via: via(pull), kind: 'request', ok: slow });
        m.say(w.cfg.x6dup === 'skip' ? '同じ受付IDは、刷り終えているので飛ばす' : '同じ受付IDの申込書を、もう1枚刷る', { at: w.id, ok: w.cfg.x6dup === 'skip' });
        m.clock = '12:10';
        m.say(`刷り上がりは${n}枚`, { at: w.id, ok: n === 1000 });
      }
      return [
        check('残してから「受け取りました」と返す', safe, r.fail ? '受け取れない' : safe ? '残してから' : '残す前', r.fail || why('受け取ったと言われたのに、申込書がない', '返事をするときと、受付票を残すとき', 'API Gateway の「受け取りました」と言うとき', a?.id)),
        check('印刷は毎分100枚まで', slow, no ? '印刷が始まらない' : slow ? '100枚' : '1000枚', no || why('印刷機が詰まってしまう', '印刷所が一度に取る枚数', 'Worker の「印刷の速さ」', w.id)),
        check('10分後、ちょうど1000枚', n === 1000 && slow, `${n}枚`, no || (!slow ? why('印刷機が詰まってしまう', '印刷所が一度に取る枚数', 'Worker の「印刷の速さ」', w.id) : !safe ? why('申込書が1枚足りない', '返事をするときと、受付票を残すとき', 'API Gateway の「受け取りました」と言うとき', a.id) : why('同じ申込書を2枚刷った', '刷り終えた受付ID', 'Worker の「同じ受付IDがまた来たら」', w.id))),
      ];
    },
    breaks: [set('x6ack', 'before', 'api'), set('x6dup', 'again', 'worker')],
  },

  EX07: {
    cfg: {
      local_llm: [{ key: 'x7mask', label: '型番の扱い', options: [['raw', '原文のまま渡す'], ['once', '一度だけ消す'], ['twice', '消してから、残っていないか調べ直す']] }],
      proxy: [{ key: 'x7to', label: '送ってよい宛先', grant: true, options: [['any', 'どこでも'], ['ok', '会社が承認した宛先だけ']] }],
      bedrock: [{ key: 'x7deal', label: '「学習に使わない」という契約', options: [['no', 'まだ確かめていない'], ['yes', '確かめた']] }],
    },
    shelf: ['local_llm', 'proxy', 'bedrock'],
    start(s) { fixed(s, 'pc', [2, 3], '部長の席'); fixed(s, 'firewall', [12, 3], '社内と外の境'); },
    solve(s) {
      const l = add(s, 'local_llm', { host: one(s, 'pc').id, cfg: { x7mask: 'twice' } }), p = add(s, 'proxy', { pos: [8, 3], cfg: { x7to: 'ok' } });
      wire(s, [l, p], [p, one(s, 'firewall')], [one(s, 'firewall'), add(s, 'bedrock', { pos: [16, 3], cfg: { x7deal: 'yes' } })]);
    },
    run(m) {
      const pc = m.part('pc')[0], l = m.part('local_llm').find((i) => m.running(i));
      let r = { at: [] }, no;
      if (!l) { m.bad('社内に、型番を消す機械がない', { at: pc.id }); no = why('会議の原文を、外に出せる形にできない', '型番を消す仕事をする場所', 'PC に載せた Local LLM', pc.id); }
      else {
        r = walk(m, l, [
          ['proxy', '文を中継に渡す', '消したあとの文を、渡す相手がいない', '社内で外への通信をまとめる部品', 'Local LLM から Proxy へ、通信の線'],
          ['firewall', '境の門へ送る', '中継が、社外への門につながっていない', '中継から外へ出る道', 'Proxy から Firewall へ、通信の線'],
          ['bedrock', '門を通って、要約を頼む', '門の先に、要約する相手がいない', '会社が承認した要約サービス', 'Firewall から Bedrock へ、通信の線']]);
        no = r.fail;
      }
      const p = r.at[1], b = r.at[3], done = !no, left = !l ? 0 : { raw: 3, once: 1, twice: 0 }[l.cfg.x7mask], deal = b?.cfg.x7deal === 'yes', strict = p?.cfg.x7to === 'ok';
      if (done) {
        m.say(left ? `型番が${left}件、社外へ出てしまった` : '型番のない文だけが、社外へ出た', { at: l.id, ok: !left });
        m.say('要約が、部長の席に戻る', { via: via(to(m, l, 'proxy')), rev: true, kind: 'response' });
        if (!deal) m.bad('送った文がどう使われるか、だれも確かめていない', { at: b.id });
      }
      if (p) m.say(strict ? '承認していない宛先は、中継が断る' : '承認していない宛先にも送ってしまう', { at: p.id, ok: strict });
      return [
        check('原文も型番も、社外へ出ない', done && !left, done ? `${left}件` : '送れない', no || why('開発中の型番が、社外へ出ている', '社外へ送る直前の文', 'Local LLM の「型番の扱い」', l?.id)),
        check('承認した相手から、要約が戻る', done, done ? '戻る' : '戻らない', no),
        check('承認していない宛先には送らない', strict, p ? (strict ? '断る' : '送ってしまう') : '中継がない', p ? why('知らない宛先にも、文を送れてしまう', '社外へ送ってよい宛先', 'Proxy の「送ってよい宛先」', p.id) : no),
        check('「学習に使わない」契約を確かめてある', deal, b ? (deal ? '確認済み' : '未確認') : '相手がいない', b ? why('通信はできるが、文がどう使われるか分からない', '要約サービスとの契約', 'Bedrock の「学習に使わない」という契約', b.id) : no),
      ];
    },
    breaks: [set('x7mask', 'raw', 'local_llm'), set('x7deal', 'no', 'bedrock')],
  },

  EX08: {
    cfg: {
      webui: [{ key: 'x8key', label: '二社の鍵', grant: true, options: [['web', 'ブラウザに置く'], ['back', 'ブラウザに置かない']] }],
      lambda: [{ key: 'x8wait', label: '二社への頼み方', options: [['all', '両方そろうまで待ち、片方が失敗したらやめる'], ['each', '別々に待ち、届いた訳から返す']] }],
    },
    shelf: ['api', 'lambda', 'bedrock', 'external_api'],
    start: (s) => fixed(s, 'webui', [2, 3], '営業部'),
    solve(s) {
      const a = add(s, 'api', { pos: [6, 3] }), l = add(s, 'lambda', { pos: [10, 3], cfg: { x8wait: 'each' } });
      one(s, 'webui').cfg.x8key = 'back';
      wire(s, [one(s, 'webui'), a], [a, l], [l, add(s, 'bedrock', { pos: [14, 2] })], [l, add(s, 'external_api', { pos: [14, 5] })]);
    },
    run(m) {
      const web = m.part('webui')[0];
      const r = walk(m, web, [
        ['api', '原稿を送る', '原稿を受け取る窓口がない', '端末から出る通信の線', 'API Gateway へ、通信の線'],
        ['lambda', '二社に頼む仕事を始める', '窓口は開いたのに、二社に頼む人がいない', '窓口の奥で動く仕事', 'API Gateway から AWS Lambda へ、通信の線'],
        ['bedrock', '一社目に頼む', '一社目の翻訳サービスにつながっていない', '一社目への線', 'AWS Lambda から Bedrock へ、通信の線']]);
      const l = r.at[2], ext = to(m, l, 'external_api');
      let no = r.fail;
      if (!no && ext) m.say('二社目にも、同時に頼む', { via: via(ext), kind: 'request' });
      else if (!no) { m.bad('二社目の翻訳サービスにつながっていない', { at: l.id }); no = why('訳が一つしか届かない', '二社目への線', 'AWS Lambda から External API へ、通信の線', l.id); }
      const each = !no && l.cfg.x8wait === 'each', safe = web.cfg.x8key === 'back';
      if (!no) {
        m.say('訳が2つ並ぶ', { via: via(to(m, web, 'api')), rev: true, kind: 'response' });
        m.clock = '休止中';
        m.bad('二社目が休止している', { via: via(ext), at: ext.to.id, soft: true });
        m.say(each ? '一社目の訳と「二社目は休止中」の知らせを返す' : '片方が失敗したので、一社目の訳まで捨てた', { at: l.id, ok: each });
      }
      m.say(safe ? 'ブラウザに、二社の鍵はない' : 'ブラウザの中に、二社の鍵が見えている', { at: web.id, ok: safe });
      return [
        check('ふだんは、訳が2つ並ぶ', !no, no ? 'そろわない' : '2つ', no),
        check('片方が休止中でも、もう片方の訳と知らせが出る', each, no ? 'そろわない' : each ? '1つと知らせ' : '0', no || why('片方が止まると、両方の訳が消える', '二社の返事の待ち方', 'AWS Lambda の「二社への頼み方」', l?.id)),
        check('ブラウザに鍵を置いていない', safe, safe ? '0件' : '2件', why('ブラウザを開いた人が、二社の鍵を取り出せる', '鍵を置いている場所', 'WebUI の「二社の鍵」', web.id)),
      ];
    },
    breaks: [set('x8wait', 'all', 'lambda'), set('x8key', 'web', 'webui')],
  },

  EX09: {
    cfg: {
      ecs: [{ key: 'x9kind', label: '動かし方', options: [['keep', '終わっても、また起動し直す'], ['once', '一回だけ動かして終わる']] }],
      fargate: [{ key: 'x9time', label: '借りる時間の上限', options: [['15', '15分'], ['60', '60分']] }],
    },
    shelf: ['schedule', 'ecs', 'fargate', 'container'],
    start: (s) => fixed(s, 's3', [15, 6], '映像'),
    solve(s) {
      const t = add(s, 'schedule', { pos: [2, 3] }), e = add(s, 'ecs', { pos: [6, 3], cfg: { x9kind: 'once' } }), f = add(s, 'fargate', { pos: [10, 3], cfg: { x9time: '60' } });
      wire(s, [t, e], [e, f], [add(s, 'container', { host: f }), one(s, 's3')]);
    },
    run(m) {
      const t = m.part('schedule')[0], v = m.part('s3')[0];
      let no, e, f, c, out;
      m.clock = '02:00';
      if (!t) { m.bad('夜になっても、だれも変換を始めない', { at: v.id }); no = why('朝になっても、変換した映像がない', '夜に仕事を始めさせる部品', 'Scheduler', v.id); }
      else {
        const r = walk(m, t, [
          ['ecs', '今夜の1本を頼む', '時刻になっても、頼む相手がいない', '時計が起こす相手', 'Scheduler から Amazon ECS へ、通信の線'],
          ['fargate', '動かす場所を借りる', 'コンテナを動かす場所がない', '計算資源を出す部品', 'Amazon ECS から Fargate へ、通信の線']]);
        [, e, f] = r.at; no = r.fail;
        c = f && m.part('container').find((i) => i.host === f.id); out = to(m, c, 's3');
        if (!no && !c) { m.bad('借りた場所に、変換するコンテナがない', { at: f.id }); no = why('場所は借りたのに、変換が始まらない', '借りた場所に載っているもの', 'Fargate に載せた Docker', f.id); }
        if (!no && !out) { m.bad('映像を読み書きする保管庫につながらない', { at: c.id }); no = why('変換するコンテナが、映像を読めない', '映像を置いた保管庫への線', 'Docker から Amazon S3 へ、通信の線', c.id); }
      }
      const full = !no && f.cfg.x9time === '60', once = !no && e.cfg.x9kind === 'once';
      if (!no) {
        m.say('映像を1本読んで、変換を始める', { via: via(out), kind: 'request' });
        m.clock = full ? '02:40' : '02:15';
        m.say(full ? '40分で変換が終わり、保管庫にしまう' : '15分で時間切れ。変換の途中で止まった', { via: full ? via(out) : [], at: c.id, ok: full, kind: 'request' });
        m.clock = '08:00';
        m.say(once ? '館長が出勤。動いている物は0' : 'コンテナが、朝まで何度も起動し直している', { at: e.id, ok: once });
      }
      const short = why('変換が途中で止まり、映像ができない', '1本にかかる時間と、借りる時間', 'Fargate の「借りる時間の上限」', f?.id);
      return [
        check('変換した映像が1点できる', full, no ? '始まらない' : full ? '1点' : '0点', no || short),
        check('途中で止まらない', full, no ? '始まらない' : full ? '40分' : '15分で停止', no || short),
        check('朝には、動いている物が0', once, no ? '始まらない' : once ? '0' : '1つ残る', no || why('仕事が終わったのに、朝も動いている', '終わったあとの動かし方', 'Amazon ECS の「動かし方」', e?.id)),
      ];
    },
    breaks: [set('x9time', '15', 'fargate'), set('x9kind', 'keep', 'ecs')],
  },

  EX10: {
    cfg: {
      s3: [{ key: 'x10pub', label: 'だれでも開ける状態', grant: true, options: [['off', 'しない'], ['on', 'する']] }],
      iam: [
        { key: 'x10path', label: '読んでよい場所', grant: true, options: [['old', '昨日までの展示の場所だけ'], ['both', '昨日までの場所と、新作の場所']] },
        { key: 'x10who', label: '読んでよい相手', grant: true, options: [['this', 'この展示の配信拠点だけ'], ['any', 'どの配信拠点でも']] }],
    },
    shelf: ['iam'],
    start(s) {
      const w = fixed(s, 'webui', [2, 3], 'お客さん'), c = fixed(s, 'cloudfront', [6, 3]), v = fixed(s, 's3', [10, 3]);
      wire(s, [w, c], [c, v], [add(s, 'iam', { pos: [10, 6] }), v]);
    },
    solve: set('x10path', 'both', 'iam'),
    run(m) {
      const v = m.part('s3')[0], i = m.part('iam').find((x) => to(m, x, 's3')), pub = v.cfg.x10pub === 'on';
      const r = walk(m, m.part('webui')[0], [
        ['cloudfront', '昨日までの展示と、今朝の新作を開く', 'お客さんが、配信拠点につながっていない', '端末から出る通信の線', 'WebUI から CloudFront へ、通信の線'],
        ['s3', '控えがないので、保管庫へ取りに行く', '配信拠点が、保管庫につながっていない', '配信拠点の元の置き場', 'CloudFront から Amazon S3 へ、通信の線']]);
      const back = via(to(m, r.at[1], 's3')), old = !r.fail && (pub || !!i), neo = !r.fail && (pub || i?.cfg.x10path === 'both');
      if (!r.fail) {
        m.say(old ? '200　昨日までの展示' : '403　昨日までの展示', { via: back, rev: true, kind: old ? 'response' : 'deny', ok: old });
        m.say(neo ? '200　今朝の新作' : '403　今朝の新作', { via: back, rev: true, kind: neo ? 'response' : 'deny', ok: neo });
      }
      const other = pub || i?.cfg.x10who === 'any';
      m.say(pub ? '通りがかりの人が、保管庫を直接開けてしまう' : '保管庫を直接開く。403で断る', { at: v.id, ok: !pub });
      m.say(other ? '別の店の配信拠点からも読めてしまう' : '別の店の配信拠点から頼む。403で断る', { at: v.id, ok: !other });
      return [
        check('昨日までの展示も、新作も見える', old && neo, old && neo ? '両方200' : old ? '新作だけ403' : '403', r.fail || (old ? why('新作だけが、お客さんに見えない', '読むことを許している場所と、新作の置き場所', 'AWS IAM の「読んでよい場所」', i?.id) : why('展示の写真が、一枚も見えない', '保管庫を読む許可', 'AWS IAM から Amazon S3 へ、通信の線', i?.id || v.id))),
        check('保管庫を直接開くと断られる', !pub, pub ? '開けてしまう' : '403', why('保管庫が、だれでも開ける状態になっている', '保管庫の公開', 'Amazon S3 の「だれでも開ける状態」', v.id)),
        check('別の配信拠点からは読めない', !other, other ? '読めてしまう' : '403', why('よその配信拠点が、写真を読める', '読むことを許している相手', pub ? 'Amazon S3 の「だれでも開ける状態」' : 'AWS IAM の「読んでよい相手」', pub ? v.id : i?.id)),
      ];
    },
    breaks: [set('x10path', 'old', 'iam'), set('x10who', 'any', 'iam')],
  },

  EX11: {
    cfg: {},
    shelf: ['lambda'],
    start(s) {
      const w = fixed(s, 'webui', [2, 3], 'お客さん'), a = fixed(s, 'api', [6, 3]), d = fixed(s, 'dynamodb', [14, 3]), e = add(s, 'ec2', { pos: [10, 6], tag: '展示会用' });
      wire(s, [w, a], [a, e], [e, d]);
    },
    solve(s) {
      const l = add(s, 'lambda', { pos: [10, 3] });
      remove(s, one(s, 'ec2').id);
      wire(s, [one(s, 'api'), l], [l, one(s, 'dynamodb')]);
    },
    run(m) {
      const a = m.part('api')[0], go = to(m, a, 'lambda') || to(m, a, 'ec2'), db = to(m, go?.to, 'dynamodb'), old = m.part('ec2'), l = go?.to.part === 'lambda';
      m.say('受付番号を送る', { via: via(to(m, m.part('webui')[0], 'api')), kind: 'request' });
      let no = null;
      if (!go) { m.bad('窓口の先に、調べる人がいない', { at: a.id }); no = why('お客さんの照会が、失敗する', '窓口が仕事を渡す相手', 'API Gateway から AWS Lambda へ、通信の線', a.id); }
      else {
        m.say('番号を調べる', { via: via(go), kind: 'request' });
        if (!db) { m.bad('修理の記録につながっていない', { at: go.to.id }); no = why('お客さんの照会が、失敗する', '修理の記録への線', 'AWS Lambda から DynamoDB へ、通信の線', go.to.id); }
        else { m.say('修理の記録を引く', { via: via(db), kind: 'request' }); m.say('「引渡しできます」', { via: via(to(m, m.part('webui')[0], 'api')), rev: true, kind: 'response' }); }
      }
      const cost = old.length * 100 + (l ? 2 : 0), busy = old.length * 100 + (l ? 160 : 0);
      m.clock = '月末';
      m.say(old.length ? `使っても使わなくても、機械の費用がかかる。計算費${cost}点` : `照会1万回分だけ払う。計算費${cost}点`, { at: old[0]?.id || go?.to.id || a.id, ok: cost <= 50 });
      if (!no) m.say(`もし月80万回なら${busy}点。常に動く機械1台は100点`, { at: go.to.id });
      return [
        check('照会の答えが、前と同じ', !no, no ? '失敗' : '同じ', no),
        check('ふだんの月の計算費が50点以下', !no && cost <= 50, no ? '照会が先' : `${cost}点`, no || why('照会は少ないのに、計算費が減らない', '照会がない間も動いている機械', 'AWS Lambda に仕事を移し、Amazon EC2 を棚に戻す', old[0]?.id)),
        check('照会が増える月とも比べる', !no, no ? '照会が先' : `月80万回なら${busy}点`, no),
      ];
    },
    breaks: [
      (s) => add(s, 'ec2', { pos: [10, 6], tag: '展示会用' }),
      (s) => all(s, 'lambda').forEach((l) => cut(s, one(s, 'api'), l)),
    ],
  },

  EX12: {
    cfg: {
      s3: [{ key: 'x12who', label: '中を読める人', grant: true, options: [['any', 'だれでも'], ['staff', '編集室だけ']] }],
      lambda: [{ key: 'x12odd', label: '判別できないもの', options: [['human', '人として数える'], ['split', '「不明」の欄に分ける']] }],
    },
    shelf: ['s3', 'schedule', 'lambda', 'athena', 'ec2'],
    start(s) {
      const hub = fixed(s, 'github', [2, 3]), ci = add(s, 'actions', { host: hub, locked: true }), v = fixed(s, 's3', [9, 3], '記事', { x12who: 'staff' }), c = fixed(s, 'cloudfront', [13, 3]);
      wire(s, [hub, ci], [ci, v], [c, v]);
    },
    solve(s) {
      const log = add(s, 's3', { pos: [13, 7], cfg: { x12who: 'staff' } }), t = add(s, 'schedule', { pos: [2, 8] }), l = add(s, 'lambda', { pos: [6, 8], cfg: { x12odd: 'split' } }), q = add(s, 'athena', { pos: [10, 8] });
      wire(s, [one(s, 'cloudfront'), log], [t, l], [l, q], [q, log]);
    },
    run(m) {
      const cf = m.part('cloudfront')[0], site = tagged(m.s, '記事'), t = m.part('schedule')[0], sink = to(m, cf, 's3', (x) => x.id !== site.id);
      m.clock = '前の日';
      m.say('10回読まれ、8回は配信拠点が控えから返した', { at: cf.id });
      if (sink) m.say('10回分を、記録用の保管庫に残す', { via: via(sink), kind: 'request' });
      let no, l, q, src;
      m.clock = '06:00';
      if (!t) { m.bad('朝になっても、だれも数え始めない', { at: cf.id }); no = why('朝になっても、編集長に知らせが来ない', '毎朝の仕事を始めさせる部品', 'Scheduler', cf.id); }
      else {
        const r = walk(m, t, [
          ['lambda', '数える仕事を始める', '時刻になっても、始める仕事がない', '時計が起こす相手', 'Scheduler から AWS Lambda へ、通信の線'],
          ['athena', '記録の集計を頼む', '記録を調べる相手がいない', '記録を集計する部品', 'AWS Lambda から Athena へ、通信の線'],
          ['s3', '記録を読む', '集計する人が、記録を読めない', '記録を置いた保管庫', 'Athena から、記録用の Amazon S3 へ、通信の線']]);
        [, l, q, src] = r.at; no = r.fail;
      }
      const whole = !no && !!sink && !!to(m, q, 's3', (x) => x.id === sink.to.id), rows = no ? 0 : whole ? 10 : 2, split = !no && l.cfg.x12odd === 'split';
      if (!no) {
        m.say(whole ? '10行すべてを数える' : '保管庫まで届いた2行しかない', { via: via(to(m, q, 's3')), rev: true, kind: 'response', ok: whole });
        if (whole) m.say(split ? '人らしい6、ロボット候補3、不明1' : '人らしい7、ロボット候補3。不明を人に入れた', { at: l.id, ok: split });
      }
      const open = sink?.to.cfg.x12who === 'any', extra = m.part('ec2').length, cost = 130 + extra * 100;
      if (sink) m.say(open ? '読者の記録を、だれでも読めてしまう' : '読者の記録は、編集室だけが読める', { at: sink.to.id, ok: !open });
      const lack = why('10回読まれたのに、2件しか数えていない', '配信拠点が控えから返した8回の記録', sink ? 'Athena から、記録用の Amazon S3 へ、通信の線' : 'CloudFront から、もう一つの Amazon S3 へ、通信の線', sink ? q?.id : cf.id);
      return [
        check('10回分すべてを数える', whole, no ? '数えられない' : `${rows}行`, no || lack),
        check('人らしい6、ロボット候補3、不明1に分ける', whole && split, no ? '数えられない' : !whole ? '記録が足りない' : split ? '6・3・1' : '7・3・0', no || (whole ? why('判別できない1件まで、人に数えている', '判別できないものの扱い', 'AWS Lambda の「判別できないもの」', l.id) : lack)),
        check('読者の記録は、知らない人に見せない', sink && !open, !sink ? '記録がない' : open ? '読めてしまう' : '見せない', sink ? why('読者の足跡を、だれでも読めてしまう', '記録用の保管庫を読める人', '記録用の Amazon S3 の「中を読める人」', sink.to.id) : lack),
        check('月の費用が150点以内', !no && cost <= 150, no ? '仕組みが先' : `${cost}点`, no || why('月の費用が、予算を超える', '数える間以外も動いている機械', 'Amazon EC2 を棚に戻す', m.part('ec2')[0]?.id)),
      ];
    },
    breaks: [
      (s) => { const q = one(s, 'athena'); all(s, 's3').forEach((v) => cut(s, q, v)); wire(s, [q, tagged(s, '記事')]); },
      set('x12odd', 'human', 'lambda'),
    ],
  },
};

// 応用編だけの設定を、部品の定義に足す。その注文でだけ見える
for (const [o, x] of Object.entries(EXTRA)) {
  for (const [part, cfg] of Object.entries(x.cfg)) (SPEC[part].cfg ||= []).push(...cfg.map((c) => ({ ...c, since: levelOf(o), until: levelOf(o) })));
}
