import * as THREE from 'three';

const DUMMY_WETNESS_TEX = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
DUMMY_WETNESS_TEX.needsUpdate = true;

export function applySurfacePhysicsShader(material, options = {}) {
  const uniforms = {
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
    uTime: { value: 0.0 }
  };

  material.userData.physicsUniforms = uniforms;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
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
         uniform float uTime;
         varying vec3 vWorldPos;

         float hash31(vec3 p) {
           p = fract(p * 0.1031);
           p += dot(p, p.yzx + 33.33);
           return fract((p.x + p.y) * p.z);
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
         // Multi-scale jagged structural fracture ridge field (0 = intact, 1 = deep fissure)
         float structuralCrackField(vec3 wp, float dmg, float stress) {
           float totalLoad = clamp(max(dmg, stress * 0.72), 0.0, 1.0);
           if (totalLoad < 0.04) return 0.0;
           vec3 warp = vec3(
             noise3D(wp * 4.2) - 0.5,
             noise3D(wp * 4.2 + vec3(7.1, 3.3, 1.9)) - 0.5,
             noise3D(wp * 4.2 + vec3(2.4, 9.7, 5.1)) - 0.5
           ) * 0.42;
           vec3 p1 = (wp + warp) * 2.6;
           float r1 = 1.0 - abs(noise3D(p1) * 2.0 - 1.0);
           float r2 = 1.0 - abs(noise3D(p1 * 2.35 + vec3(13.2, 5.7, 8.4)) * 2.0 - 1.0);
           float primaryCrack = smoothstep(mix(0.955, 0.76, totalLoad), 0.995, r1);
           float branchCrack = smoothstep(mix(0.96, 0.80, dmg), 0.995, r2) * smoothstep(0.18, 0.75, totalLoad);
           return clamp(max(primaryCrack, branchCrack * 0.85), 0.0, 1.0);
         }
         float computeSurfaceWetness(vec3 wp, float n) {
           float w = uWetness;
           if (uUseWetnessMap > 0.5) {
             vec2 localXZ = wp.xz - uHouseOrigin;
             vec2 wetUv = clamp((localXZ + vec2(4.0, 2.8)) / vec2(8.0, 5.6), 0.0, 1.0);
             float mapW = texture2D(uWetnessMap, wetUv).r;
             w = max(w, smoothstep(0.03, 0.55, mapW));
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
         float n = noise3D(vWorldPos * 6.5);
         float crack = smoothstep(0.45, 0.78, noise3D(vWorldPos * 18.0));

         // Ceiling soot gradient
         float relH = clamp((vWorldPos.y - uFloorBaseY) / uCeilingHeight, 0.0, 1.0);
         float sootMask = smoothstep(0.35, 1.0, relH) * uSootLevel * (0.65 + 0.35 * n);
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.04, 0.045), clamp(sootMask, 0.0, 0.92));

         // Localized porous wetness darkening (hardwood puddles, receding damp trails, wall waterlines)
         float wetMask = computeSurfaceWetness(vWorldPos, n);
         diffuseColor.rgb *= mix(1.0, 0.42, wetMask);

         // Charring
         float charMask = smoothstep(0.1, 0.9, uBurnAmount * (0.6 + 0.5 * n));
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.025, 0.02, 0.02), charMask);

         // Progressive structural fracture cracks & plaster/masonry spalling
         float structCrack = structuralCrackField(vWorldPos, uDamage, uStress);
         if (structCrack > 0.01) {
           float spallHalo = smoothstep(0.05, 0.45, structCrack) * clamp(uDamage * 1.15 + uStress * 0.35, 0.0, 1.0);
           vec3 spallCol = vec3(0.36, 0.35, 0.34) * (0.8 + 0.35 * n);
           diffuseColor.rgb = mix(diffuseColor.rgb, spallCol, spallHalo * 0.55);
           float deepFissure = smoothstep(0.45, 0.92, structCrack);
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.038, 0.042), deepFissure * 0.92);
         }`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float emberN = noise3D(vWorldPos * 6.5);
         float emberCrack = smoothstep(0.45, 0.78, noise3D(vWorldPos * 18.0));
         float emberWet = computeSurfaceWetness(vWorldPos, emberN);
         float pulse = 0.75 + 0.25 * sin(uTime * 7.5 + emberN * 6.28);
         vec3 emberCol = vec3(1.0, 0.28, 0.03) * uEmberGlow * emberCrack * pulse * 2.8 * (1.0 - emberWet * 0.85);
         float hotFissure = structuralCrackField(vWorldPos, uDamage, uStress) * clamp(uEmberGlow * 0.85 + uBurnAmount * 0.45, 0.0, 1.0);
         emberCol += vec3(1.0, 0.34, 0.05) * hotFissure * pulse * 1.6 * (1.0 - emberWet * 0.9);
         totalEmissiveRadiance += emberCol;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         float roughN = noise3D(vWorldPos * 6.5);
         float roughWet = computeSurfaceWetness(vWorldPos, roughN);
         float roughCrack = structuralCrackField(vWorldPos, uDamage, uStress);
         roughnessFactor = mix(roughnessFactor, 0.08, roughWet);
         roughnessFactor = mix(roughnessFactor, 0.95, clamp(max(uBurnAmount, roughCrack), 0.0, 1.0));`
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
    for (int i = 0; i < 4; i++) {
      v += a * noise2D(p);
      p = p * 2.05 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }
`;

export function createFlameMaterial(seed = 0.0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uLife: { value: 1.0 },
      uSeed: { value: seed },
      uIntensity: { value: 1.0 }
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
      uniform float uLife;
      uniform float uSeed;
      uniform float uIntensity;
      varying vec2 vUv;
      ${NOISE_2D_GLSL}

      void main() {
        vec2 uv = vUv;
        float y = uv.y;
        float x = (uv.x - 0.5) * 2.0;

        // Upward scrolling FBM turbulence that intensifies toward the flame tip
        float flow = uTime * 4.2 + uSeed * 10.0;
        float n1 = fbm2D(vec2(uv.x * 3.2 + uSeed, y * 2.8 - flow));
        float n2 = fbm2D(vec2(uv.x * 6.5 - uSeed, y * 5.2 - flow * 1.45));
        float turb = (n1 * 0.65 + n2 * 0.35) - 0.48;

        // Tapered teardrop silhouette with licking flame tongues
        float taper = mix(0.85, 0.12, pow(y, 0.72));
        float dist = abs(x + turb * (0.35 + y * 0.85)) / max(0.08, taper);
        float shape = smoothstep(1.0, 0.18, dist) * smoothstep(0.0, 0.16, y) * smoothstep(1.0, 0.62, y + n2 * 0.28);

        // Blackbody temperature gradient: white-yellow core -> orange -> crimson tip
        float heat = clamp((1.0 - y * 0.75) * (0.75 + 0.5 * n1) * uLife * uIntensity, 0.0, 1.2);
        vec3 col = mix(vec3(0.75, 0.08, 0.01), vec3(1.0, 0.42, 0.04), smoothstep(0.12, 0.55, heat));
        col = mix(col, vec3(1.0, 0.95, 0.76), smoothstep(0.55, 0.98, heat));

        float alpha = shape * smoothstep(0.0, 0.25, uLife) * 0.92;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * (1.15 + heat * 0.5), alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
}

export function createSmokeMaterial(seed = 0.0, isSteam = false) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uLife: { value: 1.0 },
      uSeed: { value: seed },
      uOpacity: { value: isSteam ? 0.55 : 0.65 }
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
      uniform float uLife;
      uniform float uSeed;
      uniform float uOpacity;
      varying vec2 vUv;
      ${NOISE_2D_GLSL}

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float n = fbm2D(vUv * 3.4 + vec2(uSeed, -uTime * 0.7));
        float mask = smoothstep(1.0, 0.15, r + (n - 0.5) * 0.55);
        float alpha = mask * smoothstep(0.0, 0.2, uLife) * smoothstep(1.0, 0.85, uLife) * uOpacity;
        if (alpha < 0.01) discard;
        vec3 baseCol = ${isSteam ? 'vec3(0.9, 0.94, 0.98)' : 'vec3(0.09, 0.09, 0.11)'};
        vec3 col = baseCol * (0.75 + 0.45 * n);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false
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
      uniform float uPressure;
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      ${NOISE_2D_GLSL}

      void main() {
        float t = vUv.x; // 0 = nozzle, 1 = impact target
        float speed = 16.0 + uPressure * 8.0;

        // Fast-flowing helical water streaks + fine aerated spray breakup toward target
        float s1 = fbm2D(vec2(t * 7.0 - uTime * speed, vUv.y * 4.0 + t * 2.5));
        float s2 = noise2D(vec2(t * 18.0 - uTime * speed * 1.35, vUv.y * 8.0 - t * 3.0));
        float streak = s1 * 0.65 + s2 * 0.35;

        // Fresnel rim highlight so the cylindrical stream catches light like pressurized glass/liquid
        vec3 N = normalize(vViewNormal);
        vec3 V = normalize(vViewPos);
        float rim = pow(1.0 - abs(dot(N, V)), 2.2);

        // Cohesive translucent aqua core near nozzle -> frothy white aerated spray near impact
        float aerate = smoothstep(0.18, 0.92, t) * (0.5 + 0.5 * streak);
        vec3 coreCol = mix(vec3(0.42, 0.80, 0.96), vec3(0.92, 0.98, 1.0), clamp(aerate + rim * 0.65, 0.0, 1.0));
        coreCol += vec3(0.25, 0.35, 0.42) * smoothstep(0.62, 0.92, streak);

        // Soft entry & feathered impact fade + natural breakup at high distance
        float ends = smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.84, t);
        float density = mix(0.88, 0.52, t) * (0.68 + 0.48 * streak);
        float alpha = clamp(ends * (density + rim * 0.35), 0.0, 0.94);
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
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uSeed;
      varying vec2 vUv;
      ${NOISE_2D_GLSL}

      void main() {
        // vUv.y = 1 at top lip, 0 at bottom impact floor
        float fallSpeed = 3.2 + (1.0 - vUv.y) * 1.4;
        float n1 = fbm2D(vec2(vUv.x * 5.0 + uSeed, vUv.y * 3.5 + uTime * fallSpeed));
        float n2 = noise2D(vec2(vUv.x * 13.0 - uSeed, vUv.y * 9.0 + uTime * fallSpeed * 1.4));
        float streaks = n1 * 0.62 + n2 * 0.38;

        // Soft horizontal edge taper so waterfall looks like organic falling water sheets
        float horiz = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
        horiz = pow(horiz, 0.65);

        // Top lip shimmer + heavy foaming splash mist near bottom impact
        float topLip = smoothstep(0.82, 0.98, vUv.y);
        float bottomFoam = smoothstep(0.32, 0.0, vUv.y);
        float foam = clamp(smoothstep(0.50, 0.82, streaks) * 0.72 + bottomFoam * 0.75 + topLip * 0.35, 0.0, 1.0);

        vec3 waterCol = mix(vec3(0.28, 0.68, 0.86), vec3(0.92, 0.97, 1.0), foam);
        float vertFade = smoothstep(1.0, 0.90, vUv.y) * smoothstep(0.0, 0.08, vUv.y);
        float alpha = horiz * vertFade * (0.34 + 0.56 * streaks + bottomFoam * 0.25) * clamp(uIntensity, 0.0, 1.0);
        if (alpha < 0.01) discard;

        gl_FragColor = vec4(waterCol, clamp(alpha, 0.0, 0.88));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

export function createWaterDropletMaterial(seed = 0.0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uLife: { value: 1.0 },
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
      uniform float uLife;
      uniform float uSeed;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        // Slightly tapered liquid droplet / motion-streak shape
        float taper = mix(0.85, 1.15, vUv.y);
        vec2 q = vec2(p.x / taper, p.y);
        float r = length(q);
        float body = smoothstep(1.0, 0.25, r);
        if (body < 0.01) discard;

        // Crisp specular glint + Fresnel rim on liquid bead
        float glint = smoothstep(0.42, 0.05, length(p - vec2(-0.24, 0.28)));
        float rim = smoothstep(0.45, 0.92, r) * body;
        vec3 col = mix(vec3(0.45, 0.80, 0.96), vec3(0.95, 0.99, 1.0), clamp(glint * 0.9 + rim * 0.45, 0.0, 1.0));
        float alpha = body * smoothstep(0.0, 0.22, uLife) * 0.86;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

export function createRippleRingMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLife: { value: 1.0 }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uLife;
      varying vec2 vUv;

      void main() {
        float r = length((vUv - 0.5) * 2.0);
        float progress = 1.0 - uLife;
        float r1 = mix(0.18, 0.92, progress);
        float r2 = mix(0.05, 0.68, progress);
        float ring1 = exp(-pow((r - r1) * 14.0, 2.0));
        float ring2 = exp(-pow((r - r2) * 16.0, 2.0)) * 0.65;
        float mask = (ring1 + ring2) * smoothstep(1.0, 0.78, r);
        float alpha = mask * uLife * smoothstep(0.0, 0.12, progress) * 0.72;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(vec3(0.84, 0.95, 1.0), alpha);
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

        float taper = mix(0.86, 0.12, pow(y, 0.72));
        float dist = abs(x + turb * (0.35 + y * 0.88)) / max(0.08, taper);
        float shape = smoothstep(1.0, 0.16, dist) * smoothstep(0.0, 0.15, y) * smoothstep(1.0, 0.60, y + n2 * 0.28);

        // Blackbody thermal ramp: deep crimson -> blazing orange -> white-hot core
        float heat = clamp((1.0 - y * 0.72) * (0.75 + 0.52 * n1) * vLife * vIntensity, 0.0, 1.35);
        vec3 col = mix(vec3(0.72, 0.07, 0.01), vec3(1.0, 0.42, 0.04), smoothstep(0.10, 0.52, heat));
        col = mix(col, vec3(1.0, 0.96, 0.78), smoothstep(0.54, 1.02, heat));

        float alpha = shape * smoothstep(0.0, 0.24, vLife) * 0.92;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * (1.18 + heat * 0.55), alpha);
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
      uTime: { value: 0.0 }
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
        float mask = smoothstep(1.0, 0.14, r + (n - 0.5) * 0.56);
        float alpha = mask * smoothstep(0.0, 0.20, vLife) * smoothstep(1.0, 0.85, vLife) * vOpacity;
        if (alpha < 0.01) discard;
        vec3 baseCol = ${isSteam ? 'vec3(0.90, 0.95, 0.99)' : 'vec3(0.085, 0.088, 0.105)'};
        vec3 col = baseCol * (0.75 + 0.48 * n);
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
      uTime: { value: 0.0 }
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
        float mask = smoothstep(1.0, 0.12, r + (n - 0.5) * 0.62);
        float alpha = mask * smoothstep(0.0, 0.26, vLife) * smoothstep(1.0, 0.88, vLife) * vOpacity;
        if (alpha < 0.01) discard;
        // Warm-grey pulverized gypsum / plaster / concrete dust palette with soft top lighting
        float topShade = 0.72 + 0.32 * vUv.y;
        vec3 dustCol = mix(vec3(0.46, 0.44, 0.41), vec3(0.76, 0.73, 0.69), n * 0.72 + fine * 0.28) * topShade;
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
        float body = smoothstep(1.0, 0.24, r);
        if (body < 0.01) discard;

        float glint = smoothstep(0.42, 0.05, length(p - vec2(-0.24, 0.28)));
        float rim = smoothstep(0.45, 0.92, r) * body;
        vec3 col = mix(vec3(0.45, 0.80, 0.96), vec3(0.95, 0.99, 1.0), clamp(glint * 0.9 + rim * 0.45, 0.0, 1.0));
        float alpha = body * smoothstep(0.0, 0.22, vLife) * 0.86;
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
        float ring1 = exp(-pow((r - r1) * 14.0, 2.0));
        float ring2 = exp(-pow((r - r2) * 16.0, 2.0)) * 0.65;
        float mask = (ring1 + ring2) * smoothstep(1.0, 0.78, r);
        float alpha = mask * vLife * smoothstep(0.0, 0.12, progress) * 0.72;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(vec3(0.84, 0.95, 1.0), alpha);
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
        float flicker = 0.78 + 0.22 * sin(uTime * 22.0 + vSeed * 8.0);
        vec3 col = mix(vec3(1.0, 0.35, 0.02), vec3(1.0, 0.95, 0.72), smoothstep(0.25, 0.85, core));
        float alpha = core * smoothstep(0.0, 0.18, vLife) * 0.95;
        gl_FragColor = vec4(col * (1.8 * flicker), alpha);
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
        // Soft edge feathering inside the 8.0 x 0.55 x 5.5 smoke box
        float edgeX = smoothstep(4.0, 3.35, abs(vLocalPos.x));
        float edgeZ = smoothstep(2.75, 2.2, abs(vLocalPos.z));
        float vertNorm = clamp((vLocalPos.y + 0.275) / 0.55, 0.0, 1.0);
        float vertMask = smoothstep(0.0, 0.42, vertNorm);

        vec2 p = vWorldPos.xz * 0.52 + vec2(uTime * 0.14 + uSeed, -uTime * 0.09);
        float n1 = fbm2D(p);
        float n2 = fbm2D(p * 2.1 - vec2(uTime * 0.22, uTime * 0.16));
        float billow = n1 * 0.65 + n2 * 0.35;

        vec3 sootCol = mix(vec3(0.04, 0.045, 0.06), vec3(0.11, 0.115, 0.135), billow);
        // Warm firelight scattering along the billowing underside of the ceiling smoke layer
        float underScatter = (1.0 - vertNorm) * smoothstep(0.32, 0.78, billow) * uFireGlow;
        sootCol += vec3(0.95, 0.34, 0.06) * underScatter * 0.42;

        float alpha = edgeX * edgeZ * vertMask * (0.45 + 0.55 * billow) * min(0.68, uSoot * 0.68);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(sootCol, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}
