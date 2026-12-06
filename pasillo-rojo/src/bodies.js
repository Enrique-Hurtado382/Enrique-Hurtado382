// Bodies for zombies and the player, built from the CC0 base characters.
//
// Everything about the look is painted in the shader from the bind-pose
// position (T-pose, metres, +Z forward, left arm on +X):
//  - zombie skin, decay, clothes by type, old blood, eyes and mouth
//  - bullet wounds: each wound dents the mesh inwards (depth by weapon),
//    paints a cavity, raw flesh, a blood halo and a drip that grows with time,
//    and big wounds punch holes through which the red inside is seen
//  - amputations: a limb region is discarded (and its bone collapsed), and
//    the same region alone is rendered for the flying piece
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export const MAXW = 20;

const NOISE = /* glsl */ `
float zmHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float zmNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(zmHash(i + vec3(0,0,0)), zmHash(i + vec3(1,0,0)), f.x), mix(zmHash(i + vec3(0,1,0)), zmHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(zmHash(i + vec3(0,0,1)), zmHash(i + vec3(1,0,1)), f.x), mix(zmHash(i + vec3(0,1,1)), zmHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float zmFbm(vec3 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { v += a * zmNoise(p); p *= 2.03; a *= 0.5; } return v; }
`;

/** Bind-pose landmarks measured from the skeleton. */
function measure(skinned) {
  const bones = skinned.skeleton.bones;
  const inv = skinned.skeleton.boneInverses;
  const pos = {};
  bones.forEach((b, i) => {
    const m = new THREE.Matrix4().copy(inv[i]).invert();
    pos[b.name] = new THREE.Vector3().setFromMatrixPosition(m);
  });
  const lm = {
    pos,
    neckY: pos.neck_01.y,
    headY: pos.Head.y,
    shoulderX: pos.upperarm_l.x,
    elbowX: pos.lowerarm_l.x,
    wristX: pos.hand_l.x,
    armY: pos.upperarm_l.y,
    hipY: pos.thigh_l.y,
    kneeY: pos.calf_l.y,
    ankleY: pos.foot_l.y,
    legX: pos.thigh_l.x,
  };
  lm.mouth = new THREE.Vector3(0, lm.headY + 0.025, 0.1);
  lm.headCenter = new THREE.Vector3(0, lm.headY + 0.1, 0.02);
  return lm;
}

const OUTFIT = {
  civilian: 0, gown: 1, riot: 2, hazmat: 3, prisoner: 4, office: 5, burnt: 6, soldier: 7, brute: 8, dress: 9, bloat: 10,
};
export { OUTFIT };

/** Vertex part shared by the zombie and gib materials. */
function patchVertex(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
#define MAXW ${MAXW}
varying vec3 vBind;
uniform vec4 uWA[MAXW];
uniform vec4 uWB[MAXW];
uniform int uWN;
uniform float uFat;
uniform float uJaw;
uniform vec3 uMouth;
uniform vec2 uBoot;
uniform vec2 uThin;
${NOISE}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
vBind = position;
{
  // bloating: belly and a general swelling with boils
  if (uFat > 0.0) {
    float belly = 1.0 - smoothstep(0.0, 0.32, distance(position * vec3(1.0, 0.8, 1.0), vec3(0.0, 1.12 * 0.8, 0.06)));
    float limbs = smoothstep(0.1, 0.9, position.y);
    float boils = smoothstep(0.62, 0.8, zmNoise(position * 22.0)) * 0.012;
    transformed += normal * uFat * (0.018 * limbs + 0.11 * belly + boils * 3.0);
  }
  // gaunt, starved bodies (not the head)
  if (uThin.x > 0.0) {
    float k = smoothstep(0.12, 0.4, position.y) * (1.0 - smoothstep(uThin.y - 0.06, uThin.y, position.y));
    transformed -= normal * uThin.x * k;
  }
  // boots / shoes: a little thicker than bare feet
  if (uBoot.x > 0.0) {
    float b = 1.0 - smoothstep(uBoot.y - 0.04, uBoot.y, position.y);
    transformed += normal * b * uBoot.x;
  }
  // open jaw
  if (uJaw > 0.0) {
    vec3 d = position - uMouth;
    float chin = step(d.y, 0.0) * (1.0 - smoothstep(0.0, 0.075, length(d * vec3(0.9, 1.0, 1.4)))) * step(-0.02, d.z);
    transformed.y -= chin * uJaw * 0.035;
    transformed.z -= chin * uJaw * 0.01;
  }
  // bullet wounds dent the body inwards
  for (int i = 0; i < MAXW; i++) {
    if (i >= uWN) break;
    vec4 a = uWA[i];
    vec4 b = uWB[i];
    float d = distance(position, a.xyz);
    float f = 1.0 - smoothstep(0.0, a.w * 1.25, d);
    float rag = 0.75 + 0.5 * zmNoise(position * 70.0 + b.w);
    transformed -= normal * b.x * f * f * rag;
  }
}`);
}

/** Fragment part: regions, wounds and amputations. `paint` adds the look. */
function patchFragment(shader, paint) {
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
#define MAXW ${MAXW}
varying vec3 vBind;
uniform vec4 uWA[MAXW];
uniform vec4 uWB[MAXW];
uniform int uWN;
uniform float uTime;
uniform vec4 uCutA;   // head, arm L, arm R, (gib level)
uniform vec4 uCutB;   // leg L, leg R, gib mode, gib limb
uniform vec4 uLmA;    // neckY, shoulderX, elbowX, wristX
uniform vec4 uLmB;    // hipY, kneeY, ankleY, armY
uniform vec4 uLmC;    // headY, legX, -, -
uniform float uDither;
uniform float uSeed;
uniform float uHurt;
uniform float uOutfit;
uniform vec3 uSkin;
uniform vec3 uClothA;
uniform vec3 uClothB;
uniform float uDecay;
uniform vec3 uMouthP;
uniform vec3 uHair;
uniform float uHairK;
${NOISE}
bool zRegion(float limb, float level) {
  vec3 p = vBind;
  if (limb < 0.5) return p.y > (uLmA.x + uLmC.x) * 0.5 && abs(p.x) < 0.3;
  if (limb < 1.5) return p.y > uLmB.w - 0.25 && p.x > (level > 1.5 ? uLmA.y + 0.035 : uLmA.z);
  if (limb < 2.5) return p.y > uLmB.w - 0.25 && -p.x > (level > 1.5 ? uLmA.y + 0.035 : uLmA.z);
  if (limb < 3.5) return p.x > 0.0 && p.y < (level > 1.5 ? uLmB.x - 0.08 : uLmB.y);
  return p.x < 0.0 && p.y < (level > 1.5 ? uLmB.x - 0.08 : uLmB.y);
}
float zBayer(vec2 c) {
  vec2 p = mod(floor(c), 4.0);
  float i = p.x + p.y * 4.0;
  // 4x4 ordered dither table
  if (i < 1.0) return 0.0; if (i < 2.0) return 8.0; if (i < 3.0) return 2.0; if (i < 4.0) return 10.0;
  if (i < 5.0) return 12.0; if (i < 6.0) return 4.0; if (i < 7.0) return 14.0; if (i < 8.0) return 6.0;
  if (i < 9.0) return 3.0; if (i < 10.0) return 11.0; if (i < 11.0) return 1.0; if (i < 12.0) return 9.0;
  if (i < 13.0) return 15.0; if (i < 14.0) return 7.0; if (i < 15.0) return 13.0; return 5.0;
}`)
    .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (uDither < 0.99 && (zBayer(gl_FragCoord.xy) + 0.5) / 16.0 > uDither) discard;
if (uCutB.z > 0.5) {
  if (!zRegion(uCutB.w, uCutA.w)) discard;
} else {
  if (uCutA.x > 0.5 && zRegion(0.0, uCutA.x)) discard;
  if (uCutA.y > 0.5 && zRegion(1.0, uCutA.y)) discard;
  if (uCutA.z > 0.5 && zRegion(2.0, uCutA.z)) discard;
  if (uCutB.x > 0.5 && zRegion(3.0, uCutB.x)) discard;
  if (uCutB.y > 0.5 && zRegion(4.0, uCutB.y)) discard;
}
float zWound = 0.0; float zFlesh = 0.0; float zBlood = 0.0; float zEmber = 0.0; float zCloth = 0.0;
for (int i = 0; i < MAXW; i++) {
  if (i >= uWN) break;
  vec4 a = uWA[i];
  vec4 b = uWB[i];
  vec3 dv = vBind - a.xyz;
  float d = length(dv);
  float rag = a.w * (0.78 + 0.45 * zmNoise(vBind * 55.0 + b.w));
  if (b.y > 0.0 && d < rag * b.y) discard;
  zWound = max(zWound, 1.0 - smoothstep(rag * 0.28, rag * 0.55, d));
  zFlesh = max(zFlesh, 1.0 - smoothstep(rag * 0.55, rag * 1.02, d));
  float age = clamp((uTime - b.z) / 7.0, 0.0, 1.0);
  float below = a.y - vBind.y;
  float across = length(dv.xz) + 0.012 * sin(vBind.y * 90.0 + b.w * 7.0);
  float drip = step(0.0, below) * (1.0 - smoothstep(0.02, 0.06 + 0.45 * age, below)) * (1.0 - smoothstep(a.w * 0.25, a.w * 0.6, across));
  float halo = (1.0 - smoothstep(rag * 0.9, rag * (2.0 + b.x * 12.0), d)) * (0.6 + 0.4 * zmNoise(vBind * 30.0 + b.w));
  zBlood = max(zBlood, max(halo, drip));
}`)
    .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 p = vBind;
  ${paint}
  // fresh wounds on top of everything
  vec3 fleshC = mix(vec3(0.42, 0.06, 0.05), vec3(0.62, 0.2, 0.17), zmNoise(vBind * 140.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.26, 0.012, 0.012), clamp(zBlood + uHurt * 0.0, 0.0, 1.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, fleshC, zFlesh);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.0, 0.0), zWound);
  if (!gl_FrontFacing) diffuseColor.rgb = mix(vec3(0.16, 0.01, 0.01), vec3(0.45, 0.07, 0.06), zmNoise(vBind * 90.0));
}`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.93, zCloth);
roughnessFactor = mix(roughnessFactor, 0.22, max(zBlood, zFlesh));
if (!gl_FrontFacing) roughnessFactor = 0.3;`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
// fabric hides the muscle relief of the base body
normal = normalize(mix(normal, nonPerturbedNormal, zCloth * 0.85));`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(1.0, 0.35, 0.05) * zEmber;`);
}

const ZOMBIE_PAINT = /* glsl */ `
  float ax = abs(p.x);
  float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  float shade = clamp(lum / 0.5, 0.7, 1.2);
  bool hand = ax > uLmA.w - 0.01;
  bool arm = ax > uLmA.y - 0.025 && p.y > uLmB.w - 0.22;
  bool head = !arm && p.y > uLmA.x + 0.005 + max(0.0, ax - 0.06) * 1.4;
  bool legs = !arm && p.y < uLmB.x + 0.02;
  bool feet = p.y < uLmB.z + 0.07;
  bool upperArm = arm && ax < uLmA.z + 0.02;
  // decayed skin: grey-green, mottled, bruised, livid hands and shins,
  // dark veins, sunken eye sockets and rot patches
  vec3 skin = mix(vec3(lum), diffuseColor.rgb, 0.1) * uSkin * 0.74;
  skin *= 0.7 + 0.52 * zmFbm(p * 7.0 + uSeed);
  float rot = zmFbm(p * 9.0 + uSeed);
  skin = mix(skin, vec3(0.19, 0.21, 0.12) * shade, smoothstep(0.5, 0.7, rot) * (0.45 + uDecay * 0.55));
  skin = mix(skin, vec3(0.25, 0.12, 0.18) * shade, smoothstep(0.6, 0.76, zmFbm(p * 14.0 + uSeed * 2.0)) * 0.7);
  float livid = max(hand ? 0.8 : 0.0, smoothstep(uLmB.y, uLmB.z, p.y));
  skin = mix(skin, vec3(0.2, 0.11, 0.15) * shade, livid * 0.5);
  float veins = smoothstep(0.04, 0.0, abs(zmNoise(p * 34.0 + uSeed) - 0.5)) * (0.4 + 0.6 * zmNoise(p * 6.0 + uSeed));
  skin = mix(skin, vec3(0.1, 0.12, 0.22), veins * 0.6 * uDecay);
  skin *= 0.82 + 0.18 * zmNoise(p * 70.0 + uSeed);
  vec3 eyeL = vec3(0.032, uLmC.x + 0.075, 0.085);
  vec3 eyeR = vec3(-0.032, uLmC.x + 0.075, 0.085);
  float socket = 1.0 - smoothstep(0.012, 0.038, min(distance(p, eyeL), distance(p, eyeR)));
  skin = mix(skin, vec3(0.05, 0.025, 0.035), socket * 0.9);
  // exposed teeth / gums and torn cheek
  float mouth = 1.0 - smoothstep(0.012, 0.042, length((p - uMouthP) * vec3(0.75, 1.6, 1.0)));
  float cheek = smoothstep(0.66, 0.74, zmFbm(p * 30.0 + uSeed * 9.0)) * step(uLmC.x, p.y);
  vec3 col = skin;
  float o = uOutfit;
  float tn = zmFbm(p * 17.0 + uSeed * 3.0) + uDecay * 0.04;
  float torn = smoothstep(0.665, 0.675, tn);
  float tornEdge = smoothstep(0.62, 0.665, tn) * (1.0 - torn);
  float weave = 0.82 + 0.18 * zmNoise(p * 160.0);
  vec3 cA = uClothA * shade * weave;
  vec3 cB = uClothB * shade * weave;
  bool cloth = false;
  if (o < 0.5 || (o > 4.5 && o < 5.5)) {
    // shirt (office: long sleeves, white, tie) + trousers + shoes;
    // civilian shirts are plain, plaid flannel or striped
    bool sleeve = o > 4.5 ? (arm && !hand) : upperArm;
    float pat = mod(floor(uSeed * 7.0), 3.0);
    vec3 shirt = cA;
    if (o < 0.5 && pat > 0.5 && pat < 1.5) {
      float gx = step(0.5, fract(p.x * 14.0 + 0.25 * step(0.5, fract(p.y * 3.0))));
      float gy = step(0.5, fract(p.y * 14.0));
      shirt = cA * (0.55 + 0.25 * gx + 0.25 * gy) + vec3(0.03) * gx * gy;
      shirt = mix(shirt, shirt * vec3(0.4, 0.4, 0.45), step(0.92, fract(p.x * 14.0)) + step(0.92, fract(p.y * 14.0)));
    } else if (o < 0.5 && pat > 1.5) {
      shirt = mix(cA, cA * 0.45, step(0.62, fract(p.y * 22.0)));
    }
    if ((!arm && !head && !legs) || sleeve) { col = shirt; cloth = true; }
    // collar and sleeve hems
    if (!arm && !head && !legs && p.y > uLmA.x - 0.035) col *= 0.6;
    if (sleeve && o < 0.5 && ax > uLmA.z - 0.02) col *= 0.6;
    if (o > 4.5 && !arm && !head && !legs && abs(p.x) < 0.025 && p.z > 0.05 && p.y > uLmB.x + 0.2) col = vec3(0.12, 0.05, 0.06) * shade;
    if (legs && !feet) { col = cB; cloth = true; }
    if (feet) col = vec3(0.07, 0.06, 0.05) * shade;
  } else if (o < 1.5) {
    // hospital gown, open at the back
    bool gown = (!arm && !head && p.y > uLmB.y + 0.05) || upperArm;
    if (gown && !(p.z < -0.05 && abs(p.x) < 0.06 && p.y > uLmB.x)) { col = cA * (0.9 + 0.1 * step(0.5, fract(p.x * 25.0 + p.y * 25.0))); cloth = true; }
  } else if (o < 2.5) {
    // riot police: navy uniform, black vest, gloves
    if (!head) { col = cA; cloth = true; }
    if (!arm && !head && !legs) col = vec3(0.05, 0.055, 0.06) * shade * (0.9 + 0.1 * step(0.5, fract(p.y * 18.0)));
    if (hand) col = vec3(0.03) * shade;
    if (feet) col = vec3(0.02) * shade;
  } else if (o < 3.5) {
    // hazmat suit
    if (!head) { col = cA * (0.85 + 0.15 * zmNoise(p * 20.0)); cloth = true; }
    if (hand || feet) col = vec3(0.05, 0.06, 0.05) * shade;
  } else if (o < 4.5) {
    // prisoner jumpsuit
    if (!head && !hand) { col = cA; cloth = true; }
    if (feet) col = vec3(0.75) * shade;
  } else if (o < 6.5) {
    // burnt: charred with glowing cracks
    float crack = smoothstep(0.03, 0.0, abs(zmNoise(p * 26.0 + uSeed) - 0.5));
    col = mix(vec3(0.035, 0.028, 0.025), vec3(0.2, 0.08, 0.04), zmFbm(p * 18.0));
    zEmber = crack * (0.5 + 0.5 * sin(uTime * 3.0 + p.y * 20.0)) * 0.9;
    col = mix(col, vec3(1.0, 0.35, 0.05), crack * 0.5);
    if (legs && !feet && zmNoise(p * 8.0) > 0.45) col = vec3(0.05, 0.04, 0.03) * shade;
  } else if (o < 7.5) {
    // soldier: camo, vest, boots
    float n = zmFbm(p * vec3(14.0, 8.0, 14.0) + uSeed);
    vec3 camo = mix(uClothA, uClothB, smoothstep(0.45, 0.48, n));
    camo = mix(camo, vec3(0.08, 0.08, 0.06), smoothstep(0.6, 0.62, zmFbm(p * 21.0 + 7.0)));
    if (!head && !hand) { col = camo * shade; cloth = true; }
    if (!arm && !head && !legs && p.y > uLmB.x + 0.08) col = vec3(0.12, 0.13, 0.1) * shade;
    if (feet) col = vec3(0.04) * shade;
  } else if (o < 8.5) {
    // brute: bare torso, torn trousers
    if (legs && !feet && p.y > uLmB.y - 0.12) { col = cB; cloth = true; }
    col = mix(col, col * vec3(0.7, 0.6, 0.6), smoothstep(0.4, 0.8, zmNoise(p * 9.0)));
  } else if (o < 9.5) {
    // long nightdress
    if ((!arm && !head && p.y > uLmB.y - 0.12) || (arm && ax < uLmA.y + 0.06)) { col = cA * (0.85 + 0.15 * zmNoise(p * 40.0)); cloth = true; }
  } else {
    // bloated: stretched sickly skin, torn trousers
    col = mix(col, vec3(0.45, 0.47, 0.25) * shade, 0.45);
    col = mix(col, vec3(0.55, 0.5, 0.2), smoothstep(0.7, 0.8, zmNoise(p * 22.0)) * 0.7);
    if (legs && !feet) { col = cB; cloth = true; }
  }
  if (cloth) {
    // dirty fabric, frayed dark edges, grime towards the hems
    col *= 0.68 + 0.36 * zmFbm(p * 5.0 + uSeed * 4.0);
    col *= 1.0 - 0.3 * smoothstep(uLmB.y, uLmB.z, p.y);
    col = mix(col, col * 0.4, tornEdge);
    if (torn > 0.5) col = skin;
    else zCloth = 0.75;
  }
  // painted hair, patchy where the scalp was torn
  if (head && uHairK > 0.5) {
    float f = smoothstep(-0.03, 0.07, p.z);
    float line = uLmC.x + mix(0.03, 0.16, f);
    float n = zmNoise(p * 240.0);
    float hairK = smoothstep(line - 0.006, line + 0.004, p.y + n * 0.008);
    if (ax > 0.058 && p.y < uLmC.x + 0.118 && p.z > -0.045) hairK = 0.0;
    hairK *= smoothstep(0.34, 0.4, zmFbm(p * 22.0 + uSeed));
    col = mix(col, uHair * (0.55 + 0.6 * n), hairK);
  }
  // old dried blood: drool streaks from the mouth down the front,
  // spatter, chin and hands
  float below = uLmC.x + 0.03 - p.y;
  float wide = 0.02 + max(below, 0.0) * 0.22;
  float sx = p.x + 0.02 * sin(p.y * 23.0 + uSeed);
  float streak = step(0.0, below) * (1.0 - smoothstep(0.18, 0.5 + 0.2 * zmNoise(vec3(p.x * 25.0, 0.0, uSeed)), below))
    * (1.0 - smoothstep(wide * 0.5, wide, abs(sx))) * step(0.03, p.z)
    * smoothstep(0.35, 0.6, zmNoise(vec3(p.x * 70.0, p.y * 5.0, uSeed)));
  float spat = smoothstep(0.8, 0.84, zmNoise(p * 55.0 + uSeed * 4.0)) * step(uLmB.x, p.y) * step(0.0, p.z);
  float chin = (1.0 - smoothstep(0.0, 0.09, distance(p, uMouthP - vec3(0.0, 0.04, -0.01))));
  float handsB = hand ? smoothstep(0.35, 0.65, zmNoise(p * 20.0 + uSeed)) : 0.0;
  float old = clamp(streak + spat * 0.8 + chin + handsB * 0.9, 0.0, 1.0);
  col = mix(col, vec3(0.17, 0.03, 0.02), old * 0.85);
  col = mix(col, vec3(0.03, 0.0, 0.0), mouth);
  col = mix(col, vec3(0.35, 0.05, 0.05), cheek * 0.8);
  diffuseColor.rgb = col;
`;

const PLAYER_PAINT = /* glsl */ `
  float ax = abs(p.x);
  float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  float shade = clamp(lum / 0.5, 0.72, 1.18);
  float weave = 0.92 + 0.08 * zmNoise(p * 380.0);
  bool hand = ax > uLmA.w - 0.01;
  bool arm = ax > uLmA.y - 0.025 && p.y > uLmB.w - 0.22;
  bool head = !arm && p.y > uLmA.x - 0.005 + max(0.0, ax - 0.06) * 1.4;
  bool legs = !arm && p.y < uLmB.x + 0.03;
  bool feet = p.y < uLmB.z + 0.1;
  vec3 col = diffuseColor.rgb;
  if (!head && !hand) {
    zCloth = 1.0;
    // jacket with sleeves rolled to the forearm
    if (!legs && (!arm || ax < uLmA.w - 0.08)) col = uClothA * shade * weave;
    if (arm && ax > uLmA.z + 0.05 && ax < uLmA.w - 0.08) col = uClothA * 0.75 * shade * weave;
    if (arm && ax >= uLmA.w - 0.08) { col = diffuseColor.rgb; zCloth = 0.0; }
    // vest over the torso
    if (!arm && !legs && p.y > uLmB.x + 0.06 && p.y < uLmA.x - 0.07) {
      col = vec3(0.075, 0.08, 0.07) * shade;
      float molle = step(0.5, fract(p.y * 28.0)) * step(abs(p.x), 0.13) * step(0.06, p.z);
      col *= 1.0 - 0.3 * molle;
    }
    if (legs) col = uClothB * shade * weave * (0.85 + 0.15 * zmNoise(p * 30.0));
    // boots: dark leather, laces on the front, rubber sole
    if (feet) {
      col = vec3(0.05, 0.042, 0.036) * shade * (0.85 + 0.3 * zmNoise(p * 90.0));
      if (p.z > 0.04 && p.y > uLmB.z - 0.01 && abs(fract(p.y * 55.0) - 0.5) < 0.18 && ax > uLmC.y - 0.035 && ax < uLmC.y + 0.035) col = vec3(0.12, 0.11, 0.1);
      if (p.y < 0.03) col = vec3(0.025);
    }
    // belt
    if (!arm && abs(p.y - (uLmB.x + 0.035)) < 0.025) col = vec3(0.1, 0.08, 0.06) * shade;
  }
  if (hand) col = mix(diffuseColor.rgb, vec3(0.06) * shade, smoothstep(uLmA.w + 0.11, uLmA.w + 0.09, ax));
  // short hair painted on the scalp
  if (head && uHairK > 0.5) {
    float f = smoothstep(-0.03, 0.07, p.z);
    float line = uLmC.x + mix(0.03, 0.15, f);
    float n = zmNoise(p * 240.0);
    float hairK = smoothstep(line - 0.006, line + 0.004, p.y + n * 0.008);
    if (ax > 0.058 && p.y < uLmC.x + 0.118 && p.z > -0.045) hairK = 0.0;
    col = mix(col, uHair * (0.65 + 0.55 * n), hairK);
  }
  // dirt and a few dried stains from the outbreak
  col *= 0.84 + 0.22 * zmFbm(p * 6.0 + 3.0);
  col = mix(col, vec3(0.16, 0.03, 0.02), smoothstep(0.7, 0.76, zmFbm(p * 9.0 + 11.0)) * 0.45 * (head ? 0.0 : 1.0));
  diffuseColor.rgb = col;
`;

function bodyUniforms(lm) {
  const u = {
    uWA: { value: Array.from({ length: MAXW }, () => new THREE.Vector4()) },
    uWB: { value: Array.from({ length: MAXW }, () => new THREE.Vector4()) },
    uWN: { value: 0 },
    uTime: { value: 0 },
    uCutA: { value: new THREE.Vector4() },
    uCutB: { value: new THREE.Vector4() },
    uLmA: { value: new THREE.Vector4(lm.neckY, lm.shoulderX, lm.elbowX, lm.wristX) },
    uLmB: { value: new THREE.Vector4(lm.hipY, lm.kneeY, lm.ankleY, lm.armY) },
    uLmC: { value: new THREE.Vector4(lm.headY, lm.legX, 0, 0) },
    uDither: { value: 1 },
    uSeed: { value: Math.random() * 100 },
    uHurt: { value: 0 },
    uOutfit: { value: 0 },
    uSkin: { value: new THREE.Color('#b8c0a8') },
    uClothA: { value: new THREE.Color('#555555') },
    uClothB: { value: new THREE.Color('#333333') },
    uDecay: { value: 0.6 },
    uFat: { value: 0 },
    uJaw: { value: 0 },
    uMouth: { value: lm.mouth.clone() },
    uMouthP: { value: lm.mouth.clone() },
    uHair: { value: new THREE.Color('#2a2520') },
    uHairK: { value: 0 },
    uBoot: { value: new THREE.Vector2(0, lm.ankleY + 0.1) },
    uThin: { value: new THREE.Vector2(0, lm.neckY) },
  };
  return u;
}

function makeZombieMaterial(base, uniforms) {
  const m = base.clone();
  m.side = THREE.DoubleSide;
  m.roughness = 0.75;
  m.emissive = new THREE.Color('#000000');
  m.customProgramCacheKey = () => 'zombie-body';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    patchVertex(shader);
    patchFragment(shader, ZOMBIE_PAINT);
  };
  m.userData.uniforms = uniforms;
  return m;
}

function makePlayerMaterial(base, uniforms) {
  const m = base.clone();
  m.side = THREE.FrontSide;
  m.customProgramCacheKey = () => 'player-body';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    patchVertex(shader);
    patchFragment(shader, PLAYER_PAINT);
  };
  m.userData.uniforms = uniforms;
  return m;
}

function findBones(object) {
  const bones = {};
  object.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  return bones;
}

/** Binds a hair glTF to a body's skeleton. */
function attachHair(model, body, hairGltf) {
  const bones = findBones(model);
  let mesh = null;
  hairGltf.scene.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
  mesh = mesh.clone();
  const skeleton = new THREE.Skeleton(mesh.skeleton.bones.map((b) => bones[b.name]), mesh.skeleton.boneInverses);
  body.parent.add(mesh);
  mesh.position.copy(body.position);
  mesh.quaternion.copy(body.quaternion);
  mesh.scale.copy(body.scale);
  mesh.bind(skeleton, body.bindMatrix);
  mesh.name = 'Hair';
  return mesh;
}

/** Dirty fabric texture shared by skirts (grey, multiplied by the colour). */
let fabricTex = null;
function fabricTexture() {
  if (fabricTex) return fabricTex;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, 256, 128);
  // vertical folds
  for (let x = 0; x < 256; x += 2) { g.fillStyle = `rgba(0,0,0,${0.08 + 0.08 * Math.sin(x * 0.21) ** 2})`; g.fillRect(x, 0, 2, 128); }
  // grime blotches and a dirty hem
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * 256; const y = Math.random() * 128; const r = 3 + Math.random() * 14;
    g.fillStyle = `rgba(40,32,24,${0.05 + Math.random() * 0.12})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const hem = g.createLinearGradient(0, 70, 0, 128);
  hem.addColorStop(0, 'rgba(30,24,18,0)'); hem.addColorStop(1, 'rgba(30,24,18,0.7)');
  g.fillStyle = hem; g.fillRect(0, 0, 256, 128);
  // old blood stains running down
  for (let i = 0; i < 7; i++) {
    const x = Math.random() * 256; const y = Math.random() * 50;
    g.fillStyle = 'rgba(110,8,6,0.55)';
    g.beginPath(); g.ellipse(x, y, 6 + Math.random() * 12, 4 + Math.random() * 8, 0, 0, Math.PI * 2); g.fill();
    g.fillRect(x - 2, y, 3 + Math.random() * 3, 20 + Math.random() * 50);
  }
  fabricTex = new THREE.CanvasTexture(c);
  fabricTex.colorSpace = THREE.SRGBColorSpace;
  fabricTex.wrapS = THREE.RepeatWrapping;
  return fabricTex;
}

/**
 * A skirt (gown or dress) skinned to the pelvis and both thighs, so it
 * follows the legs: the front and back stretch between them as they swing.
 */
function addSkirt(body, lm, look, uniforms) {
  const top = lm.hipY + 0.07;
  const hem = look.outfit === 'dress' ? lm.kneeY - 0.2 : lm.kneeY + 0.02;
  const len = top - hem;
  const rT = 0.165; const rB = look.outfit === 'dress' ? 0.27 : 0.24;
  const geo = new THREE.CylinderGeometry(rT, rB, len, 30, 6, true);
  geo.translate(0, top - len / 2, -0.012);
  const pos = geo.attributes.position;
  const idx = []; const wts = [];
  const bones = body.skeleton.bones;
  const bi = (n) => bones.findIndex((b) => b.name === n);
  const [pelvis, thL, thR] = [bi('pelvis'), bi('thigh_l'), bi('thigh_r')];
  const seed = Math.random() * 10;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i); let y = pos.getY(i); let z = pos.getZ(i) + 0.012;
    const h = THREE.MathUtils.clamp((top - y) / len, 0, 1);
    const a = Math.atan2(z, x);
    // folds, a shallower front-to-back shape and a ragged hem
    const fold = 1 + 0.06 * h * Math.sin(a * 9 + seed);
    x *= fold; z *= fold * 0.78;
    if (h > 0.99) y += (Math.random() - 0.4) * 0.07;
    pos.setXYZ(i, x, y, z - 0.012);
    const side = THREE.MathUtils.smoothstep(x, -0.09, 0.09); // 1 = left (+X)
    const legW = THREE.MathUtils.smoothstep(h, 0, 0.7) * 0.9;
    idx.push(pelvis, thL, thR, 0);
    wts.push(1 - legW, legW * side, legW * (1 - side), 0);
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wts, 4));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: look.clothA ?? '#888', map: fabricTexture(), roughness: 0.95, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDither = uniforms.uDither;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uDither;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (uDither < 0.99 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > uDither) discard;
if (!gl_FrontFacing) diffuseColor.rgb *= 0.35;`);
  };
  mat.customProgramCacheKey = () => 'zombie-skirt';
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = 'Skirt';
  body.parent.add(mesh);
  mesh.position.copy(body.position);
  mesh.quaternion.copy(body.quaternion);
  mesh.scale.copy(body.scale);
  mesh.bind(body.skeleton, body.bindMatrix);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

// limb ids
export const LIMB = { head: 0, armL: 1, armR: 2, legL: 3, legR: 4 };
export const LIMB_BONES = {
  0: { 1: 'Head' },
  1: { 1: 'lowerarm_l', 2: 'upperarm_l' },
  2: { 1: 'lowerarm_r', 2: 'upperarm_r' },
  3: { 1: 'calf_l', 2: 'thigh_l' },
  4: { 1: 'calf_r', 2: 'thigh_r' },
};

export class BodyKit {
  constructor(assets) {
    this.templates = {};
    this.lm = {};
    this.subsets = new Map();
    this.hair = { long: assets.hairLong, buns: assets.hairBuns };
    for (const [kind, gltf] of [['m', assets.male], ['f', assets.female]]) {
      const scene = gltf.scene;
      let body = null;
      scene.traverse((o) => {
        if (!o.isMesh) return;
        if (/Superhero|SuperHero/i.test(o.name)) body = o;
      });
      this.lm[kind] = measure(body);
      this.templates[kind] = scene;
    }
    // a copy of the female template with long hair (zombie women)
    const fh = cloneSkinned(assets.female.scene);
    let fBody = null;
    fh.traverse((o) => { if (o.isMesh && /Superhero/i.test(o.name)) fBody = o; });
    attachHair(fh, fBody, assets.hairLong);
    this.templates.fh = fh;
    this.lm.fh = this.lm.f;
  }

  /** A new zombie body. look = { outfit, skin, clothA, clothB, decay, fat, eyes, hair } */
  zombie(kind, look) {
    const tKey = kind === 'f' && look.hair ? 'fh' : kind;
    const model = cloneSkinned(this.templates[tKey]);
    const lm = this.lm[kind];
    const uniforms = bodyUniforms(lm);
    uniforms.uOutfit.value = OUTFIT[look.outfit] ?? 0;
    uniforms.uSkin.value.set(look.skin ?? '#b8c0a8');
    uniforms.uClothA.value.set(look.clothA ?? '#5a5a5a');
    uniforms.uClothB.value.set(look.clothB ?? '#2c2c2c');
    uniforms.uDecay.value = look.decay ?? 0.6;
    uniforms.uFat.value = look.fat ?? 0;
    uniforms.uHair.value.set(look.hairColor ?? '#2a2520');
    uniforms.uHairK.value = look.paintHair ? 1 : 0;
    uniforms.uBoot.value.x = look.boots ?? 0;
    uniforms.uThin.value.x = look.thin ?? 0;
    let body = null;
    const meshes = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      o.castShadow = true;
      meshes.push(o);
      if (/Superhero|SuperHero/i.test(o.name)) {
        body = o;
        o.material = makeZombieMaterial(o.material, uniforms);
      } else if (/Eyebrows|Face$/.test(o.name)) {
        o.visible = false;
      } else if (/Eyes/.test(o.name)) {
        o.material = new THREE.MeshStandardMaterial({ color: look.eyes ?? '#d8d4b0', emissive: look.eyes ?? '#d8d4b0', emissiveIntensity: look.eyeGlow ?? 0.35, roughness: 0.2 });
      } else if (o.name === 'Hair') {
        o.material = o.material.clone();
        o.material.color.set(look.hairColor ?? '#2a2520');
        o.material.roughness = 0.9;
      }
    });
    if (look.outfit === 'gown' || look.outfit === 'dress') meshes.push(addSkirt(body, lm, look, uniforms));
    return { model, body, meshes, bones: findBones(model), uniforms, lm, kind };
  }

  /** The player's body with outfit colours. */
  player(kind, outfit) {
    const model = cloneSkinned(this.templates[kind]);
    const lm = this.lm[kind];
    const uniforms = bodyUniforms(lm);
    uniforms.uClothA.value.set(outfit.jacket);
    uniforms.uClothB.value.set(outfit.pants);
    uniforms.uHairK.value = kind === 'm' ? 1 : 0;
    uniforms.uHair.value.set(outfit.hair ?? '#2a1a12');
    uniforms.uBoot.value.x = 0.014;
    let body = null;
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      o.castShadow = true;
      if (/Superhero|SuperHero/i.test(o.name)) { body = o; o.material = makePlayerMaterial(o.material, uniforms); }
    });
    if (kind === 'f') {
      const hair = attachHair(model, body, this.hair.buns);
      hair.castShadow = true;
      hair.frustumCulled = false;
      hair.material = hair.material.clone();
      hair.material.color.set(outfit.hair ?? '#2a1a12');
    }
    return { model, body, bones: findBones(model), uniforms, lm, kind };
  }

  /** Triangle subset of a body containing one limb region (for flying pieces). */
  subset(bodyMesh, kind, limb, level) {
    const key = `${kind}-${limb}-${level}`;
    if (this.subsets.has(key)) return this.subsets.get(key);
    const lm = this.lm[kind];
    const geo = bodyMesh.geometry;
    const pos = geo.attributes.position;
    const idx = geo.index;
    const inRegion = (x, y) => {
      if (limb === 0) return y > (lm.neckY + lm.headY) / 2 - 0.03 && Math.abs(x) < 0.3;
      if (limb === 1) return y > lm.armY - 0.25 && x > (level > 1 ? lm.shoulderX + 0.035 : lm.elbowX) - 0.03;
      if (limb === 2) return y > lm.armY - 0.25 && -x > (level > 1 ? lm.shoulderX + 0.035 : lm.elbowX) - 0.03;
      if (limb === 3) return x > -0.02 && y < (level > 1 ? lm.hipY - 0.08 : lm.kneeY) + 0.03;
      return x < 0.02 && y < (level > 1 ? lm.hipY - 0.08 : lm.kneeY) + 0.03;
    };
    const keep = [];
    for (let i = 0; i < idx.count; i += 3) {
      let any = false;
      for (let k = 0; k < 3; k++) {
        const v = idx.getX(i + k);
        if (inRegion(pos.getX(v), pos.getY(v))) { any = true; break; }
      }
      if (any) keep.push(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2));
    }
    const g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(geo.attributes)) g.setAttribute(name, attr);
    g.setIndex(keep);
    this.subsets.set(key, g);
    return g;
  }

  /**
   * A flying piece: copy of the zombie in its current pose, showing only the
   * cut region. Returns { root (pivot at the piece's centre), radius }.
   */
  gib(z, limb, level, center) {
    const src = z.body;
    const model = cloneSkinned(z.model);
    const uniforms = bodyUniforms(src.lm);
    const su = src.uniforms;
    for (const k of ['uOutfit', 'uDecay', 'uSeed', 'uFat', 'uHairK']) uniforms[k].value = su[k].value;
    for (const k of ['uSkin', 'uClothA', 'uClothB', 'uHair', 'uBoot', 'uThin']) uniforms[k].value.copy(su[k].value);
    uniforms.uWN.value = su.uWN.value;
    su.uWA.value.forEach((v, i) => uniforms.uWA.value[i].copy(v));
    su.uWB.value.forEach((v, i) => uniforms.uWB.value[i].copy(v));
    uniforms.uCutB.value.set(0, 0, 1, limb);
    uniforms.uCutA.value.set(0, 0, 0, level);
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      o.castShadow = true;
      if (/Superhero|SuperHero/i.test(o.name)) {
        o.geometry = this.subset(src.body, src.kind, limb, level);
        o.material = makeZombieMaterial(src.body.material, uniforms);
      } else if (limb !== 0) {
        o.visible = false;
      }
    });
    // place: same world transform as the zombie, under a pivot at `center`
    z.model.updateMatrixWorld(true);
    const pivot = new THREE.Group();
    pivot.position.copy(center);
    z.model.matrixWorld.decompose(model.position, model.quaternion, model.scale);
    model.position.sub(center);
    pivot.add(model);
    return { root: pivot, uniforms };
  }
}

/** Converts a world point to a body's bind space, using one bone's skinning. */
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
export function worldToBind(skinned, boneIndex, world, out = new THREE.Vector3()) {
  const bone = skinned.skeleton.bones[boneIndex];
  // world = matrixWorld * bindMatrixInverse * boneWorld * boneInverse * bindMatrix * p
  _m.copy(skinned.matrixWorld).multiply(skinned.bindMatrixInverse).multiply(bone.matrixWorld).multiply(skinned.skeleton.boneInverses[boneIndex]).multiply(skinned.bindMatrix);
  _m2.copy(_m).invert();
  return out.copy(world).applyMatrix4(_m2);
}

/** Bind-space point → world, through one bone. */
export function bindToWorld(skinned, boneIndex, bind, out = new THREE.Vector3()) {
  const bone = skinned.skeleton.bones[boneIndex];
  _m.copy(skinned.matrixWorld).multiply(skinned.bindMatrixInverse).multiply(bone.matrixWorld).multiply(skinned.skeleton.boneInverses[boneIndex]).multiply(skinned.bindMatrix);
  return out.copy(bind).applyMatrix4(_m);
}
