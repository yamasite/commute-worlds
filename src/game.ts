// Commute Worlds — commute across cultures (pixel 3D)
// Light Stardew-like: neighborhood, garden, commute combat, city travel, escape the rat race.

import * as THREE from 'three';
import { sfx } from './sfx';

type Face = 'up' | 'down' | 'left' | 'right';

const PX = 4;

interface City {
  name: string;
  sky: number;
  ground: number;
  path: number;
  walls: number[];
  roof: number;
  monsters: number[];
}

const CITIES: City[] = [
  { name: 'Tokyo', sky: 0x9ebed2, ground: 0x5f9c46, path: 0xc8b294, walls: [0xbeb6a8, 0x8999a5, 0x758797], roof: 0x3f4e6b, monsters: [0xff5d6c, 0xb07bff, 0x8a93a0] },
  { name: 'Metro USA', sky: 0xa9c8df, ground: 0x6aa04a, path: 0xbdb09a, walls: [0xb5a38f, 0x8498a8, 0x9daab5], roof: 0x6c4a3a, monsters: [0xf2c14e, 0xff5d6c, 0x59c7ff] },
  { name: 'Shanghai', sky: 0xa9c4d3, ground: 0x5f9c46, path: 0xc0b8a8, walls: [0xb7bdc4, 0x91a3ae, 0x708b9a], roof: 0x2e3a4a, monsters: [0xff9e3a, 0x59c7ff, 0xb07bff] },
];

// Scene layout (single source of truth). North = -z.
const LAYOUT = {
  work: { x: 16, z: 45 }, // the office — far south, off the road
  shop: { x: 16, z: 14 }, // buy freedom
  home: { x: 10, z: -16 }, // start / end
  station: { x: -16, z: -16 }, // travel to next city
  landmark: { x: 18, z: -26 }, // per-city icon (off the road)
  plots: [[12, -10], [14, -10], [16, -10]] as [number, number][],
  start: { x: 10, z: -12 },
};

type Transport = 'walk' | 'car' | 'taxi' | 'bus' | 'metro';
interface TransportCfg {
  emoji: string;
  speed: number;
  fare: number;
  timer: number; // seconds to arrive
  stamina: boolean; // walk
  rain: boolean; // walk weather
  obstacle: boolean; // drive: traffic hurts
  fareRate: number; // taxi meter per second
  crowd: number; // bus/metro passive stress per second
  jolt: number; // bus/metro periodic stress spike
  riding: boolean; // taxi/bus/metro: passenger (auto-pilot), not driver
}
const TRANSPORTS: Record<Transport, TransportCfg> = {
  walk: { emoji: '🚶', speed: 1.0, fare: 0, timer: 42, stamina: true, rain: true, obstacle: false, fareRate: 0, crowd: 0, jolt: 0, riding: false },
  car: { emoji: '🚗', speed: 1.3, fare: 0, timer: 30, stamina: false, rain: false, obstacle: true, fareRate: 0, crowd: 0, jolt: 0, riding: false },
  taxi: { emoji: '🚕', speed: 1.6, fare: 8, timer: 26, stamina: false, rain: false, obstacle: false, fareRate: 1.1, crowd: 0, jolt: 0, riding: true },
  bus: { emoji: '🚌', speed: 1.25, fare: 3, timer: 30, stamina: false, rain: false, obstacle: false, fareRate: 0, crowd: 2.2, jolt: 5, riding: true },
  metro: { emoji: '🚇', speed: 1.9, fare: 4, timer: 20, stamina: false, rain: false, obstacle: false, fareRate: 0, crowd: 2.6, jolt: 3.5, riding: true },
};

// Fixed routes (loops) for public transit. Board at the stop/station → … → work → … → back.
const ROUTES: Record<'bus' | 'metro', [number, number][]> = {
  bus: [
    [2, -12], [2, 24], [-8, 14], [-16, 14], [-24, 10], [-24, -16], [-16, -16], [2, -12],
  ],
  metro: [
    [-16, -16], [-2, -2], [-16, 14], [10, -16], [-16, -16],
  ],
};
// Waypoint indices that are stops (stations) where the vehicle dwells.
const STOPS: Record<'bus' | 'metro', number[]> = {
  bus: [1, 2, 5, 6],
  metro: [1, 3],
};

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  spin: number;
  grav: number;
}

let renderer: THREE.WebGLRenderer;
let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
let hemi: THREE.HemisphereLight;
let sun: THREE.DirectionalLight;
let sunMesh: THREE.Mesh;
let moonMesh: THREE.Mesh;
let markerGroup: THREE.Group;
let markerArrow: THREE.Mesh;
let markerRing: THREE.Mesh;
let workBeacon: THREE.Mesh;
let hubGroup: THREE.Group;
let playerGroup: THREE.Group;
let characterGroup: THREE.Group;
let vehicleGroup: THREE.Group | null = null;
let plotMeshes: { base: THREE.Group; plant: THREE.Group; state: 'empty' | 'planted' | 'grown'; plantedAt: number; x: number; z: number }[] = [];
let particles: Particle[] = [];

interface TrafficCar {
  mesh: THREE.Group;
  dir: number;
  speed: number;
  vel: number;
  mass: number;
  crashed?: boolean;
}
interface TrafficLight {
  red: THREE.Mesh;
  yellow: THREE.Mesh;
  green: THREE.Mesh;
  x: number;
  z: number;
  timer: number;
  phase: 'green' | 'yellow' | 'red';
}
interface PedLight {
  red: THREE.Mesh;
  green: THREE.Mesh;
  z: number;
}
interface Walker {
  mesh: THREE.Group;
  dir: number;
  speed: number;
}

let trafficCars: TrafficCar[] = [];
let trafficLights: TrafficLight[] = [];
let pedLights: PedLight[] = [];
let walkers: Walker[] = [];
let crossers: { mesh: THREE.Group; dir: number; z: number }[] = [];
interface TwoWheeler {
  mesh: THREE.Group;
  dir: number;
  speed: number;
}
let twoWheelers: TwoWheeler[] = [];
interface HCar {
  mesh: THREE.Group;
  dir: number; // 1 = east (+x), -1 = west (-x)
  speed: number;
}
let hCars: HCar[] = [];
interface Flung {
  mesh: THREE.Group;
  vx: number;
  vz: number;
  vy: number;
  spin: number;
}
let flung: Flung[] = [];
let police: THREE.Group | null = null;
let policeLights: THREE.Mesh[] = [];
let policeCollider: Collider | null = null;
let accidentTimer = 25;
let accidentClearTimer = 0;
let accidentPos: { x: number; z: number } | null = null;
let firePos: { x: number; z: number } | null = null;
let fireGlow: THREE.Sprite | null = null;
let fireTimer = 0;
let policeTarget: { x: number; z: number } | null = null;
let pedIncident: { pos: { x: number; z: number }; body: THREE.Group | null } | null = null;
let ambulance: THREE.Group | null = null;
let ambulancePhase: 'approach' | 'pickup' | 'leave' = 'approach';
let ambulanceLight: THREE.Mesh | null = null;
let ambulanceCollider: Collider | null = null;
let pickupTimer = 0;

interface Collider {
  x: number;
  z: number;
  hw: number;
  hd: number;
  dyn?: () => [number, number];
}
let colliders: Collider[] = [];

function solid(x: number, z: number, hw: number, hd: number): void {
  colliders.push({ x, z, hw, hd });
}

// Circle-vs-AABB collision with sliding resolution (2D, on the ground plane).
function resolveCollision(px: number, pz: number, r: number): [number, number] {
  let x = px;
  let z = pz;
  for (const c of colliders) {
    const p = c.dyn ? c.dyn() : [c.x, c.z];
    const closestX = Math.max(p[0] - c.hw, Math.min(x, p[0] + c.hw));
    const closestZ = Math.max(p[1] - c.hd, Math.min(z, p[1] + c.hd));
    const dx = x - closestX;
    const dz = z - closestZ;
    const d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        x = closestX + (dx / d) * r;
        z = closestZ + (dz / d) * r;
      } else {
        x = closestX + r;
      }
    }
  }
  return [x, z];
}

function playerRadius(): number {
  if (!commuting) return 0.45;
  if (transport === 'bus' || transport === 'metro') return 1.5;
  return 1.0; // car / taxi
}

// Radial-gradient glow textures (soft shader-style halos) for lamps, sun, moon.
const lightPools: THREE.MeshBasicMaterial[] = [];
const lampHeads: { core: THREE.Mesh; halo: THREE.Sprite }[] = [];
const carLights: THREE.Mesh[] = [];
let lampGlowTex: THREE.CanvasTexture;
let sunGlowTex: THREE.CanvasTexture;
let moonGlowTex: THREE.CanvasTexture;

function makeGlowTexture(inner: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

let city = 0;
let transport: Transport = 'walk';
let commuting = false;
let face: Face = 'down';
let keys = new Set<string>();
let money = 20;
let freedom = 0;
let hasFareCard = false;
let seeds = 4;
let wave = 0;
let stamina = 100;
let commuteTimer = 0;
let fareMeter = 0;
let rainy = false;
let routeIdx = 0;
let dwellTimer = 0;
let routeMarkers: THREE.Group | null = null;
let dayMinute = 8 * 60;
let honkCd = 0;
let dashCd = 0;
let dashTime = 0;
let dashVx = 0;
let dashVz = 0;
let shakeAmt = 0;
let escaped = false;
let message = '';
let messageT = 0;
let last = 0;
let started = false;
let lastSave = 0;
const music = new Audio('assets/music.mp3');
const SPEED = 8;
const CROSSWALKS = [-10, 0, 10];
const CONFETTI = [0xffd94a, 0xff9e3a, 0x59c7ff, 0xb07bff, 0x7fdc7a, 0xff6b7a];

const labelCache = new Map<string, THREE.Sprite>();

function say(m: string): void {
  message = m;
  messageT = 2.2;
}

const toonGradient = new THREE.DataTexture(new Uint8Array([64, 128, 220]), 3, 1, THREE.RedFormat);
toonGradient.minFilter = THREE.NearestFilter;
toonGradient.magFilter = THREE.NearestFilter;
toonGradient.needsUpdate = true;

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  const tm = mat as THREE.MeshToonMaterial;
  if (tm.isMeshToonMaterial) tm.gradientMap = toonGradient;
  return m;
}

function makeLabel(emoji: string): THREE.Sprite {
  let proto = labelCache.get(emoji);
  if (!proto) {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d')!;
    g.font = '46px serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(emoji, 32, 34);
    const tex = new THREE.CanvasTexture(c);
    tex.minFilter = THREE.LinearFilter;
    proto = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    proto.scale.set(2.4, 2.4, 1);
    labelCache.set(emoji, proto);
  }
  return proto.clone();
}

const NIGHT_SKY = new THREE.Color(0x0c1626);

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function applyDaylight(): void {
  const h = (dayMinute / 60) % 24;
  const sunrise = smoothstep(5, 7.5, h);
  const sunset = 1 - smoothstep(17, 20, h);
  const dl = Math.min(sunrise, sunset);
  const nearHorizon = dl < 0.35 ? 1 - dl / 0.35 : 0;
  const sky = new THREE.Color(CITIES[city].sky).lerp(NIGHT_SKY, 1 - dl);
  sky.lerp(new THREE.Color(0xff9a5c), nearHorizon * 0.5);
  if (commuting && rainy) sky.lerp(new THREE.Color(0x6a7a86), 0.6);
  scene.background = sky;
  (scene.fog as THREE.Fog).color.copy(sky);
  sun.intensity = Math.max(0.05, dl * 1.6);
  sun.color.set(0xfff2d0).lerp(new THREE.Color(0xffb36b), nearHorizon * 0.7);
  hemi.intensity = 0.3 + dl * 1.0;

  const dayT = (h - 6) / 12;
  sunMesh.position.set((dayT - 0.5) * 130, 28 + Math.sin(dayT * Math.PI) * 38, -80);
  sunMesh.visible = h >= 5.5 && h <= 19.5;
  moonMesh.position.set((0.5 - dayT) * 130, 28 + Math.sin(dayT * Math.PI) * 38, -80);
  moonMesh.visible = h < 5.5 || h > 19.5;

  // street lamps: off during the day, glowing at night
  const night = 1 - dl;
  const lampsOn = night > 0.35;
  for (const h of lampHeads) {
    h.core.visible = lampsOn;
    h.halo.visible = lampsOn;
  }
  for (const l of carLights) l.visible = lampsOn;
  for (const m of lightPools) m.opacity = lampsOn ? 0.06 + night * 0.55 : 0;
}

const SAVE_KEY = 'commute-worlds:v3';

function save(): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ money, freedom, seeds, wave, city, escaped, hasFareCard }));
  } catch {
    // storage unavailable
  }
}

function hasSave(): boolean {
  try {
    return !!localStorage.getItem(SAVE_KEY);
  } catch {
    return false;
  }
}

function loadSave(): boolean {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw);
    money = d.money ?? 20;
    freedom = d.freedom ?? 0;
    seeds = d.seeds ?? 4;
    wave = d.wave ?? 0;
    city = d.city ?? 0;
    escaped = d.escaped ?? false;
    hasFareCard = d.hasFareCard ?? false;
    return true;
  } catch {
    return false;
  }
}

interface NpcData {
  name: string;
  x: number;
  z: number;
  color: number;
  lines: string[];
}
interface Npc {
  mesh: THREE.Group;
  name: string;
  lines: string[];
  idx: number;
  x: number;
  z: number;
}

const NPC_DATA: NpcData[] = [
  { name: 'Mrs. Sato', x: -14, z: -14, color: 0xb56a8a, lines: ['The early train is always emptier.', 'I remember when this street was all trees.'] },
  { name: 'Bao', x: 18, z: 12, color: 0x6a8a5a, lines: ['Fresh veggies, straight from my brother\u2019s farm.', 'You look tired. Take care of yourself.'] },
  { name: 'Commuter', x: 10.25, z: -18, color: 0x4a7a8a, lines: ['One more day. We\u2019ve got this.', 'The clock never stops, does it?'] },
  { name: 'Kai', x: -18, z: 16, color: 0x8a5a8a, lines: ['Missed the bus again…', 'At least the walk is nice.'] },
  { name: 'Rosa', x: 14, z: 6, color: 0xd26a4a, lines: ['The metro is always packed.', 'I bring a book for the ride.'] },
];

let npcs: Npc[] = [];

function buildNpc(n: NpcData): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CapsuleGeometry(0.3, 0.5, 3, 7), new THREE.MeshToonMaterial({ color: n.color }), 0, 1.0, 0));
  g.add(mesh(new THREE.SphereGeometry(0.24, 8, 6), new THREE.MeshToonMaterial({ color: 0xe8b48c }), 0, 1.6, 0));
  return g;
}

function buildNpcs(): void {
  npcs = [];
  for (const n of NPC_DATA) {
    const g = buildNpc(n);
    g.position.set(n.x, 0, n.z);
    hubGroup.add(g);
    solid(n.x, n.z, 0.5, 0.5);
    npcs.push({ mesh: g, name: n.name, lines: n.lines, idx: 0, x: n.x, z: n.z });
  }
}

function talk(text: string): void {
  const el = document.getElementById('talk')!;
  el.querySelector('.talk')!.textContent = text;
  el.removeAttribute('hidden');
  setTimeout(() => el.setAttribute('hidden', ''), 3200);
}

// Per-city music: the SeedMusic model currently fails content moderation on new
// tracks, so we vary the shared lo-fi track's tempo/pitch per city as a stopgap.
const CITY_MUSIC_RATE = [1.0, 1.08, 0.94];
let currentMusicCity = -1;

function setMusic(): void {
  if (currentMusicCity === city) return;
  currentMusicCity = city;
  music.playbackRate = CITY_MUSIC_RATE[city];
  if (music.paused) void music.play().catch(() => {});
}

function newGame(): void {
  money = 20;
  freedom = 0;
  seeds = 4;
  wave = 0;
  city = 0;
  escaped = false;
  hasFareCard = false;
  transport = 'walk';
  applyDaylight();
  rebuildHub();
  playerGroup.position.set(LAYOUT.start.x, 0, LAYOUT.start.z);
  showCharacter();
  setMusic();
  document.getElementById('title')!.setAttribute('hidden', '');
  started = true;
  startCommute();
  save();
  try {
    if (!localStorage.getItem('commute-worlds:tutorial')) {
      document.getElementById('tutorial')!.removeAttribute('hidden');
      localStorage.setItem('commute-worlds:tutorial', '1');
    }
  } catch {
    // storage unavailable
  }
}

function continueGame(): void {
  if (!loadSave()) {
    newGame();
    return;
  }
  applyDaylight();
  rebuildHub();
  playerGroup.position.set(LAYOUT.start.x, 0, LAYOUT.start.z);
  showCharacter();
  setMusic();
  document.getElementById('title')!.setAttribute('hidden', '');
  started = true;
  startCommute();
}

export function startGame(): void {
  const app = document.getElementById('app')!;
  app.innerHTML = `
    <div id="hud"><span id="city">📍 Tokyo</span><span id="trans">🚶</span><span id="money">💰 20</span><div class="freedom"><span>🕊️</span><div class="bar"><i id="free"></i></div></div></div>
    <div id="danger"></div>
    <div id="comminfo"></div>
    <div id="goal"></div>
    <div id="dir"><span>▲</span><i id="dir-dist"></i></div>
    <div id="prompt"></div>
    <div id="tutorial" hidden><div class="panel"><h2>How to play</h2><ul>
      <li>🚶 Walk, drive, or ride to work — dodge the traffic.</li>
      <li>💼 Reach work to clock in and get paid.</li>
      <li>🌱 Plant &amp; harvest the garden for extra cash.</li>
      <li>🛒 Buy freedom until 🕊️ hits 100% to escape.</li>
    </ul><button id="tut-ok">Got it</button></div></div>
    <div id="msg"></div>
    <div id="talk" hidden><div class="talk"></div></div>
    <div id="title"><div class="panel"><h1>Commute Worlds</h1><p class="sub">A Perfect Commute</p><p class="lead">Walk, drive, or ride the metro across Tokyo, Metro USA, and Shanghai. Dodge the traffic, clock in, buy your freedom, escape the rat race.</p><p class="controls">Move: WASD / arrows &nbsp;·&nbsp; Interact: Space / E &nbsp;·&nbsp; Dash: Shift</p><button id="start">START</button><button id="continue" hidden>CONTINUE</button></div></div>`;

  renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setSize(Math.ceil(window.innerWidth / PX), Math.ceil(window.innerHeight / PX), false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.imageRendering = 'pixelated';
  app.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(CITIES[city].sky);
  scene.fog = new THREE.Fog(CITIES[city].sky, 30, 100);

  camera = new THREE.PerspectiveCamera(55, (window.innerWidth / PX) / (window.innerHeight / PX), 0.1, 240);

  hemi = new THREE.HemisphereLight(0xdff0ff, 0x3a3a2a, 1.25);
  scene.add(hemi);
  sun = new THREE.DirectionalLight(0xfff2d0, 1.6);
  sun.position.set(12, 24, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -44;
  sun.shadow.camera.right = 44;
  sun.shadow.camera.top = 44;
  sun.shadow.camera.bottom = -44;
  scene.add(sun);

  lampGlowTex = makeGlowTexture('rgba(255, 220, 150, 1)');
  sunGlowTex = makeGlowTexture('rgba(255, 235, 170, 1)');
  moonGlowTex = makeGlowTexture('rgba(200, 220, 245, 1)');

  sunMesh = new THREE.Mesh(new THREE.SphereGeometry(4, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffe08a, fog: false }));
  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunGlowTex, color: 0xffe6b0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  sunGlow.scale.set(22, 22, 1);
  sunMesh.add(sunGlow);
  scene.add(sunMesh);
  moonMesh = new THREE.Mesh(new THREE.SphereGeometry(2.6, 16, 12), new THREE.MeshBasicMaterial({ color: 0xd8e4f0, fog: false }));
  const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonGlowTex, color: 0xcfdcf0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  moonGlow.scale.set(13, 13, 1);
  moonMesh.add(moonGlow);
  scene.add(moonMesh);

  hubGroup = new THREE.Group();
  scene.add(hubGroup);

  markerGroup = new THREE.Group();
  markerRing = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.07, 8, 24), new THREE.MeshBasicMaterial({ color: 0xffd94a, transparent: true, opacity: 0.9, depthWrite: false }));
  markerRing.rotation.x = Math.PI / 2;
  markerRing.position.y = 0.12;
  markerGroup.add(markerRing);
  markerArrow = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.6, 6), new THREE.MeshBasicMaterial({ color: 0xffd94a, depthWrite: false }));
  markerArrow.rotation.x = Math.PI;
  markerArrow.position.y = 3.2;
  markerGroup.add(markerArrow);
  markerGroup.visible = false;
  scene.add(markerGroup);
  workBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.2, 22, 8), new THREE.MeshBasicMaterial({ color: 0x4fc3f7, transparent: true, opacity: 0.5, depthWrite: false }));
  workBeacon.position.set(LAYOUT.work.x, 11, LAYOUT.work.z);
  scene.add(workBeacon);

  rebuildHub();
  playerGroup = new THREE.Group();
  characterGroup = buildPlayer();
  playerGroup.add(characterGroup);
  scene.add(playerGroup);
  playerGroup.position.set(LAYOUT.start.x, 0, LAYOUT.start.z);
  document.getElementById('start')!.addEventListener('click', () => {
    sfx.unlock();
    newGame();
  });
  const contBtn = document.getElementById('continue') as HTMLButtonElement;
  if (hasSave()) contBtn.removeAttribute('hidden');
  contBtn.addEventListener('click', () => {
    sfx.unlock();
    continueGame();
  });
  document.getElementById('tut-ok')!.addEventListener('click', () => {
    document.getElementById('tutorial')!.setAttribute('hidden', '');
  });

  window.addEventListener('resize', () => {
    const w = Math.ceil(window.innerWidth / PX);
    const h = Math.ceil(window.innerHeight / PX);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  });
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    sfx.unlock();
    keys.add(e.key.toLowerCase());
    if (e.key.toLowerCase() === 'shift') dash();
    if (e.key === ' ' || e.key.toLowerCase() === 'e') interact();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  renderer.domElement.addEventListener('pointerdown', (e) => {
    void music.play().catch(() => {});
    sfx.unlock();
    const rw = renderer.domElement.width;
    const rh = renderer.domElement.height;
    const nx = (e.clientX / window.innerWidth) * rw;
    const ny = (e.clientY / window.innerHeight) * rh;
    const ndc = new THREE.Vector2((nx / rw) * 2 - 1, -(ny / rh) * 2 + 1);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, camera);
    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(ground, hit)) {
      const tx = hit.x;
      const tz = hit.z;
      if (nearInteract(tx, tz)) interact();
      else {
        face = Math.abs(tx - playerGroup.position.x) > Math.abs(tz - playerGroup.position.z) ? (tx > playerGroup.position.x ? 'right' : 'left') : tz > playerGroup.position.z ? 'down' : 'up';
        const [cx, cz] = resolveCollision(tx, tz, playerRadius());
        playerGroup.position.set(cx, 0, cz);
      }
    }
  });

  music.loop = true;
  music.volume = 0.35;
  last = performance.now();

  (window as unknown as { __cw?: unknown }).__cw = {
    commuting: () => commuting,
    city: () => city,
    transport: () => transport,
    started: () => started,
    npcs: () => npcs.length,
    colliders: () => colliders.length,
    collide(x: number, z: number) {
      const [cx, cz] = resolveCollision(x, z, 0.45);
      return [cx, cz];
    },
    teleport(x: number, z: number) {
      playerGroup.position.set(x, 0, z);
    },
    money: () => money,
    seeds: () => seeds,
    freedom: () => freedom,
    playerParts: () => playerGroup.children.length,
    plots: () => plotMeshes.map((p) => p.state),
    plant() {
      const p = plotMeshes.find((q) => q.state === 'empty');
      if (p && seeds > 0) {
        p.state = 'planted';
        p.plantedAt = performance.now();
        seeds -= 1;
        updatePlot(p);
      }
    },
    grow() {
      plotMeshes.forEach((p) => {
        if (p.state === 'planted') {
          p.state = 'grown';
          updatePlot(p);
        }
      });
    },
    harvest() {
      const p = plotMeshes.find((q) => q.state === 'grown');
      if (p) {
        p.state = 'empty';
        money += 12;
        updatePlot(p);
      }
    },
    travel() {
      nextCity();
    },
  };

  requestAnimationFrame(loop);
}

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------
function groundMat(c: number): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ color: c });
}

let asphaltTex: THREE.CanvasTexture | null = null;
let roadMat: THREE.MeshToonMaterial | null = null;
function roadMaterial(): THREE.MeshToonMaterial {
  if (!roadMat) {
    const cv = document.createElement('canvas');
    cv.width = 64;
    cv.height = 64;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#4a4f55';
    ctx.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 700; i++) {
      const v = 60 + Math.random() * 70;
      ctx.fillStyle = `rgba(${v | 0},${v | 0},${(v + 10) | 0},${0.2 + Math.random() * 0.35})`;
      ctx.fillRect(Math.random() * 64, Math.random() * 64, 1 + Math.random() * 1.6, 1 + Math.random() * 1.6);
    }
    asphaltTex = new THREE.CanvasTexture(cv);
    asphaltTex.wrapS = THREE.RepeatWrapping;
    asphaltTex.wrapT = THREE.RepeatWrapping;
    asphaltTex.repeat.set(4, 80);
    roadMat = new THREE.MeshToonMaterial({ color: 0xffffff, map: asphaltTex });
  }
  return roadMat;
}

function rebuildHub(): void {
  while (hubGroup.children.length) hubGroup.remove(hubGroup.children[0]);
  plotMeshes = [];
  colliders = [];
  lightPools.length = 0;
  lampHeads.length = 0;
  carLights.length = 0;
  police = null;
  policeLights = [];
  policeTarget = null;
  ambulance = null;
  ambulanceLight = null;
  pedIncident = null;
  flung = [];
  if (fireGlow) {
    scene.remove(fireGlow);
    fireGlow = null;
  }
  firePos = null;
  accidentPos = null;
  accidentClearTimer = 0;
  accidentTimer = 25;
  const c = CITIES[city];
  hubGroup.add(mesh(new THREE.PlaneGeometry(160, 120), groundMat(c.ground), 0, 0, 0).rotateX(-Math.PI / 2));
  // Street with curbs: 4-lane car road → bike lanes → raised sidewalks
  const roadLen = 120;
  hubGroup.add(mesh(new THREE.PlaneGeometry(14, roadLen), roadMaterial(), 0, 0.01, 0).rotateX(-Math.PI / 2));
  hubGroup.add(mesh(new THREE.BoxGeometry(2.0, 0.07, roadLen), groundMat(0x3f6b5a), -8, 0.035, 0));
  hubGroup.add(mesh(new THREE.BoxGeometry(2.0, 0.07, roadLen), groundMat(0x3f6b5a), 8, 0.035, 0));
  hubGroup.add(mesh(new THREE.BoxGeometry(2.5, 0.16, roadLen), groundMat(0xc8b294), -10.25, 0.08, 0));
  hubGroup.add(mesh(new THREE.BoxGeometry(2.5, 0.16, roadLen), groundMat(0xc8b294), 10.25, 0.08, 0));
  // lane markings: dashed center + lane dividers + solid edge lines
  for (let z = -58; z < 58; z += 4) {
    hubGroup.add(mesh(new THREE.PlaneGeometry(0.22, 2.0), groundMat(0xf0ead8), 0, 0.02, z).rotateX(-Math.PI / 2));
    hubGroup.add(mesh(new THREE.PlaneGeometry(0.22, 2.0), groundMat(0xf0ead8), -3.5, 0.02, z).rotateX(-Math.PI / 2));
    hubGroup.add(mesh(new THREE.PlaneGeometry(0.22, 2.0), groundMat(0xf0ead8), 3.5, 0.02, z).rotateX(-Math.PI / 2));
  }
  for (const ex of [-7, 7]) hubGroup.add(mesh(new THREE.PlaneGeometry(0.14, roadLen), groundMat(0xf0ead8), ex, 0.02, 0).rotateX(-Math.PI / 2));
  // lane direction arrows
  for (let z = -40; z <= 40; z += 20) {
    for (const [ax, adir] of [[-5.25, 1], [-1.75, 1], [1.75, -1], [5.25, -1]] as [number, number][]) {
      const arr = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.8, 3), new THREE.MeshBasicMaterial({ color: 0xf0ead8 }));
      arr.rotation.x = adir === 1 ? Math.PI / 2 : -Math.PI / 2;
      arr.position.set(ax, 0.03, z);
      hubGroup.add(arr);
    }
  }
  // (no parked vehicles — every car is in moving traffic)

  const wall = () => c.walls[Math.floor(Math.random() * c.walls.length)];
  buildBuilding(LAYOUT.work.x, LAYOUT.work.z, '💼', wall(), c.roof);
  buildBuilding(LAYOUT.shop.x, LAYOUT.shop.z, '🛒', wall(), c.roof);
  buildBuilding(LAYOUT.home.x, LAYOUT.home.z, '🏠', wall(), c.roof);
  buildBuilding(LAYOUT.station.x, LAYOUT.station.z, '🚉', 0x4a7a8a, 0x2e4a5a);

  for (const [x, z] of [[-20, 6], [20, 4], [-22, -14], [24, -16], [-6, -18], [-32, -20], [34, -18], [-36, 12], [36, 14], [28, 24], [-30, 24], [-14, -24], [14, -24]]) buildTree(x, z);
  buildLandmark();
  for (const [px, pz] of LAYOUT.plots) buildPlot(px, pz);
  buildCityscape();
  buildGroundDetails();
  buildStreetProps();
  buildNpcs();
  buildBusStops();
  buildTraffic();
}

function buildBuilding(x: number, z: number, emoji: string, wall: number, roof: number): void {
  const w = 5;
  const h = 5;
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(w, h, w), new THREE.MeshToonMaterial({ color: wall }), 0, h / 2, 0));
  g.add(mesh(new THREE.BoxGeometry(w + 0.8, 1.2, w + 0.8), new THREE.MeshToonMaterial({ color: roof }), 0, h + 0.4, 0));
  const door = mesh(new THREE.BoxGeometry(1, 1.6, 0.2), new THREE.MeshToonMaterial({ color: 0x5a3d28 }), 0, 0.8, w / 2 + 0.05);
  door.castShadow = false;
  g.add(door);
  const win = mesh(new THREE.BoxGeometry(0.8, 0.7, 0.15), new THREE.MeshToonMaterial({ color: 0xffe9a0, emissive: 0xffe9a0, emissiveIntensity: 0.4 }), w / 2 - 1.2, h / 2 + 0.4, w / 2 + 0.05);
  win.castShadow = false;
  g.add(win);
  const label = makeLabel(emoji);
  label.position.y = h + 2.2;
  g.add(label);
  g.position.set(x, 0, z);
  hubGroup.add(g);
  solid(x, z, 2.6, 2.6);
}

const lam = (c: number): THREE.MeshToonMaterial => new THREE.MeshToonMaterial({ color: c });

function buildStreetLamp(x: number, z: number): void {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.06, 0.08, 4.5, 6), lam(0x2b3238), 0, 2.25, 0));
  g.add(mesh(new THREE.BoxGeometry(1.0, 0.08, 0.08), lam(0x2b3238), 0.5, 4.4, 0));
  // lamp head: bright core + soft additive halo
  const core = mesh(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff4d0 }), 0.95, 4.3, 0);
  core.castShadow = false;
  g.add(core);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: lampGlowTex, color: 0xffd98a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.set(2.6, 2.6, 1);
  halo.position.set(0.95, 4.25, 0);
  g.add(halo);
  lampHeads.push({ core, halo });
  g.position.set(x, 0, z);
  hubGroup.add(g);
  solid(x, z, 0.25, 0.25);
  // light pool on the ground (brighter at night, dimmer by day)
  const poolMat = new THREE.MeshBasicMaterial({ map: lampGlowTex, color: 0xffd98a, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), poolMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(x, 0.06, z - 0.4);
  pool.castShadow = false;
  pool.receiveShadow = false;
  hubGroup.add(pool);
  lightPools.push(poolMat);
}

function buildCityBuilding(kind: 'house' | 'shop' | 'tower', x: number, z: number, w: number, h: number, d: number, wall: number, roof: number): void {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(w, h, d), lam(wall), 0, h / 2, 0));
  if (kind === 'house') {
    const pyr = mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.72, h * 0.6, 4), lam(roof), 0, h + h * 0.3, 0);
    pyr.rotation.y = Math.PI / 4;
    g.add(pyr);
    g.add(mesh(new THREE.BoxGeometry(0.55, 1.05, 0.1), lam(0x5a3d28), 0, 0.52, d / 2 + 0.05));
  } else if (kind === 'shop') {
    g.add(mesh(new THREE.BoxGeometry(w + 0.4, 0.5, d + 0.4), lam(roof), 0, h + 0.25, 0));
    for (let i = 0; i < 4; i++) {
      g.add(mesh(new THREE.BoxGeometry((w * 0.8) / 4, 0.1, 0.5), lam(i % 2 ? 0xf2c14e : 0xe05a3a), -w * 0.36 + i * ((w * 0.8) / 4) + (w * 0.8) / 8, h * 0.75, d / 2 + 0.2));
    }
    const storefront = mesh(new THREE.BoxGeometry(w * 0.65, h * 0.35, 0.1), new THREE.MeshToonMaterial({ color: 0xbfe8ff, emissive: 0xbfe8ff, emissiveIntensity: 0.4 }), 0, h * 0.5, d / 2 + 0.05);
    storefront.castShadow = false;
    g.add(storefront);
  } else {
    const winMat = new THREE.MeshToonMaterial({ color: 0xffe9a0, emissive: 0xffe9a0, emissiveIntensity: 0.35 });
    for (let wy = 1.4; wy < h - 0.4; wy += 1.9) {
      for (let wx = -w / 2 + 0.7; wx < w / 2 - 0.3; wx += 1.6) {
        const win = mesh(new THREE.BoxGeometry(0.45, 0.6, 0.1), winMat, wx, wy, d / 2 + 0.05);
        win.castShadow = false;
        g.add(win);
      }
    }
    g.add(mesh(new THREE.BoxGeometry(w + 0.4, 0.5, d + 0.4), lam(roof), 0, h + 0.25, 0));
  }
  g.position.set(x, 0, z);
  hubGroup.add(g);
  solid(x, z, w / 2 + 0.3, d / 2 + 0.3);
}

function buildCityscape(): void {
  const c = CITIES[city];
  // secondary road grid (a wider city)
  const vRoads = [-64, -52, -44, -28, 28, 44, 52, 64];
  const hRoads = [-50, -38, -26, 26, 38, 50];
  for (const rx of vRoads) {
    hubGroup.add(mesh(new THREE.BoxGeometry(5, 0.06, 120), roadMaterial(), rx, 0.03, 0));
    for (let z = -58; z < 58; z += 5) hubGroup.add(mesh(new THREE.PlaneGeometry(0.14, 2.0), groundMat(0xf0ead8), rx, 0.07, z).rotateX(-Math.PI / 2));
  }
  for (const rz of hRoads) {
    hubGroup.add(mesh(new THREE.BoxGeometry(160, 0.06, 5), roadMaterial(), 0, 0.03, rz));
    for (let x = -74; x < 74; x += 5) hubGroup.add(mesh(new THREE.PlaneGeometry(2.0, 0.14), groundMat(0xf0ead8), x, 0.07, rz).rotateX(-Math.PI / 2));
  }
  // street lamps along the main street and secondary roads
  for (let z = -48; z <= 48; z += 12) {
    buildStreetLamp(-10.25, z);
    buildStreetLamp(10.25, z);
  }
  for (const rx of vRoads) {
    for (let z = -44; z <= 44; z += 20) buildStreetLamp(rx + 3, z);
  }
  // varied buildings: downtown = towers + shops, residential = houses
  let placed = 0;
  let guard = 0;
  while (placed < 140 && guard < 1200) {
    guard++;
    const x = (Math.random() - 0.5) * 150;
    const z = (Math.random() - 0.5) * 110;
    if (Math.abs(x) < 12) continue; // main street (full length)
    if (Math.abs(x) < 22 && Math.abs(z) < 22) continue; // central downtown
    if (vRoads.some((r) => Math.abs(Math.abs(x) - r) < 4)) continue; // vertical roads
    if (hRoads.some((r) => Math.abs(Math.abs(z) - r) < 4)) continue; // horizontal roads
    const downtown = Math.abs(x) < 48 && Math.abs(z) < 48;
    const r = Math.random();
    const kind: 'house' | 'shop' | 'tower' = downtown ? (r < 0.5 ? 'tower' : r < 0.85 ? 'shop' : 'house') : (r < 0.55 ? 'house' : r < 0.8 ? 'tower' : 'shop');
    const h = kind === 'tower' ? (city === 2 ? 9 + Math.random() * 16 : 6 + Math.random() * 9) : kind === 'shop' ? 3 + Math.random() * 2 : 2.4 + Math.random() * 1.6;
    const w = kind === 'tower' ? 4 + Math.random() * 3 : kind === 'shop' ? 5 + Math.random() * 3 : 3.4 + Math.random() * 2;
    const wall = c.walls[Math.floor(Math.random() * c.walls.length)];
    buildCityBuilding(kind, x, z, w, h, w, wall, c.roof);
    placed++;
  }
}

function buildGroundDetails(): void {
  for (let i = 0; i < 130; i++) {
    const x = (Math.random() - 0.5) * 150;
    const z = (Math.random() - 0.5) * 110;
    if (Math.abs(x) < 12) continue; // keep the main street clear
    const r = Math.random();
    if (r < 0.55) {
      hubGroup.add(mesh(new THREE.ConeGeometry(0.14, 0.5, 4), new THREE.MeshToonMaterial({ color: 0x5a9a44 }), x, 0.25, z));
    } else if (r < 0.88) {
      const fc = [0xffd94a, 0xff9e7a, 0xb07bff, 0xff6b7a][Math.floor(Math.random() * 4)];
      hubGroup.add(mesh(new THREE.SphereGeometry(0.1, 6, 5), new THREE.MeshToonMaterial({ color: fc }), x, 0.14, z));
    } else {
      hubGroup.add(mesh(new THREE.SphereGeometry(0.4, 6, 5), new THREE.MeshToonMaterial({ color: 0x3f7a3a }), x, 0.4, z));
    }
  }
}

function buildStreetProps(): void {
  for (const [x, z] of [[-10.25, -4], [10.25, 6], [-10.25, 16], [10.25, -14]]) {
    const g = new THREE.Group();
    g.add(mesh(new THREE.BoxGeometry(1.4, 0.12, 0.5), new THREE.MeshToonMaterial({ color: 0x6b4a2f }), 0, 0.5, 0));
    for (const bx of [-0.6, 0.6]) g.add(mesh(new THREE.BoxGeometry(0.1, 0.5, 0.4), new THREE.MeshToonMaterial({ color: 0x3a2a1a }), bx, 0.25, 0));
    g.position.set(x, 0, z);
    hubGroup.add(g);
    solid(x, z, 0.8, 0.35);
  }
  for (const [x, z] of [[-10.25, 10], [10.25, 18]]) {
    const g = new THREE.Group();
    g.add(mesh(new THREE.BoxGeometry(1, 0.5, 1), new THREE.MeshToonMaterial({ color: 0x8a6a46 }), 0, 0.25, 0));
    g.add(mesh(new THREE.SphereGeometry(0.35, 6, 5), new THREE.MeshToonMaterial({ color: 0x3f7a3a }), 0, 0.75, 0));
    g.position.set(x, 0, z);
    hubGroup.add(g);
    solid(x, z, 0.6, 0.6);
  }
  for (const [x, z] of [[10.25, -6], [-10.25, 12]]) {
    const g = new THREE.Group();
    for (const px of [-0.8, 0.8]) g.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6), new THREE.MeshToonMaterial({ color: 0x2b3238 }), px, 1.1, 0));
    g.add(mesh(new THREE.BoxGeometry(2, 0.15, 1.2), new THREE.MeshToonMaterial({ color: 0x3a7a8a }), 0, 2.2, 0));
    g.position.set(x, 0, z);
    hubGroup.add(g);
    solid(x, z, 1.2, 0.7);
  }
}

function buildTree(x: number, z: number): void {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.25, 0.35, 1.6, 5), new THREE.MeshToonMaterial({ color: 0x6b4a2f }), 0, 0.8, 0));
  g.add(mesh(new THREE.IcosahedronGeometry(1.2, 0), new THREE.MeshToonMaterial({ color: 0x3f7a3a }), 0, 2.4, 0));
  g.position.set(x, 0, z);
  hubGroup.add(g);
  solid(x, z, 0.45, 0.45);
}

type VehicleKind = 'sedan' | 'hatch' | 'suv' | 'truck' | 'sports' | 'taxi' | 'van' | 'pickup';
const VEHICLE_MASS: Record<VehicleKind, number> = {
  sedan: 1.2, hatch: 1.1, suv: 1.8, truck: 2.5, sports: 1.0, taxi: 1.2, van: 1.7, pickup: 1.9,
};

function addWheel(g: THREE.Group, wx: number, wz: number): void {
  const w = mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 8), new THREE.MeshToonMaterial({ color: 0x111318 }), wx, 0.3, wz);
  w.rotation.z = Math.PI / 2;
  g.add(w);
}

function buildVehicle(kind: VehicleKind, x: number, z: number, color: number): THREE.Group {
  const g = new THREE.Group();
  const body = (w: number, h: number, d: number, y: number, zz = 0, c = color) =>
    g.add(mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshToonMaterial({ color: c }), 0, y, zz));
  const cab = (w: number, h: number, d: number, y: number, zz: number) =>
    g.add(mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshToonMaterial({ color: 0x22303a }), 0, y, zz));

  if (kind === 'truck') {
    cab(1.7, 1.0, 1.3, 0.8, -1.7);
    body(1.9, 1.5, 3.0, 1.25, 0.7, 0x9aa4ae);
    for (const wz of [-1.6, 1.4, 1.8]) for (const wx of [-0.7, 0.7]) addWheel(g, wx, wz);
  } else if (kind === 'suv') {
    body(1.8, 1.0, 3.4, 0.8);
    cab(1.6, 0.75, 2.0, 1.45, 0);
    for (const wz of [-1.15, 1.15]) for (const wx of [-0.7, 0.7]) addWheel(g, wx, wz);
  } else if (kind === 'hatch') {
    body(1.7, 0.85, 2.6, 0.7);
    cab(1.5, 0.7, 1.8, 1.2, 0.15);
    for (const wz of [-1.0, 1.0]) for (const wx of [-0.65, 0.65]) addWheel(g, wx, wz);
  } else if (kind === 'sports') {
    body(1.8, 0.55, 3.4, 0.5);
    cab(1.4, 0.5, 1.2, 0.95, -0.5);
    for (const wz of [-1.15, 1.15]) for (const wx of [-0.7, 0.7]) addWheel(g, wx, wz);
  } else if (kind === 'van') {
    body(1.8, 1.5, 3.4, 1.0);
    for (const wz of [-1.2, 1.2]) for (const wx of [-0.7, 0.7]) addWheel(g, wx, wz);
  } else if (kind === 'pickup') {
    cab(1.6, 0.9, 1.3, 0.8, -1.0);
    body(1.7, 0.5, 2.0, 0.75, 1.0, 0x8a6a46);
    for (const wz of [-1.2, 1.2]) for (const wx of [-0.7, 0.7]) addWheel(g, wx, wz);
  } else {
    // sedan (default) and taxi
    body(1.7, 0.9, 3.2, 0.7);
    cab(1.4, 0.6, 1.5, 1.25, -0.3);
    for (const wz of [-1.1, 1.1]) for (const wx of [-0.65, 0.65]) addWheel(g, wx, wz);
    if (kind === 'taxi') {
      g.add(mesh(new THREE.BoxGeometry(0.7, 0.25, 0.3), new THREE.MeshToonMaterial({ color: 0xffe9a0, emissive: 0xffe9a0, emissiveIntensity: 0.6 }), 0, 1.75, 0.2));
    }
  }
  // headlights (front) + taillights (rear)
  const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff4c0 });
  const tlMat = new THREE.MeshBasicMaterial({ color: 0xff3b4d });
  for (const hx of [-0.55, 0.55]) {
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 5), hlMat);
    hl.position.set(hx, 0.6, -1.7);
    hl.castShadow = false;
    g.add(hl);
    carLights.push(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.05), tlMat);
    tl.position.set(hx, 0.6, 1.7);
    tl.castShadow = false;
    g.add(tl);
    carLights.push(tl);
  }
  g.position.set(x, 0, z);
  return g;
}

function buildWalker(color = 0x6a7c8a): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CapsuleGeometry(0.22, 0.4, 3, 6), new THREE.MeshToonMaterial({ color }), 0, 0.9, 0));
  g.add(mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshToonMaterial({ color: 0xe0b28a }), 0, 1.55, 0));
  return g;
}

function buildBicycle(): THREE.Group {
  const g = new THREE.Group();
  for (const wz of [-0.5, 0.5]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 8), new THREE.MeshToonMaterial({ color: 0x111318 }));
    w.rotation.z = Math.PI / 2;
    w.position.set(0, 0.3, wz);
    g.add(w);
  }
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.4, 0.9), new THREE.MeshToonMaterial({ color: 0x2f7a5e }));
  frame.position.set(0, 0.55, 0);
  frame.rotation.x = 0.45;
  g.add(frame);
  g.add(mesh(new THREE.BoxGeometry(0.42, 0.04, 0.04), new THREE.MeshToonMaterial({ color: 0x2f7a5e }), 0, 0.85, 0.1));
  g.add(mesh(new THREE.CapsuleGeometry(0.17, 0.28, 3, 6), new THREE.MeshToonMaterial({ color: 0x4a7a8a }), 0, 0.85, -0.05));
  g.add(mesh(new THREE.SphereGeometry(0.17, 8, 6), new THREE.MeshToonMaterial({ color: 0xe0b28a }), 0, 1.08, -0.05));
  return g;
}

function buildMotorcycle(): THREE.Group {
  const g = new THREE.Group();
  for (const wz of [-0.55, 0.55]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 8), new THREE.MeshToonMaterial({ color: 0x111318 }));
    w.rotation.z = Math.PI / 2;
    w.position.set(0, 0.34, wz);
    g.add(w);
  }
  g.add(mesh(new THREE.BoxGeometry(0.4, 0.5, 1.2), new THREE.MeshToonMaterial({ color: 0x8a4b3a }), 0, 0.65, 0));
  g.add(mesh(new THREE.CapsuleGeometry(0.17, 0.28, 3, 6), new THREE.MeshToonMaterial({ color: 0x2e3a4a }), 0, 0.95, -0.05));
  g.add(mesh(new THREE.SphereGeometry(0.17, 8, 6), new THREE.MeshToonMaterial({ color: 0xe0b28a }), 0, 1.15, -0.05));
  return g;
}

function buildSign(x: number, z: number, kind: 'stop' | 'cross'): void {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6), new THREE.MeshToonMaterial({ color: 0x2b3238 }), 0, 1.1, 0));
  const color = kind === 'stop' ? 0xd23a2a : 0xf2c14e;
  const shape = kind === 'stop' ? new THREE.BoxGeometry(0.7, 0.7, 0.08) : new THREE.BoxGeometry(0.6, 0.6, 0.08);
  g.add(mesh(shape, new THREE.MeshToonMaterial({ color }), 0, 2.1, 0));
  g.position.set(x, 0, z);
  hubGroup.add(g);
}

function buildBusStop(x: number, z: number): void {
  const g = new THREE.Group();
  for (const px of [-1.0, 1.0]) {
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), lam(0x2b3238), px, 1.2, 0));
  }
  g.add(mesh(new THREE.BoxGeometry(2.6, 0.16, 1.6), lam(0x3a7a8a), 0, 2.4, 0));
  g.add(mesh(new THREE.BoxGeometry(1.6, 0.12, 0.5), lam(0x6b4a2f), 0, 0.5, 0.3));
  g.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6), lam(0x2b3238), 2.2, 1.1, 0));
  g.add(mesh(new THREE.BoxGeometry(0.6, 0.7, 0.08), lam(0x2e8a5a), 2.2, 1.8, 0));
  g.position.set(x, 0, z);
  hubGroup.add(g);
  solid(x, z, 1.6, 0.9);
}

function buildBusStops(): void {
  const route = ROUTES.bus;
  for (const i of [...STOPS.bus, 0]) {
    const [x, z] = route[i];
    buildBusStop(x >= 0 ? 10.25 : -10.25, z);
  }
}

function buildTraffic(): void {
  trafficCars = [];
  trafficLights = [];
  walkers = [];
  const carColors = [0x8a4b3a, 0x2e6f8e, 0xd2c14e, 0x3a8a6a, 0xb0573a, 0x4a7a8a];

  // crosswalks (zebra stripes) at multiple points
  for (const z of CROSSWALKS) {
    for (let x = -6.5; x <= 6.5; x += 1) {
      hubGroup.add(mesh(new THREE.BoxGeometry(0.7, 0.02, 0.5), new THREE.MeshToonMaterial({ color: 0xe8e3d4 }), x, 0.045, z));
    }
  }
  // stop lines before each crosswalk
  for (const z of CROSSWALKS) {
    hubGroup.add(mesh(new THREE.PlaneGeometry(13, 0.4), new THREE.MeshToonMaterial({ color: 0xf0ead8 }), 0, 0.02, z - 1.6).rotateX(-Math.PI / 2));
    hubGroup.add(mesh(new THREE.PlaneGeometry(13, 0.4), new THREE.MeshToonMaterial({ color: 0xf0ead8 }), 0, 0.02, z + 1.6).rotateX(-Math.PI / 2));
  }
  // traffic lights at every vertical-road × horizontal-road intersection, plus main-street crosswalks
  const vRoadsL = [0, -28, 28, -44, 44, -52, 52];
  const hRoadsL = [-50, -38, -26, 26, 38, 50];
  const lightPts: [number, number][] = [];
  for (const x of vRoadsL) for (const z of hRoadsL) lightPts.push([x, z]);
  for (const z of CROSSWALKS) lightPts.push([0, z]);
  for (const [lx, lz] of lightPts) {
    const poleX = lx === 0 ? 9 : lx + 2.6;
    const pole = new THREE.Group();
    pole.add(mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.6, 6), new THREE.MeshToonMaterial({ color: 0x2b3238 }), 0, 2.3, 0));
    pole.add(mesh(new THREE.BoxGeometry(0.62, 1.5, 0.4), new THREE.MeshToonMaterial({ color: 0x1b2230 }), 0, 4.1, 0));
    const mk = (y: number) => {
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), new THREE.MeshBasicMaterial({ color: 0x222222 }));
      l.position.set(0, y, 0.21);
      l.castShadow = false;
      pole.add(l);
      return l;
    };
    const red = mk(4.55);
    const yellow = mk(4.1);
    const green = mk(3.65);
    pole.position.set(poleX, 0, lz);
    hubGroup.add(pole);
    trafficLights.push({ red, yellow, green, x: lx, z: lz, timer: Math.random() * 8, phase: 'green' });
  }
  // pedestrian signals at crosswalk corners (walk when cars are stopped)
  pedLights = [];
  for (const z of CROSSWALKS) {
    for (const x of [-9, 9]) {
      const pole = new THREE.Group();
      pole.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6), new THREE.MeshToonMaterial({ color: 0x2b3238 }), 0, 1.3, 0));
      pole.add(mesh(new THREE.BoxGeometry(0.34, 0.72, 0.26), new THREE.MeshToonMaterial({ color: 0x1b2230 }), 0, 2.35, 0));
      const mk = (y: number) => {
        const l = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0x222222 }));
        l.position.set(0, y, 0.14);
        l.castShadow = false;
        pole.add(l);
        return l;
      };
      const red = mk(2.5);
      const green = mk(2.2);
      pole.position.set(x, 0, z);
      hubGroup.add(pole);
      pedLights.push({ red, green, z });
    }
  }

  // moving cars (right-hand traffic: east lane north, west lane south)
  const kinds: VehicleKind[] = ['sedan', 'hatch', 'suv', 'truck', 'sports', 'taxi', 'van', 'pickup'];
  // distribute cars across the main street (4 lanes) + secondary vertical roads
  const roads = [0, -28, 28, -44, 44, -52, 52];
  let spawned = 0;
  for (let ri = 0; ri < roads.length; ri++) {
    const roadX = roads[ri];
    const lanes = roadX === 0 ? [-5.25, -1.75, 1.75, 5.25] : [roadX - 1.4, roadX + 1.4];
    for (let j = 0; j < lanes.length; j++) {
      const laneX = lanes[j];
      const dir = laneX < roadX ? 1 : -1;
      const car = buildVehicle(kinds[spawned % kinds.length], laneX, -45 + ((j * 9 + ri * 7) % 40) + Math.random() * 4, carColors[spawned % carColors.length]);
      if (dir === 1) car.rotation.y = Math.PI;
      hubGroup.add(car);
      colliders.push({ x: laneX, z: 0, hw: 0.9, hd: 1.7, dyn: () => [car.position.x, car.position.z] });
      trafficCars.push({ mesh: car, dir, speed: 9 + Math.random() * 4, vel: 0, mass: VEHICLE_MASS[kinds[spawned % kinds.length]] });
      spawned++;
    }
  }

  // pedestrians — a livelier crowd on the sidewalks
  const walkerColors = [0x6a7c8a, 0xb56a8a, 0x6a8a5a, 0x4a7a8a, 0x8a6a46, 0x7a5a8a, 0x5a8a7a, 0x9a6a4a, 0x3a7a8a, 0xa06a5a];
  for (let i = 0; i < 24; i++) {
    const side = i % 2 === 0 ? -10.25 : 10.25;
    const dir = i % 3 === 0 ? 1 : -1;
    const p = buildWalker(walkerColors[i % walkerColors.length]);
    p.position.set(side, 0, -40 + i * 3.4);
    hubGroup.add(p);
    walkers.push({ mesh: p, dir, speed: 0.9 + Math.random() * 0.9 });
  }

  // pedestrians crossing at crosswalks (can be struck by cars)
  crossers = [];
  const crossZs = CROSSWALKS;
  for (let i = 0; i < 12; i++) {
    const z = crossZs[i % crossZs.length];
    const c = buildWalker([0x8a5a8a, 0x5a8a7a, 0x9a6a4a, 0x6a8a5a, 0x4a7a8a, 0xb56a8a][i % 6]);
    c.position.set(i % 2 === 0 ? -6 : 6, 0, z);
    hubGroup.add(c);
    crossers.push({ mesh: c, dir: i % 2 === 0 ? 1 : -1, z });
  }

  // bicycles in the bike lanes + motorcycles
  twoWheelers = [];
  for (let i = 0; i < 4; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    const laneX = dir === 1 ? -8 : 8;
    const b = buildBicycle();
    b.position.set(laneX, 0, -40 + i * 20);
    if (dir === 1) b.rotation.y = Math.PI;
    hubGroup.add(b);
    twoWheelers.push({ mesh: b, dir, speed: 3 + Math.random() });
    colliders.push({ x: laneX, z: 0, hw: 0.35, hd: 1.0, dyn: () => [b.position.x, b.position.z] });
  }
  for (let i = 0; i < 3; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    const laneX = dir === 1 ? -8 : 8;
    const m = buildMotorcycle();
    m.position.set(laneX, 0, -30 + i * 25);
    if (dir === 1) m.rotation.y = Math.PI;
    hubGroup.add(m);
    twoWheelers.push({ mesh: m, dir, speed: 6 + Math.random() * 2 });
    colliders.push({ x: laneX, z: 0, hw: 0.4, hd: 1.3, dyn: () => [m.position.x, m.position.z] });
  }

  // cross-traffic: east-west cars on the horizontal roads (crossings)
  hCars = [];
  const hRoads = [-50, -38, -26, 26, 38, 50];
  for (let i = 0; i < hRoads.length; i++) {
    const z = hRoads[i];
    const dir = i % 2 === 0 ? 1 : -1;
    const c = buildVehicle(kinds[i % kinds.length], -70 + Math.random() * 30, z, carColors[i % carColors.length]);
    c.rotation.y = dir === 1 ? -Math.PI / 2 : Math.PI / 2;
    hubGroup.add(c);
    colliders.push({ x: 0, z, hw: 1.7, hd: 0.9, dyn: () => [c.position.x, c.position.z] });
    hCars.push({ mesh: c, dir, speed: 8 + Math.random() * 3 });
  }

  // road signs
  buildSign(-5.4, -3, 'stop');
  buildSign(5.4, 3, 'cross');
}

function buildLandmark(): void {
  const g = new THREE.Group();
  if (city === 0) {
    const red = new THREE.MeshToonMaterial({ color: 0xd23a2a });
    g.add(mesh(new THREE.CylinderGeometry(0.22, 0.28, 4, 6), red, -1.7, 2, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.22, 0.28, 4, 6), red, 1.7, 2, 0));
    g.add(mesh(new THREE.BoxGeometry(4.2, 0.45, 0.45), red, 0, 4.1, 0));
    g.add(mesh(new THREE.BoxGeometry(4.6, 0.35, 0.35), red, 0, 4.7, 0));
  } else if (city === 1) {
    g.add(mesh(new THREE.BoxGeometry(2.6, 1.2, 4.6), new THREE.MeshToonMaterial({ color: 0xf2c14e }), 0, 0.9, 0));
    g.add(mesh(new THREE.BoxGeometry(2.2, 0.9, 2), new THREE.MeshToonMaterial({ color: 0x22303a }), 0, 1.7, -0.4));
    for (const [wx, wz] of [[-1.0, -1.4], [1.0, -1.4], [-1.0, 1.4], [1.0, 1.4]]) {
      const w = mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.25, 8), new THREE.MeshToonMaterial({ color: 0x111318 }), wx, 0.4, wz);
      w.rotation.z = Math.PI / 2;
      g.add(w);
    }
  } else {
    g.add(mesh(new THREE.BoxGeometry(2, 7, 2), new THREE.MeshToonMaterial({ color: 0x4a5a7a }), 0, 3.5, 0));
    g.add(mesh(new THREE.SphereGeometry(0.6, 8, 6), new THREE.MeshToonMaterial({ color: 0xff6b7a, emissive: 0xff6b7a, emissiveIntensity: 0.5 }), 0, 7.4, 0));
  }
  g.position.set(LAYOUT.landmark.x, 0, LAYOUT.landmark.z);
  hubGroup.add(g);
  solid(LAYOUT.landmark.x, LAYOUT.landmark.z, 2.5, 2.5);
}

function buildPlot(x: number, z: number): void {
  const base = new THREE.Group();
  base.add(mesh(new THREE.BoxGeometry(2, 0.2, 2), new THREE.MeshToonMaterial({ color: 0x7a5b3a }), 0, 0.1, 0));
  base.position.set(x, 0, z);
  const plant = new THREE.Group();
  plant.position.set(x, 0.2, z);
  base.add(plant);
  hubGroup.add(base);
  plotMeshes.push({ base, plant, state: 'empty', plantedAt: 0, x, z });
}

function updatePlot(p: { plant: THREE.Group; state: 'empty' | 'planted' | 'grown' }): void {
  while (p.plant.children.length) p.plant.remove(p.plant.children[0]);
  if (p.state === 'planted') {
    p.plant.add(mesh(new THREE.ConeGeometry(0.22, 0.7, 5), new THREE.MeshToonMaterial({ color: 0x4c8f43 }), 0, 0.35, 0));
  } else if (p.state === 'grown') {
    p.plant.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.7, 4), new THREE.MeshToonMaterial({ color: 0x3f7a3a }), 0, 0.35, 0));
    for (const [ox, oz, c] of [[0.25, 0, 0xffd94a], [-0.25, 0, 0xffd94a], [0, 0.25, 0xff9e3a], [0, -0.25, 0xff9e3a]]) {
      p.plant.add(mesh(new THREE.SphereGeometry(0.18, 6, 5), new THREE.MeshToonMaterial({ color: c }), ox, 0.85, oz));
    }
  }
}

function buildPlayer(): THREE.Group {
  const g = new THREE.Group();
  const shirt = new THREE.MeshToonMaterial({ color: 0x4a7a8a });
  const pants = new THREE.MeshToonMaterial({ color: 0x2e3a4a });
  const skin = new THREE.MeshToonMaterial({ color: 0xe8b48c });
  const hair = new THREE.MeshToonMaterial({ color: 0x3a2a1a });
  // legs
  g.add(mesh(new THREE.CapsuleGeometry(0.13, 0.5, 3, 6), pants, -0.16, 0.5, 0));
  g.add(mesh(new THREE.CapsuleGeometry(0.13, 0.5, 3, 6), pants, 0.16, 0.5, 0));
  // torso
  g.add(mesh(new THREE.CapsuleGeometry(0.3, 0.5, 4, 8), shirt, 0, 1.15, 0));
  // arms + hands
  g.add(mesh(new THREE.CapsuleGeometry(0.11, 0.45, 3, 6), shirt, -0.42, 1.2, 0));
  g.add(mesh(new THREE.CapsuleGeometry(0.11, 0.45, 3, 6), shirt, 0.42, 1.2, 0));
  g.add(mesh(new THREE.SphereGeometry(0.12, 6, 5), skin, -0.42, 0.75, 0));
  g.add(mesh(new THREE.SphereGeometry(0.12, 6, 5), skin, 0.42, 0.75, 0));
  // head + hair
  g.add(mesh(new THREE.SphereGeometry(0.27, 10, 8), skin, 0, 1.8, 0));
  const hairMesh = mesh(new THREE.SphereGeometry(0.28, 10, 8), hair, 0, 1.86, 0.04);
  hairMesh.scale.set(1, 0.55, 1);
  g.add(hairMesh);
  // briefcase (commuter)
  g.add(mesh(new THREE.BoxGeometry(0.24, 0.34, 0.12), new THREE.MeshToonMaterial({ color: 0x6b4a2f }), 0.5, 0.72, 0.1));
  return g;
}

function flingPerson(mesh: THREE.Group, car: TrafficCar): void {
  const fv = (1 + car.vel * 0.5) * car.mass;
  flung.push({ mesh, vx: car.dir * fv, vz: (Math.random() - 0.5) * 2, vy: 4 + car.vel * 0.2, spin: 6 + Math.random() * 4 });
}

function personHit(mesh: THREE.Group, car: TrafficCar): void {
  flingPerson(mesh, car);
  // only one ambulance/incident at a time
  if (ambulance || pedIncident) return;
  const pos = { x: mesh.position.x, z: mesh.position.z };
  pedIncident = { pos, body: null };
  ambulancePhase = 'approach';
  spawnAmbulance(pos);
  spawnPolice(pos);
  spawnBurst(mesh.position.clone(), 0xff5d6c);
  sfx.hit();
}

function triggerAccident(): void {
  const candidates = trafficCars.filter((c) => !c.crashed && Math.abs(c.vel) > 2);
  if (candidates.length < 2) return;
  const a = candidates[Math.floor(Math.random() * candidates.length)];
  const ahead = trafficCars.find((o) => o !== a && !o.crashed && Math.abs(o.mesh.position.x - a.mesh.position.x) < 1.0 && Math.sign(o.mesh.position.z - a.mesh.position.z) === a.dir && Math.abs(o.mesh.position.z - a.mesh.position.z) < 7);
  if (!ahead) return;
  a.crashed = true;
  ahead.crashed = true;
  a.speed = 0;
  ahead.speed = 0;
  a.vel = 0;
  ahead.vel = 0;
  a.mesh.rotation.x = 0.18;
  ahead.mesh.rotation.x = -0.12;
  spawnBurst(a.mesh.position.clone(), 0x888888);
  spawnBurst(ahead.mesh.position.clone(), 0x666666);
  accidentPos = { x: (a.mesh.position.x + ahead.mesh.position.x) / 2, z: (a.mesh.position.z + ahead.mesh.position.z) / 2 };
  accidentClearTimer = 9;
  sfx.hit();
  shakeAmt = 0.35;
  spawnPolice(accidentPos!);
  if (Math.random() < 0.6) {
    firePos = { x: accidentPos!.x, z: accidentPos!.z };
    createFireGlow(firePos);
  }
}

function spawnPolice(target: { x: number; z: number }): void {
  const p = buildVehicle('sedan', 0, 0, 0xf0f2f5);
  const red = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff3b4d }));
  red.position.set(-0.35, 1.4, 0.3);
  p.add(red);
  const blue = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 5), new THREE.MeshBasicMaterial({ color: 0x3b8dff }));
  blue.position.set(0.35, 1.4, 0.3);
  p.add(blue);
  policeLights = [red, blue];
  p.position.set(target.x, 0, target.z - 12);
  p.rotation.y = Math.PI;
  hubGroup.add(p);
  police = p;
  policeTarget = target;
  policeCollider = { x: target.x, z: target.z, hw: 0.9, hd: 1.7, dyn: () => [p.position.x, p.position.z] };
  colliders.push(policeCollider);
}

function removePolice(): void {
  if (police) {
    hubGroup.remove(police);
    police = null;
  }
  if (policeCollider) {
    const i = colliders.indexOf(policeCollider);
    if (i >= 0) colliders.splice(i, 1);
    policeCollider = null;
  }
  policeLights = [];
  policeTarget = null;
}

function spawnAmbulance(target: { x: number; z: number }): void {
  const a = buildVehicle('sedan', 0, 0, 0xf4f6f8);
  const cross = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.06), new THREE.MeshBasicMaterial({ color: 0xff3b4d }));
  cross.position.set(0, 0.95, 1.61);
  a.add(cross);
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff3b4d }));
  light.position.set(0, 1.4, 0.3);
  a.add(light);
  ambulanceLight = light;
  a.position.set(target.x, 0, target.z - 6);
  a.rotation.y = Math.PI;
  hubGroup.add(a);
  ambulance = a;
  ambulanceCollider = { x: target.x, z: target.z, hw: 0.9, hd: 1.7, dyn: () => [a.position.x, a.position.z] };
  colliders.push(ambulanceCollider);
}

function clearAccident(): void {
  for (const car of trafficCars) {
    if (car.crashed) {
      car.crashed = false;
      car.speed = 9 + Math.random() * 4;
      car.vel = 0;
      car.mesh.rotation.x = 0;
      car.mesh.rotation.y = car.dir === 1 ? Math.PI : 0;
      car.mesh.position.z = -45 + Math.random() * 90;
    }
  }
  removePolice();
  if (fireGlow) {
    scene.remove(fireGlow);
    fireGlow = null;
  }
  firePos = null;
  accidentPos = null;
  accidentClearTimer = 0;
  accidentTimer = 25 + Math.random() * 25;
}

function spawnFireParticle(pos: { x: number; z: number }): void {
  const colors = [0xff5d2c, 0xff9e2c, 0xffd94a];
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), new THREE.MeshBasicMaterial({ color: colors[Math.floor(Math.random() * colors.length)] }));
  m.position.set(pos.x + (Math.random() - 0.5) * 1.4, 0.5, pos.z + (Math.random() - 0.5) * 1.4);
  particles.push({
    mesh: m,
    vel: new THREE.Vector3((Math.random() - 0.5) * 0.5, 2.5 + Math.random() * 3, (Math.random() - 0.5) * 0.5),
    life: 0.4 + Math.random() * 0.3,
    maxLife: 0.6,
    spin: Math.random() * 8,
    grav: -3,
  });
  scene.add(m);
}

function createFireGlow(pos: { x: number; z: number }): void {
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: lampGlowTex, color: 0xff7a2c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.scale.set(3, 3, 1);
  glow.position.set(pos.x, 1.0, pos.z);
  scene.add(glow);
  fireGlow = glow;
}

function spawnBurst(pos: THREE.Vector3, color: number): void {
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), new THREE.MeshBasicMaterial({ color }));
    m.position.copy(pos);
    particles.push({
      mesh: m,
      vel: new THREE.Vector3((Math.random() - 0.5) * 7, 2 + Math.random() * 5, (Math.random() - 0.5) * 7),
      life: 0.6,
      maxLife: 0.6,
      spin: Math.random() * 10,
      grav: 12,
    });
    scene.add(m);
  }
}

function spawnConfetti(): void {
  for (let i = 0; i < 90; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.3), new THREE.MeshBasicMaterial({ color: CONFETTI[i % CONFETTI.length] }));
    m.position.set((Math.random() - 0.5) * 50, 18 + Math.random() * 12, (Math.random() - 0.5) * 32);
    particles.push({
      mesh: m,
      vel: new THREE.Vector3((Math.random() - 0.5) * 2, -1 - Math.random() * 2.5, (Math.random() - 0.5) * 2),
      life: 4,
      maxLife: 4,
      spin: Math.random() * 8,
      grav: 1.5,
    });
    scene.add(m);
  }
}

// ---------------------------------------------------------------------------
// Gameplay
// ---------------------------------------------------------------------------
function nearInteract(x: number, z: number): boolean {
  for (const p of plotMeshes) {
    if (Math.hypot(x - p.x, z - p.z) < 2.2) return true;
  }
  for (const p of [LAYOUT.work, LAYOUT.shop, LAYOUT.home, LAYOUT.station]) {
    if (Math.hypot(x - p.x, z - p.z) < 4) return true;
  }
  for (const n of npcs) {
    if (Math.hypot(x - n.x, z - n.z) < 2.2) return true;
  }
  return false;
}

function dash(): void {
  if (dashCd > 0 || dashTime > 0) return;
  let dx = 0;
  let dz = 0;
  if (keys.has('arrowleft') || keys.has('a')) dx -= 1;
  if (keys.has('arrowright') || keys.has('d')) dx += 1;
  if (keys.has('arrowup') || keys.has('w')) dz -= 1;
  if (keys.has('arrowdown') || keys.has('s')) dz += 1;
  if (dx === 0 && dz === 0) {
    if (face === 'left') dx = -1;
    else if (face === 'right') dx = 1;
    else if (face === 'up') dz = -1;
    else dz = 1;
  }
  const d = Math.hypot(dx, dz) || 1;
  dashVx = dx / d;
  dashVz = dz / d;
  dashTime = 0.18;
  dashCd = 1.0;
  sfx.punch();
}

function interact(): void {
  void music.play().catch(() => {});
  if (!started) return;
  const px = playerGroup.position.x;
  const pz = playerGroup.position.z;
  for (const p of plotMeshes) {
    if (Math.hypot(px - p.x, pz - p.z) < 2.6) {
      if (p.state === 'empty' && seeds > 0) {
        p.state = 'planted';
        p.plantedAt = performance.now();
        seeds -= 1;
        updatePlot(p);
        sfx.plant();
        say('🌱 planted');
      } else if (p.state === 'grown') {
        p.state = 'empty';
        money += 12;
        updatePlot(p);
        sfx.coin();
        say('🌻 +12');
      } else if (p.state === 'planted') {
        say('still growing…');
      }
      return;
    }
  }
  for (const n of npcs) {
    if (Math.hypot(px - n.x, pz - n.z) < 2.6) {
      const line = n.lines[n.idx % n.lines.length];
      n.idx += 1;
      sfx.chime();
      talk(`${n.name}: ${line}`);
      return;
    }
  }
  if (Math.hypot(px - LAYOUT.work.x, pz - LAYOUT.work.z) < 4.5) {
    if (commuting) {
      endCommute('arrive');
    } else {
      say('💼 Start your commute at home first.');
    }
    return;
  }
  if (Math.hypot(px - LAYOUT.shop.x, pz - LAYOUT.shop.z) < 4.5) {
    if (!hasFareCard) {
      if (money >= 15) {
        hasFareCard = true;
        money -= 15;
        sfx.coin();
        say('🎫 Fare card — bus and metro are now free!');
      } else {
        say('🎫 Fare card costs ¥15');
      }
    } else if (money >= 25) {
      money -= 25;
      freedom = Math.min(100, freedom + 20);
      sfx.chime();
      say('🕊️ freedom!');
    } else {
      say('need 25 for freedom');
    }
    return;
  }
  if (Math.hypot(px - LAYOUT.station.x, pz - LAYOUT.station.z) < 4.5) {
    nextCity();
  }
}

function nextCity(): void {
  city = (city + 1) % CITIES.length;
  applyDaylight();
  rebuildHub();
  setMusic();
  playerGroup.position.set(LAYOUT.start.x, 0, LAYOUT.start.z);
  commuting = false;
  showCharacter();
  sfx.travel();
  say(`📍 ${CITIES[city].name}`);
}

function startCommute(): void {
  pickTransport('walk');
}

function pickTransport(t: Transport): void {
  const cfg = TRANSPORTS[t];
  const freeWithCard = (t === 'bus' || t === 'metro') && hasFareCard;
  const cost = freeWithCard ? 0 : cfg.fare;
  if (cost > 0 && money < cost) {
    say(`🎫 Need ¥${cost} for a ticket!`);
    return;
  }
  transport = t;
  if (cost > 0) {
    money -= cost;
    sfx.coin();
  }
  commuting = true;
  stamina = 100;
  fareMeter = 0;
  routeIdx = 0;
  dwellTimer = 0;
  rainy = TRANSPORTS[t].rain && Math.random() < 0.4;
  commuteTimer = TRANSPORTS[t].timer;
  showVehicle(transport);
  if (TRANSPORTS[t].riding) {
    const route = ROUTES[t === 'metro' ? 'metro' : 'bus'];
    playerGroup.position.set(route[0][0], 0, route[0][1]);
    drawRoute(route, t === 'metro' ? 0xff9e3a : 0x59c7ff, 0.16);
  }
  const hints: Record<Transport, string> = {
    walk: '🚶 Walk — mind stamina and weather!',
    car: '🚗 Drive — dodge traffic!',
    taxi: '🚕 Taxi — meter is running!',
    bus: '🚌 Bus — packed and bumpy!',
    metro: '🚇 Metro — catch it before it leaves!',
  };
  say(hints[t]);
}

function buildVehicleVisual(t: Transport): THREE.Group {
  const g = new THREE.Group();
  const glass = new THREE.MeshToonMaterial({ color: 0xbfe8ff, emissive: 0xbfe8ff, emissiveIntensity: 0.35 });

  if (t === 'bus') {
    g.add(mesh(new THREE.BoxGeometry(2.3, 1.7, 6.2), new THREE.MeshToonMaterial({ color: 0x2e8a5a }), 0, 1.05, 0));
    g.add(mesh(new THREE.BoxGeometry(2.34, 0.22, 6.24), new THREE.MeshToonMaterial({ color: 0x1f5a3a }), 0, 1.95, 0));
    g.add(mesh(new THREE.BoxGeometry(2.0, 0.9, 0.08), glass, 0, 1.5, 3.11)); // windshield
    for (let i = 0; i < 5; i++) {
      const wz = -2.0 + i * 1.0;
      g.add(mesh(new THREE.BoxGeometry(0.08, 0.5, 0.9), glass, -1.16, 1.35, wz));
      g.add(mesh(new THREE.BoxGeometry(0.08, 0.5, 0.9), glass, 1.16, 1.35, wz));
    }
    g.add(mesh(new THREE.BoxGeometry(0.9, 1.4, 0.06), new THREE.MeshToonMaterial({ color: 0x1f5a3a }), 1.16, 0.9, 1.0)); // door
    g.add(mesh(new THREE.BoxGeometry(0.7, 0.3, 0.3), new THREE.MeshToonMaterial({ color: 0x111318, emissive: 0xffd94a, emissiveIntensity: 0.5 }), 0, 2.15, 2.4)); // route sign
    for (const [wx, wz] of [[-0.9, -2.1], [0.9, -2.1], [-0.9, 2.1], [0.9, 2.1]]) {
      const w = mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.24, 8), new THREE.MeshToonMaterial({ color: 0x111318 }), wx, 0.4, wz);
      w.rotation.z = Math.PI / 2;
      g.add(w);
    }
  } else if (t === 'metro') {
    g.add(mesh(new THREE.BoxGeometry(2.4, 1.9, 7.2), new THREE.MeshToonMaterial({ color: 0x4a7a8a }), 0, 1.15, 0));
    g.add(mesh(new THREE.BoxGeometry(2.44, 0.3, 7.24), new THREE.MeshToonMaterial({ color: 0x2e4a5a }), 0, 2.15, 0));
    g.add(mesh(new THREE.BoxGeometry(2.1, 0.9, 0.08), glass, 0, 1.6, 3.61)); // windshield
    for (let i = 0; i < 6; i++) {
      const wz = -2.5 + i * 1.0;
      g.add(mesh(new THREE.BoxGeometry(0.08, 0.6, 0.85), glass, -1.21, 1.4, wz));
      g.add(mesh(new THREE.BoxGeometry(0.08, 0.6, 0.85), glass, 1.21, 1.4, wz));
    }
    for (let i = 0; i < 3; i++) {
      g.add(mesh(new THREE.BoxGeometry(1.0, 1.5, 0.06), new THREE.MeshToonMaterial({ color: 0x2e4a5a }), 1.21, 0.95, 1.8 - i * 1.2)); // doors
    }
    for (const hx of [-0.5, 0.5]) {
      g.add(mesh(new THREE.SphereGeometry(0.14, 6, 5), new THREE.MeshBasicMaterial({ color: 0xfff4d0 }), hx, 1.4, 3.66)); // headlights
    }
    for (const wz of [-2.4, 2.4]) {
      g.add(mesh(new THREE.BoxGeometry(1.6, 0.4, 1.2), new THREE.MeshToonMaterial({ color: 0x1b2230 }), 0, 0.3, wz)); // bogies
    }
  } else {
    const color = t === 'taxi' ? 0xf2c14e : 0x2e6f8e;
    g.add(mesh(new THREE.BoxGeometry(1.7, 0.9, 3.2), new THREE.MeshToonMaterial({ color }), 0, 0.7, 0));
    g.add(mesh(new THREE.BoxGeometry(1.4, 0.6, 1.5), new THREE.MeshToonMaterial({ color: 0x22303a }), 0, 1.25, 0.3));
    if (t === 'taxi') {
      g.add(mesh(new THREE.BoxGeometry(0.7, 0.25, 0.3), new THREE.MeshToonMaterial({ color: 0xffe9a0, emissive: 0xffe9a0, emissiveIntensity: 0.6 }), 0, 1.75, 0.2));
    }
    for (const [wx, wz] of [[-0.65, -1.1], [0.65, -1.1], [-0.65, 1.1], [0.65, 1.1]]) {
      const w = mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 8), new THREE.MeshToonMaterial({ color: 0x111318 }), wx, 0.3, wz);
      w.rotation.z = Math.PI / 2;
      g.add(w);
    }
  }
  return g;
}

function showVehicle(t: Transport): void {
  if (vehicleGroup) playerGroup.remove(vehicleGroup);
  vehicleGroup = null;
  if (t === 'walk') {
    characterGroup.visible = true;
    return;
  }
  vehicleGroup = buildVehicleVisual(t);
  playerGroup.add(vehicleGroup);
  characterGroup.visible = false;
}

function showCharacter(): void {
  if (vehicleGroup) {
    playerGroup.remove(vehicleGroup);
    vehicleGroup = null;
  }
  characterGroup.visible = true;
}

function killPlayer(): void {
  endCommute('death');
}

function endCommute(reason: 'arrive' | 'late' | 'death'): void {
  if (reason === 'arrive') {
    if (transport === 'taxi') money -= Math.round(fareMeter);
    money += 20;
    freedom = Math.min(100, freedom + 15);
    sfx.chime();
    say('💼 Clocked in! +20');
  } else if (reason === 'late') {
    money = Math.max(0, money - 8);
    sfx.hit();
    shakeAmt = 0.5;
    say('⏰ Late! You lost ¥8');
  } else {
    money = Math.max(0, money - 10);
    sfx.hit();
    shakeAmt = 0.8;
    say('☠️ Hit by a car! You lost ¥10');
  }
  stamina = 100;
  fareMeter = 0;
  commuting = false;
  if (routeMarkers) {
    scene.remove(routeMarkers);
    routeMarkers = null;
  }
  showCharacter();
  if (reason === 'death') playerGroup.position.set(LAYOUT.home.x, 0, LAYOUT.home.z);
  // start the next commute (continuous loop) unless you've escaped
  if (freedom < 100) {
    playerGroup.position.set(LAYOUT.start.x, 0, LAYOUT.start.z);
    startCommute();
  }
}

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------
function update(dt: number, now: number): void {
  dayMinute += dt * 12;
  if (honkCd > 0) honkCd -= dt;
  applyDaylight();
  if (started && now - lastSave > 3000) {
    lastSave = now;
    save();
  }
  if (messageT > 0) messageT -= dt;

  let dx = 0;
  let dz = 0;
  if (keys.has('arrowleft') || keys.has('a')) dx -= 1;
  if (keys.has('arrowright') || keys.has('d')) dx += 1;
  if (keys.has('arrowup') || keys.has('w')) dz -= 1;
  if (keys.has('arrowdown') || keys.has('s')) dz += 1;
  if (started && dashTime <= 0 && (dx || dz) && !(commuting && TRANSPORTS[transport].riding)) {
    const d = Math.hypot(dx, dz);
    const slow = commuting && TRANSPORTS[transport].stamina && stamina <= 0;
    const sp = commuting ? SPEED * TRANSPORTS[transport].speed * (slow ? 0.5 : 1) : SPEED;
    playerGroup.position.x += (dx / d) * sp * dt;
    playerGroup.position.z += (dz / d) * sp * dt;
    playerGroup.rotation.y = Math.atan2(dx, dz);
    face = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'right' : 'left') : dz > 0 ? 'down' : 'up';
  }
  // dash/roll
  if (dashTime > 0) {
    dashTime -= dt;
    playerGroup.position.x += dashVx * 22 * dt;
    playerGroup.position.z += dashVz * 22 * dt;
    playerGroup.rotation.x += dashVz * 12 * dt;
    playerGroup.rotation.z -= dashVx * 12 * dt;
  } else {
    playerGroup.rotation.x *= Math.max(0, 1 - dt * 10);
    playerGroup.rotation.z *= Math.max(0, 1 - dt * 10);
  }
  if (dashCd > 0) dashCd -= dt;
  // resolve collision every frame so moving vehicles push a stationary player too
  if (started && !(commuting && TRANSPORTS[transport].riding)) {
    const [cx, cz] = resolveCollision(playerGroup.position.x, playerGroup.position.z, playerRadius());
    playerGroup.position.x = cx;
    playerGroup.position.z = cz;
  }

  // walk bob
  const moving = dx !== 0 || dz !== 0;
  playerGroup.position.y = moving ? Math.abs(Math.sin(now * 0.02)) * 0.1 : 0;
  playerGroup.scale.setScalar(1);

  playerGroup.position.x = THREE.MathUtils.clamp(playerGroup.position.x, -75, 75);
  playerGroup.position.z = THREE.MathUtils.clamp(playerGroup.position.z, -55, 55);
  for (const p of plotMeshes) {
    if (p.state === 'planted' && now - p.plantedAt > 9000) {
      p.state = 'grown';
      updatePlot(p);
    }
  }
  if (commuting) {
    const cfg = TRANSPORTS[transport];
    // riding modes: follow the fixed route (loop), dwell at stops, get off at work
    if (cfg.riding) {
      const route = ROUTES[transport === 'metro' ? 'metro' : 'bus'];
      const stops = STOPS[transport === 'metro' ? 'metro' : 'bus'];
      if (dwellTimer > 0) {
        dwellTimer -= dt;
      } else {
        const wp = route[routeIdx % route.length];
        const rx = wp[0] - playerGroup.position.x;
        const rz = wp[1] - playerGroup.position.z;
        const rd = Math.hypot(rx, rz) || 1;
        if (rd < 1.6) {
          if (stops.includes(routeIdx % route.length)) {
            dwellTimer = 1.4;
            sfx.chime();
          }
          routeIdx = (routeIdx + 1) % route.length;
        } else {
          playerGroup.position.x += (rx / rd) * SPEED * cfg.speed * dt;
          playerGroup.position.z += (rz / rd) * SPEED * cfg.speed * dt;
          playerGroup.rotation.y = Math.atan2(rx, rz);
        }
      }
    }
    if (Math.hypot(LAYOUT.work.x - playerGroup.position.x, LAYOUT.work.z - playerGroup.position.z) < 2.5) {
      endCommute('arrive');
      return;
    }
    commuteTimer -= dt;
    if (commuteTimer <= 0) {
      endCommute('late');
      return;
    }
    if (cfg.fareRate > 0) fareMeter += cfg.fareRate * dt;
    if (cfg.stamina) {
      const moving = dx !== 0 || dz !== 0;
      if (moving) stamina = Math.max(0, stamina - 4 * dt);
      else stamina = Math.min(100, stamina + 8 * dt);
    }
  }

  // traffic: lights, cars, pedestrians
  for (const l of trafficLights) {
    l.timer += dt;
    if (l.phase === 'green' && l.timer > 5) { l.phase = 'yellow'; l.timer = 0; }
    else if (l.phase === 'yellow' && l.timer > 1.5) { l.phase = 'red'; l.timer = 0; }
    else if (l.phase === 'red' && l.timer > 5) { l.phase = 'green'; l.timer = 0; }
    (l.red.material as THREE.MeshBasicMaterial).color.set(l.phase === 'red' ? 0xff3b4d : 0x441116);
    (l.yellow.material as THREE.MeshBasicMaterial).color.set(l.phase === 'yellow' ? 0xffd94a : 0x443d10);
    (l.green.material as THREE.MeshBasicMaterial).color.set(l.phase === 'green' ? 0x2fdf5a : 0x11331a);
  }
  // pedestrian signals: green "walk" only when the vehicle light is red
  for (const p of pedLights) {
    const veh = trafficLights.find((l) => Math.abs(l.x) < 2 && Math.abs(l.z - p.z) < 1);
    const walk = veh ? veh.phase === 'red' : true;
    (p.red.material as THREE.MeshBasicMaterial).color.set(walk ? 0x441116 : 0xff3b4d);
    (p.green.material as THREE.MeshBasicMaterial).color.set(walk ? 0x2fdf5a : 0x11331a);
  }
  for (const car of trafficCars) {
    if (car.crashed) continue;
    let stop = false;
    for (const l of trafficLights) {
      if (Math.abs(l.x - car.mesh.position.x) > 2) continue;
      const ahead = l.z - car.mesh.position.z;
      if (Math.sign(ahead) === car.dir && Math.abs(ahead) < 5.5 && l.phase !== 'green') stop = true;
    }
    const pz = playerGroup.position.z;
    const aheadP = pz - car.mesh.position.z;
    const isDriving = commuting && transport === 'car';
    if (!isDriving && Math.abs(car.mesh.position.x - playerGroup.position.x) < 1.2 && Math.sign(aheadP) === car.dir && Math.abs(aheadP) < 5) {
      stop = true;
      if (honkCd <= 0) {
        sfx.honk();
        honkCd = 2.5;
      }
    }
    // keep a safe following distance (car length + braking distance) so models never overlap
    for (const other of trafficCars) {
      if (other === car) continue;
      if (Math.abs(other.mesh.position.x - car.mesh.position.x) < 1.0) {
        const aheadO = other.mesh.position.z - car.mesh.position.z;
        if (aheadO * car.dir >= -0.01 && Math.abs(aheadO) < 5.5 + (car.vel * car.vel) / 36) stop = true;
      }
    }
    // stop for incidents (car crash or pedestrian accident)
    for (const ipos of [accidentPos, pedIncident?.pos ?? null]) {
      if (!ipos) continue;
      const aheadI = ipos.z - car.mesh.position.z;
      if (Math.abs(ipos.x - car.mesh.position.x) < 2.0 && Math.sign(aheadI) === car.dir && Math.abs(aheadI) < 7) stop = true;
    }
    // stop for emergency vehicles (police/ambulance) ahead in the lane
    for (const ev of [police, ambulance]) {
      if (!ev) continue;
      if (Math.abs(ev.position.x - car.mesh.position.x) < 1.2) {
        const aheadE = ev.position.z - car.mesh.position.z;
        if (aheadE * car.dir >= -0.01 && Math.abs(aheadE) < 5.5 + (car.vel * car.vel) / 36) stop = true;
      }
    }
    // inertia: accelerate toward cruise speed, brake hard to stop
    const target = stop ? 0 : car.speed;
    if (car.vel < target) car.vel = Math.min(target, car.vel + 8 * dt);
    else if (car.vel > target) car.vel = Math.max(target, car.vel - 18 * dt);
    car.mesh.position.z += car.dir * car.vel * dt;
    if (Math.abs(car.vel) > 2 && Math.hypot(car.mesh.position.x - playerGroup.position.x, car.mesh.position.z - playerGroup.position.z) < 1.0) {
      killPlayer();
    }
    if (car.mesh.position.z < -62) car.mesh.position.z = 62;
    if (car.mesh.position.z > 62) car.mesh.position.z = -62;
  }
  // crossers walk across the road; a car strike kills them
  for (let i = crossers.length - 1; i >= 0; i--) {
    const cr = crossers[i];
    // wait for the traffic light (cross only on red) and look further ahead for cars
    const light = trafficLights.find((l) => Math.abs(l.x) < 2 && Math.abs(l.z - cr.z) < 1);
    const lightRed = light ? light.phase === 'red' : true;
    let carNear = false;
    for (const car of trafficCars) {
      if (Math.abs(car.mesh.position.z - cr.z) < 3.0 && Math.abs(car.mesh.position.x - cr.mesh.position.x) < 3.5 && Math.abs(car.vel) > 1) {
        carNear = true;
        break;
      }
    }
    if (lightRed && !carNear) {
      cr.mesh.position.x += cr.dir * 2.0 * dt;
      if (cr.mesh.position.x > 6.5) cr.dir = -1;
      if (cr.mesh.position.x < -6.5) cr.dir = 1;
    }
    cr.mesh.position.y = Math.abs(Math.sin(now * 0.01 + cr.mesh.position.x)) * 0.1;
    let hitCar: TrafficCar | null = null;
    for (const car of trafficCars) {
      if (Math.abs(car.vel) > 1 && Math.hypot(car.mesh.position.x - cr.mesh.position.x, car.mesh.position.z - cr.mesh.position.z) < 1.0) {
        hitCar = car;
        break;
      }
    }
    if (hitCar) {
      personHit(cr.mesh, hitCar);
      crossers.splice(i, 1);
    }
  }

  // struck pedestrians tumble through the air (physics), then land dead
  for (let i = flung.length - 1; i >= 0; i--) {
    const f = flung[i];
    f.vy -= 16 * dt;
    f.mesh.position.x += f.vx * dt;
    f.mesh.position.z += f.vz * dt;
    f.mesh.position.y += f.vy * dt;
    f.mesh.rotation.x += f.spin * dt;
    f.mesh.rotation.z += f.spin * 0.6 * dt;
    if (f.mesh.position.y <= 0.1 && f.vy < 0) {
      f.mesh.position.y = 0.1;
      f.mesh.rotation.x = Math.PI / 2;
      f.mesh.rotation.z = 0;
      if (pedIncident && !pedIncident.body) {
        pedIncident.body = f.mesh;
        pedIncident.pos = { x: f.mesh.position.x, z: f.mesh.position.z };
      } else {
        hubGroup.remove(f.mesh);
      }
      flung.splice(i, 1);
    }
  }

  // traffic accidents: random collisions
  if (accidentClearTimer <= 0) {
    accidentTimer -= dt;
    if (accidentTimer <= 0) triggerAccident();
  } else {
    accidentClearTimer -= dt;
    if (firePos) {
      fireTimer -= dt;
      if (fireTimer <= 0) {
        fireTimer = 0.08;
        spawnFireParticle(firePos);
      }
      if (fireGlow) {
        fireGlow.scale.setScalar(2.5 * (0.8 + Math.sin(now * 20) * 0.2));
      }
    }
    if (accidentClearTimer <= 0) clearAccident();
  }

  // police drives to any incident (car crash or pedestrian death) and flashes
  if (police && policeTarget) {
    const dx = policeTarget.x - police.position.x;
    const dz = policeTarget.z - police.position.z;
    const d = Math.hypot(dx, dz) || 1;
    if (d > 2.5) {
      police.position.x += (dx / d) * 11 * dt;
      police.position.z += (dz / d) * 11 * dt;
      police.rotation.y = Math.atan2(dx, dz) + Math.PI;
    } else {
      const flash = Math.floor(now * 5) % 2 === 0;
      policeLights.forEach((l, i) => {
        l.visible = flash ? i === 0 : i === 1;
      });
    }
  }

  // ambulance: drive to the killed pedestrian, pick them up, leave
  if (pedIncident && ambulance) {
    if (ambulancePhase === 'approach') {
      const dx = pedIncident.pos.x - ambulance.position.x;
      const dz = pedIncident.pos.z - ambulance.position.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d > 2.5) {
        ambulance.position.x += (dx / d) * 14 * dt;
        ambulance.position.z += (dz / d) * 14 * dt;
        ambulance.rotation.y = Math.atan2(dx, dz) + Math.PI;
      } else {
        ambulancePhase = 'pickup';
        pickupTimer = 0.6;
      }
    } else if (ambulancePhase === 'pickup') {
      if (ambulanceLight) ambulanceLight.visible = Math.floor(now * 6) % 2 === 0;
      // clear the dead body as the ambulance loads it
      if (pedIncident.body) {
        pickupTimer -= dt;
        if (pickupTimer <= 0) {
          spawnBurst(pedIncident.body.position.clone(), 0xffffff);
          hubGroup.remove(pedIncident.body);
          pedIncident.body = null;
          ambulancePhase = 'leave';
        }
      }
    } else {
      // drive away like a normal car: face north, cruise off, then despawn
      ambulance.rotation.y = 0;
      ambulance.position.z -= 10 * dt;
      if (ambulance.position.z < -62) {
        hubGroup.remove(ambulance);
        ambulance = null;
        ambulanceLight = null;
        if (ambulanceCollider) {
          const i = colliders.indexOf(ambulanceCollider);
          if (i >= 0) colliders.splice(i, 1);
          ambulanceCollider = null;
        }
        pedIncident = null;
        ambulancePhase = 'approach';
        removePolice();
      }
    }
  }
  for (let i = walkers.length - 1; i >= 0; i--) {
    const w = walkers[i];
    const nearPlayer = Math.hypot(playerGroup.position.x - w.mesh.position.x, playerGroup.position.z - w.mesh.position.z) < 2.5;
    if (!nearPlayer) w.mesh.position.z += w.dir * w.speed * dt;
    if (w.mesh.position.z > 42) w.mesh.position.z = -42;
    if (w.mesh.position.z < -42) w.mesh.position.z = 42;
    w.mesh.position.y = Math.abs(Math.sin(now * 0.01 + w.mesh.position.z)) * 0.1;
    let hitCar: TrafficCar | null = null;
    for (const car of trafficCars) {
      if (Math.abs(car.vel) > 1 && Math.hypot(car.mesh.position.x - w.mesh.position.x, car.mesh.position.z - w.mesh.position.z) < 1.0) {
        hitCar = car;
        break;
      }
    }
    if (hitCar) {
      personHit(w.mesh, hitCar);
      walkers.splice(i, 1);
    }
  }
  // NPCs struck by cars (ragdoll + emergency response)
  for (let i = npcs.length - 1; i >= 0; i--) {
    const n = npcs[i];
    let hitCar: TrafficCar | null = null;
    for (const car of trafficCars) {
      if (Math.abs(car.vel) > 1 && Math.hypot(car.mesh.position.x - n.mesh.position.x, car.mesh.position.z - n.mesh.position.z) < 1.0) {
        hitCar = car;
        break;
      }
    }
    if (hitCar) {
      personHit(n.mesh, hitCar);
      npcs.splice(i, 1);
    }
  }
  // bicycles and motorcycles in the bike lanes
  for (const tw of twoWheelers) {
    tw.mesh.position.z += tw.dir * tw.speed * dt;
    if (tw.mesh.position.z > 60) tw.mesh.position.z = -60;
    if (tw.mesh.position.z < -60) tw.mesh.position.z = 60;
    tw.mesh.position.y = Math.abs(Math.sin(now * 0.03 + tw.mesh.position.z)) * 0.05;
  }
  // cross-traffic (east-west) cars — dodge at the crossings
  for (const h of hCars) {
    let stop = false;
    for (const l of trafficLights) {
      if (Math.abs(l.z - h.mesh.position.z) < 1 && l.phase !== 'green') {
        const ahead = l.x - h.mesh.position.x;
        if (Math.sign(ahead) === h.dir && Math.abs(ahead) < 6) stop = true;
      }
    }
    if (!stop) h.mesh.position.x += h.dir * h.speed * dt;
    if (h.mesh.position.x > 70) h.mesh.position.x = -70;
    if (h.mesh.position.x < -70) h.mesh.position.x = 70;
    if (Math.hypot(h.mesh.position.x - playerGroup.position.x, h.mesh.position.z - playerGroup.position.z) < 1.0) {
      killPlayer();
    }
  }

  // particles
  for (const p of particles) {
    p.life -= dt;
    p.vel.y -= p.grav * dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.rotation.x += p.spin * dt;
    p.mesh.rotation.y += p.spin * dt;
  }
  for (const p of particles.filter((q) => q.life <= 0)) scene.remove(p.mesh);
  particles = particles.filter((q) => q.life > 0);
}

function loop(now: number): void {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  update(dt, now);

  // objective marker: the office during a commute, else the nearest interactable
  const tgt = commuting ? { x: LAYOUT.work.x, z: LAYOUT.work.z } : nearestInteractable();
  if (tgt) {
    markerGroup.visible = true;
    markerGroup.position.set(tgt.x, 0, tgt.z);
    const t = now * 0.004;
    markerArrow.position.y = 3.2 + Math.sin(t) * 0.45;
    markerRing.scale.setScalar(1 + Math.sin(t * 2) * 0.12);
  } else {
    markerGroup.visible = false;
  }
  workBeacon.position.y = 11 + Math.sin(now * 0.003) * 1.5;

  shakeAmt *= Math.max(0, 1 - dt * 7);
  const sx = (Math.random() - 0.5) * shakeAmt;
  const sy = (Math.random() - 0.5) * shakeAmt * 0.5;
  camera.position.set(playerGroup.position.x + sx, 26 + sy, playerGroup.position.z + 18);
  camera.lookAt(playerGroup.position.x, 0, playerGroup.position.z);

  if (freedom >= 100 && !escaped) {
    escaped = true;
    spawnConfetti();
    sfx.escape();
  }
  renderer.render(scene, camera);
  drawHud();
}

function promptText(): string {
  if (!started) return '';
  if (commuting) return 'Dodge traffic — reach 💼!';
  const px = playerGroup.position.x;
  const pz = playerGroup.position.z;
  for (const p of plotMeshes) {
    if (Math.hypot(px - p.x, pz - p.z) < 2.6) {
      return p.state === 'empty' ? 'SPACE — plant 🌱' : p.state === 'grown' ? 'SPACE — harvest 🌻' : 'growing…';
    }
  }
  for (const n of npcs) {
    if (Math.hypot(px - n.x, pz - n.z) < 2.6) return `SPACE — talk to ${n.name}`;
  }
  if (Math.hypot(px - LAYOUT.home.x, pz - LAYOUT.home.z) < 4.5) return 'SPACE — start commute 🏠';
  if (Math.hypot(px - LAYOUT.work.x, pz - LAYOUT.work.z) < 4.5) return commuting ? 'SPACE — clock in 💼' : 'Work — start at 🏠 first';
  if (Math.hypot(px - LAYOUT.shop.x, pz - LAYOUT.shop.z) < 4.5) return hasFareCard ? 'SPACE — buy freedom 🛒 (¥25)' : 'SPACE — buy fare card 🎫 (¥15)';
  if (Math.hypot(px - LAYOUT.station.x, pz - LAYOUT.station.z) < 4.5) return 'SPACE — travel to next city 🚉';
  return '';
}

function goalText(): string {
  if (escaped) return '🎉 You escaped the rat race!';
  if (commuting) return 'Reach 💼 before time runs out';
  if (money < 25) return 'Goal: commute (🏠 → 💼) to earn 💰';
  return 'Goal: buy 🕊️ at the shop 🛒';
}

function drawRoute(route: [number, number][], color: number, y = 0.16): void {
  if (routeMarkers) scene.remove(routeMarkers);
  routeMarkers = new THREE.Group();
  const dotMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false });
  for (let i = 0; i < route.length; i++) {
    const [x1, z1] = route[i];
    const [x2, z2] = route[(i + 1) % route.length];
    const segLen = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.max(1, Math.floor(segLen / 2));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 5), dotMat);
      dot.position.set(x1 + (x2 - x1) * t, y, z1 + (z2 - z1) * t);
      routeMarkers!.add(dot);
    }
  }
  scene.add(routeMarkers);
}

function nearestInteractable(): { x: number; z: number } | null {
  if (commuting || !started) return null;
  const px = playerGroup.position.x;
  const pz = playerGroup.position.z;
  const candidates: { x: number; z: number }[] = [
    LAYOUT.home, LAYOUT.work, LAYOUT.shop, LAYOUT.station,
    ...npcs.map((n) => ({ x: n.x, z: n.z })),
    ...plotMeshes.filter((p) => p.state !== 'planted').map((p) => ({ x: p.x, z: p.z })),
  ];
  let best: { x: number; z: number } | null = null;
  let bestD = Infinity;
  for (const c of candidates) {
    const d = Math.hypot(c.x - px, c.z - pz);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

function drawHud(): void {
  document.getElementById('city')!.textContent = `📍 ${CITIES[city].name}`;
  document.getElementById('trans')!.textContent = TRANSPORTS[transport].emoji + (hasFareCard ? ' 🎫' : '');
  document.getElementById('money')!.textContent = `💰 ${money}`;
  (document.getElementById('free') as HTMLElement).style.width = `${freedom}%`;
  const info = document.getElementById('comminfo')!;
  if (commuting) {
    const cfg = TRANSPORTS[transport];
    const parts = [`⏱ ${Math.ceil(commuteTimer)}s`];
    if (cfg.stamina) parts.push(`⚡ ${Math.round(stamina)}`);
    if (cfg.fareRate > 0) parts.push(`💰 ¥${fareMeter.toFixed(1)}`);
    if (rainy) parts.push('🌧');
    if (cfg.riding && dwellTimer > 0) parts.push('🚏');
    info.textContent = parts.join('   ');
    info.style.display = '';
  } else {
    info.style.display = 'none';
  }
  const m = document.getElementById('msg')!;
  m.textContent = escaped ? '✨ YOU ESCAPED THE RAT RACE ✨' : messageT > 0 ? message : '';
  (document.getElementById('prompt') as HTMLElement).textContent = promptText();
  (document.getElementById('goal') as HTMLElement).textContent = goalText();
  // on-screen compass arrow pointing to the office
  const dx = LAYOUT.work.x - playerGroup.position.x;
  const dz = LAYOUT.work.z - playerGroup.position.z;
  const ang = Math.atan2(dx, -dz);
  (document.querySelector('#dir span') as HTMLElement).style.transform = `rotate(${ang}rad)`;
  (document.getElementById('dir-dist') as HTMLElement).textContent = `${Math.round(Math.hypot(dx, dz))}m`;
}
