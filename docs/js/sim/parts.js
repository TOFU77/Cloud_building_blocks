// 部品のふるまい。絵や説明は data/parts.json、ここには載せ方・端子・設定だけを書く。

// 端子の種類。色は画面側で決める
export const KINDS = {
  request: { name: '通信', verb: 'に頼む', phrase: '通信で頼む' },
  data: { name: '物', verb: 'を読み書きする', phrase: '中身を読み書きする' },
};

// 注文の順番。設定の since と比べる。12は並べ替えだけなので、設定は11のまま
export const levelOf = (o) => (o[0] === 'M' ? 11 + Number(o.slice(1)) : o[0] === 'E' ? 100 + Number(o.slice(2)) : Math.min(11, Number(o)));

const SOFTWARE = ['nginx', 'apache', 'certbot', 'cert', 'cron', 'python', 'node', 'postgres', 'mysql', 'backup',
  'redis', 'rabbit', 'worker', 'logs', 'report', 'prometheus', 'grafana', 'alertmanager', 'fluent', 'container', 'compose', 'actions', 'jenkins'];

const web = {
  out: ['request', 'data'], in: ['request'], mount: 'linux',
  cfg: [
    { key: 'root', label: '公開する場所', since: 1, grant: true, options: [
      ['empty', '空のフォルダ'], ['public', '展示用フォルダ'], ['all', 'ディスク全体']] },
    { key: 'api', label: '/api の行き先', since: 4, options: [
      ['static', '静的配信のまま'], ['proxy', '処理側へ転送']] },
  ],
};
const db = { out: ['data'], in: ['request', 'data'], mount: 'linux' };
const power = { key: 'run', label: '待受プロセス', since: 4, options: [['off', '停止中'], ['on', '起動']] };

const ci = { in: ['request'], out: ['request'], mount: 'linux', cfg: [
  { key: 'when', label: '動き出すのは', since: 11, options: [['any', 'どの枝に届いても'], ['main', '校了の枝に届いたときだけ']] },
  { key: 'test', label: 'テストに落ちたら', since: 11, options: [['go', 'それでも公開する'], ['stop', '公開しない']] },
  { key: 'art', label: '公開する物', since: 11, options: [['rebuild', '公開の直前に作り直した物'], ['same', 'テストに合格した物そのもの']] }] };

export const SPEC = {
  webui: { out: ['request'], cfg: [
    { key: 'dns', label: '名前の控え', since: 2, options: [
      ['fresh', '空（新しい端末）'], ['stale', '旧い回答（残り240秒）']] }] },
  server: { in: ['request'], accepts: ['linux'], machine: true },
  ec2: { in: ['request'], out: ['request'], accepts: ['linux', 'sg'], machine: true },
  vpc: { in: ['request'] },
  sg: { mount: 'ec2', cfg: [
    { key: 'open', label: '通す相手', since: 12, grant: true, options: [['none', 'だれも通さない'], ['check', '検査用の端末だけ'], ['all', 'お客さん全員']] }] },
  ebs: { in: ['data'], cfg: [
    { key: 'copy', label: '中身', since: 12, options: [['empty', '空のまま'], ['copy', '店の写真と感想を写す']] }] },
  dns: { in: ['request'], cfg: [
    { key: 'target', label: '案内する先', since: 13, options: [['shop', '店の展示機'], ['ec2', '外の機械（EC2）'], ['alb', 'ALB']] },
    { key: 'ttl', label: '答えを覚えておく時間', since: 13, options: [['600', '600秒'], ['60', '60秒']] },
    { key: 'early', label: '時間を短くするのは', since: 13, options: [['same', '切り替える当日'], ['before', '切り替えの前の日']] }] },
  iam: { out: ['request'], cfg: [
    { key: 'allow', label: '保管庫を使ってよい人', since: 14, grant: true, options: [['none', 'いない'], ['app', '受付と見本作りだけ'], ['any', 'だれでも']] }] },
  acm: { in: ['request'], cfg: [
    { key: 'region', label: '証明書を出す場所', since: 15, options: [['tokyo', '東京'], ['virginia', '米国東部（バージニア北部）']] }] },
  rds: { in: ['request'], cfg: [
    { key: 'sync', label: '台帳を写すとき', since: 16, options: [['run', '書込みを止めずに一度だけ写す'], ['stop', '書込みを止め、最後の1件まで写す'], ['follow', '増えた分を写し続け、最後に短く止める']] },
    { key: 'backup', label: '自動の控え', since: 16, options: [['off', '取らない'], ['on', '取る']] }] },
  elasticache: { in: ['request'] },
  queue: { in: ['request'], out: ['request'] },
  mq: { in: ['request'], out: ['request'] },
  lambda: { in: ['request'], out: ['request'], accepts: ['report'], machine: true, cfg: [
    { key: 'slots', label: '同時に動く数', since: 19, options: [['1', '1つ'], ['5', '5つ']] },
    { key: 'name', label: '見本に付ける名前', since: 19, options: [['new', '作るたびに新しい名前'], ['id', '原版と同じ番号']] }] },
  schedule: { out: ['request'], cfg: [
    { key: 'tz', label: '始める時刻', since: 20, options: [['utc', 'UTCの6時'], ['tokyo', '日本時間の6時']] }] },
  cloudwatch: { out: ['request'], cfg: [
    { key: 'probe', label: '確かめに行く場所', since: 21, options: [['shop', '店の中から'], ['out', '店の外から']] },
    { key: 'to', label: '知らせる相手', since: 21, options: [['none', '未設定'], ['phone', '店主の電話']] },
    { key: 'log', label: '記録の受け取り', since: 21, grant: true, options: [['off', '許可しない'], ['on', '許可する']] }] },
  ecr: { in: ['request'], cfg: [
    { key: 'tag', label: '版の指定', since: 22, options: [['latest', 'latest（いちばん新しいもの）'], ['digest', '合格した版の指紋']] }] },
  ecs: { in: ['request'], out: ['request'], cfg: [
    { key: 'swap', label: '入れ替え方', since: 22, options: [['stop', '先に今の版を止める'], ['healthy', '新しい版が元気だと分かってから']] }] },
  fargate: { in: ['request'], accepts: ['container'], machine: true },
  alb: { in: ['request'], out: ['request'] },
  scaling: { out: ['request'] },
  nat: { in: ['request'] },
  cognito: { in: ['request'] },
  budgets: {},
  codebuild: { in: ['request'], out: ['request'] },
  api: { in: ['request'], out: ['request'] },
  dynamodb: { in: ['request'] },
  athena: { in: ['request'], out: ['request'] },
  firewall: { in: ['request'], out: ['request'] },
  proxy: { in: ['request'], out: ['request'] },
  bedrock: { in: ['request'] },
  external_api: { in: ['request'] },
  local_llm: { out: ['request'], mount: 'pc' },
  linux: { accepts: SOFTWARE, mount: 'machine' },
  nginx: web,
  apache: web,
  disk: { in: ['data'] },
  resolver: { in: ['request'], cfg: [
    { key: 'record', label: 'gallery.test の登録先', since: 2, options: [
      ['none', '未登録'], ['old', '192.168.0.99'], ['a', '192.168.0.10'], ['cname', '別名 → shop.test']] }] },
  ca: { in: ['request'] },
  certbot: { out: ['request', 'data'], mount: 'linux', cfg: [
    { key: 'renew', label: '自動更新', since: 3, options: [['off', 'しない'], ['on', '60日ごと']] },
    { key: 'reload', label: '更新後の読み直し', since: 3, options: [['off', 'しない'], ['on', '配信ソフトに頼む']] }] },
  cert: { in: ['data'], mount: 'linux', cfg: [
    { key: 'name', label: '証明する名前', since: 3, options: [
      ['none', '未記入'], ['gallery', 'gallery.test'], ['other', 'old-shop.test']] }] },
  cron: { out: ['request'], mount: 'linux', cfg: [
    { key: 'job', label: '60日ごとの仕事', since: 3, options: [
      ['none', 'なし'], ['renew', '証明書を更新'], ['both', '更新して読み直し']] },
    { key: 'daily', label: '毎朝の仕事', since: 8, options: [
      ['none', 'なし'], ['utc6', 'UTCの6時に集計'], ['jst6', '日本時間の6時に集計']] }] },
  python: { accepts: ['fastapi', 'uvicorn', 'app'], mount: 'linux' },
  node: { accepts: ['express', 'app'], in: ['request'], mount: 'linux', cfg: [power] },
  fastapi: { mount: 'python' },
  uvicorn: { in: ['request'], mount: 'python', cfg: [power] },
  express: { mount: 'node' },
  app: { out: ['request', 'data'], mount: 'runtime', cfg: [
    { key: 'check', label: '空欄の感想', since: 4, options: [['off', 'そのまま受ける'], ['on', '断る']] },
    { key: 'store', label: '感想を置く場所', since: 5, options: [['memory', 'メモリ'], ['db', 'データベース']] },
    { key: 'cache', label: '一覧の控え', since: 6, options: [['none', '持たない'], ['memory', 'アプリのメモリ'], ['redis', 'Redis']] },
    { key: 'cacheKey', label: '控えに付ける名前', since: 6, options: [['each', '見るたびに新しい名前'], ['photo', '写真ごとに同じ名前']] },
    { key: 'purge', label: '感想が増えたら、控えを', since: 6, options: [['off', 'そのまま残す'], ['on', '捨てる']] },
    { key: 'jobs', label: '見本作り', since: 7, options: [['now', 'その場で全部作る'], ['queue', '待ち行列に頼む'], ['table', 'データベースのジョブ表に書く']] }] },
  postgres: db,
  mysql: db,
  backup: { out: ['data'], mount: 'linux' },
  redis: { in: ['request'], mount: 'linux' },
  rabbit: { in: ['request'], mount: 'linux', cfg: [
    { key: 'keep', label: '受付票の置き場所', since: 7, options: [['memory', 'メモリだけ'], ['disk', 'ディスクにも残す']] }] },
  worker: { out: ['request', 'data'], mount: 'linux', cfg: [
    { key: 'photo', label: '写真の探し方', since: 14, options: [['path', '店のディスクの場所で探す'], ['object', '保管庫の番号で探す']] },
    { key: 'ack', label: '「終わりました」と言うのは', since: 7, options: [['before', '受付票を取ったとき'], ['after', '見本を保存したあと']] },
    { key: 'name', label: '見本に付ける名前', since: 7, options: [['new', '作るたびに新しい名前'], ['id', '原版と同じ番号']] }] },
  logs: { in: ['data'], mount: 'linux' },
  report: { in: ['request'], out: ['data', 'request'], mount: 'linux', cfg: [
    { key: 'src', label: '数える記録', since: 20, options: [['origin', '保管庫まで届いた分'], ['edge', '配信拠点が残した全部']] },
    { key: 'mode', label: '同じ日の報告がもうあるとき', since: 8, options: [['add', '数を足す'], ['replace', '書き直す']] }] },
  prometheus: { out: ['request'], in: ['request'], mount: 'linux', cfg: [
    { key: 'rule', label: '返事がないときの決まり', since: 9, options: [['none', '決めていない'], ['down', '2回続けて返事がなければ知らせる']] }] },
  grafana: { out: ['request'], mount: 'linux' },
  alertmanager: { in: ['request'], mount: 'linux', cfg: [
    { key: 'to', label: '知らせる相手', since: 9, options: [['none', '未設定'], ['phone', '店主の電話']] }] },
  fluent: { out: ['data'], mount: 'linux' },
  dockerfile: { out: ['data'], cfg: [
    { key: 'deps', label: '部品の版', since: 10, options: [['loose', 'おまかせ（そのとき新しいもの）'], ['pinned', '全部書いて固定']] }] },
  image: { in: ['data'], cfg: [
    { key: 'tag', label: '版の指定', since: 10, options: [['latest', 'latest（いちばん新しいもの）'], ['digest', '指紋で指定（sha256:7c1e…）']] }] },
  container: { out: ['request', 'data'], in: ['request'], mount: 'linux', cfg: [
    { key: 'vol', label: '感想と写真の置き場所', since: 10, options: [['layer', 'コンテナの中'], ['volume', 'コンテナの外のディスク']] },
    { key: 'boot', label: '起動の設定', since: 10, until: 11, options: [['hand', '毎回手で打つ'], ['written', '書き残した通りに起動']] },
    { key: 'batch', label: '朝の報告など、決まった時刻の仕事', since: 12, until: 13, options: [['on', 'する'], ['off', 'しない']] },
    { key: 'store', label: '感想を書く台帳', since: 13, until: 15, options: [['copy', '写してきた台帳'], ['main', '店にある本物の台帳']] },
    { key: 'photo', label: '写真の探し方', since: 14, options: [['path', '店のディスクの場所で探す'], ['object', '保管庫の番号で探す']] },
    { key: 'cache', label: '一覧の控え', since: 17, options: [['own', 'それぞれの機械のメモリ'], ['each', '共有の控えに、見るたび新しい名前で'], ['shared', '共有の控えに、写真ごとに同じ名前で']] }] },
  compose: { mount: 'linux' },
  pc: { accepts: ['git', 'local_llm'], machine: true },
  git: { out: ['data'], mount: 'pc' },
  github: { in: ['data'], out: ['request'], accepts: ['actions'], machine: true },
  actions: ci,
  jenkins: ci,
  cloudfront: { out: ['request'], in: ['request'], cfg: [
    { key: 'oac', label: 'OAC（配信元への署名）', since: 1, grant: true, options: [['off', 'OFF'], ['on', 'ON']] },
    { key: 'talk', label: '感想の一覧', since: 15, options: [['cache', '写真と同じく60秒控える'], ['pass', '控えずに受付へ届ける']] },
    { key: 'log', label: '見られた記録', since: 15, options: [['off', '残さない'], ['on', '保管庫の別の場所に残す']] }] },
  s3: { in: ['request'], out: ['request'], cfg: [
    { key: 'sync', label: '原版の写し方', since: 14, options: [['once', '一度だけ写す'], ['diff', '写したあとに増えた分も写す']] },
    { key: 'public', label: '公開', since: 1, grant: true, options: [['off', 'OFF'], ['on', 'ON']] },
    { key: 'policy', label: '読出しの許可', since: 1, grant: true, options: [
      ['none', 'なし'], ['this', 'この配信元だけ'], ['any', 'だれでも']] }] },
};

export const spec = (part) => SPEC[part] || {};

// 盤の上での一辺のマス数。線が集まる部品は大きい。つないだ数では変えない（線を引いただけで隣を押さないように）
const BIG = new Set(['container', 's3', 'disk']);
export const sizeOf = (part) => (BIG.has(part) ? 2 : 1);

// その注文の時点で見せる設定
export const cfgAt = (part, level) => (spec(part).cfg || []).filter((c) => c.since <= level && level <= (c.until || 99));

const MOUNT_HINT = {
  ec2: 'EC2に付けます',
  linux: 'Linuxの上に載せます', machine: '機械の上に載せます',
  pc: 'PCに載せます', python: 'Pythonの上に載せます', node: 'Node.jsの上に載せます', runtime: 'PythonかNode.jsの上に載せます',
};
export const mountHint = (part) => MOUNT_HINT[spec(part).mount] || '盤面に置きます';

export function defaults(part) {
  return Object.fromEntries((spec(part).cfg || []).map((c) => [c.key, c.options[0][0]]));
}
