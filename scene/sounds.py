"""Cuts the site's sounds out of field recordings by Joseph Sardin, bigsoundbank.com (CC0, public domain).

    python scene/sounds.py recordings ../public/sounds

recordings: a folder with NNNN.ogg, the numbers used below, from https://bigsoundbank.com/UPLOAD/ogg/NNNN.ogg
A loop is 24 s, with a quarter second of itself at both ends: see sounds.js.
"""
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from scipy.signal import butter, find_peaks, resample_poly, sosfiltfilt

SOURCE, TARGET = Path(sys.argv[1]), Path(sys.argv[2])
RATE, LOOP, EDGE, CROSS = 48000, 24, 0.25, 1.5
rng = np.random.default_rng(7)
kept = {}


def take(number, start=0.0, seconds=None):
    """A stretch of a recording: samples by two channels."""
    if number not in kept:
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", SOURCE / f"{number}.ogg", "-ac", "2", "-ar", str(RATE), "-f", "f32le", "-"], capture_output=True, check=True).stdout
        kept[number] = np.frombuffer(raw, np.float32).reshape(-1, 2).astype(float)
    a = int(start * RATE)
    return kept[number][a:a + int(seconds * RATE) if seconds else None].copy()


def cut(x, low=None, high=None, order=2):
    """Keeps what's above low and below high, in Hz."""
    if low:
        x = sosfiltfilt(butter(order, low, "highpass", fs=RATE, output="sos"), x, axis=0)
    if high:
        x = sosfiltfilt(butter(order, high, "lowpass", fs=RATE, output="sos"), x, axis=0)
    return x


def wide(number, start, other, seconds, spread=0.45):
    """Room all around from one microphone: another moment of the same place, in opposite sides."""
    a, b = take(number, start, seconds), take(number, other, seconds)
    side = b[:, :1] * spread
    return a + np.hstack([side, -side])


def loop(x):
    """The end melts into the beginning."""
    n, c, e = LOOP * RATE, int(CROSS * RATE), int(EDGE * RATE)
    x = x[:n + c]
    assert len(x) == n + c, len(x) / RATE
    t = np.linspace(0, np.pi / 2, c)[:, None]
    y = x[:n].copy()
    y[:c] = x[:c] * np.sin(t) + x[n:] * np.cos(t)
    return np.vstack([y[-e:], y, y[:e]])


def grains(number, start, end, grain=1.2):
    """A long steady stretch out of a short one: overlapping pieces from anywhere in it."""
    src, n, g = take(number, start, end - start), (LOOP + 2) * RATE, int(grain * RATE)
    out, shape = np.zeros((n + g, 2)), np.sin(np.linspace(0, np.pi, g))[:, None]
    for at in range(0, n, g // 2):
        for side in (0, 1):
            k = rng.integers(0, len(src) - g)
            out[at:at + g, side] += (src[k:k + g, :1] * shape)[:, 0]
    return out[g // 2:g // 2 + int((LOOP + CROSS) * RATE)]


def clock(number):
    """The pendulum's beats, set evenly so that a whole number of them fills the loop."""
    x = cut(take(number), 90)
    level = np.abs(x[:, 0])
    level = np.convolve(level, np.ones(480) / 480, "same")
    beats, _ = find_peaks(level, distance=int(0.5 * RATE), height=level.max() * 0.22)
    gap = np.median(np.diff(beats))
    count = int(round(LOOP * RATE / gap / 2)) * 2
    n, out = LOOP * RATE, np.zeros((LOOP * RATE, 2))
    beats = [b for b in beats if b > 2400 and b + gap < len(x)]
    beats = beats[:len(beats) // 2 * 2]
    long = int(gap) + 2400
    shape = np.ones(long); shape[:2400] = np.linspace(0, 1, 2400); shape[-2400:] = np.linspace(1, 0, 2400)
    for k in range(count):
        b = beats[k % len(beats)] - 2400
        where = (int(k * n / count) + np.arange(long)) % n
        piece = x[b:b + long] * shape[:, None]
        out[where[:len(piece)]] += piece
    print(f"clock: {gap / RATE:.3f} s a beat, {count} beats")
    return np.vstack([out, out[:int(CROSS * RATE)]])


def shot(x, fade_in=0.003, fade_out=0.08):
    a, b = int(fade_in * RATE), int(fade_out * RATE)
    x[:a] *= np.linspace(0, 1, a)[:, None]
    x[-b:] *= np.linspace(1, 0, b)[:, None] ** 2
    return x


def level(x, db):
    """As loud as that, on average."""
    return x * 10 ** (db / 20) / (np.sqrt(np.mean(x ** 2)) + 1e-9)


def soft(x, most=0.80):
    """Nothing in a background jumps out: loud moments are pressed down gently."""
    return np.tanh(x / most) * most


def hit(number, near, before=0.02, span=0.6):
    """The start of the loudest sound near there."""
    x = np.abs(take(number, max(0, near - span / 2), span)[:, 0])
    first = np.argmax(x > x.max() * 0.25)
    return max(0, max(0, near - span / 2) + first / RATE - before)


def neon(number):
    """The buzz stutters exactly as the tubes do in gear.js, then settles."""
    x, gate, at = take(number, 1, 2.7), np.zeros(int(2.7 * RATE)), 0
    for lit, seconds in [(.7, .05), (.05, .16), (.5, .06), (.12, .38), (.85, .07), (.3, .30), (1, .22)]:
        n = int(seconds * RATE)
        gate[at:at + n] = lit ** 1.3
        at += n
    gate[at:] = np.linspace(1, 0.0, len(gate) - at) ** 0.7
    return x * np.convolve(gate, np.ones(400) / 400, "same")[:, None]


LENGTH = LOOP + CROSS
loops = {
    "home": lambda: level(cut(clock("1567"), 120, 2600), -31) + level(cut(wide("0680", 20, 50, LENGTH), 60, 420), -40),
    "pub": lambda: level(cut(take("3377", 20, LENGTH), 110, 4800), -25) + level(cut(wide("0481", 1, 3, LENGTH), 150, 3800), -30),
    "cafe": lambda: level(cut(take("2561", 60, LENGTH), 120, 7500), -25),
    "cyberpunk": lambda: level(cut(wide("0621", 5, 36, LENGTH), 70, 6000), -26) + level(cut(grains("2120", 0.5, 9.5, 2.0), 80, 900), -38) + level(cut(wide("0680", 30, 10, LENGTH), 40, 300), -32),
    "beach": lambda: level(cut(wide("0267", 2, 28, LENGTH), 70), -25),
    "rooftop": lambda: level(cut(wide("0680", 3, 45, LENGTH), 50, 5200), -26),
    "cabin": lambda: level(cut(wide("0030", 4, 33, LENGTH, 0.3), 70), -28),
    "rainDeck": lambda: level(cut(wide("1289", 3, 44, LENGTH, 0.7), 150), -26),
    "rainWindow": lambda: level(cut(wide("1289", 12, 50, LENGTH, 0.5), 120, 1500), -28),
    "vinyl": lambda: level(cut(grains("0587", 1.7, 3.1, 0.9), 150, 7000), -32),
    "radio": lambda: level(cut(grains("2623", 9.8, 13.6, 1.4), 250, 4200), -32),
    "tape": lambda: level(cut(grains("0565", 1.2, 10.2, 2.2), 60, 7000), -34),
}
shots = {
    "thunder1": lambda: shot(take("3113", 0.2), 0.25, 1.2), "thunder2": lambda: shot(take("3180", 0, 9), 0.05, 3),
    "tune": lambda: shot(cut(take("2617", 0.3, 2.6), 250, 5200), 0.03, 0.12),
    "needleDown": lambda: shot(take("0587", hit("0587", 0.55), 1.5), 0.003, 0.7), "needleUp": lambda: shot(take("0588", hit("0588", 11.95), 0.5), 0.004, 0.25),
    "play": lambda: shot(take("0565", hit("0565", 0.3, span=0.6), 0.6), 0.003, 0.3), "doorOpen": lambda: shot(take("0571", hit("0571", 13.9), 0.9), 0.003, 0.3), "doorShut": lambda: shot(take("0571", hit("0571", 28.5), 0.55), 0.003, 0.2),
    "tapeIn": lambda: shot(take("2690", 0.2, 1.15), 0.02, 0.2), "tapeOut": lambda: shot(take("2694", 3.0, 1.05), 0.02, 0.25),
    "typing": lambda: shot(take("1728", hit("1728", 2.5), 1.25), 0.004, 0.1), "strike": lambda: shot(cut(take("1271", hit("1271", 4.15), 2.0), 90), 0.004, 0.9),
    "switch": lambda: shot(take("0540", hit("0540", 0.3), 0.42), 0.002, 0.15), "neon": lambda: shot(neon("2120"), 0.004, 0.2),
}


def write(name, x, rate):
    TARGET.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-", "-map_metadata", "-1", "-c:a", "libmp3lame", "-b:a", rate, TARGET / f"{name}.mp3"], input=x.astype(np.float32).tobytes(), check=True)


ready = [(name, soft(loop(make())), "96k") for name, make in loops.items()]
for name, make in shots.items():
    x = make()
    ready.append((name, x / np.abs(x).max() * 0.7, "96k"))
with ThreadPoolExecutor(4) as pool:
    list(pool.map(lambda one: write(*one), ready))
for name, x, _ in ready:
    print(f"{name:11} {len(x) / RATE:6.2f} s  average {20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-9):6.1f} dB  peak {20 * np.log10(np.abs(x).max() + 1e-9):6.1f} dB")
