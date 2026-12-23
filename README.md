# Falakun · فلك: open data jobs

**Falakun has moved to [rushdun.pages.dev/falakun/](https://rushdun.pages.dev/falakun/).** It is now part of Rushdun, and its code lives with Rushdun. Old links to falakun.github.io and falakun.pages.dev forward to the same path, query and hash there.

This repository keeps Falakun's open data jobs and the data they publish in `data/`. Rushdun fetches the newest `data/` folder each time it deploys (on every change and every day at 06:50 UTC), so a data commit here goes live within a day and starts no deploy of its own.

## Jobs

| Workflow | What it builds | When |
|---|---|---|
| `.github/workflows/weather.yml` | `data/weather/`: the latest NOAA GFS run as small PNG grids (`tools/fetch-gfs.py`) | every six hours |
| `.github/workflows/orbital-data.yml` | `data/sats-*.json`: CelesTrak orbital elements for navigation, Starlink and the stations (`tools/fetch-sats.js`, with the row format in `js/sats-format.js`) | every six hours |
| `.github/workflows/earth-data.yml` | `data/impact.json`: the Earth care series from the github.com/datasets packages (`tools/build-impact.js`) | monthly |
| `.github/workflows/relief.yml` | `data/relief/earth.png` from NOAA NCEI ETOPO 2022 (`tools/relief/`, Node), and `moon.png` and `mars.png` from NASA LOLA and MOLA (`tools/fetch-terrain.py`) | on request, or when a builder changes |
| `.github/workflows/night-lights.yml` | `data/night-lights.png` from NASA's Black Marble 2016 (`tools/fetch-night-lights.py`) | on request, or when the tool changes |

The jobs commit with the workflow's own token. Their tests (`node --test tests/*.test.js`) check the satellite row format and groups, the relief builder's averaging and PNG writer, the files in `data/` and the forward pages. Sources, licences and credits for the data are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), with licence texts in `licences/`.

## Forward pages

`index.html` and `404.html` send every visit to the same path, query and hash under https://rushdun.pages.dev/falakun/ (noindex, with a canonical link and a refresh for browsers without scripts).

## Cite

Abdul, Hashim. (2026). Falakun: An interactive world-and-beyond simulator [Computer software]. https://rushdun.pages.dev/falakun/

## Licence

Copyright (c) 2026 Hashim Abdul. All rights reserved. The tools and pages in this repository are proprietary; see [LICENSE](LICENSE). The data keeps the licence of its source, named in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
