"""Blender: compose three patches of short spring grass from the scanned blades. blender -b --python tools/turf.py"""
import bpy, numpy as np
from pathlib import Path
from mathutils import Matrix, Vector
A = "grass_bermuda_01"; R = Path(__file__).resolve().parent.parent
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=str(R / f".cache/models/{A}/{A}.gltf"))
P = {}
for o in [o for o in bpy.data.objects if o.type == "MESH"]:
    m = o.matrix_world.to_3x3().to_4x4(); d = o.data.copy(); d.transform(m); P[o.name[len(A) + 1:]] = d
def pick(rng, dry):
    r = rng.random()
    k = [n for n in P if n.startswith("dead" if r < .12 + .5 * dry else "seedling" if r < .17 + .1 * dry else "flattened" if r < .22 else "medium" if r < .68 else "small")]
    return P[k[rng.integers(len(k))]]
out = []
for v, (radius, n, dry) in enumerate([(.2, 95, 0), (.15, 70, .15), (.17, 60, .75)]):
    for lod, (keep, grow) in enumerate([(1, 1), (.3, 1.65)]):
        rng = np.random.default_rng(40 + v); parts = []
        for i in range(int(n)):
            a, q, yaw, s, tx, ty, u = rng.random(7); d = radius * np.sqrt(q); mesh = pick(rng, dry)
            if u > keep: continue
            lean = .35 * (d / radius); M = Matrix.Translation((np.cos(a * 6.283) * d, np.sin(a * 6.283) * d, -.004)) @ Matrix.Rotation(lean, 4, Vector((-np.sin(a * 6.283), np.cos(a * 6.283), 0))) @ Matrix.Rotation(yaw * 6.283, 4, "Z") @ Matrix.Scale((.7 + .6 * s) * grow * (1.15 - .45 * d / radius), 4)
            c = mesh.copy(); c.transform(M); o = bpy.data.objects.new("p", c); bpy.context.collection.objects.link(o); parts.append(o)
        bpy.ops.object.select_all(action="DESELECT")
        for o in parts: o.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); o = parts[0]; o.name = o.data.name = f"{A}.{v}.{lod}"; out.append(o)
        print("TURF", v, lod, sum(len(p.vertices) - 2 for p in o.data.polygons))
bpy.ops.object.select_all(action="DESELECT")
for o in out: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(R / f".cache/lod/{A}.gltf"), export_format="GLTF_SEPARATE", use_selection=True, export_materials="PLACEHOLDER", export_apply=True, export_normals=True, export_tangents=False, export_yup=True)
