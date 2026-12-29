import { LevelDef, SensorFaultRule } from '../types';

export type FaultPresetId = 'auto' | 'front_glitch' | 'laser_glitch' | 'scan_delay' | 'quarantine_mix';

export interface FaultPresetMeta {
  id: FaultPresetId;
  label: string;
  description: string;
}

export const FAULT_PRESETS: FaultPresetMeta[] = [
  {
    id: 'auto',
    label: 'Dopasowany do misji',
    description: 'Automatycznie wybiera awarię pasującą do czujników używanych w aktualnej misji.',
  },
  {
    id: 'front_glitch',
    label: 'Fałszywy front_clear()',
    description: 'Co 3 tury pierwszy odczyt front_clear() zwraca false. Powtórz odczyt w tej samej turze.',
  },
  {
    id: 'laser_glitch',
    label: 'Zakłócenia laser_ahead()',
    description: 'Co 2 tury pierwszy odczyt laser_ahead() jest przekłamany. Zweryfikuj go podwójnym odczytem.',
  },
  {
    id: 'scan_delay',
    label: 'Szum skanera (scan)',
    description: 'Pierwsze skanowanie na polu zwraca "noise" zamiast wyniku. Powtórz drone.scan().',
  },
  {
    id: 'quarantine_mix',
    label: 'Kwarantanna (złożony)',
    description: 'Równoczesne zakłócenia front_clear(), laser_ahead() oraz opóźnienie skanera scan().',
  },
];

export function getFaultRulesForLevel(level: LevelDef, preset: FaultPresetId = 'auto'): SensorFaultRule[] {
  if (preset === 'auto' && level.modeRules?.faults && level.modeRules.faults.length > 0) {
    return level.modeRules.faults;
  }

  if (preset === 'front_glitch') {
    return [
      {
        id: 'flt-front-false',
        sensor: 'front_clear',
        kind: 'transient_false',
        startTurn: 1,
        everyNTurns: 3,
        clearsOnRecheck: true,
        description: 'Co 3 tury pierwszy odczyt front_clear() zwraca false (wymaga ponownego sprawdzenia).',
      },
    ];
  }

  if (preset === 'laser_glitch') {
    return [
      {
        id: 'flt-laser-inv',
        sensor: 'laser_ahead',
        kind: 'inverted_glitch',
        startTurn: 1,
        everyNTurns: 2,
        clearsOnRecheck: true,
        description: 'Co 2 tury pierwszy odczyt laser_ahead() jest odwrócony (zweryfikuj podwójnym odczytem).',
      },
    ];
  }

  if (preset === 'scan_delay') {
    return [
      {
        id: 'flt-scan-delay',
        sensor: 'scan',
        kind: 'scan_delay',
        startTurn: 0,
        everyNTurns: 1,
        clearsOnRecheck: true,
        description: 'Pierwszy odczyt scan() zwraca szum "noise" i wymaga powtórzenia skanowania.',
      },
    ];
  }

  if (preset === 'quarantine_mix') {
    return [
      {
        id: 'flt-mix-front',
        sensor: 'front_clear',
        kind: 'transient_false',
        startTurn: 1,
        everyNTurns: 3,
        clearsOnRecheck: true,
        description: 'Co 3 tury pierwszy odczyt front_clear() zwraca false.',
      },
      {
        id: 'flt-mix-laser',
        sensor: 'laser_ahead',
        kind: 'inverted_glitch',
        startTurn: 2,
        everyNTurns: 3,
        clearsOnRecheck: true,
        description: 'Co 3 tury pierwszy odczyt laser_ahead() bywa odwrócony.',
      },
      {
        id: 'flt-mix-scan',
        sensor: 'scan',
        kind: 'scan_delay',
        startTurn: 0,
        everyNTurns: 2,
        clearsOnRecheck: true,
        description: 'Co 2 tury scan() zwraca opóźniony szum "noise".',
      },
    ];
  }

  // Smart 'auto' selection based on mission mechanics
  const hasScanZones = level.grid.some((row) => row.includes('Z'));
  const hasLasers = (level.lasers?.length ?? 0) > 0;
  const rules: SensorFaultRule[] = [];

  if (hasLasers) {
    rules.push({
      id: 'auto-laser',
      sensor: 'laser_ahead',
      kind: 'inverted_glitch',
      startTurn: 1,
      everyNTurns: 3,
      clearsOnRecheck: true,
      description: 'Co 3 tury pierwszy odczyt laser_ahead() jest przekłamany — użyj podwójnej weryfikacji.',
    });
  }

  if (hasScanZones) {
    rules.push({
      id: 'auto-scan',
      sensor: 'scan',
      kind: 'scan_delay',
      startTurn: 0,
      everyNTurns: 1,
      clearsOnRecheck: true,
      description: 'Pierwszy odczyt drone.scan() na strefie Z daje szum "noise" — powtórz skanowanie.',
    });
  }

  if (rules.length === 0 || level.fogOfWar || level.id === 'ch3-1') {
    rules.push({
      id: 'auto-front',
      sensor: 'front_clear',
      kind: 'transient_false',
      startTurn: 1,
      everyNTurns: 3,
      clearsOnRecheck: true,
      description: 'Co 3 tury pierwszy odczyt front_clear() daje fałszywy alarm ściany — sprawdź ponownie.',
    });
  }

  return rules;
}

export function getDefensiveCodingHint(rules: SensorFaultRule[]): string {
  const hasScan = rules.some((r) => r.sensor === 'scan');
  const hasLaser = rules.some((r) => r.sensor === 'laser_ahead');
  if (hasScan) {
    return 'Wskazówka defensywna: użyj pętli `while drone.on_scan_zone(): drone.scan()` albo sprawdź `if drone.scan() == "noise": drone.scan()`.';
  }
  if (hasLaser) {
    return 'Wskazówka defensywna: zamiast pojedynczego `laser_ahead()` użyj funkcji głosowania (2 z 3 odczytów) lub dwukrotnego sprawdzenia w tej samej turze.';
  }
  return 'Wskazówka defensywna: przy fałszywych alarmach `front_clear()` odczytaj czujnik ponownie w tej samej turze (np. `drone.front_clear() or drone.front_clear()`).';
}
