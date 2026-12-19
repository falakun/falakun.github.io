# SPDX-License-Identifier: LicenseRef-Proprietary
# Ilm Studio front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
"""Fetches NOAA GFS 1-degree fields from NOMADS and writes 8-bit PNG grids for the page.

Usage: python3 tools/fetch-gfs.py data/weather
Needs: pip install eccodes pillow numpy

Output, one PNG per field and forecast hour (360 x 181, row 0 at 90N, column 0 at 0E):
  clouds-total, clouds-low, clouds-mid, clouds-high (0-100 %), rh (0-100 %),
  temp (2 m, 200-330 K), wind-u, wind-v (10 m, -50..50 m/s), precip (rate, log scale)
plus meta.json with the model cycle, valid times and the encoding of each field.
"""
import datetime as dt
import tempfile
import json
import math
import os
import sys
import time
import urllib.request

import eccodes
import numpy as np
from PIL import Image

OUT = sys.argv[1] if len(sys.argv) > 1 else "data/weather"
BASE = "https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_1p00.pl"
HOURS = [3, 9, 15, 21, 27]  # forecast hours: the next day in six-hour steps
FIELDS = {
    # name: (shortName in GRIB, level key, NOMADS var, NOMADS level, encode(lo, hi, log))
    "clouds-total": ("tcc", "entireAtmosphere", "TCDC", "entire_atmosphere", (0, 100, False)),
    "clouds-low": ("lcc", "lowCloudLayer", "LCDC", "low_cloud_layer", (0, 100, False)),
    "clouds-mid": ("mcc", "middleCloudLayer", "MCDC", "middle_cloud_layer", (0, 100, False)),
    "clouds-high": ("hcc", "highCloudLayer", "HCDC", "high_cloud_layer", (0, 100, False)),
    "rh": ("2r", None, "RH", "2_m_above_ground", (0, 100, False)),
    "temp": ("2t", None, "TMP", "2_m_above_ground", (200, 330, False)),
    "wind-u": ("10u", None, "UGRD", "10_m_above_ground", (-50, 50, False)),
    "wind-v": ("10v", None, "VGRD", "10_m_above_ground", (-50, 50, False)),
    "precip": ("prate", None, "PRATE", "surface", (1e-6, 1e-2, True)),
}


def latest_cycle(now):
    """Newest cycle that should be complete: cycles run at 00, 06, 12 and 18 UTC and take about 4 hours."""
    c = now - dt.timedelta(hours=4, minutes=30)
    return c.replace(hour=c.hour - c.hour % 6, minute=0, second=0, microsecond=0)


def url(cycle, fh):
    q = [("file", f"gfs.t{cycle:%H}z.pgrb2.1p00.f{fh:03d}"), ("dir", f"/gfs.{cycle:%Y%m%d}/{cycle:%H}/atmos")]
    q += [(f"var_{f[2]}", "on") for f in FIELDS.values()]
    q += [(f"lev_{lev}", "on") for lev in sorted({f[3] for f in FIELDS.values()})]
    return BASE + "?" + "&".join(f"{k}={v}" for k, v in q)


def get(u, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(u, headers={"User-Agent": "ilm-studio-front-page"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001 - network errors are retried
            err = e
            time.sleep(5 * (i + 1))
    raise err


def decode(raw):
    """Returns {shortName: 2-D array (lat descending, lon from 0)}."""
    out = {}
    with tempfile.TemporaryFile() as f:
        f.write(raw)
        f.seek(0)
        while True:
            g = eccodes.codes_grib_new_from_file(f)
            if g is None:
                break
            try:
                name = eccodes.codes_get(g, "shortName")
                ni, nj = eccodes.codes_get(g, "Ni"), eccodes.codes_get(g, "Nj")
                vals = eccodes.codes_get_values(g).reshape(nj, ni)
                if eccodes.codes_get(g, "jScansPositively"):
                    vals = vals[::-1]
                out.setdefault(name, vals)
            finally:
                eccodes.codes_release(g)
    return out


def encode(a, lo, hi, log):
    a = np.nan_to_num(a, nan=lo)
    if log:
        a = np.log10(np.clip(a, lo, hi))
        lo, hi = math.log10(lo), math.log10(hi)
    return np.clip(np.round((a - lo) / (hi - lo) * 255), 0, 255).astype(np.uint8)


def main():
    os.makedirs(OUT, exist_ok=True)
    cycle = latest_cycle(dt.datetime.now(dt.timezone.utc))
    for attempt in range(3):
        try:
            get(url(cycle, HOURS[0]))
            break
        except Exception:  # noqa: BLE001 - fall back to the previous cycle
            cycle -= dt.timedelta(hours=6)
    meta = {"source": "NOAA NCEP Global Forecast System (GFS), 1.0 degree", "url": "https://www.nco.ncep.noaa.gov/pmb/products/gfs/",
            "licence": "US Government work, public domain", "cycle": cycle.isoformat().replace("+00:00", "Z"),
            "grid": {"width": 360, "height": 181, "lat0": 90, "lon0": 0, "step": 1}, "fields": {}, "hours": []}
    for name, f in FIELDS.items():
        lo, hi, log = f[4]
        meta["fields"][name] = {"lo": lo, "hi": hi, "log": log}
    for fh in HOURS:
        grids = decode(get(url(cycle, fh)))
        valid = (cycle + dt.timedelta(hours=fh)).isoformat().replace("+00:00", "Z")
        files = {}
        for name, f in FIELDS.items():
            a = grids.get(f[0])
            if a is None or a.shape != (181, 360):
                continue
            lo, hi, log = f[4]
            fn = f"{name}-f{fh:03d}.png"
            Image.fromarray(encode(a, lo, hi, log), mode="L").save(os.path.join(OUT, fn), optimize=True)
            files[name] = fn
        meta["hours"].append({"fh": fh, "valid": valid, "files": files})
        print(fh, valid, ", ".join(files), "| in file:", ", ".join(sorted(grids)))
    # Remove grids from older runs that this run did not write.
    keep = {fn for h in meta["hours"] for fn in h["files"].values()} | {"meta.json"}
    for fn in os.listdir(OUT):
        if fn.endswith(".png") and fn not in keep:
            os.remove(os.path.join(OUT, fn))
    with open(os.path.join(OUT, "meta.json"), "w") as fh_:
        json.dump(meta, fh_, separators=(",", ":"))


if __name__ == "__main__":
    main()
