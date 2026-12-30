// Boot prints. The last 96 are drawn into one height map around the walker whenever a step lands.
import * as T from 'three';
import { U } from './shade.js';

const N = 96, SPAN = 22;
export class Prints {
  constructor(renderer) {
    this.renderer = renderer; this.n = 0; this.data = new Float32Array(N * 4).fill(1e6);
    this.target = new T.WebGLRenderTarget(2048, 2048, { depthBuffer: false, type: T.UnsignedByteType, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, generateMipmaps: true });
    const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('at', this.at = new T.InstancedBufferAttribute(this.data, 4)); g.instanceCount = N;
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({ uniforms: { c: { value: new T.Vector2() } }, depthTest: false, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 at; uniform vec2 c; varying vec2 q; varying float s; void main(){ q=position.xy; s=at.w; vec2 l=vec2(q.x*.1,q.y*.2); float a=at.z; vec2 w=at.xy+vec2(l.x*cos(a)-l.y*sin(a),-l.x*sin(a)-l.y*cos(a)); gl_Position=vec4((w-c)/${SPAN / 2}.,0.,1.); }`,
      // Red: height, .5 is untouched sand. Green: how trodden.
      fragmentShader: `varying vec2 q; varying float s; void main(){ vec2 p=vec2(q.x*.1*s,q.y*.2); float sole=length((p-vec2(.004,.045))/vec2(.05,.098)), heel=length((p-vec2(-.002,-.098))/vec2(.036,.043)); float d=min(sole,heel); float mid=max(abs(p.x)/.026,abs(p.y+.045)/.05); d=min(d,mid);
        float tread=.5+.5*sin((p.y+abs(p.x)*.5)*430.); float h=mix(.12+.1*tread,.5,smoothstep(.86,1.02,d)); h+=.16*smoothstep(1.,1.12,d)*smoothstep(1.5,1.15,d); gl_FragColor=vec4(h,1.-smoothstep(.9,1.1,d),0.,smoothstep(1.55,1.3,d)); }` })); this.mesh.frustumCulled = false; this.camera = new T.Camera(); U.prints.value = this.target.texture;
  }
  step(pos, yaw, side) {
    const i = this.n++ % N, r = .11 * side; this.data.set([pos.x + Math.cos(yaw) * r, pos.z - Math.sin(yaw) * r, yaw - side * .12, side], i * 4); this.at.needsUpdate = true; this.mesh.material.uniforms.c.value.set(pos.x, pos.z); U.printAt.value.set(pos.x, pos.z, 1);
    const r0 = this.renderer.getRenderTarget(), c = this.renderer.getClearColor(new T.Color()), a = this.renderer.getClearAlpha(); this.renderer.setRenderTarget(this.target); this.renderer.setClearColor(new T.Color(.5, 0, 0).convertLinearToSRGB(), 0); this.renderer.clear(); this.renderer.render(this.mesh, this.camera); this.renderer.setRenderTarget(r0); this.renderer.setClearColor(c, a);
  }
}
