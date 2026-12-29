import { GameModeId, LanguageId, LevelDef } from '../types';

export interface GameModeMeta {
  id: GameModeId;
  label: string;
  shortLabel: string;
  summary: string;
  objective: string;
}

export const GAME_MODES: GameModeMeta[] = [
  {
    id: 'campaign',
    label: 'Kampania',
    shortLabel: 'Kampania',
    summary: 'Standardowe misje z gwiazdkami za kroki i zwięzłość kodu.',
    objective: 'Zrealizuj cel misji i wyląduj na G.',
  },
  {
    id: 'bughunt',
    label: 'Księga Błędów',
    shortLabel: 'Bug Hunt',
    summary: 'Napraw gotowy, zepsuty program i porównaj zmiany w podglądzie diff.',
    objective: 'Znajdź i usuń błąd w kodzie startowym bez przepisywania wszystkiego od zera.',
  },
  {
    id: 'fault',
    label: 'Awaria / Kwarantanna',
    shortLabel: 'Awaria',
    summary: 'Czujniki drona ulegają deterministycznym zakłóceniom w locie.',
    objective: 'Napisz kod defensywny z ponowną weryfikacją odczytów (np. podwójne sprawdzenie).',
  },
  {
    id: 'autograder',
    label: 'Autograder / Egzamin',
    shortLabel: 'Egzamin',
    summary: 'Twój skrypt przechodzi pakiet jawnych i ukrytych wariantów mapy.',
    objective: 'Zalicz wszystkie testy (fazy laserów, bateria, wiatr, bramy, zakłócenia).',
  },
  {
    id: 'duel',
    label: 'Pojedynek / Sztafeta',
    shortLabel: 'Pojedynek',
    summary: 'Wyścig dwóch dronów do celu lub sztafeta (zwiad + otwarcie bramy i transport).',
    objective: 'Pokonaj rywala na czas lub ukończ wspólną operację w sztafecie.',
  },
  {
    id: 'rc',
    label: 'RC / Nagrywanie',
    shortLabel: 'RC',
    summary: 'Steruj dronem ręcznie (lub przejmij stery w trakcie lotu) i wygeneruj kod z pętlami.',
    objective: 'Przeleć trasę z klawiatury albo pada RC i zamień nagranie na kod.',
  },
  {
    id: 'eco',
    label: 'Eco / Time-Attack',
    shortLabel: 'Eco',
    summary: 'Punktacja za tury, oszczędność baterii i ryzyko oraz wyścig z duchem 3D.',
    objective: 'Pobij wynik docelowy i wyprzedź półprzezroczystego ducha na trasie 3D.',
  },
  {
    id: 'farm',
    label: 'Farma & Kontrakty',
    shortLabel: 'Farma',
    summary: 'Wykonuj zlecenia uprawy pola lub logistyki kurierskiej, zdobywaj punkty i kupuj ulepszenia oraz umiejętności drona.',
    objective: 'Zrealizuj kontrakt agro lub kurierski, zarabiaj kredyty i rozbuduj drona w sklepie.',
  },
];

export function getGameModeMeta(mode: GameModeId): GameModeMeta {
  return GAME_MODES.find((m) => m.id === mode) ?? GAME_MODES[0];
}

/**
 * Verified 3-star Python reference solutions for all 16 campaign missions.
 * Used as Par Ghost Pacer in Eco mode, Rival AI in Duel mode, and in the built-in regression test suite.
 */
export const REFERENCE_PYTHON_SOLUTIONS: Record<string, string> = {
  'ch1-1': `drone.move()
drone.move()
drone.move()
`,
  'ch1-2': `drone.move()
drone.move()
drone.turn_right()
drone.move()
drone.move()
drone.turn_left()
drone.move()
`,
  'ch1-3': `drone.move()
drone.move()
drone.pickup()
drone.turn_right()
drone.move()
drone.move()
drone.drop()
drone.turn_right()
drone.move()
drone.move()
`,
  'ch2-1': `for i in range(7):
    drone.move()
`,
  'ch2-2': `for step in range(4):
    drone.move()
    drone.turn_right()
    drone.move()
    drone.turn_left()
`,
  'ch2-3': `for i in range(2):
    drone.move()
    drone.pickup()
    drone.turn_right()
    drone.move()
    drone.move()
    drone.drop()
    drone.turn_right()
    drone.turn_right()
    drone.move()
    drone.move()
    drone.turn_right()
    drone.move()
drone.move()
drone.turn_right()
drone.move()
drone.move()
`,
  'ch3-1': `while not drone.at_goal():
    if drone.front_clear():
        drone.move()
    elif drone.right_clear():
        drone.turn_right()
    else:
        drone.turn_left()
`,
  'ch3-2': `while not drone.at_goal():
    if drone.laser_ahead():
        drone.wait()
    else:
        drone.move()
`,
  'ch3-3': `def safe_move(n):
    for i in range(n):
        while drone.laser_ahead():
            drone.wait()
        drone.move()

drone.turn_left()
safe_move(2)
drone.turn_right()
safe_move(5)
drone.activate()
drone.turn_right()
drone.turn_right()
safe_move(5)
drone.turn_left()
safe_move(2)
drone.turn_left()
safe_move(6)
`,
  'ch4-1': `while not drone.at_goal():
    if drone.on_charger():
        drone.charge()
    drone.move()
`,
  'ch4-2': `def go(n):
    for i in range(n):
        if drone.on_charger() and drone.battery() < 12:
            drone.charge()
        drone.move()

def rt(n):
    drone.turn_right()
    go(n)

def lt(n):
    drone.turn_left()
    go(n)

def uturn(n):
    drone.turn_right()
    rt(n)

lt(2)
rt(1)
drone.pickup()
go(2)
drone.activate()
uturn(1)
lt(2)
drone.charge()
rt(2)
lt(2)
drone.drop()
uturn(2)
rt(4)
drone.pickup()
go(2)
rt(2)
drone.drop()
uturn(2)
lt(2)
lt(2)
rt(1)
`,
  'ch5-1': `while not drone.at_goal():
    if drone.right_clear():
        drone.turn_right()
        drone.move()
    elif drone.front_clear():
        drone.move()
    elif drone.left_clear():
        drone.turn_left()
        drone.move()
    else:
        drone.turn_right()
        drone.turn_right()
`,
  'ch6-1': `while not drone.at_goal():
    if drone.on_scan_zone():
        drone.scan()
    if drone.front_clear():
        drone.move()
    elif drone.right_clear():
        drone.turn_right()
    else:
        drone.turn_left()
`,
  'ch6-2': `drone.move()
drone.move()
drone.turn_right()
drone.move()
drone.move()
drone.activate()
drone.move()
drone.turn_right()
drone.move()
drone.move()
drone.turn_left()
drone.move()
while drone.laser_ahead():
    drone.wait()
drone.move()
drone.move()
`,
  'ch6-3': `while not drone.at_goal():
    if drone.on_charger() and drone.battery() < 12:
        drone.charge()
    if drone.on_package() and not drone.carrying():
        drone.pickup()
    if drone.on_dropzone() and drone.carrying():
        drone.drop()
    if drone.front_clear():
        drone.move()
    else:
        drone.turn_right()
`,
  'ch6-4': `while not drone.at_goal():
    while drone.laser_ahead():
        drone.wait()
    if drone.front_clear():
        drone.move()
    else:
        drone.turn_right()
`,
};

export interface BugHuntChallenge {
  title: string;
  bugCategory: string;
  hint: string;
  brokenCode: string;
}

interface CuratedBugEntry {
  title: string;
  bugCategory: string;
  hint: string;
  python: string;
  javascript?: string;
  c?: string;
  java?: string;
}

const CURATED_BUG_HUNTS: Record<string, CuratedBugEntry> = {
  'ch1-1': {
    title: 'Błąd o jeden krok (off-by-one)',
    bugCategory: 'Off-by-one',
    hint: 'Dron robi tylko 2 kroki zamiast 3 i zatrzymuje się tuż przed lądowiskiem G. Zmień zakres pętli na 3.',
    python: `# Bug Hunt: dron zatrzymuje się 1 pole przed lądowiskiem G\nfor i in range(2):\n    drone.move()\n`,
    javascript: `// Bug Hunt: dron zatrzymuje się 1 pole przed lądowiskiem G\nfor (let i = 0; i < 2; i++) {\n  drone.move();\n}\n`,
    c: `// Bug Hunt: warunek < 2 robi 2 kroki zamiast 3\nint main() {\n    for (int i = 0; i < 2; i++) {\n        drone_move();\n    }\n    return 0;\n}\n`,
    java: `// Bug Hunt: warunek < 2 robi 2 kroki zamiast 3\npublic class Mission {\n    public static void main(String[] args) {\n        for (int i = 0; i < 2; i++) {\n            drone.move();\n        }\n    }\n}\n`,
  },
  'ch1-2': {
    title: 'Odwrócony skręt na drugim zakręcie',
    bugCategory: 'Logika obrotu',
    hint: 'Na drugim zakręcie skrypt skręca ponownie w prawo zamiast w lewo.',
    python: `# Bug Hunt: znajdź błędny kierunek skrętu\ndrone.move()\ndrone.move()\ndrone.turn_right()\ndrone.move()\ndrone.move()\ndrone.turn_right()\ndrone.move()\n`,
    javascript: `// Bug Hunt: znajdź błędny kierunek skrętu\ndrone.move();\ndrone.move();\ndrone.turnRight();\ndrone.move();\ndrone.move();\ndrone.turnRight();\ndrone.move();\n`,
  },
  'ch1-3': {
    title: 'Zrzut paczki poza strefą D',
    bugCategory: 'Przedwczesny drop()',
    hint: 'Dron wywołuje drop() jeden krok za wcześnie (zanim wleci na strefę D).',
    python: `# Bug Hunt: paczka trafia poza strefę zrzutu D\ndrone.move()\ndrone.move()\ndrone.pickup()\ndrone.turn_right()\ndrone.move()\ndrone.drop()\ndrone.move()\ndrone.turn_right()\ndrone.move()\ndrone.move()\n`,
  },
  'ch2-1': {
    title: 'Zła granica pętli for (off-by-one)',
    bugCategory: 'Off-by-one',
    hint: 'Korytarz ma 7 pól, a pętla kończy się po 6 krokach.',
    python: `# Bug Hunt: dron zatrzymuje się 1 pole przed G\nfor i in range(6):\n    drone.move()\n`,
    javascript: `// Bug Hunt: dron zatrzymuje się 1 pole przed G\nfor (let i = 0; i < 6; i++) {\n  drone.move();\n}\n`,
    c: `// Bug Hunt: dron zatrzymuje się 1 pole przed G\nint main() {\n    for (int i = 0; i < 6; i++) {\n        drone_move();\n    }\n    return 0;\n}\n`,
    java: `// Bug Hunt: dron zatrzymuje się 1 pole przed G\npublic class Mission {\n    public static void main(String[] args) {\n        for (int i = 0; i < 6; i++) {\n            drone.move();\n        }\n    }\n}\n`,
  },
  'ch2-2': {
    title: 'Zamieniona kolejność obrotów na schodach',
    bugCategory: 'Kolejność instrukcji',
    hint: 'W pętli schodkowej turn_left() i turn_right() są zamienione miejscami.',
    python: `# Bug Hunt: schody prowadzą w ścianę\nfor step in range(4):\n    drone.move()\n    drone.turn_left()\n    drone.move()\n    drone.turn_right()\n`,
  },
  'ch2-3': {
    title: 'Brak powrotu na główny korytarz w pętli',
    bugCategory: 'Stan pętli',
    hint: 'Po odłożeniu paczki dron robi tylko jeden obrót zamiast zawrócić (2x turn_right).',
    python: `# Bug Hunt: po zrzucie dron nie wraca w górę do korytarza\nfor i in range(2):\n    drone.move()\n    drone.pickup()\n    drone.turn_right()\n    drone.move()\n    drone.move()\n    drone.drop()\n    drone.turn_right()\n    drone.move()\n    drone.move()\n    drone.turn_right()\n    drone.move()\ndrone.move()\ndrone.turn_right()\ndrone.move()\ndrone.move()\n`,
  },
  'ch3-1': {
    title: 'Zła kolejność warunków if / elif',
    bugCategory: 'Kolejność if',
    hint: 'Sprawdzanie right_clear() przed front_clear() powoduje błędny skręt w korytarzu. Najpierw sprawdź przód.',
    python: `# Bug Hunt: odwrócona kolejność warunków czujników\nwhile not drone.at_goal():\n    if drone.right_clear():\n        drone.turn_right()\n    elif drone.front_clear():\n        drone.move()\n    else:\n        drone.turn_left()\n`,
    javascript: `// Bug Hunt: odwrócona kolejność warunków czujników\nwhile (!drone.atGoal()) {\n  if (drone.rightClear()) {\n    drone.turnRight();\n  } else if (drone.frontClear()) {\n    drone.move();\n  } else {\n    drone.turnLeft();\n  }\n}\n`,
  },
  'ch3-2': {
    title: 'Zanegowany warunek lasera',
    bugCategory: 'Odwrócony warunek',
    hint: 'Kod leci prosto, gdy laser jest aktywny, i czeka, gdy droga jest wolna. Usuń zbędne "not".',
    python: `# Bug Hunt: błędna negacja przed laser_ahead()\nwhile not drone.at_goal():\n    if not drone.laser_ahead():\n        drone.wait()\n    else:\n        drone.move()\n`,
    javascript: `// Bug Hunt: błędna negacja przed laserAhead()\nwhile (!drone.atGoal()) {\n  if (!drone.laserAhead()) {\n    drone.wait();\n  } else {\n    drone.move();\n  }\n}\n`,
  },
  'ch3-3': {
    title: 'Zapomniana aktywacja przełącznika S',
    bugCategory: 'Brak akcji activate()',
    hint: 'Dron dolatuje do przełącznika S i wraca, ale nigdy nie wywołuje drone.activate(), więc brama B pozostaje zamknięta.',
    python: `# Bug Hunt: brama B nie otwiera się po powrocie\ndef safe_move(n):\n    for i in range(n):\n        while drone.laser_ahead():\n            drone.wait()\n        drone.move()\n\ndrone.turn_left()\nsafe_move(2)\ndrone.turn_right()\nsafe_move(5)\ndrone.turn_right()\ndrone.turn_right()\nsafe_move(5)\ndrone.turn_left()\nsafe_move(2)\ndrone.turn_left()\nsafe_move(6)\n`,
  },
  'ch4-1': {
    title: 'Brak ładowania na stacji C',
    bugCategory: 'Brak charge()',
    hint: 'Warunek sprawdza on_charger(), ale zamiast drone.charge() wywołuje drone.wait().',
    python: `# Bug Hunt: dron stoi na ładowarce C, ale nie ładuje ogniwa\nwhile not drone.at_goal():\n    if drone.on_charger():\n        drone.wait()\n    drone.move()\n`,
    javascript: `// Bug Hunt: dron stoi na ładowarce C, ale nie ładuje ogniwa\nwhile (!drone.atGoal()) {\n  if (drone.onCharger()) {\n    drone.wait();\n  }\n  drone.move();\n}\n`,
  },
  'ch4-2': {
    title: 'Zbyt niski próg ładowania baterii',
    bugCategory: 'Próg baterii',
    hint: 'Dron ładuje się tylko przy battery() < 3, przez co wyczerpuje ogniwo przed powrotem na ładowarkę. Podnieś próg w go(n).',
    python: `# Bug Hunt: próg baterii w go(n) jest za niski\ndef go(n):\n    for i in range(n):\n        if drone.on_charger() and drone.battery() < 3:\n            drone.charge()\n        drone.move()\n\ndef rt(n):\n    drone.turn_right()\n    go(n)\n\ndef lt(n):\n    drone.turn_left()\n    go(n)\n\ndef uturn(n):\n    drone.turn_right()\n    rt(n)\n\nlt(2)\nrt(1)\ndrone.pickup()\ngo(2)\ndrone.activate()\nuturn(1)\nlt(2)\nrt(2)\nlt(2)\ndrone.drop()\nuturn(2)\nrt(4)\ndrone.pickup()\ngo(2)\nrt(2)\ndrone.drop()\nuturn(2)\nlt(2)\nlt(2)\nrt(1)\n`,
  },
  'ch5-1': {
    title: 'Brak obsługi ślepego zaułka w regule prawej ręki',
    bugCategory: 'Niepełne gałęzie if',
    hint: 'W ślepym zaułku dron robi tylko jeden obrót o 90° zamiast zawrócić (180°), lub pomija sprawdzenie left_clear().',
    python: `# Bug Hunt: dron blokuje się w ślepym zaułku\nwhile not drone.at_goal():\n    if drone.right_clear():\n        drone.turn_right()\n        drone.move()\n    elif drone.front_clear():\n        drone.move()\n    else:\n        drone.turn_left()\n        drone.move()\n`,
  },
  'ch6-1': {
    title: 'Skanowanie po ruchu zamiast przed ruchem',
    bugCategory: 'Kolejność scan()',
    hint: 'Prąd powietrza wypycha drona zanim ten zeskanuje strefę Z, albo skanowanie jest pomijane. Wywołaj scan() na początku pętli.',
    python: `# Bug Hunt: dron pomija skanowanie jednej ze stref Z\nwhile not drone.at_goal():\n    if drone.front_clear():\n        drone.move()\n    elif drone.right_clear():\n        drone.turn_right()\n    else:\n        drone.turn_left()\n`,
  },
  'ch6-2': {
    title: 'Zbyt długi postój przed bramą czasową',
    bugCategory: 'Zamknięcie bramy czasowej',
    hint: 'Zbędne wywołania drone.wait() po activate() sprawiają, że brama czasowa B zamyka się przed przelotem drona.',
    python: `# Bug Hunt: brama czasowa zamyka się przed dronem\ndrone.move()\ndrone.move()\ndrone.turn_right()\ndrone.move()\ndrone.move()\ndrone.activate()\ndrone.wait()\ndrone.wait()\ndrone.wait()\ndrone.move()\ndrone.turn_right()\ndrone.move()\ndrone.move()\ndrone.turn_left()\ndrone.move()\nwhile drone.laser_ahead():\n    drone.wait()\ndrone.move()\ndrone.move()\n`,
  },
  'ch6-3': {
    title: 'Brak strażnika on_dropzone() niszczy delikatny ładunek',
    bugCategory: 'Uszkodzenie delikatnej paczki',
    hint: 'Kod wywołuje drone.drop() bez sprawdzenia drone.on_dropzone(), przez co delikatna paczka rozbija się natychmiast po podniesieniu.',
    python: `# Bug Hunt: delikatna paczka rozbija się tuż po podniesieniu\nwhile not drone.at_goal():\n    if drone.on_charger() and drone.battery() < 12:\n        drone.charge()\n    if drone.on_package() and not drone.carrying():\n        drone.pickup()\n    if drone.carrying():\n        drone.drop()\n    if drone.front_clear():\n        drone.move()\n    else:\n        drone.turn_right()\n`,
  },
  'ch6-4': {
    title: 'Błędny kierunek skrętu i brak pętli while przed laserem',
    bugCategory: 'Warunek i obrót',
    hint: 'Na końcu korytarza dron skręca w lewo (w ścianę) zamiast w prawo, a pojedyncze if nie chroni przed wieloturowym laserem. Zmień turn_left na turn_right i if na while.',
    python: `# Bug Hunt: popraw skręt na zakręcie oraz oczekiwanie przed laserem\nwhile not drone.at_goal():\n    if drone.laser_ahead():\n        drone.wait()\n    if drone.front_clear():\n        drone.move()\n    else:\n        drone.turn_left()\n`,
    javascript: `// Bug Hunt: popraw skręt na zakręcie oraz oczekiwanie przed laserem\nwhile (!drone.atGoal()) {\n  if (drone.laserAhead()) {\n    drone.wait();\n  }\n  if (drone.frontClear()) {\n    drone.move();\n  } else {\n    drone.turnLeft();\n  }\n}\n`,
  },
};

function pythonBugToLanguage(pyCode: string, lang: Exclude<LanguageId, 'blocks'>): string {
  if (lang === 'python') return pyCode;
  // Convert simple single-level Python bug snippets to C/Java/JS cleanly when a dedicated snippet wasn't authored
  const lines = pyCode.trimEnd().split('\n');
  const convertExpr = (expr: string): string => {
    let e = expr
      .replace(/\bnot\s+/g, '!')
      .replace(/\band\b/g, '&&')
      .replace(/\bor\b/g, '||');
    if (lang === 'c') {
      e = e
        .replace(/drone\.front_clear\(\)/g, 'front_clear()')
        .replace(/drone\.right_clear\(\)/g, 'right_clear()')
        .replace(/drone\.left_clear\(\)/g, 'left_clear()')
        .replace(/drone\.laser_ahead\(\)/g, 'laser_ahead()')
        .replace(/drone\.at_goal\(\)/g, 'at_goal()')
        .replace(/drone\.on_charger\(\)/g, 'on_charger()')
        .replace(/drone\.on_package\(\)/g, 'on_package()')
        .replace(/drone\.on_dropzone\(\)/g, 'on_dropzone()')
        .replace(/drone\.on_scan_zone\(\)/g, 'on_scan_zone()')
        .replace(/drone\.carrying\(\)/g, 'is_carrying()')
        .replace(/drone\.battery\(\)/g, 'get_battery()');
    } else {
      e = e
        .replace(/drone\.front_clear\(\)/g, 'drone.frontClear()')
        .replace(/drone\.right_clear\(\)/g, 'drone.rightClear()')
        .replace(/drone\.left_clear\(\)/g, 'drone.leftClear()')
        .replace(/drone\.laser_ahead\(\)/g, 'drone.laserAhead()')
        .replace(/drone\.at_goal\(\)/g, 'drone.atGoal()')
        .replace(/drone\.on_charger\(\)/g, 'drone.onCharger()')
        .replace(/drone\.on_package\(\)/g, 'drone.onPackage()')
        .replace(/drone\.on_dropzone\(\)/g, 'drone.onDropzone()')
        .replace(/drone\.on_scan_zone\(\)/g, 'drone.onScanZone()')
        .replace(/drone\.carrying\(\)/g, 'drone.isCarrying()')
        .replace(/drone\.battery\(\)/g, lang === 'java' ? 'drone.getBattery()' : 'drone.battery()');
    }
    return e;
  };

  const convertStmt = (s: string): string => {
    if (s.startsWith('#')) return '//' + s.slice(1);
    if (lang === 'c') {
      return (
        s
          .replace(/drone\.move\(\)/g, 'drone_move()')
          .replace(/drone\.turn_right\(\)/g, 'drone_turn_right()')
          .replace(/drone\.turn_left\(\)/g, 'drone_turn_left()')
          .replace(/drone\.pickup\(\)/g, 'drone_pickup()')
          .replace(/drone\.drop\(\)/g, 'drone_drop()')
          .replace(/drone\.activate\(\)/g, 'drone_activate()')
          .replace(/drone\.charge\(\)/g, 'drone_charge()')
          .replace(/drone\.wait\(\)/g, 'drone_wait()')
          .replace(/drone\.scan\(\)/g, 'drone_scan()') + ';'
      );
    }
    const waitCall = lang === 'java' ? 'drone.waitTurn()' : 'drone.wait()';
    return (
      s
        .replace(/drone\.turn_right\(\)/g, 'drone.turnRight()')
        .replace(/drone\.turn_left\(\)/g, 'drone.turnLeft()')
        .replace(/drone\.wait\(\)/g, waitCall) + ';'
    );
  };

  // Emit structured blocks with indentation tracking
  const out: string[] = [];
  const indentStack: number[] = [0];
  const basePad = lang === 'java' ? '        ' : lang === 'c' ? '    ' : '';

  const closeTo = (indent: number) => {
    while (indentStack.length > 1 && indentStack[indentStack.length - 1] > indent) {
      indentStack.pop();
      const pad = basePad + '    '.repeat(indentStack.length - 1);
      out.push(`${pad}}`);
    }
  };

  for (const raw of lines) {
    if (!raw.trim()) {
      out.push('');
      continue;
    }
    const indent = raw.search(/\S/);
    const trimmed = raw.trim();

    if (trimmed.startsWith('elif ')) {
      closeTo(indent + 1);
      if (indentStack.length > 1 && indentStack[indentStack.length - 1] > indent) {
        indentStack.pop();
      }
      const pad = basePad + '    '.repeat(indentStack.length - 1);
      const cond = convertExpr(trimmed.slice(5, -1).trim());
      out.push(`${pad}} else if (${cond}) {`);
      indentStack.push(indent + 4);
      continue;
    }
    if (trimmed === 'else:') {
      closeTo(indent + 1);
      if (indentStack.length > 1 && indentStack[indentStack.length - 1] > indent) {
        indentStack.pop();
      }
      const pad = basePad + '    '.repeat(indentStack.length - 1);
      out.push(`${pad}} else {`);
      indentStack.push(indent + 4);
      continue;
    }

    closeTo(indent);
    const pad = basePad + '    '.repeat(indentStack.length - 1);

    const forM = trimmed.match(/^for\s+(\w+)\s+in\s+range\((\d+)\):$/);
    if (forM) {
      const decl = lang === 'javascript' ? 'let' : 'int';
      out.push(`${pad}for (${decl} ${forM[1]} = 0; ${forM[1]} < ${forM[2]}; ${forM[1]}++) {`);
      indentStack.push(indent + 4);
      continue;
    }
    if (trimmed.startsWith('while ') && trimmed.endsWith(':')) {
      const cond = convertExpr(trimmed.slice(6, -1).trim());
      out.push(`${pad}while (${cond}) {`);
      indentStack.push(indent + 4);
      continue;
    }
    if (trimmed.startsWith('if ') && trimmed.endsWith(':')) {
      const cond = convertExpr(trimmed.slice(3, -1).trim());
      out.push(`${pad}if (${cond}) {`);
      indentStack.push(indent + 4);
      continue;
    }
    if (trimmed.startsWith('def ')) {
      const fnM = trimmed.match(/^def\s+(\w+)\((\w*)\):$/);
      if (fnM) {
        const param = fnM[2] ? (lang === 'javascript' ? fnM[2] : `int ${fnM[2]}`) : '';
        const header =
          lang === 'c'
            ? `void ${fnM[1]}(${param}) {`
            : lang === 'java'
            ? `static void ${fnM[1]}(${param}) {`
            : `function ${fnM[1]}(${param}) {`;
        out.push(`${pad}${header}`);
        indentStack.push(indent + 4);
        continue;
      }
    }

    out.push(`${pad}${convertStmt(trimmed)}`);
  }

  closeTo(0);

  if (lang === 'c') {
    return `int main() {\n${out.join('\n')}\n    return 0;\n}\n`;
  }
  if (lang === 'java') {
    return `public class Mission {\n    public static void main(String[] args) {\n${out.join('\n')}\n    }\n}\n`;
  }
  return out.join('\n') + '\n';
}

export function getBugHuntChallenge(level: LevelDef, lang: LanguageId): BugHuntChallenge {
  const codeLang: Exclude<LanguageId, 'blocks'> = lang === 'blocks' ? 'python' : lang;

  // Custom level embedded Bug Hunt rules take precedence
  if (level.modeRules?.bugHuntCode) {
    const customCode =
      level.modeRules.bugHuntCode[codeLang] ??
      (level.modeRules.bugHuntCode.python
        ? pythonBugToLanguage(level.modeRules.bugHuntCode.python, codeLang)
        : undefined);
    if (customCode) {
      return {
        title: level.modeRules.bugHuntTitle ?? 'Własne zadanie Bug Hunt',
        bugCategory: 'Code Review',
        hint: level.modeRules.bugHuntHint ?? 'Przeanalizuj warunek lub kolejność instrukcji i popraw błąd.',
        brokenCode: customCode,
      };
    }
  }

  const curated = CURATED_BUG_HUNTS[level.id];
  if (curated) {
    const brokenCode = curated[codeLang] ?? pythonBugToLanguage(curated.python, codeLang);
    return {
      title: curated.title,
      bugCategory: curated.bugCategory,
      hint: curated.hint,
      brokenCode,
    };
  }

  // Fallback for sandbox / custom maps without dedicated bugHuntCode
  const fallbackPy = `# Bug Hunt (Sandbox): dron skręca w złą stronę po napotkaniu ściany\nwhile not drone.at_goal():\n    if not drone.front_clear():\n        drone.move()\n    else:\n        drone.turn_right()\n`;
  return {
    title: 'Odwrócony warunek czujnika przeszkód',
    bugCategory: 'Negacja warunku',
    hint: 'Usuń zbędną negację w warunku front_clear(), aby dron leciał naprzód tylko gdy droga jest wolna.',
    brokenCode: pythonBugToLanguage(fallbackPy, codeLang),
  };
}

export interface DiffLine {
  type: 'same' | 'del' | 'add';
  oldLine?: number;
  newLine?: number;
  text: string;
}

/**
 * Clean LCS-based line diff comparing original broken Bug Hunt starter against user's current code.
 */
export function computeLineDiff(original: string, edited: string): DiffLine[] {
  const a = original.replace(/\r\n/g, '\n').split('\n');
  const b = edited.replace(/\r\n/g, '\n').split('\n');
  const n = a.length;
  const m = b.length;

  // DP table for LCS
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      result.push({ type: 'same', oldLine: i + 1, newLine: j + 1, text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ type: 'del', oldLine: i + 1, text: a[i] });
      i++;
    } else {
      result.push({ type: 'add', newLine: j + 1, text: b[j] });
      j++;
    }
  }
  while (i < n) {
    result.push({ type: 'del', oldLine: i + 1, text: a[i] });
    i++;
  }
  while (j < m) {
    result.push({ type: 'add', newLine: j + 1, text: b[j] });
    j++;
  }
  return result;
}
