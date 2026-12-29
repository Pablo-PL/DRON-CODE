import * as THREE from 'three';
import { UiMode, WorldThemeId } from '../types';

export interface WorldThemeMeta {
  id: WorldThemeId;
  label: string;
  shortDesc: string;
  cargoLabel: string;
  cargoUnit: string;
  droneLivery: {
    chassis: number;
    canopy: number;
    frontRing: number;
    rearRing: number;
    trim: number;
    optic: number;
    strobe: boolean;
  };
  palette: {
    lightBg: number;
    darkBg: number;
    plinth: number;
    floorA: string;
    floorB: string;
    darkFloorA: string;
    darkFloorB: string;
    wallSide: string;
    wallCap: string;
    darkWallSide: string;
    darkWallCap: string;
    goalRing: number;
    dropzoneBase: number;
    dropzoneRing: number;
    chargerPad: number;
    chargerRing: number;
    conduit: number;
    trail: number;
    fogCube: number;
    darkFogCube: number;
    cargoPrimary: number;
    cargoSecondary: number;
    cargoStyle: 'cube' | 'parcel' | 'medkit' | 'canister';
  };
}

export const WORLD_THEMES: WorldThemeMeta[] = [
  {
    id: 'lab',
    label: 'Laboratorium',
    shortDesc: 'Komora testowa robotyki',
    cargoLabel: 'Ładunek',
    cargoUnit: 'rdzeń',
    droneLivery: {
      chassis: 0x262d36,
      canopy: 0xdbe2ea,
      frontRing: 0xd64515,
      rearRing: 0x262d36,
      trim: 0xd64515,
      optic: 0x1e5aa8,
      strobe: false,
    },
    palette: {
      lightBg: 0xe1e6ec,
      darkBg: 0x1b1d20,
      plinth: 0x343a42,
      floorA: '#f4f6f8',
      floorB: '#e8edf2',
      darkFloorA: '#2c3036',
      darkFloorB: '#25292e',
      wallSide: '#4b5563',
      wallCap: '#dbe1e8',
      darkWallSide: '#3a4048',
      darkWallCap: '#6d7580',
      goalRing: 0x1f7a4c,
      dropzoneBase: 0xdbe6f3,
      dropzoneRing: 0x1e5aa8,
      chargerPad: 0xd7ebdf,
      chargerRing: 0x1f7a4c,
      conduit: 0xd64515,
      trail: 0xd64515,
      fogCube: 0xcbd3dc,
      darkFogCube: 0x2b3036,
      cargoPrimary: 0xd64515,
      cargoSecondary: 0x1e5aa8,
      cargoStyle: 'cube',
    },
  },
  {
    id: 'logistics',
    label: 'Magazyn paczek',
    shortDesc: 'Centrum logistyki kurierskiej',
    cargoLabel: 'Paczki',
    cargoUnit: 'paczka',
    droneLivery: {
      chassis: 0x222529,
      canopy: 0xeab308,
      frontRing: 0xd97706,
      rearRing: 0x2c3035,
      trim: 0xfacc15,
      optic: 0x0284c7,
      strobe: false,
    },
    palette: {
      lightBg: 0xe3e1dc,
      darkBg: 0x1e1d1b,
      plinth: 0x35322e,
      floorA: '#eceae4',
      floorB: '#e2dfd8',
      darkFloorA: '#2f2d2a',
      darkFloorB: '#282623',
      wallSide: '#4b4e54',
      wallCap: '#d6b44c',
      darkWallSide: '#3b3d42',
      darkWallCap: '#a88932',
      goalRing: 0xca8a04,
      dropzoneBase: 0xf3ead0,
      dropzoneRing: 0xb45309,
      chargerPad: 0xdcebd8,
      chargerRing: 0x1f7a4c,
      conduit: 0xd97706,
      trail: 0xd97706,
      fogCube: 0xd4d0c7,
      darkFogCube: 0x302e2a,
      cargoPrimary: 0xc49257,
      cargoSecondary: 0x8f6b43,
      cargoStyle: 'parcel',
    },
  },
  {
    id: 'rescue',
    label: 'Misja ratunkowa',
    shortDesc: 'Ewakuacja i pomoc medyczna',
    cargoLabel: 'Apteczki',
    cargoUnit: 'apteczka',
    droneLivery: {
      chassis: 0x26292e,
      canopy: 0xf4f6f8,
      frontRing: 0xc42828,
      rearRing: 0xdbe0e6,
      trim: 0xc42828,
      optic: 0x2563eb,
      strobe: true,
    },
    palette: {
      lightBg: 0xdfe4e8,
      darkBg: 0x1a1c1f,
      plinth: 0x2c3138,
      floorA: '#d9dfe4',
      floorB: '#cfd6dc',
      darkFloorA: '#2c3035',
      darkFloorB: '#24282d',
      wallSide: '#596068',
      wallCap: '#e7eaee',
      darkWallSide: '#42474e',
      darkWallCap: '#8a929b',
      goalRing: 0xc42828,
      dropzoneBase: 0xf5e2e2,
      dropzoneRing: 0xc42828,
      chargerPad: 0xd9ece2,
      chargerRing: 0x1f7a4c,
      conduit: 0xc42828,
      trail: 0xc42828,
      fogCube: 0xc3cbd3,
      darkFogCube: 0x2c3036,
      cargoPrimary: 0xf8fafc,
      cargoSecondary: 0xf1f5f9,
      cargoStyle: 'medkit',
    },
  },
  {
    id: 'eco',
    label: 'Eko-patrol',
    shortDesc: 'Ochrona lasu i gaszenie',
    cargoLabel: 'Zasobniki',
    cargoUnit: 'zbiornik',
    droneLivery: {
      chassis: 0x2a3326,
      canopy: 0x4d7c0f,
      frontRing: 0xca8a04,
      rearRing: 0x365314,
      trim: 0x84cc16,
      optic: 0x0284c7,
      strobe: false,
    },
    palette: {
      lightBg: 0xdfe7df,
      darkBg: 0x191f1a,
      plinth: 0x2e362c,
      floorA: '#e5ece2',
      floorB: '#d8e2d4',
      darkFloorA: '#273028',
      darkFloorB: '#212922',
      wallSide: '#5c5448',
      wallCap: '#8c9c78',
      darkWallSide: '#443f37',
      darkWallCap: '#5b6b4d',
      goalRing: 0x1f7a4c,
      dropzoneBase: 0xd9eef5,
      dropzoneRing: 0x0369a1,
      chargerPad: 0xdbe6f0,
      chargerRing: 0x1d5fa7,
      conduit: 0xca8a04,
      trail: 0x1f7a4c,
      fogCube: 0xc6d3c5,
      darkFogCube: 0x252e26,
      cargoPrimary: 0x0284c7,
      cargoSecondary: 0x1f7a4c,
      cargoStyle: 'canister',
    },
  },
];

export function getWorldTheme(id: WorldThemeId): WorldThemeMeta {
  return WORLD_THEMES.find((t) => t.id === id) ?? WORLD_THEMES[0];
}

export interface ThemeTextureSet {
  floorA: THREE.CanvasTexture;
  floorB: THREE.CanvasTexture;
  wallSide: THREE.CanvasTexture;
  wallCap: THREE.CanvasTexture;
  helipad: THREE.CanvasTexture;
}

const textureCache = new Map<string, ThemeTextureSet>();

function makeCanvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createFloorTileTex(baseColor: string, themeId: WorldThemeId, dark: boolean): THREE.CanvasTexture {
  return makeCanvasTexture(128, (ctx, s) => {
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, s, s);

    // Subtle crisp tile border inset
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.06)' : 'rgba(23,26,31,0.08)';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, s - 4, s - 4);

    if (themeId === 'lab') {
      // Precision corner calibration dots
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.12)' : 'rgba(23,26,31,0.14)';
      for (const [cx, cy] of [
        [14, 14],
        [s - 14, 14],
        [14, s - 14],
        [s - 14, s - 14],
      ]) {
        ctx.beginPath();
        ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (themeId === 'logistics') {
      // Subtle concrete expansion cross & yellow corner tick
      ctx.strokeStyle = dark ? 'rgba(250,204,21,0.12)' : 'rgba(180,83,9,0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(10, 22);
      ctx.lineTo(10, 10);
      ctx.lineTo(22, 10);
      ctx.stroke();
    } else if (themeId === 'rescue') {
      // Subtle tarmac speckle
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.05)';
      for (let i = 0; i < 36; i++) {
        const px = ((i * 37) % 116) + 6;
        const py = ((i * 53) % 116) + 6;
        ctx.fillRect(px, py, 3, 3);
      }
    } else if (themeId === 'eco') {
      // Subtle topographic contour lines
      ctx.strokeStyle = dark ? 'rgba(132,204,22,0.09)' : 'rgba(31,122,76,0.1)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(s * 0.25, s * 0.25, 36, 0, Math.PI * 0.6);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(s * 0.85, s * 0.85, 42, Math.PI, Math.PI * 1.55);
      ctx.stroke();
    }
  });
}

function createWallSideTex(baseColor: string, themeId: WorldThemeId, dark: boolean): THREE.CanvasTexture {
  return makeCanvasTexture(128, (ctx, s) => {
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, s, s);

    if (themeId === 'logistics') {
      // Corrugated steel warehouse racking ribs + yellow caution stripe near base
      ctx.fillStyle = dark ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0.14)';
      for (let x = 8; x < s; x += 16) {
        ctx.fillRect(x, 12, 6, s - 32);
      }
      ctx.fillStyle = '#d97706';
      ctx.fillRect(0, s - 16, s, 16);
      ctx.fillStyle = '#1f2328';
      for (let x = -16; x < s + 16; x += 24) {
        ctx.beginPath();
        ctx.moveTo(x, s);
        ctx.lineTo(x + 12, s);
        ctx.lineTo(x + 20, s - 16);
        ctx.lineTo(x + 8, s - 16);
        ctx.closePath();
        ctx.fill();
      }
    } else if (themeId === 'rescue') {
      // Concrete barrier with red-and-white diagonal rescue hazard band
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(0, 14, s, 26);
      ctx.fillStyle = '#c42828';
      for (let x = -24; x < s + 24; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, 40);
        ctx.lineTo(x + 14, 40);
        ctx.lineTo(x + 26, 14);
        ctx.lineTo(x + 12, 14);
        ctx.closePath();
        ctx.fill();
      }
    } else if (themeId === 'eco') {
      // Stacked timber / natural fieldstone seams
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 3;
      for (let y = 26; y < s; y += 26) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(s, y);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(s * 0.45, 0);
      ctx.lineTo(s * 0.45, 26);
      ctx.moveTo(s * 0.72, 26);
      ctx.lineTo(s * 0.72, 52);
      ctx.moveTo(s * 0.3, 52);
      ctx.lineTo(s * 0.3, 78);
      ctx.stroke();
    } else {
      // Lab architectural concrete form seams
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 2;
      ctx.strokeRect(8, 12, s - 16, s - 24);
    }
  });
}

function createWallCapTex(baseColor: string, themeId: WorldThemeId, dark: boolean): THREE.CanvasTexture {
  return makeCanvasTexture(128, (ctx, s) => {
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.12)' : 'rgba(23,26,31,0.14)';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, s - 12, s - 12);

    if (themeId === 'logistics') {
      ctx.fillStyle = 'rgba(23,26,31,0.18)';
      ctx.fillRect(18, 18, s - 36, 10);
      ctx.fillRect(18, s - 28, s - 36, 10);
    } else if (themeId === 'rescue') {
      ctx.fillStyle = '#c42828';
      ctx.fillRect(18, 18, 18, 6);
      ctx.fillRect(s - 36, s - 24, 18, 6);
    }
  });
}

function createHelipadTex(ringHex: number, themeId: WorldThemeId): THREE.CanvasTexture {
  const accent = `#${ringHex.toString(16).padStart(6, '0')}`;
  return makeCanvasTexture(256, (ctx, s) => {
    const c = s / 2;
    ctx.fillStyle = '#242b33';
    ctx.fillRect(0, 0, s, s);

    // Outer dashed technical ring
    ctx.strokeStyle = accent;
    ctx.lineWidth = 10;
    ctx.setLineDash([22, 14]);
    ctx.beginPath();
    ctx.arc(c, c, s * 0.41, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Inner solid circle
    ctx.strokeStyle = '#eef2f6';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(c, c, s * 0.31, 0, Math.PI * 2);
    ctx.stroke();

    // Bold painted 'H' (or rescue cross-H) helipad emblem
    ctx.fillStyle = themeId === 'rescue' ? '#f8fafc' : accent;
    const barW = 18;
    const barH = 92;
    ctx.fillRect(c - 34, c - barH / 2, barW, barH);
    ctx.fillRect(c + 16, c - barH / 2, barW, barH);
    ctx.fillRect(c - 34, c - 9, 68, 18);
  });
}

export function getThemeTextures(themeId: WorldThemeId, uiMode: UiMode): ThemeTextureSet {
  const key = `${themeId}:${uiMode}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const meta = getWorldTheme(themeId);
  const dark = uiMode === 'dark';
  const set: ThemeTextureSet = {
    floorA: createFloorTileTex(dark ? meta.palette.darkFloorA : meta.palette.floorA, themeId, dark),
    floorB: createFloorTileTex(dark ? meta.palette.darkFloorB : meta.palette.floorB, themeId, dark),
    wallSide: createWallSideTex(dark ? meta.palette.darkWallSide : meta.palette.wallSide, themeId, dark),
    wallCap: createWallCapTex(dark ? meta.palette.darkWallCap : meta.palette.wallCap, themeId, dark),
    helipad: createHelipadTex(meta.palette.goalRing, themeId),
  };
  textureCache.set(key, set);
  return set;
}
