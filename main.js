import * as THREE from 'three';
import { createRendererRig } from './engine/renderer-setup.js';
import { createHoseAndWaterfallFx } from './engine/hose-fx.js';
import { createParticlePools, createFractureAssets, MAX_RUBBLE, MAX_TIMBER } from './engine/fracture-geoms.js';
import { buildNeighborhood, HOUSE_CONFIGS, FLOOR_HEIGHT, NUM_FLOORS } from './building.js';
import { findHouseAt } from './neighborhood.js';
import { FloorWaterSystem } from './fluid.js';
import { transferHouseEdgeOutflowsToOutdoor, coupleOutdoorToHouseFloor0 } from './fluid-grid.js';
import {
  createAsphaltTextures,
  createGrassTextures,
  createConcreteTextures
} from './textures.js';
import {
  applySurfacePhysicsShader,
  applySplatoonStyleToObject,
  applySplatoonToonShader,
  updateSharedSurfaceTime,
  createTornadoFunnelMaterial,
  createTornadoCloudCapMaterial,
  createTornadoDebrisCollarMaterial,
  createFlashFloodWaveMaterial,
  createSeismicFissureMaterial,
  createMeteorCoreMaterial,
  createMeteorTrailMaterial,
  createShockwaveRingMaterial,
  createCraterDecalMaterial
} from './shaders.js';
import { stepThermalCompartments, coolCompartmentGas, suppressItemWithWater } from './thermal.js';
import { CharField } from './char-field.js';
import { damageBlock, applyCollapseImpactDamage, applyBlastLoadToBlocks, computeWallHoleSubBoxes, stepStructuralIntegrity } from './destruction.js';
import { FireAudioEngine } from './audio.js';
import { TerrainDeformer } from './terrain.js';
import { PhysicsWorld } from './physics.js';
import { WATER_DENSITY, computeBuoyancyStep, shouldFloatRelease } from './buoyancy.js';
import {
  createTornado,
  stepTornado,
  getFunnelCenterAtHeight,
  computeTornadoWindAt,
  computeTornadoBodyForce,
  computeTornadoStructuralDamage,
  shouldTornadoShatterWindow
} from './tornado.js';
import {
  createFlashFlood,
  boostFlashFlood,
  stepFlashFlood,
  computeFloodSurfaceAt,
  computeFloodBodyForce,
  computeFloodStructuralDamage,
  shouldFloodShatterWindow,
  createEarthquake,
  triggerEarthquakeAftershock,
  stepEarthquake,
  computeQuakeGroundAccel,
  computeQuakeBodyForce,
  computeQuakeStructuralDamage,
  shouldQuakeShatterWindow,
  createMeteor,
  stepMeteor,
  computeMeteorImpactDamage,
  computeMeteorBlastForce,
  shouldMeteorShatterWindow
} from './disasters.js';
import {
  GAME_MODES,
  ARENA_BOUNDS,
  ARENA_CENTER,
  FISTS_SPEC,
  WEAPON_TYPES,
  WEAPON_SPECS,
  normalizeGameMode,
  createDeathmatchState,
  spawnDeathmatchWeapon,
  spawnDeathmatchFire,
  joinDeathmatchAsFighter,
  leaveDeathmatchPlayer,
  setDeathmatchPlayerInput,
  getPlayerFighter,
  findNearbyPlayerInteractable,
  stepDeathmatch,
  restartDeathmatch
} from './deathmatch.js';
import { DeathmatchVisualManager } from './deathmatch-renderer.js';
import {
  TOWN_NAME,
  FILIPINO_BUILDINGS,
  FILIPINO_PROPS,
  createFilipinoTownState,
  damageTownObject,
  damageTownPart,
  igniteTownObject,
  extinguishTownObject,
  stepTownObjects,
  stepTownStructuralIntegrity,
  syncDynamicTownObjectTransform,
  applyExplosionToTown,
  applyTornadoToTown,
  applyFloodToTown,
  applyEarthquakeToTown,
  applyMeteorToTown,
  distanceToTownObjectAABB
} from './filipino-town.js';
import { buildFilipinoTown } from './filipino-town-renderer.js';

const container = document.getElementById('canvas-container');
const isMobileViewport = () => window.matchMedia('(max-width: 640px)').matches;
const isMobileDevice = isMobileViewport() || window.matchMedia('(pointer: coarse)').matches;
const MOBILE_FX_SCALE = isMobileDevice ? 0.55 : 1.0;

function triggerHaptic(pattern) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {}
}

const NEIGHBORHOOD_CENTER_X = HOUSE_CONFIGS.reduce((sum, c) => sum + c.offsetX, 0) / HOUSE_CONFIGS.length;
const NEIGHBORHOOD_CENTER_Z = HOUSE_CONFIGS.reduce((sum, c) => sum + c.offsetZ, 0) / HOUSE_CONFIGS.length;
let focusedHouseIndex = null;

const {
  scene,
  camera,
  renderer,
  composer,
  bloomPass,
  bloomScale,
  cinematicPass,
  skyDome,
  skyDomeMat,
  controls
} = createRendererRig({
  container,
  neighborhoodCenterX: NEIGHBORHOOD_CENTER_X,
  neighborhoodCenterZ: NEIGHBORHOOD_CENTER_Z,
  isMobileViewport,
  isMobileDevice
});
controls.enabled = false;

let lastWasPortrait = window.innerWidth < window.innerHeight;
let cachedCanvasRect = renderer.domElement.getBoundingClientRect();

function updateCameraFraming() {
  camera.aspect = window.innerWidth / window.innerHeight;
  const isPortrait = camera.aspect < 1.0;
  lastWasPortrait = isPortrait;
  camera.fov = isPortrait ? 58 : 44;
  if (focusedHouseIndex === null) {
    camera.position.set(
      NEIGHBORHOOD_CENTER_X - (isPortrait ? 2.9 : 3.7),
      isPortrait ? 14.5 : 11.5,
      NEIGHBORHOOD_CENTER_Z + (isPortrait ? 43.0 : 34.0)
    );
    controls.target.set(NEIGHBORHOOD_CENTER_X, 3.8, NEIGHBORHOOD_CENTER_Z);
  } else {
    const cfg = HOUSE_CONFIGS[focusedHouseIndex] ?? HOUSE_CONFIGS[0];
    camera.position.set(
      cfg.offsetX + (isPortrait ? -9.8 : -7.8),
      6.2,
      cfg.offsetZ + (isPortrait ? 14.8 : 11.8)
    );
    controls.target.set(cfg.offsetX, 4.1, cfg.offsetZ);
  }
  camera.updateProjectionMatrix();
}
updateCameraFraming();
window.addEventListener('resize', () => {
  const isPortraitNow = window.innerWidth < window.innerHeight;
  if (isPortraitNow !== lastWasPortrait) {
    updateCameraFraming();
  } else {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  }
  const dpr = Math.min(window.devicePixelRatio, isMobileViewport() ? 1.35 : 1.5);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setPixelRatio(dpr);
  composer.setSize(window.innerWidth, window.innerHeight);
  if (bloomScale < 1.0) {
    bloomPass.setSize(
      Math.max(1, Math.floor(window.innerWidth * bloomScale)),
      Math.max(1, Math.floor(window.innerHeight * bloomScale))
    );
  }
  if (cinematicPass?.uniforms?.uResolution) {
    cinematicPass.uniforms.uResolution.value.set(window.innerWidth, window.innerHeight);
  }
  cachedCanvasRect = renderer.domElement.getBoundingClientRect();
});

// Textured 4x Enlarged Neighborhood Environment: grass lawns, concrete pads/sidewalks/walkways, asphalt boulevard, curbs, streetlamps, trees & perimeter markers
const grassTex = createGrassTextures([48, 36]);
const concreteTex = createConcreteTextures([6, 2]);
const asphaltTex = createAsphaltTextures([28, 2]);

const terrainDeformer = new TerrainDeformer({ baseY: -0.185, maxDepth: 8.5, maxCraters: 96 });

// 4 outer horizon grass skirt strips framing OUTSIDE the 144m x 80m deformable arena
// (never placed underneath stageGround so deep blast craters are never occluded!)
const GROUND_DEFORM_W = 144;
const GROUND_DEFORM_D = 80;
const outerSkirtMat = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  map: grassTex.map,
  roughness: 0.88,
  metalness: 0.0
});
const outerSkirtSpecs = [
  // North & South strips
  [340, 90, NEIGHBORHOOD_CENTER_X, NEIGHBORHOOD_CENTER_Z - (GROUND_DEFORM_D * 0.5 + 45)],
  [340, 90, NEIGHBORHOOD_CENTER_X, NEIGHBORHOOD_CENTER_Z + (GROUND_DEFORM_D * 0.5 + 45)],
  // West & East strips
  [98, GROUND_DEFORM_D, NEIGHBORHOOD_CENTER_X - (GROUND_DEFORM_W * 0.5 + 49), NEIGHBORHOOD_CENTER_Z],
  [98, GROUND_DEFORM_D, NEIGHBORHOOD_CENTER_X + (GROUND_DEFORM_W * 0.5 + 49), NEIGHBORHOOD_CENTER_Z]
];
for (let i = 0; i < outerSkirtSpecs.length; i++) {
  const [sw, sd, sx, sz] = outerSkirtSpecs[i];
  const skirt = new THREE.Mesh(new THREE.PlaneGeometry(sw, sd), outerSkirtMat);
  skirt.rotation.x = -Math.PI / 2;
  skirt.position.set(sx, -0.186, sz);
  skirt.receiveShadow = true;
  skirt.userData.noRaycast = true;
  scene.add(skirt);
}

const deformableSurfaces = [];
function createDeformableGroundSurface(w, d, segX, segZ, cx, baseY, cz, material, noRaycast = false) {
  const geom = new THREE.PlaneGeometry(w, d, segX, segZ);
  geom.rotateX(-Math.PI / 2);
  const vCount = geom.attributes.position.count;
  const colors = new Float32Array(vCount * 3);
  colors.fill(1.0);
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geom, material);
  mesh.position.set(cx, baseY, cz);
  mesh.receiveShadow = true;
  if (noRaycast) mesh.userData.noRaycast = true;
  scene.add(mesh);
  deformableSurfaces.push({
    mesh,
    geom,
    cx,
    cz,
    halfW: w * 0.5,
    halfD: d * 0.5
  });
  return mesh;
}

// Subdivided deformable arena ground mesh (144m x 80m, 160 x 96 grid) for deep explosive blast craters
const stageGround = createDeformableGroundSurface(
  GROUND_DEFORM_W,
  GROUND_DEFORM_D,
  160,
  96,
  NEIGHBORHOOD_CENTER_X,
  -0.185,
  NEIGHBORHOOD_CENTER_Z,
  new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    map: grassTex.map,
    bumpMap: grassTex.bumpMap,
    bumpScale: 0.015,
    roughness: 0.86,
    metalness: 0.0
  }),
  false
);

function syncDeformedGroundRegion(cx, cz, radius) {
  const affectR = radius * 1.85;
  const affectR2 = affectR * affectR;
  for (let s = 0; s < deformableSurfaces.length; s++) {
    const surf = deformableSurfaces[s];
    if (
      Math.abs(cx - surf.cx) > surf.halfW + affectR ||
      Math.abs(cz - surf.cz) > surf.halfD + affectR
    ) {
      continue;
    }
    const posAttr = surf.geom.attributes.position;
    const colAttr = surf.geom.attributes.color;
    let dirty = false;
    for (let i = 0; i < posAttr.count; i++) {
      const wx = posAttr.getX(i) + surf.cx;
      const wz = posAttr.getZ(i) + surf.cz;
      const dx = wx - cx;
      const dz = wz - cz;
      if (dx * dx + dz * dz > affectR2) continue;
      const dy = terrainDeformer.getDeltaAt(wx, wz);
      const tint = terrainDeformer.getVertexTintAt(wx, wz);
      posAttr.setY(i, dy);
      colAttr.setXYZ(i, tint.r, tint.g, tint.b);
      dirty = true;
    }
    if (dirty) {
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      surf.geom.computeVertexNormals();
    }
  }
  if (typeof syncRoadStripesToTerrain === 'function') {
    syncRoadStripesToTerrain();
  }
}

function deformTerrainAt(wx, wz, radius = 2.6, depth = 0.52) {
  const crater = terrainDeformer.carveCrater(wx, wz, radius, depth);
  if (!crater) return null;
  syncDeformedGroundRegion(crater.x, crater.z, crater.radius);
  if (typeof outdoorWater !== 'undefined' && outdoorWater && typeof refreshOutdoorWaterBed === 'function') {
    refreshOutdoorWaterBed();
  }
  // Eject physical earth/soil clods out of the carved crater proportional to depth
  if (typeof spawnRubbleChunks === 'function') {
    const clodCount = Math.min(8, Math.max(3, Math.round(crater.depth * 5)));
    const surfY = terrainDeformer.getHeightAt(wx, wz) + 0.25;
    spawnRubbleChunks(new THREE.Vector3(wx, surfY, wz), 0x4a3728, clodCount, Math.min(1.6, crater.radius * 0.4), 2.8 + crater.depth * 1.4, 'masonry');
  }
  renderer.shadowMap.needsUpdate = true;
  return crater;
}

function resetTerrainDeformation() {
  if (terrainDeformer.craters.length === 0) return;
  terrainDeformer.reset();
  for (let s = 0; s < deformableSurfaces.length; s++) {
    const surf = deformableSurfaces[s];
    const posAttr = surf.geom.attributes.position;
    const colAttr = surf.geom.attributes.color;
    for (let i = 0; i < posAttr.count; i++) {
      posAttr.setY(i, 0);
      colAttr.setXYZ(i, 1, 1, 1);
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    surf.geom.computeVertexNormals();
  }
  if (typeof syncRoadStripesToTerrain === 'function') {
    syncRoadStripesToTerrain();
  }
  if (typeof outdoorWater !== 'undefined' && outdoorWater && typeof refreshOutdoorWaterBed === 'function') {
    refreshOutdoorWaterBed();
  }
}

const lotPadMat = new THREE.MeshStandardMaterial({
  color: 0xf4f8fc,
  vertexColors: true,
  map: concreteTex.map,
  bumpMap: concreteTex.bumpMap,
  bumpScale: 0.008,
  roughness: 0.80,
  metalness: 0.02
});
const walkwayMat = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  vertexColors: true,
  map: concreteTex.map,
  roughness: 0.78,
  metalness: 0.02
});
for (const cfg of HOUSE_CONFIGS) {
  const pad = new THREE.Mesh(new THREE.BoxGeometry(8.9, 0.03, 6.5), new THREE.MeshStandardMaterial({
    color: 0xf4f8fc,
    map: concreteTex.map,
    bumpMap: concreteTex.bumpMap,
    bumpScale: 0.008,
    roughness: 0.80,
    metalness: 0.02
  }));
  pad.position.set(cfg.offsetX, -0.17, cfg.offsetZ);
  pad.receiveShadow = true;
  pad.userData.noRaycast = true;
  scene.add(pad);

  // Front entry walkway from porch step to street sidewalk
  const walk = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.032, 1.35), new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: concreteTex.map,
    roughness: 0.78,
    metalness: 0.02
  }));
  walk.position.set(cfg.offsetX + 3.075, -0.168, cfg.offsetZ + 3.55);
  walk.receiveShadow = true;
  walk.userData.noRaycast = true;
  scene.add(walk);
}

const streetLen = 114.0;
const sidewalk = createDeformableGroundSurface(
  streetLen,
  1.45,
  114,
  2,
  NEIGHBORHOOD_CENTER_X,
  -0.1325,
  4.35,
  walkwayMat,
  true
);

// Matching south sidewalk across the enlarged boulevard leading into the south park
const southSidewalk = createDeformableGroundSurface(
  streetLen,
  1.45,
  114,
  2,
  NEIGHBORHOOD_CENTER_X,
  -0.1325,
  13.05,
  walkwayMat,
  true
);

// Subdivided deformable asphalt boulevard spanning the full 4x enlarged map
const road = createDeformableGroundSurface(
  streetLen + 18.0,
  7.2,
  132,
  8,
  NEIGHBORHOOD_CENTER_X,
  -0.163,
  8.7,
  new THREE.MeshStandardMaterial({
    color: 0xe6eef8,
    vertexColors: true,
    map: asphaltTex.map,
    bumpMap: asphaltTex.bumpMap,
    bumpScale: 0.012,
    roughness: 0.80,
    metalness: 0.04
  }),
  true
);

// Subtle concrete park plazas & pathways across the West, East, North & South expanded sectors
const parkPlazaCoords = [
  [-22.0, -6.0, 6.2, 6.2],
  [52.0, -5.0, 6.2, 6.2],
  [16.0, 19.5, 10.5, 5.4],
  [-18.0, 18.5, 6.8, 5.2],
  [50.0, 18.5, 6.8, 5.2],
  [16.0, -14.5, 9.5, 4.8]
];
for (let i = 0; i < parkPlazaCoords.length; i++) {
  const [px, pz, pw, pd] = parkPlazaCoords[i];
  createDeformableGroundSurface(pw, pd, Math.max(4, Math.round(pw)), Math.max(4, Math.round(pd)), px, -0.157, pz, lotPadMat, true);
}

const stripeGeom = new THREE.PlaneGeometry(2.1, 0.16);
stripeGeom.rotateX(-Math.PI / 2);
const stripeMat = new THREE.MeshBasicMaterial({ color: 0xffe600 });
const stripeCount = 28;
const stripeInst = new THREE.InstancedMesh(stripeGeom, stripeMat, stripeCount);
stripeInst.userData.noRaycast = true;
const _envMat4 = new THREE.Matrix4();
function syncRoadStripesToTerrain() {
  for (let i = 0; i < stripeCount; i++) {
    const sx = NEIGHBORHOOD_CENTER_X - (stripeCount - 1) * 2.1 + i * 4.2;
    const dy = terrainDeformer.getDeltaAt(sx, 8.7);
    if (dy < -0.12) {
      // Hide blown-away road stripe inside deep blast craters
      _envMat4.makeScale(0, 0, 0);
    } else {
      _envMat4.makeTranslation(sx, -0.158 + dy, 8.7);
    }
    stripeInst.setMatrixAt(i, _envMat4);
  }
  stripeInst.instanceMatrix.needsUpdate = true;
}
syncRoadStripesToTerrain();
scene.add(stripeInst);

// Warm neighborhood streetlamps along the enlarged boulevard & park paths (instanced for minimal draw calls!)
const lampPostSpots = [
  [-32.2, 4.88], [-19.5, 4.88], [-5.2, 4.88], [5.3, 4.88], [15.9, 4.88], [26.5, 4.88], [37.0, 4.88], [48.5, 4.88], [60.0, 4.88],
  [-24.0, 12.6], [-8.0, 12.6], [15.9, 12.6], [39.5, 12.6], [56.0, 12.6],
  [-18.0, -12.0], [15.9, -11.5], [49.5, -12.0]
];
const poleGeom = new THREE.CylinderGeometry(0.065, 0.085, 4.4, 8);
const poleMat = new THREE.MeshStandardMaterial({ color: 0xe2f0ff, roughness: 0.36, metalness: 0.35 });
const poleInst = new THREE.InstancedMesh(poleGeom, poleMat, lampPostSpots.length);
poleInst.castShadow = true;
poleInst.userData.noRaycast = true;
const bulbGeom = new THREE.SphereGeometry(0.18, 10, 8);
const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.38, 0.72) });
const bulbInst = new THREE.InstancedMesh(bulbGeom, bulbMat, lampPostSpots.length);
bulbInst.userData.noRaycast = true;
const poolGeom = new THREE.CircleGeometry(2.6, 16);
poolGeom.rotateX(-Math.PI / 2);
const poolMat = new THREE.MeshBasicMaterial({ color: 0xffe600, transparent: true, opacity: 0.06, depthWrite: false, blending: THREE.AdditiveBlending });
const poolInst = new THREE.InstancedMesh(poolGeom, poolMat, lampPostSpots.length);
poolInst.userData.noRaycast = true;
for (let i = 0; i < lampPostSpots.length; i++) {
  const [lx, lz] = lampPostSpots[i];
  _envMat4.makeTranslation(lx, 2.02, lz);
  poleInst.setMatrixAt(i, _envMat4);
  _envMat4.makeTranslation(lx, 4.25, lz);
  bulbInst.setMatrixAt(i, _envMat4);
  _envMat4.makeTranslation(lx, -0.15, lz + 0.4);
  poolInst.setMatrixAt(i, _envMat4);
}
poleInst.instanceMatrix.needsUpdate = true;
bulbInst.instanceMatrix.needsUpdate = true;
poolInst.instanceMatrix.needsUpdate = true;
scene.add(poleInst, bulbInst, poolInst);

// Stylized trees & hedges framing the 4x enlarged neighborhood, park & outer woods (2 instanced draw calls)
const treeSpots = [
  [-6.2, -3.2, 1.15], [-5.8, 1.9, 0.9], [5.3, -4.6, 1.25], [15.9, -4.8, 1.1],
  [26.5, -4.5, 1.2], [37.2, -3.8, 1.15], [37.2, 3.0, 0.95], [10.6, -7.5, 1.35], [21.2, -7.8, 1.3],
  // West woods & park perimeter
  [-33.0, -18.5, 1.35], [-26.0, -19.0, 1.2], [-14.0, -18.0, 1.25], [-33.0, -7.5, 1.3],
  [-15.5, -2.5, 1.1], [-33.0, 14.5, 1.25], [-24.5, 22.5, 1.35], [-10.0, 16.0, 1.15],
  // North backyards & tree line
  [1.0, -19.2, 1.3], [14.0, -19.5, 1.4], [28.0, -19.2, 1.3], [40.5, -18.5, 1.25],
  // South park grove
  [-2.5, 22.8, 1.3], [6.2, 17.0, 1.1], [26.2, 17.0, 1.15], [37.5, 22.5, 1.35], [27.2, 23.2, 1.25],
  // East woods & park perimeter
  [44.0, -6.5, 1.15], [56.5, -18.5, 1.35], [64.5, -10.5, 1.3], [64.5, 0.5, 1.2],
  [64.5, 13.5, 1.25], [56.0, 22.8, 1.35], [42.5, 16.0, 1.1]
];
const trunkGeom = new THREE.CylinderGeometry(0.12, 0.18, 1.8, 7);
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.82 });
const trunkInst = new THREE.InstancedMesh(trunkGeom, trunkMat, treeSpots.length);
trunkInst.castShadow = true;
trunkInst.userData.noRaycast = true;
const crownGeom = new THREE.DodecahedronGeometry(1.15, 1);
const crownMat = new THREE.MeshStandardMaterial({ color: 0x24d15a, roughness: 0.68, flatShading: true });
const crownInst = new THREE.InstancedMesh(crownGeom, crownMat, treeSpots.length);
crownInst.castShadow = true;
crownInst.receiveShadow = true;
crownInst.userData.noRaycast = true;
const _envPos = new THREE.Vector3();
const _envQuat = new THREE.Quaternion();
const _envScale = new THREE.Vector3();
for (let i = 0; i < treeSpots.length; i++) {
  const [tx, tz, sc] = treeSpots[i];
  _envPos.set(tx, -0.18 + 0.9 * sc, tz);
  _envScale.set(sc, sc, sc);
  _envMat4.compose(_envPos, _envQuat, _envScale);
  trunkInst.setMatrixAt(i, _envMat4);
  _envPos.set(tx, -0.18 + 2.35 * sc, tz);
  _envScale.set(sc * 1.05, sc * 1.2, sc * 1.05);
  _envMat4.compose(_envPos, _envQuat, _envScale);
  crownInst.setMatrixAt(i, _envMat4);
}
trunkInst.instanceMatrix.needsUpdate = true;
crownInst.instanceMatrix.needsUpdate = true;
scene.add(trunkInst, crownInst);

// Filipino Town ("Barangay San Isidro") destructible buildings & street objects: Simbahan, Barangay Hall,
// Sari-Sari Store, Palengke, Bahay Kubo, Bahay na Bato, Karinderya, Panaderia, Basketball Court & Hoops,
// Plaza Kiosko, Waiting Sheds, Jeepneys, Tricycles, CHB walls, Welcome Arches, Palms, Poles & Banderitas
const filipinoTownState = createFilipinoTownState();
const filipinoTown = buildFilipinoTown(scene, filipinoTownState);

// Sun-Drenched Splatoon Inkopolis Daylight Lighting (crisp sunny key + aqua sky fill + neon rim)
scene.add(new THREE.HemisphereLight(0x8ce8ff, 0x3b4d8a, 0.92));

const keyLight = new THREE.DirectionalLight(0xfff9e6, 1.55);
keyLight.position.set(NEIGHBORHOOD_CENTER_X - 18, 36, 26);
keyLight.target.position.set(NEIGHBORHOOD_CENTER_X, 2, 2);
scene.add(keyLight.target);
keyLight.castShadow = true;
const shadowRes = isMobileViewport() ? 1024 : 2048;
keyLight.shadow.mapSize.set(shadowRes, shadowRes);
keyLight.shadow.camera.near = 2;
keyLight.shadow.camera.far = 140;
keyLight.shadow.camera.left = -58;
keyLight.shadow.camera.right = 58;
keyLight.shadow.camera.top = 34;
keyLight.shadow.camera.bottom = -32;
keyLight.shadow.bias = -0.0004;
keyLight.shadow.normalBias = 0.035;
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0x38e8ff, 0.68);
rimLight.position.set(NEIGHBORHOOD_CENTER_X + 16, 14, -14);
scene.add(rimLight);

const houses = buildNeighborhood(scene, HOUSE_CONFIGS);
for (const house of houses) {
  house.floorTemps = [22, 22, 22];
  house.floorSoot = [0, 0, 0];
  house.floorO2 = [0.21, 0.21, 0.21];
  house.layerHeights = [FLOOR_HEIGHT, FLOOR_HEIGHT, FLOOR_HEIGHT];
  house.upperLayerTemps = [22, 22, 22];
  // Entry door threshold sill on Floor 0: water seeps slowly under door until overtopping 4cm sill
  if (house.waterFloors && house.waterFloors[0]) {
    house.waterFloors[0].setThresholdRect(
      house.offsetX + 2.45,
      house.offsetX + 3.70,
      house.offsetZ + 2.35,
      house.offsetZ + 2.85,
      0.04
    );
  }
  house.fireLightIntensities = [0, 0, 0];
  house.fireLightPositions = [
    new THREE.Vector3(house.offsetX, 1.2, house.offsetZ),
    new THREE.Vector3(house.offsetX, FLOOR_HEIGHT + 1.2, house.offsetZ),
    new THREE.Vector3(house.offsetX, 2 * FLOOR_HEIGHT + 1.2, house.offsetZ)
  ];
  // Cache O(1) structural references so getSupportingFloorY & hasCeilingAbove never linear-scan
  house.roofBlock = house.structuralBlocks.find((b) => b.isRoof) ?? null;
  house.mainSlabs = [null, null, null];
  house.landingSlabs = [null, null, null];
  for (const b of house.structuralBlocks) {
    if (b.isSlab && !b.isRoof) {
      if (b.width > 3.0) house.mainSlabs[b.floor] = b;
      else house.landingSlabs[b.floor] = b;
    }
  }
}

// Pooled Dynamic Fire PointLights (4 desktop / 3 mobile; no 6-face cubemap shadow pass per frame -> huge FPS boost!)
const MAX_FIRE_LIGHTS = isMobileDevice ? 3 : 4;
const fireLightPool = [];
for (let i = 0; i < MAX_FIRE_LIGHTS; i++) {
  const pl = new THREE.PointLight(0xff6b1a, 0, 11.5, 1.45);
  pl.position.set(NEIGHBORHOOD_CENTER_X, 1.2, 0);
  pl.castShadow = false;
  scene.add(pl);
  fireLightPool.push(pl);
}

// Single pre-allocated tornado storm light (prevents GPU shader recompilation stalls on tornado spawn/despawn!)
const tornadoStormLight = new THREE.PointLight(0x93c5fd, 0, 28, 1.4);
tornadoStormLight.position.set(NEIGHBORHOOD_CENTER_X, 8, 0);
scene.add(tornadoStormLight);

const flammables = houses.flatMap((h) => h.flammables);
const floorSurfaces = houses.flatMap((h) => h.floorSurfaces);
const windows = houses.flatMap((h) => h.windows);
const structuralBlocks = houses.flatMap((h) => h.structuralBlocks);

function getHouseAt(x, z) {
  return findHouseAt(houses, x, z);
}

function getHouseByIndex(idx) {
  return houses[idx] ?? houses[0];
}

const physics = new PhysicsWorld();

let cameraShake = 0;
function addCameraShake(amount) {
  cameraShake = Math.min(1.0, Math.max(cameraShake, amount));
}

function registerFurnitureColliders() {
  if (!physics.ready) return;
  for (const item of flammables) {
    if (item.fallen || item.fuel < 0.32 || item.fixedBodyId != null || item.bodyId != null) continue;
    if (item.isHanging) continue;
    const box = new THREE.Box3().setFromObject(item.group);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    if (size.x < 0.05 || size.y < 0.05 || size.z < 0.05) continue;
    item.fixedBodyId = physics.addFixedBox({
      pos: center,
      quat: item.group.quaternion,
      halfExtents: { x: size.x * 0.48, y: size.y * 0.48, z: size.z * 0.48 },
      friction: 0.72,
      restitution: 0.15
    });
  }
}

function registerFilipinoTownColliders() {
  if (!physics.ready) return;
  const _yawQuat = new THREE.Quaternion();
  const _upAxis = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < filipinoTownState.objects.length; i++) {
    const obj = filipinoTownState.objects[i];
    if (obj.destroyed) continue;
    if (obj.parts && obj.parts.length > 0) {
      for (let pi = 0; pi < obj.parts.length; pi++) {
        const part = obj.parts[pi];
        if (part.destroyed || part.fixedBodyId != null) continue;
        part.fixedBodyId = physics.addFixedBox({
          pos: { x: part.x, y: part.y, z: part.z },
          halfExtents: { x: part.w * 0.5, y: part.h * 0.5, z: part.d * 0.5 },
          friction: 0.78,
          restitution: 0.12
        });
      }
    } else if (obj.fixedBodyId == null && obj.bodyId == null) {
      let quat = null;
      if (obj.yaw) {
        _yawQuat.setFromAxisAngle(_upAxis, obj.yaw);
        quat = { x: _yawQuat.x, y: _yawQuat.y, z: _yawQuat.z, w: _yawQuat.w };
      }
      obj.fixedBodyId = physics.addFixedBox({
        pos: { x: obj.x, y: obj.y, z: obj.z },
        quat,
        halfExtents: { x: obj.w * 0.48, y: obj.h * 0.48, z: obj.d * 0.48 },
        friction: 0.72,
        restitution: 0.15
      });
    }
  }
}

physics.init(structuralBlocks, houses.map((h) => ({ x: h.offsetX, z: h.offsetZ }))).then((ok) => {
  if (ok) {
    registerFurnitureColliders();
    registerFilipinoTownColliders();
  }
});

function getWaterSurfaceAt(x, y, z, halfH = 0.15) {
  const topY = y + halfH;
  const botY = y - halfH;
  const house = getHouseAt(x, z);
  if (house) {
    // Find the floor whose water column [floorY, floorY + depth] actually overlaps [botY, topY]
    for (let f = NUM_FLOORS - 1; f >= 0; f--) {
      const wf = house.waterFloors[f];
      if (!wf) continue;
      const floorY = f * FLOOR_HEIGHT;
      if (topY < floorY - 0.05) continue;
      const sample = wf.sampleSurfaceAt(x, z);
      if (!sample) continue;
      const surfaceY = floorY + sample.depth;
      if (sample.depth > 0.012 && botY <= surfaceY + 0.02 && botY >= floorY - 0.35) {
        return {
          depth: sample.depth,
          surfaceY,
          vx: sample.vx,
          vz: sample.vz,
          slopeX: sample.slopeX,
          slopeZ: sample.slopeZ,
          floor: f,
          houseIndex: house.index,
          bounds: {
            minX: house.offsetX - wf.width * 0.5,
            maxX: house.offsetX + wf.width * 0.5,
            minZ: house.offsetZ - wf.depth * 0.5,
            maxZ: house.offsetZ + wf.depth * 0.5
          }
        };
      }
    }
    return null;
  }

  // Outdoor shallow-water ground physics outside all houses (yards, alleys, sidewalk, street)
  if (outdoorWater && outdoorWater.grid.isActive()) {
    const sample = outdoorWater.sampleSurfaceAt(x, z);
    if (sample && sample.depth > 0.012) {
      const bedY = outdoorWater.baseY + (sample.bedY ?? 0);
      const surfaceY = bedY + sample.depth;
      if (topY >= bedY - 0.05 && botY <= surfaceY + 0.02 && botY >= bedY - 0.35) {
        return {
          depth: sample.depth,
          surfaceY,
          vx: sample.vx,
          vz: sample.vz,
          slopeX: sample.slopeX,
          slopeZ: sample.slopeZ,
          floor: -1,
          houseIndex: -1,
          isOutdoor: true,
          bounds: {
            minX: outdoorWater.offsetX - outdoorWater.width * 0.5,
            maxX: outdoorWater.offsetX + outdoorWater.width * 0.5,
            minZ: outdoorWater.offsetZ - outdoorWater.depth * 0.5,
            maxZ: outdoorWater.offsetZ + outdoorWater.depth * 0.5
          }
        };
      }
    }
  }
  return null;
}

function emitWaterEntrySplash(pos, floor, impactSpeed = 1.2, houseIndex = null) {
  const isOutdoor = floor === -1 || houseIndex === -1;
  const house = isOutdoor ? null : (houseIndex != null ? houses[houseIndex] : getHouseAt(pos.x, pos.z));
  const wf = house ? house.waterFloors[floor] : outdoorWater;
  if (!wf) return;
  const strength = Math.min(1.0, 0.25 + Math.abs(impactSpeed) * 0.22);
  wf.addSplashImpulse(pos.x, pos.z, strength, house ? 0.48 : 0.72);
  const surfY = house
    ? (floor * FLOOR_HEIGHT + wf.getDepthAt(pos.x, pos.z) + 0.015)
    : (wf.getSurfaceYAt(pos.x, pos.z) + 0.015);
  const pFloor = house ? floor : -1;
  const pHouseIdx = house ? house.index : -1;
  spawnParticle('ripple', new THREE.Vector3(pos.x, surfY, pos.z), new THREE.Vector3(), pFloor, 0.45 + strength * 0.25, 1.0, pHouseIdx);
  const dropCount = Math.min(5, 2 + Math.floor(strength * 3));
  for (let i = 0; i < dropCount; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 0.55 + Math.random() * (0.9 + strength * 0.7);
    spawnParticle(
      'water',
      new THREE.Vector3(pos.x + (Math.random() - 0.5) * 0.25, surfY + 0.05, pos.z + (Math.random() - 0.5) * 0.25),
      new THREE.Vector3(Math.cos(ang) * spd, 0.9 + Math.random() * (0.9 + strength * 0.8), Math.sin(ang) * spd),
      Math.max(0, pFloor),
      0.16 + Math.random() * 0.06,
      1.0,
      Math.max(0, pHouseIdx)
    );
  }
}

const { hoseStreamMesh, updateHoseStreamMesh, waterfallPool } = createHoseAndWaterfallFx(scene);

for (const house of houses) {
  house.waterFloors = [0, 1, 2].map(
    (f) => new FloorWaterSystem(scene, f, f * FLOOR_HEIGHT, 8.0, 5.6, house.offsetX, house.offsetZ)
  );
  house.charFields = [0, 1, 2].map(() => {
    const field = new CharField(8.4, 6.0, 32, 24);
    const tex = new THREE.DataTexture(field.rgbaData, field.nx, field.nz, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return { field, tex };
  });
  house.breachedFloor0Edges = [];
  // Bind each floor's localized wetness & dynamic spatial char/heat/soot DataTextures to building shaders
  for (const surf of house.floorSurfaces) {
    if (surf.isFloorSlab && house.waterFloors[surf.floor]) {
      surf.uniforms.uWetnessMap.value = house.waterFloors[surf.floor].wetnessTexture;
      surf.uniforms.uUseWetnessMap.value = 1.0;
    }
    if (surf.isRoof) {
      const topChar = house.charFields[NUM_FLOORS - 1];
      if (topChar) {
        surf.uniforms.uBelowCharMap.value = topChar.tex;
        surf.uniforms.uUseBelowCharMap.value = 1.0;
      }
    } else if (house.charFields[surf.floor]) {
      surf.uniforms.uCharMap.value = house.charFields[surf.floor].tex;
      surf.uniforms.uUseCharMap.value = 1.0;
      if (surf.isFloorSlab && surf.floor > 0 && house.charFields[surf.floor - 1]) {
        surf.uniforms.uBelowCharMap.value = house.charFields[surf.floor - 1].tex;
        surf.uniforms.uUseBelowCharMap.value = 1.0;
      }
    }
  }
}

// Outdoor Neighborhood Shallow-Water Heightfield spanning the 4x enlarged arena (lawns, parks, alleys, lot pads, sidewalks & boulevard)
const OUTDOOR_WATER_BASE_Y = -0.185;
const OUTDOOR_WATER_WIDTH = 112.0;
const OUTDOOR_WATER_DEPTH = 52.0;
const OUTDOOR_WATER_OFFSET_X = NEIGHBORHOOD_CENTER_X;
const OUTDOOR_WATER_OFFSET_Z = 2.0;
const outdoorWater = new FloorWaterSystem(
  scene,
  -1,
  OUTDOOR_WATER_BASE_Y,
  OUTDOOR_WATER_WIDTH,
  OUTDOOR_WATER_DEPTH,
  OUTDOOR_WATER_OFFSET_X,
  OUTDOOR_WATER_OFFSET_Z,
  {
    nx: isMobileDevice ? 84 : 120,
    nz: isMobileDevice ? 40 : 56,
    showSkirts: false,
    hasStairwell: false,
    reliefAmp: 0.0075,
    reliefFreq: 0.45,
    noRaycast: true,
    polygonOffset: true,
    surfaceBiasY: 0.006,
    renderOrder: 2
  }
);
outdoorWater.setOpenEdges({ left: true, right: true, back: true, front: true });

// Match outdoor water bed elevation to exact yard, lot-pad, walkway, sidewalks, crowned road & blast craters
function refreshOutdoorWaterBed() {
  outdoorWater.setBedElevationFn((wx, wz) => {
    const tDelta = terrainDeformer.getDeltaAt(wx, wz);
    let elev = tDelta;
    // North & south sidewalk strips (top y = -0.1325 -> +0.0525 above grass base -0.185)
    if (((wz >= 3.62 && wz <= 5.08) || (wz >= 12.32 && wz <= 13.78)) && Math.abs(wx - NEIGHBORHOOD_CENTER_X) <= streetLen * 0.5) {
      elev = Math.max(elev, 0.0525 + Math.min(0, tDelta));
    }
    // Asphalt street (top y = -0.163 -> +0.022 base + subtle 1.2cm road crown draining to curb gutters)
    if (wz >= 5.10 && wz <= 12.30 && Math.abs(wx - NEIGHBORHOOD_CENTER_X) <= (streetLen + 18.0) * 0.5) {
      const roadNorm = (wz - 8.7) / 3.6;
      const crown = Math.max(0, 1.0 - roadNorm * roadNorm) * 0.012;
      elev = Math.max(elev, 0.022 + crown + Math.min(0, tDelta));
    }
    // Per-house concrete lot pads, front entry walkways, and porch steps
    for (let i = 0; i < HOUSE_CONFIGS.length; i++) {
      const cfg = HOUSE_CONFIGS[i];
      if (Math.abs(wx - cfg.offsetX) <= 4.45 && Math.abs(wz - cfg.offsetZ) <= 3.25) {
        elev = Math.max(elev, 0.030);
      }
      if (Math.abs(wx - (cfg.offsetX + 3.075)) <= 0.65 && Math.abs(wz - (cfg.offsetZ + 3.55)) <= 0.70) {
        elev = Math.max(elev, 0.033);
      }
    }
    return elev;
  });
}
refreshOutdoorWaterBed();

// Block interior footprints of all 4 houses & solid Filipino town buildings so outdoor water flows cleanly around them
for (const house of houses) {
  outdoorWater.setObstacleRect(
    house.offsetX - 4.05,
    house.offsetX + 4.05,
    house.offsetZ - 2.85,
    house.offsetZ + 2.85,
    true
  );
}
for (const b of FILIPINO_BUILDINGS) {
  if (!b.solidFootprint) continue;
  outdoorWater.setObstacleRect(
    b.x - b.w * 0.5,
    b.x + b.w * 0.5,
    b.z - b.d * 0.5,
    b.z + b.d * 0.5,
    true
  );
}

// Bind outdoor dynamic wetness DataTexture to grass, lot pads, walkways, sidewalk, and asphalt street
const outdoorWetOpts = {
  floorBaseY: OUTDOOR_WATER_BASE_Y,
  ceilingHeight: 2.8,
  offsetX: OUTDOOR_WATER_OFFSET_X,
  offsetZ: OUTDOOR_WATER_OFFSET_Z,
  wetnessWidth: OUTDOOR_WATER_WIDTH,
  wetnessDepth: OUTDOOR_WATER_DEPTH,
  wetnessMap: outdoorWater.wetnessTexture
};
applySurfacePhysicsShader(stageGround.material, outdoorWetOpts);
applySurfacePhysicsShader(lotPadMat, outdoorWetOpts);
applySurfacePhysicsShader(walkwayMat, outdoorWetOpts);
applySurfacePhysicsShader(road.material, outdoorWetOpts);
const audio = new FireAudioEngine();

// Scratch vectors & matrices for GPU-instanced billboards & velocity-aligned droplet stretching
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _rollQuat = new THREE.Quaternion();
const _rippleFlatQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const _instMat4 = new THREE.Matrix4();

const particlePools = createParticlePools(scene);
const particles = [];
const particleTypeCounts = { fire: 0, smoke: 0, dust: 0, steam: 0, water: 0, ripple: 0, spark: 0 };
const debrisShards = [];
const rubbleChunks = [];
const timberChunks = [];
let totalImpactCount = 0;

const {
  rubbleGeom,
  rubbleInstMesh,
  timberGeom,
  timberInstMesh,
  JAGGED_WALL_GEOMS_X,
  JAGGED_WALL_GEOMS_Z,
  JAGGED_SLAB_GEOMS,
  REBAR_GEOM,
  REBAR_MAT,
  STUD_GEOM,
  STUD_MAT
} = createFractureAssets(scene);

// Apply unified Splatoon 3-band cel-shading + cobalt shadow lift + rim highlights to all standard scene meshes
applySplatoonStyleToObject(scene);
applySplatoonToonShader(REBAR_MAT);
applySplatoonToonShader(STUD_MAT);

const _rubbleMat4 = new THREE.Matrix4();
const _rubbleEuler = new THREE.Euler();
let rubbleColorDirty = false;
let timberColorDirty = false;

function pushRubbleChunk({ pos, quat, scale, colorHex, halfH, radius, vel, spin, bodyId, density = 1.9, materialType = 'masonry' }) {
  if (rubbleChunks.length >= MAX_RUBBLE) {
    const oldest = rubbleChunks.shift();
    physics.removeDynamicBody(oldest.bodyId);
  }
  rubbleChunks.push({
    pos,
    quat,
    scale,
    color: new THREE.Color(colorHex),
    bodyId,
    halfH,
    radius,
    vel,
    spin,
    density,
    materialType,
    settled: false,
    _wasInWater: false
  });
  rubbleColorDirty = true;
}

function pushTimberChunk({ pos, quat, scale, colorHex = 0x7c5332, halfH = 0.06, radius = 0.28, vel, spin, bodyId, density = 0.58 }) {
  if (timberChunks.length >= MAX_TIMBER) {
    const oldest = timberChunks.shift();
    physics.removeDynamicBody(oldest.bodyId);
  }
  timberChunks.push({
    pos,
    quat,
    scale,
    color: new THREE.Color(colorHex),
    bodyId,
    halfH,
    radius,
    vel,
    spin,
    density,
    materialType: 'wood',
    settled: false,
    _wasInWater: false
  });
  timberColorDirty = true;
}

// GPU-Instanced jagged glass shard pool (1 draw call for all shattered windows across all 4 houses!)
function createGlassShardGeometry() {
  const geom = new THREE.BufferGeometry();
  const verts = new Float32Array([
    -0.11, -0.07, 0,  0.13, -0.03, 0,  -0.02, 0.13, 0,
    -0.11, -0.07, 0,  0.07, -0.10, 0,   0.13, -0.03, 0
  ]);
  geom.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geom.computeVertexNormals();
  return geom;
}
const MAX_GLASS_SHARDS = isMobileDevice ? 140 : 260;
const shardGeom = createGlassShardGeometry();
const shardMat = new THREE.MeshPhysicalMaterial({
  color: 0xdcf4ff,
  transparent: true,
  opacity: 0.78,
  roughness: 0.04,
  metalness: 0.0,
  ior: 1.5,
  reflectivity: 0.95,
  side: THREE.DoubleSide
});
const glassShardInstMesh = new THREE.InstancedMesh(shardGeom, shardMat, MAX_GLASS_SHARDS);
glassShardInstMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
glassShardInstMesh.userData.noRaycast = true;
glassShardInstMesh.frustumCulled = false;
glassShardInstMesh.count = 0;
scene.add(glassShardInstMesh);

function getSupportingFloorY(x, y, z) {
  // Outside every house footprint, match exact deformed surface (sidewalk, road, plaza, or grass) so fighters never clip
  const house = getHouseAt(x, z);
  if (!house) {
    let baseY = -0.185;
    if (((z >= 3.62 && z <= 5.08) || (z >= 12.32 && z <= 13.78)) && Math.abs(x - NEIGHBORHOOD_CENTER_X) <= streetLen * 0.5) {
      baseY = -0.1325;
    } else if (z >= 5.10 && z <= 12.30 && Math.abs(x - NEIGHBORHOOD_CENTER_X) <= (streetLen + 18.0) * 0.5) {
      baseY = -0.163;
    }
    return baseY + terrainDeformer.getDeltaAt(x, z);
  }
  const lx = x - house.offsetX;
  const lz = z - house.offsetZ;

  // O(1) lookup using cached floor slabs (zero linear .find() scans)
  for (let f = NUM_FLOORS - 1; f >= 1; f--) {
    const slabY = f * FLOOR_HEIGHT;
    if (y < slabY - 0.05) continue;
    if (lx > 2.1 && lz < 0.6) continue;
    const isLanding = lx > 2.1 && lz >= 0.6;
    const slab = isLanding ? house.landingSlabs[f] : house.mainSlabs[f];
    if (slab && !slab.destroyed) return slabY;
  }
  return 0.0;
}

function isObjectVisible(obj) {
  let cur = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function hasStableSlabSupport(x, floor, z, houseIndex = null) {
  if (floor === 0) return true;
  const house = houseIndex != null ? houses[houseIndex] : getHouseAt(x, z);
  if (!house) return false;
  const lx = x - house.offsetX;
  const lz = z - house.offsetZ;
  if (lx > 2.1 && lz < 0.6) return false;
  const isLanding = lx > 2.1 && lz >= 0.6;
  const slab = isLanding ? house.landingSlabs[floor] : house.mainSlabs[floor];
  return Boolean(slab && !slab.destroyed && !slab.collapsing);
}

let _cachedRaycastTargets = null;
function getRaycastTargets() {
  if (_cachedRaycastTargets) return _cachedRaycastTargets;
  const list = [stageGround, road, sidewalk, southSidewalk];
  for (let hi = 0; hi < houses.length; hi++) {
    const h = houses[hi];
    for (let i = 0; i < h.structuralBlocks.length; i++) {
      if (h.structuralBlocks[i].mesh) list.push(h.structuralBlocks[i].mesh);
    }
    for (let i = 0; i < h.windows.length; i++) {
      if (h.windows[i].group) list.push(h.windows[i].group);
    }
    for (let i = 0; i < h.flammables.length; i++) {
      if (h.flammables[i].group) list.push(h.flammables[i].group);
    }
  }
  if (filipinoTown && filipinoTown.visualsById) {
    for (const vis of filipinoTown.visualsById.values()) {
      if (vis && vis.rootGroup) list.push(vis.rootGroup);
    }
  }
  _cachedRaycastTargets = list;
  return list;
}

function spawnDustBurst(origin, floor, count = 6, scale = 0.85, radialSpeed = 1.6) {
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = (0.35 + Math.random() * 0.85) * radialSpeed;
    spawnParticle(
      'dust',
      origin.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.45, (Math.random() - 0.2) * 0.35, (Math.random() - 0.5) * 0.45)),
      new THREE.Vector3(Math.cos(ang) * spd, 0.35 + Math.random() * 0.85, Math.sin(ang) * spd),
      floor,
      scale * (0.75 + Math.random() * 0.55),
      0.75 + Math.random() * 0.35
    );
  }
}

function spawnTimberSplinters(origin, count = 5, spread = 0.8, colorHex = 0x7c5332, impactDir = null, speedScale = 1.0) {
  for (let i = 0; i < count; i++) {
    const pos = origin.clone().add(new THREE.Vector3(
      (Math.random() - 0.5) * spread,
      (Math.random() - 0.3) * spread * 0.6,
      (Math.random() - 0.5) * spread
    ));
    const sx = 0.55 + Math.random() * 1.15;
    const sy = 0.75 + Math.random() * 0.55;
    const sz = 0.75 + Math.random() * 0.65;
    const scale = new THREE.Vector3(sx, sy, sz);
    _rubbleEuler.set(Math.random() * 3.14, Math.random() * 3.14, Math.random() * 3.14);
    const quat = new THREE.Quaternion().setFromEuler(_rubbleEuler);
    const vel = new THREE.Vector3(
      (Math.random() - 0.5) * 3.4 * speedScale,
      (0.7 + Math.random() * 1.9) * speedScale,
      (Math.random() - 0.5) * 3.4 * speedScale
    );
    if (impactDir) vel.addScaledVector(impactDir, 1.8 * speedScale);
    const spin = new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9);
    const bodyId = physics.addDynamicBox({
      pos,
      quat,
      halfExtents: { x: 0.34 * sx, y: 0.045 * sy, z: 0.065 * sz },
      vel,
      angVel: spin,
      density: 0.58,
      materialType: 'wood',
      absorbency: 0.16
    });
    pushTimberChunk({
      pos,
      quat,
      scale,
      colorHex,
      halfH: 0.055 * sy,
      radius: 0.32 * sx,
      vel,
      spin,
      bodyId,
      density: 0.58
    });
  }
}

/**
 * Carves a localized Geo-Mod-style breach hole right at impactPoint inside an intact solid wall panel,
 * leaving standing jambs, upper arch/lintel, lower sill, jagged rim teeth, and exposed rebar.
 */
function carveWallBreachHole(block, impactPoint, impactDir = null) {
  if (!block || block.isSlab || block.destroyed || block.carvedHole) return false;
  const orig = block.origPos ?? block.mesh.position;
  const w = block.width ?? 1.8;
  const h = block.height ?? 2.4;
  const d = block.depth ?? 0.2;
  const isBackWall = w >= d;
  const localU = isBackWall ? (impactPoint.x - orig.x) : (impactPoint.z - orig.z);
  const localY = impactPoint.y - orig.y;

  const { boxes, holeCenterU, holeCenterY, holeW, holeH } = computeWallHoleSubBoxes({
    width: w,
    height: h,
    depth: d,
    localU,
    localY,
    holeW: 0.92 + Math.random() * 0.22,
    holeH: 1.05 + Math.random() * 0.28
  });
  if (boxes.length === 0) return false;

  block.carvedHole = true;
  block.mesh.visible = false;
  block.mesh.userData.noRaycast = true;
  block.mesh.traverse((child) => { child.userData.noRaycast = true; });

  const carvedGroup = new THREE.Group();
  carvedGroup.position.copy(orig);
  const wallMat = block.mesh.material;
  const rimMat = new THREE.MeshStandardMaterial({
    color: block.color ?? 0x9ca3af,
    roughness: 0.94,
    flatShading: true
  });

  for (let i = 0; i < boxes.length; i++) {
    const sb = boxes[i];
    const subMesh = new THREE.Mesh(new THREE.BoxGeometry(sb.w, sb.h, sb.d), wallMat);
    subMesh.position.set(sb.lx, sb.ly, sb.lz);
    subMesh.castShadow = true;
    subMesh.receiveShadow = true;
    subMesh.userData.structuralBlock = block;
    carvedGroup.add(subMesh);
  }

  // Add jagged masonry fracture teeth + bent steel rebar around the carved hole rim
  const wallGeoms = isBackWall ? JAGGED_WALL_GEOMS_X : JAGGED_WALL_GEOMS_Z;
  const rimOffsets = [
    [-holeW * 0.48, 0],
    [holeW * 0.48, 0],
    [0, holeH * 0.48],
    [0, -holeH * 0.48]
  ];
  for (let r = 0; r < rimOffsets.length; r++) {
    const [du, dy] = rimOffsets[r];
    const tooth = new THREE.Mesh(wallGeoms[(block.id + r) % wallGeoms.length], rimMat);
    tooth.position.set(
      isBackWall ? (holeCenterU + du) : 0,
      holeCenterY + dy,
      isBackWall ? 0 : (holeCenterU + du)
    );
    tooth.scale.set(
      isBackWall ? 0.28 : (d * 1.04),
      0.28,
      isBackWall ? (d * 1.04) : 0.28
    );
    tooth.rotation.set((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.35);
    tooth.castShadow = true;
    tooth.userData.noRaycast = true;
    carvedGroup.add(tooth);

    if (r < 2) {
      const rod = new THREE.Mesh(REBAR_GEOM, REBAR_MAT);
      rod.position.set(
        isBackWall ? (holeCenterU + du * 0.85) : 0,
        holeCenterY + (Math.random() - 0.5) * holeH * 0.5,
        isBackWall ? 0 : (holeCenterU + du * 0.85)
      );
      rod.rotation.set((Math.random() - 0.5) * 0.5, 0, Math.PI * 0.5 + (Math.random() - 0.5) * 0.4);
      rod.scale.y = 0.55;
      rod.userData.noRaycast = true;
      carvedGroup.add(rod);
    }
  }

  scene.add(carvedGroup);
  block.carvedGroup = carvedGroup;
  if (_cachedRaycastTargets) {
    _cachedRaycastTargets.push(carvedGroup);
  }
  physics.replaceStaticBlockColliders(block, boxes);

  // Blast jagged polygonal chunks out of the punched hole
  spawnRubbleChunks(impactPoint, block.color ?? 0x9ca3af, Math.max(4, Math.round(7 * MOBILE_FX_SCALE)), 0.42, 2.0, 'masonry');
  spawnDustBurst(impactPoint, block.floor, Math.max(4, Math.round(6 * MOBILE_FX_SCALE)), 0.82, 1.6);
  physics.applyImpulseAtPoint(impactPoint, 2.0, 1.2, 0.25);
  audio.playImpactCrunch();
  addCameraShake(0.18);
  return true;
}

/**
 * Welds an intact collapsing upper wall+slab corner into a single tipping Rapier3D rigid-body
 * superstructure (Red Faction: Guerrilla style) that topples and shatters dynamically on impact.
 */
function spawnTippingAssembly(house, collapsedFloor) {
  if (!house || !physics.ready || collapsedFloor <= 0) return;
  const candidates = [];
  for (let i = 0; i < house.structuralBlocks.length; i++) {
    const b = house.structuralBlocks[i];
    if (b.destroyed || !b.collapsing || b.floor !== collapsedFloor || b.isRoof) continue;
    if (b.isLoadBearing && candidates.length < 3) {
      candidates.push(b);
    }
  }
  if (candidates.length < 2) return;

  const centroid = new THREE.Vector3();
  for (const b of candidates) {
    centroid.add(b.origPos ?? b.mesh.position);
  }
  centroid.divideScalar(candidates.length);

  const group = new THREE.Group();
  group.position.copy(centroid);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;

  for (const b of candidates) {
    const bp = b.origPos ?? b.mesh.position;
    const bw = b.width ?? 1.8;
    const bh = b.height ?? 2.4;
    const bd = b.depth ?? 0.2;
    const mat = new THREE.MeshStandardMaterial({
      color: b.color ?? 0x9ca3af,
      roughness: 0.92,
      flatShading: true
    });
    const part = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mat);
    const lx = bp.x - centroid.x;
    const ly = bp.y - centroid.y;
    const lz = bp.z - centroid.z;
    part.position.set(lx, ly, lz);
    part.castShadow = true;
    part.receiveShadow = true;
    part.userData.noRaycast = true;
    group.add(part);

    minX = Math.min(minX, lx - bw * 0.5);
    maxX = Math.max(maxX, lx + bw * 0.5);
    minY = Math.min(minY, ly - bh * 0.5);
    maxY = Math.max(maxY, ly + bh * 0.5);
    minZ = Math.min(minZ, lz - bd * 0.5);
    maxZ = Math.max(maxZ, lz + bd * 0.5);

    b.integrity = 0;
    b.destroyed = true;
    b.collapsing = false;
    b.mesh.visible = false;
    b.mesh.userData.noRaycast = true;
    if (b.carvedGroup) {
      b.carvedGroup.visible = false;
      b.carvedGroup.traverse((c) => { c.userData.noRaycast = true; });
    }
  }
  physics.syncStaticBlocks(house.structuralBlocks);
  group.userData.noRaycast = true;
  scene.add(group);

  const hx = Math.max(0.35, (maxX - minX) * 0.45);
  const hy = Math.max(0.35, (maxY - minY) * 0.45);
  const hz = Math.max(0.35, (maxZ - minZ) * 0.45);
  const tipDirX = centroid.x >= house.offsetX ? 1 : -1;
  const tipDirZ = centroid.z >= house.offsetZ ? 1 : -1;
  const tipVel = new THREE.Vector3(tipDirX * 0.55, -0.45, tipDirZ * 0.45);
  const tipSpin = new THREE.Vector3(tipDirZ * 0.95, (Math.random() - 0.5) * 0.3, -tipDirX * 1.15);
  const assemblyTag = {
    type: 'tippingAssembly',
    houseIndex: house.index,
    floor: collapsedFloor,
    colorHex: candidates[0].color ?? 0x9ca3af,
    fractured: false
  };
  const bodyId = physics.addDynamicBox({
    pos: group.position,
    quat: group.quaternion,
    halfExtents: { x: hx, y: hy, z: hz },
    vel: tipVel,
    angVel: tipSpin,
    density: 2.1,
    materialType: 'masonry',
    tag: assemblyTag
  });
  assemblyTag.remnantRef = {
    mesh: group,
    bodyId,
    houseIndex: house.index,
    floor: collapsedFloor,
    halfH: hy,
    radius: Math.max(hx, hz),
    density: 2.1,
    materialType: 'masonry',
    tag: assemblyTag,
    vel: tipVel,
    spin: tipSpin,
    settled: false,
    _wasInWater: false
  };
  remnantMeshes.push(assemblyTag.remnantRef);
}

function spawnBlockFracture(block, impactPoint = null, impactDir = null, reason = 'breach') {
  const house = getHouseByIndex(block.houseIndex ?? 0);
  block.mesh.visible = false;
  block.mesh.userData.noRaycast = true;
  block.mesh.traverse((child) => {
    child.userData.noRaycast = true;
  });
  if (block.carvedGroup) {
    block.carvedGroup.visible = false;
    block.carvedGroup.traverse((child) => {
      child.userData.noRaycast = true;
    });
  }
  const center = block.mesh.position;
  const orig = block.origPos ?? center;
  const w = block.width ?? 1.8;
  const h = block.height ?? 2.4;
  const d = block.depth ?? 0.2;

  // Remove this block's static Rapier collider immediately before spawning dynamic fracture pieces
  physics.syncStaticBlocks(structuralBlocks);

  // 1. Wake up any settled rubble/timber/remnants & sleeping Rapier bodies at or above this block's floor
  const wakeY = block.floor * FLOOR_HEIGHT - 0.35;
  physics.wakeBodiesAbove(wakeY);
  for (const r of rubbleChunks) {
    if (r.pos.y >= wakeY) r.settled = false;
  }
  for (const t of timberChunks) {
    if (t.pos.y >= wakeY) t.settled = false;
  }
  for (const rem of remnantMeshes) {
    if (rem.mesh.position.y >= wakeY) {
      rem.settled = false;
      rem.spin.set((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3);
      // Knock any wall stumps on a destroyed upper slab inward off the lower wall top so they never perch
      if (block.isSlab && !block.isRoof && rem.isStump && rem.houseIndex === house.index && rem.floor === block.floor) {
        const localX = rem.mesh.position.x - house.offsetX;
        const localZ = rem.mesh.position.z - house.offsetZ;
        const pushX = localX > 3.5 ? -1.4 : (localX < -3.5 ? 1.4 : (Math.random() - 0.5) * 0.5);
        const pushZ = localZ < -2.3 ? 1.4 : (localZ > 2.3 ? -1.4 : (Math.random() - 0.5) * 0.5);
        const pushVel = new THREE.Vector3(pushX, -0.8, pushZ);
        const pushSpin = new THREE.Vector3((Math.random() - 0.5) * 3.5, (Math.random() - 0.5) * 2.0, (Math.random() - 0.5) * 3.5);
        rem.vel.copy(pushVel);
        rem.spin.copy(pushSpin);
        physics.nudgeDynamicBody(rem.bodyId, pushVel, pushSpin);
      }
    }
  }

  const floorSupported = hasStableSlabSupport(orig.x, block.floor, orig.z, house.index);
  let blockBurn = block.uniforms?.uBurnAmount?.value ?? 0;
  const cfSelf = house.charFields?.[block.floor];
  if (cfSelf && cfSelf.field.isActive()) {
    const s = cfSelf.field.sampleAt(orig.x - house.offsetX, orig.z - house.offsetZ);
    blockBurn = Math.max(blockBurn, s.char, s.ceilingChar * 0.85);
  }
  if (block.isSlab && block.floor > 0 && house.charFields?.[block.floor - 1]?.field.isActive()) {
    const sb = house.charFields[block.floor - 1].field.sampleAt(orig.x - house.offsetX, orig.z - house.offsetZ);
    blockBurn = Math.max(blockBurn, sb.ceilingChar * 0.9);
  }
  blockBurn = Math.max(0, Math.min(1, blockBurn));
  const blockSoot = house.floorSoot[block.floor] ?? 0;
  const darkenCharHex = (hex, amt) => {
    if (amt <= 0.04) return hex;
    const c = new THREE.Color(hex);
    c.lerp(new THREE.Color(0x141211), Math.min(0.88, amt * 0.92));
    return c.getHex();
  };

  if (!block.isSlab && reason !== 'collapse' && floorSupported) {
    // Organic 5-tooth jagged masonry stump (higher corner shoulders, scooped center, exposed timber studs & bent rebar)
    const stumpGroup = new THREE.Group();
    const maxStumpH = 0.56 + Math.random() * 0.28;
    const isBackWall = w > d;
    const span = isBackWall ? w : d;
    const thick = isBackWall ? d : w;
    const stumpMat = new THREE.MeshStandardMaterial({ color: darkenCharHex(block.color ?? 0x9ca3af, blockBurn * 0.65), roughness: 0.94, flatShading: true });
    const innerMat = new THREE.MeshStandardMaterial({ color: darkenCharHex(0x6b7280, blockBurn * 0.55), roughness: 0.96, flatShading: true });
    if (blockBurn > 0.08 || blockSoot > 0.15) {
      applySurfacePhysicsShader(stumpMat, { burn: blockBurn * 0.85, soot: blockSoot * 0.65, surfaceType: 0, isFurniture: true });
    }
    const teeth = 5;
    const wallGeoms = isBackWall ? JAGGED_WALL_GEOMS_X : JAGGED_WALL_GEOMS_Z;
    for (let t = 0; t < teeth; t++) {
      const frac = (t + 0.5) / teeth; // 0..1 across wall span
      const edgeWeight = Math.abs(frac - 0.5) * 2.0; // higher at edges, lower in center breach
      const segLen = (span / teeth) * (1.05 + Math.random() * 0.35);
      const segH = maxStumpH * (0.28 + edgeWeight * 0.65 + Math.random() * 0.32);
      const offset = (frac - 0.5) * span * 0.92 + (Math.random() - 0.5) * 0.08;
      const tooth = new THREE.Mesh(
        wallGeoms[(block.id + t) % wallGeoms.length],
        (t === 1 || t === 3) ? innerMat : stumpMat
      );
      tooth.scale.set(
        isBackWall ? segLen : thick * (0.95 + Math.random() * 0.12),
        segH,
        isBackWall ? thick * (0.95 + Math.random() * 0.12) : segLen
      );
      tooth.position.set(isBackWall ? offset : 0, segH * 0.42 - maxStumpH * 0.5, isBackWall ? 0 : offset);
      tooth.rotation.z = isBackWall ? (Math.random() - 0.5) * 0.24 : 0;
      tooth.rotation.x = isBackWall ? 0 : (Math.random() - 0.5) * 0.24;
      tooth.castShadow = true;
      tooth.receiveShadow = true;
      tooth.userData.noRaycast = true;
      stumpGroup.add(tooth);
    }
    // Exposed splintered wooden studs & bent steel rebar poking out of broken masonry
    for (let r = 0; r < 3; r++) {
      const off = ((r + 0.5) / 3 - 0.5) * span * 0.72 + (Math.random() - 0.5) * 0.14;
      const isRebar = r === 1;
      const rod = new THREE.Mesh(isRebar ? REBAR_GEOM : STUD_GEOM, isRebar ? REBAR_MAT : STUD_MAT);
      rod.position.set(isBackWall ? off : 0, maxStumpH * 0.18 + Math.random() * 0.12, isBackWall ? 0 : off);
      rod.rotation.set((Math.random() - 0.5) * 0.42, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.42);
      rod.scale.y = 0.65 + Math.random() * 0.65;
      rod.castShadow = true;
      rod.userData.noRaycast = true;
      stumpGroup.add(rod);
    }
    stumpGroup.position.set(orig.x, block.floor * FLOOR_HEIGHT + maxStumpH * 0.5, orig.z);
    stumpGroup.userData.noRaycast = true;
    scene.add(stumpGroup);
    const stumpBodyId = physics.addDynamicBox({
      pos: stumpGroup.position,
      quat: stumpGroup.quaternion,
      halfExtents: { x: w * 0.46, y: maxStumpH * 0.42, z: d * 0.46 },
      density: 2.2,
      materialType: 'masonry'
    });
    remnantMeshes.push({
      mesh: stumpGroup,
      bodyId: stumpBodyId,
      houseIndex: house.index,
      floor: block.floor,
      isStump: true,
      halfH: maxStumpH * 0.5,
      density: 2.2,
      materialType: 'masonry',
      vel: new THREE.Vector3(),
      spin: new THREE.Vector3(),
      settled: stumpBodyId == null,
      _wasInWater: false
    });
  }

  // Spawn 4 large irregular polygonal falling wall chunks for realistic masonry breakup (not just uniform tiny pebbles)
  if (!block.isSlab) {
    const isBackWall = w > d;
    const span = isBackWall ? w : d;
    const thick = isBackWall ? d : w;
    const wallGeoms = isBackWall ? JAGGED_WALL_GEOMS_X : JAGGED_WALL_GEOMS_Z;
    const chunkMat = new THREE.MeshStandardMaterial({
      color: darkenCharHex(block.color ?? 0x9ca3af, blockBurn * 0.62),
      roughness: 0.92,
      flatShading: true
    });
    if (blockBurn > 0.08 || blockSoot > 0.15) {
      applySurfacePhysicsShader(chunkMat, { burn: blockBurn * 0.85, soot: blockSoot * 0.65, surfaceType: 0, isFurniture: true });
    }
    const wallChunkCount = Math.max(2, Math.round(4 * MOBILE_FX_SCALE));
    for (let k = 0; k < wallChunkCount; k++) {
      // Irregular golden-ratio Voronoi placement across the wall face
      const u = (((k * 0.6180339887) + (block.id * 0.23)) % 1.0) - 0.5;
      const v = ((k + 0.5) / wallChunkCount - 0.5) * 0.78 + (Math.random() - 0.5) * 0.18;
      const cw = span * (0.34 + Math.random() * 0.26);
      const ch = h * (0.28 + Math.random() * 0.24);
      const piece = new THREE.Mesh(wallGeoms[(block.id + k * 2) % wallGeoms.length], chunkMat);
      piece.scale.set(isBackWall ? cw : thick, ch, isBackWall ? thick : cw);
      piece.position.set(
        orig.x + (isBackWall ? u * span * 0.68 : (Math.random() - 0.5) * 0.06),
        orig.y + v * h,
        orig.z + (isBackWall ? (Math.random() - 0.5) * 0.06 : u * span * 0.68)
      );
      piece.rotation.set((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.4);
      piece.castShadow = true;
      piece.receiveShadow = true;
      piece.userData.noRaycast = true;
      scene.add(piece);

      const outBlast = impactPoint
        ? piece.position.clone().sub(impactPoint).normalize().multiplyScalar(1.6 + Math.random() * 2.4)
        : new THREE.Vector3((Math.random() - 0.5) * 1.8, 0.25 + Math.random() * 0.7, (Math.random() - 0.5) * 1.8);
      if (impactDir) outBlast.addScaledVector(impactDir, 1.5 + Math.random() * 1.4);
      const pieceSpin = new THREE.Vector3((Math.random() - 0.5) * 3.8, (Math.random() - 0.5) * 2.4, (Math.random() - 0.5) * 3.8);
      const pieceTag = {
        type: 'wallSection',
        houseIndex: house.index,
        floor: block.floor,
        colorHex: darkenCharHex(block.color ?? 0x9ca3af, blockBurn * 0.6),
        fractured: false
      };
      const pieceBodyId = physics.addDynamicBox({
        pos: piece.position,
        quat: piece.quaternion,
        halfExtents: {
          x: (isBackWall ? cw : thick) * 0.42,
          y: ch * 0.42,
          z: (isBackWall ? thick : cw) * 0.42
        },
        vel: outBlast,
        angVel: pieceSpin,
        density: 2.15,
        materialType: 'masonry',
        tag: pieceTag
      });
      remnantMeshes.push({
        mesh: piece,
        bodyId: pieceBodyId,
        houseIndex: house.index,
        floor: block.floor,
        halfH: ch * 0.42,
        radius: Math.max(cw, ch) * 0.32,
        density: 2.15,
        materialType: 'masonry',
        tag: pieceTag,
        vel: outBlast,
        spin: pieceSpin,
        settled: false,
        _wasInWater: false
      });
    }
  } else if (block.isSlab) {
    // Mark slab footprint as breached so water drains cleanly onto the floor below with zero floating film
    if (!block.isRoof && house.waterFloors[block.floor]) {
      const wf = house.waterFloors[block.floor];
      wf.setBreachedRect(
        orig.x - w * 0.5 - 0.08,
        orig.x + w * 0.5 + 0.08,
        orig.z - d * 0.5 - 0.08,
        orig.z + d * 0.5 + 0.08
      );
      const anySlabLeft = house.structuralBlocks.some(
        (b) => b.isSlab && !b.isRoof && b.floor === block.floor && !b.destroyed
      );
      if (!anySlabLeft) {
        wf.setBreachedRect(
          house.offsetX - wf.width,
          house.offsetX + wf.width,
          house.offsetZ - wf.depth,
          house.offsetZ + wf.depth
        );
      }
    }
    if (!block.isRoof && house.smokeLayers[block.floor]) {
      house.smokeLayers[block.floor].mesh.visible = false;
    }
    // Break collapsed floor slabs and roof into 4 uneven falling sections inset away from lower walls so nothing snags
    const slabBaseHex = block.isRoof ? block.color : 0x7c502b;
    const slabSectionMat = new THREE.MeshStandardMaterial({
      color: darkenCharHex(slabBaseHex, blockBurn * 0.55),
      roughness: 0.9
    });
    if (blockBurn > 0.06 || blockSoot > 0.12) {
      applySurfacePhysicsShader(slabSectionMat, {
        burn: blockBurn,
        soot: blockSoot,
        surfaceType: block.isRoof ? 2 : 1,
        isFurniture: true
      });
    }
    const qw = w * 0.46;
    const qd = d * 0.46;
    let slabIdx = 0;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pieceW = qw * (0.85 + Math.random() * 0.34);
        const pieceD = qd * (0.85 + Math.random() * 0.34);
        const section = new THREE.Mesh(
          JAGGED_SLAB_GEOMS[(block.id + slabIdx++) % JAGGED_SLAB_GEOMS.length],
          slabSectionMat
        );
        section.scale.set(pieceW, h, pieceD);
        section.rotation.y = (Math.random() - 0.5) * 0.85;
        const px = Math.max(
          house.offsetX - 3.88 + pieceW * 0.5,
          Math.min(orig.x + sx * (w * 0.23), house.offsetX + 3.88 - pieceW * 0.5)
        );
        const pz = Math.max(
          house.offsetZ - 2.68 + pieceD * 0.5,
          Math.min(orig.z + sz * (d * 0.23), house.offsetZ + 2.68 - pieceD * 0.5)
        );
        section.position.set(px, orig.y - 0.04, pz);
        section.castShadow = true;
        section.receiveShadow = true;
        section.userData.noRaycast = true;
        scene.add(section);
        const relPx = px - house.offsetX;
        const relPz = pz - house.offsetZ;
        const inwardX = relPx + pieceW * 0.5 > 3.2
          ? -(0.45 + Math.random() * 0.4)
          : (relPx - pieceW * 0.5 < -3.2 ? (0.45 + Math.random() * 0.4) : sx * (0.25 + Math.random() * 0.35));
        const inwardZ = relPz - pieceD * 0.5 < -1.8
          ? (0.45 + Math.random() * 0.4)
          : (relPz + pieceD * 0.5 > 1.8 ? -(0.45 + Math.random() * 0.4) : sz * (0.25 + Math.random() * 0.35));
        const secVel = (reason === 'tornado' && block.isRoof)
          ? new THREE.Vector3(
              (impactDir ? impactDir.x * 4.5 : 0) + sx * (1.2 + Math.random() * 1.4),
              3.4 + Math.random() * 2.2,
              (impactDir ? impactDir.z * 4.5 : 0) + sz * (1.2 + Math.random() * 1.4)
            )
          : new THREE.Vector3(inwardX, -1.25, inwardZ);
        const secSpin = new THREE.Vector3((Math.random() - 0.5) * 2.1, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 2.1);
        const secDensity = block.isRoof ? 1.95 : 0.66;
        const secMatType = block.isRoof ? 'masonry' : 'wood';
        const secTag = {
          type: 'slabSection',
          houseIndex: house.index,
          floor: block.floor,
          isRoof: Boolean(block.isRoof),
          fractured: false,
          colorHex: block.isRoof ? block.color : 0x7c502b
        };
        const secBodyId = physics.addDynamicBox({
          pos: section.position,
          quat: section.quaternion,
          halfExtents: { x: pieceW * 0.5, y: h * 0.5, z: pieceD * 0.5 },
          vel: secVel,
          angVel: secSpin,
          density: secDensity,
          materialType: secMatType,
          absorbency: block.isRoof ? 0 : 0.14,
          tag: secTag
        });
        remnantMeshes.push({
          mesh: section,
          bodyId: secBodyId,
          houseIndex: house.index,
          floor: block.floor,
          halfH: h / 2 + 0.08,
          radius: Math.min(pieceW, pieceD) * 0.35,
          density: secDensity,
          materialType: secMatType,
          tag: secTag,
          vel: secVel,
          spin: secSpin,
          settled: false,
          _wasInWater: false
        });
      }
    }

    // Spawn snapped wooden floor joists when timber floor slabs fracture
    if (!block.isRoof) {
      spawnTimberSplinters(orig, 8, Math.min(w, d) * 0.75, darkenCharHex(0x6b4423, blockBurn), impactDir, 0.75);
      audio.playWoodSnap();
    }

    // Drop any walls on this floor that were standing directly on this destroyed slab
    if (!block.isRoof) {
      for (const b of house.structuralBlocks) {
        if (!b.destroyed && b.isLoadBearing && b.floor === block.floor) {
          const bp = b.origPos ?? b.mesh.position;
          const sy = getSupportingFloorY(bp.x, block.floor * FLOOR_HEIGHT + 0.1, bp.z);
          if (sy < block.floor * FLOOR_HEIGHT - 0.1) {
            b.integrity = 0;
            b.destroyed = true;
            spawnBlockFracture(b, null, null, 'collapse');
          }
        }
      }
    }
  }

  // 2. Coherent sub-panel fracture chunks: wall panels fracture across a 3x4 grid with impact-centered velocity gradation
  if (!block.isSlab) {
    const cols = 3;
    const rows = 4;
    const isBackWall = w > d;
    const span = isBackWall ? w : d;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const u = ((c + 0.5) / cols - 0.5) + (Math.random() - 0.5) * 0.16;
        const v = ((r + 0.5) / rows - 0.5) + (Math.random() - 0.5) * 0.12;
        const rx = orig.x + (isBackWall ? u * span : (Math.random() - 0.5) * 0.08);
        const ry = orig.y + v * h * 0.9;
        const rz = orig.z + (isBackWall ? (Math.random() - 0.5) * 0.08 : u * span);
        const pos = new THREE.Vector3(rx, ry, rz);

        // Chunks closer to impact point shatter finer & blast faster; outer chunks stay larger
        const distToImpact = impactPoint ? pos.distanceTo(impactPoint) : 1.5;
        const proximity = Math.max(0, 1.0 - distToImpact / 2.2);
        const sizeScale = (1.15 - proximity * 0.42) * (0.78 + Math.random() * 0.45);
        const sx = (isBackWall ? 1.15 : 0.72) * sizeScale;
        const sy = (0.95 + Math.random() * 0.45) * sizeScale;
        const sz = (isBackWall ? 0.72 : 1.15) * sizeScale;
        const scale = new THREE.Vector3(sx, sy, sz);

        _rubbleEuler.set(Math.random() * 3.14, Math.random() * 3.14, Math.random() * 3.14);
        const quat = new THREE.Quaternion().setFromEuler(_rubbleEuler);

        const blast = impactPoint
          ? pos.clone().sub(impactPoint).normalize().multiplyScalar(1.8 + proximity * 3.6 + Math.random() * 1.4)
          : new THREE.Vector3((Math.random() - 0.5) * 2.2, 0.4 + Math.random() * 1.0, (Math.random() - 0.5) * 2.2);
        if (impactDir) blast.addScaledVector(impactDir, 1.4 + proximity * 2.4);

        const spin = new THREE.Vector3(
          (Math.random() - 0.5) * (6 + proximity * 6),
          (Math.random() - 0.5) * (6 + proximity * 6),
          (Math.random() - 0.5) * (6 + proximity * 6)
        );
        const bodyId = physics.addDynamicBox({
          pos,
          quat,
          halfExtents: { x: 0.14 * sx, y: 0.12 * sy, z: 0.14 * sz },
          vel: blast,
          angVel: spin,
          density: 2.0,
          materialType: 'masonry'
        });
        const palette = [block.color, 0x94a3b8, 0x78716c, 0xb8bec8];
        const rowCharBoost = blockBurn * (0.55 + 0.55 * (r / Math.max(1, rows - 1)));
        const colorHex = darkenCharHex(palette[(r * cols + c) % palette.length], Math.min(1, rowCharBoost + blockSoot * 0.35 * (r / Math.max(1, rows - 1))));
        pushRubbleChunk({
          pos,
          quat,
          scale,
          colorHex,
          halfH: 0.12 * sy,
          radius: 0.15 * Math.max(sx, sz),
          vel: blast,
          spin,
          bodyId,
          density: 2.0,
          materialType: 'masonry'
        });
      }
    }
    // Internal wall framing wood studs splintering out of breached plaster wall
    spawnTimberSplinters(impactPoint ?? orig, 3, 0.7, 0x8b6239, impactDir, 0.9);
  } else {
    // Slab & roof irregular masonry/wood rubble chunks
    const count = 18;
    for (let i = 0; i < count; i++) {
      const sx = 1.35 + Math.random() * 1.6;
      const sy = 0.5 + Math.random() * 0.45;
      const sz = 1.25 + Math.random() * 1.5;
      let rx = orig.x + (Math.random() - 0.5) * w * 0.85;
      const ry = orig.y + (Math.random() - 0.5) * h * 0.7;
      let rz = orig.z + (Math.random() - 0.5) * d * 0.85;
      rx = Math.max(house.offsetX - 3.88 + 0.14 * sx, Math.min(rx, house.offsetX + 3.88 - 0.14 * sx));
      rz = Math.max(house.offsetZ - 2.68 + 0.14 * sz, Math.min(rz, house.offsetZ + 2.68 - 0.14 * sz));
      const pos = new THREE.Vector3(rx, ry, rz);
      const scale = new THREE.Vector3(sx, sy, sz);
      _rubbleEuler.set(Math.random() * 3.14, Math.random() * 3.14, Math.random() * 3.14);
      const quat = new THREE.Quaternion().setFromEuler(_rubbleEuler);
      const blast = new THREE.Vector3((Math.random() - 0.5) * 2.4, -0.4 + Math.random() * 1.2, (Math.random() - 0.5) * 2.4);
      const spin = new THREE.Vector3((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 7, (Math.random() - 0.5) * 7);
      const chunkDensity = block.isRoof ? 1.95 : 0.6;
      const matType = block.isRoof ? 'masonry' : 'wood';
      const bodyId = physics.addDynamicBox({
        pos,
        quat,
        halfExtents: { x: 0.14 * sx, y: 0.11 * sy, z: 0.14 * sz },
        vel: blast,
        angVel: spin,
        density: chunkDensity,
        materialType: matType,
        absorbency: block.isRoof ? 0 : 0.15
      });
      const colorHex = block.isRoof ? (i % 2 === 0 ? 0x334155 : 0x475569) : (i % 2 === 0 ? 0x7c5332 : 0x5c3c22);
      pushRubbleChunk({
        pos,
        quat,
        scale,
        colorHex,
        halfH: 0.11 * sy,
        radius: 0.15 * Math.max(sx, sz),
        vel: blast,
        spin,
        bodyId,
        density: chunkDensity,
        materialType: matType
      });
    }
  }

  // Billowing masonry / plaster demolition dust cloud
  spawnDustBurst(impactPoint ?? orig, block.floor, block.isSlab ? 10 : 7, block.isSlab ? 1.25 : 0.95, block.isSlab ? 2.1 : 1.7);
  trimRemnantPool();
}

const MAX_REMNANTS = isMobileDevice ? 56 : 112;
const remnantMeshes = [];

function trimRemnantPool() {
  while (remnantMeshes.length > MAX_REMNANTS) {
    const oldest = remnantMeshes.shift();
    if (oldest.bodyId != null) physics.removeDynamicBody(oldest.bodyId);
    if (oldest.mesh) {
      scene.remove(oldest.mesh);
      if (oldest.mesh.geometry && !oldest.mesh.geometry.userData?.shared) oldest.mesh.geometry.dispose();
      if (oldest.mesh.material) oldest.mesh.material.dispose();
    }
  }
}

function spawnRubbleChunks(origin, colorHex = 0x94a3b8, count = 6, spread = 0.8, density = 1.9, materialType = 'masonry') {
  for (let i = 0; i < count; i++) {
    const pos = origin.clone().add(new THREE.Vector3(
      (Math.random() - 0.5) * spread,
      (Math.random() - 0.5) * spread,
      (Math.random() - 0.5) * spread
    ));
    const sx = 0.42 + Math.random() * 0.65;
    const sy = 0.36 + Math.random() * 0.55;
    const sz = 0.42 + Math.random() * 0.65;
    const scale = new THREE.Vector3(sx, sy, sz);
    _rubbleEuler.set(Math.random() * 3.14, Math.random() * 3.14, Math.random() * 3.14);
    const quat = new THREE.Quaternion().setFromEuler(_rubbleEuler);
    const vel = new THREE.Vector3((Math.random() - 0.5) * 3.6, 0.7 + Math.random() * 2.1, (Math.random() - 0.5) * 3.6);
    const spin = new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9);
    const bodyId = physics.addDynamicBox({
      pos,
      quat,
      halfExtents: { x: 0.14 * sx, y: 0.11 * sy, z: 0.14 * sz },
      vel,
      angVel: spin,
      density,
      materialType
    });
    pushRubbleChunk({
      pos,
      quat,
      scale,
      colorHex,
      halfH: 0.11 * sy,
      radius: 0.15 * Math.max(sx, sz),
      vel,
      spin,
      bodyId,
      density,
      materialType
    });
  }
}

function spawnGlassShards(origin, floor, outwardDir = null, blastSpeed = 1.0) {
  const floorY = floor * FLOOR_HEIGHT + 0.02;
  const dirZ = outwardDir ? outwardDir.z : 1.0;
  const dirX = outwardDir ? outwardDir.x : 0.0;
  const isSideWall = Math.abs(dirX) > Math.abs(dirZ);
  const shardCount = isMobileDevice ? 12 : 18;
  for (let i = 0; i < shardCount; i++) {
    if (debrisShards.length >= MAX_GLASS_SHARDS) {
      debrisShards.shift();
    }
    const pos = new THREE.Vector3(
      origin.x + (isSideWall ? Math.sign(dirX || 1) * 0.06 : (Math.random() - 0.5) * 1.35),
      origin.y + (Math.random() - 0.5) * 1.1,
      origin.z + (isSideWall ? (Math.random() - 0.5) * 1.2 : Math.sign(dirZ || 1) * 0.06)
    );
    const scale = new THREE.Vector3(0.65 + Math.random() * 0.95, 0.65 + Math.random() * 0.95, 1.0);
    _rubbleEuler.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    const quat = new THREE.Quaternion().setFromEuler(_rubbleEuler);
    debrisShards.push({
      pos,
      scale,
      quat,
      floor,
      floorY,
      vel: new THREE.Vector3(
        dirX * (1.5 + Math.random() * 2.0) * blastSpeed + (Math.random() - 0.5) * 2.2 * blastSpeed,
        (0.2 + Math.random() * 1.4) * blastSpeed,
        dirZ * (1.3 + Math.random() * 2.6) * blastSpeed + (Math.random() - 0.5) * 0.8
      ),
      spin: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 12),
      life: 1.0,
      splashed: false
    });
  }
}

function shatterWindow(win, outwardDir = null, cause = 'thermal') {
  if (!win || win.broken) return false;
  const house = getHouseByIndex(win.houseIndex ?? 0);
  win.broken = true;
  win.glass.visible = false;
  const f = win.floor;
  const blastSpeed = cause === 'blast' ? 1.65 : (cause === 'breach' ? 1.25 : 1.0);
  spawnGlassShards(win.group.position, f, outwardDir, blastSpeed);
  audio.playGlassShatter();

  if (house.floorTemps[f] > 100) {
    house.floorTemps[f] = Math.max(22, house.floorTemps[f] - 45);
  }
  if (house.floorTemps[f] > 320 && house.floorO2[f] < 0.175) {
    triggerBackdraftShockwave(win.group.position, f, outwardDir, house.index);
  }
  return true;
}

function shatterFurnitureItem(item, impactPoint = null, impactDir = null) {
  if (!item || item.shattered) return false;
  const house = getHouseByIndex(item.houseIndex ?? 0);
  item.shattered = true;
  item.burning = false;
  item.fuel = Math.min(item.fuel, 0.08);
  item.group.visible = false;
  item.group.traverse((child) => {
    child.userData.noRaycast = true;
  });
  if (item.fixedBodyId != null) {
    physics.removeFixedBody(item.fixedBodyId);
    item.fixedBodyId = null;
  }
  if (item.bodyId != null) {
    physics.removeDynamicBody(item.bodyId);
    item.bodyId = null;
  }

  const origin = impactPoint ? impactPoint.clone() : item.group.position.clone().add(new THREE.Vector3(0, 0.35, 0));
  const sType = item.shatterType ?? item.materialType;
  if (sType === 'electronics') {
    // TV / PC Monitor implodes with glass shards, dark plastic chunks, and electrical arc sparks
    spawnGlassShards(origin, item.floor, impactDir, 0.9);
    spawnRubbleChunks(origin, 0x1e293b, 6, 0.45, 1.4, 'metal');
    for (let i = 0; i < 14; i++) {
      spawnParticle(
        'spark',
        origin.clone(),
        new THREE.Vector3((Math.random() - 0.5) * 3.8, 0.8 + Math.random() * 2.4, (Math.random() - 0.5) * 3.8),
        item.floor,
        0.13,
        1.0,
        house.index
      );
    }
    audio.playGlassShatter();
    audio.playCeramicShatter();
    // Electrical fault can spark nearby dry combustibles if warm
    if (house.floorTemps[item.floor] > 80 || Math.random() < 0.35) {
      spawnParticle('smoke', origin.clone(), new THREE.Vector3(0, 0.9, 0), item.floor, 0.55, 1.0, house.index);
    }
  } else if (sType === 'ceramic') {
    const col = /Plant/i.test(item.name) ? 0x9a4a2b : 0xe2e8f0;
    spawnRubbleChunks(origin, col, 6, 0.35, 2.0, 'masonry');
    if (/Plant/i.test(item.name)) {
      spawnRubbleChunks(origin, 0x3f2e1e, 4, 0.4, 1.5, 'masonry');
      spawnDustBurst(origin, item.floor, 3, 0.45, 1.1);
    }
    audio.playCeramicShatter();
  } else {
    // Wood / charred furniture collapses into buoyant splinters + embers if hot
    const isCharred = (item.thermalChar ?? 0) > 0.45 || item.fuel < 0.35;
    const woodColor = isCharred ? 0x26211e : 0x7c5332;
    spawnTimberSplinters(origin, 6, 0.75, woodColor, impactDir, 0.95);
    spawnDustBurst(origin, item.floor, 4, 0.55, 1.2);
    if (isCharred || item.temp > 220) {
      for (let i = 0; i < 10; i++) {
        spawnParticle(
          'spark',
          origin.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.15, (Math.random() - 0.5) * 0.5)),
          new THREE.Vector3((Math.random() - 0.5) * 2.4, 1.2 + Math.random() * 2.0, (Math.random() - 0.5) * 2.4),
          item.floor,
          0.11,
          1.0,
          house.index
        );
      }
    }
    audio.playWoodSnap();
  }
  return true;
}

function triggerSolventExplosion(item, originPos) {
  const house = getHouseByIndex(item.houseIndex ?? 0);
  const origin = originPos
    ? new THREE.Vector3(originPos.x, originPos.y + 0.2, originPos.z)
    : item.group.position.clone().add(new THREE.Vector3(0, 0.2, 0));
  const f = item.floor;

  audio.playExplosion();
  addCameraShake(0.88);
  physics.applyImpulseAtPoint(origin, 4.2, 3.6, 0.55);

  // Shatter the ruptured solvent cans into glowing metal shrapnel (mark shattered/extinguished so no ghost fire persists)
  item.shattered = true;
  item.burning = false;
  item.fuel = 0;
  item.group.visible = false;
  item.group.traverse((c) => { c.userData.noRaycast = true; });
  if (item.fixedBodyId != null) {
    physics.removeFixedBody(item.fixedBodyId);
    item.fixedBodyId = null;
  }
  if (item.bodyId != null) {
    physics.removeDynamicBody(item.bodyId);
    item.bodyId = null;
  }
  spawnRubbleChunks(origin, 0x991b1b, 6, 0.4, 2.4, 'metal');

  // BLEVE fireball, spark shower, smoke & masonry dust blast
  for (let i = 0; i < 26; i++) {
    const ang = Math.random() * Math.PI * 2;
    const elev = (Math.random() - 0.25) * 2.6;
    const spd = 1.6 + Math.random() * 3.4;
    spawnParticle(
      i % 4 === 0 ? 'smoke' : 'fire',
      origin.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.4)),
      new THREE.Vector3(Math.cos(ang) * spd, Math.max(0.4, elev), Math.sin(ang) * spd),
      f,
      i % 4 === 0 ? 1.35 : 1.15,
      1.5,
      house.index
    );
  }
  for (let i = 0; i < 22; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 2.4 + Math.random() * 4.2;
    spawnParticle(
      'spark',
      origin.clone(),
      new THREE.Vector3(Math.cos(ang) * spd, 1.4 + Math.random() * 3.2, Math.sin(ang) * spd),
      f,
      0.14,
      1.0,
      house.index
    );
  }
  spawnDustBurst(origin, f, 8, 1.15, 2.5);

  // Blast overpressure shatters all unbroken windows on this floor & damages nearby walls/workbench
  for (const win of house.windows) {
    if (win.floor === f && !win.broken) {
      const outDir = win.outwardDir
        ? new THREE.Vector3(win.outwardDir.x, win.outwardDir.y, win.outwardDir.z)
        : new THREE.Vector3(0, 0.15, -1);
      shatterWindow(win, outDir, 'blast');
    }
  }
  // Stamp radial BLEVE blast charring & smoldering ember heat onto floor, walls & ceiling
  if (house.charFields && house.charFields[f]) {
    house.charFields[f].field.stampBlastScorch(origin.x - house.offsetX, origin.z - house.offsetZ, 3.0, 0.90);
  }
  for (const b of house.structuralBlocks) {
    if (b.destroyed || b.floor !== f) continue;
    const bp = b.origPos ?? b.mesh.position;
    const dist = origin.distanceTo(bp);
    if (dist < 2.8) {
      const maxBlast = b.isSlab ? 0.24 : 0.36;
      const blastDmg = (1.0 - dist / 2.8) * maxBlast;
      if (damageBlock(b, blastDmg)) {
        spawnBlockFracture(b, origin, bp.clone().sub(origin).normalize(), 'blast');
      } else if (b.uniforms) {
        const scorchProx = 1.0 - dist / 2.8;
        b.uniforms.uBurnAmount.value = Math.min(0.95, (b.uniforms.uBurnAmount.value ?? 0) + scorchProx * 0.52);
        b.uniforms.uEmberGlow.value = Math.min(0.95, (b.uniforms.uEmberGlow.value ?? 0) + scorchProx * 0.65);
      }
    }
  }
  // Blast knocks over nearby furniture on the same floor
  for (const other of house.flammables) {
    if (other === item || other.shattered || other.floor !== f || other.isStructural) continue;
    const d = other.group.position.distanceTo(origin);
    if (d < 3.2) {
      if (other.isHanging && !other.fallen) {
        const pushDir = other.group.position.clone().sub(origin).normalize();
        other.swingVel += pushDir.x * 5.2;
        other.swingVelX += pushDir.z * 5.2;
      } else if (!other.fallen) {
        other.fallen = true;
      }
    }
  }
  // Blast also damages nearby destructible Filipino town buildings & street objects
  const townBlastResults = applyExplosionToTown(filipinoTownState, origin, 3.8, 0.95, { reason: 'blast' });
  for (let i = 0; i < townBlastResults.length; i++) {
    handleTownDamageResult(townBlastResults[i], { impactPoint: origin, reason: 'blast' });
  }
}

function triggerTownVehicleExplosion(obj, origin, depth = 0) {
  const blastR = obj.blastRadius || 4.0;
  const blastPow = obj.blastPower || 0.85;
  audio.playExplosion();
  addCameraShake(Math.min(0.95, 0.52 + blastPow * 0.35));
  physics.applyImpulseAtPoint(origin, blastR, 3.8 + blastPow * 1.4, 0.65);

  if (gameMode === GAME_MODES.DEATHMATCH && activeDeathmatch) {
    dmVisuals.spawnShockwave(origin.x, Math.max(-0.15, origin.y - 0.3), origin.z, 0xf97316, blastR * 1.15);
    spawnDeathmatchFire(activeDeathmatch, origin.x, -0.18, origin.z, {
      radius: Math.max(1.8, blastR * 0.52),
      intensity: 1.25,
      ttl: 10.0
    });
    for (let fi = 0; fi < activeDeathmatch.fighters.length; fi++) {
      const f = activeDeathmatch.fighters[fi];
      if (!f || f.state === 'ko') continue;
      const d = Math.hypot(f.x - origin.x, f.z - origin.z);
      if (d <= blastR) {
        const falloff = Math.max(0.25, 1.0 - d / blastR);
        f.hp = Math.max(0, f.hp - 36 * blastPow * falloff);
        f.burnTimer = Math.max(f.burnTimer, 4.2 * falloff);
        const dx = f.x - origin.x;
        const dz = f.z - origin.z;
        const inv = 1 / (Math.hypot(dx, dz) || 1);
        f.vx += dx * inv * (8.5 * falloff);
        f.vz += dz * inv * (8.5 * falloff);
        f.vy = Math.max(f.vy, 5.2 * falloff);
        f.grounded = false;
      }
    }
  }

  const fireCount = Math.max(10, Math.round(24 * MOBILE_FX_SCALE));
  for (let i = 0; i < fireCount; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 1.8 + Math.random() * 4.2;
    spawnParticle(
      i % 4 === 0 ? 'smoke' : 'fire',
      origin.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.35 + Math.random() * 0.6, (Math.random() - 0.5) * 0.8)),
      new THREE.Vector3(Math.cos(ang) * spd, 1.5 + Math.random() * 3.4, Math.sin(ang) * spd),
      0,
      i % 4 === 0 ? 1.4 : 1.15,
      1.5,
      -1
    );
  }
  const sparkCount = Math.max(8, Math.round(20 * MOBILE_FX_SCALE));
  for (let i = 0; i < sparkCount; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 2.6 + Math.random() * 5.0;
    spawnParticle(
      'spark',
      origin.clone().add(new THREE.Vector3(0, 0.4, 0)),
      new THREE.Vector3(Math.cos(ang) * spd, 1.8 + Math.random() * 3.6, Math.sin(ang) * spd),
      0,
      0.15,
      1.1,
      -1
    );
  }
  spawnDustBurst(origin, 0, 8, 1.25, 2.8);

  // Damage nearby core house structural blocks & ignite nearby flammables
  for (const house of houses) {
    if (Math.hypot(house.offsetX - origin.x, house.offsetZ - origin.z) > blastR + 5.5) continue;
    for (const b of house.structuralBlocks) {
      if (b.destroyed) continue;
      const bp = b.origPos ?? b.mesh.position;
      const dist = origin.distanceTo(bp);
      if (dist < blastR * 0.85) {
        const dmg = (1.0 - dist / (blastR * 0.85)) * 0.65 * blastPow;
        if (damageBlock(b, dmg)) {
          spawnBlockFracture(b, origin, bp.clone().sub(origin).normalize(), 'blast');
        }
      }
    }
  }

  // Chain-reaction damage to adjacent destructible town buildings & vehicles (depth-capped)
  if (depth < 2) {
    const chainResults = applyExplosionToTown(filipinoTownState, origin, blastR, 0.95 * blastPow, {
      ignoreId: obj.id,
      reason: 'explosion'
    });
    for (let i = 0; i < chainResults.length; i++) {
      handleTownDamageResult(chainResults[i], { impactPoint: origin, reason: 'explosion', chainDepth: depth + 1 });
    }
    if (chainResults.length > 0) {
      physics.applyImpulseAtPoint(origin, blastR, 3.0 + blastPow * 1.2, 0.55);
    }
  }
}

const _townScratchVec = new THREE.Vector3();
const _townScratchQuat = new THREE.Quaternion();

/**
 * Releases a movable Filipino street object (jeepney, tricycle, street cart, crate cluster,
 * monoblock table set) from its static Rapier collider into a live dynamic Rapier3D rigid body
 * that tumbles, slides, bounces, floats on water, lifts in tornadoes, and takes collision damage!
 */
function releaseTownDynamicObject(obj, initVel = null, initAngVel = null) {
  if (!obj || obj.destroyed || obj.uprooted || obj.physicsMode !== 'dynamic_prop') return false;
  const vis = filipinoTown.visualsById.get(obj.id);
  if (!vis || !vis.rootGroup) return false;

  if (obj.fixedBodyId != null) {
    physics.removeFixedBody(obj.fixedBodyId);
    obj.fixedBodyId = null;
  }
  obj.uprooted = true;

  if (!physics.ready) return true;

  vis.rootGroup.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(vis.rootGroup);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  if (size.x < 0.05 || size.y < 0.05 || size.z < 0.05) {
    size.set(obj.w, obj.h, obj.d);
    center.set(obj.x, obj.y, obj.z);
  }

  // Exact same local offset math as core house dynamic furniture so visual root tracks Rapier body center seamlessly
  obj.bodyOffset = vis.rootGroup.position.clone()
    .sub(center)
    .applyQuaternion(vis.rootGroup.quaternion.clone().invert());
  obj._halfExtents = {
    x: Math.max(0.08, size.x * 0.46),
    y: Math.max(0.06, size.y * 0.46),
    z: Math.max(0.08, size.z * 0.46)
  };

  const vel = initVel || new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.25, (Math.random() - 0.5) * 0.6);
  const angVel = initAngVel || new THREE.Vector3((Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 1.6);

  obj.bodyId = physics.addDynamicBox({
    pos: center,
    quat: vis.rootGroup.quaternion,
    halfExtents: obj._halfExtents,
    vel,
    angVel,
    density: obj.density ?? 1.15,
    materialType: obj.materialType ?? 'default',
    absorbency: obj.absorbency ?? 0,
    wetness: obj.wetness ?? 0,
    tag: { type: 'townProp', objId: obj.id }
  });
  return true;
}

/**
 * Fractures a single modular structural part of a Filipino town building or segmented barrier:
 * - Removes its Rapier fixed collider & wakes nearby bodies.
 * - Detachable assemblies (roofs, awnings, domes, pediments, belfries, cabins, canopies, decks,
 *   overhanging wooden facades) detach as REAL dynamic Rapier3D rigid bodies in `remnantMeshes`!
 * - Load-bearing masonry/wood wall bays & CHB/bleacher bays shatter into a coherent 3x4 fracture
 *   grid of Rapier chunks with impact-centered velocity gradation + a physical Rapier jagged stump!
 */
function fractureTownPart(obj, part, opts = {}) {
  if (!obj || !part || part._fracturedVisual) return;
  part._fracturedVisual = true;

  if (part.fixedBodyId != null) {
    physics.removeFixedBody(part.fixedBodyId);
    part.fixedBodyId = null;
  }

  const orig = new THREE.Vector3(part.x, part.y, part.z);
  const impactPoint = opts.impactPoint ? opts.impactPoint.clone() : null;
  const dir = opts.impactDir ? opts.impactDir.clone().normalize() : new THREE.Vector3(0, 0.5, 0);
  const reason = opts.reason || obj.collapseReason || 'breach';
  const scaleFx = MOBILE_FX_SCALE;
  const isCharred = (obj.charAmount ?? 0) > 0.45;
  const baseCol = isCharred ? 0x26211e : (part.colorHex ?? obj.debrisColor ?? 0x94a3b8);

  physics.wakeBodiesAbove(part.y - part.h * 0.5 - 0.4, part.x, part.z, Math.max(4.5, Math.max(part.w, part.d) * 1.4));

  if (part.detachAsDynamic) {
    const ext = filipinoTown.detachPartVisuals(obj.id, part.partKey);
    if (ext && ext.group) {
      let initVel;
      if (reason === 'tornado') {
        initVel = new THREE.Vector3(
          dir.x * 5.2 + (Math.random() - 0.5) * 2.2,
          Math.max(3.4, dir.y * 5.5 + 2.4),
          dir.z * 5.2 + (Math.random() - 0.5) * 2.2
        );
      } else if (reason === 'blast' || reason === 'explosion' || reason === 'meteor') {
        const away = orig.clone().sub(impactPoint || new THREE.Vector3(obj.x, obj.minY, obj.z));
        if (away.lengthSq() < 0.04) away.set((Math.random() - 0.5), 1, (Math.random() - 0.5));
        away.normalize();
        const blastSpd = reason === 'meteor' ? 9.5 : 5.2;
        initVel = new THREE.Vector3(
          away.x * blastSpd + (Math.random() - 0.5) * 1.8,
          Math.max(2.2, away.y * blastSpd * 0.8 + 2.2),
          away.z * blastSpd + (Math.random() - 0.5) * 1.8
        );
      } else if (reason === 'flood') {
        initVel = new THREE.Vector3(dir.x * 4.2, 0.65, dir.z * 2.2 + (Math.random() - 0.5) * 1.2);
      } else {
        // Collapse / breach fall with natural outward tip
        const outX = (part.x - obj.x) * 0.45 + (Math.random() - 0.5) * 1.1;
        const outZ = (part.z - obj.z) * 0.45 + (Math.random() - 0.5) * 1.1;
        initVel = new THREE.Vector3(outX + dir.x * 1.4, part.isRoof ? 0.45 : -0.85, outZ + dir.z * 1.4);
      }

      const initSpin = new THREE.Vector3(
        (Math.random() - 0.5) * (reason === 'tornado' ? 5.5 : 2.8),
        (Math.random() - 0.5) * 2.2,
        (Math.random() - 0.5) * (reason === 'tornado' ? 5.5 : 2.8)
      );
      const secTag = {
        type: 'townSection',
        objId: obj.id,
        partKey: part.partKey,
        isRoof: part.isRoof,
        materialType: part.materialType,
        colorHex: baseCol,
        glassCount: part.isUpper ? Math.min(4, obj.glassCount ?? 0) : 0,
        fractured: false
      };
      const hx = Math.max(0.08, Math.min(4.2, ext.size.x * 0.46));
      const hy = Math.max(0.06, Math.min(2.6, ext.size.y * 0.46));
      const hz = Math.max(0.08, Math.min(4.2, ext.size.z * 0.46));
      const bodyId = physics.addDynamicBox({
        pos: ext.center,
        quat: ext.group.quaternion,
        halfExtents: { x: hx, y: hy, z: hz },
        vel: initVel,
        angVel: initSpin,
        density: part.density ?? 1.5,
        materialType: part.materialType ?? 'masonry',
        absorbency: part.absorbency ?? 0,
        tag: secTag
      });
      remnantMeshes.push({
        mesh: ext.group,
        bodyId,
        houseIndex: -1,
        floor: 0,
        halfH: hy,
        radius: Math.max(hx, hz) * 0.5,
        density: part.density ?? 1.5,
        materialType: part.materialType ?? 'masonry',
        tag: secTag,
        vel: initVel,
        spin: initSpin,
        settled: false,
        _wasInWater: false
      });
    }

    // Accompanying edge splinters / rubble & dust along the tear seam
    if (part.materialType === 'wood') {
      spawnTimberSplinters(orig, Math.max(2, Math.round(4 * scaleFx)), Math.min(2.0, part.w * 0.45), baseCol, dir, 1.05);
      audio.playWoodSnap();
    } else {
      spawnRubbleChunks(orig, baseCol, Math.max(2, Math.round(4 * scaleFx)), Math.min(2.0, part.w * 0.42), part.density ?? 1.85, part.materialType === 'metal' ? 'metal' : 'masonry');
      audio.playImpactCrunch();
    }
    spawnDustBurst(orig, 0, Math.max(3, Math.round(5 * scaleFx)), 1.0, 2.0);
    trimRemnantPool();
    return;
  }

  // Coherent 3x4 wall / masonry bay fracture grid (mirrors spawnBlockFracture on the 4 core houses!)
  filipinoTown.hidePartVisuals(obj.id, part.partKey);
  const isWood = part.materialType === 'wood';
  const isMetal = part.materialType === 'metal';
  const w = part.w;
  const h = part.h;
  const d = part.d;
  const isXAligned = w >= d;
  const span = isXAligned ? w : d;
  const thick = Math.max(0.2, isXAligned ? d : w);

  const cols = isMobileDevice ? 2 : 3;
  const rows = h > 1.8 ? (isMobileDevice ? 2 : 3) : 2;
  const matType = isWood ? 'wood' : (isMetal ? 'metal' : 'masonry');
  const chunkDens = isWood ? 0.62 : (isMetal ? 1.95 : 2.05);

  if (isWood) {
    spawnTimberSplinters(orig, Math.max(4, Math.round(8 * scaleFx)), Math.min(1.8, span * 0.45), baseCol, dir, 1.15);
  } else {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const u = ((c + 0.5) / cols - 0.5) + (Math.random() - 0.5) * 0.16;
        const v = ((r + 0.5) / rows - 0.5) + (Math.random() - 0.5) * 0.12;
        const rx = orig.x + (isXAligned ? u * span : (Math.random() - 0.5) * 0.12);
        const ry = orig.y + v * h * 0.85;
        const rz = orig.z + (isXAligned ? (Math.random() - 0.5) * 0.12 : u * span);
        const pos = new THREE.Vector3(rx, ry, rz);

        const distToImpact = impactPoint ? pos.distanceTo(impactPoint) : 1.5;
        const proximity = Math.max(0, 1.0 - distToImpact / 2.6);
        const sizeScale = (1.1 - proximity * 0.35) * (0.78 + Math.random() * 0.42);
        const sx = (isXAligned ? 1.15 : 0.72) * sizeScale;
        const sy = (0.9 + Math.random() * 0.45) * sizeScale;
        const sz = (isXAligned ? 0.72 : 1.15) * sizeScale;
        const scale = new THREE.Vector3(sx, sy, sz);

        _rubbleEuler.set(Math.random() * 3.14, Math.random() * 3.14, Math.random() * 3.14);
        const quat = new THREE.Quaternion().setFromEuler(_rubbleEuler);

        const blast = impactPoint
          ? pos.clone().sub(impactPoint).normalize().multiplyScalar(1.8 + proximity * 3.6 + Math.random() * 1.4)
          : new THREE.Vector3((Math.random() - 0.5) * 2.4, 0.5 + Math.random() * 1.1, (Math.random() - 0.5) * 2.4);
        blast.addScaledVector(dir, 1.3 + proximity * 2.2);

        const spin = new THREE.Vector3(
          (Math.random() - 0.5) * (6 + proximity * 6),
          (Math.random() - 0.5) * (6 + proximity * 6),
          (Math.random() - 0.5) * (6 + proximity * 6)
        );
        const bodyId = physics.addDynamicBox({
          pos,
          quat,
          halfExtents: { x: 0.14 * sx, y: 0.12 * sy, z: 0.14 * sz },
          vel: blast,
          angVel: spin,
          density: chunkDens,
          materialType: matType
        });
        const palette = [baseCol, 0x94a3b8, 0x78716c, 0xb8bec8];
        pushRubbleChunk({
          pos,
          quat,
          scale,
          colorHex: palette[(r * cols + c) % palette.length],
          halfH: 0.12 * sy,
          radius: 0.15 * Math.max(sx, sz),
          vel: blast,
          spin,
          bodyId,
          density: chunkDens,
          materialType: matType
        });
      }
    }
  }

  // Spawn a REAL physical Rapier jagged masonry/wood base stump remnant (just like core house wall stumps!)
  if (reason !== 'meteor' && span >= 0.45) {
    const stumpGroup = new THREE.Group();
    const maxStumpH = 0.28 + Math.random() * 0.2;
    const stumpMat = new THREE.MeshStandardMaterial({ color: baseCol, roughness: 0.94 });
    const innerMat = new THREE.MeshStandardMaterial({ color: isCharred ? 0x1c1917 : 0x6b7280, roughness: 0.96 });
    const teeth = span > 2.2 ? 3 : 2;
    for (let t = 0; t < teeth; t++) {
      const segLen = (span / teeth) * (0.9 + Math.random() * 0.1);
      const segH = maxStumpH * (0.48 + Math.random() * 0.58);
      const offset = ((t + 0.5) / teeth - 0.5) * span;
      const tooth = new THREE.Mesh(
        new THREE.BoxGeometry(isXAligned ? segLen : thick, segH, isXAligned ? thick : segLen),
        t === 1 ? innerMat : stumpMat
      );
      tooth.position.set(isXAligned ? offset : 0, segH * 0.5 - maxStumpH * 0.5, isXAligned ? 0 : offset);
      tooth.rotation.z = isXAligned ? (Math.random() - 0.5) * 0.12 : 0;
      tooth.rotation.x = isXAligned ? 0 : (Math.random() - 0.5) * 0.12;
      tooth.castShadow = true;
      tooth.receiveShadow = true;
      tooth.userData.noRaycast = true;
      stumpGroup.add(tooth);
    }
    stumpGroup.position.set(part.x, -0.18 + maxStumpH * 0.5 + 0.02, part.z);
    stumpGroup.userData.noRaycast = true;
    scene.add(stumpGroup);
    const stumpBodyId = physics.addDynamicBox({
      pos: stumpGroup.position,
      quat: stumpGroup.quaternion,
      halfExtents: { x: Math.max(0.08, w * 0.46), y: maxStumpH * 0.45, z: Math.max(0.08, d * 0.46) },
      density: isWood ? 0.65 : 2.15,
      materialType: matType
    });
    remnantMeshes.push({
      mesh: stumpGroup,
      bodyId: stumpBodyId,
      houseIndex: -1,
      floor: 0,
      isStump: true,
      halfH: maxStumpH * 0.5,
      density: isWood ? 0.65 : 2.15,
      materialType: matType,
      vel: new THREE.Vector3(),
      spin: new THREE.Vector3(),
      settled: stumpBodyId == null,
      _wasInWater: false
    });
  }

  spawnDustBurst(impactPoint ?? orig, 0, Math.max(3, Math.round(6 * scaleFx)), 0.95, 1.85);
  if (isWood) audio.playWoodSnap();
  else if (isMetal) audio.playDebrisImpact(0.85, 'metal');
  else audio.playImpactCrunch();
  trimRemnantPool();
}

/**
 * Detaches a slender/overhead toppling structure (coconut palm, utility pole, basketball hoop,
 * overhead welcome arch beam) as a live dynamic Rapier3D rigid body that topples and crashes!
 */
function spawnTownToppleBody(obj, opts = {}) {
  const ext = filipinoTown.detachToppleVisuals(obj.id);
  if (!ext || !ext.group) return false;
  const dir = opts.impactDir ? opts.impactDir.clone().normalize() : new THREE.Vector3((Math.random() - 0.5), 0.15, (Math.random() - 0.5)).normalize();
  const reason = opts.reason || obj.collapseReason || 'breach';

  let initVel;
  let initSpin;
  if (obj.kind === 'welcome_arch') {
    initVel = new THREE.Vector3(dir.x * 1.4, -0.6, dir.z * 1.4);
    initSpin = new THREE.Vector3((Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 1.8);
  } else if (reason === 'tornado') {
    initVel = new THREE.Vector3(dir.x * 6.0, Math.max(3.5, dir.y * 5.0 + 2.5), dir.z * 6.0);
    initSpin = new THREE.Vector3((Math.random() - 0.5) * 6.0, (Math.random() - 0.5) * 4.0, (Math.random() - 0.5) * 6.0);
  } else {
    // Topple away from impact with natural pivot torque!
    const pushSpd = reason === 'meteor' ? 8.0 : (reason === 'blast' || reason === 'explosion' ? 4.2 : 1.9);
    initVel = new THREE.Vector3(dir.x * pushSpd, 0.55 + Math.random() * 0.45, dir.z * pushSpd);
    initSpin = new THREE.Vector3(dir.z * 2.6, (Math.random() - 0.5) * 0.7, -dir.x * 2.6);
  }

  const hx = Math.max(0.14, Math.min(2.6, ext.size.x * 0.42));
  const hy = Math.max(0.18, Math.min(3.4, ext.size.y * 0.46));
  const hz = Math.max(0.14, Math.min(4.6, ext.size.z * 0.42));
  const secTag = {
    type: 'townSection',
    objId: obj.id,
    kind: obj.kind,
    materialType: obj.materialType,
    colorHex: obj.debrisColor ?? 0x94a3b8,
    glassCount: obj.glassCount ?? 0,
    electrical: Boolean(obj.electrical),
    fractured: false
  };
  const bodyId = physics.addDynamicBox({
    pos: ext.center,
    quat: ext.group.quaternion,
    halfExtents: { x: hx, y: hy, z: hz },
    vel: initVel,
    angVel: initSpin,
    density: obj.density ?? 1.4,
    materialType: obj.materialType ?? 'masonry',
    absorbency: obj.absorbency ?? 0,
    tag: secTag
  });
  remnantMeshes.push({
    mesh: ext.group,
    bodyId,
    houseIndex: -1,
    floor: 0,
    halfH: hy,
    radius: Math.max(hx, hz) * 0.5,
    density: obj.density ?? 1.4,
    materialType: obj.materialType ?? 'masonry',
    tag: secTag,
    vel: initVel,
    spin: initSpin,
    settled: false,
    _wasInWater: false
  });
  trimRemnantPool();
  return true;
}

/**
 * Blows apart a destroyed Jeepney or Tricycle into live tumbling Rapier3D wreckage assemblies
 * (chassis, roof canopy, hood/bike, wheels) instead of vanishing into a static box!
 */
function spawnTownVehicleWreckage(obj, origin) {
  const pieces = filipinoTown.detachVehicleWreckage(obj.id);
  for (let i = 0; i < pieces.length; i++) {
    const pc = pieces[i];
    const away = pc.center.clone().sub(origin);
    if (away.lengthSq() < 0.02) away.set((Math.random() - 0.5), 0.6, (Math.random() - 0.5));
    away.normalize();
    const isRoof = pc.key === 'roof';
    const spd = isRoof ? 5.8 + Math.random() * 2.5 : 3.4 + Math.random() * 2.4;
    const initVel = new THREE.Vector3(
      away.x * spd + (Math.random() - 0.5) * 2.2,
      (isRoof ? 4.8 : 2.6) + Math.random() * 2.2,
      away.z * spd + (Math.random() - 0.5) * 2.2
    );
    const initSpin = new THREE.Vector3(
      (Math.random() - 0.5) * 7.5,
      (Math.random() - 0.5) * 5.0,
      (Math.random() - 0.5) * 7.5
    );
    const hx = Math.max(0.1, pc.size.x * 0.45);
    const hy = Math.max(0.08, pc.size.y * 0.45);
    const hz = Math.max(0.1, pc.size.z * 0.45);
    const secTag = {
      type: 'townSection',
      objId: obj.id,
      kind: obj.kind,
      materialType: 'metal',
      colorHex: 0x262626,
      fractured: true // already blown apart
    };
    const bodyId = physics.addDynamicBox({
      pos: pc.center,
      quat: pc.group.quaternion,
      halfExtents: { x: hx, y: hy, z: hz },
      vel: initVel,
      angVel: initSpin,
      density: isRoof ? 1.15 : 1.75,
      materialType: 'metal',
      tag: secTag
    });
    remnantMeshes.push({
      mesh: pc.group,
      bodyId,
      houseIndex: -1,
      floor: 0,
      halfH: hy,
      radius: Math.max(hx, hz) * 0.5,
      density: isRoof ? 1.15 : 1.75,
      materialType: 'metal',
      tag: secTag,
      vel: initVel,
      spin: initSpin,
      settled: false,
      _wasInWater: false
    });
  }
  trimRemnantPool();
}

function handleTownDamageResult(res, opts = {}) {
  if (!res || !res.hit || !res.obj) return res;
  const obj = res.obj;
  const center = new THREE.Vector3(obj.x, Math.max(0.2, obj.y), obj.z);
  const pt = opts.impactPoint ? opts.impactPoint.clone() : center;
  const dir = opts.impactDir
    ? opts.impactDir.clone().normalize()
    : center.clone().sub(pt).normalize();
  if (dir.lengthSq() < 0.01) dir.set(0, 1, 0);
  const scaleFx = MOBILE_FX_SCALE;
  const reason = opts.reason || res.reason || obj.collapseReason || 'breach';

  // 1. Release movable street objects into live dynamic Rapier3D physics on hit/blast/wind/flood/quake!
  if (res.shouldUproot && !res.destroyed && obj.physicsMode === 'dynamic_prop' && !obj.uprooted) {
    const mobility = Math.min(2.2, 1.25 / Math.pow(Math.max(0.35, obj.density ?? 1.0), 0.55));
    let initVel;
    if (reason === 'tornado' && res.wind) {
      initVel = new THREE.Vector3(res.wind.vx * 0.28, Math.max(1.6, res.wind.vy * 0.35), res.wind.vz * 0.28);
    } else if (reason === 'flood') {
      initVel = new THREE.Vector3(dir.x * 3.8 * mobility, 0.7 * mobility, dir.z * 2.0 * mobility);
    } else if (reason === 'blast' || reason === 'explosion' || reason === 'meteor') {
      const spd = (reason === 'meteor' ? 9.0 : 4.2) * mobility;
      initVel = new THREE.Vector3(dir.x * spd, Math.max(1.8, (dir.y + 0.55) * spd * 0.75), dir.z * spd);
    } else {
      const spd = 2.6 * mobility;
      initVel = new THREE.Vector3(dir.x * spd, 0.85 * mobility, dir.z * spd);
    }
    const initSpin = new THREE.Vector3(
      (Math.random() - 0.5) * 3.8 * mobility,
      (Math.random() - 0.5) * 2.4 * mobility,
      (Math.random() - 0.5) * 3.8 * mobility
    );
    releaseTownDynamicObject(obj, initVel, initSpin);
  } else if (!res.destroyed && obj.uprooted && obj.bodyId != null && reason !== 'fire' && reason !== 'tornado' && reason !== 'flood' && reason !== 'earthquake') {
    // Already-dynamic street prop gets a direct physical kick & tumbling torque on hit!
    const m = physics.getBodyMass(obj.bodyId);
    const kick = Math.min(18, Math.sqrt(Math.max(0.2, m)) * (reason === 'blast' || reason === 'explosion' ? 5.2 : 2.6));
    physics.applyBodyImpulse(
      obj.bodyId,
      { x: dir.x * kick, y: Math.max(0.35, dir.y + 0.35) * kick, z: dir.z * kick },
      { x: dir.z * kick * 0.32, y: (Math.random() - 0.5) * kick * 0.25, z: -dir.x * kick * 0.32 }
    );
  }

  // 2. Fracture any individual modular building/barrier parts that just broke!
  const detachedParts = res.detachedParts || [];
  let fracturedAnyPart = false;
  if (detachedParts.length > 0) {
    for (let i = 0; i < detachedParts.length; i++) {
      fractureTownPart(obj, detachedParts[i], { impactPoint: pt, impactDir: dir, reason });
      fracturedAnyPart = true;
    }
    if (res.roofDetached || res.upperDetached) {
      addCameraShake(0.22);
    }
    if (res.upperDetached && (obj.glassCount ?? 0) > 0) {
      const upperPt = new THREE.Vector3(obj.x, obj.minY + (obj.fullH ?? obj.h) * 0.65, obj.z);
      spawnGlassShards(upperPt, 0, dir, 1.1);
      audio.playGlassShatter();
    }
  }

  if (res.destroyed) {
    // Clean up main fixed/dynamic collider for non-modular objects (or any remaining part colliders)
    if (obj.fixedBodyId != null) {
      physics.removeFixedBody(obj.fixedBodyId);
      obj.fixedBodyId = null;
    }
    if (obj.bodyId != null) {
      physics.removeDynamicBody(obj.bodyId);
      obj.bodyId = null;
    }
    if (obj.parts && obj.parts.length > 0) {
      for (let i = 0; i < obj.parts.length; i++) {
        if (!obj.parts[i]._fracturedVisual) {
          fractureTownPart(obj, obj.parts[i], { impactPoint: pt, impactDir: dir, reason });
          fracturedAnyPart = true;
        }
      }
    }

    // Unblock outdoor shallow-water grid when a solid town building collapses so water flows through the ruins!
    if (obj.category === 'building' && obj.solid) {
      outdoorWater.setObstacleRect(obj.minX, obj.maxX, obj.minZ, obj.maxZ, false);
    }

    // Spawn real dynamic toppling bodies / vehicle wreckage assemblies!
    let spawnedSpecializedBody = false;
    if (obj.kind === 'jeepney' || obj.kind === 'tricycle') {
      spawnTownVehicleWreckage(obj, center);
      spawnedSpecializedBody = true;
    } else if (obj.physicsMode === 'topple_prop') {
      spawnedSpecializedBody = spawnTownToppleBody(obj, { impactDir: dir, reason });
    }

    const spread = Math.max(0.55, Math.min(2.6, Math.max(obj.w, obj.d) * 0.42));
    // Avoid doubling rubble if modular parts already spawned coherent fracture grids
    const rubScale = fracturedAnyPart ? 0.35 : (spawnedSpecializedBody ? 0.55 : 1.0);
    const rubCount = Math.max(0, Math.round((obj.rubbleCount ?? 6) * scaleFx * rubScale));
    const timCount = Math.max(0, Math.round((obj.timberCount ?? 0) * scaleFx * (fracturedAnyPart ? 0.45 : 1.0)));
    const isCharred = (obj.charAmount ?? 0) > 0.45;
    const debrisCol = isCharred ? 0x26211e : (obj.debrisColor ?? 0x94a3b8);

    if (rubCount > 0) {
      spawnRubbleChunks(
        center,
        debrisCol,
        Math.min(12, rubCount),
        spread,
        obj.materialType === 'plastic' ? 0.58 : (obj.materialType === 'metal' ? 2.1 : 1.9),
        obj.materialType === 'plastic' ? 'plastic' : (obj.materialType === 'metal' ? 'metal' : 'masonry')
      );
    }
    if (timCount > 0) {
      spawnTimberSplinters(
        center,
        Math.min(10, timCount),
        spread,
        isCharred ? 0x241f1c : (obj.kind === 'bahay_kubo' ? 0xb48a54 : 0x7c5332),
        dir,
        1.15
      );
    }
    if ((obj.glassCount ?? 0) > 0) {
      spawnGlassShards(center, 0, dir, 1.15);
      audio.playGlassShatter();
    }

    spawnDustBurst(center, 0, obj.category === 'building' ? Math.max(5, Math.round(10 * scaleFx)) : Math.max(3, Math.round(5 * scaleFx)), obj.category === 'building' ? 1.45 : 0.9, 2.4);
    physics.applyImpulseAtPoint(center, Math.max(2.6, spread * 2.0), obj.category === 'building' ? 2.6 : 1.8, 0.5);

    if (obj.materialType === 'wood') {
      audio.playWoodSnap();
    } else if (obj.materialType === 'metal') {
      audio.playDebrisImpact(0.95, 'metal');
    } else {
      audio.playImpactCrunch();
    }
    addCameraShake(obj.category === 'building' ? 0.42 : 0.24);

    // Special reaction 1: Jeepney / Tricycle fuel-tank explosion!
    if (res.explosiveTriggered) {
      triggerTownVehicleExplosion(obj, center, opts.chainDepth ?? 0);
    }

    // Special reaction 2: Blue 200L Water Drum ruptures and splashes real physical water onto the street!
    if (res.waterReleased) {
      const waterAmt = obj.waterAmount || 1.85;
      outdoorWater.addWaterAt(obj.x, obj.z, waterAmt, { impulse: 1.45, radius: 1.4 });
      audio.playSteamHiss();
      const dropCount = Math.max(6, Math.round(14 * scaleFx));
      for (let i = 0; i < dropCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.4 + Math.random() * 3.0;
        spawnParticle(
          i % 3 === 0 ? 'mist' : 'water',
          center.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.25, (Math.random() - 0.5) * 0.5)),
          new THREE.Vector3(Math.cos(ang) * spd, 1.6 + Math.random() * 2.4, Math.sin(ang) * spd),
          0,
          i % 3 === 0 ? 0.65 : 0.22,
          1.0,
          -1
        );
      }
      // Splashed water extinguishes nearby burning town objects
      for (let i = 0; i < filipinoTownState.objects.length; i++) {
        const other = filipinoTownState.objects[i];
        if (!other.destroyed && other.burning && Math.hypot(other.x - obj.x, other.z - obj.z) < 3.6) {
          extinguishTownObject(filipinoTownState, other, 0.75);
        }
      }
    }

    // Special reaction 3: Meralco Electric Utility Pole arc sparks!
    if (res.electricalArc) {
      filipinoTown.snapUtilityWiresForPole(obj.poleIndex);
      const topPt = new THREE.Vector3(obj.x, obj.minY + 5.6, obj.z);
      const arcCount = Math.max(8, Math.round(18 * scaleFx));
      for (let i = 0; i < arcCount; i++) {
        spawnParticle(
          'spark',
          topPt.clone(),
          new THREE.Vector3((Math.random() - 0.5) * 6.0, 0.8 + Math.random() * 3.5, (Math.random() - 0.5) * 6.0),
          0,
          0.16,
          1.25,
          -1
        );
      }
      audio.playDebrisImpact(0.95, 'metal');
    }

    // Cascade any dependent structures (e.g. Welcome Arch collapsing when a supporting pillar breaks!)
    if (res.cascaded && res.cascaded.length > 0) {
      for (let i = 0; i < res.cascaded.length; i++) {
        handleTownDamageResult(res.cascaded[i], { reason: 'collapse', chainDepth: (opts.chainDepth ?? 0) + 1 });
      }
    }
  } else if (!opts.quiet && !fracturedAnyPart) {
    // Non-lethal hit chips & feedback
    if (reason === 'tornado') {
      filipinoTown.applyWindShudder(obj.id, Math.min(0.1, (1 - obj.integrity) * 0.06 + 0.03));
      if (Math.random() < 0.14 * scaleFx) {
        spawnDustBurst(pt, 0, 2, 0.55, 1.8);
      }
    } else if (reason === 'earthquake' || reason === 'flood') {
      if (Math.random() < 0.12 * scaleFx) {
        spawnDustBurst(pt, 0, 2, 0.5, 1.4);
      }
    } else if (!opts.subtle && Math.random() < 0.78) {
      if (obj.materialType === 'wood') {
        spawnTimberSplinters(pt, 2, 0.35, obj.debrisColor ?? 0x7c5332, dir, 0.9);
        audio.playWoodSnap();
      } else {
        spawnRubbleChunks(pt, obj.debrisColor ?? 0x94a3b8, 2, 0.38, obj.materialType === 'plastic' ? 0.65 : 1.8, obj.materialType === 'plastic' ? 'plastic' : (obj.materialType === 'metal' ? 'metal' : 'masonry'));
        audio.playImpactCrunch();
      }
      spawnDustBurst(pt, 0, 3, 0.55, 1.2);
      addCameraShake(0.08);
    } else if (opts.subtle && Math.random() < 0.5) {
      spawnDustBurst(pt, 0, 2, 0.4, 1.2);
    }
  }

  filipinoTown.syncObject(obj);
  return res;
}

function applyTownObjectDamage(idOrObj, amount, opts = {}) {
  const res = damageTownObject(filipinoTownState, idOrObj, amount, opts);
  return handleTownDamageResult(res, opts);
}

function applyTownPartDamage(idOrObj, partKeyOrId, amount, opts = {}) {
  const res = damageTownPart(filipinoTownState, idOrObj, partKeyOrId, amount, {
    stagedCollapse: true,
    ...opts
  });
  return handleTownDamageResult(res, opts);
}

function stepFilipinoTownSimulation(dt, elapsed) {
  const fireResults = stepTownObjects(filipinoTownState, dt);
  for (let i = 0; i < fireResults.length; i++) {
    handleTownDamageResult(fireResults[i], { reason: 'fire' });
  }

  // Step Red Faction staged structural collapse & load-redistribution sag across all modular town buildings!
  const collapseResults = stepTownStructuralIntegrity(filipinoTownState, dt, {
    stagedCollapse: true,
    onCollapseStart: () => {
      audio.playCollapseRumble();
      addCameraShake(0.46);
    }
  });
  for (let i = 0; i < collapseResults.length; i++) {
    handleTownDamageResult(collapseResults[i], { reason: 'collapse' });
  }

  const outdoorWaterActive = outdoorWater.grid.isActive();
  let maxTownSag = 0;

  // Sync dynamic Rapier town props, buoyant float release, burning flames, and modular part sag/tremor
  const objs = filipinoTownState.objects;
  for (let i = 0; i < objs.length; i++) {
    const obj = objs[i];
    if (obj.destroyed) continue;

    // 1. Outdoor water buoyancy float-release for intact light street props (monoblocks, crates, pushcarts)!
    if (!obj.uprooted && obj.physicsMode === 'dynamic_prop' && (obj.density ?? 1.5) < 0.98 && outdoorWaterActive) {
      const sample = outdoorWater.sampleSurfaceAt(obj.x, obj.z);
      if (sample && sample.depth > 0.04) {
        const surfaceY = outdoorWater.baseY + (sample.bedY ?? 0) + sample.depth;
        if (shouldFloatRelease({
          density: obj.density,
          wetness: obj.wetness,
          absorbency: obj.absorbency,
          bottomY: obj.minY,
          height: obj.h,
          surfaceY,
          waterDepth: sample.depth
        })) {
          releaseTownDynamicObject(
            obj,
            new THREE.Vector3((sample.vx ?? 0) * 0.45, 0.14, (sample.vz ?? 0) * 0.45),
            new THREE.Vector3((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.4)
          );
        }
      }
    }

    // 2. Sync live Rapier3D dynamic rigid body transform -> Three.js group & live AABB bounds!
    if (obj.uprooted && obj.bodyId != null && physics.ready) {
      physics.setBodyWetness(obj.bodyId, obj.wetness);
      const st = physics.getBodyState(obj.bodyId);
      if (st) {
        const vis = filipinoTown.visualsById.get(obj.id);
        if (vis && vis.rootGroup) {
          _townScratchQuat.set(st.rotation.x, st.rotation.y, st.rotation.z, st.rotation.w);
          if (obj.bodyOffset) {
            _townScratchVec.copy(obj.bodyOffset).applyQuaternion(_townScratchQuat);
            vis.rootGroup.position.set(
              st.translation.x + _townScratchVec.x,
              st.translation.y + _townScratchVec.y,
              st.translation.z + _townScratchVec.z
            );
          } else {
            vis.rootGroup.position.set(st.translation.x, st.translation.y, st.translation.z);
          }
          vis.rootGroup.quaternion.copy(_townScratchQuat);
        }
        syncDynamicTownObjectTransform(obj, st.translation, obj._halfExtents);
        obj.floating = st.floating;
        if (!obj._wasInWater && st.inWater && st.linvel.y < -0.65) {
          emitWaterEntrySplash(st.translation, -1, st.linvel.y, -1);
        }
        obj._wasInWater = st.inWater;
      }
    }

    // 3. Track modular part warning sag & pre-collapse dust shedding
    let hasPartMotion = false;
    if (obj.parts && obj.parts.length > 0) {
      for (let pi = 0; pi < obj.parts.length; pi++) {
        const p = obj.parts[pi];
        if (p.destroyed) continue;
        if (p.sagAmount > maxTownSag) maxTownSag = p.sagAmount;
        if (p.sagAmount > 0.01 || p.collapsing) {
          hasPartMotion = true;
          if ((p.collapsing && Math.random() < 0.22 * MOBILE_FX_SCALE) || (p.stress > 0.55 && Math.random() < 0.03 * MOBILE_FX_SCALE)) {
            spawnDustBurst(new THREE.Vector3(p.x, p.y, p.z), 0, 1, 0.42, 0.85);
          }
        }
      }
    }

    // 4. Emit live flames, sparks & smoke on burning town buildings/vehicles/palms & sync visuals
    if (obj.burning) {
      if (Math.random() < Math.min(0.75, dt * 18) * MOBILE_FX_SCALE) {
        const sx = (Math.random() - 0.5) * Math.min(obj.w * 0.75, 3.6);
        const sz = (Math.random() - 0.5) * Math.min(obj.d * 0.75, 3.2);
        const sy = obj.minY + 0.35 + Math.random() * Math.min(obj.h * 0.72, 2.8);
        const kind = Math.random() < 0.65 ? 'fire' : (Math.random() < 0.7 ? 'smoke' : 'spark');
        spawnParticle(
          kind,
          new THREE.Vector3(obj.x + sx, sy, obj.z + sz),
          new THREE.Vector3((Math.random() - 0.5) * 1.1, 1.6 + Math.random() * 2.2, (Math.random() - 0.5) * 1.1),
          0,
          kind === 'spark' ? 0.12 : (obj.category === 'building' ? 0.92 : 0.68),
          1.2,
          -1
        );
      }
      filipinoTown.syncObject(obj, elapsed);
    } else if (obj.hitFlash > 0 || hasPartMotion) {
      filipinoTown.syncObject(obj, elapsed);
    }
  }

  if (maxTownSag > 0.45) {
    audio.playStructuralCreak();
  }

  filipinoTown.update(elapsed);
}

const MAX_ACTIVE_PARTICLES = isMobileDevice ? 650 : 1100;
const particleFreeList = [];
function spawnParticle(type, pos, vel, floor, scale = 0.55, intensity = 1.0, houseIndex = null) {
  if (particles.length >= MAX_ACTIVE_PARTICLES) return;
  const poolKey = type === 'mist' ? 'steam' : type;
  const pool = particlePools[poolKey];
  if (!pool || particleTypeCounts[poolKey] >= pool.maxCount) return;

  const resolvedHouseIdx = houseIndex != null ? houseIndex : (getHouseAt(pos.x, pos.z)?.index ?? 0);
  const seed = Math.random() * 6.283;
  const sx = type === 'fire' ? scale * 0.82 : (type === 'water' ? scale * 0.48 : (type === 'ripple' ? scale * 0.45 : scale));
  const sy = type === 'fire' ? scale * 1.65 : (type === 'water' ? scale * 0.72 : (type === 'ripple' ? scale * 0.45 : scale));

  const opacity = type === 'mist'
    ? 0.28 * intensity
    : (type === 'dust'
      ? 0.58 * Math.min(1.2, intensity)
      : (type === 'steam' ? 0.55 : 0.65));

  particleTypeCounts[poolKey]++;
  let pt = particleFreeList.pop();
  if (pt) {
    pt.type = type;
    pt.poolKey = poolKey;
    pt.houseIndex = resolvedHouseIdx;
    pt.pos.copy(pos);
    if (type === 'ripple') pt.vel.set(0, 0, 0);
    else pt.vel.copy(vel);
    pt.quat.copy(type === 'ripple' ? _rippleFlatQuat : camera.quaternion);
    pt.scaleVec.set(sx, sy, 1);
    pt.floor = floor;
    pt.life = 1.0;
    pt.baseScale = scale;
    pt.seed = seed;
    pt.intensity = intensity;
    pt.opacity = opacity;
  } else {
    pt = {
      type,
      poolKey,
      houseIndex: resolvedHouseIdx,
      pos: pos.clone(),
      vel: type === 'ripple' ? new THREE.Vector3() : vel.clone(),
      quat: (type === 'ripple' ? _rippleFlatQuat : camera.quaternion).clone(),
      scaleVec: new THREE.Vector3(sx, sy, 1),
      floor,
      life: 1.0,
      baseScale: scale,
      seed,
      intensity,
      opacity
    };
  }
  particles.push(pt);
}

// Tool State & Multi-Touch Input
let tool = 'ignite';
let cutawayEnabled = false;
let isPointerDown = false;
let hoseHoldTime = 0;
let lastPointerClientX = 0;
let lastPointerClientY = 0;
const activePointers = new Set();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.18);
const _groundHit = new THREE.Vector3();

// Tornado Disaster System (Multi-Layer Volumetric Funnel + Storm Atmosphere)
const MAX_TORNADOES = 3;
const activeTornadoes = [];
let draggedTornado = null;
let stormAtmosphere = 0;
let lightningFlash = 0;
let nextLightningTimer = 2.8;
const _calmBgColor = new THREE.Color(0x62d4ff);
const _stormBgColor = new THREE.Color(0x282154);
const _lightningBgColor = new THREE.Color(0x6ef3ff);
const _scratchBgColor = new THREE.Color();
const _calmRimColor = new THREE.Color(0x38e8ff);
const _lightningRimColor = new THREE.Color(0xa5f3fc);
const _baseRimIntensity = 0.68;
const _baseKeyIntensity = 1.55;

const TORNADO_RADIAL_SEGS = 28;
const TORNADO_HEIGHT_SEGS = 22;

function createFunnelGeometry() {
  const vertCount = (TORNADO_HEIGHT_SEGS + 1) * (TORNADO_RADIAL_SEGS + 1);
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  for (let iy = 0; iy <= TORNADO_HEIGHT_SEGS; iy++) {
    const v = iy / TORNADO_HEIGHT_SEGS;
    for (let ix = 0; ix <= TORNADO_RADIAL_SEGS; ix++) {
      const u = ix / TORNADO_RADIAL_SEGS;
      const idx = iy * (TORNADO_RADIAL_SEGS + 1) + ix;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }
  for (let iy = 0; iy < TORNADO_HEIGHT_SEGS; iy++) {
    for (let ix = 0; ix < TORNADO_RADIAL_SEGS; ix++) {
      const a = iy * (TORNADO_RADIAL_SEGS + 1) + ix;
      const b = a + 1;
      const c = a + (TORNADO_RADIAL_SEGS + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  return geom;
}

function updateFunnelGeometry(geom, tornado, radiusScale = 1.0, phaseOffset = 0.0) {
  const posAttr = geom.attributes.position;
  const normAttr = geom.attributes.normal;
  const posArr = posAttr.array;
  const normArr = normAttr.array;
  const H = tornado.funnelHeight;
  const intensity = tornado.intensity;
  const visibleHeight = H * (0.35 + 0.65 * Math.min(1.0, tornado.age / 0.65));

  for (let iy = 0; iy <= TORNADO_HEIGHT_SEGS; iy++) {
    const v = iy / TORNADO_HEIGHT_SEGS;
    const y = v * visibleHeight - 0.15;
    const center = getFunnelCenterAtHeight(tornado, Math.max(0, y));
    // Relative offset from tornado base (group sits at tornado.x, 0, tornado.z)
    const relCx = center.x - tornado.x;
    const relCz = center.z - tornado.z;

    // Realistic hourglass/flared supercell funnel profile: tight touchdown, dramatic upper wall-cloud flare
    const baseTouch = 0.48 + 0.34 * intensity;
    const midFlare = Math.pow(v, 1.38) * 3.15;
    const topCloudFlare = Math.pow(Math.max(0, v - 0.68) / 0.32, 2.1) * 3.8;
    const breathe = 1.0 + Math.sin(v * 9.0 - tornado.swayPhase * 1.4 + phaseOffset) * 0.075;
    const radius = (baseTouch + midFlare + topCloudFlare) * radiusScale * breathe * (0.45 + 0.55 * intensity);

    for (let ix = 0; ix <= TORNADO_RADIAL_SEGS; ix++) {
      const u = ix / TORNADO_RADIAL_SEGS;
      const ang = u * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const idx = (iy * (TORNADO_RADIAL_SEGS + 1) + ix) * 3;
      posArr[idx] = relCx + ca * radius;
      posArr[idx + 1] = y;
      posArr[idx + 2] = relCz + sa * radius;
      normArr[idx] = ca;
      normArr[idx + 1] = -0.18;
      normArr[idx + 2] = sa;
    }
  }
  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
}

function createTornadoVisual(tornado) {
  const group = new THREE.Group();
  group.position.set(tornado.x, 0, tornado.z);
  group.userData.noRaycast = true;

  const innerGeom = createFunnelGeometry();
  const innerMat = createTornadoFunnelMaterial({ isOuter: false, seed: tornado.seed });
  const innerMesh = new THREE.Mesh(innerGeom, innerMat);
  innerMesh.frustumCulled = false;
  innerMesh.renderOrder = 4;
  innerMesh.userData.noRaycast = true;
  group.add(innerMesh);

  const outerGeom = createFunnelGeometry();
  const outerMat = createTornadoFunnelMaterial({ isOuter: true, seed: tornado.seed + 3.17 });
  const outerMesh = new THREE.Mesh(outerGeom, outerMat);
  outerMesh.frustumCulled = false;
  outerMesh.renderOrder = 4;
  outerMesh.userData.noRaycast = true;
  group.add(outerMesh);

  // Swirling overhead supercell wall-cloud cap
  const cloudGeom = new THREE.PlaneGeometry(24, 24);
  const cloudMat = createTornadoCloudCapMaterial(tornado.seed);
  const cloudMesh = new THREE.Mesh(cloudGeom, cloudMat);
  cloudMesh.rotation.x = Math.PI / 2;
  cloudMesh.position.y = tornado.funnelHeight - 0.35;
  cloudMesh.frustumCulled = false;
  cloudMesh.renderOrder = 3;
  cloudMesh.userData.noRaycast = true;
  group.add(cloudMesh);

  // Churning ground-level debris skirt collar
  const collarGeom = new THREE.CylinderGeometry(2.6, 1.5, 2.3, 24, 4, true);
  const collarMat = createTornadoDebrisCollarMaterial(tornado.seed);
  const collarMesh = new THREE.Mesh(collarGeom, collarMat);
  collarMesh.position.y = 0.95;
  collarMesh.frustumCulled = false;
  collarMesh.renderOrder = 4;
  collarMesh.userData.noRaycast = true;
  group.add(collarMesh);

  scene.add(group);
  const visual = {
    group,
    innerGeom,
    innerMat,
    outerGeom,
    outerMat,
    cloudGeom,
    cloudMat,
    cloudMesh,
    collarGeom,
    collarMat,
    collarMesh
  };
  updateFunnelGeometry(innerGeom, tornado, 1.0, 0.0);
  updateFunnelGeometry(outerGeom, tornado, 1.42, 1.6);
  return visual;
}

function updateTornadoVisual(tornado, elapsed, flashAmt) {
  const vis = tornado._visual;
  if (!vis) return;
  vis.group.position.set(tornado.x, 0, tornado.z);
  updateFunnelGeometry(vis.innerGeom, tornado, 1.0, 0.0);
  updateFunnelGeometry(vis.outerGeom, tornado, 1.42, 1.6);

  const fireGlow = Math.min(1.0, tornado.fireIntensity ?? 0);
  const waterGlow = Math.min(1.0, tornado.waterIntensity ?? 0);

  vis.innerMat.uniforms.uTime.value = elapsed;
  vis.innerMat.uniforms.uIntensity.value = tornado.intensity;
  vis.innerMat.uniforms.uFireGlow.value = fireGlow;
  vis.innerMat.uniforms.uWaterGlow.value = waterGlow;
  vis.innerMat.uniforms.uLightning.value = flashAmt;

  vis.outerMat.uniforms.uTime.value = elapsed;
  vis.outerMat.uniforms.uIntensity.value = tornado.intensity;
  vis.outerMat.uniforms.uFireGlow.value = fireGlow;
  vis.outerMat.uniforms.uWaterGlow.value = waterGlow;
  vis.outerMat.uniforms.uLightning.value = flashAmt;

  const topCenter = getFunnelCenterAtHeight(tornado, tornado.funnelHeight);
  vis.cloudMesh.position.set(topCenter.x - tornado.x, tornado.funnelHeight - 0.35, topCenter.z - tornado.z);
  const cloudScale = 0.75 + 0.38 * tornado.intensity;
  vis.cloudMesh.scale.set(cloudScale, cloudScale, 1);
  vis.cloudMat.uniforms.uTime.value = elapsed;
  vis.cloudMat.uniforms.uIntensity.value = tornado.intensity;
  vis.cloudMat.uniforms.uFireGlow.value = fireGlow;
  vis.cloudMat.uniforms.uLightning.value = flashAmt;

  const collarScale = 0.72 + 0.45 * tornado.intensity;
  vis.collarMesh.scale.set(collarScale, 0.7 + 0.35 * tornado.intensity, collarScale);
  vis.collarMat.uniforms.uTime.value = elapsed;
  vis.collarMat.uniforms.uIntensity.value = tornado.intensity;
  vis.collarMat.uniforms.uFireGlow.value = fireGlow;
}

function disposeTornadoVisual(tornado) {
  const vis = tornado?._visual;
  if (!vis) return;
  scene.remove(vis.group);
  vis.innerGeom.dispose();
  vis.innerMat.dispose();
  vis.outerGeom.dispose();
  vis.outerMat.dispose();
  vis.cloudGeom.dispose();
  vis.cloudMat.dispose();
  vis.collarGeom.dispose();
  vis.collarMat.dispose();
  tornado._visual = null;
}

function spawnTornadoAt(x, z, options = {}) {
  // Clamp click target to reasonable stage footprint so tornadoes never spawn miles away at horizon
  const clampedX = Math.max(-28, Math.min(60, x));
  const clampedZ = Math.max(-24, Math.min(24, z));

  if (activeTornadoes.length >= MAX_TORNADOES) {
    const oldest = activeTornadoes.shift();
    if (draggedTornado === oldest) draggedTornado = null;
    disposeTornadoVisual(oldest);
  }

  const tornado = createTornado(clampedX, clampedZ, options);
  tornado._visual = createTornadoVisual(tornado);
  activeTornadoes.push(tornado);

  audio.playTornadoTouchdown();
  addCameraShake(0.32);

  // Initial touchdown dust vortex burst
  spawnDustBurst(new THREE.Vector3(clampedX, 0.35, clampedZ), 0, 12, 1.35, 3.2);
  physics.wakeBodiesAbove(-Infinity);
  return tornado;
}

function clearAllTornadoes() {
  while (activeTornadoes.length > 0) {
    const t = activeTornadoes.pop();
    disposeTornadoVisual(t);
  }
  draggedTornado = null;
}

// ============================================================================
// FLASH FLOOD, EARTHQUAKE & METEOR STRIKE VISUALS & CONTROLLERS
// ============================================================================

let hintHideTimer = null;
function showDisasterHint(message, durationMs = 2400) {
  const el = document.getElementById('disaster-hint');
  if (!el) return;
  el.textContent = message;
  el.classList.add('visible');
  if (hintHideTimer) clearTimeout(hintHideTimer);
  hintHideTimer = setTimeout(() => {
    el.classList.remove('visible');
  }, durationMs);
}

// 1. Flash Flood outdoor surging bore-wave mesh (pre-allocated for zero-stall mobile GPU perf)
let activeFlashFlood = null;
const floodWaveSegX = isMobileDevice ? 52 : 88;
const floodWaveSegZ = isMobileDevice ? 22 : 36;
const floodWaveGeom = new THREE.PlaneGeometry(88, 38, floodWaveSegX, floodWaveSegZ);
floodWaveGeom.rotateX(-Math.PI / 2);
const floodWaveMat = createFlashFloodWaveMaterial();
const floodWaveMesh = new THREE.Mesh(floodWaveGeom, floodWaveMat);
floodWaveMesh.position.set(NEIGHBORHOOD_CENTER_X, -0.175, NEIGHBORHOOD_CENTER_Z);
floodWaveMesh.visible = false;
floodWaveMesh.renderOrder = 3;
floodWaveMesh.userData.noRaycast = true;
scene.add(floodWaveMesh);

function triggerFlashFlood(options = {}) {
  audio.unlock();
  const wasActive = Boolean(activeFlashFlood && activeFlashFlood.active);
  if (wasActive) {
    boostFlashFlood(activeFlashFlood);
    showDisasterHint(`🌊 Surge Wave #${activeFlashFlood.surgeCount} crashing through!`, 2200);
  } else {
    activeFlashFlood = createFlashFlood(options);
    showDisasterHint('🌊 Flash Flood surging across the neighborhood!', 2400);
  }
  floodWaveMesh.visible = true;
  const btn = document.getElementById('btn-flood');
  if (btn) btn.classList.add('active');
  audio.playFloodSurge();
  addCameraShake(0.38);
  triggerHaptic([35, 25, 55]);
  physics.wakeBodiesAbove(-Infinity);
  for (const r of rubbleChunks) r.settled = false;
  for (const t of timberChunks) t.settled = false;
  for (const rem of remnantMeshes) rem.settled = false;
  return activeFlashFlood;
}

function clearFlashFlood() {
  activeFlashFlood = null;
  floodWaveMesh.visible = false;
  floodWaveMat.uniforms.uIntensity.value = 0;
  const btn = document.getElementById('btn-flood');
  if (btn) btn.classList.remove('active');
}

// 2. Earthquake seismic fissure & traveling Rayleigh wave ground overlay (pre-allocated)
let activeEarthquake = null;
const seismicFissureGeom = new THREE.PlaneGeometry(66, 22, 1, 1);
seismicFissureGeom.rotateX(-Math.PI / 2);
const seismicFissureMat = createSeismicFissureMaterial();
const seismicFissureMesh = new THREE.Mesh(seismicFissureGeom, seismicFissureMat);
seismicFissureMesh.position.set(NEIGHBORHOOD_CENTER_X, -0.145, NEIGHBORHOOD_CENTER_Z);
seismicFissureMesh.visible = false;
seismicFissureMesh.renderOrder = 1;
seismicFissureMesh.userData.noRaycast = true;
scene.add(seismicFissureMesh);

function restoreEarthquakeBlockOffsets() {
  for (const house of houses) {
    for (const b of house.structuralBlocks) {
      if (b.destroyed || !b.origPos) continue;
      if ((b.sagAmount ?? 0) <= 0.01) {
        b.mesh.position.copy(b.origPos);
        b.mesh.rotation.set(0, 0, 0);
      }
    }
    for (const item of house.flammables) {
      if (!item.fallen && !item.isHanging && !item.shattered && (item.thermalChar ?? 0) < 0.35) {
        item.group.rotation.x = 0;
        item.group.rotation.z = 0;
      }
    }
  }
}

function triggerEarthquake(options = {}) {
  audio.unlock();
  const wasActive = Boolean(activeEarthquake && activeEarthquake.active);
  if (wasActive) {
    triggerEarthquakeAftershock(activeEarthquake);
    showDisasterHint(`🫨 M${activeEarthquake.magnitude.toFixed(1)} Aftershock rocking foundations!`, 2200);
  } else {
    activeEarthquake = createEarthquake({
      epicenterX: focusedHouseIndex !== null ? getHouseByIndex(focusedHouseIndex).offsetX : NEIGHBORHOOD_CENTER_X,
      epicenterZ: NEIGHBORHOOD_CENTER_Z,
      ...options
    });
    showDisasterHint(`🫨 M${activeEarthquake.magnitude.toFixed(1)} Earthquake! Tap again for aftershock`, 2600);
  }
  seismicFissureMesh.visible = true;
  seismicFissureMat.uniforms.uEpicenter.value.set(activeEarthquake.epicenterX, activeEarthquake.epicenterZ);
  const btn = document.getElementById('btn-quake');
  if (btn) btn.classList.add('active');
  audio.playEarthquakeOnset();
  addCameraShake(0.58);
  triggerHaptic([55, 30, 85, 30, 65]);
  physics.wakeBodiesAbove(-Infinity);
  for (const r of rubbleChunks) r.settled = false;
  for (const t of timberChunks) t.settled = false;
  for (const rem of remnantMeshes) rem.settled = false;
  return activeEarthquake;
}

function clearEarthquake() {
  activeEarthquake = null;
  seismicFissureMesh.visible = false;
  seismicFissureMat.uniforms.uIntensity.value = 0;
  restoreEarthquakeBlockOffsets();
  filipinoTown.resetSeismicSway();
  const btn = document.getElementById('btn-quake');
  if (btn) btn.classList.remove('active');
}

// 3. Meteor Strike visuals, reusable lights (zero shader recompilation on mobile!) & crater pool
const MAX_METEORS = isMobileDevice ? 3 : 5;
const MAX_CRATERS = isMobileDevice ? 4 : 6;
const activeMeteors = [];
const impactCraters = [];
let meteorFlashAtmosphere = 0;

const meteorDescentLight = new THREE.PointLight(0xff7b24, 0, 42, 1.4);
meteorDescentLight.position.set(NEIGHBORHOOD_CENTER_X, 20, 0);
scene.add(meteorDescentLight);

const meteorImpactLight = new THREE.PointLight(0xffd29d, 0, 56, 1.2);
meteorImpactLight.position.set(NEIGHBORHOOD_CENTER_X, 4, 0);
scene.add(meteorImpactLight);

const sharedCraterGeom = new THREE.PlaneGeometry(1, 1);
sharedCraterGeom.rotateX(-Math.PI / 2);
const _meteorUpVec = new THREE.Vector3(0, 1, 0);
const _meteorTrailDir = new THREE.Vector3();

function createMeteorVisual(meteor) {
  const group = new THREE.Group();
  group.userData.noRaycast = true;

  // Faceted irregular glowing bolide core
  const coreGeom = new THREE.DodecahedronGeometry(meteor.coreRadius, 1);
  const posAttr = coreGeom.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    const rough = 0.84 + 0.3 * Math.abs(Math.sin(vx * 5.7 + vy * 3.1 + vz * 4.3));
    posAttr.setXYZ(i, vx * rough, vy * rough, vz * rough);
  }
  coreGeom.computeVertexNormals();
  const coreMat = createMeteorCoreMaterial();
  const coreMesh = new THREE.Mesh(coreGeom, coreMat);
  coreMesh.userData.noRaycast = true;
  group.add(coreMesh);

  // Superheated plasma bow-shock wake cone trailing behind the velocity vector
  const trailLen = 12.5;
  const trailGeom = new THREE.CylinderGeometry(meteor.coreRadius * 1.95, meteor.coreRadius * 0.25, trailLen, 12, 1, true);
  trailGeom.translate(0, trailLen * 0.45, 0);
  const trailMat = createMeteorTrailMaterial();
  const trailMesh = new THREE.Mesh(trailGeom, trailMat);
  trailMesh.userData.noRaycast = true;
  _meteorTrailDir.set(-meteor.dirX, -meteor.dirY, -meteor.dirZ).normalize();
  trailMesh.quaternion.setFromUnitVectors(_meteorUpVec, _meteorTrailDir);
  group.add(trailMesh);

  // Expanding shockwave blast ring (revealed on impact)
  const ringGeom = new THREE.PlaneGeometry(2, 2);
  ringGeom.rotateX(-Math.PI / 2);
  const ringMat = createShockwaveRingMaterial();
  const ringMesh = new THREE.Mesh(ringGeom, ringMat);
  ringMesh.visible = false;
  ringMesh.renderOrder = 6;
  ringMesh.userData.noRaycast = true;
  scene.add(ringMesh);

  group.position.set(meteor.x, meteor.y, meteor.z);
  scene.add(group);

  return { group, coreGeom, coreMat, coreMesh, trailGeom, trailMat, trailMesh, ringGeom, ringMat, ringMesh };
}

function disposeMeteorVisual(meteor) {
  const vis = meteor?._visual;
  if (!vis) return;
  scene.remove(vis.group);
  scene.remove(vis.ringMesh);
  vis.coreGeom.dispose();
  vis.coreMat.dispose();
  vis.trailGeom.dispose();
  vis.trailMat.dispose();
  vis.ringGeom.dispose();
  vis.ringMat.dispose();
  meteor._visual = null;
}

function spawnCraterDecal(x, y, z, radius) {
  if (impactCraters.length >= MAX_CRATERS) {
    const oldest = impactCraters.shift();
    scene.remove(oldest.mesh);
    oldest.mat.dispose();
  }
  const mat = createCraterDecalMaterial();
  const mesh = new THREE.Mesh(sharedCraterGeom, mat);
  mesh.position.set(x, Math.max(-0.145, y + 0.03), z);
  mesh.scale.set(radius * 2.1, 1, radius * 2.1);
  mesh.renderOrder = 2;
  mesh.userData.noRaycast = true;
  scene.add(mesh);
  impactCraters.push({ mesh, mat, heat: 1.0 });
}

function spawnMeteorAt(targetX, targetZ, targetY = null, options = {}) {
  audio.unlock();
  const clampedX = Math.max(-24, Math.min(56, targetX));
  const clampedZ = Math.max(-20, Math.min(20, targetZ));
  let resolvedY = targetY;
  if (resolvedY == null) {
    const h = getHouseAt(clampedX, clampedZ);
    resolvedY = h ? (h.structuralBlocks.some((b) => !b.destroyed && b.isRoof) ? 7.8 : 0.4) : -0.15;
  }
  const clampedY = Math.max(-0.16, Math.min(9.0, resolvedY));

  if (activeMeteors.length >= MAX_METEORS) {
    const oldest = activeMeteors.shift();
    disposeMeteorVisual(oldest);
  }

  const meteor = createMeteor(clampedX, clampedY, clampedZ, options);
  meteor._visual = createMeteorVisual(meteor);
  activeMeteors.push(meteor);

  audio.playMeteorWhistle();
  triggerHaptic(22);
  return meteor;
}

function launchQuickMeteor() {
  let targetHouse = focusedHouseIndex !== null ? getHouseByIndex(focusedHouseIndex) : null;
  if (!targetHouse) {
    const standing = houses.filter((h) => h.structuralBlocks.some((b) => !b.destroyed));
    const pool = standing.length > 0 ? standing : houses;
    targetHouse = pool[Math.floor(Math.random() * pool.length)];
  }
  const jitterX = (Math.random() - 0.5) * 4.2;
  const jitterZ = (Math.random() - 0.5) * 2.8;
  return spawnMeteorAt(targetHouse.offsetX + jitterX, targetHouse.offsetZ + jitterZ);
}

function clearAllMeteors() {
  while (activeMeteors.length > 0) {
    disposeMeteorVisual(activeMeteors.pop());
  }
  while (impactCraters.length > 0) {
    const c = impactCraters.pop();
    scene.remove(c.mesh);
    c.mat.dispose();
  }
  resetTerrainDeformation();
  meteorDescentLight.intensity = 0;
  meteorImpactLight.intensity = 0;
  meteorFlashAtmosphere = 0;
}

function raycastTornadoPoint(clientX, clientY) {
  const rect = cachedCanvasRect;
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  const hits = raycaster.intersectObjects(getRaycastTargets(), true)
    .filter((h) => isObjectVisible(h.object) && !h.object.userData.noRaycast);
  if (hits.length > 0) {
    return hits[0].point;
  }
  if (raycaster.ray.intersectPlane(_groundPlane, _groundHit)) {
    return _groundHit;
  }
  return null;
}

function setCutaway(enabled) {
  cutawayEnabled = Boolean(enabled);
  const btn = document.getElementById('btn-cutaway');
  if (btn) btn.classList.toggle('active', cutawayEnabled);

  for (const house of houses) {
    for (const b of house.structuralBlocks) {
      if (!b.isLoadBearing || (b.wallSide !== 'front' && b.wallSide !== 'left')) continue;
      if (b.destroyed) {
        b.mesh.visible = false;
        continue;
      }
      b.mesh.visible = !cutawayEnabled;
      b.mesh.userData.noRaycast = cutawayEnabled;
      b.mesh.traverse((child) => {
        if (child.userData.isTrim) {
          child.userData.noRaycast = true;
        } else {
          child.userData.noRaycast = cutawayEnabled;
        }
      });
    }
    for (const win of house.windows) {
      if (win.wallSide !== 'front' && win.wallSide !== 'left') continue;
      if (win.fallen || win.hingeTimer != null) continue;
      win.group.visible = !cutawayEnabled;
      win.group.traverse((child) => {
        child.userData.noRaycast = cutawayEnabled;
      });
    }
  }
}

function setTool(next) {
  tool = next;
  controls.enabled = tool === 'orbit';
  document.getElementById('btn-ignite').classList.toggle('active', tool === 'ignite');
  document.getElementById('btn-water').classList.toggle('active', tool === 'water');
  document.getElementById('btn-breach').classList.toggle('active', tool === 'breach');
  document.getElementById('btn-tornado').classList.toggle('active', tool === 'tornado');
  const meteorBtn = document.getElementById('btn-meteor');
  if (meteorBtn) meteorBtn.classList.toggle('active', tool === 'meteor');
  document.getElementById('btn-orbit').classList.toggle('active', tool === 'orbit');
}

document.getElementById('btn-ignite').onclick = () => setTool('ignite');
document.getElementById('btn-water').onclick = () => setTool('water');
document.getElementById('btn-breach').onclick = () => setTool('breach');
document.getElementById('btn-tornado').onclick = () => {
  setTool('tornado');
  showDisasterHint('🌪️ Tap & drag anywhere to steer the Tornado', 2400);
};
document.getElementById('btn-flood').onclick = () => triggerFlashFlood();
document.getElementById('btn-quake').onclick = () => triggerEarthquake();
document.getElementById('btn-meteor').onclick = () => {
  if (tool === 'meteor') {
    launchQuickMeteor();
    showDisasterHint('☄️ Incoming Meteor Strike!', 1800);
  } else {
    setTool('meteor');
    showDisasterHint('☄️ Tap any spot to strike — tap Meteor again for quick hit', 2600);
  }
};
document.getElementById('btn-orbit').onclick = () => setTool('orbit');
document.getElementById('btn-cutaway').onclick = () => setCutaway(!cutawayEnabled);
function focusHouse(indexOrNull = null) {
  focusedHouseIndex = indexOrNull == null ? null : Math.max(0, Math.min(houses.length - 1, Number(indexOrNull)));
  if (gameMode === GAME_MODES.DEATHMATCH) {
    setDeathmatchFollowCam(false);
  }
  document.querySelectorAll('.house-btn').forEach((btn) => {
    const val = btn.dataset.house;
    const isActive = (focusedHouseIndex === null && val === 'all') || (focusedHouseIndex !== null && Number(val) === focusedHouseIndex);
    btn.classList.toggle('active', isActive);
  });
  updateCameraFraming();
  controls.update();
}

document.querySelectorAll('.house-btn').forEach((btn) => {
  btn.onclick = () => {
    const val = btn.dataset.house;
    focusHouse(val === 'all' ? null : Number(val));
  };
});

function drainAllWater() {
  for (const house of houses) {
    house.waterFloors.forEach((w) => w.drain());
  }
  outdoorWater.drain();
  clearFlashFlood();
  physics.wakeBodiesAbove(-Infinity);
  for (const r of rubbleChunks) r.settled = false;
  for (const t of timberChunks) t.settled = false;
  for (const rem of remnantMeshes) rem.settled = false;
}

document.getElementById('btn-drain').onclick = () => drainAllWater();
document.getElementById('btn-reset').onclick = () => location.reload();
document.getElementById('btn-audio').onclick = () => {
  audio.unlock();
  const muted = audio.toggleMute();
  document.getElementById('btn-audio').textContent = muted ? '🔇' : '🔊';
};

// --- Game Modes (Sandbox vs Deathmatch) ---
let gameMode = GAME_MODES.SANDBOX;
let activeDeathmatch = null;
let dmFollowCam = true;
let dmLeaderboardHidden = false;
const dmVisuals = new DeathmatchVisualManager(scene);
const structuralBlockById = new Map(structuralBlocks.map((b) => [b.id, b]));

const _dmHudEl = document.getElementById('dm-hud');
const _dmObjectiveEl = document.getElementById('dm-objective');
const _dmTickerEl = document.getElementById('dm-ticker');
const _dmJoinBtn = document.getElementById('btn-dm-join');
const _dmFollowBtn = document.getElementById('btn-dm-follow');
const _dmToggleLeaderboardBtn = document.getElementById('btn-dm-toggle-leaderboard');
const _dmCards = [0, 1, 2, 3].map((idx) => ({
  card: document.getElementById(`dm-card-${idx}`),
  name: document.getElementById(`dm-f${idx}-name`),
  role: document.getElementById(`dm-f${idx}-role`),
  kills: document.getElementById(`dm-f${idx}-kills`),
  hpBar: document.getElementById(`dm-f${idx}-hp`),
  weapon: document.getElementById(`dm-f${idx}-weapon`),
  hpText: document.getElementById(`dm-f${idx}-hp-text`)
}));
const _dmPlayerHudEl = document.getElementById('dm-player-hud');
const _dmCrosshairEl = document.getElementById('dm-crosshair');
const _dmTargetLabelEl = document.getElementById('dm-target-label');
const _dmPlayerStatusEl = document.getElementById('dm-player-status');
const _dmInteractPromptEl = document.getElementById('dm-interact-prompt');
const _dmPbarIdEl = document.getElementById('dm-pbar-id');
const _dmPbarHpEl = document.getElementById('dm-pbar-hp');
const _dmPbarStamEl = document.getElementById('dm-pbar-stam');
const _dmPbarHpTextEl = document.getElementById('dm-pbar-hp-text');
const _dmPbarWeaponEl = document.getElementById('dm-pbar-weapon');
const _dmPbarKdEl = document.getElementById('dm-pbar-kd');
const _dmLockHintEl = document.getElementById('dm-lock-hint');
const _dmTouchStickEl = document.getElementById('dm-touch-stick');
const _dmTouchKnobEl = document.getElementById('dm-touch-knob');
let _lastDmHudSig = '';

// Player-controlled fighter camera & input state
const dmKeysDown = new Set();
let dmPlayerYaw = 0;
let dmPlayerPitch = -0.06;
let dmPlayerMouseFire = false;
let dmPlayerMouseGrapple = false;
let dmPlayerTouchFire = false;
let dmPlayerTouchMoveF = 0;
let dmPlayerTouchMoveR = 0;
let dmTouchStickPointerId = null;
let dmTouchLookPointerId = null;
let dmTouchLookLastX = 0;
let dmTouchLookLastY = 0;
let dmMouseDragLook = false;
let dmMouseDragLastX = 0;
let dmMouseDragLastY = 0;
let dmHitFlashTimer = 0;
let dmAimTargetFighter = null;
let dmProgrammaticInputOverride = false;
const _dmPlayerCamPos = new THREE.Vector3();
const _dmPlayerLookTarget = new THREE.Vector3();
const _dmPlayerAimPoint = new THREE.Vector3();
const _dmPlayerAimDir = new THREE.Vector3();

function isDeathmatchPlayerActive() {
  return Boolean(
    gameMode === GAME_MODES.DEATHMATCH &&
    activeDeathmatch &&
    activeDeathmatch.playerFighterId != null &&
    getPlayerFighter(activeDeathmatch)
  );
}

function resetDeathmatchPlayerInputDevices() {
  dmKeysDown.clear();
  dmPlayerMouseFire = false;
  dmPlayerMouseGrapple = false;
  dmPlayerTouchFire = false;
  dmPlayerTouchMoveF = 0;
  dmPlayerTouchMoveR = 0;
  dmTouchStickPointerId = null;
  dmTouchLookPointerId = null;
  dmMouseDragLook = false;
  if (_dmTouchKnobEl) _dmTouchKnobEl.style.transform = 'translate(-50%, -50%)';
}

function exitDeathmatchPointerLock() {
  try {
    if (document.pointerLockElement === renderer.domElement && document.exitPointerLock) {
      document.exitPointerLock();
    }
  } catch {}
}

function snapDeathmatchPlayerCamera(fighter) {
  if (!fighter) return;
  dmPlayerYaw = fighter.yaw || 0;
  dmPlayerPitch = -0.06;
  const fwdX = Math.sin(dmPlayerYaw);
  const fwdZ = Math.cos(dmPlayerYaw);
  const rightX = -Math.cos(dmPlayerYaw);
  const rightZ = Math.sin(dmPlayerYaw);
  const cosP = Math.cos(dmPlayerPitch);
  const sinP = Math.sin(dmPlayerPitch);
  const pivotX = fighter.x + rightX * 0.55;
  const pivotY = fighter.y + 1.62;
  const pivotZ = fighter.z + rightZ * 0.55;
  const dist = 5.4;
  camera.position.set(
    pivotX - fwdX * cosP * dist,
    Math.max(fighter.y + 0.75, pivotY - sinP * dist + 0.65),
    pivotZ - fwdZ * cosP * dist
  );
  _dmPlayerLookTarget.set(pivotX + fwdX * cosP * 24, pivotY + sinP * 24, pivotZ + fwdZ * cosP * 24);
  camera.lookAt(_dmPlayerLookTarget);
  controls.target.copy(_dmPlayerLookTarget);
}

function joinDeathmatchPlayer(fighterId = 0) {
  if (gameMode !== GAME_MODES.DEATHMATCH || !activeDeathmatch) {
    setGameMode(GAME_MODES.DEATHMATCH);
  }
  if (!activeDeathmatch) return null;
  const fighter = joinDeathmatchAsFighter(activeDeathmatch, fighterId);
  if (!fighter) return null;
  resetDeathmatchPlayerInputDevices();
  controls.enabled = false;
  isPointerDown = false;
  hoseStreamMesh.visible = false;
  snapDeathmatchPlayerCamera(fighter);
  syncDeathmatchHud(true);
  syncDeathmatchPlayerHud(null);
  showDisasterHint(`🎮 Joined as ${fighter.name.toUpperCase()}! WASD move · Mouse aim · LMB fire/punch · RMB grapple/ram`, 3400);
  return fighter;
}

function leaveDeathmatchPlayerMode() {
  if (!activeDeathmatch || activeDeathmatch.playerFighterId == null) return false;
  const ok = leaveDeathmatchPlayer(activeDeathmatch);
  resetDeathmatchPlayerInputDevices();
  exitDeathmatchPointerLock();
  controls.enabled = (tool === 'orbit');
  syncDeathmatchHud(true);
  syncDeathmatchPlayerHud(null);
  if (ok) {
    showDisasterHint('👁️ Returned to Spectate Mode — AI resumed control', 1800);
  }
  return ok;
}

function syncDeathmatchPlayerHud(env = null) {
  const active = isDeathmatchPlayerActive();
  document.body.classList.toggle('dm-playing', active);
  if (_dmPlayerHudEl) _dmPlayerHudEl.classList.toggle('visible', active);
  if (!active) {
    dmAimTargetFighter = null;
    return;
  }
  const f = getPlayerFighter(activeDeathmatch);
  if (!f) return;

  if (_dmPbarIdEl) _dmPbarIdEl.textContent = `🎮 YOU · ${f.name.toUpperCase()}`;
  if (_dmPbarHpEl) _dmPbarHpEl.style.width = `${Math.max(0, Math.min(100, (f.hp / f.maxHp) * 100))}%`;
  if (_dmPbarStamEl) _dmPbarStamEl.style.width = `${Math.max(0, Math.min(100, (f.stamina / f.maxStamina) * 100))}%`;
  if (_dmPbarHpTextEl) {
    const fx = f.burnTimer > 0 ? '🔥 ' : (f.wetTimer > 0 ? '💧 ' : '');
    _dmPbarHpTextEl.textContent = f.state === 'ko' ? 'DEAD' : `${fx}${Math.ceil(f.hp)} HP`;
  }
  if (_dmPbarWeaponEl) {
    _dmPbarWeaponEl.textContent = f.heldProp
      ? `🪨 ${f.heldProp.name}`
      : formatFighterWeaponBadge(f);
  }
  if (_dmPbarKdEl) _dmPbarKdEl.textContent = `${f.kills} K / ${f.deaths} D`;

  if (_dmPlayerStatusEl) {
    if (activeDeathmatch.matchOver) {
      _dmPlayerStatusEl.textContent = `🏆 ${activeDeathmatch.matchOver.winnerName.toUpperCase()} WINS! New match starting...`;
      _dmPlayerStatusEl.classList.add('visible');
    } else if (f.state === 'ko') {
      _dmPlayerStatusEl.textContent = `☠️ ELIMINATED · Respawning in ${Math.max(1, Math.ceil(f.respawnTimer))}s`;
      _dmPlayerStatusEl.classList.add('visible');
    } else if (f.state === 'grabbed') {
      _dmPlayerStatusEl.textContent = '🤼 GRABBED BY OPPONENT!';
      _dmPlayerStatusEl.classList.add('visible');
    } else {
      _dmPlayerStatusEl.classList.remove('visible');
    }
  }

  if (_dmCrosshairEl) {
    _dmCrosshairEl.style.display = f.state === 'ko' ? 'none' : '';
    _dmCrosshairEl.classList.toggle('locked-target', Boolean(dmAimTargetFighter));
    _dmCrosshairEl.classList.toggle('hit-flash', dmHitFlashTimer > 0);
  }
  if (_dmTargetLabelEl) {
    if (dmAimTargetFighter && f.state !== 'ko') {
      _dmTargetLabelEl.textContent = `${dmAimTargetFighter.name.toUpperCase()} · ${Math.ceil(dmAimTargetFighter.hp)} HP`;
      _dmTargetLabelEl.classList.add('visible');
    } else {
      _dmTargetLabelEl.classList.remove('visible');
    }
  }

  if (_dmInteractPromptEl) {
    if (f.state !== 'ko' && f.heldProp) {
      _dmInteractPromptEl.textContent = `[LMB / E] Hurl ${f.heldProp.name}`;
      _dmInteractPromptEl.classList.add('visible');
    } else if (f.state !== 'ko' && env) {
      const interactable = findNearbyPlayerInteractable(activeDeathmatch, f, env, 2.35);
      if (interactable) {
        _dmInteractPromptEl.textContent = interactable.label;
        _dmInteractPromptEl.classList.add('visible');
      } else {
        _dmInteractPromptEl.classList.remove('visible');
      }
    } else {
      _dmInteractPromptEl.classList.remove('visible');
    }
  }

  if (_dmLockHintEl) {
    const locked = document.pointerLockElement === renderer.domElement;
    _dmLockHintEl.textContent = locked
      ? 'Mouse locked · ESC to unlock'
      : 'Click arena to lock mouse · Arrow keys also turn';
  }
}

function updateDeathmatchPlayerCameraAndAim(dt, env) {
  const f = getPlayerFighter(activeDeathmatch);
  if (!f) return;

  // Allow keyboard ArrowLeft/ArrowRight smooth turning for trackpad/keyboard players
  const turnInput = (dmKeysDown.has('ArrowLeft') ? 1 : 0) - (dmKeysDown.has('ArrowRight') ? 1 : 0);
  if (turnInput !== 0) {
    dmPlayerYaw += turnInput * 2.55 * dt;
    while (dmPlayerYaw > Math.PI) dmPlayerYaw -= Math.PI * 2;
    while (dmPlayerYaw < -Math.PI) dmPlayerYaw += Math.PI * 2;
  }

  const fwdX = Math.sin(dmPlayerYaw);
  const fwdZ = Math.cos(dmPlayerYaw);
  const rightX = -Math.cos(dmPlayerYaw);
  const rightZ = Math.sin(dmPlayerYaw);
  const cosP = Math.cos(dmPlayerPitch);
  const sinP = Math.sin(dmPlayerPitch);
  const lookDirX = fwdX * cosP;
  const lookDirY = sinP;
  const lookDirZ = fwdZ * cosP;

  if (f.state === 'ko') {
    // Smooth elevated spectator view over downed fighter until respawn
    _dmPlayerCamPos.set(f.x - fwdX * 7.2, Math.max(2.6, f.y + 4.4), f.z - fwdZ * 7.2);
    _dmPlayerLookTarget.set(f.x, f.y + 0.7, f.z);
    const alpha = 1 - Math.exp(-5.0 * dt);
    camera.position.lerp(_dmPlayerCamPos, alpha);
    camera.lookAt(_dmPlayerLookTarget);
    controls.target.copy(_dmPlayerLookTarget);
    dmAimTargetFighter = null;
    return;
  }

  const isSniper = Boolean(f.weapon && f.weapon.type === WEAPON_TYPES.SNIPER_RIFLE);
  const camDist = isSniper ? 3.85 : (f.crouching ? 4.45 : 5.35);
  const shoulderOffset = isSniper ? 0.62 : 0.54;
  const pivotX = f.x + rightX * shoulderOffset;
  const pivotY = f.y + (f.crouching ? 1.24 : 1.62);
  const pivotZ = f.z + rightZ * shoulderOffset;

  const minCamY = getSupportingFloorY(pivotX - lookDirX * camDist, pivotY + 1.0, pivotZ - lookDirZ * camDist) + 0.55;
  _dmPlayerCamPos.set(
    pivotX - lookDirX * camDist,
    Math.max(minCamY, pivotY - lookDirY * camDist + 0.62),
    pivotZ - lookDirZ * camDist
  );
  _dmPlayerLookTarget.set(
    pivotX + lookDirX * 28.0,
    pivotY + lookDirY * 28.0,
    pivotZ + lookDirZ * 28.0
  );

  const camAlpha = 1 - Math.exp(-16.0 * dt);
  camera.position.lerp(_dmPlayerCamPos, camAlpha);
  camera.lookAt(_dmPlayerLookTarget);
  controls.target.copy(_dmPlayerLookTarget);

  // Compute exact world aim point under the center crosshair ray so bullets/RPGs land dead-center!
  _dmPlayerAimDir.copy(_dmPlayerLookTarget).sub(camera.position).normalize();
  const ox = camera.position.x;
  const oy = camera.position.y;
  const oz = camera.position.z;
  const dx = _dmPlayerAimDir.x;
  const dy = _dmPlayerAimDir.y;
  const dz = _dmPlayerAimDir.z;

  let bestT = 42.0;
  let lockedFighter = null;

  // Check ground plane intersection
  if (dy < -0.005) {
    const tGround = (-0.18 - oy) / dy;
    if (tGround > 1.5 && tGround < bestT) bestT = tGround;
  }

  // Check solid buildings / walls along crosshair ray
  const checkBoxList = (list) => {
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b || b.destroyed) continue;
      const minX = b.minX ?? (b.x - (b.w ?? 1) * 0.5);
      const maxX = b.maxX ?? (b.x + (b.w ?? 1) * 0.5);
      const minY = b.minY ?? ((b.y ?? 1) - (b.h ?? 2) * 0.5);
      const maxY = b.maxY ?? ((b.y ?? 1) + (b.h ?? 2) * 0.5);
      const minZ = b.minZ ?? (b.z - (b.d ?? 1) * 0.5);
      const maxZ = b.maxZ ?? (b.z + (b.d ?? 1) * 0.5);
      let tmin = 0.8;
      let tmax = bestT;
      if (Math.abs(dx) < 1e-6) {
        if (ox < minX || ox > maxX) continue;
      } else {
        let t1 = (minX - ox) / dx;
        let t2 = (maxX - ox) / dx;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }
      if (Math.abs(dy) < 1e-6) {
        if (oy < minY || oy > maxY) continue;
      } else {
        let t1 = (minY - oy) / dy;
        let t2 = (maxY - oy) / dy;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }
      if (Math.abs(dz) < 1e-6) {
        if (oz < minZ || oz > maxZ) continue;
      } else {
        let t1 = (minZ - oz) / dz;
        let t2 = (maxZ - oz) / dz;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }
      if (tmin < bestT) bestT = tmin;
    }
  };
  if (env) {
    checkBoxList(env.blocks);
    checkBoxList(env.obstacles);
  }

  // Check living opponent fighters along crosshair ray (highlight crosshair & snap aim to center mass!)
  for (let i = 0; i < activeDeathmatch.fighters.length; i++) {
    const opp = activeDeathmatch.fighters[i];
    if (!opp || opp.id === f.id || opp.state === 'ko') continue;
    const cy = opp.y + (opp.crouching ? 0.68 : 1.0);
    const toX = opp.x - ox;
    const toY = cy - oy;
    const toZ = opp.z - oz;
    const proj = toX * dx + toY * dy + toZ * dz;
    if (proj <= camDist * 0.7 || proj >= bestT) continue;
    const px = ox + dx * proj;
    const py = oy + dy * proj;
    const pz = oz + dz * proj;
    if (Math.hypot(opp.x - px, opp.z - pz) <= 0.72 && Math.abs(cy - py) <= (opp.crouching ? 0.72 : 1.08)) {
      bestT = proj;
      lockedFighter = opp;
    }
  }

  dmAimTargetFighter = lockedFighter;
  if (lockedFighter) {
    _dmPlayerAimPoint.set(lockedFighter.x, lockedFighter.y + (lockedFighter.crouching ? 0.68 : 1.0), lockedFighter.z);
  } else {
    _dmPlayerAimPoint.set(ox + dx * bestT, oy + dy * bestT, oz + dz * bestT);
  }

  // Push live keyboard/mouse/touch controls into Deathmatch player input
  if (dmProgrammaticInputOverride) {
    if (Number.isFinite(activeDeathmatch.playerInput?.yaw)) dmPlayerYaw = activeDeathmatch.playerInput.yaw;
    if (Number.isFinite(activeDeathmatch.playerInput?.pitch)) dmPlayerPitch = activeDeathmatch.playerInput.pitch;
    return;
  }
  const kbF = (dmKeysDown.has('KeyW') || dmKeysDown.has('ArrowUp') ? 1 : 0) - (dmKeysDown.has('KeyS') || dmKeysDown.has('ArrowDown') ? 1 : 0);
  const kbR = (dmKeysDown.has('KeyD') ? 1 : 0) - (dmKeysDown.has('KeyA') ? 1 : 0);
  const moveF = Math.max(-1, Math.min(1, kbF + dmPlayerTouchMoveF));
  const moveR = Math.max(-1, Math.min(1, kbR + dmPlayerTouchMoveR));

  setDeathmatchPlayerInput(activeDeathmatch, {
    moveForward: moveF,
    moveRight: moveR,
    yaw: dmPlayerYaw,
    pitch: dmPlayerPitch,
    sprint: dmKeysDown.has('ShiftLeft') || dmKeysDown.has('ShiftRight'),
    crouch: dmKeysDown.has('KeyC') || dmKeysDown.has('ControlLeft'),
    fire: dmPlayerMouseFire || dmPlayerTouchFire || dmKeysDown.has('KeyF') || dmKeysDown.has('KeyJ'),
    grapple: dmPlayerMouseGrapple || dmKeysDown.has('KeyG') || dmKeysDown.has('KeyK'),
    aimX: _dmPlayerAimPoint.x,
    aimY: _dmPlayerAimPoint.y,
    aimZ: _dmPlayerAimPoint.z
  });
}

const _dmCamDesiredPos = new THREE.Vector3();
const _dmCamDesiredTarget = new THREE.Vector3();
const _dmLampPosts = lampPostSpots.map(([lx, lz]) => ({ x: lx, z: lz }));
const _dmBaseTrees = treeSpots.map(([tx, tz, sc]) => ({ x: tx, z: tz, radius: 0.45 * sc }));

function getDeathmatchSpawnAnchor(options = {}) {
  if (Number.isFinite(options.anchorX) && Number.isFinite(options.anchorZ)) {
    return { anchorX: options.anchorX, anchorZ: options.anchorZ };
  }
  if (focusedHouseIndex !== null) {
    const cfg = HOUSE_CONFIGS[focusedHouseIndex] ?? HOUSE_CONFIGS[0];
    return { anchorX: cfg.offsetX, anchorZ: cfg.offsetZ + 5.6 };
  }
  return { anchorX: ARENA_CENTER.x, anchorZ: ARENA_CENTER.z };
}

function setDeathmatchFollowCam(enabled) {
  dmFollowCam = Boolean(enabled);
  if (_dmFollowBtn) _dmFollowBtn.classList.toggle('active', dmFollowCam);
}

function setDeathmatchLeaderboardHidden(hidden) {
  dmLeaderboardHidden = Boolean(hidden);
  if (_dmHudEl) {
    _dmHudEl.classList.toggle('leaderboard-hidden', dmLeaderboardHidden);
  }
  if (_dmToggleLeaderboardBtn) {
    _dmToggleLeaderboardBtn.textContent = dmLeaderboardHidden ? '🏆 Show Leaderboard' : '▲ Hide';
    _dmToggleLeaderboardBtn.setAttribute('aria-expanded', String(!dmLeaderboardHidden));
    const label = dmLeaderboardHidden ? 'Show Deathmatch leaderboard' : 'Hide Deathmatch leaderboard';
    _dmToggleLeaderboardBtn.setAttribute('aria-label', label);
    _dmToggleLeaderboardBtn.title = label;
  }
  return dmLeaderboardHidden;
}

function formatFighterWeaponBadge(f) {
  if (f.state === 'ko') return f.actionLabel || 'ELIMINATED';
  if (!f.weapon || f.weapon.ammo <= 0) {
    if (f.actionLabel && f.actionLabel.includes('🥊')) return f.actionLabel;
    return `${FISTS_SPEC.icon} ${FISTS_SPEC.shortName}`;
  }
  const spec = WEAPON_SPECS[f.weapon.type];
  if (!spec) return 'ARMED';
  const ammoText = spec.ammoUnit === '%'
    ? `${Math.ceil((f.weapon.ammo / (f.weapon.maxAmmo || 100)) * 100)}%`
    : `${Math.ceil(f.weapon.ammo)}`;
  return `${spec.icon} ${spec.shortName} ${ammoText}`;
}

function syncDeathmatchHud(force = false) {
  if (!_dmHudEl) return;
  if (gameMode !== GAME_MODES.DEATHMATCH || !activeDeathmatch) {
    _dmHudEl.classList.remove('visible');
    syncDeathmatchPlayerHud(null);
    return;
  }
  _dmHudEl.classList.add('visible');

  const fighters = activeDeathmatch.fighters;
  const killLimit = activeDeathmatch.killLimit;
  const playerId = activeDeathmatch.playerFighterId;
  let maxKills = 0;
  let leader = fighters[0];
  for (let i = 0; i < fighters.length; i++) {
    if (fighters[i].kills > maxKills) {
      maxKills = fighters[i].kills;
      leader = fighters[i];
    }
  }

  const objText = activeDeathmatch.matchOver
    ? `🏆 ${activeDeathmatch.matchOver.winnerName.toUpperCase()} WINS (${activeDeathmatch.matchOver.kills}/${killLimit})`
    : `☠️ DEATHMATCH · FIRST TO ${killLimit} KILLS${maxKills > 0 ? ` · 👑 ${leader.name.toUpperCase()} ${maxKills}/${killLimit}` : ''}`;

  const parts = [objText, activeDeathmatch.lastCommentary, String(playerId ?? 'spec')];
  for (let i = 0; i < fighters.length; i++) {
    const f = fighters[i];
    parts.push(`${Math.ceil(f.hp)}|${f.kills}|${f.state}|${f.isPlayer ? 1 : 0}|${formatFighterWeaponBadge(f)}`);
  }
  const sig = parts.join('||');
  if (!force && sig === _lastDmHudSig) return;
  _lastDmHudSig = sig;

  if (_dmObjectiveEl) _dmObjectiveEl.textContent = objText;
  if (_dmTickerEl) _dmTickerEl.textContent = activeDeathmatch.lastCommentary;
  if (_dmJoinBtn) {
    const joined = playerId != null;
    _dmJoinBtn.classList.toggle('active', joined);
    _dmJoinBtn.textContent = joined ? '👁️ Spectate' : '🎮 Join Match';
    _dmJoinBtn.title = joined
      ? 'Leave fighter control and return to spectator camera'
      : 'Join Deathmatch and replace a fighter (or click any fighter card below)';
  }

  for (let i = 0; i < _dmCards.length; i++) {
    const ui = _dmCards[i];
    const f = fighters[i];
    if (!ui.card) continue;
    if (!f) {
      ui.card.style.display = 'none';
      continue;
    }
    ui.card.style.display = '';
    const isLeader = maxKills > 0 && f.kills === maxKills;
    const isPlayer = Boolean(f.isPlayer && playerId === f.id);
    ui.card.classList.toggle('leader', isLeader);
    ui.card.classList.toggle('player', isPlayer);
    ui.card.classList.toggle('dead', f.state === 'ko');
    ui.card.classList.toggle('burning', f.state !== 'ko' && (f.burnTimer > 0 || f.inFire));
    ui.card.title = isPlayer
      ? `You are controlling ${f.name.toUpperCase()} (click another fighter to switch, or click Spectate to leave)`
      : `Click to join Deathmatch and replace ${f.name.toUpperCase()}`;
    if (ui.name) ui.name.textContent = `${isLeader ? '👑 ' : ''}${f.name.toUpperCase()}`;
    if (ui.role) ui.role.textContent = isPlayer ? 'YOU' : 'PLAY';
    if (ui.kills) ui.kills.textContent = `${f.kills}/${killLimit}`;
    if (ui.hpBar) ui.hpBar.style.width = `${Math.max(0, Math.min(100, (f.hp / f.maxHp) * 100))}%`;
    if (ui.weapon) ui.weapon.textContent = formatFighterWeaponBadge(f);
    if (ui.hpText) {
      const fxIcon = f.burnTimer > 0 ? '🔥 ' : (f.wetTimer > 0 ? '💧 ' : '');
      ui.hpText.textContent = f.state === 'ko' ? 'DEAD' : `${fxIcon}${Math.ceil(f.hp)} HP`;
    }
  }
}

function setGameMode(nextMode, options = {}) {
  const normalized = normalizeGameMode(nextMode);
  const changed = normalized !== gameMode;
  gameMode = normalized;

  const btnSandbox = document.getElementById('btn-mode-sandbox');
  const btnDm = document.getElementById('btn-mode-deathmatch');
  if (btnSandbox) {
    btnSandbox.classList.toggle('active', gameMode === GAME_MODES.SANDBOX);
    btnSandbox.setAttribute('aria-selected', String(gameMode === GAME_MODES.SANDBOX));
  }
  if (btnDm) {
    btnDm.classList.toggle('active', gameMode === GAME_MODES.DEATHMATCH);
    btnDm.setAttribute('aria-selected', String(gameMode === GAME_MODES.DEATHMATCH));
  }

  if (gameMode === GAME_MODES.DEATHMATCH) {
    resetDeathmatchPlayerInputDevices();
    exitDeathmatchPointerLock();
    const anchor = getDeathmatchSpawnAnchor(options);
    activeDeathmatch = createDeathmatchState({
      anchorX: anchor.anchorX,
      anchorZ: anchor.anchorZ,
      groundY: getSupportingFloorY(anchor.anchorX, 0.5, anchor.anchorZ),
      fighterCount: options.fighterCount,
      killLimit: options.killLimit,
      playerFighterId: options.playerFighterId
    });
    dmVisuals.attachMatch(activeDeathmatch);
    setDeathmatchFollowCam(options.followCam !== false);
    setDeathmatchLeaderboardHidden(Boolean(options.leaderboardHidden));
    const pf = getPlayerFighter(activeDeathmatch);
    if (pf) {
      controls.enabled = false;
      snapDeathmatchPlayerCamera(pf);
    } else if (options.frameNow !== false) {
      controls.enabled = (tool === 'orbit');
      camera.position.set(ARENA_CENTER.x - 2.0, 26.0, ARENA_CENTER.z + 48.0);
      controls.target.set(ARENA_CENTER.x, 1.4, ARENA_CENTER.z);
      camera.updateProjectionMatrix();
      controls.update();
    }
    syncDeathmatchHud(true);
    syncDeathmatchPlayerHud(null);
    if (changed) {
      showDisasterHint(`☠️ Barangay San Isidro Deathmatch: First to ${activeDeathmatch.killLimit} kills! Click 🎮 Join Match or any fighter card to fight!`, 3400);
    }
  } else {
    resetDeathmatchPlayerInputDevices();
    exitDeathmatchPointerLock();
    activeDeathmatch = null;
    dmVisuals.clear();
    setDeathmatchLeaderboardHidden(false);
    controls.enabled = (tool === 'orbit');
    syncDeathmatchHud(true);
    syncDeathmatchPlayerHud(null);
    if (changed) {
      updateCameraFraming();
      controls.update();
      showDisasterHint('🧱 Sandbox Mode', 1600);
    }
  }
  return gameMode;
}

function startDeathmatchRestart(options = {}) {
  if (gameMode !== GAME_MODES.DEATHMATCH) {
    setGameMode(GAME_MODES.DEATHMATCH, options);
    return;
  }
  const anchor = getDeathmatchSpawnAnchor(options);
  activeDeathmatch = restartDeathmatch(activeDeathmatch, {
    anchorX: anchor.anchorX,
    anchorZ: anchor.anchorZ,
    groundY: getSupportingFloorY(anchor.anchorX, 0.5, anchor.anchorZ),
    fighterCount: options.fighterCount,
    killLimit: options.killLimit,
    preservePlayer: options.preservePlayer !== false
  });
  dmVisuals.attachMatch(activeDeathmatch);
  const pf = getPlayerFighter(activeDeathmatch);
  if (pf) {
    snapDeathmatchPlayerCamera(pf);
  }
  syncDeathmatchHud(true);
  syncDeathmatchPlayerHud(null);
  showDisasterHint(`☠️ Deathmatch #${activeDeathmatch.matchNumber} — First to ${activeDeathmatch.killLimit} kills!`, 2000);
}

let _dmCachedBlocks = [];
let _dmCachedWins = [];
let _dmSnapshotTick = 0;
let _dmLastBlockIntactCount = -1;
let _dmLastWinIntactCount = -1;

function buildDeathmatchEnvSnapshot() {
  _dmSnapshotTick++;
  let intactBlockCount = 0;
  for (let i = 0; i < structuralBlocks.length; i++) {
    if (!structuralBlocks[i].destroyed && structuralBlocks[i].isLoadBearing) intactBlockCount++;
  }
  if (intactBlockCount !== _dmLastBlockIntactCount || (_dmSnapshotTick & 7) === 0) {
    _dmLastBlockIntactCount = intactBlockCount;
    const blocks = [];
    for (let i = 0; i < structuralBlocks.length; i++) {
      const b = structuralBlocks[i];
      if (b.destroyed || !b.isLoadBearing) continue;
      const p = b.origPos ?? b.mesh.position;
      blocks.push({
        id: b.id,
        x: p.x,
        y: p.y,
        z: p.z,
        w: b.size ? b.size[0] : b.width,
        h: b.size ? b.size[1] : b.height,
        d: b.size ? b.size[2] : b.depth,
        floor: b.floor,
        houseIndex: b.houseIndex,
        isLoadBearing: b.isLoadBearing,
        hp: b.hp,
        destroyed: false
      });
    }
    _dmCachedBlocks = blocks;
  }

  let intactWinCount = 0;
  for (let i = 0; i < windows.length; i++) {
    if (!windows[i].broken) intactWinCount++;
  }
  if (intactWinCount !== _dmLastWinIntactCount) {
    _dmLastWinIntactCount = intactWinCount;
    const wins = [];
    for (let i = 0; i < windows.length; i++) {
      const w = windows[i];
      if (w.broken) continue;
      wins.push({
        id: i,
        x: w.group.position.x,
        y: w.group.position.y,
        z: w.group.position.z,
        floor: w.floor,
        houseIndex: w.houseIndex,
        broken: false
      });
    }
    _dmCachedWins = wins;
  }

  const blocks = _dmCachedBlocks;
  const wins = _dmCachedWins;

  const props = [];
  const fires = [];
  for (let i = 0; i < flammables.length; i++) {
    const item = flammables[i];
    if (item.shattered) continue;
    const pos = item.group.position;
    if (item.burning) {
      fires.push({ x: pos.x, y: pos.y, z: pos.z, radius: 1.6, intensity: Math.max(0.65, item.fuel ?? 1.0), ref: item });
    }
    if (item.isStructural || /rug|runner|stairs/i.test(item.name || '')) continue;
    props.push({
      id: `flam_${i}`,
      kind: item.explosive ? 'explosive' : 'furniture',
      name: item.name,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      radius: item.explosive ? 0.42 : 0.56,
      explosive: Boolean(item.explosive),
      burning: Boolean(item.burning),
      intact: true,
      houseIndex: item.houseIndex,
      floor: item.floor,
      ref: item
    });
  }

  const fighters = activeDeathmatch?.fighters || [];
  const minDistToFighters = (x, z) => {
    if (fighters.length === 0) return 0;
    let best = 999;
    for (let fi = 0; fi < fighters.length; fi++) {
      const f = fighters[fi];
      if (!f || f.state === 'ko') continue;
      const d = Math.hypot(x - f.x, z - f.z);
      if (d < best) best = d;
    }
    return best;
  };

  let rubbleAdded = 0;
  for (let i = rubbleChunks.length - 1; i >= 0 && rubbleAdded < 18; i--) {
    const r = rubbleChunks[i];
    if (!r || r.pickedUp) continue;
    if (minDistToFighters(r.pos.x, r.pos.z) > 7.5) continue;
    props.push({
      id: `rub_${i}`,
      kind: 'rubble',
      name: 'Masonry Boulder',
      x: r.pos.x,
      y: r.pos.y,
      z: r.pos.z,
      radius: 0.34,
      explosive: false,
      burning: false,
      intact: true,
      ref: { chunkArray: 'rubble', chunk: r }
    });
    rubbleAdded++;
  }
  let timberAdded = 0;
  for (let i = timberChunks.length - 1; i >= 0 && timberAdded < 12; i--) {
    const t = timberChunks[i];
    if (!t || t.pickedUp) continue;
    if (minDistToFighters(t.pos.x, t.pos.z) > 7.5) continue;
    props.push({
      id: `tim_${i}`,
      kind: 'timber',
      name: 'Timber Beam',
      x: t.pos.x,
      y: t.pos.y,
      z: t.pos.z,
      radius: 0.36,
      explosive: false,
      burning: false,
      intact: true,
      ref: { chunkArray: 'timber', chunk: t }
    });
    timberAdded++;
  }

  // Eligible Barangay San Isidro street props (crates, monoblock sets, street carts) for Gravity Gun & prop throws
  for (let i = 0; i < filipinoTownState.objects.length; i++) {
    const to = filipinoTownState.objects[i];
    if (!to || to.destroyed) continue;
    if (to.kind !== 'crate_cluster' && to.kind !== 'monoblock_set' && to.kind !== 'street_cart') continue;
    props.push({
      id: `townprop_${to.id}`,
      kind: to.kind === 'street_cart' ? 'furniture' : 'rubble',
      name: to.name,
      x: to.x,
      y: to.y,
      z: to.z,
      radius: 0.48,
      explosive: Boolean(to.explosive),
      burning: Boolean(to.burning),
      intact: true,
      ref: { townObj: to }
    });
  }

  // Live destructible Filipino town obstacles, non-solid objects, palms, utility poles & burning town fires
  const townObstacles = [];
  const townObjects = [];
  const dmTrees = [..._dmBaseTrees];
  const dmLampPosts = [..._dmLampPosts];
  for (let i = 0; i < filipinoTownState.objects.length; i++) {
    const o = filipinoTownState.objects[i];
    if (o.destroyed) continue;
    const snap = {
      id: o.id,
      sourceId: o.sourceId,
      kind: o.kind,
      name: o.name,
      category: o.category,
      x: o.x,
      y: o.y,
      z: o.z,
      w: o.w,
      h: o.h,
      d: o.d,
      minX: o.minX,
      maxX: o.maxX,
      minY: o.minY,
      maxY: o.maxY,
      minZ: o.minZ,
      maxZ: o.maxZ,
      coverType: o.coverType,
      solid: o.solid,
      destructible: true,
      hp: o.hp,
      maxHp: o.maxHp,
      destroyed: false
    };
    townObjects.push(snap);
    if (o.solid) townObstacles.push(snap);
    if (o.category === 'palm') {
      dmTrees.push({ x: o.x, z: o.z, radius: o.radius ?? 0.36, townId: o.id });
    } else if (o.category === 'utility_pole') {
      dmLampPosts.push({ x: o.x, z: o.z, townId: o.id });
    }
    if (o.burning) {
      fires.push({ x: o.x, y: o.minY + 0.4, z: o.z, radius: Math.max(1.8, Math.max(o.w, o.d) * 0.55), intensity: 1.15, ref: o });
    }
  }

  return {
    getGroundY: (x, y, z) => getSupportingFloorY(x, y, z),
    getWaterAt: (x, y, z) => {
      const h = getHouseAt(x, z);
      if (h) {
        const f = Math.max(0, Math.min(NUM_FLOORS - 1, Math.floor((y + 0.3) / FLOOR_HEIGHT)));
        const wf = h.waterFloors[f];
        const depth = wf.getDepthAt(x, z);
        return { depth, surfaceY: f * FLOOR_HEIGHT + depth, flowX: 0, flowZ: 0 };
      }
      const depth = outdoorWater.getDepthAt(x, z);
      return { depth, surfaceY: outdoorWater.getSurfaceYAt(x, z), flowX: 0, flowZ: 0 };
    },
    getTempAt: (x, y, z) => {
      const h = getHouseAt(x, z);
      if (!h) return 22;
      const f = Math.max(0, Math.min(NUM_FLOORS - 1, Math.floor((y + 0.3) / FLOOR_HEIGHT)));
      return h.floorTemps[f] ?? 22;
    },
    blocks,
    obstacles: townObstacles,
    townObjects,
    windows: wins,
    props,
    hazards: {
      lampPosts: dmLampPosts,
      trees: dmTrees,
      fires,
      tornadoes: activeTornadoes,
      flashFlood: activeFlashFlood,
      earthquake: activeEarthquake
    }
  };
}

function computeSpatialAudio(x, y, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return { pan: 0, distanceScale: 1.0 };
  const cx = camera.position.x;
  const cy = camera.position.y;
  const cz = camera.position.z;
  const dx = x - cx;
  const dy = (Number.isFinite(y) ? y : 1.0) - cy;
  const dz = z - cz;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-3) return { pan: 0, distanceScale: 1.0 };
  const m = camera.matrixWorld.elements;
  const rx = m[0];
  const ry = m[1];
  const rz = m[2];
  const pan = Math.max(-0.85, Math.min(0.85, ((dx * rx + dy * ry + dz * rz) / dist) * 0.85));
  const distanceScale = Math.max(0.26, Math.min(1.0, 1.0 / (1.0 + Math.max(0, dist - 7.0) * 0.038)));
  return { pan, distanceScale };
}

function handleDeathmatchEvents(events) {
  const playerId = activeDeathmatch?.playerFighterId;
  const isSpectator = playerId == null;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (
      playerId != null &&
      (
        (ev.type === 'weapon_shot' && ev.fighterId === playerId && ev.hitFighter) ||
        (ev.type === 'weapon_stream' && ev.fighterId === playerId && ev.hitFighter) ||
        (ev.type === 'strike_hit' && ev.attackerId === playerId) ||
        (ev.type === 'prop_impact' && ev.attackerId === playerId && ev.hitFighter) ||
        (ev.type === 'weapon_explosion' && ev.attackerId === playerId && (ev.hitCount || 0) > 0) ||
        (ev.type === 'kill' && ev.killerId === playerId)
      )
    ) {
      dmHitFlashTimer = 0.14;
    }
    if (ev.type === 'wall_smash') {
      const b = structuralBlockById.get(ev.blockId);
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      const dir = new THREE.Vector3(ev.dirX || 0, ev.dirY || 0.1, ev.dirZ || 1).normalize();
      if (b && !b.destroyed) {
        const fractured = damageBlock(b, ev.damage ?? 0.65);
        if (fractured) {
          spawnBlockFracture(b, pt, dir, 'breach');
        } else {
          spawnDustBurst(pt, b.floor, ev.subtle ? 3 : 6, ev.subtle ? 0.45 : 0.9, ev.subtle ? 1.4 : 2.2);
          if (!ev.subtle) {
            spawnRubbleChunks(pt, b.rubbleColor ?? 0xcbd5e1, 4, 0.5, 1.9, 'masonry');
          }
        }
      }
      if (!ev.subtle) {
        physics.applyDirectionalImpulse(pt, dir, 2.4, 1.4);
        dmVisuals.spawnShockwave(ev.x, Math.max(-0.15, ev.y - 0.6), ev.z, 0xfb923c, 2.6);
        audio.playImpactCrunch();
        addCameraShake(0.36);
      }
    } else if (ev.type === 'town_damage') {
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      const dir = new THREE.Vector3(ev.dirX || 0, ev.dirY || 0.15, ev.dirZ || 1).normalize();
      const res = applyTownObjectDamage(ev.townObjectId, ev.damage ?? 0.5, {
        reason: ev.reason || 'slam',
        impactPoint: pt,
        impactDir: dir,
        subtle: Boolean(ev.subtle)
      });
      if (!ev.subtle && res && res.hit) {
        dmVisuals.spawnShockwave(ev.x, Math.max(-0.15, ev.y - 0.5), ev.z, res.destroyed ? 0xf97316 : 0xfb923c, res.destroyed ? 3.2 : 2.2);
      }
    } else if (ev.type === 'window_smash') {
      const win = windows[ev.windowId];
      if (win && !win.broken) {
        shatterWindow(win, new THREE.Vector3(ev.dirX || 0, 0.15, ev.dirZ || 1).normalize(), 'breach');
      }
      addCameraShake(0.18);
    } else if (ev.type === 'furniture_smash') {
      const item = ev.ref;
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      const dir = new THREE.Vector3(ev.dirX || 0, 0.2, ev.dirZ || 1).normalize();
      if (item && !item.shattered) {
        if (ev.explosive) {
          item.ruptured = true;
          triggerSolventExplosion(item, pt);
        } else {
          shatterFurnitureItem(item, pt, dir);
          addCameraShake(0.24);
        }
      }
    } else if (ev.type === 'prop_pickup') {
      const ref = ev.ref;
      if (ref && ref.townObj && !ref.townObj.destroyed) {
        const res = damageTownObject(filipinoTownState, ref.townObj, ref.townObj.maxHp * 2.0, { reason: 'gravity_pull' });
        if (res.destroyed) {
          filipinoTown.syncObject(ref.townObj);
          removeTownPhysicsForObject(ref.townObj);
        }
      } else if (ref && ref.chunkArray) {
        ref.chunk.pickedUp = true;
        if (ref.chunk.bodyId != null) {
          physics.removeDynamicBody(ref.chunk.bodyId);
          ref.chunk.bodyId = null;
        }
        const arr = ref.chunkArray === 'rubble' ? rubbleChunks : timberChunks;
        const idx = arr.indexOf(ref.chunk);
        if (idx >= 0) arr.splice(idx, 1);
      } else if (ref && ref.group && !ref.shattered) {
        ref.shattered = true;
        ref.burning = false;
        ref.group.visible = false;
        ref.group.traverse((c) => { c.userData.noRaycast = true; });
        if (ref.fixedBodyId != null) {
          physics.removeFixedBody(ref.fixedBodyId);
          ref.fixedBodyId = null;
        }
        if (ref.bodyId != null) {
          physics.removeDynamicBody(ref.bodyId);
          ref.bodyId = null;
        }
      }
      const pickupFighter = activeDeathmatch?.fighters?.find((f) => f.id === ev.fighterId);
      if (pickupFighter?.weapon?.type === WEAPON_TYPES.GRAVITY_GUN) {
        const gpSp = computeSpatialAudio(ev.x, ev.y, ev.z);
        audio.playGravityPull(gpSp.pan, gpSp.distanceScale);
      } else {
        audio.playWoodSnap();
      }
    } else if (ev.type === 'prop_impact') {
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      const dir = new THREE.Vector3(ev.dirX || 0, 0.2, ev.dirZ || 1).normalize();
      const h = getHouseAt(ev.x, ev.z);
      const f = h ? Math.max(0, Math.min(NUM_FLOORS - 1, Math.floor((ev.y + 0.2) / FLOOR_HEIGHT))) : 0;
      const hIdx = h ? h.index : -1;

      if (ev.explosive) {
        if (ev.ref && ev.ref.group) {
          ev.ref.ruptured = true;
          triggerSolventExplosion(ev.ref, pt);
        } else {
          audio.playExplosion();
          addCameraShake(0.75);
          physics.applyImpulseAtPoint(pt, 4.2, 3.6, 0.55);
          for (let k = 0; k < 20; k++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 1.6 + Math.random() * 3.2;
            spawnParticle(k % 4 === 0 ? 'smoke' : 'fire', pt.clone(), new THREE.Vector3(Math.cos(ang) * spd, 1.0 + Math.random() * 2.2, Math.sin(ang) * spd), f, 1.2, 1.4, hIdx);
          }
          const townPropBlast = applyExplosionToTown(filipinoTownState, pt, 3.8, 0.9, { reason: 'blast' });
          for (let ti = 0; ti < townPropBlast.length; ti++) {
            handleTownDamageResult(townPropBlast[ti], { impactPoint: pt, reason: 'blast' });
          }
        }
        dmVisuals.spawnShockwave(ev.x, Math.max(-0.15, ev.y - 0.3), ev.z, 0xf97316, 4.2);
      } else {
        if (ev.propKind === 'furniture' || ev.propKind === 'timber') {
          spawnTimberSplinters(pt, 6, 0.7, 0x7c5332, dir, 1.15);
          audio.playWoodSnap();
        } else {
          spawnRubbleChunks(pt, 0x94a3b8, 5, 0.5, 1.9, 'masonry');
          audio.playImpactCrunch();
        }
        spawnDustBurst(pt, f, 5, 0.85, 2.0);
        physics.applyImpulseAtPoint(pt, 2.0, 1.4, 0.35);
        dmVisuals.spawnShockwave(ev.x, Math.max(-0.15, ev.y - 0.3), ev.z, ev.hitFighter ? 0x38bdf8 : 0x94a3b8, 2.1);
        addCameraShake(ev.hitFighter ? 0.3 : 0.15);
      }

      if (ev.hitFighter) {
        const hitSpatial = computeSpatialAudio(ev.x, ev.y, ev.z);
        const isPlayerAttacker = playerId != null && ev.attackerId === playerId;
        const isPlayerTarget = playerId != null && ev.targetId === playerId;
        audio.playMeleeBlow({
          kind: 'prop',
          heavy: Boolean(ev.explosive || ev.burning || ev.propKind === 'furniture'),
          intensity: 0.9,
          pan: hitSpatial.pan,
          isPlayer: isPlayerAttacker,
          distanceScale: hitSpatial.distanceScale
        });
        if (isPlayerAttacker || isSpectator) {
          audio.playHitConfirm({
            weaponType: 'prop',
            heavy: Boolean(ev.explosive || ev.burning),
            damage: ev.explosive ? 28 : 14,
            isPlayer: isPlayerAttacker,
            pan: hitSpatial.pan,
            distanceScale: hitSpatial.distanceScale
          });
        }
        if (isPlayerTarget) {
          audio.playDamageTaken({
            heavy: Boolean(ev.explosive || ev.burning),
            damage: ev.explosive ? 28 : 14,
            weaponType: 'prop'
          });
        }
      }

      if (ev.burning || ev.explosive) {
        for (let fi = 0; fi < flammables.length; fi++) {
          const item = flammables[fi];
          if (item.shattered || item.burning || item.wetness >= 0.55) continue;
          if (item.group.position.distanceTo(pt) < 2.2) {
            item.burning = true;
            item.temp = Math.max(item.temp, 340);
          }
        }
      }
    } else if (ev.type === 'gravity_launch') {
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      const gSp = computeSpatialAudio(ev.x, ev.y, ev.z);
      dmVisuals.spawnShockwave(ev.x, Math.max(-0.15, ev.y - 0.3), ev.z, 0x38bdf8, 2.6);
      for (let k = 0; k < 10; k++) {
        spawnParticle(
          'spark',
          pt.clone(),
          new THREE.Vector3((ev.dirX || 0) * 5.0 + (Math.random() - 0.5) * 3.2, 0.6 + Math.random() * 2.0, (ev.dirZ || 0) * 5.0 + (Math.random() - 0.5) * 3.2),
          0,
          0.13,
          1.2,
          -1
        );
      }
      audio.playGravityLaunch(gSp.pan, gSp.distanceScale);
      addCameraShake(0.22);
    } else if (ev.type === 'grapple_start') {
      const sp = computeSpatialAudio(ev.x, ev.y, ev.z);
      audio.playGrappleGrab(sp.pan, sp.distanceScale);
    } else if (ev.type === 'throw_launch') {
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      const sp = computeSpatialAudio(ev.x, ev.y, ev.z);
      spawnDustBurst(pt, 0, 5, 0.8, 2.2);
      dmVisuals.spawnShockwave(ev.x, Math.max(-0.15, ev.y - 1.1), ev.z, 0xfb923c, 2.4);
      audio.playMeleeBlow({
        kind: 'slam',
        heavy: false,
        intensity: 0.78,
        pan: sp.pan,
        isPlayer: playerId != null && ev.attackerId === playerId,
        distanceScale: sp.distanceScale
      });
      addCameraShake(0.2);
    } else if (ev.type === 'strike_hit') {
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      const sp = computeSpatialAudio(ev.x, ev.y, ev.z);
      const isPlayerAttacker = playerId != null && ev.attackerId === playerId;
      const isPlayerTarget = playerId != null && ev.targetId === playerId;
      for (let k = 0; k < (ev.heavy ? 12 : 6); k++) {
        spawnParticle(
          'spark',
          pt.clone(),
          new THREE.Vector3((Math.random() - 0.5) * 4.5, 1.0 + Math.random() * 2.5, (Math.random() - 0.5) * 4.5),
          0,
          0.13,
          1.0,
          -1
        );
      }
      if (ev.heavy) {
        dmVisuals.spawnShockwave(ev.x, Math.max(-0.15, ev.y - 0.9), ev.z, 0xfb923c, 2.2);
      }
      if (ev.weaponType === 'fists') {
        audio.playFistPunch(Boolean(ev.heavy), sp.pan, ev.comboStep ?? 0, {
          launch: Boolean(ev.launch),
          isPlayer: isPlayerAttacker,
          distanceScale: sp.distanceScale
        });
        if (isPlayerAttacker) {
          audio.playHitConfirm({
            weaponType: 'fists',
            heavy: Boolean(ev.heavy || ev.launch),
            damage: ev.damage ?? 12,
            isPlayer: true,
            comboStep: ev.comboStep ?? 0
          });
        }
      } else {
        audio.playMeleeBlow({
          kind: 'ram',
          heavy: Boolean(ev.heavy),
          intensity: 1.0,
          pan: sp.pan,
          isPlayer: isPlayerAttacker,
          distanceScale: sp.distanceScale
        });
        if (isPlayerAttacker) {
          audio.playHitConfirm({
            weaponType: ev.weaponType || 'shoulder_ram',
            heavy: Boolean(ev.heavy),
            damage: ev.damage ?? 14,
            isPlayer: true
          });
        }
      }
      if (isPlayerTarget) {
        audio.playDamageTaken({
          heavy: Boolean(ev.heavy || ev.launch),
          damage: ev.damage ?? 12,
          weaponType: ev.weaponType
        });
      }
      addCameraShake(ev.heavy ? 0.28 : 0.1);
    } else if (ev.type === 'fire_damage') {
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      for (let k = 0; k < 4; k++) {
        spawnParticle(
          k === 0 ? 'spark' : 'fire',
          pt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, (Math.random() - 0.3) * 0.5, (Math.random() - 0.5) * 0.4)),
          new THREE.Vector3((Math.random() - 0.5) * 1.4, 1.4 + Math.random() * 1.6, (Math.random() - 0.5) * 1.4),
          0,
          k === 0 ? 0.11 : 0.52,
          1.15,
          -1
        );
      }
    } else if (ev.type === 'lamp_slam') {
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      for (let k = 0; k < 16; k++) {
        spawnParticle('spark', pt.clone(), new THREE.Vector3((Math.random() - 0.5) * 5.2, 1.4 + Math.random() * 3.0, (Math.random() - 0.5) * 5.2), 0, 0.14, 1.2, -1);
      }
      dmVisuals.spawnShockwave(ev.x, -0.1, ev.z, 0xfacc15, 2.5);
      audio.playDebrisImpact(0.95, 'metal');
      addCameraShake(0.32);
    } else if (ev.type === 'tree_slam') {
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      spawnTimberSplinters(pt, 6, 0.8, 0x5c3d24, null, 1.1);
      spawnDustBurst(pt, 0, 5, 0.8, 1.8);
      audio.playWoodSnap();
      addCameraShake(0.26);
    } else if (ev.type === 'ground_slam') {
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      const sp = computeSpatialAudio(ev.x, ev.y, ev.z);
      spawnDustBurst(pt, 0, 7, 1.0, 2.5);
      dmVisuals.spawnShockwave(ev.x, ev.y, ev.z, 0xe2e8f0, 2.6);
      physics.applyImpulseAtPoint(pt, 2.6, 1.5, 0.4);
      audio.playMeleeBlow({
        kind: 'slam',
        heavy: (ev.speed ?? 10) >= 8,
        intensity: Math.min(1.15, (ev.speed ?? 10) / 11),
        pan: sp.pan,
        distanceScale: sp.distanceScale
      });
      addCameraShake(0.28);
    } else if (ev.type === 'fire_ignite') {
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      for (let k = 0; k < 10; k++) {
        spawnParticle('fire', pt.clone(), new THREE.Vector3((Math.random() - 0.5) * 1.8, 1.2 + Math.random() * 1.8, (Math.random() - 0.5) * 1.8), 0, 0.8, 1.2, -1);
      }
    } else if (ev.type === 'water_extinguish') {
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      for (let k = 0; k < 8; k++) {
        spawnParticle('steam', pt.clone(), new THREE.Vector3((Math.random() - 0.5) * 1.2, 1.4 + Math.random() * 1.4, (Math.random() - 0.5) * 1.2), 0, 0.75, 1.0, -1);
      }
      audio.playSteamHiss();
    } else if (ev.type === 'weapon_pickup') {
      const col = WEAPON_SPECS[ev.weaponType]?.colorHex ?? 0x38bdf8;
      dmVisuals.spawnShockwave(ev.x, Math.max(-0.15, ev.y - 0.8), ev.z, col, 1.9);
      audio.playWeaponPickup(ev.weaponType);
    } else if (ev.type === 'weapon_drop') {
      audio.playDebrisImpact(0.45, 'metal');
    } else if (ev.type === 'weapon_spawn') {
      const col = WEAPON_SPECS[ev.weaponType]?.colorHex ?? 0x38bdf8;
      dmVisuals.spawnShockwave(ev.x, Math.max(-0.15, ev.y), ev.z, col, 2.2);
      audio.playWeaponPickup(ev.weaponType);
    } else if (ev.type === 'weapon_shot') {
      // Ballistic tracer beam + muzzle flash sparks + bullet impact sparks!
      const isSniper = ev.weaponType === WEAPON_TYPES.SNIPER_RIFLE;
      const shotSp = computeSpatialAudio(ev.x, ev.y, ev.z);
      dmVisuals.spawnTracer(
        ev.x, ev.y, ev.z,
        ev.endX, ev.endY, ev.endZ,
        ev.tracerColor ?? 0xfde047,
        ev.tracerThickness ?? 0.032,
        isSniper ? 0.28 : 0.12
      );
      audio.playGunshot(ev.weaponType, shotSp.pan, shotSp.distanceScale);
      const muzPt = new THREE.Vector3(ev.x, ev.y, ev.z);
      const hitPt = new THREE.Vector3(ev.endX, ev.endY, ev.endZ);
      const dir = new THREE.Vector3(ev.dirX || 0, ev.dirY || 0, ev.dirZ || 1).normalize();
      // Muzzle sparks
      for (let k = 0; k < (isSniper ? 5 : 2); k++) {
        spawnParticle('spark', muzPt.clone(), dir.clone().multiplyScalar(5.5 + Math.random() * 3.5).add(new THREE.Vector3((Math.random() - 0.5) * 1.8, (Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 1.8)), 0, 0.11, 1.1, -1);
      }
      // Impact sparks / dust & blow hit-confirm SFX
      if (ev.hitFighter) {
        const hitSp = computeSpatialAudio(ev.endX, ev.endY, ev.endZ);
        const isPlayerShooter = playerId != null && ev.fighterId === playerId;
        const isPlayerTarget = playerId != null && ev.targetId === playerId;
        audio.playHitConfirm({
          weaponType: ev.weaponType,
          heavy: isSniper,
          damage: ev.damage ?? (isSniper ? 68 : 15),
          isPlayer: isPlayerShooter,
          pan: hitSp.pan,
          distanceScale: hitSp.distanceScale
        });
        if (isPlayerTarget) {
          audio.playDamageTaken({
            heavy: isSniper,
            damage: ev.damage ?? (isSniper ? 68 : 15),
            weaponType: ev.weaponType
          });
        }
      }
      if (ev.hitFighter || ev.hitWall) {
        for (let k = 0; k < (isSniper ? 10 : 5); k++) {
          spawnParticle('spark', hitPt.clone(), new THREE.Vector3((Math.random() - 0.5) * 4.2, 0.8 + Math.random() * 2.2, (Math.random() - 0.5) * 4.2), 0, 0.12, 1.0, -1);
        }
        if (isSniper) {
          dmVisuals.spawnShockwave(ev.endX, Math.max(-0.15, ev.endY - 0.5), ev.endZ, 0xe879f9, 2.0);
          addCameraShake(0.24);
        }
      }
    } else if (ev.type === 'weapon_projectile_launch') {
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      const launchSp = computeSpatialAudio(ev.x, ev.y, ev.z);
      if (ev.weaponType === WEAPON_TYPES.RPG) {
        audio.playRocketLaunch(launchSp.pan, launchSp.distanceScale);
        addCameraShake(0.22);
        // Backblast smoke & fire plume!
        const back = new THREE.Vector3(-(ev.dirX || 0), 0.25, -(ev.dirZ || 1)).normalize();
        for (let k = 0; k < 10; k++) {
          spawnParticle(k % 2 === 0 ? 'fire' : 'smoke', pt.clone(), back.clone().multiplyScalar(3.5 + Math.random() * 3.0).add(new THREE.Vector3((Math.random() - 0.5) * 1.4, Math.random() * 1.4, (Math.random() - 0.5) * 1.4)), 0, 0.65, 1.1, -1);
        }
      } else {
        audio.playGrenadeThrow(launchSp.pan, launchSp.distanceScale);
      }
    } else if (ev.type === 'grenade_bounce') {
      const sp = computeSpatialAudio(ev.x, ev.y, ev.z);
      audio.playGrenadeBounce(sp.pan);
    } else if (ev.type === 'weapon_explosion') {
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      const expSp = computeSpatialAudio(ev.x, ev.y, ev.z);
      const h = getHouseAt(ev.x, ev.z);
      const f = h ? Math.max(0, Math.min(NUM_FLOORS - 1, Math.floor((ev.y + 0.2) / FLOOR_HEIGHT))) : 0;
      const hIdx = h ? h.index : -1;
      const isRpg = ev.weaponType === WEAPON_TYPES.RPG;

      audio.playExplosion(expSp.pan);
      if ((ev.hitCount || 0) > 0) {
        const isPlayerAttacker = playerId != null && ev.attackerId === playerId;
        if (isPlayerAttacker || isSpectator) {
          audio.playHitConfirm({
            weaponType: ev.weaponType,
            heavy: true,
            damage: 55,
            isPlayer: isPlayerAttacker,
            pan: expSp.pan,
            distanceScale: expSp.distanceScale
          });
        }
      }
      if (playerId != null && Array.isArray(ev.hitFighterIds) && ev.hitFighterIds.includes(playerId)) {
        audio.playDamageTaken({ heavy: true, damage: 55, weaponType: ev.weaponType });
      }
      addCameraShake(isRpg ? 0.92 : 0.72);
      physics.applyImpulseAtPoint(pt, ev.radius ?? 4.4, isRpg ? 4.8 : 3.8, 0.65);
      dmVisuals.spawnShockwave(ev.x, Math.max(-0.15, ev.y - 0.2), ev.z, isRpg ? 0xef4444 : 0xfacc15, (ev.radius ?? 4.2) * 1.15);
      if (ev.y < 2.2) {
        deformTerrainAt(ev.x, ev.z, isRpg ? 3.2 : 2.3, isRpg ? 0.65 : 0.38);
      }

      for (let k = 0; k < (isRpg ? 28 : 22); k++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 2.0 + Math.random() * 4.5;
        const kind = k % 5 === 0 ? 'smoke' : (k % 3 === 0 ? 'spark' : 'fire');
        spawnParticle(kind, pt.clone(), new THREE.Vector3(Math.cos(ang) * spd, 1.4 + Math.random() * 3.6, Math.sin(ang) * spd), f, kind === 'spark' ? 0.16 : 1.15, 1.45, hIdx);
      }
      spawnDustBurst(pt, f, 9, 1.2, 3.0);

      // Ignite nearby dry flammables & stamp localized blast scorch!
      for (let fi = 0; fi < flammables.length; fi++) {
        const item = flammables[fi];
        if (item.shattered || item.wetness >= 0.55) continue;
        if (item.group.position.distanceTo(pt) < (ev.radius ?? 4.2) * 0.78) {
          item.burning = true;
          item.temp = Math.max(item.temp, 420);
        }
      }
      if (h) {
        h.floorTemps[f] = Math.min(780, h.floorTemps[f] + (isRpg ? 110 : 75));
        const cf = h.charFields?.[f]?.field;
        if (cf) {
          cf.stampBlastScorch(ev.x - h.offsetX, ev.z - h.offsetZ, isRpg ? 2.6 : 2.1, isRpg ? 0.95 : 0.8);
        }
      }
    } else if (ev.type === 'weapon_stream') {
      const nozzlePt = new THREE.Vector3(ev.x, ev.y, ev.z);
      const endPt = new THREE.Vector3(ev.endX, ev.endY, ev.endZ);
      const streamDir = new THREE.Vector3(ev.dirX || 0, ev.dirY || 0, ev.dirZ || 1).normalize();
      const endHouse = getHouseAt(ev.endX, ev.endZ);
      const endFloor = endHouse ? Math.max(0, Math.min(NUM_FLOORS - 1, Math.floor((ev.endY + 0.2) / FLOOR_HEIGHT))) : 0;
      const endHouseIdx = endHouse ? endHouse.index : -1;
      const stepDt = ev.dt || 0.016;

      if (ev.weaponType === WEAPON_TYPES.FLAMETHROWER) {
        audio.playFlamethrowerWhoosh();
        for (let k = 0; k < 3; k++) {
          const frac = 0.08 + Math.random() * 0.85;
          const pPos = nozzlePt.clone().lerp(endPt, frac).add(
            new THREE.Vector3((Math.random() - 0.5) * (0.14 + frac * 0.45), (Math.random() - 0.5) * (0.12 + frac * 0.35), (Math.random() - 0.5) * (0.14 + frac * 0.45))
          );
          const pVel = streamDir.clone().multiplyScalar(5.5 + Math.random() * 4.5).add(
            new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.9 + Math.random() * 1.6, (Math.random() - 0.5) * 1.4)
          );
          spawnParticle('fire', pPos, pVel, endFloor, 0.42 + frac * 0.52, 1.35, endHouseIdx);
        }
        if (Math.random() < 0.65) {
          spawnParticle('spark', nozzlePt.clone().lerp(endPt, 0.2 + Math.random() * 0.7), streamDir.clone().multiplyScalar(6.0 + Math.random() * 4.0).add(new THREE.Vector3((Math.random() - 0.5) * 2.5, 1.2 + Math.random() * 2.0, (Math.random() - 0.5) * 2.5)), endFloor, 0.13, 1.2, endHouseIdx);
        }
        if (Math.random() < 0.35) {
          spawnParticle('smoke', endPt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.25, (Math.random() - 0.5) * 0.4)), new THREE.Vector3((Math.random() - 0.5) * 0.9, 1.5 + Math.random() * 0.9, (Math.random() - 0.5) * 0.9), endFloor, 0.65, 0.9, endHouseIdx);
        }
        const midPt = nozzlePt.clone().lerp(endPt, 0.6);
        for (let fi = 0; fi < flammables.length; fi++) {
          const item = flammables[fi];
          if (item.shattered) continue;
          const ip = item.group.position;
          if (Math.min(ip.distanceTo(endPt), ip.distanceTo(midPt)) < 1.85) {
            if (item.wetness > 0) {
              item.wetness = Math.max(0, item.wetness - 0.65 * stepDt);
            } else {
              item.temp = Math.min(720, item.temp + 360 * stepDt);
              if (item.temp >= (item.ignitionTemp ?? 260)) item.burning = true;
            }
          }
        }
        if (endHouse) {
          endHouse.floorTemps[endFloor] = Math.min(760, endHouse.floorTemps[endFloor] + 24 * stepDt);
          const cf = endHouse.charFields?.[endFloor]?.field;
          if (cf) {
            cf.stampFireSource(ev.endX - endHouse.offsetX, ev.endZ - endHouse.offsetZ, 560, 0.85, 1.2, stepDt);
          }
        }
        // Flamethrower also ignites nearby flammable Filipino town structures, vehicles & palms!
        for (let ti = 0; ti < filipinoTownState.objects.length; ti++) {
          const to = filipinoTownState.objects[ti];
          if (to.destroyed || !to.flammable) continue;
          if (distanceToTownObjectAABB(to, endPt.x, endPt.y, endPt.z) < 1.85) {
            if (to.wetness > 0) {
              to.wetness = Math.max(0, to.wetness - 0.65 * stepDt);
            } else {
              to.burnTemp = Math.min(720, to.burnTemp + 320 * stepDt);
              if (to.burnTemp >= 260) igniteTownObject(filipinoTownState, to, to.burnTemp);
            }
          }
        }
      } else {
        // Handheld toy Watergun: thin, compact stream & small puddle volume proportional to its size
        if (Math.random() < 0.75) {
          const frac = 0.15 + Math.random() * 0.75;
          const pPos = nozzlePt.clone().lerp(endPt, frac).add(new THREE.Vector3((Math.random() - 0.5) * 0.04, (Math.random() - 0.5) * 0.04, (Math.random() - 0.5) * 0.04));
          const pVel = streamDir.clone().multiplyScalar(6.2 + Math.random() * 1.8).add(new THREE.Vector3((Math.random() - 0.5) * 0.35, 0.18 + Math.random() * 0.25, (Math.random() - 0.5) * 0.35));
          spawnParticle('water', pPos, pVel, endFloor, 0.095, 0.85, endHouseIdx);
        }
        if (Math.random() < 0.55) {
          const ang = Math.random() * Math.PI * 2;
          const rSpd = 0.45 + Math.random() * 0.85;
          spawnParticle('water', endPt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.12, 0.04, (Math.random() - 0.5) * 0.12)), new THREE.Vector3(Math.cos(ang) * rSpd, 0.55 + Math.random() * 0.65, Math.sin(ang) * rSpd), endFloor, 0.085, 0.8, endHouseIdx);
        }
        if (Math.random() < 0.18) {
          spawnParticle('mist', endPt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.14, 0.08, (Math.random() - 0.5) * 0.14)), new THREE.Vector3((Math.random() - 0.5) * 0.45, 0.28 + Math.random() * 0.2, (Math.random() - 0.5) * 0.45), endFloor, 0.22, 0.45, endHouseIdx);
        }
        const waterAmt = 0.014 * (stepDt / 0.016);
        if (endHouse) {
          endHouse.waterFloors[endFloor].addWaterAt(ev.endX, ev.endZ, waterAmt * 0.75, { impulse: 0.16, radius: 0.24, dirX: streamDir.x, dirZ: streamDir.z });
          if (endHouse.floorTemps[endFloor] > 105) {
            coolCompartmentGas(endHouse.floorTemps, endFloor, 0.08 * (stepDt / 0.016));
          }
          if (Math.random() < 0.16) {
            const wd = endHouse.waterFloors[endFloor].getDepthAt(ev.endX, ev.endZ);
            spawnParticle('ripple', new THREE.Vector3(ev.endX, endFloor * FLOOR_HEIGHT + wd + 0.015, ev.endZ), new THREE.Vector3(), endFloor, 0.22, 0.8, endHouseIdx);
          }
        } else {
          outdoorWater.addWaterAt(ev.endX, ev.endZ, waterAmt, { impulse: 0.18, radius: 0.30, dirX: streamDir.x, dirZ: streamDir.z });
          if (Math.random() < 0.16) {
            const surfY = outdoorWater.getSurfaceYAt(ev.endX, ev.endZ);
            spawnParticle('ripple', new THREE.Vector3(ev.endX, surfY + 0.015, ev.endZ), new THREE.Vector3(), -1, 0.24, 0.8, -1);
          }
        }
        physics.applyDirectionalImpulse(endPt, streamDir, 0.65, 0.16 * (stepDt / 0.016));
        for (let fi = 0; fi < flammables.length; fi++) {
          const item = flammables[fi];
          if (item.shattered) continue;
          if (item.group.position.distanceTo(endPt) < 0.95) {
            item.wetness = Math.min(1.0, item.wetness + 0.22 * stepDt);
            if (item.burning || item.temp > 120) {
              item.temp = Math.max(22, item.temp - 85 * stepDt);
              if (Math.random() < 0.25) {
                spawnParticle('steam', item.group.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.25, 0.25, (Math.random() - 0.5) * 0.25)), new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.95, (Math.random() - 0.5) * 0.4), item.floor, 0.38, 0.8, item.houseIndex);
                audio.playSteamHiss();
              }
              if (item.temp < 145) item.burning = false;
            }
          }
        }
        // Watergun gently wets & slowly cools nearby burning Filipino town objects
        for (let ti = 0; ti < filipinoTownState.objects.length; ti++) {
          const to = filipinoTownState.objects[ti];
          if (to.destroyed) continue;
          if (distanceToTownObjectAABB(to, endPt.x, endPt.y, endPt.z) < 0.95) {
            const ext = extinguishTownObject(filipinoTownState, to, 0.22 * stepDt);
            if (ext || (to.burning && Math.random() < 0.2)) {
              spawnParticle('steam', endPt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.25, 0.25, (Math.random() - 0.5) * 0.25)), new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.95, (Math.random() - 0.5) * 0.4), 0, 0.38, 0.8, -1);
              audio.playSteamHiss();
            }
          }
        }
      }
      if (ev.hitFighter) {
        const isPlayerShooter = playerId != null && ev.fighterId === playerId;
        const isPlayerTarget = playerId != null && ev.targetId === playerId;
        if (isPlayerShooter || isSpectator) {
          const hitSp = computeSpatialAudio(ev.endX, ev.endY, ev.endZ);
          audio.playHitConfirm({
            weaponType: ev.weaponType,
            isPlayer: isPlayerShooter,
            pan: hitSp.pan,
            distanceScale: hitSp.distanceScale
          });
        }
        if (isPlayerTarget) {
          audio.playDamageTaken({ heavy: false, damage: 10, weaponType: ev.weaponType });
        }
      }
    } else if (ev.type === 'kill') {
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      const sp = computeSpatialAudio(ev.x, ev.y, ev.z);
      const isPlayerKiller = playerId != null && ev.killerId === playerId;
      const isPlayerVictim = playerId != null && ev.victimId === playerId;
      dmVisuals.spawnShockwave(ev.x, Math.max(-0.15, ev.y - 0.7), ev.z, 0xfef08a, 3.4);
      for (let k = 0; k < 14; k++) {
        spawnParticle('spark', pt.clone(), new THREE.Vector3((Math.random() - 0.5) * 5.2, 1.4 + Math.random() * 3.0, (Math.random() - 0.5) * 5.2), 0, 0.14, 1.2, -1);
      }
      audio.playElimination({
        isPlayerKiller,
        isPlayerVictim,
        isSpectator,
        streak: ev.killerStreak ?? 1,
        weaponType: ev.weaponType,
        pan: sp.pan,
        distanceScale: sp.distanceScale
      });
      addCameraShake(isPlayerKiller || isPlayerVictim ? 0.42 : 0.32);
    } else if (ev.type === 'fighter_respawn') {
      dmVisuals.spawnShockwave(ev.x, Math.max(-0.15, ev.y), ev.z, 0x38bdf8, 2.5);
    } else if (ev.type === 'match_over') {
      const pt = new THREE.Vector3(ev.x, ev.y, ev.z);
      dmVisuals.spawnShockwave(ev.x, Math.max(-0.15, ev.y - 0.7), ev.z, 0xfacc15, 5.4);
      for (let k = 0; k < 26; k++) {
        spawnParticle('spark', pt.clone(), new THREE.Vector3((Math.random() - 0.5) * 6.5, 2.0 + Math.random() * 4.0, (Math.random() - 0.5) * 6.5), 0, 0.16, 1.4, -1);
      }
      audio.playMatchVictory(playerId != null && ev.winnerId === playerId);
      addCameraShake(0.65);
      showDisasterHint(ev.message, 4500);
    }
  }
}

function stepDeathmatchMode(dt, elapsed) {
  if (gameMode !== GAME_MODES.DEATHMATCH || !activeDeathmatch) return;
  dmHitFlashTimer = Math.max(0, dmHitFlashTimer - dt);
  const env = buildDeathmatchEnvSnapshot();
  const playerActiveBefore = isDeathmatchPlayerActive();
  if (playerActiveBefore) {
    updateDeathmatchPlayerCameraAndAim(dt, env);
  }
  const events = stepDeathmatch(activeDeathmatch, dt, env);
  if (events.length > 0) {
    handleDeathmatchEvents(events);
  }

  // Emit live burning / wet particles from fighters
  for (let i = 0; i < activeDeathmatch.fighters.length; i++) {
    const f = activeDeathmatch.fighters[i];
    if (f.state === 'ko') continue;
    if (f.burnTimer > 0 && Math.random() < Math.min(0.65, dt * 28)) {
      spawnParticle(
        Math.random() < 0.75 ? 'fire' : 'smoke',
        new THREE.Vector3(f.x + (Math.random() - 0.5) * 0.4, f.y + 0.6 + Math.random() * 0.9, f.z + (Math.random() - 0.5) * 0.4),
        new THREE.Vector3(f.vx * 0.25 + (Math.random() - 0.5) * 0.8, 1.4 + Math.random() * 1.4, f.vz * 0.25 + (Math.random() - 0.5) * 0.8),
        0,
        0.52,
        1.1,
        -1
      );
    } else if (f.wetTimer > 0 && Math.random() < dt * 10) {
      spawnParticle(
        'water',
        new THREE.Vector3(f.x + (Math.random() - 0.5) * 0.4, f.y + 0.9, f.z + (Math.random() - 0.5) * 0.4),
        new THREE.Vector3((Math.random() - 0.5) * 0.8, -0.5, (Math.random() - 0.5) * 0.8),
        0,
        0.14,
        0.8,
        -1
      );
    }
  }

  // Emit live flames, embers & smoke from active Deathmatch ground fire hazards
  const fireHazards = activeDeathmatch.fireHazards || [];
  for (let i = 0; i < fireHazards.length; i++) {
    const fh = fireHazards[i];
    const inten = Math.max(0.25, fh.intensity ?? 1.0);
    if (Math.random() < Math.min(0.75, dt * 20 * inten)) {
      const ang = Math.random() * Math.PI * 2;
      const rr = Math.random() * (fh.radius ?? 1.75) * 0.65;
      const kind = Math.random() < 0.72 ? 'fire' : (Math.random() < 0.6 ? 'smoke' : 'spark');
      spawnParticle(
        kind,
        new THREE.Vector3(fh.x + Math.cos(ang) * rr, fh.y + 0.15 + Math.random() * 0.35, fh.z + Math.sin(ang) * rr),
        new THREE.Vector3((Math.random() - 0.5) * 0.75, 1.5 + Math.random() * 2.1, (Math.random() - 0.5) * 0.75),
        0,
        kind === 'spark' ? 0.11 : (0.62 + inten * 0.35),
        1.15,
        -1
      );
    }
  }

  // Emit smoke/fire trails behind flying RPG rockets & sparks from live grenades!
  for (let i = 0; i < activeDeathmatch.projectiles.length; i++) {
    const p = activeDeathmatch.projectiles[i];
    if (p.kind === 'rocket') {
      spawnParticle('smoke', new THREE.Vector3(p.x, p.y, p.z), new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.5 + Math.random() * 0.5, (Math.random() - 0.5) * 0.6), 0, 0.55, 0.9, -1);
      if (Math.random() < 0.7) {
        spawnParticle('fire', new THREE.Vector3(p.x, p.y, p.z), new THREE.Vector3(-p.vx * 0.12, 0.3, -p.vz * 0.12), 0, 0.32, 1.2, -1);
      }
    } else if (p.kind === 'grenade' && Math.random() < 0.45) {
      spawnParticle('spark', new THREE.Vector3(p.x, p.y + 0.12, p.z), new THREE.Vector3((Math.random() - 0.5) * 1.4, 1.2 + Math.random() * 1.0, (Math.random() - 0.5) * 1.4), 0, 0.09, 1.0, -1);
    }
  }

  // Auto-restart a new 30-kill Deathmatch after victory celebration
  if (activeDeathmatch.matchOver && activeDeathmatch.matchOver.timer >= activeDeathmatch.matchOver.rematchDelay) {
    startDeathmatchRestart();
    return;
  }

  dmVisuals.sync(activeDeathmatch, elapsed, dt);
  syncDeathmatchHud(false);

  if (isDeathmatchPlayerActive()) {
    updateDeathmatchPlayerCameraAndAim(dt, env);
    syncDeathmatchPlayerHud(env);
  } else {
    syncDeathmatchPlayerHud(null);
    // Smooth cinematic follow camera framing living Deathmatch combatants across the 4x enlarged map
    if (dmFollowCam && !(tool === 'orbit' && isPointerDown)) {
      const alive = activeDeathmatch.fighters.filter((f) => f.state !== 'ko');
      const pool = alive.length > 0 ? alive : activeDeathmatch.fighters;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      let sumX = 0, sumY = 0, sumZ = 0;
      for (let i = 0; i < pool.length; i++) {
        const f = pool[i];
        sumX += f.x;
        sumY += f.y;
        sumZ += f.z;
        if (f.x < minX) minX = f.x;
        if (f.x > maxX) maxX = f.x;
        if (f.z < minZ) minZ = f.z;
        if (f.z > maxZ) maxZ = f.z;
      }
      const midX = sumX / pool.length;
      const midY = sumY / pool.length + 1.05;
      const midZ = sumZ / pool.length;
      const spread = Math.hypot(maxX - minX, maxZ - minZ);
      const camDist = Math.max(11.5, Math.min(72.0, 10.5 + spread * 0.78));
      const camHeight = Math.max(5.8, Math.min(36.0, 5.2 + spread * 0.34 + Math.max(0, midY - 1.0) * 0.55));
      _dmCamDesiredTarget.set(midX, midY, midZ - 0.6);
      _dmCamDesiredPos.set(midX - 1.8, camHeight, midZ + camDist);
      const alpha = 1 - Math.exp(-3.2 * dt);
      controls.target.lerp(_dmCamDesiredTarget, alpha);
      camera.position.lerp(_dmCamDesiredPos, alpha);
    }
  }
}

function dropDeathmatchWeaponOnGround(weaponType, x = null, z = null) {
  if (gameMode !== GAME_MODES.DEATHMATCH || !activeDeathmatch) return null;
  const pf = getPlayerFighter(activeDeathmatch);
  let wx, wz;
  if (!Number.isFinite(x) && !Number.isFinite(z) && pf && pf.state !== 'ko') {
    wx = pf.x + Math.sin(pf.yaw) * 3.2;
    wz = pf.z + Math.cos(pf.yaw) * 3.2;
  } else {
    const alive = activeDeathmatch.fighters.filter((f) => f.state !== 'ko');
    const pool = alive.length > 0 ? alive : activeDeathmatch.fighters;
    let midX = activeDeathmatch.anchorX;
    let midZ = activeDeathmatch.anchorZ;
    if (pool.length > 0) {
      midX = pool.reduce((s, f) => s + f.x, 0) / pool.length;
      midZ = pool.reduce((s, f) => s + f.z, 0) / pool.length;
    }
    wx = Number.isFinite(x) ? x : midX + (Math.random() - 0.5) * 16.0;
    wz = Number.isFinite(z) ? z : midZ + (Math.random() - 0.5) * 12.0;
  }
  wx = Math.max(ARENA_BOUNDS.minX + 2.0, Math.min(ARENA_BOUNDS.maxX - 2.0, wx));
  wz = Math.max(ARENA_BOUNDS.minZ + 2.0, Math.min(ARENA_BOUNDS.maxZ - 2.0, wz));
  if (!Number.isFinite(x) && !Number.isFinite(z) && !pf && getHouseAt(wx, wz)) {
    wz = wz >= 0 ? 5.8 : -6.2;
  }
  const wy = getSupportingFloorY(wx, 1.0, wz);
  const w = spawnDeathmatchWeapon(activeDeathmatch, weaponType, wx, wy + 1.1, wz);
  if (w) {
    w.grounded = false;
    const spec = WEAPON_SPECS[w.type];
    dmVisuals.spawnShockwave(w.x, Math.max(-0.15, wy), w.z, spec?.colorHex ?? 0x38bdf8, 2.2);
    audio.playWeaponPickup(w.type);
    dmVisuals.sync(activeDeathmatch, simTime, 0);
    showDisasterHint(`${spec?.icon || '🔫'} Dropped ${spec?.name || w.name} on the ground!`, 1500);
  }
  return w;
}

document.getElementById('btn-mode-sandbox')?.addEventListener('click', () => setGameMode(GAME_MODES.SANDBOX));
document.getElementById('btn-mode-deathmatch')?.addEventListener('click', () => {
  audio.unlock();
  setGameMode(GAME_MODES.DEATHMATCH);
});
_dmJoinBtn?.addEventListener('click', () => {
  audio.unlock();
  if (isDeathmatchPlayerActive()) {
    leaveDeathmatchPlayerMode();
  } else {
    joinDeathmatchPlayer(0);
  }
});
_dmCards.forEach((ui, idx) => {
  if (!ui.card) return;
  const selectFighter = () => {
    audio.unlock();
    if (gameMode !== GAME_MODES.DEATHMATCH || !activeDeathmatch) return;
    if (activeDeathmatch.playerFighterId === idx) {
      showDisasterHint(`🎮 Already fighting as ${activeDeathmatch.fighters[idx]?.name?.toUpperCase() || 'FIGHTER'}! Click Spectate to leave.`, 1600);
      return;
    }
    joinDeathmatchPlayer(idx);
  };
  ui.card.addEventListener('click', selectFighter);
  ui.card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      selectFighter();
    }
  });
});
_dmFollowBtn?.addEventListener('click', () => {
  if (isDeathmatchPlayerActive()) {
    leaveDeathmatchPlayerMode();
    setDeathmatchFollowCam(true);
    return;
  }
  setDeathmatchFollowCam(!dmFollowCam);
});
document.getElementById('btn-dm-drop-flamer')?.addEventListener('click', () => dropDeathmatchWeaponOnGround(WEAPON_TYPES.FLAMETHROWER));
document.getElementById('btn-dm-drop-rpg')?.addEventListener('click', () => dropDeathmatchWeaponOnGround(WEAPON_TYPES.RPG));
document.getElementById('btn-dm-drop-watergun')?.addEventListener('click', () => dropDeathmatchWeaponOnGround(WEAPON_TYPES.WATERGUN));
document.getElementById('btn-dm-drop-pistol')?.addEventListener('click', () => dropDeathmatchWeaponOnGround(WEAPON_TYPES.PISTOL));
document.getElementById('btn-dm-drop-rifle')?.addEventListener('click', () => dropDeathmatchWeaponOnGround(WEAPON_TYPES.ASSAULT_RIFLE));
document.getElementById('btn-dm-drop-grenade')?.addEventListener('click', () => dropDeathmatchWeaponOnGround(WEAPON_TYPES.GRENADE));
document.getElementById('btn-dm-drop-sniper')?.addEventListener('click', () => dropDeathmatchWeaponOnGround(WEAPON_TYPES.SNIPER_RIFLE));
document.getElementById('btn-dm-drop-gravity')?.addEventListener('click', () => dropDeathmatchWeaponOnGround(WEAPON_TYPES.GRAVITY_GUN));
document.getElementById('btn-dm-restart')?.addEventListener('click', () => startDeathmatchRestart());
_dmToggleLeaderboardBtn?.addEventListener('click', () => {
  setDeathmatchLeaderboardHidden(!dmLeaderboardHidden);
});

// Keyboard controls when fighting in Deathmatch
window.addEventListener('keydown', (e) => {
  if (!isDeathmatchPlayerActive()) return;
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  audio.unlock();
  dmProgrammaticInputOverride = false;
  const code = e.code;
  if (
    code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
    code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight' ||
    code === 'Space' || code === 'KeyC' || code === 'ControlLeft' ||
    code === 'ShiftLeft' || code === 'ShiftRight' ||
    code === 'KeyF' || code === 'KeyJ' || code === 'KeyG' || code === 'KeyK' ||
    code === 'KeyE' || code === 'KeyQ'
  ) {
    if (code === 'Space' || code.startsWith('Arrow')) {
      e.preventDefault();
    }
    const isRepeat = dmKeysDown.has(code);
    dmKeysDown.add(code);
    if (!isRepeat) {
      if (code === 'Space') setDeathmatchPlayerInput(activeDeathmatch, { jump: true });
      if (code === 'KeyF' || code === 'KeyJ') setDeathmatchPlayerInput(activeDeathmatch, { firePressed: true });
      if (code === 'KeyG' || code === 'KeyK') setDeathmatchPlayerInput(activeDeathmatch, { grapplePressed: true });
      if (code === 'KeyE') setDeathmatchPlayerInput(activeDeathmatch, { interactPressed: true });
      if (code === 'KeyQ') setDeathmatchPlayerInput(activeDeathmatch, { dropWeapon: true });
    }
  }
});

window.addEventListener('keyup', (e) => {
  dmKeysDown.delete(e.code);
});

document.addEventListener('pointerlockchange', () => {
  if (isDeathmatchPlayerActive()) {
    syncDeathmatchPlayerHud(null);
  }
});

document.addEventListener('mousemove', (e) => {
  if (!isDeathmatchPlayerActive()) return;
  if (document.pointerLockElement === renderer.domElement) {
    dmProgrammaticInputOverride = false;
    dmPlayerYaw -= e.movementX * 0.0024;
    while (dmPlayerYaw > Math.PI) dmPlayerYaw -= Math.PI * 2;
    while (dmPlayerYaw < -Math.PI) dmPlayerYaw += Math.PI * 2;
    dmPlayerPitch = Math.max(-0.45, Math.min(0.52, dmPlayerPitch - e.movementY * 0.0020));
  }
});

// Mobile / Touch virtual stick & action buttons for Deathmatch player control
if (_dmTouchStickEl) {
  const updateTouchStick = (clientX, clientY) => {
    const rect = _dmTouchStickEl.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.42;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > maxR && len > 1e-4) {
      dx = (dx / len) * maxR;
      dy = (dy / len) * maxR;
    }
    dmProgrammaticInputOverride = false;
    dmPlayerTouchMoveR = Math.max(-1, Math.min(1, dx / maxR));
    dmPlayerTouchMoveF = Math.max(-1, Math.min(1, -dy / maxR));
    if (_dmTouchKnobEl) {
      _dmTouchKnobEl.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))`;
    }
  };
  _dmTouchStickEl.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    audio.unlock();
    dmTouchStickPointerId = e.pointerId;
    try { _dmTouchStickEl.setPointerCapture(e.pointerId); } catch {}
    updateTouchStick(e.clientX, e.clientY);
  });
  _dmTouchStickEl.addEventListener('pointermove', (e) => {
    if (e.pointerId !== dmTouchStickPointerId) return;
    e.stopPropagation();
    updateTouchStick(e.clientX, e.clientY);
  });
  const endTouchStick = (e) => {
    if (e.pointerId !== dmTouchStickPointerId) return;
    dmTouchStickPointerId = null;
    dmPlayerTouchMoveF = 0;
    dmPlayerTouchMoveR = 0;
    if (_dmTouchKnobEl) _dmTouchKnobEl.style.transform = 'translate(-50%, -50%)';
  };
  _dmTouchStickEl.addEventListener('pointerup', endTouchStick);
  _dmTouchStickEl.addEventListener('pointercancel', endTouchStick);
}

const _touchFireBtn = document.getElementById('btn-touch-fire');
if (_touchFireBtn) {
  _touchFireBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    audio.unlock();
    if (!isDeathmatchPlayerActive()) return;
    dmProgrammaticInputOverride = false;
    dmPlayerTouchFire = true;
    setDeathmatchPlayerInput(activeDeathmatch, { firePressed: true });
  });
  const endTouchFire = () => { dmPlayerTouchFire = false; };
  _touchFireBtn.addEventListener('pointerup', endTouchFire);
  _touchFireBtn.addEventListener('pointercancel', endTouchFire);
  _touchFireBtn.addEventListener('pointerleave', endTouchFire);
}
document.getElementById('btn-touch-grapple')?.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  audio.unlock();
  if (!isDeathmatchPlayerActive()) return;
  dmProgrammaticInputOverride = false;
  setDeathmatchPlayerInput(activeDeathmatch, { grapplePressed: true });
});
document.getElementById('btn-touch-jump')?.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  audio.unlock();
  if (!isDeathmatchPlayerActive()) return;
  dmProgrammaticInputOverride = false;
  setDeathmatchPlayerInput(activeDeathmatch, { jump: true });
});
document.getElementById('btn-touch-interact')?.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  audio.unlock();
  if (!isDeathmatchPlayerActive()) return;
  dmProgrammaticInputOverride = false;
  setDeathmatchPlayerInput(activeDeathmatch, { interactPressed: true });
});

function applyToolAtPointer(clientX, clientY, dtScale = 1.0, isInitialClick = false) {
  if (isDeathmatchPlayerActive()) return;
  if (tool === 'orbit') return;
  if (tool === 'tornado') {
    const hitPt = raycastTornadoPoint(clientX, clientY);
    if (!hitPt) return;
    if (isInitialClick) {
      draggedTornado = spawnTornadoAt(hitPt.x, hitPt.z);
    } else if (draggedTornado && draggedTornado.active) {
      draggedTornado.targetX = Math.max(ARENA_BOUNDS.minX, Math.min(ARENA_BOUNDS.maxX, hitPt.x));
      draggedTornado.targetZ = Math.max(ARENA_BOUNDS.minZ, Math.min(ARENA_BOUNDS.maxZ, hitPt.z));
    }
    return;
  }
  if (tool === 'meteor') {
    if (!isInitialClick) return;
    const hitPt = raycastTornadoPoint(clientX, clientY);
    if (!hitPt) return;
    spawnMeteorAt(hitPt.x, hitPt.z, hitPt.y);
    return;
  }
  const rect = cachedCanvasRect;
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  if (tool === 'ignite') {
    // Raycast targeted interactive geometry (skips sky, particles, trees, lamps, water)
    const hits = raycaster.intersectObjects(getRaycastTargets(), true)
      .filter((h) => isObjectVisible(h.object) && !h.object.userData.noRaycast);
    if (hits.length > 0) {
      const hit = hits[0];
      const item = hit.object.userData.flammableItem;
      const townObjId = hit.object.userData.townObjectId;
      if (item && !item.shattered && item.wetness < 0.55) {
        item.burning = true;
        item.temp = Math.max(item.temp, 360);
      } else if (townObjId && igniteTownObject(filipinoTownState, townObjId, 410)) {
        const pt = hit.point;
        for (let k = 0; k < 5; k++) {
          spawnParticle('fire', pt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.1, (Math.random() - 0.5) * 0.3)), new THREE.Vector3((Math.random() - 0.5) * 0.9, 1.4 + Math.random() * 1.4, (Math.random() - 0.5) * 0.9), 0, 0.58, 1.15, -1);
        }
        if (gameMode === GAME_MODES.DEATHMATCH && activeDeathmatch) {
          const gy = getSupportingFloorY(pt.x, pt.y + 0.4, pt.z);
          spawnDeathmatchFire(activeDeathmatch, pt.x, gy, pt.z, { radius: 2.0, intensity: 1.2, ttl: 12.0 });
        }
      } else if (gameMode === GAME_MODES.DEATHMATCH && activeDeathmatch) {
        // In Deathmatch mode, Ignite spawns real damaging ground fire pools & directly ignites nearby fighters!
        const pt = hit.point;
        const gy = getSupportingFloorY(pt.x, pt.y + 0.4, pt.z);
        spawnDeathmatchFire(activeDeathmatch, pt.x, gy, pt.z, { radius: 2.0, intensity: 1.2, ttl: 12.0 });
        for (let fi = 0; fi < activeDeathmatch.fighters.length; fi++) {
          const f = activeDeathmatch.fighters[fi];
          if (!f || f.state === 'ko') continue;
          if (Math.hypot(f.x - pt.x, f.z - pt.z) < 2.1 && Math.abs(f.y - gy) < 1.8) {
            f.burnTimer = Math.max(f.burnTimer, 4.8);
          }
        }
      }
    }
  } else if (tool === 'breach') {
    const hits = raycaster.intersectObjects(getRaycastTargets(), true)
      .filter((h) => isObjectVisible(h.object) && !h.object.userData.noRaycast && (
        (h.object.userData.structuralBlock && !h.object.userData.structuralBlock.destroyed) ||
        (h.object.userData.windowObj && !h.object.userData.windowObj.broken) ||
        (h.object.userData.flammableItem && !h.object.userData.flammableItem.shattered) ||
        (h.object.userData.townObjectId && !filipinoTownState.byId.get(h.object.userData.townObjectId)?.destroyed)
      ));
    if (hits.length > 0) {
      const hit = hits[0];
      const winObj = hit.object.userData.windowObj;
      const flamItem = hit.object.userData.flammableItem;
      const block = hit.object.userData.structuralBlock;
      const townObjId = hit.object.userData.townObjectId;
      const townPartId = hit.object.userData.townPartId;

      if (townObjId) {
        if (townPartId) {
          applyTownPartDamage(townObjId, townPartId, 0.42 * dtScale, {
            reason: 'breach',
            impactPoint: hit.point,
            impactDir: raycaster.ray.direction
          });
        } else {
          applyTownObjectDamage(townObjId, 0.35 * dtScale, {
            reason: 'breach',
            impactPoint: hit.point,
            impactDir: raycaster.ray.direction
          });
        }
      } else if (winObj && !winObj.broken) {
        shatterWindow(winObj, raycaster.ray.direction.clone().normalize(), 'breach');
        addCameraShake(0.16);
      } else if (flamItem && !flamItem.shattered) {
        const hitDir = raycaster.ray.direction.clone().normalize();
        if (flamItem.explosive && !flamItem.ruptured) {
          flamItem.ruptured = true;
          triggerSolventExplosion(flamItem, hit.point);
        } else if (flamItem.shatterType === 'ceramic' || flamItem.shatterType === 'electronics') {
          shatterFurnitureItem(flamItem, hit.point, hitDir);
          addCameraShake(0.14);
        } else {
          flamItem.integrity = Math.max(0, (flamItem.integrity ?? 1.0) - 0.38 * dtScale);
          if (flamItem.isHanging && !flamItem.fallen) {
            flamItem.swingVel += hitDir.x * 4.5;
            flamItem.swingVelX += hitDir.z * 4.5;
          } else if (!flamItem.fallen && !flamItem.isStructural) {
            flamItem.fallen = true;
          }
          physics.applyDirectionalImpulse(hit.point, hitDir, 1.4, 1.35 * dtScale);
          if (flamItem.integrity <= 0 && !flamItem.isStructural) {
            shatterFurnitureItem(flamItem, hit.point, hitDir);
            addCameraShake(0.18);
          } else if (Math.random() < 0.75) {
            if (flamItem.materialType === 'wood') {
              spawnTimberSplinters(hit.point, 2, 0.3, 0x7c5332, hitDir, 0.8);
              audio.playWoodSnap();
            } else {
              spawnRubbleChunks(hit.point, 0x64748b, 2, 0.3, 1.4, flamItem.materialType ?? 'default');
              audio.playDebrisImpact(0.45, flamItem.materialType ?? 'default');
            }
            spawnDustBurst(hit.point, flamItem.floor, 2, 0.45, 0.9);
          }
        }
      } else if (block && !block.destroyed) {
        const fractured = damageBlock(block, 0.35 * dtScale);
        if (fractured) {
          spawnBlockFracture(block, hit.point, raycaster.ray.direction, 'breach');
          physics.applyImpulseAtPoint(hit.point, 3.0, 2.1, 0.42);
          addCameraShake(0.28);
          audio.playImpactCrunch();
          // Breaching an exterior wall into an oxygen-starved hot compartment triggers a backdraft shockwave
          const blockHouse = getHouseByIndex(block.houseIndex ?? 0);
          if (block.isLoadBearing && blockHouse.floorTemps[block.floor] > 320 && blockHouse.floorO2[block.floor] < 0.175) {
            let outDir;
            if (block.wallSide === 'right' || (block.origPos && (block.origPos.x - blockHouse.offsetX) > 3.5)) {
              outDir = new THREE.Vector3(1, 0.15, 0);
            } else if (block.wallSide === 'left' || (block.origPos && (block.origPos.x - blockHouse.offsetX) < -3.5)) {
              outDir = new THREE.Vector3(-1, 0.15, 0);
            } else if (block.wallSide === 'front' || (block.origPos && (block.origPos.z - blockHouse.offsetZ) > 2.5)) {
              outDir = new THREE.Vector3(0, 0.15, 1);
            } else {
              outDir = new THREE.Vector3(0, 0.15, -1);
            }
            triggerBackdraftShockwave(hit.point, block.floor, outDir, blockHouse.index);
          }
        } else {
          // Geo-Mod localized hole-punching: carve a real breach hole & arch inside the wall once damaged past 32%
          if (!block.isSlab && !block.carvedHole && block.integrity <= 0.68 && block.integrity > 0) {
            carveWallBreachHole(block, hit.point, raycaster.ray.direction);
          } else {
            // Progressive stress feedback: panel tilts/jitters, cracks deepen, and plaster/masonry chips off
            const dmg = 1.0 - block.integrity;
            if (!block.isSlab && block.origPos && !block.carvedHole) {
              block.mesh.rotation.z = (Math.random() - 0.5) * 0.05 * dmg;
              block.mesh.rotation.x = (Math.random() - 0.5) * 0.04 * dmg;
              block.mesh.position.x = block.origPos.x + (Math.random() - 0.5) * 0.04 * dmg;
            }
            if (Math.random() < 0.72) {
              spawnRubbleChunks(hit.point, block.color, 3, 0.36, 1.95, 'masonry');
              spawnDustBurst(hit.point, block.floor, 3, 0.52, 1.0);
              audio.playImpactCrunch();
              addCameraShake(0.08);
            }
          }
        }
      }
    }
  } else if (tool === 'water') {
    const hits = raycaster.intersectObjects(getRaycastTargets(), true)
      .filter((h) => isObjectVisible(h.object) && !h.object.userData.noRaycast);
    if (hits.length > 0) {
      const hit = hits[0];
      const pt = hit.point;
      const f = Math.max(0, Math.min(2, Math.floor(pt.y / FLOOR_HEIGHT)));
      const hitHouse = getHouseAt(pt.x, pt.z)
        ?? (hit.object.userData.structuralBlock ? houses[hit.object.userData.structuralBlock.houseIndex] : null)
        ?? (hit.object.userData.windowObj ? houses[hit.object.userData.windowObj.houseIndex] : null)
        ?? (hit.object.userData.flammableItem ? houses[hit.object.userData.flammableItem.houseIndex] : null);
      // Detect spraying the outer exterior face of a closed wall vs inside a room
      const hitExteriorWallFace = Boolean(
        hitHouse &&
        hit.object.userData.structuralBlock &&
        !hit.object.userData.structuralBlock.isSlab &&
        (Math.abs(pt.x - hitHouse.offsetX) > 4.06 || Math.abs(pt.z - hitHouse.offsetZ) > 2.86)
      );
      const targetHouse = hitExteriorWallFace ? null : hitHouse;
      const targetHouseIdx = targetHouse ? targetHouse.index : -1;
      // Progressive hose pressure: quick taps make small puddles, holding ramps up to flood floors
      const pressureNorm = Math.min(1.0, hoseHoldTime / 2.2);
      const pressureBoost = 1.0 + Math.min(28.0, hoseHoldTime * hoseHoldTime * 1.6);

      // Arcing continuous pressurized water hose stream from nozzle toward target point
      const nozzle = camera.position.clone().add(new THREE.Vector3(0.45, -0.55, 0).applyQuaternion(camera.quaternion));
      updateHoseStreamMesh(nozzle, pt, simTime, pressureNorm);

      // Horizontal jet direction pushes water waves realistically away from the hose nozzle
      const toTarget = pt.clone().sub(nozzle);
      const horizLen = Math.hypot(toTarget.x, toTarget.z) + 1e-4;
      const dirX = toTarget.x / horizLen;
      const dirZ = toTarget.z / horizLen;

      let outdoorSprayX = pt.x;
      let outdoorSprayZ = pt.z;
      if (targetHouse) {
        targetHouse.waterFloors[f].addWaterAt(pt.x, pt.z, 0.055 * dtScale * pressureBoost, {
          impulse: 0.55 + pressureNorm * 0.95,
          radius: 0.55 + pressureNorm * 0.25,
          dirX,
          dirZ
        });
      } else {
        // If spraying the outside face of a house wall or solid town building, run off along the exterior base
        if (hitExteriorWallFace && hitHouse) {
          const lx = pt.x - hitHouse.offsetX;
          const lz = pt.z - hitHouse.offsetZ;
          if (Math.abs(lx) > 4.06) outdoorSprayX = hitHouse.offsetX + Math.sign(lx) * 4.45;
          if (Math.abs(lz) > 2.86) outdoorSprayZ = hitHouse.offsetZ + Math.sign(lz) * 3.25;
        }
        const hitTownId = hit.object.userData.townObjectId;
        if (hitTownId) {
          const to = filipinoTownState.byId.get(hitTownId);
          if (to && !to.destroyed) {
            const wasBurning = to.burning;
            extinguishTownObject(filipinoTownState, to, 0.16 * dtScale);
            if (wasBurning && Math.random() < 0.45) {
              spawnParticle('steam', pt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.25, (Math.random() - 0.5) * 0.4)), new THREE.Vector3((Math.random() - 0.5) * 0.6, 1.5, (Math.random() - 0.5) * 0.6), 0, 0.72, 1.0, -1);
              audio.playSteamHiss();
            }
            if (to.physicsMode === 'dynamic_prop' && (to.density ?? 1.5) < 0.95 && pressureNorm > 0.35) {
              if (!to.uprooted) {
                releaseTownDynamicObject(
                  to,
                  new THREE.Vector3(dirX * (1.2 + pressureNorm * 2.2), 0.35, dirZ * (1.2 + pressureNorm * 2.2)),
                  new THREE.Vector3((Math.random() - 0.5) * 2.0, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 2.0)
                );
              }
            } else if (to.category === 'building' && to.solid) {
              const rx = pt.x - to.x;
              const rz = pt.z - to.z;
              if (Math.abs(rx) / Math.max(0.5, to.w) > Math.abs(rz) / Math.max(0.5, to.d)) {
                outdoorSprayX = to.x + Math.sign(rx || 1) * (to.w * 0.5 + 0.42);
              } else {
                outdoorSprayZ = to.z + Math.sign(rz || 1) * (to.d * 0.5 + 0.42);
              }
            }
          }
        }
        outdoorWater.addWaterAt(outdoorSprayX, outdoorSprayZ, 0.085 * dtScale * pressureBoost, {
          impulse: 0.65 + pressureNorm * 1.0,
          radius: 0.85 + pressureNorm * 0.45,
          dirX,
          dirZ
        });
      }
      physics.applyDirectionalImpulse(pt, toTarget, 1.65, (0.42 + pressureNorm * 0.85) * dtScale);

      // Direct hot-gas-layer cooling when water mist vaporizes in a superheated room
      if (targetHouse && targetHouse.floorTemps[f] > 110) {
        const cooled = coolCompartmentGas(targetHouse.floorTemps, f, 0.22 * dtScale * (0.6 + pressureNorm * 0.6));
        if (cooled > 0.5 && Math.random() < 0.45) {
          spawnParticle(
            'steam',
            pt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.35, (Math.random() - 0.5) * 0.5)),
            new THREE.Vector3((Math.random() - 0.5) * 0.7, 1.55, (Math.random() - 0.5) * 0.7),
            f,
            0.72,
            1.0,
            targetHouseIdx
          );
        }
      }

      // High-velocity streaked jet droplets shearing off the stream
      const flightTime = 0.24;
      const streamVel = new THREE.Vector3(
        toTarget.x / flightTime + (Math.random() - 0.5) * 0.9,
        toTarget.y / flightTime + 0.5 * 9.8 * flightTime,
        toTarget.z / flightTime + (Math.random() - 0.5) * 0.9
      );
      for (let i = 0; i < 2; i++) {
        const frac = 0.15 + Math.random() * 0.65;
        spawnParticle(
          'water',
          nozzle.clone().lerp(pt, frac).add(new THREE.Vector3((Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08)),
          streamVel.clone().multiplyScalar(0.85 + Math.random() * 0.25),
          f,
          0.16 + pressureNorm * 0.06,
          1.0,
          targetHouseIdx
        );
      }

      // Realistic splash crown droplets rebounding off impact surface
      const splashCount = 3 + (pressureNorm > 0.45 ? 1 : 0);
      for (let i = 0; i < splashCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const radialSpd = 0.85 + Math.random() * (1.7 + pressureNorm * 1.1);
        spawnParticle(
          'water',
          pt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.22, 0.08 + Math.random() * 0.12, (Math.random() - 0.5) * 0.22)),
          new THREE.Vector3(
            Math.cos(ang) * radialSpd + dirX * 0.45,
            1.4 + Math.random() * (1.6 + pressureNorm * 0.9),
            Math.sin(ang) * radialSpd + dirZ * 0.45
          ),
          f,
          0.18 + Math.random() * 0.08,
          1.0,
          targetHouseIdx
        );
      }

      // Fine aerated spray mist cloud at impact point
      if (Math.random() < 0.55) {
        spawnParticle(
          'mist',
          pt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.28, 0.12, (Math.random() - 0.5) * 0.28)),
          new THREE.Vector3((Math.random() - 0.5) * 1.1, 0.55 + Math.random() * 0.5, (Math.random() - 0.5) * 1.1),
          f,
          0.42 + pressureNorm * 0.22,
          0.75 + pressureNorm * 0.35,
          targetHouseIdx
        );
      }

      // Expanding surface ripple ring where the hose strikes floor or outdoor water
      if (targetHouse && Math.random() < 0.35 && pt.y < f * FLOOR_HEIGHT + 0.55) {
        const wd = targetHouse.waterFloors[f].getDepthAt(pt.x, pt.z);
        spawnParticle(
          'ripple',
          new THREE.Vector3(pt.x, f * FLOOR_HEIGHT + wd + 0.015, pt.z),
          new THREE.Vector3(),
          f,
          0.48 + pressureNorm * 0.28,
          1.0,
          targetHouseIdx
        );
      } else if (!targetHouse && Math.random() < 0.38 && pt.y < 1.2) {
        const surfY = outdoorWater.getSurfaceYAt(outdoorSprayX, outdoorSprayZ);
        spawnParticle(
          'ripple',
          new THREE.Vector3(outdoorSprayX, surfY + 0.015, outdoorSprayZ),
          new THREE.Vector3(),
          -1,
          0.62 + pressureNorm * 0.34,
          1.0,
          -1
        );
      }

      const targetFlammables = targetHouse ? targetHouse.flammables : flammables;
      for (const item of targetFlammables) {
        if (item.shattered) continue;
        if (item.floor === f && item.group.position.distanceTo(pt) < 1.65) {
          item.wetness = Math.min(1.0, item.wetness + 0.09 * dtScale);
          if (item.isHanging && !item.fallen) {
            const jetForce = (1.9 + pressureNorm * 1.6) * dtScale;
            item.swingVel += dirX * jetForce;
            item.swingVelX += dirZ * jetForce;
          } else if (
            !item.fallen &&
            pressureNorm > 0.25 &&
            item.group.position.distanceTo(pt) < 1.15 &&
            /Chair|Magazines|Mug|Boxes|Basket|Beanbag|Tool|Lamp|Plant/i.test(item.name)
          ) {
            item.fallen = true;
          }
          if (item.burning || item.temp > 120) {
            const waterKg = (0.14 + pressureNorm * 0.14) * dtScale;
            suppressItemWithWater({
              item,
              waterKg,
              floorTemps: targetHouse ? targetHouse.floorTemps : null,
              floorO2: targetHouse ? targetHouse.floorO2 : null
            });
            audio.playSteamHiss();
            spawnParticle(
              'steam',
              pt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.2, (Math.random() - 0.5) * 0.4)),
              new THREE.Vector3((Math.random() - 0.5) * 0.6, 1.5, (Math.random() - 0.5) * 0.6),
              f,
              0.65,
              1.0,
              item.houseIndex
            );
          }
        }
      }
    } else {
      hoseStreamMesh.visible = false;
    }
  }
}

renderer.domElement.addEventListener('contextmenu', (e) => {
  if (isDeathmatchPlayerActive()) {
    e.preventDefault();
  }
});

renderer.domElement.addEventListener('pointerdown', (e) => {
  audio.unlock();
  if (isDeathmatchPlayerActive()) {
    dmProgrammaticInputOverride = false;
    controls.enabled = false;
    if (e.pointerType === 'touch') {
      dmTouchLookPointerId = e.pointerId;
      dmTouchLookLastX = e.clientX;
      dmTouchLookLastY = e.clientY;
      try { renderer.domElement.setPointerCapture(e.pointerId); } catch {}
      return;
    }
    if (document.pointerLockElement !== renderer.domElement && renderer.domElement.requestPointerLock) {
      try {
        const res = renderer.domElement.requestPointerLock();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {}
    }
    dmMouseDragLook = true;
    dmMouseDragLastX = e.clientX;
    dmMouseDragLastY = e.clientY;
    if (e.button === 0) {
      dmPlayerMouseFire = true;
      setDeathmatchPlayerInput(activeDeathmatch, { firePressed: true });
    } else if (e.button === 2) {
      dmPlayerMouseGrapple = true;
      setDeathmatchPlayerInput(activeDeathmatch, { grapplePressed: true });
    }
    return;
  }
  activePointers.add(e.pointerId);
  lastPointerClientX = e.clientX;
  lastPointerClientY = e.clientY;
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch {}
  if (activePointers.size >= 2) {
    controls.enabled = true;
    isPointerDown = false;
    if (draggedTornado) {
      draggedTornado.targetX = null;
      draggedTornado.targetZ = null;
      draggedTornado = null;
    }
  } else {
    controls.enabled = (tool === 'orbit');
    isPointerDown = true;
    applyToolAtPointer(lastPointerClientX, lastPointerClientY, 1.0, true);
  }
});

renderer.domElement.addEventListener('pointermove', (e) => {
  lastPointerClientX = e.clientX;
  lastPointerClientY = e.clientY;
  if (isDeathmatchPlayerActive()) {
    if (e.pointerType === 'touch' && e.pointerId === dmTouchLookPointerId) {
      dmProgrammaticInputOverride = false;
      const dx = e.clientX - dmTouchLookLastX;
      const dy = e.clientY - dmTouchLookLastY;
      dmTouchLookLastX = e.clientX;
      dmTouchLookLastY = e.clientY;
      dmPlayerYaw -= dx * 0.0055;
      while (dmPlayerYaw > Math.PI) dmPlayerYaw -= Math.PI * 2;
      while (dmPlayerYaw < -Math.PI) dmPlayerYaw += Math.PI * 2;
      dmPlayerPitch = Math.max(-0.45, Math.min(0.52, dmPlayerPitch - dy * 0.0042));
      return;
    }
    if (dmMouseDragLook && document.pointerLockElement !== renderer.domElement) {
      dmProgrammaticInputOverride = false;
      const dx = e.clientX - dmMouseDragLastX;
      const dy = e.clientY - dmMouseDragLastY;
      dmMouseDragLastX = e.clientX;
      dmMouseDragLastY = e.clientY;
      dmPlayerYaw -= dx * 0.0038;
      while (dmPlayerYaw > Math.PI) dmPlayerYaw -= Math.PI * 2;
      while (dmPlayerYaw < -Math.PI) dmPlayerYaw += Math.PI * 2;
      dmPlayerPitch = Math.max(-0.45, Math.min(0.52, dmPlayerPitch - dy * 0.0030));
    }
  }
});

const clearPointer = (e) => {
  if (e.pointerId === dmTouchLookPointerId) {
    dmTouchLookPointerId = null;
  }
  if (e.button === 0) dmPlayerMouseFire = false;
  if (e.button === 2) dmPlayerMouseGrapple = false;
  dmMouseDragLook = false;
  activePointers.delete(e.pointerId);
  try { renderer.domElement.releasePointerCapture(e.pointerId); } catch {}
  if (activePointers.size === 0) {
    isPointerDown = false;
    hoseHoldTime = 0;
    if (draggedTornado) {
      draggedTornado.targetX = null;
      draggedTornado.targetZ = null;
      draggedTornado = null;
    }
    controls.enabled = !isDeathmatchPlayerActive() && (tool === 'orbit');
  }
};
renderer.domElement.addEventListener('pointerup', clearPointer);
renderer.domElement.addEventListener('pointercancel', clearPointer);
window.addEventListener('blur', () => {
  resetDeathmatchPlayerInputDevices();
  activePointers.clear();
  isPointerDown = false;
  hoseHoldTime = 0;
  if (draggedTornado) {
    draggedTornado.targetX = null;
    draggedTornado.targetZ = null;
    draggedTornado = null;
  }
  controls.enabled = !isDeathmatchPlayerActive() && (tool === 'orbit');
});

// Smooth, Continuous 3-Phase Thermal De-Morphing in object-floor space
// Skips cooled settled charred items completely and throttles computeVertexNormals for smooth FPS
function deformBurningMesh(item, targetChar, elapsed, dt, isHot) {
  const prevSmooth = item._smoothChar ?? 0;
  const nextSmooth = prevSmooth + (targetChar - prevSmooth) * Math.min(1, dt * 5.0);
  item._smoothChar = nextSmooth;
  const t = Math.min(1, Math.max(0, nextSmooth));
  const charChanged = Math.abs(t - (item.lastDeformChar ?? 0)) > 0.002;
  if (!isHot && !charChanged) return;
  if (t <= 0.002 && !isHot) return;

  item.lastDeformChar = t;
  const deformTick = (item.deformNormalTick = (item.deformNormalTick ?? 0) + 1);
  if (isHot && (deformTick % 3) !== 0 && !charChanged) return;
  const recomputeNormals = !isHot || (deformTick % 6) === 0;

  const swell = Math.sin(Math.min(1, t * 2.2) * Math.PI) * 0.045;
  const soften = t * t * (3 - 2 * t);
  const collapse = Math.max(0, (t - 0.35) / 0.65);
  const liveBubble = isHot ? Math.min(1, 0.3 + t) : 0;

  item.group.traverse((child) => {
    if (!child.isMesh || !child.geometry.userData.origPos) return;
    const orig = child.geometry.userData.origPos;
    const pos = child.geometry.attributes.position.array;
    const cy = child.position.y;
    const shrinkXZ = 1.0 - collapse * 0.28 + swell;
    const slumpY = 1.0 - soften * 0.22 - collapse * 0.38;

    for (let i = 0; i < pos.length; i += 3) {
      const ox = orig[i], oy = orig[i + 1], oz = orig[i + 2];
      const floorH = cy + oy;
      const blister = Math.sin(ox * 8.0 + floorH * 7.0 + oz * 6.0) * 0.024 * Math.min(1, t * 2.5);
      const pulse = liveBubble > 0
        ? Math.sin(elapsed * 5.2 + ox * 6.5 + floorH * 5.0 + oz * 6.5) * 0.01 * liveBubble
        : 0;
      const radialDist = Math.min(1.0, Math.sqrt(ox * ox + oz * oz));
      const midSag = (1.0 - radialDist * 0.65) * soften * 0.08 * Math.min(1.0, Math.max(0, floorH));
      const buckleX = Math.sin(floorH * 4.5 + oz * 3.8 + item.floor) * 0.06 * soften * Math.min(1.0, Math.max(0, floorH));
      const buckleZ = Math.cos(floorH * 4.2 + ox * 3.5) * 0.06 * soften * Math.min(1.0, Math.max(0, floorH));

      pos[i] = ox * shrinkXZ + buckleX + blister + pulse;
      if (item.isHanging) {
        pos[i + 1] = oy * (1.0 - collapse * 0.25) + pulse * 0.5;
      } else {
        const nextFloorH = Math.max(0.005, floorH * slumpY - midSag + pulse * 0.5);
        pos[i + 1] = nextFloorH - cy;
      }
      pos[i + 2] = oz * shrinkXZ + buckleZ + blister + pulse;
    }
    child.geometry.attributes.position.needsUpdate = true;
    if (recomputeNormals) child.geometry.computeVertexNormals();
  });

  if (!item.fallen && !item.isHanging) {
    const houseOffsetX = houses[item.houseIndex ?? 0]?.offsetX ?? 0;
    const tiltDir = ((item.group.position.x - houseOffsetX) >= 0 ? 1 : -1);
    item.group.rotation.z = tiltDir * collapse * 0.14;
    item.group.rotation.x = collapse * 0.07;
  }
}

function triggerBackdraftShockwave(winPos, floor, outwardDir = null, houseIndex = null) {
  const house = houseIndex != null ? houses[houseIndex] : (getHouseAt(winPos.x, winPos.z) ?? houses[0]);
  audio.playBackdraftBoom();
  addCameraShake(0.75);
  physics.applyImpulseAtPoint(winPos, 3.6, 2.5, 0.45);
  // Backdraft overpressure wave stresses & can fracture nearby weakened walls
  applyBlastLoadToBlocks({
    blocks: house.structuralBlocks,
    origin: winPos,
    radius: 3.4,
    peakPressure: 0.34,
    floor,
    onBlockDestroyed: (b, reason) => spawnBlockFracture(b, winPos, outwardDir, reason)
  });
  const out = outwardDir ? outwardDir.clone().normalize() : new THREE.Vector3(0, 0.2, -1);
  for (let i = 0; i < 18; i++) {
    const jetSpeed = 2.0 + Math.random() * 2.8;
    const outVel = new THREE.Vector3(
      out.x * jetSpeed + (Math.random() - 0.5) * 2.4,
      0.8 + Math.random() * 2.0,
      out.z * jetSpeed + (Math.random() - 0.5) * 1.8
    );
    spawnParticle(
      i % 3 === 0 ? 'smoke' : 'fire',
      winPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.6, out.z * 0.15)),
      outVel,
      floor,
      i % 3 === 0 ? 1.2 : 1.0,
      1.4,
      house.index
    );
  }
  for (let i = 0; i < 12; i++) {
    spawnParticle(
      'spark',
      winPos.clone(),
      new THREE.Vector3(
        out.x * 2.6 + (Math.random() - 0.5) * 3.0,
        1.2 + Math.random() * 2.2,
        out.z * 2.6 + (Math.random() - 0.5) * 2.2
      ),
      floor,
      0.13,
      1.0,
      house.index
    );
  }
  spawnDustBurst(winPos, floor, 5, 0.9, 1.8);
  for (const item of house.flammables) {
    if (item.shattered) continue;
    if (item.floor === floor && item.group.position.distanceTo(winPos) < 3.0) {
      if (item.isHanging && !item.fallen) {
        item.swingVel += (Math.random() > 0.5 ? 1 : -1) * 4.5;
        item.swingVelX += (Math.random() - 0.5) * 3.8;
      } else if (!item.fallen && !item.name.startsWith('Stairs ') && /Chair|Magazines|Mug|Boxes|Plant|Basket|Beanbag|Tool|Lamp/i.test(item.name)) {
        item.fallen = true;
      }
    }
  }
}

function hasCeilingAbove(x, floor, z, houseIndex = null) {
  const house = houseIndex != null ? houses[houseIndex] : getHouseAt(x, z);
  if (!house) return false;
  if (floor >= NUM_FLOORS - 1) {
    return Boolean(house.roofBlock && !house.roofBlock.destroyed);
  }
  return getSupportingFloorY(x, (floor + 1) * FLOOR_HEIGHT + 0.1, z) >= (floor + 1) * FLOOR_HEIGHT - 0.1;
}

const clock = new THREE.Clock();
let simTime = 0;
let waterSyncFrame = 0;

function syncWaterObstaclesAndEdges() {
  const outdoorActive = outdoorWater.grid.isActive();
  for (const house of houses) {
    house.breachedFloor0Edges.length = 0;
    for (let f = 0; f < NUM_FLOORS; f++) {
      const wf = house.waterFloors[f];
      const floorActive = wf.grid.isActive();
      if (!floorActive && !(f === 0 && outdoorActive)) continue;
      if (floorActive) {
        wf.clearObstacles();
        wf.clearOpenEdgeCells();
        // All 4 exterior walls contain water while intact; destroyed segments open their exact edge span for spilloff
        wf.setOpenEdges({ left: false, right: false, back: false, front: false });
      }

      for (const b of house.structuralBlocks) {
        if (b.floor !== f || !b.isLoadBearing || !b.origPos) continue;
        const bw = b.width ?? 1.8;
        const bd = b.depth ?? 0.2;
        const localX = b.origPos.x - house.offsetX;
        const localZ = b.origPos.z - house.offsetZ;
        if (localZ < -2.6) {
          // Destroyed back wall segment opens only that exact edge span for spilloff
          if (b.destroyed) {
            if (floorActive) {
              wf.setOpenEdgeRect(
                b.origPos.x - bw * 0.5,
                b.origPos.x + bw * 0.5,
                house.offsetZ - wf.depth * 0.5,
                house.offsetZ - wf.depth * 0.5 + wf.grid.dz * 1.5,
                true
              );
            }
            if (f === 0) {
              house.breachedFloor0Edges.push({
                wallSide: 'back',
                minX: b.origPos.x - bw * 0.5,
                maxX: b.origPos.x + bw * 0.5,
                minZ: house.offsetZ - 3.65,
                maxZ: house.offsetZ - 2.85,
                inwardX: 0,
                inwardZ: 1
              });
            }
          }
        } else if (localZ > 2.6) {
          // Destroyed front wall segment opens only that exact edge span for spilloff
          if (b.destroyed) {
            if (floorActive) {
              wf.setOpenEdgeRect(
                b.origPos.x - bw * 0.5,
                b.origPos.x + bw * 0.5,
                house.offsetZ + wf.depth * 0.5 - wf.grid.dz * 1.5,
                house.offsetZ + wf.depth * 0.5,
                true
              );
            }
            if (f === 0) {
              house.breachedFloor0Edges.push({
                wallSide: 'front',
                minX: b.origPos.x - bw * 0.5,
                maxX: b.origPos.x + bw * 0.5,
                minZ: house.offsetZ + 2.85,
                maxZ: house.offsetZ + 3.65,
                inwardX: 0,
                inwardZ: -1
              });
            }
          }
        } else if (localX > 3.7) {
          // Destroyed right wall segment opens only that exact edge span for spilloff
          if (b.destroyed) {
            if (floorActive) {
              wf.setOpenEdgeRect(
                house.offsetX + wf.width * 0.5 - wf.grid.dx * 1.5,
                house.offsetX + wf.width * 0.5,
                b.origPos.z - bd * 0.5,
                b.origPos.z + bd * 0.5,
                true
              );
            }
            if (f === 0) {
              house.breachedFloor0Edges.push({
                wallSide: 'right',
                minX: house.offsetX + 4.05,
                maxX: house.offsetX + 4.85,
                minZ: b.origPos.z - bd * 0.5,
                maxZ: b.origPos.z + bd * 0.5,
                inwardX: -1,
                inwardZ: 0
              });
            }
          }
        } else if (localX < -3.7) {
          // Destroyed left wall segment opens only that exact edge span for spilloff
          if (b.destroyed) {
            if (floorActive) {
              wf.setOpenEdgeRect(
                house.offsetX - wf.width * 0.5,
                house.offsetX - wf.width * 0.5 + wf.grid.dx * 1.5,
                b.origPos.z - bd * 0.5,
                b.origPos.z + bd * 0.5,
                true
              );
            }
            if (f === 0) {
              house.breachedFloor0Edges.push({
                wallSide: 'left',
                minX: house.offsetX - 4.85,
                maxX: house.offsetX - 4.05,
                minZ: b.origPos.z - bd * 0.5,
                maxZ: b.origPos.z + bd * 0.5,
                inwardX: 1,
                inwardZ: 0
              });
            }
          }
        } else if (!b.destroyed && floorActive) {
          // Interior partition wall blocks water flow until breached
          wf.setObstacleRect(
            b.origPos.x - bw * 0.5,
            b.origPos.x + bw * 0.5,
            b.origPos.z - bd * 0.5,
            b.origPos.z + bd * 0.5,
            true
          );
        }
      }

      // Broken ground-floor front entry door also allows water exchange between Floor 0 and outdoor yard
      if (f === 0) {
        for (const win of house.windows) {
          if (win.floor !== 0 || !win.broken || !win.isDoor) continue;
          const dw = win.width ?? 1.04;
          const wx = win.group.position.x;
          if (floorActive) {
            wf.setOpenEdgeRect(
              wx - dw * 0.5,
              wx + dw * 0.5,
              house.offsetZ + wf.depth * 0.5 - wf.grid.dz * 1.5,
              house.offsetZ + wf.depth * 0.5,
              true
            );
          }
          house.breachedFloor0Edges.push({
            wallSide: 'front',
            minX: wx - dw * 0.55,
            maxX: wx + dw * 0.55,
            minZ: house.offsetZ + 2.85,
            maxZ: house.offsetZ + 3.65,
            inwardX: 0,
            inwardZ: -1
          });
        }
      }

      if (!floorActive) continue;

      for (const item of house.flammables) {
        if (item.shattered || item.floor !== f || item.fallen || item.fuel < 0.32 || item.isHanging || item.isStructural) continue;
        // Only heavy solid-base furniture blocks floor water flow; light buoyant objects & open-legged tables let water flow beneath them
        if ((item.density ?? 1.15) < WATER_DENSITY) continue;
        if (!/Sofa|Bed|Bookshelf|Dresser|TV Console/i.test(item.name)) continue;
        if (!item.boundsSize || !item.boundsCenter) {
          const box = new THREE.Box3().setFromObject(item.group);
          item.boundsSize = new THREE.Vector3();
          item.boundsCenter = new THREE.Vector3();
          box.getSize(item.boundsSize);
          box.getCenter(item.boundsCenter);
        }
        wf.setObstacleRect(
          item.boundsCenter.x - item.boundsSize.x * 0.42,
          item.boundsCenter.x + item.boundsSize.x * 0.42,
          item.boundsCenter.z - item.boundsSize.z * 0.42,
          item.boundsCenter.z + item.boundsSize.z * 0.42,
          true
        );
      }
    }
  }
}

function stepTornadoes(dt, elapsed, extraAtmos = null) {
  let totalIntensity = 0;

  for (let i = activeTornadoes.length - 1; i >= 0; i--) {
    const torn = activeTornadoes[i];
    const alive = stepTornado(torn, dt);
    if (!alive) {
      if (draggedTornado === torn) draggedTornado = null;
      disposeTornadoVisual(torn);
      activeTornadoes.splice(i, 1);
      continue;
    }

    totalIntensity += torn.intensity;

    // Continuous proximity rumble shake while twister tears across the scene
    if (torn.intensity > 0.15) {
      addCameraShake(Math.min(0.24, torn.intensity * 0.16));
    }

    // 1. Structural wind-load damage (roof uplift, upper-wall shear, floor-slab tearing) & window blowout
    for (const house of houses) {
      // Quick coarse house bounds reject
      const houseDx = torn.x - house.offsetX;
      const houseDz = torn.z - house.offsetZ;
      const maxReach = torn.outerRadius + 6.5;
      if (houseDx * houseDx + houseDz * houseDz > maxReach * maxReach) continue;

      for (const win of house.windows) {
        if (win.broken) continue;
        if (shouldTornadoShatterWindow(torn, win.group.position)) {
          const outDir = win.outwardDir
            ? new THREE.Vector3(win.outwardDir.x, win.outwardDir.y + 0.35, win.outwardDir.z).normalize()
            : new THREE.Vector3(0, 0.35, -1).normalize();
          shatterWindow(win, outDir, 'blast');
        }
      }

      for (const b of house.structuralBlocks) {
        if (b.destroyed || b.collapsing) continue;
        const dmgRes = computeTornadoStructuralDamage({ tornado: torn, block: b, dt });
        if (!dmgRes.inRange || dmgRes.damage <= 0) continue;

        const bp = b.origPos ?? b.mesh.position;
        if (damageBlock(b, dmgRes.damage)) {
          const dir = dmgRes.windDir
            ? new THREE.Vector3(dmgRes.windDir.x, dmgRes.windDir.y, dmgRes.windDir.z)
            : new THREE.Vector3(0, 1, 0);
          spawnBlockFracture(b, bp, dir, 'tornado');
          physics.applyImpulseAtPoint(bp, 3.2, 2.2 * torn.intensity, 0.72);
          addCameraShake(Math.min(0.42, 0.24 + torn.intensity * 0.16));
          audio.playImpactCrunch();
        } else if (dmgRes.damage > 0.002) {
          // Visible high-wind shudder & plaster/shingle shedding before structural failure
          const shake = Math.min(0.06, (1.0 - b.integrity) * 0.045 + dmgRes.damage * 1.4);
          if (b.origPos) {
            b._tornadoShuddered = true;
            b.mesh.position.x = b.origPos.x + (Math.random() - 0.5) * shake;
            b.mesh.position.y = b.origPos.y + (b.isRoof ? Math.random() * shake * 0.9 : (Math.random() - 0.5) * shake * 0.5);
            b.mesh.rotation.z = (Math.random() - 0.5) * shake * 1.2;
          }
          if (Math.random() < Math.min(0.18, dmgRes.damage * 4.5)) {
            spawnDustBurst(bp, b.floor, 2, 0.55, 1.8);
          }
        }
      }

      // 2. Furniture uprooting, hanging-item whipping, Firenado ingestion & Waterspout quenching
      for (const item of house.flammables) {
        if (item.shattered) continue;
        const wind = computeTornadoWindAt(torn, item.group.position);
        if (!wind.inInfluence) continue;

        if (item.burning && item.fuel > 0) {
          torn.fireIntensity = Math.min(1.0, (torn.fireIntensity ?? 0) + dt * 1.4);
          house.floorO2[item.floor] = Math.min(0.21, house.floorO2[item.floor] + dt * 0.08);
        }

        // Waterspout synergy: ingested water mist actively wets & cools burning items in the funnel
        if ((torn.waterIntensity ?? 0) > 0.22 && wind.normDist < 0.65) {
          item.wetness = Math.min(1.0, item.wetness + dt * 0.48 * torn.waterIntensity);
          if (item.burning || item.temp > 130) {
            item.temp = Math.max(55, item.temp - dt * 145 * torn.waterIntensity);
            if (item.temp < 145) item.burning = false;
          }
        }

        if (item.isHanging && !item.fallen) {
          item.swingVel += wind.vx * 0.45 * dt;
          item.swingVelX += wind.vz * 0.45 * dt;
          if (wind.speed > 13.5 && torn.intensity > 0.35) {
            item.fallen = true;
            item._pendulumReleaseVel = new THREE.Vector3(wind.vx * 0.35, Math.max(2.0, wind.vy * 0.45), wind.vz * 0.35);
          }
        } else if (!item.fallen && !item.isStructural) {
          // Heavy furniture resists mild outer winds; eyewall winds rip everything loose
          const densityThresh = 9.0 + (item.density ?? 1.15) * 4.2;
          if (wind.speed > densityThresh) {
            item.fallen = true;
            if (item.fixedBodyId != null) {
              physics.removeFixedBody(item.fixedBodyId);
              item.fixedBodyId = null;
            }
          } else if (wind.speed > 4.5) {
            // Rattling/rocking before liftoff
            item.group.rotation.z = Math.sin(elapsed * 26 + item.group.id) * 0.04 * torn.intensity;
          }
        }

        // Firenado windborne embers can flash-ignite dry combustibles in the twister's path (even across houses!)
        if ((torn.fireIntensity ?? 0) > 0.35 && !item.burning && item.fuel > 0.2 && item.wetness < 0.35 && wind.normDist < 0.6) {
          item.temp += dt * 145 * torn.fireIntensity;
          if (item.temp >= (item.ignitionTemp ?? 260)) {
            item.burning = true;
          }
        }
      }

      // 3. Waterspout synergy: tornado stirs flooded floor water & draws water spray into the vortex
      for (let f = 0; f < NUM_FLOORS; f++) {
        const wf = house.waterFloors[f];
        if (!wf || !wf.grid.isActive() || wf.getTotalVolume() < 0.03) continue;
        const center = getFunnelCenterAtHeight(torn, f * FLOOR_HEIGHT + 0.15);
        const sample = wf.sampleSurfaceAt(center.x, center.z);
        if (sample && sample.depth > 0.015) {
          torn.waterIntensity = Math.min(1.0, (torn.waterIntensity ?? 0) + dt * 1.6);
          const ang = elapsed * 9.0 + f;
          wf.addSplashImpulse(
            center.x + Math.cos(ang) * 0.7,
            center.z + Math.sin(ang) * 0.7,
            0.55 * torn.intensity,
            1.4,
            -Math.sin(ang) * 2.6 * torn.intensity,
            Math.cos(ang) * 2.6 * torn.intensity
          );
          if (Math.random() < 0.65 * torn.intensity) {
            const pAng = Math.random() * Math.PI * 2;
            const pr = 0.4 + Math.random() * 1.6;
            spawnParticle(
              Math.random() < 0.55 ? 'water' : 'mist',
              new THREE.Vector3(center.x + Math.cos(pAng) * pr, f * FLOOR_HEIGHT + sample.depth + 0.15, center.z + Math.sin(pAng) * pr),
              new THREE.Vector3(-Math.sin(pAng) * 5.0, 4.5 + Math.random() * 4.0, Math.cos(pAng) * 5.0),
              f,
              0.42 + Math.random() * 0.35,
              0.9,
              house.index
            );
          }
        }
      }
    }

    // 1b. Tornado wind-load damage & roof uplift on destructible Filipino town buildings & street objects
    const townTornadoResults = applyTornadoToTown(filipinoTownState, torn, computeTornadoWindAt, dt);
    for (let ti = 0; ti < townTornadoResults.length; ti++) {
      const tr = townTornadoResults[ti];
      const wDir = tr.wind
        ? new THREE.Vector3(tr.wind.vx, Math.max(2.0, tr.wind.vy), tr.wind.vz).normalize()
        : new THREE.Vector3(0, 1, 0);
      handleTownDamageResult(tr, { reason: 'tornado', impactDir: wDir });
    }

    // Cross-disaster synergy: Tornado sweeping over an active outdoor Flash Flood spins up into a giant waterspout!
    if (activeFlashFlood && activeFlashFlood.active) {
      const floodSurf = computeFloodSurfaceAt(activeFlashFlood, torn.x, torn.z);
      if (floodSurf.active && floodSurf.depth > 0.15) {
        torn.waterIntensity = Math.min(1.0, (torn.waterIntensity ?? 0) + dt * 2.0);
        if (Math.random() < 0.75 * torn.intensity * MOBILE_FX_SCALE) {
          const pAng = Math.random() * Math.PI * 2;
          const pr = 0.6 + Math.random() * 2.0;
          spawnParticle(
            Math.random() < 0.55 ? 'water' : 'mist',
            new THREE.Vector3(torn.x + Math.cos(pAng) * pr, floodSurf.surfaceY + 0.15, torn.z + Math.sin(pAng) * pr),
            new THREE.Vector3(-Math.sin(pAng) * 6.0, 5.2 + Math.random() * 4.5, Math.cos(pAng) * 6.0),
            0,
            0.55 + Math.random() * 0.4,
            0.95
          );
        }
      }
    }

    // Outdoor shallow-water waterspout synergy: tornado stirs outdoor puddles/street floodwater into swirling spray
    if (outdoorWater.grid.isActive() && outdoorWater.getTotalVolume() > 0.04) {
      const outSample = outdoorWater.sampleSurfaceAt(torn.x, torn.z);
      if (outSample && outSample.depth > 0.015) {
        torn.waterIntensity = Math.min(1.0, (torn.waterIntensity ?? 0) + dt * 1.7);
        const ang = elapsed * 8.5;
        outdoorWater.addSplashImpulse(
          torn.x + Math.cos(ang) * 0.9,
          torn.z + Math.sin(ang) * 0.9,
          0.68 * torn.intensity,
          1.9,
          -Math.sin(ang) * 3.0 * torn.intensity,
          Math.cos(ang) * 3.0 * torn.intensity
        );
        if (Math.random() < 0.72 * torn.intensity * MOBILE_FX_SCALE) {
          const pAng = Math.random() * Math.PI * 2;
          const pr = 0.5 + Math.random() * 1.9;
          const surfY = outdoorWater.baseY + (outSample.bedY ?? 0) + outSample.depth;
          spawnParticle(
            Math.random() < 0.55 ? 'water' : 'mist',
            new THREE.Vector3(torn.x + Math.cos(pAng) * pr, surfY + 0.14, torn.z + Math.sin(pAng) * pr),
            new THREE.Vector3(-Math.sin(pAng) * 5.6, 4.8 + Math.random() * 4.2, Math.cos(pAng) * 5.6),
            0,
            0.48 + Math.random() * 0.36,
            0.92
          );
        }
      }
    }

    // 4. Continuous swirling ground dust skirt, debris chunks, and firenado flames/embers
    const dustSpawnProb = Math.min(0.95, torn.intensity * 0.92);
    if (Math.random() < dustSpawnProb) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 0.6 + Math.random() * 2.4;
      const spawnPos = new THREE.Vector3(
        torn.x + Math.cos(ang) * rad,
        0.18 + Math.random() * 1.2,
        torn.z + Math.sin(ang) * rad
      );
      const wind = computeTornadoWindAt(torn, spawnPos);
      spawnParticle(
        'dust',
        spawnPos,
        new THREE.Vector3(wind.vx * 0.38, Math.max(1.2, wind.vy * 0.35), wind.vz * 0.38),
        0,
        0.95 + Math.random() * 0.75,
        0.85 * torn.intensity
      );
    }

    // Occasional swirling debris chunks sucked up from the ground/structures
    if (Math.random() < 0.14 * torn.intensity && (rubbleChunks.length < MAX_RUBBLE - 20 || timberChunks.length < MAX_TIMBER - 20)) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 0.8 + Math.random() * 1.8;
      const spawnPos = new THREE.Vector3(torn.x + Math.cos(ang) * rad, 0.35, torn.z + Math.sin(ang) * rad);
      if (Math.random() < 0.5) {
        spawnTimberSplinters(spawnPos, 1, 0.35, 0x6b4423, null, 0.6);
      } else {
        spawnRubbleChunks(spawnPos, 0x64748b, 1, 0.35, 1.4, 'masonry');
      }
    }

    // Firenado flame tongues & glowing sparks climbing the vortex funnel
    if ((torn.fireIntensity ?? 0) > 0.12) {
      const fi = torn.fireIntensity * torn.intensity;
      if (Math.random() < Math.min(0.9, fi * 0.95)) {
        const h = Math.random() * torn.funnelHeight * 0.65;
        const c = getFunnelCenterAtHeight(torn, h);
        const ang = Math.random() * Math.PI * 2;
        const rad = c.coreRadius * (0.45 + Math.random() * 0.55);
        const fPos = new THREE.Vector3(c.x + Math.cos(ang) * rad, h + 0.3, c.z + Math.sin(ang) * rad);
        const w = computeTornadoWindAt(torn, fPos);
        spawnParticle(
          Math.random() < 0.65 ? 'fire' : 'spark',
          fPos,
          new THREE.Vector3(w.vx * 0.45, Math.max(2.5, w.vy * 0.42), w.vz * 0.45),
          Math.max(0, Math.min(NUM_FLOORS - 1, Math.floor(h / FLOOR_HEIGHT))),
          0.75 + fi * 0.6,
          1.25
        );
      }
    }
  }

  // 5. Dynamic Storm & Impact Atmosphere (darkened ominous sky + fog + lightning + meteor flash)
  const extraStorm = (extraAtmos?.floodIntensity ?? 0) * 0.62;
  const meteorFlash = extraAtmos?.meteorFlash ?? 0;
  const targetStorm = Math.min(1.0, totalIntensity + extraStorm);
  stormAtmosphere += (targetStorm - stormAtmosphere) * Math.min(1.0, dt * 1.8);

  if (targetStorm > 0.25) {
    nextLightningTimer -= dt;
    if (nextLightningTimer <= 0) {
      lightningFlash = 0.75 + Math.random() * 0.45;
      nextLightningTimer = 2.6 + Math.random() * 4.2;
      audio.playThunder(Math.min(1.0, targetStorm));
    }
  }
  lightningFlash = Math.max(0, lightningFlash - dt * 4.2);

  _scratchBgColor.copy(_calmBgColor).lerp(_stormBgColor, stormAtmosphere);
  if (lightningFlash > 0.01) {
    _scratchBgColor.lerp(_lightningBgColor, Math.min(0.65, lightningFlash * 0.55));
  }
  if (meteorFlash > 0.01) {
    _scratchBgColor.r = Math.min(1.0, _scratchBgColor.r + meteorFlash * 0.65);
    _scratchBgColor.g = Math.min(1.0, _scratchBgColor.g + meteorFlash * 0.36);
    _scratchBgColor.b = Math.min(1.0, _scratchBgColor.b + meteorFlash * 0.14);
  }
  scene.background.copy(_scratchBgColor);
  if (scene.fog) {
    scene.fog.color.copy(_scratchBgColor);
    scene.fog.density = 0.0028 + stormAtmosphere * 0.0052;
  }
  keyLight.intensity = _baseKeyIntensity * (1.0 - stormAtmosphere * 0.32) + lightningFlash * 0.9 + meteorFlash * 1.8;
  rimLight.intensity = _baseRimIntensity * (1.0 + stormAtmosphere * 0.25) + lightningFlash * 2.2 + meteorFlash * 1.5;
  rimLight.color.copy(_calmRimColor).lerp(_lightningRimColor, Math.min(1.0, lightningFlash));

  for (let i = 0; i < activeTornadoes.length; i++) {
    updateTornadoVisual(activeTornadoes[i], elapsed, lightningFlash);
  }

  // Update single pre-allocated tornado storm PointLight (zero shader recompilation!)
  if (activeTornadoes.length > 0) {
    let lead = activeTornadoes[0];
    for (let i = 1; i < activeTornadoes.length; i++) {
      if ((activeTornadoes[i].fireIntensity ?? 0) > (lead.fireIntensity ?? 0)) lead = activeTornadoes[i];
    }
    const fireGlow = Math.min(1.0, lead.fireIntensity ?? 0);
    if (lightningFlash > 0.08) {
      const topCenter = getFunnelCenterAtHeight(lead, lead.funnelHeight);
      tornadoStormLight.color.setHex(0xc8e4ff);
      tornadoStormLight.intensity = lightningFlash * 18.0;
      tornadoStormLight.position.set(topCenter.x, 9.5, topCenter.z);
    } else if (fireGlow > 0.05) {
      tornadoStormLight.color.setHex(0xff5a14);
      tornadoStormLight.intensity = fireGlow * lead.intensity * (5.2 + Math.sin(elapsed * 16.0) * 1.4);
      tornadoStormLight.position.set(lead.x, 4.2, lead.z);
    } else {
      tornadoStormLight.intensity = 0;
    }
  } else {
    tornadoStormLight.intensity = 0;
    // Restore any blocks shuddered by a recently dissipated tornado
    for (const b of structuralBlocks) {
      if (b._tornadoShuddered) {
        b._tornadoShuddered = false;
        if (!b.destroyed && b.origPos && (b.sagAmount ?? 0) <= 0.01 && (!activeEarthquake || !activeEarthquake.active)) {
          b.mesh.position.copy(b.origPos);
          b.mesh.rotation.set(0, 0, 0);
        }
      }
    }
  }

  // Update atmospheric sky dome uniforms
  skyDomeMat.uniforms.uTime.value = elapsed;
  skyDomeMat.uniforms.uStormDarken.value = stormAtmosphere;
  skyDomeMat.uniforms.uLightning.value = Math.min(1.0, lightningFlash + meteorFlash);

  return totalIntensity;
}

function stepFlashFloodDisaster(dt, elapsed) {
  if (!activeFlashFlood || !activeFlashFlood.active) {
    if (floodWaveMesh.visible) clearFlashFlood();
    return 0;
  }

  const alive = stepFlashFlood(activeFlashFlood, dt);
  if (!alive) {
    clearFlashFlood();
    return 0;
  }

  const flood = activeFlashFlood;
  floodWaveMesh.visible = true;
  floodWaveMat.uniforms.uTime.value = elapsed;
  floodWaveMat.uniforms.uIntensity.value = flood.intensity;
  floodWaveMat.uniforms.uWaveFrontX.value = flood.waveFrontX;
  floodWaveMat.uniforms.uDirection.value = flood.direction;
  floodWaveMat.uniforms.uPeakDepth.value = flood.peakDepth;
  floodWaveMat.uniforms.uBoreCrest.value = flood.boreCrestHeight;

  if (flood.phase === 'surge') {
    addCameraShake(Math.min(0.26, flood.intensity * 0.18));
  }

  // Feed physical outdoor shallow-water sheet behind the surging bore so real waves, puddles & wet streets persist
  if (flood.phase !== 'recede' && flood.intensity > 0.12) {
    const outHalfW = outdoorWater.width * 0.5;
    const outMinX = outdoorWater.offsetX - outHalfW + 1.0;
    const outMaxX = outdoorWater.offsetX + outHalfW - 1.0;
    const reachedMinX = flood.direction > 0 ? outMinX : Math.max(outMinX, flood.waveFrontX);
    const reachedMaxX = flood.direction > 0 ? Math.min(outMaxX, flood.waveFrontX) : outMaxX;
    if (reachedMaxX > reachedMinX + 0.5) {
      const seedSamples = isMobileDevice ? 5 : 8;
      const targetDepth = Math.min(0.28, 0.12 + flood.intensity * 0.16);
      for (let s = 0; s < seedSamples; s++) {
        const sx = reachedMinX + Math.random() * (reachedMaxX - reachedMinX);
        const sz = (OUTDOOR_WATER_OFFSET_Z - OUTDOOR_WATER_DEPTH * 0.45) + Math.random() * (OUTDOOR_WATER_DEPTH * 0.9);
        if (getHouseAt(sx, sz)) continue;
        const curDepth = outdoorWater.getDepthAt(sx, sz);
        if (curDepth < targetDepth) {
          const inject = Math.min(0.55, (targetDepth - curDepth) * 4.5) * Math.min(1.0, dt * 6.0);
          outdoorWater.addWaterAt(sx, sz, inject, {
            impulse: 0.38 * flood.intensity,
            radius: 1.6,
            dirX: flood.direction * 1.4,
            dirZ: (Math.random() - 0.5) * 0.35
          });
        }
      }
    }
  }

  // Inject surging floodwater into reached houses, extinguish ground fires, shatter windows & scour walls
  for (const house of houses) {
    const surf = computeFloodSurfaceAt(flood, house.offsetX, house.offsetZ);
    if (!surf.active || surf.depth < 0.12) continue;

    const wf0 = house.waterFloors[0];
    if (wf0 && flood.phase !== 'recede') {
      const volNow = wf0.getTotalVolume();
      const targetVol = Math.min(72.0, 26.0 + surf.depth * 18.0);
      if (volNow < targetVol) {
        const injectAmt = Math.min(1.6, (2.4 + surf.crestFactor * 3.8) * flood.intensity * dt);
        const entryX = house.offsetX - flood.direction * 3.0;
        wf0.addWaterAt(entryX, house.offsetZ + (Math.random() - 0.5) * 3.6, injectAmt, {
          impulse: 0.75 + surf.crestFactor * 0.9,
          radius: 1.5,
          dirX: flood.direction * 1.4,
          dirZ: (Math.random() - 0.5) * 0.5
        });
      } else {
        wf0.addSplashImpulse(
          house.offsetX + (Math.random() - 0.5) * 5.0,
          house.offsetZ + (Math.random() - 0.5) * 3.4,
          0.35 * flood.intensity,
          1.4,
          surf.vx * 0.32,
          surf.vz * 0.25
        );
      }
      if (house.floorTemps[0] > 80) {
        coolCompartmentGas(house.floorTemps, 0, Math.min(2.2, dt * 8.0 * flood.intensity));
      }
    } else if (wf0 && flood.phase === 'recede' && wf0.grid.isActive()) {
      // Gradually recede indoor ground-floor floodwater out through doorways & breached lower walls
      const hArr = wf0.grid.h;
      const drainScale = Math.max(0, 1.0 - dt * 0.24);
      for (let ci = 0; ci < hArr.length; ci++) {
        if (hArr[ci] > 0.02) hArr[ci] *= drainScale;
      }
    }

    // Extreme surge crests spill into Floor 2 as well
    if (surf.surfaceY > FLOOR_HEIGHT - 0.1 && flood.phase !== 'recede') {
      const wf1 = house.waterFloors[1];
      if (wf1 && wf1.getTotalVolume() < 24.0) {
        wf1.addWaterAt(house.offsetX - flood.direction * 2.5, house.offsetZ + (Math.random() - 0.5) * 2.8, 0.9 * dt * flood.intensity, {
          impulse: 0.5,
          radius: 1.2,
          dirX: flood.direction,
          dirZ: 0
        });
      }
    }

    // Shatter ground-floor windows struck by the rushing wall of water
    for (const win of house.windows) {
      if (win.broken) continue;
      if (shouldFloodShatterWindow(flood, win.group.position)) {
        shatterWindow(win, new THREE.Vector3(flood.direction * 0.85, 0.25, (Math.random() - 0.5) * 0.4).normalize(), 'blast');
      }
    }

    // Hydrodynamic ramming load on submerged Floor 0 (and boosted Floor 1) structural walls
    for (const b of house.structuralBlocks) {
      if (b.destroyed || b.collapsing || b.floor > 1) continue;
      const dmgRes = computeFloodStructuralDamage({ flood, block: b, dt });
      if (!dmgRes.inRange || dmgRes.damage <= 0) continue;
      const bp = b.origPos ?? b.mesh.position;
      if (damageBlock(b, dmgRes.damage)) {
        const pushDir = dmgRes.pushDir
          ? new THREE.Vector3(dmgRes.pushDir.x, dmgRes.pushDir.y, dmgRes.pushDir.z)
          : new THREE.Vector3(flood.direction, 0.2, 0);
        spawnBlockFracture(b, bp, pushDir, 'flood');
        physics.applyDirectionalImpulse(bp, pushDir, 3.4, 2.4 * flood.intensity);
        addCameraShake(0.28);
        audio.playImpactCrunch();
      }
    }

    // Soak, extinguish, and knock loose ground-floor furniture into the raging current
    for (const item of house.flammables) {
      if (item.shattered || item.floor > 0) continue;
      const itemSurf = computeFloodSurfaceAt(flood, item.group.position.x, item.group.position.z);
      if (!itemSurf.active || itemSurf.surfaceY < item.group.position.y + 0.15) continue;

      item.wetness = Math.min(1.0, item.wetness + dt * 0.65);
      if (item.burning || item.temp > 110) {
        item.temp = Math.max(45, item.temp - dt * 210);
        if (item.temp < 145) item.burning = false;
        if (Math.random() < 0.22 * MOBILE_FX_SCALE) {
          audio.playSteamHiss();
          spawnParticle(
            'steam',
            item.group.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.4, (Math.random() - 0.5) * 0.5)),
            new THREE.Vector3(itemSurf.vx * 0.18, 1.8 + Math.random() * 1.1, (Math.random() - 0.5) * 0.6),
            0,
            0.85,
            1.0,
            house.index
          );
        }
      }
      if (!item.fallen && !item.isStructural && !item.isHanging && itemSurf.depth > 0.65) {
        item.fallen = true;
        if (item.fixedBodyId != null) {
          physics.removeFixedBody(item.fixedBodyId);
          item.fixedBodyId = null;
        }
      }
    }
  }

  // Hydrodynamic bore-ramming damage on submerged destructible Filipino town buildings & street objects
  const townFloodResults = applyFloodToTown(filipinoTownState, flood, computeFloodSurfaceAt, dt);
  for (let ti = 0; ti < townFloodResults.length; ti++) {
    const fr = townFloodResults[ti];
    const pushDir = new THREE.Vector3(flood.direction, 0.22, (Math.random() - 0.5) * 0.2).normalize();
    handleTownDamageResult(fr, { reason: 'flood', impactDir: pushDir });
    if (fr.destroyed) {
      physics.applyDirectionalImpulse(new THREE.Vector3(fr.obj.x, fr.obj.y, fr.obj.z), pushDir, 3.4, 2.4 * flood.intensity);
    }
  }

  // Foaming whitewater spray along the leading bore wave crest (throttled for mobile)
  if (flood.phase === 'surge' && Math.random() < 0.85 * MOBILE_FX_SCALE) {
    const sprayZ = (Math.random() - 0.5) * 14.0;
    const sprayX = flood.waveFrontX - flood.direction * (0.4 + Math.random() * 1.4);
    const surf = computeFloodSurfaceAt(flood, sprayX, sprayZ);
    if (surf.active) {
      spawnParticle(
        Math.random() < 0.55 ? 'water' : 'mist',
        new THREE.Vector3(sprayX, surf.surfaceY + 0.12, sprayZ),
        new THREE.Vector3(surf.vx * 0.45, 2.2 + Math.random() * 2.4, (Math.random() - 0.5) * 1.6),
        0,
        0.58 + Math.random() * 0.45,
        0.95
      );
    }
  }

  return flood.intensity;
}

function stepEarthquakeDisaster(dt, elapsed) {
  if (!activeEarthquake || !activeEarthquake.active) {
    if (seismicFissureMesh.visible) clearEarthquake();
    return 0;
  }

  const alive = stepEarthquake(activeEarthquake, dt);
  if (!alive) {
    clearEarthquake();
    return 0;
  }

  const quake = activeEarthquake;
  seismicFissureMesh.visible = true;
  seismicFissureMat.uniforms.uTime.value = elapsed;
  seismicFissureMat.uniforms.uIntensity.value = quake.intensity;

  // Multi-axis seismic camera rumble
  addCameraShake(Math.min(0.64, quake.intensity * 0.52));

  // Slosh outdoor standing water & street puddles during earthquake shaking
  if (outdoorWater.grid.isActive() && outdoorWater.getTotalVolume() > 0.08 && Math.random() < 0.55 * quake.intensity) {
    const sx = OUTDOOR_WATER_OFFSET_X + (Math.random() - 0.5) * (OUTDOOR_WATER_WIDTH * 0.72);
    const sz = OUTDOOR_WATER_OFFSET_Z + (Math.random() - 0.5) * (OUTDOOR_WATER_DEPTH * 0.72);
    if (!getHouseAt(sx, sz)) {
      const og = computeQuakeGroundAccel(quake, sx, sz, 0);
      outdoorWater.addSplashImpulse(sx, sz, 0.42 * quake.intensity, 2.4, -og.ax * 0.25, -og.az * 0.25);
    }
  }

  for (const house of houses) {
    const houseGround = computeQuakeGroundAccel(quake, house.offsetX, house.offsetZ, 1.4);

    // Slosh standing water inside all flooded floors
    for (let f = 0; f < NUM_FLOORS; f++) {
      const wf = house.waterFloors[f];
      if (wf && wf.getTotalVolume() > 0.04 && Math.random() < 0.45 * quake.intensity) {
        wf.addSplashImpulse(
          house.offsetX + (Math.random() - 0.5) * 5.2,
          house.offsetZ + (Math.random() - 0.5) * 3.4,
          0.32 * quake.intensity,
          1.6,
          -houseGround.ax * 0.25,
          -houseGround.az * 0.25
        );
      }
    }

    // Window frame racking shatters panes during violent S-wave pulses
    for (let wIdx = 0; wIdx < house.windows.length; wIdx++) {
      const win = house.windows[wIdx];
      if (win.broken) continue;
      if (shouldQuakeShatterWindow(quake, win.group.position, house.index * 17 + wIdx)) {
        const outDir = win.outwardDir
          ? new THREE.Vector3(win.outwardDir.x, win.outwardDir.y + 0.15, win.outwardDir.z).normalize()
          : new THREE.Vector3(0, 0.2, 1).normalize();
        shatterWindow(win, outDir, 'blast');
      }
    }

    // Seismic base-shear damage + elastic building sway on structural blocks
    for (const b of house.structuralBlocks) {
      if (b.destroyed || b.collapsing) continue;
      const bp = b.origPos ?? b.mesh.position;
      const g = computeQuakeGroundAccel(quake, bp.x, bp.z, Math.max(0, bp.y));

      // Visible elastic structural swaying during shaking
      if (b.origPos && (b.sagAmount ?? 0) <= 0.01) {
        b.mesh.position.set(
          b.origPos.x + g.dispX,
          b.origPos.y + g.dispY,
          b.origPos.z + g.dispZ
        );
        b.mesh.rotation.z = -g.dispX * 0.35;
        b.mesh.rotation.x = g.dispZ * 0.25;
      }

      const dmgRes = computeQuakeStructuralDamage({ quake, block: b, dt, groundAccel: g });
      if (!dmgRes.inRange || dmgRes.damage <= 0) continue;

      if (damageBlock(b, dmgRes.damage)) {
        const shearDir = new THREE.Vector3(-g.ax, 2.5, -g.az).normalize();
        spawnBlockFracture(b, bp, shearDir, 'earthquake');
        physics.applyImpulseAtPoint(bp, 2.8, 1.6 * quake.intensity, 0.35);
        addCameraShake(Math.min(0.55, 0.28 + quake.intensity * 0.25));
        audio.playImpactCrunch();
      } else if (Math.random() < Math.min(0.14, dmgRes.damage * 4.5) * MOBILE_FX_SCALE) {
        spawnDustBurst(bp, b.floor, 2, 0.52, 1.2);
      }
    }

    // Furniture toppling, ceramic rattling, and wild hanging-bag whipping
    for (const item of house.flammables) {
      if (item.shattered) continue;
      const g = computeQuakeGroundAccel(quake, item.group.position.x, item.group.position.z, Math.max(0, item.group.position.y));
      if (item.isHanging && !item.fallen) {
        item.swingVel += -g.ax * 0.55 * dt;
        item.swingVelX += -g.az * 0.55 * dt;
        if (g.accelMag > 11.0 && quake.intensity > 0.6) {
          item.fallen = true;
          item._pendulumReleaseVel = new THREE.Vector3(-g.ax * 0.2, -0.4, -g.az * 0.2);
        }
      } else if (!item.fallen && !item.isStructural) {
        const toppleThresh = (item.shatterType === 'ceramic' || item.shatterType === 'electronics') ? 7.2 : 10.2;
        if (item.explosive && !item.ruptured && g.accelMag > 13.8 && Math.random() < dt * 0.9) {
          // Violent seismic jolt shocks pressurized volatile solvent cans into rupture
          item.ruptured = true;
          triggerSolventExplosion(item, item.group.position.clone());
          continue;
        }
        if (g.accelMag > toppleThresh) {
          item.fallen = true;
          if (item.fixedBodyId != null) {
            physics.removeFixedBody(item.fixedBodyId);
            item.fixedBodyId = null;
          }
        } else if (g.accelMag > 3.5) {
          item.group.rotation.z = g.dispX * 1.4;
          item.group.rotation.x = g.dispZ * 1.1;
        }
      }
    }
  }

  // Elastic seismic sway & base-shear collapse on destructible Filipino town buildings, palms, poles & arches
  filipinoTown.applySeismicSway(quake, computeQuakeGroundAccel);
  const townQuakeResults = applyEarthquakeToTown(filipinoTownState, quake, computeQuakeGroundAccel, dt);
  for (let ti = 0; ti < townQuakeResults.length; ti++) {
    const qr = townQuakeResults[ti];
    const g = qr.groundAccel;
    const shearDir = g ? new THREE.Vector3(-g.ax, 2.5, -g.az).normalize() : new THREE.Vector3(0, 1, 0);
    handleTownDamageResult(qr, { reason: 'earthquake', impactDir: shearDir });
  }

  // Rising seismic dust clouds along street & house foundations
  if (quake.intensity > 0.25 && Math.random() < 0.72 * quake.intensity * MOBILE_FX_SCALE) {
    const h = houses[Math.floor(Math.random() * houses.length)];
    const px = h.offsetX + (Math.random() - 0.5) * 9.5;
    const pz = h.offsetZ + (Math.random() - 0.5) * 6.8;
    spawnParticle(
      'dust',
      new THREE.Vector3(px, 0.08, pz),
      new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.9 + Math.random() * 1.2, (Math.random() - 0.5) * 1.4),
      0,
      0.85 + Math.random() * 0.65,
      0.78 * quake.intensity
    );
  }

  if (quake.intensity > 0.5 && Math.random() < 0.08) {
    audio.playStructuralCreak();
  }

  return quake.intensity;
}

function executeMeteorImpact(meteor) {
  const origin = new THREE.Vector3(meteor.targetX, meteor.targetY, meteor.targetZ);
  const vis = meteor._visual;
  if (vis) {
    vis.group.visible = false;
    vis.ringMesh.visible = true;
    vis.ringMesh.position.set(origin.x, Math.max(-0.12, origin.y + 0.14), origin.z);
    vis.ringMesh.scale.set(1, 1, 1);
  }

  audio.playMeteorImpact();
  addCameraShake(1.0);
  triggerHaptic([85, 35, 120]);

  meteorImpactLight.position.set(origin.x, origin.y + 2.8, origin.z);
  meteorImpactLight.intensity = 28.0;
  meteorFlashAtmosphere = 1.0;

  // Cross-disaster synergy: meteor striking outdoor Flash Flood triggers a massive steam explosion
  if (activeFlashFlood && activeFlashFlood.active) {
    const floodSurf = computeFloodSurfaceAt(activeFlashFlood, origin.x, origin.z);
    if (floodSurf.active && floodSurf.depth > 0.15) {
      audio.playSteamHiss();
      const steamCount = Math.max(8, Math.round(18 * MOBILE_FX_SCALE));
      for (let s = 0; s < steamCount; s++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 2.4 + Math.random() * 5.2;
        spawnParticle(
          'steam',
          new THREE.Vector3(origin.x + Math.cos(ang) * 1.8, floodSurf.surfaceY + 0.3, origin.z + Math.sin(ang) * 1.8),
          new THREE.Vector3(Math.cos(ang) * spd, 5.2 + Math.random() * 5.0, Math.sin(ang) * spd),
          0,
          1.7 + Math.random() * 1.0,
          1.2
        );
      }
    }
  }

  // Cross-disaster synergy: meteor striking outdoor shallow water triggers a tsunami splash & steam burst
  if (outdoorWater.grid.isActive() && outdoorWater.getTotalVolume() > 0.04) {
    const outSample = outdoorWater.sampleSurfaceAt(origin.x, origin.z);
    if (outSample) {
      const clampedX = Math.max(OUTDOOR_WATER_OFFSET_X - OUTDOOR_WATER_WIDTH * 0.46, Math.min(OUTDOOR_WATER_OFFSET_X + OUTDOOR_WATER_WIDTH * 0.46, origin.x));
      const clampedZ = Math.max(OUTDOOR_WATER_OFFSET_Z - OUTDOOR_WATER_DEPTH * 0.46, Math.min(OUTDOOR_WATER_OFFSET_Z + OUTDOOR_WATER_DEPTH * 0.46, origin.z));
      outdoorWater.addSplashImpulse(clampedX, clampedZ, 3.0, 4.4, 0, 0);
      if (outSample.depth > 0.02) {
        audio.playSteamHiss();
        const surfY = outdoorWater.baseY + (outSample.bedY ?? 0) + outSample.depth;
        const steamCount = Math.max(6, Math.round(14 * MOBILE_FX_SCALE));
        for (let s = 0; s < steamCount; s++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 2.0 + Math.random() * 4.8;
          spawnParticle(
            'steam',
            new THREE.Vector3(origin.x + Math.cos(ang) * 1.5, surfY + 0.25, origin.z + Math.sin(ang) * 1.5),
            new THREE.Vector3(Math.cos(ang) * spd, 4.8 + Math.random() * 4.6, Math.sin(ang) * spd),
            0,
            1.5 + Math.random() * 0.9,
            1.15
          );
        }
      }
    }
  }

  // 1. Structural crater vaporization & blast overpressure across all houses in blast radius
  for (const house of houses) {
    const houseDist = Math.hypot(house.offsetX - origin.x, house.offsetZ - origin.z);
    if (houseDist > meteor.blastRadius + 8.5) continue;

    // Shatter windows from supersonic overpressure wave
    for (const win of house.windows) {
      if (win.broken) continue;
      if (shouldMeteorShatterWindow(origin, win.group.position, meteor.blastRadius)) {
        const outDir = win.group.position.clone().sub(origin).normalize();
        outDir.y = Math.max(0.25, outDir.y);
        shatterWindow(win, outDir.normalize(), 'blast');
      }
    }

    // Damage / vaporize structural blocks
    for (const b of house.structuralBlocks) {
      if (b.destroyed) continue;
      const dmgRes = computeMeteorImpactDamage({
        origin,
        block: b,
        craterRadius: meteor.craterRadius,
        blastRadius: meteor.blastRadius
      });
      if (!dmgRes.inRange || dmgRes.damage <= 0) continue;

      const bp = b.origPos ?? b.mesh.position;
      if (damageBlock(b, dmgRes.damage)) {
        const dir = dmgRes.blastDir
          ? new THREE.Vector3(dmgRes.blastDir.x, dmgRes.blastDir.y, dmgRes.blastDir.z)
          : new THREE.Vector3(0, 1, 0);
        spawnBlockFracture(b, origin, dir, 'meteor');
      } else if (b.uniforms) {
        // Scorch surviving blast-exposed walls
        b.uniforms.uBurnAmount.value = Math.min(0.85, (b.uniforms.uBurnAmount.value ?? 0) + dmgRes.damage * 0.75);
        b.uniforms.uEmberGlow.value = Math.min(0.95, (b.uniforms.uEmberGlow.value ?? 0) + dmgRes.damage * 0.85);
      }
    }

    // Thermal fireball spike, blast char stamping, ignition & chain-reaction explosions
    if (houseDist < meteor.blastRadius) {
      const heatProx = 1.0 - houseDist / meteor.blastRadius;
      const localImpactX = origin.x - house.offsetX;
      const localImpactZ = origin.z - house.offsetZ;
      for (let f = 0; f < NUM_FLOORS; f++) {
        house.floorTemps[f] = Math.min(950, house.floorTemps[f] + (240 + 420 * heatProx));
        house.floorSoot[f] = Math.min(1.0, house.floorSoot[f] + 0.45 * heatProx);
        if (house.charFields && house.charFields[f]) {
          house.charFields[f].field.stampBlastScorch(
            localImpactX,
            localImpactZ,
            Math.max(2.6, meteor.blastRadius * 0.72),
            Math.min(1.0, 0.45 + 0.55 * heatProx)
          );
        }
      }
    }

    for (const item of house.flammables) {
      if (item.shattered) continue;
      const d = item.group.position.distanceTo(origin);
      if (d > meteor.blastRadius) continue;

      const falloff = 1.0 - d / meteor.blastRadius;
      if (item.explosive && !item.ruptured && d < meteor.blastRadius * 0.85) {
        item.ruptured = true;
        triggerSolventExplosion(item, item.group.position.clone());
        continue;
      }
      if ((item.shatterType === 'ceramic' || item.shatterType === 'electronics') && d < meteor.blastRadius * 0.72) {
        shatterFurnitureItem(item, origin, item.group.position.clone().sub(origin).normalize());
        continue;
      }
      if (!item.fallen && !item.isStructural) {
        item.fallen = true;
        if (item.fixedBodyId != null) {
          physics.removeFixedBody(item.fixedBodyId);
          item.fixedBodyId = null;
        }
      }
      if (item.wetness < 0.45 && item.fuel > 0.1 && d < meteor.blastRadius * 0.82) {
        item.burning = true;
        item.temp = Math.max(item.temp, 380 + 360 * falloff);
      }
    }

    // Water-meteor steam explosion synergy (clamp splash coordinates into house grid bounds!)
    for (let f = 0; f < NUM_FLOORS; f++) {
      const wf = house.waterFloors[f];
      if (!wf || !wf.grid.isActive() || wf.getTotalVolume() < 0.04) continue;
      const localSample = wf.sampleSurfaceAt(origin.x, origin.z);
      if ((localSample && localSample.depth > 0.02) || houseDist < meteor.blastRadius * 0.85) {
        const clampedSx = Math.max(house.offsetX - wf.width * 0.45, Math.min(house.offsetX + wf.width * 0.45, origin.x));
        const clampedSz = Math.max(house.offsetZ - wf.depth * 0.45, Math.min(house.offsetZ + wf.depth * 0.45, origin.z));
        wf.addSplashImpulse(clampedSx, clampedSz, 2.4, 2.8, 0, 0);
        audio.playSteamHiss();
        const steamCount = Math.max(4, Math.round(12 * MOBILE_FX_SCALE));
        for (let s = 0; s < steamCount; s++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 1.8 + Math.random() * 4.5;
          spawnParticle(
            'steam',
            origin.clone().add(new THREE.Vector3(Math.cos(ang) * 1.4, 0.4 + Math.random() * 1.2, Math.sin(ang) * 1.4)),
            new THREE.Vector3(Math.cos(ang) * spd, 4.5 + Math.random() * 4.5, Math.sin(ang) * spd),
            f,
            1.4 + Math.random() * 0.9,
            1.1,
            house.index
          );
        }
      }
    }
  }

  // 1b. Meteor crater vaporization & blast overpressure across all Filipino town buildings & objects
  const townMeteorResults = applyMeteorToTown(filipinoTownState, origin, meteor.craterRadius, meteor.blastRadius);
  for (let ti = 0; ti < townMeteorResults.length; ti++) {
    const mr = townMeteorResults[ti];
    const blastDir = new THREE.Vector3(mr.obj.x - origin.x, Math.max(1.5, mr.obj.y - origin.y + 1.2), mr.obj.z - origin.z).normalize();
    handleTownDamageResult(mr, { reason: 'meteor', impactPoint: origin, impactDir: blastDir });
  }

  // Place crater decal on actual surviving surface below impact (never floating above a vaporized roof!)
  const craterSupportY = getSupportingFloorY(origin.x, origin.y + 0.25, origin.z);
  const craterY = Math.min(origin.y, craterSupportY);
  spawnCraterDecal(origin.x, craterY, origin.z, meteor.craterRadius);
  deformTerrainAt(origin.x, origin.z, meteor.craterRadius * 1.25, 1.45);
  if (vis) {
    vis.ringMesh.position.set(origin.x, Math.max(-0.12, craterY + 0.14), origin.z);
  }

  // 2. Hypervelocity shockwave impulse to all Rapier rigid bodies + wake fallback debris
  physics.applyMeteorBlast(origin, meteor.blastRadius, meteor.blastStrength);
  const allFallback = [...rubbleChunks, ...timberChunks, ...remnantMeshes];
  for (let i = 0; i < allFallback.length; i++) {
    const r = allFallback[i];
    if (r.bodyId != null && physics.ready) continue;
    const rPos = r.mesh ? r.mesh.position : r.pos;
    const blast = computeMeteorBlastForce({
      origin,
      pos: rPos,
      mass: 1.0,
      density: r.density ?? 1.6,
      blastRadius: meteor.blastRadius,
      strength: meteor.blastStrength
    });
    if (blast) {
      r.settled = false;
      r.vel.x += blast.dv.x;
      r.vel.y += blast.dv.y;
      r.vel.z += blast.dv.z;
    }
  }

  // 3. Towering fiery ejecta, incandescent sparks, billowing smoke & crater rubble (scaled for mobile)
  const hitFloor = Math.max(0, Math.min(NUM_FLOORS - 1, Math.floor((origin.y + 0.2) / FLOOR_HEIGHT)));
  const fireCount = Math.max(8, Math.round(22 * MOBILE_FX_SCALE));
  const sparkCount = Math.max(12, Math.round(32 * MOBILE_FX_SCALE));
  const smokeCount = Math.max(8, Math.round(18 * MOBILE_FX_SCALE));
  const ejectaCount = Math.max(5, Math.round(11 * MOBILE_FX_SCALE));

  for (let i = 0; i < fireCount; i++) {
    const ang = Math.random() * Math.PI * 2;
    const rad = Math.random() * 2.1;
    const spd = 2.2 + Math.random() * 6.5;
    spawnParticle(
      'fire',
      origin.clone().add(new THREE.Vector3(Math.cos(ang) * rad, 0.35 + Math.random() * 1.4, Math.sin(ang) * rad)),
      new THREE.Vector3(Math.cos(ang) * spd, 4.2 + Math.random() * 7.5, Math.sin(ang) * spd),
      hitFloor,
      1.35 + Math.random() * 1.1,
      1.6
    );
  }
  for (let i = 0; i < sparkCount; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 5.5 + Math.random() * 12.0;
    spawnParticle(
      'spark',
      origin.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 0.5, (Math.random() - 0.5) * 1.5)),
      new THREE.Vector3(Math.cos(ang) * spd, 5.0 + Math.random() * 11.0, Math.sin(ang) * spd),
      hitFloor,
      0.55 + Math.random() * 0.5,
      1.8
    );
  }
  for (let i = 0; i < smokeCount; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 1.6 + Math.random() * 4.8;
    spawnParticle(
      Math.random() < 0.55 ? 'smoke' : 'dust',
      origin.clone().add(new THREE.Vector3(Math.cos(ang) * 1.6, 0.8 + Math.random() * 1.5, Math.sin(ang) * 1.6)),
      new THREE.Vector3(Math.cos(ang) * spd, 3.2 + Math.random() * 5.2, Math.sin(ang) * spd),
      hitFloor,
      1.5 + Math.random() * 1.3,
      1.0
    );
  }
  spawnRubbleChunks(origin.clone().add(new THREE.Vector3(0, 0.5, 0)), 0x3b2f2f, ejectaCount, 1.4, 2.1, 'masonry');
}

function stepMeteors(dt, elapsed) {
  let maxFlash = 0;
  let activeDescending = null;

  for (let i = activeMeteors.length - 1; i >= 0; i--) {
    const m = activeMeteors[i];
    const alive = stepMeteor(m, dt);
    if (!alive) {
      disposeMeteorVisual(m);
      activeMeteors.splice(i, 1);
      continue;
    }

    const vis = m._visual;
    if (m.phase === 'descending') {
      activeDescending = m;
      if (vis) {
        vis.group.position.set(m.x, m.y, m.z);
        vis.coreMesh.rotation.x += dt * 4.5;
        vis.coreMesh.rotation.y += dt * 3.8;
        vis.coreMat.uniforms.uTime.value = elapsed;
        vis.trailMat.uniforms.uTime.value = elapsed;
      }
      // Blazing atmospheric ablation trail particles
      const trailSpawns = isMobileDevice ? 1 : 2;
      for (let t = 0; t < trailSpawns; t++) {
        const pPos = new THREE.Vector3(
          m.x - m.dirX * (0.8 + Math.random() * 1.6) + (Math.random() - 0.5) * 0.5,
          m.y - m.dirY * (0.8 + Math.random() * 1.6) + (Math.random() - 0.5) * 0.5,
          m.z - m.dirZ * (0.8 + Math.random() * 1.6) + (Math.random() - 0.5) * 0.5
        );
        spawnParticle(
          Math.random() < 0.5 ? 'fire' : (Math.random() < 0.55 ? 'spark' : 'smoke'),
          pPos,
          new THREE.Vector3(-m.dirX * 3.0 + (Math.random() - 0.5) * 2.0, 1.2 + Math.random() * 1.8, -m.dirZ * 3.0 + (Math.random() - 0.5) * 2.0),
          Math.max(0, Math.min(NUM_FLOORS - 1, Math.floor(Math.max(0, m.y) / FLOOR_HEIGHT))),
          0.95 + Math.random() * 0.65,
          1.45
        );
      }
    } else if (m.justImpacted) {
      executeMeteorImpact(m);
    }

    if (m.phase === 'impacted') {
      maxFlash = Math.max(maxFlash, m.flashIntensity);
      if (vis) {
        const progress = Math.min(1.0, m.impactAge / Math.max(0.2, m.shockwaveDuration));
        vis.ringMesh.scale.set(m.shockwaveRadius, 1, m.shockwaveRadius);
        vis.ringMat.uniforms.uProgress.value = progress;
      }
    }
  }

  // Update reusable descent & impact lights (zero runtime light allocation)
  if (activeDescending) {
    meteorDescentLight.position.set(activeDescending.x, activeDescending.y, activeDescending.z);
    meteorDescentLight.intensity = 14.0;
  } else {
    meteorDescentLight.intensity = Math.max(0, meteorDescentLight.intensity - dt * 45.0);
  }

  meteorFlashAtmosphere = Math.max(maxFlash, meteorFlashAtmosphere - dt * 2.6);
  meteorImpactLight.intensity = Math.max(0, meteorImpactLight.intensity - dt * 36.0);

  // Slowly cool glowing impact craters
  for (let i = 0; i < impactCraters.length; i++) {
    const c = impactCraters[i];
    c.heat = Math.max(0.08, c.heat - dt * 0.045);
    c.mat.uniforms.uHeat.value = c.heat;
    c.mat.uniforms.uTime.value = elapsed;
  }

  return meteorFlashAtmosphere;
}

const _scratchBox3 = new THREE.Box3();
const _scratchVecA = new THREE.Vector3();
const _scratchVecB = new THREE.Vector3();
const _scratchQuat = new THREE.Quaternion();
const _fireCentroids = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const _blockHeatMap = new Map();
const _activeFireLightCandidates = [];
const _statsEl = document.getElementById('stats');
let _lastStatsText = '';
let _outdoorWaterAccumDt = 0;
let _outdoorWaterTick = 0;
let _lastSyncedDestroyedBlocks = -1;

function stepSimulation(dt, elapsed) {
  simTime += dt;
  updateSharedSurfaceTime(elapsed);

  // Continuous held-pointer spraying / ignition / tornado steering
  if (isPointerDown && activePointers.size === 1 && tool !== 'orbit') {
    if (tool === 'water') hoseHoldTime += dt;
    else hoseStreamMesh.visible = false;
    applyToolAtPointer(lastPointerClientX, lastPointerClientY, Math.min(2.0, dt * 60), false);
  } else {
    hoseHoldTime = 0;
    hoseStreamMesh.visible = false;
  }

  const floodIntensity = stepFlashFloodDisaster(dt, elapsed);
  const quakeIntensity = stepEarthquakeDisaster(dt, elapsed);
  const meteorFlash = stepMeteors(dt, elapsed);
  const totalTornadoIntensity = stepTornadoes(dt, elapsed, { floodIntensity, meteorFlash });
  stepDeathmatchMode(dt, elapsed);
  stepFilipinoTownSimulation(dt, elapsed);

  // 1. Step 3D shallow-water wave grids, stairwell cascades, exterior spilloffs & outdoor neighborhood water
  if ((waterSyncFrame++ & 7) === 0) {
    syncWaterObstaclesAndEdges();
  }
  let hasAnyWater = false;
  const exteriorWaterfalls = [];
  const stepOptsExterior = { edgeSpillToLower: false };
  for (const house of houses) {
    for (let f = 0; f < NUM_FLOORS; f++) {
      house.waterFloors[f].setSoot(house.floorSoot[f]);
    }
    house.waterFloors[2].step(dt, house.waterFloors[1], house.floorTemps[2], null, FLOOR_HEIGHT, stepOptsExterior);
    house.waterFloors[1].step(dt, house.waterFloors[0], house.floorTemps[1], house.waterFloors[2], FLOOR_HEIGHT, stepOptsExterior);
    house.waterFloors[0].step(dt, null, house.floorTemps[0], house.waterFloors[1], FLOOR_HEIGHT, stepOptsExterior);

    // Couple water evaporation latent heat back into compartment gas cooling & route exterior wall breaches outdoors
    for (let f = 0; f < NUM_FLOORS; f++) {
      const wf = house.waterFloors[f];
      if (wf.grid.isActive()) hasAnyWater = true;
      if (wf.grid.lastEvaporatedVolume > 0.0002 && house.floorTemps[f] > 100) {
        coolCompartmentGas(house.floorTemps, f, Math.min(0.6, wf.grid.lastEvaporatedVolume * 8.5));
      }
      if (wf.grid.edgeOutflows.length > 0) {
        const res = transferHouseEdgeOutflowsToOutdoor({
          houseGrid: wf.grid,
          houseOffsetX: house.offsetX,
          houseOffsetZ: house.offsetZ,
          outdoorGrid: outdoorWater.grid,
          outdoorOffsetX: OUTDOOR_WATER_OFFSET_X,
          outdoorOffsetZ: OUTDOOR_WATER_OFFSET_Z,
          pushDist: f === 0 ? 0.52 : 0.68,
          splashScale: f === 0 ? 0.9 : 1.35
        });
        if (res.landings.length > 0) {
          for (let li = 0; li < res.landings.length; li++) {
            const land = res.landings[li];
            if (f >= 1) {
              exteriorWaterfalls.push({
                x: land.x,
                z: land.z,
                floor: f,
                amount: land.amount,
                houseIndex: house.index
              });
            } else if (land.volume > 0.0003 && Math.random() < 0.25) {
              const outSurfY = outdoorWater.getSurfaceYAt(land.x, land.z);
              spawnParticle(
                'ripple',
                new THREE.Vector3(land.x, outSurfY + 0.015, land.z),
                new THREE.Vector3(),
                -1,
                0.55,
                1.0,
                -1
              );
            }
          }
        }
      }
    }

    // Two-way coupling: deep outdoor floodwater pours into Floor 0 through breached exterior walls or broken entry doors
    if (outdoorWater.grid.isActive() && house.breachedFloor0Edges.length > 0) {
      coupleOutdoorToHouseFloor0({
        outdoorGrid: outdoorWater.grid,
        outdoorOffsetX: OUTDOOR_WATER_OFFSET_X,
        outdoorOffsetZ: OUTDOOR_WATER_OFFSET_Z,
        outdoorBaseY: OUTDOOR_WATER_BASE_Y,
        houseGrid: house.waterFloors[0].grid,
        houseOffsetX: house.offsetX,
        houseOffsetZ: house.offsetZ,
        houseBaseY: 0.0,
        breachedEdges: house.breachedFloor0Edges,
        dt
      });
    }
  }

  // Step outdoor shallow-water grid (throttled to 30 Hz when calm/shallow to prevent mid-match FPS drops)
  const outdoorActive = outdoorWater.grid.isActive();
  if (outdoorActive) {
    _outdoorWaterAccumDt += dt;
    _outdoorWaterTick++;
    const needFastOutdoor = Boolean(activeFlashFlood && activeFlashFlood.active) || outdoorWater.getTotalVolume() > 4.0;
    if (needFastOutdoor || (_outdoorWaterTick & 1) === 0) {
      outdoorWater.step(Math.min(0.06, _outdoorWaterAccumDt), null, 24, null, FLOOR_HEIGHT);
      _outdoorWaterAccumDt = 0;
    }
    if (outdoorWater.grid.isActive()) hasAnyWater = true;
  } else {
    _outdoorWaterAccumDt = 0;
  }

  // Update pooled volumetric waterfall curtains & impact splashes for active stairwell/breach spills
  for (let w = 0; w < waterfallPool.length; w++) {
    waterfallPool[w].mesh.visible = false;
  }
  let wfIdx = 0;
  let totalWaterfallFlow = 0;

  for (const house of houses) {
    for (let f = 1; f < NUM_FLOORS; f++) {
      const spills = house.waterFloors[f].getSpillPoints();
      // Cluster nearby interior stairwell & breached-slab spill points (exterior edge spills cascade outdoors below)
      const clusters = [];
      for (let sIdx = 0; sIdx < spills.length; sIdx++) {
        const sp = spills[sIdx];
        if (sp.isEdge) continue;
        totalWaterfallFlow += sp.amount;
        let matched = null;
        for (let c = 0; c < clusters.length; c++) {
          const dx = clusters[c].x - sp.x;
          const dz = clusters[c].z - sp.z;
          if (dx * dx + dz * dz < 0.45) {
            matched = clusters[c];
            break;
          }
        }
        if (matched) {
          matched.amount += sp.amount;
          matched.count += 1;
        } else if (clusters.length < 6) {
          clusters.push({ x: sp.x, z: sp.z, amount: sp.amount, isStairwell: sp.isStairwell, count: 1 });
        }
      }

      for (let c = 0; c < clusters.length; c++) {
        const cl = clusters[c];
        const lowerWaterY = (f - 1) * FLOOR_HEIGHT + house.waterFloors[f - 1].getDepthAt(cl.x, cl.z);
        const topY = f * FLOOR_HEIGHT - 0.02;
        const fallH = Math.max(0.25, topY - lowerWaterY);

        if (wfIdx < waterfallPool.length) {
          const wf = waterfallPool[wfIdx++];
          wf.mesh.visible = true;
          wf.mesh.position.set(cl.x, lowerWaterY + fallH * 0.5, cl.z);
          const sheetW = cl.isStairwell
            ? Math.min(1.15, 0.48 + cl.amount * 3.5)
            : Math.min(0.85, 0.34 + cl.amount * 4.0);
          wf.mesh.scale.set(sheetW, fallH, 1.0);
          // Cylindrical Y-axis billboard facing camera horizontally
          const camDx = camera.position.x - cl.x;
          const camDz = camera.position.z - cl.z;
          wf.mesh.rotation.set(0, Math.atan2(camDx, camDz), 0);
          wf.mat.uniforms.uTime.value = elapsed;
          wf.mat.uniforms.uIntensity.value = Math.min(1.0, 0.45 + cl.amount * 14.0);
        }

        // Falling streaked droplets along the waterfall sheet
        if (Math.random() < 0.72) {
          const dropPos = new THREE.Vector3(
            cl.x + (Math.random() - 0.5) * 0.45,
            topY - Math.random() * 0.45,
            cl.z + (Math.random() - 0.5) * 0.45
          );
          spawnParticle(
            'water',
            dropPos,
            new THREE.Vector3((Math.random() - 0.5) * 0.55, -2.6 - Math.random() * 1.6, (Math.random() - 0.5) * 0.55),
            f - 1,
            0.26,
            1.0,
            house.index
          );
        }

        // Impact splash spray, mist & expanding ripple ring on lower floor where waterfall lands
        if (Math.random() < 0.48) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 0.7 + Math.random() * 1.3;
          spawnParticle(
            'water',
            new THREE.Vector3(cl.x + (Math.random() - 0.5) * 0.35, lowerWaterY + 0.08, cl.z + (Math.random() - 0.5) * 0.35),
            new THREE.Vector3(Math.cos(ang) * spd, 1.0 + Math.random() * 1.1, Math.sin(ang) * spd),
            f - 1,
            0.2,
            1.0,
            house.index
          );
        }
        if (Math.random() < 0.32) {
          spawnParticle(
            'mist',
            new THREE.Vector3(cl.x + (Math.random() - 0.5) * 0.4, lowerWaterY + 0.14, cl.z + (Math.random() - 0.5) * 0.4),
            new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.45 + Math.random() * 0.4, (Math.random() - 0.5) * 0.8),
            f - 1,
            0.55,
            0.8,
            house.index
          );
        }
        if (Math.random() < 0.28) {
          spawnParticle(
            'ripple',
            new THREE.Vector3(cl.x, lowerWaterY + 0.015, cl.z),
            new THREE.Vector3(),
            f - 1,
            0.62,
            1.0,
            house.index
          );
        }

        // Waterfall wets & cools fires on the floor directly below
        for (const item of house.flammables) {
          if (item.floor === f - 1) {
            const dx = item.group.position.x - cl.x;
            const dz = item.group.position.z - cl.z;
            if (dx * dx + dz * dz < 1.44) {
              item.wetness = Math.min(1.0, item.wetness + dt * 0.9);
              if (item.burning || item.temp > 120) {
                item.temp = Math.max(60, item.temp - dt * 160);
                if (item.temp < 145) item.burning = false;
              }
            }
          }
        }
      }
    }
  }

  // Render exterior waterfalls cascading from breached upper-story walls onto outdoor ground water
  if (exteriorWaterfalls.length > 0) {
    const extClusters = [];
    for (let i = 0; i < exteriorWaterfalls.length; i++) {
      const ew = exteriorWaterfalls[i];
      totalWaterfallFlow += ew.amount;
      let matched = null;
      for (let c = 0; c < extClusters.length; c++) {
        const cl = extClusters[c];
        if (cl.floor !== ew.floor) continue;
        const dx = cl.x - ew.x;
        const dz = cl.z - ew.z;
        if (dx * dx + dz * dz < 0.65) {
          matched = cl;
          break;
        }
      }
      if (matched) {
        matched.amount += ew.amount;
      } else if (extClusters.length < 8) {
        extClusters.push({ x: ew.x, z: ew.z, floor: ew.floor, amount: ew.amount });
      }
    }

    for (let c = 0; c < extClusters.length; c++) {
      const cl = extClusters[c];
      const lowerWaterY = outdoorWater.getSurfaceYAt(cl.x, cl.z);
      const topY = cl.floor * FLOOR_HEIGHT - 0.02;
      const fallH = Math.max(0.35, topY - lowerWaterY);

      if (wfIdx < waterfallPool.length) {
        const wf = waterfallPool[wfIdx++];
        wf.mesh.visible = true;
        wf.mesh.position.set(cl.x, lowerWaterY + fallH * 0.5, cl.z);
        const sheetW = Math.min(0.95, 0.36 + cl.amount * 4.2);
        wf.mesh.scale.set(sheetW, fallH, 1.0);
        const camDx = camera.position.x - cl.x;
        const camDz = camera.position.z - cl.z;
        wf.mesh.rotation.set(0, Math.atan2(camDx, camDz), 0);
        wf.mat.uniforms.uTime.value = elapsed;
        wf.mat.uniforms.uIntensity.value = Math.min(1.0, 0.48 + cl.amount * 14.0);
      }

      if (Math.random() < 0.55) {
        spawnParticle(
          'water',
          new THREE.Vector3(cl.x + (Math.random() - 0.5) * 0.38, topY - Math.random() * 0.45, cl.z + (Math.random() - 0.5) * 0.38),
          new THREE.Vector3((Math.random() - 0.5) * 0.6, -2.8 - Math.random() * 1.6, (Math.random() - 0.5) * 0.6),
          0,
          0.26,
          1.0,
          0
        );
      }
      if (Math.random() < 0.34) {
        spawnParticle(
          'ripple',
          new THREE.Vector3(cl.x, lowerWaterY + 0.015, cl.z),
          new THREE.Vector3(),
          -1,
          0.68,
          1.0,
          -1
        );
      }
    }
  }

  // 2. Per-house Thermal/O2/Backdraft Physics, Flammables, Gravity Collapse, Boil-off Steam, Lights & Smoke Layers
  let totalActiveFires = 0;
  let maxBlockSag = 0;
  _activeFireLightCandidates.length = 0;

  for (const house of houses) {
    _fireCentroids[0].set(0, 0, 0);
    _fireCentroids[1].set(0, 0, 0);
    _fireCentroids[2].set(0, 0, 0);
    const actualFireCounts = [0, 0, 0];

    const breachedCeiling = [
      Boolean((house.mainSlabs[1] && house.mainSlabs[1].destroyed) || (house.landingSlabs[1] && house.landingSlabs[1].destroyed)),
      Boolean((house.mainSlabs[2] && house.mainSlabs[2].destroyed) || (house.landingSlabs[2] && house.landingSlabs[2].destroyed)),
      Boolean(house.roofBlock && house.roofBlock.destroyed)
    ];
    const wallVentFactor = [0, 0, 0];
    const floorHasBrokenWin = [false, false, false];
    for (let wi = 0; wi < house.windows.length; wi++) {
      const w = house.windows[wi];
      if (w.broken) floorHasBrokenWin[w.floor] = true;
    }
    for (let f = 0; f < NUM_FLOORS; f++) {
      let totalWalls = 0;
      let brokenWalls = 0;
      for (const b of house.structuralBlocks) {
        if (b.floor === f && b.isLoadBearing) {
          totalWalls++;
          if (b.destroyed) brokenWalls++;
        }
      }
      wallVentFactor[f] = totalWalls > 0 ? brokenWalls / totalWalls : 0;
    }

    const floorWaterVolumes = [
      house.waterFloors[0].grid.isActive() ? house.waterFloors[0].getTotalVolume() : 0,
      house.waterFloors[1].grid.isActive() ? house.waterFloors[1].getTotalVolume() : 0,
      house.waterFloors[2].grid.isActive() ? house.waterFloors[2].getTotalVolume() : 0
    ];
    const floorWaterActive = [
      floorWaterVolumes[0] > 0.02,
      floorWaterVolumes[1] > 0.02,
      floorWaterVolumes[2] > 0.02
    ];

    stepThermalCompartments({
      dt,
      flammables: house.flammables,
      floorTemps: house.floorTemps,
      floorSoot: house.floorSoot,
      floorO2: house.floorO2,
      layerHeights: house.layerHeights,
      upperLayerTemps: house.upperLayerTemps,
      floorHeight: FLOOR_HEIGHT,
      windows: house.windows,
      breachedCeiling,
      wallVentFactor,
      floorWaterVolumes,
      getPos: (item) => item.group.position,
      onRupture: (item, pos) => triggerSolventExplosion(item, pos)
    });

    for (const item of house.flammables) {
      if (item.shattered) continue;
      // Check supporting furniture collapse (#4), destroyed wall/landing supportBlock, missing floor slab, or hanging strap/roof failure
      if (item.supportedBy && !item.fallen && (item.supportedBy.fuel < 0.32 || item.supportedBy.fallen || item.supportedBy.shattered)) {
        item.fallen = true;
        if (item.supportedBy._releasedByBuoyancy) {
          item._releasedByBuoyancy = true;
        }
      }
      if (item.supportBlock && !item.fallen && item.supportBlock.destroyed) {
        item.fallen = true;
      }
      if (item.supportBlocks && !item.fallen && item.supportBlocks.some((b) => b.destroyed)) {
        item.fallen = true;
      }
      if (!item.fallen && !item.supportedBy && !item.isHanging && !item.isStructural && item.floor > 0) {
        const floorSupport = getSupportingFloorY(item.group.position.x, item.floor * FLOOR_HEIGHT + 0.1, item.group.position.z);
        if (floorSupport < item.floor * FLOOR_HEIGHT - 0.1) {
          item.fallen = true;
        }
      }
      // Buoyant float-release: rising floodwater lifts light stationary objects once water exceeds their draft
      if (
        !item.fallen &&
        !item.isStructural &&
        !item.isHanging &&
        (item.density ?? 1.15) < WATER_DENSITY &&
        floorWaterActive[item.floor]
      ) {
        const wf = house.waterFloors[item.floor];
        _scratchBox3.setFromObject(item.group);
        _scratchBox3.getCenter(_scratchVecA);
        const sample = wf.sampleSurfaceAt(_scratchVecA.x, _scratchVecA.z);
        if (sample && shouldFloatRelease({
          density: item.density,
          wetness: item.wetness,
          absorbency: item.absorbency ?? 0,
          bottomY: _scratchBox3.min.y,
          height: _scratchBox3.max.y - _scratchBox3.min.y,
          surfaceY: item.floor * FLOOR_HEIGHT + sample.depth,
          waterDepth: sample.depth
        })) {
          item.fallen = true;
          item.floating = true;
          item._releasedByBuoyancy = true;
        }
      }
      // 2-axis damped spherical pendulum for hanging Punching Bag + tangential velocity release on snap
      if (item.isHanging && !item.fallen) {
        if (item.fuel < 0.38 || (item.thermalChar ?? 0) > 0.65 || !hasCeilingAbove(item.group.position.x, item.floor, item.group.position.z, house.index)) {
          item.fallen = true;
          item._pendulumReleaseVel = new THREE.Vector3(
            (item.swingVel ?? 0) * 1.15,
            -0.25,
            (item.swingVelX ?? 0) * 1.15
          );
        } else {
          const thermalAmp = house.floorTemps[item.floor] > 75 ? Math.min(1.2, (house.floorTemps[item.floor] - 75) / 260) : 0;
          const draftZ = thermalAmp * Math.sin(elapsed * 3.1) * 0.55;
          const draftX = thermalAmp * Math.cos(elapsed * 2.5 + 0.9) * 0.45;
          const damp = Math.pow(0.955, dt * 60);
          item.swingVel = (item.swingVel + (-12.5 * item.swingAngle + draftZ) * dt) * damp;
          item.swingAngle = Math.max(-0.85, Math.min(0.85, item.swingAngle + item.swingVel * dt));
          item.swingVelX = ((item.swingVelX ?? 0) + (-12.5 * (item.swingAngleX ?? 0) + draftX) * dt) * damp;
          item.swingAngleX = Math.max(-0.85, Math.min(0.85, (item.swingAngleX ?? 0) + item.swingVelX * dt));
          item.group.rotation.z = item.swingAngle;
          item.group.rotation.x = item.swingAngleX;
        }
      }
      if (item.fallen || item.fuel < 0.32) {
        if (item.fixedBodyId != null) {
          physics.removeFixedBody(item.fixedBodyId);
          item.fixedBodyId = null;
        }
      }
      if (!item.fallen && !item.isHanging && /Plant|Lamp/i.test(item.name) && house.floorTemps[item.floor] > 70) {
        const draftAmp = Math.min(0.05, ((house.floorTemps[item.floor] - 70) / 400) * 0.045);
        item.group.rotation.z = Math.sin(elapsed * 3.8 + item.group.position.x) * draftAmp;
      }
      if (item.fallen) {
        if (physics.ready && item.bodyId == null) {
          const box = new THREE.Box3().setFromObject(item.group);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);
          item.bodyOffset = item.group.position.clone()
            .sub(center)
            .applyQuaternion(item.group.quaternion.clone().invert());
          const wf = house.waterFloors[item.floor];
          const sample = wf ? wf.sampleSurfaceAt(center.x, center.z) : null;
          const initVel = item._pendulumReleaseVel
            ? item._pendulumReleaseVel
            : (item._releasedByBuoyancy
              ? new THREE.Vector3((sample?.vx ?? 0) * 0.25, 0.05, (sample?.vz ?? 0) * 0.25)
              : new THREE.Vector3((Math.random() - 0.5) * 0.4, -0.2, (Math.random() - 0.5) * 0.4));
          const initAngVel = item._releasedByBuoyancy
            ? new THREE.Vector3((Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.25)
            : new THREE.Vector3((Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 1.4);
          item.bodyId = physics.addDynamicBox({
            pos: center,
            quat: item.group.quaternion,
            halfExtents: {
              x: Math.max(0.04, size.x * 0.45),
              y: Math.max(0.02, size.y * 0.48),
              z: Math.max(0.04, size.z * 0.45)
            },
            vel: initVel,
            angVel: initAngVel,
            density: item.density ?? 1.15,
            materialType: item.materialType ?? 'default',
            absorbency: item.absorbency ?? 0.15,
            wetness: item.wetness ?? 0,
            tag: { type: 'flammable', item, houseIndex: house.index }
          });
        }
        if (physics.ready && item.bodyId != null) {
          physics.setBodyWetness(item.bodyId, item.wetness);
          const st = physics.getBodyState(item.bodyId);
          if (st) {
            _scratchQuat.set(st.rotation.x, st.rotation.y, st.rotation.z, st.rotation.w);
            if (item.bodyOffset) {
              _scratchVecA.copy(item.bodyOffset).applyQuaternion(_scratchQuat);
              item.group.position.set(st.translation.x + _scratchVecA.x, st.translation.y + _scratchVecA.y, st.translation.z + _scratchVecA.z);
            } else {
              item.group.position.set(st.translation.x, st.translation.y, st.translation.z);
            }
            item.group.quaternion.copy(_scratchQuat);
            item.floating = st.floating;
            if (!item._wasInWater && st.inWater && st.linvel.y < -0.55) {
              const splashHouse = getHouseAt(st.translation.x, st.translation.z);
              emitWaterEntrySplash(st.translation, splashHouse ? item.floor : -1, st.linvel.y, splashHouse ? splashHouse.index : -1);
            }
            item._wasInWater = st.inWater;
            if (item.boundsCenter) {
              item.boundsCenter.set(st.translation.x, st.translation.y, st.translation.z);
            }
          }
        } else {
          // Fallback kinematics with full Archimedes buoyancy when Rapier3D is unavailable
          if (item._fallbackHalfH == null) {
            const box = new THREE.Box3().setFromObject(item.group);
            const size = new THREE.Vector3();
            box.getSize(size);
            item._fallbackHalfH = Math.max(0.02, size.y * 0.5);
            item._fallbackHalfW = Math.max(0.08, Math.max(size.x, size.z) * 0.45);
            item._fallbackCenterOffsetY = (box.min.y + box.max.y) * 0.5 - item.group.position.y;
          }
          const halfH = item._fallbackHalfH;
          const centerY = item.group.position.y + item._fallbackCenterOffsetY;
          const surf = getWaterSurfaceAt(item.group.position.x, centerY, item.group.position.z, halfH);
          const buoy = surf
            ? computeBuoyancyStep({
                y: centerY,
                halfH,
                density: item.density ?? 1.15,
                wetness: item.wetness ?? 0,
                absorbency: item.absorbency ?? 0,
                linvel: { x: item.vx, y: item.vy, z: item.vz },
                waterDepth: surf.depth,
                surfaceY: surf.surfaceY,
                waterVx: surf.vx,
                waterVz: surf.vz,
                slopeX: surf.slopeX,
                slopeZ: surf.slopeZ,
                dt,
                bobPhase: elapsed * 2.6 + item.group.id * 1.37
              })
            : null;

          item.vy -= 9.81 * dt;
          for (let k = 0; k < activeTornadoes.length; k++) {
            const wfRes = computeTornadoBodyForce({
              tornado: activeTornadoes[k],
              pos: item.group.position,
              vel: { x: item.vx, y: item.vy, z: item.vz },
              mass: 1.0,
              density: item.density ?? 1.15,
              halfExtents: { x: item._fallbackHalfW ?? 0.25, y: halfH, z: item._fallbackHalfW ?? 0.25 },
              dt
            });
            if (wfRes) {
              item.vx += wfRes.dv.x;
              item.vy += wfRes.dv.y;
              item.vz += wfRes.dv.z;
            }
          }
          if (activeFlashFlood && activeFlashFlood.active) {
            const flRes = computeFloodBodyForce({
              flood: activeFlashFlood,
              pos: item.group.position,
              vel: { x: item.vx, y: item.vy, z: item.vz },
              mass: 1.0,
              density: item.density ?? 1.15,
              halfExtents: { x: item._fallbackHalfW ?? 0.25, y: halfH, z: item._fallbackHalfW ?? 0.25 },
              dt
            });
            if (flRes) {
              item.vx += flRes.dv.x;
              item.vy += flRes.dv.y;
              item.vz += flRes.dv.z;
            }
          }
          if (activeEarthquake && activeEarthquake.active) {
            const qRes = computeQuakeBodyForce({
              quake: activeEarthquake,
              pos: item.group.position,
              mass: 1.0,
              halfExtents: { x: item._fallbackHalfW ?? 0.25, y: halfH, z: item._fallbackHalfW ?? 0.25 },
              dt
            });
            if (qRes) {
              item.vx += qRes.dv.x;
              item.vy += qRes.dv.y;
              item.vz += qRes.dv.z;
            }
          }
          if (buoy) {
            if (!item._wasInWater && item.vy < -0.55) {
              emitWaterEntrySplash(item.group.position, item.floor, item.vy, surf.houseIndex);
            }
            item._wasInWater = true;
            item.vx += buoy.dv.x;
            item.vy += buoy.dv.y;
            item.vz += buoy.dv.z;
            item.floating = buoy.isFloating;
          } else {
            item._wasInWater = false;
            item.floating = false;
            item.vx *= Math.exp(-2.5 * dt);
            item.vz *= Math.exp(-2.5 * dt);
          }

          item.group.position.x += item.vx * dt;
          item.group.position.y += item.vy * dt;
          item.group.position.z += item.vz * dt;

          // Keep floating items within building cutaway water bounds
          if (buoy && buoy.isBuoyant && surf?.bounds) {
            const pad = item._fallbackHalfW ?? 0.2;
            if (item.group.position.x < surf.bounds.minX + pad) {
              item.group.position.x = surf.bounds.minX + pad;
              if (item.vx < 0) item.vx *= -0.25;
            }
            if (item.group.position.x > surf.bounds.maxX - pad) {
              item.group.position.x = surf.bounds.maxX - pad;
              if (item.vx > 0) item.vx *= -0.25;
            }
            if (item.group.position.z < surf.bounds.minZ + pad) {
              item.group.position.z = surf.bounds.minZ + pad;
              if (item.vz < 0) item.vz *= -0.25;
            }
            if (item.group.position.z > surf.bounds.maxZ - pad) {
              item.group.position.z = surf.bounds.maxZ - pad;
              if (item.vz > 0) item.vz *= -0.25;
            }
            // Gentle wave pitch & roll when floating
            const targetRx = Math.max(-0.22, Math.min(0.22, -surf.slopeZ * 0.7 + Math.sin(elapsed * 2.1 + item.group.id) * 0.04));
            const targetRz = Math.max(-0.22, Math.min(0.22, surf.slopeX * 0.7 + Math.cos(elapsed * 1.9 + item.group.id) * 0.04));
            item.group.rotation.x += (targetRx - item.group.rotation.x) * Math.min(1, dt * 4.5);
            item.group.rotation.z += (targetRz - item.group.rotation.z) * Math.min(1, dt * 4.5);
          }

          const supportY = getSupportingFloorY(item.group.position.x, item.group.position.y, item.group.position.z);
          const targetY = item.isHanging ? supportY - 0.78 : supportY + 0.02;
          if (item.group.position.y <= targetY) {
            item.group.position.y = targetY;
            if (item.vy < 0) item.vy = 0;
            if (!buoy?.isFloating) {
              item.vx *= 0.8;
              item.vz *= 0.8;
            }
          } else if (!buoy?.isFloating) {
            item.group.rotation.z += dt * 1.4;
            item.group.rotation.x += dt * 0.9;
          }
          if (item.boundsCenter) {
            item.boundsCenter.set(
              item.group.position.x,
              item.group.position.y + item._fallbackCenterOffsetY,
              item.group.position.z
            );
          }
        }
        // Dynamically update floor assignment when fallen furniture drops through a breached floor slab
        const dynamicFloor = Math.max(0, Math.min(NUM_FLOORS - 1, Math.floor((item.group.position.y + 0.05) / FLOOR_HEIGHT)));
        if (dynamicFloor < item.floor || (dynamicFloor > item.floor && !hasCeilingAbove(item.group.position.x, item.floor, item.group.position.z, house.index))) {
          item.floor = dynamicFloor;
        }
      }

      const itemInHouse = Boolean(getHouseAt(item.group.position.x, item.group.position.z));
      let waterDepth = 0;
      let inFloorWater = false;
      if (itemInHouse) {
        waterDepth = floorWaterActive[item.floor]
          ? house.waterFloors[item.floor].getDepthAt(item.group.position.x, item.group.position.z)
          : 0;
        // Only items actually touching the floor water surface get soaked (don't soak ceiling-hanging or elevated props!)
        const floorBaseY = item.floor * FLOOR_HEIGHT;
        inFloorWater = !item.isHanging && waterDepth > 0.015 && item.group.position.y <= floorBaseY + waterDepth + 0.14;
      } else if (outdoorWater.grid.isActive()) {
        const outSample = outdoorWater.sampleSurfaceAt(item.group.position.x, item.group.position.z);
        if (outSample && outSample.depth > 0.015) {
          waterDepth = outSample.depth;
          const outSurfY = outdoorWater.baseY + (outSample.bedY ?? 0) + outSample.depth;
          inFloorWater = !item.isHanging && item.group.position.y <= outSurfY + 0.16;
        }
      }

      // Porous materials (rugs, sofas, cardboard) absorb standing water, lowering pooled volume & gaining weight
      if (itemInHouse && inFloorWater && (item.absorbency ?? 0) > 0.05 && item.wetness < 0.98) {
        const absorbCap = item.absorbency * 0.018 * dt;
        const soaked = house.waterFloors[item.floor].absorbAt(
          item.group.position.x,
          item.group.position.z,
          0.55,
          absorbCap
        );
        if (soaked > 0) {
          item.wetness = Math.min(1.0, item.wetness + soaked * 6.0);
        }
      }

      // Boil-off steam when floodwater meets hot embers (zero per-frame Vector3 allocations)
      if (inFloorWater && (item.burning || item.temp > 130)) {
        item.temp = Math.max(65, item.temp - dt * 140);
        if (Math.random() < Math.min(0.95, 0.65 * dt * 60 * _adaptiveFxScale)) {
          _scratchVecA.set(
            item.group.position.x + (Math.random() - 0.5) * 0.8,
            item.group.position.y + 0.25,
            item.group.position.z + (Math.random() - 0.5) * 0.6
          );
          _scratchVecB.set((Math.random() - 0.5) * 0.5, 1.4, (Math.random() - 0.5) * 0.5);
          spawnParticle('steam', _scratchVecA, _scratchVecB, item.floor, 0.7, 1.0, house.index);
        }
        if (waterDepth > 0.045) item.burning = false;
      }

      if (inFloorWater) {
        item.wetness = Math.min(1.0, item.wetness + dt * 0.45);
      } else {
        item.wetness = Math.max(0.0, item.wetness - dt * 0.012);
      }

      if (item.burning && item.fuel > 0) {
        actualFireCounts[item.floor]++;
        totalActiveFires++;
        _fireCentroids[item.floor].add(item.group.position);
        if (!item.boundsSize) {
          _scratchBox3.setFromObject(item.group);
          item.boundsSize = new THREE.Vector3();
          _scratchBox3.getSize(item.boundsSize);
          item.boundsCenter = new THREE.Vector3();
          _scratchBox3.getCenter(item.boundsCenter);
        }

        const intensity = Math.min(1.4, Math.max(0.35, (item.temp - 180) / 480)) * Math.min(1.0, item.fuel * 2.2);
        const sx = Math.max(0.4, item.boundsSize.x * 0.85);
        const sy = Math.max(0.2, item.boundsSize.y * 0.45);
        const sz = Math.max(0.4, item.boundsSize.z * 0.85);
        const draftX = floorHasBrokenWin[item.floor] ? 0.45 : 0.12;
        const dtRate = Math.min(2.0, dt * 60) * _adaptiveFxScale;
        const bc = item.boundsCenter;

        if (Math.random() < 0.68 * Math.min(1.2, intensity + 0.25) * dtRate) {
          _scratchVecA.set(
            bc.x + (Math.random() - 0.5) * sx,
            bc.y + (Math.random() - 0.2) * sy,
            bc.z + (Math.random() - 0.5) * sz
          );
          _scratchVecB.set((Math.random() - 0.5) * 0.5 + draftX, 1.3 + intensity * 0.75, (Math.random() - 0.5) * 0.5);
          spawnParticle('fire', _scratchVecA, _scratchVecB, item.floor, 0.55 + intensity * 0.42, intensity, house.index);
        }
        if (Math.random() < 0.35 * intensity * dtRate) {
          _scratchVecA.set(bc.x + (Math.random() - 0.5) * sx, bc.y + 0.2, bc.z + (Math.random() - 0.5) * sz);
          _scratchVecB.set((Math.random() - 0.5) * 1.2 + draftX, 2.2 + Math.random() * 1.3, (Math.random() - 0.5) * 1.2);
          spawnParticle('spark', _scratchVecA, _scratchVecB, item.floor, 0.1, 1.0, house.index);
        }
        if (Math.random() < 0.45 * dtRate) {
          _scratchVecA.set(bc.x + (Math.random() - 0.5) * sx, bc.y + sy * 0.8, bc.z + (Math.random() - 0.5) * sz);
          _scratchVecB.set((Math.random() - 0.5) * 0.55 + draftX, 1.55 + intensity * 0.45, (Math.random() - 0.5) * 0.55);
          spawnParticle('smoke', _scratchVecA, _scratchVecB, item.floor, 0.75 + intensity * 0.25, 1.0, house.index);
        }
      }

      // Irreversible thermal charring & de-morphing when object or compartment gets too hot (>150°C)
      const effectiveTemp = Math.max(item.temp, house.floorTemps[item.floor] * 0.85);
      if (effectiveTemp > 150) {
        const heatRate = Math.min(1.0, (effectiveTemp - 150) / 420) * (1.0 - item.wetness * 0.75);
        item.thermalChar = Math.min(1.0, (item.thermalChar ?? 0) + dt * 0.055 * heatRate);
      }
      const charAmount = Math.max(1.0 - item.fuel, item.thermalChar ?? 0);
      if (charAmount > 0.002 || effectiveTemp > 150) {
        deformBurningMesh(item, charAmount, elapsed, dt, item.burning || effectiveTemp > 160);
      }

      // Structurally burned-out wooden furniture & crates collapse into charred timber splinters & embers
      if (
        !item.shattered &&
        !item.isStructural &&
        item.fuel <= 0.14 &&
        item.materialType === 'wood' &&
        item.shatterType === 'wood' &&
        (item.thermalChar ?? 0) > 0.78
      ) {
        shatterFurnitureItem(item);
        continue;
      }

      item.uniforms.uWetness.value = item.wetness;
      item.uniforms.uSootLevel.value = house.floorSoot[item.floor];
      item.uniforms.uBurnAmount.value = charAmount;
      item.uniforms.uDamage.value = Math.max(0, 1.0 - (item.integrity ?? 1.0));
      item.uniforms.uEmberGlow.value = item.burning
        ? 1.0
        : Math.max(0, (item.temp - 180) / 360) * Math.min(1.0, charAmount * 2.5);
    }

    // 3. Update Dynamic Fire Light Targets, Window Shattering & Smoke Layers for this house
    const lerpAlpha = 1.0 - Math.exp(-9.0 * dt);
    for (let f = 0; f < NUM_FLOORS; f++) {
      if (actualFireCounts[f] > 0) {
        _fireCentroids[f].divideScalar(actualFireCounts[f]);
        _scratchVecB.set(_fireCentroids[f].x, _fireCentroids[f].y + 0.9, _fireCentroids[f].z + 0.3);
        house.fireLightPositions[f].lerp(_scratchVecB, lerpAlpha);
        const flicker = 2.6 + Math.sin(elapsed * 19 + f + house.index * 2.3) * 0.7 + Math.sin(elapsed * 31.7 + house.index) * 0.35;
        house.fireLightIntensities[f] = flicker * Math.min(2.0, actualFireCounts[f]);
      } else {
        house.fireLightIntensities[f] = Math.max(0, house.fireLightIntensities[f] - dt * 6);
      }
      if (house.fireLightIntensities[f] > 0.05) {
        _activeFireLightCandidates.push({
          pos: house.fireLightPositions[f],
          intensity: house.fireLightIntensities[f]
        });
      }

      // Descending volumetric FBM ceiling smoke layer with warm firelight under-scatter (hidden when floor/ceiling is breached)
      const sl = house.smokeLayers[f];
      if (sl) {
        const soot = house.floorSoot[f];
        const floorIntact = f === 0 || Boolean(house.mainSlabs[f] && !house.mainSlabs[f].destroyed);
        const ceilingIntact = f === NUM_FLOORS - 1
          ? Boolean(house.roofBlock && !house.roofBlock.destroyed)
          : Boolean(house.mainSlabs[f + 1] && !house.mainSlabs[f + 1].destroyed);
        sl.mesh.visible = soot > 0.04 && floorIntact && ceilingIntact;
        if (sl.mesh.visible && sl.mat.uniforms) {
          sl.mat.uniforms.uTime.value = elapsed;
          sl.mat.uniforms.uSoot.value = soot;
          sl.mat.uniforms.uFireGlow.value = Math.min(1.0, house.fireLightIntensities[f] / 4.2);
          const drop = soot * 0.72;
          sl.mesh.scale.y = 1.0 + soot * 1.4;
          sl.mesh.position.y = sl.baseY + FLOOR_HEIGHT - 0.32 - drop * 0.5;
        }
      }
    }

    // Thermal glass shattering at 360°C OR wall-support loss detaches windows on all 4 sides (hinge-break first)
    for (const win of house.windows) {
      const f = win.floor;
      if (!win.fallen && win.supportBlock && win.supportBlock.destroyed) {
        if (win.hingeTimer == null) {
          win.hingeTimer = 0.28;
          win.group.visible = true;
          if (!win.broken) {
            const outDir = win.outwardDir
              ? _scratchVecA.set(win.outwardDir.x, win.outwardDir.y, win.outwardDir.z)
              : _scratchVecA.set(0, 0.15, -1);
            shatterWindow(win, outDir, 'collapse');
          }
        } else {
          win.hingeTimer -= dt;
          win.group.rotation.z += dt * 1.4;
          win.group.rotation.x += dt * 0.6;
          if (win.hingeTimer <= 0) win.fallen = true;
        }
      }
      if (win.fallen) {
        const supportY = getSupportingFloorY(win.group.position.x, win.group.position.y, win.group.position.z);
        if (win.group.position.y > supportY + 0.12) {
          win.vy -= 9.8 * dt;
          win.group.position.y = Math.max(supportY + 0.12, win.group.position.y + win.vy * dt);
          win.group.rotation.x += dt * 1.8;
          win.group.rotation.z += dt * 0.9;
        } else {
          win.vy = 0;
        }
      }
      if (!win.broken && house.floorTemps[f] > 360) {
        const outDir = win.outwardDir
          ? _scratchVecA.set(win.outwardDir.x, win.outwardDir.y, win.outwardDir.z)
          : _scratchVecA.set(0, 0.15, -1);
        shatterWindow(win, outDir, 'thermal');
      }
    }

    // 2b. Compute localized fire heat exposure on adjacent structural blocks & stamp dynamic spatial CharFields
    _blockHeatMap.clear();
    if (actualFireCounts[0] + actualFireCounts[1] + actualFireCounts[2] > 0) {
      for (const item of house.flammables) {
        if (!item.burning || item.fuel <= 0) continue;
        const ip = item.group.position;
        const f = item.floor;
        const charEntry = house.charFields?.[f];
        if (charEntry) {
          const itemSpan = item.boundsSize ? Math.max(item.boundsSize.x, item.boundsSize.z) : 1.0;
          const fireRadius = Math.max(0.95, Math.min(2.15, 0.85 + itemSpan * 0.65));
          const intensity = Math.max(0.35, Math.min(1.35, (item.heatYield ?? 1.0) * (1.0 - (item.wetness ?? 0) * 0.55)));
          charEntry.field.stampFireSource(ip.x - house.offsetX, ip.z - house.offsetZ, item.temp, intensity, fireRadius, dt);
        }
        for (const b of house.structuralBlocks) {
          if (b.destroyed || !b.origPos) continue;
          const isSameFloor = b.floor === f;
          const isCeilingAbove = b.isSlab && (
            (b.isRoof && f === NUM_FLOORS - 1) ||
            (!b.isRoof && b.floor === f + 1)
          );
          if (!isSameFloor && !isCeilingAbove) continue;
          const dx = ip.x - b.origPos.x;
          const dz = ip.z - b.origPos.z;
          const d2 = dx * dx + dz * dz;
          const maxR = isCeilingAbove ? 4.4 : 2.85;
          if (d2 < maxR * maxR) {
            const falloff = 1.0 - Math.sqrt(d2) / maxR;
            const localT = item.temp * falloff * (isCeilingAbove ? 0.96 : 0.92);
            const prev = _blockHeatMap.get(b.id) ?? 0;
            if (localT > prev) _blockHeatMap.set(b.id, localT);
          }
        }
      }
    }

    // Stamp exterior soot/scorch V-plumes above broken venting windows when compartment is hot or smoky
    for (const win of house.windows) {
      if (!win.broken || win.fallen) continue;
      const wf = win.floor;
      if (house.floorTemps[wf] > 180 || house.floorSoot[wf] > 0.10) {
        const cfEntry = house.charFields?.[wf];
        if (cfEntry) {
          cfEntry.field.stampWindowVent(
            win.group.position.x - house.offsetX,
            win.group.position.z - house.offsetZ,
            house.floorTemps[wf],
            house.floorSoot[wf],
            dt
          );
        }
      }
    }

    // Step per-floor spatial CharField (compartment ceiling-jet, soot baking, cooling & water quenching)
    if (house.charFields) {
      for (let f = 0; f < NUM_FLOORS; f++) {
        const cfEntry = house.charFields[f];
        if (cfEntry.field.stepCompartmentThermal(house.floorTemps[f], house.floorSoot[f], house.waterFloors[f]?.grid, dt)) {
          cfEntry.tex.needsUpdate = true;
        }
      }
    }

    // Per-house Structural Integrity, Load Redistribution Stress, Hydrostatic Water Load & Staged Collapse
    stepStructuralIntegrity({
      dt,
      blocks: house.structuralBlocks,
      floorTemps: house.floorTemps,
      numFloors: NUM_FLOORS,
      stagedCollapse: true,
      floorWaterVolumes,
      blockHeatExposure: _blockHeatMap,
      onBlockDestroyed: (block, reason) => {
        spawnBlockFracture(block, null, null, reason);
        // Dam-break water surge when a flood-loaded wall fails under hydrostatic pressure
        if (reason === 'hydrostatic' && block.isLoadBearing && house.waterFloors[block.floor]) {
          const bp = block.origPos ?? block.mesh.position;
          const outX = bp.x - house.offsetX;
          const outZ = bp.z - house.offsetZ;
          house.waterFloors[block.floor].triggerDamBreak(bp.x, bp.z, outX, outZ, 1.8, 2.2);
          addCameraShake(0.35);
        }
      },
      onFloorCollapse: (f, isFullFloor = true) => {
        audio.playCollapseRumble();
        addCameraShake(0.58);
        spawnTippingAssembly(house, f);
        if (isFullFloor) {
          for (let cf = f; cf < NUM_FLOORS; cf++) {
            if (house.floorTrims[cf]) house.floorTrims[cf].forEach((t) => { t.visible = false; });
          }
          for (const item of house.flammables) {
            if (item.floor >= f && !item.shattered) {
              item.fallen = true;
              if (item.fixedBodyId != null) {
                physics.removeFixedBody(item.fixedBodyId);
                item.fixedBodyId = null;
              }
            }
          }
        }
      }
    });

    // Animate progressive structural sag, per-panel procedural cracks, spalling & pre-collapse tremor
    for (const block of house.structuralBlocks) {
      if (block.destroyed || !block.origPos) continue;
      const dmg = Math.max(0, 1.0 - block.integrity);
      const stress = block.stress ?? 0;
      if (block.uniforms) {
        block.uniforms.uDamage.value = dmg;
        block.uniforms.uStress.value = stress;
        const ownFloorTemp = house.floorTemps[block.floor] ?? 22;
        // For slabs, spatial uCharMap (top) and uBelowCharMap (ceiling underside) drive localized fire charring;
        // uBurnAmount handles whole-slab flashover / roof burn-through & blast scorching cleanly without bleeding floor-below fire onto upper floor tops.
        const proxTemp = block.isSlab ? 0 : (_blockHeatMap.get(block.id) ?? 0);
        const compCharTemp = block.isSlab
          ? (block.isRoof ? Math.max(0, (house.floorTemps[NUM_FLOORS - 1] ?? 22) - 240) : Math.max(0, ownFloorTemp - 160))
          : Math.max(0, ownFloorTemp - 130);
        if (proxTemp > 210 || compCharTemp > 210) {
          const driveTemp = Math.max(proxTemp, compCharTemp + 160);
          const heatRate = Math.min(1.0, Math.max(0, (driveTemp - 210) / 480));
          const targetBurn = Math.min(0.95, Math.max(0, (driveTemp - 210) / 560));
          const nextBurn = Math.min(0.95, block.uniforms.uBurnAmount.value + dt * 0.042 * heatRate);
          block.uniforms.uBurnAmount.value = Math.max(block.uniforms.uBurnAmount.value, Math.min(targetBurn, nextBurn));
          const targetEmber = driveTemp > 310 ? Math.min(0.92, (driveTemp - 310) / 440) : 0;
          if (targetEmber > block.uniforms.uEmberGlow.value) {
            block.uniforms.uEmberGlow.value = Math.min(targetEmber, block.uniforms.uEmberGlow.value + dt * 0.65);
          } else {
            block.uniforms.uEmberGlow.value = Math.max(targetEmber, block.uniforms.uEmberGlow.value - dt * 0.28);
          }
        } else {
          block.uniforms.uEmberGlow.value = Math.max(0, block.uniforms.uEmberGlow.value - dt * 0.35);
        }
      }

      const sag = block.sagAmount ?? 0;
      if (sag > maxBlockSag) maxBlockSag = sag;
      if (sag > 0.01) {
        const tremor = block.collapsing ? Math.sin(elapsed * 44 + block.id * 1.7) * 0.022 : 0;
        const localX = block.origPos.x - house.offsetX;
        const localZ = block.origPos.z - house.offsetZ;
        block.mesh.position.y = block.origPos.y - sag * (block.isSlab ? 0.16 : 0.07) + tremor * 0.5;
        block.mesh.position.x = block.origPos.x + tremor;
        block.mesh.rotation.z = (localX >= 0 ? -1 : 1) * sag * (block.isSlab ? 0.045 : 0.065);
        block.mesh.rotation.x = (localZ >= 0 ? -1 : 1) * sag * 0.025;
        // Stressed / collapsing blocks shed fine plaster dust & occasional masonry pebbles
        if ((block.collapsing && Math.random() < 0.24) || (stress > 0.55 && Math.random() < 0.04)) {
          spawnParticle(
            'dust',
            block.mesh.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, -0.25, (Math.random() - 0.5) * 0.8)),
            new THREE.Vector3((Math.random() - 0.5) * 0.45, -0.35, (Math.random() - 0.5) * 0.45),
            block.floor,
            0.55,
            0.65,
            house.index
          );
        }
      }
    }
  }

  // Assign pooled fire PointLights to the brightest active fires (and toggle shadow casting only when burning!)
  if (_activeFireLightCandidates.length > 1) {
    _activeFireLightCandidates.sort((a, b) => b.intensity - a.intensity);
  }
  let totalFireGlow = 0;
  for (let i = 0; i < fireLightPool.length; i++) {
    const pl = fireLightPool[i];
    const cand = _activeFireLightCandidates[i];
    if (cand) {
      pl.position.copy(cand.pos);
      pl.intensity = cand.intensity;
      totalFireGlow += cand.intensity;
    } else {
      pl.intensity = 0;
    }
  }
  const normalizedFireGlow = Math.min(1.0, totalFireGlow / 6.5);
  skyDomeMat.uniforms.uFireHaze.value = normalizedFireGlow;
  if (particlePools.smoke.material.uniforms?.uFireGlow) {
    particlePools.smoke.material.uniforms.uFireGlow.value = normalizedFireGlow;
  }
  if (particlePools.steam.material.uniforms?.uFireGlow) {
    particlePools.steam.material.uniforms.uFireGlow.value = normalizedFireGlow;
  }
  if (particlePools.dust.material.uniforms?.uFireGlow) {
    particlePools.dust.material.uniforms.uFireGlow.value = normalizedFireGlow;
  }

  let dmFlamerAudioBoost = 0;
  let dmWatergunSpraying = false;
  if (gameMode === GAME_MODES.DEATHMATCH && activeDeathmatch) {
    for (let i = 0; i < activeDeathmatch.fighters.length; i++) {
      const f = activeDeathmatch.fighters[i];
      if (f.firingWeapon && f.weapon) {
        if (f.weapon.type === WEAPON_TYPES.FLAMETHROWER) dmFlamerAudioBoost += 2.2;
        else if (f.weapon.type === WEAPON_TYPES.WATERGUN) dmWatergunSpraying = true;
      }
    }
  }
  audio.update(totalActiveFires + dmFlamerAudioBoost, (isPointerDown && tool === 'water') || dmWatergunSpraying, totalWaterfallFlow * 18.0, totalTornadoIntensity, floodIntensity, quakeIntensity);

  // Step GPU-instanced tumbling jagged glass shards (1 draw call, swap-remove on expiry)
  for (let i = debrisShards.length - 1; i >= 0; i--) {
    const s = debrisShards[i];
    s.life -= dt * 0.22;
    if (s.life <= 0) {
      debrisShards[i] = debrisShards[debrisShards.length - 1];
      debrisShards.pop();
      continue;
    }
    s.vel.y -= 9.81 * dt;
    for (let k = 0; k < activeTornadoes.length; k++) {
      const wind = computeTornadoWindAt(activeTornadoes[k], s.pos);
      if (wind.inInfluence) {
        s.vel.x += (wind.vx - s.vel.x) * Math.min(1, dt * 3.8);
        s.vel.y += (wind.vy + 4.5 - s.vel.y) * Math.min(1, dt * 3.2);
        s.vel.z += (wind.vz - s.vel.z) * Math.min(1, dt * 3.8);
      }
    }
    s.pos.addScaledVector(s.vel, dt);
    _rubbleEuler.setFromQuaternion(s.quat);
    _rubbleEuler.x += s.spin.x * dt;
    _rubbleEuler.y += s.spin.y * dt;
    _rubbleEuler.z += (s.spin.z ?? 0) * dt;
    s.quat.setFromEuler(_rubbleEuler);

    const shardGround = getSupportingFloorY(s.pos.x, s.pos.y, s.pos.z) + 0.02;
    if (!s.splashed && hasAnyWater && s.vel.y < -0.8) {
      const shardHouse = getHouseAt(s.pos.x, s.pos.z);
      if (shardHouse) {
        const sf = Math.max(0, Math.min(NUM_FLOORS - 1, Math.floor((s.pos.y + 0.05) / FLOOR_HEIGHT)));
        const swf = shardHouse.waterFloors[sf];
        if (swf && swf.grid.isActive()) {
          const wd = swf.getDepthAt(s.pos.x, s.pos.z);
          if (wd > 0.015 && s.pos.y <= sf * FLOOR_HEIGHT + wd + 0.02) {
            s.splashed = true;
            swf.addSplashImpulse(s.pos.x, s.pos.z, 0.14, 0.24);
            s.vel.multiplyScalar(0.35);
          }
        }
      } else if (outdoorWater.grid.isActive()) {
        const outSample = outdoorWater.sampleSurfaceAt(s.pos.x, s.pos.z);
        if (outSample && outSample.depth > 0.015) {
          const surfY = outdoorWater.baseY + (outSample.bedY ?? 0) + outSample.depth;
          if (s.pos.y <= surfY + 0.02) {
            s.splashed = true;
            outdoorWater.addSplashImpulse(s.pos.x, s.pos.z, 0.16, 0.36);
            s.vel.multiplyScalar(0.35);
          }
        }
      }
    }
    if (s.pos.y <= shardGround) {
      s.pos.y = shardGround;
      s.vel.set(s.vel.x * 0.42, Math.abs(s.vel.y) * 0.26, s.vel.z * 0.42);
      s.spin.multiplyScalar(0.5);
      if (s.vel.lengthSq() < 0.02) {
        s.vel.set(0, 0, 0);
        s.spin.set(0, 0, 0);
        s.settled = true;
      }
    }
  }
  const prevShardCount = glassShardInstMesh.count;
  glassShardInstMesh.count = debrisShards.length;
  if (debrisShards.length > 0) {
    let anyShardDirty = prevShardCount !== debrisShards.length;
    for (let i = 0; i < debrisShards.length; i++) {
      const s = debrisShards[i];
      if (!s.settled || anyShardDirty) {
        _rubbleMat4.compose(s.pos, s.quat, s.scale);
        glassShardInstMesh.setMatrixAt(i, _rubbleMat4);
        anyShardDirty = true;
      }
    }
    if (anyShardDirty) {
      glassShardInstMesh.instanceMatrix.needsUpdate = true;
    }
  }

  if (maxBlockSag > 0.45) {
    audio.playStructuralCreak();
  }

  let destroyedBlockCount = 0;
  for (let i = 0; i < structuralBlocks.length; i++) {
    if (structuralBlocks[i].destroyed) destroyedBlockCount++;
  }
  if (destroyedBlockCount !== _lastSyncedDestroyedBlocks) {
    _lastSyncedDestroyedBlocks = destroyedBlockCount;
    physics.syncStaticBlocks(structuralBlocks);
  }
  physics.step(dt, getWaterSurfaceAt, {
    hasAnyWater,
    tornadoes: activeTornadoes,
    flashFlood: activeFlashFlood,
    earthquake: activeEarthquake,
    onBodyWake: (wake) => {
      if (wake.floor === -1 || wake.houseIndex === -1) {
        outdoorWater.addSplashImpulse(wake.x, wake.z, wake.strength, Math.max(0.45, wake.radius * 1.25), wake.vx * 0.4, wake.vz * 0.4);
        return;
      }
      const wf = houses[wake.houseIndex ?? 0]?.waterFloors[wake.floor];
      if (wf) {
        wf.addSplashImpulse(wake.x, wake.z, wake.strength, wake.radius, wake.vx * 0.4, wake.vz * 0.4);
      }
    },
    onImpact: (impact) => {
      totalImpactCount++;
      const hitPos = new THREE.Vector3(impact.pos.x, impact.pos.y, impact.pos.z);
      const hitFloor = Math.max(0, Math.min(NUM_FLOORS - 1, Math.floor((impact.pos.y + 0.15) / FLOOR_HEIGHT)));
      const impactHouse = impact.tag?.houseIndex != null ? houses[impact.tag.houseIndex] : getHouseAt(impact.pos.x, impact.pos.z);
      const intensity = Math.min(1.0, impact.impulse / 14.0 + impact.deltaSpeed * 0.07);

      if (intensity > 0.16) {
        audio.playDebrisImpact(intensity, impact.materialType);
      }
      if (impact.impulse > 2.2) {
        spawnDustBurst(hitPos, hitFloor, Math.min(6, 2 + Math.floor(intensity * 4)), 0.55 + intensity * 0.55, 1.1 + intensity * 1.2);
      }
      if (impact.impulse > 7.5) {
        addCameraShake(Math.min(0.42, intensity * 0.38));
      }

      // Welded tipping building superstructure shatters dynamically on heavy ground/floor impact
      if (impact.tag?.type === 'tippingAssembly' && !impact.tag.fractured && (impact.downwardStop > 2.0 || impact.deltaSpeed > 2.6)) {
        impact.tag.fractured = true;
        const rem = impact.tag.remnantRef;
        if (rem) {
          rem.mesh.visible = false;
          if (rem.bodyId != null) {
            physics.removeDynamicBody(rem.bodyId);
            rem.bodyId = null;
          }
          rem.settled = true;
        }
        spawnRubbleChunks(hitPos, impact.tag.colorHex ?? 0x9ca3af, Math.max(8, Math.round(14 * MOBILE_FX_SCALE)), 1.3, 2.1, 'masonry');
        spawnTimberSplinters(hitPos, Math.max(4, Math.round(6 * MOBILE_FX_SCALE)), 1.1, 0x6b4423, null, 0.9);
        spawnDustBurst(hitPos, hitFloor, Math.max(6, Math.round(10 * MOBILE_FX_SCALE)), 1.35, 2.6);
        audio.playCollapseRumble();
        addCameraShake(0.45);
      }

      // Secondary shattering when heavy jagged wall slabs slam into the floor or lower structures
      if (impact.tag?.type === 'wallSection' && !impact.tag.fractured && (impact.downwardStop > 2.6 || impact.deltaSpeed > 3.2)) {
        impact.tag.fractured = true;
        spawnRubbleChunks(hitPos, impact.tag.colorHex ?? 0x9ca3af, Math.max(3, Math.round(5 * MOBILE_FX_SCALE)), 0.55, 2.05, 'masonry');
        spawnDustBurst(hitPos, hitFloor, Math.max(3, Math.round(5 * MOBILE_FX_SCALE)), 0.85, 1.8);
        audio.playImpactCrunch();
      }

      // Secondary shattering & progressive pancake collapse when heavy upper slab sections slam downward
      if (impact.tag?.type === 'slabSection' && !impact.tag.fractured && impact.downwardStop > 3.2) {
        impact.tag.fractured = true;
        spawnRubbleChunks(hitPos, impact.tag.colorHex ?? 0x64748b, 5, 0.75, impact.tag.isRoof ? 1.9 : 0.65, impact.materialType);
        if (!impact.tag.isRoof) {
          spawnTimberSplinters(hitPos, 4, 0.85, 0x6b4423, null, 0.85);
          audio.playWoodSnap();
        }
        spawnDustBurst(hitPos, hitFloor, 7, 1.15, 2.2);

        // Apply pancake impact load to an intact slab on hitFloor using physical falling mass & drop height (E = m*g*h)
        if (hitFloor >= 1 && impactHouse) {
          const slabMass = impact.tag.isRoof ? 680 : 340;
          const dropH = Math.max(1.2, (impact.downwardStop * impact.downwardStop) / (2 * 9.81));
          applyCollapseImpactDamage({
            blocks: impactHouse.structuralBlocks,
            targetFloor: hitFloor,
            impactPos: impact.pos,
            fallingMass: slabMass,
            dropHeight: dropH,
            impactEnergy: Math.min(3.0, impact.energy * 0.04 + impact.downwardStop * 0.25),
            onBlockDestroyed: (b, reason) => spawnBlockFracture(b, hitPos, null, reason)
          });
        }

        // Knock over nearby standing furniture under falling slab impact
        const targetItems = impactHouse ? impactHouse.flammables : flammables;
        for (const item of targetItems) {
          if (item.shattered || item.fallen || item.isStructural || item.floor !== hitFloor) continue;
          if (item.group.position.distanceTo(hitPos) < 1.65) {
            if (item.shatterType === 'ceramic' || item.shatterType === 'electronics') {
              shatterFurnitureItem(item, hitPos);
            } else {
              item.fallen = true;
            }
          }
        }
      }

      // Brittle props shatter when dropped from height onto a hard floor
      if (impact.tag?.type === 'flammable' && impact.deltaSpeed > 3.4) {
        const dropped = impact.tag.item;
        if (dropped && !dropped.shattered && (dropped.shatterType === 'ceramic' || dropped.shatterType === 'electronics')) {
          shatterFurnitureItem(dropped, hitPos);
        }
      }

      // Dynamic Filipino town props (jeepneys, tricycles, carts, crates, monoblocks) take kinetic crash damage & crush nearby fragile props!
      if (impact.tag?.type === 'townProp' && impact.deltaSpeed > 3.2) {
        const crashed = filipinoTownState.byId.get(impact.tag.objId);
        if (crashed && !crashed.destroyed) {
          const impactDmg = Math.min(crashed.maxHp * 0.72, (impact.deltaSpeed - 2.6) * 0.14);
          if (impactDmg > 0.04) {
            applyTownObjectDamage(crashed, impactDmg, {
              reason: 'slam',
              impactPoint: hitPos,
              subtle: impact.deltaSpeed < 5.2
            });
          }
          // Heavy hurled vehicles (jeepneys/tricycles) crush nearby street props on impact!
          if (impact.impulse > 8.5 && (crashed.kind === 'jeepney' || crashed.kind === 'tricycle')) {
            for (let oi = 0; oi < filipinoTownState.objects.length; oi++) {
              const other = filipinoTownState.objects[oi];
              if (!other || other.destroyed || other.id === crashed.id) continue;
              if (distanceToTownObjectAABB(other, hitPos.x, hitPos.y, hitPos.z) < 2.2) {
                applyTownObjectDamage(other, Math.min(0.85, impact.impulse * 0.04), {
                  reason: 'slam',
                  impactPoint: hitPos,
                  subtle: true
                });
              }
            }
          }
        }
      }

      // Detached Filipino town building roofs, domes, upper tiers, toppling palms/poles/hoops/arches:
      // secondary shattering & crush damage on heavy ground/structure impact (just like house slabSection!)
      if (impact.tag?.type === 'townSection' && !impact.tag.fractured && (impact.downwardStop > 2.8 || impact.deltaSpeed > 3.8)) {
        impact.tag.fractured = true;
        const secMat = impact.tag.materialType || 'masonry';
        const secCol = impact.tag.colorHex ?? 0x64748b;
        if (secMat === 'wood') {
          spawnTimberSplinters(hitPos, Math.max(3, Math.round(5 * MOBILE_FX_SCALE)), 0.85, secCol, null, 0.9);
          audio.playWoodSnap();
        } else {
          spawnRubbleChunks(hitPos, secCol, Math.max(3, Math.round(5 * MOBILE_FX_SCALE)), 0.85, secMat === 'metal' ? 1.9 : 2.0, secMat === 'metal' ? 'metal' : 'masonry');
          audio.playImpactCrunch();
        }
        if ((impact.tag.glassCount ?? 0) > 0) {
          spawnGlassShards(hitPos, 0, null, 0.95);
          audio.playGlassShatter();
        }
        if (impact.tag.electrical) {
          for (let si = 0; si < Math.max(4, Math.round(8 * MOBILE_FX_SCALE)); si++) {
            spawnParticle(
              'spark',
              hitPos.clone(),
              new THREE.Vector3((Math.random() - 0.5) * 4.5, 0.8 + Math.random() * 2.4, (Math.random() - 0.5) * 4.5),
              0,
              0.14,
              1.1,
              -1
            );
          }
        }
        spawnDustBurst(hitPos, 0, Math.max(4, Math.round(7 * MOBILE_FX_SCALE)), 1.15, 2.2);
        addCameraShake(Math.min(0.36, 0.14 + impact.deltaSpeed * 0.03));

        // Crush / impact damage to any nearby street objects or lower building parts under the falling section!
        const crushDmg = Math.min(0.95, 0.22 + impact.energy * 0.015 + impact.downwardStop * 0.08);
        for (let oi = 0; oi < filipinoTownState.objects.length; oi++) {
          const other = filipinoTownState.objects[oi];
          if (!other || other.destroyed || other.id === impact.tag.objId) continue;
          if (distanceToTownObjectAABB(other, hitPos.x, hitPos.y, hitPos.z) < 2.1) {
            applyTownObjectDamage(other, crushDmg, {
              reason: 'slam',
              impactPoint: hitPos,
              subtle: true
            });
          }
        }
      }
    }
  });

  // Step persistent tumbling masonry rubble, buoyant timber splinters & structural remnants (zero array spread!)
  let anyRubbleMoved = rubbleColorDirty;
  let anyTimberMoved = timberColorDirty;
  const debrisGroups = [rubbleChunks, timberChunks, remnantMeshes];
  let debrisGlobalIdx = 0;

  for (let gIdx = 0; gIdx < debrisGroups.length; gIdx++) {
    const group = debrisGroups[gIdx];
    for (let i = 0; i < group.length; i++) {
      const r = group[i];
      const idx = debrisGlobalIdx++;
      const rPos = r.mesh ? r.mesh.position : r.pos;
      const rQuat = r.mesh ? r.mesh.quaternion : r.quat;
      if (r.bodyId != null && physics.ready) {
        const st = physics.getBodyState(r.bodyId);
        if (st) {
          if (!st.sleeping || !r.settled) {
            rPos.set(st.translation.x, st.translation.y, st.translation.z);
            rQuat.set(st.rotation.x, st.rotation.y, st.rotation.z, st.rotation.w);
            if (gIdx === 0) anyRubbleMoved = true;
            else if (gIdx === 1) anyTimberMoved = true;
          }
          if (!r._wasInWater && st.inWater && st.linvel.y < -0.75) {
            const rf = Math.max(0, Math.min(NUM_FLOORS - 1, Math.floor((st.translation.y + 0.05) / FLOOR_HEIGHT)));
            emitWaterEntrySplash(st.translation, rf, st.linvel.y);
          }
          r._wasInWater = st.inWater;
          r.settled = st.sleeping;
          // Detach settled rubble/timber Rapier bodies after resting 2.2s (keeps visual on ground, cuts physics load >5x!)
          if ((gIdx === 0 || gIdx === 1) && st.sleeping && !st.inWater && activeTornadoes.length === 0 && !(activeEarthquake && activeEarthquake.active)) {
            r._sleepAge = (r._sleepAge || 0) + dt;
            if (r._sleepAge >= 2.2) {
              physics.removeDynamicBody(r.bodyId);
              r.bodyId = null;
              r.vel.set(0, 0, 0);
              r.spin.set(0, 0, 0);
              r.settled = true;
            }
          } else {
            r._sleepAge = 0;
          }
        }
        continue;
      }

      const rDensity = r.density ?? 1.8;
      const rSurf = hasAnyWater ? getWaterSurfaceAt(rPos.x, rPos.y, rPos.z, r.halfH) : null;
      const rBuoy = rSurf
        ? computeBuoyancyStep({
            y: rPos.y,
            halfH: r.halfH,
            density: rDensity,
            linvel: r.vel,
            waterDepth: rSurf.depth,
            surfaceY: rSurf.surfaceY,
            waterVx: rSurf.vx,
            waterVz: rSurf.vz,
            slopeX: rSurf.slopeX,
            slopeZ: rSurf.slopeZ,
            dt,
            bobPhase: elapsed * 2.6 + idx * 1.13
          })
        : null;

      if (r.settled) {
        let wokenByWind = false;
        for (let k = 0; k < activeTornadoes.length; k++) {
          const w = computeTornadoWindAt(activeTornadoes[k], rPos);
          if (w.inInfluence && w.speed > 6.0) {
            wokenByWind = true;
            break;
          }
        }
        if ((rBuoy && rBuoy.shouldWake) || wokenByWind) {
          r.settled = false;
        } else {
          continue;
        }
      }

      if (gIdx === 0) anyRubbleMoved = true;
      else if (gIdx === 1) anyTimberMoved = true;

      r.vel.y -= 9.81 * dt;
      for (let k = 0; k < activeTornadoes.length; k++) {
        const wfRes = computeTornadoBodyForce({
          tornado: activeTornadoes[k],
          pos: rPos,
          vel: r.vel,
          mass: 1.0,
          density: rDensity,
          halfExtents: { x: r.radius ?? 0.2, y: r.halfH, z: r.radius ?? 0.2 },
          dt
        });
        if (wfRes) {
          r.vel.x += wfRes.dv.x;
          r.vel.y += wfRes.dv.y;
          r.vel.z += wfRes.dv.z;
          r.spin.y += activeTornadoes[k].spinDir * 6.0 * dt;
        }
      }
      if (activeFlashFlood && activeFlashFlood.active) {
        const flRes = computeFloodBodyForce({
          flood: activeFlashFlood,
          pos: rPos,
          vel: r.vel,
          mass: 1.0,
          density: rDensity,
          halfExtents: { x: r.radius ?? 0.2, y: r.halfH, z: r.radius ?? 0.2 },
          dt
        });
        if (flRes) {
          r.vel.x += flRes.dv.x;
          r.vel.y += flRes.dv.y;
          r.vel.z += flRes.dv.z;
        }
      }
      if (activeEarthquake && activeEarthquake.active) {
        const qRes = computeQuakeBodyForce({
          quake: activeEarthquake,
          pos: rPos,
          vel: r.vel,
          mass: 1.0,
          halfExtents: { x: r.radius ?? 0.2, y: r.halfH, z: r.radius ?? 0.2 },
          dt
        });
        if (qRes) {
          r.vel.x += qRes.dv.x;
          r.vel.y += qRes.dv.y;
          r.vel.z += qRes.dv.z;
        }
      }
      if (rBuoy) {
        if (!r._wasInWater && r.vel.y < -0.75) {
          emitWaterEntrySplash(rPos, rSurf.floor, r.vel.y, rSurf.houseIndex);
        }
        r._wasInWater = true;
        r.vel.x += rBuoy.dv.x;
        r.vel.y += rBuoy.dv.y;
        r.vel.z += rBuoy.dv.z;
        r.spin.multiplyScalar(Math.exp(-4.0 * rBuoy.submergedFraction * dt));
      } else {
        r._wasInWater = false;
      }

      rPos.addScaledVector(r.vel, dt);
      if (rBuoy && rBuoy.isBuoyant && rSurf?.bounds) {
        const pad = r.radius ?? 0.18;
        if (rPos.x < rSurf.bounds.minX + pad) {
          rPos.x = rSurf.bounds.minX + pad;
          if (r.vel.x < 0) r.vel.x *= -0.25;
        }
        if (rPos.x > rSurf.bounds.maxX - pad) {
          rPos.x = rSurf.bounds.maxX - pad;
          if (r.vel.x > 0) r.vel.x *= -0.25;
        }
        if (rPos.z < rSurf.bounds.minZ + pad) {
          rPos.z = rSurf.bounds.minZ + pad;
          if (r.vel.z < 0) r.vel.z *= -0.25;
        }
        if (rPos.z > rSurf.bounds.maxZ - pad) {
          rPos.z = rSurf.bounds.maxZ - pad;
          if (r.vel.z > 0) r.vel.z *= -0.25;
        }
      }
      if (r.mesh) {
        r.mesh.rotation.x += r.spin.x * dt;
        r.mesh.rotation.y += r.spin.y * dt;
        r.mesh.rotation.z += r.spin.z * dt;
      } else {
        _rubbleEuler.setFromQuaternion(rQuat);
        _rubbleEuler.x += r.spin.x * dt;
        _rubbleEuler.y += r.spin.y * dt;
        _rubbleEuler.z += r.spin.z * dt;
        rQuat.setFromEuler(_rubbleEuler);
      }

      let groundY = getSupportingFloorY(rPos.x, rPos.y, rPos.z) + r.halfH;
      const radA = r.radius ?? 0.22;

      for (let ogIdx = 0; ogIdx < debrisGroups.length; ogIdx++) {
        const oGroup = debrisGroups[ogIdx];
        for (let j = 0; j < oGroup.length; j++) {
          const o = oGroup[j];
          if (o === r || !o.settled) continue;
          const oPos = o.mesh ? o.mesh.position : o.pos;
          const radB = o.radius ?? 0.22;
          const dx = rPos.x - oPos.x;
          const dz = rPos.z - oPos.z;
          const distXZ2 = dx * dx + dz * dz;
          const minDist = (radA + radB) * 0.72;
          if (distXZ2 < minDist * minDist) {
            const dy = rPos.y - oPos.y;
            const stackTop = Math.min(oPos.y + o.halfH + r.halfH, 2.2);
            if (dy > 0 && rPos.y <= stackTop + 0.15) {
              groundY = Math.max(groundY, stackTop);
            } else if (Math.abs(dy) < (r.halfH + o.halfH) * 0.85 && distXZ2 > 1e-5) {
              const distXZ = Math.sqrt(distXZ2);
              const push = (minDist - distXZ) * 0.35;
              rPos.x += (dx / distXZ) * push;
              rPos.z += (dz / distXZ) * push;
            }
          }
        }
      }

      if (rPos.y <= groundY) {
        rPos.y = groundY;
        r.vel.set(r.vel.x * 0.45, Math.abs(r.vel.y) * 0.2, r.vel.z * 0.45);
        r.spin.multiplyScalar(0.45);
        if (r.vel.lengthSq() < 0.04 && !rBuoy?.isFloating) {
          r.vel.set(0, 0, 0);
          r.spin.set(0, 0, 0);
          r.settled = true;
        }
      }
    }
  }

  rubbleInstMesh.count = rubbleChunks.length;
  if (rubbleChunks.length > 0 && (anyRubbleMoved || rubbleColorDirty)) {
    for (let i = 0; i < rubbleChunks.length; i++) {
      const r = rubbleChunks[i];
      _rubbleMat4.compose(r.pos, r.quat, r.scale);
      rubbleInstMesh.setMatrixAt(i, _rubbleMat4);
      if (rubbleColorDirty) rubbleInstMesh.setColorAt(i, r.color);
    }
    rubbleInstMesh.instanceMatrix.needsUpdate = true;
    if (rubbleColorDirty && rubbleInstMesh.instanceColor) {
      rubbleInstMesh.instanceColor.needsUpdate = true;
      rubbleColorDirty = false;
    }
  }

  timberInstMesh.count = timberChunks.length;
  if (timberChunks.length > 0 && (anyTimberMoved || timberColorDirty)) {
    for (let i = 0; i < timberChunks.length; i++) {
      const t = timberChunks[i];
      _rubbleMat4.compose(t.pos, t.quat, t.scale);
      timberInstMesh.setMatrixAt(i, _rubbleMat4);
      if (timberColorDirty) timberInstMesh.setColorAt(i, t.color);
    }
    timberInstMesh.instanceMatrix.needsUpdate = true;
    if (timberColorDirty && timberInstMesh.instanceColor) {
      timberInstMesh.instanceColor.needsUpdate = true;
      timberColorDirty = false;
    }
  }

  // Cache per-floor wall flood height & average wetness once per floor instead of per-surface
  for (const house of houses) {
    const floorAvgDepth = [0, 0, 0];
    const floorWallWet = [0, 0, 0];
    for (let f = 0; f < NUM_FLOORS; f++) {
      const wf = house.waterFloors[f];
      if (wf.grid.isActive()) {
        floorAvgDepth[f] = wf.getTotalVolume() / (wf.nx * wf.nz);
        floorWallWet[f] = Math.min(0.28, wf.getAverageWetness() * 0.25);
      }
    }
    for (const surf of house.floorSurfaces) {
      const f = surf.floor;
      surf.uniforms.uSootLevel.value = house.floorSoot[f];
      if (surf.isFloorSlab || surf.isRoof) {
        surf.uniforms.uWetness.value = 0.0;
      } else {
        surf.uniforms.uWallFloodHeight.value = floorAvgDepth[f];
        surf.uniforms.uWetness.value = floorWallWet[f];
      }
    }
  }

  // Camera basis vectors for velocity-aligned liquid droplet stretching
  _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
  _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
  _camFwd.set(0, 0, 1).applyQuaternion(camera.quaternion);

  // 4. Step GPU-Instanced Volumetric Flame/Smoke/Water/Spark Particles with Buoyant Curl & Fluid Splashes
  for (const key in particlePools) {
    particlePools[key].active = 0;
    if (particlePools[key].material.uniforms?.uTime) {
      particlePools[key].material.uniforms.uTime.value = elapsed;
    }
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    const decayRate = p.type === 'fire'
      ? 1.55
      : (p.type === 'spark'
        ? 1.25
        : (p.type === 'ripple'
          ? 1.35
          : (p.type === 'mist'
            ? 1.15
            : (p.type === 'dust'
              ? 0.48
              : (p.type === 'water' ? 0.95 : 0.42)))));
    p.life -= dt * decayRate;

    if (p.type === 'fire') {
      const swirl = Math.sin(elapsed * 8.5 + p.seed) * 0.95;
      p.vel.x += swirl * dt;
      p.vel.z += Math.cos(elapsed * 6.5 + p.seed) * 0.65 * dt;
      p.vel.y += 1.05 * dt;
      const w = p.baseScale * (0.55 + p.life * 0.5);
      const h = p.baseScale * (1.25 + (1.0 - p.life) * 0.65);
      p.scaleVec.set(w, h, 1);
    } else if (p.type === 'spark') {
      p.vel.x += Math.sin(elapsed * 12.0 + p.seed) * 1.4 * dt;
      p.vel.y -= 1.6 * dt;
      const s = p.baseScale * (0.6 + p.life * 0.45);
      p.scaleVec.set(s, s, 1);
    } else if (p.type === 'water') {
      // Realistic gravity + mild aerodynamic drag
      p.vel.y -= 9.8 * dt;
      const drag = Math.max(0.84, 1.0 - 0.65 * dt);
      p.vel.x *= drag;
      p.vel.z *= drag;
    } else if (p.type === 'mist') {
      const drag = Math.max(0.76, 1.0 - 2.6 * dt);
      p.vel.multiplyScalar(drag);
      p.vel.y += 0.32 * dt;
      const grow = p.baseScale * (0.85 + (1.0 - p.life) * 1.65);
      p.scaleVec.set(grow, grow, 1);
    } else if (p.type === 'dust') {
      // Heavy pulverized plaster/masonry dust billows outward then slowly settles
      const drag = Math.max(0.78, 1.0 - 2.1 * dt);
      p.vel.x *= drag;
      p.vel.z *= drag;
      p.vel.y = p.vel.y * drag - 0.32 * dt;
      const grow = p.baseScale * (0.8 + (1.0 - p.life) * 2.1);
      p.scaleVec.set(grow, grow, 1);
    } else if (p.type === 'ripple') {
      if (p.floor === -1 || p.houseIndex === -1) {
        p.pos.y = outdoorWater.getSurfaceYAt(p.pos.x, p.pos.z) + 0.015;
      } else {
        const pHouse = houses[p.houseIndex ?? 0];
        const wf = pHouse?.waterFloors[p.floor];
        if (wf) {
          const wd = wf.getDepthAt(p.pos.x, p.pos.z);
          p.pos.y = p.floor * FLOOR_HEIGHT + wd + 0.015;
        }
      }
      const expand = p.baseScale * (0.45 + (1.0 - p.life) * 2.15);
      p.scaleVec.set(expand, expand, 1);
    }

    // Swirl particles (dust, smoke, fire, sparks, water, mist) inside active tornado vortices
    if (p.type !== 'ripple' && activeTornadoes.length > 0) {
      for (let k = 0; k < activeTornadoes.length; k++) {
        const wind = computeTornadoWindAt(activeTornadoes[k], p.pos);
        if (wind.inInfluence) {
          const couple = p.type === 'water' ? 2.6 : (p.type === 'spark' ? 4.8 : 3.6);
          const blend = Math.min(1.0, dt * couple);
          p.vel.x += (wind.vx * 0.52 - p.vel.x) * blend;
          p.vel.y += (wind.vy * 0.45 - p.vel.y) * blend * 0.85;
          p.vel.z += (wind.vz * 0.52 - p.vel.z) * blend;
        }
      }
    }

    p.pos.addScaledVector(p.vel, dt);

    // Keep settling demolition dust above the supporting floor slab
    if (p.type === 'dust') {
      const dustFloorY = getSupportingFloorY(p.pos.x, p.pos.y + 0.2, p.pos.z) + 0.14;
      if (p.pos.y < dustFloorY) {
        p.pos.y = dustFloorY;
        p.vel.y = Math.max(0, p.vel.y * -0.15);
      }
    }

    // Falling water droplets collide cleanly with the water surface / floor slab / outdoor ground
    if (p.type === 'water' && p.vel.y < 0) {
      const dropHouse = getHouseAt(p.pos.x, p.pos.z);
      const wf = dropHouse?.waterFloors[p.floor];
      const px = p.pos.x;
      const pz = p.pos.z;
      const waterY = wf
        ? (p.floor * FLOOR_HEIGHT + wf.getDepthAt(px, pz) + 0.012)
        : (dropHouse ? (p.floor * FLOOR_HEIGHT + 0.012) : (outdoorWater.getSurfaceYAt(px, pz) + 0.012));
      if (p.pos.y <= waterY) {
        if (wf && dropHouse && p.vel.y < -2.2 && Math.abs(px - dropHouse.offsetX) < 4.0 && Math.abs(pz - dropHouse.offsetZ) < 2.8) {
          wf.addSplashImpulse(px, pz, 0.16, 0.28);
        } else if (!dropHouse && outdoorWater.grid.isActive() && p.vel.y < -2.0) {
          outdoorWater.addSplashImpulse(px, pz, 0.14, 0.36);
        }
        p.life = 0;
      }
    }

    if (p.type === 'fire' || p.type === 'smoke' || p.type === 'steam') {
      const pHouse = (p.houseIndex != null && p.houseIndex >= 0) ? (houses[p.houseIndex] ?? null) : null;
      const ceilLimit = (p.floor + 1) * FLOOR_HEIGHT - 0.18;
      const blockedAbove = pHouse ? hasCeilingAbove(p.pos.x, p.floor, p.pos.z, pHouse.index) : false;
      if (p.type === 'fire' && pHouse && p.pos.y >= ceilLimit) {
        if (blockedAbove) {
          p.pos.y = ceilLimit;
          p.vel.y *= 0.1;
          p.vel.x += (Math.random() - 0.5) * 2.2 * dt;
        } else if (p.floor < NUM_FLOORS - 1) {
          p.floor = Math.min(NUM_FLOORS - 1, Math.floor(p.pos.y / FLOOR_HEIGHT));
        }
      }

      if (p.type === 'smoke' || p.type === 'steam') {
        p.vel.x += Math.sin(elapsed * 2.6 + p.seed) * 0.55 * dt;
        // Vent buoyant smoke plumes out through the nearest broken window on this floor (indoor only)
        if (pHouse && p.pos.y > p.floor * FLOOR_HEIGHT + 1.1) {
          let nearestWin = null;
          let nearestDistSq = 12.25;
          for (let wi = 0; wi < pHouse.windows.length; wi++) {
            const w = pHouse.windows[wi];
            if (w.floor !== p.floor || !w.broken) continue;
            const ddx = w.group.position.x - p.pos.x;
            const ddz = w.group.position.z - p.pos.z;
            const d2 = ddx * ddx + ddz * ddz;
            if (d2 < nearestDistSq) {
              nearestDistSq = d2;
              nearestWin = w;
            }
          }
          if (nearestWin) {
            const ox = nearestWin.outwardDir?.x ?? 0;
            const oz = nearestWin.outwardDir?.z ?? -1;
            const targetX = nearestWin.group.position.x + ox * 0.85;
            const targetZ = nearestWin.group.position.z + oz * 0.85;
            p.vel.x += (targetX - p.pos.x) * 0.65 * dt;
            p.vel.z += (targetZ - p.pos.z) * 0.65 * dt;
          }
        }
        const ceilY = (p.floor + 1) * FLOOR_HEIGHT - 0.25;
        if (pHouse && p.pos.y >= ceilY && blockedAbove) {
          p.pos.y = ceilY;
          p.vel.y = 0;
          const toStairX = (pHouse.offsetX + 2.9) - p.pos.x;
          const toStairZ = (pHouse.offsetZ - 0.6) - p.pos.z;
          p.vel.x += (Math.sign(toStairX) * 0.65 + (Math.random() - 0.45) * 1.9) * dt;
          p.vel.z += (Math.sign(toStairZ) * 0.35 + (Math.random() - 0.45) * 1.9) * dt;
        } else if (pHouse && !blockedAbove && p.floor < NUM_FLOORS - 1) {
          p.floor = Math.min(NUM_FLOORS - 1, Math.floor(p.pos.y / FLOOR_HEIGHT));
        }
        const grow = p.baseScale * (1.0 + (1.0 - p.life) * 1.85);
        p.scaleVec.set(grow, grow, 1);
      }
    }

    if (p.life <= 0) {
      particleTypeCounts[p.poolKey]--;
      // O(1) swap-remove + recycle into free list for zero-GC steady-state particle pools
      particles[i] = particles[particles.length - 1];
      particles.pop();
      if (particleFreeList.length < 2200) particleFreeList.push(p);
      continue;
    }

    if (p.type === 'water') {
      // Align liquid droplet streak along screen-space velocity vector
      const vxScreen = p.vel.dot(_camRight);
      const vyScreen = p.vel.dot(_camUp);
      const screenSpeed = Math.hypot(vxScreen, vyScreen);
      p.quat.copy(camera.quaternion);
      if (screenSpeed > 0.15) {
        const angle = Math.atan2(-vxScreen, vyScreen);
        _rollQuat.setFromAxisAngle(_camFwd, angle);
        p.quat.premultiply(_rollQuat);
        const stretch = 1.0 + Math.min(3.4, screenSpeed * 0.36);
        p.scaleVec.set(p.baseScale * 0.44, p.baseScale * 0.56 * stretch, 1);
      } else {
        p.scaleVec.set(p.baseScale * 0.48, p.baseScale * 0.48, 1);
      }
    } else if (p.type === 'ripple') {
      p.quat.copy(_rippleFlatQuat);
    } else {
      p.quat.copy(camera.quaternion);
    }

    const pool = particlePools[p.poolKey];
    if (pool && pool.active < pool.maxCount) {
      const idx = pool.active++;
      _instMat4.compose(p.pos, p.quat, p.scaleVec);
      pool.mesh.setMatrixAt(idx, _instMat4);
      pool.attrs.aLife.setX(idx, Math.max(0, p.life));
      if (pool.attrs.aSeed) pool.attrs.aSeed.setX(idx, p.seed);
      if (pool.attrs.aIntensity) pool.attrs.aIntensity.setX(idx, p.intensity);
      if (pool.attrs.aOpacity) pool.attrs.aOpacity.setX(idx, p.opacity);
    }
  }

  for (const key in particlePools) {
    const pool = particlePools[key];
    pool.mesh.count = pool.active;
    if (pool.active > 0) {
      pool.mesh.instanceMatrix.needsUpdate = true;
      for (const attrName in pool.attrs) {
        pool.attrs[attrName].needsUpdate = true;
      }
    }
  }

  if (_statsEl) {
    let disasterPrefix = '';
    if (activeTornadoes.length > 0) {
      let anyFirenado = false;
      let maxIntensity = 0;
      for (let i = 0; i < activeTornadoes.length; i++) {
        if ((activeTornadoes[i].fireIntensity ?? 0) > 0.25) anyFirenado = true;
        if (activeTornadoes[i].intensity > maxIntensity) maxIntensity = activeTornadoes[i].intensity;
      }
      const mph = Math.round(95 + maxIntensity * 115);
      disasterPrefix += anyFirenado
        ? `🔥🌪️ ${mph}mph · `
        : `🌪️ ${activeTornadoes.length > 1 ? `${activeTornadoes.length}x ` : ''}${mph}mph · `;
    }
    if (activeFlashFlood && activeFlashFlood.active) {
      disasterPrefix += `🌊 FLOOD ${activeFlashFlood.peakDepth.toFixed(1)}m · `;
    }
    if (activeEarthquake && activeEarthquake.active) {
      disasterPrefix += `🫨 M${activeEarthquake.magnitude.toFixed(1)} · `;
    }
    if (activeMeteors.length > 0) {
      disasterPrefix += `☄️ METEOR${activeMeteors.length > 1 ? ` x${activeMeteors.length}` : ''} · `;
    }
    if (disasterPrefix.length > 0) {
      disasterPrefix = `${disasterPrefix.slice(0, -3)} | `;
    }

    let nextText;
    if (focusedHouseIndex !== null) {
      const fh = getHouseByIndex(focusedHouseIndex);
      nextText =
        `${disasterPrefix}H${fh.index + 1} — F1: ${Math.round(fh.floorTemps[0])}°C | F2: ${Math.round(fh.floorTemps[1])}°C | F3: ${Math.round(fh.floorTemps[2])}°C`;
    } else {
      let summary = disasterPrefix;
      for (let i = 0; i < houses.length; i++) {
        const h = houses[i];
        const maxT = Math.max(h.floorTemps[0], h.floorTemps[1], h.floorTemps[2]);
        summary += (i > 0 ? ' | ' : '') + `H${h.index + 1}: ${Math.round(maxT)}°C`;
      }
      nextText = summary;
    }
    if (nextText !== _lastStatsText) {
      _lastStatsText = nextText;
      _statsEl.textContent = nextText;
    }
  }
}

// Adaptive quality & dynamic resolution scaler for consistent high FPS under heavy multi-disaster loads
let _adaptiveScale = 1.0;
let _adaptiveFxScale = 1.0;
let _avgFrameMs = 16.67;
let _lastFrameTs = performance.now();
let _adaptiveCooldown = 0;

function updateAdaptiveQuality(dt) {
  const now = performance.now();
  const rawMs = Math.min(100, Math.max(2, now - _lastFrameTs));
  _lastFrameTs = now;
  _avgFrameMs = _avgFrameMs * 0.92 + rawMs * 0.08;
  _adaptiveCooldown -= dt;
  if (_adaptiveCooldown > 0) return;

  const baseDpr = Math.min(window.devicePixelRatio || 1, isMobileViewport() ? 1.35 : 1.5);
  let nextScale = _adaptiveScale;
  if (_avgFrameMs > 24.5 && _adaptiveScale > 0.72) {
    nextScale = _adaptiveScale > 0.9 ? 0.85 : 0.72;
    _adaptiveCooldown = 1.6;
  } else if (_avgFrameMs < 15.0 && _adaptiveScale < 1.0) {
    nextScale = _adaptiveScale < 0.8 ? 0.85 : 1.0;
    _adaptiveCooldown = 2.6;
  }
  if (nextScale !== _adaptiveScale) {
    _adaptiveScale = nextScale;
    _adaptiveFxScale = nextScale < 0.8 ? 0.62 : (nextScale < 0.95 ? 0.82 : 1.0);
    const targetDpr = Math.max(0.75, baseDpr * _adaptiveScale);
    renderer.setPixelRatio(targetDpr);
    composer.setPixelRatio(targetDpr);
  }
}

let _shadowFrameCounter = 0;
const _fpsEl = document.getElementById('fps-counter');
let _fpsUiTimer = 0;
let _lastRenderedFps = -1;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  // Skip simulation & GPU rendering while browser tab is hidden
  if (document.hidden) {
    _lastFrameTs = performance.now();
    return;
  }
  updateAdaptiveQuality(dt);
  _fpsUiTimer += dt;
  if (_fpsEl && _fpsUiTimer >= 0.25) {
    _fpsUiTimer = 0;
    const curFps = Math.round(1000 / Math.max(1, _avgFrameMs));
    if (curFps !== _lastRenderedFps) {
      _lastRenderedFps = curFps;
      _fpsEl.textContent = `${curFps} FPS`;
      _fpsEl.classList.toggle('fps-mid', curFps >= 30 && curFps < 50);
      _fpsEl.classList.toggle('fps-low', curFps < 30);
    }
  }
  // Adaptive directional shadow map throttling (1x at full FPS, 1/2x under load, 1/3x under heavy load)
  _shadowFrameCounter++;
  const shadowStride = _adaptiveScale < 0.8 ? 3 : (_adaptiveScale < 0.95 ? 2 : 1);
  if ((_shadowFrameCounter % shadowStride) === 0) {
    renderer.shadowMap.needsUpdate = true;
  }
  const elapsed = clock.elapsedTime;
  stepSimulation(dt, elapsed);
  cinematicPass.uniforms.uTime.value = elapsed;
  if (!isDeathmatchPlayerActive()) {
    controls.update();
  }

  if (cameraShake > 0.005) {
    // Smooth multi-frequency harmonic seismic/blast camera shake + subtle roll
    const amp = cameraShake * cameraShake * 0.16;
    const sx = (Math.sin(elapsed * 43.0) * 0.6 + Math.cos(elapsed * 71.0) * 0.4) * amp;
    const sy = (Math.cos(elapsed * 53.0) * 0.6 + Math.sin(elapsed * 89.0) * 0.4) * amp * 0.85;
    const sz = (Math.sin(elapsed * 37.0 + 1.3) * 0.6 + Math.cos(elapsed * 64.0) * 0.4) * amp * 0.65;
    const roll = Math.sin(elapsed * 31.0) * amp * 0.09;
    camera.position.x += sx;
    camera.position.y += sy;
    camera.position.z += sz;
    camera.rotation.z += roll;
    composer.render();
    camera.position.x -= sx;
    camera.position.y -= sy;
    camera.position.z -= sz;
    camera.rotation.z -= roll;
    cameraShake = Math.max(0, cameraShake - dt * 1.9);
  } else {
    cameraShake = 0;
    composer.render();
  }
}

window.__firesim = {
  getMetrics() {
    const h0 = houses[0];
    const intactWalls = structuralBlocks.filter((b) => !b.destroyed && b.isLoadBearing);
    const avgWallStress = intactWalls.length > 0
      ? intactWalls.reduce((sum, b) => sum + (b.stress ?? 0), 0) / intactWalls.length
      : 0;
    return {
      simTime: Number(simTime.toFixed(3)),
      fps: Math.round(1000 / Math.max(1, _avgFrameMs)),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      adaptiveScale: _adaptiveScale,
      gameMode,
      deathmatch: activeDeathmatch ? {
        active: activeDeathmatch.active,
        matchNumber: activeDeathmatch.matchNumber,
        killLimit: activeDeathmatch.killLimit,
        playerFighterId: activeDeathmatch.playerFighterId,
        leaderboardHidden: dmLeaderboardHidden,
        kills: [...activeDeathmatch.kills],
        totalKills: activeDeathmatch.totalKills,
        elapsed: Number(activeDeathmatch.elapsed.toFixed(2)),
        matchOver: activeDeathmatch.matchOver ? {
          winnerId: activeDeathmatch.matchOver.winnerId,
          winnerName: activeDeathmatch.matchOver.winnerName,
          kills: activeDeathmatch.matchOver.kills,
          killLimit: activeDeathmatch.matchOver.killLimit,
          message: activeDeathmatch.matchOver.message
        } : null,
        commentary: activeDeathmatch.lastCommentary,
        projectileCount: activeDeathmatch.projectiles.length,
        fireHazards: (activeDeathmatch.fireHazards || []).map((fh) => ({
          id: fh.id,
          x: Number(fh.x.toFixed(2)),
          y: Number(fh.y.toFixed(2)),
          z: Number(fh.z.toFixed(2)),
          radius: Number(fh.radius.toFixed(2)),
          intensity: Number(fh.intensity.toFixed(2))
        })),
        weapons: (activeDeathmatch.weapons || []).map((w) => ({
          id: w.id,
          type: w.type,
          name: w.name,
          x: Number(w.x.toFixed(2)),
          y: Number(w.y.toFixed(2)),
          z: Number(w.z.toFixed(2)),
          ammo: Number(w.ammo.toFixed(1)),
          heldBy: w.heldBy
        })),
        stats: { ...activeDeathmatch.stats, weaponHits: { ...activeDeathmatch.stats.weaponHits } },
        fighters: activeDeathmatch.fighters.map((f) => ({
          id: f.id,
          name: f.name,
          isPlayer: Boolean(f.isPlayer),
          hp: Number(f.hp.toFixed(1)),
          kills: f.kills,
          deaths: f.deaths,
          streak: f.streak,
          stamina: Number(f.stamina.toFixed(1)),
          state: f.state,
          actionLabel: f.actionLabel,
          x: Number(f.x.toFixed(2)),
          y: Number(f.y.toFixed(2)),
          z: Number(f.z.toFixed(2)),
          burning: f.burnTimer > 0,
          inFire: Boolean(f.inFire),
          fireDamageTaken: Number((f.fireDamageTaken || 0).toFixed(1)),
          fistHitsLanded: f.fistHitsLanded || 0,
          wet: f.wetTimer > 0,
          weapon: f.weapon ? { id: f.weapon.id, type: f.weapon.type, ammo: Number(f.weapon.ammo.toFixed(1)) } : null,
          firingWeapon: Boolean(f.firingWeapon),
          throwsLanded: f.throwsLanded,
          envHitsLanded: f.envHitsLanded,
          propsThrown: f.propsThrown,
          wallsSmashed: f.wallsSmashed,
          weaponHitsLanded: f.weaponHitsLanded ?? 0,
          inCover: Boolean(f.inCover),
          crouching: Boolean(f.crouching),
          coverUses: f.coverUses ?? 0,
          peekShotsFired: f.peekShotsFired ?? 0
        }))
      } : null,
      filipinoTown: {
        name: TOWN_NAME,
        buildingCount: FILIPINO_BUILDINGS.length,
        propCount: FILIPINO_PROPS.length,
        obstacleCount: filipinoTownState.solidObstacles.filter((o) => !o.destroyed).length,
        totalObstacles: filipinoTownState.solidObstacles.length,
        intactBuildings: filipinoTownState.objects.filter((o) => o.category === 'building' && !o.destroyed).length,
        totalDestructibleBuildings: filipinoTownState.objects.filter((o) => o.category === 'building').length,
        intactObjects: filipinoTownState.objects.filter((o) => !o.destroyed).length,
        totalObjects: filipinoTownState.objects.length,
        intactParts: filipinoTownState.allParts.filter((p) => !p.destroyed).length,
        totalParts: filipinoTownState.allParts.length,
        uprootedObjects: filipinoTownState.objects.filter((o) => o.uprooted && !o.destroyed).map((o) => o.id),
        townDynamicBodies: filipinoTownState.objects.filter((o) => o.bodyId != null).length,
        destroyedObjects: filipinoTownState.objects.filter((o) => o.destroyed).map((o) => o.id),
        burningObjects: filipinoTownState.objects.filter((o) => o.burning && !o.destroyed).map((o) => o.id)
      },
      houseCount: houses.length,
      cutawayEnabled,
      floorTemps: h0.floorTemps.map((t) => Number(t.toFixed(2))),
      floorSoot: h0.floorSoot.map((s) => Number(s.toFixed(3))),
      floorChar: h0.charFields.map((c) => Number(c.field.getAverageChar().toFixed(3))),
      floorO2: h0.floorO2.map((o) => Number(o.toFixed(3))),
      waterVolumes: h0.waterFloors.map((w) => Number(w.getTotalVolume().toFixed(4))),
      outdoorWaterVolume: Number(outdoorWater.getTotalVolume().toFixed(4)),
      outdoorWaterPhysicalVolume: Number(outdoorWater.getPhysicalVolume().toFixed(4)),
      outdoorWaterWetness: Number(outdoorWater.getAverageWetness().toFixed(4)),
      activeFires: flammables.filter((f) => f.burning).length,
      activeTornadoes: activeTornadoes.length,
      tornadoes: activeTornadoes.map((t) => ({
        id: t.id,
        x: Number(t.x.toFixed(2)),
        z: Number(t.z.toFixed(2)),
        anchorX: Number(t.anchorX.toFixed(2)),
        anchorZ: Number(t.anchorZ.toFixed(2)),
        age: Number(t.age.toFixed(2)),
        duration: t.duration,
        intensity: Number(t.intensity.toFixed(3)),
        fireIntensity: Number((t.fireIntensity ?? 0).toFixed(3)),
        waterIntensity: Number((t.waterIntensity ?? 0).toFixed(3))
      })),
      flashFlood: activeFlashFlood && activeFlashFlood.active ? {
        active: true,
        phase: activeFlashFlood.phase,
        waveFrontX: Number(activeFlashFlood.waveFrontX.toFixed(2)),
        intensity: Number(activeFlashFlood.intensity.toFixed(3)),
        peakDepth: Number(activeFlashFlood.peakDepth.toFixed(2)),
        surgeCount: activeFlashFlood.surgeCount
      } : null,
      earthquake: activeEarthquake && activeEarthquake.active ? {
        active: true,
        phase: activeEarthquake.phase,
        magnitude: activeEarthquake.magnitude,
        intensity: Number(activeEarthquake.intensity.toFixed(3)),
        aftershockCount: activeEarthquake.aftershockCount
      } : null,
      activeMeteors: activeMeteors.length,
      craterCount: impactCraters.length,
      terrainCraters: terrainDeformer.craters.length,
      intactBlocks: structuralBlocks.filter((b) => !b.destroyed).length,
      totalBlocks: structuralBlocks.length,
      avgWallStress: Number(avgWallStress.toFixed(3)),
      rubbleCount: rubbleChunks.length,
      timberCount: timberChunks.length,
      impactCount: totalImpactCount,
      rupturedItems: flammables.filter((f) => f.ruptured).map((f) => f.name),
      shatteredItems: flammables.filter((f) => f.shattered).map((f) => f.name),
      particleCount: particles.length,
      windowsBroken: [0, 1, 2].map((f) => h0.windows.some((w) => w.floor === f && w.broken)),
      houses: houses.map((h) => ({
        index: h.index,
        name: h.name,
        style: h.style,
        offsetX: h.offsetX,
        offsetZ: h.offsetZ,
        floorTemps: h.floorTemps.map((t) => Number(t.toFixed(2))),
        floorSoot: h.floorSoot.map((s) => Number(s.toFixed(3))),
        floorO2: h.floorO2.map((o) => Number(o.toFixed(3))),
        waterVolumes: h.waterFloors.map((w) => Number(w.getTotalVolume().toFixed(4))),
        activeFires: h.flammables.filter((f) => f.burning).length,
        intactBlocks: h.structuralBlocks.filter((b) => !b.destroyed).length,
        totalBlocks: h.structuralBlocks.length,
        windowsBroken: [0, 1, 2].map((f) => h.windows.some((w) => w.floor === f && w.broken))
      })),
      flammables: flammables.map((item, index) => ({
        index,
        houseIndex: item.houseIndex,
        name: item.name,
        floor: item.floor,
        burning: item.burning,
        temp: Number(item.temp.toFixed(2)),
        fuel: Number(item.fuel.toFixed(3)),
        wetness: Number(item.wetness.toFixed(3)),
        density: item.density,
        fallen: Boolean(item.fallen),
        floating: Boolean(item.floating),
        shattered: Boolean(item.shattered),
        ruptured: Boolean(item.ruptured),
        y: Number(item.group.position.y.toFixed(3))
      }))
    };
  },
  ignite(indexOrName, houseIndex = null) {
    const pool = houseIndex != null ? getHouseByIndex(houseIndex).flammables : flammables;
    const item = typeof indexOrName === 'number'
      ? pool[indexOrName]
      : pool.find((f) => f.name.toLowerCase() === String(indexOrName).toLowerCase());
    if (!item || item.shattered || item.wetness >= 0.55) return false;
    item.burning = true;
    item.temp = Math.max(item.temp, 360);
    return true;
  },
  sprayWater(floor, x, z, amount = 0.05, houseIndex = null) {
    if (floor === -1 || (houseIndex == null && !getHouseAt(x, z))) {
      outdoorWater.addWaterAt(x, z, amount, { impulse: Math.min(1.2, amount * 7.5), radius: 0.85 });
      const surfY = outdoorWater.getSurfaceYAt(x, z);
      spawnParticle('ripple', new THREE.Vector3(x, surfY + 0.015, z), new THREE.Vector3(), -1, 0.65, 1.0, -1);
      return;
    }
    const f = Math.max(0, Math.min(NUM_FLOORS - 1, floor));
    const house = houseIndex != null ? getHouseByIndex(houseIndex) : (getHouseAt(x, z) ?? houses[0]);
    const wx = houseIndex != null ? house.offsetX + x : x;
    const wz = houseIndex != null ? house.offsetZ + z : z;
    house.waterFloors[f].addWaterAt(wx, wz, amount, { impulse: Math.min(1.1, amount * 7.5), radius: 0.55 });
    if (house.floorTemps[f] > 100) {
      coolCompartmentGas(house.floorTemps, f, Math.min(1.0, amount * 3.0));
    }
    const pt = new THREE.Vector3(wx, f * FLOOR_HEIGHT + 0.2, wz);
    const wd = house.waterFloors[f].getDepthAt(wx, wz);
    spawnParticle('ripple', new THREE.Vector3(wx, f * FLOOR_HEIGHT + wd + 0.015, wz), new THREE.Vector3(), f, 0.52, 1.0, house.index);
    for (const item of house.flammables) {
      if (item.shattered) continue;
      if (item.floor === f && item.group.position.distanceTo(pt) < 1.65) {
        item.wetness = Math.min(1.0, item.wetness + 0.09);
        if (item.burning || item.temp > 120) {
          item.temp -= 55;
          spawnParticle(
            'steam',
            pt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.35, 0.15, (Math.random() - 0.5) * 0.35)),
            new THREE.Vector3((Math.random() - 0.5) * 0.5, 1.4, (Math.random() - 0.5) * 0.5),
            f,
            0.65,
            1.0,
            house.index
          );
          if (item.temp < 145) item.burning = false;
        }
      }
    }
  },
  sprayOutdoorWater(x, z, amount = 0.14) {
    outdoorWater.addWaterAt(x, z, amount, { impulse: Math.min(1.2, amount * 7.0), radius: 0.9 });
    const surfY = outdoorWater.getSurfaceYAt(x, z);
    spawnParticle('ripple', new THREE.Vector3(x, surfY + 0.015, z), new THREE.Vector3(), -1, 0.68, 1.0, -1);
  },
  getOutdoorWaterDepth(x, z) {
    return Number(outdoorWater.getDepthAt(x, z).toFixed(4));
  },
  drain() {
    drainAllWater();
  },
  spawnTornado(x = 0, z = 0, options = {}) {
    const t = spawnTornadoAt(x, z, options);
    composer.render();
    return { id: t.id, x: t.x, z: t.z };
  },
  clearTornadoes() {
    clearAllTornadoes();
    composer.render();
  },
  triggerFlashFlood(options = {}) {
    const f = triggerFlashFlood(options);
    composer.render();
    return { id: f.id, waveFrontX: f.waveFrontX, peakDepth: f.peakDepth };
  },
  clearFlashFlood() {
    clearFlashFlood();
    composer.render();
  },
  triggerEarthquake(options = {}) {
    const q = triggerEarthquake(options);
    composer.render();
    return { id: q.id, magnitude: q.magnitude };
  },
  clearEarthquake() {
    clearEarthquake();
    composer.render();
  },
  spawnMeteor(x = 0, z = 0, y = null, options = {}) {
    const m = spawnMeteorAt(x, z, y, options);
    composer.render();
    return { id: m.id, targetX: m.targetX, targetY: m.targetY, targetZ: m.targetZ };
  },
  clearMeteors() {
    clearAllMeteors();
    composer.render();
  },
  setTool(name = 'ignite') {
    setTool(name);
  },
  breachBlock(index, amount = 1.0, houseIndex = null) {
    const pool = houseIndex != null ? getHouseByIndex(houseIndex).structuralBlocks : structuralBlocks;
    const b = pool[index];
    if (!b) return false;
    const fractured = damageBlock(b, amount);
    if (fractured) {
      spawnBlockFracture(b);
    }
    return fractured;
  },
  damageTownObject(id, amount = 1.0, reason = 'breach') {
    const res = applyTownObjectDamage(id, amount, { reason });
    composer.render();
    return {
      hit: Boolean(res?.hit),
      destroyed: Boolean(res?.destroyed),
      roofDetached: Boolean(res?.roofDetached),
      upperDetached: Boolean(res?.upperDetached),
      uprooted: Boolean(res?.obj?.uprooted),
      detachedParts: (res?.detachedParts || []).map((p) => p.partKey),
      integrity: res?.obj ? Number(res.obj.integrity.toFixed(3)) : null
    };
  },
  damageTownPart(id, partKey, amount = 1.0, reason = 'breach') {
    const res = applyTownPartDamage(id, partKey, amount, { reason });
    composer.render();
    return {
      hit: Boolean(res?.hit),
      destroyed: Boolean(res?.destroyed),
      detachedParts: (res?.detachedParts || []).map((p) => p.partKey),
      partIntegrity: res?.part ? Number(res.part.integrity.toFixed(3)) : null,
      integrity: res?.obj ? Number(res.obj.integrity.toFixed(3)) : null
    };
  },
  igniteTownObject(id) {
    const ok = igniteTownObject(filipinoTownState, id, 420);
    composer.render();
    return ok;
  },
  focusHouse(indexOrNull = null) {
    focusHouse(indexOrNull);
    composer.render();
  },
  setCutaway(enabled = false) {
    setCutaway(enabled);
    composer.render();
  },
  getMode() {
    return gameMode;
  },
  setMode(mode = GAME_MODES.SANDBOX, options = {}) {
    const res = setGameMode(mode, options);
    composer.render();
    return res;
  },
  restartDeathmatch(options = {}) {
    startDeathmatchRestart(options);
    composer.render();
    return this.getMetrics().deathmatch;
  },
  spawnDeathmatchWeapon(type = WEAPON_TYPES.ASSAULT_RIFLE, x = null, z = null) {
    const w = dropDeathmatchWeaponOnGround(type, x, z);
    composer.render();
    return w ? { id: w.id, type: w.type, x: w.x, y: w.y, z: w.z, ammo: w.ammo } : null;
  },
  spawnDeathmatchFire(x = ARENA_CENTER.x, z = ARENA_CENTER.z, radius = 2.0) {
    if (!activeDeathmatch) return null;
    const gy = getSupportingFloorY(x, 1.0, z);
    const fh = spawnDeathmatchFire(activeDeathmatch, x, gy, z, { radius, intensity: 1.2, ttl: 12.0 });
    dmVisuals.sync(activeDeathmatch, simTime, 0);
    composer.render();
    return fh ? { id: fh.id, x: fh.x, y: fh.y, z: fh.z, radius: fh.radius } : null;
  },
  setDeathmatchFollowCam(enabled = true) {
    setDeathmatchFollowCam(enabled);
    return dmFollowCam;
  },
  setDeathmatchLeaderboardHidden(hidden = true) {
    return setDeathmatchLeaderboardHidden(hidden);
  },
  joinDeathmatch(fighterId = 0) {
    const f = joinDeathmatchPlayer(fighterId);
    composer.render();
    return f ? { id: f.id, name: f.name, isPlayer: f.isPlayer, hp: f.hp } : null;
  },
  leaveDeathmatch() {
    const ok = leaveDeathmatchPlayerMode();
    composer.render();
    return ok;
  },
  setDeathmatchPlayerInput(patch = {}) {
    if (!activeDeathmatch) return null;
    dmProgrammaticInputOverride = true;
    const inp = setDeathmatchPlayerInput(activeDeathmatch, patch);
    if (Number.isFinite(patch.yaw)) dmPlayerYaw = patch.yaw;
    if (Number.isFinite(patch.pitch)) dmPlayerPitch = patch.pitch;
    return inp ? { ...inp } : null;
  },
  step(dt = 0.016, steps = 1) {
    for (let i = 0; i < steps; i++) {
      stepSimulation(dt, simTime + dt);
    }
    if (!isDeathmatchPlayerActive()) {
      controls.update();
    }
    composer.render();
    return this.getMetrics();
  },
  setCameraPreset(name = 'default') {
    if (name === 'f1-closeup') {
      camera.position.set(-4.6, 2.1, 6.8);
      controls.target.set(-1.2, 1.0, 0.6);
    } else if (name === 'stairwell') {
      camera.position.set(5.2, 5.2, 8.2);
      controls.target.set(2.5, 3.8, -0.2);
    } else if (name === 'all') {
      focusHouse(null);
    } else if (/^house-[1-4]$/i.test(name)) {
      const idx = Number(name.split('-')[1]) - 1;
      focusHouse(idx);
    } else {
      focusHouse(null);
    }
    camera.updateProjectionMatrix();
    controls.update();
    composer.render();
  },
  reset() {
    location.reload();
  }
};

animate();
