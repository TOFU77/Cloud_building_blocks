// 進みぐあいを、この端末のブラウザだけに残す
const KEY = 'cloud-building-blocks:v4';
// 改名前の版で遊んだ人の記録も引き継ぐ
const OLD_KEY = 'aws-novice-blocks:v4';
// 応用編の番号を目的別に振り直した。前の番号で残した机と納品の記録を、同じ題の新しい番号へ移す
const MOVED = { EX02: 'EX03', EX03: 'EX06', EX04: 'EX05', EX05: 'EX08', EX06: 'EX07', EX07: 'EX10', EX08: 'EX11', EX10: 'EX02', EX11: 'EX17', EX12: 'EX04', EX14: 'EX12', EX15: 'EX14', EX16: 'EX15', EX17: 'EX16' };
const KEYED = ['boards', 'starts', 'delivered', 'tried', 'places', 'shelfW', 'models', 'byModel'];
export function renumber(d) {
  if (d.numbering === 2) return d;
  const to = (o) => MOVED[o] || o;
  const out = { ...d, order: to(d.order), numbering: 2 };
  for (const k of KEYED) if (d[k]) out[k] = Object.fromEntries(Object.entries(d[k]).map(([o, v]) => [to(o), v]));
  return out;
}
const blank = () => ({ numbering: 2, order: '01', boards: {}, starts: {}, delivered: {}, tried: {}, places: {}, noFold: false, folds: {}, shelfW: {}, models: {}, byModel: {}, lab: { on: false, variant: 'A', boards: {}, tested: {}, unit: 5 } });

export function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY));
    if (d && d.boards && d.lab) return { ...blank(), ...renumber(d) };
  } catch { /* 壊れた記録や保存禁止の端末では、最初から始める */ }
  return blank();
}
export function save(d) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); return true; } catch { return false; }
}
export const fresh = blank;
