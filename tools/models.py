"""Blender: turn Poly Haven scans into two levels of detail per variant.
blender -b --python tools/models.py -- asset [asset...]
Foliage is reduced by collapsing edges, then dropping whole leaves at random and
enlarging the survivors so the plant keeps its cover (stochastic simplification)."""
import bpy, bmesh, sys, json, re
import numpy as np
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / ".cache/models", ROOT / ".cache/lod"
OUT.mkdir(exist_ok=True)
# asset: (triangles per variant near, middle, collapse floor before leaves are dropped)
B = {
 "flower_ursinia": (6500, 620), "flower_gazania": (3600, 480), "flower_empodium": (950, 300),
 "flower_heliophila": (9000, 900), "flower_stinkkruid": (8000, 700), "leipoldtia_schultzei": (22000, 2600),
 "cheiridopsis_succulent": (9000, 800), "crystalline_iceplant": (4000, 400),
 "didelta_spinosa": (26000, 4500), "othonna_cerarioides": (24000, 4000), "searsia_burchellii": (45000, 8000),
 "searsia_lucida": (40000, 7000), "wild_rooibos_bush": (9000, 2200),
 "quiver_tree_01": (60000, 12000), "quiver_tree_02": (50000, 10000),
 "bark_debris_01": (3000, 400), "dead_quiver_branch_01": (4000, 600), "dead_quiver_branch_02": (4000, 600),
 "dead_quiver_trunk": (6000, 800), "dry_quiver_leaf": (1500, 250),
 "namaqualand_boulder_02": (16000, 1800), "namaqualand_boulder_03": (16000, 1800), "namaqualand_boulder_04": (16000, 1800),
 "namaqualand_boulder_05": (10000, 1200), "namaqualand_boulder_06": (8000, 900), "namaqualand_boulders_01": (6000, 700),
 "namaqualand_cliff_01": (60000, 7000), "namaqualand_cliff_02": (110000, 12000),
 "namaqualand_rocks_01": (900, 110), "namaqualand_stones_01": (500, 70),
}
LEAFY = {"didelta_spinosa", "othonna_cerarioides", "searsia_burchellii", "searsia_lucida", "wild_rooibos_bush", "leipoldtia_schultzei",
         "flower_heliophila", "flower_stinkkruid", "cheiridopsis_succulent"}
FLOOR = {"flower_stinkkruid": .3, "flower_heliophila": .35, "leipoldtia_schultzei": .16, "cheiridopsis_succulent": .12}

def tris(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)
def collapse(o, target):
    n = tris(o)
    if n <= target: return
    m = o.modifiers.new("d", "DECIMATE"); m.ratio = target / n; m.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier="d")

def thin(o, target, seed=3):
    """Drop whole leaves; never drop the big connected parts (stems, trunks)."""
    n = tris(o)
    if n <= target: return
    me = o.data; nv = len(me.vertices)
    e = np.empty(len(me.edges) * 2, np.int64); me.edges.foreach_get("vertices", e); e = e.reshape(-1, 2)
    lab = np.arange(nv)
    while True:
        m = np.minimum(lab[e[:, 0]], lab[e[:, 1]]); new = lab.copy()
        np.minimum.at(new, e[:, 0], m); np.minimum.at(new, e[:, 1], m); new = new[new]
        if (new == lab).all(): break
        lab = new
    pv = np.empty(len(me.polygons), np.int64); me.polygons.foreach_get("loop_start", pv)
    lv = np.empty(len(me.loops), np.int64); me.loops.foreach_get("vertex_index", lv)
    face = lab[lv[pv]]; ids, inv, cnt = np.unique(face, return_inverse=True, return_counts=True)
    big = cnt > max(160, np.percentile(cnt, 99.3)); fixed = cnt[big].sum()
    p = max(.04, (target - fixed) / max(1, cnt[~big].sum()))
    if p >= 1: return
    keep = big | (np.random.default_rng(seed).random(len(ids)) < p)
    co = np.empty(nv * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    which = np.searchsorted(ids, lab); ok = (which < len(ids)); which[~ok] = 0; ok &= ids[which] == lab
    c = np.zeros((len(ids), 3)); np.add.at(c, which[ok], co[ok]); num = np.bincount(which[ok], minlength=len(ids)); c /= np.maximum(num, 1)[:, None]
    s = np.where(big, 1, min(2.1, p ** -.5)); co[ok] = c[which[ok]] + (co[ok] - c[which[ok]]) * s[which[ok]][:, None]
    me.vertices.foreach_set("co", co.ravel())
    dead = np.zeros(nv, bool); dead[ok] = ~keep[which[ok]]
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.flatnonzero(dead)], context="VERTS"); bm.to_mesh(me); bm.free()

for asset in sys.argv[sys.argv.index("--") + 1:]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SRC / asset / f"{asset}.gltf"))
    objs = sorted((o for o in bpy.data.objects if o.type == "MESH"), key=lambda o: o.name)
    out = []
    for i, o in enumerate(objs):
        bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
        o.parent = None
        bpy.ops.object.make_single_user(object=True, obdata=True)
        o.location = (0, 0, 0)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        # Sit upright assets on their own footprint centre.
        co = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
        base = co[co[:, 2] < co[:, 2].min() + .12 * np.ptp(co[:, 2])] if "boulder" not in asset and "cliff" not in asset else co
        mid = base.mean(0); shift = np.array([mid[0], mid[1], co[:, 2].min() if "boulder" in asset or "cliff" in asset or "rocks" in asset or "stones" in asset else 0])
        o.data.vertices.foreach_set("co", (co - shift).ravel())
        if asset not in LEAFY: bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.remove_doubles(threshold=1e-5); bpy.ops.object.mode_set(mode="OBJECT")
        full = tris(o)
        for lod, target in enumerate(B[asset]):
            c = o.copy(); c.data = o.data.copy(); c.name = c.data.name = f"{asset}.{i}.{lod}"
            bpy.context.collection.objects.link(c)
            bpy.ops.object.select_all(action="DESELECT"); c.select_set(True); bpy.context.view_layer.objects.active = c
            if asset in LEAFY:
                collapse(c, max(target, int(full * FLOOR.get(asset, .28)) if lod == 0 else int(full * FLOOR.get(asset, .28) * .45)))
                thin(c, target)
            else: collapse(c, target)
            out.append(c); print("LOD", asset, i, lod, full, "->", tris(c), flush=True)
    bpy.ops.object.select_all(action="DESELECT")
    for c in out: c.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(OUT / f"{asset}.gltf"), export_format="GLTF_SEPARATE", use_selection=True, export_materials="PLACEHOLDER",
                              export_apply=True, export_normals=True, export_tangents=False, export_yup=True)
