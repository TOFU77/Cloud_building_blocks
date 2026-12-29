import test from 'node:test';
import assert from 'node:assert/strict';
import { lineOf, wireOf, LOOKS } from '../docs/js/sim/wires.js';
import { list } from '../docs/js/sim/board.js';
import { example, PLAY } from './helpers.js';

test('線は4種類に分かれ、説明を出す注文より前には現れない', () => {
  const seen = new Set();
  for (const o of PLAY) for (const alt of [false, true]) {
    const s = example(o, alt);
    for (const l of s.links) {
      const { look, verb } = lineOf(s, l);
      seen.add(look);
      assert.ok(verb && LOOKS[look].since <= o, `${o} ${l.from} ${l.to} ${look}`);
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(LOOKS).sort());
  assert.ok(list(example('07')).length);
});

test('制御の線、預ける線、頼む線を取り違えない', () => {
  const look = (a, b, k = 'request') => wireOf(k, a, b).look;
  for (const [a, b] of [['cron', 'report'], ['schedule', 'lambda'], ['ecs', 'fargate'], ['iam', 's3'], ['prometheus', 'server'], ['github', 'actions'], ['actions', 'container']]) assert.equal(look(a, b), 'cue', `${a} ${b}`);
  for (const [a, b] of [['app', 'rabbit'], ['worker', 'rabbit'], ['container', 'queue'], ['queue', 'lambda'], ['s3', 'lambda']]) assert.equal(look(a, b), 'queue', `${a} ${b}`);
  for (const [a, b] of [['webui', 'nginx'], ['container', 'rds'], ['api', 'lambda'], ['ecs', 'ecr'], ['actions', 'ecr']]) assert.equal(look(a, b), 'request', `${a} ${b}`);
  assert.equal(look('nginx', 'disk', 'data'), 'data');
});
