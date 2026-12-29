// 部品のふるまい。絵や説明は data/parts.json、ここには載せ方・端子・設定だけを書く。

// 端子の種類。色は画面側で決める
export const KINDS = {
  request: { name: '通信', verb: 'に頼む', phrase: '通信で頼む' },
  data: { name: '物', verb: 'を読み書きする', phrase: '中身を読み書きする' },
};

const SOFTWARE = ['nginx', 'apache', 'certbot', 'cert', 'cron', 'python', 'node', 'postgres', 'mysql', 'backup'];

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

export const SPEC = {
  webui: { out: ['request'], cfg: [
    { key: 'dns', label: '名前の控え', since: 2, options: [
      ['fresh', '空（新しい端末）'], ['stale', '旧い回答（残り240秒）']] }] },
  server: { in: ['request'], accepts: ['linux'], machine: true },
  ec2: { in: ['request'], accepts: ['linux'], machine: true },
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
  cron: { mount: 'linux', cfg: [
    { key: 'job', label: '60日ごとの仕事', since: 3, options: [
      ['none', 'なし'], ['renew', '証明書を更新'], ['both', '更新して読み直し']] }] },
  python: { accepts: ['fastapi', 'uvicorn', 'app'], mount: 'linux' },
  node: { accepts: ['express', 'app'], in: ['request'], mount: 'linux', cfg: [power] },
  fastapi: { mount: 'python' },
  uvicorn: { in: ['request'], mount: 'python', cfg: [power] },
  express: { mount: 'node' },
  app: { out: ['request'], mount: 'runtime', cfg: [
    { key: 'check', label: '空欄の感想', since: 4, options: [['off', 'そのまま受ける'], ['on', '断る']] },
    { key: 'store', label: '感想を置く場所', since: 5, options: [['memory', 'メモリ'], ['db', 'データベース']] }] },
  postgres: db,
  mysql: db,
  backup: { out: ['data'], mount: 'linux' },
  cloudfront: { out: ['request'], in: ['request'], cfg: [
    { key: 'oac', label: 'OAC（配信元への署名）', since: 1, grant: true, options: [['off', 'OFF'], ['on', 'ON']] }] },
  s3: { in: ['request'], cfg: [
    { key: 'public', label: '公開', since: 1, grant: true, options: [['off', 'OFF'], ['on', 'ON']] },
    { key: 'policy', label: '読出しの許可', since: 1, grant: true, options: [
      ['none', 'なし'], ['this', 'この配信元だけ'], ['any', 'だれでも']] }] },
};

export const spec = (part) => SPEC[part] || {};

const MOUNT_HINT = {
  linux: 'Linuxの上に載せます', machine: '機械の上に載せます',
  python: 'Pythonの上に載せます', node: 'Node.jsの上に載せます', runtime: 'PythonかNode.jsの上に載せます',
};
export const mountHint = (part) => MOUNT_HINT[spec(part).mount] || '盤面に置きます';

export function defaults(part) {
  return Object.fromEntries((spec(part).cfg || []).map((c) => [c.key, c.options[0][0]]));
}
