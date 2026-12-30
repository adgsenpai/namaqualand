// Springbok (rig and grazing cycle from the Stillwater demo), butterflies and drifting pollen.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { height, smooth, track, bloom, rng } from './world.js';
import { U, patch } from './shade.js';

function animal(scene, source, x, z, yaw, size, phase, hornSize) {
  const ground = height(x, z), verts = source.geometry.clone(), p = verts.attributes.position;
  const bone = (parent, x, y, z) => {
    const b = new T.Bone();
    b.position.set(x, y, z);
    parent?.add(b);
    return b;
  };
  const root = bone(null, 0, 0, 0);
  const shoulder = bone(root, 0, -0.038, 0.158);
  const neck = bone(shoulder, 0, 0.285, 0.221);
  const skull = bone(neck, 0, 0.245, 0.197);
  const ears = [-1, 1].map((s) => bone(skull, s * 0.094, 0.072, -0.063));
  const tail = bone(root, 0, 0.086, -0.694);
  const ribs = bone(root, 0, -0.076, -0.214);
  const bones = [root, shoulder, neck, skull, ...ears, tail, ribs];
  // The cornea sits above the painted eye socket so it can catch the sky.
  const eyes = [];
  for (const sign of [-1, 1]) {
    const eye = new T.Mesh(
      new T.SphereGeometry(1, 20, 12),
      new T.MeshStandardMaterial({
        color: 0x21160f,
        roughness: 0.12,
        metalness: 0.09,
        envMapIntensity: 2,
      }),
    );
    eye.scale.set(0.014, 0.017, 0.022);
    eye.rotation.y = -sign * 0.34;
    eye.position.set(sign * 0.094, 0.065, 0.067);
    skull.add(eye);
    eyes.push(eye);
  }
  const joints = [],
    weights = [],
    hair = [];
  const hoof = new Map();
  for (const side of [-1, 1])
    for (const front of [true, false]) {
      const key = front ? side : side * 2;
      const dx = side * (front ? 0.11 : 0.128),
        dz = (front ? 0.203 : -0.477) + side * (front ? 0.085 : -0.075);
      const wx = x + (dx * Math.cos(yaw) + dz * Math.sin(yaw)) * size;
      const wz = z + (dz * Math.cos(yaw) - dx * Math.sin(yaw)) * size;
      hoof.set(key, (height(wx, wz) - ground) / size);
    }
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i),
      b = p.getY(i),
      c = p.getZ(i),
      side = Math.sign(a) || 1;
    const ear = smooth(0.112, 0.188, Math.abs(a)) * smooth(0.431, 0.51, b) * (1 - smooth(0.59, 0.64, b));
    const horn = smooth(0.48, 0.59, b) * (1 - ear);
    const head = smooth(0.56, 0.8, c + b * 0.74);
    const high = Math.max(head, smooth(0.25, 0.52, b));
    const leg = 1 - smooth(-0.6, -0.365, b),
      front = c > -0.18;
    const stand = smooth(0.36, 0.92, -b);
    let nx = a * (0.86 + 0.14 * head);
    nx = T.MathUtils.lerp(
      nx,
      side * (front ? 0.107 : 0.127) + (a - side * (front ? 0.104 : 0.128)) * 0.74,
      leg,
    );
    const newY = b + 0.141 * high;
    const back = 1 - smooth(0.08, 0.24, c);
    const ny =
      newY +
      stand * hoof.get(side * (front ? 1 : 2)) +
      0.087 * back * smooth(-0.53, -0.354, b) * (1 - smooth(-0.34, 0.11, b)) -
      horn * (b - 0.506) * (1 - hornSize);
    const nz =
      c + 0.037 * high + stand * side * (front ? 0.085 : -0.075) + horn * (0.52 - c) * (1 - hornSize);
    // Taper the throat between the broad chest and the jaw.
    const spine = c * 0.69 + b * 0.93;
    const taper = smooth(0.2, 0.47, spine) * (1 - smooth(0.485, 0.66, spine));
    const offset = (0.86 * (c - 0.406) - 0.51 * (b - 0.155)) * taper;
    p.setXYZ(i, nx * (1 - 0.11 * taper), ny + 0.11 * offset, nz - 0.18 * offset);
    // Lower neck follows the chest, upper neck follows the skull. Horns
    // share the skull transform so the keratin never bends.
    if (c < -0.665 && b < 0.15) {
      const w = smooth(0.68, 0.759, -c) * (1 - smooth(0.085, 0.14, b));
      joints.push(0, 6, 0, 0);
      weights.push(1 - w, w, 0, 0);
    } else if (ear > 0.001) {
      joints.push(3, side === -1 ? 4 : 5, 0, 0);
      weights.push(1 - ear, ear, 0, 0);
    } else if (b > 0.485 || c > 0.572) {
      joints.push(3, 0, 0, 0);
      weights.push(1, 0, 0, 0);
    } else {
      // Keep the brisket attached to the chest as the throat folds down.
      const axis = c * 0.69 + b * 0.93;
      const base = smooth(0.125, 0.49, axis),
        mid = smooth(0.39, 0.61, axis),
        top = smooth(0.55, 0.697, axis);
      const breath = (1 - base) * (1 - smooth(0.11, 0.41, Math.abs(c + 0.18))) * smooth(-0.42, -0.18, b);
      joints.push(breath > 0.08 ? 7 : 0, 1, 2, 3);
      weights.push(1 - base, base - mid, mid - top, top);
    }
    hair.push(1 - Math.max(horn, smooth(0.853, 0.929, -b), smooth(0.71, 0.787, c)));
  }
  verts.setAttribute('skinIndex', new T.Uint16BufferAttribute(joints, 4));
  verts.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4));
  verts.setAttribute('coat', new T.Float32BufferAttribute(hair, 1));
  const mat = new T.MeshStandardMaterial({ map: source.material.map, normalMap: source.material.normalMap, normalScale: source.material.normalScale, roughness: .95 });
  const COAT = `float mx=max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b)), tan1=smoothstep(.22,.5,(mx-min(diffuseColor.r,min(diffuseColor.g,diffuseColor.b)))/max(mx,.01)); diffuseColor.rgb=mix(diffuseColor.rgb*vec3(1.,.985,.94),diffuseColor.rgb*vec3(.93,.84,.7),tan1); diffuseColor.rgb*=.9+.2*sin(fibre.x*31.+fibre.z*17.+${phase.toFixed(2)})*sin(fibre.y*23.-fibre.z*29.);`;
  patch(mat, { vertexHead: 'attribute float coat; varying vec4 fibre;', vertexBegin: '#include <begin_vertex>\n fibre=vec4(position,coat);', fragmentHead: 'varying vec4 fibre;',
    map: `#include <map_fragment>
      vec3 f=fibre.xyz*vec3(236.,380.,89.); f.y+=sin(f.z*.125)*2.; vec3 q=fract(f); q+=dot(q,q.zxy+43.16); float hair=fract((q.x+q.y)*q.z)-.5;
      ${COAT} diffuseColor.rgb*=.87+fibre.w*.39*hair*(1.-smoothstep(.7,3.,length(fwidth(f)))); if(fibre.y>.49&&fibre.w<.25) diffuseColor.rgb*=.46+.16*sin(370.*fibre.y-140.*fibre.z);` });
  for (const eye of eyes) patch(eye.material);
  const mesh = new T.SkinnedMesh(verts, mat);
  mesh.add(root); mesh.bind(new T.Skeleton(bones)); mesh.position.set(x, ground + size * 0.944, z); mesh.rotation.y = yaw; mesh.scale.setScalar(size); mesh.frustumCulled = false; mesh.receiveShadow = mesh.castShadow = true; scene.add(mesh);
  // Hair: fourteen thin layers around the body, each showing only the hairs that are long enough to reach it.
  const LAYERS = 14, fg = new T.InstancedBufferGeometry(); fg.index = verts.index; Object.assign(fg.attributes, verts.attributes); fg.instanceCount = LAYERS; fg.boundingSphere = new T.Sphere(new T.Vector3(), 1e6);
  const fm = new T.MeshStandardMaterial({ map: source.material.map, roughness: 1 });
  patch(fm, { vertexHead: 'attribute float coat; varying vec4 fibre; varying float layer;', vertexBegin: `layer=float(gl_InstanceID+1)/${LAYERS}.; fibre=vec4(position,coat); float hl=.0155*mix(.38,1.,smoothstep(-.62,-.2,position.y))*mix(1.,.45,smoothstep(.3,.5,position.y)); vec3 transformed=position+(objectNormal*layer+vec3(0.,-.55,-1.1)*layer*layer*.75)*hl*coat;`,
    fragmentHead: 'varying vec4 fibre; varying float layer; vec3 h33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }',
    map: `#include <map_fragment>
      vec3 g3=fibre.xyz*vec3(430.,430.,250.), c3=floor(g3), r3=h33(c3+200.); vec3 o3=fract(g3)-.5-(r3-.5)*.45; float reach=.35+.65*r3.x; if(fibre.w<.35||layer>reach||length(o3)>.62*(1.-.55*layer/reach)) discard;
      ${COAT} diffuseColor.rgb*=mix(.5,1.22,layer)*(.82+.36*r3.y);` });
  const fur = new T.SkinnedMesh(fg, fm); fur.bind(mesh.skeleton, mesh.bindMatrix); fur.position.copy(mesh.position); fur.rotation.copy(mesh.rotation); fur.scale.copy(mesh.scale); fur.frustumCulled = false; fur.receiveShadow = true; scene.add(fur); fur.name = 'fur';
  let wary = 0; const q = new T.Vector3();
  return (time, camera) => {
    const far = mesh.position.distanceTo(camera.position); mesh.visible = far < 160; fur.visible = far < 13 && scene.userData.fur; if (!mesh.visible) return;
    // They stop grazing and watch when someone comes close.
    wary += ((far < 8 ? 1 : 0) - wary) * .035; q.copy(camera.position).sub(mesh.position); let look = Math.atan2(q.x, q.z) - yaw; look = Math.max(-1.15, Math.min(1.15, Math.atan2(Math.sin(look), Math.cos(look))));
    const t = time + phase;
    const blink = Math.pow(Math.max(0, Math.cos(t * 1.64 + 0.9)), 670);
    for (const eye of eyes) eye.scale.y = 0.017 * (1 - blink * 0.94);
    const feed = smooth(0.08, 0.83, Math.sin(t * 0.433 - 1.51)) * (1 - wary);
    const chew = Math.sin(t * 5.1);
    shoulder.position.y = -0.038 - feed * 0.086;
    neck.position.y = 0.285 - feed * 0.017;
    skull.position.y = 0.245 + feed * 0.052;
    skull.position.z = 0.197 - feed * 0.044;
    shoulder.rotation.x = feed * 1.42 + 0.012 * Math.sin(t * 1.79);
    neck.rotation.x = feed * 0.803 + 0.038 * Math.sin(t * 0.8);
    skull.rotation.x = -feed * 0.93 + 0.032 * chew;
    skull.rotation.y = (1 - 0.78 * feed) * (0.33 * Math.sin(t * 0.65) + 0.15 * Math.sin(t * 0.25)) * (1 - wary) + look * .62 * wary; neck.rotation.y = look * .38 * wary;
    skull.rotation.z = 0.064 * Math.sin(t * 1.7);
    ears.forEach((ear, j) => {
      const flick = Math.pow(Math.max(0, Math.cos(t * 1.4 + j * 2.4)), 16) * Math.sin(t * 12);
      ear.rotation.y = (j ? 1 : -1) * (0.09 * Math.sin(t * 2.7) + 0.42 * flick);
      ear.rotation.z = 0.19 * flick;
    });
    tail.rotation.y = 0.84 * Math.cos(t * 8) * Math.pow(Math.sin(t * 0.84), 8);
    tail.rotation.x = 0.16 * Math.sin(t * 2.24);
    ribs.scale.x = 1 + 0.022 * Math.sin(t * 2.54);
  };
}

export async function life(scene, assets) {
  scene.userData.fur = assets.fur; const gltf = await assets.track(new GLTFLoader().loadAsync('models/springbok.glb')), source = gltf.scene.children[0], herd = [], R = rng(8);
  for (const [cx, cz, n] of [[-15, -30, 5], [21, 19, 4], [-24, 40, 3], [8, -74, 5]]) for (let i = 0; i < n; i++) { const a = R() * 6.28, d = 1.5 + i * 1.5, x = cx + Math.sin(a) * d, z = cz + Math.cos(a) * d; herd.push(animal(scene, source, x, z, R() * 6.28, .72 + R() * .14, R() * 10, .5 + R() * .45)); }
  // Butterflies: two hinged wings each, flying in loops over the flowers.
  const N = 70, g = new T.InstancedBufferGeometry(), at = new Float32Array(N * 4); g.setAttribute('position', new T.Float32BufferAttribute([0, 0, -.5, 0, 0, .5, 1, 0, .75, 0, 0, -.5, 1, 0, .75, .8, 0, -.9, 0, 0, -.5, 0, 0, .5, -1, 0, .75, 0, 0, -.5, -1, 0, .75, -.8, 0, -.9], 3)); g.setAttribute('normal', new T.Float32BufferAttribute(new Array(12).fill([0, 1, 0]).flat(), 3)); const b = {}; let i = 0;
  for (let tries = 0; i < N && tries < 9000; tries++) { const x = track(0) + (R() - .5) * 90, z = (R() - .5) * 130; if (bloom(x, z, b).cover < .55) continue; at.set([x, height(x, z), z, R()], i++ * 4); } g.setAttribute('at', new T.InstancedBufferAttribute(at, 4)); g.instanceCount = i;
  const m = patch(new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: .7 }), { flora: true, vertexHead: 'attribute vec4 at; uniform float time; varying vec3 vB; varying float vK;', vertexNormal: 'vec3 objectNormal=normalize(vec3(.3,1.,.2));', fragmentHead: 'varying vec3 vB; varying float vK;', map: 'float edge=smoothstep(.72,.95,max(abs(vB.x),abs(vB.z)*1.05)); diffuseColor.rgb=mix(vK<.5?vec3(.78,.3,.03):vK<.8?vec3(.8,.78,.68):vec3(.75,.6,.08),vec3(.03,.02,.015),edge); float thin=.8;',
    vertexBegin: `float s=at.w*60., t=time*(.55+at.w*.3)+s; vB=position; vK=at.w; float flap=sin(time*(17.+at.w*8.)+s)*.95*smoothstep(-.9,-.2,sin(t*.61))+.25; vec3 l=position*(.017+.009*at.w); l=vec3(l.x*cos(flap),abs(l.x)*sin(flap),l.z);
      vec3 c=at.xyz+vec3(sin(t)*1.6+sin(t*2.3)*.5,.42+.3*sin(t*1.7+s)+.06*sin(time*9.+s),cos(t*.83)*1.6+cos(t*1.9)*.4); float a=atan(cos(t)*1.6+cos(t*2.3)*1.15,-sin(t*.83)*1.33-sin(t*1.9)*.76); vec3 transformed=c+vec3(l.x*cos(a)+l.z*sin(a),l.y,-l.x*sin(a)+l.z*cos(a));` });
  const flies = new T.Mesh(g, m); flies.frustumCulled = false; scene.add(flies);
  // Pollen and dust glow when they cross the sunlight.
  const P = 420, pg = new T.BufferGeometry(), pp = new Float32Array(P * 3); for (let k = 0; k < P * 3; k++) pp[k] = R(); pg.setAttribute('position', new T.BufferAttribute(pp, 3)); const sun = { value: new T.Vector3() };
  const pm = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, uniforms: { ...U, sun, px: { value: 1 } },
    vertexShader: `uniform float time, px; uniform vec3 eye, wind, sunDir; varying float g; void main(){ vec3 b=vec3(9.,3.4,9.), p=position*b+wind*time*.32+vec3(sin(time*.4+position.y*40.),sin(time*.3+position.x*50.)*.5,cos(time*.35+position.z*40.))*.25; p=mod(p-eye+b*.5,b)-b*.5; float d=length(p); vec4 v=viewMatrix*vec4(p+eye,1.); gl_Position=projectionMatrix*v; float s=px*(.0035+.004*fract(position.x*91.))/max(.3,-v.z); gl_PointSize=max(s,1.2); g=smoothstep(4.4,2.6,d)*smoothstep(.25,.8,d)*min(1.,s/1.2)*(.06+pow(max(0.,dot(normalize(p),sunDir)),7.)); }`,
    fragmentShader: 'uniform vec3 sun; varying float g; void main(){ float r=length(gl_PointCoord-.5); gl_FragColor=vec4(sun*g*.32*smoothstep(.5,.1,r),0.); }' });
  const motes = new T.Points(pg, pm); motes.frustumCulled = false; scene.add(motes);
  return { sun, pixels: pm.uniforms.px, flies, motes, update: (t, camera) => herd.forEach((f) => f(t, camera)) };
}
