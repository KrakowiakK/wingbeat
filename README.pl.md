# Wingbeat

**Płynne animacje SVG bez karty graficznej.** Rysujesz zwykłe SVG i dopisujesz `data-motion` i `data-move`. Silnik tnie rysunek na bitmapy, worker miesza kafle pikseli jądrem WebAssembly SIMD, a na ekran trafia tylko to, co się zmieniło. Bez zależności i bez budowania.

[Strona z pokazem na żywo](https://wingbeat.krakowiak.eu) · [Przewodnik (po angielsku)](docs/guide.md) · [Jak to działa (po angielsku)](docs/internals.md) · [Przykłady](examples/) · [English](README.md)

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
- **Efekty specjalne**, wszystkie na procesorze: płynący gradient, woda z odbiciem, zorza, mgła, obracająca się planeta, rój punktów, płyn mieszany kursorem, oświetlony relief.
- **Małe API:** `play`, `pause`, `seek`, `refresh`, `addMove` i kilka innych.

[Przewodnik](docs/guide.md) opisuje każdy atrybut i funkcję i ma przepisy gotowe do wklejenia.

## Instalacja

[Pobierz repozytorium](https://github.com/KrakowiakK/wingbeat/archive/refs/heads/main.zip) albo je sklonuj, skopiuj katalog [`dist`](dist/) na swoją stronę, na przykład jako `/wingbeat/`, i dodaj dwie pierwsze linie przykładu powyżej. To wszystko: każde `<svg data-motion>` na stronie rusza samo. Żeby najpierw się rozejrzeć, puść w repozytorium `npm run serve` i otwórz [przykłady](examples/).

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
| Ruchy | 66,3 kB |
| … i `data-draw` | 68,9 kB |
| … i `water` | 69,7 kB |
| … i `mesh` | 75,4 kB |
| Wszystko | 97,7 kB |
| Ruchy, gdy każdy rysunek ma `data-motion="canvas"` | 47,9 kB |
<!-- /numbers:size-pl -->

Zmierzone na `dist` poleceniem `npm run numbers`, każdy plik osobno, gzip na poziomie 9. Komentarze są usunięte, nazwy nie są skracane.

## Porównanie wydajności

<!-- numbers:benchmarks-pl -->
> Jeszcze nie zmierzone w ostatecznych warunkach. Tabela pojawi się tutaj, gdy wyniki trafią do `docs/benchmarks.json`.
<!-- /numbers:benchmarks-pl -->

## Przeglądarki

Silnik potrzebuje `OffscreenCanvas`, workerów z modułami, `import.meta.resolve` i WebAssembly SIMD. Wszystko to mają Chrome i Edge od wersji 105, Firefox od 114 i Safari od 16.4, ale sprawdzone są tylko wersje aktualne. Gdy czegoś brakuje, maluje w głównym wątku albo na zwykłym canvasie, a bez JS zostaje SVG.

Testy działają w Chrome, Firefoksie i WebKicie z Playwrighta. **Nie sprawdzono jeszcze** Safari na Macu i iPhonie ani naprawdę słabego laptopa i telefonu. Pozostałe [ograniczenia](docs/guide.md#limitations) są w przewodniku. Najważniejsze: nie zmienia jednego kształtu w drugi, pomija `<animate>`, a efekty specjalne wymagają tła zakrywającego cały rysunek.

## Praca nad kodem

```bash
npm test               # testy działające w Node, niczego nie trzeba instalować
npm run test:chrome    # ten sam silnik w Chrome bez okna i bez karty; też :firefox i :webkit
npm run build          # src -> dist
npm run serve          # http://localhost:8080/examples/
```

Zasady są w [CONTRIBUTING.md](CONTRIBUTING.md) (po angielsku).

## Licencja

[MIT](LICENSE) © 2026 [Kris Krakowiak](https://krakowiak.eu). Krój pisma używany w testach, mały wycinek Rubika, ma [własną licencję](tests/fonts-LICENSE.txt).
