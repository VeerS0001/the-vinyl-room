"""The views behind the turntable, as if far out of focus.

The city ones are painted with numpy. The others are cut from 360-degree photographs by
Poly Haven (polyhaven.com, CC0): warm_bar, the_sky_is_on_fire, snowy_forest_path_01 and
comfy_cafe, at 4k. Put the .hdr files in a folder and give it to room.py as --photos.

Each function returns linear-light RGB, shape (height, width, 3), covering exactly the photograph.
"edge" is how far down the picture the table's far edge sits; nothing below it is seen.
"""
import os

import numpy as np


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def ramp(x, stops):
    at = [s[0] for s in stops]
    return np.stack([np.interp(x, at, [s[1][c] for s in stops]) for c in range(3)], -1)


def noise(rng, h, w, across, down, octaves=5):
    """Soft cloudy noise, 0 to 1, with features of about the given size in pixels."""
    out, weight = np.zeros((h, w)), 0
    for o in range(octaves):
        cw, ch = max(2, int(w / across * 2 ** o) + 2), max(2, int(h / down * 2 ** o) + 2)
        grid = rng.random((ch, cw))
        x, y = np.linspace(0, cw - 1.001, w), np.linspace(0, ch - 1.001, h)
        xi, yi = x.astype(int), y.astype(int)
        fx, fy = smooth(0, 1, x - xi), smooth(0, 1, y - yi)[:, None]
        a = grid[yi][:, xi] * (1 - fx) + grid[yi][:, xi + 1] * fx
        b = grid[yi + 1][:, xi] * (1 - fx) + grid[yi + 1][:, xi + 1] * fx
        out += (a * (1 - fy) + b * fy) * 0.5 ** o
        weight += 0.5 ** o
    return out / weight


def defocus(img, radius):
    """A lens's blur: every point of light becomes a small even disc."""
    pad = int(radius * 2) + 2
    big = np.pad(img, ((pad, pad), (pad, pad), (0, 0)), mode="edge")
    h, w = big.shape[:2]
    y, x = np.ogrid[:h, :w]
    d = np.hypot(np.minimum(y, h - y), np.minimum(x, w - x))
    disc = np.clip(radius + 0.5 - d, 0, 1) * (1 + 0.35 * smooth(radius * 0.6, radius, d))
    k = np.fft.rfft2(disc / disc.sum())
    out = np.stack([np.fft.irfft2(np.fft.rfft2(big[..., c]) * k, s=(h, w)) for c in range(3)], -1)
    return np.maximum(out[pad:-pad, pad:-pad], 0)


def bloom(img, spread):
    """Light scattered by damp air: wide, soft and without an edge."""
    pad = int(spread * 3)
    big = np.pad(img, ((pad, pad), (pad, pad), (0, 0)))
    h, w = big.shape[:2]
    fall = np.exp(-2 * (np.pi * spread) ** 2 * (np.fft.fftfreq(h)[:, None] ** 2 + np.fft.rfftfreq(w)[None] ** 2))
    out = np.stack([np.fft.irfft2(np.fft.rfft2(big[..., c]) * fall, s=(h, w)) for c in range(3)], -1)
    return np.maximum(out[pad:-pad, pad:-pad], 0)


def rooftop(h, w, edge, rng, photos=None):
    y, x = np.mgrid[0:h, 0:w] / np.array([h, w])[:, None, None]
    aspect = w / h
    img = ramp(y / edge, [(0, (0.010, 0.016, 0.042)), (0.45, (0.030, 0.034, 0.075)), (0.75, (0.105, 0.066, 0.092)), (1, (0.230, 0.110, 0.080))])
    img *= (0.75 + 0.5 * noise(rng, h, w, w * 0.5, h * 0.12))[..., None]
    lights = np.array([(1.0, 0.62, 0.28), (1.0, 0.78, 0.50), (1.0, 0.50, 0.20), (0.62, 0.80, 1.0), (1.0, 0.30, 0.22)])
    px = 1 / h
    for layer, (top, spread, tone, size, power) in enumerate(((0.52, 0.16, (0.050, 0.040, 0.062), 2, 2.2), (0.66, 0.15, (0.026, 0.023, 0.040), 3, 5.0), (0.82, 0.10, (0.012, 0.011, 0.020), 4, 9.0))):
        at = -0.02
        while at < 1.02:
            wide = rng.uniform(0.035, 0.085) / aspect * 1.5 * (1 + layer * 0.35)
            roof = edge * (top + rng.uniform(-1, 1) * spread)
            if layer < 2 and 0.36 < at + wide / 2 < 0.64:  # a dip where the lyrics go
                roof = max(roof, edge * (top + 0.05))
            block = (x >= at) & (x < at + wide) & (y > roof)
            img[block] = np.array(tone) * rng.uniform(0.75, 1.25)
            step_x, step_y = 7 + layer * 3, 8 + layer * 4
            for wy in range(int(roof * h) + 5, int(edge * h) + 6, step_y):
                for wx in range(int(at * w) + 4, int((at + wide) * w) - 4, step_x):
                    if rng.random() < 0.26 and 0 <= wx < w - size and 0 <= wy < h - size:
                        img[wy:wy + size, wx:wx + size - 1] = lights[rng.choice(5, p=(0.42, 0.33, 0.13, 0.09, 0.03))] * power * rng.uniform(0.25, 1.1)
            if layer == 0 and rng.random() < 0.3:
                img[max(0, int(roof * h) - 14):int(roof * h), np.clip(int((at + wide / 2) * w), 0, w - 2)] = (0.05, 0.04, 0.06)
                img[max(0, int(roof * h) - 16):max(2, int(roof * h) - 13), np.clip(int((at + wide / 2) * w), 0, w - 3):][:, :3] = (14, 0.9, 0.5)
            at += wide * rng.uniform(0.92, 1.25)
    return defocus(img, h * 0.0085)


def cyberpunk(h, w, edge, rng, photos=None):
    """Towers in the rain, all signs and haze, with the street's glow coming up between them."""
    y, x = np.mgrid[0:h, 0:w] / np.array([h, w])[:, None, None]
    aspect = w / h
    pink, cyan, violet, amber = (np.array(c) for c in ((1.0, 0.07, 0.42), (0.04, 0.72, 1.0), (0.38, 0.10, 1.0), (1.0, 0.42, 0.08)))
    drift = noise(rng, h, w, w * 0.5, h * 0.2)
    img = ramp(y / edge, [(0, (0.012, 0.010, 0.045)), (0.40, (0.052, 0.018, 0.120)), (0.75, (0.200, 0.038, 0.190)), (1, (0.420, 0.085, 0.250))]) * (0.6 + 0.8 * drift)[..., None]
    img += (np.exp(-((x - 0.80) / 0.22) ** 2 - ((y / edge - 0.85) / 0.5) ** 2) * 0.34)[..., None] * cyan
    neon = np.zeros_like(img)
    for layer, (top, spread, tone, haze) in enumerate(((0.26, 0.20, 0.040, 0.55), (0.42, 0.24, 0.016, 0.25), (0.66, 0.20, 0.006, 0.05))):
        air = img.copy()
        at = -0.03
        while at < 1.02:
            wide = rng.uniform(0.030, 0.075) * 1.78 / aspect * (1 + 0.35 * layer)
            middle = at + wide / 2
            open_view = np.exp(-((middle - 0.5) / 0.14) ** 2) if layer else 0
            roof = edge * (top + rng.uniform(-1, 1) * spread * 0.6 + 0.20 * open_view)
            block = (x >= at) & (x < at + wide) & (y > roof)
            taper = (np.abs(x - middle) < wide * 0.30) & (y > roof - edge * rng.uniform(0.03, 0.12))
            face = np.array((0.75, 0.62, 1.45)) * tone
            img[block | taper] = face
            for wy in range(int(roof * h) + 4, int(edge * h) + 4, 6 + 2 * layer):  # lit floors
                if rng.random() < 0.55:
                    colour = (cyan, pink, amber, np.array((1.0, 0.86, 0.66)))[rng.choice(4, p=(0.36, 0.16, 0.20, 0.28))]
                    lit = rng.random(max(1, int(wide * w / 4))) < rng.uniform(0.1, 0.6)
                    for k in np.flatnonzero(lit):
                        px = int(at * w) + 2 + k * 4
                        if 0 <= px < w - 3 and 0 <= wy < h - 2:
                            img[wy:wy + 2, px:px + 2] = colour * rng.uniform(0.6, 4.2) * (0.5 + 0.35 * layer)
            if rng.random() < 0.58:  # a sign: a tall strip, a ring, or a bright edge
                colour = (pink, cyan, violet, amber)[rng.choice(4, p=(0.40, 0.34, 0.14, 0.12))]
                power = rng.uniform(5, 13) * (0.55 + 0.3 * layer)
                kind = rng.random()
                sx, sy = at + wide * rng.uniform(0.2, 0.75), roof + edge * rng.uniform(0.05, 0.22)
                if kind < 0.6:
                    tall, across = edge * rng.uniform(0.09, 0.22), 0.0042 * (1 + 0.5 * layer) * 1.78 / aspect
                    strip = (np.abs(x - sx) < across) & (y > sy) & (y < sy + tall)
                    gaps = ((y - sy) / (edge * 0.030)) % 1.0 < 0.74  # looks like characters, blurred
                    neon[strip & gaps] = colour * power
                elif kind < 0.66:
                    d = np.hypot((x - sx) * aspect, y - sy)
                    neon[np.abs(d - 0.020 * (1 + layer * 0.4)) < 0.0028] = colour * power
                elif kind < 0.84:  # a wide board, its picture lost in the blur
                    board = (np.abs(x - middle) < wide * 0.36) & (y > sy) & (y < sy + edge * 0.10)
                    neon[board] = (colour * (0.25 + 1.5 * noise(rng, h, w, w * 0.02, h * 0.03, 3))[..., None] * power * 0.22)[board]
                else:  # lit along the roof
                    neon[(np.abs(y - roof) < 0.0028) & (x > at) & (x < at + wide)] = colour * power * 0.7
            at += wide * rng.uniform(0.86, 1.2)
        fog = np.clip(haze * (0.55 + 0.75 * y / edge), 0, 0.92)[..., None]
        img = img * (1 - fog) + (air * 0.25 + ramp(y / edge, [(0, (0.030, 0.016, 0.085)), (0.6, (0.120, 0.030, 0.150)), (1, (0.300, 0.075, 0.230))]) * 0.75) * fog
    img += neon
    # Signs light up the wet air around them
    img += bloom(neon, h * 0.012) * 0.45 + bloom(neon, h * 0.045) * 0.55 + bloom(neon, h * 0.13) * 0.5
    img = defocus(img, h * 0.0062)
    # Rain, caught by the light
    streaks = np.zeros((h, w, 3))
    for _ in range(int(900 * aspect)):
        rx, ry, long = rng.integers(0, w), rng.integers(-20, h), int(h * rng.uniform(0.018, 0.060))
        ys = np.arange(max(0, ry), min(h, ry + long))
        xs = np.clip(rx - ((ys - ry) * 0.10).astype(int), 0, w - 1)
        streaks[ys, xs] += rng.uniform(0.05, 0.35)
    return img * (1 + defocus(streaks, 1.0) * 1.5) + defocus(streaks, 1.0) * np.array([0.10, 0.09, 0.17]) * 0.5


def look(sphere, h, w, yaw, tilt, fov):
    """What a camera inside a 360-degree photograph sees. yaw: 0 to 1 across it. Degrees otherwise."""
    sh, sw = sphere.shape[:2]
    up = np.tan(np.radians(fov / 2)) * (1 - 2 * (np.arange(h) + 0.5) / h)[:, None]
    across = np.tan(np.radians(fov / 2)) * w / h * (2 * (np.arange(w) + 0.5) / w - 1)[None]
    t = np.radians(tilt)
    ahead, high = np.cos(t) - up * np.sin(t), np.sin(t) + up * np.cos(t)
    ahead, high, across = np.broadcast_arrays(ahead, high, across)
    u = (yaw + np.arctan2(across, ahead) / (2 * np.pi)) % 1.0 * sw - 0.5
    v = np.clip((0.5 - np.arctan2(high, np.hypot(across, ahead)) / np.pi) * sh - 0.5, 0, sh - 1.001)
    x0, y0 = np.floor(u).astype(int), v.astype(int)
    fx, fy = (u - x0)[..., None], (v - y0)[..., None]
    a, b = sphere[y0, x0 % sw], sphere[y0, (x0 + 1) % sw]
    c, d = sphere[y0 + 1, x0 % sw], sphere[y0 + 1, (x0 + 1) % sw]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def load(path):
    """Reads a photograph: .npy if it has been converted, or .hdr when run inside Blender."""
    if os.path.exists(path + ".npy"):
        return np.load(path + ".npy").astype(np.float32)
    import bpy
    image = bpy.data.images.load(path + ".hdr")
    w, h = image.size
    raw = np.empty(w * h * 4, np.float32)
    image.pixels.foreach_get(raw)
    bpy.data.images.remove(image)
    return raw.reshape(h, w, 4)[::-1, :, :3]


# file, where to look (yaw; tilt and field of view for the wide and tall pictures), brightness, blur
PHOTOS = {
    "pub": ("warm_bar", 0.655, (-10.0, 50.0), (-19.0, 74.0), 0.50, 0.0058),
    "beach": ("the_sky_is_on_fire", 0.672, (-7.5, 40.0), (-9.0, 60.0), 1.0, 0.0040),
    "cabin": ("snowy_forest_path_01", 0.386, (-8.0, 46.0), (-14.0, 70.0), 1.0, 0.0052),
    "cafe": ("comfy_cafe", 0.607, (-9.0, 46.0), (-16.0, 68.0), 1.0, 0.0058),
}


def grade(place, img, x, y):
    """Develops the photograph for the mood of the place."""
    luma = img @ np.array([0.27, 0.67, 0.06])
    img = img / np.median(luma)
    luma = (luma / np.median(luma))[..., None]
    if place == "pub":  # after dark: house lights down, party lights up
        img = (0.45 * img + 0.55 * luma) * np.array([1.0, 0.72, 0.60])
        img = 0.060 * np.minimum(img, 9) ** 1.05
        left, right = smooth(0.75, 0.0, x)[..., None], smooth(0.35, 1.0, x)[..., None]
        wash = (1 - left - right).clip(0) * np.array([0.90, 0.36, 1.15]) + left * np.array([2.5, 0.16, 2.0]) + right * np.array([0.20, 0.95, 3.4])
        img = img * (0.42 + 0.80 * wash)
        bulbs = np.clip(luma - 7, 0, 26) * smooth(0.36, 0.20, y / (0.584 if x.shape[1] > x.shape[0] else 0.535))[..., None]
        img += bulbs * np.array([0.42, 0.20, 0.060])
    if place == "beach":
        img = 0.235 * (0.88 * img + 0.12 * luma) * np.array([1.12, 0.97, 0.93])
    if place == "cabin":  # dusk
        img = 0.115 * (0.75 * img + 0.25 * luma) * np.array([0.74, 0.93, 1.32])
    if place == "cafe":  # evening, lamps on
        img = 0.120 * (0.70 * img + 0.30 * luma) ** 1.15 * np.array([1.36, 0.96, 0.62])
    return np.minimum(img, 60)


def photographed(place, h, w, edge, rng, photos):
    name, yaw, wide, tall, power, blur = PHOTOS[place]
    tilt, fov = wide if w > h else tall
    y, x = np.mgrid[0:h, 0:w] / np.array([h, w])[:, None, None]
    img = grade(place, look(load(os.path.join(photos, name)), h, w, yaw, tilt, fov), x, y) * power
    if place == "cabin":  # snow in the air, at several distances
        img = defocus(img, h * blur)
        for count, r, light in ((420, 0.0022, 0.42), (150, 0.0040, 0.30), (40, 0.0080, 0.17)):
            flakes = np.zeros((h, w, 3))
            flakes[rng.integers(0, h, count), rng.integers(0, w, count)] = np.array([0.80, 0.88, 1.0]) * np.pi * (r * h) ** 2 * light
            img += defocus(flakes, r * h)
        return img
    return defocus(img, h * blur)


PAINTED = {"rooftop": rooftop, "cyberpunk": cyberpunk}


def paint(place, h, w, edge, seed=7, photos="photos"):
    rng = np.random.default_rng(seed)
    return PAINTED[place](h, w, edge, rng) if place in PAINTED else photographed(place, h, w, edge, rng, photos)
