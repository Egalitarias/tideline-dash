import * as THREE from 'three';

const NOISE = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }`;

// The river surface: depth colour, ripples, sun glitter, shore and rock foam, and land beyond.
export function createWater(stage, segs) {
  const color = (c) => ({ value: new THREE.Color(c) });
  const material = new THREE.ShaderMaterial({
    defines: { SEGS: segs.length, ROCKS: stage.rocks.length },
    uniforms: {
      uTime: { value: 0 },
      uHalf: { value: stage.halfWidth },
      uSegs: { value: segs.map((s) => new THREE.Vector4(s.a[0], s.a[1], s.dx, s.dz)) },
      uRocks: { value: stage.rocks.map((r) => new THREE.Vector3(...r)) },
      uShallow: color('#35c2b4'), uDeep: color('#123f6b'), uSky: color('#7fc4d8'),
      uSun: color('#ffe9b8'), uFoam: color('#eefcff'), uLand: color('#3d6b3a'),
      uSand: color('#c9ac72'), uFog: color('#14586e'),
    },
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      uniform float uTime, uHalf;
      uniform vec4 uSegs[SEGS];
      uniform vec3 uRocks[ROCKS];
      uniform vec3 uShallow, uDeep, uSky, uSun, uFoam, uLand, uSand, uFog;
      varying vec3 vWorld;
      ${NOISE}
      float waves(vec2 p) {
        return noise(p * 0.16 + vec2(uTime * 0.35, uTime * 0.2))
          + 0.5 * noise(p * 0.45 - vec2(uTime * 0.5, -uTime * 0.3))
          + 0.25 * noise(p * 1.2 + vec2(-uTime * 0.9, uTime * 0.7));
      }
      void main() {
        vec2 p = vWorld.xz;
        float dist = 1e5;
        for (int i = 0; i < SEGS; i++) {
          vec2 a = uSegs[i].xy, d = uSegs[i].zw;
          float t = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0);
          dist = min(dist, length(p - a - d * t));
        }
        float wobble = noise(p * 0.3) * 2.0 - 1.0;
        float shore = uHalf - dist + wobble; // positive in the water

        float h = waves(p);
        vec3 normal = normalize(vec3((h - waves(p + vec2(0.4, 0))) * 2.2, 1.0,
                                     (h - waves(p + vec2(0, 0.4))) * 2.2));
        vec3 view = normalize(cameraPosition - vWorld);
        vec3 sunDir = normalize(vec3(0.25, 0.75, 0.62));

        vec3 col = mix(uShallow, uDeep, smoothstep(0.0, uHalf * 0.75, shore + h - 1.0));
        col *= 0.8 + 0.25 * h;
        col = mix(col, uSky, pow(1.0 - max(dot(normal, view), 0.0), 3.0) * 0.7);
        float glint = max(dot(reflect(-sunDir, normal), view), 0.0);
        col += uSun * (pow(glint, 140.0) * 0.9 + pow(glint, 12.0) * 0.07);

        // foam: a wash line that breathes along the shore, and rings around rocks
        float lap = sin(shore * 2.4 + uTime * 2.2 + noise(p * 0.2) * 6.0);
        float foam = smoothstep(2.6, 0.2, shore) * smoothstep(0.1, 0.9, lap * 0.5 + noise(p * 1.6));
        for (int i = 0; i < ROCKS; i++) {
          float gap = length(p - uRocks[i].xy) - uRocks[i].z;
          foam = max(foam, smoothstep(2.0, 0.0, gap) * step(0.45, noise(p * 2.0 + vec2(0.0, uTime * 1.5))));
        }
        col = mix(col, uFoam, clamp(foam, 0.0, 1.0) * 0.85);

        vec3 ground = mix(uSand, uLand, smoothstep(2.0, 6.0, -shore)) * (0.85 + 0.3 * noise(p * 0.5));
        col = mix(col, ground, smoothstep(0.0, -0.6, shore));

        col = mix(col, uFog, smoothstep(90.0, 200.0, length(cameraPosition - vWorld)));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(500, 500).rotateX(-Math.PI / 2), material);
  return {
    mesh,
    update(time, x, z) {
      material.uniforms.uTime.value = time % 1000;
      mesh.position.set(x, 0, z);
    },
  };
}

const POINTS = 70, LIFE = 2.2, DROPS = 500;

// Foam trail that widens behind the stern, plus spray droplets.
export function createWake() {
  const group = new THREE.Group();

  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(POINTS * 3 * 3);
  const data = new Float32Array(POINTS * 3 * 2); // across (-1..1), strength
  const index = [];
  for (let i = 0; i < POINTS - 1; i++) {
    for (let j = 0; j < 2; j++) {
      const a = i * 3 + j, b = a + 3;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  geometry.setIndex(index);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('data', new THREE.BufferAttribute(data, 2));
  const ribbon = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `
      attribute vec2 data;
      varying vec2 vData, vPlane;
      void main() {
        vData = data;
        vPlane = position.xz;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vData, vPlane;
      ${NOISE}
      void main() {
        float churn = noise(vPlane * 0.9) * 0.55 + noise(vPlane * 2.6) * 0.45;
        float s = vData.y;
        float ragged = abs(vData.x) + (churn - 0.5) * 0.5;
        float arm = smoothstep(0.45, 0.8, ragged) * smoothstep(1.05, 0.8, ragged);
        float middle = (1.0 - smoothstep(0.1, 0.7, ragged)) * s * s;
        float alpha = (arm + middle) * sqrt(s) * smoothstep(0.65 - s * 0.4, 0.8, churn);
        gl_FragColor = vec4(0.93, 0.98, 1.0, clamp(alpha * 1.6, 0.0, 0.95));
      }`,
  }));
  ribbon.frustumCulled = false;
  group.add(ribbon);

  const dropPositions = new Float32Array(DROPS * 3).fill(-100);
  const dropGeometry = new THREE.BufferGeometry();
  dropGeometry.setAttribute('position', new THREE.BufferAttribute(dropPositions, 3));
  const spray = new THREE.Points(dropGeometry, new THREE.PointsMaterial({
    color: '#e8fbff', size: 0.35, transparent: true, opacity: 0.8, depthWrite: false,
  }));
  spray.frustumCulled = false;
  group.add(spray);
  const drops = Array.from({ length: DROPS }, () => ({ life: 0, vx: 0, vy: 0, vz: 0 }));
  let nextDrop = 0, owed = 0, timer = 0, trail = [];

  function emit(x, z, vx, vy, vz) {
    const i = nextDrop++ % DROPS;
    dropPositions.set([x, 0.3, z], i * 3);
    Object.assign(drops[i], { life: 1, vx, vy, vz });
  }

  return {
    group,
    reset() {
      trail = [];
      drops.forEach((d) => { d.life = 0; });
      dropPositions.fill(-100);
    },
    // s is the boat state; hit is 0..1 when it has just bumped into something
    update(dt, s, hit) {
      const fx = Math.sin(s.heading), fz = Math.cos(s.heading);
      const x = s.x - fx * 1.9, z = s.z - fz * 1.9;
      const speed = Math.hypot(s.vx, s.vz);
      const strength = Math.min(1, speed / 30) * (s.boosting ? 1.25 : 1);

      for (const p of trail) p.age += dt;
      trail = trail.filter((p) => p.age < LIFE);
      timer += dt;
      const head = { x, z, sx: fz, sz: -fx, age: 0, strength };
      if (timer >= 0.035 || !trail.length) {
        timer = 0;
        trail.unshift(head);
        if (trail.length > POINTS - 1) trail.pop();
      }
      const line = [head, ...trail];
      for (let i = 0; i < POINTS; i++) {
        const p = line[Math.min(i, line.length - 1)];
        const t = p.age / LIFE;
        const half = 0.8 + Math.sqrt(p.age) * (2.5 + p.strength * 3);
        const fade = i < line.length - 1 ? p.strength * (1 - t) : 0;
        for (let j = 0; j < 3; j++) {
          positions.set([p.x + p.sx * half * (j - 1), 0.06, p.z + p.sz * half * (j - 1)], (i * 3 + j) * 3);
          data.set([j - 1, fade], (i * 3 + j) * 2);
        }
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.data.needsUpdate = true;

      owed = speed > 8 ? owed + dt * speed * (s.boosting ? 5 : 2.5) : 0;
      for (; owed >= 1; owed--) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const out = 2 + Math.random() * 6, back = Math.random() * 6;
        emit(x + fz * side * 0.8, z - fx * side * 0.8,
          fz * side * out - fx * back, 3 + Math.random() * 6 * strength, -fx * side * out - fz * back);
      }
      if (hit > 0.15) {
        for (let i = 0; i < 60 * hit; i++) {
          const a = Math.random() * Math.PI * 2, out = 3 + Math.random() * 9;
          emit(s.x, s.z, Math.cos(a) * out, 5 + Math.random() * 8, Math.sin(a) * out);
        }
      }
      drops.forEach((d, i) => {
        if (d.life <= 0) return;
        d.life -= dt * 1.3;
        d.vy -= 22 * dt;
        dropPositions[i * 3] += d.vx * dt;
        dropPositions[i * 3 + 1] += d.vy * dt;
        dropPositions[i * 3 + 2] += d.vz * dt;
        if (d.life <= 0 || dropPositions[i * 3 + 1] < 0) {
          d.life = 0;
          dropPositions[i * 3 + 1] = -100;
        }
      });
      dropGeometry.attributes.position.needsUpdate = true;
    },
  };
}
