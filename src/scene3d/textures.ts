import * as THREE from 'three';
import { UiMode, WorldThemeId } from '../types';
import { getWorldTheme } from './themes';

export interface PBRSurface {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

export interface ThemePBRTextures {
  floorA: PBRSurface;
  floorB: PBRSurface;
  wallSide: PBRSurface;
  wallCap: PBRSurface;
  apron: PBRSurface;
  plinthSide: PBRSurface;
  helipad: PBRSurface;
  dropzone: PBRSurface;
  charger: PBRSurface;
  fogCube: THREE.CanvasTexture;
  skyBackdrop: THREE.CanvasTexture;
}

export interface SharedPropTextures {
  droneCarbon: PBRSurface;
  droneBrushed: PBRSurface;
  rotorBlur: THREE.CanvasTexture;
  softShadow: THREE.CanvasTexture;
  moteSprite: THREE.CanvasTexture;
  cardboard: PBRSurface;
  techCrate: PBRSurface;
  medkitCase: PBRSurface;
  canisterShell: PBRSurface;
  heavyIron: PBRSurface;
  diamondPlate: PBRSurface;
  hazardMetal: PBRSurface;
  energyBarrier: THREE.CanvasTexture;
  scanDish: PBRSurface;
  windPushGrille: PBRSurface;
  windDrainGrille: PBRSurface;
}

const themePbrCache = new Map<string, ThemePBRTextures>();
let sharedPropCache: SharedPropTextures | null = null;
const cachedTexturesSet = new Set<THREE.Texture>();

export function isCachedProceduralTexture(tex: THREE.Texture | null | undefined): boolean {
  return Boolean(tex && cachedTexturesSet.has(tex));
}

export function markAllProceduralTexturesDirty(): void {
  for (const tex of cachedTexturesSet) {
    tex.needsUpdate = true;
  }
}

// Fast deterministic PRNG (Mulberry32) so procedural textures stay sharp and reproducible
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2d(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function numToHex(n: number): string {
  return `#${(n & 0xffffff).toString(16).padStart(6, '0')}`;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function rgba(r: number, g: number, b: number, a = 1): string {
  return `rgba(${clampByte(r)},${clampByte(g)},${clampByte(b)},${a})`;
}

function makeCanvas(w: number, h = w): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function wrapTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  cachedTexturesSet.add(tex);
  return tex;
}

/** Paint multi-scale deterministic grain onto a canvas for concrete, metal, stone, or asphalt. */
function paintGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  baseRgb: [number, number, number],
  variance: number,
  seed: number,
  streakX = 0,
  streakY = 0
): void {
  const img = ctx.createImageData(w, h);
  const data = img.data;
  const [br, bg, bb] = baseRgb;

  // Coarse 4px noise grid for subtle tonal mottling
  const gw = Math.ceil(w / 4) + 1;
  const gh = Math.ceil(h / 4) + 1;
  const coarse = new Float32Array(gw * gh);
  for (let cy = 0; cy < gh; cy++) {
    for (let cx = 0; cx < gw; cx++) {
      coarse[cy * gw + cx] = (hash2d(cx % (gw - 1), cy % (gh - 1), seed + 17) - 0.5) * 2;
    }
  }

  for (let y = 0; y < h; y++) {
    const gy = y >> 2;
    const fy = (y & 3) * 0.25;
    const rowStreak = streakX > 0 ? (hash2d(0, y, seed + 91) - 0.5) * streakX : 0;
    for (let x = 0; x < w; x++) {
      const gx = x >> 2;
      const fx = (x & 3) * 0.25;
      const c00 = coarse[gy * gw + gx];
      const c10 = coarse[gy * gw + gx + 1];
      const c01 = coarse[(gy + 1) * gw + gx];
      const c11 = coarse[(gy + 1) * gw + gx + 1];
      const top = c00 + (c10 - c00) * fx;
      const bot = c01 + (c11 - c01) * fx;
      const mottle = (top + (bot - top) * fy) * variance * 0.65;

      const fine = (hash2d(x, y, seed) - 0.5) * variance;
      const colStreak = streakY > 0 ? (hash2d(x, 0, seed + 131) - 0.5) * streakY : 0;
      const delta = mottle + fine + rowStreak + colStreak;

      const idx = (y * w + x) * 4;
      data[idx] = clampByte(br + delta);
      data[idx + 1] = clampByte(bg + delta);
      data[idx + 2] = clampByte(bb + delta);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Paint a 3D-looking chamfered bolt/rivet onto albedo + bump + roughness canvases. */
function drawBolt(
  cCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  dark: boolean
): void {
  // Recess halo
  cCtx.fillStyle = 'rgba(0,0,0,0.34)';
  cCtx.beginPath();
  cCtx.arc(x + 1, y + 1, radius + 1.2, 0, Math.PI * 2);
  cCtx.fill();

  // Bolt head
  cCtx.fillStyle = dark ? '#5b636e' : '#85909d';
  cCtx.beginPath();
  cCtx.arc(x, y, radius, 0, Math.PI * 2);
  cCtx.fill();

  // Specular highlight top-left
  cCtx.fillStyle = 'rgba(255,255,255,0.42)';
  cCtx.beginPath();
  cCtx.arc(x - radius * 0.28, y - radius * 0.28, radius * 0.42, 0, Math.PI * 2);
  cCtx.fill();

  // Hex slot
  cCtx.fillStyle = 'rgba(0,0,0,0.45)';
  cCtx.beginPath();
  cCtx.arc(x, y, radius * 0.42, 0, Math.PI * 2);
  cCtx.fill();

  // Bump: raised head, sunken slot
  bCtx.fillStyle = '#e5e5e5';
  bCtx.beginPath();
  bCtx.arc(x, y, radius, 0, Math.PI * 2);
  bCtx.fill();
  bCtx.fillStyle = '#555555';
  bCtx.beginPath();
  bCtx.arc(x, y, radius * 0.42, 0, Math.PI * 2);
  bCtx.fill();

  // Roughness: metallic bolt head is glossier
  rCtx.fillStyle = '#484848';
  rCtx.beginPath();
  rCtx.arc(x, y, radius, 0, Math.PI * 2);
  rCtx.fill();
}

/** Paint diagonal warning hazard band across a rectangular strip. */
function drawHazardBand(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  colorA: string,
  colorB: string,
  stripeW: number
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = colorA;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = colorB;
  for (let sx = x - h - stripeW; sx < x + w + h; sx += stripeW * 2) {
    ctx.beginPath();
    ctx.moveTo(sx, y + h);
    ctx.lineTo(sx + stripeW, y + h);
    ctx.lineTo(sx + stripeW + h, y);
    ctx.lineTo(sx + h, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// ============================================================================
// 1. FLOOR TILE PBR TEXTURES (256x256 albedo + bump + roughness)
// ============================================================================

function createFloorTilePBR(
  baseHex: string,
  themeId: WorldThemeId,
  dark: boolean,
  variant: 0 | 1
): PBRSurface {
  const s = 256;
  const seed = (variant + 1) * 101 + (dark ? 53 : 11) + themeId.charCodeAt(0) * 19;
  const rand = mulberry32(seed);
  const baseRgb = hexToRgb(baseHex);

  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  // Base material grain per theme
  if (themeId === 'lab') {
    paintGrain(cCtx, s, s, baseRgb, dark ? 14 : 11, seed, 5, 0);
    paintGrain(bCtx, s, s, [132, 132, 132], 14, seed + 2, 4, 0);
    paintGrain(rCtx, s, s, [dark ? 112 : 124, dark ? 112 : 124, dark ? 112 : 124], 22, seed + 3, 6, 0);

    // Subtle epoxy micro-flecks
    for (let i = 0; i < 110; i++) {
      const fx = rand() * s;
      const fy = rand() * s;
      cCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
      cCtx.fillRect(fx, fy, 2, 2);
    }

    // Recessed perimeter seam + inner beveled tech tile border
    cCtx.strokeStyle = dark ? 'rgba(0,0,0,0.52)' : 'rgba(24,30,38,0.22)';
    cCtx.lineWidth = 6;
    cCtx.strokeRect(3, 3, s - 6, s - 6);

    // Specular chamfer highlight along top/left edges
    cCtx.strokeStyle = dark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.68)';
    cCtx.lineWidth = 2;
    cCtx.beginPath();
    cCtx.moveTo(8, s - 8);
    cCtx.lineTo(8, 8);
    cCtx.lineTo(s - 8, 8);
    cCtx.stroke();

    // Inner recessed access plate line
    cCtx.strokeStyle = dark ? 'rgba(255,255,255,0.06)' : 'rgba(20,26,34,0.1)';
    cCtx.lineWidth = 2;
    cCtx.strokeRect(24, 24, s - 48, s - 48);

    // Bump grooves for outer & inner seams
    bCtx.strokeStyle = '#383838';
    bCtx.lineWidth = 8;
    bCtx.strokeRect(3, 3, s - 6, s - 6);
    bCtx.strokeStyle = '#7c7c7c';
    bCtx.lineWidth = 3;
    bCtx.strokeRect(24, 24, s - 48, s - 48);

    // Roughness: joints are matte
    rCtx.strokeStyle = '#dcdcdc';
    rCtx.lineWidth = 8;
    rCtx.strokeRect(3, 3, s - 6, s - 6);

    // Four machined corner calibration fasteners
    for (const [bx, by] of [
      [16, 16],
      [s - 16, 16],
      [16, s - 16],
      [s - 16, s - 16],
    ]) {
      drawBolt(cCtx, bCtx, rCtx, bx, by, 4.2, dark);
    }

    // Center precision alignment crosshair (subtle)
    cCtx.strokeStyle = dark ? 'rgba(214,69,21,0.22)' : 'rgba(214,69,21,0.24)';
    cCtx.lineWidth = 2;
    cCtx.beginPath();
    cCtx.moveTo(s / 2 - 14, s / 2);
    cCtx.lineTo(s / 2 + 14, s / 2);
    cCtx.moveTo(s / 2, s / 2 - 14);
    cCtx.lineTo(s / 2, s / 2 + 14);
    cCtx.stroke();
    if (variant === 1) {
      cCtx.strokeStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(23,26,31,0.1)';
      cCtx.beginPath();
      cCtx.arc(s / 2, s / 2, 24, 0, Math.PI * 2);
      cCtx.stroke();
    }
  } else if (themeId === 'logistics') {
    // Heavy warehouse concrete with aggregate, tire scuffs, saw-cut expansion joints & safety corner ticks
    paintGrain(cCtx, s, s, baseRgb, dark ? 24 : 20, seed, 0, 0);
    paintGrain(bCtx, s, s, [130, 130, 130], 42, seed + 4, 0, 0);
    paintGrain(rCtx, s, s, [182, 182, 182], 38, seed + 5, 0, 0);

    // Aggregate pebbles & concrete pits
    for (let i = 0; i < 190; i++) {
      const px = rand() * s;
      const py = rand() * s;
      const rad = 1 + rand() * 2.4;
      const bright = rand() > 0.55;
      cCtx.fillStyle = bright ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.12)';
      cCtx.fillRect(px, py, rad, rad);
      bCtx.fillStyle = bright ? '#aaaaaa' : '#585858';
      bCtx.fillRect(px, py, rad, rad);
    }

    // Subtle forklift tire wear streaks across floor
    cCtx.strokeStyle = dark ? 'rgba(0,0,0,0.18)' : 'rgba(38,35,30,0.08)';
    cCtx.lineWidth = 10;
    cCtx.beginPath();
    cCtx.moveTo(0, s * (variant ? 0.34 : 0.68));
    cCtx.lineTo(s, s * (variant ? 0.38 : 0.64));
    cCtx.stroke();
    // Worn concrete path is slightly smoother in roughness
    rCtx.strokeStyle = 'rgba(110,110,110,0.5)';
    rCtx.lineWidth = 16;
    rCtx.beginPath();
    rCtx.moveTo(0, s * (variant ? 0.34 : 0.68));
    rCtx.lineTo(s, s * (variant ? 0.38 : 0.64));
    rCtx.stroke();

    // Deep concrete saw-cut joints around tile perimeter
    cCtx.strokeStyle = dark ? 'rgba(0,0,0,0.62)' : 'rgba(35,30,25,0.28)';
    cCtx.lineWidth = 6;
    cCtx.strokeRect(3, 3, s - 6, s - 6);
    bCtx.strokeStyle = '#202020';
    bCtx.lineWidth = 8;
    bCtx.strokeRect(3, 3, s - 6, s - 6);

    // Subtle recessed central drainage / pallet alignment cross
    cCtx.strokeStyle = dark ? 'rgba(245,158,11,0.24)' : 'rgba(180,83,9,0.32)';
    cCtx.lineWidth = 4;
    // Corner L-brackets
    const bLen = 28;
    for (const [cx, cy, dx, dy] of [
      [16, 16, 1, 1],
      [s - 16, 16, -1, 1],
      [16, s - 16, 1, -1],
      [s - 16, s - 16, -1, -1],
    ]) {
      cCtx.beginPath();
      cCtx.moveTo(cx, cy + dy * bLen);
      cCtx.lineTo(cx, cy);
      cCtx.lineTo(cx + dx * bLen, cy);
      cCtx.stroke();
    }
  } else if (themeId === 'rescue') {
    // Coarse high-traction helipad tarmac/asphalt with damp specular patches
    paintGrain(cCtx, s, s, baseRgb, dark ? 30 : 26, seed, 0, 0);
    paintGrain(bCtx, s, s, [128, 128, 128], 70, seed + 6, 0, 0);
    paintGrain(rCtx, s, s, [196, 196, 196], 45, seed + 7, 0, 0);

    // Coarse mineral stone chips
    for (let i = 0; i < 320; i++) {
      const px = rand() * s;
      const py = rand() * s;
      const sz = 1.2 + rand() * 2.5;
      const lightStone = rand() > 0.5;
      cCtx.fillStyle = lightStone
        ? dark
          ? 'rgba(220,230,240,0.09)'
          : 'rgba(255,255,255,0.24)'
        : 'rgba(0,0,0,0.18)';
      cCtx.fillRect(px, py, sz, sz);
      bCtx.fillStyle = lightStone ? '#cccccc' : '#3a3a3a';
      bCtx.fillRect(px, py, sz, sz);
    }

    // Damp storm sheen patch (smoother roughness patch, subtle darker albedo)
    const puddleX = variant ? s * 0.62 : s * 0.36;
    const puddleY = variant ? s * 0.42 : s * 0.6;
    const pGrad = rCtx.createRadialGradient(puddleX, puddleY, 6, puddleX, puddleY, 68);
    pGrad.addColorStop(0, 'rgba(42,42,42,0.85)');
    pGrad.addColorStop(1, 'rgba(196,196,196,0)');
    rCtx.fillStyle = pGrad;
    rCtx.fillRect(0, 0, s, s);

    const aGrad = cCtx.createRadialGradient(puddleX, puddleY, 6, puddleX, puddleY, 64);
    aGrad.addColorStop(0, 'rgba(0,0,0,0.12)');
    aGrad.addColorStop(1, 'rgba(0,0,0,0)');
    cCtx.fillStyle = aGrad;
    cCtx.fillRect(0, 0, s, s);

    // Beveled concrete/asphalt deck edge + steel expansion strip
    cCtx.strokeStyle = dark ? 'rgba(0,0,0,0.58)' : 'rgba(20,28,36,0.26)';
    cCtx.lineWidth = 6;
    cCtx.strokeRect(3, 3, s - 6, s - 6);
    bCtx.strokeStyle = '#252525';
    bCtx.lineWidth = 7;
    bCtx.strokeRect(3, 3, s - 6, s - 6);

    // Faint painted weathered white/red tactical corner dashes
    cCtx.strokeStyle = dark ? 'rgba(241,245,249,0.16)' : 'rgba(196,40,40,0.2)';
    cCtx.lineWidth = 4;
    cCtx.setLineDash([14, 14]);
    cCtx.strokeRect(18, 18, s - 36, s - 36);
    cCtx.setLineDash([]);
  } else {
    // Eco: Reinforced mossy stone paver & slatted forestry deck tile
    paintGrain(cCtx, s, s, baseRgb, dark ? 24 : 20, seed, 0, 0);
    paintGrain(bCtx, s, s, [130, 130, 130], 50, seed + 8, 0, 0);
    paintGrain(rCtx, s, s, [198, 198, 198], 34, seed + 9, 0, 0);

    // Natural stone sub-blocks with mossy mortar joints
    const splitX = variant ? 138 : 116;
    const splitY = variant ? 114 : 142;

    // Slight tonal variation between stone slabs
    cCtx.fillStyle = 'rgba(0,0,0,0.05)';
    cCtx.fillRect(6, 6, splitX - 8, splitY - 8);
    cCtx.fillStyle = 'rgba(255,255,255,0.04)';
    cCtx.fillRect(splitX + 2, splitY + 2, s - splitX - 8, s - splitY - 8);

    // Organic lichen/moss mottling near joints
    for (let i = 0; i < 65; i++) {
      const nearJoint = rand() > 0.35;
      const mx = nearJoint
        ? rand() > 0.5
          ? splitX + (rand() - 0.5) * 24
          : rand() * s
        : rand() * s;
      const my = nearJoint
        ? rand() > 0.5
          ? splitY + (rand() - 0.5) * 24
          : rand() * s
        : rand() * s;
      cCtx.fillStyle = dark ? 'rgba(90,145,70,0.16)' : 'rgba(62,115,52,0.14)';
      cCtx.beginPath();
      cCtx.arc(mx, my, 2 + rand() * 5, 0, Math.PI * 2);
      cCtx.fill();
    }

    // Recessed stone joints
    cCtx.strokeStyle = dark ? 'rgba(12,20,14,0.65)' : 'rgba(54,68,48,0.34)';
    cCtx.lineWidth = 5;
    cCtx.strokeRect(3, 3, s - 6, s - 6);
    cCtx.beginPath();
    cCtx.moveTo(splitX, 6);
    cCtx.lineTo(splitX, s - 6);
    cCtx.moveTo(6, splitY);
    cCtx.lineTo(s - 6, splitY);
    cCtx.stroke();

    bCtx.strokeStyle = '#222222';
    bCtx.lineWidth = 7;
    bCtx.strokeRect(3, 3, s - 6, s - 6);
    bCtx.beginPath();
    bCtx.moveTo(splitX, 6);
    bCtx.lineTo(splitX, s - 6);
    bCtx.moveTo(6, splitY);
    bCtx.lineTo(s - 6, splitY);
    bCtx.stroke();

    // Subtle brass survey pin in corner
    drawBolt(cCtx, bCtx, rCtx, 18, 18, 3.5, dark);
  }

  return {
    map: wrapTexture(cCan, true),
    bumpMap: wrapTexture(bCan, false),
    roughnessMap: wrapTexture(rCan, false),
  };
}

// ============================================================================
// 2. WALL SIDE & WALL CAP PBR TEXTURES (256x256 albedo + bump + roughness)
// ============================================================================

function createWallSidePBR(baseHex: string, themeId: WorldThemeId, dark: boolean): PBRSurface {
  const s = 256;
  const seed = 311 + (dark ? 77 : 19) + themeId.charCodeAt(0) * 13;
  const rand = mulberry32(seed);
  const baseRgb = hexToRgb(baseHex);

  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  if (themeId === 'lab') {
    // Brushed aerospace titanium bulkhead with cooling louvers, recessed armor panel, corner bolts & orange telemetry stripe
    paintGrain(cCtx, s, s, baseRgb, 16, seed, 14, 0);
    paintGrain(bCtx, s, s, [132, 132, 132], 14, seed + 2, 8, 0);
    paintGrain(rCtx, s, s, [118, 118, 118], 24, seed + 3, 18, 0);

    // Lower dark anodized baseboard kickplate
    cCtx.fillStyle = dark ? '#1f2329' : '#2d343e';
    cCtx.fillRect(0, s - 38, s, 38);
    bCtx.fillStyle = '#909090';
    bCtx.fillRect(0, s - 38, s, 38);
    rCtx.fillStyle = '#707070';
    rCtx.fillRect(0, s - 38, s, 38);

    // Crisp orange/brand telemetry trim line
    cCtx.fillStyle = '#d64515';
    cCtx.fillRect(0, s - 44, s, 6);

    // Recessed center armor bay
    cCtx.fillStyle = 'rgba(0,0,0,0.16)';
    cCtx.fillRect(20, 22, s - 40, s - 82);
    cCtx.strokeStyle = 'rgba(0,0,0,0.45)';
    cCtx.lineWidth = 4;
    cCtx.strokeRect(20, 22, s - 40, s - 82);
    cCtx.strokeStyle = 'rgba(255,255,255,0.22)';
    cCtx.lineWidth = 2;
    cCtx.beginPath();
    cCtx.moveTo(22, s - 62);
    cCtx.lineTo(s - 22, s - 62);
    cCtx.lineTo(s - 22, 24);
    cCtx.stroke();

    bCtx.strokeStyle = '#303030';
    bCtx.lineWidth = 6;
    bCtx.strokeRect(20, 22, s - 40, s - 82);

    // Horizontal recessed ventilation louvers inside armor bay
    for (let ly = 42; ly <= 118; ly += 19) {
      cCtx.fillStyle = 'rgba(0,0,0,0.52)';
      cCtx.fillRect(42, ly, s - 84, 8);
      cCtx.fillStyle = 'rgba(255,255,255,0.2)';
      cCtx.fillRect(42, ly + 8, s - 84, 2);

      bCtx.fillStyle = '#222222';
      bCtx.fillRect(42, ly, s - 84, 8);
      bCtx.fillStyle = '#ececec';
      bCtx.fillRect(42, ly + 8, s - 84, 3);
    }

    // Technical bay stencil mark
    cCtx.fillStyle = dark ? 'rgba(226,232,240,0.34)' : 'rgba(241,245,249,0.55)';
    cCtx.font = 'bold 18px sans-serif';
    cCtx.fillText('SEC-04', 42, 162);
    cCtx.fillRect(142, 152, 70, 5);

    // 4 Corner hex bolts
    for (const [bx, by] of [
      [12, 12],
      [s - 12, 12],
      [12, s - 56],
      [s - 12, s - 56],
    ]) {
      drawBolt(cCtx, bCtx, rCtx, bx, by, 4.5, dark);
    }
  } else if (themeId === 'logistics') {
    // Corrugated steel warehouse container wall + deep ribs + lower hazard stripe + scuffed industrial paint
    paintGrain(cCtx, s, s, baseRgb, 22, seed, 0, 10);
    paintGrain(bCtx, s, s, [120, 120, 120], 20, seed + 2, 0, 6);
    paintGrain(rCtx, s, s, [130, 130, 130], 30, seed + 3, 0, 12);

    // Deep vertical corrugated steel ribs with true height gradient in bumpMap
    const ribStep = 32;
    for (let x = 0; x < s; x += ribStep) {
      // Shaded trough -> lit ridge
      const g = cCtx.createLinearGradient(x, 0, x + ribStep, 0);
      g.addColorStop(0.0, 'rgba(0,0,0,0.38)');
      g.addColorStop(0.22, 'rgba(0,0,0,0.12)');
      g.addColorStop(0.45, 'rgba(255,255,255,0.22)');
      g.addColorStop(0.75, 'rgba(255,255,255,0.06)');
      g.addColorStop(1.0, 'rgba(0,0,0,0.38)');
      cCtx.fillStyle = g;
      cCtx.fillRect(x, 18, ribStep, s - 66);

      const bg = bCtx.createLinearGradient(x, 0, x + ribStep, 0);
      bg.addColorStop(0.0, '#2a2a2a');
      bg.addColorStop(0.25, '#8a8a8a');
      bg.addColorStop(0.55, '#f0f0f0');
      bg.addColorStop(0.85, '#969696');
      bg.addColorStop(1.0, '#2a2a2a');
      bCtx.fillStyle = bg;
      bCtx.fillRect(x, 18, ribStep, s - 66);
    }

    // Top & bottom welded horizontal steel header rails
    cCtx.fillStyle = dark ? '#2a2d32' : '#3a3f46';
    cCtx.fillRect(0, 0, s, 22);
    cCtx.fillRect(0, s - 50, s, 12);
    bCtx.fillStyle = '#dcdcdc';
    bCtx.fillRect(0, 0, s, 20);
    bCtx.fillRect(0, s - 50, s, 12);

    // Lower yellow & charcoal safety hazard chevron bumper
    drawHazardBand(cCtx, 0, s - 38, s, 38, '#d97706', '#1c1f24', 24);
    // Scuffing over hazard bumper
    for (let i = 0; i < 40; i++) {
      cCtx.fillStyle = 'rgba(0,0,0,0.18)';
      cCtx.fillRect(rand() * s, s - 38 + rand() * 36, 4 + rand() * 14, 2);
    }

    // Rivets along top steel header
    for (let rx = 16; rx < s; rx += 32) {
      drawBolt(cCtx, bCtx, rCtx, rx, 11, 3.6, dark);
    }
  } else if (themeId === 'rescue') {
    // Reinforced cast concrete barrier with formwork tie-holes, weathered grime & reflective red/white rescue band
    paintGrain(cCtx, s, s, baseRgb, 28, seed, 0, 0);
    paintGrain(bCtx, s, s, [132, 132, 132], 54, seed + 4, 0, 0);
    paintGrain(rCtx, s, s, [196, 196, 196], 34, seed + 5, 0, 0);

    // Horizontal cast concrete formwork seams
    cCtx.strokeStyle = 'rgba(0,0,0,0.28)';
    cCtx.lineWidth = 3;
    bCtx.strokeStyle = '#383838';
    bCtx.lineWidth = 4;
    for (const fy of [96, 178]) {
      cCtx.beginPath();
      cCtx.moveTo(0, fy);
      cCtx.lineTo(s, fy);
      cCtx.stroke();
      bCtx.beginPath();
      bCtx.moveTo(0, fy);
      bCtx.lineTo(s, fy);
      bCtx.stroke();
    }

    // Weathering rainwater streaks from top
    for (let i = 0; i < 24; i++) {
      const sx = rand() * s;
      const sh = 40 + rand() * 120;
      const g = cCtx.createLinearGradient(0, 0, 0, sh);
      g.addColorStop(0, 'rgba(0,0,0,0.16)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      cCtx.fillStyle = g;
      cCtx.fillRect(sx, 0, 3 + rand() * 5, sh);
    }

    // High-visibility diagonal reflective red/white rescue stripe band
    drawHazardBand(cCtx, 0, 26, s, 46, '#f1f5f9', '#c42828', 28);
    // Border trim around reflective tape
    cCtx.fillStyle = '#1f242c';
    cCtx.fillRect(0, 22, s, 4);
    cCtx.fillRect(0, 72, s, 4);
    // Reflective strip is smooth & glossy in roughnessMap!
    rCtx.fillStyle = '#525252';
    rCtx.fillRect(0, 26, s, 46);
    bCtx.fillStyle = '#e8e8e8';
    bCtx.fillRect(0, 26, s, 46);

    // Concrete formwork tie-holes
    for (const [hx, hy] of [
      [44, 136],
      [s - 44, 136],
      [44, 212],
      [s - 44, 212],
    ]) {
      cCtx.fillStyle = 'rgba(0,0,0,0.48)';
      cCtx.beginPath();
      cCtx.arc(hx, hy, 6, 0, Math.PI * 2);
      cCtx.fill();
      bCtx.fillStyle = '#181818';
      bCtx.beginPath();
      bCtx.arc(hx, hy, 6, 0, Math.PI * 2);
      bCtx.fill();
    }

    // Dark rubberized lower impact skirt
    cCtx.fillStyle = '#1e2228';
    cCtx.fillRect(0, s - 28, s, 28);
  } else {
    // Eco: Heavy weathered forestry timber beams with organic woodgrain + iron strap brackets + mossy foot
    paintGrain(cCtx, s, s, baseRgb, 18, seed, 28, 0);
    paintGrain(bCtx, s, s, [130, 130, 130], 34, seed + 6, 26, 0);
    paintGrain(rCtx, s, s, [202, 202, 202], 30, seed + 7, 16, 0);

    // Horizontal stacked timber beams (5 courses)
    const plankH = s / 5;
    for (let i = 0; i < 5; i++) {
      const py = i * plankH;
      // Per-plank warm/cool tint variation
      cCtx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,235,200,0.06)';
      cCtx.fillRect(0, py, s, plankH);

      // Wavy woodgrain fiber strokes
      cCtx.strokeStyle = 'rgba(30,20,10,0.18)';
      cCtx.lineWidth = 1.5;
      bCtx.strokeStyle = 'rgba(90,90,90,0.5)';
      bCtx.lineWidth = 1.5;
      for (let g = 0; g < 6; g++) {
        const gy = py + 6 + (g / 6) * (plankH - 12);
        cCtx.beginPath();
        bCtx.beginPath();
        for (let x = 0; x <= s; x += 16) {
          const wave = Math.sin((x + i * 47 + g * 29) * 0.045) * 3.5;
          if (x === 0) {
            cCtx.moveTo(x, gy + wave);
            bCtx.moveTo(x, gy + wave);
          } else {
            cCtx.lineTo(x, gy + wave);
            bCtx.lineTo(x, gy + wave);
          }
        }
        cCtx.stroke();
        bCtx.stroke();
      }

      // Deep horizontal groove between logs
      cCtx.fillStyle = 'rgba(0,0,0,0.55)';
      cCtx.fillRect(0, py, s, 4);
      cCtx.fillStyle = 'rgba(255,255,255,0.12)';
      cCtx.fillRect(0, py + 4, s, 2);

      bCtx.fillStyle = '#181818';
      bCtx.fillRect(0, py, s, 5);
    }

    // Forged dark iron vertical corner bracing straps
    for (const sx of [6, s - 28]) {
      cCtx.fillStyle = '#262b28';
      cCtx.fillRect(sx, 0, 22, s);
      bCtx.fillStyle = '#e0e0e0';
      bCtx.fillRect(sx, 0, 22, s);
      rCtx.fillStyle = '#7c7c7c';
      rCtx.fillRect(sx, 0, 22, s);
      for (let i = 0; i < 5; i++) {
        drawBolt(cCtx, bCtx, rCtx, sx + 11, i * plankH + plankH * 0.5, 4, true);
      }
    }

    // Natural forest moss creeping up from base
    for (let i = 0; i < 70; i++) {
      const mx = rand() * s;
      const my = s - rand() * 44;
      cCtx.fillStyle = dark ? 'rgba(65,118,52,0.42)' : 'rgba(72,126,56,0.38)';
      cCtx.beginPath();
      cCtx.arc(mx, my, 3 + rand() * 7, 0, Math.PI * 2);
      cCtx.fill();
    }
  }

  return {
    map: wrapTexture(cCan, true),
    bumpMap: wrapTexture(bCan, false),
    roughnessMap: wrapTexture(rCan, false),
  };
}

function createWallCapPBR(baseHex: string, themeId: WorldThemeId, dark: boolean): PBRSurface {
  const s = 256;
  const seed = 419 + (dark ? 83 : 29) + themeId.charCodeAt(0) * 7;
  const baseRgb = hexToRgb(baseHex);

  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  paintGrain(cCtx, s, s, baseRgb, 16, seed, themeId === 'lab' ? 8 : 0, 0);
  paintGrain(bCtx, s, s, [130, 130, 130], 22, seed + 2, 0, 0);
  paintGrain(rCtx, s, s, [145, 145, 145], 26, seed + 3, 0, 0);

  // Outer chamfer frame
  cCtx.strokeStyle = dark ? 'rgba(0,0,0,0.48)' : 'rgba(20,24,30,0.28)';
  cCtx.lineWidth = 8;
  cCtx.strokeRect(4, 4, s - 8, s - 8);
  cCtx.strokeStyle = dark ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.65)';
  cCtx.lineWidth = 3;
  cCtx.beginPath();
  cCtx.moveTo(10, s - 10);
  cCtx.lineTo(10, 10);
  cCtx.lineTo(s - 10, 10);
  cCtx.stroke();

  bCtx.strokeStyle = '#383838';
  bCtx.lineWidth = 10;
  bCtx.strokeRect(4, 4, s - 8, s - 8);

  if (themeId === 'lab') {
    // Recessed inspection roof hatch with louver grille & corner bolts
    cCtx.fillStyle = dark ? 'rgba(0,0,0,0.22)' : 'rgba(18,24,32,0.08)';
    cCtx.fillRect(36, 36, s - 72, s - 72);
    cCtx.strokeStyle = dark ? 'rgba(255,255,255,0.14)' : 'rgba(20,26,34,0.22)';
    cCtx.lineWidth = 3;
    cCtx.strokeRect(36, 36, s - 72, s - 72);
    bCtx.strokeStyle = '#404040';
    bCtx.lineWidth = 5;
    bCtx.strokeRect(36, 36, s - 72, s - 72);

    // Ventilation slits in center
    for (let y = 70; y <= s - 70; y += 22) {
      cCtx.fillStyle = dark ? 'rgba(0,0,0,0.45)' : 'rgba(20,28,36,0.28)';
      cCtx.fillRect(62, y, s - 124, 8);
      bCtx.fillStyle = '#202020';
      bCtx.fillRect(62, y, s - 124, 8);
    }

    // Orange locator accent tab
    cCtx.fillStyle = '#d64515';
    cCtx.fillRect(42, 42, 34, 8);

    for (const [bx, by] of [
      [22, 22],
      [s - 22, 22],
      [22, s - 22],
      [s - 22, s - 22],
    ]) {
      drawBolt(cCtx, bCtx, rCtx, bx, by, 4.8, dark);
    }
  } else if (themeId === 'logistics') {
    // Ribbed steel container roof deck with cross-bracing & corner lifting castings
    for (let y = 30; y < s - 28; y += 28) {
      cCtx.fillStyle = 'rgba(0,0,0,0.2)';
      cCtx.fillRect(24, y, s - 48, 10);
      cCtx.fillStyle = 'rgba(255,255,255,0.16)';
      cCtx.fillRect(24, y + 10, s - 48, 4);

      bCtx.fillStyle = '#424242';
      bCtx.fillRect(24, y, s - 48, 10);
      bCtx.fillStyle = '#e6e6e6';
      bCtx.fillRect(24, y + 10, s - 48, 6);
    }
    // Corner steel ISO container castings
    for (const [cx, cy] of [
      [14, 14],
      [s - 42, 14],
      [14, s - 42],
      [s - 42, s - 42],
    ]) {
      cCtx.fillStyle = '#282c31';
      cCtx.fillRect(cx, cy, 28, 28);
      cCtx.fillStyle = '#0f1215';
      cCtx.fillRect(cx + 8, cy + 8, 12, 12);
      bCtx.fillStyle = '#ececec';
      bCtx.fillRect(cx, cy, 28, 28);
      bCtx.fillStyle = '#181818';
      bCtx.fillRect(cx + 8, cy + 8, 12, 12);
    }
  } else if (themeId === 'rescue') {
    // Concrete bunker cap with recessed metal tie-rings & emergency red corner markers
    cCtx.strokeStyle = 'rgba(0,0,0,0.24)';
    cCtx.lineWidth = 3;
    cCtx.strokeRect(28, 28, s - 56, s - 56);
    bCtx.strokeStyle = '#383838';
    bCtx.lineWidth = 4;
    bCtx.strokeRect(28, 28, s - 56, s - 56);

    // Emergency red corner brackets
    cCtx.fillStyle = '#c42828';
    cCtx.fillRect(24, 24, 42, 10);
    cCtx.fillRect(24, 24, 10, 42);
    cCtx.fillRect(s - 66, s - 34, 42, 10);
    cCtx.fillRect(s - 34, s - 66, 10, 42);

    // Center recessed metal lift plate
    cCtx.fillStyle = dark ? '#343a42' : '#58626e';
    cCtx.fillRect(92, 92, 72, 72);
    bCtx.fillStyle = '#555555';
    bCtx.fillRect(92, 92, 72, 72);
    drawBolt(cCtx, bCtx, rCtx, 104, 104, 4, true);
    drawBolt(cCtx, bCtx, rCtx, 152, 104, 4, true);
    drawBolt(cCtx, bCtx, rCtx, 104, 152, 4, true);
    drawBolt(cCtx, bCtx, rCtx, 152, 152, 4, true);
  } else {
    // Eco: Slatted timber & mossy natural cap
    const slats = 6;
    const sw = (s - 28) / slats;
    for (let i = 0; i < slats; i++) {
      const sx = 14 + i * sw;
      cCtx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.06)';
      cCtx.fillRect(sx, 14, sw - 4, s - 28);
      cCtx.fillStyle = 'rgba(0,0,0,0.45)';
      cCtx.fillRect(sx + sw - 4, 14, 4, s - 28);
      bCtx.fillStyle = '#242424';
      bCtx.fillRect(sx + sw - 4, 14, 4, s - 28);
    }
    // Iron cross-straps
    cCtx.fillStyle = '#2b3229';
    cCtx.fillRect(14, 42, s - 28, 16);
    cCtx.fillRect(14, s - 58, s - 28, 16);
    bCtx.fillStyle = '#e2e2e2';
    bCtx.fillRect(14, 42, s - 28, 16);
    bCtx.fillRect(14, s - 58, s - 28, 16);
    for (const bx of [32, s / 2, s - 32]) {
      drawBolt(cCtx, bCtx, rCtx, bx, 50, 3.8, true);
      drawBolt(cCtx, bCtx, rCtx, bx, s - 50, 3.8, true);
    }
  }

  return {
    map: wrapTexture(cCan, true),
    bumpMap: wrapTexture(bCan, false),
    roughnessMap: wrapTexture(rCan, false),
  };
}

// ============================================================================
// 3. SURROUNDING WORLD APRON DECK & ARENA PLINTH PBR TEXTURES
// ============================================================================

function createApronDeckPBR(themeId: WorldThemeId, dark: boolean): PBRSurface {
  const s = 512;
  const seed = 701 + (dark ? 41 : 7) + themeId.charCodeAt(0) * 17;
  const rand = mulberry32(seed);

  const baseHexMap: Record<WorldThemeId, [string, string]> = {
    lab: ['#cfd6de', '#1e2228'],
    logistics: ['#cbc7be', '#22201d'],
    rescue: ['#bcc4cc', '#1b1f25'],
    eco: ['#bccbb6', '#1c241d'],
  };
  const baseRgb = hexToRgb(baseHexMap[themeId][dark ? 1 : 0]);

  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  paintGrain(cCtx, s, s, baseRgb, dark ? 22 : 18, seed, 0, 0);
  paintGrain(bCtx, s, s, [128, 128, 128], 46, seed + 2, 0, 0);
  paintGrain(rCtx, s, s, [188, 188, 188], 34, seed + 3, 0, 0);

  if (themeId === 'lab' || themeId === 'logistics') {
    // Large architectural concrete hangar/depot slabs (4x4 grid per 512px)
    const step = 128;
    cCtx.strokeStyle = dark ? 'rgba(0,0,0,0.52)' : 'rgba(28,34,42,0.22)';
    cCtx.lineWidth = 4;
    bCtx.strokeStyle = '#2c2c2c';
    bCtx.lineWidth = 5;
    for (let i = 0; i <= s; i += step) {
      cCtx.beginPath();
      cCtx.moveTo(i, 0);
      cCtx.lineTo(i, s);
      cCtx.moveTo(0, i);
      cCtx.lineTo(s, i);
      cCtx.stroke();

      bCtx.beginPath();
      bCtx.moveTo(i, 0);
      bCtx.lineTo(i, s);
      bCtx.moveTo(0, i);
      bCtx.lineTo(s, i);
      bCtx.stroke();
    }

    // Technical yellow/orange painted lane line & bay crosshairs
    const laneColor =
      themeId === 'logistics'
        ? dark
          ? 'rgba(217,119,6,0.38)'
          : 'rgba(180,83,9,0.34)'
        : dark
        ? 'rgba(214,69,21,0.24)'
        : 'rgba(30,90,168,0.22)';
    cCtx.strokeStyle = laneColor;
    cCtx.lineWidth = 6;
    cCtx.setLineDash([28, 22]);
    cCtx.beginPath();
    cCtx.moveTo(0, 256);
    cCtx.lineTo(s, 256);
    cCtx.stroke();
    cCtx.setLineDash([]);

    // Recessed metal floor drainage grates
    for (const [gx, gy] of [
      [52, 52],
      [308, 308],
    ]) {
      cCtx.fillStyle = dark ? '#16191e' : '#58626e';
      cCtx.fillRect(gx, gy, 24, 24);
      for (let sl = 3; sl < 22; sl += 5) {
        cCtx.fillStyle = '#0c0e11';
        cCtx.fillRect(gx + 3, gy + sl, 18, 2);
      }
      bCtx.fillStyle = '#202020';
      bCtx.fillRect(gx, gy, 24, 24);
    }
  } else if (themeId === 'rescue') {
    // Rugged wet tarmac / storm rock helipad apron
    for (let i = 0; i < 600; i++) {
      const px = rand() * s;
      const py = rand() * s;
      const sz = 1.5 + rand() * 3.5;
      cCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.16)';
      cCtx.fillRect(px, py, sz, sz);
      bCtx.fillStyle = rand() > 0.5 ? '#c0c0c0' : '#353535';
      bCtx.fillRect(px, py, sz, sz);
    }
    // Expansion joints + subtle tactical runway chevrons
    cCtx.strokeStyle = dark ? 'rgba(0,0,0,0.45)' : 'rgba(30,38,46,0.25)';
    cCtx.lineWidth = 4;
    cCtx.strokeRect(0, 0, s, s);
    cCtx.strokeStyle = dark ? 'rgba(220,70,70,0.25)' : 'rgba(196,40,40,0.25)';
    cCtx.lineWidth = 5;
    cCtx.setLineDash([20, 20]);
    cCtx.beginPath();
    cCtx.moveTo(0, 128);
    cCtx.lineTo(s, 128);
    cCtx.moveTo(0, 384);
    cCtx.lineTo(s, 384);
    cCtx.stroke();
    cCtx.setLineDash([]);
  } else {
    // Eco: Organic forest clearing ground (moss, loam, fallen pine/gravel, survey trail)
    for (let i = 0; i < 420; i++) {
      const px = rand() * s;
      const py = rand() * s;
      const r = 3 + rand() * 14;
      const moss = rand() > 0.4;
      cCtx.fillStyle = moss
        ? dark
          ? 'rgba(54,96,48,0.18)'
          : 'rgba(72,126,56,0.14)'
        : dark
        ? 'rgba(42,36,28,0.22)'
        : 'rgba(110,96,74,0.12)';
      cCtx.beginPath();
      cCtx.arc(px, py, r, 0, Math.PI * 2);
      cCtx.fill();
    }
    // Subtle pebbles
    for (let i = 0; i < 240; i++) {
      const px = rand() * s;
      const py = rand() * s;
      cCtx.fillStyle = rand() > 0.5 ? 'rgba(200,205,192,0.14)' : 'rgba(20,25,18,0.18)';
      cCtx.fillRect(px, py, 3, 2);
      bCtx.fillStyle = '#c8c8c8';
      bCtx.fillRect(px, py, 3, 2);
    }
  }

  return {
    map: wrapTexture(cCan, true, 12, 12),
    bumpMap: wrapTexture(bCan, false, 12, 12),
    roughnessMap: wrapTexture(rCan, false, 12, 12),
  };
}

function createPlinthSidePBR(themeId: WorldThemeId, dark: boolean): PBRSurface {
  const s = 256;
  const seed = 823 + themeId.charCodeAt(0) * 11;
  const baseRgb: [number, number, number] = dark ? [44, 50, 58] : [62, 70, 80];

  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  paintGrain(cCtx, s, s, baseRgb, 16, seed, 12, 0);
  paintGrain(bCtx, s, s, [128, 128, 128], 18, seed + 2, 10, 0);
  paintGrain(rCtx, s, s, [122, 122, 122], 24, seed + 3, 14, 0);

  // Horizontal steel deck flange + recessed service channel
  cCtx.fillStyle = 'rgba(0,0,0,0.45)';
  cCtx.fillRect(0, 72, s, 96);
  bCtx.fillStyle = '#3c3c3c';
  bCtx.fillRect(0, 72, s, 96);

  // Vertical support ribs
  for (let x = 0; x < s; x += 64) {
    cCtx.fillStyle = dark ? '#3a414c' : '#505a68';
    cCtx.fillRect(x, 0, 14, s);
    cCtx.fillStyle = 'rgba(255,255,255,0.16)';
    cCtx.fillRect(x + 1, 0, 2, s);
    bCtx.fillStyle = '#ececec';
    bCtx.fillRect(x, 0, 14, s);
    drawBolt(cCtx, bCtx, rCtx, x + 7, 28, 4, true);
    drawBolt(cCtx, bCtx, rCtx, x + 7, s - 28, 4, true);
  }

  // Bottom hazard accent edge
  const accentA =
    themeId === 'rescue'
      ? '#c42828'
      : themeId === 'logistics'
      ? '#d97706'
      : themeId === 'eco'
      ? '#4d7c0f'
      : '#d64515';
  drawHazardBand(cCtx, 0, s - 42, s, 26, accentA, '#1b1e23', 20);

  return {
    map: wrapTexture(cCan, true, 6, 1),
    bumpMap: wrapTexture(bCan, false, 6, 1),
    roughnessMap: wrapTexture(rCan, false, 6, 1),
  };
}

// ============================================================================
// 4. INTERACTIVE FLOOR PROPS: HELIPAD, DROPZONE, CHARGER, FOG, SKY
// ============================================================================

function createHelipadPBR(ringHex: number, themeId: WorldThemeId): PBRSurface {
  const s = 256;
  const c = s / 2;
  const accent = numToHex(ringHex);
  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  paintGrain(cCtx, s, s, [38, 44, 52], 18, 901, 0, 0);
  paintGrain(bCtx, s, s, [128, 128, 128], 34, 902, 0, 0);
  paintGrain(rCtx, s, s, [164, 164, 164], 28, 903, 0, 0);

  // Radial brushed deck ring
  cCtx.strokeStyle = 'rgba(255,255,255,0.08)';
  cCtx.lineWidth = 4;
  cCtx.beginPath();
  cCtx.arc(c, c, s * 0.46, 0, Math.PI * 2);
  cCtx.stroke();

  // Outer dashed accent ring
  cCtx.strokeStyle = accent;
  cCtx.lineWidth = 11;
  cCtx.setLineDash([22, 12]);
  cCtx.beginPath();
  cCtx.arc(c, c, s * 0.4, 0, Math.PI * 2);
  cCtx.stroke();
  cCtx.setLineDash([]);

  // Painted markings have slightly glossier roughness & raised paint bump
  bCtx.strokeStyle = '#dcdcdc';
  bCtx.lineWidth = 11;
  bCtx.beginPath();
  bCtx.arc(c, c, s * 0.4, 0, Math.PI * 2);
  bCtx.stroke();

  // Inner solid circle
  cCtx.strokeStyle = '#eef2f6';
  cCtx.lineWidth = 6;
  cCtx.beginPath();
  cCtx.arc(c, c, s * 0.3, 0, Math.PI * 2);
  cCtx.stroke();

  // Bold painted H emblem
  cCtx.fillStyle = themeId === 'rescue' ? '#f8fafc' : accent;
  const barW = 19;
  const barH = 92;
  cCtx.fillRect(c - 34, c - barH / 2, barW, barH);
  cCtx.fillRect(c + 15, c - barH / 2, barW, barH);
  cCtx.fillRect(c - 34, c - 9, 68, 18);

  // Paint height on bump map
  bCtx.fillStyle = '#e4e4e4';
  bCtx.fillRect(c - 34, c - barH / 2, barW, barH);
  bCtx.fillRect(c + 15, c - barH / 2, barW, barH);
  bCtx.fillRect(c - 34, c - 9, 68, 18);

  // Perimeter flange rivets
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    drawBolt(cCtx, bCtx, rCtx, c + Math.cos(a) * (s * 0.45), c + Math.sin(a) * (s * 0.45), 3.8, true);
  }

  return {
    map: wrapTexture(cCan, true),
    bumpMap: wrapTexture(bCan, false),
    roughnessMap: wrapTexture(rCan, false),
  };
}

function createDropzonePBR(accentHex: number, dark: boolean): PBRSurface {
  const s = 256;
  const accent = numToHex(accentHex);
  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  const baseRgb: [number, number, number] = dark ? [40, 48, 58] : [206, 216, 228];
  paintGrain(cCtx, s, s, baseRgb, 16, 941, 6, 0);
  paintGrain(bCtx, s, s, [126, 126, 126], 20, 942, 0, 0);
  paintGrain(rCtx, s, s, [142, 142, 142], 24, 943, 0, 0);

  // Perimeter hazard border frame
  drawHazardBand(cCtx, 0, 0, s, 22, accent, '#1d2229', 18);
  drawHazardBand(cCtx, 0, s - 22, s, 22, accent, '#1d2229', 18);
  drawHazardBand(cCtx, 0, 22, 22, s - 44, accent, '#1d2229', 18);
  drawHazardBand(cCtx, s - 22, 22, 22, s - 44, accent, '#1d2229', 18);

  // Inner metallic diamond-plate cargo landing mat
  cCtx.fillStyle = dark ? '#242b34' : '#3a4450';
  cCtx.fillRect(28, 28, s - 56, s - 56);
  bCtx.fillStyle = '#909090';
  bCtx.fillRect(28, 28, s - 56, s - 56);
  rCtx.fillStyle = '#888888';
  rCtx.fillRect(28, 28, s - 56, s - 56);

  // Embossed tread bumps inside mat
  for (let y = 40; y < s - 36; y += 22) {
    for (let x = 40; x < s - 36; x += 22) {
      const alt = ((x + y) / 22) % 2 === 0;
      cCtx.save();
      cCtx.translate(x, y);
      cCtx.rotate(alt ? Math.PI / 4 : -Math.PI / 4);
      cCtx.fillStyle = 'rgba(255,255,255,0.12)';
      cCtx.fillRect(-5, -1.5, 10, 3);
      cCtx.restore();

      bCtx.save();
      bCtx.translate(x, y);
      bCtx.rotate(alt ? Math.PI / 4 : -Math.PI / 4);
      bCtx.fillStyle = '#ececec';
      bCtx.fillRect(-5, -1.8, 10, 3.6);
      bCtx.restore();
    }
  }

  // Crisp center target square & DROP stencil
  cCtx.strokeStyle = accent;
  cCtx.lineWidth = 6;
  cCtx.strokeRect(56, 56, s - 112, s - 112);

  cCtx.fillStyle = '#f1f5f9';
  cCtx.font = 'bold 34px sans-serif';
  cCtx.textAlign = 'center';
  cCtx.textBaseline = 'middle';
  cCtx.fillText('DROP', s / 2, s / 2 + 2);

  for (const [bx, by] of [
    [38, 38],
    [s - 38, 38],
    [38, s - 38],
    [s - 38, s - 38],
  ]) {
    drawBolt(cCtx, bCtx, rCtx, bx, by, 4, true);
  }

  return {
    map: wrapTexture(cCan, true),
    bumpMap: wrapTexture(bCan, false),
    roughnessMap: wrapTexture(rCan, false),
  };
}

function createChargerPBR(ringHex: number): PBRSurface {
  const s = 256;
  const c = s / 2;
  const accent = numToHex(ringHex);
  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);
  const [eCan, eCtx] = makeCanvas(s);

  paintGrain(cCtx, s, s, [34, 42, 46], 14, 961, 8, 0);
  paintGrain(bCtx, s, s, [120, 120, 120], 18, 962, 0, 0);
  paintGrain(rCtx, s, s, [130, 130, 130], 20, 963, 0, 0);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, s, s);

  // Outer brushed steel flange
  cCtx.strokeStyle = '#6c7884';
  cCtx.lineWidth = 14;
  cCtx.beginPath();
  cCtx.arc(c, c, s * 0.45, 0, Math.PI * 2);
  cCtx.stroke();

  // Concentric inductive copper & energy coils
  const coilRadii = [88, 70, 52, 34];
  coilRadii.forEach((r, idx) => {
    cCtx.strokeStyle = idx % 2 === 0 ? '#c87f3c' : accent;
    cCtx.lineWidth = 9;
    cCtx.beginPath();
    cCtx.arc(c, c, r, 0, Math.PI * 2);
    cCtx.stroke();

    bCtx.strokeStyle = '#f0f0f0';
    bCtx.lineWidth = 8;
    bCtx.beginPath();
    bCtx.arc(c, c, r, 0, Math.PI * 2);
    bCtx.stroke();

    rCtx.strokeStyle = '#404040';
    rCtx.lineWidth = 9;
    rCtx.beginPath();
    rCtx.arc(c, c, r, 0, Math.PI * 2);
    rCtx.stroke();

    if (idx % 2 === 1) {
      eCtx.strokeStyle = accent;
      eCtx.lineWidth = 6;
      eCtx.beginPath();
      eCtx.arc(c, c, r, 0, Math.PI * 2);
      eCtx.stroke();
    }
  });

  // Radial power bus traces
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    cCtx.strokeStyle = accent;
    cCtx.lineWidth = 4;
    cCtx.beginPath();
    cCtx.moveTo(c + Math.cos(a) * 24, c + Math.sin(a) * 24);
    cCtx.lineTo(c + Math.cos(a) * 102, c + Math.sin(a) * 102);
    cCtx.stroke();

    eCtx.strokeStyle = accent;
    eCtx.lineWidth = 3;
    eCtx.beginPath();
    eCtx.moveTo(c + Math.cos(a) * 24, c + Math.sin(a) * 24);
    eCtx.lineTo(c + Math.cos(a) * 102, c + Math.sin(a) * 102);
    eCtx.stroke();

    drawBolt(cCtx, bCtx, rCtx, c + Math.cos(a) * 112, c + Math.sin(a) * 112, 4, true);
  }

  return {
    map: wrapTexture(cCan, true),
    bumpMap: wrapTexture(bCan, false),
    roughnessMap: wrapTexture(rCan, false),
    emissiveMap: wrapTexture(eCan, true),
  };
}

function createFogCubeTex(baseHex: number, dark: boolean): THREE.CanvasTexture {
  const s = 128;
  const [can, ctx] = makeCanvas(s);
  const rgb = hexToRgb(numToHex(baseHex));
  paintGrain(ctx, s, s, rgb, 14, 1021, 0, 0);

  // Subtle tactical diagonal scan hatching
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(20,30,42,0.08)';
  ctx.lineWidth = 2;
  for (let i = -s; i < s * 2; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + s, s);
    ctx.stroke();
  }
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.12)' : 'rgba(20,30,42,0.14)';
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, s - 8, s - 8);
  return wrapTexture(can, true);
}

function createSkyBackdropTex(themeId: WorldThemeId, dark: boolean): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const [can, ctx] = makeCanvas(w, h);
  const grad = ctx.createLinearGradient(0, 0, 0, h);

  if (dark) {
    const stops: Record<WorldThemeId, [string, string, string, string]> = {
      lab: ['#11151c', '#1a202b', '#262d38', '#15181d'],
      logistics: ['#161412', '#231f1b', '#302922', '#171513'],
      rescue: ['#10151d', '#19222e', '#28313d', '#13161b'],
      eco: ['#0f1712', '#1a271f', '#27382b', '#131a14'],
    };
    const [top, upper, horizon, bottom] = stops[themeId];
    grad.addColorStop(0.0, top);
    grad.addColorStop(0.42, upper);
    grad.addColorStop(0.54, horizon);
    grad.addColorStop(0.68, bottom);
    grad.addColorStop(1.0, bottom);
  } else {
    const stops: Record<WorldThemeId, [string, string, string, string]> = {
      lab: ['#b9c8d9', '#d4dee8', '#ebeff4', '#cfd6de'],
      logistics: ['#c7c4bc', '#ddd9cf', '#ece8df', '#cbc7be'],
      rescue: ['#a8b7c7', '#c7d2dc', '#e1e7ec', '#bcc4cc'],
      eco: ['#a8c3d4', '#cfe0d9', '#e5ede2', '#bccbb6'],
    };
    const [top, upper, horizon, bottom] = stops[themeId];
    grad.addColorStop(0.0, top);
    grad.addColorStop(0.42, upper);
    grad.addColorStop(0.54, horizon);
    grad.addColorStop(0.68, bottom);
    grad.addColorStop(1.0, bottom);
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural hangar ceiling light bands (Lab/Logistics) or soft cloud bands (Rescue/Eco)
  if (themeId === 'lab' || themeId === 'logistics') {
    ctx.fillStyle = dark ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.22)';
    for (let y = 26; y < 96; y += 26) {
      ctx.fillRect(0, y, w, 5);
    }
  } else {
    const rand = mulberry32(themeId === 'rescue' ? 1111 : 1222);
    for (let i = 0; i < 14; i++) {
      const cx = rand() * w;
      const cy = 48 + rand() * 68;
      const rw = 36 + rand() * 70;
      const rh = 6 + rand() * 14;
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.035)' : 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rw, rh, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = wrapTexture(can, true);
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

// ============================================================================
// 5. SHARED PROP PBR TEXTURES (DRONE CARBON, CRATES, BARRIERS, VENTS, RADAR)
// ============================================================================

function createCarbonFiberPBR(): PBRSurface {
  const s = 128;
  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  cCtx.fillStyle = '#c8ced6'; // Neutral white-gray so material.color tints carbon livery cleanly
  cCtx.fillRect(0, 0, s, s);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, s, s);
  rCtx.fillStyle = '#909090';
  rCtx.fillRect(0, 0, s, s);

  const cell = 8;
  for (let y = 0; y < s; y += cell) {
    for (let x = 0; x < s; x += cell) {
      const phase = ((x / cell) + (y / cell)) % 2 === 0;
      const g = phase
        ? cCtx.createLinearGradient(x, y, x + cell, y)
        : cCtx.createLinearGradient(x, y, x, y + cell);
      g.addColorStop(0, '#9aa2ad');
      g.addColorStop(0.5, '#eef2f6');
      g.addColorStop(1, '#8c949f');
      cCtx.fillStyle = g;
      cCtx.fillRect(x, y, cell - 1, cell - 1);

      bCtx.fillStyle = phase ? '#dcdcdc' : '#585858';
      bCtx.fillRect(x, y, cell - 1, cell - 1);

      rCtx.fillStyle = phase ? '#565656' : '#a8a8a8';
      rCtx.fillRect(x, y, cell - 1, cell - 1);
    }
  }

  return {
    map: wrapTexture(cCan, true, 3, 3),
    bumpMap: wrapTexture(bCan, false, 3, 3),
    roughnessMap: wrapTexture(rCan, false, 3, 3),
  };
}

function createBrushedMetalPBR(): PBRSurface {
  const s = 128;
  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  // Near-white neutral brushed texture so material.color tints freely per livery
  paintGrain(cCtx, s, s, [228, 232, 236], 10, 1401, 22, 0);
  paintGrain(bCtx, s, s, [128, 128, 128], 10, 1402, 28, 0);
  paintGrain(rCtx, s, s, [96, 96, 96], 16, 1403, 24, 0);

  // Subtle aerospace panel seam lines
  cCtx.strokeStyle = 'rgba(0,0,0,0.24)';
  cCtx.lineWidth = 2;
  cCtx.strokeRect(4, 4, s - 8, s - 8);
  bCtx.strokeStyle = '#383838';
  bCtx.lineWidth = 3;
  bCtx.strokeRect(4, 4, s - 8, s - 8);

  return {
    map: wrapTexture(cCan, true, 2, 2),
    bumpMap: wrapTexture(bCan, false, 2, 2),
    roughnessMap: wrapTexture(rCan, false, 2, 2),
  };
}

function createRotorBlurTex(): THREE.CanvasTexture {
  const s = 128;
  const c = s / 2;
  const [can, ctx] = makeCanvas(s);
  ctx.clearRect(0, 0, s, s);

  // Soft radial disc with twin swept-blade opacity arcs
  const rg = ctx.createRadialGradient(c, c, 6, c, c, c - 2);
  rg.addColorStop(0.0, 'rgba(255,255,255,0.0)');
  rg.addColorStop(0.25, 'rgba(255,255,255,0.32)');
  rg.addColorStop(0.84, 'rgba(255,255,255,0.52)');
  rg.addColorStop(0.96, 'rgba(255,255,255,0.85)');
  rg.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.arc(c, c, c - 2, 0, Math.PI * 2);
  ctx.fill();

  // Motion-swept blade wedges
  ctx.fillStyle = 'rgba(255,255,255,0.38)';
  for (const startAngle of [0, Math.PI]) {
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, c - 4, startAngle, startAngle + 0.85);
    ctx.closePath();
    ctx.fill();
  }

  return wrapTexture(can, true);
}

function createSoftShadowTex(): THREE.CanvasTexture {
  const s = 128;
  const c = s / 2;
  const [can, ctx] = makeCanvas(s);
  const g = ctx.createRadialGradient(c, c, 4, c, c, c);
  g.addColorStop(0.0, 'rgba(10,14,18,0.85)');
  g.addColorStop(0.45, 'rgba(10,14,18,0.45)');
  g.addColorStop(0.8, 'rgba(10,14,18,0.12)');
  g.addColorStop(1.0, 'rgba(10,14,18,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return wrapTexture(can, true);
}

function createMoteSpriteTex(): THREE.CanvasTexture {
  const s = 64;
  const c = s / 2;
  const [can, ctx] = makeCanvas(s);
  const g = ctx.createRadialGradient(c, c, 1, c, c, c);
  g.addColorStop(0.0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return wrapTexture(can, true);
}

function createCardboardPBR(): PBRSurface {
  const s = 256;
  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  // Neutral kraft cardboard tinted slightly warm
  paintGrain(cCtx, s, s, [196, 152, 102], 18, 1501, 16, 4);
  paintGrain(bCtx, s, s, [128, 128, 128], 26, 1502, 14, 0);
  paintGrain(rCtx, s, s, [215, 215, 215], 22, 1503, 0, 0);

  // Corrugation edge ribs
  cCtx.strokeStyle = 'rgba(72,46,22,0.28)';
  cCtx.lineWidth = 5;
  cCtx.strokeRect(4, 4, s - 8, s - 8);

  // Glossy brown packing tape band across middle
  cCtx.fillStyle = 'rgba(155,112,62,0.72)';
  cCtx.fillRect(0, s / 2 - 20, s, 40);
  rCtx.fillStyle = '#686868';
  rCtx.fillRect(0, s / 2 - 20, s, 40);
  bCtx.fillStyle = '#e0e0e0';
  bCtx.fillRect(0, s / 2 - 20, s, 40);

  // Printed white shipping label with barcode lines
  cCtx.fillStyle = '#f4f5f6';
  cCtx.fillRect(142, 26, 86, 62);
  cCtx.fillStyle = '#1d2228';
  cCtx.fillRect(150, 34, 44, 6);
  for (let bx = 150; bx < 220; bx += 5) {
    cCtx.fillRect(bx, 48, (bx % 3) + 1.5, 30);
  }

  // Printed handling arrows
  cCtx.fillStyle = '#473018';
  cCtx.fillRect(28, s - 56, 36, 5);
  cCtx.beginPath();
  cCtx.moveTo(36, s - 62);
  cCtx.lineTo(44, s - 82);
  cCtx.lineTo(52, s - 62);
  cCtx.fill();

  return {
    map: wrapTexture(cCan, true),
    bumpMap: wrapTexture(bCan, false),
    roughnessMap: wrapTexture(rCan, false),
  };
}

function createTechCratePBR(): PBRSurface {
  const s = 256;
  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  paintGrain(cCtx, s, s, [52, 60, 72], 14, 1521, 10, 0);
  paintGrain(bCtx, s, s, [128, 128, 128], 16, 1522, 0, 0);
  paintGrain(rCtx, s, s, [118, 118, 118], 20, 1523, 0, 0);

  // Heavy outer armored frame
  cCtx.strokeStyle = '#7c8896';
  cCtx.lineWidth = 18;
  cCtx.strokeRect(9, 9, s - 18, s - 18);
  bCtx.strokeStyle = '#ececec';
  bCtx.lineWidth = 18;
  bCtx.strokeRect(9, 9, s - 18, s - 18);

  // Diagonal truss ribs
  cCtx.strokeStyle = '#242b34';
  cCtx.lineWidth = 10;
  cCtx.strokeRect(32, 32, s - 64, s - 64);

  // Cooling vent slits
  for (let y = 58; y <= s - 58; y += 26) {
    cCtx.fillStyle = '#14181e';
    cCtx.fillRect(54, y, s - 108, 10);
    bCtx.fillStyle = '#222222';
    bCtx.fillRect(54, y, s - 108, 10);
  }

  for (const [bx, by] of [
    [22, 22],
    [s - 22, 22],
    [22, s - 22],
    [s - 22, s - 22],
  ]) {
    drawBolt(cCtx, bCtx, rCtx, bx, by, 5, true);
  }

  return {
    map: wrapTexture(cCan, true),
    bumpMap: wrapTexture(bCan, false),
    roughnessMap: wrapTexture(rCan, false),
  };
}

function createMedkitCasePBR(): PBRSurface {
  const s = 256;
  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  paintGrain(cCtx, s, s, [242, 245, 248], 8, 1541, 0, 0);
  paintGrain(bCtx, s, s, [130, 130, 130], 12, 1542, 0, 0);
  paintGrain(rCtx, s, s, [98, 98, 98], 16, 1543, 0, 0);

  // Molded structural shell ribs
  for (const rx of [28, 52, s - 52, s - 28]) {
    cCtx.fillStyle = 'rgba(20,30,40,0.1)';
    cCtx.fillRect(rx, 18, 8, s - 36);
    bCtx.fillStyle = '#f0f0f0';
    bCtx.fillRect(rx, 18, 8, s - 36);
  }

  // Metal closure clasps
  cCtx.fillStyle = '#475569';
  cCtx.fillRect(46, s - 22, 34, 18);
  cCtx.fillRect(s - 80, s - 22, 34, 18);
  bCtx.fillStyle = '#ffffff';
  bCtx.fillRect(46, s - 22, 34, 18);
  bCtx.fillRect(s - 80, s - 22, 34, 18);

  // Crisp red emergency cross emblem
  cCtx.fillStyle = '#c42828';
  cCtx.fillRect(s / 2 - 44, s / 2 - 14, 88, 28);
  cCtx.fillRect(s / 2 - 14, s / 2 - 44, 28, 88);

  return {
    map: wrapTexture(cCan, true),
    bumpMap: wrapTexture(bCan, false),
    roughnessMap: wrapTexture(rCan, false),
  };
}

function createCanisterShellPBR(): PBRSurface {
  const s = 256;
  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  paintGrain(cCtx, s, s, [224, 232, 238], 10, 1561, 18, 0);
  paintGrain(bCtx, s, s, [128, 128, 128], 12, 1562, 12, 0);
  paintGrain(rCtx, s, s, [86, 86, 86], 18, 1563, 16, 0);

  // Horizontal reinforcement ribs & pressure gauge strip
  for (const ry of [54, 202]) {
    cCtx.fillStyle = 'rgba(0,0,0,0.28)';
    cCtx.fillRect(0, ry, s, 12);
    bCtx.fillStyle = '#ececec';
    bCtx.fillRect(0, ry, s, 12);
  }
  cCtx.fillStyle = 'rgba(255,255,255,0.22)';
  cCtx.fillRect(0, 110, s, 36);
  // Gauge graduation ticks
  cCtx.fillStyle = '#1c242b';
  for (let gx = 20; gx < s - 16; gx += 18) {
    cCtx.fillRect(gx, 118, 4, 20);
  }

  return {
    map: wrapTexture(cCan, true),
    bumpMap: wrapTexture(bCan, false),
    roughnessMap: wrapTexture(rCan, false),
  };
}

function createDiamondPlatePBR(baseRgb: [number, number, number], seed: number, withHazard = false): PBRSurface {
  const s = 256;
  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  paintGrain(cCtx, s, s, baseRgb, 16, seed, 8, 0);
  paintGrain(bCtx, s, s, [108, 108, 108], 16, seed + 1, 0, 0);
  paintGrain(rCtx, s, s, [112, 112, 112], 24, seed + 2, 0, 0);

  // Classic raised industrial diamond tread lugs
  for (let y = 16; y < s; y += 32) {
    for (let x = 16; x < s; x += 32) {
      const alt = ((x + y) / 32) % 2 === 0;
      cCtx.save();
      cCtx.translate(x, y);
      cCtx.rotate(alt ? Math.PI / 4 : -Math.PI / 4);
      cCtx.fillStyle = 'rgba(255,255,255,0.18)';
      cCtx.fillRect(-8, -2.2, 16, 4.4);
      cCtx.fillStyle = 'rgba(0,0,0,0.28)';
      cCtx.fillRect(-7, 2.2, 15, 1.8);
      cCtx.restore();

      bCtx.save();
      bCtx.translate(x, y);
      bCtx.rotate(alt ? Math.PI / 4 : -Math.PI / 4);
      bCtx.fillStyle = '#f2f2f2';
      bCtx.fillRect(-8, -2.5, 16, 5);
      bCtx.restore();

      rCtx.save();
      rCtx.translate(x, y);
      rCtx.rotate(alt ? Math.PI / 4 : -Math.PI / 4);
      rCtx.fillStyle = '#4c4c4c';
      rCtx.fillRect(-8, -2.5, 16, 5);
      rCtx.restore();
    }
  }

  if (withHazard) {
    drawHazardBand(cCtx, 0, s - 46, s, 46, '#d97706', '#181b20', 22);
    cCtx.fillStyle = '#111418';
    cCtx.fillRect(0, s - 50, s, 4);
  }

  return {
    map: wrapTexture(cCan, true),
    bumpMap: wrapTexture(bCan, false),
    roughnessMap: wrapTexture(rCan, false),
  };
}

function createEnergyBarrierTex(): THREE.CanvasTexture {
  const s = 256;
  const [can, ctx] = makeCanvas(s);
  ctx.clearRect(0, 0, s, s);

  // Translucent red-amber plasma field with horizontal scanlines & hex grid
  const bg = ctx.createLinearGradient(0, 0, 0, s);
  bg.addColorStop(0.0, 'rgba(220,42,42,0.55)');
  bg.addColorStop(0.5, 'rgba(248,113,113,0.28)');
  bg.addColorStop(1.0, 'rgba(220,42,42,0.55)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, s, s);

  // Crisp luminous scanlines
  for (let y = 0; y < s; y += 16) {
    ctx.fillStyle = y % 32 === 0 ? 'rgba(255,220,220,0.65)' : 'rgba(248,113,113,0.32)';
    ctx.fillRect(0, y, s, y % 32 === 0 ? 4 : 2);
  }

  // Diagonal grid lattice
  ctx.strokeStyle = 'rgba(255,196,196,0.34)';
  ctx.lineWidth = 2;
  for (let i = -s; i < s * 2; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + s, s);
    ctx.moveTo(i + s, 0);
    ctx.lineTo(i, s);
    ctx.stroke();
  }

  const tex = wrapTexture(can, true, 1, 1);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createScanDishPBR(): PBRSurface {
  const s = 256;
  const c = s / 2;
  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  paintGrain(cCtx, s, s, [24, 48, 56], 14, 1621, 0, 0);
  paintGrain(bCtx, s, s, [120, 120, 120], 18, 1622, 0, 0);
  paintGrain(rCtx, s, s, [118, 118, 118], 22, 1623, 0, 0);

  // Armored perimeter housing frame
  cCtx.strokeStyle = '#0d9488';
  cCtx.lineWidth = 10;
  cCtx.strokeRect(10, 10, s - 20, s - 20);
  bCtx.strokeStyle = '#e8e8e8';
  bCtx.lineWidth = 10;
  bCtx.strokeRect(10, 10, s - 20, s - 20);

  // Concentric radar calibration rings
  for (const r of [92, 66, 40]) {
    cCtx.strokeStyle = 'rgba(94,234,212,0.48)';
    cCtx.lineWidth = 2.5;
    cCtx.beginPath();
    cCtx.arc(c, c, r, 0, Math.PI * 2);
    cCtx.stroke();
    bCtx.strokeStyle = '#dcdcdc';
    bCtx.lineWidth = 2;
    bCtx.beginPath();
    bCtx.arc(c, c, r, 0, Math.PI * 2);
    bCtx.stroke();
  }

  // Azimuth tick lines
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    cCtx.strokeStyle = 'rgba(94,234,212,0.42)';
    cCtx.lineWidth = 2;
    cCtx.beginPath();
    cCtx.moveTo(c + Math.cos(a) * 78, c + Math.sin(a) * 78);
    cCtx.lineTo(c + Math.cos(a) * 96, c + Math.sin(a) * 96);
    cCtx.stroke();
  }

  // Radar sector sweep highlight
  const sg = cCtx.createRadialGradient(c, c, 8, c, c, 92);
  sg.addColorStop(0, 'rgba(45,212,191,0.34)');
  sg.addColorStop(1, 'rgba(45,212,191,0.04)');
  cCtx.fillStyle = sg;
  cCtx.beginPath();
  cCtx.moveTo(c, c);
  cCtx.arc(c, c, 92, -0.7, 0.2);
  cCtx.closePath();
  cCtx.fill();

  cCtx.fillStyle = '#99f6e4';
  cCtx.font = 'bold 30px sans-serif';
  cCtx.textAlign = 'center';
  cCtx.textBaseline = 'middle';
  cCtx.fillText('SCAN', c, c + 2);

  for (const [bx, by] of [
    [24, 24],
    [s - 24, 24],
    [24, s - 24],
    [s - 24, s - 24],
  ]) {
    drawBolt(cCtx, bCtx, rCtx, bx, by, 4, true);
  }

  return {
    map: wrapTexture(cCan, true),
    bumpMap: wrapTexture(bCan, false),
    roughnessMap: wrapTexture(rCan, false),
  };
}

function createWindGrillePBR(mode: 'push' | 'drain'): PBRSurface {
  const s = 256;
  const [cCan, cCtx] = makeCanvas(s);
  const [bCan, bCtx] = makeCanvas(s);
  const [rCan, rCtx] = makeCanvas(s);

  const isPush = mode === 'push';
  paintGrain(cCtx, s, s, isPush ? [26, 46, 38] : [54, 34, 26], 14, isPush ? 1651 : 1661, 0, 0);
  paintGrain(bCtx, s, s, [110, 110, 110], 16, isPush ? 1652 : 1662, 0, 0);
  paintGrain(rCtx, s, s, [120, 120, 120], 20, isPush ? 1653 : 1663, 0, 0);

  // Heavy outer steel grate frame
  cCtx.strokeStyle = isPush ? '#1f7a4c' : '#c42828';
  cCtx.lineWidth = 14;
  cCtx.strokeRect(7, 7, s - 14, s - 14);
  bCtx.strokeStyle = '#ececec';
  bCtx.lineWidth = 14;
  bCtx.strokeRect(7, 7, s - 14, s - 14);

  // Recessed steel air-vent louvers (perpendicular to +X wind flow)
  for (let x = 28; x < s - 24; x += 22) {
    cCtx.fillStyle = '#0e1316';
    cCtx.fillRect(x, 22, 10, s - 44);
    cCtx.fillStyle = 'rgba(255,255,255,0.16)';
    cCtx.fillRect(x + 10, 22, 5, s - 44);

    bCtx.fillStyle = '#181818';
    bCtx.fillRect(x, 22, 10, s - 44);
    bCtx.fillStyle = '#ececec';
    bCtx.fillRect(x + 10, 22, 8, s - 44);
  }

  // Painted directional chevrons pointing toward +X
  cCtx.strokeStyle = isPush ? '#86efac' : '#fdba74';
  cCtx.lineWidth = 10;
  cCtx.lineCap = 'round';
  cCtx.lineJoin = 'round';
  for (const cx of [74, 128, 182]) {
    cCtx.beginPath();
    cCtx.moveTo(cx - 20, 80);
    cCtx.lineTo(cx + 14, 128);
    cCtx.lineTo(cx - 20, 176);
    cCtx.stroke();
  }

  return {
    map: wrapTexture(cCan, true),
    bumpMap: wrapTexture(bCan, false),
    roughnessMap: wrapTexture(rCan, false),
  };
}

// ============================================================================
// PUBLIC CACHED ACCESSORS
// ============================================================================

export function getThemePBRTextures(themeId: WorldThemeId, uiMode: UiMode): ThemePBRTextures {
  const key = `${themeId}:${uiMode}`;
  const cached = themePbrCache.get(key);
  if (cached) return cached;

  const meta = getWorldTheme(themeId);
  const dark = uiMode === 'dark';
  const pal = meta.palette;

  const set: ThemePBRTextures = {
    floorA: createFloorTilePBR(dark ? pal.darkFloorA : pal.floorA, themeId, dark, 0),
    floorB: createFloorTilePBR(dark ? pal.darkFloorB : pal.floorB, themeId, dark, 1),
    wallSide: createWallSidePBR(dark ? pal.darkWallSide : pal.wallSide, themeId, dark),
    wallCap: createWallCapPBR(dark ? pal.darkWallCap : pal.wallCap, themeId, dark),
    apron: createApronDeckPBR(themeId, dark),
    plinthSide: createPlinthSidePBR(themeId, dark),
    helipad: createHelipadPBR(pal.goalRing, themeId),
    dropzone: createDropzonePBR(pal.dropzoneRing, dark),
    charger: createChargerPBR(pal.chargerRing),
    fogCube: createFogCubeTex(dark ? pal.darkFogCube : pal.fogCube, dark),
    skyBackdrop: createSkyBackdropTex(themeId, dark),
  };

  themePbrCache.set(key, set);
  return set;
}

export function getSharedPropTextures(): SharedPropTextures {
  if (sharedPropCache) return sharedPropCache;

  sharedPropCache = {
    droneCarbon: createCarbonFiberPBR(),
    droneBrushed: createBrushedMetalPBR(),
    rotorBlur: createRotorBlurTex(),
    softShadow: createSoftShadowTex(),
    moteSprite: createMoteSpriteTex(),
    cardboard: createCardboardPBR(),
    techCrate: createTechCratePBR(),
    medkitCase: createMedkitCasePBR(),
    canisterShell: createCanisterShellPBR(),
    heavyIron: createDiamondPlatePBR([42, 48, 56], 1581, true),
    diamondPlate: createDiamondPlatePBR([64, 72, 82], 1591, false),
    hazardMetal: createDiamondPlatePBR([56, 64, 74], 1601, true),
    energyBarrier: createEnergyBarrierTex(),
    scanDish: createScanDishPBR(),
    windPushGrille: createWindGrillePBR('push'),
    windDrainGrille: createWindGrillePBR('drain'),
  };

  return sharedPropCache;
}

// Keep unused-helper lint clean
void rgba;
