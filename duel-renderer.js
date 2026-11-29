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

  const st = fighter.state;
  const p = fighter.animPhase;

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

    // Boxing guard when slow, athletic pump when sprinting
    rig.leftArm.shoulder.rotation.set(-0.75 - stride * 0.75, 0, -0.22);
    rig.rightArm.shoulder.rotation.set(-0.75 + stride * 0.75, 0, 0.22);
    rig.leftArm.elbow.rotation.set(-1.15 + moveAmt * 0.35, 0, 0);
    rig.rightArm.elbow.rotation.set(-1.15 + moveAmt * 0.35, 0, 0);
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

    // Sync fighters
    for (let i = 0; i < duel.fighters.length; i++) {
      if (this.rigs[i]) {
        updateFighterRig(this.rigs[i], duel.fighters[i], elapsed);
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
