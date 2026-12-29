export const check = (label, ok, got, fail) => ({ label, ok: !!ok, got, fail: ok ? null : fail || null });
export const show = (r) => (r.status ? `${r.status}` : '応答なし');
export const why = (symptom, where, part, id) => ({ symptom, where, part, id });
