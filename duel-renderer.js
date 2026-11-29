/**
 * Articulated 3D fighter rigs, procedural combat pose animation,
 * held/thrown environmental prop visuals, and impact shockwave rings
 * for Duel Mode.
 */

import * as THREE from 'three';

function createLimbMaterial(color, emissive = 0x000000, emissiveIntensity = 0, roughness = 0.42, metalness = 0.35) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity,
    roughness,
    metalness
  });
}

function createPropPreviewMesh(propKind, explosive = false, burning = false) {
  const g = new THREE.Group();
  if (explosive) {
    // Red pressurized solvent canister with metallic cap and warning stripe
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.19, 0.48, 12),
      new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        emissive: 0x7f1d1d,
        emissiveIntensity: 0.55,
        roughness: 0.3,
        metalness: 0.5
      })
    );
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.195, 0.195, 0.09, 12),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.07, 0.09, 8),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.25 })
    );
    cap.position.y = 0.28;
    g.add(body, band, cap);
  } else if (propKind === 'furniture') {
    const table = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.36, 0.48),
      new THREE.MeshStandardMaterial({
        color: burning ? 0x451a03 : 0x8b5a2b,
        emissive: burning ? 0xea580c : 0x000000,
        emissiveIntensity: burning ? 0.9 : 0,
        roughness: 0.65
      })
    );
    g.add(table);
  } else if (propKind === 'timber') {
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.16, 0.18),
      new THREE.MeshStandardMaterial({
        color: burning ? 0x3b1d0c : 0x7c5332,
        emissive: burning ? 0xf97316 : 0x000000,
        emissiveIntensity: burning ? 0.85 : 0,
        roughness: 0.8
      })
    );
    g.add(beam);
  } else {
    // Jagged masonry boulder chunk
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.28, 0),
      new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        emissive: burning ? 0xea580c : 0x000000,
        emissiveIntensity: burning ? 0.7 : 0,
        roughness: 0.9,
        flatShading: true
      })
    );
    g.add(rock);
  }
  g.traverse((c) => {
    c.castShadow = true;
    c.userData.noRaycast = true;
  });
  return g;
}

export function createWeaponMesh(weaponType) {
  const g = new THREE.Group();
  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.38,
    metalness: 0.72
  });

  if (weaponType === 'flamethrower') {
    const tankMat = new THREE.MeshStandardMaterial({
      color: 0xea580c,
      emissive: 0x7c2d12,
      emissiveIntensity: 0.35,
      roughness: 0.32,
      metalness: 0.45
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.28,
      metalness: 0.78
    });
    const hazardMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const pilotMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff9e2c).multiplyScalar(1.8)
    });

    // Main receiver housing
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.50), darkMetal);
    body.position.set(0, 0.02, 0.05);
    g.add(body);

    // Long shrouded burner barrel pointing along +Z
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.055, 0.56, 10), darkMetal);
    barrel.rotation.x = Math.PI * 0.5;
    barrel.position.set(0, 0.04, 0.44);
    g.add(barrel);

    // Brass nozzle bell & igniter ring
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.048, 0.14, 10), brassMat);
    nozzle.rotation.x = Math.PI * 0.5;
    nozzle.position.set(0, 0.04, 0.72);
    g.add(nozzle);

    // Glowing pilot flame at tip
    const pilot = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), pilotMat);
    pilot.position.set(0, -0.01, 0.80);
    g.add(pilot);

    // Twin pressurized orange fuel canisters slung underneath
    for (const sx of [-0.075, 0.075]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.38, 10), tankMat);
      tank.rotation.x = Math.PI * 0.5;
      tank.position.set(sx, -0.09, 0.10);
      g.add(tank);

      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.06, 10), hazardMat);
      stripe.rotation.x = Math.PI * 0.5;
      stripe.position.set(sx, -0.09, 0.16);
      g.add(stripe);
    }

    // Carry handle & rear grip
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.24), darkMetal);
    handle.position.set(0, 0.13, 0.06);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.18, 0.08), darkMetal);
    grip.position.set(0, -0.10, -0.14);
    grip.rotation.x = 0.25;
    g.add(handle, grip);
  } else {
    // High-pressure Watergun / Super-Soaker hydro blaster!
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      emissive: 0x0369a1,
      emissiveIntensity: 0.25,
      roughness: 0.26,
      metalness: 0.22
    });
    const tankMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.5,
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      opacity: 0.88
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.3,
      metalness: 0.15
    });
    const pumpMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xca8a04,
      emissiveIntensity: 0.25,
      roughness: 0.32,
      metalness: 0.15
    });

    // Main sculpted hydro shell
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.56), shellMat);
    body.position.set(0, 0, 0.12);
    g.add(body);

    // Top translucent pressurized cyan water tank
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.092, 0.38, 12), tankMat);
    tank.rotation.x = Math.PI * 0.5;
    tank.position.set(0, 0.15, 0.08);
    g.add(tank);

    const capF = new THREE.Mesh(new THREE.CylinderGeometry(0.096, 0.096, 0.04, 12), trimMat);
    capF.rotation.x = Math.PI * 0.5;
    capF.position.set(0, 0.15, 0.27);
    const capB = capF.clone();
    capB.position.z = -0.11;
    g.add(capF, capB);

    // Twin hydro nozzle tips pointing along +Z
    const barrelTop = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, 0.34, 10), trimMat);
    barrelTop.rotation.x = Math.PI * 0.5;
    barrelTop.position.set(0, 0.04, 0.52);
    const nozzleTip = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.038, 0.09, 10), pumpMat);
    nozzleTip.rotation.x = Math.PI * 0.5;
    nozzleTip.position.set(0, 0.04, 0.70);
    g.add(barrelTop, nozzleTip);

    // Bright yellow pump-action foregrip & rear grip
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.24), pumpMat);
    pump.position.set(0, -0.10, 0.34);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.18, 0.08), trimMat);
    grip.position.set(0, -0.11, -0.10);
    grip.rotation.x = 0.25;
    g.add(pump, grip);
  }

  g.traverse((c) => {
    if (c.isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
    c.userData.noRaycast = true;
  });
  return g;
}

function createGroundWeaponVisual(weaponType) {
  const root = new THREE.Group();
  root.userData.noRaycast = true;
  const isFlame = weaponType === 'flamethrower';
  const ringColor = isFlame ? 0xf97316 : 0x38bdf8;

  const ringGeom = new THREE.RingGeometry(0.42, 0.62, 24);
  ringGeom.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: ringColor,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const ring = new THREE.Mesh(ringGeom, ringMat);
  ring.position.y = 0.05;
  root.add(ring);

  const innerGeom = new THREE.RingGeometry(0.14, 0.26, 20);
  innerGeom.rotateX(-Math.PI / 2);
  const innerMat = new THREE.MeshBasicMaterial({
    color: isFlame ? 0xfef08a : 0xe0f2fe,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const innerRing = new THREE.Mesh(innerGeom, innerMat);
  innerRing.position.y = 0.06;
  root.add(innerRing);

  const meshHolder = new THREE.Group();
  meshHolder.position.y = 0.36;
  const weaponMesh = createWeaponMesh(weaponType);
  weaponMesh.scale.setScalar(1.25);
  weaponMesh.rotation.z = 0.18;
  meshHolder.add(weaponMesh);
  root.add(meshHolder);

  root.traverse((c) => {
    c.userData.noRaycast = true;
  });
  return { root, meshHolder, ring, ringMat, innerRing, innerMat, weaponType };
}

function createWeaponStreamVisual() {
  const root = new THREE.Group();
  root.visible = false;
  root.userData.noRaycast = true;

  // Flamethrower additive flame cone (unit length along +Z)
  const flameGroup = new THREE.Group();
  const outerFlameGeom = new THREE.CylinderGeometry(0.46, 0.07, 1.0, 12, 1, true);
  outerFlameGeom.rotateX(Math.PI * 0.5);
  outerFlameGeom.translate(0, 0, 0.5);
  const outerFlameMat = new THREE.MeshBasicMaterial({
    color: 0xf97316,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const outerFlame = new THREE.Mesh(outerFlameGeom, outerFlameMat);

  const coreFlameGeom = new THREE.CylinderGeometry(0.20, 0.045, 0.88, 10, 1, true);
  coreFlameGeom.rotateX(Math.PI * 0.5);
  coreFlameGeom.translate(0, 0, 0.44);
  const coreFlameMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const coreFlame = new THREE.Mesh(coreFlameGeom, coreFlameMat);
  flameGroup.add(outerFlame, coreFlame);

  // Watergun pressurized hydro-jet beam (unit length along +Z)
  const waterGroup = new THREE.Group();
  const outerWaterGeom = new THREE.CylinderGeometry(0.17, 0.045, 1.0, 12, 1, true);
  outerWaterGeom.rotateX(Math.PI * 0.5);
  outerWaterGeom.translate(0, 0, 0.5);
  const outerWaterMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.52,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const outerWater = new THREE.Mesh(outerWaterGeom, outerWaterMat);

  const coreWaterGeom = new THREE.CylinderGeometry(0.065, 0.025, 1.0, 10, 1, true);
  coreWaterGeom.rotateX(Math.PI * 0.5);
  coreWaterGeom.translate(0, 0, 0.5);
  const coreWaterMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const coreWater = new THREE.Mesh(coreWaterGeom, coreWaterMat);
  waterGroup.add(outerWater, coreWater);

  root.add(flameGroup, waterGroup);
  root.traverse((c) => {
    c.userData.noRaycast = true;
  });

  return {
    root,
    flameGroup,
    waterGroup,
    outerFlameMat,
    coreFlameMat,
    outerWaterMat,
    coreWaterMat
  };
}

export function createFighterRig(fighter) {
  const root = new THREE.Group();
  root.userData.noRaycast = true;

  const primaryMat = createLimbMaterial(fighter.colorHex, fighter.colorHex, 0.14, 0.38, 0.42);
  const darkArmorMat = createLimbMaterial(0x1e293b, 0x0f172a, 0.05, 0.48, 0.52);
  const accentMat = createLimbMaterial(fighter.accentHex, fighter.accentHex, 0.55, 0.25, 0.5);
  const visorMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(fighter.visorHex).multiplyScalar(1.6)
  });

  // Ground indicator ring (subtle glow so fighters pop in dark/smoky interiors)
  const ringGeom = new THREE.RingGeometry(0.46, 0.62, 24);
  ringGeom.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: fighter.accentHex,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const groundRing = new THREE.Mesh(ringGeom, ringMat);
  groundRing.position.y = 0.04;
  root.add(groundRing);

  // Body pivot (rotated for tumble/knockdown around fighter center of mass)
  const bodyPivot = new THREE.Group();
  bodyPivot.position.y = 0.94;
  root.add(bodyPivot);

  // Pelvis
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.22, 0.26), darkArmorMat);
  pelvis.position.y = -0.08;
  bodyPivot.add(pelvis);

  // Torso pivot
  const torsoPivot = new THREE.Group();
  torsoPivot.position.y = 0.02;
  bodyPivot.add(torsoPivot);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.56, 0.32), primaryMat);
  chest.position.y = 0.28;
  torsoPivot.add(chest);

  // Glowing chest core
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.35), accentMat);
  core.position.set(0, 0.34, 0.01);
  torsoPivot.add(core);

  // Shoulder pauldrons
  const pauldronGeom = new THREE.BoxGeometry(0.22, 0.16, 0.30);
  const lPauldron = new THREE.Mesh(pauldronGeom, primaryMat);
  lPauldron.position.set(-0.34, 0.52, 0);
  const rPauldron = new THREE.Mesh(pauldronGeom, primaryMat);
  rPauldron.position.set(0.34, 0.52, 0);
  torsoPivot.add(lPauldron, rPauldron);

  // Head + visor
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.62, 0);
  torsoPivot.add(headPivot);

  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.34), darkArmorMat);
  helmet.position.y = 0.16;
  headPivot.add(helmet);

  const crest = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.36), primaryMat);
  crest.position.set(0, 0.34, -0.02);
  headPivot.add(crest);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.06), visorMat);
  visor.position.set(0, 0.18, 0.16);
  headPivot.add(visor);

  // Arms helper
  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.36, 0.48, 0);
    torsoPivot.add(shoulder);

    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 0.16), darkArmorMat);
    upper.position.y = -0.16;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.34;
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.32, 0.15), primaryMat);
    forearm.position.y = -0.15;
    elbow.add(forearm);

    const gauntlet = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.18, 0.19), accentMat);
    gauntlet.position.y = -0.34;
    elbow.add(gauntlet);

    return { shoulder, elbow };
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // Legs helper
  const makeLeg = (side) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.16, -0.14, 0);
    bodyPivot.add(hip);

    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.42, 0.20), darkArmorMat);
    thigh.position.y = -0.20;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.40;
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.38, 0.17), primaryMat);
    shin.position.y = -0.18;
    knee.add(shin);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.14, 0.30), darkArmorMat);
    boot.position.set(0, -0.37, 0.05);
    knee.add(boot);

    return { hip, knee };
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  // Overhead prop carry mount
  const heldPropAnchor = new THREE.Group();
  heldPropAnchor.position.set(0, 1.15, 0.18);
  torsoPivot.add(heldPropAnchor);

  // Hip/chest mounted weapon carry & firing anchor
  const weaponAnchor = new THREE.Group();
  weaponAnchor.position.set(0.24, 0.24, 0.28);
  torsoPivot.add(weaponAnchor);

  // Dynamic muzzle glow light (orange for flamethrower, cyan for watergun)
  const muzzleLight = new THREE.PointLight(0xff7a18, 0, 7.5, 1.5);
  muzzleLight.position.set(0, 0.04, 0.85);
  weaponAnchor.add(muzzleLight);

  // Subtle fighter accent point light
  const glowLight = new THREE.PointLight(fighter.accentHex, 0.9, 5.5, 1.7);
  glowLight.position.set(0, 1.35, 0.2);
  root.add(glowLight);

  root.traverse((c) => {
    if (c.isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
    c.userData.noRaycast = true;
  });

  return {
    root,
    bodyPivot,
    torsoPivot,
    headPivot,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    heldPropAnchor,
    heldPropKey: null,
    weaponAnchor,
    weaponKey: null,
    muzzleLight,
    groundRing,
    glowLight,
    primaryMat,
    accentMat,
    baseColor: new THREE.Color(fighter.colorHex),
    baseEmissive: new THREE.Color(fighter.colorHex),
    flashColor: new THREE.Color(0xffffff),
    burnColor: new THREE.Color(0xff6b00)
  };
}

export function updateFighterRig(rig, fighter, elapsed) {
  rig.root.position.set(fighter.x, fighter.y, fighter.z);
  rig.root.rotation.y = fighter.yaw;

  // Hit flash / burn glow tinting
  if (fighter.hitFlash > 0.05) {
    rig.primaryMat.emissive.lerpColors(rig.baseEmissive, rig.flashColor, fighter.hitFlash);
    rig.primaryMat.emissiveIntensity = 0.25 + fighter.hitFlash * 1.4;
  } else if (fighter.burnTimer > 0) {
    const flicker = 0.55 + Math.sin(elapsed * 26 + fighter.id * 2) * 0.25;
    rig.primaryMat.emissive.copy(rig.burnColor);
    rig.primaryMat.emissiveIntensity = flicker;
  } else {
    rig.primaryMat.emissive.copy(rig.baseEmissive);
    rig.primaryMat.emissiveIntensity = 0.14 + (fighter.rage / 100) * 0.35;
  }

  rig.glowLight.color.setHex(fighter.burnTimer > 0 ? 0xff6b1a : fighter.accentHex);
  rig.glowLight.intensity = fighter.burnTimer > 0 ? 2.2 : (0.85 + (fighter.rage / 100) * 0.7);
  rig.groundRing.visible = fighter.grounded && fighter.state !== 'ko';

  // Reset pose defaults
  rig.bodyPivot.position.set(0, 0.94, 0);
  rig.bodyPivot.rotation.set(0, 0, 0);
  rig.torsoPivot.rotation.set(0, 0, 0);
  rig.headPivot.rotation.set(0, 0, 0);
  rig.leftArm.shoulder.rotation.set(0, 0, 0);
  rig.leftArm.elbow.rotation.set(0, 0, 0);
  rig.rightArm.shoulder.rotation.set(0, 0, 0);
  rig.rightArm.elbow.rotation.set(0, 0, 0);
  rig.leftLeg.hip.rotation.set(0, 0, 0);
  rig.leftLeg.knee.rotation.set(0, 0, 0);
  rig.rightLeg.hip.rotation.set(0, 0, 0);
  rig.rightLeg.knee.rotation.set(0, 0, 0);
  rig.weaponAnchor.position.set(0.24, 0.24, 0.28);
  rig.weaponAnchor.rotation.set(0, 0, 0);

  const st = fighter.state;
  const p = fighter.animPhase;
  const hasWeapon = Boolean(fighter.weapon && fighter.weapon.ammo > 0);

  if (st === 'ko' || st === 'knockdown') {
    rig.bodyPivot.position.y = 0.26;
    rig.bodyPivot.rotation.set(-Math.PI * 0.48, 0, fighter.id === 0 ? 0.18 : -0.18);
    rig.leftArm.shoulder.rotation.set(-0.3, 0, -0.75);
    rig.rightArm.shoulder.rotation.set(-0.2, 0, 0.75);
    rig.leftLeg.hip.rotation.set(0.15, 0, -0.18);
    rig.rightLeg.hip.rotation.set(0.12, 0, 0.2);
  } else if (st === 'airborne') {
    rig.bodyPivot.rotation.set(fighter.tumbleX, 0, fighter.tumbleZ);
    const flail = Math.sin(elapsed * 22 + fighter.id);
    rig.leftArm.shoulder.rotation.set(-2.2 + flail * 0.6, 0, -0.5);
    rig.rightArm.shoulder.rotation.set(-2.2 - flail * 0.6, 0, 0.5);
    rig.leftLeg.hip.rotation.set(flail * 0.65, 0, -0.2);
    rig.rightLeg.hip.rotation.set(-flail * 0.65, 0, 0.2);
    rig.leftLeg.knee.rotation.set(0.55, 0, 0);
    rig.rightLeg.knee.rotation.set(0.55, 0, 0);
  } else if (st === 'grabbed') {
    const flail = Math.sin(elapsed * 28);
    rig.bodyPivot.rotation.set(0.3, 0, fighter.tumbleZ || Math.PI * 0.42);
    rig.leftArm.shoulder.rotation.set(-1.6 + flail * 0.5, 0, -0.4);
    rig.rightArm.shoulder.rotation.set(-1.6 - flail * 0.5, 0, 0.4);
    rig.leftLeg.hip.rotation.set(flail * 0.5, 0, 0);
    rig.rightLeg.hip.rotation.set(-flail * 0.5, 0, 0);
  } else if (st === 'grappling') {
    const hoist = Math.min(1, fighter.stateTimer / 0.42);
    const armUp = -1.25 - hoist * 1.65;
    rig.torsoPivot.rotation.x = -0.18 * hoist;
    rig.leftArm.shoulder.rotation.set(armUp, 0, -0.28);
    rig.rightArm.shoulder.rotation.set(armUp, 0, 0.28);
    rig.leftArm.elbow.rotation.set(-0.55, 0, 0);
    rig.rightArm.elbow.rotation.set(-0.55, 0, 0);
    // Wide power stance
    rig.leftLeg.hip.rotation.set(-0.25, 0, -0.28);
    rig.rightLeg.hip.rotation.set(0.22, 0, 0.28);
    rig.leftLeg.knee.rotation.set(0.38, 0, 0);
    rig.rightLeg.knee.rotation.set(0.32, 0, 0);
  } else if (st === 'carrying_prop') {
    rig.torsoPivot.rotation.x = -0.15;
    rig.leftArm.shoulder.rotation.set(-2.75, 0, -0.22);
    rig.rightArm.shoulder.rotation.set(-2.75, 0, 0.22);
    rig.leftArm.elbow.rotation.set(-0.35, 0, 0);
    rig.rightArm.elbow.rotation.set(-0.35, 0, 0);
    rig.leftLeg.hip.rotation.set(-0.18, 0, -0.15);
    rig.rightLeg.hip.rotation.set(0.18, 0, 0.15);
  } else if (st === 'firing_weapon') {
    // Braced two-handed Flamethrower / Watergun firing stance with live recoil!
    const spd = Math.hypot(fighter.vx, fighter.vz);
    const moveAmt = Math.min(1, spd / 3.2);
    const stride = Math.sin(p) * 0.45 * moveAmt;
    const recoil = Math.sin(elapsed * 44 + fighter.id) * 0.035;
    rig.bodyPivot.position.y = 0.90;
    rig.torsoPivot.rotation.set(-0.08 + recoil, -0.18, 0);
    rig.headPivot.rotation.y = 0.16;

    // Right arm grips trigger, left arm braces forward pump/barrel
    rig.rightArm.shoulder.rotation.set(-1.12 + recoil, -0.12, 0.14);
    rig.rightArm.elbow.rotation.set(-0.55, 0, 0);
    rig.leftArm.shoulder.rotation.set(-1.28 + recoil * 0.8, 0.48, -0.32);
    rig.leftArm.elbow.rotation.set(-0.65, 0, 0);

    // Wide braced legs with tactical strafe
    rig.leftLeg.hip.rotation.set(-0.22 + stride, 0, -0.20);
    rig.rightLeg.hip.rotation.set(0.18 - stride, 0, 0.20);
    rig.leftLeg.knee.rotation.set(0.34, 0, 0);
    rig.rightLeg.knee.rotation.set(0.28, 0, 0);

    rig.weaponAnchor.position.set(0.22, 0.26, 0.34 + recoil * 0.9);
    rig.weaponAnchor.rotation.set(recoil * 0.6, 0.16, 0);
  } else if (st === 'dash') {
    // Aggressive shoulder-ram charge!
    rig.torsoPivot.rotation.set(0.45, 0.48, 0);
    rig.leftArm.shoulder.rotation.set(-0.9, 0, -0.5);
    rig.rightArm.shoulder.rotation.set(0.8, 0, 0.35);
    rig.leftLeg.hip.rotation.set(-0.75, 0, 0);
    rig.rightLeg.hip.rotation.set(0.65, 0, 0);
    rig.leftLeg.knee.rotation.set(0.65, 0, 0);
    rig.rightLeg.knee.rotation.set(0.35, 0, 0);
  } else if (st === 'attack_strike') {
    const swing = Math.min(1, fighter.stateTimer / 0.16);
    rig.torsoPivot.rotation.set(-0.1, -0.75 + swing * 1.45, 0);
    rig.rightArm.shoulder.rotation.set(-0.3 - swing * 2.1, 0, 0.25);
    rig.rightArm.elbow.rotation.set(-0.85, 0, 0);
    rig.leftArm.shoulder.rotation.set(-0.6, 0, -0.45);
    rig.leftLeg.hip.rotation.set(-0.3, 0, -0.15);
    rig.rightLeg.hip.rotation.set(0.35, 0, 0.15);
  } else {
    // Running / stalking athletic gait
    const spd = Math.hypot(fighter.vx, fighter.vz);
    const moveAmt = Math.min(1, spd / 4.5);
    const stride = Math.sin(p) * 0.82 * moveAmt;
    rig.bodyPivot.position.y = 0.94 + Math.abs(Math.cos(p)) * 0.08 * moveAmt;
    rig.torsoPivot.rotation.set(0.24 * moveAmt, Math.sin(p) * 0.16 * moveAmt, 0);

    rig.leftLeg.hip.rotation.x = stride;
    rig.rightLeg.hip.rotation.x = -stride;
    rig.leftLeg.knee.rotation.x = Math.max(0, -stride * 0.95) + 0.14;
    rig.rightLeg.knee.rotation.x = Math.max(0, stride * 0.95) + 0.14;

    if (hasWeapon) {
      // Tactical weapon-carry ready stance while running/strafing
      rig.rightArm.shoulder.rotation.set(-0.95 - stride * 0.15, -0.1, 0.16);
      rig.rightArm.elbow.rotation.set(-0.75, 0, 0);
      rig.leftArm.shoulder.rotation.set(-1.05 + stride * 0.15, 0.42, -0.25);
      rig.leftArm.elbow.rotation.set(-0.85, 0, 0);
      rig.weaponAnchor.position.set(0.23, 0.24, 0.30);
      rig.weaponAnchor.rotation.set(0.06 * moveAmt, 0.05, 0);
    } else {
      // Boxing guard when slow, athletic pump when sprinting
      rig.leftArm.shoulder.rotation.set(-0.75 - stride * 0.75, 0, -0.22);
      rig.rightArm.shoulder.rotation.set(-0.75 + stride * 0.75, 0, 0.22);
      rig.leftArm.elbow.rotation.set(-1.15 + moveAmt * 0.35, 0, 0);
      rig.rightArm.elbow.rotation.set(-1.15 + moveAmt * 0.35, 0, 0);
    }
  }

  // Sync held weapon visual & muzzle light
  const wantWeaponKey = hasWeapon ? `${fighter.weapon.id}:${fighter.weapon.type}` : null;
  if (wantWeaponKey !== rig.weaponKey) {
    for (let i = rig.weaponAnchor.children.length - 1; i >= 0; i--) {
      const child = rig.weaponAnchor.children[i];
      if (child !== rig.muzzleLight) {
        rig.weaponAnchor.remove(child);
      }
    }
    rig.weaponKey = wantWeaponKey;
    if (hasWeapon) {
      rig.weaponAnchor.add(createWeaponMesh(fighter.weapon.type));
    }
  }
  rig.weaponAnchor.visible = hasWeapon && st !== 'grappling' && st !== 'carrying_prop';
  if (fighter.firingWeapon && hasWeapon) {
    const isFlame = fighter.weapon.type === 'flamethrower';
    rig.muzzleLight.color.setHex(isFlame ? 0xff7a18 : 0x38bdf8);
    rig.muzzleLight.intensity = isFlame
      ? 3.4 + Math.sin(elapsed * 48 + fighter.id) * 0.9
      : 1.8 + Math.sin(elapsed * 32 + fighter.id) * 0.35;
  } else {
    rig.muzzleLight.intensity = 0;
  }

  // Sync held overhead environmental prop visual
  const wantKey = fighter.heldProp
    ? `${fighter.heldProp.propId}:${fighter.heldProp.propKind}:${fighter.heldProp.explosive}:${fighter.heldProp.burning}`
    : null;
  if (wantKey !== rig.heldPropKey) {
    while (rig.heldPropAnchor.children.length > 0) {
      rig.heldPropAnchor.remove(rig.heldPropAnchor.children[0]);
    }
    rig.heldPropKey = wantKey;
    if (fighter.heldProp) {
      rig.heldPropAnchor.add(
        createPropPreviewMesh(
          fighter.heldProp.propKind,
          fighter.heldProp.explosive,
          fighter.heldProp.burning
        )
      );
    }
  }
}

export class DuelVisualManager {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.visible = false;
    this.scene.add(this.group);

    this.rigs = [];
    this.streamVisuals = [];
    this.weaponPickups = new Map();
    this.projectileMeshes = new Map();
    this.shockwaves = [];
  }

  attachDuel(duel) {
    this.clear();
    if (!duel) return;
    this.group.visible = true;
    for (let i = 0; i < duel.fighters.length; i++) {
      const rig = createFighterRig(duel.fighters[i]);
      this.group.add(rig.root);
      this.rigs.push(rig);

      const stream = createWeaponStreamVisual();
      this.group.add(stream.root);
      this.streamVisuals.push(stream);
    }
    this.sync(duel, 0);
  }

  spawnShockwave(x, y, z, colorHex = 0xfb923c, maxRadius = 2.8) {
    const geom = new THREE.RingGeometry(0.18, 0.42, 24);
    geom.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(x, y + 0.08, z);
    mesh.userData.noRaycast = true;
    this.group.add(mesh);
    this.shockwaves.push({ mesh, age: 0, duration: 0.42, maxRadius });
  }

  sync(duel, elapsed, dt = 0.016) {
    if (!duel || !duel.active) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;

    // Sync fighters & active flamethrower/watergun streams
    for (let i = 0; i < duel.fighters.length; i++) {
      const f = duel.fighters[i];
      if (this.rigs[i]) {
        updateFighterRig(this.rigs[i], f, elapsed);
      }
      const stream = this.streamVisuals[i];
      if (stream) {
        if (f.firingWeapon && f.weapon) {
          const dx = f.weaponAimX - f.weaponNozzleX;
          const dy = f.weaponAimY - f.weaponNozzleY;
          const dz = f.weaponAimZ - f.weaponNozzleZ;
          const len = Math.max(0.35, Math.hypot(dx, dy, dz));
          const isFlame = f.weapon.type === 'flamethrower';

          stream.root.visible = true;
          stream.root.position.set(f.weaponNozzleX, f.weaponNozzleY, f.weaponNozzleZ);
          stream.root.lookAt(f.weaponAimX, f.weaponAimY, f.weaponAimZ);
          stream.flameGroup.visible = isFlame;
          stream.waterGroup.visible = !isFlame;

          if (isFlame) {
            const pulse = 0.88 + Math.sin(elapsed * 42 + i * 2.1) * 0.22;
            stream.flameGroup.scale.set(pulse, pulse, len);
            stream.outerFlameMat.opacity = 0.34 + Math.sin(elapsed * 55 + i) * 0.1;
            stream.coreFlameMat.opacity = 0.65 + Math.cos(elapsed * 60 + i) * 0.15;
          } else {
            const pulse = 0.92 + Math.sin(elapsed * 36 + i * 1.7) * 0.12;
            stream.waterGroup.scale.set(pulse, pulse, len);
            stream.outerWaterMat.opacity = 0.45 + Math.sin(elapsed * 44 + i) * 0.1;
          }
        } else {
          stream.root.visible = false;
        }
      }
    }

    // Sync ground weapon pickups (Flamethrower & Watergun on the ground!)
    const activeWeaponIds = new Set();
    const weapons = duel.weapons || [];
    for (let i = 0; i < weapons.length; i++) {
      const w = weapons[i];
      activeWeaponIds.add(w.id);
      let vis = this.weaponPickups.get(w.id);
      if (!vis) {
        vis = createGroundWeaponVisual(w.type);
        this.group.add(vis.root);
        this.weaponPickups.set(w.id, vis);
      }
      if (w.heldBy != null) {
        vis.root.visible = false;
      } else {
        vis.root.visible = true;
        vis.root.position.set(w.x, w.y, w.z);
        vis.meshHolder.position.y = 0.36 + Math.sin(w.bobPhase) * 0.08;
        vis.meshHolder.rotation.y = w.yaw;
        const pulse = 0.92 + Math.sin(w.bobPhase * 1.6) * 0.14;
        vis.ring.scale.set(pulse, pulse, 1);
        vis.ringMat.opacity = 0.68 + Math.sin(w.bobPhase * 1.6) * 0.2;
        vis.innerRing.scale.set(1.15 - (pulse - 0.92), 1.15 - (pulse - 0.92), 1);
      }
    }
    for (const [id, vis] of this.weaponPickups.entries()) {
      if (!activeWeaponIds.has(id)) {
        this.group.remove(vis.root);
        this.weaponPickups.delete(id);
      }
    }

    // Sync thrown environmental projectiles
    const activeIds = new Set();
    for (let i = 0; i < duel.projectiles.length; i++) {
      const proj = duel.projectiles[i];
      activeIds.add(proj.id);
      let mesh = this.projectileMeshes.get(proj.id);
      if (!mesh) {
        mesh = createPropPreviewMesh(proj.propKind, proj.explosive, proj.burning);
        this.group.add(mesh);
        this.projectileMeshes.set(proj.id, mesh);
      }
      mesh.position.set(proj.x, proj.y, proj.z);
      mesh.rotation.set(proj.spinAngle, proj.spinAngle * 0.7, proj.spinAngle * 0.4);
    }
    for (const [id, mesh] of this.projectileMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(mesh);
        this.projectileMeshes.delete(id);
      }
    }

    // Step expanding shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.age += dt;
      const t = Math.min(1, sw.age / sw.duration);
      const sc = 0.5 + t * sw.maxRadius;
      sw.mesh.scale.set(sc, sc, sc);
      sw.mesh.material.opacity = (1 - t) * 0.85;
      if (sw.age >= sw.duration) {
        this.group.remove(sw.mesh);
        sw.mesh.geometry.dispose();
        sw.mesh.material.dispose();
        this.shockwaves.splice(i, 1);
      }
    }
  }

  clear() {
    for (const rig of this.rigs) {
      this.group.remove(rig.root);
    }
    this.rigs.length = 0;
    for (const stream of this.streamVisuals) {
      this.group.remove(stream.root);
    }
    this.streamVisuals.length = 0;
    for (const vis of this.weaponPickups.values()) {
      this.group.remove(vis.root);
    }
    this.weaponPickups.clear();
    for (const mesh of this.projectileMeshes.values()) {
      this.group.remove(mesh);
    }
    this.projectileMeshes.clear();
    for (const sw of this.shockwaves) {
      this.group.remove(sw.mesh);
      sw.mesh.geometry.dispose();
      sw.mesh.material.dispose();
    }
    this.shockwaves.length = 0;
    this.group.visible = false;
  }
}
