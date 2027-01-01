// いまの盤面を、AIにも人にも読める文に直す。描画には依存しない。
import { list, childrenOf } from './sim/board.js';
import { spec, cfgAt } from './sim/parts.js';
import { lineOf, LOOKS } from './sim/wires.js';
import { lang, tr } from './lang.js';

export const REQUEST = 'システムがどういう仕組みで動くのかを解説して下さい';

export function describe(s, { names, order }) {
  const en = lang === 'en', label = (i) => (en ? tr(names.get(i.part).label) + (i.tag ? ` (${tr(i.tag)})` : '') : names.get(i.part).label + (i.tag ? `（${i.tag}）` : ''));
  const parts = [];
  const walk = (i, depth) => {
    const cfg = cfgAt(i.part, order)
      .map((c) => `${tr(c.label)}${en ? ' = ' : '＝'}${tr(c.options.find((o) => o[0] === i.cfg[c.key])[1])}`);
    const idle = spec(i.part).mount && !i.host ? '［どこにも載っていない］' : '';
    const formal = tr(names.get(i.part).name);
    parts.push({ depth, text: `${label(i)}${formal !== tr(names.get(i.part).label) ? ` = ${formal}` : ''}${tr(idle)}${cfg.length ? tr('　設定：{0}').replace('{0}', () => cfg.join(en ? ', ' : '、')) : ''}` });
    childrenOf(s, i.id).forEach((c) => walk(c, depth + 1));
  };
  list(s).filter((i) => !i.host).forEach((i) => walk(i, 0));
  const wires = s.links.map((l) => `${label(s.inst[l.from])} → ${label(s.inst[l.to])}${en ? '  (' : '　（'}${tr(LOOKS[lineOf(s, l).look].name)}${en ? ': ' : '：'}${tr(`${label(s.inst[l.to])}${lineOf(s, l).verb}`)}${en ? ')' : '）'}`);
  return { parts, wires };
}
