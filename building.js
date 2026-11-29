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

export const FLOOR_HEIGHT = 2.8;
export const NUM_FLOORS = 3;

export function buildBuilding(scene) {
  const flammables = [];
  const floorSurfaces = [];
  const windows = [];
  const smokeLayers = [];
  const structuralBlocks = [];
  const floorTrims = [];
  const floorMainSlabBlocks = [];
  const floorLandingBlocks = [];
  let blockId = 0;

  const woodTex = createWoodTextures('oak', [3, 2]);
  const walnutTex = createWoodTextures('walnut', [2, 1]);
  const birchTex = createWoodTextures('birch', [1, 1]);
  const cardboardTex = createCardboardTexture();
  const metalTex = createBrushedMetalTexture('#1e293b');
  const plasterTex = createPlasterTextures();
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });

  for (let f = 0; f < NUM_FLOORS; f++) {
    const baseY = f * FLOOR_HEIGHT;

    const createSlabMat = () => {
      const mat = new THREE.MeshStandardMaterial({
        map: woodTex.map,
        bumpMap: woodTex.bumpMap,
        bumpScale: 0.015,
        roughness: 0.62
      });
      const uniforms = applySurfacePhysicsShader(mat, {
        floorBaseY: baseY,
        ceilingHeight: FLOOR_HEIGHT
      });
      floorSurfaces.push({ floor: f, uniforms, isFloorSlab: true });
      return { mat, uniforms };
    };

    const createWallMat = () => {
      const mat = new THREE.MeshStandardMaterial({
        map: plasterTex.map,
        bumpMap: plasterTex.bumpMap,
        bumpScale: 0.01,
        roughness: 0.85
      });
      const uniforms = applySurfacePhysicsShader(mat, {
        floorBaseY: baseY,
        ceilingHeight: FLOOR_HEIGHT
      });
      floorSurfaces.push({ floor: f, uniforms, isFloorSlab: false });
      return { mat, uniforms };
    };

    // 1. Hardwood floor slab with stairwell cutout on right (x: 2.2 to 3.9, z: -2.2 to 0.6)
    const mainSlabMatObj = createSlabMat();
    const mainSlab = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.18, 5.8), mainSlabMatObj.mat);
    mainSlab.position.set(-1.0, baseY - 0.09, 0);
    mainSlab.castShadow = true;
    mainSlab.receiveShadow = true;
    scene.add(mainSlab);
    let slabBlock = null;
    if (f > 0) {
      slabBlock = {
        id: blockId++, floor: f, isLoadBearing: false, isSlab: true,
        materialType: 'timber_slab',
        width: 6.2, height: 0.18, depth: 5.8,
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
    frontLanding.position.set(3.1, baseY - 0.09, 1.75);
    frontLanding.castShadow = true;
    frontLanding.receiveShadow = true;
    scene.add(frontLanding);
    let landBlock = null;
    if (f > 0) {
      landBlock = {
        id: blockId++, floor: f, isLoadBearing: false, isSlab: true,
        materialType: 'timber_slab',
        width: 2.0, height: 0.18, depth: 2.3,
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
      stairBase.position.set(3.1, baseY - 0.09, -1.15);
      stairBase.receiveShadow = true;
      scene.add(stairBase);
    } else {
      // Flammable wooden staircase flights + handrail connecting floor f-1 to floor f
      const lowerSupports = [floorMainSlabBlocks[f - 1], floorLandingBlocks[f - 1]].filter(Boolean);
      if (f > 1 && landBlock) lowerSupports.push(landBlock);
      const stairSegments = addStaircase(
        scene,
        3.0,
        baseY - FLOOR_HEIGHT,
        -0.8,
        FLOOR_HEIGHT,
        f - 1,
        walnutTex,
        lowerSupports,
        landBlock
      );
      flammables.push(...stairSegments);
    }

    // 2. Textured Plaster Walls + Per-Panel Baseboards (each panel has independent crack/stress uniforms)
    // Modular destructible back wall panels (4 load-bearing bays) & right wall panels (3 bays)
    const backSegments = [
      { x: -3.075, w: 2.05 },
      { x: -1.025, w: 2.05 },
      { x: 1.025, w: 2.05 },
      { x: 3.075, w: 2.05 }
    ];
    const floorBackPanels = [];
    const thisFloorTrims = [];
    for (const seg of backSegments) {
      const panelW = seg.w - 0.03;
      const wallMatObj = createWallMat();
      const panel = new THREE.Mesh(new THREE.BoxGeometry(panelW, FLOOR_HEIGHT, 0.16), wallMatObj.mat);
      panel.position.set(seg.x, baseY + FLOOR_HEIGHT / 2, -2.85);
      panel.castShadow = true;
      panel.receiveShadow = true;
      const trim = new THREE.Mesh(new THREE.BoxGeometry(panelW, 0.14, 0.04), trimMat);
      trim.position.set(0, -FLOOR_HEIGHT / 2 + 0.07, 0.10);
      trim.userData.noRaycast = true;
      panel.add(trim);
      thisFloorTrims.push(trim);
      scene.add(panel);
      const b = {
        id: blockId++, floor: f, isLoadBearing: true, isSlab: false,
        materialType: 'plaster_masonry',
        width: panelW, height: FLOOR_HEIGHT, depth: 0.16,
        integrity: 1.0, stress: 0, destroyed: false, mesh: panel,
        uniforms: wallMatObj.uniforms,
        origPos: panel.position.clone(), color: 0xd1d6de
      };
      panel.userData.structuralBlock = b;
      structuralBlocks.push(b);
      floorBackPanels.push(b);
    }

    const rightSegments = [
      { z: -1.93, d: 1.93 },
      { z: 0.0, d: 1.93 },
      { z: 1.93, d: 1.93 }
    ];
    for (const seg of rightSegments) {
      const panelD = seg.d - 0.03;
      const wallMatObj = createWallMat();
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.16, FLOOR_HEIGHT, panelD), wallMatObj.mat);
      panel.position.set(4.05, baseY + FLOOR_HEIGHT / 2, seg.z);
      panel.castShadow = true;
      panel.receiveShadow = true;
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, panelD), trimMat);
      trim.position.set(-0.10, -FLOOR_HEIGHT / 2 + 0.07, 0);
      trim.userData.noRaycast = true;
      panel.add(trim);
      thisFloorTrims.push(trim);
      scene.add(panel);
      const b = {
        id: blockId++, floor: f, isLoadBearing: true, isSlab: false,
        materialType: 'plaster_masonry',
        width: 0.16, height: FLOOR_HEIGHT, depth: panelD,
        integrity: 1.0, stress: 0, destroyed: false, mesh: panel,
        uniforms: wallMatObj.uniforms,
        origPos: panel.position.clone(), color: 0xd1d6de
      };
      panel.userData.structuralBlock = b;
      structuralBlocks.push(b);
    }
    floorTrims.push(thisFloorTrims);

    // 3. Back Wall Window with Glass Pane (shatters at high heat, breach impact, or falls if back wall breaks)
    const winObj = createWindow(scene, -1.2, baseY + 1.45, -2.76, f);
    winObj.supportBlock = floorBackPanels[1]; // x = -1.025 panel behind window
    winObj.fallen = false;
    winObj.vy = 0;
    windows.push(winObj);

    // Descending Volumetric FBM Ceiling Smoke Layer per floor
    const smokeLayerMat = createCeilingSmokeLayerMaterial(f * 2.17);
    const smokeLayer = new THREE.Mesh(new THREE.BoxGeometry(8.0, 0.55, 5.5), smokeLayerMat);
    smokeLayer.position.set(0, baseY + FLOOR_HEIGHT - 0.35, 0);
    smokeLayer.userData.noRaycast = true;
    smokeLayer.visible = false;
    scene.add(smokeLayer);
    smokeLayers.push({ floor: f, baseY, mesh: smokeLayer, mat: smokeLayerMat });

    // 4. Lived-In Multi-Part Furniture & Everyday Props (#4)
    if (f === 0) {
      const sofa = createDetailedSofa(scene, -1.7, baseY, 0.3, f);
      const table = createDetailedCoffeeTable(scene, -1.7, baseY, 1.55, f);
      const rug = createRug(scene, -1.7, baseY, 1.0, f);
      const bookStack = createSupportedProp(scene, -1.7, baseY + 0.46, 1.55, f, table, {
        name: 'Magazines', color: 0xfef08a, size: [0.38, 0.06, 0.28], density: 0.42,
        materialType: 'cardboard', ignitionTemp: 215, burnRate: 1.45, heatYield: 0.9, absorbency: 0.55
      });
      const coffeeMug = createSupportedProp(scene, -1.28, baseY + 0.46, 1.48, f, table, {
        name: 'Coffee Mug', color: 0xf8fafc, size: [0.1, 0.11, 0.1], density: 2.1,
        materialType: 'ceramic', ignitionTemp: 440, burnRate: 0.15, heatYield: 0.15, shatterType: 'ceramic'
      });
      const bookshelf = createBookshelf(scene, -3.3, baseY, -1.9, f, walnutTex);
      const plant = createPottedPlant(scene, -3.45, baseY, -0.55, f);
      const tvStand = createTVStand(scene, -3.35, baseY, 1.45, f, walnutTex);
      const tv = createSupportedProp(scene, -3.35, baseY + 0.52, 1.45, f, tvStand, {
        name: 'Living Room TV', map: metalTex, roughness: 0.22, metalness: 0.45, size: [0.1, 0.68, 1.15], density: 1.8,
        materialType: 'metal', ignitionTemp: 330, burnRate: 0.55, heatYield: 0.75, sootYield: 1.5, shatterType: 'electronics'
      });
      const floorLamp = createFloorLamp(scene, -0.32, baseY, -0.25, f);
      const consoleTable = createDetailedDesk(scene, 0.45, baseY, 0.55, f, 'Hall Console', walnutTex);
      const consolePlant = createPottedPlant(scene, 0.65, baseY + 0.78, 0.55, f, 0.6, consoleTable);
      const runnerRug = createRunnerRug(scene, 1.45, baseY, 1.15, f);
      const entryBoxes = createDetailedCrates(scene, 2.75, baseY, 0.95, f, 'Entryway Boxes', 0.65, cardboardTex, 0.20, 'cardboard');
      const wallArt = createWallArt(scene, 0.55, baseY + 1.65, -2.74, f, 'Framed Painting', '#0284c7', '#f97316', floorBackPanels[2], 0.45);
      flammables.push(
        sofa, table, rug, bookStack, coffeeMug, bookshelf, plant,
        tvStand, tv, floorLamp, consoleTable, consolePlant, runnerRug, entryBoxes, wallArt
      );
    } else if (f === 1) {
      const bed = createDetailedBed(scene, -1.9, baseY, -0.7, f);
      const bedRug = createRug(scene, -1.9, baseY, -0.55, f, '#cbd5e1', 'Bedroom Rug');
      const desk = createDetailedDesk(scene, 0.65, baseY, -1.8, f, 'Study Desk', walnutTex);
      const monitor = createSupportedProp(scene, 0.65, baseY + 0.78, -1.85, f, desk, {
        name: 'PC Monitor', map: metalTex, roughness: 0.22, metalness: 0.45, size: [0.65, 0.44, 0.06], density: 1.9,
        materialType: 'metal', ignitionTemp: 330, burnRate: 0.5, heatYield: 0.7, sootYield: 1.4, shatterType: 'electronics'
      });
      const keyboard = createSupportedProp(scene, 0.65, baseY + 0.78, -1.55, f, desk, {
        name: 'Keyboard', map: metalTex, roughness: 0.35, metalness: 0.35, size: [0.42, 0.03, 0.15], density: 0.48,
        materialType: 'metal', ignitionTemp: 280, burnRate: 0.85, heatYield: 0.65, sootYield: 1.35
      });
      const officeChair = createOfficeChair(scene, 0.65, baseY, -1.05, f);
      const nightstand = createNightstand(scene, -3.25, baseY, -1.45, f, walnutTex);
      const lamp = createSupportedProp(scene, -3.25, baseY + 0.56, -1.45, f, nightstand, {
        name: 'Bedside Lamp', map: createFabricTexture('#fef3c7', [2, 2]).map, roughness: 0.75, size: [0.24, 0.34, 0.24], density: 0.48,
        materialType: 'glass', ignitionTemp: 245, burnRate: 1.1, heatYield: 0.7, shatterType: 'ceramic'
      });
      const dresser = createDresser(scene, -3.45, baseY, 0.85, f, walnutTex);
      const laundry = createLaundryBasket(scene, -3.05, baseY, 1.95, f);
      const landingBench = createWoodenBench(scene, 2.55, baseY, 1.85, f, walnutTex);
      const hallShelf = createBookshelf(scene, 1.85, baseY, -2.15, f, walnutTex);
      const poster = createWallArt(scene, 0.65, baseY + 1.65, -2.74, f, 'Wall Poster', '#14b8a6', '#eab308', floorBackPanels[2], 0.35);
      flammables.push(
        bed, bedRug, desk, monitor, keyboard, officeChair, nightstand,
        lamp, dresser, laundry, landingBench, hallShelf, poster
      );
    } else {
      const workbench = createDetailedDesk(scene, 0.5, baseY, -1.8, f, 'Workbench', birchTex);
      const paintCans = createSupportedProp(scene, 0.3, baseY + 0.78, -1.8, f, workbench, {
        name: 'Solvent Cans', map: createBrushedMetalTexture('#dc2626'), roughness: 0.3, metalness: 0.5, size: [0.35, 0.28, 0.22], density: 0.72,
        materialType: 'metal', ignitionTemp: 225, burnRate: 1.6, heatYield: 1.8, sootYield: 1.8, explosive: true, ruptureTemp: 305
      });
      const toolbox = createSupportedProp(scene, 0.85, baseY + 0.78, -1.78, f, workbench, {
        name: 'Tool Box', map: createBrushedMetalTexture('#b91c1c'), roughness: 0.32, metalness: 0.55, size: [0.42, 0.22, 0.24], density: 2.6,
        materialType: 'metal', ignitionTemp: 410, burnRate: 0.2, heatYield: 0.25
      });
      const crates = createDetailedCrates(scene, -1.8, baseY, -0.8, f, 'Timber Crates', 1.0, birchTex, 0.38, 'wood');
      const stairLandingCrates = createDetailedCrates(scene, 2.65, baseY, 1.75, f, 'Attic Boxes', 0.7, cardboardTex, 0.20, 'cardboard');
      const punchingBag = createPunchingBag(scene, -0.25, baseY, 0.85, f);
      const gymMat = createGymMat(scene, -0.95, baseY, 1.05, f);
      const weightBench = createWeightBench(scene, -1.75, baseY, 1.25, f);
      const beanbag = createBeanbag(scene, 1.55, baseY, -1.45, f);
      flammables.push(
        workbench, paintCans, toolbox, crates, stairLandingCrates,
        punchingBag, gymMat, weightBench, beanbag
      );
    }
  }

  // Roof slab (supported by top floor walls)
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 });
  const roofUniforms = applySurfacePhysicsShader(roofMat, {
    floorBaseY: NUM_FLOORS * FLOOR_HEIGHT,
    ceilingHeight: FLOOR_HEIGHT
  });
  const roof = new THREE.Mesh(new THREE.BoxGeometry(8.35, 0.22, 5.95), roofMat);
  roof.position.set(0, NUM_FLOORS * FLOOR_HEIGHT + 0.11, 0);
  roof.castShadow = true;
  roof.receiveShadow = true;
  scene.add(roof);
  const roofBlock = {
    id: blockId++, floor: NUM_FLOORS - 1, isLoadBearing: false, isSlab: true, isRoof: true,
    materialType: 'concrete_roof',
    width: 8.35, height: 0.22, depth: 5.95,
    integrity: 1.0, stress: 0, destroyed: false, mesh: roof,
    uniforms: roofUniforms,
    origPos: roof.position.clone(), color: 0x1e293b
  };
  roof.userData.structuralBlock = roofBlock;
  structuralBlocks.push(roofBlock);

  return { flammables, floorSurfaces, windows, smokeLayers, structuralBlocks, floorTrims };
}

function addStaircase(scene, x, baseY, zStart, height, lowerFloor, woodTex, lowerSupportBlocks = [], upperSupportBlock = null) {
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
  });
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
  });
  return [lowerNode, upperNode];
}

function createRunnerRug(scene, x, y, z, floor) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const tex = createModernRugTexture('#cbd5e1', '#475569');
  const matMesh = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.025, 1.05));
  matMesh.position.y = 0.013;
  g.add(matMesh);
  return makeFlammableNode(scene, g, { name: 'Hallway Runner', floor, map: tex, roughness: 0.92, density: 1.3 });
}

function createWoodenBench(scene, x, y, z, floor, woodTex) {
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
  return makeFlammableNode(scene, g, { name: 'Landing Bench', floor, map: woodTex.map, bumpMap: woodTex.bumpMap, roughness: 0.58, density: 0.62 });
}

function createWindow(scene, x, y, z, floor) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.08, 0.1), frameMat);
  top.position.y = 0.65;
  const bot = top.clone();
  bot.position.y = -0.65;
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.3, 0.1), frameMat);
  left.position.x = -0.81;
  const right = left.clone();
  right.position.x = 0.81;
  const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.24, 0.06), frameMat);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.38,
    roughness: 0.05,
    metalness: 0.1
  });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 1.22), glassMat);
  g.add(top, bot, left, right, mullion, glass);
  scene.add(g);

  const winObj = { floor, group: g, glass, broken: false };
  g.traverse((child) => {
    if (child.isMesh) child.userData.windowObj = winObj;
  });

  return winObj;
}

function makeFlammableNode(scene, group, opts) {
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
    ceilingHeight: FLOOR_HEIGHT
  });

  const item = {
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

function createSupportedProp(scene, x, y, z, floor, supportNode, opts) {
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
  });
}

function createDetailedSofa(scene, x, y, z, floor) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const tex = createFabricTexture('#475569', [4, 4]);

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
    name: 'Fabric Sofa', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.88, density: 1.25,
    materialType: 'fabric', ignitionTemp: 245, burnRate: 0.95, heatYield: 1.28, sootYield: 1.45, absorbency: 0.35
  });
}

function createDetailedCoffeeTable(scene, x, y, z, floor) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const wood = createWoodTextures('walnut', [2, 1]);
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
  });
}

function createRug(scene, x, y, z, floor, hex = '#e2e8f0', label = 'Woven Rug') {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const tex = createModernRugTexture(hex, '#334155');
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.02, 1.8));
  mesh.position.y = 0.01;
  g.add(mesh);
  return makeFlammableNode(scene, g, {
    name: label, floor, map: tex, roughness: 0.92, density: 1.3,
    materialType: 'fabric', ignitionTemp: 230, burnRate: 1.35, heatYield: 1.1, sootYield: 1.3, absorbency: 0.42
  });
}

function createBookshelf(scene, x, y, z, floor, woodTex) {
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
  const tex = woodTex ?? createWoodTextures('walnut', [1, 2]);
  return makeFlammableNode(scene, g, {
    name: 'Bookshelf', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.58, density: 1.35,
    materialType: 'wood', ignitionTemp: 255, burnRate: 0.88, heatYield: 1.25, absorbency: 0.2, shatterType: 'wood'
  });
}

function createDetailedBed(scene, x, y, z, floor) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const tex = createFabricTexture('#e2e8f0', [4, 4]);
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
    name: 'Queen Bed', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.88, density: 1.25,
    materialType: 'fabric', ignitionTemp: 240, burnRate: 0.95, heatYield: 1.35, sootYield: 1.5, absorbency: 0.38
  });
}

function createDetailedDesk(scene, x, y, z, floor, label = 'Study Desk', woodTex) {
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
  const tex = woodTex ?? createWoodTextures('walnut', [2, 1]);
  return makeFlammableNode(scene, g, {
    name: label, floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.5, density: 1.18,
    materialType: 'wood', ignitionTemp: 275, burnRate: 0.75, heatYield: 1.05, absorbency: 0.12, shatterType: 'wood'
  });
}

function createNightstand(scene, x, y, z, floor, woodTex) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.54, 0.46));
  body.position.y = 0.28;
  g.add(body);
  const tex = woodTex ?? createWoodTextures('walnut', [1, 1]);
  return makeFlammableNode(scene, g, {
    name: 'Nightstand', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.55, density: 0.62,
    materialType: 'wood', ignitionTemp: 270, burnRate: 0.85, absorbency: 0.14, shatterType: 'wood'
  });
}

function createDetailedCrates(scene, x, y, z, floor, label = 'Timber Crates', scale = 1.0, customTex = null, density = 0.38, materialType = 'wood') {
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
  const tex = customTex ?? createWoodTextures('birch', [1, 1]);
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
  });
}

function createPunchingBag(scene, x, y, z, floor) {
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

  const leatherTex = createLeatherTexture('#881337');
  g.add(bag, topCap, botCap, strap);
  return makeFlammableNode(scene, g, { name: 'Punching Bag', floor, map: leatherTex, roughness: 0.45, isHanging: true, density: 1.6 });
}

function createTVStand(scene, x, y, z, floor, woodTex) {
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
  const tex = woodTex ?? createWoodTextures('walnut', [2, 1]);
  return makeFlammableNode(scene, g, { name: 'TV Console', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.5, density: 1.18 });
}

function createFloorLamp(scene, x, y, z, floor) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.05, 12));
  base.position.y = 0.025;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.48, 8));
  pole.position.y = 0.76;
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.24, 0.34, 12));
  shade.position.y = 1.56;
  g.add(base, pole, shade);
  const tex = createFabricTexture('#fef3c7', [2, 2]);
  return makeFlammableNode(scene, g, { name: 'Floor Lamp', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.65, density: 1.5 });
}

function createPottedPlant(scene, x, y, z, floor, scale = 1.0, supportedBy = null) {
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
    name: 'Potted Plant', floor, map: createFoliageTexture(), roughness: 0.7, supportedBy, density: 1.45,
    materialType: 'ceramic', ignitionTemp: 250, burnRate: 1.05, shatterType: 'ceramic'
  });
}

function createWallArt(scene, x, y, z, floor, name, accentA = '#0284c7', accentB = '#f97316', supportBlock = null, density = 0.42) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.64, 0.04));
  g.add(frame);
  return makeFlammableNode(scene, g, {
    name,
    floor,
    map: createModernArtTexture('#f8fafc', accentA, accentB),
    roughness: 0.4,
    supportBlock,
    density,
    materialType: 'wood',
    ignitionTemp: 225,
    burnRate: 1.35,
    shatterType: 'wood'
  });
}

function createOfficeChair(scene, x, y, z, floor) {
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
  const tex = createFabricTexture('#1e293b', [3, 3]);
  return makeFlammableNode(scene, g, {
    name: 'Office Chair', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.7, density: 0.48,
    materialType: 'fabric', ignitionTemp: 245, burnRate: 1.15, sootYield: 1.4, absorbency: 0.25
  });
}

function createDresser(scene, x, y, z, floor, woodTex) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.52, 1.05, 1.15));
  body.position.y = 0.525;
  g.add(body);
  const tex = woodTex ?? createWoodTextures('walnut', [1, 2]);
  return makeFlammableNode(scene, g, {
    name: 'Oak Dresser', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.52, density: 1.35,
    materialType: 'wood', ignitionTemp: 280, burnRate: 0.72, heatYield: 1.15, shatterType: 'wood'
  });
}

function createLaundryBasket(scene, x, y, z, floor) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.19, 0.48, 12));
  basket.position.y = 0.24;
  g.add(basket);
  const tex = createFabricTexture('#94a3b8', [4, 3]);
  return makeFlammableNode(scene, g, {
    name: 'Laundry Basket', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.85, density: 0.28,
    materialType: 'fabric', ignitionTemp: 225, burnRate: 1.35, sootYield: 1.3, absorbency: 0.48
  });
}

function createGymMat(scene, x, y, z, floor) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const matMesh = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.03, 1.7));
  matMesh.position.y = 0.015;
  g.add(matMesh);
  return makeFlammableNode(scene, g, {
    name: 'Gym Floor Mat', floor, map: createBrushedMetalTexture('#1e293b'), roughness: 0.88, density: 1.25,
    materialType: 'fabric', ignitionTemp: 255, burnRate: 1.1, sootYield: 1.75
  });
}

function createWeightBench(scene, x, y, z, floor) {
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
    name: 'Weight Bench', floor, map: createBrushedMetalTexture('#334155'), roughness: 0.35, metalness: 0.45, density: 3.2,
    materialType: 'metal', ignitionTemp: 380, burnRate: 0.25, heatYield: 0.35, absorbency: 0
  });
}

function createBeanbag(scene, x, y, z, floor) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const tex = createFabricTexture('#9a3412', [3, 3]);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.48, 0.52, 12, 4));
  body.position.y = 0.26;
  g.add(body);
  return makeFlammableNode(scene, g, {
    name: 'Lounge Beanbag', floor, map: tex.map, bumpMap: tex.bumpMap, roughness: 0.9, density: 0.18,
    materialType: 'fabric', ignitionTemp: 225, burnRate: 1.4, heatYield: 1.25, sootYield: 1.65, absorbency: 0.3
  });
}
