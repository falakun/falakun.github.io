# SPDX-License-Identifier: LicenseRef-Proprietary
# Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
"""Fetches NASA's Black Marble 2016 global map of the Earth at night and writes a small greyscale grid for the page.

Usage: python3 tools/fetch-night-lights.py data
Needs: pip install pillow numpy

Source: NASA Earth Observatory, "Earth at Night" Black Marble 2016, greyscale, 0.1 degree (3600 x 1800, plate carree,
row 0 at 90N, column 0 at 180W), made from Suomi NPP VIIRS day-night band data. Public domain (NASA).
It is downloaded only from NASA's own server, assets.science.nasa.gov; if the 0.1 degree file is not there the 3 km
file from the same record is used and averaged down.

Output: night-lights.png, 1440 x 720 (0.25 degree cells), 8-bit grey, cell-centred, row 0 at 90N, column 0 at 180W;
night-lights.json records the source, the licence and the layout.
"""
import io
import json
import os
import sys
import time
import urllib.request

import numpy as np
from PIL import Image

OUT = sys.argv[1] if len(sys.argv) > 1 else "data"
BASE = "https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144897/"
FILES = ["BlackMarble_2016_01deg_gray.jpg", "BlackMarble_2016_01deg_gray_geo.tif", "BlackMarble_2016_3km_gray.jpg"]  # 0.1 degree first, then 3 km
W, H = 1440, 720


def fetch(url):
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "falakun-front-page"})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            print(f"attempt {attempt + 1} failed: {e}", file=sys.stderr)
        except Exception as e:  # network hiccups
            print(f"attempt {attempt + 1} failed: {e}", file=sys.stderr)
        time.sleep(15 * (attempt + 1))
    return None


def main():
    Image.MAX_IMAGE_PIXELS = None  # the 3 km map is about 91 million pixels
    for name in FILES:
        raw = fetch(BASE + name)
        if not raw:
            print(f"{name}: not available", file=sys.stderr)
            continue
        img = Image.open(io.BytesIO(raw))
        img.load()
        if img.mode not in ("L", "I;16", "I", "F"):
            img = img.convert("L")
        a = np.asarray(img, dtype=np.float64)
        if a.ndim != 2 or abs(a.shape[1] / a.shape[0] - 2) > 0.01:
            sys.exit(f"{name}: unexpected layout {a.shape}")
        if a.max() > 255:
            a = a * (255.0 / a.max())
        small = Image.fromarray(a.astype(np.float32), "F").resize((W, H), Image.BOX)  # average into 0.25 degree cells
        grey = np.clip(np.round(np.asarray(small)), 0, 255).astype(np.uint8)
        os.makedirs(OUT, exist_ok=True)
        Image.fromarray(grey, "L").save(os.path.join(OUT, "night-lights.png"), optimize=True)
        meta = {"source": f"NASA Earth Observatory, Black Marble 2016 ({name}), from Suomi NPP VIIRS", "url": BASE + name,
                "licence": "Public domain (NASA)", "width": W, "height": H, "step_deg": 0.25, "origin": "90N, 180W, cell-centred",
                "encoding": "grey 0-255, relative night-time radiance as in the source map"}
        with open(os.path.join(OUT, "night-lights.json"), "w") as f:
            json.dump(meta, f, indent=1)
        print(json.dumps(meta))
        return
    sys.exit("could not fetch the Black Marble map from NASA")


if __name__ == "__main__":
    main()
