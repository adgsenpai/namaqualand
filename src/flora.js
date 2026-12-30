// Instanced plants and stones. Real scanned meshes near the camera; beyond that, view-dependent
// images baked from the same meshes on the visitor's GPU, lit with their own normals.
import * as T from 'three';
import { U, patch } from './shade.js';
import { SPECIES } from './scatter.js';

const INSTANCE = /* glsl */`
  attribute vec4 iA, iB; uniform float sway, frame, time, gust; uniform vec3 wind, eye, trample;
  mat3 turn(){ float c=cos(iB.x), s=sin(iB.x); vec3 n=vec3(iB.y,sqrt(max(.05,1.-iB.y*iB.y-iB.z*iB.z)),iB.z), t=normalize(vec3(n.y,-n.x,0.)); return mat3(t,n,cross(t,n))*mat3(c,0.,-s, 0.,1.,0., s,0.,c); }
  // Gusts travel across the valley; each plant answers with its own phase.
  vec3 breeze(vec3 root, float h, float r){
    float w=dot(root.xz,wind.xz); float g=sin(w*.23-time*1.25)*.5+sin(w*.61-time*2.1+root.x*.13)*.3+sin(root.z*.37-time*.8)*.2; g=(.42+.58*g)*gust;
    float quick=sin(time*(5.+3.*r)+r*40.+root.x)*.18*(.3+gust); return wind*(g+quick)*h; }
  vec3 bend(vec3 p, vec3 root, float tall){
    float h=p.y*p.y/(.2+p.y)*sway; vec3 b=breeze(root,h,iB.w)*.34; vec2 away=root.xz-trample.xz; float f=smoothstep(.75,.1,length(away))*step(tall,.9)*step(.01,sway); b.xz+=normalize(away+1e-4)*f*p.y*.8; b.y-=dot(b.xz,b.xz)*.5/max(p.y,.05)+f*p.y*.35; return p+b; }`;
const LEAF = /* glsl */`
  float cut(sampler2D m, vec2 uv){ float a=texture(m,uv).a; vec2 s=vec2(textureSize(m,0)), dx=dFdx(uv*s), dy=dFdy(uv*s); float l=max(0.,.5*log2(max(dot(dx,dx),dot(dy,dy)))); return a*(1.+l*.24); }`;

export function buildFlora({ scene, renderer, tier, meshes, materials, texture, list }) {
  const group = new T.Group(); scene.add(group);
  const kinds = [], near = []; // one kind per species variant
const ghost = (m) => { const g = new T.MeshBasicMaterial({ map: m.map, side: m.side, colorWrite: false, depthWrite: false }); g.customProgramCacheKey = () => 'ghost'; g.onBeforeCompile = (s) => { s.vertexShader = 'void main(){ gl_Position=vec4(2.,2.,2.,1.); }'; s.fragmentShader = 'void main(){ gl_FragColor=vec4(0.); }'; }; return g; };
  const dummy = new T.Sphere(new T.Vector3(), 1e6);
  for (const name in SPECIES) {
    const spec = SPECIES[name], leafy = !spec.rock, parts = spec.parts || [''];
    const mats = parts.map((part) => {
      const id = name + (part && '_' + part), info = materials.models[id], leaf = info.foliage && leafy;
      const arm = texture(`tex/${id}_arm.webp`), m = new T.MeshStandardMaterial({ map: texture(`tex/${id}_diff.webp`, 'hero'), normalMap: texture(`tex/${id}_nor.webp`), roughnessMap: arm, aoMap: arm, side: leafy || spec.rock === 2 ? T.DoubleSide : T.FrontSide, metalness: 0 });
      m.normalScale.y = -1; if (!leafy) m.color.setScalar(spec.rock === 2 ? 1.22 : 1.25); else m.color.setScalar(spec.gain || 1);
      const uniforms = { sway: { value: spec.sway || 0 }, thinK: { value: leaf ? spec.thin : 0 }, armMap: { value: arm } }, tall = spec.big ? '2.' : '.5';
      const head = INSTANCE + 'attribute float iF; varying float vF, vR;', begin = `vec3 transformed=bend(turn()*(position*iA.w),iA.xyz,${tall})+iA.xyz; vF=iF; vR=iB.w;`;
      patch(m, {
        uniforms, flora: leaf, vertexHead: head, vertexNormal: 'vec3 objectNormal=turn()*normal;', vertexBegin: begin,
        fragmentHead: 'varying float vF, vR; uniform float thinK; uniform sampler2D armMap;' + LEAF,
        map: `{ float n=ign(gl_FragCoord.xy); if(vF>0.?n>=vF:n<1.+vF) discard; } ${info.alpha ? 'if(cut(map,vMapUv)<.5) discard;' : ''}
          diffuseColor.rgb*=texture(map,vMapUv).rgb*(${leaf ? 'mix(.84,1.16,vR)*mix(vec3(1.),vec3(1.05,1.,.86),fract(vR*7.))' : 'mix(.88,1.12,vR)'}); ${spec.rock ? 'diffuseColor.rgb=mix(vec3(dot(diffuseColor.rgb,vec3(.35,.5,.15))),diffuseColor.rgb,.8);' : ''} float thin=thinK*texture(armMap,vMapUv).b;`,
      });
      const depth = new T.MeshDepthMaterial({ side: leafy ? T.DoubleSide : T.FrontSide, map: m.map, alphaTest: .001 }); depth.customProgramCacheKey = () => 'fd' + tall + info.alpha;
      depth.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, U, uniforms); s.vertexShader = head + '\n' + s.vertexShader.replace('#include <begin_vertex>', begin.replace('iF;', 'iF; if(abs(iF)<.5) transformed=vec3(1e9);'));
        s.fragmentShader = LEAF + '\n' + s.fragmentShader.replace('#include <map_fragment>', info.alpha ? 'if(cut(map,vMapUv)<.4) discard;' : '');
      };
      return { m, depth, ghost: ghost(m) };
    });
    meshes[name].forEach((lods, v) => {
      const kind = { name, spec, box: new T.Box3(), lods: [], v, geo: lods[0], mats };
      lods[0].forEach(g => kind.box.union(g.boundingBox));
      lods.forEach((geos, l) => {
        const a = new T.InstancedBufferAttribute(new Float32Array(64 * 4), 4), b = new T.InstancedBufferAttribute(new Float32Array(64 * 4), 4), f = new T.InstancedBufferAttribute(new Float32Array(64), 1);
        [a, b, f].forEach(x => x.setUsage(T.DynamicDrawUsage)); const set = { a, b, f, count: 0, draw: [] };
        geos.forEach((g, i) => {
          const q = new T.InstancedBufferGeometry(); q.index = g.index; Object.assign(q.attributes, g.attributes); q.setAttribute('iA', a); q.setAttribute('iB', b); q.setAttribute('iF', f); q.boundingSphere = dummy; q.instanceCount = 0;
          const mesh = new T.Mesh(q, mats[Math.min(i, mats.length - 1)].m); mesh.customDepthMaterial = mats[Math.min(i, mats.length - 1)].depth; mesh.castShadow = l === 0 ? !!spec.rock : spec.rock === 2; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.visible = false; group.add(mesh); set.draw.push(mesh);
        });
        kind.lods.push(set);
        // Leafy plants cast shadows with the middle mesh at every distance. It never shows in the picture.
        if (l && leafy) { const c = { a: a.clone(), b: b.clone(), f: f.clone(), count: 0, draw: [] }; [c.a, c.b, c.f].forEach(x => x.setUsage(T.DynamicDrawUsage)); geos.forEach((g, i) => { const q = new T.InstancedBufferGeometry(); q.index = g.index; Object.assign(q.attributes, g.attributes); q.setAttribute('iA', c.a); q.setAttribute('iB', c.b); q.setAttribute('iF', c.f); q.boundingSphere = dummy; q.instanceCount = 0; const k = Math.min(i, mats.length - 1), mesh = new T.Mesh(q, mats[k].ghost); mesh.customDepthMaterial = mats[k].depth; mesh.castShadow = true; mesh.frustumCulled = false; mesh.visible = false; group.add(mesh); c.draw.push(mesh); }); kind.lods.push(c); }
      });
      kinds.push(kind);
    });
  }
  const find = {}; kinds.forEach((k, i) => (find[k.name] ||= [])[k.v] = i);

  // Near sets: all candidates bucketed by cell, big ones kept in a flat list.
  const C = 6, cells = new Map(), wide = []; let count = 0;
  for (const name in list) for (const p of list[name]) {
    const item = { p, k: find[name][p[8]], r: 0 }, spec = SPECIES[name]; count++; const b = kinds[item.k].box; item.r = p[3] * Math.max(b.max.x - b.min.x, b.max.z - b.min.z, b.max.y) * .75;
    if (spec.r[1] <= 16) { const key = Math.floor(p[0] / C) * 4096 + Math.floor(p[2] / C); (cells.get(key) || cells.set(key, []).get(key)).push(item); } else wide.push(item);
  }

  // --- Image atlas -------------------------------------------------------------------------
  const FR = 8, EL = .21;
  function bake(sel, tile) {
    const n = sel.length * FR, cols = Math.min(Math.floor(tier.atlas / tile), Math.ceil(Math.sqrt(n / FR)) * FR), rows = Math.ceil(n / cols), W = cols * tile, Hh = rows * tile;
    const target = new T.WebGLRenderTarget(W, Hh, { count: 2, samples: 4, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, depthBuffer: true, colorSpace: T.NoColorSpace });
    target.textures.forEach(t => { t.anisotropy = 2; }); const stage = new T.Scene(), cam = new T.OrthographicCamera(0, W, Hh, 0, -1, 1), trash = []; stage.matrixWorldAutoUpdate = true;
    sel.forEach((ki, s) => {
      const k = kinds[ki], b = k.box, R = Math.max(Math.abs(b.min.x), Math.abs(b.max.x), Math.abs(b.min.z), Math.abs(b.max.z)), half = (b.max.y - b.min.y) / 2, hw = R * 1.03, hh = (half * Math.cos(EL) + R * Math.sin(EL)) * 1.03, cy = (b.max.y + b.min.y) / 2;
      k.card = { start: s * FR, hw, hh, cy };
      for (let f = 0; f < FR; f++) {
        const az = f / FR * Math.PI * 2, i = s * FR + f, d = new T.Vector3(Math.sin(az) * Math.cos(EL), Math.sin(EL), Math.cos(az) * Math.cos(EL)), right = new T.Vector3(Math.cos(az), 0, -Math.sin(az)), up = d.clone().cross(right);
        const view = new T.Matrix4().makeBasis(right, up, d).transpose(), pad = .97, m = new T.Matrix4().makeTranslation((i % cols + .5) * tile, (Math.floor(i / cols) + .5) * tile, 0)
          .multiply(new T.Matrix4().makeScale(tile / 2 * pad / hw, tile / 2 * pad / hh, .45 / (R + half))).multiply(view).multiply(new T.Matrix4().makeTranslation(0, -cy, 0));
        k.geo.forEach((g, gi) => {
          const { m: src } = k.mats[Math.min(gi, k.mats.length - 1)];
          const mat = new T.ShaderMaterial({ glslVersion: T.GLSL3, side: T.DoubleSide, uniforms: { map: { value: src.map }, arm: { value: src.roughnessMap }, thin: { value: k.spec.thin }, gain: { value: k.spec.gain || 1 } },
            vertexShader: 'out vec2 q; out vec3 n; void main(){ q=uv; n=normal; gl_Position=projectionMatrix*modelMatrix*vec4(position,1.); }',
            fragmentShader: `in vec2 q; in vec3 n; uniform sampler2D map, arm; uniform float thin, gain; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
              void main(){ vec4 c=texture(map,q,-1.); if(c.a<.45) discard; vec4 r=texture(arm,q); a=vec4(sqrt(c.rgb*gain*mix(.45,1.,r.r)),1.); b=vec4(normalize(n)*.5+.5,thin*r.b); }` });
          const mesh = new T.Mesh(g, mat); mesh.matrixAutoUpdate = false; mesh.matrix.copy(m); mesh.frustumCulled = false; stage.add(mesh); trash.push(mat);
        });
      }
    });
    const old = renderer.getRenderTarget(), color = renderer.getClearColor(new T.Color()), alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(stage, cam); renderer.setRenderTarget(old); renderer.setClearColor(color, alpha); trash.forEach(m => m.dispose());
    return { target, cols, rows };
  }
  const isBig = k => k.spec.big; const cards = [];
  function build() {
    for (const big of [false, true]) {
      const sel = kinds.map((k, i) => i).filter(i => !kinds[i].spec.rock && !!isBig(kinds[i]) === big), atlas = bake(sel, big ? tier.tile * 2 : tier.tile);
      const uniforms = { atlasA: { value: atlas.target.textures[0] }, atlasN: { value: atlas.target.textures[1] }, grid: { value: new T.Vector2(atlas.cols, atlas.rows) }, sway: { value: big ? .3 : .8 } };
      const head = INSTANCE + `attribute vec4 iC; attribute float iR; uniform vec2 grid; varying vec2 vQ; varying vec4 vS; varying float vW, vF, vR; varying vec2 vYaw;
        vec3 card(vec3 from, bool shadow, vec3 sun){
          vec3 root=iA.xyz; float d=distance(eye.xz,root.xz); float r=iB.w; vF=smoothstep(iR-1.,iR+1.,d+(r-.5)*1.2); vR=r;
          float far=${big ? 'smoothstep(90.,260.,d)*.45' : 'smoothstep(34.,170.,d)*.62'}, keep=fract(r*91.7); float grow=1./sqrt(1.-far); vec3 dir=shadow?sun:from-root; float A=atan(dir.x,dir.z), rel=(A-iB.x)/6.2831853*8.; float f=floor(rel); vW=rel-f; 
          float f0=mod(f,8.)+iC.x, f1=mod(f+1.,8.)+iC.x; vS=vec4(mod(f0,grid.x),floor(f0/grid.x+1e-3),mod(f1,grid.x),floor(f1/grid.x+1e-3)); vQ=position.xy*.5*.97+.5; vYaw=vec2(cos(iB.x),sin(iB.x));
          float e=${EL}; vec3 right=vec3(cos(A),0.,-sin(A)), up=vec3(-sin(A)*sin(e),cos(e),-cos(A)*sin(e)); vec3 p=right*position.x*iC.y+up*position.y*iC.z; p.y+=iC.w; p*=iA.w*grow; 
          if(keep<far||vF<=0.||(shadow&&(vF<.5||d>${big ? '80.' : '30.'}))) return vec3(1e9); float h=max(0.,p.y); return root+p+breeze(root,h*h/(.2+h)*sway,r)*.34; }`;
      const frag = `varying vec2 vQ, vYaw; varying vec4 vS; varying float vW, vF, vR; uniform sampler2D atlasA, atlasN; uniform vec2 grid;`;
      const m = new T.MeshStandardMaterial({ roughness: .78, side: T.DoubleSide });
      patch(m, {
        uniforms, flora: true, vertexHead: head, vertexNormal: 'vec3 objectNormal=vec3(0.,1.,0.);', vertexBegin: 'vec3 transformed=card(cameraPosition,false,vec3(0.));', fragmentHead: frag,
        map: `float n1=ign(gl_FragCoord.xy), n2=fract(n1*7.31+.37); if(n1<1.-vF) discard; vec2 cellId=n2<vW?vS.zw:vS.xy, uvA=(cellId+vQ)/grid; float ss=max(length(dFdx(vQ)),length(dFdy(vQ)))*vec2(textureSize(atlasA,0)).x/grid.x; float lod=clamp(log2(max(ss,1e-3))-.35,0.,5.);
          vec4 ca=textureLod(atlasA,uvA,lod), cn=textureLod(atlasN,uvA,lod); float cover=ca.a*(1.+.3*lod); if(cover<.12+.7*fract(n1*3.17+.11)) discard; ca.rgb/=ca.a; vec3 pc=ca.rgb*ca.rgb; float pl=dot(pc,vec3(.3,.5,.2)); pc=max(vec3(0.),pl+(pc-pl)*(1.+${big ? '0.' : '.1'}*lod)); diffuseColor.rgb=pc*mix(.9,1.22,vR); float deep=smoothstep(25.,140.,distance(wP,cameraPosition)); ${big ? 'diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(pl),diffuseColor.rgb,.7)*.62,deep);' : ''} float thin=cn.a/ca.a*mix(1.,.35,deep); vec3 ln=cn.rgb/ca.a*2.-1.;`,
        sun: big ? '' : 'sunSeen*=mix(1.,.68,smoothstep(20.,36.,distance(wP,cameraPosition)));', // flowers cast no mapped shadows there
        normal: 'vec3 wn=vec3(vYaw.x*ln.x+vYaw.y*ln.z,ln.y,-vYaw.y*ln.x+vYaw.x*ln.z); normal=normalize((viewMatrix*vec4(normalize(wn+vec3(0.,.25,0.)),0.)).xyz);',
      });
      const depth = new T.MeshDepthMaterial({ side: T.DoubleSide }); depth.customProgramCacheKey = () => 'cd' + big;
      depth.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, U, uniforms); s.vertexShader = head + 'uniform vec3 sunDir;\n' + s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed=card(vec3(0.),true,sunDir);');
        s.fragmentShader = frag + '\n' + s.fragmentShader.replace('#include <map_fragment>', 'if(textureLod(atlasA,(vS.xy+vQ)/grid,1.).a<.4) discard;');
      };
      const chunks = new Map(), size = 32;
      const sources = Object.keys(list).filter(n => !SPECIES[n].rock && !!SPECIES[n].big === big);
      for (const name of sources) for (const p of list[name]) { const key = Math.floor(p[0] / size) * 4096 + Math.floor(p[2] / size); (chunks.get(key) || chunks.set(key, []).get(key)).push([p, kinds[find[name][p[8]]]]); }
      for (const items of chunks.values()) {
        const n = items.length, A = new Float32Array(n * 4), B = new Float32Array(n * 4), Cc = new Float32Array(n * 4), Rr = new Float32Array(n), box = new T.Box3(), v = new T.Vector3();
        items.forEach(([p, k], i) => { A.set([p[0], p[1], p[2], p[3]], i * 4); B.set([p[4], p[5], p[6], p[7]], i * 4); Cc.set([k.card.start, k.card.hw, k.card.hh, k.card.cy], i * 4); Rr[i] = Math.max(k.spec.r[1] * tier.reach, 5); box.expandByPoint(v.set(p[0], p[1], p[2])); });
        const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setAttribute('normal', new T.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
        g.setAttribute('iA', new T.InstancedBufferAttribute(A, 4)); g.setAttribute('iB', new T.InstancedBufferAttribute(B, 4)); g.setAttribute('iC', new T.InstancedBufferAttribute(Cc, 4)); g.setAttribute('iR', new T.InstancedBufferAttribute(Rr, 1)); g.instanceCount = n;
        g.boundingSphere = box.getBoundingSphere(new T.Sphere()); g.boundingSphere.radius += big ? 5 : 1.5; const mesh = new T.Mesh(g, m); mesh.customDepthMaterial = depth; mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; group.add(mesh); cards.push(mesh);
      }
    }
  }

  const frustum = new T.Frustum(), pv = new T.Matrix4(), ball = new T.Sphere(), ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  function push(set, p, f) {
    let i = set.count++; if (i * 4 >= set.a.array.length) {
      for (const [key, n] of [['a', 4], ['b', 4], ['f', 1]]) { const old = set[key], arr = new Float32Array(old.array.length * 2); arr.set(old.array); const na = new T.InstancedBufferAttribute(arr, n); na.setUsage(T.DynamicDrawUsage); set[key] = na; set.draw.forEach(m => { m.geometry.dispose(); m.geometry.setAttribute({ a: 'iA', b: 'iB', f: 'iF' }[key], na); }); }
    }
    const a = set.a.array, b = set.b.array, j = i * 4; a[j] = p[0]; a[j + 1] = p[1]; a[j + 2] = p[2]; a[j + 3] = p[3]; b[j] = p[4]; b[j + 1] = p[5]; b[j + 2] = p[6]; b[j + 3] = p[7]; set.f.array[i] = f;
  }
  function consider(it, ex, ez) {
    const p = it.p, k = kinds[it.k], r = k.spec.r, d = Math.hypot(p[0] - ex, p[2] - ez), q = tier.reach, r0 = r[0] * q, r1 = Math.max(r[1] * q, 5); if (d > r1 + 2 && r1 < 1e3) return;
    // Keep casters just outside the view, so their shadows do not pop.
    ball.center.set(p[0], p[1] + it.r * .4, p[2]); ball.radius = it.r + (d < 30 ? 3.5 : 1); if (!frustum.intersectsSphere(ball)) return;
    const j = (p[7] - .5) * 1.2, f1 = 1 - ss(r1 - 1, r1 + 1, d + j); if (f1 <= 0) return; const w = Math.max(.4, r0 * .08), f0 = 1 - ss(r0 - w, r0 + w, d);
    if (k.lods[2] && d < 45 + it.r) push(k.lods[2], p, 1.01);
    if (f0 > 0) push(k.lods[0], p, f0 >= 1 ? 1.01 : f0); if (f0 < 1) push(k.lods[1], p, f1 < 1 ? f1 : f0 > 0 ? -(1 - f0) : 1.01);
  }
  function update(camera) {
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pv); const { x, z } = camera.position;
    for (const k of kinds) for (const s of k.lods) s.count = 0;
    const m = Math.ceil(16 * tier.reach / C), cx = Math.floor(x / C), cz = Math.floor(z / C);
    for (let i = -m; i <= m; i++) for (let j = -m; j <= m; j++) { const c = cells.get((cx + i) * 4096 + cz + j); if (c) for (const it of c) consider(it, x, z); }
    for (const it of wide) consider(it, x, z);
    for (const k of kinds) for (const s of k.lods) { for (const d of s.draw) { d.visible = s.count > 0; d.geometry.instanceCount = s.count; } if (s.count) for (const q of [s.a, s.b, s.f]) { q.clearUpdateRanges(); q.addUpdateRange(0, s.count * q.itemSize); q.needsUpdate = true; } }
  }
  return { group, build, update, kinds, find, count, cards, wide, cells, C };
}
