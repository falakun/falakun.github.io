# falakun.github.io

The Falakun live view, served by GitHub Pages at https://falakun.github.io/: the Milky Way, nearby stars, the Solar System, the Earth and its satellites, and the sky from a place on Earth, on one clock.

- `index.html`, `css/`, `js/`: the page. Positions are computed in the browser.
- `js/flight/`, `css/flight.css`: the flight game behind the Fly button, loaded only when it is pressed (keyboard, gamepad and touch controls; five missions).
- `data/`: stars, land outlines, satellite orbital elements (refreshed every six hours by the Orbital data workflow) and Earth care series (refreshed monthly by the Earth care data workflow).
- `packs/`: the data pack index the page reads. The format is in [docs/PACKS.md](docs/PACKS.md).
- `tools/`: data builders and `validate-pack.js`.

```sh
node --test tests/*.test.js                 # checks
node tools/validate-pack.js packs/*.json    # check data packs
python3 -m http.server                      # preview at http://localhost:8000/
```

## Licence

Proprietary. Copyright (C) 2026 Abdul, Hashim. All rights reserved. See [LICENSE](LICENSE). Third-party code and data keep their own licences; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The author asks that this site and its content not be used to train machine-learning or AI models. This is a request, not a licence term.
