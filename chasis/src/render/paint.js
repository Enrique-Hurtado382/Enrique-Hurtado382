// Pintura del coche: barniz metalizado (MeshPhysicalMaterial) con extras en
// el shader: franjas (Eleanor), daño (chapa raspada/imprimación donde se
// deformó), suciedad y barro en la parte baja según por dónde se conduzca.
import * as THREE from 'three';

const NOISE = /* glsl */ `
float chHash(vec3 p){ p = fract(p*0.3183099+.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float chNoise(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(chHash(i+vec3(0,0,0)),chHash(i+vec3(1,0,0)),f.x),mix(chHash(i+vec3(0,1,0)),chHash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(chHash(i+vec3(0,0,1)),chHash(i+vec3(1,0,1)),f.x),mix(chHash(i+vec3(0,1,1)),chHash(i+vec3(1,1,1)),f.x),f.y),f.z); }
`;

export function paintMaterial(opts) {
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(opts.color),
    metalness: opts.metal ?? 0.6,
    roughness: opts.rough ?? 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.035,
    envMapIntensity: 1.0,
  });
  const u = {
    uDirt: { value: 0 },
    uWet: { value: 0 },
    uDirtColor: { value: new THREE.Color(0x5b4a35) },
    uStripe: { value: new THREE.Color(opts.stripes || '#000000') },
    uStripeOn: { value: opts.stripes ? 1 : 0 },
  };
  m.userData.uniforms = u;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 aRest; attribute float aDmg;
varying vec3 vRest; varying float vDmg; varying vec3 vRestN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vRest = aRest; vDmg = aDmg; vRestN = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uDirt; uniform float uWet; uniform vec3 uDirtColor; uniform vec3 uStripe; uniform float uStripeOn;
varying vec3 vRest; varying float vDmg; varying vec3 vRestN;
${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float chN = chNoise(vRest * 34.0);
float chN2 = chNoise(vRest * 7.0);
if (uStripeOn > 0.5) {
  float ax = abs(vRest.x);
  float s = smoothstep(0.042, 0.046, ax) * (1.0 - smoothstep(0.286, 0.29, ax));
  float topF = clamp(smoothstep(0.25, 0.5, vRestN.y) + smoothstep(0.55, 0.8, abs(vRestN.z)), 0.0, 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, uStripe, s * topF);
}
float chDmg = clamp(vDmg * (0.55 + 0.9 * chN), 0.0, 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.42,0.43,0.45), vec3(0.18,0.16,0.15), chN2), chDmg * 0.9);
float chH = clamp((0.78 - vRest.y) / 0.62, 0.0, 1.0);
float chDirt = clamp(uDirt * chH * 1.35 * (0.55 + 0.7 * chN2) - (1.0 - chH) * 0.2, 0.0, 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb, uDirtColor * (1.0 - uWet * 0.35), chDirt);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.6, chDmg);
roughnessFactor = mix(roughnessFactor, mix(0.95, 0.45, uWet), chDirt);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor = mix(metalnessFactor, 0.75, chDmg * 0.6);
metalnessFactor = mix(metalnessFactor, 0.0, chDirt);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat *= 1.0 - clamp(max(chDmg * 1.3, chDirt * (1.0 - uWet * 0.5)), 0.0, 1.0);
#endif`);
  };
  m.customProgramCacheKey = () => 'chasis-paint';
  return m;
}
