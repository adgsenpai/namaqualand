// UltraVision (github.com/adgsenpai/upscaling-lab) running on rendered frames instead of video.
// Same trained network and finishing pass. The row order is mirrored because render targets
// start at the bottom, while video frames start at the top.
import * as T from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { layer, passes, strengths, doubles } from './ultravision/vision-upscale.ts';
import { presets } from './ultravision/ultravision.ts';

const vertexShader = 'out vec2 uv0; void main(){ uv0=uv; gl_Position=vec4(position.xy,0.,1.); }';
const make = (fragmentShader, uniforms) => new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: 'in vec3 position; in vec2 uv;' + vertexShader, fragmentShader: 'precision highp float;\n' + fragmentShader, uniforms, depthTest: false, depthWrite: false });
const convolution = (i) => make(`#define vec4f vec4
#define mat4x4f mat4
uniform sampler2D first, second; layout(location=0) out vec4 r0; ${i < passes - 1 ? 'layout(location=1) out vec4 r1;' : ''}
const vec3 luma=vec3(.2126,.7152,.0722);
vec4 at(int group,int x,int y){ ivec2 p=clamp(ivec2(gl_FragCoord.xy)+ivec2(x,-y),ivec2(0),textureSize(first,0)-1); return group==0?texelFetch(first,p,0):texelFetch(second,p,0); }
void main(){ vec4 p; ${layer(i)} }`, { first: { value: null }, second: { value: null } });
const join = () => make(`uniform sampler2D first, second; uniform float strength; in vec2 uv0; out vec4 pixel;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec3 base=texture(first,uv0).rgb; float change=texelFetch(second,p>>1,0)[(1-(p.y&1))*2+(p.x&1)]-129./255.; pixel=vec4(clamp(base+change*strength,0.,1.),1.); }`,
  { first: { value: null }, second: { value: null }, strength: { value: 1 } });
const finish = () => make(`in vec2 uv0; out vec4 pixel; uniform sampler2D source, original; uniform vec3 tuning; uniform vec2 restoration; uniform float compare, on, grain, seed;
float n(vec2 p){ return fract(52.9829189*fract(dot(p+seed*5.588238,vec2(.06711056,.00583715)))); }
void main(){
  vec2 uv=uv0; vec3 g=vec3((n(gl_FragCoord.xy)-.5)*grain);
  if(on<.5||(compare>0.&&uv.x<compare)){ vec3 o=texture(original,uv).rgb; if(compare>0.&&abs(uv.x-compare)*float(textureSize(original,0).x)<.8) o=vec3(1.); pixel=vec4(o+g,1.); return; }
  vec3 c=texture(source,uv).rgb; vec2 d=1./vec2(textureSize(source,0));
  vec3 a=texture(source,uv+vec2(d.x,0.)).rgb,b=texture(source,uv-vec2(d.x,0.)).rgb,e=texture(source,uv-vec2(0.,d.y)).rgb,f=texture(source,uv+vec2(0.,d.y)).rgb;
  vec3 lo=min(c,min(min(a,b),min(e,f))),hi=max(c,max(max(a,b),max(e,f))); float edge=smoothstep(.04,.22,length(hi-lo)); vec3 diff=c-(a+b+e+f)*.25;
  vec3 result=clamp(c+diff*mix(-tuning.y,tuning.x,edge),lo,hi); const vec3 weights=vec3(.2126,.7152,.0722);
  vec2 gradient=vec2(dot(a-b,weights),dot(f-e,weights)); float strength=length(gradient);
  if(restoration.x>0.&&strength>.06){ vec2 tangent=vec2(-gradient.y,gradient.x)/strength; float diagonal=abs(2.*tangent.x*tangent.y); vec2 offset=tangent*d*.75;
    vec3 along=(texture(source,uv+offset).rgb+texture(source,uv-offset).rgb)*.5; result=mix(result,clamp(along,lo,hi),restoration.x*diagonal*smoothstep(.06,.25,strength)*.65); }
  if(restoration.y>0.&&edge<.1){ vec2 wide=2.5/vec2(textureSize(original,0)); vec2 x=vec2(wide.x,0.),y=vec2(0.,wide.y); vec3 u=texture(source,uv+x).rgb,v=texture(source,uv-x).rgb,m=texture(source,uv+y).rgb,q=texture(source,uv-y).rgb;
    float spread=length(max(max(u,v),max(m,q))-min(min(u,v),min(m,q))); float flatWeight=1.-smoothstep(.012,.05,max(spread,length(hi-lo))); result=mix(result,clamp((u+v+m+q)*.25,lo,hi),flatWeight*restoration.y); }
  float l=dot(result,weights); pixel=vec4(clamp(result+(result-l)*tuning.z*.35+g,0.,1.),1.);
}`, { source: { value: null }, original: { value: null }, tuning: { value: new T.Vector3() }, restoration: { value: new T.Vector2() }, compare: { value: 0 }, on: { value: 1 }, grain: { value: .016 }, seed: { value: 0 } });

export class UltraVision {
  constructor(renderer) {
    this.renderer = renderer; this.quad = new FullScreenQuad(); this.nets = Array.from({ length: passes }, (_, i) => convolution(i)); this.join = join(); this.finish = finish();
    this.size = ''; this.targets = null; this.active = false; this.limit = renderer.capabilities.maxTextureSize; this.mode('Balanced');
  }
  mode(name) {
    const [detail, smooth, color, lines, deband] = presets[name] || presets.Original, s = strengths(detail), f = this.finish.uniforms;
    this.name = name; f.on.value = name === 'Original' ? 0 : 1; this.strength = s.lines; f.tuning.value.set(s.contrast, smooth / 100, color / 100); f.restoration.value.set(lines / 100, deband / 100);
  }
  resize(w, h) {
    if (this.size === w + 'x' + h) return; this.size = w + 'x' + h; this.targets?.forEach(t => t.dispose());
    const o = { depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter, colorSpace: T.NoColorSpace }, t = (count, w, h) => new T.WebGLRenderTarget(w, h, { ...o, count });
    this.targets = [t(2, w, h), t(2, w, h), t(1, w, h), t(1, w * 2, h * 2)];
  }
  draw(material, target) { this.renderer.setRenderTarget(target); this.quad.material = material; this.quad.render(this.renderer); }
  // `input` is an 8-bit, display-referred picture. The result goes to the canvas.
  render(input, w, h, outWidth, compare, seed) {
    const f = this.finish.uniforms; let picture = input;
    this.active = this.name !== 'Original' && this.strength > 0 && doubles(w, h, outWidth + 1, this.limit);
    if (this.active) {
      this.resize(w, h); const [a, b, last, big] = this.targets;
      for (let i = 0; i < passes; i++) {
        const from = i % 2 ? a : b, to = i === passes - 1 ? last : i % 2 ? b : a, u = this.nets[i].uniforms;
        u.first.value = i ? from.textures[0] : input; u.second.value = i ? from.textures[1] : input; this.draw(this.nets[i], to);
      }
      const j = this.join.uniforms; j.first.value = input; j.second.value = last.texture; j.strength.value = this.strength; this.draw(this.join, big); picture = big.texture;
    }
    f.source.value = picture; f.original.value = input; f.compare.value = compare; f.seed.value = seed; this.draw(this.finish, null);
  }
}
