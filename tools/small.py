"""Phone-sized copies of every texture: 1024 px for ground and big rock, 512 px for the rest."""
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from PIL import Image
T = Path(__file__).resolve().parent.parent / "public/tex"; S = T / "s"; S.mkdir(exist_ok=True)
def one(p):
    im = Image.open(p); big = any(k in p.name for k in ("cliff", "boulder_0", "gravel", "rock_face")); s = 1024 if big and "_arm" not in p.name else 512
    if im.width > s: im = im.resize((s, round(im.height * s / im.width)), Image.LANCZOS) if im.mode != "RGBA" else Image.merge("RGBA", [c.resize((s, round(im.height * s / im.width)), Image.LANCZOS) for c in im.split()])
    im.save(S / p.name, quality=76, method=5, exact=True, alpha_quality=80)
if __name__ == "__main__":
    with ProcessPoolExecutor(8) as p: list(p.map(one, sorted(T.glob("*.webp"))))
