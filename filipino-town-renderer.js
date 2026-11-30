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

function makeSignTexture(text, bgHex, fgHex = '#ffffff', borderHex = '#facc15', subText = '') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

  ctx.fillStyle = fgHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = subText ? 'bold 44px sans-serif' : 'bold 52px sans-serif';
  ctx.fillText(text, canvas.width / 2, subText ? 48 : 66);

  if (subText) {
    ctx.fillStyle = borderHex;
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(subText, canvas.width / 2, 96);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeAwningTexture(colorA = '#dc2626', colorB = '#f8fafc') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const stripes = 8;
  const sw = canvas.width / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? colorA : colorB;
    ctx.fillRect(i * sw, 0, sw, canvas.height);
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
  ctx.fillStyle = '#8b939e';
  ctx.fillRect(0, 0, 256, 128);
  const rows = 4;
  const cols = 4;
  const rh = 128 / rows;
  const cw = 256 / cols;
  ctx.strokeStyle = '#5c6470';
  ctx.lineWidth = 3;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const shade = 128 + ((r * 13 + c * 29) % 24) - 12;
      ctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 9})`;
      ctx.fillRect(c * cw + offset + 2, r * rh + 2, cw - 4, rh - 4);
      ctx.strokeRect(c * cw + offset, r * rh, cw, rh);
    }
  }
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

  // Blue asphalt court base
  ctx.fillStyle = '#1e40af';
  ctx.fillRect(0, 0, 512, 256);

  // Terracotta border apron
  ctx.strokeStyle = '#c2410c';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, 490, 234);

  // Key / paint rectangles on left & right ends
  ctx.fillStyle = '#c2410c';
  ctx.fillRect(22, 82, 92, 92);
  ctx.fillRect(512 - 22 - 92, 82, 92, 92);

  // Crisp white court lines
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 4;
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

  // Main sanctuary nave
  const naveH = 4.6;
  const nave = new THREE.Mesh(new THREE.BoxGeometry(b.w - 1.6, naveH, b.d - 0.3), wallMat);
  nave.position.set(0.6, 0.14 + naveH * 0.5, 0);
  nave.castShadow = true;
  nave.receiveShadow = true;
  g.add(nave);

  // Side adobe buttresses
  for (let side of [-1, 1]) {
    for (let iz of [-1.8, 0, 1.8]) {
      const but = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.6, 0.52), trimMat);
      but.position.set(0.6 + side * ((b.w - 1.6) * 0.5 + 0.15), 1.9, iz);
      but.castShadow = true;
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
  tagTier('upper', ped1, ped2, cornice);
  g.add(ped1, ped2, cornice);

  // Pitched terracotta roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry((b.w - 1.0) * 0.68, 2.2, 4), roofMat);
  roof.rotation.y = Math.PI * 0.25;
  roof.scale.set(1.0, 1.0, (b.d + 0.4) / (b.w - 1.0));
  roof.position.set(0.6, 0.14 + naveH + 1.05, -0.1);
  roof.castShadow = true;
  tagTier('roof', roof);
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
  g.add(doorFrame, door, roseRing, roseGlass);

  // Tall Kampanaryo (Bell Tower) on the west-front corner
  const towerX = -b.w * 0.5 + 1.15;
  const towerZ = b.d * 0.5 - 1.2;
  const towerBase = new THREE.Mesh(new THREE.BoxGeometry(2.15, 5.4, 2.15), wallMat);
  towerBase.position.set(towerX, 0.14 + 2.7, towerZ);
  towerBase.castShadow = true;
  g.add(towerBase);

  // Open belfry chamber with 4 corner pillars + hanging brass bell
  const belfryY = 0.14 + 5.4;
  for (const [px, pz] of [[-0.82, -0.82], [0.82, -0.82], [-0.82, 0.82], [0.82, 0.82]]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.85, 0.36), trimMat);
    pil.position.set(towerX + px, belfryY + 0.92, towerZ + pz);
    pil.castShadow = true;
    tagTier('upper', pil);
    g.add(pil);
  }
  const bell = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.58, 10), goldMat);
  bell.position.set(towerX, belfryY + 1.15, towerZ);
  tagTier('upper', bell);
  g.add(bell);

  // Belfry dome cap & golden cross at the summit
  const dome = new THREE.Mesh(new THREE.ConeGeometry(1.42, 1.55, 8), roofMat);
  dome.position.set(towerX, belfryY + 1.85 + 0.75, towerZ);
  dome.castShadow = true;
  tagTier('roof', dome);
  g.add(dome);

  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.25, 0.14), goldMat);
  crossV.position.set(towerX, belfryY + 3.85, towerZ);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.14, 0.14), goldMat);
  crossH.position.set(towerX, belfryY + 4.12, towerZ);
  tagTier('roof', crossV, crossH);
  g.add(crossV, crossH);

  // Pediment cross as well
  const smCrossV = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 0.1), goldMat);
  smCrossV.position.set(0.6, 0.14 + naveH + 2.35, b.d * 0.5 - 0.15);
  const smCrossH = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.1), goldMat);
  smCrossH.position.set(0.6, 0.14 + naveH + 2.5, b.d * 0.5 - 0.15);
  tagTier('roof', smCrossV, smCrossH);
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

  // Lower blue & upper cream block
  const lower = new THREE.Mesh(new THREE.BoxGeometry(b.w, 1.35, b.d), wallMat);
  lower.position.y = 0.1 + 0.675;
  lower.castShadow = true;
  lower.receiveShadow = true;
  const upper = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h - 1.35, b.d), upperMat);
  upper.position.y = 0.1 + 1.35 + (b.h - 1.35) * 0.5;
  upper.castShadow = true;
  upper.receiveShadow = true;
  tagTier('upper', upper);
  g.add(lower, upper);

  // Slanted corrugated GI roof
  const roof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.55, 0.14, b.d + 0.65), roofMat);
  roof.position.set(0, 0.1 + b.h + 0.12, 0.05);
  roof.rotation.x = 0.08;
  roof.castShadow = true;
  tagTier('roof', roof);
  g.add(roof);

  // Front service window recess + security bars (rehas) + wooden counter ledge
  const windowBack = new THREE.Mesh(
    new THREE.BoxGeometry(2.3, 1.15, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 })
  );
  windowBack.position.set(0, 1.72, b.d * 0.5 - 0.02);
  g.add(windowBack);

  const barMat = mats.darkSteel;
  for (let i = -3; i <= 3; i++) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.12, 6), barMat);
    bar.position.set(i * 0.32, 1.72, b.d * 0.5 + 0.05);
    g.add(bar);
  }
  const ledge = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.42), counterMat);
  ledge.position.set(0, 1.12, b.d * 0.5 + 0.18);
  g.add(ledge);

  // Colorful candy jars & hanging sachets on the counter
  const jarColors = [0xef4444, 0xfacc15, 0x22c55e, 0xf97316, 0xa855f7];
  for (let i = 0; i < jarColors.length; i++) {
    const jar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.22, 8),
      new THREE.MeshStandardMaterial({ color: jarColors[i], roughness: 0.3 })
    );
    jar.position.set(-0.9 + i * 0.45, 1.28, b.d * 0.5 + 0.18);
    g.add(jar);
  }

  // Striped front awning projecting over the sidewalk
  const awning = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.2, 0.08, 1.35), awningMat);
  awning.position.set(0, 2.42, b.d * 0.5 + 0.58);
  awning.rotation.x = 0.24;
  awning.castShadow = true;
  tagTier('roof', awning);
  g.add(awning);

  // Painted signboard
  const sign = createSignMesh("ALING NENA'S", 3.5, 0.72, '#1d4ed8', '#fef08a', '#f97316', 'SARI-SARI STORE');
  sign.position.set(0, 0.1 + b.h - 0.25, b.d * 0.5 + 0.08);
  tagTier('roof', sign);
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

  // Main civic hall block (recessed slightly for front covered portico)
  const mainBody = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d - 1.1), wallMat);
  mainBody.position.set(0, 0.14 + b.h * 0.5, -0.55);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  g.add(mainBody);

  // Front portico roof + 4 white concrete columns
  const porticoRoof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.4, 0.36, 1.45), wallMat);
  porticoRoof.position.set(0, 0.14 + b.h - 0.25, b.d * 0.5 - 0.55);
  porticoRoof.castShadow = true;
  tagTier('upper', porticoRoof);
  g.add(porticoRoof);

  for (const cx of [-b.w * 0.44, -b.w * 0.16, b.w * 0.16, b.w * 0.44]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, b.h - 0.35, 10), mats.whitePlaster);
    col.position.set(cx, 0.14 + (b.h - 0.35) * 0.5, b.d * 0.5 - 0.12);
    col.castShadow = true;
    g.add(col);
  }

  // Blue & red Philippine accent fascia bands
  const blueBand = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.45, 0.22, 0.14), blueBandMat);
  blueBand.position.set(0, 0.14 + b.h - 0.12, b.d * 0.5 + 0.18);
  const redBand = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.45, 0.18, 0.14), redBandMat);
  redBand.position.set(0, 0.14 + b.h - 0.34, b.d * 0.5 + 0.18);
  tagTier('upper', blueBand, redBand);
  g.add(blueBand, redBand);

  // Wide hipped GI roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry(b.w * 0.72, 1.75, 4), roofMat);
  roof.rotation.y = Math.PI * 0.25;
  roof.scale.set(1.0, 1.0, (b.d + 0.6) / b.w);
  roof.position.set(0, 0.14 + b.h + 0.85, 0);
  roof.castShadow = true;
  tagTier('roof', roof);
  g.add(roof);

  // Front double entry doors & office windows
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.35, 0.14), mats.darkWood);
  door.position.set(0, 1.32, b.d * 0.5 - 1.08);
  g.add(door);
  for (const wx of [-2.8, 2.8]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.35, 0.12), glassMat);
    win.position.set(wx, 2.25, b.d * 0.5 - 1.08);
    tagTier('upper', win);
    g.add(win);
  }

  // Official Barangay Hall signboard
  const sign = createSignMesh('BARANGAY HALL', 4.4, 0.78, '#1e3a8a', '#ffffff', '#facc15', 'SAN ISIDRO · PILIPINAS');
  sign.position.set(0, 0.14 + b.h + 0.32, b.d * 0.5 + 0.15);
  tagTier('roof', sign);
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
  tagTier('upper', pole, flagMesh);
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

  // Solid market stall counters + back partition wall (provides great cover!)
  const stallBlock = new THREE.Mesh(new THREE.BoxGeometry(b.w - 0.5, 1.35, b.d - 0.5), counterMat);
  stallBlock.position.y = 0.12 + 0.675;
  stallBlock.castShadow = true;
  stallBlock.receiveShadow = true;
  g.add(stallBlock);

  // Back concrete market wall
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(b.w - 0.3, b.h - 0.2, 0.32), mats.whitePlaster);
  backWall.position.set(0, 0.12 + (b.h - 0.2) * 0.5, -b.d * 0.5 + 0.2);
  backWall.castShadow = true;
  g.add(backWall);

  // Steel roof columns
  for (const px of [-b.w * 0.45, 0, b.w * 0.45]) {
    for (const pz of [-b.d * 0.45, b.d * 0.45]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, b.h, 8), mats.darkSteel);
      post.position.set(px, 0.12 + b.h * 0.5, pz);
      post.castShadow = true;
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
    tagTier('upper', basket, fruit);
    g.add(basket, fruit);
  }

  // Corrugated steel gable market roof + front striped tarp
  const roofL = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.6, 0.12, b.d * 0.65), roofMat);
  roofL.position.set(0, b.h + 0.28, -b.d * 0.26);
  roofL.rotation.x = -0.22;
  roofL.castShadow = true;
  const roofR = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.6, 0.12, b.d * 0.65), roofMat);
  roofR.position.set(0, b.h + 0.28, b.d * 0.26);
  roofR.rotation.x = 0.22;
  roofR.castShadow = true;
  const tarp = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.3, 0.08, 0.95), tarpMat);
  tarp.position.set(0, b.h - 0.15, b.d * 0.5 + 0.35);
  tarp.rotation.x = 0.32;
  tagTier('roof', roofL, roofR, tarp);
  g.add(roofL, roofR, tarp);

  const sign = createSignMesh('PALENGKE', 3.8, 0.7, '#0f766e', '#ffffff', '#facc15', 'PUBLIC MARKET');
  sign.position.set(0, b.h + 0.15, b.d * 0.5 + 0.12);
  tagTier('roof', sign);
  g.add(sign);

  return g;
}

function buildBahayKubo(b, mats) {
  const g = new THREE.Group();
  g.position.set(b.x, GROUND_Y, b.z);

  const bambooMat = new THREE.MeshStandardMaterial({ color: b.wallColor, roughness: 0.88 });
  const darkBambooMat = new THREE.MeshStandardMaterial({ color: b.accentColor, roughness: 0.9 });
  const nipaMat = new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.95, flatShading: true });

  // Bamboo stilts (haligi) & slatted silong enclosure underneath
  const stiltH = 1.05;
  for (const sx of [-b.w * 0.42, 0, b.w * 0.42]) {
    for (const sz of [-b.d * 0.4, b.d * 0.4]) {
      const stilt = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, stiltH, 7), darkBambooMat);
      stilt.position.set(sx, stiltH * 0.5, sz);
      stilt.castShadow = true;
      g.add(stilt);
    }
  }
  const silong = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.86, stiltH * 0.85, b.d * 0.82), darkBambooMat);
  silong.position.y = stiltH * 0.45;
  silong.castShadow = true;
  g.add(silong);

  // Elevated bamboo deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.2, 0.16, b.d + 0.2), darkBambooMat);
  deck.position.y = stiltH + 0.08;
  deck.castShadow = true;
  g.add(deck);

  // Woven sawali hut body
  const cabinH = 1.65;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(b.w - 0.35, cabinH, b.d - 0.35), bambooMat);
  cabin.position.y = stiltH + 0.16 + cabinH * 0.5;
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  tagTier('upper', cabin);
  g.add(cabin);

  // Propped-open nipa window shutters (tukod!)
  const shutter = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 0.72), nipaMat);
  shutter.position.set(0.6, stiltH + 1.38, b.d * 0.5 + 0.14);
  shutter.rotation.x = -0.45;
  tagTier('upper', shutter);
  g.add(shutter);

  // Bamboo entry ladder on front-left
  for (const lx of [-1.2, -0.65]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.4, 6), darkBambooMat);
    rail.position.set(lx, 0.58, b.d * 0.5 + 0.32);
    rail.rotation.x = -0.42;
    g.add(rail);
  }
  for (let r = 0; r < 4; r++) {
    const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.58, 6), bambooMat);
    rung.rotation.z = Math.PI * 0.5;
    rung.position.set(-0.92, 0.24 + r * 0.26, b.d * 0.5 + 0.48 - r * 0.11);
    g.add(rung);
  }

  // Steep pitched overhanging nipa palm thatched roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(b.w, b.d) * 0.85, 2.05, 4), nipaMat);
  roof.rotation.y = Math.PI * 0.25;
  roof.scale.set(1.0, 1.0, b.d / b.w);
  roof.position.y = stiltH + 0.16 + cabinH + 0.88;
  roof.castShadow = true;
  tagTier('roof', roof);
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

  // Thick stone lower story (silong / bato)
  const lowerH = 2.45;
  const lower = new THREE.Mesh(new THREE.BoxGeometry(b.w - 0.35, lowerH, b.d - 0.35), stoneMat);
  lower.position.y = lowerH * 0.5;
  lower.castShadow = true;
  lower.receiveShadow = true;
  g.add(lower);

  // Arched wooden carriage door (zaguan)
  const gate = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.05, 0.16), mats.darkWood);
  gate.position.set(0, 1.02, (b.d - 0.35) * 0.5 + 0.02);
  g.add(gate);

  // Cantilevered overhanging hardwood upper floor (volada)
  const upperH = 2.35;
  const upper = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.25, upperH, b.d + 0.25), woodMat);
  upper.position.y = lowerH + upperH * 0.5;
  upper.castShadow = true;
  upper.receiveShadow = true;
  tagTier('upper', upper);
  g.add(upper);

  // Gridded capiz-shell sliding windows along front & back facades
  for (const sz of [-1, 1]) {
    for (const wx of [-2.2, 0, 2.2]) {
      const capiz = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.28, 0.1), capizMat);
      capiz.position.set(wx, lowerH + upperH * 0.56, sz * ((b.d + 0.25) * 0.5 + 0.02));
      tagTier('upper', capiz);
      g.add(capiz);
    }
  }

  // Hipped red-clay heritage roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry(b.w * 0.78, 1.9, 4), roofMat);
  roof.rotation.y = Math.PI * 0.25;
  roof.scale.set(1.0, 1.0, (b.d + 0.7) / b.w);
  roof.position.y = lowerH + upperH + 0.92;
  roof.castShadow = true;
  tagTier('roof', roof);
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

  const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), wallMat);
  body.position.y = 0.1 + b.h * 0.5;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Facing -Z (toward the boulevard & south sidewalk!)
  const faceZ = -b.d * 0.5;
  const counter = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 1.05, 0.45),
    new THREE.MeshStandardMaterial({ color: isBakery ? 0xd97706 : 0xe2e8f0, roughness: 0.5 })
  );
  counter.position.set(0, 0.62, faceZ - 0.18);
  const glassCase = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.62, 0.35),
    new THREE.MeshStandardMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.7, roughness: 0.15 })
  );
  glassCase.position.set(0, 1.44, faceZ - 0.16);
  tagTier('upper', glassCase);
  g.add(counter, glassCase);

  const awning = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.15, 0.08, 1.35), awningMat);
  awning.position.set(0, 2.38, faceZ - 0.58);
  awning.rotation.x = -0.24;
  awning.castShadow = true;
  tagTier('roof', awning);
  g.add(awning);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.55, 0.16, b.d + 0.55), roofMat);
  roof.position.set(0, 0.1 + b.h + 0.14, 0);
  roof.rotation.x = -0.07;
  roof.castShadow = true;
  tagTier('roof', roof);
  g.add(roof);

  if (isBakery) {
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.15, 0.55), mats.chbMat);
    chimney.position.set(b.w * 0.32, 0.1 + b.h + 0.65, b.d * 0.25);
    chimney.castShadow = true;
    tagTier('roof', chimney);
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
  tagTier('roof', sign);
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

  // Waist-high balustrade wall around the kiosko (solid low cover!)
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(b.w * 0.48, b.w * 0.48, 0.85, 8), mats.whitePlaster);
  wall.position.y = 0.55 + 0.425;
  wall.castShadow = true;
  g.add(wall);

  // 4 ornate pillars + scalloped red gazebo roof
  const r = b.w * 0.42;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 2.2, 8), mats.whitePlaster);
    pil.position.set(Math.cos(a) * r, 0.55 + 1.1, Math.sin(a) * r);
    pil.castShadow = true;
    tagTier('upper', pil);
    g.add(pil);
  }

  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(b.w * 0.68, 1.55, 8),
    new THREE.MeshStandardMaterial({ color: b.roofColor, roughness: 0.55 })
  );
  roof.position.y = 0.55 + 2.2 + 0.72;
  roof.castShadow = true;
  tagTier('roof', roof);
  g.add(roof);

  const finial = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 8, 8),
    new THREE.MeshStandardMaterial({ color: b.accentColor, metalness: 0.7, roughness: 0.3 })
  );
  finial.position.y = 0.55 + 2.2 + 1.56;
  tagTier('roof', finial);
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
  g.add(backWall);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.04, 0.25, 0.25), accentMat);
  stripe.position.set(0, 1.9, b.d * 0.5 - 0.15);
  g.add(stripe);

  // Concrete waiting bench
  const bench = new THREE.Mesh(new THREE.BoxGeometry(b.w - 0.4, 0.48, 0.52), mats.stonePad);
  bench.position.set(0, 0.34, 0.22);
  g.add(bench);

  // Front steel posts + sloped canopy roof
  for (const px of [-b.w * 0.44, b.w * 0.44]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.35, 8), mats.darkSteel);
    post.position.set(px, 1.25, -b.d * 0.42);
    post.castShadow = true;
    g.add(post);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.45, 0.12, b.d + 0.55), roofMat);
  roof.position.set(0, 2.48, -0.05);
  roof.rotation.x = 0.12;
  roof.castShadow = true;
  tagTier('roof', roof);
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
  g.add(lower);

  // Festive side stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(4.48, 0.24, 1.9), stripeMat);
  stripe.position.set(-0.08, 0.88, 0);
  g.add(stripe);

  // Iconic long chrome jeepney nose / hood (+X front)
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.72, 1.56), trimMat);
  hood.position.set(1.75, 0.88, 0);
  hood.castShadow = true;
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 1.88), mats.chrome);
  bumper.position.set(2.38, 0.56, 0);
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.68, 1.66), glassMat);
  windshield.position.set(1.16, 1.58, 0);
  windshield.rotation.z = 0.16;
  g.add(hood, bumper, windshield);

  // Glowing twin headlights
  for (const hz of [-0.52, 0.52]) {
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10), headlightMat);
    hl.rotation.z = Math.PI * 0.5;
    hl.position.set(2.35, 0.86, hz);
    g.add(hl);
  }

  // Passenger cabin canopy roof + window pillars
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.45, 0.16, 1.88), trimMat);
  roof.position.set(-0.55, 2.02, 0);
  roof.castShadow = true;
  g.add(roof);

  // Roof luggage rack rails
  for (const rz of [-0.75, 0.75]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.07, 0.07), mats.chrome);
    rail.position.set(-0.55, 2.16, rz);
    g.add(rail);
  }
  for (const px of [-2.18, -1.1, 0.05, 1.05]) {
    for (const pz of [-0.86, 0.86]) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.78, 0.1), bodyMat);
      pil.position.set(px, 1.62, pz);
      g.add(pil);
    }
  }

  // 4 rubber tires + chrome hubcaps
  for (const wx of [-1.42, 1.52]) {
    for (const wz of [-0.94, 0.94]) {
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.24, 12), wheelMat);
      tire.rotation.x = Math.PI * 0.5;
      tire.position.set(wx, 0.38, wz);
      tire.castShadow = true;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.26, 8), mats.chrome);
      hub.rotation.x = Math.PI * 0.5;
      hub.position.set(wx, 0.38, wz);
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
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.1, 1.38), canopyMat);
  roof.position.set(-0.05, 1.62, 0.04);
  roof.castShadow = true;
  g.add(cab, roof);

  for (const px of [-0.78, 0.68]) {
    for (const pz of [-0.55, 0.66]) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.92, 6), mats.chrome);
      bar.position.set(px, 1.18, pz);
      g.add(bar);
    }
  }

  // Motorcycle frame (-Z side)
  const bikeBody = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.42, 0.34), mats.darkSteel);
  bikeBody.position.set(0.05, 0.64, -0.44);
  const headlight = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
  headlight.position.set(0.95, 0.94, -0.44);
  g.add(bikeBody, headlight);

  // 3 wheels
  for (const [wx, wz] of [[-0.65, -0.44], [0.75, -0.44], [-0.2, 0.72]]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.16, 10), wheelMat);
    wheel.rotation.x = Math.PI * 0.5;
    wheel.position.set(wx, 0.28, wz);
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
  const triMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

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

  function registerVisual(id, rootGroup) {
    const roofMeshes = [];
    const upperMeshes = [];
    const coreMeshes = [];
    const foundationMeshes = [];
    const matEntries = [];
    const clonedForObj = new Map();

    rootGroup.traverse((child) => {
      if (!child.isMesh) return;
      const tier = child.userData.damageTier || 'core';
      if (tier === 'foundation') {
        foundationMeshes.push(child);
        child.userData.noRaycast = true;
      } else {
        child.userData.townObjectId = id;
        child.userData.noRaycast = false;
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
      matEntries,
      roofHidden: false,
      upperHidden: false,
      destroyedApplied: false,
      ruinGroup: null,
      shudderX: 0,
      shudderZ: 0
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
    if (meshGroup) {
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
      const wall = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h - 0.08, p.d), mats.chbMat);
      wall.position.y = (p.h - 0.08) * 0.5;
      wall.castShadow = true;
      wall.receiveShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(p.w + 0.08, 0.1, p.d + 0.08), mats.stonePad);
      cap.position.y = p.h - 0.05;
      pg.add(wall, cap);
    } else if (p.kind === 'bleachers') {
      pg = new THREE.Group();
      pg.position.set(p.x, GROUND_Y, p.z);
      const bleacherMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 });
      for (let tier = 0; tier < 3; tier++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(p.w, 0.48, 0.42), bleacherMat);
        step.position.set(0, 0.24 + tier * 0.46, -0.4 + tier * 0.4);
        step.castShadow = true;
        step.receiveShadow = true;
        pg.add(step);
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
      pg.add(base, shaft);
    }
    if (pg) {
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

  function syncObject(objOrId) {
    const obj = typeof objOrId === 'string'
      ? townState?.byId?.get(objOrId)
      : objOrId;
    if (!obj) return;
    const vis = visualsById.get(obj.id);
    if (!vis) return;

    // Progressive roof & upper-story detachment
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

    // Darken/char materials progressively with fire & structural damage
    const darken = Math.min(0.86, Math.max((obj.charAmount ?? 0) * 0.82, (1 - (obj.integrity ?? 1)) * 0.28));
    for (let i = 0; i < vis.matEntries.length; i++) {
      const me = vis.matEntries[i];
      me.mat.color.setHex(me.baseHex);
      if (darken > 0.01) {
        me.mat.color.lerp(_charColor, me.tier === 'foundation' ? darken * 0.55 : darken);
      }
    }

    if (obj.destroyed) {
      if (!vis.destroyedApplied) {
        vis.destroyedApplied = true;
        for (let i = 0; i < vis.coreMeshes.length; i++) {
          vis.coreMeshes[i].visible = false;
          vis.coreMeshes[i].userData.noRaycast = true;
        }
        for (let i = 0; i < vis.upperMeshes.length; i++) {
          vis.upperMeshes[i].visible = false;
          vis.upperMeshes[i].userData.noRaycast = true;
        }
        for (let i = 0; i < vis.roofMeshes.length; i++) {
          vis.roofMeshes[i].visible = false;
          vis.roofMeshes[i].userData.noRaycast = true;
        }
        // Reset root transform cleanly so foundation pad sits flat
        vis.rootGroup.position.copy(vis.origPos);
        vis.rootGroup.rotation.copy(vis.origRot);

        // Snap overhead utility wires attached to a destroyed pole
        if (obj.category === 'utility_pole' && obj.poleIndex != null) {
          for (let wi = 0; wi < wireSpans.length; wi++) {
            const ws = wireSpans[wi];
            if (ws.poleA === obj.poleIndex || ws.poleB === obj.poleIndex) {
              for (let li = 0; li < ws.lines.length; li++) {
                ws.lines[li].visible = false;
              }
            }
          }
        }

        // Leave atmospheric jagged ruined base / scorched wreckage
        vis.ruinGroup = buildRuinRemnant(obj);
        ruinsGroup.add(vis.ruinGroup);
      }
      return;
    }

    // Progressive structural lean / sag & impact shudder before collapse
    const dmg = 1 - (obj.integrity ?? 1);
    const leanSign = (obj.x >= 0 ? 1 : -1);
    const lean = dmg > 0.15 ? (dmg - 0.15) * 0.095 : 0;
    const hitShake = (obj.hitFlash ?? 0) * 0.055;
    vis.rootGroup.rotation.set(
      vis.origRot.x + lean * 0.55 + (hitShake > 0.002 ? (Math.random() - 0.5) * hitShake : 0),
      vis.origRot.y,
      vis.origRot.z + lean * leanSign + (hitShake > 0.002 ? (Math.random() - 0.5) * hitShake : 0)
    );
    vis.rootGroup.position.set(
      vis.origPos.x + vis.shudderX + (hitShake > 0.002 ? (Math.random() - 0.5) * hitShake : 0),
      vis.origPos.y - dmg * (obj.category === 'building' ? 0.08 : 0.04),
      vis.origPos.z + vis.shudderZ + (hitShake > 0.002 ? (Math.random() - 0.5) * hitShake : 0)
    );
  }

  function syncAll() {
    if (!townState) return;
    for (let i = 0; i < townState.objects.length; i++) {
      syncObject(townState.objects[i]);
    }
  }

  function applyWindShudder(id, shakeAmt) {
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
      if (obj.destroyed) continue;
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
      if (!obj.destroyed) {
        syncObject(obj);
      }
    }
  }

  return {
    group,
    visualsById,
    syncObject,
    syncAll,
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
