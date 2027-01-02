// 線の見た目と言い方。引くときの端子は「通信」と「物」の2種類のままで、つなぐ相手から4種類に見分ける。試験の判定には使わない。
export const LOOKS = {
  request: { name: '頼む', text: '相手に頼んで、返事を待つ', since: '01' },
  data: { name: '読み書き', text: 'ファイルや記録の中身を扱う', since: '01' },
  queue: { name: '預ける', text: '仕事を置いたら、返事を待たずに先へ進む。預かった仕事の受け渡しも同じ線', since: '07' },
  cue: { name: '合図', text: '始めさせる、見張る、知らせる、許す。お客さんの用事そのものは流れない', since: '08' },
};
const BOX = ['rabbit', 'queue', 'mq'], CI = ['actions', 'jenkins', 'codebuild'];

// from と to は部品の種類
export function wireOf(kind, from, to) {
  const as = (look, verb) => ({ look, verb });
  if (kind === 'data') return as('data', 'を読み書きする');
  if (from === 'iam') return as('cue', 'を使う許しを出す');
  if (['prometheus', 'cloudwatch'].includes(from) && to !== 'alertmanager') return as('cue', 'を見張る');
  if (to === 'alertmanager' || CI.includes(to)) return as('cue', 'に知らせる');
  if (from === 'scaling') return as('cue', 'の台数を変える');
  if (from === 'app' && ['s3', 'ec2'].includes(to)) return as('request', 'へ写真を送る');
  if (to === 'cognito') return as('request', 'に本人確認を頼む');
  if (to === 'nat') return as('request', 'を通って外へ出る');
  if (['cron', 'schedule'].includes(from) || (from === 'ecs' && to === 'fargate')) return as('cue', 'を動かす');
  if (CI.includes(from) && to === 'container') return as('cue', 'の版を入れ替える');
  if (BOX.includes(from)) return as('queue', 'に仕事を渡す');
  if (BOX.includes(to)) return as('queue', ['worker', 'lambda'].includes(from) ? 'から仕事を受け取る' : 'に仕事を預ける');
  if (from === 's3' && to === 'lambda') return as('queue', 'に知らせる');
  return as('request', 'に頼む');
}
export const lineOf = (s, l) => wireOf(l.kind, s.inst[l.from].part, s.inst[l.to].part);
