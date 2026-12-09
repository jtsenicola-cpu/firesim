import * as THREE from 'three';
import { applySurfacePhysicsShader, createCeilingSmokeLayerMaterial } from './engine/shaders.js';
import {
  createWoodTextures,
  createPlasterTextures,
  createFabricTexture,
  createModernRugTexture,
  createCardboardTexture,
  createBrushedMetalTexture,
  createBrushedMetalBumpMap,
  createModernArtTexture,
  createFoliageTexture,
  createLeatherTexture,
  createLeatherBumpMap
} from './engine/textures.js';

import {
  HOUSE_WIDTH,
  HOUSE_DEPTH,
  HOUSE_SPACING,
  HOUSE_CONFIGS,
  computeHouseBounds
} from './neighborhood.js';

export { HOUSE_WIDTH, HOUSE_DEPTH, HOUSE_SPACING, HOUSE_CONFIGS };
export const FLOOR_HEIGHT = 2.8;
export const NUM_FLOORS = 3;

let sharedTextures = null;
function getSharedTextures() {
  if (!sharedTextures) {
    sharedTextures = {
      woodTex: createWoodTextures('oak', [3, 2]),
      walnutTex: createWoodTextures('walnut', [2, 1]),
      birchTex: createWoodTextures('birch', [1, 1]),
      cardboardTex: createCardboardTexture(),
      metalTex: createBrushedMetalTexture('#334155', [2, 2]),
      metalBump: createBrushedMetalBumpMap([2, 2]),
      plasterTex: createPlasterTextures(),
      fabricTex: createFabricTexture('#475569', [4, 4]),
      rugTex: createModernRugTexture(),
      foliageTex: createFoliageTexture(),
      leatherTex: createLeatherTexture('#7f1d1d', [2, 2]),
      leatherBump: createLeatherBumpMap([2, 2])
    };
  }
  return sharedTextures;
}

let sharedGlassMat = null;
function getSharedGlassMaterial() {
  if (!sharedGlassMat) {
    sharedGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.30,
      roughness: 0.04,
      metalness: 0.0,
      ior: 1.5,
      reflectivity: 0.92,
      envMapIntensity: 1.35,
      depthWrite: false,
      side: THREE.DoubleSide
    });
  }
  return sharedGlassMat;
}

let sharedHandleMat = null;
function getSharedHandleMaterial() {
  if (!sharedHandleMat) {
    sharedHandleMat = new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      roughness: 0.26,
      metalness: 0.85
    });
  }
  return sharedHandleMat;
}

/**
 * Lightweight self-contained BufferGeometry merger for static transformed box/primitive pieces
 * sharing one material. Cuts hundreds of draw calls without requiring external addon imports.
 */
function mergeBoxPieces(pieces) {
  let totalVerts = 0;
  let totalIndices = 0;
  const prepared = [];

  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    const g = p.geom || new THREE.BoxGeometry(p.w, p.h, p.d);
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    const idx = g.index;
    const vCount = pos.count;
    const iCount = idx ? idx.count : vCount;
    prepared.push({ g, pos, norm, uv, idx, vCount, iCount, x: p.x || 0, y: p.y || 0, z: p.z || 0, ownsGeom: !p.geom });
    totalVerts += vCount;
    totalIndices += iCount;
  }

  const outPos = new Float32Array(totalVerts * 3);
  const outNorm = new Float32Array(totalVerts * 3);
  const outUv = new Float32Array(totalVerts * 2);
  const outIndex = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vOff = 0;
  let iOff = 0;
  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i];
    const pa = item.pos.array;
    const na = item.norm.array;
    const ua = item.uv.array;
    for (let v = 0; v < item.vCount; v++) {
      const s3 = v * 3;
      const d3 = (vOff + v) * 3;
      outPos[d3] = pa[s3] + item.x;
      outPos[d3 + 1] = pa[s3 + 1] + item.y;
      outPos[d3 + 2] = pa[s3 + 2] + item.z;
      outNorm[d3] = na[s3];
      outNorm[d3 + 1] = na[s3 + 1];
      outNorm[d3 + 2] = na[s3 + 2];
      const s2 = v * 2;
      const d2 = (vOff + v) * 2;
      outUv[d2] = ua[s2];
      outUv[d2 + 1] = ua[s2 + 1];
    }
    if (item.idx) {
      const ia = item.idx.array;
      for (let k = 0; k < item.iCount; k++) {
        outIndex[iOff + k] = ia[k] + vOff;
      }
    } else {
      for (let k = 0; k < item.iCount; k++) {
        outIndex[iOff + k] = k + vOff;
      }
    }
    vOff += item.vCount;
    iOff += item.iCount;
    if (item.ownsGeom) item.g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  merged.setIndex(new THREE.BufferAttribute(outIndex, 1));
  return merged;
}

export function buildNeighborhood(scene, configs = HOUSE_CONFIGS) {
  let nextBlockId = 0;
  return configs.map((cfg, idx) => {
    const built = buildBuilding(scene, {
      ...cfg,
      houseIndex: cfg.index ?? idx,
      startBlockId: nextBlockId
    });
    nextBlockId = built.nextBlockId;
    return {
      index: cfg.index ?? idx,
      name: cfg.name ?? `House ${idx + 1}`,
      style: cfg.style ?? 'Townhouse',
      offsetX: cfg.offsetX ?? 0,
      offsetZ: cfg.offsetZ ?? 0,
      bounds: computeHouseBounds(cfg.offsetX ?? 0, cfg.offsetZ ?? 0),
      ...built
    };
  });
}

export function buildBuilding(scene, options = {}) {
  const houseIndex = options.houseIndex ?? 0;
  const offsetX = options.offsetX ?? 0;
  const offsetZ = options.offsetZ ?? 0;
  const variant = options.variant ?? 0;
  const theme = {
    wallTint: options.wallTint ?? 0xffffff,
    wallRubbleColor: options.wallRubbleColor ?? 0xd1d6de,
    slabTint: options.slabTint ?? 0xffffff,
    roofColor: options.roofColor ?? 0x1e293b,
    trimColor: options.trimColor ?? 0xf8fafc,
    sofaTint: options.sofaTint ?? 0xffffff,
    rugTint: options.rugTint ?? 0xffffff,
    bedTint: options.bedTint ?? 0xffffff,
    beanbagTint: options.beanbagTint ?? 0xd97757,
    bagTint: options.bagTint ?? 0xffffff,
    artAccentA: options.artAccentA ?? '#0284c7',
    artAccentB: options.artAccentB ?? '#f97316',
    roofFeature: options.roofFeature ?? 'none'
  };
  const ctx = { houseIndex, offsetX, offsetZ, theme };
  const wx = (x) => x + offsetX;
  const wz = (z) => z + offsetZ;

  const flammables = [];
  const floorSurfaces = [];
  const windows = [];
  const smokeLayers = [];
  const structuralBlocks = [];
  const floorTrims = [];
  const floorMainSlabBlocks = [];
  const floorLandingBlocks = [];
  let blockId = options.startBlockId ?? 0;

  const { woodTex, walnutTex, birchTex, cardboardTex, metalTex, metalBump, plasterTex } = getSharedTextures();
  const doorWoodMat = new THREE.MeshStandardMaterial({
    color: 0x5c3a21,
    map: walnutTex.map,
    bumpMap: walnutTex.bumpMap,
    bumpScale: 0.015,
    roughness: 0.56
  });
  const doorUniforms = applySurfacePhysicsShader(doorWoodMat, {
    floorBaseY: 0,
    ceilingHeight: FLOOR_HEIGHT,
    offsetX,
    offsetZ,
    surfaceType: 1
  });
  floorSurfaces.push({ houseIndex, floor: 0, uniforms: doorUniforms, isFloorSlab: false });

  for (let f = 0; f < NUM_FLOORS; f++) {
    const baseY = f * FLOOR_HEIGHT;

    const trimMat = new THREE.MeshStandardMaterial({ color: theme.trimColor, roughness: 0.45 });
    const trimUniforms = applySurfacePhysicsShader(trimMat, {
      floorBaseY: baseY,
      ceilingHeight: FLOOR_HEIGHT,
      offsetX,
      offsetZ,
      surfaceType: 1
    });
    floorSurfaces.push({ houseIndex, floor: f, uniforms: trimUniforms, isFloorSlab: false });

    const createSlabMat = () => {
      const mat = new THREE.MeshStandardMaterial({
        color: theme.slabTint,
        map: woodTex.map,
        bumpMap: woodTex.bumpMap,
        bumpScale: 0.018,
        roughness: 0.58
      });
      const uniforms = applySurfacePhysicsShader(mat, {
        floorBaseY: baseY,
        ceilingHeight: FLOOR_HEIGHT,
        offsetX,
        offsetZ,
        surfaceType: 1
      });
      floorSurfaces.push({ houseIndex, floor: f, uniforms, isFloorSlab: true });
      return { mat, uniforms };
    };

    const createWallMat = () => {
      const mat = new THREE.MeshStandardMaterial({
        color: theme.wallTint,
        map: plasterTex.map,
        bumpMap: plasterTex.bumpMap,
        bumpScale: 0.014,
        roughness: 0.84
      });
      const uniforms = applySurfacePhysicsShader(mat, {
        floorBaseY: baseY,
        ceilingHeight: FLOOR_HEIGHT,
        offsetX,
        offsetZ,
        surfaceType: 0
      });
      floorSurfaces.push({ houseIndex, floor: f, uniforms, isFloorSlab: false });
      return { mat, uniforms };
    };

    // 1. Hardwood floor slab with stairwell cutout on right (local x: 2.2 to 3.9, z: -2.2 to 0.6)
    const mainSlabMatObj = createSlabMat();
    const mainSlab = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.18, 5.8), mainSlabMatObj.mat);
    mainSlab.position.set(wx(-1.0), baseY - 0.09, wz(0));
    mainSlab.castShadow = true;
    mainSlab.receiveShadow = true;
    scene.add(mainSlab);
    let slabBlock = null;
    if (f > 0) {
      slabBlock = {
        id: blockId++, houseIndex, floor: f, isLoadBearing: false, isSlab: true,
        materialType: 'timber_slab',
        width: 6.2, height: 0.18, depth: 5.8,
        localX: -1.0, localZ: 0,
        integrity: 1.0, stress: 0, destroyed: false, mesh: mainSlab,
        uniforms: mainSlabMatObj.uniforms,
        origPos: mainSlab.position.clone(), color: 0x7c5332
      };
      mainSlab.userData.structuralBlock = slabBlock;
      structuralBlocks.push(slabBlock);
    }
    floorMainSlabBlocks[f] = slabBlock;

    const frontLandingMatObj = f > 0 ? createSlabMat() : mainSlabMatObj;
    const frontLanding = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.18, 2.3), frontLandingMatObj.mat);
    frontLanding.position.set(wx(3.1), baseY - 0.09, wz(1.75));
    frontLanding.castShadow = true;
    frontLanding.receiveShadow = true;
    scene.add(frontLanding);
    let landBlock = null;
    if (f > 0) {
      landBlock = {
        id: blockId++, houseIndex, floor: f, isLoadBearing: false, isSlab: true,
        materialType: 'timber_slab',
        width: 2.0, height: 0.18, depth: 2.3,
        localX: 3.1, localZ: 1.75,
        integrity: 1.0, stress: 0, destroyed: false, mesh: frontLanding,
        uniforms: frontLandingMatObj.uniforms,
        origPos: frontLanding.position.clone(), color: 0x7c5332
      };
      frontLanding.userData.structuralBlock = landBlock;
      structuralBlocks.push(landBlock);
    }
    floorLandingBlocks[f] = landBlock;

    if (f === 0) {
      // Solid ground under stairwell
      const stairBase = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.18, 3.5), mainSlabMatObj.mat);
      stairBase.position.set(wx(3.1), baseY - 0.09, wz(-1.15));
      stairBase.receiveShadow = true;
      scene.add(stairBase);

      // Architectural front entry porch step outside entry door
      const porchStep = new THREE.Mesh(
        new THREE.BoxGeometry(1.42, 0.14, 0.56),
        trimMat
      );
      porchStep.position.set(wx(3.075), baseY - 0.11, wz(3.18));
      porchStep.receiveShadow = true;
      porchStep.userData.noRaycast = true;
      scene.add(porchStep);
    } else {
      // Flammable wooden staircase flights + handrail connecting floor f-1 to floor f
      const lowerSupports = [floorMainSlabBlocks[f - 1], floorLandingBlocks[f - 1]].filter(Boolean);
      if (f > 1 && landBlock) lowerSupports.push(landBlock);
      const stairSegments = addStaircase(
        scene,
        wx(3.0),
        baseY - FLOOR_HEIGHT,
        wz(-0.8),
        FLOOR_HEIGHT,
        f - 1,
        walnutTex,
        lowerSupports,
        landBlock,
        ctx
      );
      flammables.push(...stairSegments);
    }

    // 2. Textured Plaster 4-Sided Walls + Merged Per-Panel Baseboards
    // Modular destructible load-bearing bays on all 4 sides:
    // Back (4 bays), Right (3 bays), Front (4 bays), Left (3 bays) = 14 panels per floor
    const backSegments = [
      { x: -3.075, w: 2.05 },
      { x: -1.025, w: 2.05, opening: { width: 1.48, height: 1.24, centerY: 1.45, type: 'window' } },
      { x: 1.025, w: 2.05 },
      { x: 3.075, w: 2.05 }
    ];
    const frontSegments = [
      { x: -3.075, w: 2.05 },
      { x: -1.025, w: 2.05, opening: { width: 1.48, height: 1.24, centerY: 1.45, type: 'window' } },
      { x: 1.025, w: 2.05, opening: { width: 1.48, height: 1.24, centerY: 1.45, type: 'window' } },
      f === 0
        ? { x: 3.075, w: 2.05, opening: { width: 1.04, height: 2.16, centerY: 1.08, type: 'door' } }
        : { x: 3.075, w: 2.05 }
    ];
    const sideSegments = [
      { z: -1.93, d: 1.93 },
      { z: 0.0, d: 1.93, opening: { width: 1.32, height: 1.24, centerY: 1.45, type: 'window' } },
      { z: 1.93, d: 1.93 }
    ];

    const floorBackPanels = [];
    const thisFloorTrims = [];

    const addWallPanel = ({ wallSide, localX, localZ, span, isXAligned, opening = null }) => {
      const thickness = 0.16;
      const wallMatObj = createWallMat();
      const width = isXAligned ? span : thickness;
      const depth = isXAligned ? thickness : span;
      const panelPos = new THREE.Vector3(wx(localX), baseY + FLOOR_HEIGHT / 2, wz(localZ));

      let panelGeom;
      if (!opening) {
        panelGeom = new THREE.BoxGeometry(width, FLOOR_HEIGHT, depth);
      } else {
        const halfH = FLOOR_HEIGHT / 2;
        const openBottom = Math.max(0, opening.centerY - opening.height / 2);
        const openTop = Math.min(FLOOR_HEIGHT, opening.centerY + opening.height / 2);
        const sillH = openBottom;
        const lintelH = Math.max(0.08, FLOOR_HEIGHT - openTop);
        const jambSpan = Math.max(0.08, (span - opening.width) / 2);
        const jambH = openTop - openBottom;
        const jambOffset = opening.width / 2 + jambSpan / 2;
        const jambCenterY = (openBottom + openTop) / 2 - halfH;

        const pieces = [];
        if (sillH > 0.02) {
          pieces.push({ x: 0, y: -halfH + sillH / 2, z: 0, w: width, h: sillH, d: depth });
        }
        if (lintelH > 0.02) {
          pieces.push({ x: 0, y: halfH - lintelH / 2, z: 0, w: width, h: lintelH, d: depth });
        }
        for (const sideSign of [-1, 1]) {
          if (isXAligned) {
            pieces.push({ x: sideSign * jambOffset, y: jambCenterY, z: 0, w: jambSpan, h: jambH, d: thickness });
          } else {
            pieces.push({ x: 0, y: jambCenterY, z: sideSign * jambOffset, w: thickness, h: jambH, d: jambSpan });
          }
        }
        panelGeom = mergeBoxPieces(pieces);
      }

      const panel = new THREE.Mesh(panelGeom, wallMatObj.mat);
      panel.position.copy(panelPos);
      panel.castShadow = true;
      panel.receiveShadow = true;

      // Interior baseboard + exterior architectural depth trim (plinth, floor cornice, window sills/lintels, door awning)
      // All merged per panel into 1 draw call so destruction & shadows stay fast and cohesive!
      const trimInward = wallSide === 'back' ? 0.10 : (wallSide === 'front' ? -0.10 : (wallSide === 'right' ? -0.10 : 0.10));
      const trimOutward = -trimInward;
      const trimPieces = [];
      const pushTrimPiece = (trimSpan, offsetAlong = 0) => {
        if (isXAligned) {
          trimPieces.push({ x: offsetAlong, y: -FLOOR_HEIGHT / 2 + 0.07, z: trimInward, w: trimSpan, h: 0.14, d: 0.04 });
          // Ground-floor exterior concrete plinth baseboard
          if (f === 0) {
            trimPieces.push({ x: offsetAlong, y: -FLOOR_HEIGHT / 2 + 0.13, z: trimOutward * 1.05, w: trimSpan + 0.02, h: 0.26, d: 0.07 });
          }
        } else {
          trimPieces.push({ x: trimInward, y: -FLOOR_HEIGHT / 2 + 0.07, z: offsetAlong, w: 0.04, h: 0.14, d: trimSpan });
          if (f === 0) {
            trimPieces.push({ x: trimOutward * 1.05, y: -FLOOR_HEIGHT / 2 + 0.13, z: offsetAlong, w: 0.07, h: 0.26, d: trimSpan + 0.02 });
          }
        }
      };

      // Exterior horizontal floor-line cornice band along the top of every wall panel
      if (isXAligned) {
        trimPieces.push({ x: 0, y: FLOOR_HEIGHT / 2 - 0.06, z: trimOutward * 1.1, w: span + 0.04, h: 0.11, d: 0.08 });
      } else {
        trimPieces.push({ x: trimOutward * 1.1, y: FLOOR_HEIGHT / 2 - 0.06, z: 0, w: 0.08, h: 0.11, d: span + 0.04 });
      }

      // Exterior 3D window sills + lintel drip-caps, or protruding entry rain awning over front door
      if (opening) {
        const opY = opening.centerY - FLOOR_HEIGHT / 2;
        if (opening.isDoor) {
          const awningY = Math.min(FLOOR_HEIGHT / 2 - 0.14, opY + opening.height / 2 + 0.10);
          if (isXAligned) {
            trimPieces.push({ x: 0, y: awningY, z: trimOutward * 3.1, w: opening.width + 0.42, h: 0.10, d: 0.56 });
          } else {
            trimPieces.push({ x: trimOutward * 3.1, y: awningY, z: 0, w: 0.56, h: 0.10, d: opening.width + 0.42 });
          }
        } else {
          const sillY = opY - opening.height / 2 - 0.045;
          const lintelY = opY + opening.height / 2 + 0.055;
          if (isXAligned) {
            trimPieces.push({ x: 0, y: sillY, z: trimOutward * 1.25, w: opening.width + 0.18, h: 0.08, d: 0.14 });
            trimPieces.push({ x: 0, y: lintelY, z: trimOutward * 1.2, w: opening.width + 0.22, h: 0.10, d: 0.12 });
          } else {
            trimPieces.push({ x: trimOutward * 1.25, y: sillY, z: 0, w: 0.14, h: 0.08, d: opening.width + 0.18 });
            trimPieces.push({ x: trimOutward * 1.2, y: lintelY, z: 0, w: 0.12, h: 0.10, d: opening.width + 0.22 });
          }
        }
      }

      if (opening && opening.centerY - opening.height / 2 <= 0.16) {
        const jambSpan = Math.max(0.08, (span - opening.width) / 2);
        const jambOffset = opening.width / 2 + jambSpan / 2;
        pushTrimPiece(jambSpan, -jambOffset);
        pushTrimPiece(jambSpan, jambOffset);
      } else {
        pushTrimPiece(span, 0);
      }
      const trimGeom = trimPieces.length === 1
        ? new THREE.BoxGeometry(trimPieces[0].w, trimPieces[0].h, trimPieces[0].d)
        : mergeBoxPieces(trimPieces);
      const trim = new THREE.Mesh(trimGeom, trimMat);
      if (trimPieces.length === 1) {
        trim.position.set(trimPieces[0].x, trimPieces[0].y, trimPieces[0].z);
      }
      trim.castShadow = true;
      trim.receiveShadow = true;
      trim.userData.noRaycast = true;
      trim.userData.isTrim = true;
      panel.add(trim);
      thisFloorTrims.push(trim);

      scene.add(panel);
      const b = {
        id: blockId++, houseIndex, floor: f, isLoadBearing: true, isSlab: false,
        wallSide,
        materialType: 'plaster_masonry',
        width, height: FLOOR_HEIGHT, depth,
        localX, localZ,
        integrity: 1.0, stress: 0, destroyed: false, mesh: panel,
        uniforms: wallMatObj.uniforms,
        origPos: panel.position.clone(), color: theme.wallRubbleColor
      };
      panel.userData.structuralBlock = b;
      structuralBlocks.push(b);

      // Fit real window or glazed entry door inside panel opening
      if (opening) {
        const outwardDir = wallSide === 'back'
          ? { x: 0, y: 0.15, z: -1 }
          : (wallSide === 'front'
            ? { x: 0, y: 0.15, z: 1 }
            : (wallSide === 'right' ? { x: 1, y: 0.15, z: 0 } : { x: -1, y: 0.15, z: 0 }));
        const rotationY = isXAligned ? 0 : Math.PI / 2;
        const winObj = opening.type === 'door'
          ? createEntryDoor(scene, wx(localX), baseY + opening.centerY, wz(localZ), f, houseIndex, {
              width: opening.width,
              height: opening.height,
              rotationY,
              wallSide,
              outwardDir,
              frameMat: trimMat,
              doorMat: doorWoodMat
            })
          : createWindow(scene, wx(localX), baseY + opening.centerY, wz(localZ), f, houseIndex, {
              width: opening.width,
              height: opening.height,
              rotationY,
              wallSide,
              outwardDir,
              frameMat: trimMat
            });
        winObj.supportBlock = b;
        winObj.fallen = false;
        winObj.vy = 0;
        windows.push(winObj);
      }

      return b;
    };

    for (const seg of backSegments) {
      const b = addWallPanel({
        wallSide: 'back',
        localX: seg.x,
        localZ: -2.85,
        span: seg.w - 0.03,
        isXAligned: true,
        opening: seg.opening ?? null
      });
      floorBackPanels.push(b);
    }

    for (const seg of sideSegments) {
      addWallPanel({
        wallSide: 'right',
        localX: 4.05,
        localZ: seg.z,
        span: seg.d - 0.03,
        isXAligned: false,
        opening: seg.opening ?? null
      });
    }

    for (const seg of frontSegments) {
      addWallPanel({
        wallSide: 'front',
        localX: seg.x,
        localZ: 2.85,
        span: seg.w - 0.03,
        isXAligned: true,
        opening: seg.opening ?? null
      });
    }

    for (const seg of sideSegments) {
      addWallPanel({
        wallSide: 'left',
        localX: -4.05,
        localZ: seg.z,
        span: seg.d - 0.03,
        isXAligned: false,
        opening: seg.opening ?? null
      });
    }
    floorTrims.push(thisFloorTrims);

    // Descending Volumetric FBM Ceiling Smoke Layer per floor
    const smokeLayerMat = createCeilingSmokeLayerMaterial(f * 2.17 + houseIndex * 5.31);
    const smokeLayer = new THREE.Mesh(new THREE.BoxGeometry(8.0, 0.55, 5.5), smokeLayerMat);
    smokeLayer.position.set(wx(0), baseY + FLOOR_HEIGHT - 0.35, wz(0));
    smokeLayer.userData.noRaycast = true;
    smokeLayer.visible = false;
    scene.add(smokeLayer);
    smokeLayers.push({ houseIndex, floor: f, baseY, mesh: smokeLayer, mat: smokeLayerMat });

    // 4. Lived-In Multi-Part Furniture & Everyday Props — per-house layout & color variations
    const deskTex = variant === 2 ? birchTex : walnutTex;
    if (f === 0) {
      const sofaX = variant === 1 ? -1.4 : (variant === 2 ? -2.0 : -1.7);
      const sofaZ = variant === 2 ? -0.35 : (variant === 3 ? 0.55 : 0.3);
      const tableX = sofaX;
      const tableZ = variant === 2 ? 0.95 : (variant === 3 ? 1.75 : 1.55);
      const rugZ = (sofaZ + tableZ) * 0.5 + 0.08;

      const sofa = createDetailedSofa(scene, wx(sofaX), baseY, wz(sofaZ), f, ctx);
      const table = createDetailedCoffeeTable(scene, wx(tableX), baseY, wz(tableZ), f, ctx);
      const rug = createRug(scene, wx(sofaX), baseY, wz(rugZ), f, '#e2e8f0', 'Woven Rug', ctx);
      const bookStack = createSupportedProp(scene, wx(tableX), baseY + 0.46, wz(tableZ), f, table, {
        name: 'Magazines', color: 0xfef08a, size: [0.38, 0.06, 0.28], density: 0.42,
        materialType: 'cardboard', ignitionTemp: 215, burnRate: 1.45, heatYield: 0.9, absorbency: 0.55,
        castShadow: false
      }, ctx);
      const coffeeMug = createCoffeeMug(scene, wx(tableX + 0.42), baseY + 0.46, wz(tableZ - 0.07), f, table, ctx);
      const bookshelf = createBookshelf(scene, wx(variant === 2 ? -0.45 : -3.3), baseY, wz(variant === 2 ? -2.15 : -1.9), f, deskTex, ctx);
      const plant = createPottedPlant(scene, wx(-3.45), baseY, wz(variant === 1 ? -0.25 : -0.55), f, 1.0, null, ctx);
      const tvStand = createTVStand(scene, wx(-3.35), baseY, wz(variant === 2 ? 1.05 : 1.45), f, deskTex, ctx);
      const tv = createScreenProp(scene, wx(-3.35), baseY + 0.52, wz(variant === 2 ? 1.05 : 1.45), f, tvStand, {
        name: 'Living Room TV', size: [0.09, 0.68, 1.15], screenAxis: 'x', density: 1.8,
        materialType: 'metal', ignitionTemp: 330, burnRate: 0.55, heatYield: 0.75, sootYield: 1.5, shatterType: 'electronics'
      }, ctx);
      const floorLamp = createFloorLamp(scene, wx(variant === 1 ? -2.95 : -0.32), baseY, wz(variant === 1 ? 0.45 : -0.25), f, ctx);
      const consoleTable = createDetailedDesk(scene, wx(0.45), baseY, wz(variant === 3 ? -0.15 : 0.55), f, 'Hall Console', deskTex, ctx);
      const consolePlant = createPottedPlant(scene, wx(0.65), baseY + 0.78, wz(variant === 3 ? -0.15 : 0.55), f, 0.6, consoleTable, ctx);
      const runnerRug = createRunnerRug(scene, wx(1.45), baseY, wz(1.15), f, ctx);
      const entryBoxes = createDetailedCrates(scene, wx(2.75), baseY, wz(0.95), f, 'Entryway Boxes', 0.65, cardboardTex, 0.20, 'cardboard', ctx);
      const wallArt = createWallArt(scene, wx(0.55), baseY + 1.65, wz(-2.74), f, 'Framed Painting', theme.artAccentA, theme.artAccentB, floorBackPanels[2], 0.45, ctx);
      flammables.push(
        sofa, table, rug, bookStack, coffeeMug, bookshelf, plant,
        tvStand, tv, floorLamp, consoleTable, consolePlant, runnerRug, entryBoxes, wallArt
      );
    } else if (f === 1) {
      const bedX = variant === 1 ? -1.65 : (variant === 3 ? -2.05 : -1.9);
      const bedZ = variant === 2 ? 0.35 : -0.7;
      const nightX = variant === 1 ? -3.15 : -3.25;
      const nightZ = variant === 2 ? -0.45 : -1.45;
      const deskX = variant === 2 ? 0.25 : 0.65;

      const bed = createDetailedBed(scene, wx(bedX), baseY, wz(bedZ), f, ctx);
      const bedRug = createRug(scene, wx(bedX), baseY, wz(bedZ + 0.15), f, '#cbd5e1', 'Bedroom Rug', ctx);
      const desk = createDetailedDesk(scene, wx(deskX), baseY, wz(-1.8), f, 'Study Desk', deskTex, ctx);
      const monitor = createScreenProp(scene, wx(deskX), baseY + 0.78, wz(-1.85), f, desk, {
        name: 'PC Monitor', size: [0.65, 0.44, 0.06], screenAxis: 'z', density: 1.9,
        materialType: 'metal', ignitionTemp: 330, burnRate: 0.5, heatYield: 0.7, sootYield: 1.4, shatterType: 'electronics'
      }, ctx);
      const keyboard = createSupportedProp(scene, wx(deskX), baseY + 0.78, wz(-1.55), f, desk, {
        name: 'Keyboard', map: metalTex, bumpMap: metalBump, color: 0x334155, roughness: 0.38, metalness: 0.35, size: [0.42, 0.03, 0.15], density: 0.48,
        materialType: 'metal', ignitionTemp: 280, burnRate: 0.85, heatYield: 0.65, sootYield: 1.35, castShadow: false
      }, ctx);
      const officeChair = createOfficeChair(scene, wx(deskX), baseY, wz(-1.05), f, ctx);
      const nightstand = createNightstand(scene, wx(nightX), baseY, wz(nightZ), f, deskTex, ctx);
      const lamp = createSupportedProp(scene, wx(nightX), baseY + 0.56, wz(nightZ), f, nightstand, {
        name: 'Bedside Lamp', map: getSharedTextures().fabricTex.map, color: 0xfef3c7, roughness: 0.75, size: [0.24, 0.34, 0.24], density: 0.48,
        materialType: 'glass', ignitionTemp: 245, burnRate: 1.1, heatYield: 0.7, shatterType: 'ceramic', castShadow: false
      }, ctx);
      const dresser = createDresser(scene, wx(-3.45), baseY, wz(variant === 2 ? -1.65 : 0.85), f, deskTex, ctx);
      const laundry = createLaundryBasket(scene, wx(-3.05), baseY, wz(1.95), f, ctx);
      const landingBench = createWoodenBench(scene, wx(2.55), baseY, wz(1.85), f, deskTex, ctx);
      const hallShelf = createBookshelf(scene, wx(1.85), baseY, wz(-2.15), f, deskTex, ctx);
      const poster = createWallArt(scene, wx(0.65), baseY + 1.65, wz(-2.74), f, 'Wall Poster', theme.artAccentB, theme.artAccentA, floorBackPanels[2], 0.35, ctx);
      flammables.push(
        bed, bedRug, desk, monitor, keyboard, officeChair, nightstand,
        lamp, dresser, laundry, landingBench, hallShelf, poster
      );
    } else {
      const benchX = variant === 1 ? -2.25 : 0.5;
      const cratesX = variant === 1 ? 0.45 : -1.8;
      const bagX = variant === 2 ? -1.45 : (variant === 3 ? 0.35 : -0.25);
      const bagZ = variant === 2 ? 0.45 : 0.85;

      const workbench = createDetailedDesk(scene, wx(benchX), baseY, wz(-1.8), f, 'Workbench', birchTex, ctx);
      const paintCans = createSolventCans(scene, wx(benchX - 0.2), baseY + 0.78, wz(-1.8), f, workbench, ctx);
      const toolbox = createSupportedProp(scene, wx(benchX + 0.35), baseY + 0.78, wz(-1.78), f, workbench, {
        name: 'Tool Box', map: metalTex, bumpMap: metalBump, color: 0xb91c1c, roughness: 0.32, metalness: 0.58, size: [0.42, 0.22, 0.24], density: 2.6,
        materialType: 'metal', ignitionTemp: 410, burnRate: 0.2, heatYield: 0.25
      }, ctx);
      const crates = createDetailedCrates(scene, wx(cratesX), baseY, wz(-0.8), f, 'Timber Crates', 1.0, birchTex, 0.38, 'wood', ctx);
      const stairLandingCrates = createDetailedCrates(scene, wx(2.65), baseY, wz(1.75), f, 'Attic Boxes', 0.7, cardboardTex, 0.20, 'cardboard', ctx);
      const punchingBag = createPunchingBag(scene, wx(bagX), baseY, wz(bagZ), f, ctx);
      const gymMat = createGymMat(scene, wx(variant === 2 ? -0.35 : -0.95), baseY, wz(1.05), f, ctx);
      const weightBench = createWeightBench(scene, wx(variant === 3 ? -2.25 : -1.75), baseY, wz(1.25), f, ctx);
      const beanbag = createBeanbag(scene, wx(variant === 1 ? 1.15 : 1.55), baseY, wz(variant === 1 ? 1.15 : -1.45), f, ctx);
      flammables.push(
        workbench, paintCans, toolbox, crates, stairLandingCrates,
        punchingBag, gymMat, weightBench, beanbag
      );
    }
  }

  // Roof slab (supported by top floor walls) + subtle per-house architectural parapet & rooftop feature
  const roofMat = new THREE.MeshStandardMaterial({ color: theme.roofColor, roughness: 0.88 });
  const roofUniforms = applySurfacePhysicsShader(roofMat, {
    floorBaseY: NUM_FLOORS * FLOOR_HEIGHT,
    ceilingHeight: FLOOR_HEIGHT,
    offsetX,
    offsetZ,
    surfaceType: 2
  });
  floorSurfaces.push({ houseIndex, floor: NUM_FLOORS - 1, uniforms: roofUniforms, isFloorSlab: false, isRoof: true });
  // Merge roof slab + overhanging cornice eave + perimeter parapet coping into 1 draw call
  const roofGeom = mergeBoxPieces([
    { x: 0, y: 0, z: 0, w: 8.66, h: 0.22, d: 6.26 },
    { x: 0, y: -0.14, z: 0, w: 8.46, h: 0.09, d: 6.06 },
    { x: 0, y: 0.16, z: -3.02, w: 8.70, h: 0.16, d: 0.18 },
    { x: 0, y: 0.16, z: 3.02, w: 8.70, h: 0.16, d: 0.18 },
    { x: -4.24, y: 0.16, z: 0, w: 0.18, h: 0.16, d: 5.88 },
    { x: 4.24, y: 0.16, z: 0, w: 0.18, h: 0.16, d: 5.88 }
  ]);
  const roof = new THREE.Mesh(roofGeom, roofMat);
  roof.position.set(wx(0), NUM_FLOORS * FLOOR_HEIGHT + 0.11, wz(0));
  roof.castShadow = true;
  roof.receiveShadow = true;

  // Exterior wall-mounted AC condenser unit + corner rain downspout (1 merged metal mesh per house)
  const extDetailMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    map: metalTex,
    roughness: 0.56,
    metalness: 0.42
  });
  const totalH = NUM_FLOORS * FLOOR_HEIGHT;
  const acSide = houseIndex % 2 === 0 ? -1 : 1;
  const extDetailGeom = mergeBoxPieces([
    // Vertical rain downspout pipe along front-left corner
    { x: -4.16, y: -totalH * 0.5 - 0.10, z: 2.94, w: 0.10, h: totalH - 0.1, d: 0.10 },
    // Pipe mounting brackets
    { x: -4.12, y: -totalH * 0.22, z: 2.91, w: 0.14, h: 0.05, d: 0.14 },
    { x: -4.12, y: -totalH * 0.58, z: 2.91, w: 0.14, h: 0.05, d: 0.14 },
    { x: -4.12, y: -totalH * 0.86, z: 2.91, w: 0.14, h: 0.05, d: 0.14 },
    // Wall-mounted AC condenser unit on 2nd-floor exterior + steel L-brackets
    { x: acSide * 4.32, y: -FLOOR_HEIGHT * 1.48, z: 1.05, w: 0.36, h: 0.54, d: 0.74 },
    { x: acSide * 4.24, y: -FLOOR_HEIGHT * 1.48 - 0.30, z: 0.78, w: 0.34, h: 0.05, d: 0.05 },
    { x: acSide * 4.24, y: -FLOOR_HEIGHT * 1.48 - 0.30, z: 1.32, w: 0.34, h: 0.05, d: 0.05 }
  ]);
  const extDetailMesh = new THREE.Mesh(extDetailGeom, extDetailMat);
  extDetailMesh.castShadow = true;
  extDetailMesh.receiveShadow = true;
  extDetailMesh.userData.noRaycast = true;
  roof.add(extDetailMesh);

  if (theme.roofFeature === 'chimney') {
    const chimneyMat = new THREE.MeshStandardMaterial({ color: 0x6b3a2e, roughness: 0.92 });
    applySurfacePhysicsShader(chimneyMat, { sharedUniforms: roofUniforms, surfaceType: 2 });
    const chimney = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 1.35, 0.95),
      chimneyMat
    );
    chimney.position.set(2.4, 0.76, -1.65);
    chimney.castShadow = true;
    chimney.userData.noRaycast = true;
    roof.add(chimney);
  } else if (theme.roofFeature === 'skylight') {
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.26, 1.6),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55 })
    );
    frame.position.set(-1.1, 0.22, -0.35);
    frame.userData.noRaycast = true;
    const pane = new THREE.Mesh(
      new THREE.BoxGeometry(2.15, 0.08, 1.35),
      getSharedGlassMaterial()
    );
    pane.position.set(0, 0.14, 0);
    pane.userData.noRaycast = true;
    frame.add(pane);
    roof.add(frame);
  } else if (theme.roofFeature === 'hvac') {
    const unit = new THREE.Mesh(
      new THREE.BoxGeometry(1.35, 0.72, 1.1),
      new THREE.MeshStandardMaterial({ color: 0x64748b, map: metalTex, roughness: 0.45, metalness: 0.5 })
    );
    unit.position.set(-2.3, 0.46, -1.45);
    unit.castShadow = true;
    unit.userData.noRaycast = true;
    roof.add(unit);
  }

  scene.add(roof);
  const roofBlock = {
    id: blockId++, houseIndex, floor: NUM_FLOORS - 1, isLoadBearing: false, isSlab: true, isRoof: true,
    materialType: 'concrete_roof',
    width: 8.35, height: 0.22, depth: 5.95,
    localX: 0, localZ: 0,
    integrity: 1.0, stress: 0, destroyed: false, mesh: roof,
    uniforms: roofUniforms,
    origPos: roof.position.clone(), color: theme.roofColor
  };
  roof.userData.structuralBlock = roofBlock;
  structuralBlocks.push(roofBlock);

  return { flammables, floorSurfaces, windows, smokeLayers, structuralBlocks, floorTrims, nextBlockId: blockId };
}

function addStaircase(scene, x, baseY, zStart, height, lowerFloor, woodTex, lowerSupportBlocks = [], upperSupportBlock = null, ctx = null) {
  const steps = 10;
  const dy = height / steps;
  const dz = 2.4 / steps;
  const lowerGroup = new THREE.Group();
  lowerGroup.position.set(x, baseY, zStart);
  const upperGroup = new THREE.Group();
  upperGroup.position.set(x, baseY + height * 0.5, zStart + 1.2);

  // Merge the 5 stair steps + post per flight into 1 draw call (down from 14 draw calls per staircase!)
  const lowerStepPieces = [];
  const upperStepPieces = [];
  for (let i = 0; i < steps; i++) {
    if (i < 5) {
      lowerStepPieces.push({ x: 0, y: (i + 0.5) * dy, z: i * dz, w: 1.35, h: 0.09, d: dz * 1.18 });
    } else {
      upperStepPieces.push({ x: 0, y: (i - 5 + 0.5) * dy, z: (i - 5) * dz, w: 1.35, h: 0.09, d: dz * 1.18 });
    }
  }
  lowerStepPieces.push({ x: -0.62, y: 0.45, z: 0.1, w: 0.07, h: 0.9, d: 0.07 });
  upperStepPieces.push({ x: -0.62, y: 0.45, z: 1.0, w: 0.07, h: 0.9, d: 0.07 });

  lowerGroup.add(new THREE.Mesh(mergeBoxPieces(lowerStepPieces)));
  upperGroup.add(new THREE.Mesh(mergeBoxPieces(upperStepPieces)));

  const stringerLen = Math.sqrt(1.2 * 1.2 + (height * 0.5) * (height * 0.5));
  const stringerAngle = -Math.atan2(height * 0.5, 1.2);
  const stringerL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, stringerLen));
  stringerL.position.set(-0.65, height * 0.25 - 0.06, 0.55);
  stringerL.rotation.x = stringerAngle;
  const stringerU = stringerL.clone();
  lowerGroup.add(stringerL);
  upperGroup.add(stringerU);

  const lowerNode = makeFlammableNode(scene, lowerGroup, {
    name: `Stairs F${lowerFloor + 1} Lower`,
    floor: lowerFloor,
    map: woodTex.map,
    bumpMap: woodTex.bumpMap,
    roughness: 0.58,
    supportBlocks: lowerSupportBlocks,
    density: 0.72,
    isStructural: true
  }, ctx);
  const upperNode = makeFlammableNode(scene, upperGroup, {
    name: `Stairs F${lowerFloor + 1} Upper`,
    floor: lowerFloor + 1,
    map: woodTex.map,
    bumpMap: woodTex.bumpMap,
    roughness: 0.58,
    supportedBy: lowerNode,
    supportBlock: upperSupportBlock,
    density: 0.72,
    isStructural: true
  }, ctx);
  return [lowerNode, upperNode];
}

function createRunnerRug(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const tex = getSharedTextures().rugTex;
  const matMesh = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.025, 1.05));
  matMesh.position.y = 0.013;
  g.add(matMesh);
  return makeFlammableNode(scene, g, {
    name: 'Hallway Runner', floor, color: ctx?.theme?.rugTint ?? 0xffffff, map: tex, roughness: 0.92, density: 1.3,
    castShadow: false
  }, ctx);
}

function createWoodenBench(scene, x, y, z, floor, woodTex, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.add(new THREE.Mesh(mergeBoxPieces([
    { x: 0, y: 0.44, z: 0, w: 1.15, h: 0.08, d: 0.48 },
    { x: -0.48, y: 0.21, z: 0, w: 0.08, h: 0.42, d: 0.44 },
    { x: 0.48, y: 0.21, z: 0, w: 0.08, h: 0.42, d: 0.44 }
  ])));
  return makeFlammableNode(scene, g, {
    name: 'Landing Bench', floor, map: woodTex.map, bumpMap: woodTex.bumpMap, roughness: 0.56, density: 0.62
  }, ctx);
}

function createWindow(scene, x, y, z, floor, houseIndex = 0, opts = {}) {
  const w = opts.width ?? 1.48;
  const h = opts.height ?? 1.24;
  const frameThick = 0.07;
  const frameDepth = 0.19;
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (opts.rotationY) g.rotation.y = opts.rotationY;

  const frameMat = opts.frameMat ?? new THREE.MeshStandardMaterial({ color: opts.trimColor ?? 0xf8fafc, roughness: 0.42 });
  // Merge all 6 window frame bars + subtle outer sill lip into 1 draw call
  const frameGeom = mergeBoxPieces([
    { x: 0, y: h / 2 - frameThick / 2, z: 0, w: w + 0.04, h: frameThick, d: frameDepth },
    { x: 0, y: -h / 2 + frameThick / 2, z: 0, w: w + 0.10, h: frameThick, d: frameDepth + 0.05 },
    { x: -w / 2 + frameThick / 2, y: 0, z: 0, w: frameThick, h, d: frameDepth },
    { x: w / 2 - frameThick / 2, y: 0, z: 0, w: frameThick, h, d: frameDepth },
    { x: 0, y: 0, z: 0, w: 0.045, h: h - frameThick, d: 0.06 },
    { x: 0, y: h * 0.08, z: 0, w: w - frameThick, h: 0.04, d: 0.06 }
  ]);
  const frameMesh = new THREE.Mesh(frameGeom, frameMat);
  frameMesh.castShadow = true;
  frameMesh.receiveShadow = true;

  const glass = new THREE.Mesh(new THREE.PlaneGeometry(w - frameThick, h - frameThick), getSharedGlassMaterial());
  g.add(frameMesh, glass);
  scene.add(g);

  const winObj = {
    houseIndex,
    floor,
    wallSide: opts.wallSide ?? 'back',
    outwardDir: opts.outwardDir ?? { x: 0, y: 0.15, z: -1 },
    group: g,
    glass,
    broken: false
  };
  frameMesh.userData.windowObj = winObj;
  glass.userData.windowObj = winObj;

  return winObj;
}

function createEntryDoor(scene, x, y, z, floor, houseIndex = 0, opts = {}) {
  const w = opts.width ?? 1.04;
  const h = opts.height ?? 2.16;
  const frameThick = 0.07;
  const frameDepth = 0.20;
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (opts.rotationY) g.rotation.y = opts.rotationY;

  const frameMat = opts.frameMat ?? new THREE.MeshStandardMaterial({ color: opts.trimColor ?? 0xf8fafc, roughness: 0.45 });
  const doorMat = opts.doorMat ?? new THREE.MeshStandardMaterial({
    color: 0x5c3a21,
    map: opts.doorTex?.map ?? null,
    bumpMap: opts.doorTex?.bumpMap ?? null,
    bumpScale: 0.012,
    roughness: 0.58
  });

  // Merged outer door frame (1 draw call)
  const frameGeom = mergeBoxPieces([
    { x: 0, y: h / 2 - frameThick / 2, z: 0, w: w + 0.06, h: frameThick, d: frameDepth },
    { x: -w / 2 + frameThick / 2, y: 0, z: 0, w: frameThick, h, d: frameDepth },
    { x: w / 2 - frameThick / 2, y: 0, z: 0, w: frameThick, h, d: frameDepth }
  ]);
  const frameMesh = new THREE.Mesh(frameGeom, frameMat);
  frameMesh.castShadow = true;
  frameMesh.receiveShadow = true;

  // Merged solid wood door leaf (1 draw call)
  const leafW = w - frameThick * 2;
  const leafH = h - frameThick;
  const leafThick = 0.07;
  const lowerH = leafH * 0.52;
  const upperH = leafH - lowerH;
  const topRailH = 0.14;
  const stileW = 0.12;
  const stileH = upperH - topRailH;
  const stileY = -h / 2 + lowerH + stileH / 2;

  const leafGeom = mergeBoxPieces([
    { x: 0, y: -h / 2 + lowerH / 2, z: 0, w: leafW, h: lowerH, d: leafThick },
    { x: 0, y: h / 2 - frameThick - topRailH / 2, z: 0, w: leafW, h: topRailH, d: leafThick },
    { x: -leafW / 2 + stileW / 2, y: stileY, z: 0, w: stileW, h: stileH, d: leafThick },
    { x: leafW / 2 - stileW / 2, y: stileY, z: 0, w: stileW, h: stileH, d: leafThick }
  ]);
  const leafMesh = new THREE.Mesh(leafGeom, doorMat);
  leafMesh.castShadow = true;
  leafMesh.receiveShadow = true;

  // Merged interior & exterior brass handles (1 draw call)
  const handleGeom = mergeBoxPieces([
    { x: leafW * 0.34, y: -h / 2 + 0.96, z: -0.055, w: 0.11, h: 0.035, d: 0.04 },
    { x: leafW * 0.34, y: -h / 2 + 0.96, z: 0.055, w: 0.11, h: 0.035, d: 0.04 }
  ]);
  const handleMesh = new THREE.Mesh(handleGeom, getSharedHandleMaterial());

  const glassW = Math.max(0.2, leafW - stileW * 2);
  const glassH = Math.max(0.2, stileH);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(glassW, glassH), getSharedGlassMaterial());
  glass.position.set(0, stileY, 0);

  // Hinged door leaf pivot at left jamb so door swings smoothly open & shut on real hinges!
  const doorPivot = new THREE.Group();
  doorPivot.position.set(-leafW * 0.5, 0, 0);
  leafMesh.position.x = leafW * 0.5;
  handleMesh.position.x = leafW * 0.5;
  glass.position.x = leafW * 0.5;
  doorPivot.add(leafMesh, handleMesh, glass);

  g.add(frameMesh, doorPivot);
  scene.add(g);

  const winObj = {
    houseIndex,
    floor,
    isDoor: true,
    wallSide: opts.wallSide ?? 'front',
    outwardDir: opts.outwardDir ?? { x: 0, y: 0.15, z: 1 },
    group: g,
    doorPivot,
    doorAngle: 0,
    doorTargetAngle: 0,
    doorHoldTimer: 0,
    glass,
    broken: false
  };
  frameMesh.userData.windowObj = winObj;
  leafMesh.userData.windowObj = winObj;
  handleMesh.userData.windowObj = winObj;
  glass.userData.windowObj = winObj;

  return winObj;
}

function makeFlammableNode(scene, group, opts, ctx = null) {
  const houseIndex = ctx?.houseIndex ?? opts.houseIndex ?? 0;
  const offsetX = ctx?.offsetX ?? 0;
  const offsetZ = ctx?.offsetZ ?? 0;

  const matOpts = {
    color: opts.color ?? 0xffffff,
    roughness: opts.roughness ?? 0.72,
    metalness: opts.metalness ?? 0.04
  };
  if (opts.map) matOpts.map = opts.map;
  if (opts.bumpMap) {
    matOpts.bumpMap = opts.bumpMap;
    matOpts.bumpScale = opts.bumpScale ?? 0.015;
  }

  const mat = new THREE.MeshStandardMaterial(matOpts);
  const mType = opts.materialType ?? 'wood';
  const furnSurfaceType = (mType === 'fabric' || mType === 'leather' || mType === 'foam' || mType === 'foliage')
    ? 3
    : ((mType === 'metal' || mType === 'ceramic' || mType === 'electronics') ? 2 : 1);
  const uniforms = applySurfacePhysicsShader(mat, {
    floorBaseY: opts.floor * FLOOR_HEIGHT,
    ceilingHeight: FLOOR_HEIGHT,
    offsetX,
    offsetZ,
    isFurniture: true,
    surfaceType: furnSurfaceType
  });

  const item = {
    houseIndex,
    name: opts.name,
    floor: opts.floor,
    baseY: opts.floor * FLOOR_HEIGHT,
    group,
    uniforms,
    temp: 22,
    fuel: 1.0,
    wetness: 0.0,
    burning: false,
    density: opts.density ?? 1.15,
    materialType: opts.materialType ?? 'wood',
    ignitionTemp: opts.ignitionTemp ?? 260,
    burnRate: opts.burnRate ?? 1.0,
    heatYield: opts.heatYield ?? 1.0,
    sootYield: opts.sootYield ?? 1.0,
    absorbency: opts.absorbency ?? 0.15,
    shatterType: opts.shatterType ?? null,
    explosive: Boolean(opts.explosive),
    ruptureTemp: opts.ruptureTemp ?? 310,
    ruptured: false,
    shattered: false,
    integrity: 1.0,
    isStructural: opts.isStructural ?? false,
    supportedBy: opts.supportedBy ?? null,
    supportBlock: opts.supportBlock ?? null,
    supportBlocks: opts.supportBlocks ?? null,
    isHanging: opts.isHanging ?? false,
    swingAngle: 0,
    swingVel: 0,
    swingAngleX: 0,
    swingVelX: 0,
    fallen: false,
    floating: false,
    vx: 0,
    vy: 0,
    vz: 0,
    lastDeformChar: 0,
    deformNormalTick: 0
  };

  const defaultCastShadow = opts.castShadow ?? true;
  const accentMatCache = new Map();

  group.traverse((child) => {
    if (!child.isMesh) return;

    // Adaptive subdivision: only subdivide medium/large deformable boxes moderately (3x3x3 max)
    // instead of 8x8x8 on every tiny leg/book/mug -> >88% triangle reduction!
    if (child.geometry.type === 'BoxGeometry' && child.geometry.parameters) {
      const p = child.geometry.parameters;
      const maxDim = Math.max(p.width, p.height, p.depth);
      const sx = p.width >= 0.8 ? 3 : (p.width >= 0.35 ? 2 : 1);
      const sy = p.height >= 0.6 ? 3 : (p.height >= 0.25 ? 2 : 1);
      const sz = p.depth >= 0.8 ? 3 : (p.depth >= 0.35 ? 2 : 1);
      if (maxDim >= 0.35 && ((p.widthSegments ?? 1) < sx || (p.heightSegments ?? 1) < sy || (p.depthSegments ?? 1) < sz)) {
        child.geometry.dispose();
        child.geometry = new THREE.BoxGeometry(p.width, p.height, p.depth, sx, sy, sz);
      }
    } else if (!child.geometry.userData._unique) {
      child.geometry = child.geometry.clone();
      child.geometry.userData._unique = true;
    }

    child.geometry.userData.origPos = child.geometry.attributes.position.array.slice();

    // Multi-material support: preserve custom accent material while sharing exact same physics uniforms
    if (child.userData.accentMatOpts) {
      const key = child.userData.accentMatKey || JSON.stringify(child.userData.accentMatOpts.color ?? '');
      let accentMat = accentMatCache.get(key);
      if (!accentMat) {
        accentMat = new THREE.MeshStandardMaterial(child.userData.accentMatOpts);
        applySurfacePhysicsShader(accentMat, {
          sharedUniforms: uniforms,
          isFurniture: true
        });
        accentMatCache.set(key, accentMat);
      }
      child.material = accentMat;
    } else {
      child.material = mat;
    }

    child.castShadow = child.userData.castShadow ?? defaultCastShadow;
    child.receiveShadow = true;
    child.userData.flammableItem = item;
  });

  scene.add(group);
  return item;
}

function createSupportedProp(scene, x, y, z, floor, supportNode, opts, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...opts.size));
  mesh.position.y = opts.size[1] / 2;
  g.add(mesh);
  return makeFlammableNode(scene, g, {
    name: opts.name,
    floor,
    color: opts.color ?? 0xffffff,
    map: opts.map,
    bumpMap: opts.bumpMap,
    roughness: opts.roughness ?? 0.5,
    metalness: opts.metalness ?? 0.04,
    density: opts.density,
    materialType: opts.materialType ?? 'wood',
    ignitionTemp: opts.ignitionTemp,
    burnRate: opts.burnRate,
    heatYield: opts.heatYield,
    sootYield: opts.sootYield,
    absorbency: opts.absorbency,
    shatterType: opts.shatterType,
    explosive: opts.explosive,
    ruptureTemp: opts.ruptureTemp,
    supportedBy: supportNode,
    castShadow: opts.castShadow ?? true
  }, ctx);
}

function createCoffeeMug(scene, x, y, z, floor, supportNode, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.042, 0.11, 10));
  body.position.y = 0.055;
  g.add(body);
  return makeFlammableNode(scene, g, {
    name: 'Coffee Mug', floor, color: 0xf8fafc, roughness: 0.25, metalness: 0.02, density: 2.1,
    materialType: 'ceramic', ignitionTemp: 440, burnRate: 0.15, heatYield: 0.15, shatterType: 'ceramic',
    supportedBy: supportNode, castShadow: false
  }, ctx);
}

function createScreenProp(scene, x, y, z, floor, supportNode, opts, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const [sx, sy, sz] = opts.size;
  const { metalTex, metalBump } = getSharedTextures();

  // Metallic frame/bezel + stand
  const frameGeom = mergeBoxPieces([
    { x: 0, y: sy * 0.5 + 0.04, z: 0, w: sx, h: sy, d: sz },
    { x: 0, y: 0.02, z: 0, w: Math.max(0.14, sx * 0.5), h: 0.04, d: Math.max(0.14, sz * 0.5) }
  ]);
  const bezel = new THREE.Mesh(frameGeom);

  // Dark glossy glass screen panel
  const screenW = opts.screenAxis === 'x' ? 0.015 : sx * 0.92;
  const screenD = opts.screenAxis === 'x' ? sz * 0.92 : 0.015;
  const screen = new THREE.Mesh(new THREE.BoxGeometry(screenW, sy * 0.88, screenD));
  screen.position.set(
    opts.screenAxis === 'x' ? sx * 0.5 : 0,
    sy * 0.5 + 0.04,
    opts.screenAxis === 'z' ? sz * 0.5 : 0
  );
  screen.userData.accentMatKey = 'glass-screen';
  screen.userData.accentMatOpts = { color: 0x0b1220, roughness: 0.08, metalness: 0.25 };
  screen.userData.castShadow = false;
  g.add(bezel, screen);

  return makeFlammableNode(scene, g, {
    name: opts.name,
    floor,
    color: 0x1e293b,
    map: metalTex,
    bumpMap: metalBump,
    roughness: 0.34,
    metalness: 0.58,
    density: opts.density,
    materialType: opts.materialType,
    ignitionTemp: opts.ignitionTemp,
    burnRate: opts.burnRate,
    heatYield: opts.heatYield,
    sootYield: opts.sootYield,
    shatterType: opts.shatterType,
    supportedBy: supportNode
  }, ctx);
}

function createSolventCans(scene, x, y, z, floor, supportNode, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const { metalTex, metalBump } = getSharedTextures();

  const can1 = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.26, 10));
  can1.position.set(-0.08, 0.13, 0);
  const can2 = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.22, 10));
  can2.position.set(0.09, 0.11, 0.02);
  const cap1 = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.04, 8));
  cap1.position.set(-0.08, 0.28, 0);
  cap1.userData.accentMatKey = 'can-cap';
  cap1.userData.accentMatOpts = { color: 0xfacc15, roughness: 0.35, metalness: 0.2 };
  cap1.userData.castShadow = false;

  g.add(can1, can2, cap1);
  return makeFlammableNode(scene, g, {
    name: 'Solvent Cans', floor, map: metalTex, bumpMap: metalBump, color: 0xdc2626,
    roughness: 0.30, metalness: 0.58, density: 0.72,
    materialType: 'metal', ignitionTemp: 225, burnRate: 1.6, heatYield: 1.8, sootYield: 1.8,
    explosive: true, ruptureTemp: 305, supportedBy: supportNode
  }, ctx);
}

function createDetailedSofa(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const { fabricTex, walnutTex } = getSharedTextures();

  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.24, 0.96));
  frame.position.y = 0.18;
  const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.16, 0.88));
  c1.position.set(-0.52, 0.36, 0.04);
  const c2 = c1.clone();
  c2.position.x = 0.52;
  const back = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.54, 0.24));
  back.position.set(0, 0.56, -0.36);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.38, 0.96));
  armL.position.set(-1.02, 0.46, 0);
  const armR = armL.clone();
  armR.position.x = 1.02;

  // 4 merged walnut wooden legs (1 draw call + authentic wood material!)
  const legsMesh = new THREE.Mesh(mergeBoxPieces([
    { x: -0.95, y: 0.05, z: -0.38, w: 0.08, h: 0.1, d: 0.08 },
    { x: 0.95, y: 0.05, z: -0.38, w: 0.08, h: 0.1, d: 0.08 },
    { x: -0.95, y: 0.05, z: 0.38, w: 0.08, h: 0.1, d: 0.08 },
    { x: 0.95, y: 0.05, z: 0.38, w: 0.08, h: 0.1, d: 0.08 }
  ]));
  legsMesh.userData.accentMatKey = 'sofa-wood';
  legsMesh.userData.accentMatOpts = { color: 0x5c3d28, map: walnutTex.map, roughness: 0.55 };
  legsMesh.userData.castShadow = false;

  g.add(frame, c1, c2, back, armL, armR, legsMesh);
  return makeFlammableNode(scene, g, {
    name: 'Fabric Sofa', floor, color: ctx?.theme?.sofaTint ?? 0xffffff, map: fabricTex.map, bumpMap: fabricTex.bumpMap, roughness: 0.88, density: 1.25,
    materialType: 'fabric', ignitionTemp: 245, burnRate: 0.95, heatYield: 1.28, sootYield: 1.45, absorbency: 0.35
  }, ctx);
}

function createDetailedCoffeeTable(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const wood = getSharedTextures().walnutTex;
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.07, 0.72));
  top.position.y = 0.42;
  const legs = new THREE.Mesh(mergeBoxPieces([
    { x: -0.58, y: 0.2, z: -0.28, w: 0.07, h: 0.4, d: 0.07 },
    { x: 0.58, y: 0.2, z: -0.28, w: 0.07, h: 0.4, d: 0.07 },
    { x: -0.58, y: 0.2, z: 0.28, w: 0.07, h: 0.4, d: 0.07 },
    { x: 0.58, y: 0.2, z: 0.28, w: 0.07, h: 0.4, d: 0.07 }
  ]));
  g.add(top, legs);
  return makeFlammableNode(scene, g, {
    name: 'Oak Coffee Table', floor, map: wood.map, bumpMap: wood.bumpMap, roughness: 0.48, density: 0.58,
    materialType: 'wood', ignitionTemp: 270, burnRate: 0.8, heatYield: 1.05, absorbency: 0.14, shatterType: 'wood'
  }, ctx);
}

function createRug(scene, x, y, z, floor, _hex = '#e2e8f0', label = 'Woven Rug', ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const tex = getSharedTextures().rugTex;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.02, 1.8));
  mesh.position.y = 0.01;
  g.add(mesh);
  return makeFlammableNode(scene, g, {
    name: label, floor, color: ctx?.theme?.rugTint ?? 0xffffff, map: tex, roughness: 0.92, density: 1.3,
    materialType: 'fabric', ignitionTemp: 230, burnRate: 1.35, heatYield: 1.1, sootYield: 1.3, absorbency: 0.42,
    castShadow: false
  }, ctx);
}

function createBookshelf(scene, x, y, z, floor, woodTex, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);

  // Merge wooden carcass (2 sides + 4 shelves) into 1 draw call (down from 18!)
  const carcassPieces = [
    { x: -0.42, y: 0.875, z: 0, w: 0.06, h: 1.75, d: 0.38 },
    { x: 0.42, y: 0.875, z: 0, w: 0.06, h: 1.75, d: 0.38 }
  ];
  for (let s = 0; s < 4; s++) {
    carcassPieces.push({ x: 0, y: 0.1 + s * 0.52, z: 0, w: 0.84, h: 0.05, d: 0.38 });
  }
  g.add(new THREE.Mesh(mergeBoxPieces(carcassPieces)));

  // Group books into 3 vibrant color batches (3 draw calls total instead of 12 wooden books!)
  const bookBatches = [[], [], []];
  const bookColors = [0x991b1b, 0x1d4ed8, 0x0f766e];
  for (let s = 0; s < 3; s++) {
    for (let b = 0; b < 4; b++) {
      const bh = 0.24 + (b % 2) * 0.07;
      bookBatches[(s + b) % 3].push({
        x: -0.26 + b * 0.15,
        y: 0.125 + s * 0.52 + bh / 2,
        z: 0.02,
        w: 0.11,
        h: bh,
        d: 0.24
      });
    }
  }
  for (let c = 0; c < 3; c++) {
    const bookMesh = new THREE.Mesh(mergeBoxPieces(bookBatches[c]));
    bookMesh.userData.accentMatKey = `book-${c}`;
    bookMesh.userData.accentMatOpts = { color: bookColors[c], roughness: 0.78 };
    bookMesh.userData.castShadow = false;
    g.add(bookMesh);
  }

  const tex = woodTex ?? getSharedTextures().walnutTex;
  return makeFlammableNode(scene, g, {
    name: 'Bookshelf', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.56, density: 1.35,
    materialType: 'wood', ignitionTemp: 255, burnRate: 0.88, heatYield: 1.25, absorbency: 0.2, shatterType: 'wood'
  }, ctx);
}

function createDetailedBed(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const { fabricTex, walnutTex } = getSharedTextures();

  // Wooden frame + headboard (merged, 1 draw call)
  const woodFrame = new THREE.Mesh(mergeBoxPieces([
    { x: 0, y: 0.16, z: 0, w: 1.86, h: 0.22, d: 2.16 },
    { x: 0, y: 0.48, z: -1.04, w: 1.9, h: 0.92, d: 0.12 }
  ]));
  woodFrame.userData.accentMatKey = 'bed-wood';
  woodFrame.userData.accentMatOpts = { map: walnutTex.map, bumpMap: walnutTex.bumpMap, bumpScale: 0.014, roughness: 0.55 };

  // Tinted duvet/mattress
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.24, 2.04));
  mattress.position.y = 0.38;

  // Crisp off-white pillows (merged, 1 draw call)
  const pillows = new THREE.Mesh(mergeBoxPieces([
    { x: -0.42, y: 0.54, z: -0.72, w: 0.65, h: 0.12, d: 0.42 },
    { x: 0.42, y: 0.54, z: -0.72, w: 0.65, h: 0.12, d: 0.42 }
  ]));
  pillows.userData.accentMatKey = 'bed-pillows';
  pillows.userData.accentMatOpts = { color: 0xf8fafc, map: fabricTex.map, roughness: 0.92 };
  pillows.userData.castShadow = false;

  g.add(woodFrame, mattress, pillows);
  return makeFlammableNode(scene, g, {
    name: 'Queen Bed', floor, color: ctx?.theme?.bedTint ?? 0xffffff, map: fabricTex.map, bumpMap: fabricTex.bumpMap, roughness: 0.88, density: 1.25,
    materialType: 'fabric', ignitionTemp: 240, burnRate: 0.95, heatYield: 1.35, sootYield: 1.5, absorbency: 0.38
  }, ctx);
}

function createDetailedDesk(scene, x, y, z, floor, label = 'Study Desk', woodTex, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.07, 0.78));
  top.position.y = 0.74;
  const legs = new THREE.Mesh(mergeBoxPieces([
    { x: -0.68, y: 0.36, z: -0.3, w: 0.07, h: 0.72, d: 0.07 },
    { x: 0.68, y: 0.36, z: -0.3, w: 0.07, h: 0.72, d: 0.07 },
    { x: -0.68, y: 0.36, z: 0.3, w: 0.07, h: 0.72, d: 0.07 },
    { x: 0.68, y: 0.36, z: 0.3, w: 0.07, h: 0.72, d: 0.07 }
  ]));
  g.add(top, legs);
  const tex = woodTex ?? getSharedTextures().walnutTex;
  return makeFlammableNode(scene, g, {
    name: label, floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.5, density: 1.18,
    materialType: 'wood', ignitionTemp: 275, burnRate: 0.75, heatYield: 1.05, absorbency: 0.12, shatterType: 'wood'
  }, ctx);
}

function createNightstand(scene, x, y, z, floor, woodTex, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.54, 0.46));
  body.position.y = 0.28;
  const pulls = new THREE.Mesh(mergeBoxPieces([
    { x: 0, y: 0.40, z: 0.24, w: 0.12, h: 0.025, d: 0.025 },
    { x: 0, y: 0.18, z: 0.24, w: 0.12, h: 0.025, d: 0.025 }
  ]));
  pulls.userData.accentMatKey = 'brass-pulls';
  pulls.userData.accentMatOpts = { color: 0xd4af37, roughness: 0.28, metalness: 0.85 };
  pulls.userData.castShadow = false;
  g.add(body, pulls);
  const tex = woodTex ?? getSharedTextures().walnutTex;
  return makeFlammableNode(scene, g, {
    name: 'Nightstand', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.55, density: 0.62,
    materialType: 'wood', ignitionTemp: 270, burnRate: 0.85, absorbency: 0.14, shatterType: 'wood'
  }, ctx);
}

function createDetailedCrates(scene, x, y, z, floor, label = 'Timber Crates', scale = 1.0, customTex = null, density = 0.38, materialType = 'wood', ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.scale.setScalar(scale);
  const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.92, 0.92));
  c1.position.set(0, 0.46, 0);
  const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.72, 0.72));
  c2.position.set(0.88, 0.36, 0.22);
  const c3 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55));
  c3.position.set(0.1, 1.19, -0.05);
  g.add(c1, c2, c3);
  const tex = customTex ?? getSharedTextures().birchTex;
  const isCardboard = materialType === 'cardboard';
  return makeFlammableNode(scene, g, {
    name: label,
    floor,
    map: tex.map ?? tex,
    bumpMap: tex.bumpMap,
    roughness: isCardboard ? 0.88 : 0.76,
    density,
    materialType,
    ignitionTemp: isCardboard ? 220 : 265,
    burnRate: isCardboard ? 1.4 : 0.9,
    heatYield: isCardboard ? 1.15 : 1.1,
    absorbency: isCardboard ? 0.55 : 0.16,
    shatterType: 'wood'
  }, ctx);
}

function createPunchingBag(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const { leatherTex, leatherBump, metalTex } = getSharedTextures();

  const bag = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.25, 1.18, 12, 4));
  bag.position.y = 1.48;
  const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.1, 12, 1));
  topCap.position.y = 2.11;
  const botCap = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.2, 0.08, 12, 1));
  botCap.position.y = 0.86;

  // Metallic hanging chain
  const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.65, 8, 1));
  strap.position.y = 2.48;
  strap.userData.accentMatKey = 'bag-chain';
  strap.userData.accentMatOpts = { color: 0x94a3b8, map: metalTex, roughness: 0.35, metalness: 0.78 };
  strap.userData.castShadow = false;

  g.add(bag, topCap, botCap, strap);
  return makeFlammableNode(scene, g, {
    name: 'Punching Bag', floor, color: ctx?.theme?.bagTint ?? 0xffffff, map: leatherTex, bumpMap: leatherBump,
    bumpScale: 0.018, roughness: 0.44, isHanging: true, density: 1.6
  }, ctx);
}

function createTVStand(scene, x, y, z, floor, woodTex, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.add(new THREE.Mesh(mergeBoxPieces([
    { x: 0, y: 0.25, z: 0, w: 0.45, h: 0.42, d: 1.35 },
    { x: 0, y: 0.04, z: -0.58, w: 0.38, h: 0.08, d: 0.08 },
    { x: 0, y: 0.04, z: 0.58, w: 0.38, h: 0.08, d: 0.08 }
  ])));
  const tex = woodTex ?? getSharedTextures().walnutTex;
  return makeFlammableNode(scene, g, {
    name: 'TV Console', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.5, density: 1.18
  }, ctx);
}

function createFloorLamp(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const { fabricTex, metalTex } = getSharedTextures();

  // Brushed brass pole & weighted base
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.05, 10));
  base.position.y = 0.025;
  base.userData.accentMatKey = 'lamp-metal';
  base.userData.accentMatOpts = { color: 0xd4b483, map: metalTex, roughness: 0.32, metalness: 0.78 };
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 1.48, 8));
  pole.position.y = 0.76;
  pole.userData.accentMatKey = 'lamp-metal';
  pole.userData.accentMatOpts = { color: 0xd4b483, map: metalTex, roughness: 0.32, metalness: 0.78 };

  // Warm linen shade
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.24, 0.34, 12));
  shade.position.y = 1.56;
  g.add(base, pole, shade);

  return makeFlammableNode(scene, g, {
    name: 'Floor Lamp', floor, color: 0xfef3c7, map: fabricTex.map, bumpMap: fabricTex.bumpMap, roughness: 0.78, density: 1.5
  }, ctx);
}

function createPottedPlant(scene, x, y, z, floor, scale = 1.0, supportedBy = null, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.scale.setScalar(scale);

  // Terracotta ceramic pot (authentic clay color instead of green fabric!)
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.13, 0.28, 10));
  pot.position.y = 0.14;
  pot.userData.accentMatKey = 'terracotta-pot';
  pot.userData.accentMatOpts = { color: 0xb4533c, roughness: 0.68, metalness: 0.02 };
  g.add(pot);

  // Botanical leaves
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.38, 0.03));
    leaf.position.set(Math.cos(a) * 0.11, 0.42, Math.sin(a) * 0.11);
    leaf.rotation.z = -Math.cos(a) * 0.45;
    leaf.rotation.x = Math.sin(a) * 0.45;
    leaf.userData.castShadow = false;
    g.add(leaf);
  }
  return makeFlammableNode(scene, g, {
    name: 'Potted Plant', floor, color: 0xffffff, map: getSharedTextures().foliageTex, roughness: 0.62, supportedBy, density: 1.45,
    materialType: 'ceramic', ignitionTemp: 250, burnRate: 1.05, shatterType: 'ceramic'
  }, ctx);
}

function createWallArt(scene, x, y, z, floor, name, accentA = '#0284c7', accentB = '#f97316', supportBlock = null, density = 0.42, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const artTex = createModernArtTexture('#f8fafc', accentA, accentB);

  // Outer wood frame (merged, 1 draw call)
  const border = new THREE.Mesh(mergeBoxPieces([
    { x: 0, y: 0.30, z: 0, w: 0.88, h: 0.04, d: 0.045 },
    { x: 0, y: -0.30, z: 0, w: 0.88, h: 0.04, d: 0.045 },
    { x: -0.42, y: 0, z: 0, w: 0.04, h: 0.64, d: 0.045 },
    { x: 0.42, y: 0, z: 0, w: 0.04, h: 0.64, d: 0.045 }
  ]));
  border.userData.accentMatKey = 'art-frame';
  border.userData.accentMatOpts = { color: 0x1e1b18, roughness: 0.5 };

  // Painted canvas center
  const canvas = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.56, 0.025));
  g.add(border, canvas);

  return makeFlammableNode(scene, g, {
    name,
    floor,
    color: 0xffffff,
    map: artTex,
    roughness: 0.45,
    supportBlock,
    density,
    materialType: 'wood',
    ignitionTemp: 225,
    burnRate: 1.35,
    shatterType: 'wood',
    castShadow: false
  }, ctx);
}

function createOfficeChair(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const { fabricTex, metalTex } = getSharedTextures();

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.06, 10));
  base.position.y = 0.03;
  base.userData.accentMatKey = 'chair-metal';
  base.userData.accentMatOpts = { color: 0x334155, map: metalTex, roughness: 0.35, metalness: 0.72 };
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.38, 8));
  stem.position.y = 0.24;
  stem.userData.accentMatKey = 'chair-metal';
  stem.userData.accentMatOpts = { color: 0x334155, map: metalTex, roughness: 0.35, metalness: 0.72 };

  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.48));
  seat.position.y = 0.45;
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 0.08));
  back.position.set(0, 0.74, 0.21);
  g.add(base, stem, seat, back);

  return makeFlammableNode(scene, g, {
    name: 'Office Chair', floor, color: 0x475569, map: fabricTex.map, bumpMap: fabricTex.bumpMap, roughness: 0.78, density: 0.48,
    materialType: 'fabric', ignitionTemp: 245, burnRate: 1.15, sootYield: 1.4, absorbency: 0.25
  }, ctx);
}

function createDresser(scene, x, y, z, floor, woodTex, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.52, 1.05, 1.15));
  body.position.y = 0.525;
  const pulls = new THREE.Mesh(mergeBoxPieces([
    { x: 0.27, y: 0.85, z: -0.25, w: 0.025, h: 0.03, d: 0.14 },
    { x: 0.27, y: 0.85, z: 0.25, w: 0.025, h: 0.03, d: 0.14 },
    { x: 0.27, y: 0.55, z: -0.25, w: 0.025, h: 0.03, d: 0.14 },
    { x: 0.27, y: 0.55, z: 0.25, w: 0.025, h: 0.03, d: 0.14 },
    { x: 0.27, y: 0.25, z: -0.25, w: 0.025, h: 0.03, d: 0.14 },
    { x: 0.27, y: 0.25, z: 0.25, w: 0.025, h: 0.03, d: 0.14 }
  ]));
  pulls.userData.accentMatKey = 'brass-pulls';
  pulls.userData.accentMatOpts = { color: 0xd4af37, roughness: 0.28, metalness: 0.85 };
  pulls.userData.castShadow = false;
  g.add(body, pulls);
  const tex = woodTex ?? getSharedTextures().walnutTex;
  return makeFlammableNode(scene, g, {
    name: 'Oak Dresser', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.52, density: 1.35,
    materialType: 'wood', ignitionTemp: 280, burnRate: 0.72, heatYield: 1.15, shatterType: 'wood'
  }, ctx);
}

function createLaundryBasket(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.19, 0.48, 12));
  basket.position.y = 0.24;
  g.add(basket);
  const tex = getSharedTextures().fabricTex;
  return makeFlammableNode(scene, g, {
    name: 'Laundry Basket', floor, color: 0xcbd5e1, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.85, density: 0.28,
    materialType: 'fabric', ignitionTemp: 225, burnRate: 1.35, sootYield: 1.3, absorbency: 0.48
  }, ctx);
}

function createGymMat(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const matMesh = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.03, 1.7));
  matMesh.position.y = 0.015;
  g.add(matMesh);
  const { leatherBump } = getSharedTextures();
  return makeFlammableNode(scene, g, {
    name: 'Gym Floor Mat', floor, color: 0x263345, bumpMap: leatherBump, bumpScale: 0.01, roughness: 0.84, density: 1.25,
    materialType: 'fabric', ignitionTemp: 255, burnRate: 1.1, sootYield: 1.75, castShadow: false
  }, ctx);
}

function createWeightBench(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const { metalTex, metalBump, leatherTex, leatherBump } = getSharedTextures();

  // Padded dark leather bench cushion
  const pad = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.1, 0.34));
  pad.position.y = 0.44;
  pad.userData.accentMatKey = 'bench-leather';
  pad.userData.accentMatOpts = { color: 0x1e2430, map: leatherTex, bumpMap: leatherBump, bumpScale: 0.012, roughness: 0.55 };

  // Merged steel support legs
  const legs = new THREE.Mesh(mergeBoxPieces([
    { x: -0.45, y: 0.21, z: 0, w: 0.08, h: 0.42, d: 0.3 },
    { x: 0.45, y: 0.21, z: 0, w: 0.08, h: 0.42, d: 0.3 }
  ]));

  // Chrome barbell + dark cast-iron plates
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.3, 8));
  bar.rotation.x = Math.PI / 2;
  bar.position.set(0.38, 0.92, 0);
  const plateL = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.05, 12));
  plateL.rotation.x = Math.PI / 2;
  plateL.position.set(0.38, 0.92, -0.55);
  plateL.userData.accentMatKey = 'iron-plate';
  plateL.userData.accentMatOpts = { color: 0x181c24, roughness: 0.48, metalness: 0.75 };
  const plateR = plateL.clone();
  plateR.position.z = 0.55;
  plateR.userData.accentMatKey = 'iron-plate';
  plateR.userData.accentMatOpts = { color: 0x181c24, roughness: 0.48, metalness: 0.75 };

  g.add(pad, legs, bar, plateL, plateR);
  return makeFlammableNode(scene, g, {
    name: 'Weight Bench', floor, color: 0x94a3b8, map: metalTex, bumpMap: metalBump, roughness: 0.28, metalness: 0.72, density: 3.2,
    materialType: 'metal', ignitionTemp: 380, burnRate: 0.25, heatYield: 0.35, absorbency: 0
  }, ctx);
}

function createBeanbag(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const tex = getSharedTextures().fabricTex;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.48, 0.52, 12, 3));
  body.position.y = 0.26;
  g.add(body);
  return makeFlammableNode(scene, g, {
    name: 'Lounge Beanbag', floor, color: ctx?.theme?.beanbagTint ?? 0xd97757, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.9, density: 0.18,
    materialType: 'fabric', ignitionTemp: 225, burnRate: 1.4, heatYield: 1.25, sootYield: 1.65, absorbency: 0.3
  }, ctx);
}
