"""Gives the pub lamp's green glass the light of a real bulb: warm and bright low in the middle, deep emerald at the top and the ends.

    python scene/shade.py plates/pub       (once, on the rendered plates, before pack.py)
"""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import label

HOME = Path(sys.argv[1])
linear = lambda v: np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)
screen = lambda v: np.where(v <= 0.0031308, v * 12.92, 1.055 * np.maximum(v, 0) ** (1 / 2.4) - 0.055)
load = lambda name: np.asarray(Image.open(HOME / f"{name}.png").convert("RGB"), float) / 255


def glass(layout):
    """Where the shade is in the whole picture."""
    r, g, b = np.moveaxis(load(f"{layout}-dark"), -1, 0)
    parts, _ = label((g > r * 1.35) & (g > b * 1.25) & (g > 0.25))
    sizes = np.bincount(parts.ravel()); sizes[0] = 0
    rows, cols = np.nonzero(parts == sizes.argmax())
    return rows.min(), rows.max(), cols.min(), cols.max()


def shade(name, layout, where):
    lit, off, (top, low, left, right) = load(name), load(f"{layout}-unlit"), where
    if name.split("-")[1] in ("radio", "laptop", "stereo"):  # a piece of the picture, that may hold part of the shade
        x0, y0, wide, high = json.loads((HOME / f"{name}.json").read_text())["box"]
        off = off[y0:y0 + high, x0:x0 + wide]
        top, low, left, right = top - y0, low - y0, left - x0, right - x0
    y0, y1, x0, x1 = max(0, top - 4), min(lit.shape[0], low + 5), max(0, left - 4), min(lit.shape[1], right + 5)
    if y0 >= y1 or x0 >= x1:
        return f"{name}: no glass in it"
    y, x = np.mgrid[y0:y1, x0:x1]
    u, v, view = (x - (left + right) / 2) / ((right - left) / 2), (y - top) / (low - top), np.s_[y0:y1, x0:x1]
    a, z = linear(lit[view]), linear(off[view])
    own = np.clip(((a - z)[..., 1] - np.maximum((a - z)[..., 0], 0) * 1.2) / 0.16, 0, 1)[..., None]  # the glass alone
    near = np.exp(-(u / 0.56) ** 2) * np.exp(-((v - 0.88) / 0.46) ** 2)
    wide = np.exp(-(u / 0.94) ** 4) * (0.20 + 0.80 * np.clip(v, 0, 1) ** 1.2)
    lip = np.exp(-((v - 0.965) / 0.022) ** 2) * np.exp(-(u / 0.8) ** 6) * 0.6
    body = np.stack([0.010 * wide + 0.62 * near ** 1.7 + 0.22 * lip, 0.014 + 0.160 * wide + 0.60 * near + 0.34 * lip, 0.007 + 0.044 * wide + 0.20 * near ** 1.5 + 0.10 * lip], -1)
    done = a * (1 - own) + (z + body) * own
    out = lit.copy()
    out[view] = screen(np.clip(done, 0, 1))
    Image.fromarray((out * 255 + 0.5).astype(np.uint8)).save(HOME / f"{name}.png")
    return f"{name}: lit"


places = {layout: glass(layout) for layout in ("wide", "tall")}
jobs = [(f"{layout}-{k}", layout, places[layout]) for layout in places for k in ("dark", "light", "radio", "laptop", "stereo")]
with ThreadPoolExecutor(3) as pool:
    print(*pool.map(lambda one: shade(*one), jobs), sep="\n")
