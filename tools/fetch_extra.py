"""Alpha and translucency maps (the glTF exports omit them), sharper rock textures, and field recordings."""
import json, os, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent / ".cache"
UA = {"User-Agent": "Mozilla/5.0 (scene-builder)"}
def get(url): return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180).read()
def save(j):
    url, dest = j
    if dest.exists(): return
    dest.parent.mkdir(parents=True, exist_ok=True); dest.write_bytes(get(url))
SHARP = {"namaqualand_cliff_01": "4k", "namaqualand_cliff_02": "4k"}
models = [k for k, v in json.loads((ROOT / "assets.json").read_text()).items() if v["type"] == 2]
def plan(k):
    f = json.loads(get(f"https://api.polyhaven.com/files/{k}")); out = []
    res = SHARP.get(k, "2k")
    for m in ("Alpha", "translucency"):
        if m in f: e = f[m]["2k"]; out.append((e.get("png", e.get("jpg"))["url"], ROOT / "maps" / k / f"{m}.png"))
    if "boulder" in k or "cliff" in k:
        for m in ("Diffuse", "nor_gl", "arm"): out.append((f[m][res]["jpg"]["url"], ROOT / "maps" / k / f"{m}.jpg"))
    return out
with ThreadPoolExecutor(8) as p: list(p.map(save, sum(p.map(plan, models), [])))
