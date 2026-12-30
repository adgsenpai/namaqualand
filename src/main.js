import './net.js';
import * as T from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loader } from './assets.js';
import { loadWorld, seat, buildGround, traceGround, height, track, mask } from './world.js';
import { SPECIES, scatter, cliffs } from './scatter.js';
import { buildFlora } from './flora.js';
import { U } from './shade.js';
import { RayTracer } from './rt.js';
import { Pipeline } from './pipeline.js';
import { Player } from './player.js';
import { Sound } from './audio.js';
import { life } from './life.js';
import { Prints } from './prints.js';

const $ = (id) => document.getElementById(id), q = new URLSearchParams(location.search), canvas = $('view');
$('intro').classList.add('loading');
const renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
const gl = renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info'), gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '';
const touch = matchMedia('(pointer:coarse)').matches, weak = /Intel|SwiftShader|llvmpipe|Adreno|Mali|PowerVR|Radeon\(TM\) Graphics|Microsoft Basic/i.test(gpu);
const phone = touch && Math.min(screen.width, screen.height) < 1100;
const TIERS = {
  phone: { name: 'phone', small: true, texture: 1024, atlas: 2048, tile: 64, density: .75, reach: .62, shadow: 1024, far: 30, scale: .55, min: .36, rays: false, pixels: 1.35e6 },
  low: { name: 'low', small: true, texture: 1024, atlas: 2048, tile: 64, density: .5, reach: .6, shadow: 1024, far: 34, scale: .5, min: .34, rays: false, pixels: 1.3e6 },
  medium: { name: 'medium', texture: 1024, atlas: 4096, tile: 96, density: .65, reach: .8, shadow: 1536, far: 45, scale: .55, min: .4, rays: true, pixels: 2.1e6 },
  high: { name: 'high', texture: 4096, atlas: 4096, tile: 128, density: 1, reach: 1, shadow: 2048, far: 60, scale: .67, min: .45, rays: true, pixels: 3.7e6 },
};
const tier = TIERS[q.get('quality')] || (phone ? TIERS.phone : touch || weak ? TIERS.low : /NVIDIA|GeForce|Radeon RX|Apple M|Arc/i.test(gpu) ? TIERS.high : TIERS.medium);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.toneMapping = T.NoToneMapping; renderer.info.autoReset = false; renderer.autoClear = false; renderer.setClearColor(0, 0);

const scene = new T.Scene(), camera = new T.PerspectiveCamera(62, 1, .08, 900); scene.matrixWorldAutoUpdate = true;
const sun = new SunLight(0xffffff, 1); sun.castShadow = true; sun.shadow.mapSize.set(tier.shadow, tier.shadow); sun.shadow.camera.far = tier.far; sun.shadow.bias = -.00012; sun.shadow.normalBias = .018; sun.shadow.radius = 1.6; scene.add(sun);
const assets = loader(renderer, tier, (a, b) => { $('bar').value = a / b; });
const SKIES = { goegap_road: ['Sunset', 1.12], rogland_sunset: ['Golden hour', 1.0], goegap: ['Midday', 1.72], klippad_sunrise_2: ['Dawn', .92], rogland_overcast: ['Overcast', .95], rogland_moonlit_night: ['Moonlight', .2] };
const AIM = -Math.PI / 2 - .3;  // The sun stands over the open end of the valley.
let meta, pipeline, player, flora, creatures, rays, current, night = 0, sky0 = 1; const pmrem = new T.PMREMGenerator(renderer), sound = new Sound(), cache = {};

async function sky(name) {
  const m = (await (cache.meta ||= fetch('sky/skies.json').then(r => r.json())))[name], turn = AIM - Math.atan2(m.sun[2], m.sun[0]);
  const s = cache[name] ||= (async () => {
    const raw = new Uint8Array(await (await fetch(`sky/${name}.hdr`)).arrayBuffer()); let at = 0, line = ''; while (!line.startsWith('-Y')) { line = ''; while (raw[at] !== 10) line += String.fromCharCode(raw[at++]); at++; } const [, h, , w] = line.split(' ').map(Number), px = new Float32Array(w * h * 4), roll = Math.round((turn / 6.2831853 + .5) * w);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = at + (y * w + x) * 4, o = ((h - 1 - y) * w + (((x + roll) % w) + w) % w) * 4, k = raw[i + 3] ? 2 ** (raw[i + 3] - 136) : 0; px[o] = raw[i] * k; px[o + 1] = raw[i + 1] * k; px[o + 2] = raw[i + 2] * k; px[o + 3] = 1; }
    const half = new Uint16Array(px.length); for (let i = 0; i < px.length; i++) half[i] = T.DataUtils.toHalfFloat(Math.min(60000, px[i])); const env = new T.DataTexture(half, w, h, T.RGBAFormat, T.HalfFloatType); env.mapping = T.EquirectangularReflectionMapping; env.wrapS = T.RepeatWrapping; env.minFilter = T.LinearMipmapLinearFilter; env.magFilter = T.LinearFilter; env.generateMipmaps = true; env.needsUpdate = true;
    const view = new T.Texture(await createImageBitmap(await (await fetch(`sky/${name}.webp`)).blob(), { colorSpaceConversion: 'none' })); view.flipY = false; view.wrapS = T.RepeatWrapping; view.generateMipmaps = false; view.minFilter = view.magFilter = T.LinearFilter; view.needsUpdate = true; renderer.initTexture(view);
    return { env, view, pm: pmrem.fromEquirectangular(env).texture };
  })();
  const { env, view, pm } = await s, e = Math.asin(m.sun[1]); U.sunDir.value.set(Math.cos(AIM) * Math.cos(e), Math.sin(e), Math.sin(AIM) * Math.cos(e)).normalize(); current = name; night = name.includes('night') ? 1 : 0;
  const E = m.sunE, peak = Math.max(...E, 1e-4); sun.position.copy(U.sunDir.value).multiplyScalar(100); sun.color.setRGB(E[0] / peak, E[1] / peak, E[2] / peak, T.LinearSRGBColorSpace); sun.intensity = peak; sun.visible = peak > .01; scene.environment = pm;
  const lum = (a) => .2126 * a[0] + .7152 * a[1] + .0722 * a[2], total = lum(E) * (.35 + .65 * m.sun[1]) + lum(m.skyE); sky0 = SKIES[name][1] * 5.6 / total; pipeline.film.uniforms.tint.value.set(...(night ? [.72, .88, 1.3] : [1, 1, 1])); pipeline.film.uniforms.sat.value = night ? .72 : name === 'goegap' ? 1.08 : 1.12;
  const a = pipeline.air.uniforms, sv = new T.Vector3(...E); a.sky.value = view; a.env.value = env; a.k.value = m.k; a.skyShift.value = -turn / 6.2831853; a.sunE.value.copy(sv); a.haze.value = { goegap: .55, goegap_road: 1.5, klippad_sunrise_2: 1.6 }[name] || 1; a.skyGain.value.set(...(name === 'goegap' ? [6, 6.4, 5.2] : [1, 1, 1])); U.cloud.value = { klippad_sunrise_2: .75, goegap_road: .6, goegap: .7 }[name] || 0;
  if (rays) { const u = rays.uniforms; u.env.value = env; u.sunE.value.copy(sv); u.sky.value.set(...m.skyE).multiplyScalar(.318); u.spread.value = .009; } creatures?.sun.value.copy(sv); pipeline.film.uniforms.sunC.value.copy(sv).multiplyScalar(.02); pipeline.cut(); expose();
  document.querySelectorAll('#skies button').forEach(b => b.setAttribute('aria-pressed', b.dataset.sky === name));
}
const expose = () => { pipeline.film.uniforms.exposure.value = sky0 * 2 ** +$('exposure').value; };

let scale = tier.scale, auto = !q.has('scale'), manual = 0; if (!auto) scale = +q.get('scale');
function resize() {
  const ratio = Math.min(devicePixelRatio, Math.sqrt(tier.pixels / (innerWidth * innerHeight))); renderer.setPixelRatio(1); renderer.setSize(Math.round(innerWidth * ratio), Math.round(innerHeight * ratio), false); camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 1 ? 74 : camera.aspect > 1.9 ? 54 : 60; camera.updateProjectionMatrix();
  pipeline?.resize(canvas.width, canvas.height, scale); if (creatures) creatures.pixels.value = pipeline.h * 1.2; $('scaleOut').textContent = auto ? 'Automatic' : Math.round(scale * 100) + '%';
}

async function start() {
  const [w, materials] = await Promise.all([loadWorld(), fetch('materials.json').then(r => r.json())]); meta = w; const names = Object.keys(SPECIES), loaded = await Promise.all(names.map(assets.model)), meshes = Object.fromEntries(names.map((n, i) => [n, loaded[i]]));
  const faces = cliffs(meta); seat(faces, meshes); const list = scatter(meta, faces, Object.fromEntries(names.map(n => [n, meshes[n].length])), tier.density); const ground = buildGround(materials, assets.texture, tier); scene.add(ground.group);
  flora = buildFlora({ scene, renderer, tier, meshes, materials, texture: assets.texture, list });
  // The same rocks serve ray tracing and collisions.
  const solid = [], mat = new T.Matrix4(), rot = new T.Quaternion(), n = new T.Vector3(), up = new T.Vector3(0, 1, 0);
  for (const name of names.filter(n => SPECIES[n].rock === 2 && n !== 'namaqualand_boulders_01' || n === 'dead_quiver_trunk' || n.startsWith('quiver'))) { const id = name === 'quiver_tree_01' ? name + '_trunk' : name, c = materials.models[id].mean;
    for (const p of list[name]) { if (Math.hypot(p[0], p[2]) > 190) continue; n.set(p[5], Math.sqrt(Math.max(.05, 1 - p[5] ** 2 - p[6] ** 2)), p[6]); rot.setFromUnitVectors(up, n).multiply(new T.Quaternion().setFromAxisAngle(up, p[4])); mat.compose(new T.Vector3(p[0], p[1], p[2]), rot, new T.Vector3(p[3], p[3], p[3]));
      let g; if (name.startsWith('quiver')) { const b = meshes[name][0][0][0].boundingBox; g = new T.CylinderGeometry(.09, .16, (b.max.y) * .8, 7, 1).translate(0, b.max.y * .4, 0); g.deleteAttribute('normal'); } else { g = new T.BufferGeometry(); g.setAttribute('position', meshes[name][p[8]][1][0].attributes.position); g.setIndex(meshes[name][p[8]][1][0].index); }
      g.deleteAttribute('uv'); g = g.clone().applyMatrix4(mat); const k = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < k.length; i++) k[i] = Math.min(.8, c[i % 3] * 1.3); g.setAttribute('color', new T.BufferAttribute(k, 3)); g.setIndex([...g.index.array]); solid.push(g); } }
  const rocks = mergeGeometries(solid); rays = new RayTracer(renderer, tier.rays ? [...traceGround(), rocks] : null);
  pipeline = new Pipeline(renderer, scene, camera, rays); if (rays) rays.enabled = $('rays').checked; player = new Player(camera, canvas, rocks.clone()); const prints = tier.rays && new Prints(renderer); player.onStep = (s) => { sound.step(s, camera); if (prints && !s.rock) prints.step(player.pos, player.yaw, s.side); };
  creatures = await life(scene, assets); await assets.ready(); $('enter').textContent = 'Growing flowers'; await new Promise(r => setTimeout(r, 30)); flora.build(); resize(); await sky(q.get('sky') in SKIES ? q.get('sky') : 'goegap_road');
  const z0 = 14; player.place(track(z0) - 4.2, z0, -.6, -.03); if (q.has('at')) { const [x, z, yaw, pitch, eye] = q.get('at').split(',').map(Number); player.place(x, z, yaw, pitch || 0); if (eye) { player.eye = eye; player.low = eye < 1; player.apply(0); } }
  pipeline.vision.mode(q.get('vision') || 'Balanced'); $('vision').value = pipeline.vision.name; if (q.has('split')) { $('split').checked = true; pipeline.compare = .5; }
  renderer.compile(scene, camera); requestAnimationFrame(tick); $('enter').disabled = false; $('enter').textContent = 'Walk in'; $('bar').hidden = true; $('intro').classList.remove('loading'); if (q.has('auto')) enter(true);
  Object.assign(window, { NQ: { renderer, scene, camera, pipeline, player, flora, rays, tier, U, sound, sky, meta, list, sun, meshes, materials, ground, creatures, frames, T } });
}

const frames = []; let last = 0, time = 0, shown = 0, calm = 0, tracing = null;
function tick(now) {
  requestAnimationFrame(tick); const raw = now - last; last = now; const dt = Math.min(.05, raw / 1000 || .016); if (document.hidden) return;
  if (tracing) { tracing.render(); return; }
  frames.push(raw); if (frames.length > 240) frames.shift(); time += dt; const g = +$('breeze').value, gust = g * (.55 + .28 * Math.sin(time * .21) + .17 * Math.sin(time * .53 + 1.3)); U.time.value += dt * (.75 + .35 * g); U.gust.value = gust;
  player.update(dt); U.eye.value.copy(camera.position); U.trample.value.copy(player.pos); if (player.frozen) U.trample.value.y = 1e4, U.trample.value.x = 1e4;
  creatures.update(time, camera); camera.updateMatrixWorld(); flora.update(camera); renderer.info.reset(); pipeline.render(); sound.update(time, dt, camera, gust, night);
  if (now - shown > 500 && frames.length > 30) {
    const s = [...frames].sort((a, b) => a - b), mid = s[s.length >> 1]; shown = now; const v = pipeline.vision;
    if (!$('hud').hidden) $('stats').textContent = `${Math.round(1000 / mid)} fps\n${pipeline.w} × ${pipeline.h}${v.active ? `, UltraVision to ${canvas.width} × ${canvas.height}` : ''}${q.has('debug') ? `\n${(renderer.info.render.triangles / 1e6).toFixed(1)}M triangles, ${renderer.info.render.calls} draws\n${gpu}` : ''}`;
    // Resolution follows frame time in coarse steps, with a pause so it cannot oscillate.
    if (auto && now > calm) { const slow = s[(s.length * .7) | 0]; let next = scale; const gpuMs = pipeline.gpu || (slow < 13.5 ? 8 : 14); if (slow > 21) next = Math.max(tier.min, scale - (slow > 32 ? .12 : .06)); else if (gpuMs < 10.5 && slow < 18.5 && scale < 1) next = Math.min(1, scale + .08); if (next !== scale) { scale = next; resize(); frames.length = 0; calm = now + 1200; pipeline.gpu = 0; } }
  }
}
function enter(silent) { $('intro').classList.add('gone'); $('hud').hidden = false; player.frozen = false; canvas.focus(); if (!silent) { if (!touch) canvas.requestPointerLock?.()?.catch?.(() => {}); sound.start(flora.wide.filter(i => i.p[1] !== undefined && flora.kinds[i.k].name.startsWith('quiver')).map(i => new T.Vector3(i.p[0], i.p[1] + 2.4 * i.p[3], i.p[2]))).then(() => { $('output').options[1].disabled = !sound.wide; if (!sound.wide) $('output').options[1].textContent = '7.1.4 speakers (not detected)'; }); } if (touch) { $('keys').textContent = 'Left thumb walks, right thumb looks'; $('touch').hidden = false; document.body.classList.add('touch'); if (!silent && phone) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {}); navigator.wakeLock?.request('screen').catch(() => {}); } setTimeout(() => { $('keys').style.opacity = 0; }, 12000); }
$('enter').onclick = () => enter(); for (const [k, [label]] of Object.entries(SKIES)) { const b = document.createElement('button'); b.textContent = label; b.dataset.sky = k; b.onclick = () => sky(k); $('skies').append(b); }
const hold = (id, on, off) => { const b = $(id); b.addEventListener('pointerdown', (e) => { e.preventDefault(); on(b); }); if (off) for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, () => off(b)); };
hold('jump', () => { player.hop = true; }); hold('duck', (b) => { player.low = !player.low; b.setAttribute('aria-pressed', player.low); });
const panel = (open = $('panel').hidden) => { $('panel').hidden = !open; $('gear').setAttribute('aria-expanded', open); if (open) document.exitPointerLock?.(); };
$('gear').onclick = () => panel(); canvas.addEventListener('pointerdown', () => panel(false)); addEventListener('keydown', (e) => { if (e.code === 'Tab' && !$('hud').hidden && $('panel').hidden) { e.preventDefault(); panel(true); $('skies').querySelector('button').focus(); } if (e.code === 'Escape') panel(false); if (e.code === 'KeyH' && !e.target.closest('input,select')) $('stats').hidden = $('gear').hidden = !$('gear').hidden; });
$('vision').oninput = (e) => pipeline.vision.mode(e.target.value); $('split').oninput = (e) => { pipeline.compare = e.target.checked ? .5 : 0; }; $('exposure').oninput = expose; $('volume').oninput = (e) => sound.volume(+e.target.value); $('output').oninput = (e) => sound.output(e.target.value);
$('rays').oninput = (e) => { if (rays) rays.enabled = e.target.checked; }; if (!tier.rays) $('rays').parentElement.lastChild.textContent = ' Bounce light';
$('detail').value = TIERS[q.get('quality')] ? q.get('quality') : ''; $('detail').oninput = (e) => { const u = new URL(location.href); e.target.value ? u.searchParams.set('quality', e.target.value) : u.searchParams.delete('quality'); u.searchParams.set('at', [player.pos.x, player.pos.z, player.yaw, player.pitch].map(v => v.toFixed(2))); u.searchParams.set('sky', current); location.href = u; };
$('scale').oninput = (e) => { manual = +e.target.value; auto = manual < 25; scale = auto ? tier.scale : manual / 100; resize(); };
const save = () => { if (!tracing) pipeline.render(); canvas.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'namaqualand.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5e3); }); };
$('shot').onclick = $('save2').onclick = save;
$('photo').onclick = async () => { panel(false); $('hud').hidden = true; $('tracing').hidden = false; const say = (s) => { $('tracing').firstElementChild.textContent = s; }; say('Collecting geometry'); await new Promise(r => setTimeout(r, 60)); try { const { PhotoTracer } = await import('./photo.js'); tracing = await PhotoTracer.create(window.NQ, say); } catch (e) { console.error(e); say('Path tracing needs more graphics memory than this device has.'); } };
$('stop').onclick = () => { tracing?.dispose(); tracing = null; $('tracing').hidden = true; $('hud').hidden = false; pipeline.cut(); };
addEventListener('resize', () => { if (tracing) $('stop').click(); resize(); }); canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); $('intro').classList.remove('gone'); $('hint').textContent = 'The graphics device was reset. Reload the page to continue.'; });
start().catch((e) => { console.error(e); $('enter').textContent = 'Could not start'; $('hint').textContent = String(e.message || e); });
