import * as THREE from 'three';
import { applySurfacePhysicsShader, createCeilingSmokeLayerMaterial } from './shaders.js';
import {
  createWoodTextures,
  createPlasterTextures,
  createFabricTexture,
  createModernRugTexture,
  createCardboardTexture,
  createBrushedMetalTexture,
  createModernArtTexture,
  createFoliageTexture,
  createLeatherTexture
} from './textures.js';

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
      metalTex: createBrushedMetalTexture('#1e293b'),
      plasterTex: createPlasterTextures(),
      fabricTex: createFabricTexture('#475569', [4, 4]),
      rugTex: createModernRugTexture('#e2e8f0', '#334155'),
      foliageTex: createFoliageTexture(),
      leatherTex: createLeatherTexture('#881337'),
      artTex: createModernArtTexture('#f8fafc', '#0284c7', '#f97316')
    };
  }
  return sharedTextures;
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
    beanbagTint: options.beanbagTint ?? 0xffffff,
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

  const { woodTex, walnutTex, birchTex, cardboardTex, metalTex, plasterTex } = getSharedTextures();
  const trimMat = new THREE.MeshStandardMaterial({ color: theme.trimColor, roughness: 0.5 });

  for (let f = 0; f < NUM_FLOORS; f++) {
    const baseY = f * FLOOR_HEIGHT;

    const createSlabMat = () => {
      const mat = new THREE.MeshStandardMaterial({
        color: theme.slabTint,
        map: woodTex.map,
        bumpMap: woodTex.bumpMap,
        bumpScale: 0.015,
        roughness: 0.62
      });
      const uniforms = applySurfacePhysicsShader(mat, {
        floorBaseY: baseY,
        ceilingHeight: FLOOR_HEIGHT,
        offsetX,
        offsetZ
      });
      floorSurfaces.push({ houseIndex, floor: f, uniforms, isFloorSlab: true });
      return { mat, uniforms };
    };

    const createWallMat = () => {
      const mat = new THREE.MeshStandardMaterial({
        color: theme.wallTint,
        map: plasterTex.map,
        bumpMap: plasterTex.bumpMap,
        bumpScale: 0.01,
        roughness: 0.85
      });
      const uniforms = applySurfacePhysicsShader(mat, {
        floorBaseY: baseY,
        ceilingHeight: FLOOR_HEIGHT,
        offsetX,
        offsetZ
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

    // 2. Textured Plaster 4-Sided Walls + Per-Panel Baseboards (each panel has independent crack/stress uniforms)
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

      let panel;
      if (!opening) {
        panel = new THREE.Mesh(new THREE.BoxGeometry(width, FLOOR_HEIGHT, depth), wallMatObj.mat);
        panel.position.copy(panelPos);
        panel.castShadow = true;
        panel.receiveShadow = true;
      } else {
        panel = new THREE.Group();
        panel.position.copy(panelPos);
        const halfH = FLOOR_HEIGHT / 2;
        const openBottom = Math.max(0, opening.centerY - opening.height / 2);
        const openTop = Math.min(FLOOR_HEIGHT, opening.centerY + opening.height / 2);
        const sillH = openBottom;
        const lintelH = Math.max(0.08, FLOOR_HEIGHT - openTop);
        const jambSpan = Math.max(0.08, (span - opening.width) / 2);
        const jambH = openTop - openBottom;
        const jambOffset = opening.width / 2 + jambSpan / 2;
        const jambCenterY = (openBottom + openTop) / 2 - halfH;

        const addPiece = (px, py, pz, bw, bh, bd) => {
          const piece = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), wallMatObj.mat);
          piece.position.set(px, py, pz);
          piece.castShadow = true;
          piece.receiveShadow = true;
          panel.add(piece);
        };

        if (sillH > 0.02) {
          addPiece(0, -halfH + sillH / 2, 0, width, sillH, depth);
        }
        if (lintelH > 0.02) {
          addPiece(0, halfH - lintelH / 2, 0, width, lintelH, depth);
        }
        for (const sideSign of [-1, 1]) {
          if (isXAligned) {
            addPiece(sideSign * jambOffset, jambCenterY, 0, jambSpan, jambH, thickness);
          } else {
            addPiece(0, jambCenterY, sideSign * jambOffset, thickness, jambH, jambSpan);
          }
        }
      }

      // Interior baseboard trim (split around floor-level door openings)
      const trimInward = wallSide === 'back' ? 0.10 : (wallSide === 'front' ? -0.10 : (wallSide === 'right' ? -0.10 : 0.10));
      const addTrimPiece = (trimSpan, offsetAlong = 0) => {
        const trimGeom = isXAligned
          ? new THREE.BoxGeometry(trimSpan, 0.14, 0.04)
          : new THREE.BoxGeometry(0.04, 0.14, trimSpan);
        const trim = new THREE.Mesh(trimGeom, trimMat);
        if (isXAligned) {
          trim.position.set(offsetAlong, -FLOOR_HEIGHT / 2 + 0.07, trimInward);
        } else {
          trim.position.set(trimInward, -FLOOR_HEIGHT / 2 + 0.07, offsetAlong);
        }
        trim.userData.noRaycast = true;
        trim.userData.isTrim = true;
        panel.add(trim);
        thisFloorTrims.push(trim);
      };

      if (opening && opening.centerY - opening.height / 2 <= 0.16) {
        const jambSpan = Math.max(0.08, (span - opening.width) / 2);
        const jambOffset = opening.width / 2 + jambSpan / 2;
        addTrimPiece(jambSpan, -jambOffset);
        addTrimPiece(jambSpan, jambOffset);
      } else {
        addTrimPiece(span, 0);
      }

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
      panel.traverse((child) => {
        if (child.isMesh && !child.userData.isTrim) {
          child.userData.structuralBlock = b;
        }
      });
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
              trimColor: theme.trimColor,
              doorTex: walnutTex
            })
          : createWindow(scene, wx(localX), baseY + opening.centerY, wz(localZ), f, houseIndex, {
              width: opening.width,
              height: opening.height,
              rotationY,
              wallSide,
              outwardDir,
              trimColor: theme.trimColor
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

    // 4. Lived-In Multi-Part Furniture & Everyday Props (#4) — per-house layout & color variations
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
        materialType: 'cardboard', ignitionTemp: 215, burnRate: 1.45, heatYield: 0.9, absorbency: 0.55
      }, ctx);
      const coffeeMug = createSupportedProp(scene, wx(tableX + 0.42), baseY + 0.46, wz(tableZ - 0.07), f, table, {
        name: 'Coffee Mug', color: 0xf8fafc, size: [0.1, 0.11, 0.1], density: 2.1,
        materialType: 'ceramic', ignitionTemp: 440, burnRate: 0.15, heatYield: 0.15, shatterType: 'ceramic'
      }, ctx);
      const bookshelf = createBookshelf(scene, wx(variant === 2 ? -0.45 : -3.3), baseY, wz(variant === 2 ? -2.15 : -1.9), f, deskTex, ctx);
      const plant = createPottedPlant(scene, wx(-3.45), baseY, wz(variant === 1 ? -0.25 : -0.55), f, 1.0, null, ctx);
      const tvStand = createTVStand(scene, wx(-3.35), baseY, wz(variant === 2 ? 1.05 : 1.45), f, deskTex, ctx);
      const tv = createSupportedProp(scene, wx(-3.35), baseY + 0.52, wz(variant === 2 ? 1.05 : 1.45), f, tvStand, {
        name: 'Living Room TV', map: metalTex, roughness: 0.22, metalness: 0.45, size: [0.1, 0.68, 1.15], density: 1.8,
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
      const monitor = createSupportedProp(scene, wx(deskX), baseY + 0.78, wz(-1.85), f, desk, {
        name: 'PC Monitor', map: metalTex, roughness: 0.22, metalness: 0.45, size: [0.65, 0.44, 0.06], density: 1.9,
        materialType: 'metal', ignitionTemp: 330, burnRate: 0.5, heatYield: 0.7, sootYield: 1.4, shatterType: 'electronics'
      }, ctx);
      const keyboard = createSupportedProp(scene, wx(deskX), baseY + 0.78, wz(-1.55), f, desk, {
        name: 'Keyboard', map: metalTex, roughness: 0.35, metalness: 0.35, size: [0.42, 0.03, 0.15], density: 0.48,
        materialType: 'metal', ignitionTemp: 280, burnRate: 0.85, heatYield: 0.65, sootYield: 1.35
      }, ctx);
      const officeChair = createOfficeChair(scene, wx(deskX), baseY, wz(-1.05), f, ctx);
      const nightstand = createNightstand(scene, wx(nightX), baseY, wz(nightZ), f, deskTex, ctx);
      const lamp = createSupportedProp(scene, wx(nightX), baseY + 0.56, wz(nightZ), f, nightstand, {
        name: 'Bedside Lamp', map: getSharedTextures().fabricTex.map, color: 0xfef3c7, roughness: 0.75, size: [0.24, 0.34, 0.24], density: 0.48,
        materialType: 'glass', ignitionTemp: 245, burnRate: 1.1, heatYield: 0.7, shatterType: 'ceramic'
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
      const paintCans = createSupportedProp(scene, wx(benchX - 0.2), baseY + 0.78, wz(-1.8), f, workbench, {
        name: 'Solvent Cans', map: metalTex, color: 0xdc2626, roughness: 0.3, metalness: 0.5, size: [0.35, 0.28, 0.22], density: 0.72,
        materialType: 'metal', ignitionTemp: 225, burnRate: 1.6, heatYield: 1.8, sootYield: 1.8, explosive: true, ruptureTemp: 305
      }, ctx);
      const toolbox = createSupportedProp(scene, wx(benchX + 0.35), baseY + 0.78, wz(-1.78), f, workbench, {
        name: 'Tool Box', map: metalTex, color: 0xb91c1c, roughness: 0.32, metalness: 0.55, size: [0.42, 0.22, 0.24], density: 2.6,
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

  // Roof slab (supported by top floor walls) + subtle per-house architectural rooftop feature
  const roofMat = new THREE.MeshStandardMaterial({ color: theme.roofColor, roughness: 0.9 });
  const roofUniforms = applySurfacePhysicsShader(roofMat, {
    floorBaseY: NUM_FLOORS * FLOOR_HEIGHT,
    ceilingHeight: FLOOR_HEIGHT,
    offsetX,
    offsetZ
  });
  const roof = new THREE.Mesh(new THREE.BoxGeometry(8.35, 0.22, 5.95), roofMat);
  roof.position.set(wx(0), NUM_FLOORS * FLOOR_HEIGHT + 0.11, wz(0));
  roof.castShadow = true;
  roof.receiveShadow = true;

  // Attach subtle roof silhouette details to distinguish each house (falls away when roof collapses)
  if (theme.roofFeature === 'chimney') {
    const chimney = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 1.35, 0.95),
      new THREE.MeshStandardMaterial({ color: 0x6b3a2e, roughness: 0.92 })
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
      new THREE.MeshPhysicalMaterial({ color: 0x7dd3fc, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.65 })
    );
    pane.position.set(0, 0.14, 0);
    pane.userData.noRaycast = true;
    frame.add(pane);
    roof.add(frame);
  } else if (theme.roofFeature === 'hvac') {
    const unit = new THREE.Mesh(
      new THREE.BoxGeometry(1.35, 0.72, 1.1),
      new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55, metalness: 0.4 })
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

  for (let i = 0; i < steps; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.09, dz * 1.18));
    if (i < 5) {
      step.position.set(0, (i + 0.5) * dy, i * dz);
      lowerGroup.add(step);
    } else {
      step.position.set(0, (i - 5 + 0.5) * dy, (i - 5) * dz);
      upperGroup.add(step);
    }
  }

  // Wooden handrail posts + angled stair stringers
  const postL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.9, 0.07));
  postL.position.set(-0.62, 0.45, 0.1);
  const postU = postL.clone();
  postU.position.set(-0.62, 0.45, 1.0);
  const stringerLen = Math.sqrt(1.2 * 1.2 + (height * 0.5) * (height * 0.5));
  const stringerAngle = -Math.atan2(height * 0.5, 1.2);
  const stringerL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, stringerLen));
  stringerL.position.set(-0.65, height * 0.25 - 0.06, 0.55);
  stringerL.rotation.x = stringerAngle;
  const stringerU = stringerL.clone();
  stringerU.position.set(-0.65, height * 0.25 - 0.06, 0.55);
  lowerGroup.add(postL, stringerL);
  upperGroup.add(postU, stringerU);

  const lowerNode = makeFlammableNode(scene, lowerGroup, {
    name: `Stairs F${lowerFloor + 1} Lower`,
    floor: lowerFloor,
    map: woodTex.map,
    bumpMap: woodTex.bumpMap,
    roughness: 0.6,
    supportBlocks: lowerSupportBlocks,
    density: 0.72,
    isStructural: true
  }, ctx);
  const upperNode = makeFlammableNode(scene, upperGroup, {
    name: `Stairs F${lowerFloor + 1} Upper`,
    floor: lowerFloor + 1,
    map: woodTex.map,
    bumpMap: woodTex.bumpMap,
    roughness: 0.6,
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
    name: 'Hallway Runner', floor, color: ctx?.theme?.rugTint ?? 0xffffff, map: tex, roughness: 0.92, density: 1.3
  }, ctx);
}

function createWoodenBench(scene, x, y, z, floor, woodTex, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 0.48));
  seat.position.y = 0.44;
  g.add(seat);
  for (const lx of [-0.48, 0.48]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.44));
    leg.position.set(lx, 0.21, 0);
    g.add(leg);
  }
  return makeFlammableNode(scene, g, {
    name: 'Landing Bench', floor, map: woodTex.map, bumpMap: woodTex.bumpMap, roughness: 0.58, density: 0.62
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

  const frameMat = new THREE.MeshStandardMaterial({ color: opts.trimColor ?? 0xf8fafc, roughness: 0.42 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, frameThick, frameDepth), frameMat);
  top.position.y = h / 2 - frameThick / 2;
  const bot = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, frameThick, frameDepth + 0.03), frameMat);
  bot.position.y = -h / 2 + frameThick / 2;
  const left = new THREE.Mesh(new THREE.BoxGeometry(frameThick, h, frameDepth), frameMat);
  left.position.x = -w / 2 + frameThick / 2;
  const right = left.clone();
  right.position.x = w / 2 - frameThick / 2;
  const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.045, h - frameThick, 0.06), frameMat);
  const transom = new THREE.Mesh(new THREE.BoxGeometry(w - frameThick, 0.04, 0.06), frameMat);
  transom.position.y = h * 0.08;

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.34,
    roughness: 0.05,
    metalness: 0.12,
    side: THREE.DoubleSide
  });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(w - frameThick, h - frameThick), glassMat);
  g.add(top, bot, left, right, mullion, transom, glass);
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
  g.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = child !== glass;
      child.receiveShadow = child !== glass;
      child.userData.windowObj = winObj;
    }
  });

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

  const frameMat = new THREE.MeshStandardMaterial({ color: opts.trimColor ?? 0xf8fafc, roughness: 0.45 });
  const doorMat = new THREE.MeshStandardMaterial({
    color: 0x5c3a21,
    map: opts.doorTex?.map ?? null,
    bumpMap: opts.doorTex?.bumpMap ?? null,
    bumpScale: 0.012,
    roughness: 0.58
  });
  const handleMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.28, metalness: 0.82 });

  // Outer door frame
  const top = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, frameThick, frameDepth), frameMat);
  top.position.y = h / 2 - frameThick / 2;
  const left = new THREE.Mesh(new THREE.BoxGeometry(frameThick, h, frameDepth), frameMat);
  left.position.x = -w / 2 + frameThick / 2;
  const right = left.clone();
  right.position.x = w / 2 - frameThick / 2;

  // Solid wood door leaf (lower panel + stiles + top rail framing an upper shatterable glass lite)
  const leafW = w - frameThick * 2;
  const leafH = h - frameThick;
  const leafThick = 0.07;
  const lowerH = leafH * 0.52;
  const lowerPanel = new THREE.Mesh(new THREE.BoxGeometry(leafW, lowerH, leafThick), doorMat);
  lowerPanel.position.y = -h / 2 + lowerH / 2;

  const upperH = leafH - lowerH;
  const topRailH = 0.14;
  const stileW = 0.12;
  const topRail = new THREE.Mesh(new THREE.BoxGeometry(leafW, topRailH, leafThick), doorMat);
  topRail.position.y = h / 2 - frameThick - topRailH / 2;
  const stileH = upperH - topRailH;
  const stileY = -h / 2 + lowerH + stileH / 2;
  const stileL = new THREE.Mesh(new THREE.BoxGeometry(stileW, stileH, leafThick), doorMat);
  stileL.position.set(-leafW / 2 + stileW / 2, stileY, 0);
  const stileR = stileL.clone();
  stileR.position.x = leafW / 2 - stileW / 2;

  // Door handles (interior & exterior)
  for (const dz of [-0.055, 0.055]) {
    const knob = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.035, 0.04), handleMat);
    knob.position.set(leafW * 0.34, -h / 2 + 0.96, dz);
    g.add(knob);
  }

  // Upper glass door lite (shatters on heat/breach/blast)
  const glassW = Math.max(0.2, leafW - stileW * 2);
  const glassH = Math.max(0.2, stileH);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.34,
    roughness: 0.05,
    metalness: 0.12,
    side: THREE.DoubleSide
  });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(glassW, glassH), glassMat);
  glass.position.set(0, stileY, 0);

  g.add(top, left, right, lowerPanel, topRail, stileL, stileR, glass);
  scene.add(g);

  const winObj = {
    houseIndex,
    floor,
    isDoor: true,
    wallSide: opts.wallSide ?? 'front',
    outwardDir: opts.outwardDir ?? { x: 0, y: 0.15, z: 1 },
    group: g,
    glass,
    broken: false
  };
  g.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = child !== glass;
      child.receiveShadow = child !== glass;
      child.userData.windowObj = winObj;
    }
  });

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
  const uniforms = applySurfacePhysicsShader(mat, {
    floorBaseY: opts.floor * FLOOR_HEIGHT,
    ceilingHeight: FLOOR_HEIGHT,
    offsetX,
    offsetZ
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
    vz: 0
  };

  group.traverse((child) => {
    if (child.isMesh) {
      if (child.geometry.type === 'BoxGeometry' && child.geometry.parameters) {
        const p = child.geometry.parameters;
        if ((p.widthSegments ?? 1) < 8) {
          child.geometry.dispose();
          child.geometry = new THREE.BoxGeometry(p.width, p.height, p.depth, 8, 8, 8);
        }
      } else {
        child.geometry = child.geometry.clone();
      }
      child.geometry.userData.origPos = child.geometry.attributes.position.array.slice();
      child.material = mat;
      child.castShadow = true;
      child.receiveShadow = true;
      child.userData.flammableItem = item;
    }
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
    supportedBy: supportNode
  }, ctx);
}

function createDetailedSofa(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const tex = getSharedTextures().fabricTex;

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

  // 4 wooden legs
  for (const lx of [-0.95, 0.95]) {
    for (const lz of [-0.38, 0.38]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.08));
      leg.position.set(lx, 0.05, lz);
      g.add(leg);
    }
  }
  g.add(frame, c1, c2, back, armL, armR);
  return makeFlammableNode(scene, g, {
    name: 'Fabric Sofa', floor, color: ctx?.theme?.sofaTint ?? 0xffffff, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.88, density: 1.25,
    materialType: 'fabric', ignitionTemp: 245, burnRate: 0.95, heatYield: 1.28, sootYield: 1.45, absorbency: 0.35
  }, ctx);
}

function createDetailedCoffeeTable(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const wood = getSharedTextures().walnutTex;
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.07, 0.72));
  top.position.y = 0.42;
  g.add(top);
  for (const lx of [-0.58, 0.58]) {
    for (const lz of [-0.28, 0.28]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.4, 0.07));
      leg.position.set(lx, 0.2, lz);
      g.add(leg);
    }
  }
  return makeFlammableNode(scene, g, {
    name: 'Oak Coffee Table', floor, map: wood.map, bumpMap: wood.bumpMap, roughness: 0.5, density: 0.58,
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
    materialType: 'fabric', ignitionTemp: 230, burnRate: 1.35, heatYield: 1.1, sootYield: 1.3, absorbency: 0.42
  }, ctx);
}

function createBookshelf(scene, x, y, z, floor, woodTex, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.75, 0.38));
  sideL.position.set(-0.42, 0.875, 0);
  const sideR = sideL.clone();
  sideR.position.x = 0.42;
  g.add(sideL, sideR);
  for (let s = 0; s < 4; s++) {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.05, 0.38));
    shelf.position.set(0, 0.1 + s * 0.52, 0);
    g.add(shelf);
    if (s < 3) {
      for (let b = 0; b < 4; b++) {
        const bh = 0.24 + (b % 2) * 0.07;
        const book = new THREE.Mesh(new THREE.BoxGeometry(0.11, bh, 0.24));
        book.position.set(-0.26 + b * 0.15, 0.125 + s * 0.52 + bh / 2, 0.02);
        g.add(book);
      }
    }
  }
  const tex = woodTex ?? getSharedTextures().walnutTex;
  return makeFlammableNode(scene, g, {
    name: 'Bookshelf', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.58, density: 1.35,
    materialType: 'wood', ignitionTemp: 255, burnRate: 0.88, heatYield: 1.25, absorbency: 0.2, shatterType: 'wood'
  }, ctx);
}

function createDetailedBed(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const tex = getSharedTextures().fabricTex;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.22, 2.16));
  frame.position.y = 0.16;
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.24, 2.04));
  mattress.position.y = 0.38;
  const pillow1 = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.12, 0.42));
  pillow1.position.set(-0.42, 0.54, -0.72);
  const pillow2 = pillow1.clone();
  pillow2.position.x = 0.42;
  const headboard = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.92, 0.12));
  headboard.position.set(0, 0.48, -1.04);
  g.add(frame, mattress, pillow1, pillow2, headboard);
  return makeFlammableNode(scene, g, {
    name: 'Queen Bed', floor, color: ctx?.theme?.bedTint ?? 0xffffff, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.88, density: 1.25,
    materialType: 'fabric', ignitionTemp: 240, burnRate: 0.95, heatYield: 1.35, sootYield: 1.5, absorbency: 0.38
  }, ctx);
}

function createDetailedDesk(scene, x, y, z, floor, label = 'Study Desk', woodTex, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.07, 0.78));
  top.position.y = 0.74;
  g.add(top);
  for (const lx of [-0.68, 0.68]) {
    for (const lz of [-0.3, 0.3]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.72, 0.07));
      leg.position.set(lx, 0.36, lz);
      g.add(leg);
    }
  }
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
  g.add(body);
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
    roughness: 0.8,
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

  // Heavy leather bag body (subdivided for realistic blistering/sagging)
  const bag = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.25, 1.18, 14, 6));
  bag.position.y = 1.48;

  // Top & bottom reinforced caps
  const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.1, 14, 2));
  topCap.position.y = 2.11;
  const botCap = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.2, 0.08, 14, 2));
  botCap.position.y = 0.86;

  // Hanging chain/strap up to ceiling
  const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.65, 8, 2));
  strap.position.y = 2.48;

  const leatherTex = getSharedTextures().leatherTex;
  g.add(bag, topCap, botCap, strap);
  return makeFlammableNode(scene, g, {
    name: 'Punching Bag', floor, color: ctx?.theme?.bagTint ?? 0xffffff, map: leatherTex, roughness: 0.45, isHanging: true, density: 1.6
  }, ctx);
}

function createTVStand(scene, x, y, z, floor, woodTex, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.42, 1.35));
  body.position.y = 0.25;
  g.add(body);
  for (const lz of [-0.58, 0.58]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.08, 0.08));
    leg.position.set(0, 0.04, lz);
    g.add(leg);
  }
  const tex = woodTex ?? getSharedTextures().walnutTex;
  return makeFlammableNode(scene, g, {
    name: 'TV Console', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.5, density: 1.18
  }, ctx);
}

function createFloorLamp(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.05, 12));
  base.position.y = 0.025;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.48, 8));
  pole.position.y = 0.76;
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.24, 0.34, 12));
  shade.position.y = 1.56;
  g.add(base, pole, shade);
  const tex = getSharedTextures().fabricTex;
  return makeFlammableNode(scene, g, {
    name: 'Floor Lamp', floor, color: 0xfef3c7, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.65, density: 1.5
  }, ctx);
}

function createPottedPlant(scene, x, y, z, floor, scale = 1.0, supportedBy = null, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.scale.setScalar(scale);
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.13, 0.28, 10));
  pot.position.y = 0.14;
  g.add(pot);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.38, 0.04));
    leaf.position.set(Math.cos(a) * 0.11, 0.42, Math.sin(a) * 0.11);
    leaf.rotation.z = -Math.cos(a) * 0.45;
    leaf.rotation.x = Math.sin(a) * 0.45;
    g.add(leaf);
  }
  return makeFlammableNode(scene, g, {
    name: 'Potted Plant', floor, color: 0x86efac, map: getSharedTextures().foliageTex, roughness: 0.7, supportedBy, density: 1.45,
    materialType: 'ceramic', ignitionTemp: 250, burnRate: 1.05, shatterType: 'ceramic'
  }, ctx);
}

function createWallArt(scene, x, y, z, floor, name, accentA = '#0284c7', accentB = '#f97316', supportBlock = null, density = 0.42, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.64, 0.04));
  g.add(frame);
  return makeFlammableNode(scene, g, {
    name,
    floor,
    color: new THREE.Color(accentA).lerp(new THREE.Color(accentB), 0.35).getHex(),
    map: getSharedTextures().artTex,
    roughness: 0.4,
    supportBlock,
    density,
    materialType: 'wood',
    ignitionTemp: 225,
    burnRate: 1.35,
    shatterType: 'wood'
  }, ctx);
}

function createOfficeChair(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.06, 10));
  base.position.y = 0.03;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.38, 8));
  stem.position.y = 0.24;
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.48));
  seat.position.y = 0.45;
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 0.08));
  back.position.set(0, 0.74, 0.21);
  g.add(base, stem, seat, back);
  const tex = getSharedTextures().fabricTex;
  return makeFlammableNode(scene, g, {
    name: 'Office Chair', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.7, density: 0.48,
    materialType: 'fabric', ignitionTemp: 245, burnRate: 1.15, sootYield: 1.4, absorbency: 0.25
  }, ctx);
}

function createDresser(scene, x, y, z, floor, woodTex, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.52, 1.05, 1.15));
  body.position.y = 0.525;
  g.add(body);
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
  return makeFlammableNode(scene, g, {
    name: 'Gym Floor Mat', floor, color: 0x334155, map: getSharedTextures().metalTex, roughness: 0.88, density: 1.25,
    materialType: 'fabric', ignitionTemp: 255, burnRate: 1.1, sootYield: 1.75
  }, ctx);
}

function createWeightBench(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const pad = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.1, 0.34));
  pad.position.y = 0.44;
  const legF = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.3));
  legF.position.set(-0.45, 0.21, 0);
  const legB = legF.clone();
  legB.position.x = 0.45;
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.3, 8));
  bar.rotation.x = Math.PI / 2;
  bar.position.set(0.38, 0.92, 0);
  const plateL = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.05, 12));
  plateL.rotation.x = Math.PI / 2;
  plateL.position.set(0.38, 0.92, -0.55);
  const plateR = plateL.clone();
  plateR.position.z = 0.55;
  g.add(pad, legF, legB, bar, plateL, plateR);
  return makeFlammableNode(scene, g, {
    name: 'Weight Bench', floor, color: 0x475569, map: getSharedTextures().metalTex, roughness: 0.35, metalness: 0.45, density: 3.2,
    materialType: 'metal', ignitionTemp: 380, burnRate: 0.25, heatYield: 0.35, absorbency: 0
  }, ctx);
}

function createBeanbag(scene, x, y, z, floor, ctx = null) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const tex = getSharedTextures().fabricTex;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.48, 0.52, 12, 4));
  body.position.y = 0.26;
  g.add(body);
  return makeFlammableNode(scene, g, {
    name: 'Lounge Beanbag', floor, color: ctx?.theme?.beanbagTint ?? 0xd97757, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.9, density: 0.18,
    materialType: 'fabric', ignitionTemp: 225, burnRate: 1.4, heatYield: 1.25, sootYield: 1.65, absorbency: 0.3
  }, ctx);
}
