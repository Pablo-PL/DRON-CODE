import { LanguageId } from '../types';

export type CompletionKind = 'Akcja' | 'Czujnik' | 'Składnia' | 'Funkcja';

export interface CompletionItem {
  label: string;
  /** Text to insert; optional `$0` marks final cursor position. */
  insertText: string;
  kind: CompletionKind;
  detail: string;
  /** Optional priority boost (lower sorts earlier). */
  sortOrder?: number;
}

export interface CompletionMatch {
  items: CompletionItem[];
  replaceStart: number;
  replaceEnd: number;
  query: string;
}

interface MemberCatalog {
  actions: CompletionItem[];
  sensors: CompletionItem[];
  globals: CompletionItem[];
}

const PYTHON_CATALOG: MemberCatalog = {
  actions: [
    { label: 'move()', insertText: 'move()', kind: 'Akcja', detail: 'Lot o 1 pole (1 tura, -1 bat.)' },
    { label: 'turn_right()', insertText: 'turn_right()', kind: 'Akcja', detail: 'Obrót w prawo 90° (1 tura)' },
    { label: 'turn_left()', insertText: 'turn_left()', kind: 'Akcja', detail: 'Obrót w lewo 90° (1 tura)' },
    { label: 'pickup()', insertText: 'pickup()', kind: 'Akcja', detail: 'Podnieś paczkę z pola (1 tura)' },
    { label: 'drop()', insertText: 'drop()', kind: 'Akcja', detail: 'Odłóż paczkę na strefie D (1 tura)' },
    { label: 'activate()', insertText: 'activate()', kind: 'Akcja', detail: 'Aktywuj przełącznik S (1 tura)' },
    { label: 'charge()', insertText: 'charge()', kind: 'Akcja', detail: 'Naładuj baterię na stacji C (1 tura)' },
    { label: 'wait()', insertText: 'wait()', kind: 'Akcja', detail: 'Zawieś drona na 1 turę (1 tura)' },
    { label: 'scan()', insertText: 'scan()', kind: 'Akcja', detail: 'Skanuj strefę Z lub pole z przodu (1 tura)' },
    { label: 'harvest()', insertText: 'harvest()', kind: 'Akcja', detail: 'Zbierz plon / paczkę (alias pickup, 1 tura)', sortOrder: 3 },
    { label: 'water()', insertText: 'water()', kind: 'Akcja', detail: 'Nawodnij pole Z (alias scan, 1 tura)', sortOrder: 3 },
    { label: 'turbo_move()', insertText: 'turbo_move()', kind: 'Akcja', detail: '[Umiejętność] Lot o 2 pola w 1 turze (tryb Farma)', sortOrder: 3 },
    { label: 'pulse_scan()', insertText: 'pulse_scan()', kind: 'Akcja', detail: '[Umiejętność] Skan/nawodnienie 3x3 (tryb Farma)', sortOrder: 3 },
    { label: 'magnet_pull()', insertText: 'magnet_pull()', kind: 'Akcja', detail: '[Umiejętność] Przyciągnij ładunek w promieniu 1 (tryb Farma)', sortOrder: 3 },
    { label: 'solar_charge()', insertText: 'solar_charge()', kind: 'Akcja', detail: '[Umiejętność] Doładuj +6 bat. z panelu solarnego', sortOrder: 3 },
  ],
  sensors: [
    { label: 'front_clear()', insertText: 'front_clear()', kind: 'Czujnik', detail: 'Czy pole z przodu jest wolne? (0 tur)' },
    { label: 'right_clear()', insertText: 'right_clear()', kind: 'Czujnik', detail: 'Czy pole po prawej jest wolne? (0 tur)' },
    { label: 'left_clear()', insertText: 'left_clear()', kind: 'Czujnik', detail: 'Czy pole po lewej jest wolne? (0 tur)' },
    { label: 'laser_ahead()', insertText: 'laser_ahead()', kind: 'Czujnik', detail: 'Czy laser przed dronem jest aktywny? (0 tur)' },
    { label: 'at_goal()', insertText: 'at_goal()', kind: 'Czujnik', detail: 'Czy dron stoi na lądowisku G? (0 tur)' },
    { label: 'on_package()', insertText: 'on_package()', kind: 'Czujnik', detail: 'Czy dron stoi na paczce / plonie? (0 tur)' },
    { label: 'on_dropzone()', insertText: 'on_dropzone()', kind: 'Czujnik', detail: 'Czy dron jest nad strefą zrzutu D? (0 tur)' },
    { label: 'on_charger()', insertText: 'on_charger()', kind: 'Czujnik', detail: 'Czy dron jest nad ładowarką C? (0 tur)' },
    { label: 'on_switch()', insertText: 'on_switch()', kind: 'Czujnik', detail: 'Czy dron jest nad przełącznikiem S? (0 tur)' },
    { label: 'on_scan_zone()', insertText: 'on_scan_zone()', kind: 'Czujnik', detail: 'Czy stoisz na niezeskanowanej strefie Z? (0 tur)' },
    { label: 'in_wind()', insertText: 'in_wind()', kind: 'Czujnik', detail: 'Czy dron jest w prądzie powietrza? (0 tur)' },
    { label: 'carrying()', insertText: 'carrying()', kind: 'Czujnik', detail: 'Czy dron przenosi paczkę? (0 tur)' },
    { label: 'cargo_count()', insertText: 'cargo_count()', kind: 'Czujnik', detail: 'Liczba aktualnie niesionych ładunków (0 tur)', sortOrder: 3 },
    { label: 'package_type()', insertText: 'package_type()', kind: 'Czujnik', detail: 'Typ paczki: standard/heavy/fragile/none (0 tur)' },
    { label: 'battery()', insertText: 'battery()', kind: 'Czujnik', detail: 'Aktualny poziom baterii (0 tur)' },
    { label: 'gate_timer()', insertText: 'gate_timer()', kind: 'Czujnik', detail: 'Pozostałe tury otwarcia bramy czasowej (0 tur)' },
    { label: 'x()', insertText: 'x()', kind: 'Czujnik', detail: 'Współrzędna X drona (0 tur)' },
    { label: 'y()', insertText: 'y()', kind: 'Czujnik', detail: 'Współrzędna Y drona (0 tur)' },
    { label: 'dir()', insertText: 'dir()', kind: 'Czujnik', detail: 'Kierunek lotu N/E/S/W (0 tur)' },
  ],
  globals: [
    { label: 'drone', insertText: 'drone.', kind: 'Składnia', detail: 'Obiekt sterujący dronem' },
    { label: 'for i in range(...)', insertText: 'for i in range($0):\n    ', kind: 'Składnia', detail: 'Pętla powtarzająca N razy' },
    { label: 'while not drone.at_goal():', insertText: 'while not drone.at_goal():\n    $0', kind: 'Składnia', detail: 'Pętla aż do lądowiska' },
    { label: 'if ...:', insertText: 'if $0:\n    ', kind: 'Składnia', detail: 'Instrukcja warunkowa' },
    { label: 'elif ...:', insertText: 'elif $0:\n    ', kind: 'Składnia', detail: 'Kolejny warunek' },
    { label: 'else:', insertText: 'else:\n    $0', kind: 'Składnia', detail: 'Gałąź alternatywna' },
    { label: 'def ...():', insertText: 'def $0():\n    ', kind: 'Składnia', detail: 'Definicja własnej funkcji' },
    { label: 'print(...)', insertText: 'print($0)', kind: 'Funkcja', detail: 'Wypisz komunikat na osi czasu' },
    { label: 'range(...)', insertText: 'range($0)', kind: 'Funkcja', detail: 'Zakres liczb dla pętli for' },
  ],
};

const C_CATALOG: MemberCatalog = {
  actions: [
    { label: 'drone_move();', insertText: 'drone_move();', kind: 'Akcja', detail: 'Lot o 1 pole (1 tura, -1 bat.)' },
    { label: 'drone_turn_right();', insertText: 'drone_turn_right();', kind: 'Akcja', detail: 'Obrót w prawo 90° (1 tura)' },
    { label: 'drone_turn_left();', insertText: 'drone_turn_left();', kind: 'Akcja', detail: 'Obrót w lewo 90° (1 tura)' },
    { label: 'drone_pickup();', insertText: 'drone_pickup();', kind: 'Akcja', detail: 'Podnieś paczkę z pola (1 tura)' },
    { label: 'drone_drop();', insertText: 'drone_drop();', kind: 'Akcja', detail: 'Odłóż paczkę na strefie D (1 tura)' },
    { label: 'drone_activate();', insertText: 'drone_activate();', kind: 'Akcja', detail: 'Aktywuj przełącznik bramy S (1 tura)' },
    { label: 'drone_charge();', insertText: 'drone_charge();', kind: 'Akcja', detail: 'Naładuj baterię na stacji C (1 tura)' },
    { label: 'drone_wait();', insertText: 'drone_wait();', kind: 'Akcja', detail: 'Zawieś drona na 1 turę (1 tura)' },
    { label: 'drone_scan();', insertText: 'drone_scan();', kind: 'Akcja', detail: 'Skanuj strefę Z lub pole z przodu (1 tura)' },
    { label: 'drone_turbo_move();', insertText: 'drone_turbo_move();', kind: 'Akcja', detail: '[Umiejętność] Lot o 2 pola w 1 turze (tryb Farma)', sortOrder: 3 },
    { label: 'drone_pulse_scan();', insertText: 'drone_pulse_scan();', kind: 'Akcja', detail: '[Umiejętność] Skan/nawodnienie 3x3 (tryb Farma)', sortOrder: 3 },
    { label: 'drone_magnet_pull();', insertText: 'drone_magnet_pull();', kind: 'Akcja', detail: '[Umiejętność] Przyciągnij ładunek w promieniu 1', sortOrder: 3 },
    { label: 'drone_solar_charge();', insertText: 'drone_solar_charge();', kind: 'Akcja', detail: '[Umiejętność] Doładuj +6 bat. z panelu solarnego', sortOrder: 3 },
  ],
  sensors: [
    { label: 'front_clear()', insertText: 'front_clear()', kind: 'Czujnik', detail: 'Czy pole z przodu jest wolne? (0 tur)' },
    { label: 'right_clear()', insertText: 'right_clear()', kind: 'Czujnik', detail: 'Czy pole po prawej jest wolne? (0 tur)' },
    { label: 'left_clear()', insertText: 'left_clear()', kind: 'Czujnik', detail: 'Czy pole po lewej jest wolne? (0 tur)' },
    { label: 'laser_ahead()', insertText: 'laser_ahead()', kind: 'Czujnik', detail: 'Czy laser przed dronem jest aktywny? (0 tur)' },
    { label: 'at_goal()', insertText: 'at_goal()', kind: 'Czujnik', detail: 'Czy dron stoi na lądowisku G? (0 tur)' },
    { label: 'on_package()', insertText: 'on_package()', kind: 'Czujnik', detail: 'Czy dron stoi na paczce? (0 tur)' },
    { label: 'on_dropzone()', insertText: 'on_dropzone()', kind: 'Czujnik', detail: 'Czy dron jest nad strefą zrzutu D? (0 tur)' },
    { label: 'on_charger()', insertText: 'on_charger()', kind: 'Czujnik', detail: 'Czy dron jest nad ładowarką C? (0 tur)' },
    { label: 'on_switch()', insertText: 'on_switch()', kind: 'Czujnik', detail: 'Czy dron jest nad przełącznikiem S? (0 tur)' },
    { label: 'on_scan_zone()', insertText: 'on_scan_zone()', kind: 'Czujnik', detail: 'Czy stoisz na niezeskanowanej strefie Z? (0 tur)' },
    { label: 'in_wind()', insertText: 'in_wind()', kind: 'Czujnik', detail: 'Czy dron jest w prądzie powietrza? (0 tur)' },
    { label: 'is_carrying()', insertText: 'is_carrying()', kind: 'Czujnik', detail: 'Czy dron przenosi paczkę? (0 tur)' },
    { label: 'cargo_count()', insertText: 'cargo_count()', kind: 'Czujnik', detail: 'Liczba aktualnie niesionych ładunków (0 tur)', sortOrder: 3 },
    { label: 'package_type()', insertText: 'package_type()', kind: 'Czujnik', detail: 'Typ paczki: standard/heavy/fragile/none (0 tur)' },
    { label: 'get_battery()', insertText: 'get_battery()', kind: 'Czujnik', detail: 'Aktualny poziom baterii (0 tur)' },
    { label: 'gate_timer()', insertText: 'gate_timer()', kind: 'Czujnik', detail: 'Pozostałe tury otwarcia bramy czasowej (0 tur)' },
    { label: 'get_x()', insertText: 'get_x()', kind: 'Czujnik', detail: 'Współrzędna X drona (0 tur)' },
    { label: 'get_y()', insertText: 'get_y()', kind: 'Czujnik', detail: 'Współrzędna Y drona (0 tur)' },
  ],
  globals: [
    { label: 'for (int i = 0; i < n; i++)', insertText: 'for (int i = 0; i < $0; i++) {\n    \n}', kind: 'Składnia', detail: 'Pętla for w C' },
    { label: 'while (!at_goal())', insertText: 'while (!at_goal()) {\n    $0\n}', kind: 'Składnia', detail: 'Pętla aż do lądowiska' },
    { label: 'if (...)', insertText: 'if ($0) {\n    \n}', kind: 'Składnia', detail: 'Instrukcja warunkowa' },
    { label: 'else if (...)', insertText: 'else if ($0) {\n    \n}', kind: 'Składnia', detail: 'Kolejny warunek' },
    { label: 'printf(...);', insertText: 'printf("$0");', kind: 'Funkcja', detail: 'Wypisz tekst na osi czasu' },
    { label: 'void ...()', insertText: 'void $0() {\n    \n}', kind: 'Składnia', detail: 'Definicja funkcji pomocniczej' },
  ],
};

const JAVA_CATALOG: MemberCatalog = {
  actions: [
    { label: 'move();', insertText: 'move();', kind: 'Akcja', detail: 'Lot o 1 pole (1 tura, -1 bat.)' },
    { label: 'turnRight();', insertText: 'turnRight();', kind: 'Akcja', detail: 'Obrót w prawo 90° (1 tura)' },
    { label: 'turnLeft();', insertText: 'turnLeft();', kind: 'Akcja', detail: 'Obrót w lewo 90° (1 tura)' },
    { label: 'pickup();', insertText: 'pickup();', kind: 'Akcja', detail: 'Podnieś paczkę z pola (1 tura)' },
    { label: 'drop();', insertText: 'drop();', kind: 'Akcja', detail: 'Odłóż paczkę na strefie D (1 tura)' },
    { label: 'activate();', insertText: 'activate();', kind: 'Akcja', detail: 'Aktywuj przełącznik bramy S (1 tura)' },
    { label: 'charge();', insertText: 'charge();', kind: 'Akcja', detail: 'Naładuj baterię na stacji C (1 tura)' },
    { label: 'waitTurn();', insertText: 'waitTurn();', kind: 'Akcja', detail: 'Zawieś drona na 1 turę (1 tura)' },
    { label: 'scan();', insertText: 'scan();', kind: 'Akcja', detail: 'Skanuj strefę Z lub pole z przodu (1 tura)' },
    { label: 'turboMove();', insertText: 'turboMove();', kind: 'Akcja', detail: '[Umiejętność] Lot o 2 pola w 1 turze (tryb Farma)', sortOrder: 3 },
    { label: 'pulseScan();', insertText: 'pulseScan();', kind: 'Akcja', detail: '[Umiejętność] Skan/nawodnienie 3x3 (tryb Farma)', sortOrder: 3 },
    { label: 'magnetPull();', insertText: 'magnetPull();', kind: 'Akcja', detail: '[Umiejętność] Przyciągnij ładunek w promieniu 1', sortOrder: 3 },
    { label: 'solarCharge();', insertText: 'solarCharge();', kind: 'Akcja', detail: '[Umiejętność] Doładuj +6 bat. z panelu solarnego', sortOrder: 3 },
  ],
  sensors: [
    { label: 'frontClear()', insertText: 'frontClear()', kind: 'Czujnik', detail: 'Czy pole z przodu jest wolne? (0 tur)' },
    { label: 'rightClear()', insertText: 'rightClear()', kind: 'Czujnik', detail: 'Czy pole po prawej jest wolne? (0 tur)' },
    { label: 'leftClear()', insertText: 'leftClear()', kind: 'Czujnik', detail: 'Czy pole po lewej jest wolne? (0 tur)' },
    { label: 'laserAhead()', insertText: 'laserAhead()', kind: 'Czujnik', detail: 'Czy laser przed dronem jest aktywny? (0 tur)' },
    { label: 'atGoal()', insertText: 'atGoal()', kind: 'Czujnik', detail: 'Czy dron stoi na lądowisku G? (0 tur)' },
    { label: 'onPackage()', insertText: 'onPackage()', kind: 'Czujnik', detail: 'Czy dron stoi na paczce? (0 tur)' },
    { label: 'onDropzone()', insertText: 'onDropzone()', kind: 'Czujnik', detail: 'Czy dron jest nad strefą zrzutu D? (0 tur)' },
    { label: 'onCharger()', insertText: 'onCharger()', kind: 'Czujnik', detail: 'Czy dron jest nad ładowarką C? (0 tur)' },
    { label: 'onSwitch()', insertText: 'onSwitch()', kind: 'Czujnik', detail: 'Czy dron jest nad przełącznikiem S? (0 tur)' },
    { label: 'onScanZone()', insertText: 'onScanZone()', kind: 'Czujnik', detail: 'Czy stoisz na niezeskanowanej strefie Z? (0 tur)' },
    { label: 'inWind()', insertText: 'inWind()', kind: 'Czujnik', detail: 'Czy dron jest w prądzie powietrza? (0 tur)' },
    { label: 'isCarrying()', insertText: 'isCarrying()', kind: 'Czujnik', detail: 'Czy dron przenosi paczkę? (0 tur)' },
    { label: 'cargoCount()', insertText: 'cargoCount()', kind: 'Czujnik', detail: 'Liczba aktualnie niesionych ładunków (0 tur)', sortOrder: 3 },
    { label: 'packageType()', insertText: 'packageType()', kind: 'Czujnik', detail: 'Typ paczki: standard/heavy/fragile/none (0 tur)' },
    { label: 'getBattery()', insertText: 'getBattery()', kind: 'Czujnik', detail: 'Aktualny poziom baterii (0 tur)' },
    { label: 'gateTimer()', insertText: 'gateTimer()', kind: 'Czujnik', detail: 'Pozostałe tury otwarcia bramy czasowej (0 tur)' },
    { label: 'getX()', insertText: 'getX()', kind: 'Czujnik', detail: 'Współrzędna X drona (0 tur)' },
    { label: 'getY()', insertText: 'getY()', kind: 'Czujnik', detail: 'Współrzędna Y drona (0 tur)' },
  ],
  globals: [
    { label: 'drone', insertText: 'drone.', kind: 'Składnia', detail: 'Obiekt sterujący dronem' },
    { label: 'for (int i = 0; i < n; i++)', insertText: 'for (int i = 0; i < $0; i++) {\n    \n}', kind: 'Składnia', detail: 'Pętla for w Javie' },
    { label: 'while (!drone.atGoal())', insertText: 'while (!drone.atGoal()) {\n    $0\n}', kind: 'Składnia', detail: 'Pętla aż do lądowiska' },
    { label: 'if (...)', insertText: 'if ($0) {\n    \n}', kind: 'Składnia', detail: 'Instrukcja warunkowa' },
    { label: 'System.out.println(...);', insertText: 'System.out.println($0);', kind: 'Funkcja', detail: 'Wypisz komunikat na osi czasu' },
    { label: 'static void ...()', insertText: 'static void $0() {\n    \n}', kind: 'Składnia', detail: 'Metoda pomocnicza' },
  ],
};

const JS_CATALOG: MemberCatalog = {
  actions: [
    { label: 'move();', insertText: 'move();', kind: 'Akcja', detail: 'Lot o 1 pole (1 tura, -1 bat.)' },
    { label: 'turnRight();', insertText: 'turnRight();', kind: 'Akcja', detail: 'Obrót w prawo 90° (1 tura)' },
    { label: 'turnLeft();', insertText: 'turnLeft();', kind: 'Akcja', detail: 'Obrót w lewo 90° (1 tura)' },
    { label: 'pickup();', insertText: 'pickup();', kind: 'Akcja', detail: 'Podnieś paczkę z pola (1 tura)' },
    { label: 'drop();', insertText: 'drop();', kind: 'Akcja', detail: 'Odłóż paczkę na strefie D (1 tura)' },
    { label: 'activate();', insertText: 'activate();', kind: 'Akcja', detail: 'Aktywuj przełącznik bramy S (1 tura)' },
    { label: 'charge();', insertText: 'charge();', kind: 'Akcja', detail: 'Naładuj baterię na stacji C (1 tura)' },
    { label: 'wait();', insertText: 'wait();', kind: 'Akcja', detail: 'Zawieś drona na 1 turę (1 tura)' },
    { label: 'scan();', insertText: 'scan();', kind: 'Akcja', detail: 'Skanuj strefę Z lub pole z przodu (1 tura)' },
    { label: 'turboMove();', insertText: 'turboMove();', kind: 'Akcja', detail: '[Umiejętność] Lot o 2 pola w 1 turze (tryb Farma)', sortOrder: 3 },
    { label: 'pulseScan();', insertText: 'pulseScan();', kind: 'Akcja', detail: '[Umiejętność] Skan/nawodnienie 3x3 (tryb Farma)', sortOrder: 3 },
    { label: 'magnetPull();', insertText: 'magnetPull();', kind: 'Akcja', detail: '[Umiejętność] Przyciągnij ładunek w promieniu 1', sortOrder: 3 },
    { label: 'solarCharge();', insertText: 'solarCharge();', kind: 'Akcja', detail: '[Umiejętność] Doładuj +6 bat. z panelu solarnego', sortOrder: 3 },
  ],
  sensors: [
    { label: 'frontClear()', insertText: 'frontClear()', kind: 'Czujnik', detail: 'Czy pole z przodu jest wolne? (0 tur)' },
    { label: 'rightClear()', insertText: 'rightClear()', kind: 'Czujnik', detail: 'Czy pole po prawej jest wolne? (0 tur)' },
    { label: 'leftClear()', insertText: 'leftClear()', kind: 'Czujnik', detail: 'Czy pole po lewej jest wolne? (0 tur)' },
    { label: 'laserAhead()', insertText: 'laserAhead()', kind: 'Czujnik', detail: 'Czy laser przed dronem jest aktywny? (0 tur)' },
    { label: 'atGoal()', insertText: 'atGoal()', kind: 'Czujnik', detail: 'Czy dron stoi na lądowisku G? (0 tur)' },
    { label: 'onPackage()', insertText: 'onPackage()', kind: 'Czujnik', detail: 'Czy dron stoi na paczce? (0 tur)' },
    { label: 'onDropzone()', insertText: 'onDropzone()', kind: 'Czujnik', detail: 'Czy dron jest nad strefą zrzutu D? (0 tur)' },
    { label: 'onCharger()', insertText: 'onCharger()', kind: 'Czujnik', detail: 'Czy dron jest nad ładowarką C? (0 tur)' },
    { label: 'onSwitch()', insertText: 'onSwitch()', kind: 'Czujnik', detail: 'Czy dron jest nad przełącznikiem S? (0 tur)' },
    { label: 'onScanZone()', insertText: 'onScanZone()', kind: 'Czujnik', detail: 'Czy stoisz na niezeskanowanej strefie Z? (0 tur)' },
    { label: 'inWind()', insertText: 'inWind()', kind: 'Czujnik', detail: 'Czy dron jest w prądzie powietrza? (0 tur)' },
    { label: 'isCarrying()', insertText: 'isCarrying()', kind: 'Czujnik', detail: 'Czy dron przenosi paczkę? (0 tur)' },
    { label: 'cargoCount()', insertText: 'cargoCount()', kind: 'Czujnik', detail: 'Liczba aktualnie niesionych ładunków (0 tur)', sortOrder: 3 },
    { label: 'packageType()', insertText: 'packageType()', kind: 'Czujnik', detail: 'Typ paczki: standard/heavy/fragile/none (0 tur)' },
    { label: 'battery()', insertText: 'battery()', kind: 'Czujnik', detail: 'Aktualny poziom baterii (0 tur)' },
    { label: 'gateTimer()', insertText: 'gateTimer()', kind: 'Czujnik', detail: 'Pozostałe tury otwarcia bramy czasowej (0 tur)' },
    { label: 'x()', insertText: 'x()', kind: 'Czujnik', detail: 'Współrzędna X drona (0 tur)' },
    { label: 'y()', insertText: 'y()', kind: 'Czujnik', detail: 'Współrzędna Y drona (0 tur)' },
  ],
  globals: [
    { label: 'drone', insertText: 'drone.', kind: 'Składnia', detail: 'Obiekt sterujący dronem' },
    { label: 'for (let i = 0; i < n; i++)', insertText: 'for (let i = 0; i < $0; i++) {\n  \n}', kind: 'Składnia', detail: 'Pętla for w JS' },
    { label: 'while (!drone.atGoal())', insertText: 'while (!drone.atGoal()) {\n  $0\n}', kind: 'Składnia', detail: 'Pętla aż do lądowiska' },
    { label: 'if (...)', insertText: 'if ($0) {\n  \n}', kind: 'Składnia', detail: 'Instrukcja warunkowa' },
    { label: 'console.log(...);', insertText: 'console.log($0);', kind: 'Funkcja', detail: 'Wypisz komunikat na osi czasu' },
    { label: 'function ...()', insertText: 'function $0() {\n  \n}', kind: 'Składnia', detail: 'Definicja funkcji pomocniczej' },
  ],
};

function getCatalog(lang: LanguageId): MemberCatalog {
  switch (lang) {
    case 'python':
    case 'blocks':
      return PYTHON_CATALOG;
    case 'c':
      return C_CATALOG;
    case 'java':
      return JAVA_CATALOG;
    case 'javascript':
      return JS_CATALOG;
  }
}

/**
 * Extracts user-defined functions from the current editor buffer so custom helpers
 * (e.g. `def safe_move(n):`, `void go(int n)`, `function step()`) also appear in autocomplete.
 */
function extractUserFunctions(code: string, lang: LanguageId): CompletionItem[] {
  const found = new Map<string, string>();
  let re: RegExp;
  if (lang === 'python') {
    re = /^\s*def\s+([a-zA-Z_]\w*)\s*\(([^)]*)\)/gm;
  } else if (lang === 'javascript') {
    re = /\bfunction\s+([a-zA-Z_$]\w*)\s*\(([^)]*)\)/gm;
  } else {
    re = /\b(?:void|int|bool|boolean|double|float|String)\s+([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*\{/gm;
  }

  let m: RegExpExecArray | null;
  while ((m = re.exec(code)) !== null) {
    const name = m[1];
    if (name === 'main') continue;
    const params = m[2].trim();
    if (!found.has(name)) {
      found.set(name, params);
    }
  }

  const semi = lang === 'python' ? '' : ';';
  return Array.from(found.entries()).map(([name, params]) => ({
    label: `${name}(${params})`,
    insertText: params ? `${name}($0)${semi}` : `${name}()${semi}`,
    kind: 'Funkcja',
    detail: 'Twoja funkcja z tego pliku',
  }));
}

function isInsideCommentOrString(lineBeforeCursor: string, lang: LanguageId): boolean {
  let quote: string | null = null;
  for (let i = 0; i < lineBeforeCursor.length; i++) {
    const ch = lineBeforeCursor[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || (lang === 'javascript' && ch === '`')) {
      quote = ch;
      continue;
    }
    if (lang === 'python' && ch === '#') return true;
    if (lang !== 'python' && ch === '/' && lineBeforeCursor[i + 1] === '/') return true;
  }
  return quote !== null;
}

function scoreMatch(label: string, query: string): number | null {
  if (!query) return 0;
  const l = label.toLowerCase();
  const q = query.toLowerCase();
  if (l.startsWith(q)) return 0;
  // Match after underscore or camelCase boundary (e.g. "left" matches "turn_left" / "turnLeft")
  const idx = l.indexOf(q);
  if (idx !== -1) return 10 + idx;
  // Subsequence fuzzy match (e.g. "tr" -> "turn_right")
  let qi = 0;
  for (let i = 0; i < l.length && qi < q.length; i++) {
    if (l[i] === q[qi]) qi++;
  }
  if (qi === q.length) return 40;
  return null;
}

function rankItems(candidates: CompletionItem[], query: string): CompletionItem[] {
  const scored: { item: CompletionItem; score: number }[] = [];
  for (const item of candidates) {
    const s = scoreMatch(item.label, query);
    if (s !== null) {
      scored.push({ item, score: s + (item.sortOrder ?? 0) });
    }
  }
  scored.sort((a, b) => a.score - b.score || a.item.label.localeCompare(b.item.label));
  return scored.slice(0, 10).map((s) => s.item);
}

/**
 * Computes context-aware autocomplete suggestions at the given cursor offset.
 * Triggers immediately after `drone.` (even with 0 typed chars), after `console.` / `System.out.`,
 * or when typing >= 1 identifier character (`manual=true` shows full catalog even at empty prefix).
 */
export function getCompletions(
  code: string,
  cursorPos: number,
  lang: LanguageId,
  manual = false
): CompletionMatch | null {
  const lineStart = code.lastIndexOf('\n', cursorPos - 1) + 1;
  const lineBefore = code.slice(lineStart, cursorPos);

  if (isInsideCommentOrString(lineBefore, lang)) return null;

  const catalog = getCatalog(lang);

  // 1. Member access: `drone.` or `drone.m` (also works gracefully in C if user types `drone.`)
  const memberMatch = lineBefore.match(/\b(drone|console|System\.out|System)\.([a-zA-Z0-9_]*)$/);
  if (memberMatch) {
    const obj = memberMatch[1];
    const query = memberMatch[2];
    const replaceStart = cursorPos - query.length;

    if (obj === 'drone') {
      const members =
        lang === 'c'
          ? [...PYTHON_CATALOG.actions, ...PYTHON_CATALOG.sensors]
          : [...catalog.actions, ...catalog.sensors];
      const items = rankItems(members, query);
      return items.length > 0 ? { items, replaceStart, replaceEnd: cursorPos, query } : null;
    }

    if (obj === 'console' && lang === 'javascript') {
      const items = rankItems(
        [{ label: 'log(...);', insertText: 'log($0);', kind: 'Funkcja', detail: 'Wypisz komunikat w konsoli' }],
        query
      );
      return items.length > 0 ? { items, replaceStart, replaceEnd: cursorPos, query } : null;
    }

    if (obj === 'System' && lang === 'java') {
      const items = rankItems(
        [{ label: 'out.println(...);', insertText: 'out.println($0);', kind: 'Funkcja', detail: 'Wypisz linię w konsoli' }],
        query
      );
      return items.length > 0 ? { items, replaceStart, replaceEnd: cursorPos, query } : null;
    }

    if (obj === 'System.out' && lang === 'java') {
      const items = rankItems(
        [
          { label: 'println(...);', insertText: 'println($0);', kind: 'Funkcja', detail: 'Wypisz linię w konsoli' },
          { label: 'print(...);', insertText: 'print($0);', kind: 'Funkcja', detail: 'Wypisz tekst w konsoli' },
        ],
        query
      );
      return items.length > 0 ? { items, replaceStart, replaceEnd: cursorPos, query } : null;
    }

    return null;
  }

  // 2. Top-level / identifier prefix completion
  const wordMatch = lineBefore.match(/([a-zA-Z_][a-zA-Z0-9_]*)$/);
  const query = wordMatch ? wordMatch[1] : '';

  if (!manual && query.length < 2) {
    return null;
  }

  const replaceStart = cursorPos - query.length;
  const userFns = extractUserFunctions(code, lang);

  let pool: CompletionItem[];
  if (lang === 'c') {
    pool = [...catalog.actions, ...catalog.sensors, ...userFns, ...catalog.globals];
  } else {
    // Also expose `drone.<method>` shortcuts when typing bare names like `front` or `move`
    const prefixedDrone: CompletionItem[] = [...catalog.actions, ...catalog.sensors].map((it) => ({
      ...it,
      label: `drone.${it.label}`,
      insertText: `drone.${it.insertText}`,
      sortOrder: 3,
    }));
    pool = [...catalog.globals, ...userFns, ...prefixedDrone];
  }

  const items = rankItems(pool, query);
  // Don't pop up if the user already finished typing the exact single match
  if (!manual && items.length === 1 && items[0].label.replace(/[();]/g, '') === query) {
    return null;
  }

  return items.length > 0 ? { items, replaceStart, replaceEnd: cursorPos, query } : null;
}

/**
 * Applies a chosen completion item cleanly, respecting line indentation and `$0` cursor marker.
 */
export function applyCompletion(
  code: string,
  match: CompletionMatch,
  item: CompletionItem
): { nextCode: string; nextCursor: number } {
  const lineStart = code.lastIndexOf('\n', match.replaceStart - 1) + 1;
  const indentMatch = code.slice(lineStart, match.replaceStart).match(/^[ \t]*/);
  const baseIndent = indentMatch ? indentMatch[0] : '';

  // Avoid duplicate `()` if user's cursor is already right before `(`
  let insertion = item.insertText;
  const after = code.slice(match.replaceEnd);
  if (after.startsWith('(') && insertion.endsWith('()')) {
    insertion = insertion.slice(0, -2);
  } else if (after.startsWith('(') && insertion.endsWith('();')) {
    insertion = insertion.slice(0, -3);
  }

  // Re-indent multi-line snippets to current line indent
  if (insertion.includes('\n')) {
    insertion = insertion.replace(/\n/g, `\n${baseIndent}`);
  }

  const cursorMarkerIdx = insertion.indexOf('$0');
  const cleanInsertion = cursorMarkerIdx >= 0 ? insertion.replace('$0', '') : insertion;

  const nextCode = code.slice(0, match.replaceStart) + cleanInsertion + after;
  const nextCursor =
    match.replaceStart + (cursorMarkerIdx >= 0 ? cursorMarkerIdx : cleanInsertion.length);

  return { nextCode, nextCursor };
}
