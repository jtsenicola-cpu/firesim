import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { setMaxTextureAnisotropy } from './textures.js';
import { createSkyDomeMaterial } from './shaders.js';

export function createRendererRig({
  container,
  neighborhoodCenterX,
  neighborhoodCenterZ,
  isMobileViewport,
  isMobileDevice
}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x56ccf2);
  scene.fog = new THREE.FogExp2(0x7be0ff, 0.0028);

  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 420);

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  const initDpr = Math.min(window.devicePixelRatio, isMobileViewport() ? 1.35 : 1.15);
  renderer.setPixelRatio(initDpr);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.14;
  container.appendChild(renderer.domElement);
  setMaxTextureAnisotropy(renderer.capabilities.getMaxAnisotropy());

  // Sun-drenched Inkopolis daylight sky + neon-bounce studio PBR environment map
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x47b8ff);
  const envSkyLight = new THREE.Mesh(
    new THREE.SphereGeometry(20, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0x32a8ff, side: THREE.BackSide })
  );
  envScene.add(envSkyLight);
  const envSunPatch = new THREE.Mesh(
    new THREE.SphereGeometry(3.4, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff7cc })
  );
  envSunPatch.position.set(-10, 16, 12);
  envScene.add(envSunPatch);
  const envAquaBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 8),
    new THREE.MeshBasicMaterial({ color: 0x38f2d8, side: THREE.DoubleSide })
  );
  envAquaBounce.position.set(0, -2.5, 16);
  envScene.add(envAquaBounce);
  const envCoralHorizon = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 6),
    new THREE.MeshBasicMaterial({ color: 0xff9ec4, side: THREE.DoubleSide })
  );
  envCoralHorizon.position.set(0, 1.8, -16);
  envScene.add(envCoralHorizon);
  scene.environment = pmremGenerator.fromScene(envScene, 0.04).texture;
  scene.environmentIntensity = 0.78;
  envScene.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) obj.material.dispose();
  });
  pmremGenerator.dispose();

  // True HDR HalfFloat + Half-Res Bloom Post-Processing Pipeline (high FPS on both desktop & mobile)
  const composerTarget = new THREE.WebGLRenderTarget(
    Math.max(1, Math.floor(window.innerWidth * initDpr)),
    Math.max(1, Math.floor(window.innerHeight * initDpr)),
    {
      type: THREE.HalfFloatType,
      samples: 0
    }
  );
  const composer = new EffectComposer(renderer, composerTarget);
  composer.setPixelRatio(initDpr);
  composer.addPass(new RenderPass(scene, camera));
  const bloomScale = 0.5;
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(
      Math.max(1, Math.floor(window.innerWidth * bloomScale)),
      Math.max(1, Math.floor(window.innerHeight * bloomScale))
    ),
    0.26,
    0.45,
    1.15
  );
  composer.addPass(bloomPass);

  // Consolidated Stylized Post-Process + ACES Filmic Tone Mapping + sRGB Output (eliminates separate OutputPass blit!)
  const cinematicPass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uTime: { value: 0 },
      uExposure: { value: 1.14 },
      uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform float uExposure;
      uniform vec2 uResolution;
      varying vec2 vUv;

      vec3 acesToneMap(vec3 x) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }

      vec3 splatSample(vec2 uv) {
        vec3 hdr = texture2D(tDiffuse, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
        return pow(acesToneMap(hdr * uExposure), vec3(1.0 / 2.2));
      }

      void main() {
        vec2 texel = 1.0 / max(uResolution, vec2(1.0));
        vec3 col = splatSample(vUv);

        // 1. Fast 5-tap cross-gradient Splatoon ink-line edge detection (44% fewer texture fetches than 9-tap Sobel)
        vec3 tc = splatSample(vUv + vec2(0.0, texel.y));
        vec3 bc = splatSample(vUv - vec2(0.0, texel.y));
        vec3 ml = splatSample(vUv - vec2(texel.x, 0.0));
        vec3 mr = splatSample(vUv + vec2(texel.x, 0.0));

        float edgeMag = (length(mr - ml) + length(tc - bc)) * 2.4;
        // Protect bright sky / glowing neon highlights from noisy outlines while crisply outlining architecture & characters
        float luma = dot(col, vec3(0.299, 0.587, 0.114));
        float outlineStrength = smoothstep(0.34, 0.92, edgeMag) * (1.0 - smoothstep(0.86, 1.02, luma) * 0.55);
        vec3 inkLineCol = vec3(0.075, 0.085, 0.165);
        col = mix(col, inkLineCol, outlineStrength * 0.58);

        // 2. Vibrant Splatoon pop-art saturation & punchy sunlit color grade
        float postLuma = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(vec3(postLuma), col, 1.24);
        // Cool cobalt shadow tint + warm sunlit highlight pop (signature Nintendo stylized daylight)
        vec3 shadowTint = col * vec3(0.93, 0.98, 1.12) + vec3(0.014, 0.022, 0.048);
        vec3 hiTint = col * vec3(1.04, 1.02, 0.96);
        col = mix(shadowTint, hiTint, smoothstep(0.18, 0.72, postLuma));

        // 3. Subtle graphic Ben-Day halftone dot accent in mid-dark shadows (iconic Splatoon print vibe)
        vec2 px = vUv * uResolution;
        vec2 rotPx = vec2(px.x * 0.866 - px.y * 0.5, px.x * 0.5 + px.y * 0.866) / 6.5;
        float dotDist = length(fract(rotPx) - 0.5);
        float shadowBand = (1.0 - smoothstep(0.12, 0.44, postLuma)) * smoothstep(0.02, 0.14, postLuma);
        float halftone = smoothstep(0.32, 0.18, dotDist) * shadowBand;
        col = mix(col, col * vec3(0.84, 0.88, 1.06), halftone * 0.24);

        // 4. Clean subtle edge framing (keeps the frame crisp & lively, never dark/moody)
        float dist = length(vUv - 0.5);
        float vig = smoothstep(1.08, 0.42, dist);
        col *= mix(0.90, 1.0, vig);

        // Gentle punchy S-curve contrast
        col = clamp((col - 0.5) * 1.06 + 0.5, 0.0, 1.0);

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
  composer.addPass(cinematicPass);

  // Graphics Quality Preset controller ('high' | 'medium' | 'low')
  // In 'low' mode, composer.render() bypasses EffectComposer and renders directly for maximum FPS!
  let qualityPreset = 'high';
  const _origComposerRender = composer.render.bind(composer);
  composer.render = (deltaTime) => {
    if (qualityPreset === 'low') {
      renderer.render(scene, camera);
    } else {
      _origComposerRender(deltaTime);
    }
  };

  function setQualityPreset(preset = 'high') {
    const p = preset === 'low' || preset === 'medium' ? preset : 'high';
    qualityPreset = p;
    bloomPass.enabled = p === 'high';
    cinematicPass.enabled = p !== 'low';
    renderer.shadowMap.enabled = p !== 'low';
    if (p !== 'low') {
      renderer.shadowMap.needsUpdate = true;
    }
    const maxDpr = p === 'high' ? initDpr : (p === 'medium' ? Math.min(initDpr, 1.0) : Math.min(initDpr, 0.82));
    renderer.setPixelRatio(maxDpr);
    composer.setPixelRatio(maxDpr);
    return qualityPreset;
  }

  function getQualityPreset() {
    return qualityPreset;
  }

  // Sun-Drenched Splatoon Stylized Sky Dome
  const skyDomeMat = createSkyDomeMaterial();
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(240, 24, 16), skyDomeMat);
  skyDome.position.set(neighborhoodCenterX, 0, neighborhoodCenterZ);
  skyDome.userData.noRaycast = true;
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(neighborhoodCenterX, 3.8, neighborhoodCenterZ);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.485;
  controls.minDistance = 3.2;
  controls.maxDistance = 160.0;
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

  return {
    scene,
    camera,
    renderer,
    composer,
    bloomPass,
    bloomScale,
    cinematicPass,
    skyDome,
    skyDomeMat,
    controls,
    initDpr,
    setQualityPreset,
    getQualityPreset
  };
}
