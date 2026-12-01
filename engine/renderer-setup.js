import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { setMaxTextureAnisotropy } from '../textures.js';
import { createSkyDomeMaterial } from '../shaders.js';

export function createRendererRig({
  container,
  neighborhoodCenterX,
  neighborhoodCenterZ,
  isMobileViewport,
  isMobileDevice
}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070a10);
  scene.fog = new THREE.FogExp2(0x070a10, 0.0042);

  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 420);

  const renderer = new THREE.WebGLRenderer({ antialias: !isMobileDevice, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  const initDpr = Math.min(window.devicePixelRatio, isMobileViewport() ? 1.5 : 2);
  renderer.setPixelRatio(initDpr);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  container.appendChild(renderer.domElement);
  setMaxTextureAnisotropy(renderer.capabilities.getMaxAnisotropy());

  // Custom moonlit night-sky + warm urban-horizon PBR environment map
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b1220);
  const envSkyLight = new THREE.Mesh(
    new THREE.SphereGeometry(20, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0x16243d, side: THREE.BackSide })
  );
  envScene.add(envSkyLight);
  const envMoonPatch = new THREE.Mesh(
    new THREE.SphereGeometry(2.6, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0xbfd8ff })
  );
  envMoonPatch.position.set(8, 15, 14);
  envScene.add(envMoonPatch);
  const envWarmHorizon = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 4),
    new THREE.MeshBasicMaterial({ color: 0x3b2c22, side: THREE.DoubleSide })
  );
  envWarmHorizon.position.set(0, 1.5, -16);
  envScene.add(envWarmHorizon);
  scene.environment = pmremGenerator.fromScene(envScene, 0.06).texture;
  scene.environmentIntensity = 0.42;
  envScene.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) obj.material.dispose();
  });
  pmremGenerator.dispose();

  // True HDR HalfFloat + Desktop MSAA Post-Processing Pipeline
  const composerTarget = new THREE.WebGLRenderTarget(
    Math.max(1, Math.floor(window.innerWidth * initDpr)),
    Math.max(1, Math.floor(window.innerHeight * initDpr)),
    {
      type: THREE.HalfFloatType,
      samples: isMobileDevice ? 0 : 4
    }
  );
  const composer = new EffectComposer(renderer, composerTarget);
  composer.setPixelRatio(initDpr);
  composer.addPass(new RenderPass(scene, camera));
  const bloomScale = isMobileDevice ? 0.5 : 1.0;
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(
      Math.max(1, Math.floor(window.innerWidth * bloomScale)),
      Math.max(1, Math.floor(window.innerHeight * bloomScale))
    ),
    0.42,
    0.55,
    1.05
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  const cinematicPass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uTime: { value: 0 }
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
      varying vec2 vUv;
      void main() {
        vec2 center = vUv - 0.5;
        float dist = length(center);
        vec2 caOffset = center * dist * 0.0036;
        float r = texture2D(tDiffuse, vUv + caOffset).r;
        float g = texture2D(tDiffuse, vUv).g;
        float b = texture2D(tDiffuse, vUv - caOffset).b;
        vec3 col = vec3(r, g, b);

        float luma = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(col * vec3(0.95, 0.98, 1.05), col * vec3(1.03, 1.0, 0.96), smoothstep(0.15, 0.75, luma));

        float vig = smoothstep(0.96, 0.28, dist);
        col *= mix(0.72, 1.0, vig);
        float grain = (fract(sin(dot(vUv * (uTime + 1.0), vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.011;
        col += grain;

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `
  });
  composer.addPass(cinematicPass);

  // Atmospheric Procedural Night Sky Dome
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
    cinematicPass,
    skyDome,
    skyDomeMat,
    controls,
    initDpr
  };
}
