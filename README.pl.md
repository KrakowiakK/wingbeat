# Wingbeat

**Płynne animacje SVG bez karty graficznej.** Rysujesz zwykłe SVG i dopisujesz `data-motion` i `data-move`. Silnik tnie rysunek na bitmapy, worker miesza kafle pikseli jądrem WebAssembly SIMD, a na ekran trafia tylko to, co się zmieniło. Bez zależności i bez budowania.

[Strona z pokazem na żywo](https://wingbeat.krakowiak.eu) · [Przewodnik (po angielsku)](docs/guide.md) · [Wingbeat UI (po angielsku)](docs/ui.md) · [Jak to działa (po angielsku)](docs/internals.md) · [Przykłady](examples/) · [English](README.md)

![Łódź z powiewającą flagą na morzu w świetle księżyca: jeden z przykładów](docs/preview.png)

```html
<link rel="stylesheet" href="/wingbeat/motion.css">
<script type="module" src="/wingbeat/wingbeat.js"></script>

<svg data-motion viewBox="0 0 400 300">
    <rect width="400" height="300" fill="#0c1530"/>
    <circle cx="300" cy="80" r="34" fill="#f3d9ae"/>
    <g data-move="float" data-by="9">
        <path data-move="sway" data-origin="200 215" d="M150 200h100l-18 26h-64zM196 201v-66l44 60z" fill="#d9634c"/>
    </g>
    <rect data-move="water" y="220" width="400" height="80" fill="#0a1a30"/>
</svg>
```

## Po co

Gdy coś się rusza w SVG, przeglądarka co klatkę rysuje to miejsce od nowa, razem ze wszystkim, co w nim leży: innymi kształtami, gradientami, filtrami. Z kartą graficzną często tego nie widać. Bez niej (maszyna wirtualna, pulpit zdalny, zablokowany sterownik, stary laptop) strona, na której dużo się rusza, potrafi przycinać. Wingbeat powstał przede wszystkim na taki przypadek:

- **Pracuje poza głównym wątkiem**, więc skrypty strony nie zatrzymują ruchu.
- **Maluje tylko to, co się zmieniło**, a śpi, gdy nic się nie zmienia, gdy rysunku nie widać i gdy karta jest ukryta.
- **SVG zostaje na stronie.** Bez JS, na wydruku i po błędzie to zwykły, nieruchomy rysunek. Czytniki ekranu czytają jego tekst, a kliknięcia i fokus działają.
- **Szanuje `prefers-reduced-motion`**: rysunek stoi na wybranej przez ciebie klatce.
- **Dopasowuje się**: gdy sprzęt nie nadąża, stopniowo obniża gęstość i liczbę klatek, a potem wraca, gdy może.

**Kiedy wystarczy zwykły CSS.** Gdy rusza się jedna mała rzecz albo wszyscy odwiedzający mają kartę graficzną, animacja `transform` w CSS niczego nie pobiera i bywa równie tania. Wingbeat jest do rysunków, w których rusza się dużo albo duże powierzchnie, i ma swoją cenę: [pobieranie](#rozmiar) i [pamięć na bitmapy](docs/internals.md#memory).

## Co potrafi

- **Ruchy:** `float`, `sway`, `spin`, `pulse`, `glow`, `blink`, `orbit`, `path`, `follow` (patrzy za kursorem), `wave`, `particles`, `burst`, `frames`.
- **Własne klatki kluczowe** w pętli, na sygnał albo prowadzone przewijaniem: `data-keys="0 y:40 alpha:0 back; 100"`.
- **Linie, które rysują się same**, napisy wchodzące litera po literze, wejścia, gdy rysunek pojawia się na ekranie, stany.
- **Kształty, które przechodzą jeden w drugi:** `shape:#star` w klatce kluczowej, także gdy oba kontury mają różne polecenia.
- **Ruch prowadzony liczbą** ze skryptu: `data-lead="volume"` i `lead(svg, { volume: .4 })`, miękko albo razem z palcem. Do suwaków, wskaźników i liczników.
- **Szklana soczewka**, która wygina obraz pod sobą, także to, co się tam rusza. Dodatek w osobnym pliku.
- **Efekty specjalne**, wszystkie na procesorze: płynący gradient, woda z odbiciem, zorza, mgła, obracająca się planeta, rój punktów, płyn mieszany kursorem, oświetlony relief, płatek śniegu, który rośnie komórka po komórce.
- **Małe API:** `play`, `pause`, `seek`, `lead`, `refresh`, `addMove` i kilka innych.

[Przewodnik](docs/guide.md) opisuje każdy atrybut i funkcję i ma przepisy gotowe do wklejenia.

## Wingbeat UI

Siedem gotowych elementów na stronę: przycisk „kopiuj”, pokrętło, soczewka na zdjęciu, serduszko, rząd linków z wędrującym znacznikiem, przycisk odtwarzania i suwak w kształcie fali dźwiękowej. Piszesz zwykły HTML i dopisujesz `data-ui`.

![Siedem elementów: szkło nad mapą morską, pokrętło ustawione na 68, serduszko, przycisk odtwarzania, przycisk „kopiuj” pod fragmentem kodu, rząd trzech opcji i fala dźwięku](docs/ui.png)

```html
<link rel="stylesheet" href="/wingbeat/ui/ui.css">
<script type="module" src="/wingbeat/ui/ui.js"></script>

<button type="button" data-ui="copy" data-text="npm run build"><span>Kopiuj polecenie</span></button>
```

- **To osobny dodatek.** Leży w `dist/ui`, a strona, która go nie wczytuje, nic więcej nie pobiera. Kto go wczyta, pobiera pliki tych elementów, które ma na stronie, i silnik, jeśli któryś z nich go potrzebuje: [ile to jest](docs/ui.md#what-a-page-downloads).
- **Pod spodem zostaje prawdziwa kontrolka**: `<button>`, `<input>` albo link, ze swoją wartością, nazwą, fokusem, obsługą klawiatury i zdarzeniami. W formularzu działa tak jak zawsze, a czytnik ekranu trafia na nią, nie na nasz rysunek.
- **Trzy z nich nie używają silnika.** Znacznik, przycisk odtwarzania i suwak dźwięku zbudowaliśmy na oba sposoby i zmierzyliśmy: zwykły CSS potrzebował mniej pracy albo mniej pamięci, więc są zrobione w CSS. Przełącznika w zestawie nie ma wcale, bo wystarczy na niego siedem linii CSS: [są w dokumentacji](docs/ui.md#what-is-not-in-the-set).

Teksty elementów zmieniasz atrybutami, na przykład `data-done="Skopiowano" data-fail="Nie udało się"`. [Opis całej siódemki](docs/ui.md) jest po angielsku. Żeby zobaczyć je w ruchu, puść `npm run serve` i otwórz [examples/ui](examples/ui/).

## Instalacja

Pobierz kod źródłowy [najnowszego wydania](https://github.com/KrakowiakK/wingbeat/releases/latest) albo sklonuj repozytorium, skopiuj katalog [`dist`](dist/) na swoją stronę, na przykład jako `/wingbeat/`, i dodaj dwie pierwsze linie przykładu powyżej. To wszystko: każde `<svg data-motion>` na stronie rusza samo. Żeby najpierw się rozejrzeć, puść w repozytorium `npm run serve` i otwórz [przykłady](examples/).

- Trzymaj pliki razem i podawaj je z tej samej domeny co stronę. Przeglądarka nie uruchomi workera z innej domeny, więc z CDN-u wszystko maluje się w głównym wątku.
- `<link>` nie jest konieczny: `wingbeat.js` ma w sobie te same style. Dzięki niemu rysunek z wejściem nie mignie, zanim przyjdzie skrypt.
- Z bundlerem albo frameworkiem podawaj ten katalog jako pliki statyczne, zamiast go pakować: [jak to zrobić](docs/guide.md#using-with-bundlers-and-frameworks).
- Przy Content-Security-Policy potrzebne jest `'wasm-unsafe-eval'` i kilka innych wpisów: [lista](docs/guide.md#content-security-policy).

Sterowanie ze skryptu:

```js
import { play, pause } from '/wingbeat/wingbeat.js';

const svg = document.querySelector('svg[data-motion]');
svg.addEventListener('click', () => play(svg, 'hop')); // rusza elementy z data-cue="hop"
document.querySelector('#stop').addEventListener('click', () => pause());
```

## Rozmiar

Każdy efekt pobiera się tylko wtedy, gdy rysunek go używa.

<!-- numbers:size-pl -->
| Czego używają rysunki na stronie | Do pobrania, gzip |
|---|---:|
| Ruchy | 70,8 kB |
| … i `data-draw` | 73,4 kB |
| … i `shape:` | 86,6 kB |
| … i `water` | 74,1 kB |
| … i `mesh` | 79,5 kB |
| … i soczewka `lens` | 78,6 kB |
| Wszystko | 123,0 kB |
| Ruchy, gdy każdy rysunek ma `data-motion="canvas"` | 52,6 kB |
<!-- /numbers:size-pl -->

Zmierzone na `dist` poleceniem `npm run numbers`, każdy plik osobno, gzip na poziomie 9. Komentarze są usunięte, nazwy nie są skracane. Wingbeat UI ma [własną tabelę](docs/ui.md#what-a-page-downloads).

## Porównanie wydajności

Siedem scen, każda zbudowana własnymi środkami danej biblioteki, w Chrome 159 i Firefoksie 162 bez karty graficznej, na MacBooku z M4 Max. Sześć z nich zmierzono 2026-12-30 z Wingbeat 0.1.0, siódmą, zmianę kształtu, 2026-12-31 z wersją 0.3.0. Pomiar przeprowadził autor Wingbeat. Skrypty, ustawienia każdej biblioteki i każda pojedyncza wizyta są w [`bench/`](bench/).

- **Gdzie wygrywa.** Sześć scen, dwie przeglądarki i dwie gęstości ekranu dają 24 porównania. W 20 z nich Wingbeat wykonał najmniej pracy, a w 14 był pierwszy w każdej z pięciu serii. Różnica jest największa, gdy przesuwa się cały obraz (następny w kolejności potrzebował 1,6 do 3,2 raza więcej) i gdy rysuje się kreska (1,6 do 2,3 raza).
- **Gdzie przegrywa.** Gdy prawie nic się nie rusza, CSS wykonał w Chrome o około jedną czwartą mniej pracy. W tłumie w Chrome na ekranie 1× PixiJS jest o kilka procent tańszy, postać w Firefoksie na ekranie 2× to remis z CSS. Na ekranie 1× postać wyprzedza CSS tylko o 6%. CSS i Lottie szybciej pokazują pierwszą klatkę ruchu, CSS zajmuje dużo mniej pamięci (Wingbeat w większości scen potrzebuje jej najwięcej ze wszystkich, do 300 MB w Firefoksie na ekranie 2×).
- **Zmiana kształtu doszła później.** Wingbeat umie ją dopiero od wersji 0.3.0, więc tę scenę zmierzono innego dnia, wszystkich dziewięciu uczestników razem. Jej wiersze można porównywać tylko ze sobą. Wingbeat wykonał najmniej pracy we wszystkich 4 porównaniach, w każdej z pięciu serii; najtańszy z pozostałych potrzebował od 2,1 do 3,3 raza tyle co on ([szczegóły](bench/README.md#the-scene-morph-measured-on-its-own)).

<!-- numbers:benchmarks-pl -->
**Chrome, 1×**

| Scena | Wingbeat | CSS, warstwy | CSS, jedno SVG | Lottie, SVG | Lottie, canvas | dotLottie | Skottie | PixiJS, canvas | Rive |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Postać | **489** | 562 | 518 | 948 | 652\* | 655\* | 1004\* | 549 | 668\* |
| Tłum | 652 | 723 | 665 | 1355 | 1090 | 713 | 3771 | **649** | 1003 |
| Duże kształty | **663** | 869 | 872 | 1473 | 1266 | 1139 | 4027† | 813 | 1258 |
| Prawie nieruchoma | 172 | **127** | 129 | 318 | 227\* | 211\* | 278\* | 257\* | 194\* |
| Rysowana kreska | **292** | 948 | 984 | 728 | 632 | 713 | 2101 | 544 | 679 |
| Panorama | **473** | 1143 | 1130 | 1562 | 1381 | 846 | 4031† | 1024 | 1410 |
| Zmiana kształtu‡ | **270** | 792 | 879 | 798 | 737 | 639 | 2682 | 629 | 752 |

Miliony cykli procesora na sekundę ponad tę samą stronę bez ruchu, mediana z pięciu serii. Mniej znaczy lepiej, najmniejsza liczba jest pogrubiona. \* z nieruchomym tłem wydzielonym ręcznie. † na ekran trafiało mniej niż 57 klatek na sekundę. ‡ dodane później: zmierzone 2026-12-31 z Wingbeat 0.3.0, wszyscy uczestnicy razem. Pozostałe sceny są z 2026-12-30, z Wingbeat 0.1.0.

<details><summary>Pozostałe trzy tabele: Chrome przy gęstości 2×, Firefox przy 1× i 2×</summary>

**Chrome, 2×**

| Scena | Wingbeat | CSS, warstwy | CSS, jedno SVG | Lottie, SVG | Lottie, canvas | dotLottie | Skottie | PixiJS, canvas | Rive |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Postać | **563** | 824 | 885 | 1463 | 998\* | 971\* | 3491\* | 1032\* | 971\* |
| Tłum | **1263** | 1714 | 1794 | 3486 | 3231 | 2054 | 4067† | 1611 | 3082 |
| Duże kształty | **1461** | 3183 | 4442 | 5002 | 4314† | 3751 | 4025† | 2816 | 4322† |
| Prawie nieruchoma | 181 | **140** | 226 | 358 | 284\* | 176\* | 295\* | 243\* | 313\* |
| Rysowana kreska | **525** | 1861 | 1874 | 1476 | 1991 | 1919 | 4079† | 821 | 2022 |
| Panorama | **846** | 3995† | 4032 | 5139 | 4302† | 2706 | 4024† | 3784 | 4315† |
| Zmiana kształtu‡ | **600** | 2075 | 2132 | 2129 | 2447 | 2078 | 4015† | 1969 | 2519 |

**Firefox, 1×**

| Scena | Wingbeat | CSS, warstwy | CSS, jedno SVG | Lottie, SVG | Lottie, canvas | dotLottie | Skottie | PixiJS, canvas | Rive |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Postać | **496** | 605 | 526 | 1226 | 866\* | 638\* | 1345\* | 817\* | 782\* |
| Tłum | **884** | 1146 | 1086 | 2019 | 1120 | 1048 | 4098† | 1006 | 1038 |
| Duże kształty | **972** | 1085 | 4296† | 2053† | 1119 | 1334 | 4046† | 1046 | 1090 |
| Prawie nieruchoma | **155** | 172 | 337 | 1270 | 393\* | 176\* | 395\* | 523\* | 554\* |
| Rysowana kreska | **363** | 1626 | 1502† | 1468 | 971 | 1096 | 3579† | 829 | 939 |
| Panorama | **598** | 985 | 3170 | 2101 | 1163 | 1212 | 4072† | 1026 | 1186 |
| Zmiana kształtu‡ | **423** | 953 | 872 | 1406 | 892 | 1026 | 3921† | 936 | 979 |

**Firefox, 2×**

| Scena | Wingbeat | CSS, warstwy | CSS, jedno SVG | Lottie, SVG | Lottie, canvas | dotLottie | Skottie | PixiJS, canvas | Rive |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Postać | 984 | **981** | 1020 | 3011 | 1649\* | 1067\* | 4595\* | 1416 | 1549\* |
| Tłum | **1159** | 2102 | 1446 | 4431 | 3216 | 3250 | 4044† | 1865 | 3068 |
| Duże kształty | **1392** | 2820 | 4128† | 4784 | 3979 | 4229† | 3985† | 2714 | 3957 |
| Prawie nieruchoma | **210** | 217 | 570 | 1975 | 857\* | 278\* | 1360\* | 1187\* | 1181\* |
| Rysowana kreska | **888** | 3628 | 3134 | 2684 | 1778 | 3116 | 4141† | 1410 | 1815 |
| Panorama | **1033** | 2149 | 4113† | 5121 | 3941 | 4190 | 4019† | 3191 | 3973 |
| Zmiana kształtu‡ | **842** | 2053 | 1812 | 3252 | 2041 | 3490 | 4031† | 2394 | 2181 |

</details>

| Postać, gęstość 1×, Chrome | Do pobrania, gzip | Pierwsza klatka ruchu | Pamięć | Główny wątek |
|---|---:|---:|---:|---:|
| Wingbeat 0.1.0 | 69 kB | 182 ms | 38 MB | 4 ms/s |
| CSS on HTML layers | 3 kB | 55 ms | 4 MB | 4 ms/s |
| CSS inside one SVG | 2 kB | 52 ms | 0 MB | 3 ms/s |
| Lottie, SVG 5.13.0 | 51 kB | 145 ms | 32 MB | 50 ms/s |
| Lottie, canvas 5.13.0 | 59 kB | 155 ms | 16 MB | 156 ms/s |
| dotLottie 0.86.0 | 533 kB | 554 ms | 25 MB | 9 ms/s |
| Skottie 0.42.0 | 3332 kB | 2934 ms | 35 MB | 286 ms/s |
| PixiJS, canvas 8.24.0 | 187 kB | 315 ms | 33 MB | 189 ms/s |
| Rive 2.61.0 | 1076 kB | 1010 ms | 33 MB | 155 ms/s |
<!-- /numbers:benchmarks-pl -->

O czym pamiętać: przeglądarki pracowały bez okna, na jednym szybkim Macu, który tej nocy robił też inne rzeczy. PixiJS używał malarza canvas, który jego autorzy traktują jako zapasowy; główny potrzebuje karty graficznej. Nasza strona testowa kazała też PixiJS robić w tłumie zbędne obliczenia: jest tam o 3 do 5% tańszy, niż pokazują tabele ([szczegóły](bench/README.md#the-race-of-2026-12-30)). Wingbeat pomija przesunięcia mniejsze niż 0,1 piksela, pozostali nie. Pamięć różni się między wizytami o 20 do 40 MB.

## Przeglądarki

Silnik potrzebuje `OffscreenCanvas`, workerów z modułami, `import.meta.resolve` i WebAssembly SIMD. Wszystko to mają Chrome i Edge od wersji 105, Firefox od 114 i Safari od 16.4, ale sprawdzone są tylko wersje aktualne. Gdy czegoś brakuje, maluje w głównym wątku albo na zwykłym canvasie, a bez JS zostaje SVG.

Testy działają w Chrome, Firefoksie i WebKicie z Playwrighta. **Nie sprawdzono jeszcze** Safari na Macu i iPhonie ani naprawdę słabego laptopa i telefonu. Pozostałe [ograniczenia](docs/guide.md#limitations) są w przewodniku. Najważniejsze: pomija `<animate>`, `shape:` zmienia tylko pojedyncze kształty, a nie napisy czy grupy, a efekty specjalne wymagają tła zakrywającego cały rysunek.

## Praca nad kodem

```bash
npm test               # testy działające w Node, niczego nie trzeba instalować
npm run test:chrome    # ten sam silnik w Chrome bez okna i bez karty; też :firefox i :webkit
npm run build          # src -> dist
npm run serve          # http://localhost:8080/examples/
```

Zmiany w kolejnych wersjach opisuje [CHANGELOG.md](CHANGELOG.md), a zasady pracy [CONTRIBUTING.md](CONTRIBUTING.md) (oba po angielsku).

## Licencja

[MIT](LICENSE) © 2026 [Kris Krakowiak](https://krakowiak.eu). Krój pisma używany w testach, mały wycinek Rubika, ma [własną licencję](tests/fonts-LICENSE.txt).
