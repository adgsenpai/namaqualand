// Texture and mesh loading with progress. Meshes become plain float geometry in model space.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const SMALL = new Set(['searsia_lucida', 'searsia_burchellii', 'othonna_cerarioides', 'didelta_spinosa', 'cheiridopsis_succulent', 'leipoldtia_schultzei']);
export function loader(renderer, tier, progress) {
  let done = 0, total = 0; const jobs = [];
  const track = (p) => { total++; const q = p.finally(() => progress(++done, total)); jobs.push(q); return q; };
  const max = renderer.capabilities.getMaxAnisotropy();
  function texture(url, kind = '') {
    const srgbInShader = /_(nor|norr|diffh|arm)\./.test(url), t = new T.Texture();
    t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = Math.min(max, kind === 'hero' ? 8 : 4); t.colorSpace = srgbInShader ? T.NoColorSpace : T.SRGBColorSpace; t.flipY = false;
    // Every surface samples with V pointing down, which is how glTF stores it.
    track((async () => {
      const blob = await (await fetch(tier.small ? url.replace('tex/', 'tex/s/') : url)).blob(); let image = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const limit = tier.texture; if (image.width > limit) { const r = limit / image.width, w = limit, h = Math.round(image.height * r); const small = await createImageBitmap(image, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); image.close(); image = small; }
      t.image = image; t.needsUpdate = true;
    })());
    return t;
  }
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const float = (a, n) => { const out = new Float32Array(a.count * n); for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = a.getComponent(i, k); return new T.BufferAttribute(out, n); };
  // [variant][lod] = [geometry per material]
  const model = (name) => track(gltf.loadAsync(`models/${tier.small && SMALL.has(name) ? 's/' : ''}${name}.glb`).then((g) => {
    g.scene.updateMatrixWorld(true); const out = [];
    g.scene.traverse((m) => {
      if (!m.isMesh) return;
      let node = m; while (node && !/\d+[._]?\d$/.test(node.userData.name || node.name)) node = node.parent;
      const id = (m.userData.name || m.parent?.userData.name || node?.userData.name || '').match(/\.(\d+)\.(\d)$/) || (node?.name || '').match(/(\d+?)([01])(?:_\d+)?$/);
      const v = +id[1], l = +id[2], q = new T.BufferGeometry();
      q.setAttribute('position', float(m.geometry.attributes.position, 3)); q.setAttribute('normal', float(m.geometry.attributes.normal, 3)); q.setAttribute('uv', float(m.geometry.attributes.uv, 2));
      q.setIndex(m.geometry.index); q.applyMatrix4(m.matrixWorld); q.computeBoundingBox(); ((out[v] ||= [])[l] ||= []).push(q);
    });
    // A few scans hover above their origin.
    if (!/boulder|cliff|rocks|stones/.test(name)) for (const v of out) { const low = Math.min(...v[0].map(g => g.boundingBox.min.y)); if (low > .004) for (const l of v) for (const g of l) { g.translate(0, -low - .01, 0); g.computeBoundingBox(); } }
    return out;
  }));
  return { fur: !tier.small, texture, model, track, ready: () => Promise.all(jobs) };
}
