"""Valley height field: ridged noise hills, granite koppies, a sand track, then hydraulic and thermal erosion."""
import numpy as np
from pathlib import Path
from PIL import Image
R = Path(__file__).resolve().parent.parent; N, SIZE = 1024, 640.
rng = np.random.default_rng(1659)
c = (np.arange(N) + .5) / N * SIZE - SIZE / 2; X, Z = np.meshgrid(c, c)
def noise(x, z, seed):
    g = np.random.default_rng(seed).random((256, 256)) * 2 * np.pi; xi, zi = np.floor(x).astype(int), np.floor(z).astype(int); u, v = x - xi, z - zi
    f = lambda t: t * t * t * (t * (t * 6 - 15) + 10)
    d = lambda a, b: np.cos(g[(zi + b) & 255, (xi + a) & 255]) * (u - a) + np.sin(g[(zi + b) & 255, (xi + a) & 255]) * (v - b)
    a, b = f(u), f(v); return 1.5 * ((d(0, 0) * (1 - a) + d(1, 0) * a) * (1 - b) + (d(0, 1) * (1 - a) + d(1, 1) * a) * b)
def fbm(s, o, seed, ridge=False):
    t, a, w = 0, 1, 0
    for i in range(o):
        n = noise(X / s * 2 ** i + 17 * i, Z / s * 2 ** i, seed + i); t = t + a * ((1 - 2 * abs(n)) if ridge else n); w += a; a *= .5
    return t / w
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
r = np.hypot(X * 1.0, Z * .82) + 26 * fbm(150, 3, 5)
gap = np.exp(-((X + 15) / 85) ** 2) * sm(-60, -150, Z)                  # open view towards the sun
rim = sm(105, 285, r) * (1 - .82 * gap)
h = 3.2 * fbm(95, 4, 11) + .5 * fbm(14, 3, 21) + rim * (38 + 34 * fbm(130, 6, 31, True))
koppies = [(33, -34, 24, 9.5), (-43, 8, 20, 7), (30, 48, 19, 6), (-34, -78, 22, 8), (70, 10, 24, 9)]
rock = np.zeros_like(h)
for x, z, w, a in koppies:
    d = np.hypot(X - x, Z - z) / w + .28 * fbm(17, 3, 41); m = sm(1, .15, d); h += a * m * (1 + .22 * fbm(9, 4, 47, True)) + m * .8 * fbm(6, 4, 43); rock = np.maximum(rock, sm(.95, .55, d))
# Erosion on the hills (pipe-free approximation: flow accumulation by repeated downhill routing).
def lap(a): return (np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 4 - a
cell = SIZE / N; flow = np.zeros_like(h)
for k in range(220):
    water = np.ones_like(h) if k % 20 == 0 else water
    drops = np.stack([h - np.roll(h, s, ax) for ax in (0, 1) for s in (1, -1)]); pos = np.maximum(drops, 0); tot = pos.sum(0) + 1e-6
    out = water * np.minimum(1, tot * 6); nw = water - out
    for (ax, s), p in zip(((0, 1), (0, -1), (1, 1), (1, -1)), pos): nw += np.roll(out * p / tot, -s, ax) * (np.roll(tot, -s, ax) > 0)
    water = nw; flow = flow * .985 + water * .015
    cut = np.minimum(.022 * np.sqrt(np.minimum(water, 40)) * pos.max(0), .25) * rim
    h = h - cut + .10 * lap(h) * (pos.max(0) > .75 * cell)
from scipy.ndimage import gaussian_filter
h = h * (1 - rim) + rim * (gaussian_filter(h, 1.9) + 1.1 * fbm(22, 4, 71, True) + .35 * fbm(5, 3, 81))   # hide routing streaks
track = 9 * np.sin(Z * .035) + 4 * np.sin(Z * .09 + 1); slope = 9 * .035 * np.cos(Z * .035) + .36 * np.cos(Z * .09 + 1)
dist = abs(X - track) / np.sqrt(1 + slope ** 2); path = sm(2.3, .9, dist + .5 * fbm(5, 3, 51)) * sm(165, 140, abs(Z))
soft = h.copy()
for _ in range(60): soft += .9 * lap(soft)
bed = sm(5.5, 1, dist) * sm(170, 130, abs(Z)); h = h * (1 - bed) + (soft - .12) * bed
gz, gx = np.gradient(h, cell); steep = np.hypot(gx, gz)
rock = np.clip(np.maximum(rock * .55, sm(.55, .95, steep)) + rim * .25, 0, 1)
lo, hi = float(h.min()), float(h.max()); q = ((h - lo) / (hi - lo) * 65535).round().astype(np.uint16)
b = lambda a: (np.clip(a, 0, 1) * 255).astype(np.uint8); out = R / "public/world"
Image.fromarray(np.dstack([q >> 8, q & 255, np.zeros_like(q)]).astype(np.uint8)).save(out / "height.png", optimize=True)
Image.fromarray(np.dstack([b(path), b(rock), b(flow / np.percentile(flow, 99.5))])).save(out / "mask.png", optimize=True)
import json; (out / "world.json").write_text(json.dumps(dict(size=SIZE, n=N, lo=lo, hi=hi, koppies=koppies)))
print("height", lo, hi, "inner", h[400:620, 400:620].min(), h[400:620, 400:620].max())
sh = np.clip(.5 + .5 * (-gx * .7 + gz * .5) / np.sqrt(1 + gx**2 + gz**2) * 1.6, 0, 1); Image.fromarray(np.dstack([b(sh), b(sh * (1 - .5 * path)), b(sh * (1 - .4 * rock))])).save(R / ".cache/terrain.png")
