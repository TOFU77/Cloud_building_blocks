// 応用編。依頼主ごとに独立した机で、前の注文は引き継がない。下に基本システム（base.js）、上に主題の部品を置き、
// 一応は動くが条件を満たさない、素の組み方から始める
import { SPEC, levelOf, sizeOf } from './parts.js';
import { arrange } from '../layout.js';
import { empty, add, link, list, remove, place } from './board.js';
import { check, why } from './check.js';
import { lay, second, tie, hasBase, routine } from './base.js';
import { send, settle } from './zones.js';

const all = (s, ...parts) => list(s).filter((i) => !i.base && parts.includes(i.part));   // 基本システムの部品は数えない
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

// 設定の名前（x13az など）の数字は、並べ替える前の番号。遊んだ人の机に残っているので、変えない
export const EXTRA = {
  EX01: {
    cfg: {
      cloudfront: [
        { key: 'x1keep', label: '同じ写真の控え', options: [['off', '毎回取りに行く'], ['on', '60秒とっておく']] },
        { key: 'x1sign', label: '保管庫への署名（OAC）', options: [['off', '付けない'], ['on', '付ける']] }],
      s3: [{ key: 'x1open', label: '写真を渡す相手', grant: true, options: [['none', 'いない'], ['cf', 'この配信拠点だけ'], ['any', 'だれでも']] }],
    },
    shelf: ['cloudfront', 's3'],
    start(s) {
      lay(s, 'お客さん', { s3: { pos: [12, 3], tag: '写真', cfg: { x1open: 'any' } } });
      const w = fixed(s, 'webui', [1, 4], 'ご家族');
      add(s, 'cloudfront', { pos: [6, 2] });
      wire(s, [w, one(s, 's3')]);
    },
    solve(s) {
      const w = one(s, 'webui'), cf = one(s, 'cloudfront'), v = one(s, 's3');
      cut(s, w, v); Object.assign(cf.cfg, { x1keep: 'on', x1sign: 'on' }); v.cfg.x1open = 'cf';
      wire(s, [w, cf], [cf, v]);
    },
    run(m) {
      const fam = m.part('webui')[0], raw = !to(m, fam, 'cloudfront') && to(m, fam, 's3');
      if (raw) {   // 配信拠点を通さず、保管庫を直接開いている
        const open = raw.to.cfg.x1open === 'any', no = why('ご家族の端末が、遠くの保管庫を毎回直接開いている', 'ご家族の端末が、写真を頼む相手', 'WebUI（ご家族）から CloudFront へ、通信の線', fam.id);
        for (const n of [1, 2]) {
          if (n === 2) m.clock = '5秒';
          m.say(n === 1 ? '保管庫に、写真を直接頼む' : '同じ写真を、もう一度頼む', { via: via(raw), kind: 'request' });
          m.say(open ? `200　${n}回目の写真。遠くから届く` : '403　保管庫が渡さない', { via: via(raw), rev: true, kind: open ? 'response' : 'deny', ok: open });
        }
        if (open) m.say('住所を知っていれば、だれでも保管庫を直接開ける', { at: raw.to.id, ok: false });
        return [check('写真が2回とも見える', open, open ? '2回' : '見えない', no), check('保管庫まで取りに行くのは1回', false, open ? '2回' : '0回', no),
          check('保管庫を直接開くと断られる', !open, open ? '開けてしまう' : '403', why('ご家族の端末が、保管庫を直接開けてしまう', '写真を渡す相手', 'Amazon S3 の「写真を渡す相手」', raw.to.id))];
      }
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
      s3: [{ key: 'x10pub', label: 'だれでも開ける状態', grant: true, options: [['off', 'しない'], ['on', 'する']] }],
      iam: [
        { key: 'x10path', label: '読んでよい場所', grant: true, options: [['old', '昨日までの展示の場所だけ'], ['both', '昨日までの場所と、新作の場所']] },
        { key: 'x10who', label: '読んでよい相手', grant: true, options: [['this', 'この展示の配信拠点だけ'], ['any', 'どの配信拠点でも']] }],
    },
    shelf: ['iam'],
    start(s) {
      const b = lay(s, 'お客さん', { webui: { pos: [1, 4], tag: 'お客さん', locked: true }, s3: { pos: [12, 4], tag: '展示の写真', locked: true } }), c = fixed(s, 'cloudfront', [6, 4]);
      wire(s, [b.webui, c], [c, b.s3], [add(s, 'iam', { pos: [9, 2] }), b.s3]);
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

  EX03: {
    cfg: {
      actions: [
        { key: 'x2when', label: '動き出すのは', options: [['any', 'どの枝に届いても'], ['main', '本番の枝に届いたときだけ']] },
        { key: 'x2key', label: '保管庫に入る方法', grant: true, options: [['long', 'ずっと使える鍵を書いておく'], ['short', 'その都度、短い許可をもらう']] }],
      cloudfront: [{ key: 'x2url', label: '記事の住所', options: [['same', '新しい版も、同じ住所に上書き'], ['ver', '版ごとに新しい住所を案内']] }],
    },
    shelf: ['actions', 's3', 'cloudfront'],
    start(s) {
      const b = lay(s, '読者', { s3: { pos: [12, 2], tag: '記事' } }), hub = fixed(s, 'github', [5, 1]), ci = add(s, 'actions', { host: hub }), cf = add(s, 'cloudfront', { pos: [4, 6] });
      tie(s, b.webui, cf);
      wire(s, [hub, ci], [ci, b.s3], [cf, b.alb]);
    },
    solve(s) {
      const cf = one(s, 'cloudfront');
      Object.assign(one(s, 'actions').cfg, { x2when: 'main', x2key: 'short' }); cf.cfg.x2url = 'ver';
      s.links = s.links.filter((l) => l.from !== cf.id);
      wire(s, [cf, one(s, 's3')]);
    },
    run(m) {
      const hub = m.part('github')[0];
      m.clock = '20:00';
      m.say('編集長が、下書きと本番の原稿を届けて、パソコンを閉じる', { at: hub.id });
      const r = walk(m, hub, [
        ['actions', '届いたと知らせる', '原稿は届いたのに、だれも公開を始めない', '原稿が届いたことを知らせる相手', 'GitHub に載せた Actions へ、通信の線', (i) => m.running(i)],
        ['s3', '記事を置く', '公開の仕事が、記事を置く場所を知らない', '記事を置く先', 'Actions から Amazon S3 へ、通信の線']]);
      const [, ci, v] = r.at, cf = v && m.part('cloudfront').find((c) => to(m, c, 's3', (x) => x.id === v.id));
      const old = v && !cf && m.part('cloudfront').find((c) => m.outs(c.id, 'request').length);
      let no = r.fail;
      if (old) { m.clock = '翌朝'; m.say('配信拠点が、受付に記事をもらいに行く。受付にあるのは昨日の記事', { via: m.outs(old.id, 'request').map((o) => o.link.id), at: old.id, ok: false }); no = why('新しい記事は保管庫にあるのに、読者には昨日の記事が届く', '配信拠点が、記事を取りに行く先', 'CloudFront から Amazon S3 へ、通信の線', old.id); }
      else if (v && !cf) { m.bad('読者が、記事を受け取る場所がない', { at: v.id }); no = why('記事は置いたのに、読者に届かない', '読者に記事を返す配信拠点', 'CloudFront から Amazon S3 へ、通信の線', v.id); }
      const draft = ci?.cfg.x2when === 'any' && v, fresh = !no && cf.cfg.x2url === 'ver', safe = ci?.cfg.x2key === 'short';
      if (draft) m.bad('下書きまで公開した', { at: ci.id });
      if (!no) { m.clock = '翌朝'; m.say(fresh ? '読者が新しい版を開く' : '同じ住所なので、配信拠点が昨日の控えを返す', { at: cf.id, ok: fresh }); }
      return [
        check('下書きは公開しない', !no && !draft, draft ? '1件公開' : no ? '公開が先' : '0件', no || why('読者に、編集長の下書きが見える', '公開の仕事が動き出すきっかけ', 'Actions の「動き出すのは」', ci?.id)),
        check('翌朝、読者が新しい版を読める', fresh, fresh ? '新版' : no && !old ? '公開が先' : '昨日の版', no || why('朝になっても、昨日の記事のまま', '配信拠点の控えと、記事の住所', 'CloudFront の「記事の住所」', cf?.id)),
        check('ずっと使える鍵を書いていない', safe, ci ? (safe ? 'なし' : '鍵がある') : '公開が先', ci ? why('鍵を写し取られると、いつまでも保管庫に入られる', '公開の仕事が、保管庫に入る方法', 'Actions の「保管庫に入る方法」', ci.id) : no),
      ];
    },
    breaks: [set('x2when', 'any', 'actions'), set('x2url', 'same', 'cloudfront')],
  },

  EX04: {
    cfg: {
      s3: [{ key: 'x12who', label: '中を読める人', grant: true, options: [['any', 'だれでも'], ['staff', '編集室だけ']] }],
      lambda: [{ key: 'x12odd', label: '判別できないもの', options: [['human', '人として数える'], ['split', '「不明」の欄に分ける']] }],
    },
    shelf: ['s3', 'schedule', 'lambda', 'athena', 'ec2'],
    start(s) {
      const b = lay(s, '読者', { s3: { pos: [15, 1], tag: '記事', locked: true, cfg: { x12who: 'staff' } } }), hub = fixed(s, 'github', [2, 1]), ci = add(s, 'actions', { host: hub, locked: true }), c = fixed(s, 'cloudfront', [3, 6]);
      const t = add(s, 'schedule', { pos: [6, 4] }), l = add(s, 'lambda', { pos: [9, 4] }), q = add(s, 'athena', { pos: [12, 4] });
      add(s, 's3', { pos: [15, 5], tag: '閲覧の記録' });
      tie(s, b.webui, c);
      wire(s, [hub, ci], [ci, b.s3], [c, b.s3], [t, l], [l, q], [q, b.s3]);
    },
    solve(s) {
      const log = tagged(s, '閲覧の記録'), q = one(s, 'athena');
      cut(s, q, tagged(s, '記事')); log.cfg.x12who = 'staff'; one(s, 'lambda').cfg.x12odd = 'split';
      wire(s, [one(s, 'cloudfront'), log], [q, log]);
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

  EX05: {
    cfg: { lambda: [
      { key: 'x4pass', label: '照会券', options: [['off', '確かめない'], ['on', '先に確かめる']] },
      { key: 'x4find', label: '記録の探し方', options: [['scan', '全員分を取り出してから探す'], ['key', 'その受付番号だけを引く']] }] },
    shelf: ['api', 'lambda', 'dynamodb', 'ec2'],
    start(s) {
      const w = lay(s, 'お客さん', { webui: { pos: [1, 4], tag: 'お客さん', locked: true } }).webui, a = add(s, 'api', { pos: [5, 4] }), d = add(s, 'dynamodb', { pos: [13, 4] });
      add(s, 'lambda', { pos: [9, 2] });
      wire(s, [w, a], [a, d]);
    },
    solve(s) {
      const a = one(s, 'api'), l = one(s, 'lambda'), d = one(s, 'dynamodb');
      cut(s, a, d); Object.assign(l.cfg, { x4pass: 'on', x4find: 'key' });
      wire(s, [a, l], [l, d]);
    },
    run(m) {
      const gate = to(m, m.part('webui')[0], 'api'), raw = gate && !to(m, gate.to, 'lambda') && to(m, gate.to, 'dynamodb');
      if (raw) {   // 窓口が、記録棚の中身をそのまま返している
        const cost = m.part('ec2').length * 100, no = (symptom) => why(symptom, '窓口と記録の間で、番号と券を確かめる部品', 'API Gateway から AWS Lambda へ、AWS Lambda から DynamoDB へ、通信の線', gate.to.id);
        m.say('受付番号と照会券を送る', { via: via(gate), kind: 'request' });
        m.say('窓口が、記録棚に直接頼む', { via: via(raw), kind: 'request' });
        m.say('確かめる人がいないので、全員分の記録をそのまま返す', { via: via(raw), rev: true, kind: 'response', ok: false });
        return [check('正しい状態を1件だけ返す', false, '全員分', no('ほかのお客さんの分まで、一覧で返している')), check('無効な券には、何も教えない', false, '1件教えた', no('券がなくても、修理の様子が分かってしまう')),
          check('月の計算費が5点以内', cost <= 5, `${cost}点`, why('月1万回なのに、計算費が高い', '使わない間も動いている機械', 'Amazon EC2 を棚に戻す', m.part('ec2')[0]?.id))];
      }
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
    breaks: [set('x4pass', 'off', 'lambda'), (s) => add(s, 'ec2', { pos: [13, 8] })],
  },

  EX06: {
    cfg: {
      s3: [{ key: 'x3call', label: '届いたら知らせるのは', options: [['all', 'どの写真でも'], ['in', '原版だけ']] }],
      lambda: [{ key: 'x3name', label: '見本に付ける名前', options: [['new', '作るたびに新しい名前'], ['id', '原版と同じ番号']] }],
    },
    shelf: ['lambda', 's3'],
    start(s) {
      const src = lay(s, 'お客さん', { s3: { pos: [5, 3], tag: '原版', locked: true } }).s3, l = add(s, 'lambda', { pos: [10, 3] });
      add(s, 's3', { pos: [14, 3], tag: '見本' });
      wire(s, [src, l], [l, src]);
    },
    solve(s) {
      const src = tagged(s, '原版'), l = one(s, 'lambda');
      cut(s, l, src); src.cfg.x3call = 'in'; l.cfg.x3name = 'id';
      wire(s, [l, tagged(s, '見本')]);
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

  EX07: {
    cfg: {
      api: [{ key: 'x6ack', label: '参加者に「受け取りました」と言うのは', options: [['before', '届いたらすぐ'], ['after', '受付票を残してから']] }],
      worker: [
        { key: 'x6rate', label: '印刷の速さ', options: [['free', '来た分だけ一度に'], ['100', '毎分100枚まで']] },
        { key: 'x6dup', label: '同じ受付IDがまた来たら', options: [['again', 'もう一度刷る'], ['skip', '刷り終えていれば飛ばす']] }],
    },
    shelf: ['api', 'queue'],
    start(s) {
      const w = lay(s, '参加者', { webui: { pos: [1, 4], tag: '参加者', locked: true } }).webui, a = add(s, 'api', { pos: [5, 4] }), shop = fixed(s, 'server', [14, 3], '印刷所'), os = add(s, 'linux', { host: shop, locked: true });
      add(s, 'queue', { pos: [9, 2] });
      add(s, 'worker', { host: os, locked: true });
      wire(s, [w, a], [a, shop]);
    },
    solve(s) {
      const a = one(s, 'api'), q = one(s, 'queue'), w = one(s, 'worker');
      cut(s, a, one(s, 'server')); a.cfg.x6ack = 'after'; Object.assign(w.cfg, { x6rate: '100', x6dup: 'skip' });
      wire(s, [a, q], [w, q]);
    },
    run(m) {
      const w = m.part('worker')[0];
      m.clock = '12:00';
      const gate = to(m, m.part('webui')[0], 'api'), raw = gate && !to(m, gate.to, 'queue') && to(m, gate.to, 'server');
      if (raw) {   // 申込書を、印刷所へ直接流している
        const no = (symptom) => why(symptom, '窓口と印刷所の間で、申込書をためておく場所', 'API Gateway から Amazon SQS へ、Worker から Amazon SQS へ、通信の線', gate.to.id);
        m.say('申込書が千件届く', { via: via(gate), kind: 'request' });
        m.say('千件を、そのまま印刷所へ流す', { via: via(raw), kind: 'request', ok: false });
        m.say('印刷機は100枚で詰まり、残りの900件は消えた', { at: w.id, ok: false });
        return [check('残してから「受け取りました」と返す', false, '残す前', no('受け取ったと言われたのに、申込書がない')), check('印刷は毎分100枚まで', false, '1000枚', no('印刷機が詰まってしまう')), check('10分後、ちょうど1000枚', false, '100枚', no('詰まっている間に届いた申込書が、どこにも残らない'))];
      }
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

  EX08: {
    cfg: {
      schedule: [{ key: 'x5tz', label: '始める時刻', options: [['utc', 'UTCの6時'], ['tokyo', '日本時間の6時']] }],
      lambda: [
        { key: 'x5day', label: '前の日の区切り', options: [['utc', 'UTCの0時'], ['jst', '日本時間の0時']] },
        { key: 'x5join', label: '店の突き合わせ', options: [['name', '店名で'], ['id', '店番号で']] },
        { key: 'x5file', label: '同じ日の表がもうあるとき', options: [['add', '下に書き足す'], ['replace', '作り直して置き換える']] }],
    },
    shelf: ['schedule', 'lambda', 's3'],
    start(s) {
      const b = lay(s, '加盟店', { rds: { pos: [14, 5], tag: '売上と店舗台帳', locked: true }, s3: { pos: [13, 2], tag: '表' } }), t = add(s, 'schedule', { pos: [3, 3] });
      add(s, 'lambda', { pos: [8, 3] });
      wire(s, [t, b.container]);
    },
    solve(s) {
      const t = one(s, 'schedule'), l = one(s, 'lambda');
      s.links = s.links.filter((x) => x.from !== t.id);
      t.cfg.x5tz = 'tokyo'; Object.assign(l.cfg, { x5day: 'jst', x5join: 'id', x5file: 'replace' });
      wire(s, [t, l], [l, one(s, 'rds')], [l, one(s, 's3')]);
    },
    run(m) {
      const t = m.part('schedule')[0], db = m.part('rds')[0];
      const desk = t && !to(m, t, 'lambda') && to(m, t, 'container');
      if (desk) {   // 受付に、ついでに作らせている
        const no = (symptom) => why(symptom, '時計が起こす相手', 'Scheduler から AWS Lambda へ、AWS Lambda から Amazon RDS と Amazon S3 へ、通信の線', t.id);
        m.clock = t.cfg.x5tz === 'tokyo' ? '06:00' : '15:00';
        m.say('受付に、売上の表も作らせる', { via: via(desk), kind: 'request' });
        m.say('受付は、UTCの日付と店名のまま売上を写す', { via: via(to(m, desk.to, 'rds')), at: desk.to.id, kind: 'request', ok: false });
        m.say('やり直すと、同じ表の下に書き足す', { via: via(to(m, desk.to, 's3')), at: desk.to.id, kind: 'request', ok: false });
        return [check('日本時間の朝6時に、前の日の分だけを選ぶ', false, t.cfg.x5tz === 'tokyo' ? '日がずれる' : '15:00', no('受付の仕事のついでなので、日付の区切りが合わない')),
          check('店名が変わっても、同じ店として数える', false, '2店に分かれる', no('店名を変えた店が、別の店になる')), check('やり直しても、表は1つで二重にならない', false, '二重', no('同じ売上が、2回ずつ数えられる'))];
      }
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

  EX09: {
    cfg: {
      ecs: [{ key: 'x9kind', label: '動かし方', options: [['keep', '終わっても、また起動し直す'], ['once', '一回だけ動かして終わる']] }],
      fargate: [{ key: 'x9time', label: '借りる時間の上限', options: [['15', '15分'], ['60', '60分']] }],
    },
    shelf: ['schedule', 'ecs', 'fargate', 'container'],
    start(s) {
      const v = lay(s, '来館者', { s3: { pos: [15, 4], tag: '映像', locked: true } }).s3, e = add(s, 'ecs', { pos: [6, 3] }), f = add(s, 'fargate', { pos: [10, 1] });
      add(s, 'schedule', { pos: [2, 3] });
      wire(s, [e, f], [add(s, 'container', { host: f }), v]);
    },
    solve(s) {
      const e = one(s, 'ecs');
      e.cfg.x9kind = 'once'; one(s, 'fargate').cfg.x9time = '60';
      wire(s, [one(s, 'schedule'), e]);
    },
    run(m) {
      const t = m.part('schedule')[0], v = m.part('s3')[0];
      let no, e, f, c, out;
      const on = m.part('ecs').find((x) => x.cfg.x9kind === 'keep' && to(m, x, 'fargate')), box = on && to(m, on, 'fargate').to, film = box && to(m, m.part('container').find((i) => i.host === box.id), 's3');
      if (film && !(t && to(m, t, 'ecs'))) {   // 店を開けておくのと同じ動かし方で、変換もさせている
        const no = why('夜だけの仕事なのに、昼も夜も動き続けている', '仕事を始めさせる部品と、終わったあとの動かし方', 'Scheduler から Amazon ECS へ、通信の線', on.id), full = box.cfg.x9time === '60';
        m.clock = '昼'; m.say('時刻を待たずに、変換を始める', { via: via(film), kind: 'request' });
        m.say(full ? '終わると、また同じ映像を変換し始める' : '15分で時間切れ。また最初からやり直す', { via: via(to(m, on, 'fargate')), at: box.id, kind: 'request', ok: false });
        m.clock = '08:00'; m.say('館長が出勤しても、まだ動いている', { at: on.id, ok: false });
        return [check('変換した映像が1点できる', false, full ? '何度も作る' : '0点', no), check('途中で止まらない', full, full ? '40分' : '15分で停止', why('変換が途中で止まり、映像ができない', '1本にかかる時間と、借りる時間', 'Fargate の「借りる時間の上限」', box.id)), check('朝には、動いている物が0', false, '1つ残る', no)];
      }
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
      local_llm: [{ key: 'x7mask', label: '型番の扱い', options: [['raw', '原文のまま渡す'], ['once', '一度だけ消す'], ['twice', '消してから、残っていないか調べ直す']] }],
      proxy: [{ key: 'x7to', label: '送ってよい宛先', grant: true, options: [['any', 'どこでも'], ['ok', '会社が承認した宛先だけ']] }],
      bedrock: [{ key: 'x7deal', label: '「学習に使わない」という契約', options: [['no', 'まだ確かめていない'], ['yes', '確かめた']] }],
    },
    shelf: ['local_llm', 'proxy', 'bedrock'],
    start(s) {
      const b = lay(s, '社員'), pc = fixed(s, 'pc', [2, 3], '部長の席'), l = add(s, 'local_llm', { host: pc }), gate = fixed(s, 'firewall', [11, 4], '社内と外の境');
      add(s, 'proxy', { pos: [7, 2] });
      wire(s, [l, b.s3], [l, gate], [gate, add(s, 'bedrock', { pos: [15, 4] })]);
    },
    solve(s) {
      const l = one(s, 'local_llm'), p = one(s, 'proxy'), gate = one(s, 'firewall');
      cut(s, l, gate); l.cfg.x7mask = 'twice'; p.cfg.x7to = 'ok'; one(s, 'bedrock').cfg.x7deal = 'yes';
      wire(s, [l, p], [p, gate]);
    },
    run(m) {
      const pc = m.part('pc')[0], l = m.part('local_llm').find((i) => m.running(i));
      const skip = l && to(m, l, 'firewall');   // 中継を通さない抜け道
      let r = { at: [] }, no;
      if (!l) { m.bad('社内に、型番を消す機械がない', { at: pc.id }); no = why('会議の原文を、外に出せる形にできない', '型番を消す仕事をする場所', 'PC に載せた Local LLM', pc.id); }
      else {
        r = walk(m, l, skip ? [
          ['firewall', '原文を、境の門へ直接送る', '', '', ''],
          ['bedrock', '門を通って、要約を頼む', '門の先に、要約する相手がいない', '会社が承認した要約サービス', 'Firewall から Bedrock へ、通信の線']] : [
          ['proxy', '文を中継に渡す', '消したあとの文を、渡す相手がいない', '社内で外への通信をまとめる部品', 'Local LLM から Proxy へ、通信の線'],
          ['firewall', '境の門へ送る', '中継が、社外への門につながっていない', '中継から外へ出る道', 'Proxy から Firewall へ、通信の線'],
          ['bedrock', '門を通って、要約を頼む', '門の先に、要約する相手がいない', '会社が承認した要約サービス', 'Firewall から Bedrock へ、通信の線']]);
        no = r.fail;
      }
      const p = skip ? null : r.at[1], b = r.at[skip ? 2 : 3], done = !no, left = !l ? 0 : { raw: 3, once: 1, twice: 0 }[l.cfg.x7mask], deal = b?.cfg.x7deal === 'yes', strict = p?.cfg.x7to === 'ok';
      if (done) {
        m.say(left ? `型番が${left}件、社外へ出てしまった` : '型番のない文だけが、社外へ出た', { at: l.id, ok: !left });
        m.say('要約が、部長の席に戻る', { via: via(skip || to(m, l, 'proxy')), rev: true, kind: 'response' });
        if (!deal) m.bad('送った文がどう使われるか、だれも確かめていない', { at: b.id });
      }
      if (skip) m.say('中継を通らないので、どの宛先にも送れてしまう', { at: l.id, ok: false });
      if (p) m.say(strict ? '承認していない宛先は、中継が断る' : '承認していない宛先にも送ってしまう', { at: p.id, ok: strict });
      return [
        check('原文も型番も、社外へ出ない', done && !left, done ? `${left}件` : '送れない', no || why('開発中の型番が、社外へ出ている', '社外へ送る直前の文', 'Local LLM の「型番の扱い」', l?.id)),
        check('承認した相手から、要約が戻る', done, done ? '戻る' : '戻らない', no),
        check('承認していない宛先には送らない', strict, p ? (strict ? '断る' : '送ってしまう') : '中継がない', p ? why('知らない宛先にも、文を送れてしまう', '社外へ送ってよい宛先', 'Proxy の「送ってよい宛先」', p.id) : skip ? why('中継を通らずに、社外へ出る抜け道がある', 'Local LLM から出る通信の線', 'Local LLM から Proxy へ、Proxy から Firewall へ、通信の線。Firewall への直接の線は外す', l.id) : no),
        check('「学習に使わない」契約を確かめてある', deal, b ? (deal ? '確認済み' : '未確認') : '相手がいない', b ? why('通信はできるが、文がどう使われるか分からない', '要約サービスとの契約', 'Bedrock の「学習に使わない」という契約', b.id) : no),
      ];
    },
    breaks: [set('x7mask', 'raw', 'local_llm'), set('x7deal', 'no', 'bedrock')],
  },

  EX11: {
    cfg: {
      webui: [{ key: 'x8key', label: '二社の鍵', grant: true, options: [['web', 'ブラウザに置く'], ['back', 'ブラウザに置かない']] }],
      lambda: [{ key: 'x8wait', label: '二社への頼み方', options: [['all', '両方そろうまで待ち、片方が失敗したらやめる'], ['each', '別々に待ち、届いた訳から返す']] }],
    },
    shelf: ['api', 'lambda', 'bedrock', 'external_api'],
    start(s) {
      const w = lay(s, '営業部', { webui: { pos: [1, 4], tag: '営業部', locked: true } }).webui;
      add(s, 'api', { pos: [5, 2] }); add(s, 'lambda', { pos: [9, 2] });
      wire(s, [w, add(s, 'bedrock', { pos: [14, 2] })], [w, add(s, 'external_api', { pos: [14, 5] })]);
    },
    solve(s) {
      const w = one(s, 'webui'), a = one(s, 'api'), l = one(s, 'lambda'), two = all(s, 'bedrock', 'external_api');
      two.forEach((x) => cut(s, w, x)); w.cfg.x8key = 'back'; l.cfg.x8wait = 'each';
      wire(s, [w, a], [a, l], ...two.map((x) => [l, x]));
    },
    run(m) {
      const web = m.part('webui')[0];
      const raw = ['bedrock', 'external_api'].map((p) => to(m, web, p)).filter(Boolean);
      if (raw.length) {   // ブラウザから、二社へ直接頼んでいる
        const two = raw.length === 2, no = (symptom) => why(symptom, '二社に頼む部品', 'WebUI から API Gateway、AWS Lambda を通って二社へ、通信の線。WebUI から二社への直接の線は外す', web.id);
        raw.forEach((o, k) => m.say(k ? '二社目にも、鍵を付けて直接頼む' : 'ブラウザが、鍵を付けて直接頼む', { via: via(o), kind: 'request' }));
        if (two) m.say('訳が2つ並ぶ', { via: raw.map((o) => o.link.id), rev: true, kind: 'response' });
        m.clock = '休止中';
        m.bad('二社目が休止すると、画面が待ち続けて何も出ない', { at: web.id });
        m.bad('ブラウザの中に、二社の鍵が見えている', { at: web.id });
        return [check('ふだんは、訳が2つ並ぶ', two, two ? '2つ' : 'そろわない', no('訳が一つしか届かない')), check('片方が休止中でも、もう片方の訳と知らせが出る', false, '0', no('片方が止まると、両方の訳が出ない')), check('ブラウザに鍵を置いていない', false, '2件', no('ブラウザから直接頼むには、ブラウザに鍵を置くしかない'))];
      }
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

  EX12: {
    cfg: { scaling: [
      { key: 'x14min', label: 'いちばん少ない台数', options: [['1', '1台'], ['2', '2台']] },
      { key: 'x14max', label: 'いちばん多い台数', options: [['2', '2台'], ['4', '4台']] },
      { key: 'x14after', label: '空いてきたら', options: [['keep', '増やしたままにする'], ['less', '台数を減らす']] }] },
    shelf: ['scaling', 'ec2', 'linux', 'container'],
    start(s) {
      const b = lay(s, 'お客さん', { alb: { pos: [3, 4], locked: true }, ec2: { pos: [8, 0], tag: '受付1' } });
      second(s, b, { pos: [8, 4], tag: '受付2' });
      add(s, 'scaling', { pos: [14, 3] });
    },
    solve(s) {
      const a = one(s, 'scaling');
      Object.assign(a.cfg, { x14min: '2', x14max: '4', x14after: 'less' });
      wire(s, ...all(s, 'ec2').map((e) => [a, e]));
    },
    run(m) {
      const alb = m.part('alb')[0], a = m.part('scaling').find((i) => to(m, i, 'ec2')), ruled = new Set(a ? m.outs(a.id, 'request').map((o) => o.to.id) : []);
      const desks = m.outs(alb.id, 'request').filter((o) => o.to.part === 'container' && m.running(o.to) && to(m, o.to, 'rds')), roots = [...new Set(desks.map((o) => m.root(o.to).id))];
      const fixedN = roots.filter((r) => !ruled.has(r)).length, auto = a && roots.some((r) => ruled.has(r)), idle = m.part('ec2').filter((e) => !roots.includes(e.id) && !ruled.has(e.id)).length;
      const lo = Number(a?.cfg.x14min), hi = Number(a?.cfg.x14max);
      let now = 0, cost = 0, wait = 0, night = 0;
      for (const [clock, hours, load] of [['深夜', 8, 20], ['朝', 8, 100], ['昼', 2, 400], ['夜', 6, 100]]) {
        m.clock = clock;
        if (auto) { const need = Math.min(hi, Math.max(lo, Math.ceil(load / 100) - fixedN)), last = now; now = a.cfg.x14after === 'less' ? need : Math.max(now, need);
          if (last && now !== last) m.say(now > last ? `混んできたので、受付を${now}台に増やす` : `空いてきたので、受付を${now}台に減らす`, { via: m.outs(a.id, 'request').map((o) => o.link.id), kind: 'request' }); }
        const n = now + fixedN, over = Math.max(0, load - n * 100);
        cost += (n + idle) * hours;
        if (clock === '深夜') { night = n; m.say(`1台が壊れる。${n > 1 ? '残りの受付が注文を受ける' : '注文を受ける機械がない'}`, { at: roots[0] || alb.id, ok: n > 1 }); }
        if (clock === '昼') wait = over;
        m.say(`毎秒${load}件を、${n}台で受ける${over ? `。${over}件が待たされる` : ''}`, { via: desks.slice(0, 2).map((o) => o.link.id), at: alb.id, kind: 'request', ok: !over });
      }
      m.clock = '24:00'; m.say(`1日の費用は${cost}点`, { at: a?.id || roots[0] || alb.id, ok: cost <= 60 });
      const none = why('混む時間も空く時間も、台数が変わらない', '受付の台数を変える部品', 'Auto Scaling から、受付の Amazon EC2 へ、通信の線', a?.id || m.part('scaling')[0]?.id || roots[0] || alb.id);
      const gone = roots.length ? null : why('注文を受ける機械がない', '振り分けた先の受付', 'ALB から Docker へ、Docker から Amazon RDS へ、通信の線', alb.id);
      return [
        check('昼も、待たされるお客さんがいない', !gone && !wait, gone ? '受付がない' : wait ? `毎秒${wait}件` : '0件', gone || (auto ? why('昼の2時間だけ、受付が足りない', '増やしてよい台数', 'Auto Scaling の「いちばん多い台数」', a.id) : none)),
        check('1日の費用が60点以内', !gone && cost <= 60, gone ? '受付がない' : `${cost}点`, gone || (!auto ? none : fixedN + idle ? why('空いた時間も、台数の変わらない機械が動いている', 'Auto Scaling が受け持っていない機械', 'Auto Scaling から、もう一台の Amazon EC2 へ、通信の線', m.part('ec2').find((e) => !ruled.has(e.id))?.id) : why('昼が終わっても、増やした機械が動き続けている', '空いてきたときの決まり', 'Auto Scaling の「空いてきたら」', a.id))),
        check('深夜に1台壊れても、注文を受ける', night > 1, gone ? '受付がない' : night > 1 ? '受ける' : '受けられない', gone || (auto ? why('1台しかない時間に壊れると、次の機械が動くまで受付がない', '空いている時間の台数', 'Auto Scaling の「いちばん少ない台数」', a.id) : why('受付が1台しかない', 'ALB が振り分ける先', 'ALB から、もう一台の Docker へ、通信の線', alb.id))),
      ];
    },
    breaks: [set('x14after', 'keep', 'scaling'), set('x14min', '1', 'scaling')],
  },

  EX13: {
    // 枠は、下の start と同じ左上詰めの座標
    zones: { key: 'x13az', parts: ['ec2', 'rds'], areas: [{ v: 'a', name: '建物A', x: 2.6, y: -0.6, w: 6.4, h: 8.2 }, { v: 'b', name: '建物B', x: 10.6, y: -0.6, w: 6.4, h: 8.2 }] },
    cfg: {
      ec2: [{ key: 'x13az', label: '置く建物', options: [['a', '建物A'], ['b', '建物B']] }],
      rds: [{ key: 'x13az', label: '置く建物', options: [['a', '建物A'], ['b', '建物B']] },
        { key: 'x13copy', label: '台帳の控え', options: [['none', '置かない'], ['same', '同じ建物に置く'], ['other', '別の建物に置き、同時に書く']] }],
    },
    shelf: ['ec2', 'linux', 'container'],
    start(s) {
      const b = lay(s, '患者さん', { ec2: { pos: [3, 0], tag: '受付1' }, rds: { pos: [8, 4], tag: '予約の台帳', locked: true } });
      second(s, b, { pos: [3, 4], tag: '受付2' });
    },
    solve(s) { send(s, tagged(s, '受付2'), 'b'); one(s, 'rds').cfg.x13copy = 'other'; },
    run(m) {
      const db = m.part('rds')[0], web = m.s.links.filter((l) => m.s.inst[l.from]?.part === 'alb').map((l) => ({ l, i: m.s.inst[l.to] })).filter((x) => x.i.part === 'container' && m.running(x.i));
      const desks = web.map(({ l, i }) => ({ l, i, az: m.root(i).cfg.x13az, db: to(m, i, 'rds') })).filter((d) => d.db), copy = db.cfg.x13copy, name = { a: '建物A', b: '建物B' };
      m.clock = '08:59';
      if (desks[0]) m.say('予約を1件受け付ける', { via: via(desks[0].db), kind: 'request' });
      if (copy !== 'none') m.say(copy === 'other' ? '別の建物の控えにも、同時に書く' : '同じ建物の控えにも、同時に書く', { at: db.id });
      const got = {};
      for (const z of ['a', 'b']) {
        m.clock = z === 'a' ? '月曜' : '火曜';
        const live = desks.find((d) => d.az !== z), dbOk = db.cfg.x13az !== z || copy === 'other';
        m.bad(`${name[z]}が停電した`, { at: desks.find((d) => d.az === z)?.i.id || db.id, soft: true });
        if (!live) m.bad('返事をする受付が、一つも残っていない', { at: desks[0]?.i.id || db.id });
        else if (!dbOk) m.bad('受付は動いているのに、予約の台帳が止まっている', { at: db.id });
        else {
          if (db.cfg.x13az === z) m.say('別の建物の控えが、台帳を引き継ぐ。1、2分待つと、画面が元に戻る', { at: db.id });
          m.say('残った受付が、予約を3回とも返す', { via: [live.l.id], rev: true, kind: 'response' });
        }
        got[z] = { ok: live && dbOk, live, dbOk };
      }
      const kept = copy === 'other';
      const no = (z) => (!got[z].live ? why(`${name[z]}が停電すると、予約の画面が開かない`, '受付の機械が置いてある建物', desks.length > 1 ? 'Amazon EC2 の「置く建物」' : 'ALB から、別の建物の EC2 に載せた Docker へ、通信の線。Docker から Amazon RDS へ、通信の線', desks[0]?.i.id || db.id)
        : why(`${name[z]}が停電すると、受付は動いているのに予約を読めない`, '予約の台帳と、その控えがある建物', 'Amazon RDS の「台帳の控え」', db.id));
      return [
        check('建物Aが停電しても、予約を見られる', got.a.ok, got.a.ok ? '3回' : '0回', no('a')),
        check('建物Bが停電しても、予約を見られる', got.b.ok, got.b.ok ? '3回' : '0回', no('b')),
        check('停電の直前に入れた予約が残る', kept, kept ? '残る' : '台帳ごと止まる', why('直前の予約が、止まった台帳の中にしかない', '予約を、同時に書いておく場所', 'Amazon RDS の「台帳の控え」', db.id)),
      ];
    },
    breaks: [(s) => send(s, tagged(s, '受付2'), 'a'), set('x13copy', 'none', 'rds')],
  },

  EX14: {
    zones: { key: 'x15room', parts: ['alb', 'ec2', 'rds', 'nat'], areas: [{ v: 'open', name: '外に面した部屋', x: 2.6, y: 0.4, w: 6.8, h: 7.2 }, { v: 'deep', name: '奥の部屋', x: 10.6, y: 0.4, w: 6.8, h: 7.2 }] },
    cfg: {
      ...Object.fromEntries(['alb', 'ec2', 'rds', 'nat'].map((p) => [p, [{ key: 'x15room', label: '置く部屋', options: [['open', '外に面した部屋'], ['deep', '奥の部屋']] }]])),
      rds: [{ key: 'x15room', label: '置く部屋', options: [['open', '外に面した部屋'], ['deep', '奥の部屋']] }, { key: 'x15gate', label: '門番（Security Group）が通す相手', grant: true, options: [['any', 'だれでも'], ['app', '受付の機械だけ']] }],
    },
    shelf: ['nat'],
    start(s) {
      const b = lay(s, '利用者', { alb: { pos: [3, 2], tag: '入口', locked: true }, ec2: { pos: [5, 2], tag: '受付の機械', locked: true }, rds: { pos: [8, 1], tag: '貸出の台帳', locked: true } });
      add(s, 'nat', { pos: [3, 6] });
    },
    solve(s) {
      const db = one(s, 'rds');
      send(s, one(s, 'ec2'), 'deep'); send(s, db, 'deep'); db.cfg.x15gate = 'app';
      wire(s, [one(s, 'container'), one(s, 'nat')]);
    },
    run(m) {
      const alb = m.part('alb')[0], pc = m.part('ec2')[0], db = m.part('rds')[0], go = to(m, alb, 'container'), box = m.part('container').find((i) => m.running(i) && m.root(i).id === pc.id), read = to(m, go?.to, 'rds');
      const inside = (i) => i.cfg.x15room === 'deep', gate = db.cfg.x15gate === 'app', door = !inside(alb), seek = door && go && read;
      m.clock = '開館中';
      if (!door) m.bad('入口が奥の部屋にあり、利用者が入れない', { at: alb.id });
      else if (seek) { m.say('利用者が、蔵書を探す', { via: [...via(go), ...via(read)], kind: 'request' }); m.say('蔵書の一覧を返す', { via: via(go), rev: true, kind: 'response' }); }
      else m.bad('入口から台帳までの線が、途中で切れている', { at: alb.id });
      m.clock = '深夜';
      m.say('知らない人が、台帳の5432番をたたく', { at: db.id });
      m.say(inside(db) ? '外から奥の部屋へ続く道がない。届かない' : gate ? '門番が断る' : '門番が通してしまう。合言葉を何度でも試せる', { at: db.id, ok: inside(db) || gate });
      m.clock = '点検の日';
      m.say('点検の人が、門番の決まりを間違えて、だれでも通すようにした', { at: pc.id });
      const bare = [db, pc].filter((i) => !inside(i));
      m.say(bare.length ? `${bare.map((i) => i.tag).join('と')}に、外から届いてしまう` : '奥の部屋なので、それでも外からは届かない', { at: (bare[0] || db).id, ok: !bare.length });
      m.clock = '更新の日';
      const nat = to(m, box, 'nat'), out = box && (!inside(pc) || (nat && !inside(nat.to)));
      m.say(out ? (inside(pc) ? '受付が、NAT Gatewayを通って更新を取りに行く' : '受付が、外から直接更新を受け取る') : nat ? '出口そのものが奥の部屋にあり、外へ出られない' : '奥の部屋から外へ出る道がなく、更新が止まる', { via: inside(pc) ? via(nat) : [], at: nat ? undefined : pc.id, kind: 'request', ok: !!out });
      if (out && inside(pc)) m.say('知らない人がNAT Gatewayから入ろうとする。断る', { at: nat.to.id });
      return [
        check('利用者が、蔵書を探せる', seek, seek ? '探せる' : '探せない', door ? why('利用者の頼みごとが、台帳まで届かない', '入口から台帳までの線', 'ALB から Docker へ、Docker から Amazon RDS へ、通信の線', alb.id) : why('利用者まで、外から入れなくなった', '利用者を迎える入口の部屋', 'ALB の「置く部屋」', alb.id)),
        check('台帳の門番は、受付だけを通す', gate, gate ? '受付だけ' : 'だれでも', why('台帳の窓口を、だれでもたたける', '台帳の門番が通す相手', 'Amazon RDS の「門番が通す相手」', db.id)),
        check('門番の決まりを間違えた日も、外から届かない', !bare.length, bare.length ? '届く' : '届かない', why('門番が間違えると、外の人がそのまま届いてしまう', `${bare.map((i) => i.tag).join('と')}を置いた部屋`, `${bare[0]?.part === 'rds' ? 'Amazon RDS' : 'Amazon EC2'} の「置く部屋」`, bare[0]?.id)),
        check('受付の機械が、外から更新を受け取れる', out, out ? '受け取れる' : '止まる', nat ? why('出口までは行けるのに、その先へ出られない', '出口を置いた部屋', 'NAT Gateway の「置く部屋」', nat.to.id) : why('奥の部屋の機械が、更新を取りに行けない', '奥の部屋から外へ出る道', 'Docker から NAT Gateway へ、通信の線', box?.id || pc.id)),
      ];
    },
    breaks: [(s) => cut(s, one(s, 'container'), one(s, 'nat')), (s) => send(s, one(s, 'alb'), 'deep')],
  },

  EX15: {
    cfg: { iam: [
      { key: 'x16do', label: 'してよいこと', grant: true, options: [['all', '何でも（店の全部）'], ['put', '線の先の保管庫に、写真を足すことだけ'], ['view', '線の先の保管庫を、見ることだけ']] },
      { key: 'x16key', label: '合鍵の渡し方', options: [['long', '期限のないアクセスキーを端末に書き込む'], ['role', 'IAMロールで、働く間だけ使える鍵を貸す']] }] },
    shelf: ['iam'],
    start(s) {
      const b = lay(s, 'お客さん', { s3: { pos: [12, 4], tag: '見本', locked: true } }), w = fixed(s, 'webui', [1, 4], 'アルバイト'), v = fixed(s, 's3', [12, 1], '原版'), i = add(s, 'iam', { pos: [7, 2] });
      wire(s, [w, b.s3], [i, b.s3], [i, v]);
    },
    solve(s) {
      const i = one(s, 'iam');
      Object.assign(i.cfg, { x16do: 'put', x16key: 'role' });
      cut(s, i, tagged(s, '原版'));
    },
    run(m) {
      const w = m.part('webui')[0], show = m.part('s3').find((i) => i.tag === '見本'), master = m.part('s3').find((i) => i.tag === '原版'), go = to(m, w, 's3', (i) => i === show);
      const keys = m.part('iam').filter((i) => to(m, i, 's3')), all = keys.find((i) => i.cfg.x16do === 'all'), put = (v) => all || keys.find((i) => i.cfg.x16do === 'put' && to(m, i, 's3', (x) => x === v));
      const deny = (ok, good, bad, at) => m.say(ok ? good : bad, { at, ok });
      const added = !!go && !!put(show), over = put(master), safe = !over, long = keys.find((i) => i.cfg.x16key === 'long');
      m.clock = '午前';
      if (go) { m.say('見本の写真を1枚足す', { via: via(go), kind: 'request' }); m.say(added ? '200　見本が1枚増えた' : '403　足すことを許されていない', { via: via(go), rev: true, kind: added ? 'response' : 'deny', ok: added }); }
      else m.bad('アルバイトの画面が、見本の保管庫につながっていない', { at: w.id });
      m.clock = '午後';
      deny(!all, '原版を消すボタンを、間違えて押す。403で断る', '原版を消すボタンを、間違えて押す。本当に消えてしまう', master.id);
      if (!all) deny(safe, '原版と同じ名前で写真を足す。403で断る', '原版と同じ名前で写真を足す。原版が書き換わってしまう', master.id);
      deny(!all, '機械を10台増やすボタンを押す。403で断る', '機械を10台増やすボタンを押す。本当に増えて、費用がかかる', all?.id || w.id);
      m.clock = '翌日';
      if (keys.length) deny(!long, '拾われた合鍵を試される。期限が切れていて使えない', '拾われた合鍵を試される。まだ使えてしまう', (long || keys[0]).id);
      const none = why('アルバイトが、何も許されていない', '合鍵の届く先', 'AWS IAM から Amazon S3（見本）へ、通信の線', m.part('iam')[0]?.id || show.id);
      return [
        check('見本に写真を足せる', added, added ? '1枚増えた' : go ? '403' : '届かない', !go ? why('アルバイトの写真が、見本の保管庫に届かない', 'アルバイトの画面から出る線', 'WebUI（アルバイト）から Amazon S3（見本）へ、通信の線', w.id)
          : keys.some((i) => to(m, i, 's3', (x) => x === show)) ? why('見ることはできても、足すことができない', '合鍵でしてよいこと', 'AWS IAM の「してよいこと」', keys[0].id) : none),
        check('原版は、消えも書き換わりもしない', safe, safe ? '無事' : all ? '消える' : '書き換わる', all ? why('合鍵一つで、店の全部に手が届いてしまう', '合鍵でしてよいこと', 'AWS IAM の「してよいこと」', all.id) : why('足すことを許しただけなのに、同じ名前の原版が上書きされる', '合鍵の届く先', 'AWS IAM から Amazon S3（原版）へ引いた線', over?.id)),
        check('機械を増やせない', !all, all ? '増やせる' : '403', why('写真の仕事の合鍵で、機械まで借りられる', '合鍵でしてよいこと', 'AWS IAM の「してよいこと」', all?.id)),
        check('拾われた合鍵は、翌日には使えない', keys.length > 0 && !long, !keys.length ? '合鍵がない' : long ? '使える' : '期限切れ', keys.length ? why('落とした合鍵が、いつまでも使えてしまう', '合鍵の期限', 'AWS IAM の「合鍵の渡し方」', long?.id) : none),
      ];
    },
    breaks: [(s) => wire(s, [one(s, 'iam'), tagged(s, '原版')]), set('x16key', 'long', 'iam')],
  },

  EX16: {
    cfg: {
      container: [{ key: 'x17see', label: '写真を渡す前に確かめること', options: [['none', '何も確かめない'], ['ticket', '入場券が本物か'], ['mine', '入場券が本物か、その家族の写真か']] }],
      s3: [{ key: 'x17open', label: '写真を直接渡す相手', grant: true, options: [['any', 'だれでも'], ['app', '受付だけ（IAMロールで許す）']] }],
    },
    shelf: ['cognito'],
    start(s) {
      const b = lay(s, '佐藤さん', { webui: { pos: [1, 4], tag: '佐藤さん', locked: true }, alb: { pos: [4, 4], locked: true }, ec2: { pos: [7, 3], tag: '受付の機械', locked: true }, s3: { pos: [13, 4], tag: '家族の写真', locked: true } });
      add(s, 'cognito', { pos: [4, 1] });
      return b;
    },
    solve(s) {
      wire(s, [one(s, 'webui'), one(s, 'cognito')]);
      one(s, 'container').cfg.x17see = 'mine'; one(s, 's3').cfg.x17open = 'app';
    },
    run(m) {
      const w = m.part('webui')[0], alb = to(m, w, 'alb'), box = to(m, alb?.to, 'container'), v = to(m, box?.to, 's3'), store = m.part('s3')[0], path = [...via(alb), ...via(box), ...via(v)];
      // 本人確認を頼む所は、画面でも入口でも受付でもよい
      const id = to(m, w, 'cognito') || to(m, alb?.to, 'cognito') || to(m, box?.to, 'cognito'), see = box?.to.cfg.x17see, direct = store.cfg.x17open === 'any';
      const lack = v ? null : why('写真を頼む道が、途中で切れている', '画面から写真の保管庫までの線', 'WebUI から ALB、Docker、Amazon S3 へ、通信の線', box?.to.id || w.id);
      const own = !!v && (see === 'none' || !!id), closed = !!v && see !== 'none', mine = !!v && see === 'mine';
      m.clock = '佐藤さん';
      if (id) m.say('Cognitoが本人だと確かめ、入場券を渡す', { via: via(id), kind: 'request' });
      if (!v) m.bad('写真の保管庫まで、道がつながっていない', { at: box?.to.id || w.id });
      else { m.say('自分の家族の写真を頼む', { via: path, kind: 'request' }); m.say(own ? '200　佐藤さんの写真' : '401　入場券を持っていない', { via: [...path].reverse(), rev: true, kind: own ? 'response' : 'deny', ok: own }); }
      m.clock = '通りがかり';
      if (v) m.say(closed ? '入場券なしで受付に頼む。401で断る' : '入場券なしで受付に頼む。写真が見えてしまう', { at: box.to.id, ok: closed });
      m.say(direct ? '保管庫の住所を直接開く。写真が見えてしまう' : '保管庫の住所を直接開く。403で断る', { at: store.id, ok: !direct });
      m.clock = '佐藤さん';
      if (v) m.say(mine ? 'URLの番号を、隣の鈴木さんの番号に書き換える。403で断る' : 'URLの番号を、隣の鈴木さんの番号に書き換える。鈴木さんの写真が見えてしまう', { at: box.to.id, ok: mine });
      const open = why('受付を通らずに、写真を直接開けてしまう', '保管庫が写真を渡す相手', 'Amazon S3 の「写真を直接渡す相手」', store.id);
      return [
        check('佐藤さんが、自分の家族の写真を見られる', own, own ? '200' : v ? '401' : '届かない', lack || why('本人なのに、入場券がなくて断られる', '本人だと確かめる部品', 'WebUI か ALB から Cognito へ、通信の線', m.part('cognito')[0]?.id || w.id)),
        check('入場券のない人には、見えない', closed && !direct, closed && !direct ? '401と403' : '見えてしまう', lack || (!closed ? why('だれが頼んでも、受付が写真を渡してしまう', '受付が確かめること', 'Docker の「写真を渡す前に確かめること」', box?.to.id) : open)),
        check('番号を書き換えても、隣の家族の写真は見えない', mine && !direct, mine && !direct ? '403' : '隣の写真が見える', lack || (!mine ? why('本人だと分かっても、だれの写真かを確かめていない', '受付が確かめること', 'Docker の「写真を渡す前に確かめること」', box?.to.id) : open)),
      ];
    },
    breaks: [set('x17see', 'ticket', 'container'), set('x17open', 'any', 's3')],
  },

  EX17: {
    cfg: {},
    shelf: ['lambda'],
    start(s) {
      const w = lay(s, 'お客さん', { webui: { pos: [1, 4], tag: 'お客さん', locked: true } }).webui, a = fixed(s, 'api', [5, 4]), d = fixed(s, 'dynamodb', [13, 4]), e = add(s, 'ec2', { pos: [9, 5], tag: '展示会用' });
      add(s, 'lambda', { pos: [9, 2] });
      wire(s, [w, a], [a, e], [e, d]);
    },
    solve(s) {
      const l = one(s, 'lambda');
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
      (s) => add(s, 'ec2', { pos: [13, 7], tag: '展示会用' }),
      (s) => all(s, 'lambda').forEach((l) => cut(s, one(s, 'api'), l)),
    ],
  },

  EX18: {
    cfg: {
      ebs: [{ key: 'x18keep', label: '休みの間の持ち方', options: [['vol', 'ドライブのまま借り続ける'], ['snap', '控え（スナップショット）を取り、ドライブは返す']] }],
      cloudwatch: [{ key: 'x18log', label: '動作の記録を残す期間', options: [['ever', 'ずっと残す'], ['month', '30日で消す']] }],
      budgets: [
        { key: 'x18to', label: '知らせる相手', options: [['none', '未設定'], ['owner', '主人のメール']] },
        { key: 'x18at', label: '知らせるのは', options: [['over', '予算の20点を超えたとき'], ['near', '予算の80%（16点）に届いたとき']] }],
    },
    shelf: ['budgets', 'nat'],
    start(s) {
      lay(s, '泊まるお客さん');
      const e = fixed(s, 'ec2', [3, 2], '夏の受付（停止中）'), l = add(s, 'linux', { host: e }), c = add(s, 'container', { host: l });
      s.inst[c].tray = [0, 0]; s.inst[l].tray = [2.5, 0];
      const d = add(s, 'ebs', { pos: [9, 2], tag: '夏の予約' }), n = add(s, 'nat', { pos: [9, 5] }), w = add(s, 'cloudwatch', { pos: [12, 3], tag: '夏の記録' });
      link(s, 'data', c, d); wire(s, [c, n], [w, e]);
    },
    solve(s) {
      remove(s, one(s, 'nat').id);
      one(s, 'ebs').cfg.x18keep = 'snap'; one(s, 'cloudwatch').cfg.x18log = 'month';
      const [x, y] = one(s, 'cloudwatch').pos, b = add(s, 'budgets', { pos: [x, y + 3] });
      Object.assign(s.inst[b].cfg, { x18to: 'owner', x18at: 'near' });
    },
    run(m) {
      const pc = m.part('ec2')[0], disks = m.part('ebs'), nats = m.part('nat'), logs = m.part('cloudwatch'), b = m.part('budgets'), disk = disks[0];
      const fee = (i) => ({ ebs: i.cfg.x18keep === 'vol' ? 20 : 5, nat: 40, cloudwatch: i.cfg.x18log === 'ever' ? 15 : 3 })[i.part] || 0, text = { ebs: (i) => (i.cfg.x18keep === 'vol' ? '止めた機械のドライブを、借りたままにしている' : '予約の控えだけを預けている'), nat: () => '出口を、だれも通らないのに借りている', cloudwatch: (i) => (i.cfg.x18log === 'ever' ? '何年も前の記録まで、預け続けている' : '30日分の記録だけを預けている') };
      const spend = [...nats, ...disks, ...logs], cost = spend.reduce((n, i) => n + fee(i), 0), big = spend.reduce((x, i) => (!x || fee(i) > fee(x) ? i : x), null), ok = cost <= 10;
      m.clock = '休業の月';
      m.say('機械は止めてあるので、動かす料金は0点', { at: pc.id });
      for (const i of spend) m.say(`${text[i.part](i)}。${fee(i)}点`, { at: i.id, ok: fee(i) <= 5 });
      m.say(`1か月の請求は${cost}点`, { at: big?.id || pc.id, ok });
      m.clock = '次の月';
      // 借りたまま忘れた機械の費用が、1日1点ずつ積もる
      const bell = b.find((i) => i.cfg.x18to === 'owner' && i.cfg.x18at === 'near') || b.find((i) => i.cfg.x18to === 'owner') || b[0], heard = bell?.cfg.x18to === 'owner', early = heard && bell.cfg.x18at === 'near';
      m.say('試しに借りた機械を返し忘れ、費用が毎日積もる', { at: pc.id });
      m.say(early ? '16点に届いた日に、主人へメールが届く。予算を超える前に機械を返せる' : heard ? '20点を超えてから、主人へメールが届く。もう予算を超えている' : bell ? '予算に近づいたのに、知らせる相手が決まっていない' : '予算を見ている係がいない。来月の請求書まで、だれも気づかない', { at: bell?.id || pc.id, ok: !!early });
      m.clock = '夏の前';
      m.say(disk ? (disk.cfg.x18keep === 'snap' ? '控えから新しいドライブを作る。去年の予約が元に戻る' : 'ドライブをそのまま使う。去年の予約が残っている') : 'ドライブも控えもない。去年の予約が失われた', { at: disk?.id || pc.id, ok: !!disk });
      const tip = { nat: ['使っていない出口に、毎月お金を払っている', '止めた機械のほかに、借りたままの設備', 'NAT Gateway を机から外す'], ebs: ['機械を止めても、ドライブの料金が続いている', '休みの間のドライブの持ち方', 'Amazon EBS の「休みの間の持ち方」'], cloudwatch: ['古い記録の預け賃が、積もり続けている', '記録を残しておく期間', 'CloudWatch の「動作の記録を残す期間」'] }[big?.part];
      return [
        check('休業中の請求が、月10点以内', ok, `${cost}点`, tip && why(...tip, big.id)),
        check('夏の前に、去年の予約を元に戻せる', !!disk, disk ? '戻せる' : '失われた', why('費用と一緒に、予約の中身まで捨ててしまった', '去年の予約が入ったドライブ', 'Amazon EBS の「休みの間の持ち方」。外さずに、控えに替えます', pc.id)),
        check('予算を超える前に、主人に知らせが届く', early, early ? '16点で届く' : heard ? '超えてから' : '届かない', !bell ? why('費用が増えても、請求書が来るまで分からない', '予算を見ている部品', '部品棚の AWS Budgets', pc.id) : why(heard ? '知らせが届いたときには、もう予算を超えている' : '知らせが、だれにも届かない', heard ? '知らせるきっかけ' : '知らせる相手', `AWS Budgets の「${heard ? '知らせるのは' : '知らせる相手'}」`, bell.id)),
      ];
    },
    breaks: [(s) => { const [x, y] = one(s, 'ebs').pos; place(s, 'nat', { col: x, row: y + 3 }); }, set('x18at', 'over', 'budgets')],
  },
};

// 応用編だけの設定を、部品の定義に足す。その注文でだけ見える
for (const [o, x] of Object.entries(EXTRA)) {
  const { run, start } = x;
  // 上の座標は左上に詰めて書く。置くときに、机の中ほどへ寄せ、主題を基本システムのすぐ上まで下ろす
  x.start = (s) => {
    start(s);
    const top = list(s).filter((i) => i.pos && !i.base);
    for (const i of list(s)) if (i.pos && !i.tray && list(s).some((c) => c.host === i.id)) i.tray = [0, 1];
    const ids = new Set(top.map((i) => i.id)), low = Math.max(...top.map((i) => i.pos[1] + sizeOf(i.part)), ...arrange(s).trays.filter((t) => ids.has(t.root)).map((t) => Math.ceil(t.y + t.h)));
    for (const i of list(s)) if (i.pos) i.pos = [i.pos[0] + 4, i.pos[1] + 2 + (i.base || x.zones ? 0 : 7 - low)];
    if (x.zones) { s.zones = { ...x.zones, areas: x.zones.areas.map((z) => ({ ...z, x: z.x + 4, y: z.y + 2 })) }; settle(s); }
  };
  x.run = (m) => {
    const gap = hasBase(m.s) && routine(m);
    const part = m.part.bind(m);
    m.part = (...names) => part(...names).filter((i) => !i.base);   // 主題の試験は、基本システムの部品を数えない
    const checks = run(m);
    return gap ? [...checks, gap] : checks;
  };
  for (const [part, cfg] of Object.entries(x.cfg)) (SPEC[part].cfg ||= []).push(...cfg.map((c) => ({ ...c, since: levelOf(o), until: levelOf(o) })));
}
