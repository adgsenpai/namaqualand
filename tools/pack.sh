#!/bin/sh
# Quantise and compress every LOD set with meshopt.
cd "$(dirname "$0")/.."
ls .cache/lod/*.gltf | xargs -n1 basename | sed 's/.gltf//' | xargs -P6 -I{} npx gltf-transform meshopt .cache/lod/{}.gltf public/models/{}.glb --level high >/dev/null
