<p align="center">
  <img src="assets/brand/mark.svg" width="112" height="112" alt="Falakun mark">
</p>

<h1 align="center">Falakun · فلك</h1>

<p align="center"><strong>A live planetarium from real data: the sky, the Solar System, Earth and the Milky Way.</strong></p>

<p align="center">
  <a href="https://falakun.github.io/">falakun.github.io</a> · <code>falakun/falakun.github.io</code> · Proprietary
</p>

---

## What it does

- **Space.** The Milky Way, nearby stars, the Solar System, the Earth and Moon, and the Earth with its satellites, positioned live in the browser on one clock that can run back to 1850 and forward to 2100.
- **Sky.** The sky from a place on Earth, with stars, planets and the Moon.
- **Light planner.** Sunrise, sunset, golden hour, the Hijri date, prayer times and the qibla for a place, with CSV and calendar exports.
- **Fly.** A rocket game with five missions, loaded only when it is opened.
- **Data.** Satellite orbits (navigation, Starlink, and the ISS, Tiangong and Hubble) and Earth care series refreshed by scheduled workflows; a star's classical names and the day's Hijri date, prayer times and qibla fetched one item at a time from the private Falakun data service.

## Layout

The Falakun live view, served by GitHub Pages at https://falakun.github.io/: the Milky Way, nearby stars, the Solar System, the Earth and its satellites, and the sky from a place on Earth, on one clock.

- `index.html`, `css/`, `js/`: the page. Positions are computed in the browser.
- `js/flight/`, `css/flight.css`: the flight game behind the Fly button, loaded only when it is pressed (keyboard, gamepad and touch controls; five missions).
- `data/`: stars, land outlines, satellite orbital elements (refreshed every six hours by the Orbital data workflow) and Earth care series (refreshed monthly by the Earth care data workflow).
- `packs/`: the data pack index the page reads. The format is in [docs/PACKS.md](docs/PACKS.md).
- `tools/`: data builders and `validate-pack.js`.
- Graphics: Canvas 2D with light added up and rolled off by a filmic curve (`js/hdr.js`), soft star sprites, a bloom pass and the baked Milky Way illustration (`js/sprites.js`, `js/galaxy.js`). Layers > Graphics offers Auto, High and Low; Auto starts from the device's hints and steps down when frames run slow (`js/quality.js`). City lights appear once the Night lights workflow has fetched `data/night-lights.png` from NASA.

```sh
node --test tests/*.test.js                 # checks
node tools/validate-pack.js packs/*.json    # check data packs
python3 -m http.server                      # preview at http://localhost:8000/
```

## Licence

Proprietary. Copyright (c) 2026 Hashim Abdul. All rights reserved. See [LICENSE](LICENSE). Third-party code and data keep their own licences; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The author asks that this site and its content not be used to train machine-learning or AI models. This is a request, not a licence term.

## Cite as

Abdul, Hashim. (2026). Falakun: An interactive world-and-beyond simulator [Computer software].
