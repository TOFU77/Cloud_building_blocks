// 進みぐあいを、この端末のブラウザだけに残す
const KEY = 'cloud-building-blocks:v4';
// 改名前の版で遊んだ人の記録も引き継ぐ
const OLD_KEY = 'aws-novice-blocks:v4';
const blank = () => ({ order: '01', boards: {}, starts: {}, delivered: {}, tried: {}, places: {}, noFold: false, folds: {}, shelfW: {}, models: {}, byModel: {}, lab: { on: false, variant: 'A', boards: {}, tested: {}, unit: 5 } });

export function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY));
    if (d && d.boards && d.lab) return { ...blank(), ...d };
  } catch { /* 壊れた記録や保存禁止の端末では、最初から始める */ }
  return blank();
}
export function save(d) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); return true; } catch { return false; }
}
export const fresh = blank;
