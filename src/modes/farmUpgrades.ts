import {
  DroneSkillId,
  DroneUpgradeBonuses,
  DroneUpgradeId,
  FarmContractKind,
  FarmContractReward,
  FarmProfileState,
  LanguageId,
  LevelDef,
  PackageDef,
  SwitchGateLink,
  WindZoneDef,
} from '../types';

export interface UpgradeDef {
  id: DroneUpgradeId;
  name: string;
  shortDesc: string;
  maxLevel: number;
  costs: number[];
  effectLabel: (level: number) => string;
}

export interface SkillDef {
  id: DroneSkillId;
  name: string;
  commandPy: string;
  commandJs: string;
  cost: number;
  shortDesc: string;
}

export const DRONE_UPGRADES: UpgradeDef[] = [
  {
    id: 'battery_pack',
    name: 'Ogniwo Li-Ion',
    shortDesc: 'Zwiększa pojemność baterii o +4 na każdy poziom.',
    maxLevel: 5,
    costs: [60, 110, 180, 280, 420],
    effectLabel: (lvl) => (lvl === 0 ? '+0 bat.' : `+${lvl * 4} bat.`),
  },
  {
    id: 'eco_motors',
    name: 'Silniki Eco-Brushless',
    shortDesc: 'Oszczędza energię co kilka kroków i zmniejsza narzut ciężkich paczek.',
    maxLevel: 3,
    costs: [90, 180, 320],
    effectLabel: (lvl) => (lvl === 0 ? 'Standard' : `Oszcz. poz. ${lvl}`),
  },
  {
    id: 'cargo_bay',
    name: 'Pojemna Ładownia',
    shortDesc: 'Pozwala przenosić wiele plonów/paczek jednocześnie bez ciągłych powrotów na D.',
    maxLevel: 3,
    costs: [120, 240, 400],
    effectLabel: (lvl) => `Udźwig: ${1 + lvl} szt.`,
  },
  {
    id: 'yield_boost',
    name: 'Premia Kontraktowa',
    shortDesc: 'Zwiększa wypłatę punktów za każde ukończone zlecenie o +25% na poziom.',
    maxLevel: 4,
    costs: [80, 150, 250, 380],
    effectLabel: (lvl) => `x${(1 + lvl * 0.25).toFixed(2)} pkt`,
  },
];

export const DRONE_SKILLS: SkillDef[] = [
  {
    id: 'skill_turbo',
    name: 'Turbo-Przelot (2 pola)',
    commandPy: 'drone.turbo_move()',
    commandJs: 'drone.turboMove()',
    cost: 100,
    shortDesc: 'Przelatuje 2 pola naprzód w 1 turze (zużywa tylko 1 baterii, wymaga wolnych obu pól).',
  },
  {
    id: 'skill_pulse',
    name: 'Skan / Nawadnianie 360°',
    commandPy: 'drone.pulse_scan()',
    commandJs: 'drone.pulseScan()',
    cost: 130,
    shortDesc: 'Skanuje lub nawadnia bieżące pole oraz 4 pola sąsiednie (N/E/S/W) w 1 turze.',
  },
  {
    id: 'skill_magnet',
    name: 'Chwytak Magnetyczny',
    commandPy: 'drone.magnet_pull()',
    commandJs: 'drone.magnetPull()',
    cost: 160,
    shortDesc: 'Przyciąga plon lub paczkę z pola przed dronem prosto do ładowni.',
  },
  {
    id: 'skill_solar',
    name: 'Doładowanie Solarne',
    commandPy: 'drone.solar_charge()',
    commandJs: 'drone.solarCharge()',
    cost: 200,
    shortDesc: 'Regeneruje +6 baterii w dowolnym miejscu na planszy (odnowienie: 6 tur).',
  },
];

export function createDefaultFarmState(): FarmProfileState {
  return {
    credits: 0,
    totalEarned: 0,
    contractsCompleted: 0,
    harvestTier: 1,
    courierTier: 1,
    upgrades: {
      battery_pack: 0,
      eco_motors: 0,
      cargo_bay: 0,
      yield_boost: 0,
    },
    skills: [],
  };
}

export function sanitizeFarmState(raw?: Partial<FarmProfileState> | null): FarmProfileState {
  const base = createDefaultFarmState();
  if (!raw || typeof raw !== 'object') return base;
  const upgrades: Record<DroneUpgradeId, number> = { ...base.upgrades };
  if (raw.upgrades && typeof raw.upgrades === 'object') {
    for (const def of DRONE_UPGRADES) {
      const val = Number(raw.upgrades[def.id] ?? 0);
      upgrades[def.id] = Number.isFinite(val) ? Math.max(0, Math.min(def.maxLevel, Math.floor(val))) : 0;
    }
  }
  const validSkillIds = new Set<DroneSkillId>(DRONE_SKILLS.map((s) => s.id));
  const skills = Array.isArray(raw.skills)
    ? Array.from(new Set(raw.skills.filter((s): s is DroneSkillId => validSkillIds.has(s as DroneSkillId))))
    : [];
  return {
    credits: Math.max(0, Math.floor(Number(raw.credits ?? 0) || 0)),
    totalEarned: Math.max(0, Math.floor(Number(raw.totalEarned ?? 0) || 0)),
    contractsCompleted: Math.max(0, Math.floor(Number(raw.contractsCompleted ?? 0) || 0)),
    harvestTier: Math.max(1, Math.floor(Number(raw.harvestTier ?? 1) || 1)),
    courierTier: Math.max(1, Math.floor(Number(raw.courierTier ?? 1) || 1)),
    upgrades,
    skills,
  };
}

export function computeUpgradeBonuses(state: FarmProfileState): DroneUpgradeBonuses {
  const s = sanitizeFarmState(state);
  return {
    batteryBonus: s.upgrades.battery_pack * 4,
    ecoLevel: s.upgrades.eco_motors,
    cargoCapacity: 1 + s.upgrades.cargo_bay,
    yieldMultiplier: 1 + s.upgrades.yield_boost * 0.25,
    unlockedSkills: [...s.skills],
  };
}

export function getUpgradeNextCost(id: DroneUpgradeId, currentLevel: number): number | null {
  const def = DRONE_UPGRADES.find((u) => u.id === id);
  if (!def || currentLevel >= def.maxLevel) return null;
  return def.costs[currentLevel] ?? null;
}

export function purchaseUpgrade(
  state: FarmProfileState,
  id: DroneUpgradeId
): { ok: boolean; state: FarmProfileState; message: string } {
  const cur = sanitizeFarmState(state);
  const def = DRONE_UPGRADES.find((u) => u.id === id);
  if (!def) return { ok: false, state: cur, message: 'Nieznane ulepszenie.' };
  const lvl = cur.upgrades[id];
  const cost = getUpgradeNextCost(id, lvl);
  if (cost === null) {
    return { ok: false, state: cur, message: `${def.name} ma już maksymalny poziom.` };
  }
  if (cur.credits < cost) {
    return {
      ok: false,
      state: cur,
      message: `Brakuje ${cost - cur.credits} pkt (potrzeba ${cost} pkt).`,
    };
  }
  const next: FarmProfileState = {
    ...cur,
    credits: cur.credits - cost,
    upgrades: {
      ...cur.upgrades,
      [id]: lvl + 1,
    },
  };
  return {
    ok: true,
    state: next,
    message: `Ulepszono ${def.name} do poziomu ${lvl + 1}/${def.maxLevel}!`,
  };
}

export function purchaseSkill(
  state: FarmProfileState,
  id: DroneSkillId
): { ok: boolean; state: FarmProfileState; message: string } {
  const cur = sanitizeFarmState(state);
  const def = DRONE_SKILLS.find((s) => s.id === id);
  if (!def) return { ok: false, state: cur, message: 'Nieznana umiejętność.' };
  if (cur.skills.includes(id)) {
    return { ok: false, state: cur, message: `Umiejętność ${def.name} jest już odblokowana.` };
  }
  if (cur.credits < def.cost) {
    return {
      ok: false,
      state: cur,
      message: `Brakuje ${def.cost - cur.credits} pkt (potrzeba ${def.cost} pkt).`,
    };
  }
  const next: FarmProfileState = {
    ...cur,
    credits: cur.credits - def.cost,
    skills: [...cur.skills, id],
  };
  return {
    ok: true,
    state: next,
    message: `Odblokowano umiejętność: ${def.name} (${def.commandPy})!`,
  };
}

export function computeFarmReward(
  kind: FarmContractKind,
  tier: number,
  deliveredCount: number,
  scannedCount: number,
  stepsUsed: number,
  targetSteps: number,
  state: FarmProfileState
): FarmContractReward {
  const bonuses = computeUpgradeBonuses(state);
  const baseCredits = 55 + tier * 20;
  const cargoBonus = deliveredCount * 18;
  const scanBonus = scannedCount * 14;
  const efficiencyBonus =
    stepsUsed <= targetSteps ? 35 : stepsUsed <= Math.round(targetSteps * 1.25) ? 15 : 0;
  const raw = baseCredits + cargoBonus + scanBonus + efficiencyBonus;
  const totalCredits = Math.round(raw * bonuses.yieldMultiplier);
  return {
    contractKind: kind,
    tier,
    baseCredits,
    cargoBonus,
    scanBonus,
    efficiencyBonus,
    multiplier: bonuses.yieldMultiplier,
    totalCredits,
    newBalance: state.credits + totalCredits,
  };
}

// ============================================================================
// PROCEDURAL FARM & COURIER CONTRACT LEVEL GENERATOR (DETERMINISTIC PER TIER)
// ============================================================================

function makeStarterPair(
  pyBody: string,
  jsBody: string
): Record<Exclude<LanguageId, 'blocks'>, string> {
  return {
    python: pyBody,
    javascript: jsBody,
    c: `void main() {\n${jsBody
      .split('\n')
      .map((l) => `  ${l.replace(/drone\./g, 'drone_').replace(/turboMove/g, 'turbo_move').replace(/pulseScan/g, 'pulse_scan').replace(/magnetPull/g, 'magnet_pull').replace(/solarCharge/g, 'solar_charge')}`)
      .join('\n')}\n}`,
    java: `public class Mission {\n  public static void run(Drone drone) {\n${jsBody
      .split('\n')
      .map((l) => `    ${l}`)
      .join('\n')}\n  }\n}`,
  };
}

/**
 * Generates a guaranteed-solvable procedural Agro-Farm (harvest & water) or Courier Express contract
 * that escalates smoothly with tier and rewards upgrades (cargo_bay, battery_pack, skills).
 */
export function generateFarmContract(kind: FarmContractKind, tierRaw: number): LevelDef {
  const tier = Math.max(1, Math.min(20, Math.floor(tierRaw)));

  if (kind === 'harvest') {
    // Open agricultural drone plot with crop rows (P), irrigation/scan tiles (Z), Silo drop (D), Charger (C), Pad (G)
    const width = tier >= 3 ? 9 : 8;
    const height = tier >= 4 ? 7 : 6;
    const grid: string[][] = Array.from({ length: height }, (_, y) =>
      Array.from({ length: width }, (__, x) =>
        x === 0 || y === 0 || x === width - 1 || y === height - 1 ? '#' : '.'
      )
    );

    // Silo Dropzone (D) on west-south edge, Charger (C) near center-west, Goal Pad (G) at SE corner
    grid[height - 2][1] = 'D';
    grid[2][1] = 'C';
    grid[height - 2][width - 2] = 'G';

    // Cultivated field rows: alternate irrigation scan tiles (Z) and harvest crop crates (P)
    const packages: PackageDef[] = [];
    const winds: WindZoneDef[] = [];
    const cropCount = Math.min(4, 2 + Math.floor((tier - 1) / 2));
    const plotSlots: [number, number][] = [
      [3, 1],
      [5, 1],
      [3, 3],
      [5, 3],
      [6, 2],
      [4, 2],
    ];
    for (let i = 0; i < cropCount; i++) {
      const [px, py] = plotSlots[i % plotSlots.length];
      if (px < width - 1 && py < height - 1 && grid[py][px] === '.') {
        packages.push({
          id: `crop_${i + 1}`,
          x: px,
          y: py,
          color: i % 2 === 0 ? 'amber' : 'cyan',
          weight: tier >= 4 && i === cropCount - 1 ? 'heavy' : 'standard',
        });
      }
    }

    // Irrigation / Soil Scan sectors (Z) — rewarded hugely by pulse_scan()!
    const scanSlots: [number, number][] = [
      [2, 1],
      [4, 1],
      [4, 3],
      [6, 1],
      [2, 3],
    ];
    const scanCount = Math.min(scanSlots.length, 2 + Math.floor(tier / 2));
    for (let i = 0; i < scanCount; i++) {
      const [sx, sy] = scanSlots[i];
      if (sx < width - 1 && sy < height - 1 && grid[sy][sx] === '.') {
        grid[sy][sx] = 'Z';
      }
    }

    // Helpful tailwind row on tier >= 3
    if (tier >= 3 && width >= 9) {
      winds.push({ x: 3, y: height - 2, dir: 1, mode: 'push' });
      winds.push({ x: 5, y: height - 2, dir: 1, mode: 'push' });
    }

    const maxBattery = Math.max(18, 28 - Math.min(8, tier));
    const maxSteps = 34 + cropCount * 9 + scanCount * 3;
    const starter = makeStarterPair(
      `# Kontrakt Agro-Farma (Poziom ${tier})\n# Zbierz plony: drone.harvest() (lub pickup()), nawodnij pola Z: drone.water() (lub scan()),\n# odstaw plony na silos D: drone.drop(), a na końcu wyląduj na G!\n# Wskazówka: z ulepszeniem Ładowni możesz zebrać kilka plonów naraz.\n\nfor i in range(4):\n    drone.move()\n    if drone.on_scan_zone():\n        drone.water()\n    if drone.on_package():\n        drone.harvest()\n`,
      `// Kontrakt Agro-Farma (Poziom ${tier})\nfor (let i = 0; i < 4; i++) {\n  drone.move();\n  if (drone.onScanZone()) drone.water();\n  if (drone.onPackage()) drone.harvest();\n}`
    );

    return {
      id: `farm-harvest-${tier}`,
      chapter: 7,
      chapterTitle: 'Farma & Kontrakty',
      number: `F.${tier}`,
      title: `Agro-Farma (Sektor ${tier})`,
      subtitle: `${cropCount} plony i ${scanCount} poletka nawadniania`,
      briefing: `Zautomatyzuj zbiór na polu! Nawodnij/zeskanuj wszystkie ${scanCount} poletka Z (water()/scan() lub pulse_scan()), zbierz ${cropCount} plony (harvest()/pickup() lub magnet_pull()), zrzuć je do silosu D i wyląduj na G. Za ukończenie zdobywasz punkty do wydania w sklepie ulepszeń!`,
      hint: 'Użyj funkcji pomocniczej do nawigacji albo kup Pojemną Ładownię i Skan 360°, żeby wykonać zbiór w jednym przelocie!',
      width,
      height,
      start: { x: 1, y: 1, dir: 1 },
      grid: grid.map((r) => r.join('')),
      packages,
      winds: winds.length > 0 ? winds : undefined,
      maxBattery,
      requireAllPackages: true,
      isCustom: true,
      stars: { maxSteps, maxLines: 28 },
      starterCode: starter,
    };
  }

  // Courier Express contract: warehouse depot corridors, multi-parcel delivery, switch/gate on tier >= 2
  const width = tier >= 3 ? 10 : 8;
  const height = 6;
  const grid: string[][] = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (__, x) =>
      x === 0 || y === 0 || x === width - 1 || y === height - 1 ? '#' : '.'
    )
  );

  // Clean warehouse shelving wall divider with clear open aisle at y=1 and y=4
  grid[2][3] = '#';
  grid[3][3] = '#';
  if (width >= 10) {
    grid[2][6] = '#';
    grid[3][6] = '#';
  }

  // Charger C near start, Dropzone D on east/south-west, Goal Pad G at SE corner
  grid[3][1] = 'C';
  grid[4][2] = 'D';
  grid[4][width - 2] = 'G';

  const packages: PackageDef[] = [
    {
      id: 'parcel_1',
      x: 4,
      y: 1,
      color: 'amber',
      weight: 'standard',
    },
    {
      id: 'parcel_2',
      x: width - 2,
      y: 1,
      color: 'cyan',
      weight: tier >= 2 ? 'heavy' : 'standard',
    },
  ];
  if (tier >= 3) {
    packages.push({
      id: 'parcel_3',
      x: 5,
      y: 3,
      color: 'amber',
      weight: tier >= 4 ? 'fragile' : 'standard',
    });
  }

  const links: SwitchGateLink[] = [];
  if (tier >= 2) {
    // Optional security bay protecting Goal G with nearby switch S
    grid[1][2] = 'S';
    grid[4][width - 3] = 'B';
    links.push({
      switchPos: { x: 2, y: 1 },
      gatePos: { x: width - 3, y: 4 },
    });
  }

  const winds: WindZoneDef[] = [];
  if (tier >= 3) {
    winds.push({ x: 4, y: 4, dir: 1, mode: 'push' });
  }

  const maxBattery = Math.max(20, 32 - Math.min(8, tier));
  const maxSteps = 38 + packages.length * 10;
  const starter = makeStarterPair(
    `# Kontrakt Kurier Express (Poziom ${tier})\n# Zbierz paczki (pickup()/magnet_pull()), odstaw je na strefę D (drop()),\n# pamiętaj o stacji C (charge()) lub solar_charge(), a potem wyląduj na G!\n\nfor i in range(3):\n    drone.move()\n    if drone.on_switch():\n        drone.activate()\n    if drone.on_package():\n        drone.pickup()\n`,
    `// Kontrakt Kurier Express (Poziom ${tier})\nfor (let i = 0; i < 3; i++) {\n  drone.move();\n  if (drone.onSwitch()) drone.activate();\n  if (drone.onPackage()) drone.pickup();\n}`
  );

  return {
    id: `farm-courier-${tier}`,
    chapter: 7,
    chapterTitle: 'Farma & Kontrakty',
    number: `K.${tier}`,
    title: `Kurier Express (Zlecenie ${tier})`,
    subtitle: `${packages.length} paczki${tier >= 2 ? ' + brama S/B' : ''}`,
    briefing: `Dostarcz wszystkie ${packages.length} przesyłki do strefy zrzutu D${
      tier >= 2 ? ', otwórz bramę przełącznikiem S' : ''
    } i wyląduj na lądowisku G. Zdobądź kredyty i zainwestuj w Ogniwo Li-Ion, Pojemną Ładownię albo Turbo-Przelot!`,
    hint: 'Rozbudowa Pojemnej Ładowni pozwala zebrać obie paczki z górnego korytarza za jednym podejściem!',
    width,
    height,
    start: { x: 1, y: 1, dir: 1 },
    grid: grid.map((r) => r.join('')),
    packages,
    links: links.length > 0 ? links : undefined,
    winds: winds.length > 0 ? winds : undefined,
    maxBattery,
    requireAllPackages: true,
    isCustom: true,
    stars: { maxSteps, maxLines: 30 },
    starterCode: starter,
  };
}
