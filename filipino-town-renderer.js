/**
 * Three.js 3D renderer for the Filipino town ("Barangay San Isidro") environment:
 * Simbahan (Parish Church with belfry & cross), Barangay Hall with animated Philippine flag,
 * Sari-Sari Store, Palengke public market, Bahay Kubo stilt huts, Ancestral Bahay na Bato,
 * Karinderya, Panaderia, Barangay Basketball Court, Plaza Kiosko, PUV Waiting Sheds,
 * Philippine Jeepneys, Motorized Tricycles, Street-Food Pushcarts, CHB walls,
 * Blue Water Drums & Crates, Monoblock tables, Welcome Arches, Coconut Palms,
 * Utility Poles with overhead cables, and fluttering Fiesta Banderitas.
 */

import * as THREE from 'three';
import { getBarangayElevation } from './game/topography.js';
import {
  FILIPINO_BUILDINGS,
  FILIPINO_PROPS,
  WELCOME_ARCHES,
  BASKETBALL_HOOPS,
  COCONUT_PALMS,
  FIESTA_BANDERITAS,
  UTILITY_POLES
} from './filipino-town.js';

const GROUND_Y = -0.18;

function tagTier(tier, ...objs) {
  for (let i = 0; i < objs.length; i++) {
    const o = objs[i];
    if (!o) continue;
    o.userData.damageTier = tier;
  }
}

function tagPart(partKey, tier, ...objs) {
  for (let i = 0; i < objs.length; i++) {
    const o = objs[i];
    if (!o) continue;
    o.userData.townPartKey = partKey;
    if (tier) o.userData.damageTier = tier;
  }
}

/**
 * Helper: builds 4 separate hollow wall panels (front +Z, back -Z, left -X, right +X)
 * tagged with wall_front / wall_back / wall_left / wall_right so each wall can be
 * breached individually with real Rapier fracture physics.
 */
function addModularWalls(group, {
  cx = 0,
  cz = 0,
  baseY = 0,
  w,
  h,
  d,
  thickness = 0.28,
  mat,
  tier = 'core',
  frontKey = 'wall_front',
  backKey = 'wall_back',
  leftKey = 'wall_left',
  rightKey = 'wall_right',
  flipFrontBack = false
}) {
  const cy = baseY + h * 0.5;
  const frontZ = flipFrontBack ? cz - d * 0.5 + thickness * 0.5 : cz + d * 0.5 - thickness * 0.5;
  const backZ = flipFrontBack ? cz + d * 0.5 - thickness * 0.5 : cz - d * 0.5 + thickness * 0.5;
  const sideD = Math.max(0.2, d - thickness * 2);

  const wFront = new THREE.Mesh(new THREE.BoxGeometry(w, h, thickness), mat);
  wFront.position.set(cx, cy, frontZ);
  wFront.castShadow = true;
  wFront.receiveShadow = true;

  const wBack = new THREE.Mesh(new THREE.BoxGeometry(w, h, thickness), mat);
  wBack.position.set(cx, cy, backZ);
  wBack.castShadow = true;
  wBack.receiveShadow = true;

  const wLeft = new THREE.Mesh(new THREE.BoxGeometry(thickness, h, sideD), mat);
  wLeft.position.set(cx - w * 0.5 + thickness * 0.5, cy, cz);
  wLeft.castShadow = true;
  wLeft.receiveShadow = true;

  const wRight = new THREE.Mesh(new THREE.BoxGeometry(thickness, h, sideD), mat);
  wRight.position.set(cx + w * 0.5 - thickness * 0.5, cy, cz);
  wRight.castShadow = true;
  wRight.receiveShadow = true;

  tagPart(frontKey, tier, wFront);
  tagPart(backKey, tier, wBack);
  tagPart(leftKey, tier, wLeft);
  tagPart(rightKey, tier, wRight);
  group.add(wFront, wBack, wLeft, wRight);
  return { wFront, wBack, wLeft, wRight };
}

function makeSignTexture(text, bgHex, fgHex = '#ffffff', borderHex = '#ffe600', subText = '') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Splatoon-style angled graphic speed-stripes across sign background
  ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
  for (let x = -128; x < 640; x += 44) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 20, 0);
    ctx.lineTo(x - 16, 128);
    ctx.lineTo(x - 36, 128);
    ctx.closePath();
    ctx.fill();
  }

  // Playful corner ink-splat dots
  ctx.fillStyle = borderHex;
  for (const [sx, sy, sr] of [[28, 28, 12], [44, 22, 6], [484, 100, 13], [466, 106, 6]]) {
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Thick graphic ink outer + bright neon inner border
  ctx.strokeStyle = '#14151f';
  ctx.lineWidth = 14;
  ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(11, 11, canvas.width - 22, canvas.height - 22);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = subText ? '900 44px "Arial Black", Impact, sans-serif' : '900 50px "Arial Black", Impact, sans-serif';
  // Hard graphic ink drop shadow
  ctx.fillStyle = '#14151f';
  ctx.fillText(text, canvas.width / 2 + 4, (subText ? 48 : 66) + 4);
  ctx.fillStyle = fgHex;
  ctx.fillText(text, canvas.width / 2, subText ? 48 : 66);

  if (subText) {
    ctx.font = '900 25px "Arial Black", sans-serif';
    ctx.fillStyle = '#14151f';
    ctx.fillText(subText, canvas.width / 2 + 3, 99);
    ctx.fillStyle = borderHex;
    ctx.fillText(subText, canvas.width / 2, 96);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeAwningTexture(colorA = '#ff2a78', colorB = '#fffdf5') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const stripes = 8;
  const sw = canvas.width / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? colorA : colorB;
    ctx.fillRect(i * sw, 0, sw, canvas.height);
    ctx.fillStyle = 'rgba(20, 21, 31, 0.22)';
    ctx.fillRect(i * sw, 0, 2, canvas.height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function makeCHBTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#b9c6d6';
  ctx.fillRect(0, 0, 256, 128);
  const rows = 4;
  const cols = 4;
  const rh = 128 / rows;
  const cw = 256 / cols;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const shade = 186 + ((r * 13 + c * 29) % 24) - 12;
      ctx.fillStyle = `rgb(${shade}, ${shade + 6}, ${shade + 14})`;
      ctx.fillRect(c * cw + offset + 2, r * rh + 2, cw - 4, rh - 4);
      ctx.strokeRect(c * cw + offset, r * rh, cw, rh);
    }
  }
  // Subtle Splatoon graffiti paint splashes along CHB wall
  ctx.fillStyle = 'rgba(255, 30, 138, 0.35)';
  ctx.beginPath();
  ctx.arc(64, 52, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(0, 212, 255, 0.35)';
  ctx.beginPath();
  ctx.arc(194, 86, 16, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.needsUpdate = true;
  return tex;
}

function makeCourtTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Electric Splatoon Turf-War cobalt-cyan asphalt court base
  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(0, 0, 512, 256);

  // Hot coral-orange outer apron
  ctx.strokeStyle = '#ff5a1f';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, 490, 234);

  // Left paint key in Hot Magenta, right paint key in Acid Lime (Turf War team zones!)
  ctx.fillStyle = '#ff1e8a';
  ctx.fillRect(22, 82, 92, 92);
  ctx.fillStyle = '#a3ff00';
  ctx.fillRect(512 - 22 - 92, 82, 92, 92);

  // Center ink-splat emblem
  ctx.fillStyle = '#ffe600';
  ctx.beginPath();
  ctx.arc(256, 128, 30, 0, Math.PI * 2);
  ctx.fill();

  // Crisp bright white graphic court lines
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.strokeRect(22, 22, 468, 212);
  ctx.beginPath();
  ctx.moveTo(256, 22);
  ctx.lineTo(256, 234);
  ctx.stroke();

  // Center circle
  ctx.beginPath();
  ctx.arc(256, 128, 34, 0, Math.PI * 2);
  ctx.stroke();

  // Paint outlines & free-throw semicircles
  ctx.strokeRect(22, 82, 92, 92);
  ctx.strokeRect(512 - 22 - 92, 82, 92, 92);
  ctx.beginPath();
  ctx.arc(114, 128, 28, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(512 - 114, 128, 28, Math.PI / 2, (Math.PI * 3) / 2);
  ctx.stroke();

  // 3-point arcs
  ctx.beginPath();
  ctx.arc(46, 128, 86, -Math.PI * 0.44, Math.PI * 0.44);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(512 - 46, 128, 86, Math.PI * 0.56, Math.PI * 1.44);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makePhilippineFlagTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  // Royal blue top half, crimson red bottom half
  ctx.fillStyle = '#0038a8';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#ce1126';
  ctx.fillRect(0, 64, 256, 64);
  // White hoist equilateral triangle
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(108, 64);
  ctx.lineTo(0, 128);
  ctx.closePath();
  ctx.fill();
  // Golden sun + 3 stars
  ctx.fillStyle = '#fcd116';
  ctx.beginPath();
  ctx.arc(38, 64, 14, 0, Math.PI * 2);
  ctx.fill();
  for (const [sx, sy] of [[16, 22], [16, 106], [84, 64]]) {
    ctx.beginPath();
    ctx.arc(sx, sy, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeCapizWindowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ece6d8';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#5c3a21';
  ctx.lineWidth = 4;
  for (let i = 0; i <= 4; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 32, 0);
    ctx.lineTo(i * 32, 128);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * 32);
    ctx.lineTo(128, i * 32);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSignMesh(text, w, h, bgHex, fgHex = '#ffffff', borderHex = '#facc15', subText = '') {
  const mat = new THREE.MeshStandardMaterial({
    map: makeSignTexture(text, bgHex, fgHex, borderHex, subText),
    roughness: 0.45,
    metalness: 0.08
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), mat);
  mesh.castShadow = true;
  return mesh;
}

function buildSimbahan(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  // Raised stone forecourt pad
  const pad = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1.2, 0.14, b.d + 1.4), mats.stonePad);
  pad.position.set(0, 0.07, 0.2);
  pad.receiveShadow = true;
  tagTier('foundation', pad);
  g.add(pad);

  const wallMat = new THREE.MeshStandardMaterial({ color: b.wallColor, roughness: 0.85, metalness: 0.02 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xd6c7b2, roughness: 0.82 });
  const roofMat = new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.78 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x5c341d, roughness: 0.72 });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0x92400e,
    emissiveIntensity: 0.35,
    roughness: 0.25,
    metalness: 0.8
  });

  // Main sanctuary nave (4 modular destructible masonry walls so individual sides breach open!)
  const naveH = 4.6;
  const naveW = b.w - 1.6;
  const naveD = b.d - 0.3;
  addModularWalls(g, {
    cx: 0.6,
    cz: 0,
    baseY: 0.14,
    w: naveW,
    h: naveH,
    d: naveD,
    thickness: 0.36,
    mat: wallMat,
    tier: 'core'
  });

  // Side adobe buttresses
  for (let side of [-1, 1]) {
    const sideKey = side < 0 ? 'wall_left' : 'wall_right';
    for (let iz of [-1.8, 0, 1.8]) {
      const but = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.6, 0.52), trimMat);
      but.position.set(0.6 + side * (naveW * 0.5 + 0.15), 1.9, iz);
      but.castShadow = true;
      tagPart(sideKey, 'core', but);
      g.add(but);
    }
  }

  // Baroque stepped front gable pediment facing +Z
  const ped1 = new THREE.Mesh(new THREE.BoxGeometry(b.w - 2.2, 1.15, 0.45), wallMat);
  ped1.position.set(0.6, 0.14 + naveH + 0.55, b.d * 0.5 - 0.15);
  const ped2 = new THREE.Mesh(new THREE.BoxGeometry(b.w - 4.0, 0.95, 0.45), wallMat);
  ped2.position.set(0.6, 0.14 + naveH + 1.5, b.d * 0.5 - 0.15);
  const cornice = new THREE.Mesh(new THREE.BoxGeometry(b.w - 1.2, 0.24, 0.55), trimMat);
  cornice.position.set(0.6, 0.14 + naveH + 0.04, b.d * 0.5 - 0.12);
  tagPart('upper_pediment', 'upper', ped1, ped2, cornice);
  g.add(ped1, ped2, cornice);

  // Pitched terracotta roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry((b.w - 1.0) * 0.68, 2.2, 4), roofMat);
  roof.rotation.y = Math.PI * 0.25;
  roof.scale.set(1.0, 1.0, (b.d + 0.4) / (b.w - 1.0));
  roof.position.set(0.6, 0.14 + naveH + 1.05, -0.1);
  roof.castShadow = true;
  tagPart('roof_nave', 'roof', roof);
  g.add(roof);

  // Arched front wooden church portal + rose window
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.55, 0.22), trimMat);
  doorFrame.position.set(0.6, 1.42, b.d * 0.5 - 0.08);
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.35, 0.26), doorMat);
  door.position.set(0.6, 1.32, b.d * 0.5 - 0.04);
  const roseRing = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.09, 8, 18), trimMat);
  roseRing.position.set(0.6, 3.65, b.d * 0.5 - 0.03);
  const roseGlass = new THREE.Mesh(
    new THREE.CircleGeometry(0.5, 16),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0xd97706, emissiveIntensity: 0.45, roughness: 0.2 })
  );
  roseGlass.position.set(0.6, 3.65, b.d * 0.5 - 0.01);
  tagPart('wall_front', 'core', doorFrame, door, roseRing, roseGlass);
  g.add(doorFrame, door, roseRing, roseGlass);

  // Tall Kampanaryo (Bell Tower) on the west-front corner
  const towerX = -b.w * 0.5 + 1.15;
  const towerZ = b.d * 0.5 - 1.2;
  const towerBase = new THREE.Mesh(new THREE.BoxGeometry(2.15, 5.4, 2.15), wallMat);
  towerBase.position.set(towerX, 0.14 + 2.7, towerZ);
  towerBase.castShadow = true;
  tagPart('tower_base', 'core', towerBase);
  g.add(towerBase);

  // Open belfry chamber with 4 corner pillars + hanging brass bell
  const belfryY = 0.14 + 5.4;
  for (const [px, pz] of [[-0.82, -0.82], [0.82, -0.82], [-0.82, 0.82], [0.82, 0.82]]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.85, 0.36), trimMat);
    pil.position.set(towerX + px, belfryY + 0.92, towerZ + pz);
    pil.castShadow = true;
    tagPart('upper_belfry', 'upper', pil);
    g.add(pil);
  }
  const bell = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.58, 10), goldMat);
  bell.position.set(towerX, belfryY + 1.15, towerZ);
  tagPart('upper_belfry', 'upper', bell);
  g.add(bell);

  // Belfry dome cap & golden cross at the summit
  const dome = new THREE.Mesh(new THREE.ConeGeometry(1.42, 1.55, 8), roofMat);
  dome.position.set(towerX, belfryY + 1.85 + 0.75, towerZ);
  dome.castShadow = true;
  tagPart('roof_dome', 'roof', dome);
  g.add(dome);

  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.25, 0.14), goldMat);
  crossV.position.set(towerX, belfryY + 3.85, towerZ);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.14, 0.14), goldMat);
  crossH.position.set(towerX, belfryY + 4.12, towerZ);
  tagPart('roof_dome', 'roof', crossV, crossH);
  g.add(crossV, crossH);

  // Pediment cross as well
  const smCrossV = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 0.1), goldMat);
  smCrossV.position.set(0.6, 0.14 + naveH + 2.35, b.d * 0.5 - 0.15);
  const smCrossH = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.1), goldMat);
  smCrossH.position.set(0.6, 0.14 + naveH + 2.5, b.d * 0.5 - 0.15);
  tagPart('roof_nave', 'roof', smCrossV, smCrossH);
  g.add(smCrossV, smCrossH);

  return g;
}

function buildSariSariStore(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const wallMat = new THREE.MeshStandardMaterial({ color: b.wallColor, roughness: 0.75 });
  const upperMat = new THREE.MeshStandardMaterial({ color: 0xfef9c3, roughness: 0.8 });
  const roofMat = new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.55, metalness: 0.35 });
  const awningMat = new THREE.MeshStandardMaterial({ map: makeAwningTexture('#dc2626', '#f8fafc'), roughness: 0.55 });
  const counterMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.7 });

  const pad = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.6, 0.1, b.d + 0.8), mats.stonePad);
  pad.position.set(0, 0.05, 0.2);
  pad.receiveShadow = true;
  tagTier('foundation', pad);
  g.add(pad);

  // Lower blue modular walls & upper cream band
  addModularWalls(g, {
    baseY: 0.1,
    w: b.w,
    h: 1.35,
    d: b.d,
    thickness: 0.28,
    mat: wallMat,
    tier: 'core'
  });
  const upper = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h - 1.35, b.d), upperMat);
  upper.position.y = 0.1 + 1.35 + (b.h - 1.35) * 0.5;
  upper.castShadow = true;
  upper.receiveShadow = true;
  tagPart('upper_band', 'upper', upper);
  g.add(upper);

  // Slanted corrugated GI roof
  const roof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.55, 0.14, b.d + 0.65), roofMat);
  roof.position.set(0, 0.1 + b.h + 0.12, 0.05);
  roof.rotation.x = 0.08;
  roof.castShadow = true;
  tagPart('roof_main', 'roof', roof);
  g.add(roof);

  // Front service window recess + security bars (rehas) + wooden counter ledge
  const windowBack = new THREE.Mesh(
    new THREE.BoxGeometry(2.3, 1.15, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 })
  );
  windowBack.position.set(0, 1.72, b.d * 0.5 - 0.02);
  tagPart('upper_band', 'upper', windowBack);
  g.add(windowBack);

  const barMat = mats.darkSteel;
  for (let i = -3; i <= 3; i++) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.12, 6), barMat);
    bar.position.set(i * 0.32, 1.72, b.d * 0.5 + 0.05);
    tagPart('upper_band', 'upper', bar);
    g.add(bar);
  }
  const ledge = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.42), counterMat);
  ledge.position.set(0, 1.12, b.d * 0.5 + 0.18);
  tagPart('wall_front', 'core', ledge);
  g.add(ledge);

  // Colorful candy jars & hanging sachets on the counter
  const jarColors = [0xef4444, 0xfacc15, 0x22c55e, 0xf97316, 0xa855f7];
  for (let i = 0; i < jarColors.length; i++) {
    const jar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.22, 8),
      new THREE.MeshStandardMaterial({ color: jarColors[i], roughness: 0.3 })
    );
    jar.position.set(-0.9 + i * 0.45, 1.28, b.d * 0.5 + 0.18);
    tagPart('wall_front', 'core', jar);
    g.add(jar);
  }

  // Striped front awning projecting over the sidewalk
  const awning = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.2, 0.08, 1.35), awningMat);
  awning.position.set(0, 2.42, b.d * 0.5 + 0.58);
  awning.rotation.x = 0.24;
  awning.castShadow = true;
  tagPart('roof_awning', 'roof', awning);
  g.add(awning);

  // Painted signboard
  const sign = createSignMesh("ALING NENA'S", 3.5, 0.72, '#1d4ed8', '#fef08a', '#f97316', 'SARI-SARI STORE');
  sign.position.set(0, 0.1 + b.h - 0.25, b.d * 0.5 + 0.08);
  tagPart('roof_awning', 'roof', sign);
  g.add(sign);

  return g;
}

function buildBarangayHall(b, mats, animatedFlags) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const wallMat = new THREE.MeshStandardMaterial({ color: b.wallColor, roughness: 0.78 });
  const blueBandMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.55 });
  const redBandMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.55 });
  const roofMat = new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.5, metalness: 0.35 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.18, metalness: 0.5 });

  const pad = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1.0, 0.14, b.d + 1.6), mats.stonePad);
  pad.position.set(0, 0.07, 0.4);
  pad.receiveShadow = true;
  tagTier('foundation', pad);
  g.add(pad);

  // Main civic hall block (4 modular destructible walls so individual walls breach!)
  addModularWalls(g, {
    cx: 0,
    cz: -0.55,
    baseY: 0.14,
    w: b.w,
    h: b.h,
    d: b.d - 1.1,
    thickness: 0.34,
    mat: wallMat,
    tier: 'core'
  });

  // Front portico roof + 4 white concrete columns
  const porticoRoof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.4, 0.36, 1.45), wallMat);
  porticoRoof.position.set(0, 0.14 + b.h - 0.25, b.d * 0.5 - 0.55);
  porticoRoof.castShadow = true;
  tagPart('upper_portico', 'upper', porticoRoof);
  g.add(porticoRoof);

  for (const cx of [-b.w * 0.44, -b.w * 0.16, b.w * 0.16, b.w * 0.44]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, b.h - 0.35, 10), mats.whitePlaster);
    col.position.set(cx, 0.14 + (b.h - 0.35) * 0.5, b.d * 0.5 - 0.12);
    col.castShadow = true;
    tagPart('portico_cols', 'core', col);
    g.add(col);
  }

  // Blue & red Philippine accent fascia bands
  const blueBand = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.45, 0.22, 0.14), blueBandMat);
  blueBand.position.set(0, 0.14 + b.h - 0.12, b.d * 0.5 + 0.18);
  const redBand = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.45, 0.18, 0.14), redBandMat);
  redBand.position.set(0, 0.14 + b.h - 0.34, b.d * 0.5 + 0.18);
  tagPart('upper_portico', 'upper', blueBand, redBand);
  g.add(blueBand, redBand);

  // Wide hipped GI roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry(b.w * 0.72, 1.75, 4), roofMat);
  roof.rotation.y = Math.PI * 0.25;
  roof.scale.set(1.0, 1.0, (b.d + 0.6) / b.w);
  roof.position.set(0, 0.14 + b.h + 0.85, 0);
  roof.castShadow = true;
  tagPart('roof_main', 'roof', roof);
  g.add(roof);

  // Front double entry doors & office windows
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.35, 0.14), mats.darkWood);
  door.position.set(0, 1.32, b.d * 0.5 - 1.08);
  tagPart('wall_front', 'core', door);
  g.add(door);
  for (const wx of [-2.8, 2.8]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.35, 0.12), glassMat);
    win.position.set(wx, 2.25, b.d * 0.5 - 1.08);
    tagPart('wall_front', 'core', win);
    g.add(win);
  }

  // Official Barangay Hall signboard
  const sign = createSignMesh('BARANGAY HALL', 4.4, 0.78, '#1e3a8a', '#ffffff', '#facc15', 'SAN ISIDRO · PILIPINAS');
  sign.position.set(0, 0.14 + b.h + 0.32, b.d * 0.5 + 0.15);
  tagPart('roof_main', 'roof', sign);
  g.add(sign);

  // Standing Flagpole with Philippine Flag in front of Barangay Hall!
  const poleX = -b.w * 0.36;
  const poleZ = b.d * 0.5 + 0.9;
  const poleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 0.45, 8), mats.stonePad);
  poleBase.position.set(poleX, 0.22, poleZ);
  tagTier('foundation', poleBase);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 6.2, 8), mats.chrome);
  pole.position.set(poleX, 3.3, poleZ);
  pole.castShadow = true;
  const flagGeom = new THREE.PlaneGeometry(1.65, 0.88, 6, 2);
  flagGeom.translate(0.825, 0, 0);
  const flagMat = new THREE.MeshStandardMaterial({
    map: makePhilippineFlagTexture(),
    side: THREE.DoubleSide,
    roughness: 0.65
  });
  const flagMesh = new THREE.Mesh(flagGeom, flagMat);
  flagMesh.position.set(poleX, 5.88, poleZ);
  flagMesh.castShadow = true;
  tagPart('upper_portico', 'upper', pole, flagMesh);
  g.add(poleBase, pole, flagMesh);
  animatedFlags.push({ mesh: flagMesh, baseY: 5.88, ownerId: `town_${b.id}` });

  return g;
}

function buildPalengke(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const roofMat = new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.5, metalness: 0.35 });
  const counterMat = new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.75 });
  const tarpMat = new THREE.MeshStandardMaterial({ map: makeAwningTexture('#f97316', '#fef08a'), roughness: 0.6 });

  const pad = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.5, 0.12, b.d + 0.5), mats.stonePad);
  pad.position.y = 0.06;
  pad.receiveShadow = true;
  tagTier('foundation', pad);
  g.add(pad);

  // Split market stall counters (left & right bays) + back concrete wall
  const halfStallW = (b.w - 0.6) * 0.49;
  const stallL = new THREE.Mesh(new THREE.BoxGeometry(halfStallW, 1.35, b.d - 0.5), counterMat);
  stallL.position.set(-halfStallW * 0.52, 0.12 + 0.675, 0);
  stallL.castShadow = true;
  stallL.receiveShadow = true;
  tagPart('stall_left', 'core', stallL);

  const stallR = new THREE.Mesh(new THREE.BoxGeometry(halfStallW, 1.35, b.d - 0.5), counterMat);
  stallR.position.set(halfStallW * 0.52, 0.12 + 0.675, 0);
  stallR.castShadow = true;
  stallR.receiveShadow = true;
  tagPart('stall_right', 'core', stallR);
  g.add(stallL, stallR);

  // Back concrete market wall
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(b.w - 0.3, b.h - 0.2, 0.32), mats.whitePlaster);
  backWall.position.set(0, 0.12 + (b.h - 0.2) * 0.5, -b.d * 0.5 + 0.2);
  backWall.castShadow = true;
  tagPart('wall_back', 'core', backWall);
  g.add(backWall);

  // Steel roof columns
  for (const px of [-b.w * 0.45, 0, b.w * 0.45]) {
    const pKey = px <= 0 ? 'stall_left' : 'stall_right';
    for (const pz of [-b.d * 0.45, b.d * 0.45]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, b.h, 8), mats.darkSteel);
      post.position.set(px, 0.12 + b.h * 0.5, pz);
      post.castShadow = true;
      tagPart(pKey, 'core', post);
      g.add(post);
    }
  }

  // Produce baskets & fruit crates displayed on top of the market counter
  const produceColors = [0x22c55e, 0xfacc15, 0xf97316, 0xef4444, 0x84cc16, 0xeab308];
  for (let i = 0; i < 6; i++) {
    const bx = -b.w * 0.36 + i * ((b.w * 0.72) / 5);
    const basket = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.34, 0.58),
      new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.85 })
    );
    basket.position.set(bx, 1.62, b.d * 0.28);
    const fruit = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.24, 0),
      new THREE.MeshStandardMaterial({ color: produceColors[i % produceColors.length], roughness: 0.7 })
    );
    fruit.scale.set(1.2, 0.7, 1.0);
    fruit.position.set(bx, 1.84, b.d * 0.28);
    tagPart('upper_produce', 'upper', basket, fruit);
    g.add(basket, fruit);
  }

  // Corrugated steel gable market roof + front striped tarp
  const roofL = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.6, 0.12, b.d * 0.65), roofMat);
  roofL.position.set(0, b.h + 0.28, -b.d * 0.26);
  roofL.rotation.x = -0.22;
  roofL.castShadow = true;
  tagPart('roof_north', 'roof', roofL);

  const roofR = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.6, 0.12, b.d * 0.65), roofMat);
  roofR.position.set(0, b.h + 0.28, b.d * 0.26);
  roofR.rotation.x = 0.22;
  roofR.castShadow = true;
  const tarp = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.3, 0.08, 0.95), tarpMat);
  tarp.position.set(0, b.h - 0.15, b.d * 0.5 + 0.35);
  tarp.rotation.x = 0.32;
  tagPart('roof_south', 'roof', roofR, tarp);
  g.add(roofL, roofR, tarp);

  const sign = createSignMesh('PALENGKE', 3.8, 0.7, '#0f766e', '#ffffff', '#facc15', 'PUBLIC MARKET');
  sign.position.set(0, b.h + 0.15, b.d * 0.5 + 0.12);
  tagPart('roof_south', 'roof', sign);
  g.add(sign);

  return g;
}

function buildBahayKubo(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const bambooMat = new THREE.MeshStandardMaterial({ color: b.wallColor, roughness: 0.88 });
  const darkBambooMat = new THREE.MeshStandardMaterial({ color: b.accentColor, roughness: 0.9 });
  const nipaMat = new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.95, flatShading: true });

  // Bamboo stilts (haligi) & slatted silong enclosure underneath (split west & east supports)
  const stiltH = 1.05;
  for (const sx of [-b.w * 0.42, 0, b.w * 0.42]) {
    const sKey = sx <= 0 ? 'stilts_west' : 'stilts_east';
    for (const sz of [-b.d * 0.4, b.d * 0.4]) {
      const stilt = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, stiltH, 7), darkBambooMat);
      stilt.position.set(sx, stiltH * 0.5, sz);
      stilt.castShadow = true;
      tagPart(sKey, 'core', stilt);
      g.add(stilt);
    }
  }
  const silongW = b.w * 0.42;
  const silongL = new THREE.Mesh(new THREE.BoxGeometry(silongW, stiltH * 0.85, b.d * 0.82), darkBambooMat);
  silongL.position.set(-silongW * 0.52, stiltH * 0.45, 0);
  silongL.castShadow = true;
  tagPart('stilts_west', 'core', silongL);
  const silongR = new THREE.Mesh(new THREE.BoxGeometry(silongW, stiltH * 0.85, b.d * 0.82), darkBambooMat);
  silongR.position.set(silongW * 0.52, stiltH * 0.45, 0);
  silongR.castShadow = true;
  tagPart('stilts_east', 'core', silongR);
  g.add(silongL, silongR);

  // Elevated bamboo deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.2, 0.16, b.d + 0.2), darkBambooMat);
  deck.position.y = stiltH + 0.08;
  deck.castShadow = true;
  tagPart('deck', 'core', deck);
  g.add(deck);

  // Woven sawali hut body
  const cabinH = 1.65;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(b.w - 0.35, cabinH, b.d - 0.35), bambooMat);
  cabin.position.y = stiltH + 0.16 + cabinH * 0.5;
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  tagPart('upper_cabin', 'upper', cabin);
  g.add(cabin);

  // Propped-open nipa window shutters (tukod!)
  const shutter = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 0.72), nipaMat);
  shutter.position.set(0.6, stiltH + 1.38, b.d * 0.5 + 0.14);
  shutter.rotation.x = -0.45;
  tagPart('upper_cabin', 'upper', shutter);
  g.add(shutter);

  // Bamboo entry ladder on front-left
  for (const lx of [-1.2, -0.65]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.4, 6), darkBambooMat);
    rail.position.set(lx, 0.58, b.d * 0.5 + 0.32);
    rail.rotation.x = -0.42;
    tagPart('stilts_west', 'core', rail);
    g.add(rail);
  }
  for (let r = 0; r < 4; r++) {
    const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.58, 6), bambooMat);
    rung.rotation.z = Math.PI * 0.5;
    rung.position.set(-0.92, 0.24 + r * 0.26, b.d * 0.5 + 0.48 - r * 0.11);
    tagPart('stilts_west', 'core', rung);
    g.add(rung);
  }

  // Steep pitched overhanging nipa palm thatched roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(b.w, b.d) * 0.85, 2.05, 4), nipaMat);
  roof.rotation.y = Math.PI * 0.25;
  roof.scale.set(1.0, 1.0, b.d / b.w);
  roof.position.y = stiltH + 0.16 + cabinH + 0.88;
  roof.castShadow = true;
  tagPart('roof_nipa', 'roof', roof);
  g.add(roof);

  return g;
}

function buildBahayNaBato(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const stoneMat = new THREE.MeshStandardMaterial({ color: b.wallColor, roughness: 0.9 });
  const woodMat = new THREE.MeshStandardMaterial({ color: b.upperWallColor || 0x5c3a21, roughness: 0.72 });
  const roofMat = new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.75 });
  const capizMat = new THREE.MeshStandardMaterial({
    map: makeCapizWindowTexture(),
    roughness: 0.38,
    metalness: 0.08
  });

  // Thick stone lower story (4 modular masonry walls!)
  const lowerH = 2.45;
  addModularWalls(g, {
    baseY: 0,
    w: b.w - 0.35,
    h: lowerH,
    d: b.d - 0.35,
    thickness: 0.34,
    mat: stoneMat,
    tier: 'core'
  });

  // Arched wooden carriage door (zaguan)
  const gate = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.05, 0.16), mats.darkWood);
  gate.position.set(0, 1.02, (b.d - 0.35) * 0.5 + 0.02);
  tagPart('wall_front', 'core', gate);
  g.add(gate);

  // Cantilevered overhanging hardwood upper floor (volada) split into modular facades
  const upperH = 2.35;
  addModularWalls(g, {
    baseY: lowerH,
    w: b.w + 0.25,
    h: upperH,
    d: b.d + 0.25,
    thickness: 0.3,
    mat: woodMat,
    tier: 'upper',
    frontKey: 'upper_front',
    backKey: 'upper_back',
    leftKey: 'upper_sides',
    rightKey: 'upper_sides'
  });
  const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.2, 0.16, b.d + 0.2), woodMat);
  upperDeck.position.y = lowerH + 0.08;
  upperDeck.castShadow = true;
  tagPart('upper_sides', 'upper', upperDeck);
  g.add(upperDeck);

  // Gridded capiz-shell sliding windows along front & back facades
  for (const sz of [-1, 1]) {
    const uKey = sz > 0 ? 'upper_front' : 'upper_back';
    for (const wx of [-2.2, 0, 2.2]) {
      const capiz = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.28, 0.1), capizMat);
      capiz.position.set(wx, lowerH + upperH * 0.56, sz * ((b.d + 0.25) * 0.5 + 0.02));
      tagPart(uKey, 'upper', capiz);
      g.add(capiz);
    }
  }

  // Hipped red-clay heritage roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry(b.w * 0.78, 1.9, 4), roofMat);
  roof.rotation.y = Math.PI * 0.25;
  roof.scale.set(1.0, 1.0, (b.d + 0.7) / b.w);
  roof.position.y = lowerH + upperH + 0.92;
  roof.castShadow = true;
  tagPart('roof_main', 'roof', roof);
  g.add(roof);

  return g;
}

function buildShopBuilding(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const isBakery = b.kind === 'panaderia';
  const wallMat = new THREE.MeshStandardMaterial({ color: b.wallColor, roughness: 0.78 });
  const roofMat = new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.58, metalness: 0.28 });
  const awningMat = new THREE.MeshStandardMaterial({
    map: makeAwningTexture(isBakery ? '#0d9488' : '#15803d', '#fef9c3'),
    roughness: 0.55
  });

  const pad = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.6, 0.1, b.d + 0.8), mats.stonePad);
  pad.position.set(0, 0.05, -0.2);
  pad.receiveShadow = true;
  tagTier('foundation', pad);
  g.add(pad);

  // Facing -Z (toward the boulevard & south sidewalk!) -> flipFrontBack = true
  addModularWalls(g, {
    baseY: 0.1,
    w: b.w,
    h: b.h,
    d: b.d,
    thickness: 0.28,
    mat: wallMat,
    tier: 'core',
    flipFrontBack: true
  });

  const faceZ = -b.d * 0.5;
  const counter = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 1.05, 0.45),
    new THREE.MeshStandardMaterial({ color: isBakery ? 0xd97706 : 0xe2e8f0, roughness: 0.5 })
  );
  counter.position.set(0, 0.62, faceZ - 0.18);
  tagPart('wall_front', 'core', counter);
  const glassCase = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.62, 0.35),
    new THREE.MeshStandardMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.7, roughness: 0.15 })
  );
  glassCase.position.set(0, 1.44, faceZ - 0.16);
  tagPart('upper_display', 'upper', glassCase);
  g.add(counter, glassCase);

  const awning = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.15, 0.08, 1.35), awningMat);
  awning.position.set(0, 2.38, faceZ - 0.58);
  awning.rotation.x = -0.24;
  awning.castShadow = true;
  tagPart('roof_awning', 'roof', awning);
  g.add(awning);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.55, 0.16, b.d + 0.55), roofMat);
  roof.position.set(0, 0.1 + b.h + 0.14, 0);
  roof.rotation.x = -0.07;
  roof.castShadow = true;
  tagPart('roof_main', 'roof', roof);
  g.add(roof);

  if (isBakery) {
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.15, 0.55), mats.chbMat);
    chimney.position.set(b.w * 0.32, 0.1 + b.h + 0.65, b.d * 0.25);
    chimney.castShadow = true;
    tagPart('roof_main', 'roof', chimney);
    g.add(chimney);
  }

  const sign = createSignMesh(
    isBakery ? 'PANADERIA' : 'KARINDERYA',
    3.9,
    0.72,
    isBakery ? '#0f766e' : '#b91c1c',
    '#fef08a',
    '#ffffff',
    isBakery ? 'HOT PANDESAL' : 'TURO-TURO EATERY'
  );
  sign.rotation.y = Math.PI;
  sign.position.set(0, 0.1 + b.h - 0.26, faceZ - 0.08);
  tagPart('roof_awning', 'roof', sign);
  g.add(sign);

  return g;
}

function buildKiosko(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(b.w * 0.52, b.w * 0.56, 0.55, 8), mats.stonePad);
  base.position.y = 0.275;
  base.castShadow = true;
  base.receiveShadow = true;
  tagTier('foundation', base);
  g.add(base);

  // Waist-high balustrade wall around the kiosko (split into west & east halves!)
  const wallWest = new THREE.Mesh(new THREE.CylinderGeometry(b.w * 0.48, b.w * 0.48, 0.85, 4, 1, false, Math.PI, Math.PI), mats.whitePlaster);
  wallWest.position.y = 0.55 + 0.425;
  wallWest.castShadow = true;
  tagPart('wall_west', 'core', wallWest);
  const wallEast = new THREE.Mesh(new THREE.CylinderGeometry(b.w * 0.48, b.w * 0.48, 0.85, 4, 1, false, 0, Math.PI), mats.whitePlaster);
  wallEast.position.y = 0.55 + 0.425;
  wallEast.castShadow = true;
  tagPart('wall_east', 'core', wallEast);
  g.add(wallWest, wallEast);

  // 4 ornate pillars + scalloped red gazebo roof
  const r = b.w * 0.42;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 2.2, 8), mats.whitePlaster);
    pil.position.set(Math.cos(a) * r, 0.55 + 1.1, Math.sin(a) * r);
    pil.castShadow = true;
    tagPart('upper_pillars', 'upper', pil);
    g.add(pil);
  }

  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(b.w * 0.68, 1.55, 8),
    new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.55 })
  );
  roof.position.y = 0.55 + 2.2 + 0.72;
  roof.castShadow = true;
  tagPart('roof_gazebo', 'roof', roof);
  g.add(roof);

  const finial = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 8, 8),
    new THREE.MeshStandardMaterial({ color: b.accentColor, metalness: 0.7, roughness: 0.3 })
  );
  finial.position.y = 0.55 + 2.2 + 1.56;
  tagPart('roof_gazebo', 'roof', finial);
  g.add(finial);

  return g;
}

function buildBasketballCourt(b) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const courtMat = new THREE.MeshStandardMaterial({
    map: makeCourtTexture(),
    roughness: 0.85,
    metalness: 0.04
  });
  const slab = new THREE.Mesh(new THREE.BoxGeometry(b.w, 0.06, b.d), courtMat);
  slab.position.y = 0.03;
  slab.receiveShadow = true;
  slab.userData.noRaycast = true;
  g.add(slab);

  return g;
}

function buildBasketballHoop(hp, mats) {
  const g = new THREE.Group();
  g.position.set(hp.x, GROUND_Y, hp.z);
  const side = hp.side;
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.35, metalness: 0.6 });
  const boardMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
  const netMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, wireframe: true });

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 3.6, 8), mats.darkSteel.clone());
  pole.position.set(0, 1.8, 0);
  pole.castShadow = true;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.12, 0.12), mats.darkSteel.clone());
  arm.position.set(-side * 0.4, 3.35, 0);
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.15, 1.75), boardMat);
  board.position.set(-side * 0.82, 3.35, 0);
  board.castShadow = true;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.025, 6, 14), rimMat);
  rim.rotation.x = Math.PI * 0.5;
  rim.position.set(-side * 1.08, 3.05, 0);
  const net = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.14, 0.42, 8, 2, true), netMat);
  net.position.set(-side * 1.08, 2.82, 0);
  g.add(pole, arm, board, rim, net);
  return g;
}

function buildWaitingShed(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const wallMat = new THREE.MeshStandardMaterial({ color: b.wallColor, roughness: 0.72 });
  const roofMat = new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.45, metalness: 0.4 });
  const accentMat = new THREE.MeshStandardMaterial({ color: b.accentColor, roughness: 0.5 });

  const pad = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.3, 0.1, b.d + 0.3), mats.stonePad);
  pad.position.y = 0.05;
  pad.receiveShadow = true;
  tagTier('foundation', pad);
  g.add(pad);

  // Back concrete wall (faces south) + side wing walls
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(b.w, 2.1, 0.22), wallMat);
  backWall.position.set(0, 1.15, b.d * 0.5 - 0.15);
  backWall.castShadow = true;
  tagPart('wall_back', 'core', backWall);
  g.add(backWall);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.04, 0.25, 0.25), accentMat);
  stripe.position.set(0, 1.9, b.d * 0.5 - 0.15);
  tagPart('wall_back', 'core', stripe);
  g.add(stripe);

  // Concrete waiting bench
  const bench = new THREE.Mesh(new THREE.BoxGeometry(b.w - 0.4, 0.48, 0.52), mats.stonePad);
  bench.position.set(0, 0.34, 0.22);
  tagPart('wall_back', 'core', bench);
  g.add(bench);

  // Front steel posts + sloped canopy roof
  for (const px of [-b.w * 0.44, b.w * 0.44]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.35, 8), mats.darkSteel);
    post.position.set(px, 1.25, -b.d * 0.42);
    post.castShadow = true;
    tagPart('front_posts', 'core', post);
    g.add(post);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.45, 0.12, b.d + 0.55), roofMat);
  roof.position.set(0, 2.48, -0.05);
  roof.rotation.x = 0.12;
  roof.castShadow = true;
  tagPart('roof_canopy', 'roof', roof);
  g.add(roof);

  return g;
}

function buildWatchtower(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const legH = b.platformY ?? 16.3;
  const ox = b.w * 0.38;
  const oz = b.d * 0.38;
  const timberMat = new THREE.MeshStandardMaterial({ color: b.wallColor ?? 0x8b5a2b, roughness: 0.85 });
  const plankMat = new THREE.MeshStandardMaterial({ color: 0xa16b3a, roughness: 0.82 });
  const roofMat = new THREE.MeshStandardMaterial({ color: b.roofColor ?? 0x475569, roughness: 0.48, metalness: 0.42 });
  const accentMat = new THREE.MeshStandardMaterial({ color: b.accentColor ?? 0xf59e0b, roughness: 0.55 });
  const jointSteelMat = mats.darkSteel;

  // 4 concrete footing pads (foundation)
  const joints = [
    { key: 'joint_nw', sx: -1, sz: -1 },
    { key: 'joint_ne', sx: 1, sz: -1 },
    { key: 'joint_sw', sx: -1, sz: 1 },
    { key: 'joint_se', sx: 1, sz: 1 }
  ];

  const trussBays = Math.max(2, Math.round(legH / 4.2));
  const bayH = legH / trussBays;
  const braceDiagX = Math.hypot(ox * 1.02, bayH * 0.92);
  const braceDiagZ = Math.hypot(oz * 1.02, bayH * 0.92);
  const braceAngleX = Math.atan2(bayH * 0.92, ox * 1.02);
  const braceAngleZ = Math.atan2(bayH * 0.92, oz * 1.02);

  for (let i = 0; i < joints.length; i++) {
    const j = joints[i];
    const px = j.sx * ox;
    const pz = j.sz * oz;

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.24, 0.72), mats.stonePad);
    foot.position.set(px, 0.12, pz);
    foot.receiveShadow = true;
    tagTier('foundation', foot);
    g.add(foot);

    // Towering corner timber leg post (individually destructible joint!)
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.34, legH, 0.34), timberMat);
    post.position.set(px, legH * 0.5, pz);
    post.castShadow = true;
    post.receiveShadow = true;

    const legMeshes = [post];

    // Steel/amber structural joint collars & tiered X-bracing up the full tower height
    for (let tier = 0; tier <= trussBays; tier++) {
      const ty = Math.min(legH - 0.18, Math.max(0.36, tier * bayH));
      const isHighlight = tier === 0 || tier === trussBays || tier % 2 === 1;
      const collar = new THREE.Mesh(
        new THREE.BoxGeometry(0.44, 0.3, 0.44),
        isHighlight ? accentMat : jointSteelMat
      );
      collar.position.set(px, ty, pz);
      legMeshes.push(collar);

      if (tier < trussBays) {
        const midY = (tier + 0.5) * bayH;
        const braceX = new THREE.Mesh(new THREE.BoxGeometry(braceDiagX, 0.11, 0.11), timberMat);
        braceX.position.set(px * 0.5, midY, pz);
        braceX.rotation.z = j.sx * (tier % 2 === 0 ? braceAngleX : -braceAngleX);
        braceX.castShadow = true;

        const braceZ = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, braceDiagZ), timberMat);
        braceZ.position.set(px, midY, pz * 0.5);
        braceZ.rotation.x = -j.sz * (tier % 2 === 0 ? braceAngleZ : -braceAngleZ);
        braceZ.castShadow = true;

        // Horizontal girt tie beam at top of each truss bay
        const girtX = new THREE.Mesh(new THREE.BoxGeometry(ox * 1.04, 0.12, 0.12), jointSteelMat);
        girtX.position.set(px * 0.5, (tier + 1) * bayH, pz);
        const girtZ = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, oz * 1.04), jointSteelMat);
        girtZ.position.set(px, (tier + 1) * bayH, pz * 0.5);

        legMeshes.push(braceX, braceZ, girtX, girtZ);
      }
    }

    tagPart(j.key, 'core', ...legMeshes);
    g.add(...legMeshes);
  }

  // Full-height south access ladder rungs (attached to joint_sw so snipers have a visible climb up)
  const ladderRailL = new THREE.Mesh(new THREE.BoxGeometry(0.08, legH, 0.08), timberMat);
  ladderRailL.position.set(-0.34, legH * 0.5, oz + 0.2);
  const ladderRailR = new THREE.Mesh(new THREE.BoxGeometry(0.08, legH, 0.08), timberMat);
  ladderRailR.position.set(0.34, legH * 0.5, oz + 0.2);
  const ladderMeshes = [ladderRailL, ladderRailR];
  const rungCount = Math.max(11, Math.floor((legH - 0.5) / 0.55));
  const rungStep = (legH - 0.6) / rungCount;
  for (let r = 0; r < rungCount; r++) {
    const rung = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.055, 0.055), plankMat);
    rung.position.set(0, 0.4 + r * rungStep, oz + 0.2);
    ladderMeshes.push(rung);
  }
  tagPart('joint_sw', 'core', ...ladderMeshes);
  g.add(...ladderMeshes);

  // Elevated sniper crow's nest platform & waist-high protective parapet railings (upper_deck)
  const deck = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.2, 0.22, b.d + 0.2), plankMat);
  deck.position.set(0, legH + 0.11, 0);
  deck.castShadow = true;
  deck.receiveShadow = true;
  tagPart('upper_deck', 'upper', deck);
  g.add(deck);

  const railH = 0.92;
  const railN = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.12, railH, 0.12), timberMat);
  railN.position.set(0, legH + 0.22 + railH * 0.5, -b.d * 0.5);
  const railS = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.62, railH, 0.12), timberMat);
  railS.position.set(b.w * 0.19, legH + 0.22 + railH * 0.5, b.d * 0.5);
  const railW = new THREE.Mesh(new THREE.BoxGeometry(0.12, railH, b.d + 0.12), timberMat);
  railW.position.set(-b.w * 0.5, legH + 0.22 + railH * 0.5, 0);
  const railE = new THREE.Mesh(new THREE.BoxGeometry(0.12, railH, b.d + 0.12), timberMat);
  railE.position.set(b.w * 0.5, legH + 0.22 + railH * 0.5, 0);
  const signBand = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.18, 0.22, 0.14), accentMat);
  signBand.position.set(0, legH + 0.92, b.d * 0.5 + 0.02);
  railN.castShadow = railS.castShadow = railW.castShadow = railE.castShadow = true;
  tagPart('upper_deck', 'upper', railN, railS, railW, railE, signBand);
  g.add(railN, railS, railW, railE, signBand);

  // 4 corner roof posts + corrugated tin pitched shade canopy (roof_canopy)
  for (let i = 0; i < joints.length; i++) {
    const j = joints[i];
    const rPost = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.0, 0.14), timberMat);
    rPost.position.set(j.sx * ox, legH + 1.15, j.sz * oz);
    rPost.castShadow = true;
    tagPart('roof_canopy', 'roof', rPost);
    g.add(rPost);
  }
  const roof = new THREE.Mesh(new THREE.ConeGeometry(b.w * 0.82, 0.95, 4), roofMat);
  roof.position.set(0, b.h + 0.35, 0);
  roof.rotation.y = Math.PI * 0.25;
  roof.castShadow = true;
  tagPart('roof_canopy', 'roof', roof);
  g.add(roof);

  return g;
}

function buildJeepney(p, mats) {
  const g = new THREE.Group();
  g.position.set(p.x, GROUND_Y, p.z);
  g.rotation.y = p.yaw || 0;

  const bodyMat = new THREE.MeshStandardMaterial({ color: p.bodyColor, roughness: 0.32, metalness: 0.42 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: p.stripeColor, roughness: 0.35, metalness: 0.25 });
  const trimMat = new THREE.MeshStandardMaterial({ color: p.trimColor || 0xe2e8f0, roughness: 0.25, metalness: 0.72 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.88 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.15, metalness: 0.6 });
  const headlightMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  // Lower chassis body (elongated along X)
  const lower = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.92, 1.86), bodyMat);
  lower.position.set(-0.08, 0.82, 0);
  lower.castShadow = true;
  lower.receiveShadow = true;
  lower.userData.wreckGroup = 'chassis';
  g.add(lower);

  // Festive side stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(4.48, 0.24, 1.9), stripeMat);
  stripe.position.set(-0.08, 0.88, 0);
  stripe.userData.wreckGroup = 'chassis';
  g.add(stripe);

  // Iconic long chrome jeepney nose / hood (+X front)
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.72, 1.56), trimMat);
  hood.position.set(1.75, 0.88, 0);
  hood.castShadow = true;
  hood.userData.wreckGroup = 'hood';
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 1.88), mats.chrome);
  bumper.position.set(2.38, 0.56, 0);
  bumper.userData.wreckGroup = 'hood';
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.68, 1.66), glassMat);
  windshield.position.set(1.16, 1.58, 0);
  windshield.rotation.z = 0.16;
  windshield.userData.wreckGroup = 'hood';
  g.add(hood, bumper, windshield);

  // Glowing twin headlights
  for (const hz of [-0.52, 0.52]) {
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10), headlightMat);
    hl.rotation.z = Math.PI * 0.5;
    hl.position.set(2.35, 0.86, hz);
    hl.userData.wreckGroup = 'hood';
    g.add(hl);
  }

  // Passenger cabin canopy roof + window pillars
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.45, 0.16, 1.88), trimMat);
  roof.position.set(-0.55, 2.02, 0);
  roof.castShadow = true;
  roof.userData.wreckGroup = 'roof';
  g.add(roof);

  // Roof luggage rack rails
  for (const rz of [-0.75, 0.75]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.07, 0.07), mats.chrome);
    rail.position.set(-0.55, 2.16, rz);
    rail.userData.wreckGroup = 'roof';
    g.add(rail);
  }
  for (const px of [-2.18, -1.1, 0.05, 1.05]) {
    for (const pz of [-0.86, 0.86]) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.78, 0.1), bodyMat);
      pil.position.set(px, 1.62, pz);
      pil.userData.wreckGroup = 'roof';
      g.add(pil);
    }
  }

  // 4 rubber tires + chrome hubcaps
  let wheelIdx = 0;
  for (const wx of [-1.42, 1.52]) {
    for (const wz of [-0.94, 0.94]) {
      const wg = wheelIdx++ < 2 ? 'wheels_rear' : 'wheels_front';
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.24, 12), wheelMat);
      tire.rotation.x = Math.PI * 0.5;
      tire.position.set(wx, 0.45, wz);
      tire.castShadow = true;
      tire.userData.wreckGroup = wg;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.26, 8), mats.chrome);
      hub.rotation.x = Math.PI * 0.5;
      hub.position.set(wx, 0.45, wz);
      hub.userData.wreckGroup = wg;
      g.add(tire, hub);
    }
  }

  return g;
}

function buildTricycle(p, mats) {
  const g = new THREE.Group();
  g.position.set(p.x, GROUND_Y, p.z);
  g.rotation.y = p.yaw || 0;

  const bodyMat = new THREE.MeshStandardMaterial({ color: p.bodyColor, roughness: 0.38, metalness: 0.35 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: p.canopyColor, roughness: 0.5 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });

  // Enclosed passenger sidecar (+Z side)
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.72, 0.86), bodyMat);
  cab.position.set(-0.05, 0.64, 0.28);
  cab.castShadow = true;
  cab.userData.wreckGroup = 'chassis';
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.1, 1.38), canopyMat);
  roof.position.set(-0.05, 1.62, 0.04);
  roof.castShadow = true;
  roof.userData.wreckGroup = 'roof';
  g.add(cab, roof);

  for (const px of [-0.78, 0.68]) {
    for (const pz of [-0.55, 0.66]) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.92, 6), mats.chrome);
      bar.position.set(px, 1.18, pz);
      bar.userData.wreckGroup = 'roof';
      g.add(bar);
    }
  }

  // Motorcycle frame (-Z side)
  const bikeBody = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.42, 0.34), mats.darkSteel);
  bikeBody.position.set(0.05, 0.64, -0.44);
  bikeBody.userData.wreckGroup = 'bike';
  const headlight = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
  headlight.position.set(0.95, 0.94, -0.44);
  headlight.userData.wreckGroup = 'bike';
  g.add(bikeBody, headlight);

  // 3 wheels
  for (const [wx, wz] of [[-0.65, -0.44], [0.75, -0.44], [-0.2, 0.72]]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.16, 10), wheelMat);
    wheel.rotation.x = Math.PI * 0.5;
    wheel.position.set(wx, 0.28, wz);
    wheel.userData.wreckGroup = wz < 0 ? 'bike' : 'chassis';
    g.add(wheel);
  }

  return g;
}

function buildStreetCart(p, mats) {
  const g = new THREE.Group();
  g.position.set(p.x, GROUND_Y, p.z);

  const cartMat = new THREE.MeshStandardMaterial({ color: p.cartColor, roughness: 0.65 });
  const umbrellaMat = new THREE.MeshStandardMaterial({ color: p.umbrellaColor, roughness: 0.55, side: THREE.DoubleSide });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.85 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(p.w - 0.1, 0.78, p.d - 0.1), cartMat);
  body.position.y = 0.68;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Glass food case on top
  const foodBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.75, 0.36, 0.52),
    new THREE.MeshStandardMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.75, roughness: 0.2 })
  );
  foodBox.position.set(-0.18, 1.24, 0);
  g.add(foodBox);

  // 2 bicycle-style cart wheels
  for (const wz of [-p.d * 0.5, p.d * 0.5]) {
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 10), wheelMat);
    wh.rotation.x = Math.PI * 0.5;
    wh.position.set(0, 0.28, wz);
    g.add(wh);
  }

  // Tall colorful street-vendor umbrella
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.75, 6), mats.chrome);
  pole.position.set(0.35, 1.72, 0);
  const umbrella = new THREE.Mesh(new THREE.ConeGeometry(1.18, 0.45, 8, 1, true), umbrellaMat);
  umbrella.position.set(0.35, 2.55, 0);
  umbrella.castShadow = true;
  g.add(pole, umbrella);

  return g;
}

function buildCrateCluster(p, mats) {
  const g = new THREE.Group();
  g.position.set(p.x, GROUND_Y, p.z);

  // Iconic Filipino 200L blue plastic water drum!
  const drumMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.38, metalness: 0.12 });
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.96, 12), drumMat);
  drum.position.set(-0.36, 0.48, 0.12);
  drum.castShadow = true;
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.08, 12), mats.darkSteel);
  lid.position.set(-0.36, 0.98, 0.12);
  g.add(drum, lid);

  // Stacked red/yellow/green plastic softdrink bottle crates
  const crateColors = [0xdc2626, 0xfacc15, 0x16a34a, 0x2563eb];
  const stackOffsets = [
    [0.32, 0.18, 0.2],
    [0.32, 0.54, 0.18],
    [0.32, 0.90, 0.22],
    [0.24, 0.18, -0.34],
    [0.24, 0.54, -0.32]
  ];
  for (let i = 0; i < stackOffsets.length; i++) {
    const [cx, cy, cz] = stackOffsets[i];
    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.34, 0.42),
      new THREE.MeshStandardMaterial({ color: crateColors[i % crateColors.length], roughness: 0.52 })
    );
    crate.position.set(cx, cy, cz);
    crate.castShadow = true;
    g.add(crate);
  }

  return g;
}

function buildMonoblockSet(p) {
  const g = new THREE.Group();
  g.position.set(p.x, GROUND_Y, p.z);
  const whitePlastic = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.42 });
  const redPlastic = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.42 });

  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.06, 0.92), whitePlastic);
  tableTop.position.y = 0.72;
  tableTop.castShadow = true;
  g.add(tableTop);
  for (const [lx, lz] of [[-0.38, -0.38], [0.38, -0.38], [-0.38, 0.38], [0.38, 0.38]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.025, 0.7, 6), whitePlastic);
    leg.position.set(lx, 0.35, lz);
    g.add(leg);
  }
  for (const [sx, sz] of [[-0.72, 0], [0.72, 0], [0, -0.72], [0, 0.72]]) {
    const stool = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.42, 0.36), redPlastic);
    stool.position.set(sx, 0.21, sz);
    stool.castShadow = true;
    g.add(stool);
  }
  return g;
}

function buildCoconutPalms(registerVisual) {
  const g = new THREE.Group();

  for (let i = 0; i < COCONUT_PALMS.length; i++) {
    const palm = COCONUT_PALMS[i];
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 0.92 });
    const frondMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.75, side: THREE.DoubleSide });
    const coconutMat = new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.75 });

    const pg = new THREE.Group();
    pg.position.set(palm.x, GROUND_Y, palm.z);

    // 4 curving trunk segments
    const segs = 4;
    const segH = palm.height / segs;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let s = 0; s < segs; s++) {
      const t = (s + 0.5) / segs;
      const rBot = 0.22 - s * 0.025;
      const rTop = 0.195 - s * 0.025;
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, segH + 0.08, 7), trunkMat);
      const nx = cx + palm.leanX * t * 0.42;
      const nz = cz + palm.leanZ * t * 0.42;
      seg.position.set((cx + nx) * 0.5, cy + segH * 0.5, (cz + nz) * 0.5);
      seg.rotation.z = -(nx - cx) * 0.55;
      seg.rotation.x = (nz - cz) * 0.55;
      seg.castShadow = true;
      pg.add(seg);
      cx = nx;
      cy += segH;
      cz = nz;
    }

    // Coconut cluster under the crown
    for (let c = 0; c < 3; c++) {
      const ca = (c * Math.PI * 2) / 3;
      const nut = new THREE.Mesh(new THREE.SphereGeometry(0.14, 7, 7), coconutMat);
      nut.position.set(cx + Math.cos(ca) * 0.18, cy - 0.14, cz + Math.sin(ca) * 0.18);
      pg.add(nut);
    }

    // 7 radiating arching palm fronds
    const fronds = 7;
    for (let f = 0; f < fronds; f++) {
      const ang = (f / fronds) * Math.PI * 2 + (i * 0.7);
      const frondGroup = new THREE.Group();
      frondGroup.position.set(cx, cy, cz);
      frondGroup.rotation.y = ang;
      const blade1 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 1.55), frondMat);
      blade1.position.set(0, 0.18, 0.75);
      blade1.rotation.x = -0.22;
      const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 1.35), frondMat);
      blade2.position.set(0, -0.05, 2.02);
      blade2.rotation.x = 0.42;
      blade1.castShadow = true;
      frondGroup.add(blade1, blade2);
      pg.add(frondGroup);
    }
    g.add(pg);
    registerVisual(`palm_${palm.id}`, pg);
  }
  return g;
}

function buildUtilityPolesAndWires(mats, registerVisual, wireSpans) {
  const g = new THREE.Group();
  const wireMat = new THREE.LineBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.65 });

  for (let i = 0; i < UTILITY_POLES.length; i++) {
    const up = UTILITY_POLES[i];
    const pg = new THREE.Group();
    pg.position.set(up.x, GROUND_Y, up.z);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 6.4, 8), poleMat);
    pole.position.set(0, 3.2, 0);
    pole.castShadow = true;
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 1.45), mats.darkWood.clone());
    cross.position.set(0, 5.95, 0);
    pg.add(pole, cross);
    g.add(pg);
    registerVisual(`pole_${up.id}`, pg);

    if (i > 0) {
      const prev = UTILITY_POLES[i - 1];
      const lines = [];
      for (const wz of [-0.55, 0.55]) {
        const pts = [];
        const steps = 8;
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const sag = Math.sin(t * Math.PI) * 0.42;
          pts.push(new THREE.Vector3(
            prev.x + (up.x - prev.x) * t,
            GROUND_Y + 5.95 - sag,
            prev.z + (up.z - prev.z) * t + wz
          ));
        }
        const geom = new THREE.BufferGeometry().setFromPoints(pts);
        const line = new THREE.Line(geom, wireMat);
        line.userData.noRaycast = true;
        g.add(line);
        lines.push(line);
      }
      wireSpans.push({ poleA: i - 1, poleB: i, lines });
    }
  }
  return g;
}

function buildFiestaBanderitas() {
  const g = new THREE.Group();
  const palette = [0xef4444, 0xfacc15, 0x2563eb, 0x22c55e, 0xf97316, 0xec4899];
  const cordMat = new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.5 });

  // Single triangle pennant geometry shared across an InstancedMesh for ultra-fast GPU rendering!
  const triShape = new THREE.Shape();
  triShape.moveTo(-0.18, 0);
  triShape.lineTo(0.18, 0);
  triShape.lineTo(0, -0.36);
  triShape.closePath();
  const triGeom = new THREE.ShapeGeometry(triShape);
  const triMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.0, side: THREE.DoubleSide });

  const placements = [];
  for (let s = 0; s < FIESTA_BANDERITAS.length; s++) {
    const str = FIESTA_BANDERITAS[s];
    const dist = Math.hypot(str.x2 - str.x1, str.z2 - str.z1);
    const count = Math.max(8, Math.floor(dist / 0.72));
    const yaw = Math.atan2(str.x2 - str.x1, str.z2 - str.z1) + Math.PI * 0.5;

    const linePts = [];
    for (let k = 0; k <= count; k++) {
      const t = k / count;
      const sag = Math.sin(t * Math.PI) * 0.55;
      const px = str.x1 + (str.x2 - str.x1) * t;
      const py = str.y - sag;
      const pz = str.z1 + (str.z2 - str.z1) * t;
      linePts.push(new THREE.Vector3(px, py, pz));
      if (k > 0 && k < count) {
        placements.push({
          x: px,
          y: py,
          z: pz,
          yaw,
          colorHex: palette[(s * 3 + k) % palette.length],
          phase: s * 1.3 + k * 0.55
        });
      }
    }
    const cord = new THREE.Line(new THREE.BufferGeometry().setFromPoints(linePts), cordMat);
    cord.userData.noRaycast = true;
    g.add(cord);
  }

  const inst = new THREE.InstancedMesh(triGeom, triMat, placements.length);
  inst.userData.noRaycast = true;
  const mat4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3(1, 1, 1);
  const col = new THREE.Color();

  for (let i = 0; i < placements.length; i++) {
    const pl = placements[i];
    pos.set(pl.x, pl.y, pl.z);
    euler.set(0, pl.yaw, 0);
    quat.setFromEuler(euler);
    mat4.compose(pos, quat, scale);
    inst.setMatrixAt(i, mat4);
    col.setHex(pl.colorHex);
    inst.setColorAt(i, col);
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  g.add(inst);

  return { group: g, inst, placements };
}

function buildWelcomeArches(registerVisual) {
  const g = new THREE.Group();

  for (let i = 0; i < WELCOME_ARCHES.length; i++) {
    const arch = WELCOME_ARCHES[i];
    const span = Math.abs(arch.zSouth - arch.zNorth);
    const midZ = (arch.zNorth + arch.zSouth) * 0.5;
    const blueMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.45 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });

    const ag = new THREE.Group();
    ag.position.set(arch.x, GROUND_Y + arch.clearanceY + 0.42, midZ);

    // Overhead concrete/steel arch beam connecting the two sidewalk pillars
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.72, span + 0.8), blueMat);
    beam.castShadow = true;
    const topTrim = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.16, span + 0.9), goldMat);
    topTrim.position.y = 0.4;
    ag.add(beam, topTrim);

    // Double-sided painted welcome banner facing West & East along the boulevard
    const signW = span - 1.2;
    const sign = createSignMesh(
      arch.label,
      signW,
      0.86,
      '#1e3a8a',
      '#fef08a',
      '#ef4444',
      'MALIGAYANG PAGDATING'
    );
    sign.rotation.y = Math.PI * 0.5;
    sign.position.set(0.42, 0, 0);
    const signBack = sign.clone();
    signBack.rotation.y = -Math.PI * 0.5;
    signBack.position.set(-0.42, 0, 0);
    ag.add(sign, signBack);

    g.add(ag);
    registerVisual(`arch_${arch.id}`, ag);
  }
  return g;
}

/**
 * Builds an atmospheric jagged ruin / scorched wreckage remnant left on the ground
 * after a Filipino town building or street object collapses.
 */
function buildRuinRemnant(obj) {
  const rg = new THREE.Group();
  rg.position.set(obj.x, GROUND_Y, obj.z);
  rg.userData.noRaycast = true;

  const baseColor = new THREE.Color(obj.debrisColor ?? 0x64748b);
  baseColor.lerp(new THREE.Color(0x1f242b), Math.min(0.82, 0.35 + (obj.charAmount ?? 0) * 0.55));
  const ruinMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.96, metalness: obj.materialType === 'metal' ? 0.35 : 0.04 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x262626, roughness: 0.98 });

  if (obj.category === 'building') {
    const hw = obj.w * 0.44;
    const hd = obj.d * 0.44;
    const isWood = obj.materialType === 'wood';
    // Jagged broken perimeter wall teeth + central rubble mound
    const spots = [
      [-hw, -hd, 0.65], [hw, -hd, 0.52], [-hw, hd, 0.48], [hw, hd, 0.58],
      [0, -hd, 0.44], [0, hd, 0.38], [-hw * 0.5, 0, 0.34], [hw * 0.45, 0.2, 0.36]
    ];
    for (let i = 0; i < spots.length; i++) {
      const [sx, sz, hScale] = spots[i];
      const toothH = (isWood ? 0.36 : 0.55) * hScale + (i % 3) * 0.14;
      const tooth = new THREE.Mesh(
        new THREE.BoxGeometry(
          isWood ? 0.32 : Math.min(1.4, obj.w * 0.24),
          toothH,
          isWood ? 0.32 : Math.min(1.1, obj.d * 0.22)
        ),
        i % 2 === 0 ? ruinMat : darkMat
      );
      tooth.position.set(sx, 0.12 + toothH * 0.5, sz);
      tooth.rotation.set((i % 2 ? 0.12 : -0.1), (i * 0.4) % 1.2, (i % 3 - 1) * 0.15);
      tooth.castShadow = true;
      tooth.receiveShadow = true;
      tooth.userData.noRaycast = true;
      rg.add(tooth);
    }
    const mound = new THREE.Mesh(new THREE.DodecahedronGeometry(Math.min(obj.w, obj.d) * 0.26, 0), darkMat);
    mound.scale.set(1.5, 0.32, 1.3);
    mound.position.set(0, 0.24, 0);
    mound.receiveShadow = true;
    mound.userData.noRaycast = true;
    rg.add(mound);
  } else if (obj.kind === 'jeepney' || obj.kind === 'tricycle') {
    // Blackened, collapsed vehicle chassis frame
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(obj.w * 0.88, 0.28, obj.d * 0.82), darkMat);
    chassis.position.set(0, 0.18, 0);
    chassis.rotation.set(0.06, 0.08, -0.09);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    chassis.userData.noRaycast = true;
    const crumpled = new THREE.Mesh(new THREE.BoxGeometry(obj.w * 0.56, 0.22, obj.d * 0.64), ruinMat);
    crumpled.position.set(-0.15, 0.34, 0.04);
    crumpled.rotation.set(-0.14, 0.12, 0.18);
    crumpled.userData.noRaycast = true;
    rg.add(chassis, crumpled);
  } else if (obj.kind === 'chb_wall' || obj.kind === 'bleachers' || obj.kind === 'arch_pillar') {
    const count = obj.kind === 'arch_pillar' ? 2 : 4;
    const alongX = obj.w >= obj.d;
    const span = alongX ? obj.w : obj.d;
    const thick = Math.max(0.28, alongX ? obj.d : obj.w);
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : (i / (count - 1) - 0.5) * (span * 0.72);
      const th = 0.22 + (i % 3) * 0.1;
      const tooth = new THREE.Mesh(
        new THREE.BoxGeometry(alongX ? (span / count) * 0.88 : thick, th, alongX ? thick : (span / count) * 0.88),
        i % 2 === 0 ? ruinMat : darkMat
      );
      tooth.position.set(alongX ? t : 0, th * 0.5, alongX ? 0 : t);
      tooth.rotation.z = (i % 2 ? 0.1 : -0.09);
      tooth.receiveShadow = true;
      tooth.userData.noRaycast = true;
      rg.add(tooth);
    }
  } else if (obj.kind === 'coconut_palm' || obj.kind === 'utility_pole') {
    const stumpH = obj.kind === 'coconut_palm' ? 0.65 : 0.78;
    const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.21, stumpH, 7), ruinMat);
    stump.position.y = stumpH * 0.5;
    stump.rotation.z = 0.14;
    stump.castShadow = true;
    stump.userData.noRaycast = true;
    rg.add(stump);
  } else if (obj.kind !== 'welcome_arch') {
    // Light flattened splinter/plastic remnant for carts, crates, monoblocks, hoops
    const scrap = new THREE.Mesh(new THREE.BoxGeometry(obj.w * 0.55, 0.1, obj.d * 0.55), ruinMat);
    scrap.position.y = 0.06;
    scrap.rotation.y = 0.35;
    scrap.userData.noRaycast = true;
    rg.add(scrap);
  }

  return rg;
}

/**
 * Builds and attaches the complete destructible 3D Filipino town ("Barangay San Isidro") to `scene`.
 * Returns `{ group, visualsById, syncObject, syncAll, applySeismicSway, resetSeismicSway, applyWindShudder, update(elapsed) }`.
 */
function buildGasStation(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const wallMat = new THREE.MeshStandardMaterial({ color: b.wallColor, roughness: 0.72 });
  const roofMat = new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.45, metalness: 0.32 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: b.accentColor, roughness: 0.42, metalness: 0.18 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.48, metalness: 0.55 });
  const pumpMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.42, metalness: 0.25 });

  const pad = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1.0, 0.12, b.d + 1.2), mats.stonePad);
  pad.position.set(0, 0.06, 0);
  pad.receiveShadow = true;
  tagTier('foundation', pad);
  g.add(pad);

  // Back cashier booth (full cover)
  addModularWalls(g, {
    baseY: 0.12,
    w: b.w * 0.62,
    h: 2.9,
    d: 2.2,
    zOffset: 1.35,
    thickness: 0.24,
    mat: wallMat,
    tier: 'core',
    flipFrontBack: true
  });

  // 4 steel canopy columns
  const colPositions = [
    [-b.w * 0.42, -b.d * 0.35],
    [b.w * 0.42, -b.d * 0.35],
    [-b.w * 0.42, b.d * 0.28],
    [b.w * 0.42, b.d * 0.28]
  ];
  for (let i = 0; i < colPositions.length; i++) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.28, b.h - 0.5, 0.28), steelMat);
    col.position.set(colPositions[i][0], 0.12 + (b.h - 0.5) * 0.5, colPositions[i][1]);
    col.castShadow = true;
    tagPart(`wall_col_${i}`, 'core', col);
    g.add(col);
  }

  // Twin fuel pump islands
  for (const px of [-1.8, 1.8]) {
    const island = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.24, 0.9), mats.stonePad);
    island.position.set(px, 0.24, -1.1);
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.48, 0.52), pumpMat);
    pump.position.set(px, 1.08, -1.1);
    pump.castShadow = true;
    const screen = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.56), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    screen.position.set(px, 1.42, -1.1);
    tagPart('upper_pumps', 'upper', island, pump, screen);
    g.add(island, pump, screen);
  }

  // Wide illuminated canopy roof
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.6, 0.52, b.d + 0.4), roofMat);
  canopy.position.set(0, b.h - 0.18, -0.1);
  canopy.castShadow = true;
  const trim = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.72, 0.18, b.d + 0.52), stripeMat);
  trim.position.set(0, b.h - 0.36, -0.1);
  tagPart('roof_main', 'roof', canopy, trim);
  g.add(canopy, trim);

  return g;
}

function buildFireStation(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const wallMat = new THREE.MeshStandardMaterial({ color: b.wallColor, roughness: 0.75 });
  const redMat = new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.5, metalness: 0.22 });
  const bayDoorMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.48, metalness: 0.32 });
  const goldMat = new THREE.MeshStandardMaterial({ color: b.accentColor, roughness: 0.32, metalness: 0.6 });

  const pad = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.8, 0.12, b.d + 0.9), mats.stonePad);
  pad.position.set(0, 0.06, 0);
  pad.receiveShadow = true;
  tagTier('foundation', pad);
  g.add(pad);

  addModularWalls(g, {
    baseY: 0.12,
    w: b.w,
    h: b.h - 0.8,
    d: b.d,
    thickness: 0.32,
    mat: wallMat,
    tier: 'core',
    flipFrontBack: false
  });

  // Twin red fire-truck bay doors on south front (+Z)
  for (const bx of [-2.1, 2.1]) {
    const door = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.1, 0.18), bayDoorMat);
    door.position.set(bx, 1.67, b.d * 0.5 + 0.04);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.22, 0.26), goldMat);
    frame.position.set(bx, 3.28, b.d * 0.5 + 0.05);
    tagPart('wall_front', 'core', door, frame);
    g.add(door, frame);
  }

  // Red parapet & upper fascia
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.35, 0.72, b.d + 0.35), redMat);
  parapet.position.set(0, b.h - 0.38, 0);
  parapet.castShadow = true;
  tagPart('roof_main', 'roof', parapet);
  g.add(parapet);

  // Hose drying tower + glowing red emergency beacon on west corner
  const hoseTower = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.6, 2.0), wallMat);
  hoseTower.position.set(-b.w * 0.34, b.h + 1.15, -b.d * 0.22);
  hoseTower.castShadow = true;
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.45, 10), new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
  beacon.position.set(-b.w * 0.34, b.h + 2.68, -b.d * 0.22);
  tagPart('upper_tower', 'upper', hoseTower, beacon);
  g.add(hoseTower, beacon);

  return g;
}

function buildWaterTower(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const steelMat = new THREE.MeshStandardMaterial({ color: b.wallColor, roughness: 0.48, metalness: 0.62 });
  const tankMat = new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.38, metalness: 0.35 });
  const bandMat = new THREE.MeshStandardMaterial({ color: b.accentColor, roughness: 0.35, metalness: 0.4 });

  const pad = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.6, 0.14, b.d + 0.6), mats.stonePad);
  pad.position.set(0, 0.07, 0);
  pad.receiveShadow = true;
  tagTier('foundation', pad);
  g.add(pad);

  const legH = 5.4;
  const off = b.w * 0.36;
  const legs = [[-off, -off], [off, -off], [-off, off], [off, off]];
  for (let i = 0; i < legs.length; i++) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.26, legH, 0.26), steelMat);
    leg.position.set(legs[i][0], 0.14 + legH * 0.5, legs[i][1]);
    leg.castShadow = true;
    tagPart(`wall_leg_${i}`, 'core', leg);
    g.add(leg);
  }
  // Horizontal steel cross-braces
  for (const by of [2.1, 4.1]) {
    const bx = new THREE.Mesh(new THREE.BoxGeometry(off * 2, 0.14, 0.14), steelMat);
    bx.position.set(0, by, off);
    const bx2 = bx.clone();
    bx2.position.z = -off;
    const bz = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, off * 2), steelMat);
    bz.position.set(off, by, 0);
    const bz2 = bz.clone();
    bz2.position.x = -off;
    tagPart('wall_braces', 'core', bx, bx2, bz, bz2);
    g.add(bx, bx2, bz, bz2);
  }

  // Elevated cylindrical blue water tank + conical roof
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 1.85, 2.6, 16), tankMat);
  tank.position.set(0, legH + 1.45, 0);
  tank.castShadow = true;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(1.92, 1.92, 0.34, 16), bandMat);
  band.position.set(0, legH + 1.45, 0);
  tagPart('upper_tank', 'upper', tank, band);
  g.add(tank, band);

  const cap = new THREE.Mesh(new THREE.ConeGeometry(2.05, 1.15, 16), steelMat);
  cap.position.set(0, legH + 3.3, 0);
  cap.castShadow = true;
  tagPart('roof_main', 'roof', cap);
  g.add(cap);

  return g;
}

function buildWarehouse(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const wallMat = new THREE.MeshStandardMaterial({ color: b.wallColor, roughness: 0.62, metalness: 0.35 });
  const roofMat = new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.55, metalness: 0.42 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5, metalness: 0.5 });
  const accentMat = new THREE.MeshStandardMaterial({ color: b.accentColor, roughness: 0.52 });

  const pad = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.9, 0.28, b.d + 1.2), mats.stonePad);
  pad.position.set(0, 0.14, 0.2);
  pad.receiveShadow = true;
  tagTier('foundation', pad);
  g.add(pad);

  addModularWalls(g, {
    baseY: 0.28,
    w: b.w,
    h: b.h - 0.9,
    d: b.d,
    thickness: 0.3,
    mat: wallMat,
    tier: 'core',
    flipFrontBack: false
  });

  // Twin corrugated roll-up loading bay doors
  for (const dx of [-2.4, 2.4]) {
    const bay = new THREE.Mesh(new THREE.BoxGeometry(3.0, 3.0, 0.16), doorMat);
    bay.position.set(dx, 1.78, b.d * 0.5 + 0.04);
    const header = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.26, 0.28), accentMat);
    header.position.set(dx, 3.4, b.d * 0.5 + 0.06);
    tagPart('wall_front', 'core', bay, header);
    g.add(bay, header);
  }

  // Sloped industrial gable roof (two pitched panels)
  const slopeW = b.w + 0.8;
  const slopeD = b.d * 0.58;
  const roofN = new THREE.Mesh(new THREE.BoxGeometry(slopeW, 0.18, slopeD), roofMat);
  roofN.position.set(0, b.h - 0.08, -b.d * 0.26);
  roofN.rotation.x = -0.26;
  roofN.castShadow = true;
  const roofS = new THREE.Mesh(new THREE.BoxGeometry(slopeW, 0.18, slopeD), roofMat);
  roofS.position.set(0, b.h - 0.08, b.d * 0.26);
  roofS.rotation.x = 0.26;
  roofS.castShadow = true;
  tagPart('roof_main', 'roof', roofN, roofS);
  g.add(roofN, roofS);

  return g;
}

function buildSchoolhouse(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const wallMat = new THREE.MeshStandardMaterial({ color: b.wallColor, roughness: 0.78 });
  const trimMat = new THREE.MeshStandardMaterial({ color: b.accentColor, roughness: 0.65 });
  const roofMat = new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.58, metalness: 0.26 });
  const winMat = new THREE.MeshStandardMaterial({ color: 0x7dd3fc, roughness: 0.18, metalness: 0.12 });

  const pad = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1.0, 0.16, b.d + 1.4), mats.stonePad);
  pad.position.set(0, 0.08, -0.2);
  pad.receiveShadow = true;
  tagTier('foundation', pad);
  g.add(pad);

  addModularWalls(g, {
    baseY: 0.16,
    w: b.w,
    h: b.h - 0.5,
    d: b.d - 0.9,
    zOffset: 0.35,
    thickness: 0.28,
    mat: wallMat,
    tier: 'core',
    flipFrontBack: true
  });

  // Turquoise lower wainscot band & front veranda pillars (-Z facing boulevard)
  const faceZ = -b.d * 0.5 + 0.15;
  for (let i = -2; i <= 2; i++) {
    const px = i * (b.w * 0.21);
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.24, b.h - 0.55, 0.24), trimMat);
    pillar.position.set(px, 0.16 + (b.h - 0.55) * 0.5, faceZ - 0.45);
    pillar.castShadow = true;
    tagPart('wall_front', 'core', pillar);
    g.add(pillar);
  }
  for (const wx of [-3.2, -1.1, 1.1, 3.2]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.15, 0.12), winMat);
    win.position.set(wx, 2.05, faceZ + 0.32);
    tagPart('upper_windows', 'upper', win);
    g.add(win);
  }

  // Pitched terracotta Gabaldon roof
  const roofN = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.9, 0.18, b.d * 0.62), roofMat);
  roofN.position.set(0, b.h + 0.18, -b.d * 0.24);
  roofN.rotation.x = -0.28;
  roofN.castShadow = true;
  const roofS = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.9, 0.18, b.d * 0.62), roofMat);
  roofS.position.set(0, b.h + 0.18, b.d * 0.28);
  roofS.rotation.x = 0.28;
  roofS.castShadow = true;
  tagPart('roof_main', 'roof', roofN, roofS);
  g.add(roofN, roofS);

  return g;
}

function buildInternetCafe(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const wallMat = new THREE.MeshStandardMaterial({ color: b.wallColor, roughness: 0.72 });
  const roofMat = new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.52, metalness: 0.35 });
  const neonMat = new THREE.MeshBasicMaterial({ color: b.accentColor });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });

  const pad = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.8, 0.1, b.d + 0.9), mats.stonePad);
  pad.position.set(0, 0.05, -0.15);
  pad.receiveShadow = true;
  tagTier('foundation', pad);
  g.add(pad);

  addModularWalls(g, {
    baseY: 0.1,
    w: b.w,
    h: b.h,
    d: b.d,
    thickness: 0.26,
    mat: wallMat,
    tier: 'core',
    flipFrontBack: true
  });

  // Glowing neon strip + front display glass facing north (-Z toward basketball court)
  const neonBar = new THREE.Mesh(new THREE.BoxGeometry(b.w - 0.6, 0.22, 0.16), neonMat);
  neonBar.position.set(0, b.h - 0.25, -b.d * 0.5 - 0.08);
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(3.8, 1.45, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 0.45, roughness: 0.15 })
  );
  glass.position.set(-0.8, 1.45, -b.d * 0.5 - 0.05);
  tagPart('upper_neon', 'upper', neonBar, glass);
  g.add(neonBar, glass);

  // Stacked vulcanizing tires beside right bay
  for (let t = 0; t < 3; t++) {
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.12, 8, 14), tireMat);
    tire.rotation.x = Math.PI * 0.5;
    tire.position.set(b.w * 0.36, 0.22 + t * 0.24, -b.d * 0.5 - 0.45);
    tire.castShadow = true;
    tagPart('wall_front', 'core', tire);
    g.add(tire);
  }

  const roof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.6, 0.18, b.d + 0.7), roofMat);
  roof.position.set(0, 0.1 + b.h + 0.12, -0.1);
  roof.rotation.x = -0.08;
  roof.castShadow = true;
  tagPart('roof_main', 'roof', roof);
  g.add(roof);

  return g;
}

export function buildFilipinoTown(scene, townState = null) {
  const group = new THREE.Group();
  group.name = 'filipino-town';

  const chbTex = makeCHBTexture();
  const mats = {
    stonePad: new THREE.MeshStandardMaterial({ color: 0x9aa3b2, roughness: 0.9, metalness: 0.04 }),
    whitePlaster: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.82 }),
    darkWood: new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.78 }),
    darkSteel: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.65 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.22, metalness: 0.86 }),
    chbMat: new THREE.MeshStandardMaterial({ map: chbTex, roughness: 0.92, metalness: 0.02 })
  };

  const sharedMatsSet = new Set(Object.values(mats));
  const animatedFlags = [];
  const wireSpans = [];
  const visualsById = new Map();
  const ruinsGroup = new THREE.Group();
  ruinsGroup.name = 'filipino-town-ruins';
  group.add(ruinsGroup);

  const _charColor = new THREE.Color(0x1b1917);

  /**
   * Zero-dependency non-indexed BufferGeometry merger (avoids external three/examples/jsm
   * subpath imports so Vite dev server, HMR, and production builds all work reliably).
   */
  function mergeNonIndexedGeometries(geoms) {
    let totalVerts = 0;
    const includeUv = geoms.every((g) => Boolean(g.attributes.uv));
    for (let i = 0; i < geoms.length; i++) {
      const pos = geoms[i].attributes.position;
      if (!pos) return null;
      totalVerts += pos.count;
    }
    if (totalVerts === 0) return null;
    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const uvs = includeUv ? new Float32Array(totalVerts * 2) : null;
    let vOff = 0;
    for (let i = 0; i < geoms.length; i++) {
      const g = geoms[i];
      const pos = g.attributes.position;
      const norm = g.attributes.normal;
      const uv = includeUv ? g.attributes.uv : null;
      const count = pos.count;
      for (let v = 0; v < count; v++) {
        const idx3 = (vOff + v) * 3;
        positions[idx3] = pos.getX(v);
        positions[idx3 + 1] = pos.getY(v);
        positions[idx3 + 2] = pos.getZ(v);
        if (norm) {
          normals[idx3] = norm.getX(v);
          normals[idx3 + 1] = norm.getY(v);
          normals[idx3 + 2] = norm.getZ(v);
        }
        if (uvs && uv) {
          const idx2 = (vOff + v) * 2;
          uvs[idx2] = uv.getX(v);
          uvs[idx2 + 1] = uv.getY(v);
        }
      }
      vOff += count;
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    if (uvs) merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    return merged;
  }

  /**
   * Batches direct child meshes inside a town object group that share identical
   * (partKey, tier, wreckGroup, material, shadow flags) into a single merged Mesh.
   * Slashes hundreds of draw calls (e.g. Watchtower ~230 -> ~12) while keeping
   * every destructible part, material char state, and wreck group 100% intact.
   */
  function batchStaticMeshesInGroup(rootGroup) {
    try {
      const animatedSet = new Set();
      for (let i = 0; i < animatedFlags.length; i++) {
        if (animatedFlags[i]?.mesh) animatedSet.add(animatedFlags[i].mesh);
      }
      const buckets = new Map();
      const children = rootGroup.children;
      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (!child.isMesh || !child.geometry || !child.material || Array.isArray(child.material)) continue;
        if (child.children && child.children.length > 0) continue;
        if (animatedSet.has(child) || child.userData.noMerge) continue;
        if (!child.geometry.attributes || !child.geometry.attributes.position) continue;
        const key = `${child.userData.townPartKey || ''}|${child.userData.damageTier || 'core'}|${child.userData.wreckGroup || ''}|${child.material.uuid}|${child.castShadow ? 1 : 0}|${child.receiveShadow ? 1 : 0}`;
        let arr = buckets.get(key);
        if (!arr) {
          arr = [];
          buckets.set(key, arr);
        }
        arr.push(child);
      }

      for (const meshes of buckets.values()) {
        if (meshes.length < 2) continue;
        const sample = meshes[0];
        const geoms = [];
        let valid = true;
        for (let i = 0; i < meshes.length; i++) {
          const m = meshes[i];
          m.updateMatrix();
          const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
          if (!g.attributes.normal) g.computeVertexNormals();
          g.applyMatrix4(m.matrix);
          if (!g.attributes.position || !g.attributes.normal) {
            valid = false;
            g.dispose();
            break;
          }
          geoms.push(g);
        }
        if (!valid || geoms.length < 2) {
          for (let i = 0; i < geoms.length; i++) geoms[i].dispose();
          continue;
        }
        const merged = mergeNonIndexedGeometries(geoms);
        for (let i = 0; i < geoms.length; i++) geoms[i].dispose();
        if (!merged) continue;

        const batchedMesh = new THREE.Mesh(merged, sample.material);
        batchedMesh.castShadow = sample.castShadow;
        batchedMesh.receiveShadow = sample.receiveShadow;
        if (sample.userData.townPartKey) batchedMesh.userData.townPartKey = sample.userData.townPartKey;
        if (sample.userData.damageTier) batchedMesh.userData.damageTier = sample.userData.damageTier;
        if (sample.userData.wreckGroup) batchedMesh.userData.wreckGroup = sample.userData.wreckGroup;

        for (let i = 0; i < meshes.length; i++) {
          rootGroup.remove(meshes[i]);
        }
        rootGroup.add(batchedMesh);
      }
    } catch (err) {
      console.warn('[FilipinoTown] Static mesh batching fallback:', err);
    }
  }

  function registerVisual(id, rootGroup) {
    batchStaticMeshesInGroup(rootGroup);
    const roofMeshes = [];
    const upperMeshes = [];
    const coreMeshes = [];
    const foundationMeshes = [];
    const partMeshes = new Map();
    const wreckGroups = new Map();
    const matEntries = [];
    const clonedForObj = new Map();

    rootGroup.traverse((child) => {
      if (!child.isMesh) return;
      const tier = child.userData.damageTier || 'core';
      const partKey = child.userData.townPartKey || null;
      if (tier === 'foundation') {
        foundationMeshes.push(child);
        child.userData.noRaycast = true;
      } else {
        child.userData.townObjectId = id;
        child.userData.noRaycast = false;
        if (partKey) {
          child.userData.townPartId = `${id}__${partKey}`;
          let arr = partMeshes.get(partKey);
          if (!arr) {
            arr = [];
            partMeshes.set(partKey, arr);
          }
          arr.push({
            mesh: child,
            origPos: child.position.clone(),
            origRot: child.rotation.clone(),
            detached: false
          });
        }
        if (child.userData.wreckGroup) {
          const wk = child.userData.wreckGroup;
          let wArr = wreckGroups.get(wk);
          if (!wArr) {
            wArr = [];
            wreckGroups.set(wk, wArr);
          }
          wArr.push(child);
        }
        if (tier === 'roof') roofMeshes.push(child);
        else if (tier === 'upper') upperMeshes.push(child);
        else coreMeshes.push(child);
      }

      // Clone any shared base material per object so charring/damage stays localized to this building/prop
      if (child.material && !Array.isArray(child.material)) {
        if (sharedMatsSet.has(child.material)) {
          let localClone = clonedForObj.get(child.material);
          if (!localClone) {
            localClone = child.material.clone();
            clonedForObj.set(child.material, localClone);
          }
          child.material = localClone;
        }
        if (child.material.color && !matEntries.some((e) => e.mat === child.material)) {
          matEntries.push({
            mat: child.material,
            baseHex: child.material.color.getHex(),
            tier
          });
        }
      }
    });

    const vis = {
      id,
      rootGroup,
      origPos: rootGroup.position.clone(),
      origRot: rootGroup.rotation.clone(),
      roofMeshes,
      upperMeshes,
      coreMeshes,
      foundationMeshes,
      partMeshes,
      wreckGroups,
      matEntries,
      roofHidden: false,
      upperHidden: false,
      destroyedApplied: false,
      detachedParts: new Set(),
      ruinGroup: null,
      shudderX: 0,
      shudderZ: 0,
      lastDarken: 0,
      wasDisplaced: false
    };
    visualsById.set(id, vis);
    return vis;
  }

  // 1. Distinct Filipino Town Buildings
  for (let i = 0; i < FILIPINO_BUILDINGS.length; i++) {
    const b = FILIPINO_BUILDINGS[i];
    let meshGroup = null;
    if (b.kind === 'simbahan') meshGroup = buildSimbahan(b, mats);
    else if (b.kind === 'sari_sari') meshGroup = buildSariSariStore(b, mats);
    else if (b.kind === 'barangay_hall') meshGroup = buildBarangayHall(b, mats, animatedFlags);
    else if (b.kind === 'palengke') meshGroup = buildPalengke(b, mats);
    else if (b.kind === 'bahay_kubo') meshGroup = buildBahayKubo(b, mats);
    else if (b.kind === 'bahay_na_bato') meshGroup = buildBahayNaBato(b, mats);
    else if (b.kind === 'karinderya' || b.kind === 'panaderia') meshGroup = buildShopBuilding(b, mats);
    else if (b.kind === 'kiosko') meshGroup = buildKiosko(b, mats);
    else if (b.kind === 'basketball_court') meshGroup = buildBasketballCourt(b);
    else if (b.kind === 'waiting_shed') meshGroup = buildWaitingShed(b, mats);
    else if (b.kind === 'watchtower') meshGroup = buildWatchtower(b, mats);
    else if (b.kind === 'gas_station') meshGroup = buildGasStation(b, mats);
    else if (b.kind === 'fire_station') meshGroup = buildFireStation(b, mats);
    else if (b.kind === 'water_tower') meshGroup = buildWaterTower(b, mats);
    else if (b.kind === 'warehouse') meshGroup = buildWarehouse(b, mats);
    else if (b.kind === 'schoolhouse') meshGroup = buildSchoolhouse(b, mats);
    else if (b.kind === 'internet_cafe') meshGroup = buildInternetCafe(b, mats);
    if (meshGroup) {
      const elev = getBarangayElevation(b.x, b.z);
      meshGroup.position.y = GROUND_Y + elev;
      if (b.rotY) {
        meshGroup.rotation.y = b.rotY;
      }
      // Anchor hillside buildings into the slope with a concrete retaining plinth so corners never float
      if (b.solidFootprint && Math.abs(elev) > 0.08) {
        const plinthH = Math.max(1.2, Math.abs(elev) + 1.1);
        const plinth = new THREE.Mesh(
          new THREE.BoxGeometry(b.w + 0.75, plinthH, b.d + 0.75),
          mats.stonePad
        );
        plinth.position.set(0, -plinthH * 0.5 + 0.06, 0);
        plinth.receiveShadow = true;
        tagTier('foundation', plinth);
        meshGroup.add(plinth);
      }
      group.add(meshGroup);
      if (b.solidFootprint) {
        registerVisual(`town_${b.id}`, meshGroup);
      } else {
        meshGroup.traverse((c) => { c.userData.noRaycast = true; });
      }
    }
  }

  // 1b. Destructible Basketball Court Hoops
  for (let i = 0; i < BASKETBALL_HOOPS.length; i++) {
    const hp = BASKETBALL_HOOPS[i];
    const hg = buildBasketballHoop(hp, mats);
    group.add(hg);
    registerVisual(`hoop_${hp.id}`, hg);
  }

  // 2. Street Objects & Cover Props
  for (let i = 0; i < FILIPINO_PROPS.length; i++) {
    const p = FILIPINO_PROPS[i];
    let pg = null;
    if (p.kind === 'jeepney') {
      pg = buildJeepney(p, mats);
    } else if (p.kind === 'tricycle') {
      pg = buildTricycle(p, mats);
    } else if (p.kind === 'street_cart') {
      pg = buildStreetCart(p, mats);
    } else if (p.kind === 'chb_wall') {
      pg = new THREE.Group();
      pg.position.set(p.x, GROUND_Y, p.z);
      const bays = 3;
      const alongX = p.w >= p.d;
      const span = alongX ? p.w : p.d;
      const bayLen = span / bays;
      for (let bi = 0; bi < bays; bi++) {
        const off = ((bi + 0.5) / bays - 0.5) * span;
        const wall = new THREE.Mesh(
          new THREE.BoxGeometry(alongX ? bayLen : p.w, p.h - 0.08, alongX ? p.d : bayLen),
          mats.chbMat
        );
        wall.position.set(alongX ? off : 0, (p.h - 0.08) * 0.5, alongX ? 0 : off);
        wall.castShadow = true;
        wall.receiveShadow = true;
        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(alongX ? bayLen + 0.02 : p.w + 0.08, 0.1, alongX ? p.d + 0.08 : bayLen + 0.02),
          mats.stonePad
        );
        cap.position.set(alongX ? off : 0, p.h - 0.05, alongX ? 0 : off);
        tagPart(`bay_${bi}`, 'core', wall, cap);
        pg.add(wall, cap);
      }
    } else if (p.kind === 'bleachers') {
      pg = new THREE.Group();
      pg.position.set(p.x, GROUND_Y, p.z);
      const bleacherMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 });
      const bays = 3;
      const bayW = p.w / bays;
      for (let bi = 0; bi < bays; bi++) {
        const bx = ((bi + 0.5) / bays - 0.5) * p.w;
        for (let tier = 0; tier < 3; tier++) {
          const step = new THREE.Mesh(new THREE.BoxGeometry(bayW - 0.03, 0.48, 0.42), bleacherMat);
          step.position.set(bx, 0.24 + tier * 0.46, -0.4 + tier * 0.4);
          step.castShadow = true;
          step.receiveShadow = true;
          tagPart(`bay_${bi}`, 'core', step);
          pg.add(step);
        }
      }
    } else if (p.kind === 'crate_cluster') {
      pg = buildCrateCluster(p, mats);
    } else if (p.kind === 'monoblock_set') {
      pg = buildMonoblockSet(p);
    } else if (p.kind === 'arch_pillar') {
      pg = new THREE.Group();
      pg.position.set(p.x, GROUND_Y, p.z);
      const pillarMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.75 });
      const pillarBandMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.5 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(p.w + 0.16, 0.5, p.d + 0.16), pillarBandMat);
      base.position.y = 0.25;
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h - 0.5, p.d), pillarMat);
      shaft.position.y = 0.5 + (p.h - 0.5) * 0.5;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      tagPart('pillar_shaft', 'core', base, shaft);
      pg.add(base, shaft);
    }
    if (pg) {
      pg.position.y = GROUND_Y + getBarangayElevation(p.x, p.z);
      group.add(pg);
      registerVisual(`prop_${p.id}`, pg);
    }
  }

  // 3. Welcome Arches, Coconut Palms, Utility Poles, and Fiesta Banderitas
  group.add(buildWelcomeArches(registerVisual));
  group.add(buildCoconutPalms(registerVisual));
  group.add(buildUtilityPolesAndWires(mats, registerVisual, wireSpans));
  const banderitas = buildFiestaBanderitas();
  group.add(banderitas.group);

  scene.add(group);

  const _tmpMat4 = new THREE.Matrix4();
  const _tmpPos = new THREE.Vector3();
  const _tmpQuat = new THREE.Quaternion();
  const _tmpEuler = new THREE.Euler();
  const _tmpScale = new THREE.Vector3(1, 1, 1);
  const _wp = new THREE.Vector3();
  const _wq = new THREE.Quaternion();
  const _ws = new THREE.Vector3();

  /**
   * Helper: extracts an array of live meshes from their current parents into a single
   * world-space centered THREE.Group attached to `scene` ready for a dynamic Rapier body.
   */
  function extractMeshesToDynamicGroup(rootGroup, meshes) {
    const valid = [];
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i];
      if (m && m.parent && m.visible) valid.push(m);
    }
    if (valid.length === 0) return null;

    rootGroup.updateWorldMatrix(true, true);
    const box = new THREE.Box3();
    for (let i = 0; i < valid.length; i++) {
      box.expandByObject(valid[i]);
    }
    if (box.isEmpty()) return null;

    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);

    const detachedGroup = new THREE.Group();
    detachedGroup.position.copy(center);
    detachedGroup.userData.noRaycast = true;

    for (let i = 0; i < valid.length; i++) {
      const m = valid[i];
      m.getWorldPosition(_wp);
      m.getWorldQuaternion(_wq);
      m.getWorldScale(_ws);
      m.parent.remove(m);
      m.position.copy(_wp).sub(center);
      m.quaternion.copy(_wq);
      m.scale.copy(_ws);
      m.visible = true;
      m.userData.noRaycast = true;
      delete m.userData.townObjectId;
      delete m.userData.townPartId;
      detachedGroup.add(m);
    }

    scene.add(detachedGroup);
    return { group: detachedGroup, center, size };
  }

  /**
   * Extracts a specific modular structural part's live 3D meshes into a dynamic world-space
   * THREE.Group (used for falling roofs, awnings, domes, pediments, cabins, signs, canopies).
   */
  function detachPartVisuals(objId, partKey) {
    const vis = visualsById.get(objId);
    if (!vis || vis.detachedParts.has(partKey)) return null;
    vis.detachedParts.add(partKey);
    const entries = vis.partMeshes.get(partKey);
    if (!entries || entries.length === 0) return null;
    const meshes = [];
    for (let i = 0; i < entries.length; i++) {
      if (!entries[i].detached) {
        entries[i].detached = true;
        meshes.push(entries[i].mesh);
      }
    }
    return extractMeshesToDynamicGroup(vis.rootGroup, meshes);
  }

  /**
   * Hides a modular structural part's meshes (used for fractured wall bays that break into
   * 3x4 masonry chunks + dynamic jagged stumps).
   */
  function hidePartVisuals(objId, partKey) {
    const vis = visualsById.get(objId);
    if (!vis) return;
    vis.detachedParts.add(partKey);
    const entries = vis.partMeshes.get(partKey);
    if (!entries) return;
    for (let i = 0; i < entries.length; i++) {
      entries[i].detached = true;
      entries[i].mesh.visible = false;
      entries[i].mesh.userData.noRaycast = true;
    }
  }

  /**
   * Extracts an entire slender/overhead toppling structure (coconut palm, utility pole,
   * basketball hoop, welcome arch beam) into a single world-space dynamic THREE.Group.
   */
  function detachToppleVisuals(objId) {
    const vis = visualsById.get(objId);
    if (!vis || vis.toppleDetached) return null;
    vis.toppleDetached = true;
    const meshes = [];
    for (let i = 0; i < vis.coreMeshes.length; i++) meshes.push(vis.coreMeshes[i]);
    for (let i = 0; i < vis.upperMeshes.length; i++) meshes.push(vis.upperMeshes[i]);
    for (let i = 0; i < vis.roofMeshes.length; i++) meshes.push(vis.roofMeshes[i]);
    return extractMeshesToDynamicGroup(vis.rootGroup, meshes);
  }

  /**
   * Extracts a Jeepney or Tricycle into multiple separate tumbling wreckage assemblies
   * (chassis, roof canopy, hood/bike, wheels) so vehicle explosions blow apart physically!
   */
  function detachVehicleWreckage(objId) {
    const vis = visualsById.get(objId);
    if (!vis || vis.wreckDetached) return [];
    vis.wreckDetached = true;
    const out = [];
    if (vis.wreckGroups && vis.wreckGroups.size > 0) {
      for (const [wk, meshes] of vis.wreckGroups.entries()) {
        // Darken exploded wreckage materials
        for (let i = 0; i < meshes.length; i++) {
          if (meshes[i].material && meshes[i].material.color) {
            meshes[i].material.color.lerp(_charColor, 0.58);
          }
        }
        const ext = extractMeshesToDynamicGroup(vis.rootGroup, meshes);
        if (ext) {
          out.push({ key: wk, ...ext });
        }
      }
    }
    return out;
  }

  function snapUtilityWiresForPole(poleIndex) {
    if (poleIndex == null) return;
    for (let wi = 0; wi < wireSpans.length; wi++) {
      const ws = wireSpans[wi];
      if (ws.poleA === poleIndex || ws.poleB === poleIndex) {
        for (let li = 0; li < ws.lines.length; li++) {
          ws.lines[li].visible = false;
        }
      }
    }
  }

  function syncObject(objOrId, elapsed = 0) {
    const obj = typeof objOrId === 'string'
      ? townState?.byId?.get(objOrId)
      : objOrId;
    if (!obj) return;
    const vis = visualsById.get(obj.id);
    if (!vis) return;

    // Darken/char materials progressively with fire & structural damage (skip when unchanged)
    const darken = Math.min(0.86, Math.max((obj.charAmount ?? 0) * 0.82, (1 - (obj.integrity ?? 1)) * 0.28));
    if (Math.abs(darken - (vis.lastDarken ?? 0)) > 0.004) {
      vis.lastDarken = darken;
      for (let i = 0; i < vis.matEntries.length; i++) {
        const me = vis.matEntries[i];
        me.mat.color.setHex(me.baseHex);
        if (darken > 0.01) {
          me.mat.color.lerp(_charColor, me.tier === 'foundation' ? darken * 0.55 : darken);
        }
      }
    }

    // Sync modular structural parts: hide destroyed parts & animate per-part warning sag / pre-collapse tremor!
    if (obj.parts && obj.parts.length > 0) {
      for (let i = 0; i < obj.parts.length; i++) {
        const part = obj.parts[i];
        const entries = vis.partMeshes.get(part.partKey);
        if (!entries) continue;
        if (part.destroyed) {
          for (let k = 0; k < entries.length; k++) {
            if (!entries[k].detached) {
              entries[k].mesh.visible = false;
              entries[k].mesh.userData.noRaycast = true;
            }
          }
          continue;
        }
        const sag = part.sagAmount ?? 0;
        if (sag > 0.01 || part.collapsing) {
          const tremor = part.collapsing ? Math.sin(elapsed * 44 + i * 1.9) * 0.028 : 0;
          const droopY = -sag * (part.isRoof ? 0.14 : 0.07);
          const tiltZ = (i % 2 === 0 ? 1 : -1) * sag * (part.isRoof ? 0.055 : 0.045);
          for (let k = 0; k < entries.length; k++) {
            const e = entries[k];
            if (e.detached) continue;
            e.mesh.position.set(e.origPos.x + tremor, e.origPos.y + droopY + tremor * 0.4, e.origPos.z);
            e.mesh.rotation.z = e.origRot.z + tiltZ;
          }
        }
      }
    } else {
      // Progressive roof & upper-story detachment fallback for non-modular objects
      if (obj.roofDestroyed && !vis.roofHidden) {
        vis.roofHidden = true;
        for (let i = 0; i < vis.roofMeshes.length; i++) {
          vis.roofMeshes[i].visible = false;
          vis.roofMeshes[i].userData.noRaycast = true;
        }
      }
      if (obj.upperDestroyed && !vis.upperHidden) {
        vis.upperHidden = true;
        for (let i = 0; i < vis.upperMeshes.length; i++) {
          vis.upperMeshes[i].visible = false;
          vis.upperMeshes[i].userData.noRaycast = true;
        }
      }
    }

    if (obj.destroyed) {
      if (!vis.destroyedApplied) {
        vis.destroyedApplied = true;
        for (let i = 0; i < vis.coreMeshes.length; i++) {
          if (vis.coreMeshes[i].parent === vis.rootGroup) {
            vis.coreMeshes[i].visible = false;
            vis.coreMeshes[i].userData.noRaycast = true;
          }
        }
        for (let i = 0; i < vis.upperMeshes.length; i++) {
          if (vis.upperMeshes[i].parent === vis.rootGroup) {
            vis.upperMeshes[i].visible = false;
            vis.upperMeshes[i].userData.noRaycast = true;
          }
        }
        for (let i = 0; i < vis.roofMeshes.length; i++) {
          if (vis.roofMeshes[i].parent === vis.rootGroup) {
            vis.roofMeshes[i].visible = false;
            vis.roofMeshes[i].userData.noRaycast = true;
          }
        }
        // Reset root transform cleanly so foundation pad sits flat on ground
        vis.rootGroup.position.copy(vis.origPos);
        vis.rootGroup.rotation.copy(vis.origRot);

        // Snap overhead utility wires attached to a destroyed pole
        if (obj.category === 'utility_pole' && obj.poleIndex != null) {
          snapUtilityWiresForPole(obj.poleIndex);
        }

        // Only leave a subtle snapped trunk/pole stump for topple props; buildings & vehicles use real dynamic Rapier wreckage/stumps!
        if (obj.kind === 'coconut_palm' || obj.kind === 'utility_pole') {
          vis.ruinGroup = buildRuinRemnant(obj);
          ruinsGroup.add(vis.ruinGroup);
        }
      }
      return;
    }

    // Uprooted dynamic props (jeepney/tricycle/cart/crates/monoblock) are driven directly by Rapier3D physics!
    if (obj.uprooted) return;

    // Progressive structural lean / sag & kinetic impact shudder (never vibrates from fire alone)
    const dmg = 1 - (obj.integrity ?? 1);
    const hitShake = (obj.hitFlash ?? 0) * 0.045;
    const rotShake = hitShake / Math.max(1.0, (obj.fullH ?? obj.h ?? 3) * 0.38);
    const isDisplaced = dmg > 0.002 || hitShake > 0.002 || vis.shudderX !== 0 || vis.shudderZ !== 0;
    if (isDisplaced || vis.wasDisplaced) {
      vis.wasDisplaced = isDisplaced;
      const leanSign = (obj.x >= 0 ? 1 : -1);
      const lean = dmg > 0.15 ? (dmg - 0.15) * 0.08 : 0;
      vis.rootGroup.rotation.set(
        vis.origRot.x + lean * 0.45 + (rotShake > 0.001 ? (Math.random() - 0.5) * rotShake : 0),
        vis.origRot.y,
        vis.origRot.z + lean * leanSign + (rotShake > 0.001 ? (Math.random() - 0.5) * rotShake : 0)
      );
      vis.rootGroup.position.set(
        vis.origPos.x + vis.shudderX + (hitShake > 0.002 ? (Math.random() - 0.5) * hitShake : 0),
        vis.origPos.y - dmg * (obj.category === 'building' ? 0.06 : 0.03),
        vis.origPos.z + vis.shudderZ + (hitShake > 0.002 ? (Math.random() - 0.5) * hitShake : 0)
      );
    }
  }

  function syncAll(elapsed = 0) {
    if (!townState) return;
    for (let i = 0; i < townState.objects.length; i++) {
      syncObject(townState.objects[i], elapsed);
    }
  }

  function applyWindShudder(id, shakeAmt) {
    const obj = townState?.byId?.get(id);
    if (obj && obj.uprooted) return;
    const vis = visualsById.get(id);
    if (!vis || vis.destroyedApplied) return;
    vis.shudderX = (Math.random() - 0.5) * shakeAmt;
    vis.shudderZ = (Math.random() - 0.5) * shakeAmt;
    vis.rootGroup.position.x = vis.origPos.x + vis.shudderX;
    vis.rootGroup.position.z = vis.origPos.z + vis.shudderZ;
    vis.rootGroup.rotation.z = vis.origRot.z + (Math.random() - 0.5) * shakeAmt * 1.4;
  }

  function applySeismicSway(quake, computeGroundAccel) {
    if (!townState || !quake || !quake.active) return;
    for (let i = 0; i < townState.objects.length; i++) {
      const obj = townState.objects[i];
      if (obj.destroyed || obj.uprooted) continue;
      const vis = visualsById.get(obj.id);
      if (!vis) continue;
      const g = computeGroundAccel(quake, obj.x, obj.z, Math.max(0.6, obj.fullH ?? obj.h));
      if (!g) continue;
      vis.rootGroup.position.set(
        vis.origPos.x + g.dispX,
        vis.origPos.y + g.dispY * 0.5,
        vis.origPos.z + g.dispZ
      );
      vis.rootGroup.rotation.z = vis.origRot.z - g.dispX * 0.38;
      vis.rootGroup.rotation.x = vis.origRot.x + g.dispZ * 0.28;
    }
  }

  function resetSeismicSway() {
    if (!townState) return;
    for (let i = 0; i < townState.objects.length; i++) {
      const obj = townState.objects[i];
      const vis = visualsById.get(obj.id);
      if (!vis) continue;
      vis.shudderX = 0;
      vis.shudderZ = 0;
      if (!obj.destroyed && !obj.uprooted) {
        syncObject(obj);
      }
    }
  }

  return {
    group,
    visualsById,
    syncObject,
    syncAll,
    detachPartVisuals,
    hidePartVisuals,
    detachToppleVisuals,
    detachVehicleWreckage,
    snapUtilityWiresForPole,
    applyWindShudder,
    applySeismicSway,
    resetSeismicSway,
    update(elapsed) {
      // Gentle tropical breeze on Barangay Hall Philippine Flag (only while still attached)
      for (let i = 0; i < animatedFlags.length; i++) {
        const fl = animatedFlags[i];
        if (!fl.mesh.visible) continue;
        fl.mesh.rotation.y = Math.sin(elapsed * 3.1 + i) * 0.22;
        fl.mesh.rotation.z = Math.sin(elapsed * 4.4 + i) * 0.04;
      }
      // Subtle fiesta pennant flutter (throttled cleanly inside animation loop)
      if (banderitas && banderitas.inst) {
        const pls = banderitas.placements;
        for (let i = 0; i < pls.length; i++) {
          const pl = pls[i];
          const flutter = Math.sin(elapsed * 4.2 + pl.phase) * 0.22;
          _tmpPos.set(pl.x, pl.y, pl.z);
          _tmpEuler.set(flutter, pl.yaw, flutter * 0.35);
          _tmpQuat.setFromEuler(_tmpEuler);
          _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
          banderitas.inst.setMatrixAt(i, _tmpMat4);
        }
        banderitas.inst.instanceMatrix.needsUpdate = true;
      }
    }
  };
}
