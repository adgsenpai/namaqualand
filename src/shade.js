// One lighting patch for every surface: ray-traced sky light, bounce light and distant sun
// shadows arrive through a reprojected buffer; petals and leaves also transmit light.
import * as T from 'three';

export const U = {
  time: { value: 0 }, frame: { value: 0 }, sunDir: { value: new T.Vector3(0, 1, 0) }, wind: { value: new T.Vector3(.8, 0, .35) }, gust: { value: .5 },
  rtMap: { value: null }, rtInfo: { value: null }, rtOn: { value: 0 }, rtVP: { value: new T.Matrix4() }, rtEye: { value: new T.Vector3() }, rtSize: { value: new T.Vector2(1, 1) },
  eye: { value: new T.Vector3() }, shadowEye: { value: new T.Vector3() }, trample: { value: new T.Vector3() }, cloud: { value: 0 }, prints: { value: null }, printAt: { value: new T.Vector3() },
};
export const rtRead = /* glsl */`
  uniform float cloud, time; float cn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); vec4 h=fract(sin(vec4(dot(i,vec2(127.1,311.7)),dot(i+vec2(1,0),vec2(127.1,311.7)),dot(i+vec2(0,1),vec2(127.1,311.7)),dot(i+1.,vec2(127.1,311.7))))*43758.5453); return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y); }
  // Clouds drift over the valley. Their edges are soft because the sun is not a point.
  float cloudShade(vec3 p, vec3 s){ if(cloud<.01) return 1.; vec2 q=(p.xz-s.xz/max(s.y,.25)*p.y)*.0085+time*vec2(.011,.005); float n=cn(q)*.55+cn(q*2.1+7.)*.3+cn(q*4.3+3.)*.15; return 1.-cloud*smoothstep(.5,.64,n); }
  uniform sampler2D rtMap, rtInfo; uniform float rtOn, frame; uniform mat4 rtVP; uniform vec3 rtEye, sunDir; uniform vec2 rtSize;
  float ign(vec2 p){ return fract(52.9829189*fract(dot(p+5.588238*mod(frame,64.),vec2(.06711056,.00583715)))); }
  // Four taps weighted by distance agreement. w < 0 means that no history exists here.
  vec4 rtFetch(vec3 p, out float ok){
    ok=0.; vec4 c=rtVP*vec4(p,1.); if(rtOn<.5||c.w<=0.) return vec4(0.); vec2 uv=c.xy/c.w*.5+.5; if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.)))) return vec4(0.);
    float d=distance(p,rtEye); vec2 q=uv*rtSize-.5; ivec2 b=ivec2(floor(q)); vec2 f=q-vec2(b); vec4 s=vec4(0.); float w=1e-4;
    for(int i=0;i<4;i++){ ivec2 o=ivec2(i&1,i>>1), t=clamp(b+o,ivec2(0),ivec2(rtSize)-1); float z=texelFetch(rtInfo,t,0).x;
      float k=(o.x==1?f.x:1.-f.x)*(o.y==1?f.y:1.-f.y)*max(0.,1.-abs(z-d)/(.04*d+.08)); s+=texelFetch(rtMap,t,0)*k; w+=k; }
    ok=smoothstep(.02,.15,w); return s/w;
  }`;

export function patch(material, o = {}) {
  const key = JSON.stringify([o.flora, o.vertexHead, o.vertexBegin, o.vertexNormal, o.map, o.normal, o.defines, o.fragmentHead, o.project, o.sun]);
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, o.uniforms); if (o.defines) s.defines = { ...s.defines, ...o.defines };
    let v = s.vertexShader, f = s.fragmentShader;
    v = 'varying vec3 wP;\n' + (o.vertexHead || '') + '\n' + v;
    if (o.vertexNormal) v = v.replace('#include <beginnormal_vertex>', o.vertexNormal);
    if (o.vertexBegin) v = v.replace('#include <begin_vertex>', o.vertexBegin);
    v = v.replace('#include <project_vertex>', (o.project || '#include <project_vertex>') + '\n wP=(modelMatrix*vec4(transformed,1.)).xyz;');
    f = 'varying vec3 wP;\n' + f.replace('#include <common>', '#include <common>\n' + rtRead + (o.fragmentHead || '') + '\n');
    if (o.map) f = f.replace('#include <map_fragment>', o.map);
    if (o.roughness) f = f.replace('#include <roughnessmap_fragment>', o.roughness);
    if (o.normal) f = f.replace('#include <normal_fragment_maps>', o.normal);
    f = f.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n float rtOk; vec4 rt=rtFetch(wP,rtOk); float sunSeen=mix(1.,rt.a,rtOk*smoothstep(26.,40.,distance(wP,cameraPosition)))*cloudShade(wP,sunDir);' + (o.sun || ''));
    f = f.replace('#include <lights_fragment_begin>', T.ShaderChunk.lights_fragment_begin.replace(/(directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getSunShadow[^;]*;)/, '$1\n directLight.color*=sunSeen;'));
    f = f.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
      { vec3 sky=max(irradiance*RECIPROCAL_PI,vec3(1e-4)); vec3 gi=rt.rgb; 
        ${o.flora ? 'float lean=.72+.28*(inverseTransformDirection(normal,viewMatrix).y);' : 'float lean=clamp(.55+.45*dot(normal,normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition))))*1.02,.5,1.);'}
        irradiance=mix(irradiance*.8,PI*gi*lean,rtOk); radiance*=mix(.7,clamp(dot(gi,vec3(.33))/dot(sky,vec3(.33)),0.,1.),rtOk); ${o.cavity ? `irradiance*=${o.cavity}; radiance*=${o.cavity};` : ''} }`);
    if (o.flora) f = f.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { // Thin tissue: sunlight entering the far side leaves diffused and more saturated.
        float back=saturate(dot(-normal,directLight.direction)*.85+.15); vec3 tint=pow(max(diffuseColor.rgb,vec3(0.)),vec3(.82))*1.12;
        float fwd=pow(saturate(dot(-geometryViewDir,directLight.direction)),4.)*.8;
        reflectedLight.directDiffuse+=directLight.color*tint*RECIPROCAL_PI*thin*back*(1.+fwd);
        reflectedLight.indirectDiffuse+=irradiance*tint*RECIPROCAL_PI*thin*.3; }`);
    // Alpha tells the ray tracing pass which surface it starts from.
    f = f.replace('#include <opaque_fragment>', `gl_FragColor=vec4(min(outgoingLight,vec3(200.)),${o.flora ? '.5' : '1.'});`).replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', '');
    s.vertexShader = v; s.fragmentShader = f;
  };
  return material;
}
