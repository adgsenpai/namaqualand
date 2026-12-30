"""Ear filters from Atmos Bridge (bridge/hrtf.py) and trimmed field recordings.
python3 tools/audio.py ~/code/dolby-linux-bridge /usr/share/libmysofa/MIT_KEMAR_normal_pinna.sofa"""
import json, struct, subprocess as sp, sys, tempfile
from pathlib import Path
import numpy as np
R = Path(__file__).resolve().parent.parent; C = R / ".cache/audio"; P = R / "public/audio"
sys.path.insert(0, sys.argv[1]); from bridge.hrtf import prepare, SURROUND
from bridge.audio import BUS
N = 384
with tempfile.TemporaryDirectory() as d:
    prepare(sys.argv[2], d); rows = []
    for ch in SURROUND:
        for ear in "LR":
            raw = (Path(d) / f"{ch}{ear}.wav").read_bytes(); at = raw.index(b"data"); v = np.frombuffer(raw[at + 8:], "<f4")
            rows.append(np.pad(v, (0, max(0, N - len(v))))[:N])
np.array(rows, "<f4").tofile(P / "ears.bin")
(P / "ears.json").write_text(json.dumps(dict(rate=48000, taps=N, channels=list(SURROUND), bus=BUS)))
def cut(src, out, af, *pre): sp.run(["ffmpeg", "-y", "-v", "error", *pre, "-i", str(C / src), "-ac", "1", "-ar", "48000", "-af", af, "-c:a", "libopus" if out.endswith("ogg") else "aac", "-b:a", "80k", str(P / out)], check=True)
cut("dove.ogg", "dove.m4a", "highpass=f=180,loudnorm=I=-20,afade=t=in:d=0.05,afade=t=out:st=2.7:d=0.17")
cut("bees.wav", "bees.m4a", "highpass=f=110,loudnorm=I=-23", "-ss", "20", "-t", "24")
cut("lark.mp3", "lark.m4a", "highpass=f=1400,afftdn=nr=14,loudnorm=I=-20", "-t", "40")
cut("cricket.ogg", "cricket.m4a", "highpass=f=2500,loudnorm=I=-24")
print({f.name: f.stat().st_size for f in P.iterdir()})
