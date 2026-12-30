// Frame graph: scene → ray tracing (for the next frame) → sky and air → temporal AA → glow → film → UltraVision.
import * as T from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UltraVision } from './upscaler.js';
import { envGLSL } from './rt.js';
import { U } from './shade.js';

const vs = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const pass = (uniforms, fragmentShader) => new T.ShaderMaterial({ uniforms, vertexShader: vs, fragmentShader: 'varying vec2 vUv;\n' + fragmentShader, depthTest: false, depthWrite: false, toneMapped: false });
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const V = (v = null) => ({ value: v });

export class Pipeline {
  constructor(renderer, scene, camera, rt) {
    Object.assign(this, { renderer, scene, camera, rt }); this.quad = new FullScreenQuad(); this.vision = new UltraVision(renderer); this.count = 0; this.first = true; this.compare = 0;
    this.vp = new T.Matrix4(); this.prevVP = new T.Matrix4(); this.focus = 0; this.aperture = 0;
    this.air = pass({ tColor: V(), tDepth: V(), sky: V(), env: V(), inv: V(new T.Matrix4()), eye: V(new T.Vector3()), sunDir: U.sunDir, sunE: V(new T.Vector3()), k: V(1), haze: V(1), skyShift: V(0), skyGain: V(new T.Vector3(1, 1, 1)), airMap: V(), airOn: V(0) }, `
      uniform sampler2D tColor, tDepth, sky, env; uniform mat4 inv; uniform vec3 eye, sunDir, sunE; uniform float k, haze, skyShift, airOn; uniform vec3 skyGain; uniform sampler2D airMap; ${envGLSL}
      vec3 view(vec3 d){ float v=asin(clamp(d.y,-1.,1.))*.31830989+.5; vec2 uv=vec2(atan(d.z,d.x)*.15915494+skyShift, 1.-(max(v,.4395)-.4375)/.5625); vec3 t=textureLod(sky,uv,0.).rgb; t=pow(t,vec3(2.2)); t=min(t,vec3(.985)); return k*t/(1.-t); }
      void main(){ float z=texture2D(tDepth,vUv).x; vec4 h=inv*vec4(vUv*2.-1.,1.,1.); vec3 d=normalize(h.xyz/h.w-eye); float mu=dot(d,sunDir); vec3 c;
        float phase=.10+.42*pow(max(0.,.5+.5*mu),5.)+1.2*pow(max(0.,mu),40.);
        float lit=1.; if(airOn>.5){ vec2 e=1.5/vec2(textureSize(airMap,0)); lit=0.; for(int i=0;i<9;i++) lit+=texture2D(airMap,vUv+vec2(i%3-1,i/3-1)*e).w; lit/=9.; }
        vec3 fog=envAt(env,normalize(vec3(d.x,max(d.y,.015)+.05,d.z)),3.5)*.86*mix(.72,1.,lit)+sunE*phase*.034*lit;
        if(z>=1.){ c=view(d)*skyGain; float disc=smoothstep(.99988,.99997,mu)*step(0.,d.y); c+=sunE*disc*9.; float low=exp(-max(d.y,0.)*22.)*.38*min(haze,1.6); c=mix(c,fog,low); }
        else { vec4 q=inv*vec4(vec3(vUv,z)*2.-1.,1.); vec3 p=q.xyz/q.w; float t=distance(p,eye); float b=.05, y0=exp(-max(eye.y+3.,0.)*b); float dy=d.y*t*b; float o=.0015*haze*y0*t*(abs(dy)>1e-4?(1.-exp(-dy))/dy:1.);
          c=mix(fog,texture2D(tColor,vUv).rgb,exp(-o)); }
        gl_FragColor=vec4(max(c,vec3(0.)),z>=1.?1.:0.); }`);
    this.taa = pass({ now: V(), hist: V(), tDepth: V(), inv: V(new T.Matrix4()), pvp: V(new T.Matrix4()), size: V(new T.Vector2()), first: V(1), isize: V(new T.Vector2()), jitter: V(new T.Vector2()), eye: V(new T.Vector3()) }, `
      uniform sampler2D now, hist, tDepth; uniform mat4 inv, pvp; uniform vec2 size, isize, jitter; uniform float first; 
      vec3 T1(vec3 c){ return c/(1.+max(c.r,max(c.g,c.b))); } vec3 T2(vec3 c){ return c/max(1e-3,1.-max(c.r,max(c.g,c.b))); }
      vec3 Y(vec3 c){ return vec3(dot(c,vec3(.25,.5,.25)),dot(c,vec3(.5,0.,-.5)),dot(c,vec3(-.25,.5,-.25))); } vec3 X(vec3 c){ return vec3(c.x+c.y-c.z,c.x+c.z,c.x-c.y-c.z); }
      vec3 cubic(vec2 uv){ vec2 p=uv*size, c=floor(p-.5)+.5, f=p-c, w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f), w12=w1+w2, a=(c-1.)/size, b=(c+w2/w12)/size, d=(c+2.)/size;
        vec4 s=vec4(texture2D(hist,vec2(b.x,a.y)).rgb,1.)*w12.x*w0.y+vec4(texture2D(hist,vec2(a.x,b.y)).rgb,1.)*w0.x*w12.y+vec4(texture2D(hist,b).rgb,1.)*w12.x*w12.y+vec4(texture2D(hist,vec2(d.x,b.y)).rgb,1.)*w3.x*w12.y+vec4(texture2D(hist,vec2(b.x,d.y)).rgb,1.)*w12.x*w3.y; return max(s.rgb/s.a,vec3(0.)); }
      // Frames are rendered small with a moving sub-pixel offset. Each sample is placed where it was really
      // taken on the finer history grid, so detail builds up beyond the rendered resolution.
      void main(){ vec2 e=1./isize, ip=vUv*isize, ib=floor(ip)+.5; float up=size.x/isize.x, best=0.; vec3 m=vec3(0.), v=vec3(0.), c=vec3(0.), sum=vec3(0.); float z=1., sw=0.; vec2 zo=vec2(0.); vec3 lo=vec3(1e9), hi=vec3(-1e9);
        for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y), at=(ib+o)*e, dl0=ib+o-jitter-ip; vec3 s=Y(T1(texture2D(now,at).rgb)); float w=exp(-2.2*up*up*dot(dl0,dl0)); best=max(best,w); sum+=s*w; sw+=w; m+=s; v+=s*s; lo=min(lo,s); hi=max(hi,s); float q=texture2D(tDepth,at).x; if(q<z){ z=q; zo=at-vUv; } }
        c=sum/max(sw,1e-5); if(sw<1e-4) c=m/9.; m/=9.; v=sqrt(max(vec3(0.),v/9.-m*m)); vec4 p=inv*vec4(vec3(vUv+zo,z)*2.-1.,1.); vec4 q=pvp*vec4(p.xyz/p.w,1.); vec2 uv=q.xy/q.w*.5+.5-zo;
        if(first>.5||q.w<=0.||any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.)))){ gl_FragColor=vec4(T2(X(c)),1.); return; }
        vec3 h=Y(T1(cubic(uv))); vec3 a=max(lo,m-1.35*v), b=min(hi,m+1.35*v); vec3 ctr=(a+b)*.5, ext=(b-a)*.5+1e-4, dl=h-ctr; vec3 r=abs(dl/ext); float k=max(r.x,max(r.y,r.z)); if(k>1.) h=ctr+dl/k;
        float move=length((uv-vUv)*size); gl_FragColor=vec4(T2(clamp(X(mix(h,c,mix(.075,.16,clamp(move*.25,0.,1.))*mix(1.,.12+1.1*best,step(1.01,up)))),vec3(0.),vec3(.998))),1.); }`);
    this.lens = pass({ map: V(), tDepth: V(), inv: V(new T.Matrix4()), eye: V(new T.Vector3()), focus: V(4), aperture: V(0), size: V(new T.Vector2()) }, `
      uniform sampler2D map, tDepth; uniform mat4 inv; uniform vec3 eye; uniform float focus, aperture; uniform vec2 size; float D(vec2 uv){ vec4 p=inv*vec4(vec3(uv,texture2D(tDepth,uv).x)*2.-1.,1.); return min(400.,distance(p.xyz/p.w,eye)); }
      float C(float d){ return clamp(aperture*abs(d-focus)/d*size.y*.02,0.,size.y*.014); }
      void main(){ float d=D(vUv), r0=C(d); vec3 s=texture2D(map,vUv).rgb; float w=1.; float R=max(r0,size.y*.006*step(.001,aperture)); float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.28;
        for(int i=0;i<40;i++){ float f=sqrt((float(i)+.5)/40.)*R, a=float(i)*2.39996+n; vec2 uv=vUv+vec2(cos(a),sin(a))*f/size; float e=D(uv), r=C(e); if(e>d) r=min(r,r0); float k=smoothstep(f-1.,f+1.,r); s+=min(texture2D(map,uv).rgb,vec3(30.))*k; w+=k; } gl_FragColor=vec4(s/w,1.); }`);
    this.down = pass({ map: V(), e: V(new T.Vector2()), first: V(0) }, `uniform sampler2D map; uniform vec2 e; uniform float first; vec3 g(vec2 o){ vec3 c=min(texture2D(map,vUv+o*e).rgb,vec3(80.)); return first>.5?c/(1.+.04*max(c.r,max(c.g,c.b))):c; } void main(){ gl_FragColor=vec4((g(vec2(0.))*4.+g(vec2(1.))+g(vec2(-1.))+g(vec2(1.,-1.))+g(vec2(-1.,1.)))*.125,1.); }`);
    this.up = pass({ map: V(), e: V(new T.Vector2()), low: V() }, `uniform sampler2D map, low; uniform vec2 e; void main(){ vec3 s=vec3(0.); for(int i=0;i<8;i++){ float a=float(i)*.785398; s+=texture2D(low,vUv+vec2(cos(a),sin(a))*e*1.4).rgb; } gl_FragColor=vec4(mix(texture2D(map,vUv).rgb,s*.125,.62),1.); }`);
    this.shafts = pass({ map: V(), sun: V(new T.Vector3()), aspect: V(1) }, `uniform sampler2D map; uniform vec3 sun; void main(){ vec2 d=(sun.xy-vUv)/32.; vec2 p=vUv+d*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); float s=0., w=1., t=0.; for(int i=0;i<32;i++){ vec2 q=clamp(p,0.,1.); s+=texture2D(map,q).a*w; t+=w; w*=.965; p+=d; } gl_FragColor=vec4(vec3(s/t),1.); }`);
    // Eye adaptation: one pixel that drifts towards the average brightness of the view.
    this.adapt = pass({ map: V(), last: V(), rate: V(1) }, `uniform sampler2D map, last; uniform float rate; void main(){ float s=0., w=0.; for(int y=0;y<6;y++) for(int x=0;x<8;x++){ vec2 p=(vec2(x,y)+.5)/vec2(8.,6.); float k=1.3-length(p-vec2(.5,.42)); s+=log(clamp(dot(texture2D(map,p).rgb,vec3(.2126,.7152,.0722)),.004,3.))*k; w+=k; } gl_FragColor=vec4(mix(texture2D(last,vec2(.5)).r,s/w,rate)); }`); this.eyeT = [0, 1].map(() => new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false }));
    this.film = pass({ eyeL: V(), map: V(), glow: V(), rays: V(), sun: V(new T.Vector3()), sunC: V(new T.Vector3()), exposure: V(1), glowK: V(.05), tint: V(new T.Vector3(1, 1, 1)), sat: V(1.16), aspect: V(1.7), fade: V(1) }, `
      uniform sampler2D map, glow, rays, eyeL; uniform vec3 sun, sunC, tint; uniform float exposure, glowK, sat, aspect, fade;
      vec3 curve(vec3 x){ vec3 a=x*x, b=a*a; return 15.5*b*a-40.14*b*x+31.96*b-6.868*a*x+.4298*a+.1191*x-.00232; }
      vec3 agx(vec3 c){ c=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104)*c;
        c=curve(clamp((log2(max(c,vec3(1e-10)))+12.47393)/16.5,0.,1.)); float l=dot(c,vec3(.2126,.7152,.0722)); c=pow(max(c,vec3(0.)),vec3(1.28))*1.05; l=dot(c,vec3(.2126,.7152,.0722)); c=l+(c-l)*1.34*sat;
        c=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116)*c; return clamp(c,0.,1.); }
      void main(){ vec3 c=mix(texture2D(map,vUv).rgb,texture2D(glow,vUv).rgb,glowK); c+=sunC*texture2D(rays,vUv).r*sun.z*exp(-2.2*length((sun.xy-vUv)*vec2(aspect,1.)));
        vec2 q=(vUv-.5)*vec2(aspect,1.)*.72; c*=mix(1.,.62,smoothstep(.25,1.15,length(q))); float adapt=clamp(pow(.2/exp(texture2D(eyeL,vec2(.5)).r),.42),.72,2.3); c=agx(c*exposure*tint*adapt); gl_FragColor=vec4(c*fade,1.); }`);
  }
  resize(width, height, scale) {
    const w = Math.max(2, Math.round(width * scale / 2) * 2), h = Math.max(2, Math.round(height * scale / 2) * 2); const k = Math.max(1, Math.min(.8 * width / w, 1.5)), W = Math.round(w * k / 2) * 2, H = Math.round(h * k / 2) * 2; if (w === this.w && h === this.h && W === this.W) return; this.w = w; this.h = h; this.W = W; this.H = H;
    this.all?.forEach(t => { t.depthTexture?.dispose(); t.dispose(); }); const f = (w, h, o = {}) => new T.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type: T.HalfFloatType, depthBuffer: false, ...o });
    const depth = new T.DepthTexture(w, h, T.UnsignedIntType); this.main = f(w, h, { depthBuffer: true, depthTexture: depth }); this.airT = f(w, h); this.hist = [f(W, H), f(W, H)]; this.lensT = f(W, H); this.out = f(W, H, { type: T.UnsignedByteType, colorSpace: T.NoColorSpace });
    this.mips = []; for (let i = 1; i < 7; i++) this.mips.push(f(W >> i, H >> i)); this.ups = this.mips.slice(0, -1).map((m) => f(m.width, m.height)); this.ray = f(w >> 2, h >> 2, { type: T.UnsignedByteType });
    this.all = [this.main, this.airT, ...this.hist, this.lensT, this.out, ...this.mips, ...this.ups, this.ray]; this.rt?.resize(Math.ceil(w / 2), Math.ceil(h / 2)); this.first = true;
  }
  // GPU time of the whole frame, read back a few frames later without stalling.
  timer(begin) {
    const g = this.renderer.getContext(); this.ext ??= g.getExtension('EXT_disjoint_timer_query_webgl2') || false; if (!this.ext) return; this.queries ||= [];
    if (begin) { if (this.queries.length < 4 && !this.open) { this.open = g.createQuery(); g.beginQuery(this.ext.TIME_ELAPSED_EXT, this.open); } return; }
    if (this.open) { g.endQuery(this.ext.TIME_ELAPSED_EXT); this.queries.push(this.open); this.open = null; }
    const q = this.queries[0]; if (q && g.getQueryParameter(q, g.QUERY_RESULT_AVAILABLE)) { this.queries.shift(); if (!g.getParameter(this.ext.GPU_DISJOINT_EXT)) { const ms = g.getQueryParameter(q, g.QUERY_RESULT) / 1e6; this.gpu = this.gpu ? this.gpu * .92 + ms * .08 : ms; } g.deleteQuery(q); }
  }
  draw(m, t) { this.renderer.setRenderTarget(t); this.quad.material = m; this.quad.render(this.renderer); }
  cut() { this.first = true; this.snap = true; this.rt?.reset(); }
  render() { this.timer(true); this.frame(); this.timer(false); }
  frame() {
    const { renderer: r, camera: c, w, h } = this, i = ++this.count, jx = halton(i % 32 + 1, 2) - .5, jy = halton(i % 32 + 1, 3) - .5; U.frame.value = i % 1024;
    c.updateMatrixWorld(); this.vp.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); const p = c.projectionMatrix, keep = p.clone();
    p.elements[8] += jx * 2 / w; p.elements[9] += jy * 2 / h; c.projectionMatrixInverse.copy(p).invert(); const jvp = new T.Matrix4().multiplyMatrices(p, c.matrixWorldInverse), inv = jvp.clone().invert();
    r.setRenderTarget(this.main); r.clear(); r.render(this.scene, c); p.copy(keep); c.projectionMatrixInverse.copy(p).invert(); this.info = { ...r.info.render };
    this.rt?.update(this.main, c, jvp);
    const a = this.air.uniforms; a.tColor.value = this.main.texture; a.tDepth.value = this.main.depthTexture; a.airOn.value = U.rtOn.value && !this.rt.screen ? 1 : 0; a.airMap.value = U.rtInfo.value; a.inv.value.copy(inv); a.eye.value.copy(c.position); this.draw(this.air, this.airT);
    const t = this.taa.uniforms, [prev, next] = this.hist; t.now.value = this.airT.texture; t.hist.value = prev.texture; t.tDepth.value = this.main.depthTexture; t.inv.value.copy(this.vp).invert(); t.pvp.value.copy(this.prevVP); t.size.value.set(this.W, this.H); t.isize.value.set(w, h); t.first.value = this.first ? 1 : 0; t.jitter.value.set(-jx, -jy); this.draw(this.taa, next); this.hist = [next, prev]; this.prevVP.copy(this.vp); this.first = false;
    let image = next.texture; if (this.aperture > 0) { const l = this.lens.uniforms; l.map.value = image; l.tDepth.value = this.main.depthTexture; l.inv.value.copy(inv); l.eye.value.copy(c.position); l.focus.value = this.focus; l.aperture.value = this.aperture; l.size.value.set(this.W, this.H); this.draw(this.lens, this.lensT); image = this.lensT.texture; }
    this.develop(image);
  }
  // Glow, light shafts, exposure and tone curve, then the upscaler. Also used by the path tracer.
  develop(image, w = this.W, h = this.H) {
    const c = this.camera; let src = image, sw = w, sh = h;
    this.mips.forEach((m, i) => { const d = this.down.uniforms; d.map.value = src; d.e.value.set(1 / sw, 1 / sh); d.first.value = i ? 0 : 1; this.draw(this.down, m); src = m.texture; sw = m.width; sh = m.height; });
    let low = this.mips.at(-1); for (let i = this.ups.length - 1; i >= 0; i--) { const u = this.up.uniforms; u.map.value = this.mips[i].texture; u.low.value = low.texture; u.e.value.set(1 / low.width, 1 / low.height); this.draw(this.up, this.ups[i]); low = this.ups[i]; }
    const e = this.adapt.uniforms; e.map.value = this.mips.at(-2).texture; e.last.value = this.eyeT[0].texture; e.rate.value = this.count < 8 || this.snap ? 1 : .025; this.snap = false; this.draw(this.adapt, this.eyeT[1]); this.eyeT.reverse(); const f = this.film.uniforms, s = new T.Vector3().copy(U.sunDir.value).multiplyScalar(1000).add(c.position).project(c), front = U.sunDir.value.dot(c.getWorldDirection(new T.Vector3())); const seen = Math.max(0, Math.min(1, (front - .25) * 2.5)) * Math.max(0, 1 - Math.max(0, Math.max(Math.abs(s.x), Math.abs(s.y)) - 1) * 1.6);
    f.sun.value.set(s.x * .5 + .5, s.y * .5 + .5, front > 0 ? seen : 0); if (seen > 0) { this.shafts.uniforms.map.value = this.airT.texture; this.shafts.uniforms.sun.value.copy(f.sun.value); this.draw(this.shafts, this.ray); } f.rays.value = this.ray.texture; f.aspect.value = w / h;
    f.map.value = image; f.eyeL.value = this.eyeT[0].texture; f.glow.value = low.texture; this.draw(this.film, this.out); this.vision.render(this.out.texture, w, h, this.renderer.domElement.width, this.compare, this.count % 512);
  }
}
