# DronLab — 3D Gra Programistyczna

Interaktywne laboratorium 3D w przeglądarce, w którym programujesz autonomicznego drona w wybranym języku programowania (**Python**, **C**, **Java** lub **JavaScript**) w 5-rozdziałowej kampanii (12 misji).

## Najważniejsze funkcje

- **Model 3D drona i dzienna komora testowa (Three.js + PBR)**:
  - Szczegółowy proceduralny model 3D drona z kręcącymi się śmigłami, kamerą optyczną ze stożkiem światła, magnesem ładunkowym i realistycznym przechyłem podczas lotu i zakrętów.
  - **Kamera 3D z ograniczonym obrotem wokół osi Y oraz automatycznym dopasowaniem skali** (cała plansza skaluje się proporcjonalnie do szerokości i wysokości okna, a pasek telemetrii i wyników nigdy nie zasłania sceny 3D).
  - **Proceduralny dźwięk (Web Audio API)** — syntezowany na żywo szum śmigieł oraz dźwięki akcji (ładowanie, skaner, magnes, przełącznik, laser, wygrana) bez żadnych plików MP3, z przyciskiem `Dźwięk: Wł./Wył.` na górnym pasku.
  - Animowane elementy areny: pulsujące bramki laserowe, otwierane bramy energetyczne z przewodami zasilającymi, stacje ładowania, lewitujące paczki i mgła wojny (Fog of War).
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
