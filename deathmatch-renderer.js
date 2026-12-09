/**
 * Articulated 3D fighter rigs, procedural combat pose animation,
 * 3D meshes for all 7 ground weapons (Flamethrower, RPG, Watergun, Pistol,
 * Assault Rifle, Grenades, Sniper Rifle), bullet tracers, sniper laser sights,
 * rocket/grenade/prop projectiles, and impact shockwave rings for Deathmatch Mode.
 */

import * as THREE from 'three';
import { applySplatoonStyleToObject } from './engine/shaders.js';
import { applyRagdollToRig } from './engine/ragdoll.js';
import {
  createSculptedFighterRig,
  solveSupportArmIK,
  solveFootSlopeIK,
  BrassShellPool
} from './engine/character-rig.js';
import { SkinnedCharacterController } from './engine/asset-loader.js';
import { getBarangayElevation } from './game/topography.js';

const WEAPON_RING_COLORS = {
  flamethrower: { outer: 0xff5a1f, inner: 0xffe600 },
  rpg: { outer: 0xff1e8a, inner: 0xff9ec4 },
  watergun: { outer: 0x00d4ff, inner: 0xcffafe },
  pistol: { outer: 0xffe600, inner: 0xffffff },
  assault_rifle: { outer: 0xa3ff00, inner: 0xd9ff80 },
  grenade: { outer: 0x00f59b, inner: 0xffe600 },
  sniper_rifle: { outer: 0xd946ef, inner: 0xf5d0fe },
  gravity_gun: { outer: 0xf59e0b, inner: 0x38bdf8 }
};

function createLimbMaterial(color, emissive = 0x000000, emissiveIntensity = 0, roughness = 0.28, metalness = 0.14) {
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

function createRocketProjectileMesh() {
  const g = new THREE.Group();
  const oliveMat = new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.42, metalness: 0.45 });
  const redTipMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x991b1b, emissiveIntensity: 0.45, roughness: 0.3 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4, metalness: 0.7 });
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xffa500,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending
  });

  // Shaft pointing along +Z
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.44, 8), tailMat);
  shaft.rotation.x = Math.PI * 0.5;
  shaft.position.z = -0.14;
  g.add(shaft);

  // Bulged RPG warhead
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.045, 0.22, 10), oliveMat);
  head.rotation.x = Math.PI * 0.5;
  head.position.z = 0.14;
  g.add(head);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.078, 0.22, 10), redTipMat);
  nose.rotation.x = Math.PI * 0.5;
  nose.position.z = 0.35;
  g.add(nose);

  // Glowing exhaust plume cone behind rocket
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.38, 8), flameMat);
  flame.rotation.x = -Math.PI * 0.5;
  flame.position.z = -0.52;
  g.add(flame);

  g.traverse((c) => {
    c.userData.noRaycast = true;
  });
  return g;
}

function createGrenadeProjectileMesh() {
  const g = new THREE.Group();
  // Iconic Splatoon Splat-Bomb tetrahedral glowing ink pouch!
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xa3ff00,
    emissive: 0x4d7c0f,
    emissiveIntensity: 0.35,
    roughness: 0.18,
    metalness: 0.08
  });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.25 });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff1e8a });

  const body = new THREE.Mesh(new THREE.ConeGeometry(0.145, 0.24, 3), bodyMat);
  body.position.y = 0.01;
  g.add(body);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.052, 0.06, 8), metalMat);
  cap.position.y = 0.14;
  g.add(cap);

  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.046, 8, 8), beaconMat);
  beacon.position.y = 0.19;
  beacon.name = 'fuseBeacon';
  g.add(beacon);

  g.traverse((c) => {
    c.castShadow = true;
    c.userData.noRaycast = true;
  });
  applySplatoonStyleToObject(g);
  return g;
}

export function createWeaponMesh(weaponType, isGroundPickup = false) {
  const g = new THREE.Group();
  // Vibrant Splatoon toy-tech plastic & sleek ink-black trim materials
  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x181c2e,
    roughness: 0.28,
    metalness: 0.25
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.24,
    metalness: 0.15
  });

  if (weaponType === 'flamethrower') {
    const tankMat = new THREE.MeshStandardMaterial({
      color: 0xea580c,
      emissive: 0x7c2d12,
      emissiveIntensity: 0.35,
      roughness: 0.32,
      metalness: 0.45
    });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.28, metalness: 0.78 });
    const hazardMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const pilotMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff9e2c).multiplyScalar(1.8) });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.50), darkMetal);
    body.position.set(0, 0.02, 0.05);
    g.add(body);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.055, 0.56, 10), darkMetal);
    barrel.rotation.x = Math.PI * 0.5;
    barrel.position.set(0, 0.04, 0.44);
    g.add(barrel);

    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.048, 0.14, 10), brassMat);
    nozzle.rotation.x = Math.PI * 0.5;
    nozzle.position.set(0, 0.04, 0.72);
    g.add(nozzle);

    const pilot = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), pilotMat);
    pilot.position.set(0, -0.01, 0.80);
    g.add(pilot);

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

    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.24), darkMetal);
    handle.position.set(0, 0.13, 0.06);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.18, 0.08), darkMetal);
    grip.position.set(0, -0.10, -0.14);
    grip.rotation.x = 0.25;
    g.add(handle, grip);
  } else if (weaponType === 'watergun') {
    const shellMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, emissive: 0x0369a1, emissiveIntensity: 0.25, roughness: 0.26, metalness: 0.22 });
    const tankMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 0.5, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.88 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3, metalness: 0.15 });
    const pumpMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xca8a04, emissiveIntensity: 0.25, roughness: 0.32, metalness: 0.15 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.56), shellMat);
    body.position.set(0, 0, 0.12);
    g.add(body);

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

    const barrelTop = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, 0.34, 10), trimMat);
    barrelTop.rotation.x = Math.PI * 0.5;
    barrelTop.position.set(0, 0.04, 0.52);
    const nozzleTip = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.038, 0.09, 10), pumpMat);
    nozzleTip.rotation.x = Math.PI * 0.5;
    nozzleTip.position.set(0, 0.04, 0.70);
    g.add(barrelTop, nozzleTip);

    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.24), pumpMat);
    pump.position.set(0, -0.10, 0.34);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.18, 0.08), trimMat);
    grip.position.set(0, -0.11, -0.10);
    grip.rotation.x = 0.25;
    g.add(pump, grip);
  } else if (weaponType === 'rpg') {
    // Chunky Splatoon Inkzooka / Blaster Launcher with neon coral tube, sunny yellow sleeve & hot-pink nose!
    const tubeMat = new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.24, metalness: 0.12 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xffe600, roughness: 0.28, metalness: 0.08 });
    const warheadMat = new THREE.MeshStandardMaterial({ color: 0x00d4ff, roughness: 0.20, metalness: 0.10 });
    const redStripeMat = new THREE.MeshStandardMaterial({ color: 0xff1e8a, emissive: 0x9d174d, emissiveIntensity: 0.45, roughness: 0.22 });

    // Main launch tube
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.96, 12), tubeMat);
    tube.rotation.x = Math.PI * 0.5;
    tube.position.set(0, 0.06, 0.08);
    g.add(tube);

    // Flared rear exhaust cone
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.095, 0.18, 12), darkMetal);
    exhaust.rotation.x = Math.PI * 0.5;
    exhaust.position.set(0, 0.06, -0.45);
    g.add(exhaust);

    // Wooden heat shield sleeve
    const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.32, 12), woodMat);
    shield.rotation.x = Math.PI * 0.5;
    shield.position.set(0, 0.06, -0.02);
    g.add(shield);

    // Protruding conical RPG warhead
    const warheadBody = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.052, 0.20, 12), warheadMat);
    warheadBody.rotation.x = Math.PI * 0.5;
    warheadBody.position.set(0, 0.06, 0.64);
    const warheadNose = new THREE.Mesh(new THREE.ConeGeometry(0.092, 0.24, 12), redStripeMat);
    warheadNose.rotation.x = Math.PI * 0.5;
    warheadNose.position.set(0, 0.06, 0.86);
    g.add(warheadBody, warheadNose);

    // Dual pistol grips
    const grip1 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.17, 0.07), woodMat);
    grip1.position.set(0, -0.07, 0.20);
    grip1.rotation.x = 0.2;
    const grip2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.15, 0.07), darkMetal);
    grip2.position.set(0, -0.06, -0.10);
    grip2.rotation.x = 0.15;
    g.add(grip1, grip2);
  } else if (weaponType === 'pistol') {
    // Sleek tactical semi-automatic handgun
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.095, 0.36), steelMat);
    slide.position.set(0, 0.06, 0.14);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.065, 0.32), darkMetal);
    frame.position.set(0, -0.01, 0.11);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.19, 0.095), darkMetal);
    grip.position.set(0, -0.11, -0.02);
    grip.rotation.x = 0.24;
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.024, 0.03), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    sight.position.set(0, 0.115, 0.29);
    g.add(slide, frame, grip, sight);
  } else if (weaponType === 'assault_rifle') {
    // Splatoon Splattershot-style Assault Blaster with neon lime handguard & glowing optic
    const oliveMat = new THREE.MeshStandardMaterial({ color: 0xa3ff00, roughness: 0.24, metalness: 0.10 });
    const opticGlow = new THREE.MeshBasicMaterial({ color: 0x00d4ff });

    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.44), darkMetal);
    receiver.position.set(0, 0.03, 0.08);
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.095, 0.30), oliveMat);
    handguard.position.set(0, 0.03, 0.42);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.34, 8), steelMat);
    barrel.rotation.x = Math.PI * 0.5;
    barrel.position.set(0, 0.04, 0.68);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.14, 0.26), darkMetal);
    stock.position.set(0, 0.0, -0.24);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.22, 0.09), steelMat);
    mag.position.set(0, -0.12, 0.18);
    mag.rotation.x = 0.22;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.075), darkMetal);
    grip.position.set(0, -0.09, -0.05);
    grip.rotation.x = 0.28;
    const optic = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.07, 0.12), darkMetal);
    optic.position.set(0, 0.125, 0.08);
    const dot = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.02), opticGlow);
    dot.position.set(0, 0.125, 0.145);
    g.add(receiver, handguard, barrel, stock, mag, grip, optic, dot);
  } else if (weaponType === 'grenade') {
    // Cluster of frag grenades on ground pickup (or single primed grenade in hand)
    const count = isGroundPickup ? 3 : 1;
    const offsets = count === 3
      ? [[0, 0.02, 0.08], [-0.14, -0.02, -0.06], [0.14, -0.02, -0.06]]
      : [[0, 0.04, 0.14]];
    for (let i = 0; i < count; i++) {
      const gr = createGrenadeProjectileMesh();
      gr.scale.setScalar(isGroundPickup ? 1.25 : 1.15);
      gr.position.set(offsets[i][0], offsets[i][1], offsets[i][2]);
      gr.rotation.y = i * 1.1;
      g.add(gr);
    }
  } else if (weaponType === 'gravity_gun') {
    // Half-Life 2 inspired Zero-Point Energy Field Manipulator (Gravity Gun): amber/gunmetal body + 3 energy prongs + glowing core
    const chassisMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.35 });
    const coreMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const emberMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.44), chassisMat);
    body.position.set(0, 0.04, 0.12);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.24, 10), darkMetal);
    drum.rotation.x = Math.PI * 0.5;
    drum.position.set(0, 0.05, 0.34);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), coreMat);
    core.position.set(0, 0.05, 0.49);
    const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.014, 6, 14), emberMat);
    coreRing.position.set(0, 0.05, 0.46);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.16, 0.08), darkMetal);
    grip.position.set(0, -0.09, -0.02);
    grip.rotation.x = 0.26;
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.13, 0.22), darkMetal);
    stock.position.set(0, 0.01, -0.18);
    // 3 angled manipulator claw prongs framing the glowing energy core
    for (let k = 0; k < 3; k++) {
      const ang = (k / 3) * Math.PI * 2 + Math.PI * 0.16;
      const prong = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.032, 0.26), steelMat);
      prong.position.set(Math.cos(ang) * 0.105, 0.05 + Math.sin(ang) * 0.105, 0.54);
      prong.rotation.y = -Math.cos(ang) * 0.24;
      prong.rotation.x = Math.sin(ang) * 0.24;
      g.add(prong);
    }
    g.add(body, drum, core, coreRing, grip, stock);
  } else {
    // Splatoon Splat Charger-style Long Sniper Rifle with vivid magenta/white chassis!
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xd946ef, roughness: 0.22, metalness: 0.14 });
    const lensMat = new THREE.MeshBasicMaterial({ color: 0x00f5ff });

    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.11, 0.50), bodyMat);
    receiver.position.set(0, 0.03, 0.08);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.72, 8), steelMat);
    barrel.rotation.x = Math.PI * 0.5;
    barrel.position.set(0, 0.05, 0.64);
    const brake = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.11), darkMetal);
    brake.position.set(0, 0.05, 1.02);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.15, 0.34), darkMetal);
    stock.position.set(0, 0.0, -0.30);
    const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.36, 10), darkMetal);
    scopeTube.rotation.x = Math.PI * 0.5;
    scopeTube.position.set(0, 0.145, 0.14);
    const scopeLens = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.04, 10), lensMat);
    scopeLens.rotation.x = Math.PI * 0.5;
    scopeLens.position.set(0, 0.145, 0.33);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.15, 0.10), darkMetal);
    mag.position.set(0, -0.09, 0.14);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.15, 0.07), darkMetal);
    grip.position.set(0, -0.09, -0.08);
    grip.rotation.x = 0.26;
    // Bipod legs
    for (const sx of [-0.06, 0.06]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 6), steelMat);
      leg.position.set(sx, -0.05, 0.46);
      leg.rotation.z = sx > 0 ? -0.35 : 0.35;
      g.add(leg);
    }
    g.add(receiver, barrel, brake, stock, scopeTube, scopeLens, mag, grip);
  }

  g.traverse((c) => {
    if (c.isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
    c.userData.noRaycast = true;
  });
  applySplatoonStyleToObject(g);
  return g;
}

function createGroundWeaponVisual(weaponType) {
  const root = new THREE.Group();
  root.userData.noRaycast = true;
  const cols = WEAPON_RING_COLORS[weaponType] || WEAPON_RING_COLORS.assault_rifle;

  const ringGeom = new THREE.RingGeometry(0.42, 0.62, 24);
  ringGeom.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: cols.outer,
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
    color: cols.inner,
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
  meshHolder.position.y = 0.38;
  const weaponMesh = createWeaponMesh(weaponType, true);
  const scale = weaponType === 'pistol' ? 1.45 : (weaponType === 'sniper_rifle' ? 1.08 : 1.24);
  weaponMesh.scale.setScalar(scale);
  weaponMesh.rotation.z = 0.16;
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

  // Flamethrower additive flame cone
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

  // Handheld Watergun thin squirt stream
  const waterGroup = new THREE.Group();
  const outerWaterGeom = new THREE.CylinderGeometry(0.065, 0.022, 1.0, 10, 1, true);
  outerWaterGeom.rotateX(Math.PI * 0.5);
  outerWaterGeom.translate(0, 0, 0.5);
  const outerWaterMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.46,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const outerWater = new THREE.Mesh(outerWaterGeom, outerWaterMat);

  const coreWaterGeom = new THREE.CylinderGeometry(0.028, 0.012, 1.0, 8, 1, true);
  coreWaterGeom.rotateX(Math.PI * 0.5);
  coreWaterGeom.translate(0, 0, 0.5);
  const coreWaterMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const coreWater = new THREE.Mesh(coreWaterGeom, coreWaterMat);
  waterGroup.add(outerWater, coreWater);

  // Gravity Gun tractor beam + floating held object preview
  const gravityGroup = new THREE.Group();
  const gravBeamGeom = new THREE.CylinderGeometry(0.14, 0.035, 1.0, 10, 1, true);
  gravBeamGeom.rotateX(Math.PI * 0.5);
  gravBeamGeom.translate(0, 0, 0.5);
  const gravBeamMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const gravBeam = new THREE.Mesh(gravBeamGeom, gravBeamMat);
  const gravCoreGeom = new THREE.CylinderGeometry(0.045, 0.015, 1.0, 8, 1, true);
  gravCoreGeom.rotateX(Math.PI * 0.5);
  gravCoreGeom.translate(0, 0, 0.5);
  const gravCoreMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const gravCore = new THREE.Mesh(gravCoreGeom, gravCoreMat);
  const gravPropHolder = new THREE.Group();
  gravityGroup.add(gravBeam, gravCore, gravPropHolder);

  // Sniper aiming laser sight
  const laserGeom = new THREE.CylinderGeometry(0.012, 0.012, 1.0, 6, 1, true);
  laserGeom.rotateX(Math.PI * 0.5);
  laserGeom.translate(0, 0, 0.5);
  const laserMat = new THREE.MeshBasicMaterial({
    color: 0xe879f9,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const laserBeam = new THREE.Mesh(laserGeom, laserMat);

  root.add(flameGroup, waterGroup, gravityGroup, laserBeam);
  root.traverse((c) => {
    c.userData.noRaycast = true;
  });

  return {
    root,
    flameGroup,
    waterGroup,
    gravityGroup,
    gravBeam,
    gravCore,
    gravPropHolder,
    gravPropKey: null,
    laserBeam,
    outerFlameMat,
    coreFlameMat,
    outerWaterMat,
    coreWaterMat,
    gravBeamMat,
    gravCoreMat,
    laserMat
  };
}

export function createFighterRig(fighter) {
  return createSculptedFighterRig(fighter);
}

/**
 * Mounts an authored skinned `.glb` character instance (e.g. `soldier.glb`) onto a fighter rig,
 * replacing the procedural mesh while preserving groundRing, weaponAnchor, muzzleFlash, and heldPropAnchor.
 */
export function attachSkinnedModelToRig(rig, inst) {
  if (!rig || !inst || !inst.root) return false;
  if (rig.skinnedRoot) {
    rig.root.remove(rig.skinnedRoot);
  }
  const skinnedMats = [];
  inst.root.traverse((obj) => {
    obj.userData.noRaycast = true;
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    if (obj.material) {
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map((m) => {
          const cl = m.clone();
          skinnedMats.push(cl);
          return cl;
        });
      } else {
        obj.material = obj.material.clone();
        skinnedMats.push(obj.material);
      }
    }
  });
  rig.bodyPivot.visible = false;
  rig.root.add(inst.root);
  // Reparent weapon & prop anchors to root so they stay visible while bodyPivot is hidden
  rig.root.add(rig.weaponAnchor);
  rig.root.add(rig.heldPropAnchor);
  rig.skinnedRoot = inst.root;
  rig.skinnedMats = skinnedMats;
  rig.skinnedController = new SkinnedCharacterController(inst.model || inst.root, inst.animations || []);
  return true;
}

const _targetAnimQuat = new THREE.Quaternion();

function blendRigJoint(group, prevQuat, alpha) {
  _targetAnimQuat.copy(group.quaternion);
  if (alpha < 0.999) {
    prevQuat.slerp(_targetAnimQuat, alpha);
    group.quaternion.copy(prevQuat);
  } else {
    prevQuat.copy(_targetAnimQuat);
  }
}

export function updateFighterRig(rig, fighter, elapsed, shellPool = null) {
  const st = fighter.state;
  const as = rig.animState;
  const rawDt = as.initialized ? (elapsed - as.prevElapsed) : 0.016;
  const dt = Math.min(0.05, Math.max(0.001, rawDt > 0 ? rawDt : 0.016));
  as.prevElapsed = elapsed;

  // Detect landing impact for knee-compression squash
  if (as.initialized && !as.wasGrounded && fighter.grounded && st !== 'ko' && st !== 'swimming') {
    as.landSquash = Math.min(1.0, Math.abs(as.prevVy) / 8.5 + 0.32);
  }
  as.wasGrounded = Boolean(fighter.grounded);
  as.prevVy = fighter.vy || 0;
  as.landSquash *= Math.exp(-11.0 * dt);

  // Smooth turn banking roll
  let dYaw = (fighter.yaw || 0) - as.prevYaw;
  while (dYaw > Math.PI) dYaw -= Math.PI * 2;
  while (dYaw < -Math.PI) dYaw += Math.PI * 2;
  as.prevYaw = fighter.yaw || 0;
  const horizSpd = Math.hypot(fighter.vx || 0, fighter.vz || 0);
  const targetBank = fighter.grounded && st !== 'ko' && st !== 'swimming'
    ? Math.max(-0.22, Math.min(0.22, -(dYaw / dt) * Math.min(1, horizSpd / 5.5) * 0.022))
    : 0;
  as.bankRoll += (targetBank - as.bankRoll) * Math.min(1, dt * 10.0);

  // Detect weapon equip/swap for crisp draw flourish
  const curWeaponType = fighter.weapon && fighter.weapon.ammo > 0 ? fighter.weapon.type : null;
  if (as.initialized && curWeaponType && curWeaponType !== as.lastWeaponType) {
    as.equipTimer = 0.24;
  }
  as.lastWeaponType = curWeaponType;
  as.equipTimer = Math.max(0, (as.equipTimer || 0) - dt);

  // Detect weapon shots for visible arm & gun recoil kickback, muzzle flash & ejecting brass shells
  const curAmmo = fighter.weapon ? fighter.weapon.ammo : null;
  const firedBallisticShot = curAmmo != null && as.lastAmmo != null && curAmmo < as.lastAmmo - 0.01;
  if (firedBallisticShot) {
    const wt = fighter.weapon.type;
    const kickMag = wt === 'sniper_rifle' || wt === 'rpg' ? 1.0 : (wt === 'pistol' || wt === 'assault_rifle' ? 0.65 : 0.25);
    as.recoilKick = Math.min(1.0, Math.max(as.recoilKick, kickMag));
    if (wt === 'pistol' || wt === 'assault_rifle' || wt === 'sniper_rifle' || wt === 'rpg') {
      as.muzzleFlashTimer = wt === 'sniper_rifle' || wt === 'rpg' ? 0.075 : 0.05;
    }
    if (shellPool && (wt === 'pistol' || wt === 'assault_rifle' || wt === 'sniper_rifle')) {
      const fYaw = fighter.yaw || 0;
      const sx = fighter.x + Math.sin(fYaw) * 0.35 + Math.cos(fYaw) * 0.24;
      const sy = fighter.y + (fighter.crouching ? 1.02 : 1.24);
      const sz = fighter.z + Math.cos(fYaw) * 0.35 - Math.sin(fYaw) * 0.24;
      shellPool.eject(sx, sy, sz, fYaw, fighter.y);
    }
  } else if ((fighter.weaponFireTimer || 0) > 0.06) {
    as.recoilKick = Math.max(as.recoilKick, 0.55);
  }
  as.lastAmmo = curAmmo;
  as.recoilKick *= Math.exp(-16.0 * dt);
  as.muzzleFlashTimer = Math.max(0, (as.muzzleFlashTimer || 0) - dt);
  if (rig.muzzleFlashGroup) {
    const showFlash = as.muzzleFlashTimer > 0 && st !== 'ko' && st !== 'driving';
    rig.muzzleFlashGroup.visible = showFlash;
    if (showFlash) {
      const fScale = 0.72 + Math.random() * 0.58;
      rig.muzzleFlashGroup.scale.set(fScale, fScale, fScale);
      rig.muzzleFlashGroup.rotation.z = Math.random() * Math.PI;
    }
  }

  // Secondary motion spring for tactical scarf tails & backpack whip antenna
  const targetHair = 0.34 + Math.min(0.55, horizSpd * 0.055) + Math.max(-0.35, Math.min(0.65, -(fighter.vy || 0) * 0.08));
  as.hairVel += ((targetHair - as.hairAngle) * 85.0 - as.hairVel * 9.5) * dt;
  as.hairAngle = Math.max(-0.15, Math.min(1.25, as.hairAngle + as.hairVel * dt));
  if (rig.tailL && rig.tailR) {
    const sway = Math.sin(elapsed * 9.5 + fighter.id * 1.7) * Math.min(0.14, 0.03 + horizSpd * 0.016);
    rig.tailL.rotation.x = as.hairAngle + sway;
    rig.tailR.rotation.x = as.hairAngle - sway;
  }
  if (rig.antennaPivot) {
    rig.antennaPivot.rotation.x = -(as.hairAngle - 0.34) * 0.65;
    rig.antennaPivot.rotation.z = as.bankRoll * 1.35 + Math.sin(elapsed * 8.0 + fighter.id) * 0.04;
  }

  rig.root.position.set(fighter.x, fighter.y, fighter.z);
  rig.root.rotation.set(0, fighter.yaw, 0);

  if (fighter.hitFlash > 0.05) {
    rig.primaryMat.emissive.lerpColors(rig.baseEmissive, rig.flashColor, fighter.hitFlash);
    rig.primaryMat.emissiveIntensity = 0.25 + fighter.hitFlash * 1.4;
  } else if (fighter.burnTimer > 0) {
    const flicker = 0.55 + Math.sin(elapsed * 26 + fighter.id * 2) * 0.25;
    rig.primaryMat.emissive.copy(rig.burnColor);
    rig.primaryMat.emissiveIntensity = flicker;
  } else if (fighter.spawnProtection > 0) {
    const pulse = 0.4 + Math.sin(elapsed * 20) * 0.3;
    rig.primaryMat.emissive.setHex(0x38bdf8);
    rig.primaryMat.emissiveIntensity = pulse;
  } else {
    rig.primaryMat.emissive.copy(rig.baseEmissive);
    rig.primaryMat.emissiveIntensity = 0.14 + (fighter.rage / 100) * 0.35;
  }

  rig.groundRing.visible = fighter.grounded && fighter.state !== 'ko';
  if (rig.contactShadow && rig.contactShadowMat) {
    const inVeh = fighter.vehicleId != null || fighter.state === 'driving';
    rig.contactShadow.visible = !inVeh && fighter.state !== 'ko';
    if (rig.contactShadow.visible) {
      const airLift = fighter.grounded ? 0 : Math.min(1.0, Math.abs(fighter.vy || 0) * 0.08 + 0.25);
      const s = 1.0 + airLift * 0.35;
      rig.contactShadow.scale.set(s, 1, s);
      rig.contactShadowMat.opacity = fighter.grounded ? 0.68 : Math.max(0.18, 0.55 - airLift * 0.35);
    }
  }
  if (rig.ringMat) {
    if (fighter.isPlayer) {
      const pulse = 1.18 + Math.sin(elapsed * 6.5) * 0.08;
      rig.groundRing.scale.set(pulse, pulse, 1);
      rig.ringMat.color.setHex(0xfacc15);
      rig.ringMat.opacity = 0.92;
    } else {
      rig.groundRing.scale.set(1, 1, 1);
      rig.ringMat.color.setHex(rig.baseAccentHex ?? fighter.accentHex);
      rig.ringMat.opacity = 0.65;
    }
  }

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

  const p = fighter.animPhase;
  const hasWeapon = Boolean(fighter.weapon && fighter.weapon.ammo > 0);
  const wType = hasWeapon ? fighter.weapon.type : null;

  rig.root.visible = true;

  // Skinned GLB character path (e.g. soldier.glb with 8-way mocap AnimationMixer!)
  if (rig.skinnedController && rig.skinnedRoot) {
    // Sync emissive combat feedback (hit-flash, burn, spawn protection) onto cloned GLB materials
    if (rig.skinnedMats && rig.skinnedMats.length > 0) {
      for (let mi = 0; mi < rig.skinnedMats.length; mi++) {
        const sm = rig.skinnedMats[mi];
        if (!sm || !sm.emissive) continue;
        if (fighter.hitFlash > 0.05) {
          sm.emissive.setHex(0xffffff);
          sm.emissiveIntensity = fighter.hitFlash * 0.85;
        } else if (fighter.burnTimer > 0) {
          sm.emissive.setHex(0xff5500);
          sm.emissiveIntensity = 0.45 + Math.sin(elapsed * 26 + fighter.id * 2) * 0.25;
        } else if (fighter.spawnProtection > 0) {
          sm.emissive.setHex(0x38bdf8);
          sm.emissiveIntensity = 0.28 + Math.sin(elapsed * 20) * 0.2;
        } else {
          sm.emissive.setHex(0x000000);
          sm.emissiveIntensity = 0;
        }
      }
    }

    const fwdX = Math.sin(fighter.yaw || 0);
    const fwdZ = Math.cos(fighter.yaw || 0);
    const rightX = Math.cos(fighter.yaw || 0);
    const rightZ = -Math.sin(fighter.yaw || 0);
    const localForward = (fighter.vx || 0) * fwdX + (fighter.vz || 0) * fwdZ;
    const localRight = (fighter.vx || 0) * rightX + (fighter.vz || 0) * rightZ;

    rig.skinnedController.playState(st, horizSpd, Boolean(fighter.crouching), 0.14, {
      localForward,
      localRight,
      firing: Boolean(fighter.firingWeapon)
    });
    rig.skinnedController.update(dt);

    // Subtle procedural polish layered on top of mocap (driving seat, slide tilt, turn bank, recoil)
    rig.skinnedRoot.position.set(0, st === 'driving' ? 0.22 : (st === 'sliding' ? -0.18 : 0), st === 'driving' ? 0.18 : 0);
    rig.skinnedRoot.rotation.set(
      st === 'sliding' ? -0.32 : -(as.recoilKick * 0.08),
      0,
      st === 'ko' ? 0 : as.bankRoll * 0.65
    );
    if (st === 'driving') {
      rig.groundRing.visible = false;
      if (rig.contactShadow) rig.contactShadow.visible = false;
    }

    // Position weapon & held-prop anchors in character root space
    const chestY = fighter.crouching || st === 'sliding' ? 0.98 : 1.28;
    rig.weaponAnchor.position.set(0.20, chestY, 0.36 - as.recoilKick * 0.11);
    rig.weaponAnchor.rotation.set(-as.recoilKick * 0.22, 0.06, 0);
    rig.heldPropAnchor.position.set(0, 2.02, 0.18);

    // Sync held weapon visual (preserve muzzleFlashGroup!)
    const wantWeaponKey = hasWeapon ? `${fighter.weapon.id}:${fighter.weapon.type}` : null;
    if (wantWeaponKey !== rig.weaponKey) {
      for (let i = rig.weaponAnchor.children.length - 1; i >= 0; i--) {
        const child = rig.weaponAnchor.children[i];
        if (child !== rig.muzzleFlashGroup) {
          rig.weaponAnchor.remove(child);
        }
      }
      rig.weaponKey = wantWeaponKey;
      if (hasWeapon) {
        rig.weaponAnchor.add(createWeaponMesh(fighter.weapon.type, false));
        if (rig.muzzleFlashGroup) {
          const wt = fighter.weapon.type;
          const barrelZ = wt === 'pistol' ? 0.38 : (wt === 'sniper_rifle' ? 1.08 : (wt === 'rpg' ? 0.96 : 0.84));
          rig.muzzleFlashGroup.position.set(0, 0.05, barrelZ);
        }
      }
    }
    rig.weaponAnchor.visible = hasWeapon && st !== 'grappling' && st !== 'carrying_prop' && st !== 'ko' && st !== 'driving';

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
          createPropPreviewMesh(fighter.heldProp.propKind, fighter.heldProp.explosive, fighter.heldProp.burning)
        );
      }
    }
    as.initialized = true;
    return;
  }

  if (st === 'driving') {
    // Seated driver pose visibly gripping the steering wheel inside the Jeepney/Tricycle cabin
    rig.groundRing.visible = false;
    rig.weaponAnchor.visible = false;
    rig.bodyPivot.position.set(0, 0.72, 0.25);
    rig.bodyPivot.rotation.set(0, 0, 0);
    rig.torsoPivot.rotation.set(0.14, 0, 0);
    rig.headPivot.rotation.set(-0.08, 0, 0);
    rig.leftArm.shoulder.rotation.set(-1.18, 0.16, -0.18);
    rig.leftArm.elbow.rotation.set(-0.55, 0, 0);
    rig.rightArm.shoulder.rotation.set(-1.18, -0.16, 0.18);
    rig.rightArm.elbow.rotation.set(-0.55, 0, 0);
    rig.leftLeg.hip.rotation.set(-1.35, 0, -0.14);
    rig.leftLeg.knee.rotation.set(1.25, 0, 0);
    rig.rightLeg.hip.rotation.set(-1.35, 0, 0.14);
    rig.rightLeg.knee.rotation.set(1.25, 0, 0);
    as.initialized = true;
    return;
  }

  const isRagdolling = Boolean(fighter.ragdoll && (st === 'ko' || st === 'airborne' || st === 'knockdown'));
  if (isRagdolling) {
    // Live 13-node articulated Euphoria-lite ragdoll pose (drapes into craters, stairs, debris & water)
    applyRagdollToRig(fighter.ragdoll, rig);
  } else if (st === 'ko' || st === 'knockdown') {
    if (st === 'ko' && !fighter.grounded) {
      // Airborne ragdoll tumble from killing blow / explosion
      rig.bodyPivot.position.y = 0.72;
      rig.bodyPivot.rotation.set(fighter.tumbleX || -0.8, 0, fighter.tumbleZ || 0.4);
      const flail = Math.sin(elapsed * 20 + fighter.id * 2.1);
      rig.leftArm.shoulder.rotation.set(-2.1 + flail * 0.65, 0, -0.75);
      rig.rightArm.shoulder.rotation.set(-2.1 - flail * 0.65, 0, 0.75);
      rig.leftLeg.hip.rotation.set(0.45 - flail * 0.45, 0, -0.22);
      rig.rightLeg.hip.rotation.set(0.45 + flail * 0.45, 0, 0.22);
    } else {
      rig.bodyPivot.position.y = 0.26;
      rig.bodyPivot.rotation.set(-Math.PI * 0.48, 0, fighter.id % 2 === 0 ? 0.18 : -0.18);
      rig.leftArm.shoulder.rotation.set(-0.3, 0, -0.75);
      rig.rightArm.shoulder.rotation.set(-0.2, 0, 0.75);
      rig.leftLeg.hip.rotation.set(0.15, 0, -0.18);
      rig.rightLeg.hip.rotation.set(0.12, 0, 0.2);
    }
  } else if (st === 'swimming') {
    // Waist-deep swimming animation: forward crawl stroke when moving, buoyant treading water when stationary
    const horizSpd = Math.hypot(fighter.vx || 0, fighter.vz || 0);
    const moveBlend = Math.min(1, horizSpd / 2.2);
    const stroke = Math.sin(p);
    const kick = Math.sin(p * 2.1);
    const bob = Math.sin(elapsed * 4.2 + fighter.id * 1.3) * 0.05;
    rig.bodyPivot.position.y = 0.86 + bob - moveBlend * 0.08;
    rig.bodyPivot.rotation.set(0.24 + moveBlend * 0.62, 0, stroke * 0.14 * moveBlend);
    rig.torsoPivot.rotation.set(0.08, stroke * 0.22 * moveBlend, 0);
    // Keep head lifted above the waterline
    rig.headPivot.rotation.set(-(0.20 + moveBlend * 0.56), -stroke * 0.12 * moveBlend, 0);
    // Alternating freestyle crawl arms (wide breaststroke sweep when treading)
    const armSweepL = moveBlend > 0.25 ? (-2.1 + stroke * 1.15) : (-1.1 + stroke * 0.45);
    const armSweepR = moveBlend > 0.25 ? (-2.1 - stroke * 1.15) : (-1.1 - stroke * 0.45);
    rig.leftArm.shoulder.rotation.set(armSweepL, 0, -0.45 - Math.max(0, -stroke) * 0.35);
    rig.leftArm.elbow.rotation.set(-0.55 - Math.max(0, stroke) * 0.45, 0, 0);
    rig.rightArm.shoulder.rotation.set(armSweepR, 0, 0.45 + Math.max(0, stroke) * 0.35);
    rig.rightArm.elbow.rotation.set(-0.55 - Math.max(0, -stroke) * 0.45, 0, 0);
    // Rhythmic flutter kicks
    rig.leftLeg.hip.rotation.set(0.22 + kick * 0.48, 0, -0.1);
    rig.leftLeg.knee.rotation.set(0.32 + Math.max(0, -kick) * 0.35, 0, 0);
    rig.rightLeg.hip.rotation.set(0.22 - kick * 0.48, 0, 0.1);
    rig.rightLeg.knee.rotation.set(0.32 + Math.max(0, kick) * 0.35, 0, 0);
    if (hasWeapon) {
      // Sling weapon across back while swimming (cannot attack while submerged!)
      rig.weaponAnchor.position.set(0, 0.34, -0.22);
      rig.weaponAnchor.rotation.set(0.22, 0, 0.68);
    }
  } else if (st === 'climbing_tower') {
    // Rhythmic rung-by-rung ladder climbing pose (alternating arm reach + opposite knee drive)
    const climb = Math.sin(p);
    rig.bodyPivot.position.y = 0.92 + Math.abs(Math.cos(p)) * 0.05;
    rig.torsoPivot.rotation.set(0.14, climb * 0.12, -climb * 0.08);
    rig.headPivot.rotation.set(-0.36, 0, 0);
    rig.leftArm.shoulder.rotation.set(-2.42 + climb * 0.72, 0, -0.18);
    rig.leftArm.elbow.rotation.set(-0.78 - climb * 0.42, 0, 0);
    rig.rightArm.shoulder.rotation.set(-2.42 - climb * 0.72, 0, 0.18);
    rig.rightArm.elbow.rotation.set(-0.78 + climb * 0.42, 0, 0);
    rig.leftLeg.hip.rotation.set(-0.52 + climb * 0.62, 0, -0.12);
    rig.leftLeg.knee.rotation.set(0.86 - climb * 0.52, 0, 0);
    rig.rightLeg.hip.rotation.set(-0.52 - climb * 0.62, 0, 0.12);
    rig.rightLeg.knee.rotation.set(0.86 + climb * 0.52, 0, 0);
    if (hasWeapon) {
      // Sling rifle across back while both hands grip the ladder rungs
      rig.weaponAnchor.position.set(0, 0.34, -0.22);
      rig.weaponAnchor.rotation.set(0.22, 0, 0.68);
    }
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
  } else if (st === 'door_traverse') {
    // Quick reach-for-door-handle & step-through doorway animation!
    const dtProg = fighter.doorTraverse
      ? Math.min(1, (fighter.doorTraverse.elapsed || 0) / (fighter.doorTraverse.duration || 0.38))
      : 0.5;
    const reach = Math.sin(dtProg * Math.PI);
    const stride = Math.sin(p) * 0.55;
    rig.bodyPivot.position.y = 0.92 + Math.abs(Math.cos(p)) * 0.04;
    rig.torsoPivot.rotation.set(0.12 * reach, -0.22 * reach, 0);
    rig.headPivot.rotation.set(0, 0.14 * reach, 0);
    // Right hand reaches forward to push/pull door handle while left arm guards
    rig.rightArm.shoulder.rotation.set(-1.35 * reach - 0.35, -0.15, 0.12);
    rig.rightArm.elbow.rotation.set(-0.35 - 0.35 * (1 - reach), 0, 0);
    rig.leftArm.shoulder.rotation.set(-0.75 + stride * 0.3, 0.15, -0.22);
    rig.leftArm.elbow.rotation.set(-0.95, 0, 0);
    rig.leftLeg.hip.rotation.set(stride, 0, -0.08);
    rig.rightLeg.hip.rotation.set(-stride, 0, 0.08);
    rig.leftLeg.knee.rotation.set(Math.max(0.12, -stride * 0.8), 0, 0);
    rig.rightLeg.knee.rotation.set(Math.max(0.12, stride * 0.8), 0, 0);
  } else if (st === 'sliding') {
    // Apex Legends / Titanfall low momentum slide: leaned-back torso, front leg extended, rear knee tucked, weapon leveled!
    rig.bodyPivot.position.y = 0.44;
    rig.bodyPivot.rotation.set(-0.22, 0, -0.18);
    rig.torsoPivot.rotation.set(-0.34, -0.16, 0.14);
    rig.headPivot.rotation.set(0.42, 0.14, 0.04);
    // Front (left) leg extended forward, rear (right) leg tucked sharply under pelvis
    rig.leftLeg.hip.rotation.set(-1.32, 0, -0.12);
    rig.leftLeg.knee.rotation.set(0.18, 0, 0);
    rig.rightLeg.hip.rotation.set(0.35, 0, 0.28);
    rig.rightLeg.knee.rotation.set(1.88, 0, 0);
    if (hasWeapon) {
      rig.rightArm.shoulder.rotation.set(-1.05, -0.1, 0.16);
      rig.rightArm.elbow.rotation.set(-0.55, 0, 0);
      rig.leftArm.shoulder.rotation.set(-1.18, 0.42, -0.24);
      rig.leftArm.elbow.rotation.set(-0.62, 0, 0);
      rig.weaponAnchor.position.set(0.22, 0.30, 0.34);
      rig.weaponAnchor.rotation.set(0.28, 0.12, 0);
    } else {
      rig.leftArm.shoulder.rotation.set(-0.65, 0, -0.58);
      rig.leftArm.elbow.rotation.set(-0.55, 0, 0);
      rig.rightArm.shoulder.rotation.set(0.55, 0, 0.48);
      rig.rightArm.elbow.rotation.set(-0.75, 0, 0);
    }
  } else if (st === 'vaulting') {
    // Parkour ledge mantle & vault: hand-plant reach -> knee tuck -> clean push-off!
    const vt = fighter.vaultData ? Math.min(1, (fighter.vaultData.elapsed || 0) / (fighter.vaultData.duration || 0.3)) : 0.5;
    const tuck = Math.sin(vt * Math.PI);
    rig.bodyPivot.position.y = 0.88 + tuck * 0.12;
    rig.torsoPivot.rotation.set(0.52 * (1 - vt * 0.5), 0, -0.12 * tuck);
    rig.headPivot.rotation.set(-0.34 * (1 - vt * 0.4), 0, 0);
    rig.leftArm.shoulder.rotation.set(-1.85 + vt * 1.4, 0, -0.35);
    rig.leftArm.elbow.rotation.set(-0.45 - tuck * 0.5, 0, 0);
    rig.rightArm.shoulder.rotation.set(-1.65 + vt * 1.2, 0, 0.35);
    rig.rightArm.elbow.rotation.set(-0.55 - tuck * 0.4, 0, 0);
    rig.leftLeg.hip.rotation.set(-1.35 * tuck - 0.15, 0, -0.22);
    rig.leftLeg.knee.rotation.set(1.85 * tuck + 0.25, 0, 0);
    rig.rightLeg.hip.rotation.set(-0.95 * tuck + 0.1, 0, 0.22);
    rig.rightLeg.knee.rotation.set(1.45 * tuck + 0.2, 0, 0);
    if (hasWeapon) {
      rig.weaponAnchor.position.set(0.18, 0.28, -0.18);
      rig.weaponAnchor.rotation.set(0.25, 0, 0.55);
    }
  } else if (st === 'in_cover' || (fighter.isPlayer && fighter.crouching && Math.hypot(fighter.vx, fighter.vz) < 0.8 && !fighter.firingWeapon)) {
    // Low tactical crouch behind building/jeepney/CHB cover!
    const breathe = Math.sin(elapsed * 4.5 + fighter.id) * 0.025;
    rig.bodyPivot.position.y = 0.64 + breathe;
    rig.torsoPivot.rotation.set(0.36, Math.sin(elapsed * 2.2 + fighter.id) * 0.14, 0);
    rig.headPivot.rotation.set(-0.22, Math.sin(elapsed * 3.1 + fighter.id) * 0.24, 0);
    rig.leftLeg.hip.rotation.set(-1.12, 0, -0.18);
    rig.rightLeg.hip.rotation.set(-0.85, 0, 0.18);
    rig.leftLeg.knee.rotation.set(1.55, 0, 0);
    rig.rightLeg.knee.rotation.set(1.32, 0, 0);
    if (hasWeapon) {
      rig.rightArm.shoulder.rotation.set(-1.05, -0.18, 0.15);
      rig.rightArm.elbow.rotation.set(-1.05, 0, 0);
      rig.leftArm.shoulder.rotation.set(-1.15, 0.45, -0.25);
      rig.leftArm.elbow.rotation.set(-1.1, 0, 0);
      rig.weaponAnchor.position.set(0.18, 0.26, 0.28);
      rig.weaponAnchor.rotation.set(-0.22, 0.18, 0);
    } else {
      rig.leftArm.shoulder.rotation.set(-1.12, -0.2, -0.28);
      rig.rightArm.shoulder.rotation.set(-1.12, 0.2, 0.28);
      rig.leftArm.elbow.rotation.set(-1.6, 0, 0);
      rig.rightArm.elbow.rotation.set(-1.6, 0, 0);
    }
  } else if (st === 'seek_cover' || (fighter.isPlayer && fighter.crouching && !fighter.firingWeapon)) {
    // Low crouched tactical sprint darting for building cover!
    const spd = Math.hypot(fighter.vx, fighter.vz);
    const moveAmt = Math.min(1, spd / 4.2);
    const stride = Math.sin(p) * 0.85 * moveAmt;
    rig.bodyPivot.position.y = 0.78 + Math.abs(Math.cos(p)) * 0.06 * moveAmt;
    rig.torsoPivot.rotation.set(0.42, Math.sin(p) * 0.14 * moveAmt, 0);
    rig.headPivot.rotation.set(-0.28, 0, 0);
    rig.leftLeg.hip.rotation.set(-0.32 + stride, 0, -0.08);
    rig.rightLeg.hip.rotation.set(-0.32 - stride, 0, 0.08);
    rig.leftLeg.knee.rotation.set(Math.max(0.35, -stride * 0.9 + 0.45), 0, 0);
    rig.rightLeg.knee.rotation.set(Math.max(0.35, stride * 0.9 + 0.45), 0, 0);
    if (hasWeapon) {
      rig.rightArm.shoulder.rotation.set(-0.98, -0.1, 0.14);
      rig.rightArm.elbow.rotation.set(-0.95, 0, 0);
      rig.leftArm.shoulder.rotation.set(-1.05, 0.4, -0.22);
      rig.leftArm.elbow.rotation.set(-0.95, 0, 0);
      rig.weaponAnchor.position.set(0.2, 0.24, 0.28);
      rig.weaponAnchor.rotation.set(0.1, 0.12, 0);
    } else {
      rig.leftArm.shoulder.rotation.set(-0.95 - stride * 0.6, 0, -0.22);
      rig.rightArm.shoulder.rotation.set(-0.95 + stride * 0.6, 0, 0.22);
      rig.leftArm.elbow.rotation.set(-1.35, 0, 0);
      rig.rightArm.elbow.rotation.set(-1.35, 0, 0);
    }
  } else if (st === 'firing_weapon' || st === 'peek_fire' || (fighter.isPlayer && fighter.firingWeapon && hasWeapon)) {
    const isPeek = st === 'peek_fire';
    const peekLean = isPeek ? -(fighter.peekDirSign || 1) * 0.22 : 0;
    const spd = Math.hypot(fighter.vx, fighter.vz);
    const moveAmt = Math.min(1, spd / 3.2);
    const stride = Math.sin(p) * 0.45 * moveAmt;
    const recoil = Math.sin(elapsed * 44 + fighter.id) * 0.035;
    rig.bodyPivot.position.y = fighter.crouching ? 0.72 : (isPeek ? 0.85 : 0.90);
    rig.torsoPivot.rotation.set(-0.08 + recoil, -0.18, peekLean);
    rig.headPivot.rotation.set(0, 0.16, -peekLean * 0.4);

    if (wType === 'rpg') {
      // Shoulder-mounted RPG rocket launcher stance!
      rig.rightArm.shoulder.rotation.set(-1.65 + recoil, -0.1, 0.18);
      rig.rightArm.elbow.rotation.set(-0.85, 0, 0);
      rig.leftArm.shoulder.rotation.set(-1.62 + recoil, 0.45, -0.24);
      rig.leftArm.elbow.rotation.set(-0.75, 0, 0);
      rig.weaponAnchor.position.set(0.28, 0.56, 0.14);
      rig.weaponAnchor.rotation.set(recoil * 0.5, 0.14, 0);
    } else if (wType === 'grenade') {
      // Overhand grenade windup!
      const wind = Math.min(1, fighter.weaponFireTimer / 0.22);
      rig.rightArm.shoulder.rotation.set(-2.6 + wind * 1.1, 0, 0.3);
      rig.rightArm.elbow.rotation.set(-0.55, 0, 0);
      rig.leftArm.shoulder.rotation.set(-0.85, 0.25, -0.3);
      rig.weaponAnchor.position.set(0.32, 0.62, 0.18);
    } else if (wType === 'pistol') {
      // Extended two-handed pistol stance
      rig.rightArm.shoulder.rotation.set(-1.45 + recoil * 1.4, -0.05, 0.08);
      rig.rightArm.elbow.rotation.set(-0.18, 0, 0);
      rig.leftArm.shoulder.rotation.set(-1.42 + recoil * 1.2, 0.38, -0.22);
      rig.leftArm.elbow.rotation.set(-0.22, 0, 0);
      rig.weaponAnchor.position.set(0.18, 0.38, 0.46 + recoil);
      rig.weaponAnchor.rotation.set(recoil * 0.8, 0.12, 0);
    } else {
      // Rifle / Sniper / Flamethrower / Watergun shouldered brace
      rig.rightArm.shoulder.rotation.set(-1.18 + recoil, -0.12, 0.14);
      rig.rightArm.elbow.rotation.set(-0.58, 0, 0);
      rig.leftArm.shoulder.rotation.set(-1.32 + recoil * 0.8, 0.48, -0.32);
      rig.leftArm.elbow.rotation.set(-0.65, 0, 0);
      rig.weaponAnchor.position.set(0.22, 0.30, 0.34 + recoil * 0.9);
      rig.weaponAnchor.rotation.set(recoil * 0.6, 0.16, 0);
    }

    rig.leftLeg.hip.rotation.set(-0.22 + stride, 0, -0.20);
    rig.rightLeg.hip.rotation.set(0.18 - stride, 0, 0.20);
    rig.leftLeg.knee.rotation.set(0.34, 0, 0);
    rig.rightLeg.knee.rotation.set(0.28, 0, 0);
  } else if (st === 'dash') {
    rig.torsoPivot.rotation.set(0.45, 0.48, 0);
    rig.leftArm.shoulder.rotation.set(-0.9, 0, -0.5);
    rig.rightArm.shoulder.rotation.set(0.8, 0, 0.35);
    rig.leftLeg.hip.rotation.set(-0.75, 0, 0);
    rig.rightLeg.hip.rotation.set(0.65, 0, 0);
    rig.leftLeg.knee.rotation.set(0.65, 0, 0);
    rig.rightLeg.knee.rotation.set(0.35, 0, 0);
  } else if (st === 'attack_strike') {
    const step = fighter.fistComboStep ?? 0;
    const windup = step === 0 ? 0.10 : (step === 1 ? 0.12 : (step === 2 ? 0.14 : 0.16));
    const swing = Math.min(1, fighter.stateTimer / windup);
    if (step === 0) {
      // Crisp Left Jab: snappy left fist drive straight forward, right guard up
      rig.torsoPivot.rotation.set(0.12, 0.35 - swing * 0.72, 0);
      rig.leftArm.shoulder.rotation.set(-1.35 - swing * 0.35, -0.1, -0.14);
      rig.leftArm.elbow.rotation.set(-1.35 + swing * 1.25, 0, 0);
      rig.rightArm.shoulder.rotation.set(-1.15, 0.2, 0.26);
      rig.rightArm.elbow.rotation.set(-1.65, 0, 0);
      rig.leftLeg.hip.rotation.set(-0.32, 0, -0.14);
      rig.rightLeg.hip.rotation.set(0.28, 0, 0.14);
    } else if (step === 1) {
      // Full Right Cross: explosive hip twist & right fist extension
      rig.torsoPivot.rotation.set(0.16, -0.45 + swing * 0.98, 0);
      rig.rightArm.shoulder.rotation.set(-1.42 - swing * 0.25, 0.12, 0.14);
      rig.rightArm.elbow.rotation.set(-1.45 + swing * 1.35, 0, 0);
      rig.leftArm.shoulder.rotation.set(-1.12, -0.22, -0.28);
      rig.leftArm.elbow.rotation.set(-1.65, 0, 0);
      rig.leftLeg.hip.rotation.set(-0.28, 0, -0.18);
      rig.rightLeg.hip.rotation.set(0.36, 0, 0.18);
    } else if (step === 2) {
      // Sweeping Left Power Hook: wide bent-elbow torque
      rig.torsoPivot.rotation.set(0.08, 0.65 - swing * 1.35, -0.08);
      rig.leftArm.shoulder.rotation.set(-1.38, -0.85 + swing * 1.45, -0.55);
      rig.leftArm.elbow.rotation.set(-1.25, 0, 0);
      rig.rightArm.shoulder.rotation.set(-1.05, 0.2, 0.32);
      rig.rightArm.elbow.rotation.set(-1.6, 0, 0);
      rig.leftLeg.hip.rotation.set(-0.35, 0, -0.22);
      rig.rightLeg.hip.rotation.set(0.32, 0, 0.22);
    } else {
      // Launching Right Uppercut finisher!
      rig.bodyPivot.position.y = 0.86 + swing * 0.14;
      rig.torsoPivot.rotation.set(-0.14, -0.75 + swing * 1.48, 0.08);
      rig.rightArm.shoulder.rotation.set(-0.25 - swing * 2.25, 0.1, 0.25);
      rig.rightArm.elbow.rotation.set(-0.95, 0, 0);
      rig.leftArm.shoulder.rotation.set(-0.75, -0.2, -0.45);
      rig.leftArm.elbow.rotation.set(-1.45, 0, 0);
      rig.leftLeg.hip.rotation.set(-0.32, 0, -0.18);
      rig.rightLeg.hip.rotation.set(0.38, 0, 0.18);
    }
  } else {
    const spd = Math.hypot(fighter.vx, fighter.vz);
    const moveAmt = Math.min(1, spd / 4.5);
    const stride = Math.sin(p) * 0.82 * moveAmt;
    rig.bodyPivot.position.y = 0.94 + Math.abs(Math.cos(p)) * 0.08 * moveAmt;
    rig.torsoPivot.rotation.set(0.24 * moveAmt, Math.sin(p) * 0.16 * moveAmt, 0);

    // Natural relaxed athletic combat stance when idle (prevents stiff straight-leg pose)
    const idleMix = Math.max(0, 1 - moveAmt * 3.0);
    rig.leftLeg.hip.rotation.x = stride - 0.10 * idleMix;
    rig.rightLeg.hip.rotation.x = -stride + 0.12 * idleMix;
    rig.leftLeg.hip.rotation.z = -0.06 * idleMix;
    rig.rightLeg.hip.rotation.z = 0.06 * idleMix;
    rig.leftLeg.knee.rotation.x = Math.max(0, -stride * 0.95) + 0.16;
    rig.rightLeg.knee.rotation.x = Math.max(0, stride * 0.95) + 0.14;

    if (hasWeapon) {
      if (wType === 'rpg') {
        rig.rightArm.shoulder.rotation.set(-1.45, -0.1, 0.16);
        rig.rightArm.elbow.rotation.set(-0.85, 0, 0);
        rig.leftArm.shoulder.rotation.set(-1.35, 0.35, -0.2);
        rig.leftArm.elbow.rotation.set(-0.7, 0, 0);
        rig.weaponAnchor.position.set(0.28, 0.54, 0.12);
      } else {
        rig.rightArm.shoulder.rotation.set(-0.95 - stride * 0.15, -0.1, 0.16);
        rig.rightArm.elbow.rotation.set(-0.75, 0, 0);
        rig.leftArm.shoulder.rotation.set(-1.05 + stride * 0.15, 0.42, -0.25);
        rig.leftArm.elbow.rotation.set(-0.85, 0, 0);
        rig.weaponAnchor.position.set(0.23, 0.26, 0.30);
        rig.weaponAnchor.rotation.set(0.06 * moveAmt, 0.05, 0);
      }
    } else {
      // Boxing fists guard when stalking close; athletic sprint pump when travelling across the 4x map
      const boxingGuard = moveAmt < 0.85;
      if (boxingGuard) {
        const bob = Math.sin(elapsed * 8 + fighter.id) * 0.08;
        rig.leftArm.shoulder.rotation.set(-1.05 + bob - stride * 0.25, -0.18, -0.26);
        rig.rightArm.shoulder.rotation.set(-1.12 - bob + stride * 0.25, 0.18, 0.26);
        rig.leftArm.elbow.rotation.set(-1.55, 0, 0);
        rig.rightArm.elbow.rotation.set(-1.62, 0, 0);
      } else {
        rig.leftArm.shoulder.rotation.set(-0.75 - stride * 0.75, 0, -0.22);
        rig.rightArm.shoulder.rotation.set(-0.75 + stride * 0.75, 0, 0.22);
        rig.leftArm.elbow.rotation.set(-1.15 + moveAmt * 0.35, 0, 0);
        rig.rightArm.elbow.rotation.set(-1.15 + moveAmt * 0.35, 0, 0);
      }
    }
  }

  // Apply standing Euphoria-lite upper-body hit flinch, aim-pitch tracking, recoil, banking, landing squash, breathing & slope footing
  if (!isRagdolling) {
    const fp = fighter.flinchPitch || 0;
    const fr = fighter.flinchRoll || 0;
    if (Math.abs(fp) > 0.002 || Math.abs(fr) > 0.002) {
      rig.torsoPivot.rotation.x += fp;
      rig.torsoPivot.rotation.z += fr;
      rig.headPivot.rotation.x += fp * 0.72;
      rig.headPivot.rotation.z += fr * 0.65;
    }

    // 1. Subtle idle chest breathing
    if (horizSpd < 0.4 && fighter.grounded && st !== 'ko' && st !== 'swimming') {
      const breath = Math.sin(elapsed * 2.8 + fighter.id * 1.9);
      rig.torsoPivot.rotation.x += breath * 0.025;
      rig.bodyPivot.position.y += breath * 0.012;
    }

    // 2. Turn banking & landing knee-compression squash
    if (st !== 'ko' && st !== 'swimming' && st !== 'climbing_tower') {
      rig.bodyPivot.rotation.z += as.bankRoll;
      if (as.landSquash > 0.01) {
        rig.bodyPivot.position.y -= as.landSquash * 0.17;
        rig.torsoPivot.rotation.x += as.landSquash * 0.18;
        rig.leftLeg.hip.rotation.x -= as.landSquash * 0.42;
        rig.leftLeg.knee.rotation.x += as.landSquash * 0.78;
        rig.rightLeg.hip.rotation.x -= as.landSquash * 0.42;
        rig.rightLeg.knee.rotation.x += as.landSquash * 0.78;
      }
    }

    // 3. Upper-body aim pitch tracking (uphill/downhill/watchtower), equip flourish, recoil kick & 2-Bone Support Hand IK
    if (hasWeapon && st !== 'ko' && st !== 'swimming' && st !== 'climbing_tower' && st !== 'grappling') {
      if ((as.equipTimer || 0) > 0.005) {
        const eq = as.equipTimer / 0.24;
        rig.weaponAnchor.position.y -= eq * 0.14;
        rig.weaponAnchor.rotation.x += eq * 0.55;
        rig.rightArm.shoulder.rotation.x += eq * 0.42;
      }
      if (Number.isFinite(fighter.weaponAimY) && Number.isFinite(fighter.weaponNozzleY)) {
        const aimHDist = Math.max(1.2, Math.hypot((fighter.weaponAimX ?? fighter.x) - fighter.x, (fighter.weaponAimZ ?? fighter.z) - fighter.z));
        const aimPitch = Math.max(-0.52, Math.min(0.52, Math.atan2(fighter.weaponAimY - fighter.weaponNozzleY, aimHDist)));
        rig.torsoPivot.rotation.x -= aimPitch * 0.42;
        rig.headPivot.rotation.x -= aimPitch * 0.48;
        rig.rightArm.shoulder.rotation.x -= aimPitch * 0.55;
        rig.leftArm.shoulder.rotation.x -= aimPitch * 0.45;
      }
      if (as.recoilKick > 0.01) {
        const rk = as.recoilKick;
        rig.torsoPivot.rotation.x -= rk * 0.14;
        rig.rightArm.shoulder.rotation.x -= rk * 0.28;
        rig.leftArm.shoulder.rotation.x -= rk * 0.18;
        rig.weaponAnchor.position.z -= rk * 0.13;
        rig.weaponAnchor.rotation.x -= rk * 0.26;
      }
      // Analytical 2-Bone IK: lock support (left) hand onto the weapon's foregrip/handguard!
      if (wType !== 'grenade' && st !== 'attack_strike' && st !== 'carrying_prop' && st !== 'dash') {
        const foregripOffsetZ = wType === 'pistol' ? 0.04 : (wType === 'rpg' ? 0.18 : 0.28);
        const foregripOffsetY = wType === 'rpg' ? -0.04 : -0.02;
        solveSupportArmIK(
          rig.leftArm,
          rig.weaponAnchor.position.x - 0.04,
          rig.weaponAnchor.position.y + foregripOffsetY,
          rig.weaponAnchor.position.z + foregripOffsetZ
        );
      }
    }

    // 4. Burning panic reaction when on fire (frantic shoulder/arm wave if not attacking/swimming)
    if ((fighter.burnTimer || 0) > 0.25 && !fighter.firingWeapon && st !== 'attack_strike' && st !== 'swimming' && st !== 'ko') {
      const panic = Math.sin(elapsed * 22.0 + fighter.id * 2.3);
      rig.torsoPivot.rotation.y += panic * 0.16;
      rig.leftArm.shoulder.rotation.z -= 0.32 + Math.abs(panic) * 0.28;
      rig.rightArm.shoulder.rotation.z += 0.32 + Math.abs(panic) * 0.28;
    }

    // 5. Analytical 2-Bone Hillside Foot IK (drops pelvis slightly & bends uphill knee accurately on slopes)
    if (fighter.grounded && st !== 'ko' && st !== 'swimming' && st !== 'climbing_tower' && st !== 'sliding' && st !== 'vaulting') {
      const rightX = Math.cos(fighter.yaw || 0);
      const rightZ = -Math.sin(fighter.yaw || 0);
      const eL = getBarangayElevation(fighter.x - rightX * 0.28, fighter.z - rightZ * 0.28);
      const eR = getBarangayElevation(fighter.x + rightX * 0.28, fighter.z + rightZ * 0.28);
      const slopeDiff = Math.max(-0.26, Math.min(0.26, eL - eR));
      if (Math.abs(slopeDiff) > 0.015) {
        // Subtle pelvis drop so downhill foot stays planted instead of floating
        rig.bodyPivot.position.y -= Math.abs(slopeDiff) * 0.32;
        if (slopeDiff > 0) {
          solveFootSlopeIK(rig.leftLeg, slopeDiff * 1.15);
        } else {
          solveFootSlopeIK(rig.rightLeg, -slopeDiff * 1.15);
        }
      }
    }

    // 6. Smooth quaternion pose-to-pose blending across all 11 joints (zero snappy state pops!)
    const isSnappy = st === 'attack_strike' || as.recoilKick > 0.35;
    const blendAlpha = as.initialized ? (1 - Math.exp(-(isSnappy ? 22.0 : 12.5) * dt)) : 1.0;
    const pq = as.prevQuats;
    rig.bodyPivot.position.y = as.initialized
      ? as.prevBodyY + (rig.bodyPivot.position.y - as.prevBodyY) * blendAlpha
      : rig.bodyPivot.position.y;
    as.prevBodyY = rig.bodyPivot.position.y;
    blendRigJoint(rig.bodyPivot, pq.body, blendAlpha);
    blendRigJoint(rig.torsoPivot, pq.torso, blendAlpha);
    blendRigJoint(rig.headPivot, pq.head, blendAlpha);
    blendRigJoint(rig.leftArm.shoulder, pq.lSh, blendAlpha);
    blendRigJoint(rig.leftArm.elbow, pq.lEl, blendAlpha);
    blendRigJoint(rig.rightArm.shoulder, pq.rSh, blendAlpha);
    blendRigJoint(rig.rightArm.elbow, pq.rEl, blendAlpha);
    blendRigJoint(rig.leftLeg.hip, pq.lHip, blendAlpha);
    blendRigJoint(rig.leftLeg.knee, pq.lKn, blendAlpha);
    blendRigJoint(rig.rightLeg.hip, pq.rHip, blendAlpha);
    blendRigJoint(rig.rightLeg.knee, pq.rKn, blendAlpha);
  } else {
    // Keep blend cache synced with live ragdoll so standing back up blends smoothly!
    const pq = as.prevQuats;
    as.prevBodyY = 0.94;
    pq.body.copy(rig.bodyPivot.quaternion);
    pq.torso.copy(rig.torsoPivot.quaternion);
    pq.head.copy(rig.headPivot.quaternion);
    pq.lSh.copy(rig.leftArm.shoulder.quaternion);
    pq.lEl.copy(rig.leftArm.elbow.quaternion);
    pq.rSh.copy(rig.rightArm.shoulder.quaternion);
    pq.rEl.copy(rig.rightArm.elbow.quaternion);
    pq.lHip.copy(rig.leftLeg.hip.quaternion);
    pq.lKn.copy(rig.leftLeg.knee.quaternion);
    pq.rHip.copy(rig.rightLeg.hip.quaternion);
    pq.rKn.copy(rig.rightLeg.knee.quaternion);
  }
  as.initialized = true;

  // Sync held weapon visual (preserve attached muzzleFlashGroup!)
  const wantWeaponKey = hasWeapon ? `${fighter.weapon.id}:${fighter.weapon.type}` : null;
  if (wantWeaponKey !== rig.weaponKey) {
    for (let i = rig.weaponAnchor.children.length - 1; i >= 0; i--) {
      const child = rig.weaponAnchor.children[i];
      if (child !== rig.muzzleFlashGroup) {
        rig.weaponAnchor.remove(child);
      }
    }
    rig.weaponKey = wantWeaponKey;
    if (hasWeapon) {
      rig.weaponAnchor.add(createWeaponMesh(fighter.weapon.type, false));
      if (rig.muzzleFlashGroup) {
        const wt = fighter.weapon.type;
        const barrelZ = wt === 'pistol' ? 0.38 : (wt === 'sniper_rifle' ? 1.08 : (wt === 'rpg' ? 0.96 : 0.84));
        rig.muzzleFlashGroup.position.set(0, 0.05, barrelZ);
      }
    }
  }
  rig.weaponAnchor.visible = hasWeapon && st !== 'grappling' && st !== 'carrying_prop' && st !== 'ko';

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

const _sharedSoftCharGeom = new THREE.PlaneGeometry(2.5, 2.5);
_sharedSoftCharGeom.rotateX(-Math.PI / 2);

function createSoftCharMaterial(seed = 0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSeed: { value: seed },
      uIntensity: { value: 1.0 }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uSeed;
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float ang = atan(p.y, p.x);
        // Organic irregular scorch silhouette (no geometric circle edge!)
        float wobble = 1.0 + 0.16 * sin(ang * 3.0 + uSeed) + 0.10 * cos(ang * 5.0 - uSeed * 1.6) + 0.06 * sin(ang * 7.0 + uSeed * 2.3);
        float r = length(p) / wobble;
        // Soft Gaussian-like feathered fade to 0 well before quad edge so post-process never draws an outline
        float charAlpha = exp(-r * r * 3.2) * smoothstep(1.0, 0.25, r) * 0.62;
        if (charAlpha < 0.006) discard;
        float warmCore = exp(-r * r * 7.5) * clamp(uIntensity, 0.2, 1.4);
        vec3 col = mix(vec3(0.09, 0.07, 0.06), vec3(0.55, 0.18, 0.03), warmCore * 0.55);
        gl_FragColor = vec4(col, charAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1
  });
}

function createFireHazardVisual(radius = 1.75) {
  const root = new THREE.Group();
  root.userData.noRaycast = true;

  // Soft, organically feathered charred ground (zero hard circular edges or cartoon outlines)
  const scorchMat = createSoftCharMaterial(Math.random() * 6.283);
  const scorch = new THREE.Mesh(_sharedSoftCharGeom, scorchMat);
  scorch.position.y = 0.025;
  root.add(scorch);

  // 3 flickering organic volumetric additive flame cones
  const flames = [];
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0xf97316,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const offsets = [
    [0, 0, 1.0, 1.35],
    [-0.36, 0.25, 0.68, 0.95],
    [0.34, -0.22, 0.72, 1.05]
  ];
  for (let i = 0; i < offsets.length; i++) {
    const [ox, oz, rScale, hScale] = offsets[i];
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.45 * rScale, 1.25 * hScale, 9, 1, true), i === 0 ? innerMat : outerMat);
    cone.position.set(ox, 0.55 * hScale, oz);
    root.add(cone);
    flames.push({ mesh: cone, baseY: 0.55 * hScale, phase: i * 2.1 });
  }

  root.scale.set(radius, 1, radius);
  root.traverse((c) => { c.userData.noRaycast = true; });
  return { root, scorchMat, outerMat, innerMat, flames };
}

function createMedkitVisual() {
  const root = new THREE.Group();
  const boxMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0x10b981, emissiveIntensity: 0.25, roughness: 0.32 });
  const crossMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
  const caseMesh = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.36, 0.38), boxMat);
  caseMesh.position.y = 0.45;
  caseMesh.castShadow = true;
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.24, 0.42), crossMat);
  crossV.position.y = 0.45;
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.42), crossMat);
  crossH.position.y = 0.45;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 20), ringMat);
  ring.rotation.x = -Math.PI * 0.5;
  ring.position.y = 0.04;
  root.add(caseMesh, crossV, crossH, ring);
  root.traverse((c) => { c.userData.noRaycast = true; });
  return { root, caseMesh, crossV, crossH };
}

function createLpgTankVisual() {
  const root = new THREE.Group();
  const tankMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: 0x7f1d1d, emissiveIntensity: 0.18, roughness: 0.38, metalness: 0.32 });
  const collarMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42, metalness: 0.25 });
  const valveMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.35, metalness: 0.72 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.72, 12), tankMat);
  body.position.y = 0.38;
  body.castShadow = true;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), tankMat);
  dome.position.y = 0.74;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.295, 0.295, 0.11, 12), collarMat);
  band.position.y = 0.56;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.16, 10, 1, true), tankMat);
  collar.position.y = 0.96;
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 8), valveMat);
  valve.position.y = 0.95;
  root.add(body, dome, band, collar, valve);
  root.traverse((c) => { c.userData.noRaycast = true; });
  return { root };
}

export class DeathmatchVisualManager {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.visible = false;
    this.scene.add(this.group);

    this.rigs = [];
    this.fighterModelFactory = null;
    this.streamVisuals = [];
    this.weaponPickups = new Map();
    this.healthPickups = new Map();
    this.lpgTankVisuals = new Map();
    this.fireHazardVisuals = new Map();
    this.projectileMeshes = new Map();
    this.shockwaves = [];
    this.tracers = [];

    // Single shared pooled muzzle-flash PointLight (replaces 8 per-fighter PointLights for much faster PBR shaders)
    this.sharedMuzzleLight = new THREE.PointLight(0xffa500, 0, 8.5, 1.5);
    this.sharedMuzzleLight.position.set(0, 2, 0);
    this.group.add(this.sharedMuzzleLight);

    // Pooled ejecting brass shell casings for ballistic weapons
    this.shellPool = new BrassShellPool(this.group, 48);

    // Pre-allocated zero-GC Shockwave Ring pool (16 slots, 1 shared unit geometry)
    this._shockwaveGeom = new THREE.RingGeometry(0.18, 0.42, 24);
    this._shockwaveGeom.rotateX(-Math.PI / 2);
    this._shockwaveCursor = 0;
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfb923c,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const mesh = new THREE.Mesh(this._shockwaveGeom, mat);
      mesh.visible = false;
      mesh.userData.noRaycast = true;
      this.group.add(mesh);
      this.shockwaves.push({ mesh, mat, active: false, age: 0, duration: 0.44, maxRadius: 2.8 });
    }

    // Pre-allocated zero-GC Bullet Tracer pool (32 slots, 1 shared unit cylinder geometry)
    this._tracerGeom = new THREE.CylinderGeometry(1.0, 0.55, 1.0, 6, 1, true);
    this._tracerGeom.rotateX(Math.PI * 0.5);
    this._tracerGeom.translate(0, 0, 0.5);
    this._tracerCursor = 0;
    for (let i = 0; i < 32; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const mesh = new THREE.Mesh(this._tracerGeom, mat);
      mesh.visible = false;
      mesh.userData.noRaycast = true;
      this.group.add(mesh);
      this.tracers.push({ mesh, mat, active: false, age: 0, duration: 0.14 });
    }
  }

  setFighterModelFactory(factoryFn) {
    this.fighterModelFactory = typeof factoryFn === 'function' ? factoryFn : null;
    if (this.fighterModelFactory && this.rigs.length > 0) {
      for (let i = 0; i < this.rigs.length; i++) {
        const inst = this.fighterModelFactory();
        if (inst) attachSkinnedModelToRig(this.rigs[i], inst);
      }
    }
  }

  attachMatch(match) {
    this.clear();
    if (!match) return;
    this.group.visible = true;
    for (let i = 0; i < match.fighters.length; i++) {
      const rig = createFighterRig(match.fighters[i]);
      if (this.fighterModelFactory) {
        const inst = this.fighterModelFactory();
        if (inst) attachSkinnedModelToRig(rig, inst);
      }
      this.group.add(rig.root);
      this.rigs.push(rig);

      const stream = createWeaponStreamVisual();
      this.group.add(stream.root);
      this.streamVisuals.push(stream);
    }
    this.sync(match, 0);
  }

  spawnShockwave(x, y, z, colorHex = 0xfb923c, maxRadius = 2.8) {
    const sw = this.shockwaves[this._shockwaveCursor];
    this._shockwaveCursor = (this._shockwaveCursor + 1) % this.shockwaves.length;
    sw.active = true;
    sw.age = 0;
    sw.duration = 0.44;
    sw.maxRadius = maxRadius;
    sw.mat.color.setHex(colorHex);
    sw.mat.opacity = 0.88;
    sw.mesh.position.set(x, y + 0.08, z);
    sw.mesh.scale.set(0.5, 0.5, 0.5);
    sw.mesh.visible = true;
  }

  spawnTracer(x1, y1, z1, x2, y2, z2, colorHex = 0xfde047, thickness = 0.032, duration = 0.14) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dz = z2 - z1;
    const len = Math.max(0.2, Math.hypot(dx, dy, dz));
    const tr = this.tracers[this._tracerCursor];
    this._tracerCursor = (this._tracerCursor + 1) % this.tracers.length;
    tr.active = true;
    tr.age = 0;
    tr.duration = duration;
    tr.mat.color.setHex(colorHex);
    tr.mat.opacity = 0.92;
    tr.mesh.position.set(x1, y1, z1);
    tr.mesh.scale.set(thickness, thickness, len);
    tr.mesh.lookAt(x2, y2, z2);
    tr.mesh.visible = true;
  }

  sync(match, elapsed, dt = 0.016) {
    if (!match || !match.active) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;

    // Sync fighters, flame/water streams, sniper aiming lasers, and single pooled muzzle flash light
    let bestMuzzleIntensity = 0;
    let bestMuzzleColor = 0xffa500;
    let bestMuzzleX = 0;
    let bestMuzzleY = 2;
    let bestMuzzleZ = 0;
    for (let i = 0; i < match.fighters.length; i++) {
      const f = match.fighters[i];
      if (this.rigs[i]) {
        updateFighterRig(this.rigs[i], f, elapsed, this.shellPool);
      }
      if (f.firingWeapon && f.weapon && f.weapon.ammo > 0) {
        const wt = f.weapon.type;
        let mi = 0;
        let mc = 0xffa500;
        if (wt === 'flamethrower') {
          mc = 0xff7a18;
          mi = 3.4 + Math.sin(elapsed * 48 + f.id) * 0.9;
        } else if (wt === 'watergun') {
          mc = 0x38bdf8;
          mi = 1.8 + Math.sin(elapsed * 32 + f.id) * 0.35;
        } else if (wt === 'sniper_rifle') {
          mc = 0xe879f9;
          mi = 1.8;
        } else if (wt === 'pistol' || wt === 'assault_rifle') {
          mc = 0xfde047;
          mi = 2.6 * (0.4 + 0.6 * Math.abs(Math.sin(elapsed * 65 + f.id)));
        }
        if (mi > bestMuzzleIntensity) {
          bestMuzzleIntensity = mi;
          bestMuzzleColor = mc;
          bestMuzzleX = f.weaponNozzleX ?? f.x;
          bestMuzzleY = f.weaponNozzleY ?? (f.y + 1.25);
          bestMuzzleZ = f.weaponNozzleZ ?? f.z;
        }
      }
      const stream = this.streamVisuals[i];
      if (stream) {
        const wType = f.weapon?.type;
        const isStream = f.firingWeapon && (wType === 'flamethrower' || wType === 'watergun');
        const isLaser = f.firingWeapon && f.aimingLaser && wType === 'sniper_rifle';
        const isGravity = Boolean(f.gravityHeld && wType === 'gravity_gun');
        if (isStream || isLaser || isGravity) {
          const aimX = isGravity ? f.gravityHeld.x : f.weaponAimX;
          const aimY = isGravity ? f.gravityHeld.y : f.weaponAimY;
          const aimZ = isGravity ? f.gravityHeld.z : f.weaponAimZ;
          const dx = aimX - f.weaponNozzleX;
          const dy = aimY - f.weaponNozzleY;
          const dz = aimZ - f.weaponNozzleZ;
          const len = Math.max(0.35, Math.hypot(dx, dy, dz));

          stream.root.visible = true;
          stream.root.position.set(f.weaponNozzleX, f.weaponNozzleY, f.weaponNozzleZ);
          stream.root.lookAt(aimX, aimY, aimZ);
          stream.flameGroup.visible = wType === 'flamethrower';
          stream.waterGroup.visible = wType === 'watergun';
          stream.gravityGroup.visible = isGravity;
          stream.laserBeam.visible = isLaser;

          if (wType === 'flamethrower') {
            const pulse = 0.88 + Math.sin(elapsed * 42 + i * 2.1) * 0.22;
            stream.flameGroup.scale.set(pulse, pulse, len);
            stream.outerFlameMat.opacity = 0.34 + Math.sin(elapsed * 55 + i) * 0.1;
            stream.coreFlameMat.opacity = 0.65 + Math.cos(elapsed * 60 + i) * 0.15;
          } else if (wType === 'watergun') {
            const pulse = 0.92 + Math.sin(elapsed * 36 + i * 1.7) * 0.12;
            stream.waterGroup.scale.set(pulse, pulse, len);
            stream.outerWaterMat.opacity = 0.45 + Math.sin(elapsed * 44 + i) * 0.1;
          } else if (isGravity) {
            const pulse = 0.9 + Math.sin(elapsed * 28 + i) * 0.16;
            stream.gravBeam.scale.set(pulse, pulse, len);
            stream.gravCore.scale.set(pulse * 0.9, pulse * 0.9, len);
            stream.gravBeamMat.opacity = 0.42 + Math.sin(elapsed * 32 + i) * 0.12;
            stream.gravCoreMat.opacity = 0.68 + Math.cos(elapsed * 38 + i) * 0.14;
            const gh = f.gravityHeld;
            const gKey = `${gh.propId}:${gh.propKind}:${gh.explosive}:${gh.burning}`;
            if (gKey !== stream.gravPropKey) {
              while (stream.gravPropHolder.children.length > 0) {
                stream.gravPropHolder.remove(stream.gravPropHolder.children[0]);
              }
              stream.gravPropKey = gKey;
              stream.gravPropHolder.add(createPropPreviewMesh(gh.propKind, gh.explosive, gh.burning));
            }
            stream.gravPropHolder.position.set(0, 0, len);
            stream.gravPropHolder.rotation.set(elapsed * 2.4, elapsed * 3.1, 0);
          } else if (isLaser) {
            stream.laserBeam.scale.set(1, 1, len);
            stream.laserMat.opacity = 0.55 + Math.sin(elapsed * 40 + i) * 0.25;
          }
        } else {
          stream.root.visible = false;
        }
      }
    }

    if (this.sharedMuzzleLight) {
      this.sharedMuzzleLight.intensity = bestMuzzleIntensity;
      if (bestMuzzleIntensity > 0) {
        this.sharedMuzzleLight.color.setHex(bestMuzzleColor);
        this.sharedMuzzleLight.position.set(bestMuzzleX, bestMuzzleY, bestMuzzleZ);
      }
    }

    // Sync landmark Health Pickups (Medkits)
    const pickups = match.pickups || [];
    for (let i = 0; i < pickups.length; i++) {
      const pk = pickups[i];
      let vis = this.healthPickups.get(pk.id);
      if (!vis) {
        vis = createMedkitVisual();
        this.group.add(vis.root);
        this.healthPickups.set(pk.id, vis);
      }
      vis.root.visible = Boolean(pk.active);
      if (pk.active) {
        const bob = Math.sin(elapsed * 3.6 + i * 1.4) * 0.09;
        vis.root.position.set(pk.x, pk.y, pk.z);
        vis.caseMesh.position.y = 0.48 + bob;
        vis.crossV.position.y = 0.48 + bob;
        vis.crossH.position.y = 0.48 + bob;
        const rot = elapsed * 1.6 + i;
        vis.caseMesh.rotation.y = rot;
        vis.crossV.rotation.y = rot;
        vis.crossH.rotation.y = rot;
      }
    }

    // Sync shootable explosive Red LPG Tanks
    const lpgTanks = match.lpgTanks || [];
    for (let i = 0; i < lpgTanks.length; i++) {
      const tank = lpgTanks[i];
      let vis = this.lpgTankVisuals.get(tank.id);
      if (!vis) {
        vis = createLpgTankVisual();
        this.group.add(vis.root);
        this.lpgTankVisuals.set(tank.id, vis);
      }
      vis.root.visible = Boolean(tank.active);
      if (tank.active) {
        vis.root.position.set(tank.x, tank.y, tank.z);
      }
    }

    // Sync all 7 ground weapon pickup types
    const activeWeaponIds = new Set();
    const weapons = match.weapons || [];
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
        vis.meshHolder.position.y = 0.38 + Math.sin(w.bobPhase) * 0.08;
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

    // Sync active ground fire hazards (tactical fire zones, flamethrower pools, RPG blast fires)
    const activeFireIds = new Set();
    const fireHazards = match.fireHazards || [];
    for (let i = 0; i < fireHazards.length; i++) {
      const fh = fireHazards[i];
      activeFireIds.add(fh.id);
      let vis = this.fireHazardVisuals.get(fh.id);
      if (!vis) {
        vis = createFireHazardVisual(fh.radius ?? 1.75);
        this.group.add(vis.root);
        this.fireHazardVisuals.set(fh.id, vis);
      }
      const rad = fh.radius ?? 1.75;
      const inten = Math.max(0.25, Math.min(1.6, fh.intensity ?? 1.0));
      vis.root.position.set(fh.x, fh.y, fh.z);
      vis.root.scale.set(rad, 0.75 + inten * 0.45, rad);
      if (vis.scorchMat?.uniforms?.uIntensity) {
        vis.scorchMat.uniforms.uIntensity.value = (0.75 + Math.sin(elapsed * 14 + fh.id) * 0.22) * Math.min(1.2, inten);
      }
      vis.outerMat.opacity = (0.48 + Math.sin(elapsed * 22 + fh.id * 1.7) * 0.14) * Math.min(1, inten);
      vis.innerMat.opacity = (0.64 + Math.cos(elapsed * 28 + fh.id * 2.3) * 0.16) * Math.min(1, inten);
      for (let k = 0; k < vis.flames.length; k++) {
        const fl = vis.flames[k];
        const flicker = 0.82 + Math.sin(elapsed * 19 + fl.phase + fh.id) * 0.28;
        fl.mesh.scale.set(0.88 + Math.cos(elapsed * 13 + fl.phase) * 0.15, flicker, 0.88 + Math.sin(elapsed * 15 + fl.phase) * 0.15);
        fl.mesh.rotation.y = elapsed * (k % 2 === 0 ? 1.8 : -2.2) + fl.phase;
      }
    }
    for (const [id, vis] of this.fireHazardVisuals.entries()) {
      if (!activeFireIds.has(id)) {
        this.group.remove(vis.root);
        this.fireHazardVisuals.delete(id);
      }
    }

    // Sync rockets, grenades, and thrown props
    const activeIds = new Set();
    for (let i = 0; i < match.projectiles.length; i++) {
      const proj = match.projectiles[i];
      activeIds.add(proj.id);
      let mesh = this.projectileMeshes.get(proj.id);
      if (!mesh) {
        if (proj.kind === 'rocket') {
          mesh = createRocketProjectileMesh();
        } else if (proj.kind === 'grenade') {
          mesh = createGrenadeProjectileMesh();
        } else {
          mesh = createPropPreviewMesh(proj.propKind, proj.explosive, proj.burning);
        }
        this.group.add(mesh);
        this.projectileMeshes.set(proj.id, mesh);
      }
      mesh.position.set(proj.x, proj.y, proj.z);
      if (proj.kind === 'rocket') {
        mesh.lookAt(proj.x + proj.vx, proj.y + proj.vy, proj.z + proj.vz);
      } else {
        mesh.rotation.set(proj.spinAngle, proj.spinAngle * 0.7, proj.spinAngle * 0.4);
        if (proj.kind === 'grenade') {
          const beacon = mesh.getObjectByName('fuseBeacon');
          if (beacon) {
            const blinkSpeed = (proj.fuse ?? 1) < 0.45 ? 36 : 16;
            beacon.visible = Math.sin(elapsed * blinkSpeed) > 0;
          }
        }
      }
    }
    for (const [id, mesh] of this.projectileMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(mesh);
        this.projectileMeshes.delete(id);
      }
    }

    // Step fading pooled bullet tracers (zero allocations / zero .dispose())
    for (let i = 0; i < this.tracers.length; i++) {
      const tr = this.tracers[i];
      if (!tr.active) continue;
      tr.age += dt;
      const t = Math.min(1, tr.age / tr.duration);
      tr.mat.opacity = (1 - t) * 0.92;
      if (tr.age >= tr.duration) {
        tr.active = false;
        tr.mesh.visible = false;
      }
    }

    if (this.shellPool) {
      this.shellPool.update(dt);
    }

    // Step expanding pooled shockwaves (zero allocations / zero .dispose())
    for (let i = 0; i < this.shockwaves.length; i++) {
      const sw = this.shockwaves[i];
      if (!sw.active) continue;
      sw.age += dt;
      const t = Math.min(1, sw.age / sw.duration);
      const sc = 0.5 + t * sw.maxRadius;
      sw.mesh.scale.set(sc, sc, sc);
      sw.mat.opacity = (1 - t) * 0.85;
      if (sw.age >= sw.duration) {
        sw.active = false;
        sw.mesh.visible = false;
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
    for (const vis of this.healthPickups.values()) {
      this.group.remove(vis.root);
    }
    this.healthPickups.clear();
    for (const vis of this.lpgTankVisuals.values()) {
      this.group.remove(vis.root);
    }
    this.lpgTankVisuals.clear();
    for (const vis of this.fireHazardVisuals.values()) {
      this.group.remove(vis.root);
    }
    this.fireHazardVisuals.clear();
    for (const mesh of this.projectileMeshes.values()) {
      this.group.remove(mesh);
    }
    this.projectileMeshes.clear();
    for (let i = 0; i < this.tracers.length; i++) {
      this.tracers[i].active = false;
      this.tracers[i].mesh.visible = false;
    }
    for (let i = 0; i < this.shockwaves.length; i++) {
      this.shockwaves[i].active = false;
      this.shockwaves[i].mesh.visible = false;
    }
    this.group.visible = false;
  }
}
