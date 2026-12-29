import { WorldThemeId } from '../types';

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
  lighting: {
    lightKey: number;
    lightRim: number;
    darkKey: number;
    darkRim: number;
    moteLight: number;
    moteDark: number;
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
      chassis: 0x3b4450,
      canopy: 0xe3e8ef,
      frontRing: 0xd64515,
      rearRing: 0x343c47,
      trim: 0xd64515,
      optic: 0x2563eb,
      strobe: false,
    },
    lighting: {
      lightKey: 0xfff8ef,
      lightRim: 0xb9d4f5,
      darkKey: 0xf4f7fb,
      darkRim: 0x7cb0eb,
      moteLight: 0x64748b,
      moteDark: 0x94a3b8,
    },
    palette: {
      lightBg: 0xd6dee7,
      darkBg: 0x16191f,
      plinth: 0x323943,
      floorA: '#eef2f6',
      floorB: '#e1e7ee',
      darkFloorA: '#2c323b',
      darkFloorB: '#242931',
      wallSide: '#55606e',
      wallCap: '#cfd7e0',
      darkWallSide: '#424a56',
      darkWallCap: '#6e7886',
      goalRing: 0x1f7a4c,
      dropzoneBase: 0xdbe6f3,
      dropzoneRing: 0x1e5aa8,
      chargerPad: 0xd7ebdf,
      chargerRing: 0x1f7a4c,
      conduit: 0xd64515,
      trail: 0xd64515,
      fogCube: 0xc5ced8,
      darkFogCube: 0x2b313a,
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
      chassis: 0x383b40,
      canopy: 0xebb924,
      frontRing: 0xd97706,
      rearRing: 0x3a3f46,
      trim: 0xf59e0b,
      optic: 0x0284c7,
      strobe: false,
    },
    lighting: {
      lightKey: 0xfff3de,
      lightRim: 0xc8d8e8,
      darkKey: 0xffedd5,
      darkRim: 0x94b5d6,
      moteLight: 0x92714a,
      moteDark: 0xd9a05b,
    },
    palette: {
      lightBg: 0xd9d5cc,
      darkBg: 0x1b1916,
      plinth: 0x36322d,
      floorA: '#e5e1d8',
      floorB: '#d8d3c8',
      darkFloorA: '#312e29',
      darkFloorB: '#282521',
      wallSide: '#505660',
      wallCap: '#c9a43d',
      darkWallSide: '#444850',
      darkWallCap: '#a5842e',
      goalRing: 0xca8a04,
      dropzoneBase: 0xf3ead0,
      dropzoneRing: 0xb45309,
      chargerPad: 0xdcebd8,
      chargerRing: 0x1f7a4c,
      conduit: 0xd97706,
      trail: 0xd97706,
      fogCube: 0xcbc6bc,
      darkFogCube: 0x302d28,
      cargoPrimary: 0xc99658,
      cargoSecondary: 0x966e42,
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
      chassis: 0x353a42,
      canopy: 0xf4f6f8,
      frontRing: 0xc42828,
      rearRing: 0xdbe0e6,
      trim: 0xc42828,
      optic: 0x2563eb,
      strobe: true,
    },
    lighting: {
      lightKey: 0xf5f8fc,
      lightRim: 0xa6c4e2,
      darkKey: 0xe2ecf7,
      darkRim: 0xe07070,
      moteLight: 0xdce4ee,
      moteDark: 0xcbd5e1,
    },
    palette: {
      lightBg: 0xcdd6df,
      darkBg: 0x15181e,
      plinth: 0x2b313a,
      floorA: '#cfd6de',
      floorB: '#c2cbd4',
      darkFloorA: '#2c3138',
      darkFloorB: '#23282e',
      wallSide: '#5b636e',
      wallCap: '#dfe4ea',
      darkWallSide: '#464d56',
      darkWallCap: '#828b96',
      goalRing: 0xc42828,
      dropzoneBase: 0xf5e2e2,
      dropzoneRing: 0xc42828,
      chargerPad: 0xd9ece2,
      chargerRing: 0x1f7a4c,
      conduit: 0xc42828,
      trail: 0xc42828,
      fogCube: 0xbbc4ce,
      darkFogCube: 0x2a2f37,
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
      chassis: 0x3a4635,
      canopy: 0x5c8f18,
      frontRing: 0xca8a04,
      rearRing: 0x415f1c,
      trim: 0x84cc16,
      optic: 0x0284c7,
      strobe: false,
    },
    lighting: {
      lightKey: 0xfff8e6,
      lightRim: 0xaed9b6,
      darkKey: 0xeef5e6,
      darkRim: 0x6ea87a,
      moteLight: 0xb7c979,
      moteDark: 0xa3d46a,
    },
    palette: {
      lightBg: 0xcad8c8,
      darkBg: 0x141b15,
      plinth: 0x2d372b,
      floorA: '#dce6d8',
      floorB: '#cddac8',
      darkFloorA: '#283329',
      darkFloorB: '#202a21',
      wallSide: '#786248',
      wallCap: '#8a9b72',
      darkWallSide: '#5b4b38',
      darkWallCap: '#647652',
      goalRing: 0x1f7a4c,
      dropzoneBase: 0xd9eef5,
      dropzoneRing: 0x0369a1,
      chargerPad: 0xdbe6f0,
      chargerRing: 0x1d5fa7,
      conduit: 0xca8a04,
      trail: 0x1f7a4c,
      fogCube: 0xbdccb9,
      darkFogCube: 0x242e25,
      cargoPrimary: 0x0284c7,
      cargoSecondary: 0x1f7a4c,
      cargoStyle: 'canister',
    },
  },
];

export function getWorldTheme(id: WorldThemeId): WorldThemeMeta {
  return WORLD_THEMES.find((t) => t.id === id) ?? WORLD_THEMES[0];
}
