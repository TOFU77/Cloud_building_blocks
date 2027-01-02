// 注文ごとの試験と判定。結果は { pass, checks:[{label, ok, got, fail}], log, screen }
import { Sim } from './engine.js';
import { list } from './board.js';
import { check, show } from './check.js';
import { LATER } from './later.js';
import { MOVE } from './move.js';
import { EXTRA } from './extra.js';
import { levelOf } from './parts.js';
import { hasBase, shopRoutine } from './base.js';
import { feed, storeOf } from './store.js';

const RUN = {
  '01'(m) {
    const p = m.fetch('/fuji.jpg'), n = m.fetch('/memo.txt');
    const soft = m.part('nginx', 'apache').find((i) => i.cfg.root === 'all');
    return [
      check('写真が届く（200）', p.status === 200 && p.body === '富士山', show(p), p.fail),
      check('非公開メモは読めない', p.status === 200 && n.status !== 200, n.status === 200 ? 'メモも200' : p.status === 200 ? show(n) : '写真が先',
        n.status === 200 ? { symptom: '別の端末から、店主の非公開メモまで読めてしまう', where: '公開している範囲', part: '配信ソフトの「公開する場所」', id: soft?.id } : p.fail),
    ];
  },
  '02'(m) {
    const a = m.fetch('/fuji.jpg', { by: 'name' }), b = m.fetch('/fuji.jpg');
    return [
      check('gallery.test で正しい写真', a.status === 200 && a.body === '富士山', a.body === '別の店' ? '別の店が開いた' : show(a), a.fail),
      check('数字の住所でも開ける', b.status === 200 && b.body === '富士山', show(b), b.fail),
    ];
  },
  '03'(m) {
    m.clock = '1日目';
    const a = m.fetch('/fuji.jpg', { by: 'name', tls: true });
    m.day = 60; m.clock = '60日目';
    m.renewal();
    m.day = 95; m.clock = '95日目';
    m.say('旧い証明書の期限を過ぎた日に、もう一度開く');
    const b = m.fetch('/fuji.jpg', { by: 'name', tls: true });
    const cert = m.part('cert')[0], shown = cert ? m.certState(cert).shown : 0;
    const good = a.status === 200;
    return [
      check('証明書の名前が一致', good || a.tls === 'expired', good ? 'gallery.test' : '確認できない', a.fail),
      check('認証局に信頼されている', good || ['expired', 'name'].includes(a.tls), good ? '教材用認証局' : '確認できない', a.fail),
      check('95日目も期限内', b.status === 200, b.status === 200 ? '期限内' : '開けない', b.fail),
      check('更新後の証明書を提示', b.status === 200 && shown >= 2, shown ? `第${shown}号` : 'なし', b.fail),
    ];
  },
  '04'(m) {
    const a = m.fetch('/api/comments', { method: 'POST', body: '雪がきれい' });
    const b = m.fetch('/api/comments', { method: 'POST', body: '' });
    const l = m.fetch('/api/comments');
    const n = Array.isArray(l.body) ? l.body.length : null;
    const app = m.part('app')[0];
    const soft = { symptom: 'お客さんが空欄のまま送った感想まで、一覧に並んでしまう', where: '受付ロジックの確認', part: 'App Logic の「空欄の感想」', id: app?.id };
    return [
      check('感想1件だけが並ぶ', n === 1 && l.body[0] === '雪がきれい', n === null ? show(l) : `一覧${n}件`, a.fail || l.fail || soft),
      check('空欄は受付が断る（4xx）', b.byApp && b.status === 422, show(b), b.fail || soft),
    ];
  },
  '05'(m) {
    const words = ['雪がきれい', '来年も見たい'];
    m.clock = '18:00';
    const posts = words.map((w) => m.fetch('/api/comments', { method: 'POST', body: w }));
    m.clock = '22:00';
    const copied = m.backup();
    m.powerCycle();
    m.clock = '08:00';
    const l = m.fetch('/api/comments');
    const n = Array.isArray(l.body) ? l.body.length : null;
    const kept = n === 2;
    const app = m.part('app')[0], db = m.database();
    const lost = db ? { symptom: '朝には感想が0件', where: 'データベースが書き込む先', part: 'PostgreSQL か MySQL から Disk へ、物の線', id: db.id }
      : { symptom: '朝には感想が0件', where: '感想を置く場所と、電源を切ったときの変化', part: 'App Logic の「感想を置く場所」と、データベース', id: app?.id };
    // 二度目の試験。データベースの媒体そのものを失う
    let back = null, why = lost;
    if (kept && db) {
      m.clock = '翌週';
      const disks = m.outs(db.id, 'data').filter((o) => o.to.part === 'disk').map((o) => o.to.id);
      disks.forEach((d) => m.loseMedia(d));
      const rest = Object.entries(m.copies)[0];
      if (rest) {
        back = rest[1];
        m.rows[db.id] = [...back];
        m.say('空のデータベースへ控えから復元', { at: rest[0] });
        m.say(`復元後の一覧${back.length}件`, { at: db.id });
      } else m.bad('戻せる控えがない', { at: db.id });
      // Diskのファイルを直に写そうとした人には、そのわけを返す
      const raw = m.part('backup').find((i) => m.running(i) && m.outs(i.id, 'data').some((o) => o.to.part === 'disk') && !m.outs(i.id, 'data').some((o) => ['postgres', 'mysql'].includes(o.to.part)));
      why = raw ? { symptom: '動いている台帳のファイルをそのまま写しても、そろった控えにならない', where: '控えの中身を、どの部品から受け取るか', part: `Backup から ${m.label(db)} へ、物の線`, id: raw.id }
        : copied
        ? { symptom: 'ディスクと一緒に控えも失われる', where: '控えを置いた媒体', part: 'Backup から別媒体の Disk へ、物の線', id: m.part('backup')[0]?.id }
        : { symptom: 'ディスクが壊れると元に戻せない', where: '控えの有無', part: 'Backup（データベースと別媒体へ、物の線）', id: db.id };
    }
    return [
      check('朝も2件読める', kept, n === null ? show(l) : `一覧${n}件`, posts[0].fail || l.fail || lost),
      check('別の媒体から復元しても同じ内容', back && back.join() === words.join(), back ? `復元${back.length}件` : kept ? '復元できない' : '1つ目が先', posts[0].fail || l.fail || why),
    ];
  },
};
for (const [o, x] of Object.entries({ ...LATER, ...MOVE, ...EXTRA })) RUN[o] = x.run;
export const PLAYABLE = Object.keys(RUN).sort((a, b) => levelOf(a) - levelOf(b));

function run(order, state) {
  const m = new Sim(state, order);
  const checks = RUN[order](m);
  return { order, pass: checks.every((c) => c.ok), checks, log: m.log };
}

// 前の注文で約束した働きが、今の机でも続いているか
function keep(o, order, state) {
  const m = new Sim(state, order), checks = (MOVE[o].still || MOVE[o].run)(m);
  return { order: o, pass: checks.every((c) => c.ok), checks, log: m.log };
}

// 今回の注文に加えて、これまでの注文も同じ盤面で試す
export function runOrder(order, state) {
  const now = run(order, state);
  // 移行編は、基礎編とは別の机。M01の「まだ店が受け持つ」はM02で役目を終える
  const past = order[0] === 'E' ? [] : order[0] === 'M'
    ? PLAYABLE.filter((o) => o[0] === 'M' && o > 'M01' && o < order).map((o) => keep(o, order, state))
    : PLAYABLE.filter((o) => o < order).map((o) => run(o, state));
  return { ...now, past, pass: now.pass && past.every((p) => p.pass) };
}

// ---- 写真配信の比較 ----
export const VARIANTS = ['A', 'B', 'C'];
// 比較表の行。B案だけは、写真の置き場所を店のDiskとクラウドのEBSとで替えて、二行で比べる
export const LAB_ROWS = [{ key: 'A', v: 'A' }, { key: 'B', v: 'B', store: 'disk' }, { key: 'B+ebs', v: 'B', store: 'ebs' }, { key: 'C', v: 'C' }];
// EBSの行の点数。ドライブの分だけ固定費が増え、店のDiskの手入れがなくなり、店の回線を通らない分だけ多くさばける。教材用の仮の値
const EBS = { parts: ['ec2', 'nginx', 'ebs'], fixed: 27, maintenanceHours: 0.8, perThousand: 0.02, capacityRps: 120 };
export const labProfiles = (lab) => LAB_ROWS.map((r) => (r.store === 'ebs' ? EBS : lab.profiles[VARIANTS.indexOf(r.v)]));
export const labKey = (variant, s) => (variant === 'B' && storeOf(s) === 'ebs' ? 'B+ebs' : variant);
// 店のサーバとDiskが壊れた日にも、写真が見え続ける行
export const survives = (key) => key === 'B+ebs' || key === 'C';

export function costs(lab, unit = 5, profiles = lab.profiles) {
  return profiles.map((p) => {
    const row = lab.loads.map((l) => ({
      points: Math.round((p.fixed + p.maintenanceHours * unit + l.thousandRequests * p.perThousand) * 10) / 10,
      backlog: Math.max(0, l.peakRps - p.capacityRps) * 10,
    }));
    return { normal: row[0], busy: row[1], profile: p };
  });
}
export function runLab(variant, state) {
  const m = new Sim(state), gap = hasBase(state) && shopRoutine(m), got = [], s3 = m.part('s3')[0], sent = feed(m, variant === 'B' ? storeOf(state) : variant === 'C' ? 's3' : 'disk');
  const outs = m.outs.bind(m), first = (o) => !o.to.base;
  m.outs = (id, kind) => outs(id, kind).sort((a, b) => first(b) - first(a));   // 写真は、店の外に頼む相手があれば、そちらへ頼む
  // 店の機械が壊れたら、写真はどうなるか。合格の条件には入れず、比べる材料として履歴に残す
  const done = (order, checks) => {
    if (checks[0].ok) {
      m.clock = '故障の日';
      const key = labKey(variant, state), at = { A: 'disk', B: 'disk', 'B+ebs': 'ebs', C: 'cloudfront' }[key];
      m.say({ A: '店の機械がDiskごと壊れた。写真は見えず、写真そのものも失う', B: '店の機械がDiskごと壊れた。EC2は動いているが、読む写真を失う', 'B+ebs': '店の機械が壊れた。写真はEBSにあるので、EC2から届き続ける', C: '店の機械が壊れた。写真は、配信拠点から届き続ける' }[key],
        { at: m.part(at).find((i) => !i.base)?.id, ok: survives(key), soft: !survives(key) });
    }
    const all = [...checks, sent, gap].filter(Boolean);
    return { order, pass: all.every((c) => c.ok), checks: all, log: m.log, past: [] };
  };
  if (variant !== 'C') return done('01', RUN['01'](m));
  for (const t of [0, 5, 61]) {
    m.seconds = t; m.clock = `${t}秒`;
    got.push(m.fetch('/fuji.jpg'));
  }
  const seq = got.map((r) => r.cache || show(r)).join('、'), bad = got.find((r) => r.status !== 200);
  m.say('匿名で保管庫を直接のぞく', { at: s3?.id });
  const direct = s3 ? m.bucket(s3, { path: '/fuji.jpg' }, null) : { status: 0 };
  if (direct.status === 200) m.bad('200　だれでも直接読めてしまう', { at: s3.id });
  return done('lab', [
    check('写真が3回とも届く', !bad, got.map(show).join('、'), bad?.fail),
    check('0・5・61秒で MISS、HIT、MISS', !bad && seq === 'MISS、HIT、MISS', bad ? '写真が先' : seq, bad?.fail
      || { symptom: '毎回遠くの保管庫まで取りに行っている', where: '端末がつながっている相手', part: 'CloudFront', id: m.part('webui')[0]?.id }),
    check('保管庫への匿名の直接取得は拒否', s3 && direct.status === 403, show(direct),
      { symptom: '保管庫がだれでも読める', where: '保管庫の公開範囲', part: 'Amazon S3 の「公開」と「読出しの許可」', id: s3?.id }),
  ]);
}
