# Kielikoulu

Oma Duolingo-tyylinen kielisovellus (saksa, englanti, italia). Ei rakennusvaihetta, ei API-avainta.

## Arkkitehtuuri
- `content/*.md`: sanalistat markdown-taulukoina (sama muoto kuin projektin saksa-lista). Selain lukee ne suoraan.
- `content/languages.json`: kielet, puheäänen kielikoodit ja erikoismerkkinäppäimet.
- `js/core.js`: logiikka ilman käyttöliittymää (jäsennys, vastausten tarkistus, kertausväli, istunnon valinta). Testattu.
- `js/app.js`: käyttöliittymä. Edistyminen tallentuu selaimen localStorageen (`kielikoulu.v1`).
- `sw.js` + `manifest.webmanifest`: asennettavuus ja offline-tuki.

## Sisällön päivitys
Muokkaa `content/<kieli>.md`. Osiot: tavallinen otsikko = sanakortit, `## Lauseet` = lauseen rakennus, otsikko jossa "virheet" tai "kuvioita" = muistilista. `(!)` suomenkielisen sanan perässä = vaikea sana. Kolmas sarake `Perfekti` tekee kaksi korttia, `Esimerkki` tai muu = huomautus.

## Käyttö
Paikallisesti: `python3 -m http.server 8000` ja avaa http://localhost:8000.
Puhelimeen: julkaise kansio esim. GitHub Pagesiin (Settings > Pages) ja valitse selaimessa "Lisää aloitusnäyttöön".

## Testit
`node tests/core.test.js` ja (puppeteer-core + Chrome) `node tests/ui.test.js`.
