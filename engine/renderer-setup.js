import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { setMaxTextureAnisotropy } from './textures.js';
import { createSkyDomeMaterial, setStylizedShaderBlend } from './shaders.js';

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
  const stylizedEnvTex = pmremGenerator.fromScene(envScene, 0.04).texture;
  envScene.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) obj.material.dispose();
  });

  // Unreal-style Physical Atmospheric Sky (Nishita Rayleigh/Mie scattering) baked into HDRI IBL!
  const photorealSky = new Sky();
  photorealSky.scale.setScalar(380);
  const skyU = photorealSky.material.uniforms;
  skyU.turbidity.value = 2.6;
  skyU.rayleigh.value = 2.25;
  skyU.mieCoefficient.value = 0.004;
  skyU.mieDirectionalG.value = 0.80;
  const sunPhi = THREE.MathUtils.degToRad(90 - 26); // crisp golden-blue daylight 26 deg elevation
  const sunTheta = THREE.MathUtils.degToRad(142);
  const sunVec = new THREE.Vector3().setFromSphericalCoords(1, sunPhi, sunTheta);
  skyU.sunPosition.value.copy(sunVec);
  const physEnvScene = new THREE.Scene();
  const skyClone = new Sky();
  skyClone.scale.setScalar(20);
  skyClone.material.uniforms.turbidity.value = 2.6;
  skyClone.material.uniforms.rayleigh.value = 2.25;
  skyClone.material.uniforms.mieCoefficient.value = 0.004;
  skyClone.material.uniforms.mieDirectionalG.value = 0.80;
  skyClone.material.uniforms.sunPosition.value.copy(sunVec);
  physEnvScene.add(skyClone);
  const photorealEnvTex = pmremGenerator.fromScene(physEnvScene, 0.02).texture;
  skyClone.geometry.dispose();
  skyClone.material.dispose();
  pmremGenerator.dispose();

  scene.environment = stylizedEnvTex;
  scene.environmentIntensity = 0.78;

  // True HDR HalfFloat + GTAO (Unreal Photoreal mode) + Half-Res Bloom Post-Processing Pipeline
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

  const gtaoPass = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
  gtaoPass.output = GTAOPass.OUTPUT.Default;
  gtaoPass.updateGtaoMaterial({
    radius: 0.68,
    distanceExponent: 1.6,
    thickness: 1.15,
    scale: 1.55,
    samples: 14
  });
  gtaoPass.enabled = false;
  composer.addPass(gtaoPass);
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

  // Consolidated Post-Process + ACES/AgX Filmic Tone Mapping + sRGB Output (Stylized OR Unreal Photoreal!)
  const cinematicPass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uTime: { value: 0 },
      uExposure: { value: 1.14 },
      uPhotoreal: { value: 0.0 },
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
      uniform float uPhotoreal;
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
        vec3 col = splatSample(vUv);

        if (uPhotoreal > 0.5) {
          // Unreal Engine Filmic PBR Grading: clean anti-aliased luminance contrast, warm sunlit rolloff, subtle vignette & micro grain
          float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
          // Subtle cinematic warmth in highlights, grounded cool-neutral shadows + richer UE5 contrast
          vec3 coolShad = col * vec3(0.92, 0.96, 1.04);
          vec3 warmHi = col * vec3(1.04, 1.01, 0.95);
          col = mix(coolShad, warmHi, smoothstep(0.15, 0.78, luma));
          // Filmic S-curve contrast without cartoon saturation
          col = mix(vec3(luma), col, 1.08);
          col = mix(col, col * col * (3.0 - 2.0 * col), 0.14);
          col = clamp((col - 0.5) * 1.10 + 0.5, 0.0, 1.0);
          float dist = length(vUv - 0.5);
          col *= mix(0.88, 1.0, smoothstep(0.95, 0.32, dist));
          float grain = (fract(sin(dot(vUv * uResolution + uTime * 37.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.014;
          col = clamp(col + grain, 0.0, 1.0);
          gl_FragColor = vec4(col, 1.0);
          return;
        }

        vec2 texel = 1.0 / max(uResolution, vec2(1.0));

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

  // Graphics Quality Preset ('high' | 'medium' | 'low') & Render Style ('stylized' | 'photoreal')
  let qualityPreset = 'high';
  let renderStyle = 'stylized';
  const _origComposerRender = composer.render.bind(composer);
  composer.render = (deltaTime) => {
    if (qualityPreset === 'low') {
      renderer.render(scene, camera);
    } else {
      _origComposerRender(deltaTime);
    }
  };

  function _syncPostPasses() {
    const isPhotoreal = renderStyle === 'photoreal';
    gtaoPass.enabled = isPhotoreal && qualityPreset === 'high';
    bloomPass.enabled = qualityPreset === 'high';
    bloomPass.strength = isPhotoreal ? 0.14 : 0.26;
    cinematicPass.enabled = qualityPreset !== 'low';
    cinematicPass.uniforms.uPhotoreal.value = isPhotoreal ? 1.0 : 0.0;
    cinematicPass.uniforms.uExposure.value = isPhotoreal ? 0.86 : 1.14;
  }

  let customPhotorealEnvTex = null;
  let customPhotorealBgTex = null;

  function setCustomPhotorealHDRI(envMap, backgroundMap = null) {
    customPhotorealEnvTex = envMap || null;
    customPhotorealBgTex = backgroundMap || null;
    if (renderStyle === 'photoreal') {
      setRenderStyle('photoreal');
    }
  }

  function setRenderStyle(style = 'stylized') {
    const s = style === 'photoreal' ? 'photoreal' : 'stylized';
    renderStyle = s;
    const isPhotoreal = s === 'photoreal';
    setStylizedShaderBlend(isPhotoreal ? 0.0 : 1.0);
    scene.environment = isPhotoreal ? (customPhotorealEnvTex || photorealEnvTex) : stylizedEnvTex;
    scene.environmentIntensity = isPhotoreal ? (customPhotorealEnvTex ? 0.58 : 0.42) : 0.78;
    scene.background = isPhotoreal && customPhotorealBgTex
      ? customPhotorealBgTex
      : new THREE.Color(isPhotoreal ? 0xc2d3e5 : 0x56ccf2);
    scene.fog = new THREE.FogExp2(isPhotoreal ? 0xd2dce8 : 0x7be0ff, isPhotoreal ? 0.0042 : 0.0028);
    skyDome.visible = !isPhotoreal;
    photorealSky.visible = isPhotoreal && !customPhotorealBgTex;
    _syncPostPasses();
    renderer.shadowMap.needsUpdate = true;
    return renderStyle;
  }

  function getRenderStyle() {
    return renderStyle;
  }

  function setQualityPreset(preset = 'high') {
    const p = preset === 'low' || preset === 'medium' ? preset : 'high';
    qualityPreset = p;
    renderer.shadowMap.enabled = p !== 'low';
    if (p !== 'low') {
      renderer.shadowMap.needsUpdate = true;
    }
    _syncPostPasses();
    const maxDpr = p === 'high' ? initDpr : (p === 'medium' ? Math.min(initDpr, 1.0) : Math.min(initDpr, 0.82));
    renderer.setPixelRatio(maxDpr);
    composer.setPixelRatio(maxDpr);
    return qualityPreset;
  }

  function getQualityPreset() {
    return qualityPreset;
  }

  // Sun-Drenched Splatoon Stylized Sky Dome + Unreal Physical Sky (toggled via setRenderStyle)
  const skyDomeMat = createSkyDomeMaterial();
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(240, 24, 16), skyDomeMat);
  skyDome.position.set(neighborhoodCenterX, 0, neighborhoodCenterZ);
  skyDome.userData.noRaycast = true;
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  photorealSky.position.set(neighborhoodCenterX, 0, neighborhoodCenterZ);
  photorealSky.visible = false;
  photorealSky.userData.noRaycast = true;
  photorealSky.frustumCulled = false;
  scene.add(photorealSky);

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
    gtaoPass,
    bloomScale,
    cinematicPass,
    skyDome,
    skyDomeMat,
    photorealSky,
    controls,
    initDpr,
    setQualityPreset,
    getQualityPreset,
    setRenderStyle,
    getRenderStyle,
    setCustomPhotorealHDRI
  };
}
