"""Pack textures as WebP. Diffuse carries alpha; the unused metal channel of ARM carries translucency."""
import json, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image
R = Path(__file__).resolve().parent.parent; C = R / ".cache"; T = R / "public/tex"
FOLIAGE = ("flower_", "leipoldtia", "cheiridopsis", "crystalline", "didelta", "othonna", "searsia", "wild_rooibos", "quiver_tree", "grass_")
HERO = ("flower_", "leipoldtia", "quiver_tree", "cheiridopsis")
def fit(im, s): return im if im.width <= s else im.resize((s, s), Image.LANCZOS)
def find(a, *names):
    for n in names:
        for p in (C / "maps" / a / f"{n}.jpg", *sorted((C / "models" / a / "textures").glob(f"*{n}_?k.jpg"))):
            if p.exists(): return p
def pack(job):
    a, part = job; pre = f"{part}_" if part else ""; out = f"{a}{'_' + part if part else ''}"
    fol = a.startswith(FOLIAGE); cliff = "cliff" in a
    S = 4096 if a == "namaqualand_cliff_02" else 2048 if a.startswith(HERO) or cliff or "boulder_0" in a else 1024
    # The glTF folder names parts as asset_part_diff; loose maps use capital names.
    d = Image.open(find(a, f"{pre}diff", "Diffuse") if part else find(a, "Diffuse", "diff")).convert("RGB")
    d = fit(d, S); mean = (np.asarray(d.resize((64, 64)), np.float32) / 255) ** 2.2
    al = C / "maps" / a / "Alpha.png"
    if al.exists():
        A = Image.open(al); A = (Image.fromarray((np.asarray(A) / 257).astype(np.uint8)) if A.mode.startswith("I") else A.convert("L")).resize(d.size, Image.LANCZOS)
        w = np.asarray(A.resize((64, 64)), np.float32)[..., None] / 255; mean = (mean * w).sum((0, 1)) / max(w.sum(), 1e-3)
        d.putalpha(A)
    else: mean = mean.mean((0, 1))
    d.save(T / f"{out}_diff.webp", quality=84, method=5, exact=True, alpha_quality=90)
    n = fit(Image.open(find(a, f"{pre}nor_gl")).convert("RGB"), min(S, 2048) if cliff or "boulder_0" in a else 1024)
    n.save(T / f"{out}_nor.webp", quality=88, method=5)
    m = np.asarray(fit(Image.open(find(a, f"{pre}arm")).convert("RGB"), 1024)).copy()
    tr = C / "maps" / a / "translucency.png"
    if tr.exists(): t = Image.open(tr); t = np.asarray(t.convert("RGB").convert("L") if not t.mode.startswith("I") else Image.fromarray((np.asarray(t) / 257).astype(np.uint8))); m[..., 2] = np.asarray(Image.fromarray(t).resize((m.shape[1], m.shape[0])))
    else: m[..., 2] = 170 if fol and part != "trunk" else 0
    Image.fromarray(m).save(T / f"{out}_arm.webp", quality=84, method=5)
    return out, dict(alpha=al.exists(), foliage=fol and part != "trunk", mean=[round(float(v), 4) for v in mean])
def ground(a):
    f = {p.stem: p for p in (C / "tex" / a).iterdir()}
    d = np.asarray(Image.open(f["Diffuse"]).convert("RGB")); h = Image.open(f["Displacement"])
    h = np.asarray(h, np.float32); h = h[..., 0] if h.ndim == 3 else h; h = np.interp(h, np.percentile(h, [1, 99]), [0, 255]).astype(np.uint8)
    Image.fromarray(np.dstack([d, np.maximum(h, 1)])).save(T / f"{a}_diffh.webp", quality=84, method=5, exact=True, alpha_quality=85)
    n = np.asarray(Image.open(f["nor_gl"]).convert("RGB")).copy(); r = np.asarray(Image.open(f["Rough"]).convert("L")); n[..., 2] = r
    Image.fromarray(n).save(T / f"{a}_norr.webp", quality=88, method=5)   # xy normal, z roughness
    return a, dict(mean=[round(float(v), 4) for v in ((d[::16, ::16] / 255.) ** 2.2).mean((0, 1))])
if __name__ == "__main__":
    jobs = []
    for d in sorted((C / "models").iterdir()): jobs += [(d.name, "trunk"), (d.name, "leaf")] if d.name == "quiver_tree_01" else [(d.name, "")]
    with ProcessPoolExecutor(6) as p:
        a = p.map(pack, jobs); b = p.map(ground, ["gravelly_sand", "sandy_gravel_02", "rock_face", "cliff_side"])
        (R / "public/materials.json").write_text(json.dumps({"models": dict(a), "ground": dict(b)}, indent=0))
