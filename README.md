<p align="center">
  <img src="assets/brand/mark.svg" width="112" height="112" alt="Falakun mark">
</p>

<h1 align="center">Falakun · فلك</h1>

<p align="center"><strong>A live planetarium from real data: the sky, the Solar System, Earth and the Milky Way.</strong></p>

<p align="center">
  <a href="https://falakun.pages.dev/">falakun.pages.dev</a> · <code>falakun/falakun.github.io</code> · Proprietary
</p>

---

## What it does

- **Space.** The Milky Way, nearby stars, the Solar System, the Earth and Moon, and the Earth with its satellites, positioned live in the browser on one clock that can run back to 1850 and forward to 2100.
- **Sky.** The sky from a place on Earth, with stars, planets and the Moon.
- **Light planner.** Sunrise, sunset, golden hour, the Hijri date, prayer times and the qibla for a place, with CSV and calendar exports.
- **Fly.** A rocket game with five missions, loaded only when it is opened.
- **Spacecraft and aircraft in 3D.** Twelve small models (the ISS, Hubble, Webb, navigation, relay and flat-panel satellites, Gemini, Saturn V, the Apollo Lunar Module, Opportunity, an astronaut and NASA's Global Hawk aircraft), mostly from NASA 3D Resources. Selecting the ISS, Hubble or a navigation satellite shows its model turning in the info card; 3D models, at the foot of the Layers panel, opens them all; Fly's start sheet shows Saturn V. three.js and the models load only when one is first shown.
- **Live data layers.** Off until turned on in Layers > Live data. *Aircraft (live)* shows aircraft within 250 nautical miles of the point under the middle of the view, from adsb.lol, once you zoom in until the Earth fills the screen and the clock is at the live time; each is an airliner outline turned to its track and coloured by height, and tapping one shows its callsign, type, height and speed. *Earthquakes, past day* marks magnitude 2.5 and larger earthquakes from the USGS, sized by magnitude, with a link to each USGS event page. Your browser asks those services directly, only while a layer is on and the tab is open. See [docs/LIVE-DATA.md](docs/LIVE-DATA.md).
- **Data.** Satellite orbits (navigation, Starlink, and the ISS, Tiangong and Hubble; each group has its own switch under Layers > Satellites) and Earth care series refreshed by scheduled workflows; a star's classical names and the day's Hijri date, prayer times and qibla fetched one item at a time from the private Falakun data service.

## Layout

The Falakun live view, served at https://falakun.pages.dev/ (the old address https://falakun.github.io/ forwards there): the Milky Way, nearby stars, the Solar System, the Earth and its satellites, and the sky from a place on Earth, on one clock.

- `index.html`, `css/`, `js/`: the page. Positions are computed in the browser.
- `js/model-view.js`, `vendor/three/`, `assets/models/`: the spacecraft and aircraft models and their viewer, loaded on first use; `assets/models/index.json` lists each model's source, licence and sha256.
- `js/live.js`: the live aircraft (adsb.lol) and earthquake (USGS) layers: request rules, privacy filter and parsers, checked by `tests/live.test.js` on small fixtures.
- `js/flight/`, `css/flight.css`: the flight game behind the Fly button, loaded only when it is pressed (keyboard, gamepad and touch controls; five missions).
- `data/`: stars, land outlines, satellite orbital elements (refreshed every six hours by the Orbital data workflow) and Earth care series (refreshed monthly by the Earth care data workflow).
- `packs/`: the data pack index the page reads. The format is in [docs/PACKS.md](docs/PACKS.md).
- `tools/`: data builders and `validate-pack.js`; `tools/models/` builds `assets/models/` from NASA 3D Resources (Node, its own `package.json`).
- Graphics: Canvas 2D with light added up and rolled off by a filmic curve (`js/hdr.js`), soft star sprites, a bloom pass and the baked Milky Way illustration (`js/sprites.js`, `js/galaxy.js`). Layers > Graphics offers Auto, High and Low; Auto starts from the device's hints and steps down when frames run slow (`js/quality.js`). City lights appear once the Night lights workflow has fetched `data/night-lights.png` from NASA.

```sh
node --test tests/*.test.js                 # checks
node tools/validate-pack.js packs/*.json    # check data packs
npx http-server -p 8000 -c-1               # preview at http://localhost:8000/
```

## Licence

Proprietary. Copyright (c) 2026 Hashim Abdul. All rights reserved. See [LICENSE](LICENSE). Third-party code and data keep their own licences; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The author asks that this site and its content not be used to train machine-learning or AI models. This is a request, not a licence term.

## Cite as

Abdul, Hashim. (2026). Falakun: An interactive world-and-beyond simulator [Computer software].
