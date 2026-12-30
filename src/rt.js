// Ray tracing. Every pixel (at half resolution) sends one cosine-weighted ray for sky and bounce
// light and one ray towards a random point on the sun. Rays first walk the depth buffer, which
// contains every petal, then a bounding volume hierarchy of the ground, cliffs and boulders.
import * as T from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { MeshBVH, MeshBVHUniformStruct, FloatVertexAttributeTexture, SAH, BVHShaderGLSL } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U } from './shade.js';

const vs = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
export const envGLSL = `vec3 envAt(sampler2D e, vec3 d, float l){ return textureLod(e, vec2(atan(d.z,d.x)*.15915494+.5, asin(clamp(d.y,-1.,1.))*.31830989+.5), l).rgb; }`;

export class RayTracer {
  constructor(renderer, geometries) {
    this.renderer = renderer; this.quad = new FullScreenQuad(); this.enabled = true; this.valid = false; this.frame = 0;
    this.screen = !geometries; const g = geometries ? mergeGeometries(geometries) : new T.BoxGeometry(.01, .01, .01).translate(0, -500, 0); g.clearGroups(); if (this.screen) g.setAttribute('color', g.attributes.normal); this.triangles = g.index.count / 3; const t0 = performance.now();
    this.bvh = new MeshBVH(g, { strategy: SAH, maxLeafSize: 3 }); this.buildTime = performance.now() - t0; this.geometry = g;
    const struct = new MeshBVHUniformStruct(); struct.updateFrom(this.bvh); const color = new FloatVertexAttributeTexture(); color.updateFrom(g.attributes.color);
    this.uniforms = { bvh: { value: struct }, colors: { value: color }, tDepth: { value: null }, tColor: { value: null }, env: { value: null }, sunE: { value: new T.Vector3() }, sky: { value: new T.Vector3() }, sunDir: U.sunDir,
      inv: { value: new T.Matrix4() }, vp: { value: new T.Matrix4() }, eye: { value: new T.Vector3() }, hist: { value: null }, info: { value: null }, pvp: { value: new T.Matrix4() }, peye: { value: new T.Vector3() }, size: { value: new T.Vector2() }, frame: { value: 0 }, keep: { value: 0 }, spread: { value: .012 } };
    this.trace = new T.ShaderMaterial({ defines: this.screen ? { SCREEN: 1 } : {}, glslVersion: T.GLSL3, depthTest: false, depthWrite: false, uniforms: this.uniforms, vertexShader: vs.replace('varying', 'out'), fragmentShader: `
      precision highp isampler2D; precision highp usampler2D; ${BVHShaderGLSL.common_functions} ${BVHShaderGLSL.bvh_struct_definitions} ${BVHShaderGLSL.bvh_ray_functions}
      in vec2 vUv; layout(location=0) out vec4 oL; layout(location=1) out vec4 oI;
      uniform BVH bvh; uniform sampler2D colors, tDepth, tColor, env, hist, info; uniform vec3 sunE, sunDir, sky, eye, peye; uniform mat4 inv, vp, pvp; uniform vec2 size; uniform float frame, keep, spread;
      ${envGLSL}
      uint s0; uint pcg(){ s0=s0*747796405u+2891336453u; uint w=((s0>>((s0>>28u)+4u))^s0)*277803737u; return (w>>22u)^w; } float rnd(){ return float(pcg())*2.3283064365386963e-10; }
      vec3 at(vec2 uv, float z){ vec4 p=inv*vec4(vec3(uv,z)*2.-1.,1.); return p.xyz/p.w; }
      // Leaving a surface from behind is never a hit. It means that the start was slightly under the coarse mesh.
      bool hit(vec3 o, vec3 d, out uvec4 f, out vec3 n, out vec3 b, out float t){
      #ifdef SCREEN
      return false;
      #endif
      float side, gone=0.; for(int i=0;i<4;i++){ if(!bvhIntersectFirstHit(bvh,o,d,f,n,b,side,t)) return false; if(side>0.){ t+=gone; return true; } o+=d*(t+.004); gone+=t+.004; } return false; }
      void main(){
        float z=texture(tDepth,vUv).x; ivec2 px=ivec2(gl_FragCoord.xy); s0=uint(px.x)*1973u+uint(px.y)*9277u+uint(frame)*26699u|1u; pcg();
        vec3 p=at(vUv,z); float dist=distance(p,eye);
        // Sunlit air: one random point on the way to the surface, tested against the hills and rocks.
        float air=1.; bool look=((px.x+px.y+int(frame))&1)==0||keep<.5; if(look){ vec3 vd=normalize(p-eye); uvec4 fa; vec3 na,ba; float ta; air=hit(eye+vd*min(dist,240.)*pow(rnd(),1.3),sunDir,fa,na,ba,ta)?0.:1.; }
        if(z>=1.){ vec3 q=eye+normalize(p-eye)*400.; vec4 c=pvp*vec4(q,1.); vec2 uv=c.xy/c.w*.5+.5; if(keep>.5&&c.w>0.&&all(greaterThan(uv,vec2(0.)))&&all(lessThan(uv,vec2(1.)))) { float was=texelFetch(info,ivec2(uv*size),0).w; air=look?mix(was,air,.08):was; } oL=vec4(0.,0.,0.,1.); oI=vec4(1e6,0.,0.,air); return; } vec2 e=1./vec2(textureSize(tDepth,0));
        // Smallest depth step on each axis avoids normals that straddle an edge.
        vec3 r=at(vUv+vec2(e.x,0.),texture(tDepth,vUv+vec2(e.x,0.)).x)-p, l=p-at(vUv-vec2(e.x,0.),texture(tDepth,vUv-vec2(e.x,0.)).x), u=at(vUv+vec2(0.,e.y),texture(tDepth,vUv+vec2(0.,e.y)).x)-p, d=p-at(vUv-vec2(0.,e.y),texture(tDepth,vUv-vec2(0.,e.y)).x);
        vec3 n=normalize(cross(dot(r,r)<dot(l,l)?r:l,dot(u,u)<dot(d,d)?u:d)); bool leaf=texture(tColor,vUv).a<.75; if(leaf||any(isnan(n))) n=vec3(0.,1.,0.); if(!leaf&&dot(n,p-eye)>0.) n=-n;
        float a=rnd()*6.2831853, q=rnd(), s=sqrt(1.-q); vec3 t=normalize(abs(n.y)<.9?cross(n,vec3(0.,1.,0.)):cross(n,vec3(1.,0.,0.))), w=normalize(t*cos(a)*sqrt(q)+cross(t,n)*sin(a)*sqrt(q)+n*s);
        vec3 L=vec3(0.); bool found=false; float jit=rnd(); float reach=clamp(dist*.12,.25,1.6);
        for(int i=0;i<7;i++){ float k=(float(i)+jit)/7.; vec3 m=p+n*.01+w*(.02+reach*k*k); vec4 c=vp*vec4(m,1.); vec2 uv=c.xy/c.w*.5+.5; if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.)))) break;
          float sz=texture(tDepth,uv).x; if(sz>=1.) continue; float sd=distance(at(uv,sz),eye), md=distance(m,eye); if(sd<md-.012-.002*dist&&sd>md-.14-.02*dist){ L=min(texture(tColor,uv).rgb,vec3(6.)); found=true; break; } }
        uvec4 f; vec3 fn,b; float th; vec3 o=p+n*(leaf?.2:.05+.002*dist)+vec3(0.,.05,0.);
        if(!found){
          if(hit(o,w,f,fn,b,th)){ vec3 al=textureSampleBarycoord(colors,b,f.xyz).rgb; vec3 h=o+w*th; if(dot(fn,w)>0.) fn=-fn; vec4 hc=vp*vec4(h,1.); vec2 hu=hc.xy/hc.w*.5+.5; bool seen=hc.w>0.&&all(greaterThan(hu,vec2(0.)))&&all(lessThan(hu,vec2(1.))); if(seen){ float hz=texture(tDepth,hu).x; seen=hz<1.&&abs(distance(at(hu,hz),eye)-distance(h,eye))<.03*th+.25; }
            // Where the hit is on screen its finished light is reused, which adds a further bounce every frame.
            if(seen) L=min(texture(tColor,hu).rgb,vec3(8.)); else { float nl=max(0.,dot(fn,sunDir)); uvec4 f2; vec3 n2,b2; float t2;
            if(nl>0.&&hit(h+fn*.05,sunDir,f2,n2,b2,t2)) nl=0.; L=al*(sunE*nl*.31830989+sky*(.45+.35*fn.y)); } }
          else L=envAt(env,w,2.);
        }
        float ra=rnd()*6.2831853, rr=sqrt(rnd())*spread; vec3 st=normalize(cross(sunDir,vec3(0.,1.,.01))); vec3 sd=normalize(sunDir+(st*cos(ra)+cross(st,sunDir)*sin(ra))*rr); float vis=dist<21.?1.:hit(o+n*.12,sd,f,fn,b,th)?0.:1.; // shadow maps cover the near ground
        // Far plants are in no shadow map: walk the depth buffer towards the sun as well.
        if(vis>0.&&dist>18.){ float len=clamp(dist*.07,1.,9.), jt=rnd(); for(int i=0;i<12;i++){ float k=(float(i)+jt)/12.; vec3 m=p+n*.02*(1.+dist*.03)+sd*len*k*k; vec4 c=vp*vec4(m,1.); vec2 uv=c.xy/c.w*.5+.5; if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.)))) break; float sz=texture(tDepth,uv).x; if(sz>=1.) continue; float sq=distance(at(uv,sz),eye), md=distance(m,eye); if(sq<md-.02-.0025*dist&&sq>md-.5-.02*dist){ vis=0.; break; } } }
        vec4 now=vec4(min(L,vec3(12.)),vis); float len=1.;
        vec4 c=pvp*vec4(p,1.); vec2 uv=c.xy/c.w*.5+.5;
        if(keep>.5&&c.w>0.&&all(greaterThan(uv,vec2(0.)))&&all(lessThan(uv,vec2(1.)))){ float pd=distance(p,peye); vec2 g=uv*size-.5; ivec2 bs=ivec2(floor(g)); vec2 fr=g-vec2(bs); vec4 acc=vec4(0.); float ws=0., hl=0., ha=0.;
          for(int i=0;i<4;i++){ ivec2 of=ivec2(i&1,i>>1), tp=clamp(bs+of,ivec2(0),ivec2(size)-1); vec4 I=texelFetch(info,tp,0); float k=(of.x==1?fr.x:1.-fr.x)*(of.y==1?fr.y:1.-fr.y)*step(abs(I.x-pd),.05*pd+.1); acc+=texelFetch(hist,tp,0)*k; hl+=I.y*k; ha+=I.w*k; ws+=k; }
          if(ws>.05){ len=min(hl/ws+1.,leaf?22.:40.); now=mix(acc/ws,now,1./len); air=look?mix(ha/ws,air,1./min(len,14.)):ha/ws; } }
        oL=now; oI=vec4(dist,len,leaf?1.:0.,air);
      }` });
    this.blur = new T.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { map: { value: null }, info: { value: null }, step1: { value: 1 } }, vertexShader: vs, fragmentShader: `
      uniform sampler2D map, info; uniform float step1; void main(){ ivec2 p=ivec2(gl_FragCoord.xy), m=textureSize(map,0)-1; vec4 c=texelFetch(map,p,0), I=texelFetch(info,p,0); if(I.x>1e5){ gl_FragColor=c; return; }
        float wide=step1*(I.y<6.?2.:1.); vec4 s=c; float w=1.; for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){ if(x==0&&y==0) continue; ivec2 q=clamp(p+ivec2(vec2(x,y)*wide),ivec2(0),m); vec4 J=texelFetch(info,q,0); float k=exp(-float(x*x+y*y)*.28)*exp(-abs(J.x-I.x)/(.012*I.x*wide+.02)); s+=texelFetch(map,q,0)*k; w+=k; } gl_FragColor=s/w; }` });
  }
  resize(w, h) {
    this.t?.forEach(t => t.dispose()); const o = { type: T.HalfFloatType, depthBuffer: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter }, f = (n) => new T.WebGLRenderTarget(w, h, { ...o, count: n });
    this.t = [f(2), f(2), f(1), f(1)]; this.uniforms.size.value.set(w, h); U.rtSize.value.set(w, h); this.valid = false; U.rtOn.value = 0;
  }
  draw(m, t) { this.renderer.setRenderTarget(t); this.quad.material = m; this.quad.render(this.renderer); }
  reset() { this.valid = false; }
  update(scene, camera, vp) {
    if (!this.enabled) { U.rtOn.value = 0; this.valid = false; return; }
    const u = this.uniforms; u.tDepth.value = scene.depthTexture; u.tColor.value = scene.texture; u.vp.value.copy(vp); u.inv.value.copy(vp).invert(); u.eye.value.copy(camera.position); u.frame.value = ++this.frame; u.keep.value = this.valid ? 1 : 0;
    const [a, b, c, d] = this.t; u.hist.value = b.textures[0]; u.info.value = b.textures[1]; this.draw(this.trace, a);
    this.blur.uniforms.info.value = a.textures[1]; this.blur.uniforms.map.value = a.textures[0]; this.blur.uniforms.step1.value = 1; this.draw(this.blur, c); this.blur.uniforms.map.value = c.texture; this.blur.uniforms.step1.value = 2; this.draw(this.blur, d);
    U.rtMap.value = d.texture; U.rtInfo.value = a.textures[1]; U.rtVP.value.copy(vp); U.rtEye.value.copy(camera.position); U.rtOn.value = 1; u.pvp.value.copy(vp); u.peye.value.copy(camera.position); this.t = [b, a, c, d]; this.valid = true;
  }
}
