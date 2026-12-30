"""Sky view as WebP (invertible Reinhard + gamma), lighting map as Radiance HDR."""
import json, numpy as np
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from PIL import Image
R = Path(__file__).resolve().parent.parent; C = R / ".cache/sky"; P = R / "public/sky"
def hdr(path, a):
    h, w, _ = a.shape; m = np.maximum(a.max(-1), 1e-9); f, e = np.frexp(m); s = f * 256 / m
    px = np.concatenate([np.clip(a * s[..., None], 0, 255), (e + 128)[..., None]], -1).astype(np.uint8); px[m < 1e-8] = 0
    path.write_bytes(b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y %d +X %d\n" % (h, w) + px.tobytes())
def go(n):
    meta = json.loads((C / f"{n}.json").read_text())
    env = np.load(C / f"{n}_env.npy"); env = env[:env.shape[0]//2*2].reshape(env.shape[0]//2, 2, env.shape[1]//2, 2, 3).mean((1, 3)); hdr(P / f"{n}.hdr", env)
    v = np.load(C / f"{n}_view.npy", mmap_mode="r"); H = v.shape[0]; top = np.asarray(v[: int(H * .5625)], np.float32)   # zenith to 11 degrees below the horizon
    k = float(np.median(env[: env.shape[0] // 2] @ np.array([.2126, .7152, .0722]))) * 1.6; t = top / k; t = t / (1 + t)
    b = (np.clip(t, 0, 1) ** (1 / 2.2) * 255 + np.random.default_rng(1).random(top.shape, np.float32)).clip(0, 255).astype(np.uint8)
    Image.fromarray(b).resize((6144, int(3072 * .5625)), Image.LANCZOS).save(P / f"{n}.webp", quality=86, method=4)
    meta["k"] = k; return n, meta
if __name__ == "__main__":
    with ProcessPoolExecutor(2) as p: (P / "skies.json").write_text(json.dumps(dict(p.map(go, [f.stem for f in C.glob("*.json")]))))
