"""Turns the rendered PNGs into the WebP photographs the website loads.

    python pack.py plates ../public/room
"""
import shutil
import sys
from pathlib import Path

from PIL import Image

source, target = Path(sys.argv[1]), Path(sys.argv[2])
target.mkdir(parents=True, exist_ok=True)
total = 0
for png in sorted(source.glob("*.png")):
    out = target / f"{png.stem}.webp"
    Image.open(png).convert("RGB").save(out, quality=86 if "-arm-" in png.stem else 92, method=5)
    total += out.stat().st_size
for data in source.glob("*.json"):
    shutil.copy(data, target / data.name)
print(f"{total / 1e6:.1f} MB in {target}")
