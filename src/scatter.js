// Where everything grows. Deterministic, so every visitor walks the same valley.
import * as T from 'three';
import { height, normal, bloom, track, mask, rng, noise, fbm, smooth } from './world.js';

// near / middle switch distances in metres, wind response, translucency
export const SPECIES = {
  flower_ursinia: { r: [3.4, 9], sway: 1, thin: .95 }, flower_gazania: { r: [3.6, 9], sway: .8, thin: .95 }, flower_empodium: { r: [4, 9], sway: 1, thin: .95 },
  flower_heliophila: { r: [3, 9], sway: 1.2, thin: .8 }, flower_stinkkruid: { r: [3, 9], sway: .9, thin: .8 }, crystalline_iceplant: { r: [3, 8], sway: .1, thin: .5 },
  grass_bermuda_01: { r: [3.4, 9], sway: .8, thin: .8, gain: 1.75 }, cheiridopsis_succulent: { r: [3.5, 10], sway: 0, thin: .35 }, leipoldtia_schultzei: { r: [4.5, 14], sway: .35, thin: .8 },
  didelta_spinosa: { r: [8, 30], sway: .5, thin: .9, big: 1 }, othonna_cerarioides: { r: [8, 30], sway: .4, thin: .5, big: 1 }, searsia_burchellii: { r: [9, 34], sway: .35, thin: .6, big: 1 },
  searsia_lucida: { r: [9, 32], sway: .4, thin: .6, big: 1 }, wild_rooibos_bush: { r: [6, 22], sway: .7, thin: .6, big: 1 },
  quiver_tree_01: { r: [16, 90], sway: .12, thin: .45, big: 1, parts: ['trunk', 'leaf'] }, quiver_tree_02: { r: [14, 80], sway: .12, thin: .45, big: 1 },
  bark_debris_01: { r: [4, 26], rock: 1 }, dead_quiver_branch_01: { r: [6, 40], rock: 1 }, dead_quiver_branch_02: { r: [6, 40], rock: 1 }, dead_quiver_trunk: { r: [8, 70], rock: 1 }, dry_quiver_leaf: { r: [4, 18], rock: 1 },
  namaqualand_boulder_02: { r: [16, 1e4], rock: 2 }, namaqualand_boulder_03: { r: [16, 1e4], rock: 2 }, namaqualand_boulder_04: { r: [16, 1e4], rock: 2 }, namaqualand_boulder_05: { r: [12, 1e4], rock: 2 }, namaqualand_boulder_06: { r: [10, 1e4], rock: 2 },
  namaqualand_boulders_01: { r: [8, 90], rock: 2 }, namaqualand_cliff_01: { r: [38, 1e4], rock: 2 }, namaqualand_cliff_02: { r: [60, 1e4], rock: 2 },
  namaqualand_rocks_01: { r: [4, 30], rock: 1 }, namaqualand_stones_01: { r: [3, 16], rock: 1 },
};
export function cliffs(meta) {
  const out = []; meta.koppies.forEach(([x, z, w], i) => {
    const toPath = Math.atan2(track(z) - x, 0), face = (turn, id, size, at) => { const dir = toPath + turn, s = Math.sin(dir), c = Math.cos(dir); out.push({ name: 'namaqualand_cliff_0' + id, size, dir, x: x + s * w * at, z: z + c * w * at, foot: height(x + s * w * (at + .16), z + c * w * (at + .16)) - .55 }); };
    if (i === 0) { face(.12, 2, 1, .5); face(2.35, 1, 1.15, .55); face(-1.7, 1, 1.05, .6); } else if (i === 1) { face(-.2, 1, 1.25, .55); face(1.45, 1, .95, .62); } else if (i === 3) { face(.25, 2, .85, .5); face(-1.8, 1, 1, .6); } else { face(.1, 1, 1.15, .55); face(2.1, 1, .95, .6); }
    // Smaller faces fill the gaps between them in two tiers, so that no flank is bare.
    const used = out.filter(f => Math.hypot(f.x - x, f.z - z) < w * 1.2).map(f => [f.dir, f.name.endsWith('02') ? .95 : .5]), q = rng(300 + i);
    for (let k = 0; k < 9; k++) { const turn = k * .698 + q() * .3, dir = toPath + turn; if (used.some(([d, r]) => Math.abs(Math.atan2(Math.sin(d - dir), Math.cos(d - dir))) < r)) continue; face(turn, 1, .85 + q() * .5, .5 + q() * .22); }
    for (let k = 0; k < 4; k++) face(k * 1.571 + q() * .9, 1, .8 + q() * .4, .16 + q() * .12);
  }); return out;
}
export function scatter(meta, faces, variants, density = 1) {
  const list = {}; for (const k in SPECIES) list[k] = []; // [x,y,z,scale,yaw,nx,nz,rand,variant]
  const n = new T.Vector3(), b = {}, R = rng(26);
  const put = (k, x, z, s, o = {}) => {
    normal(x, z, n, o.wide || .7); if (n.y < (k.includes('boulder') ? .7 : .77)) return; const tilt = o.tilt ?? .5, y = height(x, z) - (o.sink || 0);
    list[k].push([x, y, z, s, o.yaw ?? R() * 6.2832, n.x * tilt, n.z * tilt, R(), o.v ?? Math.min(variants[k] - 1, (R() * variants[k]) | 0)]);
  };
  const blocked = [];
  for (const f of faces) { list[f.name].push([f.x, f.foot, f.z, f.size, f.dir, 0, 0, .5, 0]); const s = Math.sin(f.dir), c = Math.cos(f.dir), W = f.name.endsWith('02') ? 9 : 3.6; for (let u = -W; u <= W; u += 1.8) blocked.push([f.x + c * u * f.size + s * .8, f.z - s * u * f.size + c * .8, 2.2 * f.size]); } const free = (x, z, r = 0) => blocked.every(([a, c, q]) => (a - x) ** 2 + (c - z) ** 2 > (q + r) ** 2);
  // Koppies: a scanned cliff embedded in each flank, then boulders tumbling from it.
  meta.koppies.forEach(([x, z, w, h], i) => {
    for (let k = 0; k < 60; k++) {
      const a = R() * 6.2832, d = w * (.12 + 1.02 * Math.sqrt(R())), px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d;
      if (Math.abs(px - track(pz)) < 3.4 || !free(px, pz, -1.2)) continue;
      const id = 2 + (R() * 5 | 0), s = (.55 + R() * R() * 1.25) * (id > 4 ? 1.35 : .95); put('namaqualand_boulder_0' + id, px, pz, s, { sink: (id === 2 ? .16 : .3) * s, tilt: 1, wide: 1.6 }); blocked.push([px, pz, 1.05 * s]);
    }
  });
  meta.koppies.forEach(([x, z, w]) => { for (let k = 0; k < 26; k++) {
    const a = R() * 6.2832, d = w * (.3 + .6 * R()), px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d; if (Math.abs(px - track(pz)) < 5 || !free(px, pz, .4)) continue;
    const id = [3, 4, 4, 5, 6][R() * 5 | 0], s = (1.3 + R() * 1.2) * (id > 4 ? 1.9 : 1); normal(px, pz, n, 2); if (n.y < .8) continue; put('namaqualand_boulder_0' + id, px, pz, s, { sink: .42 * s, tilt: .9, wide: 2 }); blocked.push([px, pz, 1.1 * s]);
  } });
  // Lone boulders beside the track and across the plain.
  for (const [x, z, id, s, yaw] of [[-4.6, 9, 4, .62, 1], [5.4, -9, 3, .72, 2.2], [-13.6, -21, 2, .9, .3], [15.5, 3, 4, .95, 4], [13, 6.2, 6, .9, 1], [-13, 27, 3, 1, 5], [1.4, 25.5, 5, 1.1, 2], [-3, -48, 4, 1.05, 3], [16, -58, 2, 1.2, 1.4]]) { put('namaqualand_boulder_0' + id, x, z, s, { sink: .22 * s, yaw, tilt: .7, wide: 1.5 }); blocked.push([x, z, 1.05 * s]); }
  for (let i = 0; i < 520; i++) {
    const a = R() * 6.2832, d = 30 + 260 * Math.sqrt(R()), x = Math.sin(a) * d, z = Math.cos(a) * d; if (Math.abs(x - track(z)) < 4 || !free(x, z, 1) || fbm(x * .04, z * .04, 71) < .5) continue;
    const id = 2 + (R() * 5 | 0), s = (.5 + R() * R() * 1.8) * (1 + 1.6 * smooth(90, 200, d)); put('namaqualand_boulder_0' + id, x, z, s, { sink: .28 * s, tilt: .7, wide: 1.6 }); blocked.push([x, z, 1.05 * s]);
  }
  // Quiver trees stand on the rocky ground around the koppies.
  const trees = [[8.6, -17, 0, 1.25], [-7.4, -6, 1, 1.15], [20, -14, 0, 1.4], [11.5, -29, 1, 1.35], [-24, 0, 0, 1.3], [-27.5, 13, 1, 1.4], [-17, -62, 0, 1.45], [17, 38, 0, 1.3], [39, 33, 1, 1.4]];
  for (let i = 0; i < 260 && trees.length < 60; i++) {
    const [x, z, w] = meta.koppies[i % meta.koppies.length], a = R() * 6.2832, d = w * (.25 + 1.15 * R()), px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d;
    if (Math.abs(px - track(pz)) > 4 && free(px, pz, .5) && trees.every(t => (t[0] - px) ** 2 + (t[1] - pz) ** 2 > 14)) trees.push([px, pz, R() < .6 ? 0 : 1, 1 + R() * .7]);
  }
  for (const [x, z, kind, s] of trees) {
    put(kind ? 'quiver_tree_02' : 'quiver_tree_01', x, z, s, { tilt: .1, sink: .06, v: 0 }); blocked.push([x, z, .5]);
    for (let i = 0; i < 5; i++) { const a = R() * 6.28, d = .4 + R() * 1.7; const k = ['dry_quiver_leaf', 'dry_quiver_leaf', 'dead_quiver_branch_01', 'bark_debris_01', 'dead_quiver_branch_02'][i]; const c = list[k].length; put(k, x + Math.sin(a) * d, z + Math.cos(a) * d, .8 + R() * .5, { tilt: 1 }); if (k.includes('branch') && list[k].length > c) { const p = list[k].at(-1), t = R() * 6.28; p[5] = Math.sin(t) * .97; p[6] = Math.cos(t) * .97; p[1] += .05; } }
  }
  for (const [x, z, yaw] of [[10.2, -20.5, 1], [-22, -4, 3], [-30, 20, 5]]) { put('dead_quiver_trunk', x, z, 1.1, { yaw: 0 }); const p = list.dead_quiver_trunk.at(-1); p[5] = Math.sin(yaw) * .985; p[6] = Math.cos(yaw) * .985; p[1] += .12; }
  // Shrubs
  for (let i = 0; i < 5200 * Math.min(1, density + .2); i++) {
    const a = R() * 6.2832, d = 3 + 175 * Math.pow(R(), .62), x = Math.sin(a) * d, z = Math.cos(a) * d; bloom(x, z, b);
    if (b.path > .04 || Math.abs(x - track(z)) < 3 || !free(x, z, .25)) continue;
    const thicket = fbm(x * .055, z * .055, 81) + b.rock * .34 - b.cover * .2; if (thicket < .5 + R() * .2) continue;
    const t = R(), near = Math.abs(x - track(z)) < 6;
    const k = near ? (t < .6 ? 'wild_rooibos_bush' : 'othonna_cerarioides') : t < .22 ? 'didelta_spinosa' : t < .5 ? 'othonna_cerarioides' : t < .64 ? 'searsia_burchellii' : t < .8 ? 'searsia_lucida' : 'wild_rooibos_bush';
    const s = k === 'searsia_burchellii' ? .45 + R() * .3 : k === 'searsia_lucida' ? .5 + R() * .4 : k === 'wild_rooibos_bush' ? .9 + R() * .7 : .55 + R() * .45;
    put(k, x, z, s, { tilt: .15, sink: .02 }); blocked.push([x, z, k.startsWith('searsia') ? .7 * s : .35 * s]);
  }
  for (let i = 0; i < 6500 * density; i++) {
    const a = R() * 6.2832, d = 95 + 200 * Math.sqrt(R()), x = Math.sin(a) * d, z = Math.cos(a) * d; if (Math.max(Math.abs(x), Math.abs(z)) > 300 || Math.abs(x - track(z)) < 4 || fbm(x * .03, z * .03, 84) < .4 + R() * .18) continue;
    const t = R(), k = t < .34 ? 'didelta_spinosa' : t < .68 ? 'othonna_cerarioides' : t < .84 ? 'searsia_burchellii' : 'searsia_lucida'; put(k, x, z, (k[0] === 's' ? .7 : 1.05) * (1 + R() * .9), { tilt: .15, sink: .05 });
  }
  // Grid lookups keep the flower tests fast.
  const G = new Map(); for (const q of blocked) { const m = Math.ceil(q[2] / 4); for (let i = -m; i <= m; i++) for (let j = -m; j <= m; j++) { const key = ((q[0] / 4 | 0) + i) * 1000 + (q[1] / 4 | 0) + j; (G.get(key) || G.set(key, []).get(key)).push(q); } }
  const clear = (x, z, r) => !(G.get((x / 4 | 0) * 1000 + (z / 4 | 0)) || []).some(([a, c, q]) => (a - x) ** 2 + (c - z) ** 2 < (q * .8 + r) ** 2);
  const sow = (inner, outer, step, grow) => {
    for (let z = -outer; z < outer; z += step) for (let x = -outer; x < outer; x += step) {
      const px = x + (R() - .5) * step * 1.5, pz = z + (R() - .5) * step * 1.5, d = Math.max(Math.abs(px), Math.abs(pz)); if (d < inner || d >= outer) continue;
      bloom(px, pz, b); if (b.open < .05 && b.rock < .3) continue; if (!clear(px, pz, .1)) continue;
      let t = R(); const s = grow * (.85 + R() * .6);
      if ((t -= b.orange * .94) < 0) put(R() < .84 ? 'flower_ursinia' : 'flower_gazania', px, pz, s * 1.3, { tilt: .6 });
      else if ((t -= b.yellow * .8) < 0) put(R() < .5 ? 'flower_empodium' : 'flower_stinkkruid', px, pz, s * 1.25, { tilt: .6 });
      else if ((t -= b.white * .55) < 0) put('flower_heliophila', px, pz, s * .62, { tilt: .4 });
      else if ((t -= b.purple * .22) < 0) put('leipoldtia_schultzei', px, pz, s * .62, { tilt: .7 });
      else if (d < 95 && R() < .05) { const k = b.rock > .2 ? 'cheiridopsis_succulent' : R() < .55 ? 'crystalline_iceplant' : 'flower_stinkkruid'; if (b.path < .1) put(k, px, pz, s * (k[1] === 'h' ? .8 : 1.3), { tilt: .8 }); }
    }
  };
  sow(0, 58, .19 / Math.sqrt(density), .95); sow(58, 112, .42 / Math.sqrt(density), 1.35); sow(112, 200, .85 / Math.sqrt(density), 2.1);
  // Short spring grass between the flowers.
  for (const [inner, outer, step, grow] of [[0, 34, .5, 1], [34, 62, .85, 1.5]]) { const st = step / Math.sqrt(density); for (let z = -outer; z < outer; z += st) for (let x = -outer; x < outer; x += st) {
    const px = x + (R() - .5) * st * 1.6, pz = z + (R() - .5) * st * 1.6, d = Math.max(Math.abs(px), Math.abs(pz)); if (d < inner || d >= outer) continue; bloom(px, pz, b);
    const wet = noise(px * .21, pz * .21, 66), edge = smooth(.04, .2, b.path) * (1 - smooth(.3, .5, b.path)); if (R() > b.open * (.12 + 1.05 * smooth(.3, .62, wet) * (.35 + b.cover)) + .5 * edge || !clear(px, pz, .02)) continue;
    put('grass_bermuda_01', px, pz, grow * (.75 + R() * .75), { tilt: .8, v: wet < .4 || R() < .16 ? 2 : R() < .55 ? 0 : 1 }); } }
  // Loose stone, denser near rock and along the edges of the track.
  for (let i = 0; i < 26000; i++) {
    const x = (R() - .5) * 170, z = (R() - .5) * 190; bloom(x, z, b); const edge = smooth(.03, .3, b.path) * (1 - smooth(.7, .98, b.path));
    if (R() > .12 + .75 * edge + .8 * b.rock + .25 * (1 - b.cover) * smooth(.45, .62, noise(x * .2, z * .2, 5))) continue;
    if (b.path > .85 && R() < .85) continue; const big = R() < .22 + b.rock * .2; if (big && b.path > .5) continue;
    put(big ? 'namaqualand_rocks_01' : 'namaqualand_stones_01', x, z, big ? .4 + R() * R() * 1.4 : .35 + R() * .9, { tilt: 1, sink: big ? .02 : .006 });
  }
  for (let i = 0; i < 260; i++) { const [x, z, w] = meta.koppies[i % 5], a = R() * 6.28, d = w * (.6 + .7 * R()), px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d; if (Math.abs(px - track(pz)) > 4.6) put('namaqualand_boulders_01', px, pz, .6 + R() * .9, { tilt: 1, sink: .05 }); }
  // Scree: broken rock that has rolled down each koppie and collected around its foot.
  for (let i = 0; i < 5200; i++) { const [x, z, w] = meta.koppies[i % meta.koppies.length], a = R() * 6.28, d = w * (.42 + .72 * Math.sqrt(R())), px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d;
    if (Math.abs(px - track(pz)) < 3 || noise(px * .33, pz * .33, 91) < .36 + R() * .22) continue; const big = R() < .3; put(big ? 'namaqualand_rocks_01' : 'namaqualand_stones_01', px, pz, big ? .6 + R() * R() * 2.2 : .6 + R() * 1.3, { tilt: 1, sink: big ? .04 : .01 }); }
  return list;
}
