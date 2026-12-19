# ilm-studio.github.io

The Ilm Studio front page, served by GitHub Pages at https://ilm-studio.github.io/.

- `index.html`, `js/`: the page and its live globe. Satellite positions are computed in the browser with SGP4 from the orbital elements in `data/`.
- `data/land.json`: Natural Earth 1:110m land outlines.
- `data/sats-nav.json`, `data/sats-starlink.json`: GPS, GLONASS, Galileo, BeiDou and Starlink orbital elements from CelesTrak, refreshed every six hours by the Orbital data workflow (`tools/fetch-sats.js`).
- `icons/`: logo mark, favicons and the social preview image.

```sh
node --test tests/*.test.js     # checks
node tools/fetch-sats.js data   # refresh orbital data by hand
python3 -m http.server          # preview at http://localhost:8000/
```

## Licence

Proprietary. Copyright (C) 2026 Abdul, Hashim. All rights reserved. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The author asks that this site and its content not be used to train machine-learning or AI models. This is a request, not a licence term.
