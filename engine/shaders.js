import * as THREE from 'three';

const DUMMY_WETNESS_TEX = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat);
DUMMY_WETNESS_TEX.needsUpdate = true;

const DUMMY_CHAR_TEX = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
DUMMY_CHAR_TEX.needsUpdate = true;

// Shared time uniform updated in O(1) once per frame across all ~300+ surface materials
export const SHARED_SURFACE_TIME = { value: 0.0 };

// Shared stylized blend uniform (1.0 = Splatoon cel-shaded look, 0.0 = pure Unreal PBR look)
export const SHARED_STYLIZED_BLEND = { value: 1.0 };

export function updateSharedSurfaceTime(t) {
  SHARED_SURFACE_TIME.value = t;
}

export function setStylizedShaderBlend(amount) {
  SHARED_STYLIZED_BLEND.value = Math.max(0, Math.min(1, Number(amount) || 0));
}

// Reusable Splatoon 3-band stylized cel-shading + cobalt shadow lift + vinyl specular pop + sunny Fresnel rim
// Uses only Three.js r160 built-in fragment variables (reflectedLight, diffuseColor, normal, vViewPosition).
const SPLATOON_CEL_LIGHTS_CHUNK = `#include <lights_fragment_end>
if (uStylizedBlend > 0.005) {
  float splatAlbedoLuma = max(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)), 0.08);
  float splatDirLuma = dot(reflectedLight.directDiffuse, vec3(0.299, 0.587, 0.114));
  float splatLit = clamp(splatDirLuma / splatAlbedoLuma, 0.0, 2.5);
  float splatBandMid = smoothstep(0.11, 0.22, splatLit);
  float splatBandHi = smoothstep(0.46, 0.60, splatLit);
  float splatTarget = mix(0.10, mix(0.58, 1.12, splatBandHi), splatBandMid);
  float splatRatio = splatLit > 0.002 ? clamp(splatTarget / splatLit, 0.50, 1.50) : 1.0;
  reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, reflectedLight.directDiffuse * splatRatio, 0.68 * uStylizedBlend);

  // Sunny Inkopolis cobalt/periwinkle shadow fill so shaded faces stay colorful & crisp
  float splatShadowMask = 1.0 - smoothstep(0.05, 0.34, splatLit);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.10, 0.18, 0.34) * splatShadowMask * 0.52 * uStylizedBlend;

  // Glossy vinyl/toy-plastic specular highlight pop
  float splatSpecLuma = dot(reflectedLight.directSpecular, vec3(0.299, 0.587, 0.114));
  reflectedLight.directSpecular += reflectedLight.directSpecular * smoothstep(0.10, 0.34, splatSpecLuma) * 0.52 * uStylizedBlend;

  // Crisp stylized Splatoon rim highlight along silhouettes
  vec3 splatViewDir = normalize(vViewPosition);
  float splatNdotV = clamp(dot(normalize(normal), splatViewDir), 0.0, 1.0);
  float splatRim = smoothstep(0.56, 0.88, 1.0 - splatNdotV) * (0.28 + 0.72 * smoothstep(0.06, 0.48, splatLit));
  vec3 splatRimCol = mix(vec3(0.38, 0.90, 1.0), vec3(1.0, 0.97, 0.78), smoothstep(0.18, 0.56, splatLit));
  reflectedLight.indirectSpecular += splatRimCol * splatRim * 0.22 * uStylizedBlend;
}`;

export function applySplatoonToonShader(material) {
  if (!material || !material.isMeshStandardMaterial || material.isMeshPhysicalMaterial || material.transparent) {
    return material;
  }
  if (material.userData?.splatoonStyled || material.userData?.physicsUniforms) return material;
  if (material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return material;
  material.userData = material.userData || {};
  material.userData.splatoonStyled = true;
  material.customProgramCacheKey = () => 'splatoon-toon-v2';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uStylizedBlend = SHARED_STYLIZED_BLEND;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uStylizedBlend;')
      .replace('#include <lights_fragment_end>', SPLATOON_CEL_LIGHTS_CHUNK);
  };
  material.needsUpdate = true;
  return material;
}

export function applySplatoonStyleToObject(root) {
  if (!root || typeof root.traverse !== 'function') return;
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    if (Array.isArray(obj.material)) {
      for (let i = 0; i < obj.material.length; i++) {
        applySplatoonToonShader(obj.material[i]);
      }
    } else {
      applySplatoonToonShader(obj.material);
    }
  });
}

export function applySurfacePhysicsShader(material, options = {}) {
  const isFurniture = Boolean(options.isFurniture);
  const uniforms = options.sharedUniforms ?? {
    uWetness: { value: options.wetness ?? 0.0 },
    uWetnessMap: { value: options.wetnessMap ?? DUMMY_WETNESS_TEX },
    uUseWetnessMap: { value: options.wetnessMap ? 1.0 : 0.0 },
    uWallFloodHeight: { value: 0.0 },
    uSootLevel: { value: options.soot ?? 0.0 },
    uBurnAmount: { value: options.burn ?? 0.0 },
    uEmberGlow: { value: options.ember ?? 0.0 },
    uDamage: { value: options.damage ?? 0.0 },
    uStress: { value: options.stress ?? 0.0 },
    uFloorBaseY: { value: options.floorBaseY ?? 0.0 },
    uCeilingHeight: { value: options.ceilingHeight ?? 2.8 },
    uHouseOrigin: { value: new THREE.Vector2(options.offsetX ?? 0.0, options.offsetZ ?? 0.0) },
    uWetnessSize: { value: new THREE.Vector2(options.wetnessWidth ?? 8.2, options.wetnessDepth ?? 5.8) },
    uCharMap: { value: options.charMap ?? DUMMY_CHAR_TEX },
    uUseCharMap: { value: options.charMap ? 1.0 : 0.0 },
    uBelowCharMap: { value: options.belowCharMap ?? DUMMY_CHAR_TEX },
    uUseBelowCharMap: { value: options.belowCharMap ? 1.0 : 0.0 },
    uCharSize: { value: new THREE.Vector2(options.charWidth ?? 8.4, options.charDepth ?? 6.0) },
    uSurfaceType: { value: options.surfaceType ?? (isFurniture ? 1.0 : 0.0) },
    uTime: SHARED_SURFACE_TIME
  };

  material.userData.physicsUniforms = uniforms;
  material.customProgramCacheKey = () => (isFurniture ? 'surface-physics-furn-v3' : 'surface-physics-arch-v3');

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.uStylizedBlend = SHARED_STYLIZED_BLEND;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vWorldPos;
         varying vec3 vSamplePos;
         varying vec3 vWorldNormal;
         varying vec3 vSampleNormal;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vSamplePos = ${isFurniture ? 'position' : 'vWorldPos'};
         vWorldNormal = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz);
         vSampleNormal = normalize(${isFurniture ? 'objectNormal' : 'vWorldNormal'});`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWetness;
         uniform sampler2D uWetnessMap;
         uniform float uUseWetnessMap;
         uniform float uWallFloodHeight;
         uniform float uSootLevel;
         uniform float uBurnAmount;
         uniform float uEmberGlow;
         uniform float uDamage;
         uniform float uStress;
         uniform float uFloorBaseY;
         uniform float uCeilingHeight;
         uniform vec2 uHouseOrigin;
         uniform vec2 uWetnessSize;
         uniform sampler2D uCharMap;
         uniform float uUseCharMap;
         uniform sampler2D uBelowCharMap;
         uniform float uUseBelowCharMap;
         uniform vec2 uCharSize;
         uniform float uSurfaceType;
         uniform float uTime;
         uniform float uStylizedBlend;
         varying vec3 vWorldPos;
         varying vec3 vSamplePos;
         varying vec3 vWorldNormal;
         varying vec3 vSampleNormal;

         float hash31(vec3 p) {
           p = fract(p * 0.1031);
           p += dot(p, p.yzx + 33.33);
           return fract((p.x + p.y) * p.z);
         }
         vec2 hash22(vec2 p) {
           vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
           p3 += dot(p3, p3.yzx + 33.33);
           return fract((p3.xx + p3.yz) * p3.zy);
         }
         float noise3D(vec3 p) {
           vec3 i = floor(p);
           vec3 f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x),
                 mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
                 mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z
           );
         }
         float fbm3D(vec3 p) {
           float v = 0.0;
           float a = 0.52;
           v += a * noise3D(p);
           p = p * 2.07 + vec3(13.7, 7.3, 19.1);
           a *= 0.5;
           v += a * noise3D(p);
           p = p * 2.09 + vec3(5.9, 17.4, 3.1);
           a *= 0.5;
           v += a * noise3D(p);
           return v;
         }
         // Fast dominant-plane 2D Voronoi returning vec3(edgeDist, cellId, centerDist) for alligator char scales & blisters
         vec3 voronoiChar(vec2 p) {
           vec2 n = floor(p);
           vec2 f = fract(p);
           float md1 = 8.0;
           float md2 = 8.0;
           vec2 bestCell = vec2(0.0);
           for (int j = -1; j <= 1; j++) {
             for (int i = -1; i <= 1; i++) {
               vec2 g = vec2(float(i), float(j));
               vec2 o = hash22(n + g);
               vec2 r = g + o - f;
               float d = dot(r, r);
               if (d < md1) {
                 md2 = md1;
                 md1 = d;
                 bestCell = n + g;
               } else if (d < md2) {
                 md2 = d;
               }
             }
           }
           float f1 = sqrt(md1);
           float f2 = sqrt(md2);
           float edgeDist = f2 - f1;
           float cellId = hash22(bestCell).x;
           return vec3(edgeDist, cellId, f1);
         }
         // Physically based blackbody color ramp for smoldering cherry-red -> orange -> white-hot amber fissures
         vec3 emberBlackbody(float t) {
           vec3 cherry = vec3(0.45, 0.025, 0.004);
           vec3 orange = vec3(1.45, 0.28, 0.018);
           vec3 gold   = vec3(2.85, 1.32, 0.30);
           vec3 c = mix(cherry, orange, smoothstep(0.0, 0.55, t));
           return mix(c, gold, smoothstep(0.55, 1.0, t));
         }
         // Realistic sharp hairline concrete fracture field (tight Voronoi edges localized to damaged patches)
         float structuralCrackField(vec3 wp, float dmg, float stress) {
           float totalLoad = clamp(max(dmg, stress * 0.65), 0.0, 1.0);
           if (totalLoad < 0.06) return 0.0;
           // Localize cracking into organic damage patches instead of zebra-striping the whole wall
           float patchMask = smoothstep(mix(0.68, 0.24, totalLoad), 0.86, fbm3D(wp * 0.75 + vec3(2.3, 1.1, 4.7)));
           if (patchMask < 0.01) return 0.0;
           vec2 pUv = vec2(wp.x + wp.z, wp.y);
           vec2 jWarp = vec2(noise3D(wp * 6.5) - 0.5, noise3D(wp * 6.5 + vec3(5.2, 1.7, 3.1)) - 0.5) * 0.22;
           vec3 v1 = voronoiChar(pUv * 1.45 + jWarp);
           vec3 v2 = voronoiChar(pUv * 3.4 + jWarp * 1.6 + vec2(4.1, 2.7));
           float w1 = mix(0.012, 0.042, totalLoad);
           float w2 = mix(0.008, 0.028, dmg);
           float c1 = 1.0 - smoothstep(0.002, w1, v1.x);
           float c2 = (1.0 - smoothstep(0.002, w2, v2.x)) * smoothstep(0.25, 0.85, totalLoad);
           return clamp(max(c1, c2 * 0.7) * patchMask, 0.0, 1.0);
         }
         float computeSurfaceWetness(vec3 wp, float n) {
           float w = uWetness;
           if (uUseWetnessMap > 0.5) {
             vec2 localXZ = wp.xz - uHouseOrigin;
             vec2 wetUv = (localXZ + uWetnessSize * 0.5) / uWetnessSize;
             if (wetUv.x >= 0.0 && wetUv.x <= 1.0 && wetUv.y >= 0.0 && wetUv.y <= 1.0) {
               float mapW = texture2D(uWetnessMap, wetUv).r;
               w = max(w, smoothstep(0.03, 0.55, mapW));
             }
           }
           if (uWallFloodHeight > 0.002) {
             float hAboveFloor = wp.y - uFloorBaseY;
             float waterline = uWallFloodHeight + 0.09 + (n - 0.5) * 0.06;
             float floodW = (1.0 - smoothstep(waterline - 0.10, waterline + 0.04, hAboveFloor)) * smoothstep(-0.15, 0.0, hAboveFloor);
             w = max(w, floodW * 0.92);
           }
           return clamp(w * (0.82 + 0.18 * n), 0.0, 1.0);
         }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Sample spatial dynamic char/heat/soot/ceiling-jet maps (O(1), zero procedural cost on untouched houses)
         vec3 wNorm = normalize(vWorldNormal);
         vec2 charLocalXZ = vWorldPos.xz - uHouseOrigin;
         vec2 charUv = clamp((charLocalXZ + uCharSize * 0.5) / uCharSize, vec2(0.001), vec2(0.999));
         vec4 charMapVal = uUseCharMap > 0.5 ? texture2D(uCharMap, charUv) : vec4(0.0);
         vec4 belowCharVal = (uUseBelowCharMap > 0.5 && wNorm.y < -0.25) ? texture2D(uBelowCharMap, charUv) : vec4(0.0);
         float mapAny = charMapVal.r + charMapVal.g + charMapVal.b + charMapVal.a + belowCharVal.g + belowCharVal.b + belowCharVal.a;

         // Compute shared surface physics fields ONCE per pixel (reused in normal/roughness/emissive)
         float surfActive = uSootLevel + uWetness + uUseWetnessMap + uWallFloodHeight + uBurnAmount + uEmberGlow + uDamage + uStress + mapAny;
         float surfN = surfActive > 0.004 ? noise3D(vSamplePos * 6.5) : 0.5;
         float surfWet = (uWetness > 0.004 || uUseWetnessMap > 0.5 || uWallFloodHeight > 0.002)
           ? computeSurfaceWetness(vWorldPos, surfN)
           : 0.0;
         float surfCrack = (uDamage > 0.04 || uStress > 0.055)
           ? structuralCrackField(vSamplePos, uDamage, uStress)
           : 0.0;

         // Persistent & dynamic charring state reused in roughness, normal relief, and emissive fissures
         float surfChar = 0.0;
         float surfCharHeight = 0.0;
         float surfCharFissure = 0.0;
         float surfCharCell = 0.5;
         float surfCharHeat = uEmberGlow;
         float surfAshMask = 0.0;

         float relH = clamp((vWorldPos.y - uFloorBaseY) / uCeilingHeight, 0.0, 1.0);
         float isVertical = 1.0 - smoothstep(0.35, 0.65, abs(wNorm.y));
         float isCeilingUnderside = smoothstep(0.25, 0.60, -wNorm.y);
         float isFloorTop = smoothstep(0.25, 0.60, wNorm.y);

         // Detect exterior wall face vs interior wall face for realistic window-venting soot brows & heat bleed-through
         float isExteriorFace = 0.0;
         ${isFurniture ? '' : `
         if (isVertical > 0.25) {
           float radLen = length(charLocalXZ);
           if (radLen > 0.5) {
             isExteriorFace = smoothstep(0.15, 0.55, dot(normalize(wNorm.xz + vec2(1e-5)), charLocalXZ / radLen));
           }
         }
         `}

         // 1. Feathery turbulent soot deposition (airborne floorSoot + persistent baked-on wall/ceiling soot plumes)
         float persistentSoot = max(charMapVal.b, belowCharVal.b * isCeilingUnderside);
         if (uSootLevel > 0.004 || persistentSoot > 0.004) {
           vec3 sootCoord = vec3(vSamplePos.x * 2.4, vSamplePos.y * (isVertical > 0.5 ? 0.85 : 2.4), vSamplePos.z * 2.4);
           float sootPlumeN = fbm3D(sootCoord);
           float streakN = noise3D(vec3(vSamplePos.x * 8.2, vSamplePos.y * 2.1, vSamplePos.z * 8.2));
           float verticalRamp = smoothstep(0.18, 0.96, relH + (sootPlumeN - 0.5) * 0.42);
           float airSoot = uSootLevel * mix(0.22, 1.0, verticalRamp) * (0.55 + 0.45 * sootPlumeN);
           float bakedSoot = persistentSoot * mix(0.45, 1.05, isCeilingUnderside > 0.5 ? 1.0 : verticalRamp) * (0.60 + 0.40 * streakN);
           // Exterior walls get concentrated rising soot-lick "brows" above window openings, muted lower down
           float extSootMult = mix(1.0, mix(0.22, 0.88, smoothstep(0.42, 0.88, relH + (sootPlumeN - 0.5) * 0.25)), isExteriorFace);
           float sootMask = clamp(max(airSoot, bakedSoot) * extSootMult, 0.0, 0.92);
           // Realistic warm-umber thin soot edge transitioning into dark velvety carbon soot
           vec3 thinSootCol = vec3(0.11, 0.088, 0.072);
           vec3 deepSootCol = vec3(0.032, 0.030, 0.034);
           vec3 sootCol = mix(thinSootCol, deepSootCol, smoothstep(0.12, 0.65, sootMask));
           diffuseColor.rgb = mix(diffuseColor.rgb, sootCol, sootMask);
         }

         // 2. Dynamic multi-zone procedural charring (pyrolysis halo -> alligator scales -> calcined ash -> blistering)
         float spatialChar = 0.0;
         float spatialHeat = 0.0;
         if (mapAny > 0.004) {
           float floorFootprint = charMapVal.r;
           float wallPlume = max(
             floorFootprint * smoothstep(0.0, 0.25, 1.0 - relH * 0.45),
             charMapVal.a * smoothstep(0.20, 0.95, relH)
           );
           float archChar = isCeilingUnderside > 0.5
             ? belowCharVal.a
             : (isFloorTop > 0.5 ? floorFootprint : wallPlume);
           // Exterior face chars strongly from high heat/venting above windows & blasts, subtly through intact lower masonry
           float extCharMult = mix(1.0, mix(0.28, 0.82, smoothstep(0.48, 0.92, relH)), isExteriorFace);
           spatialChar = archChar * extCharMult;
           float rawHeat = isCeilingUnderside > 0.5 ? belowCharVal.g : charMapVal.g;
           spatialHeat = rawHeat * mix(1.0, 0.45 + 0.45 * smoothstep(0.45, 0.9, relH), isExteriorFace);
         }

         float rawBurn = max(uBurnAmount * mix(1.0, mix(0.55, 0.92, smoothstep(0.35, 0.85, relH)), isExteriorFace), spatialChar);
         surfCharHeat = clamp(max(uEmberGlow * mix(1.0, 0.65, isExteriorFace), spatialHeat), 0.0, 1.0);

         if (rawBurn > 0.008) {
           // Organic flame-licked domain-warped FBM breakup (stretched vertically on walls like buoyant flame tongues)
           vec3 burnCoord = vec3(
             vSamplePos.x * 2.25,
             vSamplePos.y * (isVertical > 0.5 ? 0.95 : 2.25),
             vSamplePos.z * 2.25
           );
           float macroWarp = fbm3D(burnCoord);
           float microGrit = noise3D(vSamplePos * 19.5);
           float flameEdge = rawBurn * 1.24 + (macroWarp - 0.46) * 0.52 + (surfN - 0.5) * 0.18;
           float charProgress = clamp(flameEdge, 0.0, 1.0);
           surfChar = smoothstep(0.16, 0.84, charProgress);

           // Dominant-axis 2D Voronoi for authentic alligatoring (elongated along wood grain for timber, polygonal for plaster)
           vec3 an = abs(vSampleNormal);
           vec2 planarUv = an.y > 0.6
             ? vSamplePos.xz
             : (an.x > 0.6 ? vSamplePos.zy : vSamplePos.xy);
           float isWoodSurf = (uSurfaceType > 0.5 && uSurfaceType < 1.5) ? 1.0 : 0.0;
           float isConcreteSurf = (uSurfaceType > 1.5 && uSurfaceType < 2.5) ? 1.0 : 0.0;
           float isSoftSurf = (uSurfaceType > 2.5) ? 1.0 : 0.0;

           // Scale & aspect ratio tailored per material class
           vec2 cellScale = isWoodSurf > 0.5
             ? vec2(11.5, 22.0)
             : (isSoftSurf > 0.5 ? vec2(15.0, 15.0) : (isConcreteSurf > 0.5 ? vec2(7.5, 7.5) : vec2(9.2, 11.4)));
           vec2 cellWarp = vec2(macroWarp - 0.5, surfN - 0.5) * 1.15;
           vec3 vor = voronoiChar(planarUv * cellScale + cellWarp);
           float edgeDist = vor.x;
           float cellId = vor.y;
           float centerDist = vor.z;
           surfCharCell = cellId;

           // Deep fissures widen progressively as char deepens
           float fissureW = mix(0.055, 0.165, surfChar) * (0.85 + 0.35 * isWoodSurf);
           float fissureMask = (1.0 - smoothstep(0.01, fissureW, edgeDist)) * smoothstep(0.14, 0.58, charProgress);
           surfCharFissure = fissureMask;

           // Raised domed alligator plates + scorch-zone blistering/peeling heightfield for tactile normal relief
           float plateDome = smoothstep(0.0, fissureW * 1.35, edgeDist) * (0.72 + 0.28 * cellId) * (1.0 - centerDist * 0.32);
           float blisterBand = smoothstep(0.08, 0.32, charProgress) * (1.0 - smoothstep(0.45, 0.82, charProgress));
           float blisterBump = (1.0 - smoothstep(0.0, 0.42, centerDist)) * blisterBand * (1.0 - isWoodSurf * 0.55);
           surfCharHeight = (plateDome * surfChar * 0.85 + blisterBump * 0.48 + microGrit * 0.18 * surfChar) - fissureMask * 0.65;

           // Zone A: Thermal pyrolysis / toasted amber-umber scorch halo ahead of black carbon front
           float scorchBand = smoothstep(0.04, 0.36, charProgress) * (1.0 - smoothstep(0.44, 0.78, charProgress));
           vec3 warmToast = mix(diffuseColor.rgb * vec3(0.52, 0.30, 0.15), vec3(0.17, 0.082, 0.036), 0.55);
           diffuseColor.rgb = mix(diffuseColor.rgb, warmToast, scorchBand * 0.82);

           // Zone B: Plaster/paint peeling & calcined spalled substrate exposure on walls & concrete
           float spallPatch = 0.0;
           if (isWoodSurf < 0.5 && isSoftSurf < 0.5) {
             spallPatch = smoothstep(0.56, 0.78, cellId) * smoothstep(0.28, 0.72, charProgress) * smoothstep(0.08, 0.24, edgeDist);
             vec3 rawSubstrate = mix(vec3(0.24, 0.215, 0.195), vec3(0.14, 0.13, 0.125), surfChar) * (0.78 + 0.42 * microGrit);
             diffuseColor.rgb = mix(diffuseColor.rgb, rawSubstrate, spallPatch * 0.62);
           }

           // Zone C: Multi-toned carbonized charcoal scales + pitch-black recessed fissures (micro-AO)
           vec3 scaleDark = vec3(0.022, 0.020, 0.020);
           vec3 scaleGraphite = isWoodSurf > 0.5
             ? vec3(0.072, 0.064, 0.058)
             : vec3(0.062, 0.058, 0.056);
           vec3 carbonCol = mix(scaleDark, scaleGraphite, clamp(cellId * 0.68 + microGrit * 0.38, 0.0, 1.0));
           // Darken deep crevices strongly for crisp alligator scale readability
           carbonCol = mix(carbonCol, vec3(0.008, 0.007, 0.007), fissureMask * 0.90);
           float carbonBlend = smoothstep(0.22, 0.74, charProgress) * (1.0 - spallPatch * 0.42);
           diffuseColor.rgb = mix(diffuseColor.rgb, carbonCol, carbonBlend);

           // Zone D: Calcined pale-gray ash flecks & flaky burnt crust at heavy burn (washed away when wet!)
           float ashDrive = smoothstep(0.52, 0.96, charProgress) * (0.55 + 0.45 * isFloorTop + 0.25 * isSoftSurf);
           float ashPattern = smoothstep(0.54, 0.86, cellId * 0.6 + microGrit * 0.55) * (1.0 - fissureMask * 0.75);
           surfAshMask = clamp(ashDrive * ashPattern * (1.0 - surfWet * 0.82), 0.0, 0.78);
           vec3 ashCol = mix(vec3(0.26, 0.245, 0.235), vec3(0.40, 0.375, 0.355), microGrit);
           diffuseColor.rgb = mix(diffuseColor.rgb, ashCol, surfAshMask * 0.62);
         }

         // Localized porous wetness darkening (+ Splatoon aqua-ink sheen only in stylized mode)
         if (surfWet > 0.004) {
           float porosity = mix(0.38, 0.12, metalness);
           porosity = mix(porosity, 0.36, surfChar);
           diffuseColor.rgb *= (1.0 - porosity * surfWet);
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.74, 0.96), surfWet * (1.0 - surfChar * 0.55) * 0.32 * uStylizedBlend);
         }

         // Unreal Photoreal Mode: base-of-wall ground grime/moisture, subtle stucco grain & weathered plaster micro-staining
         float surfStucco = 0.0;
         if (uStylizedBlend < 0.5) {
           float photoAmt = 1.0 - uStylizedBlend * 2.0;
           float wallVertMask = 1.0 - abs(vWorldNormal.y);
           float baseGrime = smoothstep(1.05, -0.05, vWorldPos.y) * wallVertMask * (0.55 + 0.45 * surfN);
           diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.42, 0.40, 0.35), baseGrime * 0.65 * photoAmt);
           float weatherStain = smoothstep(0.36, 0.80, fbm3D(vWorldPos * 0.85));
           // Subtle vertical rain-streak darkening on exterior concrete/stucco walls
           float rainStreak = smoothstep(0.42, 0.82, fbm3D(vec3(vWorldPos.x * 2.6, vWorldPos.y * 0.35, vWorldPos.z * 2.6)));
           diffuseColor.rgb *= mix(1.0, 0.82, weatherStain * 0.48 * photoAmt);
           diffuseColor.rgb *= mix(1.0, 0.88, rainStreak * wallVertMask * 0.42 * photoAmt);
           surfStucco = noise3D(vWorldPos * 26.0) * 0.65 + noise3D(vWorldPos * 62.0) * 0.35;
           diffuseColor.rgb *= mix(1.0, 0.94 + surfStucco * 0.12, wallVertMask * photoAmt);
         }

         // Progressive structural fracture cracks & plaster/masonry spalling
         if (surfCrack > 0.01) {
           float spallHalo = smoothstep(0.05, 0.45, surfCrack) * clamp(uDamage * 1.15 + uStress * 0.35, 0.0, 1.0);
           vec3 spallCol = mix(vec3(0.36, 0.35, 0.34), vec3(0.14, 0.13, 0.125), surfChar * 0.72) * (0.8 + 0.35 * surfN);
           diffuseColor.rgb = mix(diffuseColor.rgb, spallCol, spallHalo * 0.55);
           float deepFissure = smoothstep(0.45, 0.92, surfCrack);
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.025, 0.023, 0.026), deepFissure * 0.92);
         }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         if (surfChar > 0.01 || surfCrack > 0.01) {
           // Raised carbonized graphite/charcoal scale crowns have subtle satiny luster (0.64-0.78) catching firelight,
           // while deep char crevices and powdery ash stay ultra-matte (0.94-0.98)
           float scaleRough = mix(0.64, 0.80, surfCharCell);
           float charRough = mix(scaleRough, 0.97, clamp(max(surfCharFissure, surfAshMask * 1.15), 0.0, 1.0));
           roughnessFactor = mix(roughnessFactor, charRough, clamp(surfChar, 0.0, 1.0));
           if (surfCrack > 0.01) {
             roughnessFactor = mix(roughnessFactor, 0.96, clamp(surfCrack, 0.0, 1.0));
           }
         }
         if (surfWet > 0.004) {
           // Wet charred charcoal gleams darkly under moonlight and firelight
           float wetTargetRough = mix(0.075, 0.14, surfChar * 0.7);
           roughnessFactor = mix(roughnessFactor, wetTargetRough, surfWet);
         } else if (uStylizedBlend < 0.5) {
           // Subtle masonry/plaster micro-roughness breakup in Photoreal mode so walls never look flat plastic
           float photoAmtR = 1.0 - uStylizedBlend * 2.0;
           roughnessFactor = clamp(roughnessFactor + (surfStucco - 0.5) * 0.18 * photoAmtR, 0.45, 0.96);
         }`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         // Flatten micro-bump under pooled water film for glossy puddle reflections
         if (surfWet > 0.05) {
           normal = normalize(mix(normal, nonPerturbedNormal, surfWet * 0.65));
         }
         // Tactile screen-space stucco/concrete micro-grain normal relief in Photoreal mode
         if (uStylizedBlend < 0.5 && surfWet < 0.25) {
           float photoAmtN = (1.0 - uStylizedBlend * 2.0) * (1.0 - abs(vWorldNormal.y));
           vec2 stuccoGrad = clamp(vec2(dFdx(surfStucco), dFdy(surfStucco)), vec2(-0.18), vec2(0.18));
           normal = normalize(normal + vec3(stuccoGrad, 0.0) * 1.15 * photoAmtN);
         }
         // Tactile screen-space micro-relief for alligator char scales, paint blisters, and recessed char fissures
         vec2 charGrad = clamp(vec2(dFdx(surfCharHeight), dFdy(surfCharHeight)), vec2(-0.35), vec2(0.35));
         if (surfChar > 0.02) {
           float reliefGain = mix(2.35, 1.25, surfWet * 0.75) * smoothstep(0.02, 0.32, surfChar);
           normal = normalize(normal + vec3(charGrad, 0.0) * reliefGain);
         }
         // Screen-space beveled normal perturbation along deep structural cracks
         if (uDamage > 0.04 || uStress > 0.055) {
           float cDx = dFdx(surfCrack);
           float cDy = dFdy(surfCrack);
           if (surfCrack > 0.03) {
             normal = normalize(normal + vec3(cDx, cDy, 0.0) * 1.85);
           }
         }`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         if (surfCharHeat > 0.008 || (surfCrack > 0.01 && surfChar > 0.08)) {
           // Buoyant rising draft wave + slow organic breathing pulse across smoldering fissures
           float draftWave = noise3D(vSamplePos * 3.6 + vec3(0.0, -uTime * 0.72, uTime * 0.24));
           float fineFlicker = 0.72 + 0.28 * sin(uTime * 6.8 + surfCharCell * 19.0 + draftWave * 6.283);
           float quench = 1.0 - surfWet * 0.94;

           // Embers anchor deep inside alligatoring char fissures & active creeping pyrolysis edges
           float microEmberN = noise3D(vSamplePos * 16.5 + vec3(0.0, -uTime * 0.18, 0.0));
           float fissureEmber = max(surfCharFissure * 1.15, smoothstep(0.56, 0.84, microEmberN) * surfChar * 0.62);
           float activeRim = smoothstep(0.14, 0.42, surfChar) * (1.0 - smoothstep(0.52, 0.88, surfChar)) * smoothstep(0.46, 0.78, draftWave);
           float emberIntensity = clamp((fissureEmber + activeRim * 0.55) * surfCharHeat * (0.58 + 0.65 * draftWave), 0.0, 1.0);

           vec3 emberCol = emberBlackbody(emberIntensity) * emberIntensity * fineFlicker * 2.55 * quench;

           // Deep structural cracks glow incandescent when heated by compartment fire
           float hotCrack = surfCrack * clamp(surfCharHeat * 0.92 + surfChar * 0.35, 0.0, 1.0) * (0.65 + 0.35 * draftWave);
           emberCol += emberBlackbody(clamp(hotCrack * 1.15, 0.0, 1.0)) * hotCrack * fineFlicker * 1.9 * quench;

           totalEmissiveRadiance += emberCol;
         }`
      )
      .replace(
        '#include <lights_fragment_end>',
        SPLATOON_CEL_LIGHTS_CHUNK
      );
  };

  material.needsUpdate = true;
  return uniforms;
}

const NOISE_2D_GLSL = `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise2D(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm2D(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * noise2D(p);
      p = p * 2.05 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }
`;

export function createSkyDomeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uFireHaze: { value: 0.0 },
      uStormDarken: { value: 0.0 },
      uLightning: { value: 0.0 }
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uFireHaze;
      uniform float uStormDarken;
      uniform float uLightning;
      varying vec3 vDir;
      ${NOISE_2D_GLSL}

      void main() {
        vec3 d = normalize(vDir);
        float elev = clamp(d.y, 0.0, 1.0);

        // Iconic sun-drenched Splatoon Inkopolis summer sky: electric azure zenith -> turquoise mid-sky -> sunny aqua-cream horizon
        vec3 zenithDay = vec3(0.06, 0.48, 0.96);
        vec3 midDay = vec3(0.18, 0.78, 0.99);
        vec3 horizonDay = vec3(0.76, 0.96, 1.0);

        // Dramatic Splatfest-style electric violet/indigo storm sky during disasters
        vec3 zenithStorm = vec3(0.12, 0.10, 0.34);
        vec3 midStorm = vec3(0.22, 0.16, 0.46);
        vec3 horizonStorm = vec3(0.32, 0.28, 0.56);

        vec3 zenithCol = mix(zenithDay, zenithStorm, uStormDarken);
        vec3 midCol = mix(midDay, midStorm, uStormDarken);
        vec3 horizonCol = mix(horizonDay, horizonStorm, uStormDarken);

        vec3 sky = mix(horizonCol, midCol, smoothstep(0.0, 0.28, elev));
        sky = mix(sky, zenithCol, smoothstep(0.24, 0.85, elev));

        // Stylized chunky cel-shaded cumulus clouds (crisp sunlit cream tops + periwinkle shadow bases)
        if (d.y > 0.015) {
          vec2 cloudUv = d.xz / (d.y + 0.24) * 1.15 + vec2(uTime * 0.014, -uTime * 0.007);
          float cl = fbm2D(cloudUv);
          float clDetail = noise2D(cloudUv * 2.4 + vec2(3.1, -1.7));
          float cloudVal = cl * 0.72 + clDetail * 0.28;
          // Crisp graphic cel-stepped cloud silhouettes
          float cloudMask = smoothstep(0.49, 0.57, cloudVal) * smoothstep(0.015, 0.14, d.y) * (1.0 - smoothstep(0.68, 0.96, d.y));
          float cloudLitBand = smoothstep(0.55, 0.68, cloudVal + d.y * 0.12);
          vec3 cloudShadowDay = vec3(0.64, 0.84, 0.98);
          vec3 cloudTopDay = vec3(1.0, 0.99, 0.95);
          vec3 cloudDayCol = mix(cloudShadowDay, cloudTopDay, cloudLitBand);
          vec3 cloudStormCol = mix(vec3(0.20, 0.18, 0.38), vec3(0.42, 0.34, 0.62), cloudLitBand);
          vec3 cloudCol = mix(cloudDayCol, cloudStormCol, uStormDarken);
          cloudCol += vec3(0.85, 0.34, 0.10) * uFireHaze * 0.45;
          cloudCol += vec3(0.45, 0.92, 1.0) * uLightning * 0.65;
          sky = mix(sky, cloudCol, cloudMask * 0.92);
        }

        // Blazing stylized cartoon sun disc + crisp ring halo aligned with scene keyLight
        vec3 sunDir = normalize(vec3(-0.36, 0.74, 0.56));
        float sDot = max(dot(d, sunDir), 0.0);
        float sunOuterGlow = pow(sDot, 8.0) * 0.22;
        float sunRing = smoothstep(0.986, 0.991, sDot) * (1.0 - smoothstep(0.993, 0.996, sDot)) * 0.42;
        float sunDisc = smoothstep(0.9945, 0.9968, sDot) * 1.45;
        sky += vec3(1.0, 0.95, 0.72) * (sunOuterGlow + sunRing + sunDisc) * (1.0 - uStormDarken * 0.85);

        // Warm sunset-peach bounce along the horizon + active fire coral glow + neon cyan lightning
        float horizonBand = exp(-elev * 5.8);
        sky += vec3(0.16, 0.08, 0.06) * horizonBand * (1.0 - uStormDarken * 0.7);
        sky += vec3(0.85, 0.28, 0.12) * horizonBand * uFireHaze * 0.55;
        sky += vec3(0.32, 0.88, 1.0) * uLightning * 0.45;

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false
  });
}

export function createHoseStreamMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uPressure: { value: 0.4 }
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      varying vec3 vWorldNormal;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vViewNormal = normalize(normalMatrix * normal);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uPressure;
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      varying vec3 vWorldNormal;
      ${NOISE_2D_GLSL}

      void main() {
        float t = vUv.x;
        float speed = 16.0 + uPressure * 8.0;

        float s1 = fbm2D(vec2(t * 7.0 - uTime * speed, vUv.y * 4.0 + t * 2.5));
        float s2 = noise2D(vec2(t * 18.0 - uTime * speed * 1.35, vUv.y * 8.0 - t * 3.0));
        float streak = s1 * 0.65 + s2 * 0.35;

        vec3 N = normalize(vViewNormal);
        vec3 V = normalize(vViewPos);
        float rim = pow(1.0 - abs(dot(N, V)), 2.2);

        // Stylized Splatoon glossy electric-cyan ink jet with chunky specular ribbons
        vec3 L = normalize(vec3(-0.36, 0.74, 0.56));
        float spec = smoothstep(0.55, 0.85, pow(max(dot(normalize(vWorldNormal), normalize(L + vec3(0.0, 0.25, 0.95))), 0.0), 16.0));
        float celStreak = smoothstep(0.36, 0.62, streak);

        float aerate = smoothstep(0.18, 0.92, t) * (0.45 + 0.55 * celStreak);
        vec3 inkDeep = vec3(0.0, 0.66, 1.0);
        vec3 inkBright = vec3(0.20, 0.96, 1.0);
        vec3 coreCol = mix(inkDeep, inkBright, clamp(celStreak * 0.7 + aerate * 0.4, 0.0, 1.0));
        coreCol = mix(coreCol, vec3(0.95, 1.0, 1.0), clamp(spec * 0.82 + rim * 0.55, 0.0, 1.0));

        float ends = smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.84, t);
        float density = mix(0.96, 0.68, t) * (0.76 + 0.36 * celStreak);
        float alpha = clamp(ends * (density + rim * 0.3), 0.0, 0.98);
        if (alpha < 0.01) discard;

        gl_FragColor = vec4(coreCol, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

export function createWaterfallMaterial(seed = 0.0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uIntensity: { value: 1.0 },
      uSeed: { value: seed }
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uSeed;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      ${NOISE_2D_GLSL}

      void main() {
        float fallSpeed = 3.2 + (1.0 - vUv.y) * 1.4;
        float n1 = fbm2D(vec2(vUv.x * 5.0 + uSeed, vUv.y * 3.5 + uTime * fallSpeed));
        float n2 = noise2D(vec2(vUv.x * 13.0 - uSeed, vUv.y * 9.0 + uTime * fallSpeed * 1.4));
        float streaks = n1 * 0.62 + n2 * 0.38;

        float horiz = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
        horiz = pow(horiz, 0.65);

        float topLip = smoothstep(0.82, 0.98, vUv.y);
        float bottomFoam = smoothstep(0.32, 0.0, vUv.y);
        float foam = clamp(smoothstep(0.50, 0.82, streaks) * 0.72 + bottomFoam * 0.75 + topLip * 0.35, 0.0, 1.0);

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(vec3(-0.36, 0.74, 0.56));
        float spec = smoothstep(0.42, 0.76, pow(max(abs(dot(N, normalize(L + V))), 0.0), 18.0)) * (1.0 - foam * 0.4);
        float celFoam = smoothstep(0.32, 0.58, foam);

        vec3 waterCol = mix(vec3(0.02, 0.74, 1.0), vec3(0.92, 0.99, 1.0), celFoam);
        waterCol += vec3(0.65, 0.96, 1.0) * spec * 0.65;
        float vertFade = smoothstep(1.0, 0.90, vUv.y) * smoothstep(0.0, 0.08, vUv.y);
        float alpha = horiz * vertFade * (0.52 + 0.46 * streaks + bottomFoam * 0.25) * clamp(uIntensity, 0.0, 1.0);
        if (alpha < 0.01) discard;

        gl_FragColor = vec4(waterCol, clamp(alpha, 0.0, 0.94));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

export function createInstancedFlameMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 }
    },
    vertexShader: `
      attribute float aLife;
      attribute float aSeed;
      attribute float aIntensity;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      varying float vIntensity;
      void main() {
        vUv = uv;
        vLife = aLife;
        vSeed = aSeed;
        vIntensity = aIntensity;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      varying float vIntensity;
      ${NOISE_2D_GLSL}

      void main() {
        if (vLife <= 0.005) discard;
        vec2 uv = vUv;
        float y = uv.y;
        float x = (uv.x - 0.5) * 2.0;

        float flow = uTime * 4.4 + vSeed * 10.0;
        float n1 = fbm2D(vec2(uv.x * 3.2 + vSeed, y * 2.8 - flow));
        float n2 = fbm2D(vec2(uv.x * 6.5 - vSeed, y * 5.2 - flow * 1.45));
        float turb = (n1 * 0.65 + n2 * 0.35) - 0.48;

        float taper = mix(0.88, 0.14, pow(y, 0.72));
        float dist = abs(x + turb * (0.35 + y * 0.88)) / max(0.08, taper);
        // Crisp stylized graphic flame silhouette (Splatoon comic VFX)
        float shape = smoothstep(0.96, 0.52, dist) * smoothstep(0.0, 0.12, y) * smoothstep(0.98, 0.66, y + n2 * 0.26);

        // Stepped cel-band neon fire palette: hot coral-magenta rim -> electric neon orange -> blazing lemon core
        float heat = clamp((1.0 - y * 0.68) * (0.76 + 0.50 * n1) * vLife * vIntensity, 0.0, 1.35);
        float band1 = smoothstep(0.18, 0.30, heat);
        float band2 = smoothstep(0.56, 0.70, heat);
        vec3 col = mix(vec3(1.0, 0.10, 0.36), vec3(1.0, 0.42, 0.02), band1);
        col = mix(col, vec3(1.0, 0.96, 0.36), band2);
        float cyanBase = smoothstep(0.22, 0.05, y) * smoothstep(0.52, 0.12, dist) * smoothstep(0.45, 0.9, vIntensity);
        col = mix(col, vec3(0.12, 0.88, 1.0), cyanBase * 0.42);

        float alpha = shape * smoothstep(0.0, 0.20, vLife) * 0.92;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * (1.02 + heat * 0.36), alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
}

export function createInstancedSmokeMaterial(isSteam = false) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uFireGlow: { value: 0.0 }
    },
    vertexShader: `
      attribute float aLife;
      attribute float aSeed;
      attribute float aOpacity;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      varying float vOpacity;
      void main() {
        vUv = uv;
        vLife = aLife;
        vSeed = aSeed;
        vOpacity = aOpacity;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uFireGlow;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      varying float vOpacity;
      ${NOISE_2D_GLSL}

      void main() {
        if (vLife <= 0.005) discard;
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float n = fbm2D(vUv * 3.4 + vec2(vSeed, -uTime * 0.72));
        float mask = smoothstep(0.96, 0.54, r + (n - 0.5) * 0.48);
        float alpha = mask * smoothstep(0.0, 0.20, vLife) * smoothstep(1.0, 0.85, vLife) * vOpacity;
        if (alpha < 0.01) discard;

        // Stylized Splatoon cel-stepped puff shading (sunny top crown + vibrant ink-indigo shadow base)
        vec3 billowN = normalize(vec3(p.x + (n - 0.5) * 0.55, p.y + (n - 0.5) * 0.45, sqrt(max(0.05, 1.0 - r * r))));
        float keyLit = smoothstep(0.36, 0.62, dot(billowN, normalize(vec3(-0.36, 0.76, 0.52))) * 0.5 + 0.5);
        float underLit = smoothstep(0.25, 0.68, dot(billowN, vec3(0.0, -0.88, 0.45)));

        vec3 shadowCol = ${isSteam ? 'vec3(0.68, 0.90, 0.98)' : 'vec3(0.14, 0.14, 0.26)'};
        vec3 litCol = ${isSteam ? 'vec3(0.97, 1.0, 1.0)' : 'vec3(0.32, 0.34, 0.48)'};
        vec3 col = mix(shadowCol, litCol, keyLit);
        ${isSteam
          ? 'col += vec3(0.22, 0.88, 1.0) * underLit * 0.16;'
          : 'col += vec3(1.0, 0.34, 0.10) * underLit * uFireGlow * (0.45 + 0.45 * n) * smoothstep(0.2, 0.95, vLife);'}
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false
  });
}

export function createInstancedDustMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uFireGlow: { value: 0.0 }
    },
    vertexShader: `
      attribute float aLife;
      attribute float aSeed;
      attribute float aOpacity;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      varying float vOpacity;
      void main() {
        vUv = uv;
        vLife = aLife;
        vSeed = aSeed;
        vOpacity = aOpacity;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uFireGlow;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      varying float vOpacity;
      ${NOISE_2D_GLSL}

      void main() {
        if (vLife <= 0.005) discard;
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float n = fbm2D(vUv * 3.8 + vec2(vSeed, -uTime * 0.35));
        float fine = noise2D(vUv * 9.5 - vec2(vSeed * 2.0, uTime * 0.25));
        float mask = smoothstep(0.95, 0.50, r + (n - 0.5) * 0.54);
        float alpha = mask * smoothstep(0.0, 0.24, vLife) * smoothstep(1.0, 0.88, vLife) * vOpacity;
        if (alpha < 0.01) discard;

        vec3 billowN = normalize(vec3(p.x + (n - 0.5) * 0.45, p.y, sqrt(max(0.05, 1.0 - r * r))));
        float keyLit = smoothstep(0.35, 0.65, dot(billowN, normalize(vec3(-0.36, 0.76, 0.52))) * 0.5 + 0.5);
        vec3 dustCol = mix(vec3(0.66, 0.68, 0.78), vec3(0.98, 0.95, 0.86), keyLit);
        dustCol += vec3(0.95, 0.32, 0.12) * clamp(-billowN.y, 0.0, 1.0) * uFireGlow * 0.35;
        gl_FragColor = vec4(dustCol, alpha);
      }
    `,
    transparent: true,
    depthWrite: false
  });
}

export function createInstancedWaterDropletMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 }
    },
    vertexShader: `
      attribute float aLife;
      attribute float aSeed;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      void main() {
        vUv = uv;
        vLife = aLife;
        vSeed = aSeed;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;

      void main() {
        if (vLife <= 0.005) discard;
        vec2 p = (vUv - 0.5) * 2.0;
        float taper = mix(0.85, 1.15, vUv.y);
        vec2 q = vec2(p.x / taper, p.y);
        float r = length(q);
        float body = smoothstep(0.96, 0.68, r);
        if (body < 0.01) discard;

        // Chunky glossy Splatoon ink-splat droplet with crisp white comic glint & vibrant cyan rim
        float glint = smoothstep(0.32, 0.14, length(p - vec2(-0.26, 0.28)));
        float rim = smoothstep(0.55, 0.92, r) * body;
        vec3 col = mix(vec3(0.0, 0.76, 1.0), vec3(0.25, 0.98, 1.0), rim * 0.65);
        col = mix(col, vec3(1.0, 1.0, 1.0), glint * 0.95);
        float alpha = body * smoothstep(0.0, 0.18, vLife) * 0.96;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

export function createInstancedRippleMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: `
      attribute float aLife;
      varying vec2 vUv;
      varying float vLife;
      void main() {
        vUv = uv;
        vLife = aLife;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vLife;

      void main() {
        if (vLife <= 0.005) discard;
        float r = length((vUv - 0.5) * 2.0);
        float progress = 1.0 - vLife;
        float r1 = mix(0.18, 0.92, progress);
        float r2 = mix(0.05, 0.68, progress);
        float ring1 = smoothstep(0.11, 0.03, abs(r - r1));
        float ring2 = smoothstep(0.09, 0.025, abs(r - r2)) * 0.75;
        float mask = clamp(ring1 + ring2, 0.0, 1.0) * smoothstep(1.0, 0.82, r);
        float alpha = mask * vLife * smoothstep(0.0, 0.10, progress) * 0.88;
        if (alpha < 0.01) discard;
        vec3 col = mix(vec3(0.18, 0.94, 1.0), vec3(1.0, 1.0, 1.0), ring1 * 0.65);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

export function createInstancedSparkMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 }
    },
    vertexShader: `
      attribute float aLife;
      attribute float aSeed;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      void main() {
        vUv = uv;
        vLife = aLife;
        vSeed = aSeed;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;

      void main() {
        if (vLife <= 0.005) discard;
        float r = length((vUv - 0.5) * 2.0);
        float core = exp(-r * r * 5.2);
        if (core < 0.02) discard;
        float flicker = 0.82 + 0.18 * sin(uTime * 22.0 + vSeed * 8.0);
        vec3 outerSpark = fract(vSeed * 7.3) > 0.5 ? vec3(1.0, 0.18, 0.62) : vec3(1.0, 0.45, 0.02);
        vec3 col = mix(outerSpark, vec3(1.0, 0.98, 0.45), smoothstep(0.28, 0.78, core));
        float alpha = smoothstep(0.08, 0.42, core) * smoothstep(0.0, 0.18, vLife) * 0.95;
        gl_FragColor = vec4(col * (1.55 * flicker), alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
}

export function createCeilingSmokeLayerMaterial(seed = 0.0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uSoot: { value: 0.0 },
      uFireGlow: { value: 0.0 },
      uSeed: { value: seed }
    },
    vertexShader: `
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      void main() {
        vLocalPos = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uSoot;
      uniform float uFireGlow;
      uniform float uSeed;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      ${NOISE_2D_GLSL}

      void main() {
        if (uSoot < 0.03) discard;
        float edgeX = smoothstep(4.0, 3.35, abs(vLocalPos.x));
        float edgeZ = smoothstep(2.75, 2.2, abs(vLocalPos.z));
        float vertNorm = clamp((vLocalPos.y + 0.275) / 0.55, 0.0, 1.0);
        float vertMask = smoothstep(0.0, 0.42, vertNorm);

        vec2 p = vWorldPos.xz * 0.52 + vec2(uTime * 0.14 + uSeed, -uTime * 0.09);
        float n1 = fbm2D(p);
        float n2 = fbm2D(p * 2.1 - vec2(uTime * 0.22, uTime * 0.16));
        float billow = n1 * 0.65 + n2 * 0.35;

        vec3 sootCol = mix(vec3(0.035, 0.04, 0.055), vec3(0.11, 0.115, 0.135), billow);
        float underScatter = (1.0 - vertNorm) * smoothstep(0.30, 0.78, billow) * uFireGlow;
        sootCol += vec3(1.0, 0.36, 0.06) * underScatter * 0.52;

        float alpha = edgeX * edgeZ * vertMask * (0.45 + 0.55 * billow) * min(0.70, uSoot * 0.70);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(sootCol, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide
  });
}

export function createTornadoFunnelMaterial({ isOuter = false, seed = 0.0 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uIntensity: { value: 0.0 },
      uFireGlow: { value: 0.0 },
      uWaterGlow: { value: 0.0 },
      uLightning: { value: 0.0 },
      uSeed: { value: seed },
      uSpinSpeed: { value: isOuter ? 4.6 : 7.2 },
      uOpacityScale: { value: isOuter ? 0.34 : 0.78 }
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vViewNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uFireGlow;
      uniform float uWaterGlow;
      uniform float uLightning;
      uniform float uSeed;
      uniform float uSpinSpeed;
      uniform float uOpacityScale;
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      ${NOISE_2D_GLSL}

      void main() {
        if (uIntensity < 0.01) discard;
        float h = clamp(vUv.y, 0.0, 1.0);

        float theta1 = vUv.x * 6.2831853 + h * 9.5 - uTime * uSpinSpeed;
        vec2 p1 = vec2(cos(theta1), sin(theta1)) * (1.55 + h * 1.15);
        float n1 = fbm2D(p1 + vec2(h * 4.2 - uTime * 2.2, uSeed));

        float theta2 = vUv.x * 6.2831853 * 2.0 + h * 15.0 - uTime * uSpinSpeed * 1.4;
        vec2 p2 = vec2(cos(theta2), sin(theta2)) * 2.1;
        float n2 = fbm2D(p2 + vec2(h * 7.0 - uTime * 3.6, -uSeed * 1.7));

        float ribbons = n1 * 0.62 + n2 * 0.38;

        vec3 N = normalize(vViewNormal);
        vec3 V = normalize(vViewPos);
        float ndotv = abs(dot(N, V));
        float softEdge = smoothstep(0.05, 0.62, ndotv);
        float endFade = smoothstep(0.0, 0.09, h) * (1.0 - smoothstep(0.86, 1.0, h));

        float celRibbons = smoothstep(0.32, 0.68, ribbons);
        vec3 dustCol = vec3(0.42, 0.36, 0.66);
        vec3 coreCol = vec3(0.24, 0.28, 0.62);
        vec3 cloudCol = vec3(0.38, 0.66, 0.92);
        vec3 col = mix(dustCol, coreCol, smoothstep(0.0, 0.32, h));
        col = mix(col, cloudCol, smoothstep(0.45, 0.95, h));
        col *= (0.76 + 0.56 * celRibbons);

        col = mix(col, vec3(0.16, 0.88, 1.0) * (0.85 + 0.30 * celRibbons), clamp(uWaterGlow * 0.65, 0.0, 0.65));

        float fireRibbons = smoothstep(0.42, 0.72, ribbons) * (1.0 - h * 0.45) * clamp(uFireGlow, 0.0, 1.0);
        vec3 fireCol = mix(vec3(1.0, 0.20, 0.42), vec3(1.0, 0.92, 0.25), smoothstep(0.55, 0.86, ribbons));
        col += fireCol * fireRibbons * 1.55;

        col += vec3(0.45, 0.96, 1.0) * uLightning * (0.35 + 0.65 * (1.0 - ndotv)) * (0.4 + 0.6 * h);

        float alpha = softEdge * endFade * (0.44 + 0.68 * celRibbons) * uOpacityScale * uIntensity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.9));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

export function createTornadoCloudCapMaterial(seed = 0.0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uIntensity: { value: 0.0 },
      uFireGlow: { value: 0.0 },
      uLightning: { value: 0.0 },
      uSeed: { value: seed }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uFireGlow;
      uniform float uLightning;
      uniform float uSeed;
      varying vec2 vUv;
      ${NOISE_2D_GLSL}

      void main() {
        if (uIntensity < 0.01) discard;
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float ang = atan(p.y, p.x) + (1.2 - r) * 2.6 - uTime * 1.45;
        vec2 swirlUv = vec2(cos(ang), sin(ang)) * (r * 2.6) + vec2(uSeed, -uSeed);
        float n1 = fbm2D(swirlUv + vec2(uTime * 0.25, -uTime * 0.18));
        float n2 = fbm2D(swirlUv * 2.05 - vec2(uTime * 0.4, uTime * 0.25));
        float cloud = n1 * 0.65 + n2 * 0.35;

        float radialFade = 1.0 - smoothstep(0.18, 1.0, r + (cloud - 0.5) * 0.28);
        vec3 col = mix(vec3(0.08, 0.11, 0.16), vec3(0.26, 0.31, 0.39), cloud);
        col = mix(col, vec3(0.05, 0.07, 0.10), (1.0 - smoothstep(0.0, 0.45, r)) * 0.55);
        col += vec3(0.95, 0.35, 0.05) * clamp(uFireGlow, 0.0, 1.0) * (1.0 - smoothstep(0.05, 0.75, r)) * cloud * 0.7;
        col += vec3(0.72, 0.85, 1.0) * uLightning * (0.4 + 0.6 * cloud) * 1.1;

        float alpha = radialFade * (0.48 + 0.52 * cloud) * 0.85 * uIntensity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

export function createTornadoDebrisCollarMaterial(seed = 0.0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uIntensity: { value: 0.0 },
      uFireGlow: { value: 0.0 },
      uSeed: { value: seed }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uFireGlow;
      uniform float uSeed;
      varying vec2 vUv;
      ${NOISE_2D_GLSL}

      void main() {
        if (uIntensity < 0.01) discard;
        float h = clamp(vUv.y, 0.0, 1.0);
        float theta = vUv.x * 6.2831853 + h * 4.5 - uTime * 8.5;
        vec2 p = vec2(cos(theta), sin(theta)) * 2.2;
        float n = fbm2D(p + vec2(h * 3.5 - uTime * 2.8, uSeed));
        float vFade = smoothstep(0.0, 0.16, h) * (1.0 - smoothstep(0.2, 1.0, h));
        vec3 col = mix(vec3(0.28, 0.24, 0.20), vec3(0.46, 0.42, 0.37), n);
        col += vec3(1.0, 0.36, 0.05) * clamp(uFireGlow, 0.0, 1.0) * n * 0.85;
        float alpha = vFade * (0.35 + 0.65 * n) * 0.56 * uIntensity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.78));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

export function createFlashFloodWaveMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uIntensity: { value: 0.0 },
      uWaveFrontX: { value: -15.0 },
      uDirection: { value: 1.0 },
      uPeakDepth: { value: 2.35 },
      uBoreCrest: { value: 1.0 },
      uMinZ: { value: -16.0 },
      uMaxZ: { value: 16.0 }
    },
    vertexShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uWaveFrontX;
      uniform float uDirection;
      uniform float uPeakDepth;
      uniform float uBoreCrest;
      uniform float uMinZ;
      uniform float uMaxZ;
      varying float vDepth;
      varying float vCrest;
      varying vec3 vWorldPos;
      varying vec3 vApproxNormal;

      float evalFloodHeight(vec2 wxz, out float crestOut) {
        float behind = (uWaveFrontX - wxz.x) * uDirection;
        float frontEnv = smoothstep(-2.4, 2.2, behind);
        float zEnv = smoothstep(uMinZ - 3.5, uMinZ + 1.5, wxz.y) * (1.0 - smoothstep(uMaxZ - 1.5, uMaxZ + 3.5, wxz.y));
        float crestDist = (behind - 1.4) / 3.0;
        float crest = exp(-crestDist * crestDist) * frontEnv * zEnv * uIntensity;
        crestOut = crest;

        float surge =
          0.16 * sin(wxz.x * 0.42 - uTime * 4.4 * uDirection + wxz.y * 0.18) +
          0.09 * cos(wxz.x * 0.85 - uTime * 6.8 * uDirection - wxz.y * 0.36) +
          0.05 * sin(wxz.x * 1.9 - uTime * 9.5 * uDirection + wxz.y * 1.1);
        return max(0.0, (uPeakDepth * frontEnv * uIntensity + uBoreCrest * crest + surge * frontEnv * uIntensity) * zEnv);
      }

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float c0 = 0.0;
        float cx = 0.0;
        float cz = 0.0;
        float h = evalFloodHeight(wp.xz, c0);
        float hx = evalFloodHeight(wp.xz + vec2(0.35, 0.0), cx);
        float hz = evalFloodHeight(wp.xz + vec2(0.0, 0.35), cz);

        wp.y += h;
        vDepth = h;
        vCrest = c0;
        vWorldPos = wp.xyz;
        vApproxNormal = normalize(vec3((h - hx) / 0.35, 1.0, (h - hz) / 0.35));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uDirection;
      varying float vDepth;
      varying float vCrest;
      varying vec3 vWorldPos;
      varying vec3 vApproxNormal;
      ${NOISE_2D_GLSL}

      void main() {
        float depthMask = smoothstep(0.02, 0.14, vDepth);
        if (depthMask < 0.01 || uIntensity < 0.01) discard;

        vec2 flowUv = vWorldPos.xz * vec2(0.38, 0.52) - vec2(uTime * 2.4 * uDirection, 0.0);
        float n1 = fbm2D(flowUv);
        float n2 = fbm2D(flowUv * 2.35 - vec2(uTime * 1.8 * uDirection, sin(vWorldPos.x * 0.25)));
        float turb = n1 * 0.6 + n2 * 0.4;

        // Glossy vibrant Splatoon Turquoise-Cyan Ink Tsunami Wave!
        vec3 deepWater = vec3(0.0, 0.44, 0.92);
        vec3 murkyTeal = vec3(0.04, 0.82, 0.98);
        vec3 neonAqua = vec3(0.24, 0.98, 0.94);
        vec3 foamWhite = vec3(0.96, 1.0, 1.0);

        float depthMix = clamp(1.0 - exp(-vDepth * 0.85), 0.0, 1.0);
        vec3 baseCol = mix(murkyTeal, deepWater, depthMix);
        baseCol = mix(baseCol, neonAqua, smoothstep(0.42, 0.74, n1) * 0.42);

        // Sunny key-light cel-diffuse + chunky glossy ink specular + bright aqua Fresnel
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 N = normalize(vApproxNormal + vec3((turb - 0.5) * 0.45, 0.0, (n2 - 0.5) * 0.45));
        vec3 L = normalize(vec3(-0.36, 0.74, 0.56));
        float ndotl = smoothstep(0.18, 0.62, clamp(dot(N, L), 0.0, 1.0));
        vec3 H = normalize(L + V);
        float spec = smoothstep(0.35, 0.72, pow(max(dot(N, H), 0.0), 28.0));
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.6);

        baseCol *= (0.76 + 0.36 * ndotl);
        baseCol += vec3(0.25, 0.94, 1.0) * fresnel * 0.62 + vec3(1.0, 1.0, 1.0) * spec * 0.85;

        float crestFoam = smoothstep(0.22, 0.54, vCrest + turb * 0.40) * smoothstep(0.1, 0.40, vCrest);
        float streakFoam = smoothstep(0.62, 0.78, turb) * 0.62;
        float foam = clamp(crestFoam * 1.15 + streakFoam, 0.0, 1.0);
        vec3 col = mix(baseCol, foamWhite, foam);

        float alpha = depthMask * mix(0.84, 0.97, clamp(vDepth * 0.55 + foam * 0.35, 0.0, 1.0));
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

export function createSeismicFissureMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uIntensity: { value: 0.0 },
      uEpicenter: { value: new THREE.Vector2(15.9, 0.0) },
      uWaveSpeed: { value: 18.0 }
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec2 uEpicenter;
      uniform float uWaveSpeed;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      ${NOISE_2D_GLSL}

      void main() {
        if (uIntensity < 0.02) discard;
        vec2 d = vWorldPos.xz - uEpicenter;
        float dist = length(d);

        float waveArg = dist * 0.72 - uTime * 7.8;
        float ring = pow(0.5 + 0.5 * sin(waveArg), 5.0);
        float ringMask = smoothstep(32.0, 4.0, dist);

        vec2 fp = vWorldPos.xz * 0.32;
        float n1 = abs(fbm2D(fp) * 2.0 - 1.0);
        float n2 = abs(fbm2D(fp * 2.1 + vec2(3.4, -1.9)) * 2.0 - 1.0);
        float crack = smoothstep(0.085, 0.012, n1 * 0.72 + n2 * 0.28);

        float edgeFade = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x))
                       * smoothstep(0.0, 0.18, vUv.y) * (1.0 - smoothstep(0.82, 1.0, vUv.y));

        vec3 crackCol = mix(vec3(0.06, 0.05, 0.04), vec3(0.85, 0.56, 0.32), ring * 0.55);
        vec3 waveDust = vec3(0.58, 0.50, 0.40) * ring * ringMask * 0.45;
        vec3 col = mix(waveDust, crackCol, crack);

        float alpha = edgeFade * uIntensity * clamp(crack * 0.78 + ring * ringMask * 0.32, 0.0, 0.82);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false
  });
}

export function createMeteorCoreMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 }
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewPos;
      void main() {
        vLocalPos = position;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewPos;
      ${NOISE_2D_GLSL}

      void main() {
        vec2 p = vLocalPos.xy * 2.4 + vec2(vLocalPos.z * 1.7, uTime * 1.2);
        float n = fbm2D(p);
        vec3 V = normalize(vViewPos);
        float rim = pow(1.0 - max(dot(normalize(vNormal), V), 0.0), 1.8);

        vec3 crust = vec3(0.18, 0.10, 0.28);
        vec3 magma = mix(vec3(1.5, 0.14, 0.52), vec3(2.4, 2.0, 0.35), smoothstep(0.45, 0.82, n));
        float crackMask = smoothstep(0.38, 0.62, n);
        vec3 col = mix(crust, magma, crackMask);
        col += vec3(2.2, 0.55, 0.95) * rim * 1.05;
        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
}

export function createMeteorTrailMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uIntensity: { value: 1.0 }
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vViewNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      ${NOISE_2D_GLSL}

      void main() {
        float h = clamp(vUv.y, 0.0, 1.0);
        float theta = vUv.x * 6.2831853;
        vec2 p = vec2(cos(theta), sin(theta)) * 1.8 + vec2(h * 4.5 - uTime * 9.5, uTime * 2.2);
        float n = fbm2D(p);

        float ndotv = abs(dot(normalize(vViewNormal), normalize(vViewPos)));
        float softEdge = smoothstep(0.04, 0.52, ndotv);
        float tailFade = (1.0 - smoothstep(0.12, 1.0, h)) * smoothstep(0.0, 0.08, h);

        vec3 hotWhite = vec3(2.2, 2.1, 0.55);
        vec3 plasmaOrange = vec3(2.0, 0.32, 0.12);
        vec3 emberRed = vec3(1.3, 0.08, 0.48);

        vec3 col = mix(hotWhite, plasmaOrange, smoothstep(0.04, 0.42, h));
        col = mix(col, emberRed, smoothstep(0.45, 0.92, h));
        col *= (0.72 + 0.65 * n);

        float alpha = softEdge * tailFade * (0.45 + 0.55 * n) * uIntensity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

export function createShockwaveRingMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uProgress: { value: 0.0 }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uProgress;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ring = smoothstep(0.62, 0.92, r) * (1.0 - smoothstep(0.92, 1.0, r));
        float innerGlow = (1.0 - smoothstep(0.0, 0.85, r)) * (1.0 - uProgress) * 0.45;
        vec3 col = mix(vec3(2.4, 1.35, 0.45), vec3(0.95, 0.55, 0.25), uProgress);
        float alpha = (ring * 0.95 + innerGlow) * pow(max(0.0, 1.0 - uProgress), 1.35);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

export function createCraterDecalMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uHeat: { value: 1.0 },
      uTime: { value: 0.0 }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uHeat;
      uniform float uTime;
      varying vec2 vUv;
      ${NOISE_2D_GLSL}

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;
        float n = fbm2D(p * 3.8 + vec2(1.7, -2.3));
        float raggedR = r + (n - 0.5) * 0.22;
        float mask = 1.0 - smoothstep(0.55, 0.98, raggedR);
        if (mask < 0.01) discard;

        vec3 charCol = mix(vec3(0.03, 0.025, 0.025), vec3(0.11, 0.09, 0.08), n);
        float pulse = 0.85 + 0.15 * sin(uTime * 3.2 + n * 6.0);
        float moltenCore = (1.0 - smoothstep(0.08, 0.62, raggedR)) * smoothstep(0.32, 0.78, n) * uHeat * pulse;
        vec3 col = charCol + vec3(2.2, 0.65, 0.08) * moltenCore;
        gl_FragColor = vec4(col, mask * 0.92);
      }
    `,
    transparent: true,
    depthWrite: false
  });
}
