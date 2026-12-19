# SPDX-License-Identifier: LicenseRef-Proprietary
# Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
"""Fetches global elevation for the Moon (LRO LOLA) and Mars (MGS MOLA) from the NASA PDS Geosciences Node.

Usage: python3 tools/fetch-terrain.py data/relief
Needs: pip install pillow numpy

Both sources are 4 pixels per degree. Each is resampled to the same layout as earth.png: 1441 x 721 nodes,
row 0 at 90N, column 0 at 180W, last column repeating the first. Elevation in metres plus 11000 is stored
as a 16-bit number: red is the high byte, green the low byte.
  moon.png: height above the 1737.4 km reference sphere (LOLA LDEM_4).
  mars.png: height above the areoid (MOLA MEGDR megt90n000cb).
"""
import json
import os
import re
import sys
import time
import urllib.request

import numpy as np
from PIL import Image

OUT = sys.argv[1] if len(sys.argv) > 1 else "data/relief"
OFFSET = 11000
SOURCES = {
    "moon": {
        "base": "https://pds-geosciences.wustl.edu/lro/lro-l-lola-3-rdr-v1/lrolol_1xxx/data/lola_gdr/cylindrical/img/ldem_4",
        "name": "LRO LOLA LDEM_4 (Lunar Orbiter Laser Altimeter gridded data record), NASA PDS Geosciences Node",
        "reference": "1737.4 km sphere",
    },
    "mars": {
        "base": "https://pds-geosciences.wustl.edu/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/meg004/megt90n000cb",
        "name": "MGS MOLA MEGDR megt90n000cb (Mars Orbiter Laser Altimeter mission experiment gridded data record), NASA PDS Geosciences Node",
        "reference": "Mars areoid",
    },
}


def fetch(url):
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "falakun-front-page"})
            with urllib.request.urlopen(req, timeout=300) as r:
                return r.read()
        except Exception as e:
            print(f"attempt {attempt + 1} for {url} failed: {e}", file=sys.stderr)
            time.sleep(10 * (attempt + 1))
    sys.exit(f"could not fetch {url}")


def label_value(text, key, default=None):
    m = re.search(rf"^\s*{key}\s*=\s*\"?([^\s\"<]+)", text, re.M)
    return m.group(1) if m else default


def read_dem(base):
    lbl = fetch(base + ".lbl").decode("latin-1")
    lines, samples = int(label_value(lbl, "LINES")), int(label_value(lbl, "LINE_SAMPLES"))
    stype, bits = label_value(lbl, "SAMPLE_TYPE"), int(label_value(lbl, "SAMPLE_BITS"))
    scale = float(label_value(lbl, "SCALING_FACTOR", "1"))
    if bits != 16 or stype not in ("MSB_INTEGER", "LSB_INTEGER"):
        sys.exit(f"unexpected sample type {stype}/{bits} in {base}")
    dt = np.dtype(">i2" if stype == "MSB_INTEGER" else "<i2")
    raw = np.frombuffer(fetch(base + ".img"), dtype=dt, count=lines * samples).reshape(lines, samples)
    # Heights in metres. LOLA's OFFSET is the reference radius, so DN * scale is the height above it.
    return raw.astype(np.float64) * scale, lbl


def resample(src):
    """Cell-centred 0..360E grid to the 1441 x 721 node grid used by the page."""
    h, w = src.shape
    step = 360 / w
    lons = np.linspace(-180, 180, 1441)
    lats = np.linspace(90, -90, 721)
    x = ((lons % 360) - step / 2) / step
    y = np.clip((90 - step / 2 - lats) / step, 0, h - 1)
    x0 = np.floor(x).astype(int); fx = x - x0; x0 %= w; x1 = (x0 + 1) % w
    y0 = np.floor(y).astype(int); fy = (y - y0)[:, None]; y1 = np.minimum(y0 + 1, h - 1)
    top = src[y0][:, x0] * (1 - fx) + src[y0][:, x1] * fx
    bot = src[y1][:, x0] * (1 - fx) + src[y1][:, x1] * fx
    return top * (1 - fy) + bot * fy


def write(name, grid, info):
    v = np.clip(np.round(grid) + OFFSET, 0, 65535).astype(np.uint16)
    rgb = np.zeros((*v.shape, 3), np.uint8)
    rgb[..., 0] = v >> 8; rgb[..., 1] = v & 255
    Image.fromarray(rgb, "RGB").save(os.path.join(OUT, f"{name}.png"), optimize=True)
    return {"source": info["name"], "licence": "Public domain (NASA)", "reference": info["reference"], "width": 1441, "height": 721,
            "origin": "90N, 180W", "encoding": f"(red * 256 + green) - {OFFSET} = metres", "min_m": float(grid.min()), "max_m": float(grid.max())}


def main():
    os.makedirs(OUT, exist_ok=True)
    meta_path = os.path.join(OUT, "bodies.json")
    meta = {}
    for name, info in SOURCES.items():
        dem, _ = read_dem(info["base"])
        meta[name] = write(name, resample(dem), info)
        print(name, json.dumps(meta[name]))
    with open(meta_path, "w") as f:
        json.dump(meta, f, indent=1)


if __name__ == "__main__":
    main()
