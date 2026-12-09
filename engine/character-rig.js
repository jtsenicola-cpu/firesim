/**
 * AAA Stylized-Tactical Procedural Character Rig & 2-Bone Analytical IK Module.
 *
 * Designed for instant-load browser multiplayer:
 *  - Zero external model downloads (< 20 ms init)
 *  - Shared sculpted anatomical geometries (Lathe, Capsule, contoured armor)
 *  - Shared procedural PBR tactical weave & carbon-armor normal/roughness maps
 *  - Deterministic cosmetic variants (helmet crests, visors, antenna) from cosmeticSeed
 *  - Analytical 2-bone Foot & Two-Hand Weapon IK (zero per-frame allocations)
 *  - Compatible with engine/ragdoll.js (13-node Euphoria-lite active ragdoll)
 */

import * as THREE from 'three';
import { applySplatoonStyleToObject } from './shaders.js';

let _sharedAssets = null;
let _sharedContactShadowTex = null;

function getSharedContactShadowTexture() {
  if (_sharedContactShadowTex) return _sharedContactShadowTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 31);
  grad.addColorStop(0.0, 'rgba(8, 12, 20, 0.72)');
  grad.addColorStop(0.48, 'rgba(8, 12, 20, 0.42)');
  grad.addColorStop(0.82, 'rgba(8, 12, 20, 0.12)');
  grad.addColorStop(1.0, 'rgba(8, 12, 20, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  _sharedContactShadowTex = new THREE.CanvasTexture(c);
  return _sharedContactShadowTex;
}

function createCanvasTexture(size, drawFn, repeatX = 1, repeatY = 1) {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

function getSharedCharacterAssets() {
  if (_sharedAssets) return _sharedAssets;

  // 1. Tactical ripstop / ballistic nylon weave bump + roughness maps
  const fabricBump = createCanvasTexture(128, (ctx, s) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, s, s);
    // Fine woven crosshatch
    for (let y = 0; y < s; y += 4) {
      for (let x = 0; x < s; x += 4) {
        const alt = ((x + y) >> 2) & 1;
        ctx.fillStyle = alt ? '#969696' : '#6a6a6a';
        ctx.fillRect(x, y, 2, 2);
      }
    }
    // Ripstop grid reinforcement threads
    ctx.strokeStyle = '#b4b4b4';
    ctx.lineWidth = 1;
    for (let i = 0; i < s; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(s, i);
      ctx.stroke();
    }
  }, 3, 3);

  const fabricRough = createCanvasTexture(128, (ctx, s) => {
    ctx.fillStyle = '#b8b8b8';
    ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 8) {
      ctx.fillStyle = y % 16 === 0 ? '#a0a0a0' : '#c8c8c8';
      ctx.fillRect(0, y, s, 2);
    }
  }, 3, 3);

  // 2. Micro-machined carbon / ceramic armor plate bump map
  const armorBump = createCanvasTexture(128, (ctx, s) => {
    ctx.fillStyle = '#7e7e7e';
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = '#929292';
    ctx.lineWidth = 2;
    for (let i = -s; i < s * 2; i += 8) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + s, s);
      ctx.stroke();
    }
    // Subtle panel seam line
    ctx.strokeStyle = '#484848';
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, s - 8, s - 8);
  }, 2, 2);

  // 3. Shared sculpted anatomical geometries (zero BoxGeometry limbs!)
  // Athletic V-tapered torso via LatheGeometry (scaled in Z for chest depth)
  const torsoProfile = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.165, 0.02), // waist base
    new THREE.Vector2(0.175, 0.14), // abs
    new THREE.Vector2(0.225, 0.30), // ribcage
    new THREE.Vector2(0.262, 0.44), // broad chest
    new THREE.Vector2(0.245, 0.54), // trapezius / upper chest
    new THREE.Vector2(0.115, 0.58), // neck base
    new THREE.Vector2(0.01, 0.59)
  ];
  const torsoGeom = new THREE.LatheGeometry(torsoProfile, 14);
  torsoGeom.scale(1.06, 1.0, 0.66);
  torsoGeom.computeVertexNormals();

  // Contoured ballistic chest plate carrier
  const vestProfile = [
    new THREE.Vector2(0.185, 0.14),
    new THREE.Vector2(0.242, 0.28),
    new THREE.Vector2(0.268, 0.43),
    new THREE.Vector2(0.235, 0.52),
    new THREE.Vector2(0.145, 0.54)
  ];
  const vestGeom = new THREE.LatheGeometry(vestProfile, 12);
  vestGeom.scale(1.03, 1.0, 0.72);
  vestGeom.computeVertexNormals();

  // Sculpted pelvis & waist belt
  const pelvisGeom = new THREE.CylinderGeometry(0.19, 0.215, 0.22, 12);
  pelvisGeom.scale(1.08, 1.0, 0.72);
  const beltGeom = new THREE.CylinderGeometry(0.205, 0.205, 0.075, 14);
  beltGeom.scale(1.09, 1.0, 0.76);

  // High tactical collar
  const collarGeom = new THREE.CylinderGeometry(0.145, 0.175, 0.10, 12, 1, true);
  collarGeom.scale(1.05, 1.0, 0.92);

  // Sculpted rounded shoulder pauldron (upper hemisphere shell)
  const pauldronGeom = new THREE.SphereGeometry(0.145, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58);
  pauldronGeom.scale(1.05, 0.92, 1.15);

  // Aerodynamic sculpted ballistic helmet
  const helmetGeom = new THREE.SphereGeometry(0.185, 16, 12);
  helmetGeom.scale(0.95, 1.02, 1.08);
  const jawGuardGeom = new THREE.CylinderGeometry(0.145, 0.115, 0.13, 12);
  jawGuardGeom.scale(0.94, 1.0, 1.05);
  const neckGeom = new THREE.CylinderGeometry(0.078, 0.095, 0.12, 10);

  // Curved panoramic tactical visor (hugging helmet front)
  const visorGeom = new THREE.CylinderGeometry(0.188, 0.178, 0.105, 16, 1, true, -Math.PI * 0.38, Math.PI * 0.76);
  visorGeom.scale(0.96, 1.0, 1.09);
  const browGeom = new THREE.CylinderGeometry(0.194, 0.190, 0.036, 14, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
  browGeom.scale(0.96, 1.0, 1.10);

  // Sculpted anatomical limbs (Capsules + contoured pads)
  const deltoidGeom = new THREE.SphereGeometry(0.095, 10, 8);
  const upperArmGeom = new THREE.CapsuleGeometry(0.072, 0.21, 6, 10);
  const elbowPadGeom = new THREE.SphereGeometry(0.076, 10, 8);
  const forearmGeom = new THREE.CapsuleGeometry(0.064, 0.19, 6, 10);
  const bracerGeom = new THREE.CylinderGeometry(0.076, 0.068, 0.15, 10);
  const glovePalmGeom = new THREE.CapsuleGeometry(0.056, 0.06, 5, 8);

  const thighGeom = new THREE.CapsuleGeometry(0.098, 0.24, 6, 12);
  const kneePadGeom = new THREE.SphereGeometry(0.094, 10, 8);
  kneePadGeom.scale(0.92, 1.08, 1.05);
  const shinGeom = new THREE.CapsuleGeometry(0.076, 0.21, 6, 10);
  const shinGuardGeom = new THREE.CylinderGeometry(0.086, 0.072, 0.20, 10, 1, false, -Math.PI * 0.45, Math.PI * 0.9);

  // Sculpted tactical combat boot (cuff + sloped vamp + lug sole)
  const bootCuffGeom = new THREE.CylinderGeometry(0.082, 0.088, 0.11, 10);
  const bootVampGeom = new THREE.CapsuleGeometry(0.076, 0.14, 6, 10);
  bootVampGeom.rotateX(Math.PI * 0.5);
  const bootSoleGeom = new THREE.CapsuleGeometry(0.082, 0.15, 4, 10);
  bootSoleGeom.rotateX(Math.PI * 0.5);
  bootSoleGeom.scale(1.05, 0.52, 1.04);

  // Dynamic tactical scarf / cape tail (tapered ribbon)
  const tailGeom = new THREE.ConeGeometry(0.065, 0.34, 6);
  tailGeom.scale(1.15, 1.0, 0.38);
  tailGeom.rotateX(Math.PI);
  tailGeom.translate(0, -0.17, 0);

  // Tactical backpack / thruster canisters
  const packShellGeom = new THREE.CapsuleGeometry(0.115, 0.22, 6, 10);
  packShellGeom.scale(1.25, 1.0, 0.65);
  const canisterGeom = new THREE.CylinderGeometry(0.044, 0.048, 0.28, 10);
  const cellGlowGeom = new THREE.CylinderGeometry(0.032, 0.032, 0.18, 8);
  const antennaGeom = new THREE.CylinderGeometry(0.006, 0.011, 0.36, 6);
  antennaGeom.translate(0, 0.18, 0);

  // Tactical headset earcup
  const earCupGeom = new THREE.CylinderGeometry(0.068, 0.062, 0.052, 12);
  earCupGeom.rotateZ(Math.PI * 0.5);
  const earRingGeom = new THREE.TorusGeometry(0.046, 0.011, 6, 12);
  earRingGeom.rotateY(Math.PI * 0.5);

  // Pouches & tactical accessories
  const pouchGeom = new THREE.CapsuleGeometry(0.038, 0.055, 4, 8);
  pouchGeom.scale(1.15, 1.0, 0.65);
  const chestCoreGeom = new THREE.OctahedronGeometry(0.058, 1);
  chestCoreGeom.scale(1.2, 0.9, 0.45);
  const crestFinGeom = new THREE.ConeGeometry(0.048, 0.26, 6);
  crestFinGeom.rotateX(-Math.PI * 0.42);
  crestFinGeom.scale(0.55, 1.0, 1.35);

  // Muzzle flash star geometry (crossed planes)
  const flashPlaneA = new THREE.PlaneGeometry(0.42, 0.42);
  const flashPlaneB = new THREE.PlaneGeometry(0.42, 0.42);
  flashPlaneB.rotateY(Math.PI * 0.5);
  const muzzleFlashMat = new THREE.MeshBasicMaterial({
    color: 0xfff3b0,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const muzzleCoreMat = new THREE.MeshBasicMaterial({
    color: 0xff8c1a,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  // Brass shell casing geometry & material
  const shellGeom = new THREE.CylinderGeometry(0.012, 0.012, 0.048, 6);
  shellGeom.rotateZ(Math.PI * 0.5);
  const shellMat = new THREE.MeshStandardMaterial({
    color: 0xf5c542,
    emissive: 0x6b4200,
    emissiveIntensity: 0.25,
    roughness: 0.24,
    metalness: 0.88
  });

  _sharedAssets = {
    fabricBump,
    fabricRough,
    armorBump,
    torsoGeom,
    vestGeom,
    pelvisGeom,
    beltGeom,
    collarGeom,
    pauldronGeom,
    helmetGeom,
    jawGuardGeom,
    neckGeom,
    visorGeom,
    browGeom,
    deltoidGeom,
    upperArmGeom,
    elbowPadGeom,
    forearmGeom,
    bracerGeom,
    glovePalmGeom,
    thighGeom,
    kneePadGeom,
    shinGeom,
    shinGuardGeom,
    bootCuffGeom,
    bootVampGeom,
    bootSoleGeom,
    tailGeom,
    packShellGeom,
    canisterGeom,
    cellGlowGeom,
    antennaGeom,
    earCupGeom,
    earRingGeom,
    pouchGeom,
    chestCoreGeom,
    crestFinGeom,
    flashPlaneA,
    flashPlaneB,
    muzzleFlashMat,
    muzzleCoreMat,
    shellGeom,
    shellMat
  };
  return _sharedAssets;
}

/**
 * Create a sculpted AAA stylized-tactical fighter rig.
 * Deterministic cosmetic variations come from `fighter.cosmeticSeed ?? fighter.id`.
 */
export function createSculptedFighterRig(fighter) {
  const A = getSharedCharacterAssets();
  const seed = Math.abs(Math.floor(fighter.cosmeticSeed ?? fighter.id ?? 0));
  const root = new THREE.Group();
  root.userData.noRaycast = true;

  // PBR Tactical Materials (team primary armor, matte tactical under-suit, brushed titanium trim, glossy visor)
  const primaryMat = new THREE.MeshStandardMaterial({
    color: fighter.colorHex,
    emissive: fighter.colorHex,
    emissiveIntensity: 0.14,
    roughness: 0.34,
    metalness: 0.22,
    bumpMap: A.armorBump,
    bumpScale: 0.018
  });
  const suitMat = new THREE.MeshStandardMaterial({
    color: 0x1c2233,
    emissive: 0x0a0e1a,
    emissiveIntensity: 0.04,
    roughness: 0.72,
    metalness: 0.08,
    bumpMap: A.fabricBump,
    bumpScale: 0.025,
    roughnessMap: A.fabricRough
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.30,
    metalness: 0.45,
    bumpMap: A.armorBump,
    bumpScale: 0.012
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x262f42,
    roughness: 0.38,
    metalness: 0.62
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: fighter.accentHex,
    emissive: fighter.accentHex,
    emissiveIntensity: 0.62,
    roughness: 0.20,
    metalness: 0.18
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: fighter.visorHex,
    emissive: fighter.visorHex,
    emissiveIntensity: 0.95,
    roughness: 0.08,
    metalness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06
  });

  // Ground indicator ring (crisp team aura under feet)
  // Ground team/accent ring + grounded soft contact shadow blob (anchors boots cleanly to asphalt/grass)
  const contactShadowGeom = new THREE.CircleGeometry(0.62, 18);
  contactShadowGeom.rotateX(-Math.PI / 2);
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: getSharedContactShadowTexture(),
    color: 0x05080f,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const contactShadow = new THREE.Mesh(contactShadowGeom, contactShadowMat);
  contactShadow.position.y = 0.024;
  contactShadow.userData.noRaycast = true;
  root.add(contactShadow);

  const ringGeom = new THREE.RingGeometry(0.44, 0.60, 28);
  ringGeom.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: fighter.colorHex,
    transparent: true,
    opacity: 0.80,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const groundRing = new THREE.Mesh(ringGeom, ringMat);
  groundRing.position.y = 0.04;
  root.add(groundRing);

  // Pelvis & Utility Belt
  const bodyPivot = new THREE.Group();
  bodyPivot.position.y = 0.94;
  root.add(bodyPivot);

  const pelvis = new THREE.Mesh(A.pelvisGeom, suitMat);
  pelvis.position.y = -0.06;
  bodyPivot.add(pelvis);

  const belt = new THREE.Mesh(A.beltGeom, darkMetalMat);
  belt.position.y = 0.01;
  bodyPivot.add(belt);

  const buckle = new THREE.Mesh(A.pouchGeom, titaniumMat);
  buckle.scale.set(1.1, 0.7, 0.8);
  buckle.position.set(0, 0.01, 0.155);
  bodyPivot.add(buckle);

  for (const sx of [-1, 1]) {
    const hipPouch = new THREE.Mesh(A.pouchGeom, darkMetalMat);
    hipPouch.position.set(sx * 0.21, -0.01, 0.05);
    hipPouch.rotation.z = sx * 0.12;
    bodyPivot.add(hipPouch);
  }

  // Sculpted Athletic Torso & Ballistic Plate Carrier
  const torsoPivot = new THREE.Group();
  torsoPivot.position.y = 0.03;
  bodyPivot.add(torsoPivot);

  const torsoMesh = new THREE.Mesh(A.torsoGeom, suitMat);
  torsoPivot.add(torsoMesh);

  const vestMesh = new THREE.Mesh(A.vestGeom, primaryMat);
  torsoPivot.add(vestMesh);

  const collarMesh = new THREE.Mesh(A.collarGeom, darkMetalMat);
  collarMesh.position.y = 0.56;
  torsoPivot.add(collarMesh);

  // Sternum tactical emblem / glowing energy core
  const chestCore = new THREE.Mesh(A.chestCoreGeom, accentMat);
  chestCore.position.set(0, 0.39, 0.185);
  torsoPivot.add(chestCore);

  // Chest mag pouches (3 sculpted pouches across lower plate carrier)
  for (const px of [-0.11, 0, 0.11]) {
    const magPouch = new THREE.Mesh(A.pouchGeom, darkMetalMat);
    magPouch.position.set(px, 0.22, 0.175);
    torsoPivot.add(magPouch);
  }

  // Sleek Tactical Jump-Pack / Power Pack on back
  const packGroup = new THREE.Group();
  packGroup.position.set(0, 0.34, -0.21);
  const packShell = new THREE.Mesh(A.packShellGeom, darkMetalMat);
  packGroup.add(packShell);
  for (const sx of [-0.095, 0.095]) {
    const canister = new THREE.Mesh(A.canisterGeom, titaniumMat);
    canister.position.set(sx, 0.01, -0.04);
    canister.rotation.z = sx * 0.45;
    const cellGlow = new THREE.Mesh(A.cellGlowGeom, accentMat);
    cellGlow.position.set(sx, 0.01, -0.062);
    cellGlow.rotation.z = sx * 0.45;
    packGroup.add(canister, cellGlow);
  }
  const antennaPivot = new THREE.Group();
  antennaPivot.position.set(-0.11, 0.18, -0.03);
  const antennaMesh = new THREE.Mesh(A.antennaGeom, darkMetalMat);
  antennaPivot.add(antennaMesh);
  packGroup.add(antennaPivot);
  torsoPivot.add(packGroup);

  // Sculpted layered shoulder pauldrons
  for (const sx of [-1, 1]) {
    const pauldron = new THREE.Mesh(A.pauldronGeom, titaniumMat);
    pauldron.position.set(sx * 0.30, 0.49, 0);
    pauldron.rotation.z = -sx * 0.45;
    const trim = new THREE.Mesh(A.pouchGeom, primaryMat);
    trim.scale.set(1.2, 0.45, 1.4);
    trim.position.set(sx * 0.34, 0.49, 0);
    trim.rotation.z = -sx * 0.45;
    torsoPivot.add(pauldron, trim);
  }

  // Sculpted Tactical Helmet & Curved Panoramic Visor
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.60, 0);
  torsoPivot.add(headPivot);

  const neck = new THREE.Mesh(A.neckGeom, suitMat);
  neck.position.y = 0.04;
  headPivot.add(neck);

  // Matte gunmetal/carbon ballistic helmet shell with team-colored top stripe (reads cleanly as tactical armor from behind!)
  const helmet = new THREE.Mesh(A.helmetGeom, darkMetalMat);
  helmet.position.y = 0.21;
  headPivot.add(helmet);

  const helmetStripe = new THREE.Mesh(A.pouchGeom, primaryMat);
  helmetStripe.scale.set(0.65, 1.85, 2.2);
  helmetStripe.position.set(0, 0.36, -0.02);
  headPivot.add(helmetStripe);

  const jawGuard = new THREE.Mesh(A.jawGuardGeom, darkMetalMat);
  jawGuard.position.set(0, 0.115, 0.035);
  headPivot.add(jawGuard);

  const visor = new THREE.Mesh(A.visorGeom, visorMat);
  visor.position.set(0, 0.215, 0.015);
  headPivot.add(visor);

  const brow = new THREE.Mesh(A.browGeom, titaniumMat);
  brow.position.set(0, 0.278, 0.018);
  headPivot.add(brow);

  // Deterministic multiplayer cosmetic crest variant
  if (seed % 3 !== 2) {
    const crest = new THREE.Mesh(A.crestFinGeom, seed % 2 === 0 ? titaniumMat : accentMat);
    crest.position.set(0, 0.38, -0.02);
    headPivot.add(crest);
  }

  // Tactical comms headset on ears
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(A.earCupGeom, darkMetalMat);
    ear.position.set(sx * 0.175, 0.20, -0.01);
    const earRing = new THREE.Mesh(A.earRingGeom, accentMat);
    earRing.position.set(sx * 0.202, 0.20, -0.01);
    headPivot.add(ear, earRing);
  }

  // Dynamic tactical scarf / cowl tails hanging off rear helmet/collar (spring-driven secondary motion)
  const tailL = new THREE.Mesh(A.tailGeom, primaryMat);
  tailL.position.set(-0.085, 0.12, -0.16);
  tailL.rotation.x = 0.35;
  const tailR = new THREE.Mesh(A.tailGeom, accentMat);
  tailR.position.set(0.085, 0.12, -0.16);
  tailR.rotation.x = 0.35;
  headPivot.add(tailL, tailR);

  // Sculpted Anatomical Arms
  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.33, 0.47, 0);
    torsoPivot.add(shoulder);

    const deltoid = new THREE.Mesh(A.deltoidGeom, suitMat);
    shoulder.add(deltoid);

    const upper = new THREE.Mesh(A.upperArmGeom, suitMat);
    upper.position.y = -0.16;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.32;
    shoulder.add(elbow);

    const elbowPad = new THREE.Mesh(A.elbowPadGeom, darkMetalMat);
    elbow.add(elbowPad);

    const forearm = new THREE.Mesh(A.forearmGeom, primaryMat);
    forearm.position.y = -0.14;
    elbow.add(forearm);

    const bracer = new THREE.Mesh(A.bracerGeom, titaniumMat);
    bracer.position.y = -0.17;
    elbow.add(bracer);

    const glove = new THREE.Mesh(A.glovePalmGeom, darkMetalMat);
    glove.position.y = -0.31;
    elbow.add(glove);

    return { shoulder, elbow, upperLen: 0.32, lowerLen: 0.31 };
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // Sculpted Anatomical Legs & Combat Boots
  const makeLeg = (side) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.155, -0.12, 0);
    bodyPivot.add(hip);

    const thigh = new THREE.Mesh(A.thighGeom, suitMat);
    thigh.position.y = -0.20;
    hip.add(thigh);

    // Tactical thigh armor strap / holster
    const thighPlate = new THREE.Mesh(A.pouchGeom, primaryMat);
    thighPlate.scale.set(0.95, 1.45, 0.9);
    thighPlate.position.set(side * 0.088, -0.19, 0.01);
    hip.add(thighPlate);

    const knee = new THREE.Group();
    knee.position.y = -0.40;
    hip.add(knee);

    const kneePad = new THREE.Mesh(A.kneePadGeom, titaniumMat);
    kneePad.position.set(0, 0.01, 0.055);
    knee.add(kneePad);

    const shin = new THREE.Mesh(A.shinGeom, suitMat);
    shin.position.y = -0.18;
    knee.add(shin);

    const shinGuard = new THREE.Mesh(A.shinGuardGeom, primaryMat);
    shinGuard.position.set(0, -0.17, 0.015);
    knee.add(shinGuard);

    // Multi-part combat boot
    const bootCuff = new THREE.Mesh(A.bootCuffGeom, darkMetalMat);
    bootCuff.position.set(0, -0.32, 0.0);
    const bootVamp = new THREE.Mesh(A.bootVampGeom, primaryMat);
    bootVamp.position.set(0, -0.365, 0.065);
    const bootSole = new THREE.Mesh(A.bootSoleGeom, titaniumMat);
    bootSole.position.set(0, -0.405, 0.065);
    knee.add(bootCuff, bootVamp, bootSole);

    return { hip, knee, upperLen: 0.40, lowerLen: 0.42 };
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  // Weapon & Prop anchors
  const heldPropAnchor = new THREE.Group();
  heldPropAnchor.position.set(0, 1.15, 0.18);
  torsoPivot.add(heldPropAnchor);

  const weaponAnchor = new THREE.Group();
  weaponAnchor.position.set(0.24, 0.24, 0.28);
  torsoPivot.add(weaponAnchor);

  // Muzzle flash burst attached to weaponAnchor (toggled briefly on each shot)
  const muzzleFlashGroup = new THREE.Group();
  muzzleFlashGroup.visible = false;
  const flashA = new THREE.Mesh(A.flashPlaneA, A.muzzleFlashMat);
  const flashB = new THREE.Mesh(A.flashPlaneB, A.muzzleCoreMat);
  muzzleFlashGroup.add(flashA, flashB);
  muzzleFlashGroup.position.set(0, 0.04, 0.78);
  weaponAnchor.add(muzzleFlashGroup);

  const noShadowSet = new Set([groundRing, contactShadow, flashA, flashB, visor, brow, chestCore, buckle, antennaMesh]);
  root.traverse((c) => {
    if (c.isMesh && !noShadowSet.has(c)) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
    c.userData.noRaycast = true;
  });
  applySplatoonStyleToObject(root);

  return {
    root,
    bodyPivot,
    torsoPivot,
    headPivot,
    tailL,
    tailR,
    antennaPivot,
    muzzleFlashGroup,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    heldPropAnchor,
    heldPropKey: null,
    weaponAnchor,
    weaponKey: null,
    groundRing,
    ringMat,
    contactShadow,
    contactShadowMat,
    baseAccentHex: fighter.accentHex,
    primaryMat,
    accentMat,
    visorMat,
    baseColor: new THREE.Color(fighter.colorHex),
    baseEmissive: new THREE.Color(fighter.colorHex),
    flashColor: new THREE.Color(0xffffff),
    burnColor: new THREE.Color(0xff6b00),
    animState: {
      initialized: false,
      prevElapsed: 0,
      prevYaw: fighter.yaw || 0,
      prevVy: 0,
      wasGrounded: true,
      landSquash: 0,
      bankRoll: 0,
      recoilKick: 0,
      muzzleFlashTimer: 0,
      equipTimer: 0,
      lastWeaponType: null,
      lastAmmo: null,
      hairAngle: 0.35,
      hairVel: 0,
      prevBodyY: 0.94,
      prevQuats: {
        body: new THREE.Quaternion(),
        torso: new THREE.Quaternion(),
        head: new THREE.Quaternion(),
        lSh: new THREE.Quaternion(),
        lEl: new THREE.Quaternion(),
        rSh: new THREE.Quaternion(),
        rEl: new THREE.Quaternion(),
        lHip: new THREE.Quaternion(),
        lKn: new THREE.Quaternion(),
        rHip: new THREE.Quaternion(),
        rKn: new THREE.Quaternion()
      }
    }
  };
}

// --- Zero-allocation Analytical 2-Bone IK Helpers ---
const _ikLocalTarget = new THREE.Vector3();
const _ikDir = new THREE.Vector3();

/**
 * Analytical 2-bone arm IK in torsoPivot local space.
 * Points the support (left) hand accurately onto a target foregrip point
 * relative to `torsoPivot` (e.g. rifle handguard / RPG forward grip).
 */
export function solveSupportArmIK(arm, targetLocalX, targetLocalY, targetLocalZ) {
  const sx = arm.shoulder.position.x;
  const sy = arm.shoulder.position.y;
  const sz = arm.shoulder.position.z;
  const dx = targetLocalX - sx;
  const dy = targetLocalY - sy;
  const dz = targetLocalZ - sz;

  const L1 = arm.upperLen || 0.32;
  const L2 = arm.lowerLen || 0.31;
  const maxReach = (L1 + L2) * 0.97;
  const minReach = Math.abs(L1 - L2) + 0.06;
  const rawDist = Math.hypot(dx, dy, dz);
  const dist = Math.max(minReach, Math.min(maxReach, rawDist));

  // Law of cosines for shoulder elevation & elbow bend
  const cosEl = Math.max(-1, Math.min(1, (L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2)));
  const elbowBend = Math.PI - Math.acos(cosEl); // positive bend magnitude

  const cosSh = Math.max(-1, Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)));
  const shOffset = Math.acos(cosSh);

  // Direction from shoulder to target in torso local space (+Z forward, -Y rest arm down)
  _ikDir.set(dx, dy, dz);
  if (rawDist > 1e-4) _ikDir.multiplyScalar(1 / rawDist);
  else _ikDir.set(0, -1, 0);

  // Pitch around X (0 = straight down -Y, -PI/2 = straight forward +Z)
  const horizForward = Math.hypot(_ikDir.x, _ikDir.z);
  const basePitch = -Math.atan2(horizForward, -_ikDir.y);
  // Yaw inward toward centerline (+X for left arm)
  const yawInward = Math.atan2(_ikDir.x, Math.max(0.05, _ikDir.z));

  arm.shoulder.rotation.set(
    basePitch + shOffset * 0.65,
    Math.max(-0.5, Math.min(0.95, yawInward * 0.85)),
    -0.22
  );
  arm.elbow.rotation.set(-Math.max(0.12, Math.min(2.1, elbowBend)), 0, 0);
}

/**
 * Analytical 2-bone hillside foot IK.
 * Computes exact hip & knee flexion angles to lift a foot by `liftY` meters
 * on an uphill slope without floating or clipping.
 */
export function solveFootSlopeIK(leg, liftY) {
  if (liftY <= 0.008) return;
  const L1 = leg.upperLen || 0.40;
  const L2 = leg.lowerLen || 0.42;
  const restLen = L1 + L2;
  const targetLen = Math.max(0.32, restLen - Math.min(0.34, liftY));

  const cosKnee = Math.max(-1, Math.min(1, (L1 * L1 + L2 * L2 - targetLen * targetLen) / (2 * L1 * L2)));
  const kneeFlex = Math.PI - Math.acos(cosKnee);
  const cosHip = Math.max(-1, Math.min(1, (L1 * L1 + targetLen * targetLen - L2 * L2) / (2 * L1 * targetLen)));
  const hipFlex = Math.acos(cosHip);

  leg.hip.rotation.x -= hipFlex;
  leg.knee.rotation.x += kneeFlex;
}

/**
 * Lightweight pooled brass shell casing ejector for AAA combat feel.
 * Zero dynamic allocations during combat; fixed pool of 48 shells.
 */
export class BrassShellPool {
  constructor(scene, maxShells = 48) {
    const A = getSharedCharacterAssets();
    this.maxShells = maxShells;
    this.shells = [];
    this.cursor = 0;
    this.group = new THREE.Group();
    this.group.userData.noRaycast = true;
    for (let i = 0; i < maxShells; i++) {
      const mesh = new THREE.Mesh(A.shellGeom, A.shellMat);
      mesh.visible = false;
      mesh.userData.noRaycast = true;
      this.group.add(mesh);
      this.shells.push({
        mesh,
        active: false,
        life: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        floorY: 0
      });
    }
    scene.add(this.group);
  }

  eject(x, y, z, yaw, floorY = 0) {
    const s = this.shells[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxShells;
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const backX = -Math.sin(yaw);
    const backZ = -Math.cos(yaw);
    const spread = (Math.random() - 0.5) * 0.9;
    s.active = true;
    s.life = 1.45;
    s.floorY = floorY + 0.02;
    s.mesh.position.set(x, y, z);
    s.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    s.mesh.visible = true;
    s.vx = rightX * (1.8 + Math.random() * 1.1) + backX * (0.4 + spread * 0.4);
    s.vy = 1.9 + Math.random() * 1.1;
    s.vz = rightZ * (1.8 + Math.random() * 1.1) + backZ * (0.4 + spread * 0.4);
    s.rx = (Math.random() - 0.5) * 26;
    s.ry = (Math.random() - 0.5) * 26;
    s.rz = (Math.random() - 0.5) * 26;
  }

  update(dt) {
    for (let i = 0; i < this.maxShells; i++) {
      const s = this.shells[i];
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      s.vy -= 14.5 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.rotation.x += s.rx * dt;
      s.mesh.rotation.y += s.ry * dt;
      s.mesh.rotation.z += s.rz * dt;
      if (s.mesh.position.y < s.floorY) {
        s.mesh.position.y = s.floorY;
        s.vy = Math.abs(s.vy) * 0.34;
        s.vx *= 0.62;
        s.vz *= 0.62;
        s.rx *= 0.5;
        s.ry *= 0.5;
        s.rz *= 0.5;
      }
    }
  }
}

export { _ikLocalTarget };
