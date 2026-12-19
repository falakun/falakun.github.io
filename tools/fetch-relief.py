# SPDX-License-Identifier: LicenseRef-Proprietary
# Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
"""Fetches NOAA ETOPO1 elevation through NOAA CoastWatch ERDDAP and writes a 16-bit grid for the page.

Usage: python3 tools/fetch-relief.py data/relief
Needs: pip install pillow numpy

Output: earth.png, 1441 x 721 (0.25 degree), row 0 at 90N, column 0 at 180W.
Each pixel holds elevation in metres plus 11000 as a 16-bit number: red is the high byte, green the low byte.
meta.json records the source and the encoding.
"""
import io
import json
import os
import sys
import time
import urllib.request

import numpy as np
from PIL import Image

OUT = sys.argv[1] if len(sys.argv) > 1 else "data/relief"
STRIDE = 15  # ETOPO1 is 1 arc-minute; 15 gives 0.25 degree
URL = ("https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.csv0?"
       f"altitude%5B(-90.0):{STRIDE}:(90.0)%5D%5B(-180.0):{STRIDE}:(180.0)%5D")
OFFSET = 11000


def fetch(url):
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "falakun-front-page"})
            with urllib.request.urlopen(req, timeout=300) as r:
                return r.read()
        except Exception as e:  # network hiccups on a shared server
            print(f"attempt {attempt + 1} failed: {e}", file=sys.stderr)
            time.sleep(10 * (attempt + 1))
    sys.exit("could not reach NOAA ERDDAP")


def main():
    raw = fetch(URL)
    data = np.loadtxt(io.BytesIO(raw), delimiter=",")  # lat, lon, altitude
    lats, lons = np.unique(data[:, 0]), np.unique(data[:, 1])
    grid = np.full((len(lats), len(lons)), np.nan)
    li = np.searchsorted(lats, data[:, 0]); lo = np.searchsorted(lons, data[:, 1])
    grid[li, lo] = data[:, 2]
    if np.isnan(grid).any():
        sys.exit("grid has gaps")
    grid = grid[::-1]  # row 0 at 90N
    v = np.clip(np.round(grid) + OFFSET, 0, 65535).astype(np.uint16)
    rgb = np.zeros((*v.shape, 3), np.uint8)
    rgb[..., 0] = v >> 8; rgb[..., 1] = v & 255
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray(rgb, "RGB").save(os.path.join(OUT, "earth.png"), optimize=True)
    meta = {"source": "NOAA ETOPO1 Global Relief Model, via NOAA CoastWatch ERDDAP (etopo180)", "licence": "Public domain (NOAA)",
            "width": int(v.shape[1]), "height": int(v.shape[0]), "step_deg": STRIDE / 60, "origin": "90N, 180W",
            "encoding": f"(red * 256 + green) - {OFFSET} = metres", "min_m": float(grid.min()), "max_m": float(grid.max())}
    with open(os.path.join(OUT, "meta.json"), "w") as f:
        json.dump(meta, f, indent=1)
    print(json.dumps(meta))


if __name__ == "__main__":
    main()
