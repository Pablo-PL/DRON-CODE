# DronLab — 3D Gra Programistyczna

Interaktywne laboratorium 3D w przeglądarce, w którym programujesz autonomicznego drona w wybranym języku programowania (**Python**, **C**, **Java** lub **JavaScript**) w 5-rozdziałowej kampanii (12 misji).

## Najważniejsze funkcje

- **4 tematy świata 3D + tryb Jasny / Ciemny ([themes.ts](src/scene3d/themes.ts), [DroneScene.ts](src/scene3d/DroneScene.ts))**:
  - **Laboratorium** — komora testowa robotyki z rdzeniami energii i płytkami kalibracyjnymi.
  - **Magazyn paczek** — hala logistyczna z falistą stalą, żółto-czarnymi pasami ostrzegawczymi, oklejonymi kartonami kurierskimi i żółtym dronem.
  - **Misja ratunkowa** — strefa ewakuacji z biało-czerwonymi barierami, apteczkami 3D z czerwonym krzyżem, malowanym lądowiskiem `H` i białym dronem ratunkowym ze stroboskopem.
  - **Eko-patrol** — teren leśny z kamienno-drewnianymi barierami, zbiornikami wodnymi i dronem patrolowym.
  - Przełącznik trybu **Jasny / Ciemny** (matowy grafit bez neonowego „AI slopu”, `0/0/0` w `avoid-ai-design`).
- **Zoptymalizowana grafika 3D i realistyczny dźwięk drona ([soundEngine.ts](src/audio/soundEngine.ts), [DroneModel.ts](src/scene3d/DroneModel.ts))**:
  - Batching `THREE.InstancedMesh` dla podłogi i ścian (4 draw calle zamiast >150), dynamiczna mapa cieni `1024×1024`, limit DPR `1.5`, pełne zwalnianie zasobów GPU i pauza animacji w nieaktywnej karcie przeglądarki.
  - Proceduralna synteza 4-wirnikowego drona w **Web Audio API** (uzbrajanie silników ESC, 4 lekko rozstrojone harmoniczne silników bezszczotkowych, szum strugi powietrza z modulacją śmigieł, asymetryczny dźwięk obrotu yaw, dźwięk magnesu, LiDAR-u, przekaźnika i alarm niskiej baterii LiPo) — nadal 0 plików MP3, jeden plik HTML.
  - **Kamera 3D z ograniczonym obrotem wokół osi Y oraz automatycznym dopasowaniem skali** (niezasłonięty widok 3D, telemetria i wyniki poza płótnem 3D).
- **Wybór języka programowania + tryb Bloczki (5 trybów w przeglądarce)**:
  - **Python** (`drone.move()`, `for i in range(...)`, `while`, `if/elif/else`, `def`, `print`)
  - **C** (`drone_move();`, `for (int i = 0; ...)`, `while`, `void/int`, `printf`)
  - **Java** (`public class Mission`, `drone.move();`, `System.out.println`)
  - **JavaScript** (`drone.move();`, `for`, `function`, `console.log`)
  - **Bloczki** — wizualny edytor klocków (przeciąganie lub klikanie z palety, zagnieżdżane pętle `Powtórz` / `Dopóki` i rozgałęzienia `Jeżeli / W przeciwnym razie`) z podświetlaniem aktywnego klocka w locie.
  - Live podpowiadanie komend (`drone.m` + `Tab`/`Enter`/`Ctrl+Space`), sprawdzanie składni w locie, tryb **Krok po kroku** i prędkość `1x`–`8x`.
- **5-rozdziałowa kampania (12 misji)** z systemem ocen **1–3 gwiazdek** (ukończenie / liczba kroków / zwięzłość kodu):
  1. Podstawy Lotu (ruch, obroty, paczki)
  2. Pętle i Wzorce
  3. Czujniki i Lasery (autonomiczna nawigacja, lasery na timerze, przełączniki i bramy)
  4. Funkcje i Energia (zarządzanie baterią, ładowarki, podwójne dostawy)
  5. Algorytmy i Mgła Wojny (labirynt w mgle sensorowej)
- **Logowanie (tylko login + hasło)**:
  - Działa lokalnie od razu w pliku HTML (hashowanie SHA-256 z solą + `localStorage` zapisujące postęp i kod dla każdego języka).
  - Zawiera wbudowane konto demo (`pilot` / `pilot123`).
  - Warstwa [`AuthStorageAdapter`](src/auth/storage.ts) jest przygotowana do prostego podpięcia pod Twój serwer API w kolejnym kroku.

## Szybkie uruchomienie lokalne (HTML bez instalacji)

Otwórz gotowy, samodzielny plik **[`DronGame.html`](DronGame.html)** bezpośrednio w przeglądarce (Chrome / Edge / Firefox) — wszystkie zasoby, silnik 3D i kompilatory języków są spakowane w jednym pliku HTML (działa nawet bez internetu).

## Rozwój projektu

```bash
npm install
npm run dev      # lokalny serwer developerski
npm test         # testy wszystkich 12 poziomów, 4 języków i logowania
npm run build    # buduje samodzielny plik dist/index.html
```
