import { LevelDef } from '../types';

export const CAMPAIGN_LEVELS: LevelDef[] = [
  // =========================================================================
  // ROZDZIAŁ 1: PODSTAWY LOTU
  // =========================================================================
  {
    id: 'ch1-1',
    chapter: 1,
    chapterTitle: 'Podstawy Lotu',
    number: '1.1',
    title: 'Pierwszy Start',
    subtitle: 'Kalibracja napędu i lot prosto do lądowiska',
    briefing:
      'Dron czeka na starcie zwrócony w prawo (wschód). Wydaj trzy komendy lotu naprzód, aby wylądować na świecącym lądowisku celu.',
    hint: 'Wywołaj komendę ruchu 3 razy pod rząd (np. drone.move() w Pythonie / Javie / JS lub drone_move(); w C).',
    width: 6,
    height: 3,
    start: { x: 1, y: 1, dir: 1 },
    grid: [
      '######',
      '#...G#',
      '######',
    ],
    stars: { maxSteps: 3, maxLines: 3 },
    starterCode: {
      python: `# Misja 1.1: Poleć 3 pola prosto na lądowisko\ndrone.move()\n`,
      c: `// Misja 1.1: Poleć 3 pola prosto na lądowisko\nint main() {\n    drone_move();\n    return 0;\n}\n`,
      java: `// Misja 1.1: Poleć 3 pola prosto na lądowisko\npublic class Mission {\n    public static void main(String[] args) {\n        drone.move();\n    }\n}\n`,
      javascript: `// Misja 1.1: Poleć 3 pola prosto na lądowisko\ndrone.move();\n`,
    },
  },

  {
    id: 'ch1-2',
    chapter: 1,
    chapterTitle: 'Podstawy Lotu',
    number: '1.2',
    title: 'Zakręt w Hangarze',
    subtitle: 'Manewrowanie między ścianami i obroty 90°',
    briefing:
      'Korytarz skręca w prawo, a potem w lewo. Użyj komend obrotu oraz lotu naprzód, aby bezpiecznie dotrzeć do celu bez kolizji.',
    hint: '2 pola naprzód, obrót w prawo, 2 pola naprzód, obrót w lewo, 1 pole naprzód.',
    width: 6,
    height: 5,
    start: { x: 1, y: 1, dir: 1 },
    grid: [
      '######',
      '#...##',
      '###.##',
      '###.G#',
      '######',
    ],
    stars: { maxSteps: 7, maxLines: 7 },
    starterCode: {
      python: `# Omiń ściany używając turn_right() i turn_left()\ndrone.move()\ndrone.move()\ndrone.turn_right()\n`,
      c: `// Omiń ściany używając drone_turn_right() i drone_turn_left()\nint main() {\n    drone_move();\n    drone_move();\n    drone_turn_right();\n    return 0;\n}\n`,
      java: `// Omiń ściany używając drone.turnRight() i drone.turnLeft()\npublic class Mission {\n    public static void main(String[] args) {\n        drone.move();\n        drone.move();\n        drone.turnRight();\n    }\n}\n`,
      javascript: `// Omiń ściany używając drone.turnRight() i drone.turnLeft()\ndrone.move();\ndrone.move();\ndrone.turnRight();\n`,
    },
  },

  {
    id: 'ch1-3',
    chapter: 1,
    chapterTitle: 'Podstawy Lotu',
    number: '1.3',
    title: 'Pierwsza Paczka',
    subtitle: 'Transport ładunku magnetycznego do strefy zrzutu',
    briefing:
      'Podleć do świecącej paczki, podnieś ją magnesem (pickup), dostarcz na oznaczoną strefę zrzutu (drop), a następnie wróć na lądowisko.',
    hint: 'Paczka leży 2 pola na wprost. Po podniesieniu skręć w prawo, przeleć 2 pola do strefy zrzutu, odłóż ją, skręć w prawo i przeleć 2 pola na cel.',
    width: 7,
    height: 5,
    start: { x: 1, y: 1, dir: 1 },
    grid: [
      '#######',
      '#.....#',
      '###.###',
      '#G.D..#',
      '#######',
    ],
    packages: [{ id: 'A1', x: 3, y: 1, color: 'amber' }],
    requireAllPackages: true,
    stars: { maxSteps: 10, maxLines: 10 },
    starterCode: {
      python: `# Podnieś paczkę, dostarcz na strefę D i wyląduj na G\ndrone.move()\ndrone.move()\ndrone.pickup()\n`,
      c: `// Podnieś paczkę, dostarcz na strefę D i wyląduj na G\nint main() {\n    drone_move();\n    drone_move();\n    drone_pickup();\n    return 0;\n}\n`,
      java: `// Podnieś paczkę, dostarcz na strefę D i wyląduj na G\npublic class Mission {\n    public static void main(String[] args) {\n        drone.move();\n        drone.move();\n        drone.pickup();\n    }\n}\n`,
      javascript: `// Podnieś paczkę, dostarcz na strefę D i wyląduj na G\ndrone.move();\ndrone.move();\ndrone.pickup();\n`,
    },
  },

  // =========================================================================
  // ROZDZIAŁ 2: PĘTLE I WZORCE
  // =========================================================================
  {
    id: 'ch2-1',
    chapter: 2,
    chapterTitle: 'Pętle i Wzorce',
    number: '2.1',
    title: 'Długi Korytarz',
    subtitle: 'Automatyzacja powtarzalnego lotu pętlą for',
    briefing:
      'Przed dronem rozciąga się 7-polowy tunel transportowy. Zamiast powtarzać tę samą komendę siedem razy, użyj pętli, aby zdobyć 3 gwiazdki!',
    hint: 'Użyj pętli powtarzającej drone.move() dokładnie 7 razy.',
    width: 10,
    height: 3,
    start: { x: 1, y: 1, dir: 1 },
    grid: [
      '##########',
      '#.......G#',
      '##########',
    ],
    stars: { maxSteps: 7, maxLines: 3 },
    starterCode: {
      python: `# Użyj pętli for (cel 3 gwiazdek: maks. 3 linie!)\n# Zmień liczbę powtórzeń, aby dolecieć do celu:\nfor i in range(3):\n    drone.move()\n`,
      c: `// Użyj pętli for (cel 3 gwiazdek: maks. 3 linie!)\n// Zmień liczbę powtórzeń, aby dolecieć do celu:\nint main() {\n    for (int i = 0; i < 3; i++) {\n        drone_move();\n    }\n    return 0;\n}\n`,
      java: `// Użyj pętli for (cel 3 gwiazdek: maks. 3 linie!)\n// Zmień liczbę powtórzeń, aby dolecieć do celu:\npublic class Mission {\n    public static void main(String[] args) {\n        for (int i = 0; i < 3; i++) {\n            drone.move();\n        }\n    }\n}\n`,
      javascript: `// Użyj pętli for (cel 3 gwiazdek: maks. 3 linie!)\n// Zmień liczbę powtórzeń, aby dolecieć do celu:\nfor (let i = 0; i < 3; i++) {\n  drone.move();\n}\n`,
    },
  },

  {
    id: 'ch2-2',
    chapter: 2,
    chapterTitle: 'Pętle i Wzorce',
    number: '2.2',
    title: 'Schody Sektorowe',
    subtitle: 'Wykrywanie cyklicznego wzoru w przestrzeni',
    briefing:
      'Korytarz układa się w idealne schody o 4 stopniach. Zapisz jeden krok schodowy wewnątrz pętli powtarzanej 4 razy.',
    hint: 'Jeden stopień to: naprzód, w prawo, naprzód, w lewo. Powtórz tę sekwencję 4 razy!',
    width: 7,
    height: 7,
    start: { x: 1, y: 1, dir: 1 },
    grid: [
      '#######',
      '#..####',
      '##..###',
      '###..##',
      '####..#',
      '#####G#',
      '#######',
    ],
    stars: { maxSteps: 16, maxLines: 6 },
    starterCode: {
      python: `# Powtórz wzór schodkowy 4 razy\nfor step in range(4):\n    drone.move()\n    # dokończ wzór schodka...\n`,
      c: `// Powtórz wzór schodkowy 4 razy\nint main() {\n    for (int step = 0; step < 4; step++) {\n        drone_move();\n        // dokończ wzór schodka...\n    }\n    return 0;\n}\n`,
      java: `// Powtórz wzór schodkowy 4 razy\npublic class Mission {\n    public static void main(String[] args) {\n        for (int step = 0; step < 4; step++) {\n            drone.move();\n            // dokończ wzór schodka...\n        }\n    }\n}\n`,
      javascript: `// Powtórz wzór schodkowy 4 razy\nfor (let step = 0; step < 4; step++) {\n  drone.move();\n  // dokończ wzór schodka...\n}\n`,
    },
  },

  {
    id: 'ch2-3',
    chapter: 2,
    chapterTitle: 'Pętle i Wzorce',
    number: '2.3',
    title: 'Linia Produkcyjna',
    subtitle: 'Powtarzalna obsługa dwóch stanowisk załadunku',
    briefing:
      'Dwie paczki czekają w górnym korytarzu, a bezpośrednio pod nimi znajdują się dwie strefy zrzutu. Dostarcz obie paczki w pętli, a następnie wyląduj na końcu hali.',
    hint: 'W pętli 2x: wleć na paczkę, pickup, skręć w prawo, 2 kroki w dół, drop, zawróć (2x w prawo), 2 kroki w górę, skręć w prawo, 1 krok dalej. Na końcu 1 krok + w prawo + 2 kroki na cel.',
    width: 8,
    height: 5,
    start: { x: 1, y: 1, dir: 1 },
    grid: [
      '########',
      '#......#',
      '##.#.#.#',
      '##D#D#G#',
      '########',
    ],
    packages: [
      { id: 'P1', x: 2, y: 1, color: 'amber' },
      { id: 'P2', x: 4, y: 1, color: 'cyan' },
    ],
    requireAllPackages: true,
    stars: { maxSteps: 30, maxLines: 17 },
    starterCode: {
      python: `# Dostarcz 2 paczki do wnęk pod nimi, potem na cel\nfor i in range(2):\n    drone.move()\n    drone.pickup()\n    # zjedź do strefy zrzutu, odłóż i wróć na korytarz\n`,
      c: `// Dostarcz 2 paczki do wnęk pod nimi, potem na cel\nint main() {\n    for (int i = 0; i < 2; i++) {\n        drone_move();\n        drone_pickup();\n        // zjedź do strefy zrzutu, odłóż i wróć na korytarz\n    }\n    return 0;\n}\n`,
      java: `// Dostarcz 2 paczki do wnęk pod nimi, potem na cel\npublic class Mission {\n    public static void main(String[] args) {\n        for (int i = 0; i < 2; i++) {\n            drone.move();\n            drone.pickup();\n            // zjedź do strefy zrzutu, odłóż i wróć na korytarz\n        }\n    }\n}\n`,
      javascript: `// Dostarcz 2 paczki do wnęk pod nimi, potem na cel\nfor (let i = 0; i < 2; i++) {\n  drone.move();\n  drone.pickup();\n  // zjedź do strefy zrzutu, odłóż i wróć na korytarz\n}\n`,
    },
  },

  // =========================================================================
  // ROZDZIAŁ 3: CZUJNIKI I LASERY
  // =========================================================================
  {
    id: 'ch3-1',
    chapter: 3,
    chapterTitle: 'Czujniki i Lasery',
    number: '3.1',
    title: 'Autonomiczny Korytarz',
    subtitle: 'Nawigacja pętlą while i czujnikami przeszkód',
    briefing:
      'Zaprogramuj drona tak, aby sam znalazł drogę przez kręty korytarz bez ręcznego liczenia kratek! Wykorzystaj czujniki front_clear() oraz right_clear().',
    hint: 'Dopóki dron nie jest na celu: jeśli przód wolny -> leć naprzód; w przeciwnym razie jeśli prawo wolne -> skręć w prawo; inaczej -> skręć w lewo.',
    width: 9,
    height: 7,
    start: { x: 1, y: 1, dir: 1 },
    grid: [
      '#########',
      '#.....###',
      '#####.###',
      '###...###',
      '###.#####',
      '###....G#',
      '#########',
    ],
    stars: { maxSteps: 19, maxLines: 9 },
    starterCode: {
      python: `# Użyj while oraz czujników front_clear() / right_clear()\nwhile not drone.at_goal():\n    if drone.front_clear():\n        drone.move()\n    else:\n        drone.turn_right()\n`,
      c: `// Użyj while oraz czujników front_clear() / right_clear()\nint main() {\n    while (!at_goal()) {\n        if (front_clear()) {\n            drone_move();\n        } else {\n            drone_turn_right();\n        }\n    }\n    return 0;\n}\n`,
      java: `// Użyj while oraz czujników drone.frontClear() / drone.rightClear()\npublic class Mission {\n    public static void main(String[] args) {\n        while (!drone.atGoal()) {\n            if (drone.frontClear()) {\n                drone.move();\n            } else {\n                drone.turnRight();\n            }\n        }\n    }\n}\n`,
      javascript: `// Użyj while oraz czujników drone.frontClear() / drone.rightClear()\nwhile (!drone.atGoal()) {\n  if (drone.frontClear()) {\n    drone.move();\n  } else {\n    drone.turnRight();\n  }\n}\n`,
    },
  },

  {
    id: 'ch3-2',
    chapter: 3,
    chapterTitle: 'Czujniki i Lasery',
    number: '3.2',
    title: 'Bramki Laserowe',
    subtitle: 'Synchronizacja przelotu z pulsującymi wiązkami',
    briefing:
      'Trzy bramy laserowe włączają się w różnych cyklach. Sprawdź czujnikiem laser_ahead(), czy wiązka przed dronem jest aktywna — jeśli tak, zawieś się na turę (wait).',
    hint: 'W pętli while (dopóki nie jesteś na celu): jeśli laser_ahead() -> wait(), w przeciwnym razie -> move().',
    width: 10,
    height: 3,
    start: { x: 1, y: 1, dir: 1 },
    grid: [
      '##########',
      '#.......G#',
      '##########',
    ],
    lasers: [
      { id: 'L1', x: 3, y: 1, axis: 'v', period: 3, activeDuration: 1, phase: 1 },
      { id: 'L2', x: 5, y: 1, axis: 'v', period: 4, activeDuration: 2, phase: 0 },
      { id: 'L3', x: 7, y: 1, axis: 'v', period: 3, activeDuration: 1, phase: 2 },
    ],
    stars: { maxSteps: 13, maxLines: 6 },
    starterCode: {
      python: `# Uzupełnij warunek, aby dron czekał przed aktywnym laserem!\nwhile not drone.at_goal():\n    # sprawdź drone.laser_ahead() i użyj drone.wait()\n    drone.move()\n`,
      c: `// Uzupełnij warunek, aby dron czekał przed aktywnym laserem!\nint main() {\n    while (!at_goal()) {\n        // sprawdź laser_ahead() i użyj drone_wait();\n        drone_move();\n    }\n    return 0;\n}\n`,
      java: `// Uzupełnij warunek, aby dron czekał przed aktywnym laserem!\npublic class Mission {\n    public static void main(String[] args) {\n        while (!drone.atGoal()) {\n            // sprawdź drone.laserAhead() i użyj drone.waitTurn();\n            drone.move();\n        }\n    }\n}\n`,
      javascript: `// Uzupełnij warunek, aby dron czekał przed aktywnym laserem!\nwhile (!drone.atGoal()) {\n  // sprawdź drone.laserAhead() i użyj drone.wait();\n  drone.move();\n}\n`,
    },
  },

  {
    id: 'ch3-3',
    chapter: 3,
    chapterTitle: 'Czujniki i Lasery',
    number: '3.3',
    title: 'Zamek Bezpieczeństwa',
    subtitle: 'Przełącznik terminala i otwieranie bramy energetycznej',
    briefing:
      'Drogę na lądowisko blokuje czerwona brama energetyczna. Poleć górnym korytarzem (uważaj na laser!) do terminala S, wywołaj activate(), a potem wróć i przeleć przez otwartą bramę.',
    hint: 'Napisz małą funkcję safe_move(n), która przed każdym krokiem czeka na laser, jeśli laser_ahead() jest aktywny!',
    width: 9,
    height: 5,
    start: { x: 1, y: 3, dir: 1 },
    grid: [
      '#########',
      '#.....S.#',
      '#.#######',
      '#...B..G#',
      '#########',
    ],
    lasers: [{ id: 'L1', x: 3, y: 1, axis: 'v', period: 3, activeDuration: 1, phase: 0 }],
    links: [{ switchPos: { x: 6, y: 1 }, gatePos: { x: 4, y: 3 } }],
    stars: { maxSteps: 32, maxLines: 20 },
    starterCode: {
      python: `# Poleć w górę do przełącznika S, aktywuj go i wróć do bramy B\ndef safe_move(n):\n    for i in range(n):\n        while drone.laser_ahead():\n            drone.wait()\n        drone.move()\n\ndrone.turn_left()\nsafe_move(2)\n`,
      c: `// Poleć w górę do przełącznika S, aktywuj go i wróć do bramy B\nvoid safe_move(int n) {\n    for (int i = 0; i < n; i++) {\n        while (laser_ahead()) {\n            drone_wait();\n        }\n        drone_move();\n    }\n}\n\nint main() {\n    drone_turn_left();\n    safe_move(2);\n    return 0;\n}\n`,
      java: `// Poleć w górę do przełącznika S, aktywuj go i wróć do bramy B\npublic class Mission {\n    static void safeMove(int n) {\n        for (int i = 0; i < n; i++) {\n            while (drone.laserAhead()) {\n                drone.waitTurn();\n            }\n            drone.move();\n        }\n    }\n\n    public static void main(String[] args) {\n        drone.turnLeft();\n        safeMove(2);\n    }\n}\n`,
      javascript: `// Poleć w górę do przełącznika S, aktywuj go i wróć do bramy B\nfunction safeMove(n) {\n  for (let i = 0; i < n; i++) {\n    while (drone.laserAhead()) {\n      drone.wait();\n    }\n    drone.move();\n  }\n}\n\ndrone.turnLeft();\nsafeMove(2);\n`,
    },
  },

  // =========================================================================
  // ROZDZIAŁ 4: FUNKCJE I ENERGIA
  // =========================================================================
  {
    id: 'ch4-1',
    chapter: 4,
    chapterTitle: 'Funkcje i Energia',
    number: '4.1',
    title: 'Krytyczna Bateria',
    subtitle: 'Zarządzanie ogniwami i stacjami ładowania',
    briefing:
      'Ogniwo drona wystarcza tylko na 5 pól lotu! Kontroluj poziom baterii i zatrzymuj się na zielonych stacjach ładowania (on_charger + charge), aby dotrzeć do bazy.',
    hint: 'W pętli while (!at_goal): jeśli stoisz na ładowarce (on_charger), wywołaj charge(), a potem move().',
    width: 11,
    height: 3,
    start: { x: 1, y: 1, dir: 1 },
    grid: [
      '###########',
      '#..C...C.G#',
      '###########',
    ],
    maxBattery: 5,
    stars: { maxSteps: 11, maxLines: 6 },
    starterCode: {
      python: `# Bateria = 5 ruchów! Doładuj się, gdy stoisz na stacji C\nwhile not drone.at_goal():\n    # dodaj warunek drone.on_charger() -> drone.charge()\n    drone.move()\n`,
      c: `// Bateria = 5 ruchów! Doładuj się, gdy stoisz na stacji C\nint main() {\n    while (!at_goal()) {\n        // dodaj warunek on_charger() -> drone_charge();\n        drone_move();\n    }\n    return 0;\n}\n`,
      java: `// Bateria = 5 ruchów! Doładuj się, gdy stoisz na stacji C\npublic class Mission {\n    public static void main(String[] args) {\n        while (!drone.atGoal()) {\n            // dodaj warunek drone.onCharger() -> drone.charge();\n            drone.move();\n        }\n    }\n}\n`,
      javascript: `// Bateria = 5 ruchów! Doładuj się, gdy stoisz na stacji C\nwhile (!drone.atGoal()) {\n  // dodaj warunek drone.onCharger() -> drone.charge();\n  drone.move();\n}\n`,
    },
  },

  {
    id: 'ch4-2',
    chapter: 4,
    chapterTitle: 'Funkcje i Energia',
    number: '4.2',
    title: 'Podwójna Dostawa',
    subtitle: 'Własne funkcje pomocnicze, bateria, przełącznik i 2 ładunki',
    briefing:
      'Pełna operacja logistyczna! Dron ma baterię na 14 ruchów. Zbierz paczkę A z górnego korytarza, włącz przełącznik S (otwiera bramę B), dostarcz A do lewej strefy D, doładuj się na C, przenieś paczkę B do prawej strefy D i wyląduj na G.',
    hint: 'Napisz funkcję go(n), która robi n ruchów i automatycznie ładuje baterię, gdy dron przechodzi przez stację C (if on_charger(): charge()).',
    width: 9,
    height: 7,
    start: { x: 1, y: 3, dir: 1 },
    grid: [
      '#########',
      '#...S...#',
      '#.#.#####',
      '#..C..B.#',
      '#.###.#.#',
      '#D..G.#D#',
      '#########',
    ],
    packages: [
      { id: 'A', x: 2, y: 1, color: 'amber' },
      { id: 'B', x: 5, y: 3, color: 'cyan' },
    ],
    links: [{ switchPos: { x: 4, y: 1 }, gatePos: { x: 6, y: 3 } }],
    maxBattery: 14,
    requireAllPackages: true,
    stars: { maxSteps: 54, maxLines: 40 },
    starterCode: {
      python: `# Napisz funkcję pomocniczą go(n) z automatycznym ładowaniem!\ndef go(n):\n    for i in range(n):\n        if drone.on_charger() and drone.battery() < 10:\n            drone.charge()\n        drone.move()\n\n# 1. Po paczkę A i przełącznik S...\ndrone.turn_left()\ngo(2)\n`,
      c: `// Napisz funkcję pomocniczą go(n) z automatycznym ładowaniem!\nvoid go(int n) {\n    for (int i = 0; i < n; i++) {\n        if (on_charger() && get_battery() < 10) {\n            drone_charge();\n        }\n        drone_move();\n    }\n}\n\nint main() {\n    drone_turn_left();\n    go(2);\n    return 0;\n}\n`,
      java: `// Napisz metodę pomocniczą go(n) z automatycznym ładowaniem!\npublic class Mission {\n    static void go(int n) {\n        for (int i = 0; i < n; i++) {\n            if (drone.onCharger() && drone.getBattery() < 10) {\n                drone.charge();\n            }\n            drone.move();\n        }\n    }\n\n    public static void main(String[] args) {\n        drone.turnLeft();\n        go(2);\n    }\n}\n`,
      javascript: `// Napisz funkcję pomocniczą go(n) z automatycznym ładowaniem!\nfunction go(n) {\n  for (let i = 0; i < n; i++) {\n    if (drone.onCharger() && drone.battery() < 10) {\n      drone.charge();\n    }\n    drone.move();\n  }\n}\n\ndrone.turnLeft();\ngo(2);\n`,
    },
  },

  // =========================================================================
  // ROZDZIAŁ 5: ALGORYTMY I MGŁA WOJNY
  // =========================================================================
  {
    id: 'ch5-1',
    chapter: 5,
    chapterTitle: 'Algorytmy i Mgła Wojny',
    number: '5.1',
    title: 'Labirynt we Mgle',
    subtitle: 'Eksploracja nieznanego sektora regułą prawej ręki',
    briefing:
      'Sektor jest spowity gęstą mgłą sensorową! Nie widzisz całego układu ścian z góry. Zaimplementuj algorytm reguły prawej ręki, aby dron samodzielnie zbadał labirynt i odnalazł lądowisko.',
    hint: 'Algorytm prawej ręki w pętli while (!at_goal): 1) jeśli right_clear -> turn_right + move; 2) inaczej jeśli front_clear -> move; 3) inaczej jeśli left_clear -> turn_left + move; 4) inaczej zawróć (2x turn_right).',
    width: 9,
    height: 9,
    start: { x: 1, y: 1, dir: 1 },
    grid: [
      '#########',
      '#...#...#',
      '###.#.#.#',
      '#...#.#.#',
      '#.###.#.#',
      '#.#...#.#',
      '#.#.###.#',
      '#.....#G#',
      '#########',
    ],
    fogOfWar: true,
    stars: { maxSteps: 62, maxLines: 14 },
    starterCode: {
      python: `# Zaimplementuj algorytm reguły prawej ręki we mgle\nwhile not drone.at_goal():\n    if drone.right_clear():\n        drone.turn_right()\n        drone.move()\n    elif drone.front_clear():\n        drone.move()\n    # dopisz obsługę lewej strony i ślepego zaułka!\n`,
      c: `// Zaimplementuj algorytm reguły prawej ręki we mgle\nint main() {\n    while (!at_goal()) {\n        if (right_clear()) {\n            drone_turn_right();\n            drone_move();\n        } else if (front_clear()) {\n            drone_move();\n        }\n        // dopisz obsługę left_clear() i ślepego zaułka!\n    }\n    return 0;\n}\n`,
      java: `// Zaimplementuj algorytm reguły prawej ręki we mgle\npublic class Mission {\n    public static void main(String[] args) {\n        while (!drone.atGoal()) {\n            if (drone.rightClear()) {\n                drone.turnRight();\n                drone.move();\n            } else if (drone.frontClear()) {\n                drone.move();\n            }\n            // dopisz obsługę drone.leftClear() i ślepego zaułka!\n        }\n    }\n}\n`,
      javascript: `// Zaimplementuj algorytm reguły prawej ręki we mgle\nwhile (!drone.atGoal()) {\n  if (drone.rightClear()) {\n    drone.turnRight();\n    drone.move();\n  } else if (drone.frontClear()) {\n    drone.move();\n  }\n  // dopisz obsługę drone.leftClear() i ślepego zaułka!\n}\n`,
    },
  },
];

export function getLevelById(id: string): LevelDef {
  return CAMPAIGN_LEVELS.find((l) => l.id === id) ?? CAMPAIGN_LEVELS[0];
}
