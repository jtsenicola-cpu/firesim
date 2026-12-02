import * as THREE from 'three';
import { WaterGrid } from './fluid-grid.js';

const WATER_NOISE_GLSL = `
  float wHash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.53);
    return fract(p.x * p.y);
  }

  float wNoise2D(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = wHash21(i);
    float b = wHash21(i + vec2(1.0, 0.0));
    float c = wHash21(i + vec2(0.0, 1.0));
    float d = wHash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float wFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
      v += a * wNoise2D(p);
      p = rot * p * 2.08 + vec2(11.3, 27.9);
      a *= 0.5;
    }
    return v;
  }

  // Analytical multi-directional capillary ripple wave height + (dHdx, dHdz) gradient
  vec3 capillaryWave(vec2 p, float t, float heat) {
    float h = 0.0;
    vec2 grad = vec2(0.0);

    vec2 d1 = vec2(0.84, 0.54);
    float ph1 = dot(p, d1) * 7.5 - t * 3.1;
    h += sin(ph1) * 0.36;
    grad += d1 * cos(ph1) * (7.5 * 0.36);

    vec2 d2 = vec2(-0.62, 0.78);
    float ph2 = dot(p, d2) * 11.4 - t * 4.2;
    h += sin(ph2) * 0.26;
    grad += d2 * cos(ph2) * (11.4 * 0.26);

    vec2 d3 = vec2(0.31, -0.95);
    float ph3 = dot(p, d3) * 17.8 + t * 5.3;
    h += sin(ph3) * 0.16;
    grad += d3 * cos(ph3) * (17.8 * 0.16);

    vec2 d4 = vec2(-0.91, -0.41);
    float ph4 = dot(p, d4) * 26.5 - t * (6.4 + heat * 5.5);
    h += sin(ph4) * (0.09 + heat * 0.11);
    grad += d4 * cos(ph4) * (26.5 * (0.09 + heat * 0.11));

    return vec3(h, grad.x, grad.y);
  }

  // Dual-phase flowmap-advected capillary wave so ripples visibly travel with water currents
  vec3 flowAdvectedCapillary(vec2 worldXZ, vec2 flow, float t, float heat) {
    float cycle = 1.6;
    float p0 = fract(t / cycle);
    float p1 = fract(t / cycle + 0.5);
    float blend = abs(2.0 * p0 - 1.0);

    vec2 clampedFlow = clamp(flow, vec2(-2.2), vec2(2.2)) * 0.42;
    vec3 w0 = capillaryWave(worldXZ - clampedFlow * p0, t, heat);
    vec3 w1 = capillaryWave(worldXZ - clampedFlow * p1 + vec2(3.7, 5.1), t, heat);
    return mix(w0, w1, blend);
  }

  // Refracted caustic web interference pattern
  float waterCaustics(vec2 worldXZ, vec2 flow, float t) {
    vec2 p1 = worldXZ * 3.4 - flow * 0.18 + vec2(t * 0.42, -t * 0.31);
    vec2 p2 = worldXZ * 4.6 - flow * 0.14 + vec2(-t * 0.37, t * 0.48);
    float n1 = abs(wNoise2D(p1) * 2.0 - 1.0);
    float n2 = abs(wNoise2D(p2) * 2.0 - 1.0);
    float ridge = (1.0 - n1) * (1.0 - n2);
    return pow(clamp(ridge, 0.0, 1.0), 2.6);
  }
`;

function createCutawaySkirtGeometry(segments, span, isFront) {
  const vertCount = (segments + 1) * 2;
  const positions = new Float32Array(vertCount * 3);
  const depths = new Float32Array(vertCount);
  const rows = new Float32Array(vertCount);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const coord = (u - 0.5) * span;
    const topIdx = i * 2;
    const botIdx = i * 2 + 1;

    if (isFront) {
      positions[topIdx * 3] = coord;
      positions[botIdx * 3] = coord;
    } else {
      positions[topIdx * 3 + 2] = coord;
      positions[botIdx * 3 + 2] = coord;
    }

    rows[topIdx] = 1.0;
    rows[botIdx] = 0.0;
    uvs[topIdx * 2] = u;
    uvs[topIdx * 2 + 1] = 1.0;
    uvs[botIdx * 2] = u;
    uvs[botIdx * 2 + 1] = 0.0;

    if (i < segments) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));
  geom.setAttribute('aRow', new THREE.BufferAttribute(rows, 1));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  return geom;
}

function createCutawaySkirtMaterial(waterUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: waterUniforms.uTime,
      uHeat: waterUniforms.uHeat,
      uSoot: waterUniforms.uSoot
    },
    vertexShader: `
      attribute float aDepth;
      attribute float aRow;
      varying float vDepth;
      varying float vRow;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vDepth = aDepth;
        vRow = aRow;
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uHeat;
      uniform float uSoot;
      varying float vDepth;
      varying float vRow;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      ${WATER_NOISE_GLSL}

      void main() {
        float depthFade = smoothstep(0.012, 0.032, vDepth);
        if (depthFade < 0.01) discard;

        float subDepth = (1.0 - vRow) * vDepth;
        vec3 shallowCol = mix(vec3(0.08, 0.90, 1.0), vec3(0.24, 0.28, 0.42), uSoot * 0.55);
        vec3 deepCol = mix(vec3(0.0, 0.42, 0.90), vec3(0.08, 0.10, 0.20), uSoot * 0.55);
        vec3 col = mix(shallowCol, deepCol, clamp(1.0 - exp(-subDepth * 2.4), 0.0, 1.0));

        float caust = smoothstep(0.28, 0.58, waterCaustics(vec2(vWorldPos.x + vWorldPos.z, vWorldPos.y * 1.4), vec2(0.0), uTime));
        col += vec3(0.35, 0.96, 1.0) * caust * (0.34 * vRow + 0.12) * (1.0 - uSoot * 0.5);

        if (uHeat > 0.04) {
          float bub = smoothstep(0.70, 0.86, wNoise2D(vec2((vWorldPos.x + vWorldPos.z) * 9.0, vWorldPos.y * 12.0 - uTime * 3.8)));
          col = mix(col, vec3(0.95, 1.0, 1.0), bub * uHeat * 0.65);
        }

        float meniscus = smoothstep(0.86, 0.98, vRow);
        col = mix(col, vec3(0.92, 1.0, 1.0), meniscus * 0.72);

        float alpha = depthFade * mix(0.76, 0.92, clamp(vDepth * 1.4, 0.0, 1.0));
        alpha = max(alpha, meniscus * depthFade * 0.94);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

export class FloorWaterSystem {
  constructor(scene, floorIndex, baseY, width = 8.0, depth = 5.6, offsetX = 0, offsetZ = 0, options = null) {
    this.floorIndex = floorIndex;
    this.baseY = baseY;
    this.width = width;
    this.depth = depth;
    this.offsetX = offsetX;
    this.offsetZ = offsetZ;
    this.nx = options?.nx ?? 48;
    this.nz = options?.nz ?? 34;
    this.showSkirts = options?.showSkirts ?? true;

    this.grid = new WaterGrid(width, depth, this.nx, this.nz, {
      hasStairwell: options?.hasStairwell ?? true,
      reliefAmp: options?.reliefAmp,
      reliefFreq: options?.reliefFreq
    });
    this.h = this.grid.h;
    this.vel = this.grid.vel;

    // Top wave surface with per-vertex depth, horizontal flow velocity, and foam attributes
    this.geom = new THREE.PlaneGeometry(width, depth, this.nx - 1, this.nz - 1);
    this.geom.rotateX(-Math.PI / 2);

    const vertCount = this.nx * this.nz;
    this.depthAttr = new THREE.BufferAttribute(new Float32Array(vertCount), 1);
    this.flowAttr = new THREE.BufferAttribute(new Float32Array(vertCount * 2), 2);
    this.foamAttr = new THREE.BufferAttribute(new Float32Array(vertCount), 1);
    this.geom.setAttribute('aDepth', this.depthAttr);
    this.geom.setAttribute('aFlow', this.flowAttr);
    this.geom.setAttribute('aFoam', this.foamAttr);

    this.waterUniforms = {
      uTime: { value: 0 },
      uHeat: { value: 0 },
      uSoot: { value: 0 }
    };

    // Glossy thick Splatoon-style Electric-Cyan Ink-Water material with vibrant clearcoat highlights
    this.mat = new THREE.MeshPhysicalMaterial({
      color: 0x08d4ff,
      emissive: 0x0055aa,
      emissiveIntensity: 0.16,
      transparent: true,
      opacity: 0.97,
      roughness: 0.03,
      metalness: 0.02,
      ior: 1.38,
      reflectivity: 0.98,
      clearcoat: 1.0,
      clearcoatRoughness: 0.025,
      depthWrite: false,
      polygonOffset: Boolean(options?.polygonOffset),
      polygonOffsetFactor: options?.polygonOffset ? -1 : 0,
      polygonOffsetUnits: options?.polygonOffset ? -1 : 0
    });
    this.mat.customProgramCacheKey = () => 'floor-water-v2';

    this.mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.waterUniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uTime;
           attribute float aDepth;
           attribute vec2 aFlow;
           attribute float aFoam;
           varying vec2 vWaterUv;
           varying float vDepth;
           varying vec2 vFlow;
           varying float vFoam;
           varying vec3 vWaterWorldPos;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vWaterUv = uv;
           vDepth = aDepth;
           vFlow = aFlow;
           vFoam = aFoam;
           if (aDepth > 0.0004) {
             float waveAmp = min(0.0035, aDepth * 0.08);
             float micro = sin(position.x * 3.8 + uTime * 4.2) * cos(position.z * 4.1 - uTime * 3.4) * waveAmp;
             transformed.y += micro;
           }`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uTime;
           uniform float uHeat;
           uniform float uSoot;
           varying vec2 vWaterUv;
           varying float vDepth;
           varying vec2 vFlow;
           varying float vFoam;
           varying vec3 vWaterWorldPos;
           ${WATER_NOISE_GLSL}`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float edgeN = (wFbm(vWaterWorldPos.xz * 2.6 + vec2(0.0, uTime * 0.04)) - 0.5) * 0.0020;
           float effDepth = vDepth + edgeN;
           float puddleAlpha = smoothstep(0.0006, 0.0046, effDepth);
           if (puddleAlpha < 0.01) discard;

           // Compute flowAdvectedCapillary ONCE per fragment and reuse in normal + clearcoat chunks
           vec3 wRipple = flowAdvectedCapillary(vWaterWorldPos.xz, vFlow, uTime, uHeat);
           float wFlowSpeed = length(vFlow);
           float caust = waterCaustics(vWaterWorldPos.xz, vFlow, uTime);

           // Thick luminous Splatoon cyan-turquoise liquid ink depth ramp + cel-stepped caustics
           float dClamped = max(0.0, vDepth);
           vec3 transmittance = exp(-vec3(3.0, 1.25, 0.72) * dClamped * (2.4 + uSoot * 1.4));
           vec3 shallowCol = mix(vec3(0.08, 0.94, 1.0), vec3(0.24, 0.30, 0.44), uSoot * 0.52);
           vec3 deepCol = mix(vec3(0.0, 0.44, 0.94), vec3(0.08, 0.10, 0.20), uSoot * 0.55);
           vec3 bodyCol = mix(deepCol, shallowCol, clamp(transmittance.g, 0.0, 1.0));

           float celCaust = smoothstep(0.26, 0.56, caust);
           float caustAtten = smoothstep(0.002, 0.018, dClamped) * exp(-dClamped * 1.9) * (1.0 - uSoot * 0.55);
           bodyCol += vec3(0.45, 0.98, 1.0) * celCaust * caustAtten * 0.78;

           vec3 approxN = normalize(vec3(-wRipple.y * 0.028, 1.0, -wRipple.z * 0.028));
           vec3 viewDirW = normalize(cameraPosition - vWaterWorldPos);
           float ndotv = clamp(dot(approxN, viewDirW), 0.0, 1.0);
           float fresnel = 0.04 + 0.96 * pow(1.0 - ndotv, 3.4);

           // Crisp Splatoon glossy ink highlight sheen on ripple crests
           vec3 sunDirW = normalize(vec3(-0.36, 0.74, 0.56));
           float inkSpec = smoothstep(0.45, 0.78, pow(max(dot(approxN, normalize(sunDirW + viewDirW)), 0.0), 26.0));
           bodyCol = mix(bodyCol, vec3(0.65, 0.98, 1.0), fresnel * 0.58);
           bodyCol += vec3(0.95, 1.0, 1.0) * inkSpec * 0.55;

           float foamTex = wFbm(vWaterWorldPos.xz * 7.5 - vFlow * uTime * 0.25);
           float edgeMeniscus = smoothstep(0.0008, 0.0038, dClamped) * (1.0 - smoothstep(0.0048, 0.016, dClamped));
           float dynFoam = smoothstep(0.24, 0.62, vFoam * (0.65 + 0.7 * foamTex));
           float boilRings = uHeat > 0.04
             ? smoothstep(0.52, 0.76, wNoise2D(vWaterWorldPos.xz * 14.0 + vec2(uTime * 2.4, -uTime * 3.1))) * uHeat
             : 0.0;
           float foamMask = clamp(dynFoam * 0.92 + edgeMeniscus * 0.42 + boilRings * 0.72, 0.0, 1.0);

           vec3 foamCol = mix(vec3(0.96, 1.0, 1.0), vec3(0.72, 0.76, 0.86), uSoot * 0.42);
           diffuseColor.rgb = mix(bodyCol, foamCol, foamMask);

           float depthOpacity = mix(0.62, 0.96, 1.0 - exp(-dClamped * (12.0 + uSoot * 4.0)));
           float finalOpacity = clamp(max(depthOpacity, fresnel * 0.92) + foamMask * 0.35, 0.0, 0.98);
           diffuseColor.a *= puddleAlpha * finalOpacity;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float rFoam = clamp(vFoam * 0.85 + uHeat * 0.35, 0.0, 1.0);
           roughnessFactor = mix(0.032, 0.52, rFoam);`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             float rippleAmp = (0.016 + min(0.022, wFlowSpeed * 0.014) + vFoam * 0.012 + uHeat * 0.016)
               * smoothstep(0.0008, 0.008, vDepth);
             vec3 viewAxisX = normalize((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
             vec3 viewAxisZ = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
             normal = normalize(normal - viewAxisX * (wRipple.y * rippleAmp) - viewAxisZ * (wRipple.z * rippleAmp));
           }`
        )
        .replace(
          '#include <clearcoat_normal_fragment_maps>',
          `#include <clearcoat_normal_fragment_maps>
           #ifdef USE_CLEARCOAT
           {
             float rippleAmpC = (0.014 + min(0.018, wFlowSpeed * 0.011) + uHeat * 0.014)
               * smoothstep(0.0008, 0.008, vDepth);
             vec3 viewAxisXC = normalize((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
             vec3 viewAxisZC = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
             clearcoatNormal = normalize(clearcoatNormal - viewAxisXC * (wRipple.y * rippleAmpC) - viewAxisZC * (wRipple.z * rippleAmpC));
           }
           #endif`
        );
    };

    this.mesh = new THREE.Mesh(this.geom, this.mat);
    this.mesh.position.set(offsetX, baseY + (options?.surfaceBiasY ?? 0.005), offsetZ);
    this.mesh.visible = false;
    if (options?.noRaycast) {
      this.mesh.userData.noRaycast = true;
    }
    if (options?.renderOrder != null) {
      this.mesh.renderOrder = options.renderOrder;
    }
    scene.add(this.mesh);

    // Volumetric cutaway side-walls along open front (+Z) and left (-X) architectural faces
    if (this.showSkirts) {
      this.skirtMat = createCutawaySkirtMaterial(this.waterUniforms);
      this.frontSkirtGeom = createCutawaySkirtGeometry(this.nx - 1, width, true);
      this.frontSkirtMesh = new THREE.Mesh(this.frontSkirtGeom, this.skirtMat);
      this.frontSkirtMesh.position.set(offsetX, baseY + 0.002, offsetZ + depth * 0.5);
      this.frontSkirtMesh.visible = false;
      this.frontSkirtMesh.userData.noRaycast = true;
      scene.add(this.frontSkirtMesh);

      this.leftSkirtGeom = createCutawaySkirtGeometry(this.nz - 1, depth, false);
      this.leftSkirtMesh = new THREE.Mesh(this.leftSkirtGeom, this.skirtMat);
      this.leftSkirtMesh.position.set(offsetX - width * 0.5, baseY + 0.002, offsetZ);
      this.leftSkirtMesh.visible = false;
      this.leftSkirtMesh.userData.noRaycast = true;
      scene.add(this.leftSkirtMesh);
    } else {
      this.skirtMat = null;
      this.frontSkirtGeom = null;
      this.frontSkirtMesh = null;
      this.leftSkirtGeom = null;
      this.leftSkirtMesh = null;
    }

    // Compact 1-channel RedFormat wetness texture (4x lower upload bandwidth than RGBA)
    this.wetnessData = new Uint8Array(vertCount);
    this.wetnessTexture = new THREE.DataTexture(this.wetnessData, this.nx, this.nz, THREE.RedFormat);
    this.wetnessTexture.magFilter = THREE.LinearFilter;
    this.wetnessTexture.minFilter = THREE.LinearFilter;
    this.wetnessTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.wetnessTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.wetnessTexture.needsUpdate = true;
    this._hasWetness = false;
    this._spillScratch = [];
  }

  setSoot(soot) {
    this.waterUniforms.uSoot.value = Math.max(0, Math.min(1, soot || 0));
  }

  addWaterAt(worldX, worldZ, amount, options = null) {
    this.grid.addWaterAt(worldX - this.offsetX, worldZ - this.offsetZ, amount, options);
  }

  addVolumeAt(worldX, worldZ, volumeM3, options = null) {
    this.grid.addVolumeAt(worldX - this.offsetX, worldZ - this.offsetZ, volumeM3, options);
  }

  addSplashImpulse(worldX, worldZ, strength = 0.6, radius = 0.55, dirX = 0, dirZ = 0) {
    this.grid.addSplashImpulse(worldX - this.offsetX, worldZ - this.offsetZ, strength, radius, dirX, dirZ);
  }

  setBedElevationRect(minX, maxX, minZ, maxZ, elevation = 0) {
    this.grid.setBedElevationRect(minX - this.offsetX, maxX - this.offsetX, minZ - this.offsetZ, maxZ - this.offsetZ, elevation);
  }

  setBedElevationFn(fn) {
    if (typeof fn !== 'function') return;
    const ox = this.offsetX;
    const oz = this.offsetZ;
    this.grid.setBedElevationFn((lx, lz) => fn(lx + ox, lz + oz));
  }

  getBedElevationAt(worldX, worldZ) {
    return this.grid.getBedElevationAt(worldX - this.offsetX, worldZ - this.offsetZ);
  }

  getSurfaceYAt(worldX, worldZ) {
    const lx = worldX - this.offsetX;
    const lz = worldZ - this.offsetZ;
    return this.baseY + this.grid.getBedElevationAt(lx, lz) + this.grid.getDepthAt(lx, lz);
  }

  clearBreaches() {
    this.grid.clearBreaches();
  }

  setBreachedRect(minX, maxX, minZ, maxZ) {
    this.grid.setBreachedRect(minX - this.offsetX, maxX - this.offsetX, minZ - this.offsetZ, maxZ - this.offsetZ);
  }

  clearObstacles() {
    this.grid.clearObstacles();
  }

  setObstacleRect(minX, maxX, minZ, maxZ, isBlocked = true) {
    this.grid.setObstacleRect(minX - this.offsetX, maxX - this.offsetX, minZ - this.offsetZ, maxZ - this.offsetZ, isBlocked);
  }

  setOpenEdges(edges) {
    this.grid.setOpenEdges(edges);
  }

  clearOpenEdgeCells() {
    this.grid.clearOpenEdgeCells();
  }

  setOpenEdgeRect(minX, maxX, minZ, maxZ, isOpen = true) {
    this.grid.setOpenEdgeRect(minX - this.offsetX, maxX - this.offsetX, minZ - this.offsetZ, maxZ - this.offsetZ, isOpen);
  }

  getSpillPoints() {
    const src = this.grid.spillPoints;
    if (this.offsetX === 0 && this.offsetZ === 0) return src;
    const out = this._spillScratch;
    out.length = src.length;
    for (let i = 0; i < src.length; i++) {
      const sp = src[i];
      if (!out[i]) {
        out[i] = { x: 0, z: 0, amount: 0, isStairwell: false, isEdge: false };
      }
      out[i].x = sp.x + this.offsetX;
      out[i].z = sp.z + this.offsetZ;
      out[i].amount = sp.amount;
      out[i].isStairwell = Boolean(sp.isStairwell);
      out[i].isEdge = Boolean(sp.isEdge);
    }
    return out;
  }

  getDepthAt(worldX, worldZ) {
    return this.grid.getDepthAt(worldX - this.offsetX, worldZ - this.offsetZ);
  }

  clearThresholds() {
    this.grid.clearThresholds();
  }

  setThresholdRect(minX, maxX, minZ, maxZ, sillHeight = 0.04) {
    this.grid.setThresholdRect(
      minX - this.offsetX,
      maxX - this.offsetX,
      minZ - this.offsetZ,
      maxZ - this.offsetZ,
      sillHeight
    );
  }

  absorbAt(worldX, worldZ, radius = 0.5, maxAmount = 0.01) {
    return this.grid.absorbAt(worldX - this.offsetX, worldZ - this.offsetZ, radius, maxAmount);
  }

  triggerDamBreak(worldX, worldZ, dirX, dirZ, radius = 1.4, strength = 1.6) {
    this.grid.triggerDamBreak(worldX - this.offsetX, worldZ - this.offsetZ, dirX, dirZ, radius, strength);
  }

  getVelocityAt(worldX, worldZ) {
    return this.grid.getVelocityAt(worldX - this.offsetX, worldZ - this.offsetZ);
  }

  sampleSurfaceAt(worldX, worldZ) {
    return this.grid.sampleSurfaceAt(worldX - this.offsetX, worldZ - this.offsetZ);
  }

  getTotalVolume() {
    return this.grid.getTotalVolume();
  }

  getPhysicalVolume() {
    return this.grid.getPhysicalVolume();
  }

  getAverageWetness() {
    return this.grid.getAverageWetness();
  }

  step(dt, lowerFloorWater = null, floorTemp = 22, upperFloorWater = null, floorHeight = 2.8, options = null) {
    const t = this.waterUniforms.uTime.value + dt;
    this.waterUniforms.uTime.value = t;
    this.waterUniforms.uHeat.value = Math.min(1.0, Math.max(0.0, (floorTemp - 85) / 260));

    // O(1) idle fast-path for completely dry, un-wetted floors
    const gridActive = this.grid.isActive ? this.grid.isActive() : (this.grid.getTotalVolume() > 0 || this.grid.getAverageWetness() > 0);
    if (!this.mesh.visible && !this._hasWetness && !gridActive) {
      this.grid.spillPoints.length = 0;
      this.grid.edgeOutflows.length = 0;
      return;
    }

    const totalVolume = this.grid.step(
      dt,
      lowerFloorWater ? lowerFloorWater.grid : null,
      floorTemp,
      upperFloorWater ? upperFloorWater.grid : null,
      floorHeight,
      options
    );

    const nx = this.nx;
    const nz = this.nz;
    const len = this.h.length;
    const posArr = this.geom.attributes.position.array;
    const depthArr = this.depthAttr.array;
    const flowArr = this.flowAttr.array;
    const foamArr = this.foamAttr.array;
    const wetGrid = this.grid.wetness;
    const wetTex = this.wetnessData;
    const breached = this.grid.breached;
    const blocked = this.grid.blocked;
    const bedArr = this.grid.bedElevation;
    const vxGrid = this.grid.vx;
    const vzGrid = this.grid.vz;
    const foamGrid = this.grid.foam;

    let anyWet = false;
    let wetTexDirty = false;
    let renderableVol = 0;
    let maxMeshDelta = 0;

    for (let i = 0; i < len; i++) {
      const isMasked = breached[i] === 1 || blocked[i] === 1;
      const d = isMasked ? 0 : this.h[i];
      renderableVol += d;

      const wVal = isMasked ? 0 : wetGrid[i];
      if (wVal > 0.005) anyWet = true;
      const byteW = wVal <= 0 ? 0 : (wVal >= 1 ? 255 : (wVal * 255) | 0);
      if (wetTex[i] !== byteW) {
        wetTex[i] = byteW;
        wetTexDirty = true;
      }
    }

    if (wetTexDirty || (this._hasWetness && !anyWet)) {
      this.wetnessTexture.needsUpdate = true;
    }
    this._hasWetness = anyWet;

    const visible = totalVolume > 0.005 && renderableVol > 0.005;
    const justBecameVisible = visible && !this.mesh.visible;
    this.mesh.visible = visible;

    if (visible) {
      for (let i = 0; i < len; i++) {
        const isMasked = breached[i] === 1 || blocked[i] === 1;
        const depth = isMasked ? 0 : this.h[i];
        const prevD = depthArr[i];
        const deltaD = Math.abs(depth - prevD);
        if (deltaD > maxMeshDelta) maxMeshDelta = deltaD;

        depthArr[i] = depth;
        const i2 = i * 2;
        const vx = vxGrid[i];
        const vz = vzGrid[i];
        const fDelta = Math.abs(vx - flowArr[i2]) + Math.abs(vz - flowArr[i2 + 1]);
        if (fDelta * 0.02 > maxMeshDelta) maxMeshDelta = fDelta * 0.02;
        flowArr[i2] = vx;
        flowArr[i2 + 1] = vz;

        const fm = isMasked ? 0 : foamGrid[i];
        if (Math.abs(fm - foamArr[i]) * 0.05 > maxMeshDelta) maxMeshDelta = Math.abs(fm - foamArr[i]) * 0.05;
        foamArr[i] = fm;
        const bedY = bedArr[i];
        posArr[i * 3 + 1] = depth > 0.0004 ? bedY + depth : bedY - 0.004;
      }

      // Skip GPU attribute uploads + normal recompute if water surface is settled
      if (justBecameVisible || maxMeshDelta > 0.00045) {
        this.geom.attributes.position.needsUpdate = true;
        this.depthAttr.needsUpdate = true;
        this.flowAttr.needsUpdate = true;
        this.foamAttr.needsUpdate = true;

        // Smooth analytical heightfield normals ignoring breached/blocked/dry drop-offs
        const normArr = this.geom.attributes.normal.array;
        const inv2Dx = 1.0 / (2.0 * this.grid.dx);
        const inv2Dz = 1.0 / (2.0 * this.grid.dz);
        for (let z = 0; z < nz; z++) {
          const zPrev = z > 0 ? z - 1 : 0;
          const zNext = z < nz - 1 ? z + 1 : nz - 1;
          const rowOff = z * nx;
          const prevRowOff = zPrev * nx;
          const nextRowOff = zNext * nx;
          for (let x = 0; x < nx; x++) {
            const idx = rowOff + x;
            const dC = depthArr[idx];
            if (dC <= 0.0004) {
              const n3 = idx * 3;
              normArr[n3] = 0;
              normArr[n3 + 1] = 1;
              normArr[n3 + 2] = 0;
              continue;
            }
            const etaC = bedArr[idx] + dC;
            const idxL = x > 0 ? idx - 1 : idx;
            const idxR = x < nx - 1 ? idx + 1 : idx;
            const idxU = prevRowOff + x;
            const idxD = nextRowOff + x;

            const etaL = (blocked[idxL] || breached[idxL] || depthArr[idxL] <= 0.0004) ? etaC : (bedArr[idxL] + depthArr[idxL]);
            const etaR = (blocked[idxR] || breached[idxR] || depthArr[idxR] <= 0.0004) ? etaC : (bedArr[idxR] + depthArr[idxR]);
            const etaU = (blocked[idxU] || breached[idxU] || depthArr[idxU] <= 0.0004) ? etaC : (bedArr[idxU] + depthArr[idxU]);
            const etaD = (blocked[idxD] || breached[idxD] || depthArr[idxD] <= 0.0004) ? etaC : (bedArr[idxD] + depthArr[idxD]);

            const dhdx = (etaR - etaL) * inv2Dx;
            const dhdz = (etaD - etaU) * inv2Dz;
            const invLen = 1.0 / Math.sqrt(dhdx * dhdx + 1.0 + dhdz * dhdz);
            const n3 = idx * 3;
            normArr[n3] = -dhdx * invLen;
            normArr[n3 + 1] = invLen;
            normArr[n3 + 2] = -dhdz * invLen;
          }
        }
        this.geom.attributes.normal.needsUpdate = true;

        // Update cutaway volumetric front (+Z, row nz - 1) and left (-X, col 0) skirts
        if (this.showSkirts && this.frontSkirtGeom && this.leftSkirtGeom) {
          let frontMax = 0;
          const frontPosArr = this.frontSkirtGeom.attributes.position.array;
          const frontDepthArr = this.frontSkirtGeom.attributes.aDepth.array;
          const lastRow = (nz - 1) * nx;
          for (let x = 0; x < nx; x++) {
            const d = depthArr[lastRow + x];
            if (d > frontMax) frontMax = d;
            const topIdx = x * 2;
            frontPosArr[topIdx * 3 + 1] = d > 0.001 ? d + 0.003 : 0;
            frontDepthArr[topIdx] = d;
            frontDepthArr[topIdx + 1] = d;
          }
          this.frontSkirtMesh.visible = frontMax > 0.012;
          if (this.frontSkirtMesh.visible) {
            this.frontSkirtGeom.attributes.position.needsUpdate = true;
            this.frontSkirtGeom.attributes.aDepth.needsUpdate = true;
          }

          let leftMax = 0;
          const leftPosArr = this.leftSkirtGeom.attributes.position.array;
          const leftDepthArr = this.leftSkirtGeom.attributes.aDepth.array;
          for (let z = 0; z < nz; z++) {
            const d = depthArr[z * nx];
            if (d > leftMax) leftMax = d;
            const topIdx = z * 2;
            leftPosArr[topIdx * 3 + 1] = d > 0.001 ? d + 0.003 : 0;
            leftDepthArr[topIdx] = d;
            leftDepthArr[topIdx + 1] = d;
          }
          this.leftSkirtMesh.visible = leftMax > 0.012;
          if (this.leftSkirtMesh.visible) {
            this.leftSkirtGeom.attributes.position.needsUpdate = true;
            this.leftSkirtGeom.attributes.aDepth.needsUpdate = true;
          }
        }
      }
    } else {
      if (this.frontSkirtMesh) this.frontSkirtMesh.visible = false;
      if (this.leftSkirtMesh) this.leftSkirtMesh.visible = false;
    }
  }

  drain() {
    this.grid.drain();
    this.depthAttr.array.fill(0);
    this.flowAttr.array.fill(0);
    this.foamAttr.array.fill(0);
    this.depthAttr.needsUpdate = true;
    this.flowAttr.needsUpdate = true;
    this.foamAttr.needsUpdate = true;
    this.wetnessData.fill(0);
    this.wetnessTexture.needsUpdate = true;
    this._hasWetness = false;
    this.mesh.visible = false;
    if (this.frontSkirtMesh) this.frontSkirtMesh.visible = false;
    if (this.leftSkirtMesh) this.leftSkirtMesh.visible = false;
  }
}
