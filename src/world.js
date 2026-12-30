// Terrain data, species patches and the ground surface.
import * as T from 'three';
import { patch } from './shade.js';

export const SIZE = 640, HALF = SIZE / 2;
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function rng(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hash = (x, z, s) => { let h = Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(s, 2147483647 / 7 | 0) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function noise(x, z, s = 0) {
  const i = Math.floor(x), j = Math.floor(z); let u = x - i, v = z - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  return (hash(i, j, s) * (1 - u) + hash(i + 1, j, s) * u) * (1 - v) + (hash(i, j + 1, s) * (1 - u) + hash(i + 1, j + 1, s) * u) * v;
}
export const fbm = (x, z, s) => .55 * noise(x, z, s) + .29 * noise(x * 2.1, z * 2.1, s + 1) + .16 * noise(x * 4.3, z * 4.3, s + 2);

let N, H, M; // samples, heights, masks (track, rock, flow)
async function pixels(url) {
  const bitmap = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true });
  c.drawImage(bitmap, 0, 0); return c.getImageData(0, 0, bitmap.width, bitmap.height).data;
}
export async function loadWorld() {
  const [meta, h, m] = await Promise.all([fetch('world/world.json').then(r => r.json()), pixels('world/height.png'), pixels('world/mask.png')]);
  N = meta.n; H = new Float32Array(N * N); M = m;
  for (let i = 0; i < N * N; i++) H[i] = meta.lo + (h[i * 4] * 256 + h[i * 4 + 1]) / 65535 * (meta.hi - meta.lo);
  return meta;
}
function cell(x, z) {
  const u = Math.min(N - 1.001, Math.max(0, (x + HALF) / SIZE * N - .5)), v = Math.min(N - 1.001, Math.max(0, (z + HALF) / SIZE * N - .5));
  const i = u | 0, j = v | 0; return [j * N + i, u - i, v - j];
}
export function height(x, z) {
  const [k, u, v] = cell(x, z); return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + N] * (1 - u) + H[k + N + 1] * u) * v;
}
export function mask(x, z, c) {
  const [k, u, v] = cell(x, z), a = k * 4 + c, b = (k + N) * 4 + c;
  return ((M[a] * (1 - u) + M[a + 4] * u) * (1 - v) + (M[b] * (1 - u) + M[b + 4] * u) * v) / 255;
}
// Raise the hill behind each scanned cliff to the cliff's own profile, so the open back of the
// scan is buried and its top edge meets the ground.
export function seat(cliffs, meshes) {
  const cell_ = SIZE / N;
  for (const { name, x, z, foot, size, dir } of cliffs) {
    const g = meshes[name][0][0][0], p = g.attributes.position, b = g.boundingBox, st = .55, nu = Math.ceil((b.max.x - b.min.x) / st) + 1, nv = Math.ceil((b.max.z - b.min.z) / st) + 1, G = new Float32Array(nu * nv).fill(-1);
    for (let i = 0; i < p.count; i++) { const k = Math.round((p.getX(i) - b.min.x) / st) + nu * Math.round((p.getZ(i) - b.min.z) / st); if (p.getY(i) > G[k]) G[k] = p.getY(i); }
    // Each column: walk from the front (+z) to the back and never step down.
    for (let u = 0; u < nu; u++) { let top = -1; for (let v = nv - 1; v >= 0; v--) { const k = u + nu * v; if (G[k] < 0) G[k] = top; else top = G[k]; } }
    const s = Math.sin(dir), c = Math.cos(dir), R = 26 * size + 8, i0 = Math.floor((x - R + HALF) / cell_), j0 = Math.floor((z - R + HALF) / cell_), m = Math.ceil(2 * R / cell_);
    for (let j = Math.max(0, j0); j < Math.min(N, j0 + m); j++) for (let i = Math.max(0, i0); i < Math.min(N, i0 + m); i++) {
      const wx = (i + .5) * cell_ - HALF - x, wz = (j + .5) * cell_ - HALF - z, lx = (wx * c - wz * s) / size, lz = (wx * s + wz * c) / size, u = (lx - b.min.x) / st, v = (lz - b.min.z) / st; if (v > nv - 1) continue;
      const side = Math.max(0, -u, u - nu + 1) * st * size, back = Math.max(0, -v) * st * size, uc = Math.max(0, Math.min(nu - 1, u)), vc = Math.max(0, v); let a = 0, w = 0;
      for (let q = -1; q <= 1; q++) for (let r = 0; r <= 1; r++) { const h = G[Math.max(0, Math.min(nu - 1, Math.round(uc) + q)) + nu * Math.min(nv - 1, Math.round(vc) + r)]; if (h >= 0) { a += h; w++; } } if (!w) continue;
      const wave = 1 + .35 * (noise(wx * .16 + x, wz * .16, 12) - .5), fade = smooth(4.5 * wave, .3, side) * smooth(11 * wave, 1.2, back), k = j * N + i, rough = back + side > .5 ? (Math.abs(noise(wx * .33 + x, wz * .33, 14) - .5) * 2.6 + Math.abs(noise(wx * .9, wz * .9 + z, 15) - .5) * 1.1 - .75) * smooth(.5, 3, back + side) : 0, t = foot + (a / w * .97 - .42) * size + rough; if (t > H[k]) { H[k] += (t - H[k]) * fade; M[k * 4 + 1] = Math.max(M[k * 4 + 1], 200 * fade); }
    }
  }
}
export function normal(x, z, out, e = .7) {
  return out.set(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize();
}
export const track = z => 9 * Math.sin(z * .035) + 4 * Math.sin(z * .09 + 1);

// Relative cover of the five colour groups at a point. Real Namaqualand displays grow in drifts:
// orange daisies on disturbed sand, white and purple around rock.
export function bloom(x, z, out) {
  const path = mask(x, z, 0), rock = mask(x, z, 1), open = (1 - smooth(.22, .75, path)) * (1 - smooth(.3, .62, rock));
  const warp = 5 * noise(x * .09, z * .09, 90);
  const drift = fbm((x + warp) * .034, (z - warp) * .034, 7), a = fbm(x * .05 + 9, z * .05, 21), b = fbm(x * .043, z * .043 + 40, 33), gaps = noise(x * .42, z * .42, 60);
  const cover = open * smooth(.27, .42, drift) * (.45 + .55 * smooth(.16, .42, gaps)) * (1 - .82 * smooth(130, 215, Math.hypot(x, z)));
  const purple = smooth(.58, .72, a) * 1.1, yellow = smooth(.53, .66, b), white = smooth(.56, .7, fbm(x * .06, z * .06, 47));
  out.orange = cover * Math.max(0, 1 - .85 * purple - .55 * yellow - .4 * white); out.purple = cover * purple * .8 + open * .06;
  out.yellow = cover * yellow; out.white = cover * white * .8; out.open = open; out.cover = cover; out.rock = rock; out.path = path;
  return out;
}

const TINT = { orange: [.66, .235, .022], yellow: [.62, .45, .04], white: [.55, .53, .46], purple: [.42, .085, .27], green: [.085, .1, .03] };
export function groundColour(b, out) {
  // Vegetated ground as seen from far away: petals over foliage over sand.
  const w = Math.min(1, b.orange + b.yellow + b.white + b.purple); let s = b.orange + b.yellow + b.white + b.purple + 1e-5;
  for (let i = 0; i < 3; i++) { const petal = (TINT.orange[i] * b.orange + TINT.yellow[i] * b.yellow + TINT.white[i] * b.white + TINT.purple[i] * b.purple) / s; out[i] = petal * .7 + TINT.green[i] * .3; }
  out[3] = w; return out;
}

export function buildGround(materials, loadTexture, tier) {
  const group = new T.Group(), b = {}, c = [0, 0, 0, 0], B = 512, span = 440;
  const data = new Uint8Array(B * B * 4);
  for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) {
    groundColour(bloom((i + .5) / B * span - span / 2, (j + .5) / B * span - span / 2, b), c);
    for (let k = 0; k < 3; k++) data[(j * B + i) * 4 + k] = Math.sqrt(c[k]) * 255; data[(j * B + i) * 4 + 3] = c[3] * 255;
  }
  const map = new T.DataTexture(data, B, B); map.minFilter = T.LinearMipmapLinearFilter; map.magFilter = T.LinearFilter; map.generateMipmaps = true; map.needsUpdate = true;
  const md = new Uint8Array(M.buffer.slice(0)), masks = new T.DataTexture(md, N, N); masks.minFilter = T.LinearMipmapLinearFilter; masks.magFilter = T.LinearFilter; masks.generateMipmaps = true; masks.needsUpdate = true;
  const names = ['gravelly_sand', 'sandy_gravel_02', 'rock_face', 'cliff_side'], tex = {};
  names.forEach((n, i) => { tex['gD' + i] = { value: loadTexture(`tex/${n}_diffh.webp`, 'hero') }; tex['gN' + i] = { value: loadTexture(`tex/${n}_norr.webp`, 'hero') }; });
  const material = new T.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  patch(material, {
    uniforms: { ...tex, bloomMap: { value: map }, maskMap: { value: masks } },
    vertexHead: 'varying vec3 gP; varying vec3 gNw;', vertexBegin: '#include <begin_vertex>\n gP = position; gNw = normal;',
    fragmentHead: `varying vec3 gP; varying vec3 gNw;
      uniform sampler2D gD0, gD1, gD2, gD3, gN0, gN1, gN2, gN3, bloomMap, maskMap; vec4 gNR; float gCav, gSteep, gField; vec2 gPrint; ${tier.rays ? 'uniform sampler2D prints; uniform vec3 printAt;' : ''} vec3 gCn; vec2 gX, gY;
      float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); 
        vec4 h=fract(sin(vec4(dot(i,vec2(127.1,311.7)),dot(i+vec2(1,0),vec2(127.1,311.7)),dot(i+vec2(0,1),vec2(127.1,311.7)),dot(i+1.,vec2(127.1,311.7))))*43758.5453); return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y); }
      // Two rotated scales hide the tile period.
      void layer(sampler2D d, sampler2D n, vec2 p, float s, float mixer, out vec4 col, out vec4 nr){
        vec2 a=p/s, b=mat2(.8,.6,-.6,.8)*p/(s*1.73)+.37; vec2 ax=gX/s, ay=gY/s, bx=mat2(.8,.6,-.6,.8)*gX/(s*1.73), by=mat2(.8,.6,-.6,.8)*gY/(s*1.73); vec4 c0=textureGrad(d,a,ax,ay), c1=textureGrad(d,b,bx,by), n0=textureGrad(n,a,ax,ay), n1=textureGrad(n,b,bx,by);
        n0.xy=n0.xy*2.-1.; n1.xy=transpose(mat2(.8,.6,-.6,.8))*(n1.xy*2.-1.); float w=smoothstep(.42,.58,mixer+(c1.a-c0.a)*.22);
        col=mix(c0,c1,w); col.rgb=col.rgb*col.rgb*(col.rgb*.305+.695); nr=mix(n0,n1,w); }`,
    map: `
      vec2 q=gP.xz; gX=dFdx(q); gY=dFdy(q); float dist=length(gP-cameraPosition); vec3 m=texture(maskMap, q/${SIZE}.+.5).rgb;
      ${tier.rays ? `if(dist<11.){ // Relief: follow the view ray into the scanned height of the sand.
        vec3 V=normalize(cameraPosition-gP); vec2 par=V.xz/max(V.y,.3)*.05*(1.-smoothstep(6.,11.,dist)); float l0=log2(max(length(gX),length(gY))/2.55*2048.), gr=smoothstep(.3,.7,max(m.r,(vn(q*.075)*.65+vn(q*.27+9.)*.35)*.9)), h=1., s=0., ps=0., ph=1.; l0=max(0.,l0);
        for(int i=0;i<14;i++){ ps=s; ph=h; h=1.-float(i)/14.; vec2 r=q-par*(1.-h); s=mix(textureLod(gD1,r/2.6,l0).a,textureLod(gD0,r/2.5,l0).a,gr); if(s>=h) break; }
        float a1=s-h, a0=ph-ps; h=mix(ph,h,clamp(a0/max(a0+a1,1e-4),0.,1.)); q-=par*(1.-h); }` : ''}
      float mixer=vn(q*.31)*.6+vn(q*.83)*.4, patchy=vn(q*.075)*.65+vn(q*.27+9.)*.35;
      vec4 c0,c1,c2,n0,n1,n2;
      layer(gD0,gN0,q,2.5,mixer,c0,n0); layer(gD1,gN1,q,2.6,1.-mixer,c1,n1);
      vec3 an=abs(gNw); vec2 rq=an.y>.62?q:(an.x>an.z?gP.zy:gP.xy); gX=dFdx(rq); gY=dFdy(rq); layer(gD2,gN2,rq,mix(3.2,9.,smoothstep(40.,120.,dist)),mixer,c2,n2);
      // Steep faces show layered, jointed rock, projected from the side.
      float fs=smoothstep(50.,150.,dist); float ledge=(vn(q*.34)-.5)*.13+(vn(q*1.3)-.5)*.05; gSteep=smoothstep(mix(.89,.93,fs),mix(.75,.78,fs),gNw.y+ledge); gCn=gNw; 
      if(gSteep>.01){ vec3 sn=normalize(gNw); vec2 pw=pow(abs(sn.xz),vec2(5.)); pw/=pw.x+pw.y; float sc=mix(6.5,30.,fs), bend=(vn(q*.12)-.5)*2.2; vec2 ux=vec2(gP.z,-gP.y-bend)/sc, uz=vec2(gP.x,-gP.y-bend)/sc; 
        vec4 cs=texture(gD3,ux)*pw.x+texture(gD3,uz)*pw.y, big=texture(gD3,ux*.23+.4)*pw.x+texture(gD3,uz*.23+.4)*pw.y, nx=texture(gN3,ux), nz=texture(gN3,uz); cs.rgb*=cs.rgb*(cs.rgb*.305+.695); cs.rgb*=mix(.75,1.3,big.g);
        vec3 up=normalize(vec3(0.,1.,0.)-sn*sn.y); gCn=sn+(normalize(vec3(0.,0.,1.)-sn*sn.z)*(nx.x*2.-1.)+up*(nx.y*2.-1.))*pw.x*1.3+(normalize(vec3(1.,0.,0.)-sn*sn.x)*(nz.x*2.-1.)+up*(nz.y*2.-1.))*pw.y*1.3;
        c2=mix(c2,vec4(mix(vec3(dot(cs.rgb,vec3(.4,.45,.15))),cs.rgb,.62)*.9,cs.a),gSteep); n2.z=mix(n2.z,mix(nx.z,nz.z,pw.y),gSteep); m.g=max(m.g,gSteep*.9); }
      float wr=smoothstep(.36,.6,m.g+(c2.a-.5)*.35+(patchy-.5)*.25), wp=smoothstep(.3,.7,max(m.r,patchy*.9)+(c0.a-c1.a)*.4);
      vec4 col=mix(c1,c0,wp); gNR=mix(n1,n0,wp); col.rgb*=mix(1.,.86,m.b)*mix(.92,1.1,patchy);
      col.rgb=mix(col.rgb, col.rgb*vec3(1.1,1.02,.92), m.r); gNR.xy*=mix(1.,.62,m.r);
      col=mix(col,vec4(mix(vec3(dot(c2.rgb,vec3(.33))),c2.rgb,.72)*vec3(1.6,1.36,1.16),c2.a),wr); gNR=mix(gNR,n2,wr); gSteep*=wr; gCav=mix(.6,1.,smoothstep(.05,.55,col.a));
      gPrint=vec2(0.); ${tier.rays ? `if(printAt.z>.5&&dist<13.){ vec2 u=vec2((q.x-printAt.x)/22.+.5,(q.y-printAt.y)/22.+.5); if(all(greaterThan(u,vec2(.01)))&&all(lessThan(u,vec2(.99)))){ float e=1./2048.; vec4 pr=texture(prints,u); float k=(1.-wr)*(1.-smoothstep(9.,13.,dist)); gPrint=vec2(texture(prints,u+vec2(e,0.)).r-texture(prints,u-vec2(e,0.)).r,texture(prints,u+vec2(0.,e)).r-texture(prints,u-vec2(0.,e)).r)*k; col.rgb*=1.-pr.g*k*.3*(1.2-pr.r); gCav*=1.-pr.g*k*.35; gNR.xy*=1.-.7*pr.g*k; } }` : ''}
      vec4 fl=texture(bloomMap, q/${span}.+.5); fl.rgb*=fl.rgb; float inside=step(max(abs(q.x),abs(q.y)),${span / 2}.);
      float speck=.65+.7*vn(q*2.6); float far=smoothstep(14.,80.,dist);
      col.rgb=mix(col.rgb, fl.rgb*speck, fl.a*inside*mix(.2,.8,far)*smoothstep(.72,.86,gNw.y));
      gField=fl.a*inside*smoothstep(20.,36.,dist);
      // Shrubs on the slopes beyond the planted valley.
      float scrub=smoothstep(.36,.62,vn(q*.42)*.5+vn(q*1.3)*.3+vn(q*.09)*.2)*(1.-wr*.75)*smoothstep(80.,170.,length(q)); col.rgb=mix(col.rgb,vec3(.082,.08,.036),min(.92,scrub*1.1)); col.rgb=mix(col.rgb,vec3(dot(col.rgb,vec3(.4,.45,.15)))*vec3(1.3,.98,.7),.5*smoothstep(110.,200.,length(q)));
      diffuseColor.rgb=col.rgb;`,
    roughness: 'float roughnessFactor=clamp(gNR.z*1.05,.6,1.);',
    normal: `vec3 wn=normalize(gNw); float ns=1.1*(1.-.55*smoothstep(20.,90.,length(gP-cameraPosition)));
      vec3 tx=normalize(vec3(1.,0.,0.)-wn*wn.x), tz=cross(tx,wn); vec3 fn=normalize(wn+(tx*gNR.x-tz*gNR.y)*ns-vec3(gPrint.x,0.,gPrint.y)*2.6); fn=mix(fn,normalize(gCn),gSteep); normal=normalize((viewMatrix*vec4(fn,0.)).xyz);`,
    sun: 'sunSeen*=smoothstep(-.02,.13,dot(normalize(gNw),sunDir))*(1.-.42*gField);',
    cavity: 'gCav',
  });
  const n = new T.Vector3();
  const tile = (x0, z0, step, cells, drop = 0, hole = 0) => {
    const w = cells + 1, p = new Float32Array(w * w * 3), q = new Float32Array(w * w * 3), index = [];
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
      const x = x0 + i * step, z = z0 + j * step, k = (j * w + i) * 3; normal(x, z, n, step * .8);
      p[k] = x; p[k + 1] = height(x, z) - drop * (Math.max(Math.abs(x), Math.abs(z)) < hole + 3 ? 1 : 0); p[k + 2] = z; n.toArray(q, k);
      if (i < cells && j < cells) { const cx = x + step / 2, cz = z + step / 2; if (Math.max(Math.abs(cx), Math.abs(cz)) > hole - step) { const a = j * w + i; index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); } }
    }
    if (!index.length) return;
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('normal', new T.BufferAttribute(q, 3)); g.setIndex(index);
    const mesh = new T.Mesh(g, material); mesh.receiveShadow = true; mesh.castShadow = hole === 0; mesh.matrixAutoUpdate = false; group.add(mesh);
  };
  const near = 120, step = .625, cells = 48;
  for (let z = -near; z < near; z += step * cells) for (let x = -near; x < near; x += step * cells) tile(x, z, step, cells);
  for (let z = -HALF; z < HALF; z += 80) for (let x = -HALF; x < HALF; x += 80) tile(x, z, 2.5, 32, .35, near);
  const sand = tex.gD1.value.clone(); sand.colorSpace = T.SRGBColorSpace; return { group, material, get sand() { sand.image = tex.gD1.value.image; sand.needsUpdate = true; return sand; } };
}

// Coarse ground for the ray tracing hierarchy, with the average colour of each vertex.
export function traceGround() {
  const out = [], b = {}, c = [0, 0, 0, 0];
  for (const [r, step, hole] of [[120, 1.25, 0], [320, 8, 120]]) {
    const w = Math.round(2 * r / step) + 1, p = [], k = [], index = [];
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
      const x = -r + i * step, z = -r + j * step; p.push(x, height(x, z) - (hole ? .4 : .02), z); groundColour(bloom(x, z, b), c);
      const s = [.36, .2, .098], t = c[3] * .8; for (let q = 0; q < 3; q++) k.push(s[q] * (1 - t) + c[q] * t);
      if (i < w - 1 && j < w - 1 && (!hole || Math.max(Math.abs(x + step / 2), Math.abs(z + step / 2)) > hole)) { const a = j * w + i; index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('color', new T.Float32BufferAttribute(k, 3)); g.setIndex(index); out.push(g);
  }
  return out;
}
