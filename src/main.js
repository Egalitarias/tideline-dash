import * as THREE from 'three';
import { stage1 } from './course.js';
import { createState, step, nearest } from './sim.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#14586e');
scene.fog = new THREE.Fog('#14586e', 90, 200);
const camera = new THREE.PerspectiveCamera(55, 1, 1, 400);
scene.add(new THREE.HemisphereLight('#ffffff', '#1d5566', 2));
const sun = new THREE.DirectionalLight('#ffe3b0', 1.6);
sun.position.set(30, 60, -20);
scene.add(sun);

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1 ? 75 : 55; // keep both banks in view in portrait
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const mat = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });
function mesh(geometry, color, x = 0, y = 0, z = 0, parent = scene) {
  const m = new THREE.Mesh(geometry, mat(color));
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

let state = createState(stage1);
const { halfWidth, path, rocks } = stage1;

// Scenery: rocks, shore trees, wave flecks and the finish gate.
for (const [x, z, r] of rocks) mesh(new THREE.DodecahedronGeometry(r), '#8d8a80', x, 0.3, z);

let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let i = 0; i < 2600; i++) {
  const x = -100 + rand() * 200, z = -50 + rand() * 850;
  const d = nearest(state.segs, x, z).dist;
  if (d > halfWidth + 3) {
    const h = 3 + rand() * 4;
    mesh(new THREE.ConeGeometry(1.8, h, 6), rand() < 0.5 ? '#2f6b45' : '#3f8a4f', x, 1 + h / 2, z);
  }
}
// Banks: overlapping sand blocks just outside the channel edge.
for (const s of state.segs) {
  const nx = -s.dz / s.length, nz = s.dx / s.length;
  for (let d = 0; d <= s.length; d += 3) {
    for (const side of [-1, 1]) {
      const x = s.a[0] + (s.dx * d) / s.length + nx * side * (halfWidth + 2);
      const z = s.a[1] + (s.dz * d) / s.length + nz * side * (halfWidth + 2);
      if (nearest(state.segs, x, z).dist > halfWidth + 1) {
        mesh(new THREE.DodecahedronGeometry(2.2), '#d9bd82', x, -0.4, z);
      }
    }
  }
}
// Fill the gaps on the outside of bends.
for (const [px, pz] of path.slice(1, -1)) {
  for (let a = 0; a < Math.PI * 2; a += 3 / (halfWidth + 2)) {
    const x = px + Math.cos(a) * (halfWidth + 2), z = pz + Math.sin(a) * (halfWidth + 2);
    if (nearest(state.segs, x, z).dist > halfWidth + 1) {
      mesh(new THREE.DodecahedronGeometry(2.2), '#d9bd82', x, -0.4, z);
    }
  }
}
const flecks = [];
for (let i = 0; i < 700; i++) {
  const s = state.segs[Math.floor(rand() * state.segs.length)];
  const t = rand(), off = (rand() - 0.5) * halfWidth * 1.8;
  flecks.push(mesh(new THREE.BoxGeometry(1.4, 0.05, 0.18), '#4fa9bd',
    s.a[0] + s.dx * t + off, 0, s.a[1] + s.dz * t));
}
const [fx, fz] = path[path.length - 1];
const gateZ = fz - 8;
for (const side of [-1, 1]) mesh(new THREE.CylinderGeometry(0.8, 0.8, 9), '#e8573f', fx + side * halfWidth, 4, gateZ);
for (let i = 0; i < 16; i++) {
  mesh(new THREE.BoxGeometry(halfWidth / 8, 1.5, 0.6), i % 2 ? '#1b1b1b' : '#ffffff',
    fx - halfWidth + (i + 0.5) * (halfWidth / 8), 8, gateZ);
}

const boat = new THREE.Group();
scene.add(boat);
mesh(new THREE.BoxGeometry(2.2, 0.8, 3.2), '#f4f1e8', 0, 0.6, -0.4, boat);
const bow = mesh(new THREE.CylinderGeometry(0, 1.27, 1.8, 4, 1), '#e8573f', 0, 0.6, 2.1, boat);
bow.rotation.set(Math.PI / 2, Math.PI / 4, 0);
bow.scale.z = 0.5;
mesh(new THREE.BoxGeometry(1.4, 0.7, 1.2), '#23343b', 0, 1.3, -0.5, boat);

// Wake: a recycled pool of foam puffs.
const wake = Array.from({ length: 90 }, () => {
  const m = new THREE.Mesh(new THREE.CircleGeometry(0.7, 7),
    new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  scene.add(m);
  return { m, life: 0 };
});
let wakeNext = 0, wakeTimer = 0, shake = 0;

const keys = new Set();
const used = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyR'];
addEventListener('keydown', (e) => {
  if (used.includes(e.code)) e.preventDefault();
  if (e.code === 'KeyR') restart();
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const held = (...codes) => codes.some((c) => keys.has(c)) ? 1 : 0;

const $ = (id) => document.getElementById(id);

// Touch: track each finger separately, so a thumb can slide between buttons.
const fingers = new Map();
const buttons = [...document.querySelectorAll('[data-action]')];
const touching = (action) => [...fingers.values()].includes(action) ? 1 : 0;
const paint = () => buttons.forEach((b) => b.classList.toggle('on', !!touching(b.dataset.action)));
function track(e) {
  const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-action]');
  fingers.set(e.pointerId, under?.dataset.action);
  paint();
}
function release(e) {
  fingers.delete(e.pointerId);
  paint();
}
$('touch').addEventListener('pointerdown', track);
addEventListener('pointermove', (e) => { if (fingers.has(e.pointerId)) track(e); });
addEventListener('pointerup', release);
addEventListener('pointercancel', release);
addEventListener('blur', () => { fingers.clear(); paint(); });
addEventListener('contextmenu', (e) => e.preventDefault());
$('retry').addEventListener('click', () => restart());
let touchMode = false;
function useTouch() {
  touchMode = true;
  document.body.classList.add('touch');
}
if (matchMedia('(pointer: coarse)').matches) useTouch();
addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') useTouch(); });
const BEST = 'tideline-best-1';
let best = Number(localStorage.getItem(BEST)) || 0;
let saved = false;
function restart() {
  state = createState(stage1);
  saved = false;
  wake.forEach((w) => { w.life = 0; w.m.material.opacity = 0; });
  $('message').textContent = '';
}
$('stage').textContent = stage1.name;

function hud() {
  $('time').textContent = state.time.toFixed(2);
  $('best').textContent = best ? best.toFixed(2) : '--';
  $('speed').textContent = Math.round(Math.hypot(state.vx, state.vz) * 3.6);
  $('boost').style.width = `${state.boost * 100}%`;
  $('progress').style.width = `${Math.min(100, (state.progress / (state.total - 8)) * 100)}%`;
  if (state.finished && !saved) {
    saved = true;
    const record = !best || state.time < best;
    if (record) { best = state.time; localStorage.setItem(BEST, best); }
    $('message').textContent = `Finished in ${state.time.toFixed(2)} s${record ? ' - new best!' : ''}  (${touchMode ? '↻' : 'R'} to retry)`;
  } else if (!state.started) {
    $('message').textContent = touchMode ? 'Hold GO to start' : 'W to go · A/D steer · Shift boost · R restart';
  } else if (!state.finished) {
    $('message').textContent = '';
  }
}

const STEP = 1 / 120;
let previous = performance.now(), pending = 0;
renderer.setAnimationLoop((now) => {
  const dt = Math.max(0, Math.min(0.1, (now - previous) / 1000));
  previous = now;
  pending += dt;
  // on touch, BOOST also drives, so one thumb is enough
  const forward = held('KeyW', 'ArrowUp') || touching('go') || touching('boost');
  const back = held('KeyS', 'ArrowDown') || touching('reverse');
  const input = {
    throttle: forward - back,
    steer: (held('KeyA', 'ArrowLeft') || touching('left')) - (held('KeyD', 'ArrowRight') || touching('right')),
    boost: !!(held('ShiftLeft', 'ShiftRight') || touching('boost')),
  };
  while (pending >= STEP) {
    step(state, input, STEP);
    shake = Math.max(shake, state.hit);
    pending -= STEP;
  }

  boat.position.set(state.x, Math.sin(now / 250) * 0.12, state.z);
  boat.rotation.set(-Math.abs(state.speed) * 0.004, state.heading, -input.steer * Math.min(1, state.speed / 25) * 0.22, 'YXZ');

  wakeTimer += dt;
  if (wakeTimer > 0.03 && Math.abs(state.speed) > 4) {
    wakeTimer = 0;
    const w = wake[wakeNext++ % wake.length];
    w.life = 1;
    w.m.position.set(state.x - Math.sin(state.heading) * 2.2, 0.05, state.z - Math.cos(state.heading) * 2.2);
  }
  for (const w of wake) {
    w.life = Math.max(0, w.life - dt * 0.8);
    w.m.material.opacity = w.life * (state.boosting ? 0.85 : 0.5);
    w.m.scale.setScalar(1 + (1 - w.life) * 2.2);
  }
  for (let i = 0; i < flecks.length; i++) flecks[i].position.y = Math.sin(now / 500 + i) * 0.08;

  shake = Math.max(0, shake - dt * 3);
  camera.position.set(state.x + (Math.random() - 0.5) * shake * 2, 34, state.z - 24);
  camera.lookAt(state.x, 0, state.z + 10);
  hud();
  renderer.render(scene, camera);
});
