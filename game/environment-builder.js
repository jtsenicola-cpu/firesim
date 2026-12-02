/**
 * Neighborhood Outdoor Environment & Daylight Lighting Builder.
 * Creates the deformable grass arena, outer horizon skirts, house lot pads,
 * sidewalks, asphalt boulevard, park plazas, instanced road stripes, streetlamps,
 * stylized trees, sun/rim lighting, and pooled dynamic fire lights.
 */
import * as THREE from 'three';
import {
  createAsphaltTextures,
  createGrassTextures,
  createConcreteTextures
} from '../engine/textures.js';
import { getRoadCurveOffsetZ, getRoadCenterZ } from './topography.js';

export function buildNeighborhoodEnvironment(scene, terrainSystem, {
  houseConfigs,
  centerX,
  centerZ,
  isMobileViewport,
  isMobileDevice
}) {
  const grassTex = createGrassTextures([48, 36]);
  const concreteTex = createConcreteTextures([6, 2]);
  const asphaltTex = createAsphaltTextures([28, 2]);

  // 4 outer horizon grass skirt strips framing OUTSIDE the 168m x 96m deformable arena
  // (never placed underneath stageGround so deep blast craters are never occluded!)
  const GROUND_DEFORM_W = 168;
  const GROUND_DEFORM_D = 96;
  const outerSkirtMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: grassTex.map,
    roughness: 0.88,
    metalness: 0.0
  });
  const outerSkirtSpecs = [
    [340, 90, centerX, centerZ - (GROUND_DEFORM_D * 0.5 + 45)],
    [340, 90, centerX, centerZ + (GROUND_DEFORM_D * 0.5 + 45)],
    [98, GROUND_DEFORM_D, centerX - (GROUND_DEFORM_W * 0.5 + 49), centerZ],
    [98, GROUND_DEFORM_D, centerX + (GROUND_DEFORM_W * 0.5 + 49), centerZ]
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

  // Subdivided deformable arena ground mesh (144m x 80m, 160 x 96 grid)
  const stageGround = terrainSystem.addSurface({
    width: GROUND_DEFORM_W,
    depth: GROUND_DEFORM_D,
    segX: 160,
    segZ: 96,
    x: centerX,
    y: -0.185,
    z: centerZ,
    material: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: grassTex.map,
      bumpMap: grassTex.bumpMap,
      bumpScale: 0.015,
      roughness: 0.86,
      metalness: 0.0
    }),
    noRaycast: false
  });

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

  const padBoxMat = new THREE.MeshStandardMaterial({
    color: 0xf4f8fc,
    map: concreteTex.map,
    bumpMap: concreteTex.bumpMap,
    bumpScale: 0.008,
    roughness: 0.80,
    metalness: 0.02
  });
  const walkBoxMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: concreteTex.map,
    roughness: 0.78,
    metalness: 0.02
  });
  for (const cfg of houseConfigs) {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(8.9, 0.03, 6.5), padBoxMat);
    pad.position.set(cfg.offsetX, -0.17, cfg.offsetZ);
    pad.receiveShadow = true;
    pad.userData.noRaycast = true;
    scene.add(pad);

    const walk = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.032, 1.35), walkBoxMat);
    walk.position.set(cfg.offsetX + 3.075, -0.168, cfg.offsetZ + 3.55);
    walk.receiveShadow = true;
    walk.userData.noRaycast = true;
    scene.add(walk);
  }

  const streetLen = 136.0;
  const sidewalk = terrainSystem.addSurface({
    width: streetLen,
    depth: 1.45,
    segX: 136,
    segZ: 2,
    x: centerX,
    y: -0.1325,
    z: 4.35,
    material: walkwayMat,
    noRaycast: true,
    curveZFn: getRoadCurveOffsetZ
  });

  const southSidewalk = terrainSystem.addSurface({
    width: streetLen,
    depth: 1.45,
    segX: 136,
    segZ: 2,
    x: centerX,
    y: -0.1325,
    z: 13.05,
    material: walkwayMat,
    noRaycast: true,
    curveZFn: getRoadCurveOffsetZ
  });

  const road = terrainSystem.addSurface({
    width: streetLen + 18.0,
    depth: 7.2,
    segX: 148,
    segZ: 8,
    x: centerX,
    y: -0.163,
    z: 8.7,
    material: new THREE.MeshStandardMaterial({
      color: 0xe6eef8,
      vertexColors: true,
      map: asphaltTex.map,
      bumpMap: asphaltTex.bumpMap,
      bumpScale: 0.012,
      roughness: 0.80,
      metalness: 0.04
    }),
    noRaycast: true,
    curveZFn: getRoadCurveOffsetZ
  });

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
    terrainSystem.addSurface({
      width: pw,
      depth: pd,
      segX: Math.max(4, Math.round(pw)),
      segZ: Math.max(4, Math.round(pd)),
      x: px,
      y: -0.157,
      z: pz,
      material: lotPadMat,
      noRaycast: true
    });
  }

  // Yellow boulevard stripes that sink/disappear inside blast craters
  const stripeGeom = new THREE.PlaneGeometry(2.1, 0.16);
  stripeGeom.rotateX(-Math.PI / 2);
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xffe600 });
  const stripeCount = 34;
  const stripeInst = new THREE.InstancedMesh(stripeGeom, stripeMat, stripeCount);
  stripeInst.userData.noRaycast = true;
  const _envMat4 = new THREE.Matrix4();
  const _stripePos = new THREE.Vector3();
  const _stripeQuat = new THREE.Quaternion();
  const _stripeScale = new THREE.Vector3(1, 1, 1);
  const _yAxis = new THREE.Vector3(0, 1, 0);
  function syncRoadStripesToTerrain() {
    for (let i = 0; i < stripeCount; i++) {
      const sx = centerX - (stripeCount - 1) * 2.1 + i * 4.2;
      const sz = getRoadCenterZ(sx);
      const craterDy = terrainSystem.deformer.getCraterDeltaAt(sx, sz);
      if (craterDy < -0.12) {
        _envMat4.makeScale(0, 0, 0);
      } else {
        const dy = terrainSystem.getDeltaAt(sx, sz);
        const slopeZ = (getRoadCenterZ(sx + 0.5) - getRoadCenterZ(sx - 0.5));
        const yaw = -Math.atan2(slopeZ, 1.0);
        _stripePos.set(sx, -0.158 + dy, sz);
        _stripeQuat.setFromAxisAngle(_yAxis, yaw);
        _envMat4.compose(_stripePos, _stripeQuat, _stripeScale);
      }
      stripeInst.setMatrixAt(i, _envMat4);
    }
    stripeInst.instanceMatrix.needsUpdate = true;
  }
  syncRoadStripesToTerrain();
  scene.add(stripeInst);

  // Warm neighborhood streetlamps along the curved boulevard & hillside park paths
  const lampPostSpots = [
    [-32.2, getRoadCenterZ(-32.2) - 3.82], [-19.5, getRoadCenterZ(-19.5) - 3.82], [-5.2, getRoadCenterZ(-5.2) - 3.82],
    [5.3, getRoadCenterZ(5.3) - 3.82], [15.9, getRoadCenterZ(15.9) - 3.82], [26.5, getRoadCenterZ(26.5) - 3.82],
    [37.0, getRoadCenterZ(37.0) - 3.82], [48.5, getRoadCenterZ(48.5) - 3.82], [60.0, getRoadCenterZ(60.0) - 3.82],
    [-24.0, getRoadCenterZ(-24.0) + 3.9], [-8.0, getRoadCenterZ(-8.0) + 3.9], [15.9, getRoadCenterZ(15.9) + 3.9],
    [39.5, getRoadCenterZ(39.5) + 3.9], [56.0, getRoadCenterZ(56.0) + 3.9],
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
    const baseElev = terrainSystem.getBaseElevationAt(lx, lz);
    _envMat4.makeTranslation(lx, 2.02 + baseElev, lz);
    poleInst.setMatrixAt(i, _envMat4);
    _envMat4.makeTranslation(lx, 4.25 + baseElev, lz);
    bulbInst.setMatrixAt(i, _envMat4);
    _envMat4.makeTranslation(lx, -0.15 + baseElev, lz + 0.4);
    poolInst.setMatrixAt(i, _envMat4);
  }
  poleInst.instanceMatrix.needsUpdate = true;
  bulbInst.instanceMatrix.needsUpdate = true;
  poolInst.instanceMatrix.needsUpdate = true;
  scene.add(poleInst, bulbInst, poolInst);

  // Stylized trees framing the expanded neighborhood & outer woods (2 instanced draw calls)
  const treeSpots = [
    [-6.2, -3.2, 1.15], [-5.8, 1.9, 0.9], [5.3, -4.6, 1.25], [15.9, -4.8, 1.1],
    [26.5, -4.5, 1.2], [37.2, -3.8, 1.15], [37.2, 3.0, 0.95], [10.6, -7.5, 1.35], [21.2, -7.8, 1.3],
    [-44.5, -24.5, 1.35], [-26.0, -24.0, 1.2], [-14.0, -23.5, 1.25], [-44.5, -9.5, 1.3],
    [-15.5, -2.5, 1.1], [-44.5, 13.5, 1.25], [-26.5, 27.5, 1.35], [-10.0, 16.0, 1.15],
    [1.0, -24.2, 1.3], [14.0, -25.0, 1.4], [28.0, -24.5, 1.3], [44.5, -23.5, 1.25],
    [-2.5, 27.8, 1.3], [6.2, 17.0, 1.1], [26.2, 17.0, 1.15], [37.5, 27.5, 1.35], [27.2, 28.2, 1.25],
    [44.0, -6.5, 1.15], [56.5, -23.5, 1.35], [75.5, -23.5, 1.3], [75.5, -2.5, 1.2],
    [75.5, 13.5, 1.25], [56.0, 27.8, 1.35], [42.5, 16.0, 1.1]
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
    const baseElev = terrainSystem.getBaseElevationAt(tx, tz);
    _envPos.set(tx, -0.18 + baseElev + 0.9 * sc, tz);
    _envScale.set(sc, sc, sc);
    _envMat4.compose(_envPos, _envQuat, _envScale);
    trunkInst.setMatrixAt(i, _envMat4);
    _envPos.set(tx, -0.18 + baseElev + 2.35 * sc, tz);
    _envScale.set(sc * 1.05, sc * 1.2, sc * 1.05);
    _envMat4.compose(_envPos, _envQuat, _envScale);
    crownInst.setMatrixAt(i, _envMat4);
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  crownInst.instanceMatrix.needsUpdate = true;
  scene.add(trunkInst, crownInst);

  // Sun-Drenched Daylight Lighting
  scene.add(new THREE.HemisphereLight(0x8ce8ff, 0x3b4d8a, 0.92));

  const keyLight = new THREE.DirectionalLight(0xfff9e6, 1.55);
  keyLight.position.set(centerX - 18, 36, 26);
  keyLight.target.position.set(centerX, 2, 2);
  scene.add(keyLight.target);
  keyLight.castShadow = true;
  const shadowRes = isMobileViewport() ? 1024 : 2048;
  keyLight.shadow.mapSize.set(shadowRes, shadowRes);
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 165;
  keyLight.shadow.camera.left = -74;
  keyLight.shadow.camera.right = 74;
  keyLight.shadow.camera.top = 44;
  keyLight.shadow.camera.bottom = -42;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.035;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x38e8ff, 0.68);
  rimLight.position.set(centerX + 16, 14, -14);
  scene.add(rimLight);

  // Pooled Dynamic Fire PointLights
  const maxFireLights = isMobileDevice ? 3 : 4;
  const fireLightPool = [];
  for (let i = 0; i < maxFireLights; i++) {
    const pl = new THREE.PointLight(0xff6b1a, 0, 11.5, 1.45);
    pl.position.set(centerX, 1.2, 0);
    pl.castShadow = false;
    scene.add(pl);
    fireLightPool.push(pl);
  }

  // Pre-allocated tornado storm light
  const tornadoStormLight = new THREE.PointLight(0x93c5fd, 0, 28, 1.4);
  tornadoStormLight.position.set(centerX, 8, 0);
  scene.add(tornadoStormLight);

  return {
    stageGround,
    sidewalk,
    southSidewalk,
    lotPadMat,
    walkwayMat,
    road,
    streetLen,
    lampPostSpots,
    treeSpots,
    syncRoadStripesToTerrain,
    keyLight,
    rimLight,
    fireLightPool,
    tornadoStormLight
  };
}
