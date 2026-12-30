"""Download the Namaqualand collection (CC0) from Poly Haven into .cache/."""
import json, os, urllib.request, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent / ".cache"
UA = {"User-Agent": "Mozilla/5.0 (scene-builder)"}
def get(url): return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180).read()
def save(url, dest):
    dest = Path(dest)
    if dest.exists() and dest.stat().st_size: return
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".part"); tmp.write_bytes(get(url)); os.replace(tmp, dest)
assets = {k: v for k, v in json.loads(get("https://api.polyhaven.com/assets")).items() if "namaqualand" in v.get("collections", [])}
(ROOT / "assets.json").write_text(json.dumps(assets, indent=1))
HIRES = ("flower_", "quiver_tree")
HDRIS = ("goegap", "goegap_road", "rogland_sunset", "klippad_sunrise_2", "rogland_moonlit_night", "rogland_overcast")
jobs = []
for k, v in assets.items():
    jobs.append((v["thumbnail_url"], ROOT / "thumbs" / f"{k}.png"))
    files = json.loads(get(f"https://api.polyhaven.com/files/{k}"))
    if v["type"] == 0:
        if k in HDRIS:
            jobs.append((files["hdri"]["8k"]["hdr"]["url"], ROOT / "hdri" / f"{k}_8k.hdr"))
    elif v["type"] == 1:
        for name in ("Diffuse", "nor_gl", "Rough", "arm", "Displacement"):
            if name in files: jobs.append((files[name]["2k"]["jpg" if "jpg" in files[name]["2k"] else "png"]["url"], ROOT / "tex" / k / f"{name}.jpg"))
    else:
        g = files["gltf"]["2k" if k.startswith(HIRES) else "1k"]["gltf"]
        d = ROOT / "models" / k
        jobs.append((g["url"], d / f"{k}.gltf"))
        jobs += [(i["url"], d / rel) for rel, i in g["include"].items()]
with ThreadPoolExecutor(8) as p: list(p.map(lambda j: save(*j), jobs))
print(len(jobs), "files")
