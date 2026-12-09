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

  // Multi-cluster organic trees framing the expanded neighborhood & outer woods (2 instanced draw calls)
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
  const trunkGeom = new THREE.CylinderGeometry(0.11, 0.21, 2.0, 8);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.86 });
  const trunkInst = new THREE.InstancedMesh(trunkGeom, trunkMat, treeSpots.length);
  trunkInst.castShadow = true;
  trunkInst.receiveShadow = true;
  trunkInst.userData.noRaycast = true;

  // 3 organic overlapping foliage clusters per tree for natural silhouette & internal self-shadowing
  const crownGeom = new THREE.IcosahedronGeometry(0.95, 1);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x24d15a, roughness: 0.72, flatShading: true });
  const clustersPerTree = 3;
  const crownInst = new THREE.InstancedMesh(crownGeom, crownMat, treeSpots.length * clustersPerTree);
  crownInst.castShadow = true;
  crownInst.receiveShadow = true;
  crownInst.userData.noRaycast = true;
  const _envPos = new THREE.Vector3();
  const _envQuat = new THREE.Quaternion();
  const _envScale = new THREE.Vector3();
  const _clusterOffsets = [
    [0, 2.48, 0, 1.08, 0.92, 1.08],
    [-0.52, 2.08, 0.36, 0.82, 0.72, 0.82],
    [0.50, 2.15, -0.34, 0.78, 0.70, 0.78]
  ];
  for (let i = 0; i < treeSpots.length; i++) {
    const [tx, tz, sc] = treeSpots[i];
    const baseElev = terrainSystem.getBaseElevationAt(tx, tz);
    _envPos.set(tx, -0.18 + baseElev + 0.98 * sc, tz);
    _envScale.set(sc, sc, sc);
    _envQuat.setFromAxisAngle(_yAxis, i * 1.17);
    _envMat4.compose(_envPos, _envQuat, _envScale);
    trunkInst.setMatrixAt(i, _envMat4);
    for (let c = 0; c < clustersPerTree; c++) {
      const [ox, oy, oz, sx, sy, sz] = _clusterOffsets[c];
      const ang = i * 1.9 + c * 2.1;
      const rx = ox * Math.cos(ang) - oz * Math.sin(ang);
      const rz = ox * Math.sin(ang) + oz * Math.cos(ang);
      _envPos.set(tx + rx * sc, -0.18 + baseElev + oy * sc, tz + rz * sc);
      _envScale.set(sx * sc, sy * sc, sz * sc);
      _envQuat.setFromAxisAngle(_yAxis, ang);
      _envMat4.compose(_envPos, _envQuat, _envScale);
      crownInst.setMatrixAt(i * clustersPerTree + c, _envMat4);
    }
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  crownInst.instanceMatrix.needsUpdate = true;
  scene.add(trunkInst, crownInst);

  // Unreal Photoreal Leaf-Card Foliage Canopies (alpha-cutout clustered leaf cards, 1 instanced draw call!)
  let leafCardTex = null;
  if (typeof document !== 'undefined') {
    const lc = document.createElement('canvas');
    lc.width = 128;
    lc.height = 128;
    const lctx = lc.getContext('2d');
    lctx.clearRect(0, 0, 128, 128);
    // Draw organic layered tropical/oak leaf cluster with darker shaded inner leaves & sunlit outer tips
    for (let k = 0; k < 58; k++) {
      const ang = k * 2.39996;
      const rad = Math.sqrt(k / 58) * 44;
      const lx = 64 + Math.cos(ang) * rad;
      const ly = 64 + Math.sin(ang) * rad;
      const shade = k / 58;
      const r = Math.round(42 + shade * 46);
      const g = Math.round(64 + shade * 58);
      const b = Math.round(28 + shade * 24);
      lctx.save();
      lctx.translate(lx, ly);
      lctx.rotate(ang + 0.5);
      lctx.fillStyle = `rgb(${r},${g},${b})`;
      lctx.beginPath();
      lctx.ellipse(0, 0, 11 + (k % 5), 6.5 + (k % 3), 0, 0, Math.PI * 2);
      lctx.fill();
      lctx.restore();
    }
    leafCardTex = new THREE.CanvasTexture(lc);
    leafCardTex.colorSpace = THREE.SRGBColorSpace;
    leafCardTex.needsUpdate = true;
  }
  const leafCardGeom = new THREE.PlaneGeometry(1.75, 1.75);
  const leafCardMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: leafCardTex,
    alphaTest: 0.42,
    roughness: 0.78,
    metalness: 0.0,
    side: THREE.DoubleSide
  });
  const cardsPerTree = 6;
  const leafCrownInst = new THREE.InstancedMesh(leafCardGeom, leafCardMat, treeSpots.length * cardsPerTree);
  leafCrownInst.castShadow = true;
  leafCrownInst.receiveShadow = true;
  leafCrownInst.visible = false;
  leafCrownInst.userData.noRaycast = true;
  const _cardEuler = new THREE.Euler();
  const _cardOffsets = [
    [0, 2.55, 0, 0.12, 0.0, 0.0, 1.25],
    [0, 2.55, 0, 0.15, Math.PI * 0.33, 0.08, 1.22],
    [0, 2.55, 0, -0.14, Math.PI * 0.66, -0.06, 1.22],
    [-0.52, 2.15, 0.32, 0.28, 0.4, 0.1, 0.95],
    [0.52, 2.20, -0.28, -0.25, 1.9, -0.1, 0.95],
    [0.05, 2.95, 0.05, 1.15, 0.7, 0.0, 1.05]
  ];
  for (let i = 0; i < treeSpots.length; i++) {
    const [tx, tz, sc] = treeSpots[i];
    const baseElev = terrainSystem.getBaseElevationAt(tx, tz);
    for (let c = 0; c < cardsPerTree; c++) {
      const [ox, oy, oz, rx, ry, rz, cs] = _cardOffsets[c];
      const yawOff = i * 1.3;
      const wx = ox * Math.cos(yawOff) - oz * Math.sin(yawOff);
      const wz = ox * Math.sin(yawOff) + oz * Math.cos(yawOff);
      _envPos.set(tx + wx * sc, -0.18 + baseElev + oy * sc, tz + wz * sc);
      _cardEuler.set(rx, ry + yawOff, rz);
      _envQuat.setFromEuler(_cardEuler);
      _envScale.setScalar(cs * sc);
      _envMat4.compose(_envPos, _envQuat, _envScale);
      leafCrownInst.setMatrixAt(i * cardsPerTree + c, _envMat4);
    }
  }
  leafCrownInst.instanceMatrix.needsUpdate = true;
  scene.add(leafCrownInst);

  // 2,600 GPU-Instanced Grass & Roadside Weed Tufts (1 draw call, visible in Unreal Photoreal mode!)
  const grassTuftCount = isMobileDevice ? 1200 : 2600;
  const tuftPlanes = [
    [0, 0],
    [Math.PI / 3, 0.14],
    [-Math.PI / 3, -0.14]
  ];
  const tuftPosArr = [];
  const tuftNormArr = [];
  const tuftIdxArr = [];
  let tVert = 0;
  for (let p = 0; p < tuftPlanes.length; p++) {
    const [ang, lean] = tuftPlanes[p];
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const hw = 0.19;
    const h = 0.42;
    tuftPosArr.push(
      -hw * ca, 0, -hw * sa,
      hw * ca, 0, hw * sa,
      lean * ca, h, lean * sa
    );
    tuftNormArr.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    tuftIdxArr.push(tVert, tVert + 1, tVert + 2);
    tVert += 3;
  }
  const grassTuftGeom = new THREE.BufferGeometry();
  grassTuftGeom.setAttribute('position', new THREE.Float32BufferAttribute(tuftPosArr, 3));
  grassTuftGeom.setAttribute('normal', new THREE.Float32BufferAttribute(tuftNormArr, 3));
  grassTuftGeom.setIndex(tuftIdxArr);
  const grassTuftMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.90,
    metalness: 0.0,
    side: THREE.DoubleSide
  });
  const grassTuftInst = new THREE.InstancedMesh(grassTuftGeom, grassTuftMat, grassTuftCount);
  grassTuftInst.receiveShadow = true;
  grassTuftInst.visible = false;
  grassTuftInst.userData.noRaycast = true;
  const _tuftColor = new THREE.Color();
  const _tuftPalette = [0x3d5527, 0x4b6431, 0x324720, 0x5d6b34, 0x6b6a38];
  let placedTufts = 0;
  for (let attempt = 0; attempt < grassTuftCount * 4 && placedTufts < grassTuftCount; attempt++) {
    // Deterministic Halton-like scatter across the 136m x 68m Barangay lawns
    const h1 = ((attempt * 0.6180339887) % 1);
    const h2 = ((attempt * 0.3819660113 + Math.sin(attempt * 1.7) * 0.5 + 0.5) % 1);
    const gx = centerX - 66 + h1 * 132;
    const gz = centerZ - 32 + h2 * 64;
    // Skip asphalt road + sidewalks, central 4 houses, and basketball court
    const roadZ = getRoadCenterZ(gx);
    if (Math.abs(gz - roadZ) < 5.6) continue;
    if (gx > -5.5 && gx < 37.5 && gz > -4.2 && gz < 4.8) continue;
    if (gx > 7.0 && gx < 25.0 && gz > 15.0 && gz < 24.5) continue;

    const gy = -0.18 + terrainSystem.getBaseElevationAt(gx, gz);
    const sc = 0.65 + (attempt % 9) * 0.09;
    _envPos.set(gx, gy, gz);
    _envQuat.setFromAxisAngle(_yAxis, (attempt * 1.93) % (Math.PI * 2));
    _envScale.set(sc, sc * (0.85 + (attempt % 5) * 0.14), sc);
    _envMat4.compose(_envPos, _envQuat, _envScale);
    grassTuftInst.setMatrixAt(placedTufts, _envMat4);
    _tuftColor.setHex(_tuftPalette[placedTufts % _tuftPalette.length]);
    grassTuftInst.setColorAt(placedTufts, _tuftColor);
    placedTufts++;
  }
  grassTuftInst.count = placedTufts;
  grassTuftInst.instanceMatrix.needsUpdate = true;
  if (grassTuftInst.instanceColor) grassTuftInst.instanceColor.needsUpdate = true;
  scene.add(grassTuftInst);

  // 14 Reflective Sky-Puddles along the weathered asphalt boulevard (1 instanced draw call, UE5 wet road realism!)
  const puddleGeom = new THREE.CircleGeometry(1.0, 14);
  puddleGeom.rotateX(-Math.PI / 2);
  const puddlePos = puddleGeom.attributes.position;
  for (let i = 1; i < puddlePos.count; i++) {
    const px = puddlePos.getX(i);
    const pz = puddlePos.getZ(i);
    const a = Math.atan2(pz, px);
    const rMod = 0.85 + Math.sin(a * 3.0) * 0.16 + Math.cos(a * 5.0 + 0.7) * 0.09;
    puddlePos.setX(i, px * rMod);
    puddlePos.setZ(i, pz * rMod);
  }
  puddleGeom.computeVertexNormals();
  const puddleMat = new THREE.MeshPhysicalMaterial({
    color: 0x161d24,
    roughness: 0.04,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 2.4,
    transparent: true,
    opacity: 0.72,
    depthWrite: false
  });
  const puddleCount = 14;
  const puddleInst = new THREE.InstancedMesh(puddleGeom, puddleMat, puddleCount);
  puddleInst.visible = false;
  puddleInst.userData.noRaycast = true;
  for (let i = 0; i < puddleCount; i++) {
    const px = centerX - 52 + i * 8.1 + Math.sin(i * 2.3) * 1.4;
    const side = i % 2 === 0 ? -1.85 : 1.75;
    const pz = getRoadCenterZ(px) + side;
    const py = -0.154 + terrainSystem.getBaseElevationAt(px, pz);
    _envPos.set(px, py, pz);
    _envQuat.setFromAxisAngle(_yAxis, i * 1.1);
    _envScale.set(1.5 + (i % 3) * 0.55, 1, 0.78 + (i % 2) * 0.35);
    _envMat4.compose(_envPos, _envQuat, _envScale);
    puddleInst.setMatrixAt(i, _envMat4);
  }
  puddleInst.instanceMatrix.needsUpdate = true;
  scene.add(puddleInst);

  // Street Decals: 3 Zebra Crosswalks, Cast-Iron Manhole/Storm Grates, and Weathered Tire/Oil Patches (3 instanced draw calls)
  const cwBarGeom = new THREE.PlaneGeometry(1.75, 0.42);
  cwBarGeom.rotateX(-Math.PI / 2);
  const cwBarMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.90,
    metalness: 0.0,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1
  });
  const crosswalkXs = [centerX - 18.5, centerX + 5.3, centerX + 29.0];
  const barsPerCw = 6;
  const cwInst = new THREE.InstancedMesh(cwBarGeom, cwBarMat, crosswalkXs.length * barsPerCw);
  cwInst.receiveShadow = true;
  cwInst.userData.noRaycast = true;
  let cwIdx = 0;
  for (let cwi = 0; cwi < crosswalkXs.length; cwi++) {
    const cx = crosswalkXs[cwi];
    const cz = getRoadCenterZ(cx);
    const slopeZ = getRoadCenterZ(cx + 0.5) - getRoadCenterZ(cx - 0.5);
    const yaw = -Math.atan2(slopeZ, 1.0);
    for (let bi = 0; bi < barsPerCw; bi++) {
      const zOff = (bi - (barsPerCw - 1) * 0.5) * 1.05;
      const py = -0.155 + terrainSystem.getBaseElevationAt(cx, cz + zOff);
      _envPos.set(cx, py, cz + zOff);
      _envQuat.setFromAxisAngle(_yAxis, yaw);
      _envScale.set(1, 1, 1);
      _envMat4.compose(_envPos, _envQuat, _envScale);
      cwInst.setMatrixAt(cwIdx++, _envMat4);
    }
  }
  cwInst.instanceMatrix.needsUpdate = true;
  scene.add(cwInst);

  // Cast-iron manhole covers & curb storm drains along the boulevard
  const manholeGeom = new THREE.CylinderGeometry(0.42, 0.44, 0.025, 16);
  const manholeMat = new THREE.MeshStandardMaterial({
    color: 0x2c333d,
    roughness: 0.58,
    metalness: 0.72
  });
  const manholeCount = 14;
  const manholeInst = new THREE.InstancedMesh(manholeGeom, manholeMat, manholeCount);
  manholeInst.receiveShadow = true;
  manholeInst.userData.noRaycast = true;
  for (let i = 0; i < manholeCount; i++) {
    const mx = centerX - 48 + i * 7.6;
    const isCurbGrate = i % 2 === 1;
    const zOff = isCurbGrate ? (i % 4 === 1 ? -3.18 : 3.18) : (i % 4 === 0 ? -0.85 : 0.95);
    const mz = getRoadCenterZ(mx) + zOff;
    const my = -0.157 + terrainSystem.getBaseElevationAt(mx, mz);
    _envPos.set(mx, my, mz);
    _envQuat.setFromAxisAngle(_yAxis, i * 0.7);
    _envScale.set(isCurbGrate ? 1.15 : 1.0, 1, isCurbGrate ? 0.65 : 1.0);
    _envMat4.compose(_envPos, _envQuat, _envScale);
    manholeInst.setMatrixAt(i, _envMat4);
  }
  manholeInst.instanceMatrix.needsUpdate = true;
  scene.add(manholeInst);

  // Worn asphalt tire skidmarks & dark oil/grime lane patches
  const wearCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  let wearTex = null;
  if (wearCanvas) {
    wearCanvas.width = 64;
    wearCanvas.height = 64;
    const wctx = wearCanvas.getContext('2d');
    const wg = wctx.createRadialGradient(32, 32, 3, 32, 32, 31);
    wg.addColorStop(0.0, 'rgba(10, 12, 16, 0.48)');
    wg.addColorStop(0.55, 'rgba(14, 16, 20, 0.24)');
    wg.addColorStop(1.0, 'rgba(14, 16, 20, 0.0)');
    wctx.fillStyle = wg;
    wctx.fillRect(0, 0, 64, 64);
    wearTex = new THREE.CanvasTexture(wearCanvas);
  }
  const wearGeom = new THREE.PlaneGeometry(1.0, 1.0);
  wearGeom.rotateX(-Math.PI / 2);
  const wearMat = new THREE.MeshBasicMaterial({
    map: wearTex,
    color: 0x0b0e13,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1
  });
  const wearCount = 18;
  const wearInst = new THREE.InstancedMesh(wearGeom, wearMat, wearCount);
  wearInst.userData.noRaycast = true;
  for (let i = 0; i < wearCount; i++) {
    const wx = centerX - 54 + i * 6.4 + Math.cos(i * 1.9) * 1.2;
    const laneZ = (i % 2 === 0 ? -1.75 : 1.75) + Math.sin(i * 2.7) * 0.45;
    const wz = getRoadCenterZ(wx) + laneZ;
    const slopeZ = getRoadCenterZ(wx + 0.5) - getRoadCenterZ(wx - 0.5);
    const yaw = -Math.atan2(slopeZ, 1.0);
    const wy = -0.156 + terrainSystem.getBaseElevationAt(wx, wz);
    const isSkid = i % 3 !== 0;
    _envPos.set(wx, wy, wz);
    _envQuat.setFromAxisAngle(_yAxis, yaw + (isSkid ? 0 : i * 0.8));
    _envScale.set(isSkid ? (3.2 + (i % 3) * 1.1) : (1.4 + (i % 2) * 0.6), 1, isSkid ? 0.34 : 1.15);
    _envMat4.compose(_envPos, _envQuat, _envScale);
    wearInst.setMatrixAt(i, _envMat4);
  }
  wearInst.instanceMatrix.needsUpdate = true;
  scene.add(wearInst);

  // Distant rolling mountain ridge framing the horizon in Unreal Photoreal mode
  const horizonGroup = new THREE.Group();
  horizonGroup.visible = false;
  horizonGroup.userData.noRaycast = true;
  const ridgeSegs = 64;
  const ridgeGeom = new THREE.CylinderGeometry(165, 185, 34, ridgeSegs, 4, true);
  const rPos = ridgeGeom.attributes.position;
  for (let i = 0; i < rPos.count; i++) {
    const vx = rPos.getX(i);
    const vy = rPos.getY(i);
    const vz = rPos.getZ(i);
    if (vy > -10) {
      const ang = Math.atan2(vz, vx);
      const peak =
        Math.sin(ang * 5.0 + 0.4) * 9.5 +
        Math.cos(ang * 9.0 - 1.1) * 5.2 +
        Math.sin(ang * 15.0 + 2.0) * 2.8;
      const t = (vy + 17) / 34;
      rPos.setY(i, vy + peak * t);
    }
  }
  ridgeGeom.computeVertexNormals();
  const ridgeMat = new THREE.MeshStandardMaterial({
    color: 0x738696,
    roughness: 0.98,
    metalness: 0.0,
    side: THREE.BackSide
  });
  const ridgeMesh = new THREE.Mesh(ridgeGeom, ridgeMat);
  ridgeMesh.position.set(centerX, 11.0, centerZ);
  ridgeMesh.userData.noRaycast = true;
  horizonGroup.add(ridgeMesh);
  scene.add(horizonGroup);

  // Sun-Drenched Daylight Lighting (dynamically switched to Golden-Hour UE5 Lighting in Photoreal mode)
  const hemiLight = new THREE.HemisphereLight(0x8ce8ff, 0x3b4d8a, 0.92);
  scene.add(hemiLight);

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

  // Lazy high-detail procedural Unreal-style PBR ground/asphalt textures
  let _photorealTextures = null;
  function getPhotorealEnvTextures() {
    if (_photorealTextures) return _photorealTextures;
    if (typeof document === 'undefined') return null;

    const makeTex = (size, drawFn, rx, ry) => {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      drawFn(c.getContext('2d'), size);
      const t = new THREE.CanvasTexture(c);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };

    // Deep natural olive grass blended with earthy soil & dry patches (no neon mint!)
    const grassMap = makeTex(256, (ctx, s) => {
      ctx.fillStyle = '#3d5129';
      ctx.fillRect(0, 0, s, s);
      // Organic soil & moss blotches
      for (let i = 0; i < 95; i++) {
        const x = (Math.sin(i * 12.9898) * 0.5 + 0.5) * s;
        const y = (Math.cos(i * 78.233) * 0.5 + 0.5) * s;
        const r = 10 + (i % 24);
        ctx.fillStyle = i % 3 === 0 ? 'rgba(72, 62, 42, 0.24)' : (i % 2 === 0 ? 'rgba(46, 68, 28, 0.28)' : 'rgba(84, 96, 48, 0.20)');
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // Fine grass blade micro-texture
      for (let i = 0; i < 1400; i++) {
        const x = ((i * 73) % s);
        const y = ((i * 137) % s);
        ctx.fillStyle = i % 2 === 0 ? 'rgba(28, 40, 18, 0.35)' : 'rgba(98, 114, 58, 0.22)';
        ctx.fillRect(x, y, 2, 4);
      }
    }, 36, 26);

    // Dark weathered charcoal asphalt with subtle wheel-track wear & cracks
    const asphaltMap = makeTex(256, (ctx, s) => {
      ctx.fillStyle = '#2d3138';
      ctx.fillRect(0, 0, s, s);
      // Subtle wheel tracks (slightly darker/smoother)
      ctx.fillStyle = 'rgba(20, 22, 26, 0.34)';
      ctx.fillRect(0, s * 0.22, s, s * 0.16);
      ctx.fillRect(0, s * 0.62, s, s * 0.16);
      // Fine stone aggregate speckle
      for (let i = 0; i < 2400; i++) {
        const x = ((i * 97) % s);
        const y = ((i * 53) % s);
        ctx.fillStyle = i % 3 === 0 ? 'rgba(130, 136, 145, 0.16)' : 'rgba(14, 16, 20, 0.24)';
        ctx.fillRect(x, y, 2, 2);
      }
    }, 24, 2);

    _photorealTextures = { grassMap, asphaltMap };
    return _photorealTextures;
  }

  function applyEnvironmentRenderStyle(style = 'stylized') {
    const isPhotoreal = style === 'photoreal';
    horizonGroup.visible = isPhotoreal;
    grassTuftInst.visible = isPhotoreal;
    puddleInst.visible = isPhotoreal;
    crownInst.visible = !isPhotoreal;
    leafCrownInst.visible = isPhotoreal;

    if (isPhotoreal) {
      // Dramatic Unreal Engine 5 Golden-Hour Sun + Low Grounded Ambient Fill (crisp dark shadows!)
      hemiLight.color.setHex(0x88a8cc);
      hemiLight.groundColor.setHex(0x3a3228);
      hemiLight.intensity = 0.28;

      keyLight.color.setHex(0xffe4bc);
      keyLight.intensity = 3.45;
      keyLight.position.set(centerX - 44, 22, 34);
      keyLight.shadow.camera.left = -64;
      keyLight.shadow.camera.right = 64;
      keyLight.shadow.camera.top = 38;
      keyLight.shadow.camera.bottom = -36;
      keyLight.shadow.bias = -0.00025;
      keyLight.shadow.normalBias = 0.025;
      keyLight.shadow.camera.updateProjectionMatrix();

      rimLight.color.setHex(0xa8c2dd);
      rimLight.intensity = 0.15;

      const pTex = getPhotorealEnvTextures();
      if (pTex) {
        stageGround.material.map = pTex.grassMap;
        stageGround.material.color.setHex(0x8e9b7c);
        stageGround.material.roughness = 0.94;
        stageGround.material.bumpScale = 0.045;
        stageGround.material.needsUpdate = true;

        outerSkirtMat.map = pTex.grassMap;
        outerSkirtMat.color.setHex(0x7c8a6b);
        outerSkirtMat.roughness = 0.95;
        outerSkirtMat.needsUpdate = true;

        road.material.map = pTex.asphaltMap;
        road.material.color.setHex(0x525760);
        road.material.roughness = 0.62;
        road.material.metalness = 0.08;
        road.material.bumpScale = 0.032;
        road.material.needsUpdate = true;
      }

      lotPadMat.color.setHex(0x8e887d);
      lotPadMat.roughness = 0.92;
      walkwayMat.color.setHex(0x9a9387);
      walkwayMat.roughness = 0.90;
      padBoxMat.color.setHex(0x8e887d);
      walkBoxMat.color.setHex(0x9a9387);
      stripeMat.color.setHex(0xc8a43b);
      poleMat.color.setHex(0x555c66);
      poleMat.roughness = 0.52;
      poleMat.metalness = 0.68;
      trunkMat.color.setHex(0x4a3624);
      trunkMat.roughness = 0.94;
      crownMat.color.setHex(0x3a5426);
      crownMat.roughness = 0.88;
    } else {
      // Restore vibrant Inkopolis Stylized Daylight
      hemiLight.color.setHex(0x8ce8ff);
      hemiLight.groundColor.setHex(0x3b4d8a);
      hemiLight.intensity = 0.92;

      keyLight.color.setHex(0xfff9e6);
      keyLight.intensity = 1.55;
      keyLight.position.set(centerX - 18, 36, 26);
      keyLight.shadow.camera.left = -74;
      keyLight.shadow.camera.right = 74;
      keyLight.shadow.camera.top = 44;
      keyLight.shadow.camera.bottom = -42;
      keyLight.shadow.bias = -0.0004;
      keyLight.shadow.normalBias = 0.035;
      keyLight.shadow.camera.updateProjectionMatrix();

      rimLight.color.setHex(0x38e8ff);
      rimLight.intensity = 0.68;

      stageGround.material.map = grassTex.map;
      stageGround.material.color.setHex(0xffffff);
      stageGround.material.roughness = 0.86;
      stageGround.material.bumpScale = 0.015;
      stageGround.material.needsUpdate = true;

      outerSkirtMat.map = grassTex.map;
      outerSkirtMat.color.setHex(0xffffff);
      outerSkirtMat.roughness = 0.88;
      outerSkirtMat.needsUpdate = true;

      road.material.map = asphaltTex.map;
      road.material.color.setHex(0xe6eef8);
      road.material.roughness = 0.80;
      road.material.metalness = 0.04;
      road.material.bumpScale = 0.012;
      road.material.needsUpdate = true;

      lotPadMat.color.setHex(0xf4f8fc);
      lotPadMat.roughness = 0.80;
      walkwayMat.color.setHex(0xffffff);
      walkwayMat.roughness = 0.78;
      padBoxMat.color.setHex(0xf4f8fc);
      walkBoxMat.color.setHex(0xffffff);
      stripeMat.color.setHex(0xffe600);
      poleMat.color.setHex(0xe2f0ff);
      poleMat.roughness = 0.36;
      poleMat.metalness = 0.35;
      trunkMat.color.setHex(0x8b5a2b);
      trunkMat.roughness = 0.82;
      crownMat.color.setHex(0x24d15a);
      crownMat.roughness = 0.68;
    }
  }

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
    hemiLight,
    keyLight,
    rimLight,
    fireLightPool,
    tornadoStormLight,
    applyEnvironmentRenderStyle
  };
}
