import test from 'node:test';
import assert from 'node:assert/strict';
import { stage1 } from '../src/course.js';
import { createState, step, nearest, TUNING } from '../src/sim.js';

const DT = 1 / 120;
const go = { throttle: 1, steer: 0, boost: false };

test('clock starts on first throttle', () => {
  const s = createState(stage1);
  step(s, { ...go, throttle: 0 }, DT);
  assert.equal(s.time, 0);
  step(s, go, DT);
  assert.ok(s.time > 0);
});

test('boat never leaves the channel', () => {
  const s = createState(stage1);
  for (let i = 0; i < 2400; i++) {
    step(s, { throttle: 1, steer: 1, boost: true }, DT);
    assert.ok(nearest(s.segs, s.x, s.z).dist <= stage1.halfWidth - TUNING.radius + 1e-6);
  }
});

test('boost drains while held', () => {
  const s = createState(stage1);
  for (let i = 0; i < 120; i++) step(s, { ...go, boost: true }, DT);
  assert.ok(s.boost < 0.6);
});

test('the course can be finished', () => {
  const s = createState(stage1);
  // simple autopilot: aim at the centre line a little way ahead
  for (let i = 0; i < 120 * 120 && !s.finished; i++) {
    const ahead = s.progress + 18;
    const seg = s.segs.findLast((g) => g.start <= ahead);
    const t = Math.min(1, (ahead - seg.start) / seg.length);
    const want = Math.atan2(seg.a[0] + seg.dx * t - s.x, seg.a[1] + seg.dz * t - s.z);
    const error = Math.atan2(Math.sin(want - s.heading), Math.cos(want - s.heading));
    step(s, { ...go, steer: Math.max(-1, Math.min(1, error * 3)) }, DT);
  }
  assert.ok(s.finished, `stuck at ${s.progress.toFixed(0)} of ${s.total.toFixed(0)}`);
  console.log(`autopilot time: ${s.time.toFixed(1)} s`);
});
