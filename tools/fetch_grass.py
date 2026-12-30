"""Ground-cover grass from outside the collection (Poly Haven, CC0)."""
import importlib.util, json, urllib.request
from pathlib import Path
R = Path(__file__).resolve().parent.parent / ".cache"; A = "grass_bermuda_01"; UA = {"User-Agent": "Mozilla/5.0 (scene-builder)"}
def get(u): return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=180).read()
def save(u, p):
    p.parent.mkdir(parents=True, exist_ok=True)
    if not p.exists(): p.write_bytes(get(u))
f = json.loads(get(f"https://api.polyhaven.com/files/{A}")); g = f["gltf"]["2k"]["gltf"]
save(g["url"], R / "models" / A / f"{A}.gltf")
for rel, i in g["include"].items(): save(i["url"], R / "models" / A / rel)
save(f["Alpha"]["2k"]["png"]["url"], R / "maps" / A / "Alpha.png")
