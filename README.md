# Mad Hornet: Resurrection

Wskrzeszona wersja gry [Mad Hornet Homecoming](https://github.com/primaveraa/mad-hornet-homecoming) (2017, Godot 2).
Oryginał nie uruchamia się w obecnym Godocie, więc gra została przeniesiona do przeglądarki: czysty HTML5 + JavaScript, bez zależności i bez budowania.

Jesteś szerszeniem. Unikaj rozpędzonych seicento i dezodorantów, które psikają w Ciebie gazem. Gra cały czas przyspiesza. Liczy się czas przetrwania.

## Jak uruchomić

Dowolna nowoczesna przeglądarka (Chrome, Firefox, Safari, Edge), na komputerze albo telefonie.

**Lokalnie** (potrzebny prosty serwer, bo przeglądarki blokują wczytywanie obrazków z `file://`):

```bash
python3 -m http.server 8000
```

Potem otwórz http://localhost:8000.

**Online:** włącz GitHub Pages (Settings → Pages → Source: *GitHub Actions*). Workflow `.github/workflows/pages.yml` publikuje grę po każdym pushu na `main`.

## Sterowanie

| Akcja | Klawiatura | Pad | Dotyk |
|---|---|---|---|
| Lot | WSAD / strzałki | lewa gałka | przeciągnij palcem (wirtualna gałka) |
| Turbo (x2) | Spacja / Shift | kwadrat / X | drugi palec na ekranie |
| Pauza | Esc | kółko / B | |
| Jeszcze raz | Spacja | krzyżyk / A | dotknij ekranu |
| Pełny ekran | F | | |

## Co zostało zrobione

- Tekstury wyciągnięte z binarnych plików `.tex` Godota 2 (w środku był WebP) i zapisane jako PNG/JPG w `assets/`.
- Logika z `scripts/*.gd` przeniesiona 1:1 do `game.js`: prędkości, przyspieszenie gry, częstotliwość pojawiania się wrogów, pozycje, skale i kształty kolizji ze scen `.tscn`.
- Drobne poprawki względem oryginału: wynik widoczny na ekranie końca gry, pauza zamiast zamykania gry pod Esc, sterowanie dotykiem, skalowanie do rozmiaru okna, auta znikają dopiero poza ekranem.

Licencja: MIT, jak w oryginale (`LICENSE.original`, © 2017 Primaveraa).
