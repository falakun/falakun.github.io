# Third-party notices

| Component | Version | Licence | Where | Credit |
|---|---|---|---|---|
| Astronomy Engine | 2.1.19, bundled and minified | MIT | `vendor/astronomy.min.js`; licence text in `vendor/astronomy.LICENSE.md` | Copyright (c) 2019-2023 Don Cross |
| satellite.js | 7.2.0 (io, propagation and transforms modules, bundled and minified) | MIT | `vendor/satellite.min.js`; licence text in `vendor/satellite.LICENSE.md` | Copyright (C) 2013 Shashwat Kandadai, UCSC Jack Baskin School of Engineering |
| Hipparcos stars to magnitude 6, with star names | via d3-celestial 0.7.35 | BSD-3-Clause (packaging); Hipparcos catalogue, ESA 1997 | `data/stars.json`; licence text in `vendor/d3-celestial.LICENSE.md` | Copyright (c) 2015 Olaf Frohn; ESA Hipparcos |
| HYG Database | 4.1 | CC BY-SA 4.0 | `data/near-stars.json` (subset: stars within 25 pc and to magnitude 6 within 400 pc); licence in `vendor/HYG.LICENSE.md` | Astronexus, HYG Database |
| Natural Earth land, 1:110m | 4.1.0, via world-atlas 2.0.2 (ISC) | Public domain | `data/land.json` | Made with Natural Earth |
| EGM96 geoid heights, 1 degree | NGA EGM96, sampled with egm96-universal 1.1.1 | MIT (egm96-universal); EGM96 is a US Government work | `data/geoid.png`; licence text in `vendor/egm96-universal.LICENSE.md` | Copyright (c) 2020 Nicolas Vanhoren; NGA |
| NOAA ETOPO1 global relief, 0.25 degree | via NOAA CoastWatch ERDDAP (etopo180) | Public domain (NOAA) | `data/relief/earth.png`, built by `tools/fetch-relief.py` | NOAA National Centers for Environmental Information |
| NASA LRO LOLA LDEM_4 and MGS MOLA MEGDR, 0.25 degree | NASA PDS Geosciences Node | Public domain (NASA) | `data/relief/moon.png`, `data/relief/mars.png`, built by `tools/fetch-terrain.py` | NASA LRO LOLA team; NASA MGS MOLA team |
| NASA Black Marble 2016, Earth at night, greyscale 0.1 degree | NASA Earth Observatory image record 144897, from Suomi NPP VIIRS | Public domain (NASA) | `data/night-lights.png` and `data/night-lights.json`, built by `tools/fetch-night-lights.py` (not in the repository until the Night lights workflow has run) | NASA Earth Observatory; NASA Goddard Space Flight Center |
| CelesTrak GP orbital elements | refreshed every six hours | Published by CelesTrak for public use; fetched no more than once every two hours per group | `data/sats-*.json` | Orbital data: CelesTrak |
| NASA GISTEMP v4 | via github.com/datasets/global-temp (CC BY 4.0 packaging) | US Government work | `data/impact.json` | NASA GISS |
| NOAA GML Mauna Loa CO2 | via github.com/datasets/co2-ppm | US Government work | `data/impact.json` | NOAA Global Monitoring Laboratory |
| WGMS Fluctuations of Glaciers | via github.com/datasets/glacier-mass-balance | Open access with citation | `data/impact.json` | WGMS (2026), doi:10.5904/wgms-fog-2026-02-10 |
| NOAA satellite altimetry sea level | via github.com/datasets/sea-level-rise (ODC-PDDL packaging) | US Government work | `data/impact.json` | NOAA Laboratory for Satellite Altimetry |
| IPCC AR6 WGI SPM Table SPM.1 | best estimates only | Cited facts | `data/impact.json` | IPCC (2021) |
