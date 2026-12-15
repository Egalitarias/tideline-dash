// Game rules with no rendering, so they can be tested in Node.
export const TUNING = {
  accel: 26, boostAccel: 52, reverseAccel: 12, drag: 0.8, turnRate: 2.2, grip: 3,
  boostDrain: 0.45, boostRefill: 0.15, radius: 1.6,
};

export function segments(path) {
  let start = 0;
  return path.slice(1).map((b, i) => {
    const a = path[i];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    const seg = { a, dx, dz, length, start };
    start += length;
    return seg;
  });
}

// Closest point on the centre line, and how far along the course it is.
export function nearest(segs, x, z) {
  let best;
  for (const s of segs) {
    const t = Math.max(0, Math.min(1, ((x - s.a[0]) * s.dx + (z - s.a[1]) * s.dz) / s.length ** 2));
    const px = s.a[0] + s.dx * t, pz = s.a[1] + s.dz * t;
    const dist = Math.hypot(x - px, z - pz);
    if (!best || dist < best.dist) best = { x: px, z: pz, dist, progress: s.start + s.length * t };
  }
  return best;
}

export function createState(stage) {
  const segs = segments(stage.path);
  const last = segs[segs.length - 1];
  return {
    stage, segs, total: last.start + last.length,
    x: stage.path[0][0], z: stage.path[0][1] + 4,
    vx: 0, vz: 0, heading: 0, speed: 0,
    boost: 1, boosting: false, time: 0, started: false, finished: false,
    progress: 0, hit: 0,
  };
}

// Remove the velocity heading into a surface; (nx, nz) points away from it.
function bounce(s, nx, nz) {
  const into = s.vx * nx + s.vz * nz;
  if (into >= 0) return;
  s.vx -= 1.4 * into * nx;
  s.vz -= 1.4 * into * nz;
  const keep = Math.max(0.4, 1 + into / 60); // harder hits cost more speed
  s.speed *= keep;
  s.hit = Math.min(1, -into / 30);
}

// input: { throttle: -1..1, steer: -1..1 (positive = left), boost: bool }
export function step(s, input, dt) {
  const T = TUNING;
  s.hit = 0;
  if (input.throttle) s.started = true;
  if (s.started && !s.finished) s.time += dt;
  const throttle = s.finished ? 0 : input.throttle;

  s.boosting = !s.finished && input.boost && throttle > 0 && s.boost > 0;
  s.boost = s.boosting
    ? Math.max(0, s.boost - T.boostDrain * dt)
    : Math.min(1, s.boost + (input.boost ? 0 : T.boostRefill * dt));

  const power = throttle > 0 ? (s.boosting ? T.boostAccel : T.accel) : T.reverseAccel;
  s.speed += (throttle * power - s.speed * T.drag) * dt;
  // a nearly stopped boat can still turn a little, so it can't get stuck
  const bite = 0.35 + 0.65 * Math.min(1, Math.abs(s.speed) / 10);
  s.heading += input.steer * T.turnRate * bite * dt;

  const grip = 1 - Math.exp(-T.grip * dt);
  s.vx += (Math.sin(s.heading) * s.speed - s.vx) * grip;
  s.vz += (Math.cos(s.heading) * s.speed - s.vz) * grip;
  s.x += s.vx * dt;
  s.z += s.vz * dt;

  for (const [rx, rz, r] of s.stage.rocks) {
    const dx = s.x - rx, dz = s.z - rz, d = Math.hypot(dx, dz), min = r + T.radius;
    if (d < min && d > 0) {
      s.x = rx + (dx / d) * min;
      s.z = rz + (dz / d) * min;
      bounce(s, dx / d, dz / d);
    }
  }

  const n = nearest(s.segs, s.x, s.z);
  const limit = s.stage.halfWidth - T.radius;
  if (n.dist > limit) {
    const nx = (n.x - s.x) / n.dist, nz = (n.z - s.z) / n.dist;
    s.x = n.x - nx * limit;
    s.z = n.z - nz * limit;
    bounce(s, nx, nz);
  }
  s.progress = n.progress;
  if (s.progress >= s.total - 8) s.finished = true;
  return s;
}
