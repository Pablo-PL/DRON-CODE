import { ExecutionOptions, HardcoreVariantSummary, LanguageId, LevelDef, RunResult } from '../types';
import { ParseError, ProgramAST } from './ast';
import { parsePython } from './pythonParser';
import { parseCFamily } from './cFamilyParser';
import { countBlockNodes, deserializeBlocks, parseBlocksProgram } from './blocks';
import { buildLevelVariant, DroneSimulator } from '../engine/simulator';
import { DroneVM, VMRuntimeError } from './vm';

export interface LanguageMeta {
  id: LanguageId;
  label: string;
  shortLabel: string;
  fileExt: string;
  commentPrefix: string;
}

export const LANGUAGES: LanguageMeta[] = [
  { id: 'python', label: 'Python', shortLabel: 'PY', fileExt: '.py', commentPrefix: '#' },
  { id: 'c', label: 'C', shortLabel: 'C', fileExt: '.c', commentPrefix: '//' },
  { id: 'java', label: 'Java', shortLabel: 'JAVA', fileExt: '.java', commentPrefix: '//' },
  { id: 'javascript', label: 'JavaScript', shortLabel: 'JS', fileExt: '.js', commentPrefix: '//' },
  { id: 'blocks', label: 'Bloczki', shortLabel: 'BLK', fileExt: '.blocks', commentPrefix: '' },
];

export interface ApiSnippet {
  category: 'Akcje' | 'Czujniki' | 'Składnia';
  code: string;
  desc: string;
  /** Clearly separates turn/energy-consuming actions from free sensor reads. */
  cost?: string;
}

export function getApiSnippets(lang: LanguageId): ApiSnippet[] {
  if (lang === 'blocks') {
    return [
      { category: 'Akcje', code: 'Leć / Obróć / Podnieś / Odłóż / Skanuj', desc: 'Każda akcja zużywa 1 turę (lot także baterię)', cost: '1 tura' },
      { category: 'Czujniki', code: 'Przód wolny / Laser / Strefa Z / Wiatr', desc: 'Odczyt czujnika w warunku jest darmowy (0 tur)', cost: '0 tur' },
      { category: 'Składnia', code: 'Powtórz N razy / Dopóki / Jeżeli', desc: 'Zaznacz środek bloku lub przeciągaj klocki do wnętrza' },
      { category: 'Składnia', code: 'Podgląd kodu i walidator pętli', desc: 'Przełącz podgląd kodu w edytorze bloczków, aby widzieć wygenerowany kod' },
    ];
  }
  if (lang === 'python') {
    return [
      { category: 'Akcje', code: 'drone.move()', desc: 'Lot o 1 pole (ciężka paczka/wiatr = 2x bateria)', cost: '1 tura / -1 bat.' },
      { category: 'Akcje', code: 'drone.turn_right()', desc: 'Obrót w prawo (90°)', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone.turn_left()', desc: 'Obrót w lewo (90°)', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone.pickup()', desc: 'Podnieś paczkę z aktualnego pola', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone.drop()', desc: 'Odłóż paczkę (na D = dostawa; poza D = ostrzeżenie/uszkodzenie delikatnej)', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone.activate()', desc: 'Aktywuj przełącznik S (otwiera bramę B, także czasową)', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone.charge()', desc: 'Naładuj baterię do 100% na stacji C', cost: '1 tura / +MAX' },
      { category: 'Akcje', code: 'drone.wait()', desc: 'Zawieś się na 1 turę (np. przed laserem)', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone.scan()', desc: 'Skanuj strefę Z lub nawodnij pole (alias: water())', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone.turbo_move()', desc: '[Umiejętność] Lot o 2 pola w 1 turze (tryb Farma)', cost: '1 tura / -1 bat.' },
      { category: 'Akcje', code: 'drone.pulse_scan()', desc: '[Umiejętność] Impuls skanu/nawadniania 3x3 (tryb Farma)', cost: '1 tura / -1 bat.' },
      { category: 'Akcje', code: 'drone.magnet_pull()', desc: '[Umiejętność] Magnes zbierający ładunek w zasięgu 1 pola', cost: '1 tura / -1 bat.' },
      { category: 'Akcje', code: 'drone.solar_charge()', desc: '[Umiejętność] Awaryjne doładowanie solarne +6 bat.', cost: '1 tura / +6 bat.' },
      { category: 'Czujniki', code: 'drone.front_clear()', desc: 'Czy pole z przodu jest wolne?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.right_clear()', desc: 'Czy pole po prawej jest wolne?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.left_clear()', desc: 'Czy pole po lewej jest wolne?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.laser_ahead()', desc: 'Czy laser z przodu jest aktywny w tej turze?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.at_goal()', desc: 'Czy dron stoi na lądowisku G?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.on_package()', desc: 'Czy stoisz na paczce / plonie?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.on_dropzone()', desc: 'Czy stoisz na strefie zrzutu D / silosie?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.on_charger()', desc: 'Czy stoisz na ładowarce C?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.on_switch()', desc: 'Czy stoisz na przełączniku S?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.on_scan_zone()', desc: 'Czy stoisz na niezeskanowanej strefie Z?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.in_wind()', desc: 'Czy dron znajduje się w prądzie powietrza?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.carrying()', desc: 'Czy dron niesie ładunek?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.cargo_count()', desc: 'Liczba aktualnie niesionych paczek / skrzyń', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.package_type()', desc: 'Typ paczki: "standard", "heavy", "fragile" lub "none"', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.battery()', desc: 'Aktualny poziom baterii', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.gate_timer()', desc: 'Pozostałe tury otwarcia bramy czasowej (0 = zamknięta)', cost: '0 tur' },
      { category: 'Składnia', code: 'for i in range(4):\n    drone.move()', desc: 'Pętla for N razy' },
      { category: 'Składnia', code: 'while not drone.at_goal():\n    drone.move()', desc: 'Pętla while do celu' },
      { category: 'Składnia', code: 'print("Bateria:", drone.battery())', desc: 'Log przypięty do osi czasu' },
    ];
  }

  if (lang === 'c') {
    return [
      { category: 'Akcje', code: 'drone_move();', desc: 'Lot o 1 pole (ciężka paczka/wiatr = 2x bateria)', cost: '1 tura / -1 bat.' },
      { category: 'Akcje', code: 'drone_turn_right();', desc: 'Obrót w prawo (90°)', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone_turn_left();', desc: 'Obrót w lewo (90°)', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone_pickup();', desc: 'Podnieś paczkę / plon z pola', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone_drop();', desc: 'Odłóż paczkę na strefie D / silosie', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone_activate();', desc: 'Aktywuj przełącznik bramy S', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone_charge();', desc: 'Naładuj baterię na stacji C', cost: '1 tura / +MAX' },
      { category: 'Akcje', code: 'drone_wait();', desc: 'Zawieś się na 1 turę', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone_scan();', desc: 'Skanuj strefę Z lub nawodnij pole', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone_turbo_move();', desc: '[Umiejętność] Lot o 2 pola w 1 turze (tryb Farma)', cost: '1 tura / -1 bat.' },
      { category: 'Akcje', code: 'drone_pulse_scan();', desc: '[Umiejętność] Impuls skanu/nawadniania 3x3', cost: '1 tura / -1 bat.' },
      { category: 'Akcje', code: 'drone_magnet_pull();', desc: '[Umiejętność] Magnes zbierający ładunek w promieniu 1', cost: '1 tura / -1 bat.' },
      { category: 'Akcje', code: 'drone_solar_charge();', desc: '[Umiejętność] Doładowanie solarne +6 bat.', cost: '1 tura / +6 bat.' },
      { category: 'Czujniki', code: 'front_clear()', desc: 'Czy pole z przodu wolne?', cost: '0 tur' },
      { category: 'Czujniki', code: 'right_clear()', desc: 'Czy pole po prawej wolne?', cost: '0 tur' },
      { category: 'Czujniki', code: 'left_clear()', desc: 'Czy pole po lewej wolne?', cost: '0 tur' },
      { category: 'Czujniki', code: 'laser_ahead()', desc: 'Czy laser z przodu aktywny?', cost: '0 tur' },
      { category: 'Czujniki', code: 'at_goal()', desc: 'Czy dron na lądowisku G?', cost: '0 tur' },
      { category: 'Czujniki', code: 'on_package()', desc: 'Czy stoisz na paczce?', cost: '0 tur' },
      { category: 'Czujniki', code: 'on_dropzone()', desc: 'Czy stoisz na strefie D?', cost: '0 tur' },
      { category: 'Czujniki', code: 'on_charger()', desc: 'Czy stoisz na ładowarce C?', cost: '0 tur' },
      { category: 'Czujniki', code: 'on_switch()', desc: 'Czy stoisz na przełączniku S?', cost: '0 tur' },
      { category: 'Czujniki', code: 'on_scan_zone()', desc: 'Czy stoisz na niezeskanowanej strefie Z?', cost: '0 tur' },
      { category: 'Czujniki', code: 'in_wind()', desc: 'Czy dron jest w prądzie powietrza?', cost: '0 tur' },
      { category: 'Czujniki', code: 'is_carrying()', desc: 'Czy dron niesie ładunek?', cost: '0 tur' },
      { category: 'Czujniki', code: 'cargo_count()', desc: 'Liczba aktualnie niesionych ładunków', cost: '0 tur' },
      { category: 'Czujniki', code: 'package_type()', desc: 'Typ paczki ("standard"/"heavy"/"fragile"/"none")', cost: '0 tur' },
      { category: 'Czujniki', code: 'get_battery()', desc: 'Aktualny poziom baterii', cost: '0 tur' },
      { category: 'Czujniki', code: 'gate_timer()', desc: 'Pozostałe tury otwarcia bramy czasowej', cost: '0 tur' },
      { category: 'Składnia', code: 'for (int i = 0; i < 4; i++) {\n    drone_move();\n}', desc: 'Pętla for w C' },
      { category: 'Składnia', code: 'while (!at_goal()) {\n    drone_move();\n}', desc: 'Pętla while w C' },
      { category: 'Składnia', code: 'printf("Bat: %d\\n", get_battery());', desc: 'Log przypięty do osi czasu' },
    ];
  }

  if (lang === 'java') {
    return [
      { category: 'Akcje', code: 'drone.move();', desc: 'Lot o 1 pole (ciężka paczka/wiatr = 2x bateria)', cost: '1 tura / -1 bat.' },
      { category: 'Akcje', code: 'drone.turnRight();', desc: 'Obrót w prawo (90°)', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone.turnLeft();', desc: 'Obrót w lewo (90°)', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone.pickup();', desc: 'Podnieś paczkę / plon z pola', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone.drop();', desc: 'Odłóż paczkę na strefie D', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone.activate();', desc: 'Aktywuj przełącznik bramy S', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone.charge();', desc: 'Naładuj baterię na stacji C', cost: '1 tura / +MAX' },
      { category: 'Akcje', code: 'drone.waitTurn();', desc: 'Zawieś się na 1 turę (alias: wait())', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone.scan();', desc: 'Skanuj strefę Z lub nawodnij pole', cost: '1 tura / 0 bat.' },
      { category: 'Akcje', code: 'drone.turboMove();', desc: '[Umiejętność] Lot o 2 pola w 1 turze (tryb Farma)', cost: '1 tura / -1 bat.' },
      { category: 'Akcje', code: 'drone.pulseScan();', desc: '[Umiejętność] Impuls skanu/nawadniania 3x3', cost: '1 tura / -1 bat.' },
      { category: 'Akcje', code: 'drone.magnetPull();', desc: '[Umiejętność] Magnes zbierający ładunek w promieniu 1', cost: '1 tura / -1 bat.' },
      { category: 'Akcje', code: 'drone.solarCharge();', desc: '[Umiejętność] Doładowanie solarne +6 bat.', cost: '1 tura / +6 bat.' },
      { category: 'Czujniki', code: 'drone.frontClear()', desc: 'Czy pole z przodu wolne?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.rightClear()', desc: 'Czy pole po prawej wolne?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.leftClear()', desc: 'Czy pole po lewej wolne?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.laserAhead()', desc: 'Czy laser z przodu aktywny?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.atGoal()', desc: 'Czy dron na lądowisku G?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.onPackage()', desc: 'Czy stoisz na paczce?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.onDropzone()', desc: 'Czy stoisz na strefie D?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.onCharger()', desc: 'Czy stoisz na ładowarce C?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.onSwitch()', desc: 'Czy stoisz na przełączniku S?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.onScanZone()', desc: 'Czy stoisz na strefie zwiadu Z?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.inWind()', desc: 'Czy dron jest w prądzie powietrza?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.isCarrying()', desc: 'Czy dron niesie ładunek?', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.cargoCount()', desc: 'Liczba aktualnie niesionych ładunków', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.packageType()', desc: 'Typ paczki ("standard"/"heavy"/"fragile"/"none")', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.getBattery()', desc: 'Aktualny poziom baterii (alias: battery())', cost: '0 tur' },
      { category: 'Czujniki', code: 'drone.gateTimer()', desc: 'Pozostałe tury otwarcia bramy czasowej', cost: '0 tur' },
      { category: 'Składnia', code: 'for (int i = 0; i < 4; i++) {\n    drone.move();\n}', desc: 'Pętla for w Javie' },
      { category: 'Składnia', code: 'while (!drone.atGoal()) {\n    drone.move();\n}', desc: 'Pętla while w Javie' },
      { category: 'Składnia', code: 'System.out.println(drone.getBattery());', desc: 'Log przypięty do osi czasu' },
    ];
  }

  // JavaScript
  return [
    { category: 'Akcje', code: 'drone.move();', desc: 'Lot o 1 pole (ciężka paczka/wiatr = 2x bateria)', cost: '1 tura / -1 bat.' },
    { category: 'Akcje', code: 'drone.turnRight();', desc: 'Obrót w prawo (90°)', cost: '1 tura / 0 bat.' },
    { category: 'Akcje', code: 'drone.turnLeft();', desc: 'Obrót w lewo (90°)', cost: '1 tura / 0 bat.' },
    { category: 'Akcje', code: 'drone.pickup();', desc: 'Podnieś paczkę / plon z pola', cost: '1 tura / 0 bat.' },
    { category: 'Akcje', code: 'drone.drop();', desc: 'Odłóż paczkę na strefie D', cost: '1 tura / 0 bat.' },
    { category: 'Akcje', code: 'drone.activate();', desc: 'Aktywuj przełącznik bramy S', cost: '1 tura / 0 bat.' },
    { category: 'Akcje', code: 'drone.charge();', desc: 'Naładuj baterię na stacji C', cost: '1 tura / +MAX' },
    { category: 'Akcje', code: 'drone.wait();', desc: 'Zawieś się na 1 turę', cost: '1 tura / 0 bat.' },
    { category: 'Akcje', code: 'drone.scan();', desc: 'Skanuj strefę Z lub nawodnij pole', cost: '1 tura / 0 bat.' },
    { category: 'Akcje', code: 'drone.turboMove();', desc: '[Umiejętność] Lot o 2 pola w 1 turze (tryb Farma)', cost: '1 tura / -1 bat.' },
    { category: 'Akcje', code: 'drone.pulseScan();', desc: '[Umiejętność] Impuls skanu/nawadniania 3x3', cost: '1 tura / -1 bat.' },
    { category: 'Akcje', code: 'drone.magnetPull();', desc: '[Umiejętność] Magnes zbierający ładunek w promieniu 1', cost: '1 tura / -1 bat.' },
    { category: 'Akcje', code: 'drone.solarCharge();', desc: '[Umiejętność] Doładowanie solarne +6 bat.', cost: '1 tura / +6 bat.' },
    { category: 'Czujniki', code: 'drone.frontClear()', desc: 'Czy pole z przodu wolne?', cost: '0 tur' },
    { category: 'Czujniki', code: 'drone.rightClear()', desc: 'Czy pole po prawej wolne?', cost: '0 tur' },
    { category: 'Czujniki', code: 'drone.leftClear()', desc: 'Czy pole po lewej wolne?', cost: '0 tur' },
    { category: 'Czujniki', code: 'drone.laserAhead()', desc: 'Czy laser z przodu aktywny?', cost: '0 tur' },
    { category: 'Czujniki', code: 'drone.atGoal()', desc: 'Czy dron na lądowisku G?', cost: '0 tur' },
    { category: 'Czujniki', code: 'drone.onPackage()', desc: 'Czy stoisz na paczce?', cost: '0 tur' },
    { category: 'Czujniki', code: 'drone.onDropzone()', desc: 'Czy stoisz na strefie D?', cost: '0 tur' },
    { category: 'Czujniki', code: 'drone.onCharger()', desc: 'Czy stoisz na ładowarce C?', cost: '0 tur' },
    { category: 'Czujniki', code: 'drone.onSwitch()', desc: 'Czy stoisz na przełączniku S?', cost: '0 tur' },
    { category: 'Czujniki', code: 'drone.onScanZone()', desc: 'Czy stoisz na strefie zwiadu Z?', cost: '0 tur' },
    { category: 'Czujniki', code: 'drone.inWind()', desc: 'Czy dron jest w prądzie powietrza?', cost: '0 tur' },
    { category: 'Czujniki', code: 'drone.isCarrying()', desc: 'Czy dron niesie ładunek?', cost: '0 tur' },
    { category: 'Czujniki', code: 'drone.cargoCount()', desc: 'Liczba aktualnie niesionych ładunków', cost: '0 tur' },
    { category: 'Czujniki', code: 'drone.packageType()', desc: 'Typ paczki ("standard"/"heavy"/"fragile"/"none")', cost: '0 tur' },
    { category: 'Czujniki', code: 'drone.battery()', desc: 'Aktualny poziom baterii', cost: '0 tur' },
    { category: 'Czujniki', code: 'drone.gateTimer()', desc: 'Pozostałe tury otwarcia bramy czasowej', cost: '0 tur' },
    { category: 'Składnia', code: 'for (let i = 0; i < 4; i++) {\n  drone.move();\n}', desc: 'Pętla for w JS' },
    { category: 'Składnia', code: 'while (!drone.atGoal()) {\n  drone.move();\n}', desc: 'Pętla while w JS' },
    { category: 'Składnia', code: 'console.log("Bateria:", drone.battery());', desc: 'Log przypięty do osi czasu' },
  ];
}

export function parseProgram(lang: LanguageId, code: string): ProgramAST {
  if (lang === 'blocks') {
    return parseBlocksProgram(code);
  }
  if (lang === 'python') {
    return parsePython(code);
  }
  return parseCFamily(code, lang);
}

/**
 * Counts effective non-empty, non-comment, non-boilerplate lines (or visual blocks) for fair 3-star scoring.
 */
export function countEffectiveLines(lang: LanguageId, code: string): number {
  if (lang === 'blocks') {
    try {
      return countBlockNodes(deserializeBlocks(code));
    } catch {
      return 1;
    }
  }
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  let count = 0;
  let inBlockComment = false;

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;

    if (lang === 'python') {
      if (trimmed.startsWith('#')) continue;
      count++;
      continue;
    }

    if (inBlockComment) {
      if (trimmed.includes('*/')) inBlockComment = false;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlockComment = true;
      continue;
    }
    if (trimmed.startsWith('//') || trimmed.startsWith('#include')) continue;
    // Don't penalize C/Java mandatory wrapper boilerplate (`public class`, `int main()`, lone braces `}`)
    if (trimmed === '{' || trimmed === '}') continue;
    if (/^(public\s+)?class\s+\w+\s*\{?$/.test(trimmed)) continue;
    if (/^(public\s+static\s+)?(void|int)\s+main\s*\([^)]*\)\s*\{?$/.test(trimmed)) continue;
    if (/^return\s+0\s*;?$/.test(trimmed)) continue;

    count++;
  }

  return Math.max(1, count);
}

export function executeProgram(
  lang: LanguageId,
  code: string,
  level: LevelDef,
  opts: ExecutionOptions = {}
): RunResult {
  const effectiveLevel = opts.variant ? buildLevelVariant(level, opts.variant) : level;
  const sim = new DroneSimulator(effectiveLevel, {
    maxActions: opts.maxActions ?? 400,
    faults: opts.faults,
    initialWorldPatch: opts.initialWorldPatch,
    actorId: opts.actorId ?? 'player',
    upgrades: opts.upgrades,
  });
  const codeLines = countEffectiveLines(lang, code);

  let ast: ProgramAST;
  try {
    ast = parseProgram(lang, code);
  } catch (err) {
    const line = err instanceof ParseError ? err.line : 1;
    const message = err instanceof Error ? err.message : 'Błąd składni.';
    return {
      success: false,
      events: [],
      finalSnapshot: sim.getSnapshot(),
      starsEarned: 0,
      stepsUsed: 0,
      codeLines,
      energyUsed: 0,
      ghostTrace: sim.getGhostTrace(),
      error: {
        line,
        message,
        hint: 'Sprawdź nawiasy, wcięcia lub średniki w zaznaczonej linii.',
        phase: 'syntax',
      },
      outcomeReason: message,
    };
  }

  const vm = new DroneVM(sim, {
    maxOps: opts.maxOps ?? 25000,
    maxCallDepth: opts.maxCallDepth ?? 64,
  });
  try {
    vm.run(ast);
  } catch (err) {
    const line = err instanceof VMRuntimeError ? err.line : 1;
    const message = err instanceof Error ? err.message : 'Błąd wykonania.';
    const hint = err instanceof VMRuntimeError ? err.hint : undefined;
    const limitExceeded = err instanceof VMRuntimeError ? !!err.limitExceeded : false;
    return {
      success: false,
      events: sim.getEvents(),
      finalSnapshot: sim.getSnapshot(),
      starsEarned: 0,
      stepsUsed: sim.stepsCount,
      codeLines,
      energyUsed: sim.totalEnergyUsed,
      limitExceeded,
      ghostTrace: sim.getGhostTrace(),
      faultStats: opts.faults?.length ? sim.getFaultStats() : undefined,
      error: { line, message, hint, phase: 'runtime' },
      outcomeReason: message,
    };
  }

  const success = sim.hasWon;
  let starsEarned: 0 | 1 | 2 | 3 = 0;
  if (success) {
    starsEarned = 1;
    if (sim.stepsCount <= level.stars.maxSteps) starsEarned = 2;
    if (sim.stepsCount <= level.stars.maxSteps && codeLines <= level.stars.maxLines) {
      starsEarned = 3;
    }
  }

  const faultStats = opts.faults?.length ? sim.getFaultStats() : undefined;

  return {
    success,
    events: sim.getEvents(),
    finalSnapshot: sim.getSnapshot(),
    starsEarned,
    stepsUsed: sim.stepsCount,
    codeLines,
    energyUsed: sim.totalEnergyUsed,
    limitExceeded: sim.didHitLimit || undefined,
    ghostTrace: sim.getGhostTrace(),
    faultStats,
    error:
      !success && sim.failMessage
        ? {
            line: sim.failLine,
            message: sim.failMessage,
            hint: sim.failHint,
            conditionContext: sim.failConditionContext,
            phase: 'simulation',
          }
        : undefined,
    outcomeReason: sim.failMessage ?? (success ? 'Misja ukończona!' : undefined),
  };
}

/**
 * Deterministic Hardcore Mode: executes the exact same user script against 3 deterministic
 * variants (variant 0, 1, 2 with shifted laser phases / tighter timed gates) so hardcoded timing fails
 * while sensor-driven algorithms pass all 3.
 */
export function executeHardcore(
  lang: LanguageId,
  code: string,
  level: LevelDef,
  opts: ExecutionOptions = {}
): RunResult {
  const variants = [0, 1, 2];
  const results = variants.map((v) => executeProgram(lang, code, level, { ...opts, variant: v }));
  const summary: HardcoreVariantSummary[] = results.map((r, idx) => ({
    variant: idx,
    success: r.success,
    stepsUsed: r.stepsUsed,
    energyUsed: r.energyUsed,
    reason: r.outcomeReason,
  }));

  const firstFail = results.find((r) => !r.success);
  if (firstFail) {
    const failedIdx = results.indexOf(firstFail);
    return {
      ...firstFail,
      success: false,
      starsEarned: 0,
      hardcoreSummary: summary,
      outcomeReason: `Hardcore: wariant #${failedIdx + 1}/3 nieudany — ${firstFail.outcomeReason ?? 'Błąd wykonania.'}`,
      error: firstFail.error
        ? {
            ...firstFail.error,
            hint:
              (firstFail.error.hint ? `${firstFail.error.hint} ` : '') +
              'W trybie Hardcore fazy laserów i bramy różnią się między wariantami — używaj czujników zamiast stałej liczby wait().',
          }
        : undefined,
    };
  }

  const base = results[0];
  return {
    ...base,
    success: true,
    hardcoreSummary: summary,
    outcomeReason: 'Hardcore zaliczony! Kod przeszedł wszystkie 3 warianty deterministyczne.',
  };
}

// --- Lightweight Multi-Language Syntax Highlighter ---

const KEYWORDS_BY_LANG: Record<LanguageId, Set<string>> = {
  python: new Set([
    'def', 'if', 'elif', 'else', 'for', 'in', 'while', 'return', 'break', 'continue',
    'pass', 'and', 'or', 'not', 'True', 'False', 'None',
  ]),
  c: new Set([
    'int', 'void', 'bool', 'float', 'double', 'char', 'if', 'else', 'for', 'while',
    'return', 'break', 'continue', 'true', 'false', 'include',
  ]),
  java: new Set([
    'public', 'private', 'static', 'class', 'void', 'int', 'boolean', 'double', 'String',
    'if', 'else', 'for', 'while', 'return', 'break', 'continue', 'true', 'false', 'null', 'var',
  ]),
  javascript: new Set([
    'function', 'let', 'const', 'var', 'if', 'else', 'for', 'while', 'return',
    'break', 'continue', 'true', 'false', 'null',
  ]),
  blocks: new Set(),
};

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function highlightLine(lang: LanguageId, line: string): string {
  const kw = KEYWORDS_BY_LANG[lang];
  let out = '';
  let i = 0;

  while (i < line.length) {
    const ch = line[i];

    // Comments
    if ((lang === 'python' && ch === '#') || (lang !== 'python' && ch === '/' && line[i + 1] === '/')) {
      out += `<span class="tok-comment">${escapeHtml(line.slice(i))}</span>`;
      break;
    }
    if (lang === 'c' && ch === '#') {
      out += `<span class="tok-meta">${escapeHtml(line.slice(i))}</span>`;
      break;
    }

    // Strings
    if (ch === '"' || ch === "'" || ch === '`') {
      const q = ch;
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === q) {
          j++;
          break;
        }
        j++;
      }
      out += `<span class="tok-string">${escapeHtml(line.slice(i, j))}</span>`;
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[0-9.]/.test(line[j])) j++;
      out += `<span class="tok-number">${escapeHtml(line.slice(i, j))}</span>`;
      i = j;
      continue;
    }

    // Identifiers / keywords / function calls
    if (/[a-zA-Z_$]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[a-zA-Z0-9_$]/.test(line[j])) j++;
      const word = line.slice(i, j);
      if (kw.has(word)) {
        out += `<span class="tok-keyword">${escapeHtml(word)}</span>`;
      } else if (word === 'drone' || word === 'System' || word === 'console') {
        out += `<span class="tok-builtin">${escapeHtml(word)}</span>`;
      } else if (line[j] === '(') {
        out += `<span class="tok-fn">${escapeHtml(word)}</span>`;
      } else {
        out += escapeHtml(word);
      }
      i = j;
      continue;
    }

    out += escapeHtml(ch);
    i++;
  }

  return out || ' ';
}
