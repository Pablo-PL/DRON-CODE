import * as THREE from 'three';
import { TimeOfDay, UiMode, WorldThemeId } from '../types';
import { getSharedPropTextures, getThemePBRTextures } from './textures';

export interface TimeOfDayMeta {
  id: TimeOfDay;
  label: string;
  shortLabel: string;
}

export const TIME_OF_DAY_OPTIONS: TimeOfDayMeta[] = [
  { id: 'day', label: 'Dzień', shortLabel: 'Dzień' },
  { id: 'golden', label: 'Złota godzina', shortLabel: 'Złota' },
  { id: 'night', label: 'Noc', shortLabel: 'Noc' },
];

export interface LightingPreset {
  bgHex: number;
  fogHex: number;
  fogDensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sunColor: number;
  sunIntensity: number;
  sunPos: [number, number, number];
  fillColor: number;
  fillIntensity: number;
  fillPos: [number, number, number];
  exposure: number;
  windowEmissive: number;
  lampEmissive: number;
  moteColor: number;
  moteOpacity: number;
}

export function getTimeOfDayPreset(tod: TimeOfDay, themeId: WorldThemeId): LightingPreset {
  if (tod === 'golden') {
    const fogMap: Record<WorldThemeId, number> = {
      lab: 0x3b3135,
      logistics: 0x42332a,
      rescue: 0x382d33,
      eco: 0x3d3629,
    };
    return {
      bgHex: 0x2f252b,
      fogHex: fogMap[themeId],
      fogDensity: 0.0155,
      hemiSky: 0xffcfa3,
      hemiGround: 0x2d2a38,
      hemiIntensity: 0.85,
      sunColor: 0xffb266,
      sunIntensity: 2.55,
      sunPos: [20, 10.5, 12],
      fillColor: 0x7ba4dc,
      fillIntensity: 0.92,
      fillPos: [-15, 9, -11],
      exposure: 1.12,
      windowEmissive: 1.15,
      lampEmissive: 1.35,
      moteColor: 0xf9c784,
      moteOpacity: 0.36,
    };
  }

  if (tod === 'night') {
    const fogMap: Record<WorldThemeId, number> = {
      lab: 0x10151e,
      logistics: 0x141315,
      rescue: 0x10141c,
      eco: 0x0f1713,
    };
    return {
      bgHex: 0x0c1119,
      fogHex: fogMap[themeId],
      fogDensity: 0.0185,
      hemiSky: 0x5c7ca8,
      hemiGround: 0x141820,
      hemiIntensity: 0.72,
      sunColor: 0x9ec4ef,
      sunIntensity: 1.55,
      sunPos: [-13, 19, 13],
      fillColor: 0xf0a65a,
      fillIntensity: 0.95,
      fillPos: [14, 10, -10],
      exposure: 1.18,
      windowEmissive: 1.85,
      lampEmissive: 2.1,
      moteColor: 0x9fb8d4,
      moteOpacity: 0.3,
    };
  }

  // Day preset (default crisp high-contrast industrial daylight)
  const fogMap: Record<WorldThemeId, number> = {
    lab: 0x8ea6bd,
    logistics: 0x9ea5ad,
    rescue: 0x8c9eae,
    eco: 0x8ea99e,
  };
  return {
    bgHex: 0x7b98b6,
    fogHex: fogMap[themeId],
    fogDensity: 0.0125,
    hemiSky: 0xdceafb,
    hemiGround: 0x3b444f,
    hemiIntensity: 0.95,
    sunColor: themeId === 'eco' ? 0xfff5df : 0xfff8ee,
    sunIntensity: 2.38,
    sunPos: [14, 21, 13],
    fillColor: 0x92bcf0,
    fillIntensity: 0.88,
    fillPos: [-14, 11, -11],
    exposure: 1.06,
    windowEmissive: 0.32,
    lampEmissive: 0.55,
    moteColor: 0xe6edf5,
    moteOpacity: 0.26,
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Deterministic gentle rolling hills height outside the flat compound plateau. */
function evalTerrainHeight(x: number, z: number, flatHalfX: number, flatHalfZ: number): number {
  const dx = Math.max(0, Math.abs(x) - flatHalfX);
  const dz = Math.max(0, Math.abs(z) - flatHalfZ);
  const edgeDist = Math.hypot(dx, dz);
  if (edgeDist <= 0.01) return 0;

  const ramp = smoothstep(0.5, 16, edgeDist);
  // Keep front camera corridor (+Z) gentler so orbiting never clips into a hill
  const frontFactor = z > flatHalfZ + 2 ? 0.38 : 1.0;

  const h1 = Math.sin(x * 0.085 + 0.6) * Math.cos(z * 0.075 - 0.3) * 2.1;
  const h2 = Math.sin((x + z) * 0.055 + 1.4) * 1.45;
  const h3 = Math.cos(x * 0.16 - z * 0.13) * 0.55;
  const bowl = Math.min(3.8, edgeDist * 0.065);
  return Math.max(0, (bowl + h1 + h2 + h3 + 1.1) * ramp * frontFactor);
}

// ============================================================================
// PROCEDURAL SKY DOME & LANDSCAPE TEXTURE GENERATORS (CACHED)
// ============================================================================

const skyCache = new Map<string, THREE.CanvasTexture>();
const terrainTexCache = new Map<string, { map: THREE.CanvasTexture; bump: THREE.CanvasTexture }>();
let roadTexCache: THREE.CanvasTexture | null = null;

export function markEnvironmentTexturesDirty(): void {
  for (const tex of skyCache.values()) {
    tex.needsUpdate = true;
  }
  for (const pair of terrainTexCache.values()) {
    pair.map.needsUpdate = true;
    pair.bump.needsUpdate = true;
  }
  if (roadTexCache) {
    roadTexCache.needsUpdate = true;
  }
}

function getSkyTexture(tod: TimeOfDay, themeId: WorldThemeId): THREE.CanvasTexture {
  const key = `${tod}:${themeId}`;
  const hit = skyCache.get(key);
  if (hit) return hit;

  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  if (tod === 'night') {
    grad.addColorStop(0.0, '#070b14');
    grad.addColorStop(0.32, '#0e1626');
    grad.addColorStop(0.5, '#1b2638');
    grad.addColorStop(0.6, '#131a24');
    grad.addColorStop(1.0, '#0c1017');
  } else if (tod === 'golden') {
    grad.addColorStop(0.0, '#1e2c48');
    grad.addColorStop(0.28, '#4c445c');
    grad.addColorStop(0.45, '#b86852');
    grad.addColorStop(0.53, '#f0a668');
    grad.addColorStop(0.62, '#5a433d');
    grad.addColorStop(1.0, '#292226');
  } else {
    // Crisp high-contrast daylight sky
    const horizon = themeId === 'eco' ? '#c9ded4' : themeId === 'logistics' ? '#d4d9de' : '#c6d9ea';
    grad.addColorStop(0.0, '#2f5f94');
    grad.addColorStop(0.28, '#5889ba');
    grad.addColorStop(0.48, '#9ec1de');
    grad.addColorStop(0.54, horizon);
    grad.addColorStop(0.66, '#586773');
    grad.addColorStop(1.0, '#2e3740');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const rand = mulberry32(tod === 'night' ? 771 : tod === 'golden' ? 882 : 993);

  if (tod === 'night') {
    // Crisp starfield in upper sky hemisphere
    for (let i = 0; i < 220; i++) {
      const sx = rand() * w;
      const sy = rand() * (h * 0.45);
      const a = 0.25 + rand() * 0.7;
      const r = rand() > 0.85 ? 1.5 : 0.9;
      ctx.fillStyle = `rgba(224,236,255,${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Subtle moon glow
    const mg = ctx.createRadialGradient(w * 0.24, h * 0.28, 3, w * 0.24, h * 0.28, 42);
    mg.addColorStop(0, 'rgba(220,238,255,0.85)');
    mg.addColorStop(0.3, 'rgba(155,195,240,0.22)');
    mg.addColorStop(1, 'rgba(155,195,240,0)');
    ctx.fillStyle = mg;
    ctx.fillRect(0, 0, w, h);
  } else {
    // Soft sun halo on horizon side
    const sunX = tod === 'golden' ? w * 0.68 : w * 0.64;
    const sunY = tod === 'golden' ? h * 0.46 : h * 0.25;
    const sunR = tod === 'golden' ? 86 : 64;
    const sg = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, sunR);
    sg.addColorStop(0, tod === 'golden' ? 'rgba(255,242,204,0.95)' : 'rgba(255,252,240,0.9)');
    sg.addColorStop(0.28, tod === 'golden' ? 'rgba(255,176,96,0.45)' : 'rgba(255,245,220,0.32)');
    sg.addColorStop(1, 'rgba(255,200,140,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, w, h);

    // Subtle high altitude cloud bands
    for (let i = 0; i < 18; i++) {
      const cx = rand() * w;
      const cy = h * (0.14 + rand() * 0.3);
      const cw = 36 + rand() * 78;
      const ch = 4 + rand() * 10;
      ctx.fillStyle =
        tod === 'golden'
          ? `rgba(255,206,164,${(0.08 + rand() * 0.14).toFixed(2)})`
          : `rgba(255,255,255,${(0.12 + rand() * 0.18).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(cx, cy, cw, ch, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  skyCache.set(key, tex);
  return tex;
}

function getTerrainTextures(themeId: WorldThemeId): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const hit = terrainTexCache.get(themeId);
  if (hit) return hit;

  const s = 512;
  const cCan = document.createElement('canvas');
  cCan.width = s;
  cCan.height = s;
  const cCtx = cCan.getContext('2d')!;

  const bCan = document.createElement('canvas');
  bCan.width = s;
  bCan.height = s;
  const bCtx = bCan.getContext('2d')!;

  // Distinct ground sector patchwork: agricultural crop strips + industrial sector fields
  const palettes: Record<WorldThemeId, [string, string, string, string]> = {
    lab: ['#3d4a44', '#4b594d', '#3a464f', '#566353'],
    logistics: ['#4a4d45', '#5c5848', '#444a4c', '#575342'],
    rescue: ['#3b444c', '#4a524e', '#36404a', '#4f5756'],
    eco: ['#3a5634', '#4b6b3a', '#63763b', '#334d2f'],
  };
  const [p0, p1, p2, p3] = palettes[themeId];
  const rand = mulberry32(themeId.charCodeAt(0) * 193 + 7);

  cCtx.fillStyle = p0;
  cCtx.fillRect(0, 0, s, s);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, s, s);

  // Agricultural / sector field parcels (4x4 mosaic of cultivated plots)
  const cell = s / 4;
  const colors = [p0, p1, p2, p3];
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      const col = colors[(gx * 3 + gy * 2) % colors.length];
      const px = gx * cell;
      const py = gy * cell;
      cCtx.fillStyle = col;
      cCtx.fillRect(px, py, cell, cell);

      // Cultivated furrow / solar row stripes alternating H/V per sector
      const horiz = (gx + gy) % 2 === 0;
      for (let k = 6; k < cell - 4; k += 10) {
        cCtx.fillStyle = k % 20 === 6 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.06)';
        bCtx.fillStyle = k % 20 === 6 ? '#606060' : '#a4a4a4';
        if (horiz) {
          cCtx.fillRect(px + 4, py + k, cell - 8, 4);
          bCtx.fillRect(px + 4, py + k, cell - 8, 4);
        } else {
          cCtx.fillRect(px + k, py + 4, 4, cell - 8);
          bCtx.fillRect(px + k, py + 4, 4, cell - 8);
        }
      }

      // Field boundary dirt/service hedge border
      cCtx.strokeStyle = 'rgba(24,28,22,0.34)';
      cCtx.lineWidth = 4;
      cCtx.strokeRect(px + 2, py + 2, cell - 4, cell - 4);
      bCtx.strokeStyle = '#484848';
      bCtx.lineWidth = 4;
      bCtx.strokeRect(px + 2, py + 2, cell - 4, cell - 4);
    }
  }

  // Organic soil / grass speckle across fields
  for (let i = 0; i < 1400; i++) {
    const x = rand() * s;
    const y = rand() * s;
    const sz = 1.5 + rand() * 3.5;
    cCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.09)';
    cCtx.fillRect(x, y, sz, sz);
    bCtx.fillStyle = rand() > 0.5 ? '#9e9e9e' : '#646464';
    bCtx.fillRect(x, y, sz, sz);
  }

  const map = new THREE.CanvasTexture(cCan);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(9, 9);
  map.anisotropy = 8;

  const bump = new THREE.CanvasTexture(bCan);
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(9, 9);
  bump.anisotropy = 4;

  const res = { map, bump };
  terrainTexCache.set(themeId, res);
  return res;
}

function getServiceRoadTexture(): THREE.CanvasTexture {
  if (roadTexCache) return roadTexCache;
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;

  // Dark weathered asphalt surface
  ctx.fillStyle = '#2a2f35';
  ctx.fillRect(0, 0, s, s);
  const rand = mulberry32(4141);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)';
    ctx.fillRect(rand() * s, rand() * s, 2.5, 2.5);
  }
  // Concrete curb edges
  ctx.fillStyle = '#535c66';
  ctx.fillRect(0, 0, 14, s);
  ctx.fillRect(s - 14, 0, 14, s);

  // Subtle industrial amber/white edge & dashed center lane stripe
  ctx.fillStyle = 'rgba(226,232,240,0.55)';
  ctx.fillRect(22, 0, 4, s);
  ctx.fillRect(s - 26, 0, 4, s);

  ctx.fillStyle = '#d99124';
  for (let y = 12; y < s; y += 64) {
    ctx.fillRect(s / 2 - 4, y, 8, 34);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 14);
  tex.anisotropy = 8;
  roadTexCache = tex;
  return tex;
}

/** Builds a Time-of-Day PMREM environment map for crisp metallic and carbon reflections. */
export function buildTimeOfDayPMREM(
  renderer: THREE.WebGLRenderer,
  tod: TimeOfDay
): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();

  const bg = tod === 'night' ? 0x101824 : tod === 'golden' ? 0x3b2e36 : 0x5c7ea0;
  envScene.background = new THREE.Color(bg);

  const overheadColor = tod === 'night' ? 0x4f74a3 : tod === 'golden' ? 0xffd19e : 0xffffff;
  const overhead = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshBasicMaterial({ color: overheadColor, side: THREE.DoubleSide })
  );
  overhead.position.set(0, 14, 0);
  overhead.rotation.x = Math.PI / 2;
  envScene.add(overhead);

  const keyPanelColor = tod === 'night' ? 0x8fb8e8 : tod === 'golden' ? 0xffa652 : 0xfff4df;
  const keyPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 8),
    new THREE.MeshBasicMaterial({ color: keyPanelColor, side: THREE.DoubleSide })
  );
  keyPanel.position.set(14, tod === 'golden' ? 4 : 8, 8);
  keyPanel.lookAt(0, 0, 0);
  envScene.add(keyPanel);

  const fillPanelColor = tod === 'night' ? 0xe0964a : tod === 'golden' ? 0x6f96cf : 0xb5d5f5;
  const fillPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 8),
    new THREE.MeshBasicMaterial({ color: fillPanelColor, side: THREE.DoubleSide })
  );
  fillPanel.position.set(-14, 6, -8);
  fillPanel.lookAt(0, 0, 0);
  envScene.add(fillPanel);

  const floorBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 36),
    new THREE.MeshBasicMaterial({
      color: tod === 'night' ? 0x181d24 : 0x343e38,
      side: THREE.DoubleSide,
    })
  );
  floorBounce.position.set(0, -6, 0);
  floorBounce.rotation.x = -Math.PI / 2;
  envScene.add(floorBounce);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt;
}

// ============================================================================
// LIVING DRONE-BASE WORLD ENVIRONMENT MANAGER
// ============================================================================

export class LivingBaseEnvironment {
  readonly group = new THREE.Group();
  private skyDome: THREE.Mesh;
  private skyMat: THREE.MeshBasicMaterial;
  private motePoints: THREE.Points;
  private moteMat: THREE.PointsMaterial;
  private moteSpeeds: Float32Array;

  // Dynamic animated refs rebuilt per arena size/theme
  private turbineHubs: { group: THREE.Group; speed: number }[] = [];
  private radarDishes: { group: THREE.Group; speed: number; phase: number }[] = [];
  private beaconMats: THREE.MeshStandardMaterial[] = [];
  private windowMats: THREE.MeshStandardMaterial[] = [];
  private lampMats: THREE.MeshStandardMaterial[] = [];
  private currentTod: TimeOfDay = 'day';
  private currentTheme: WorldThemeId = 'lab';

  constructor(scene: THREE.Scene) {
    const shared = getSharedPropTextures();

    this.skyMat = new THREE.MeshBasicMaterial({
      map: getSkyTexture('day', 'lab'),
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(96, 32, 20), this.skyMat);
    scene.add(this.skyDome);

    // Lightweight ambient drifting motes over the base
    const count = 84;
    const pos = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 24;
      pos[i * 3 + 1] = 0.5 + Math.random() * 5.8;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 22;
      speeds[i] = 0.14 + Math.random() * 0.25;
    }
    this.moteSpeeds = speeds;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.moteMat = new THREE.PointsMaterial({
      map: shared.moteSprite,
      color: 0xe6edf5,
      size: 0.15,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    });
    this.motePoints = new THREE.Points(geo, this.moteMat);
    scene.add(this.motePoints);
    scene.add(this.group);
  }

  applyTimeOfDay(tod: TimeOfDay, themeId: WorldThemeId): LightingPreset {
    this.currentTod = tod;
    this.currentTheme = themeId;
    const preset = getTimeOfDayPreset(tod, themeId);

    this.skyMat.map = getSkyTexture(tod, themeId);
    this.skyMat.needsUpdate = true;

    this.moteMat.color.setHex(preset.moteColor);
    this.moteMat.opacity = preset.moteOpacity;

    for (const wm of this.windowMats) {
      wm.emissiveIntensity = preset.windowEmissive;
    }
    for (const lm of this.lampMats) {
      lm.emissiveIntensity = preset.lampEmissive;
    }
    return preset;
  }

  rebuild(boardW: number, boardD: number, themeId: WorldThemeId, uiMode: UiMode, tod: TimeOfDay): void {
    this.disposeArenaChildren();
    this.currentTheme = themeId;
    this.currentTod = tod;
    const preset = getTimeOfDayPreset(tod, themeId);
    const shared = getSharedPropTextures();
    const themePbr = getThemePBRTextures(themeId, uiMode);
    const rand = mulberry32(Math.round(boardW * 31 + boardD * 17) + themeId.charCodeAt(0) * 97);

    const padW = boardW + 4.4;
    const padD = boardD + 4.4;
    const flatHalfX = padW * 0.5 + 1.8;
    const flatHalfZ = padD * 0.5 + 1.8;

    // 1. Expansive Sculpted Rolling Hills & Striped Sector Terrain
    const terrainGeo = new THREE.PlaneGeometry(148, 148, 64, 64);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      const h = evalTerrainHeight(vx, vz, flatHalfX, flatHalfZ);
      posAttr.setY(i, h);
    }
    terrainGeo.computeVertexNormals();
    const tTex = getTerrainTextures(themeId);
    const terrainMat = new THREE.MeshStandardMaterial({
      map: tTex.map,
      bumpMap: tTex.bump,
      bumpScale: 0.06,
      roughness: 0.94,
      metalness: 0.03,
    });
    const terrain = new THREE.Mesh(terrainGeo, terrainMat);
    terrain.position.y = -0.45;
    terrain.receiveShadow = true;
    this.group.add(terrain);

    // 2. Service Access Roads radiating out from the Technical Compound
    const roadTex = getServiceRoadTexture();
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.86,
      metalness: 0.06,
    });
    const roadEW = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 46), roadMat);
    roadEW.rotation.x = -Math.PI / 2;
    roadEW.rotation.z = Math.PI / 2;
    roadEW.position.set(0, -0.425, 0);
    roadEW.receiveShadow = true;
    this.group.add(roadEW);

    const roadN = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 24), roadMat);
    roadN.rotation.x = -Math.PI / 2;
    roadN.position.set(0, -0.424, -(padD * 0.5 + 11));
    roadN.receiveShadow = true;
    this.group.add(roadN);

    // 3. Dark High-Contrast Raised Technical Compound Pad + Arena Plinth
    // Darker surround increases readability of light/colored gameplay modules!
    const outerPadMat = new THREE.MeshStandardMaterial({
      color: 0x262c34,
      map: themePbr.apron.map,
      bumpMap: themePbr.apron.bumpMap,
      bumpScale: 0.035,
      roughnessMap: themePbr.apron.roughnessMap,
      roughness: 0.86,
      metalness: 0.18,
    });
    const outerPad = new THREE.Mesh(new THREE.BoxGeometry(padW, 0.12, padD), outerPadMat);
    outerPad.position.y = -0.39;
    outerPad.receiveShadow = true;
    this.group.add(outerPad);

    // Heavy Machined Arena Plinth (riveted steel side trim + dark diamond-plate deck)
    const plinthTopMat = new THREE.MeshStandardMaterial({
      color: 0x1b2027,
      map: shared.diamondPlate.map,
      bumpMap: shared.diamondPlate.bumpMap,
      bumpScale: 0.022,
      roughnessMap: shared.diamondPlate.roughnessMap,
      metalness: 0.5,
      roughness: 0.65,
    });
    const plinthSideMat = new THREE.MeshStandardMaterial({
      map: themePbr.plinthSide.map,
      bumpMap: themePbr.plinthSide.bumpMap,
      bumpScale: 0.038,
      roughnessMap: themePbr.plinthSide.roughnessMap,
      metalness: 0.48,
      roughness: 0.64,
    });
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(boardW + 0.28, 0.36, boardD + 0.28),
      [plinthSideMat, plinthSideMat, plinthTopMat, plinthTopMat, plinthSideMat, plinthSideMat]
    );
    plinth.position.y = -0.2;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    this.group.add(plinth);

    // Stepped safety collar around plinth
    const collar = new THREE.Mesh(
      new THREE.BoxGeometry(boardW + 0.72, 0.08, boardD + 0.72),
      new THREE.MeshStandardMaterial({
        color: 0x20262f,
        map: shared.diamondPlate.map,
        bumpMap: shared.diamondPlate.bumpMap,
        bumpScale: 0.02,
        metalness: 0.45,
        roughness: 0.66,
      })
    );
    collar.position.y = -0.34;
    collar.receiveShadow = true;
    this.group.add(collar);

    // 4. Perimeter Industrial Fence & Barriers around the outer pad (InstancedMesh)
    this.buildPerimeterFence(padW, padD, shared);

    // 5. Corner Floodlight & Aviation Beacon Masts (4 corners of outer pad)
    this.buildFloodlightMasts(padW, padD, preset, shared, themeId);

    // 6. Background Architecture via InstancedMesh (Hangars, Silos, Shipping Containers)
    this.buildBackgroundStructures(flatHalfX, flatHalfZ, preset, shared, themeId);

    // 7. Animated Living Landmarks: Wind Turbines & Rotating Radar Dishes on distant rises
    this.buildTurbinesAndRadars(flatHalfX, flatHalfZ, preset, shared);

    // 8. Distant Vegetation Tufts / Pines & Field Boulders via InstancedMesh
    this.buildOuterVegetation(flatHalfX, flatHalfZ, rand, themeId);
  }

  private buildPerimeterFence(
    padW: number,
    padD: number,
    shared: ReturnType<typeof getSharedPropTextures>
  ): void {
    const hx = padW * 0.5 - 0.14;
    const hz = padD * 0.5 - 0.14;
    const postPositions: [number, number][] = [];
    const barrierTransforms: { x: number; z: number; rotY: number }[] = [];

    const step = 1.65;
    for (let x = -hx; x <= hx + 0.01; x += step) {
      const clampedX = Math.min(hx, x);
      // Leave road gate open at north center
      if (Math.abs(clampedX) > 1.55) {
        postPositions.push([clampedX, -hz]);
      }
      postPositions.push([clampedX, hz]);
    }
    for (let z = -hz + step; z < hz - 0.3; z += step) {
      // Leave EW service road gate open at center
      if (Math.abs(z) > 1.6) {
        postPositions.push([-hx, z]);
        postPositions.push([hx, z]);
      }
    }

    // Corner Jersey concrete safety barriers
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        barrierTransforms.push({ x: sx * (hx - 0.85), z: sz * (hz - 0.16), rotY: 0 });
        barrierTransforms.push({ x: sx * (hx - 0.16), z: sz * (hz - 0.85), rotY: Math.PI / 2 });
      }
    }

    const dummy = new THREE.Object3D();
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x4b5563,
      map: shared.droneBrushed.map,
      metalness: 0.65,
      roughness: 0.45,
    });
    const postGeo = new THREE.CylinderGeometry(0.036, 0.044, 0.62, 6);
    const postInst = new THREE.InstancedMesh(postGeo, postMat, postPositions.length);
    postInst.castShadow = true;
    postPositions.forEach(([px, pz], i) => {
      dummy.position.set(px, -0.04, pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postInst.setMatrixAt(i, dummy.matrix);
    });
    postInst.instanceMatrix.needsUpdate = true;
    this.group.add(postInst);

    // Horizontal top rail segments framing the perimeter cleanly
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.55,
      roughness: 0.5,
    });
    const railSegs: { x: number; z: number; len: number; rotY: number }[] = [
      { x: 0, z: hz, len: padW - 0.3, rotY: 0 },
      { x: -(hx + 1.55) * 0.5, z: -hz, len: Math.max(0.4, hx - 1.55), rotY: 0 },
      { x: (hx + 1.55) * 0.5, z: -hz, len: Math.max(0.4, hx - 1.55), rotY: 0 },
      { x: -hx, z: -(hz + 1.6) * 0.5, len: Math.max(0.4, hz - 1.6), rotY: Math.PI / 2 },
      { x: -hx, z: (hz + 1.6) * 0.5, len: Math.max(0.4, hz - 1.6), rotY: Math.PI / 2 },
      { x: hx, z: -(hz + 1.6) * 0.5, len: Math.max(0.4, hz - 1.6), rotY: Math.PI / 2 },
      { x: hx, z: (hz + 1.6) * 0.5, len: Math.max(0.4, hz - 1.6), rotY: Math.PI / 2 },
    ];
    for (const seg of railSegs) {
      for (const ry of [0.16, -0.02]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(seg.len, 0.032, 0.032), railMat);
        bar.position.set(seg.x, ry, seg.z);
        bar.rotation.y = seg.rotY;
        this.group.add(bar);
      }
    }

    const barrierMat = new THREE.MeshStandardMaterial({
      map: shared.hazardMetal.map,
      bumpMap: shared.hazardMetal.bumpMap,
      bumpScale: 0.025,
      metalness: 0.35,
      roughness: 0.65,
    });
    const barrierGeo = new THREE.BoxGeometry(1.15, 0.34, 0.24);
    const barrierInst = new THREE.InstancedMesh(barrierGeo, barrierMat, barrierTransforms.length);
    barrierInst.castShadow = true;
    barrierInst.receiveShadow = true;
    barrierTransforms.forEach((b, i) => {
      dummy.position.set(b.x, -0.17, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      barrierInst.setMatrixAt(i, dummy.matrix);
    });
    barrierInst.instanceMatrix.needsUpdate = true;
    this.group.add(barrierInst);
  }

  private buildFloodlightMasts(
    padW: number,
    padD: number,
    preset: LightingPreset,
    shared: ReturnType<typeof getSharedPropTextures>,
    themeId: WorldThemeId
  ): void {
    const hx = padW * 0.5 - 0.55;
    const hz = padD * 0.5 - 0.55;
    const poleMat = new THREE.MeshStandardMaterial({
      map: shared.hazardMetal.map,
      bumpMap: shared.hazardMetal.bumpMap,
      bumpScale: 0.024,
      metalness: 0.62,
      roughness: 0.5,
    });
    const headMat = new THREE.MeshStandardMaterial({
      color: 0x262e38,
      map: shared.droneBrushed.map,
      metalness: 0.68,
      roughness: 0.42,
    });

    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfff8eb,
      emissive: 0xffe4b8,
      emissiveIntensity: preset.lampEmissive,
      roughness: 0.2,
    });
    this.lampMats.push(lampMat);

    const beaconColor = themeId === 'eco' ? 0xd97706 : 0xdc2626;
    const corners: [number, number][] = [
      [-hx, -hz],
      [hx, -hz],
      [-hx, hz],
      [hx, hz],
    ];

    for (const [cx, cz] of corners) {
      const g = new THREE.Group();
      g.position.set(cx, -0.33, cz);
      g.lookAt(0, -0.33, 0);

      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.24, 8), headMat);
      base.position.y = 0.12;
      base.castShadow = true;
      g.add(base);

      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, 2.35, 10), poleMat);
      mast.position.y = 1.32;
      mast.castShadow = true;
      g.add(mast);

      const crossBar = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.14, 0.24), headMat);
      crossBar.position.set(0, 2.46, 0.1);
      crossBar.rotation.x = 0.42;
      crossBar.castShadow = true;
      g.add(crossBar);

      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.045, 0.18), lampMat);
      lamp.position.set(0, 2.4, 0.13);
      lamp.rotation.x = 0.42;
      g.add(lamp);

      const beaconMat = new THREE.MeshStandardMaterial({
        color: beaconColor,
        emissive: beaconColor,
        emissiveIntensity: 1.4,
        roughness: 0.2,
      });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), beaconMat);
      beacon.position.set(0, 2.62, 0);
      g.add(beacon);
      this.beaconMats.push(beaconMat);

      this.group.add(g);
    }
  }

  private buildBackgroundStructures(
    flatHalfX: number,
    flatHalfZ: number,
    preset: LightingPreset,
    shared: ReturnType<typeof getSharedPropTextures>,
    themeId: WorldThemeId
  ): void {
    const dummy = new THREE.Object3D();

    // A. Drone Hangars (2 large arched/gabled industrial bays behind North-West and North-East perimeter)
    const hangarSpecs: { x: number; z: number; rotY: number; scale: number }[] = [
      { x: -(flatHalfX + 4.8), z: -(flatHalfZ + 3.6), rotY: 0.25, scale: 1.05 },
      { x: flatHalfX + 5.2, z: -(flatHalfZ + 4.4), rotY: -0.35, scale: 0.96 },
    ];
    const hangarBodyMat = new THREE.MeshStandardMaterial({
      color: themeId === 'eco' ? 0x5c6758 : themeId === 'logistics' ? 0x5e6268 : 0x525c6a,
      map: shared.droneBrushed.map,
      bumpMap: shared.droneBrushed.bumpMap,
      bumpScale: 0.025,
      metalness: 0.45,
      roughness: 0.62,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: themeId === 'rescue' ? 0x7c3434 : themeId === 'logistics' ? 0x8f6b28 : 0x363f4b,
      map: shared.diamondPlate.map,
      metalness: 0.5,
      roughness: 0.55,
    });
    const windowMat = new THREE.MeshStandardMaterial({
      color: 0xffe4ad,
      emissive: 0xffb85c,
      emissiveIntensity: preset.windowEmissive,
      roughness: 0.2,
    });
    this.windowMats.push(windowMat);

    const hBodyGeo = new THREE.BoxGeometry(5.2, 2.2, 3.8);
    const hRoofGeo = new THREE.CylinderGeometry(1.9, 1.9, 5.3, 12, 1, false, 0, Math.PI);
    hRoofGeo.rotateZ(Math.PI / 2);

    const hBodyInst = new THREE.InstancedMesh(hBodyGeo, hangarBodyMat, hangarSpecs.length);
    const hRoofInst = new THREE.InstancedMesh(hRoofGeo, roofMat, hangarSpecs.length);
    hBodyInst.castShadow = true;
    hBodyInst.receiveShadow = true;
    hRoofInst.castShadow = true;

    hangarSpecs.forEach((h, i) => {
      const groundY = -0.45 + evalTerrainHeight(h.x, h.z, flatHalfX, flatHalfZ);
      dummy.position.set(h.x, groundY + 1.0 * h.scale, h.z);
      dummy.rotation.set(0, h.rotY, 0);
      dummy.scale.setScalar(h.scale);
      dummy.updateMatrix();
      hBodyInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(h.x, groundY + 2.08 * h.scale, h.z);
      dummy.updateMatrix();
      hRoofInst.setMatrixAt(i, dummy.matrix);

      // Glowing bay door strip & roof beacon on each hangar
      const door = new THREE.Mesh(new THREE.BoxGeometry(2.6 * h.scale, 1.15 * h.scale, 0.12), windowMat);
      const fwdX = Math.sin(h.rotY) * (1.92 * h.scale);
      const fwdZ = Math.cos(h.rotY) * (1.92 * h.scale);
      door.position.set(h.x + fwdX, groundY + 0.65 * h.scale, h.z + fwdZ);
      door.rotation.y = h.rotY;
      this.group.add(door);
    });
    hBodyInst.instanceMatrix.needsUpdate = true;
    hRoofInst.instanceMatrix.needsUpdate = true;
    this.group.add(hBodyInst, hRoofInst);

    // B. Agricultural / Fuel Silos (InstancedMesh clusters along East & West background)
    const siloPos: { x: number; z: number; h: number }[] = [
      { x: flatHalfX + 4.4, z: 2.8, h: 3.4 },
      { x: flatHalfX + 6.1, z: 2.4, h: 3.8 },
      { x: flatHalfX + 5.2, z: 4.3, h: 2.9 },
      { x: -(flatHalfX + 6.2), z: 2.6, h: 3.3 },
      { x: -(flatHalfX + 7.7), z: 1.9, h: 2.8 },
    ];
    const siloMat = new THREE.MeshStandardMaterial({
      color: themeId === 'eco' ? 0xb4bea8 : 0x9aa6b4,
      map: shared.canisterShell.map,
      bumpMap: shared.canisterShell.bumpMap,
      bumpScale: 0.03,
      roughnessMap: shared.canisterShell.roughnessMap,
      metalness: 0.52,
      roughness: 0.55,
    });
    const siloDomeMat = new THREE.MeshStandardMaterial({
      color: 0x3b4552,
      metalness: 0.62,
      roughness: 0.44,
    });
    const siloCylInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.74, 0.78, 1, 16),
      siloMat,
      siloPos.length
    );
    const siloCapInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.74, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
      siloDomeMat,
      siloPos.length
    );
    siloCylInst.castShadow = true;
    siloCylInst.receiveShadow = true;
    siloCapInst.castShadow = true;

    siloPos.forEach((s, i) => {
      const gy = -0.45 + evalTerrainHeight(s.x, s.z, flatHalfX, flatHalfZ);
      dummy.position.set(s.x, gy + s.h * 0.5 - 0.1, s.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, s.h, 1);
      dummy.updateMatrix();
      siloCylInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x, gy + s.h - 0.12, s.z);
      dummy.scale.set(1, 0.75, 1);
      dummy.updateMatrix();
      siloCapInst.setMatrixAt(i, dummy.matrix);
    });
    siloCylInst.instanceMatrix.needsUpdate = true;
    siloCapInst.instanceMatrix.needsUpdate = true;
    this.group.add(siloCylInst, siloCapInst);

    // C. Stacked Industrial Shipping Containers (InstancedMesh with per-instance color)
    const containers: { x: number; z: number; yOff: number; rotY: number; color: number }[] = [
      { x: -(flatHalfX + 3.4), z: 4.5, yOff: 0, rotY: 0.08, color: 0xb4532a },
      { x: -(flatHalfX + 3.4), z: 6.1, yOff: 0, rotY: 0.06, color: 0x3b638a },
      { x: -(flatHalfX + 3.4), z: 4.5, yOff: 1.15, rotY: 0.12, color: 0xc28a2e },
      { x: flatHalfX + 3.5, z: -2.2, yOff: 0, rotY: -0.1, color: 0x3d6d52 },
      { x: flatHalfX + 3.5, z: -3.8, yOff: 0, rotY: -0.05, color: 0xb4532a },
      { x: -3.8, z: -(flatHalfZ + 4.4), yOff: 0, rotY: Math.PI / 2 + 0.04, color: 0x456686 },
      { x: 4.0, z: -(flatHalfZ + 4.6), yOff: 0, rotY: Math.PI / 2 - 0.06, color: 0xc28a2e },
    ];
    const contMat = new THREE.MeshStandardMaterial({
      map: shared.techCrate.map,
      bumpMap: shared.techCrate.bumpMap,
      bumpScale: 0.035,
      metalness: 0.42,
      roughness: 0.62,
    });
    const contInst = new THREE.InstancedMesh(new THREE.BoxGeometry(2.8, 1.15, 1.2), contMat, containers.length);
    contInst.castShadow = true;
    contInst.receiveShadow = true;
    const tmpColor = new THREE.Color();
    containers.forEach((c, i) => {
      const gy = -0.45 + evalTerrainHeight(c.x, c.z, flatHalfX, flatHalfZ);
      dummy.position.set(c.x, gy + 0.56 + c.yOff, c.z);
      dummy.rotation.set(0, c.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      contInst.setMatrixAt(i, dummy.matrix);
      tmpColor.setHex(c.color);
      contInst.setColorAt(i, tmpColor);
    });
    contInst.instanceMatrix.needsUpdate = true;
    if (contInst.instanceColor) contInst.instanceColor.needsUpdate = true;
    this.group.add(contInst);
  }

  private buildTurbinesAndRadars(
    flatHalfX: number,
    flatHalfZ: number,
    _preset: LightingPreset,
    shared: ReturnType<typeof getSharedPropTextures>
  ): void {
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0xdce2e8,
      map: shared.droneBrushed.map,
      metalness: 0.35,
      roughness: 0.48,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0xc42828,
      roughness: 0.45,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x3b4450,
      map: shared.diamondPlate.map,
      metalness: 0.65,
      roughness: 0.45,
    });

    // 3 Distant Wind Turbines along the rolling hillside ridge
    const turbineSpots: [number, number, number][] = [
      [-(flatHalfX + 11.5), -(flatHalfZ + 11.0), 1.45],
      [flatHalfX + 11.0, -(flatHalfZ + 13.5), 1.15],
      [flatHalfX + 14.5, 4.5, 1.7],
    ];
    for (const [tx, tz, spd] of turbineSpots) {
      const gy = -0.45 + evalTerrainHeight(tx, tz, flatHalfX, flatHalfZ);
      const tGroup = new THREE.Group();
      tGroup.position.set(tx, gy, tz);
      tGroup.lookAt(0, gy, 0);

      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.28, 7.6, 10), towerMat);
      mast.position.y = 3.8;
      mast.castShadow = true;
      tGroup.add(mast);

      const nacelle = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.42, 0.95), towerMat);
      nacelle.position.set(0, 7.65, 0.1);
      tGroup.add(nacelle);

      const hub = new THREE.Group();
      hub.position.set(0, 7.65, 0.6);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.36, 10), accentMat);
      nose.rotation.x = Math.PI / 2;
      nose.position.z = 0.15;
      hub.add(nose);

      const bladeGeo = new THREE.BoxGeometry(0.16, 2.75, 0.05);
      bladeGeo.translate(0, 1.38, 0);
      for (let b = 0; b < 3; b++) {
        const blade = new THREE.Mesh(bladeGeo, towerMat);
        blade.rotation.z = (b / 3) * Math.PI * 2;
        hub.add(blade);
      }
      hub.rotation.z = tx * 0.4;
      tGroup.add(hub);
      this.turbineHubs.push({ group: hub, speed: spd });

      const beaconMat = new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        emissive: 0xdc2626,
        emissiveIntensity: 1.5,
      });
      const bMesh = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), beaconMat);
      bMesh.position.set(0, 8.05, 0);
      tGroup.add(bMesh);
      this.beaconMats.push(beaconMat);

      this.group.add(tGroup);
    }

    // 2 Rotating Telemetry Radar Towers flanking the compound
    const radarSpots: [number, number, number][] = [
      [-(flatHalfX + 4.4), -(flatHalfZ + 8.6), 0.72],
      [flatHalfX + 7.2, -(flatHalfZ + 0.6), -0.58],
    ];
    for (const [rx, rz, rSpd] of radarSpots) {
      const gy = -0.45 + evalTerrainHeight(rx, rz, flatHalfX, flatHalfZ);
      const rGroup = new THREE.Group();
      rGroup.position.set(rx, gy, rz);

      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.44, 3.2, 6), steelMat);
      pedestal.position.y = 1.6;
      pedestal.castShadow = true;
      rGroup.add(pedestal);

      const dishPivot = new THREE.Group();
      dishPivot.position.y = 3.4;

      const dish = new THREE.Mesh(
        new THREE.SphereGeometry(0.82, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.34),
        towerMat
      );
      dish.rotation.x = Math.PI * 0.62;
      dishPivot.add(dish);

      const feedHorn = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.65, 6), accentMat);
      feedHorn.rotation.x = Math.PI * 0.32;
      feedHorn.position.set(0, 0.14, 0.42);
      dishPivot.add(feedHorn);

      rGroup.add(dishPivot);
      this.radarDishes.push({ group: dishPivot, speed: rSpd, phase: rx });

      const beaconMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.3,
      });
      const bDot = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), beaconMat);
      bDot.position.set(0, 3.95, 0);
      rGroup.add(bDot);
      this.beaconMats.push(beaconMat);

      this.group.add(rGroup);
    }
  }

  private buildOuterVegetation(
    flatHalfX: number,
    flatHalfZ: number,
    rand: () => number,
    themeId: WorldThemeId
  ): void {
    const trees: { x: number; z: number; sc: number }[] = [];
    const bushes: { x: number; z: number; sc: number }[] = [];

    const countTrees = themeId === 'eco' ? 68 : 44;
    for (let attempt = 0; attempt < 360 && trees.length < countTrees; attempt++) {
      const angle = rand() * Math.PI * 2;
      const rad = Math.max(flatHalfX, flatHalfZ) + 4.2 + rand() * 24;
      const x = Math.cos(angle) * rad;
      const z = Math.sin(angle) * rad;
      // Keep compound, access roads, and front low camera lane unobstructed
      if (Math.abs(x) < flatHalfX + 3.2 && Math.abs(z) < flatHalfZ + 3.2) continue;
      if (Math.abs(z) < 2.6 || (z < 0 && Math.abs(x) < 2.6)) continue;
      if (z > flatHalfZ + 1.5 && Math.abs(x) < 5.5) continue;
      // Keep away from hangars
      if (Math.hypot(x + flatHalfX + 4.8, z + flatHalfZ + 3.6) < 4.5) continue;
      if (Math.hypot(x - (flatHalfX + 5.2), z + flatHalfZ + 4.4) < 4.5) continue;

      trees.push({ x, z, sc: 0.8 + rand() * 0.95 });
    }

    for (let attempt = 0; attempt < 220 && bushes.length < 48; attempt++) {
      const angle = rand() * Math.PI * 2;
      const rad = Math.max(flatHalfX, flatHalfZ) + 2.5 + rand() * 19;
      const x = Math.cos(angle) * rad;
      const z = Math.sin(angle) * rad;
      if (Math.abs(x) < flatHalfX + 1.5 && Math.abs(z) < flatHalfZ + 1.5) continue;
      if (Math.abs(z) < 2.2 || (z < 0 && Math.abs(x) < 2.2)) continue;
      bushes.push({ x, z, sc: 0.65 + rand() * 0.85 });
    }

    const dummy = new THREE.Object3D();
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4f3b28, roughness: 0.94 });
    const leafHex = themeId === 'eco' ? 0x2f6835 : themeId === 'rescue' ? 0x344c44 : 0x36593a;
    const foliageMat = new THREE.MeshStandardMaterial({ color: leafHex, roughness: 0.88 });
    const bushMat = new THREE.MeshStandardMaterial({
      color: themeId === 'eco' ? 0x45793a : 0x466343,
      roughness: 0.9,
    });

    if (trees.length > 0) {
      const trunkInst = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.08, 0.14, 0.85, 6),
        trunkMat,
        trees.length
      );
      const cone1Inst = new THREE.InstancedMesh(new THREE.ConeGeometry(0.62, 1.35, 7), foliageMat, trees.length);
      const cone2Inst = new THREE.InstancedMesh(new THREE.ConeGeometry(0.46, 1.05, 7), foliageMat, trees.length);
      trunkInst.castShadow = true;
      cone1Inst.castShadow = true;
      cone2Inst.castShadow = true;

      trees.forEach((t, i) => {
        const gy = -0.45 + evalTerrainHeight(t.x, t.z, flatHalfX, flatHalfZ);
        dummy.rotation.set(0, t.x * 0.7, 0);
        dummy.scale.setScalar(t.sc);

        dummy.position.set(t.x, gy + 0.4 * t.sc, t.z);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(t.x, gy + 1.25 * t.sc, t.z);
        dummy.updateMatrix();
        cone1Inst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(t.x, gy + 1.98 * t.sc, t.z);
        dummy.updateMatrix();
        cone2Inst.setMatrixAt(i, dummy.matrix);
      });
      trunkInst.instanceMatrix.needsUpdate = true;
      cone1Inst.instanceMatrix.needsUpdate = true;
      cone2Inst.instanceMatrix.needsUpdate = true;
      this.group.add(trunkInst, cone1Inst, cone2Inst);
    }

    if (bushes.length > 0) {
      const bushInst = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.38, 0), bushMat, bushes.length);
      bushInst.castShadow = true;
      bushInst.receiveShadow = true;
      bushes.forEach((b, i) => {
        const gy = -0.45 + evalTerrainHeight(b.x, b.z, flatHalfX, flatHalfZ);
        dummy.position.set(b.x, gy + 0.16 * b.sc, b.z);
        dummy.rotation.set(b.x, b.z, 0.2);
        dummy.scale.set(b.sc * 1.25, b.sc * 0.72, b.sc * 1.1);
        dummy.updateMatrix();
        bushInst.setMatrixAt(i, dummy.matrix);
      });
      bushInst.instanceMatrix.needsUpdate = true;
      this.group.add(bushInst);
    }
  }

  update(dt: number, elapsed: number): void {
    // 1. Spin distant wind turbines
    for (const t of this.turbineHubs) {
      t.group.rotation.z -= dt * t.speed;
    }

    // 2. Sweep telemetry radar dishes
    for (const r of this.radarDishes) {
      r.group.rotation.y += dt * r.speed;
    }

    // 3. Pulse aviation beacons (stronger at golden hour and night)
    const nightBoost = this.currentTod === 'night' ? 1.55 : this.currentTod === 'golden' ? 1.25 : 0.85;
    for (let i = 0; i < this.beaconMats.length; i++) {
      const wave = Math.sin(elapsed * 4.2 + i * 1.15);
      this.beaconMats[i].emissiveIntensity = (wave > 0.25 ? 2.1 : 0.28) * nightBoost;
    }

    // 4. Gently drift atmospheric motes
    const posAttr = this.motePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const count = this.moteSpeeds.length;
    const isSnow = this.currentTheme === 'rescue';
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      if (isSnow) {
        arr[idx + 1] -= dt * this.moteSpeeds[i] * 1.35;
        arr[idx] += Math.sin(elapsed * 0.9 + i) * dt * 0.14;
        if (arr[idx + 1] < 0.3) arr[idx + 1] = 6.0;
      } else {
        arr[idx + 1] += Math.sin(elapsed * 0.7 + i * 1.3) * dt * 0.08;
        arr[idx] += dt * this.moteSpeeds[i] * 0.28;
        if (arr[idx] > 12) arr[idx] = -12;
      }
    }
    posAttr.needsUpdate = true;
  }

  private disposeArenaChildren(): void {
    this.turbineHubs = [];
    this.radarDishes = [];
    this.beaconMats = [];
    this.windowMats = [];
    this.lampMats = [];

    this.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) m.dispose();
      }
    });
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
  }

  dispose(): void {
    this.disposeArenaChildren();
    this.skyDome.geometry.dispose();
    this.skyMat.dispose();
    this.motePoints.geometry.dispose();
    this.moteMat.dispose();
    this.skyDome.parent?.remove(this.skyDome);
    this.motePoints.parent?.remove(this.motePoints);
    this.group.parent?.remove(this.group);
  }
}
