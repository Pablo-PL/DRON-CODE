import { LanguageId, LevelDef, RunResult } from '../types';
import { ParseError, ProgramAST } from './ast';
import { parsePython } from './pythonParser';
import { parseCFamily } from './cFamilyParser';
import { countBlockNodes, deserializeBlocks, parseBlocksProgram } from './blocks';
import { DroneSimulator } from '../engine/simulator';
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
}

export function getApiSnippets(lang: LanguageId): ApiSnippet[] {
  if (lang === 'blocks') {
    return [
      { category: 'Akcje', code: 'Leć naprzód / Obróć', desc: 'Kliknij klocek w palecie po lewej lub przeciągnij go na listę' },
      { category: 'Składnia', code: 'Powtórz N razy', desc: 'Zaznacz środek pętli i dodawaj klocki do wnętrza' },
      { category: 'Składnia', code: 'Dopóki / Jeżeli', desc: 'Wybierz czujnik z listy rozwijanej w nagłówku klocka' },
      { category: 'Czujniki', code: 'Strzałki ↑ ↓ / Przeciąganie', desc: 'Zmieniaj kolejność lub przenoś klocki między gałęziami' },
    ];
  }
  if (lang === 'python') {
    return [
      { category: 'Akcje', code: 'drone.move()', desc: 'Lot o 1 pole naprzód' },
      { category: 'Akcje', code: 'drone.turn_right()', desc: 'Obrót w prawo (90°)' },
      { category: 'Akcje', code: 'drone.turn_left()', desc: 'Obrót w lewo (90°)' },
      { category: 'Akcje', code: 'drone.pickup()', desc: 'Podnieś paczkę z pola' },
      { category: 'Akcje', code: 'drone.drop()', desc: 'Odłóż paczkę na strefie' },
      { category: 'Akcje', code: 'drone.activate()', desc: 'Aktywuj przełącznik bramy' },
      { category: 'Akcje', code: 'drone.charge()', desc: 'Naładuj baterię na stacji' },
      { category: 'Akcje', code: 'drone.wait()', desc: 'Zawieś się na 1 turę' },
      { category: 'Akcje', code: 'drone.scan()', desc: 'Skanuj teren przed dronem' },
      { category: 'Czujniki', code: 'drone.front_clear()', desc: 'Czy pole z przodu wolne?' },
      { category: 'Czujniki', code: 'drone.right_clear()', desc: 'Czy pole po prawej wolne?' },
      { category: 'Czujniki', code: 'drone.left_clear()', desc: 'Czy pole po lewej wolne?' },
      { category: 'Czujniki', code: 'drone.laser_ahead()', desc: 'Czy laser z przodu aktywny?' },
      { category: 'Czujniki', code: 'drone.at_goal()', desc: 'Czy dron na lądowisku?' },
      { category: 'Czujniki', code: 'drone.on_package()', desc: 'Czy stoisz na paczce?' },
      { category: 'Czujniki', code: 'drone.on_charger()', desc: 'Czy stoisz na ładowarce?' },
      { category: 'Czujniki', code: 'drone.battery()', desc: 'Aktualny poziom baterii' },
      { category: 'Składnia', code: 'for i in range(4):\n    drone.move()', desc: 'Pętla for N razy' },
      { category: 'Składnia', code: 'while not drone.at_goal():\n    drone.move()', desc: 'Pętla while do celu' },
    ];
  }

  if (lang === 'c') {
    return [
      { category: 'Akcje', code: 'drone_move();', desc: 'Lot o 1 pole naprzód' },
      { category: 'Akcje', code: 'drone_turn_right();', desc: 'Obrót w prawo (90°)' },
      { category: 'Akcje', code: 'drone_turn_left();', desc: 'Obrót w lewo (90°)' },
      { category: 'Akcje', code: 'drone_pickup();', desc: 'Podnieś paczkę z pola' },
      { category: 'Akcje', code: 'drone_drop();', desc: 'Odłóż paczkę na strefie' },
      { category: 'Akcje', code: 'drone_activate();', desc: 'Aktywuj przełącznik bramy' },
      { category: 'Akcje', code: 'drone_charge();', desc: 'Naładuj baterię na stacji' },
      { category: 'Akcje', code: 'drone_wait();', desc: 'Zawieś się na 1 turę' },
      { category: 'Akcje', code: 'drone_scan();', desc: 'Skanuj teren przed dronem' },
      { category: 'Czujniki', code: 'front_clear()', desc: 'Czy pole z przodu wolne?' },
      { category: 'Czujniki', code: 'right_clear()', desc: 'Czy pole po prawej wolne?' },
      { category: 'Czujniki', code: 'left_clear()', desc: 'Czy pole po lewej wolne?' },
      { category: 'Czujniki', code: 'laser_ahead()', desc: 'Czy laser z przodu aktywny?' },
      { category: 'Czujniki', code: 'at_goal()', desc: 'Czy dron na lądowisku?' },
      { category: 'Czujniki', code: 'on_package()', desc: 'Czy stoisz na paczce?' },
      { category: 'Czujniki', code: 'on_charger()', desc: 'Czy stoisz na ładowarce?' },
      { category: 'Czujniki', code: 'get_battery()', desc: 'Aktualny poziom baterii' },
      { category: 'Składnia', code: 'for (int i = 0; i < 4; i++) {\n    drone_move();\n}', desc: 'Pętla for w C' },
      { category: 'Składnia', code: 'while (!at_goal()) {\n    drone_move();\n}', desc: 'Pętla while w C' },
    ];
  }

  if (lang === 'java') {
    return [
      { category: 'Akcje', code: 'drone.move();', desc: 'Lot o 1 pole naprzód' },
      { category: 'Akcje', code: 'drone.turnRight();', desc: 'Obrót w prawo (90°)' },
      { category: 'Akcje', code: 'drone.turnLeft();', desc: 'Obrót w lewo (90°)' },
      { category: 'Akcje', code: 'drone.pickup();', desc: 'Podnieś paczkę z pola' },
      { category: 'Akcje', code: 'drone.drop();', desc: 'Odłóż paczkę na strefie' },
      { category: 'Akcje', code: 'drone.activate();', desc: 'Aktywuj przełącznik bramy' },
      { category: 'Akcje', code: 'drone.charge();', desc: 'Naładuj baterię na stacji' },
      { category: 'Akcje', code: 'drone.waitTurn();', desc: 'Zawieś się na 1 turę' },
      { category: 'Akcje', code: 'drone.scan();', desc: 'Skanuj teren przed dronem' },
      { category: 'Czujniki', code: 'drone.frontClear()', desc: 'Czy pole z przodu wolne?' },
      { category: 'Czujniki', code: 'drone.rightClear()', desc: 'Czy pole po prawej wolne?' },
      { category: 'Czujniki', code: 'drone.leftClear()', desc: 'Czy pole po lewej wolne?' },
      { category: 'Czujniki', code: 'drone.laserAhead()', desc: 'Czy laser z przodu aktywny?' },
      { category: 'Czujniki', code: 'drone.atGoal()', desc: 'Czy dron na lądowisku?' },
      { category: 'Czujniki', code: 'drone.onPackage()', desc: 'Czy stoisz na paczce?' },
      { category: 'Czujniki', code: 'drone.onCharger()', desc: 'Czy stoisz na ładowarce?' },
      { category: 'Czujniki', code: 'drone.getBattery()', desc: 'Aktualny poziom baterii' },
      { category: 'Składnia', code: 'for (int i = 0; i < 4; i++) {\n    drone.move();\n}', desc: 'Pętla for w Javie' },
      { category: 'Składnia', code: 'while (!drone.atGoal()) {\n    drone.move();\n}', desc: 'Pętla while w Javie' },
    ];
  }

  // JavaScript
  return [
    { category: 'Akcje', code: 'drone.move();', desc: 'Lot o 1 pole naprzód' },
    { category: 'Akcje', code: 'drone.turnRight();', desc: 'Obrót w prawo (90°)' },
    { category: 'Akcje', code: 'drone.turnLeft();', desc: 'Obrót w lewo (90°)' },
    { category: 'Akcje', code: 'drone.pickup();', desc: 'Podnieś paczkę z pola' },
    { category: 'Akcje', code: 'drone.drop();', desc: 'Odłóż paczkę na strefie' },
    { category: 'Akcje', code: 'drone.activate();', desc: 'Aktywuj przełącznik bramy' },
    { category: 'Akcje', code: 'drone.charge();', desc: 'Naładuj baterię na stacji' },
    { category: 'Akcje', code: 'drone.wait();', desc: 'Zawieś się na 1 turę' },
    { category: 'Akcje', code: 'drone.scan();', desc: 'Skanuj teren przed dronem' },
    { category: 'Czujniki', code: 'drone.frontClear()', desc: 'Czy pole z przodu wolne?' },
    { category: 'Czujniki', code: 'drone.rightClear()', desc: 'Czy pole po prawej wolne?' },
    { category: 'Czujniki', code: 'drone.leftClear()', desc: 'Czy pole po lewej wolne?' },
    { category: 'Czujniki', code: 'drone.laserAhead()', desc: 'Czy laser z przodu aktywny?' },
    { category: 'Czujniki', code: 'drone.atGoal()', desc: 'Czy dron na lądowisku?' },
    { category: 'Czujniki', code: 'drone.onPackage()', desc: 'Czy stoisz na paczce?' },
    { category: 'Czujniki', code: 'drone.onCharger()', desc: 'Czy stoisz na ładowarce?' },
    { category: 'Czujniki', code: 'drone.battery()', desc: 'Aktualny poziom baterii' },
    { category: 'Składnia', code: 'for (let i = 0; i < 4; i++) {\n  drone.move();\n}', desc: 'Pętla for w JS' },
    { category: 'Składnia', code: 'while (!drone.atGoal()) {\n  drone.move();\n}', desc: 'Pętla while w JS' },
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

export function executeProgram(lang: LanguageId, code: string, level: LevelDef): RunResult {
  const sim = new DroneSimulator(level);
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
      error: { line, message, phase: 'syntax' },
      outcomeReason: message,
    };
  }

  const vm = new DroneVM(sim);
  try {
    vm.run(ast);
  } catch (err) {
    const line = err instanceof VMRuntimeError ? err.line : 1;
    const message = err instanceof Error ? err.message : 'Błąd wykonania.';
    return {
      success: false,
      events: sim.getEvents(),
      finalSnapshot: sim.getSnapshot(),
      starsEarned: 0,
      stepsUsed: sim.stepsCount,
      codeLines,
      error: { line, message, phase: 'runtime' },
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

  return {
    success,
    events: sim.getEvents(),
    finalSnapshot: sim.getSnapshot(),
    starsEarned,
    stepsUsed: sim.stepsCount,
    codeLines,
    error:
      !success && sim.failMessage
        ? { line: sim.failLine, message: sim.failMessage, phase: 'simulation' }
        : undefined,
    outcomeReason: sim.failMessage ?? (success ? 'Misja ukończona!' : undefined),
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
