"""Blender: read each 8k HDRI, separate the sun disc from the sky, write lighting data.
blender -b --python tools/sky.py -- name"""
import bpy, sys, json, numpy as np
from pathlib import Path
R = Path(__file__).resolve().parent.parent
n = sys.argv[-1]
im = bpy.data.images.load(str(R / f".cache/hdri/{n}_8k.hdr")); im.colorspace_settings.name = "Linear Rec.709"
W, H = im.size; a = np.empty(W * H * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(H, W, 4)[::-1, :, :3]
def down(x, f): return x[:x.shape[0]//f*f, :x.shape[1]//f*f].reshape(x.shape[0]//f, f, x.shape[1]//f, f, 3).mean((1, 3))
w = np.array([.2126, .7152, .0722], np.float32)
q = down(a, 4); lum = q @ w; h, wd = lum.shape
y, x = np.unravel_index(lum[: int(h * .53)].argmax(), (int(h * .53), wd))
th = (np.arange(h) + .5) / h * np.pi; ph = (np.arange(wd) + .5) / wd * 2 * np.pi
D = np.stack([np.sin(th)[:, None] * np.cos(ph), np.repeat(np.cos(th)[:, None], wd, 1), np.sin(th)[:, None] * np.sin(ph)], -1)
s = D[y, x]; ang = np.degrees(np.arccos(np.clip(D @ s, -1, 1)))
omega = np.sin(th)[:, None] * (np.pi / h) * (2 * np.pi / wd)
ring = lum[(ang > 3) & (ang < 5)]; cap = float(np.percentile(ring, 80)); near = ang < 3.5
over = np.maximum(q - np.minimum(q, q * (cap / np.maximum(lum, 1e-6))[..., None]), 0) * near[..., None]
E = (over * omega[..., None]).sum((0, 1))
sky = np.where(near[..., None], q - over, q)
up = np.maximum(D[..., 1], 0)[..., None]; skyE = (sky * omega[..., None] * up).sum((0, 1))
horizon = [float(v) for v in sky[int(h*.46):int(h*.49)].reshape(-1, 3).mean(0)]
json.dump(dict(sun=[float(v) for v in s], sunE=E.tolist(), skyE=skyE.tolist(), cap=cap, max=float(lum.max()), horizon=horizon), open(R / f".cache/sky/{n}.json", "w"))
print("SKY", n, "elev %.1f" % np.degrees(np.arcsin(s[1])), "sunE", E.round(2), "skyE", skyE.round(2), "cap %.2f max %.1f" % (cap, lum.max()), "median %.3f" % np.median(lum))
np.save(R / f".cache/sky/{n}_env.npy", down(sky, 4).astype(np.float32))
np.save(R / f".cache/sky/{n}_view.npy", np.minimum(a, 400).astype(np.float16))
