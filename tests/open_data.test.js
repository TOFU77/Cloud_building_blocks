import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const get = (n) => JSON.parse(readFileSync(new URL(`../docs/open-data/${n}.json`, import.meta.url), 'utf8')).records;

test('配布データが、いまの教材と一致する（ずれたら tools/open_data.py を実行）', () => {
  execFileSync('python', ['-X', 'utf8', 'tools/open_data.py', '--check'], { cwd: new URL('..', import.meta.url), stdio: 'pipe' });
});

test('配布データの番号は、すべて行き先がある', () => {
  const [orders, circuits, nodes, edges, checks, events, faults, parts, settings, costs] = ['orders', 'circuits', 'nodes', 'edges', 'checks', 'events', 'faults', 'parts', 'settings', 'migration_costs'].map(get);
  const set = (rows, ...ks) => { const s = new Set(rows.map((r) => ks.map((k) => r[k]).join('|'))); assert.equal(s.size, rows.length, ks.join()); return s; };
  const O = set(orders, 'order_id'), C = set(circuits, 'circuit_id'), N = set(nodes, 'circuit_id', 'node_id'), E = set(edges, 'circuit_id', 'edge_id'), P = set(parts, 'part_id'), V = set(settings, 'part_id', 'setting_key', 'option');
  set(faults, 'fault_id'); set(checks, 'circuit_id', 'check_no'); set(events, 'circuit_id', 'step');
  for (const o of orders) { if (o.previous_order_id) assert.ok(O.has(o.previous_order_id)); for (const p of o.introduced_part_ids || []) assert.ok(P.has(p), p); }
  for (const c of circuits) assert.ok(O.has(c.order_id) && ['reference', 'alternative'].includes(c.variant) === c.passed, c.circuit_id);
  for (const n of nodes) {
    assert.ok(C.has(n.circuit_id) && P.has(n.part_id) && (!n.host_node_id || N.has(`${n.circuit_id}|${n.host_node_id}`)));
    for (const s of n.settings || []) assert.ok(V.has([n.part_id, ...s.split('=')].join('|')), s);
  }
  for (const e of edges) for (const k of ['from_node_id', 'to_node_id']) assert.ok(N.has(`${e.circuit_id}|${e[k]}`));
  for (const r of [...checks.map((x) => [x.circuit_id, x.suspect_node_id]), ...events.map((x) => [x.circuit_id, x.node_id])]) assert.ok(C.has(r[0]) && (!r[1] || N.has(r.join('|'))));
  for (const v of events) for (const e of v.edge_ids || []) assert.ok(E.has(`${v.circuit_id}|${e}`));
  for (const f of faults) assert.ok(C.has(f.circuit_id) && O.has(f.order_id));
  // 故障を入れた回路は、構成例とどこかが違う
  const face = (c) => JSON.stringify([nodes, edges].map((rows) => rows.filter((r) => r.circuit_id === c).map(({ circuit_id, ...r }) => r)));
  for (const f of faults) assert.notEqual(face(f.circuit_id), face(`${f.order_id}-reference`), f.fault_id);
  for (const g of costs) assert.ok(O.has(g.order_id));
});
