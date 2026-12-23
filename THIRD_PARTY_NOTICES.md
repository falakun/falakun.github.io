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
| three.js | r187 (npm three 0.187.0): minified bundles of build/three.module.js and examples/jsm/loaders/GLTFLoader.js (with the BufferGeometryUtils functions it uses), as vendored in Rushdun | MIT | `vendor/three/three.module.min.js`, `vendor/three/addons/GLTFLoader.min.js`; licence text in `vendor/three.LICENSE.md`. Loaded only when a spacecraft model is first shown | Copyright © 2010-2026 three.js authors |
| meshoptimizer decoder | 1.1, as shipped in three r187 examples/jsm/libs/meshopt_decoder.module.js | MIT | `vendor/three/addons/meshopt_decoder.min.js`; licence text in `vendor/meshoptimizer.LICENSE.md`. Loaded with three.js | Copyright (c) 2016-2026 Arseny Kapoulkine |
| NASA 3D Resources spacecraft and aircraft models | github.com/nasa/NASA-3D-Resources at commit 11ebb4ee043715aefbba6aeec8a61746fad67fa7, reduced and compressed by `tools/models/build-models.js` | Public domain (NASA); NASA describes them as "free and without copyright", and the repository metadata names the NASA Open Source Agreement 1.3 | `assets/models/*.glb` (all but `flatsat.glb`); each model's source file, download URL and sha256 in `assets/models/index.json`. NASA insignia and the EVA emblem were painted out of the astronaut's texture, and the NASA insignia out of the Global Hawk's; no NASA logo is kept, and no NASA endorsement is implied | NASA |
| adsb.lol aircraft positions | live, `https://api.adsb.lol/v2/point/{lat}/{lon}/{nm}`, readsb JSON | Open Database License (ODbL) 1.0 | Not stored in the repository: fetched by the visitor's browser straight from api.adsb.lol (no proxy, no key, no cookies, no referrer) only while the Aircraft layer is on, the Earth fills the view and the tab is visible; at most one request every 30 seconds and no more than 450 a day per browser (`js/live.js`). Military, PIA, LADD, non-ICAO and US military-block aircraft are dropped before drawing | Aircraft positions: adsb.lol contributors, ODbL |
| USGS earthquake summary feed | live, `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson` (magnitude 2.5 and above, past day) | Public domain (US Government work) | Not stored in the repository: fetched by the visitor's browser straight from the USGS only while the Earthquakes layer is on and the tab is visible, every five minutes (`js/live.js`) | Earthquakes: USGS |
| CelesTrak GP orbital elements | refreshed every six hours | Published by CelesTrak for public use; fetched no more than once every two hours per group | `data/sats-*.json` | Orbital data: CelesTrak |
| NASA GISTEMP v4 | via github.com/datasets/global-temp (CC BY 4.0 packaging) | US Government work | `data/impact.json` | NASA GISS |
| NOAA GML Mauna Loa CO2 | via github.com/datasets/co2-ppm | US Government work | `data/impact.json` | NOAA Global Monitoring Laboratory |
| WGMS Fluctuations of Glaciers | via github.com/datasets/glacier-mass-balance | Open access with citation | `data/impact.json` | WGMS (2026), doi:10.5904/wgms-fog-2026-02-10 |
| NOAA satellite altimetry sea level | via github.com/datasets/sea-level-rise (ODC-PDDL packaging) | US Government work | `data/impact.json` | NOAA Laboratory for Satellite Altimetry |
| IPCC AR6 WGI SPM Table SPM.1 | best estimates only | Cited facts | `data/impact.json` | IPCC (2021) |

## Spacecraft and aircraft models

Built by `tools/models/build-models.js` (Node; `cd tools/models && npm ci && node build-models.js <NASA-3D-Resources checkout>`), which checks each source file's sha256 before building. Sizes and triangle counts are of the files in `assets/models/`.

| Model | File | Source in NASA 3D Resources | Source sha256 | Triangles | Size |
|---|---|---|---|---|---|
| International Space Station | `iss.glb` | `International Space Station (ISS) (A)/International Space Station (ISS) (A).glb` | `70d0619a69312a45…` | 6,642 | 28 KB |
| Hubble Space Telescope | `hubble.glb` | `Hubble Space Telescope (A)/Hubble Space Telescope (A).glb` | `e5ba4de15c7d359a…` | 7,672 | 105 KB |
| James Webb Space Telescope | `jwst.glb` | `James Webb Space Telescope (B)/James Webb Space Telescope (B).glb` | `4958e61e5a564f2e…` | 30,002 | 138 KB |
| Generic navigation satellite (illustration) | `navsat.glb` | `Satellite Kit/Satellite Kit body 2.glb`, `Satellite Kit/Satellite Kit wings 2.glb`, `Satellite Kit/Satellite Kit radio 1.glb` | `175936434483f7b4…`, `b4b6d84ad0356a83…`, `9b09e045fa455de3…` | 2,316 | 14 KB |
| Tracking and Data Relay Satellite | `tdrs.glb` | `Tracking and Data Relay Satellites (TDRS) (A)/Tracking and Data Relay Satellites (TDRS) (A).glb` | `036819499929c391…` | 2,964 | 21 KB |
| Flat-panel broadband satellite (illustration) | `flatsat.glb` | none: drawn for Falakun from boxes (part of Falakun, see LICENSE) |  | 156 | 4 KB |
| Gemini spacecraft | `gemini.glb` | `Gemini/Gemini.glb` | `e580e90ac2eb13d0…` | 19,639 | 136 KB |
| Saturn V | `saturn-v.glb` | `Saturn V/Saturn V.glb` | `6c44497bce54ee0b…` | 17,508 | 87 KB |
| Apollo Lunar Module | `apollo-lm.glb` | `Apollo Lunar Module/Apollo Lunar Module.glb` | `379101dfcee39926…` | 24,551 | 113 KB |
| Opportunity rover | `opportunity.glb` | `Mars Exploration Rover - Opportunity (MER-B)/Mars Exploration Rover - Opportunity (MER-B).glb` | `95c852efb385b55b…` | 3,845 | 21 KB |
| Astronaut in a spacesuit | `astronaut.glb` | `Astronaut/Astronaut.glb` | `d18c141410542b93…` | 6,381 | 42 KB |
| Global Hawk (aircraft; NASA insignia painted out) | `global-hawk.glb` | `Global Hawk/Global Hawk.glb` | `75b62cc2fa101fc5…` | 18,560 | 101 KB |

Full sha256 sums of both the sources and the built files are in `assets/models/index.json`. Source files are fetched from `https://raw.githubusercontent.com/nasa/NASA-3D-Resources/<commit>/<path>`.
