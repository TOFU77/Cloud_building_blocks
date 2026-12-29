// 試験の記録から「今回の経路」を取り出す。描画には依存しない。
const NAMES = ['resolver', 'dns', 'ca'];

// 記録を、一回の用事ごとに区切る。最初の線に返事が戻ったら、次の頼みごとから新しい用事になる
export function errands(s, log) {
  const out = [];
  let g = null;
  log.forEach((e, k) => {
    const l = e.via.map((id) => s.links.find((x) => x.id === id)).find(Boolean);
    if (!g || (g.closed && l && !e.rev)) out.push((g = { from: k, to: k, first: null, closed: false }));
    g.to = k;
    if (!l || NAMES.includes(s.inst[l.to].part)) return;
    if (!e.rev) g.first ??= l.id;
    else if (l.id === g.first) g.closed = true;
  });
  return out;
}

const place = (s, e) => {
  if (e.at && s.inst[e.at]) return e.at;
  const l = e.via.map((id) => s.links.find((x) => x.id === id)).filter(Boolean).at(-1);
  return l ? l.to : null;
};
const failed = (e) => !e.ok && !e.soft;

// k は履歴で選んだ行。選んでいなければ、止まった用事か、全部の用事を見せる
export function pathOf(s, log, k = null) {
  const all = errands(s, log), bad = log.findIndex(failed);
  const g = k !== null ? all.find((x) => k >= x.from && k <= x.to) : bad >= 0 ? all.find((x) => bad >= x.from && bad <= x.to) : null;
  const mine = g ? log.slice(g.from, g.to + 1) : log;
  const parts = new Set(), links = new Set();
  for (const e of mine) {
    if (e.at && s.inst[e.at]) parts.add(e.at);
    for (const id of e.via) {
      const l = s.links.find((x) => x.id === id);
      if (l) { links.add(id); parts.add(l.from).add(l.to); }
    }
  }
  if (!g) return { parts, links, stop: null, end: null, note: '' };
  const stop = mine.find(failed), hit = mine.find((e) => /^HIT|控えがある/.test(e.text));
  const no = k !== null && log[k].soft && !log[k].ok ? log[k] : null;   // 断るのが正しい返事
  // 返事が戻り始める前に、いちばん奥まで届いた部品
  const back = mine.findIndex((e) => e.rev && !NAMES.includes(s.inst[s.links.find((l) => l.id === e.via[0])?.to]?.part));
  const deep = mine.slice(0, back < 0 ? undefined : back).filter((e) => !failed(e)).map((e) => place(s, e)).filter(Boolean).at(-1) || null;
  return { parts, links, stop: stop ? place(s, stop) : null, end: no ? place(s, no) : deep, note: stop ? '× ここで止まる' : no ? '× 断る（正しい返事）' : hit ? 'HIT 控えで返事' : '✓ ここまで' };
}
