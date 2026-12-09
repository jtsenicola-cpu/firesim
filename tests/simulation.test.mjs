import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { WaterGrid, transferHouseEdgeOutflowsToOutdoor, coupleOutdoorToHouseFloor0 } from '../engine/fluid-grid.js';
import { TerrainDeformer } from '../engine/terrain.js';
import { ArticulatedRagdoll, RAGDOLL_NODES } from '../engine/ragdoll.js';
import { EngineWorld, validateMapSchema } from '../engine/world.js';
import { MatchEventDirector, MATCH_EVENT_CATALOG } from '../game/match-events.js';
import { CombatJuiceManager } from '../game/combat-juice.js';
import { stepThermalCompartments, coolCompartmentGas, suppressItemWithWater, computeRadiativePower, computeBurnCurveMultiplier, FLASHOVER_TEMP, UPPER_LAYER_FLASHOVER_TEMP, AMBIENT_TEMP } from '../engine/thermal.js';
import { CharField } from '../engine/char-field.js';
import { damageBlock, applyCollapseImpactDamage, applyBlastLoadToBlocks, evaluateSlabSupport, computeWallHoleSubBoxes, stepStructuralIntegrity, MIN_THERMAL_INTEGRITY } from '../engine/destruction.js';
import {
  WATER_DENSITY,
  GRAVITY,
  computeEffectiveDensity,
  computeOrientedHalfHeight,
  computeBuoyancyStep,
  shouldFloatRelease
} from '../engine/buoyancy.js';
import { MATERIAL_PHYSICS, detectBodyImpact } from '../engine/impact.js';
import { HOUSE_CONFIGS, HOUSE_WIDTH, HOUSE_DEPTH, HOUSE_SPACING, computeHouseBounds, findHouseAt } from '../neighborhood.js';
import {
  createTornado,
  computeTornadoIntensity,
  stepTornado,
  getFunnelCenterAtHeight,
  computeTornadoWindAt,
  computeTornadoBodyForce,
  computeTornadoStructuralDamage,
  shouldTornadoShatterWindow
} from '../engine/tornado.js';
import {
  createFlashFlood,
  boostFlashFlood,
  stepFlashFlood,
  computeFloodSurfaceAt,
  computeFloodBodyForce,
  computeFloodStructuralDamage,
  shouldFloodShatterWindow,
  createEarthquake,
  triggerEarthquakeAftershock,
  stepEarthquake,
  computeQuakeGroundAccel,
  computeQuakeBodyForce,
  computeQuakeStructuralDamage,
  shouldQuakeShatterWindow,
  createMeteor,
  stepMeteor,
  computeMeteorImpactDamage,
  computeMeteorBlastForce,
  shouldMeteorShatterWindow
} from '../engine/disasters.js';
import {
  GAME_MODES,
  DEATHMATCH_KILL_LIMIT,
  SWIM_WAIST_DEPTH,
  ARENA_AREA_SCALE,
  ARENA_BOUNDS,
  ARENA_CENTER,
  FISTS_SPEC,
  FIRE_DAMAGE_CONFIG,
  WEAPON_SPAWN_POINTS,
  DEFAULT_FIRE_HAZARD_POINTS,
  WEAPON_TYPES,
  ALL_WEAPON_TYPES,
  WEAPON_SPECS,
  isInsideHouseFootprint,
  hasLineOfSight,
  isPositionInCoverFrom,
  findBestCoverSpot,
  shouldSeekCover,
  computeObstacleAvoidanceSteering,
  normalizeGameMode,
  normalizeWeaponType,
  createDeathmatchState,
  spawnDeathmatchWeapon,
  spawnDeathmatchFire,
  joinDeathmatchAsFighter,
  leaveDeathmatchPlayer,
  setDeathmatchPlayerInput,
  getPlayerFighter,
  findNearbyPlayerInteractable,
  evaluateEnvironmentalThrowTarget,
  chooseBestThrowableProp,
  chooseBestGroundWeapon,
  dropFighterWeapon,
  stepDeathmatch,
  restartDeathmatch
} from '../deathmatch.js';
import {
  TOWN_NAME,
  WATCHTOWER_PERCH,
  FILIPINO_BUILDINGS,
  FILIPINO_PROPS,
  WELCOME_ARCHES,
  BASKETBALL_HOOPS,
  COCONUT_PALMS,
  FIESTA_BANDERITAS,
  UTILITY_POLES,
  FILIPINO_TOWN_OBSTACLES,
  getTownCoverObstacles,
  getActiveTownObstacles,
  createFilipinoTownState,
  damageTownObject,
  damageTownPart,
  igniteTownObject,
  extinguishTownObject,
  stepTownObjects,
  stepTownStructuralIntegrity,
  syncDynamicTownObjectTransform,
  applyExplosionToTown,
  applyTornadoToTown,
  applyFloodToTown,
  applyEarthquakeToTown,
  applyMeteorToTown,
  isInsideTownObstacle,
  isInsideAnyStructure
} from '../filipino-town.js';
import { SpatialHashGrid } from '../engine/spatial-hash.js';
import { AssetPipeline, SkinnedCharacterController } from '../engine/asset-loader.js';

function assertFiniteGrid(grid) {
  for (let i = 0; i < grid.h.length; i++) {
    assert.ok(Number.isFinite(grid.h[i]), `h[${i}] must be finite`);
    assert.ok(grid.h[i] >= 0, `h[${i}] must be non-negative`);
    assert.ok(Number.isFinite(grid.vel[i]), `vel[${i}] must be finite`);
  }
}

test('WaterGrid initializes dry and finite', () => {
  const grid = new WaterGrid();
  assert.equal(grid.getTotalVolume(), 0);
  assertFiniteGrid(grid);
});

test('addWaterAt increases volume, spreads via wave step, and strictly conserves volume', () => {
  const grid = new WaterGrid();
  grid.addWaterAt(0, 0, 0.2);

  const initialVol = grid.getTotalVolume();
  assert.ok(Math.abs(initialVol - 0.2) < 1e-5, `Expected volume ~0.2, got ${initialVol}`);

  for (let i = 0; i < 60; i++) {
    grid.step(0.016, null, 22);
  }
  assertFiniteGrid(grid);

  const afterVol = grid.getTotalVolume();
  assert.ok(Math.abs(afterVol - initialVol) < 1e-4, `Volume must be conserved: ${initialVol} -> ${afterVol}`);

  const neighborAfter = grid.getDepthAt(0.6, 0.6);
  assert.ok(neighborAfter > 0, 'Wave should spread water to neighboring cells');
});

test('stairwell drainage transfers water from upper floor to lower floor while conserving total volume', () => {
  const upper = new WaterGrid();
  const lower = new WaterGrid();

  for (let i = 0; i < 8; i++) {
    upper.addWaterAt(2.8, -0.4, 0.15);
  }
  const totalStart = upper.getTotalVolume();
  assert.ok(Math.abs(totalStart - 1.2) < 1e-4);

  for (let i = 0; i < 40; i++) {
    upper.step(0.016, lower, 22);
    lower.step(0.016, null, 22);
  }

  assertFiniteGrid(upper);
  assertFiniteGrid(lower);
  const totalEnd = upper.getTotalVolume() + lower.getTotalVolume();
  assert.ok(Math.abs(totalEnd - totalStart) < 1e-3, `Combined volume must be conserved: ${totalStart} -> ${totalEnd}`);
  assert.ok(lower.getTotalVolume() > 0.2, 'Lower floor should receive substantial stairwell cascade water');
  assert.ok(upper.getTotalVolume() < totalStart, 'Upper floor volume should decrease as it drains');
});

test('high floor temperature evaporates water and drain clears grid', () => {
  const grid = new WaterGrid();
  grid.addWaterAt(0, 0, 0.08);
  const before = grid.getTotalVolume();

  for (let i = 0; i < 120; i++) {
    grid.step(0.05, null, 450);
  }

  assertFiniteGrid(grid);
  assert.ok(grid.getTotalVolume() < before, 'Hot floor should evaporate water');

  grid.drain();
  assert.equal(grid.getTotalVolume(), 0);
});

test('thermal model spreads fire, triggers flashover, and convects heat upstairs', () => {
  const flammables = [
    { name: 'Sofa', floor: 0, burning: true, temp: 400, ignitionTemp: 260, fuel: 1.0, wetness: 0, pos: { x: -1.6, y: 0, z: 0.4 } },
    { name: 'Table', floor: 0, burning: false, temp: 22, ignitionTemp: 260, fuel: 1.0, wetness: 0, pos: { x: -1.6, y: 0, z: 1.6 } },
    { name: 'FarItem', floor: 0, burning: false, temp: 22, ignitionTemp: 260, fuel: 1.0, wetness: 0, pos: { x: 2.0, y: 0, z: -2.0 } }
  ];
  const floorTemps = [22, 22, 22];
  const floorSoot = [0, 0, 0];
  const windows = [{ broken: false }, { broken: false }, { broken: false }];

  for (let i = 0; i < 600; i++) {
    stepThermalCompartments({
      dt: 0.05,
      flammables,
      floorTemps,
      floorSoot,
      windows,
      getPos: (item) => item.pos
    });
  }

  assert.equal(flammables[1].burning, true, 'Nearby table should ignite via radiative spread');
  assert.ok(floorTemps[0] > FLASHOVER_TEMP, 'Compartment should reach flashover temperature');
  assert.equal(flammables[2].burning, true, 'Far item should ignite during flashover');
  assert.ok(floorTemps[1] > 40, 'Stairwell convection should heat upper floor');
  assert.ok(floorSoot[1] > 0, 'Smoke/soot should convect to upper floor');
});

test('fire extends across hallway objects and climbs up the stairs to floor 2', () => {
  const flammables = [
    { name: 'Sofa', floor: 0, burning: true, temp: 400, ignitionTemp: 260, fuel: 1.0, wetness: 0, pos: { x: -1.7, y: 0, z: 0.3 } },
    { name: 'Hall Console', floor: 0, burning: false, temp: 22, ignitionTemp: 260, fuel: 1.0, wetness: 0, pos: { x: 0.45, y: 0, z: 0.55 } },
    { name: 'Hallway Runner', floor: 0, burning: false, temp: 22, ignitionTemp: 260, fuel: 1.0, wetness: 0, pos: { x: 1.45, y: 0, z: 1.15 } },
    { name: 'Entryway Boxes', floor: 0, burning: false, temp: 22, ignitionTemp: 260, fuel: 1.0, wetness: 0, pos: { x: 2.75, y: 0, z: 0.95 } },
    { name: 'Stairs F1 Lower', floor: 0, burning: false, temp: 22, ignitionTemp: 260, fuel: 1.0, wetness: 0, pos: { x: 3.0, y: 0.4, z: -0.2 } },
    { name: 'Stairs F1 Upper', floor: 1, burning: false, temp: 22, ignitionTemp: 260, fuel: 1.0, wetness: 0, pos: { x: 3.0, y: 1.8, z: 0.8 } },
    { name: 'Landing Bench', floor: 1, burning: false, temp: 22, ignitionTemp: 260, fuel: 1.0, wetness: 0, pos: { x: 2.55, y: 2.8, z: 1.85 } }
  ];
  const floorTemps = [22, 22, 22];
  const floorSoot = [0, 0, 0];
  const windows = [{ broken: false }, { broken: false }, { broken: false }];

  for (let i = 0; i < 1400; i++) {
    stepThermalCompartments({
      dt: 0.05,
      flammables,
      floorTemps,
      floorSoot,
      windows,
      getPos: (item) => item.pos
    });
  }

  assert.equal(flammables[3].burning, true, 'Entryway Boxes near stairs should ignite');
  assert.equal(flammables[4].burning, true, 'Lower stair flight should ignite');
  assert.equal(flammables[5].burning, true, 'Upper stair flight should ignite');
  assert.equal(flammables[6].burning, true, 'Floor 2 Landing Bench at top of stairs should ignite');
});

test('sealed fire depletes oxygen and broken window restores oxygen', () => {
  const flammables = [
    { name: 'Sofa', floor: 0, burning: true, temp: 500, ignitionTemp: 260, fuel: 1.0, wetness: 0, pos: { x: 0, y: 0, z: 0 } }
  ];
  const floorTemps = [350, 22, 22];
  const floorSoot = [0, 0, 0];
  const floorO2 = [0.21, 0.21, 0.21];
  const windows = [{ broken: false }, { broken: false }, { broken: false }];

  for (let i = 0; i < 300; i++) {
    stepThermalCompartments({
      dt: 0.05,
      flammables,
      floorTemps,
      floorSoot,
      floorO2,
      windows,
      getPos: (item) => item.pos
    });
  }
  const depletedO2 = floorO2[0];
  assert.ok(depletedO2 < 0.16, `Sealed fire should deplete O2 below 0.16, got ${depletedO2}`);

  windows[0].broken = true;
  for (let i = 0; i < 200; i++) {
    stepThermalCompartments({
      dt: 0.05,
      flammables,
      floorTemps,
      floorSoot,
      floorO2,
      windows,
      getPos: (item) => item.pos
    });
  }
  assert.ok(floorO2[0] > depletedO2, 'Breaking window should replenish oxygen');
});

test('small spills form localized puddles while heavy water floods the room', () => {
  const puddleGrid = new WaterGrid();
  puddleGrid.addWaterAt(-1.6, 0.4, 0.015);
  for (let i = 0; i < 60; i++) puddleGrid.step(0.016, null, 22);

  assert.ok(puddleGrid.getDepthAt(-1.6, 0.4) > 0, 'Puddle should remain at spray point');
  assert.equal(puddleGrid.getDepthAt(3.0, -2.0), 0, 'Small puddle should not flood far corner');

  const floodGrid = new WaterGrid();
  for (let i = 0; i < 60; i++) floodGrid.addWaterAt(-1.6, 0.4, 0.25);
  for (let i = 0; i < 180; i++) floodGrid.step(0.03, null, 22);

  assert.ok(floodGrid.getDepthAt(2.5, -1.5) > 0.005, 'Excessive water should overflow puddles and flood the room');
});

test('deep lower-floor flood overflows upward into the upper floor', () => {
  const f1 = new WaterGrid();
  const f2 = new WaterGrid();

  // Fill f1 cells beyond floorHeight (2.8m)
  f1.h.fill(2.9);
  for (let i = 0; i < 20; i++) {
    f1.step(0.016, null, 22, f2, 2.8);
    f2.step(0.016, null, 22, null, 2.8);
  }

  assert.ok(f2.getTotalVolume() > 10, 'Excess floodwater above 2.8m should rise onto Floor 2');
});

test('destroying load-bearing walls on lower floor collapses upper floors', () => {
  const blocks = [
    { id: 0, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false },
    { id: 1, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false },
    { id: 2, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false },
    { id: 3, floor: 1, isLoadBearing: false, isSlab: true, integrity: 1.0, destroyed: false },
    { id: 4, floor: 1, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false },
    { id: 5, floor: 2, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false },
    { id: 6, floor: 2, isLoadBearing: false, isSlab: true, isRoof: true, integrity: 1.0, destroyed: false }
  ];
  const collapsed = [];
  damageBlock(blocks[0], 1.0);
  damageBlock(blocks[1], 1.0); // 1/3 = 0.33 < 0.42 threshold on floor 0

  const result = stepStructuralIntegrity({
    dt: 0.016,
    blocks,
    floorTemps: [22, 22, 22],
    numFloors: 3,
    onFloorCollapse: (f) => collapsed.push(f)
  });

  assert.equal(result[1], true, 'Floor 1 (supported by Floor 0 walls) should collapse');
  assert.equal(result[2], true, 'Floor 2 should also collapse');
  assert.deepEqual(collapsed, [1]);
  assert.equal(blocks[2].destroyed, false, 'Remaining Floor 0 wall stays standing');
  assert.equal(blocks[3].destroyed, true, 'Floor 1 slab should collapse');
  assert.equal(blocks[4].destroyed, true, 'Floor 1 wall should collapse');
  assert.equal(blocks[6].destroyed, true, 'Roof should collapse');
});

test('breached floor slab drains water downward as a waterfall while conserving volume', () => {
  const upper = new WaterGrid();
  const lower = new WaterGrid();

  for (let i = 0; i < 6; i++) {
    upper.addWaterAt(-1.2, 0.2, 0.12);
  }
  const startVol = upper.getTotalVolume();
  upper.setBreachedRect(-2.0, 0.0, -1.0, 1.0);

  let sawSpill = false;
  for (let i = 0; i < 30; i++) {
    upper.step(0.03, lower, 22);
    if (upper.spillPoints.length > 0) sawSpill = true;
    lower.step(0.03, null, 22);
  }

  assert.equal(sawSpill, true, 'Breached slab should emit waterfall spill points');
  const endVol = upper.getTotalVolume() + lower.getTotalVolume();
  assert.ok(Math.abs(endVol - startVol) < 1e-3, `Volume must be conserved across waterfall: ${startVol} -> ${endVol}`);
  assert.ok(lower.getTotalVolume() > 0.3, 'Lower floor should receive waterfall water through breached slab');
});

test('stagedCollapse applies progressive sag and staggers upper-floor block destruction', () => {
  const blocks = [
    { id: 0, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false },
    { id: 1, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false },
    { id: 2, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false },
    { id: 3, floor: 1, isLoadBearing: false, isSlab: true, integrity: 1.0, destroyed: false },
    { id: 4, floor: 2, isLoadBearing: true, isSlab: false, isRoof: true, integrity: 1.0, destroyed: false }
  ];

  damageBlock(blocks[0], 1.0);
  damageBlock(blocks[1], 1.0);

  stepStructuralIntegrity({
    dt: 0.016,
    blocks,
    floorTemps: [22, 22, 22],
    numFloors: 3,
    stagedCollapse: true
  });

  assert.equal(blocks[3].collapsing, true, 'Floor 1 slab should enter collapsing state');
  assert.equal(blocks[3].destroyed, false, 'Staged collapse should stagger destruction over time');
  assert.equal(blocks[3].sagAmount, 1.0, 'Collapsing block should have full sagAmount');

  for (let i = 0; i < 60; i++) {
    stepStructuralIntegrity({
      dt: 0.03,
      blocks,
      floorTemps: [22, 22, 22],
      numFloors: 3,
      stagedCollapse: true
    });
  }

  assert.equal(blocks[3].destroyed, true, 'Floor 1 slab should finish collapsing');
  assert.equal(blocks[4].destroyed, true, 'Upper roof block should finish collapsing');
});

test('splash impulse generates outward wave velocity and foam while strictly conserving volume', () => {
  const grid = new WaterGrid();
  grid.h.fill(0.08);
  const startVol = grid.getTotalVolume();

  grid.addSplashImpulse(0, 0, 1.0, 0.7);
  assert.ok(Math.abs(grid.getTotalVolume() - startVol) < 1e-6, 'Splash impulse must not create or destroy water');

  // Check immediate outward radial wave velocity before crest passes +-0.35m
  for (let i = 0; i < 4; i++) {
    grid.step(0.016, null, 22);
  }
  const velRight = grid.getVelocityAt(0.35, 0);
  const velLeft = grid.getVelocityAt(-0.35, 0);
  assert.ok(velRight.x > 0.02, `Expected positive outward velocity at +X, got ${velRight.x}`);
  assert.ok(velLeft.x < -0.02, `Expected negative outward velocity at -X, got ${velLeft.x}`);

  for (let i = 0; i < 16; i++) {
    grid.step(0.016, null, 22);
  }
  assertFiniteGrid(grid);
  assert.ok(Math.abs(grid.getTotalVolume() - startVol) < 1e-4, 'Volume must stay conserved after splash waves');

  let maxFoam = 0;
  for (let i = 0; i < grid.foam.length; i++) {
    if (grid.foam[i] > maxFoam) maxFoam = grid.foam[i];
  }
  assert.ok(maxFoam > 0.1, `Expected splash impact foam > 0.1, got ${maxFoam}`);
});

test('substepped shallow-water solver is dt-invariant and stable at coarse dt=0.05s', () => {
  const coarse = new WaterGrid();
  const fine = new WaterGrid();
  coarse.addWaterAt(0, 0, 1.2);
  fine.addWaterAt(0, 0, 1.2);

  for (let i = 0; i < 20; i++) coarse.step(0.05, null, 22);
  for (let i = 0; i < 100; i++) fine.step(0.01, null, 22);

  assertFiniteGrid(coarse);
  assertFiniteGrid(fine);
  assert.ok(Math.abs(coarse.getTotalVolume() - 1.2) < 1e-4);
  assert.ok(Math.abs(fine.getTotalVolume() - 1.2) < 1e-4);

  const coarseEdge = coarse.getDepthAt(0.9, 0);
  const fineEdge = fine.getDepthAt(0.9, 0);
  assert.ok(coarseEdge > 0 && fineEdge > 0, 'Both coarse and fine steps should propagate wave to x=0.9');
  assert.ok(
    Math.abs(coarseEdge - fineEdge) < 0.004,
    `Coarse (${coarseEdge}) and fine (${fineEdge}) depths should closely match`
  );
});

test('localized floor wetness tracks puddles, dries under heat, and boiling generates foam', () => {
  const grid = new WaterGrid();
  grid.addWaterAt(-1.6, 0.4, 0.03);
  for (let i = 0; i < 20; i++) grid.step(0.016, null, 22);

  const ixWet = Math.floor(((-1.6 + grid.width * 0.5) / grid.width) * grid.nx);
  const izWet = Math.floor(((0.4 + grid.depth * 0.5) / grid.depth) * grid.nz);
  const ixDry = Math.floor(((3.0 + grid.width * 0.5) / grid.width) * grid.nx);
  const izDry = Math.floor(((-2.0 + grid.depth * 0.5) / grid.depth) * grid.nz);

  const wetAtPuddle = grid.wetness[izWet * grid.nx + ixWet];
  const wetAtFarCorner = grid.wetness[izDry * grid.nx + ixDry];
  assert.ok(wetAtPuddle > 0.5, `Expected high wetness at puddle, got ${wetAtPuddle}`);
  assert.equal(wetAtFarCorner, 0, 'Far dry corner should have zero wetness');

  // Hot floor induces boiling foam while water is present, then dries floor once evaporated
  grid.step(0.05, null, 280);
  const boilFoam = grid.foam[izWet * grid.nx + ixWet];
  assert.ok(boilFoam > 0.05, `Expected boiling foam on hot wet cell, got ${boilFoam}`);

  for (let i = 0; i < 260; i++) grid.step(0.05, null, 450);
  assert.ok(grid.wetness[izWet * grid.nx + ixWet] < wetAtPuddle, 'Hot floor should dry residual wetness over time');
});

test('WaterGrid blocks flow through wall/furniture obstacles and spills off open edges', () => {
  const upper = new WaterGrid();
  const lower = new WaterGrid();
  // Block a vertical wall across x = [0.0, 0.5], z = [-2.8, 2.8]
  upper.setObstacleRect(0.0, 0.5, -2.8, 2.8, true);
  upper.addWaterAt(-1.0, 0.0, 0.9);
  for (let i = 0; i < 60; i++) upper.step(0.02, null, 22);

  assert.equal(upper.getDepthAt(0.25, 0.0), 0, 'Blocked wall cell should remain dry');
  assert.equal(upper.getDepthAt(1.2, 0.0), 0, 'Water should not pass through sealed obstacle wall');

  // Open left edge and verify water drains off the open slab edge onto lowerGrid
  upper.setOpenEdges({ left: true });
  upper.addWaterAt(-3.6, 0.0, 0.8);
  let sawEdgeSpill = false;
  for (let i = 0; i < 40; i++) {
    upper.step(0.03, lower, 22);
    if (upper.spillPoints.some((sp) => sp.isEdge)) sawEdgeSpill = true;
  }
  assert.equal(sawEdgeSpill, true, 'Open edge should emit edge spilloff');
  assert.ok(lower.getTotalVolume() > 0.05, 'Lower floor should catch water spilling off open edge');
});

test('localized spatial load-path collapse drops unsupported side while preserving supported side', () => {
  const blocks = [
    { id: 0, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: -3.5, y: 1.4, z: 0 } },
    { id: 1, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: 3.5, y: 1.4, z: 0 } },
    { id: 2, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: 3.5, y: 1.4, z: 2.0 } },
    { id: 3, floor: 1, isLoadBearing: false, isSlab: true, integrity: 1.0, destroyed: false, origPos: { x: -3.2, y: 2.7, z: 0 } },
    { id: 4, floor: 1, isLoadBearing: false, isSlab: true, integrity: 1.0, destroyed: false, origPos: { x: 3.2, y: 2.7, z: 0 } }
  ];

  // Destroy only the left-side wall (2/3 = 0.67 >= 0.42 floor-wide, so global collapse shouldn't trigger)
  damageBlock(blocks[0], 1.0);
  stepStructuralIntegrity({
    dt: 0.016,
    blocks,
    floorTemps: [22, 22, 22],
    numFloors: 3
  });

  assert.equal(blocks[3].destroyed, true, 'Unsupported left upper slab should collapse locally');
  assert.equal(blocks[4].destroyed, false, 'Supported right upper slab should remain intact');
});

test('addWaterAt avoids trapping water inside blocked obstacle cells while conserving total volume', () => {
  const grid = new WaterGrid();
  // Place a blocked sofa footprint around (-1.5, 0.3)
  grid.setObstacleRect(-2.0, -1.0, -0.1, 0.7, true);
  // Inject directly on the obstacle boundary/interior
  grid.addWaterAt(-1.2, 0.3, 0.35);

  const vol = grid.getTotalVolume();
  assert.ok(Math.abs(vol - 0.35) < 1e-5, `Expected strict volume conservation 0.35, got ${vol}`);
  assert.equal(grid.getDepthAt(-1.5, 0.3), 0, 'Interior blocked cell must not trap injected water');

  for (let i = 0; i < 40; i++) grid.step(0.02, null, 22);
  assertFiniteGrid(grid);
  assert.ok(Math.abs(grid.getTotalVolume() - 0.35) < 1e-4, 'Volume must stay conserved after flowing around obstacle');
});

test('per-segment open edge rect spills only through breached wall span while retaining water at intact walls', () => {
  const upper = new WaterGrid();
  const lower = new WaterGrid();

  // Breach only one back-wall segment around x in [-2.0, 0.0], z near -2.8
  upper.setOpenEdgeRect(-2.0, 0.0, -2.8, -2.5, true);

  // Water near an intact back-wall segment (x = 2.0, z = -2.65) stays retained
  upper.addWaterAt(1.8, -2.6, 0.12);
  for (let i = 0; i < 15; i++) upper.step(0.02, lower, 22);
  const volAfterIntact = lower.getTotalVolume();
  assert.equal(volAfterIntact, 0, 'Intact wall edge must not spill water');

  // Water near the breached back-wall segment spills through to lower floor
  upper.addWaterAt(-1.0, -2.65, 0.6);
  let sawEdgeSpill = false;
  for (let i = 0; i < 35; i++) {
    upper.step(0.03, lower, 22);
    if (upper.spillPoints.some((sp) => sp.isEdge)) sawEdgeSpill = true;
  }
  assert.equal(sawEdgeSpill, true, 'Breached back-wall segment should emit edge spilloff');
  assert.ok(lower.getTotalVolume() > 0.08, 'Lower floor should catch water spilling through breached wall segment');
});

test('breached exterior walls increase compartment ventilation and oxygen inflow in thermal solver', () => {
  const sealedO2 = [0.10, 0.21, 0.21];
  const breachedO2 = [0.10, 0.21, 0.21];
  const sealedTemps = [400, 22, 22];
  const breachedTemps = [400, 22, 22];
  const windows = [{ broken: false }, { broken: false }, { broken: false }];

  for (let i = 0; i < 80; i++) {
    stepThermalCompartments({
      dt: 0.05,
      flammables: [],
      floorTemps: sealedTemps,
      floorSoot: [0.5, 0, 0],
      floorO2: sealedO2,
      windows,
      wallVentFactor: [0, 0, 0],
      getPos: () => ({ x: 0, y: 0, z: 0 })
    });
    stepThermalCompartments({
      dt: 0.05,
      flammables: [],
      floorTemps: breachedTemps,
      floorSoot: [0.5, 0, 0],
      floorO2: breachedO2,
      windows,
      wallVentFactor: [0.5, 0, 0],
      getPos: () => ({ x: 0, y: 0, z: 0 })
    });
  }

  assert.ok(breachedO2[0] > sealedO2[0] + 0.03, 'Breached exterior walls must replenish O2 faster than sealed compartment');
  assert.ok(breachedTemps[0] < sealedTemps[0] - 25, 'Breached exterior walls must vent compartment heat faster');
});

test('fully breached floor drains water completely to zero with no floating residual film or wetness', () => {
  const upper = new WaterGrid();
  const lower = new WaterGrid();

  upper.addWaterAt(-1.2, 0.2, 0.45);
  upper.addWaterAt(2.8, 1.5, 0.25);
  const startVol = upper.getTotalVolume();

  // Breach the entire upper floor slab
  upper.setBreachedRect(-upper.width, upper.width, -upper.depth, upper.depth);
  for (let i = 0; i < 80; i++) {
    upper.step(0.03, lower, 22);
    lower.step(0.03, null, 22);
  }

  assertFiniteGrid(upper);
  assertFiniteGrid(lower);
  assert.equal(upper.getTotalVolume(), 0, 'Fully breached upper floor must drain to exact zero with no floating film');
  assert.equal(upper.getAverageWetness(), 0, 'Breached upper floor must have zero residual wetness');
  assert.ok(Math.abs(lower.getTotalVolume() - startVol) < 1e-3, `Lower floor must catch all drained volume: ${startVol} -> ${lower.getTotalVolume()}`);
});

test('stepStructuralIntegrity distinguishes full floor collapse from localized collapse and reports collapse reason', () => {
  const localBlocks = [
    { id: 0, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: -3.5, y: 1.4, z: 0 } },
    { id: 1, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: 3.5, y: 1.4, z: 0 } },
    { id: 2, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: 3.5, y: 1.4, z: 2.0 } },
    { id: 3, floor: 1, isLoadBearing: false, isSlab: true, integrity: 1.0, destroyed: false, origPos: { x: -3.2, y: 2.7, z: 0 } },
    { id: 4, floor: 1, isLoadBearing: false, isSlab: true, integrity: 1.0, destroyed: false, origPos: { x: 3.2, y: 2.7, z: 0 } }
  ];
  const localEvents = [];
  const reasons = [];
  damageBlock(localBlocks[0], 1.0);
  stepStructuralIntegrity({
    dt: 0.016,
    blocks: localBlocks,
    floorTemps: [22, 22, 22],
    numFloors: 3,
    onBlockDestroyed: (_b, reason) => reasons.push(reason),
    onFloorCollapse: (f, isFullFloor) => localEvents.push({ f, isFullFloor })
  });
  assert.deepEqual(localEvents, [{ f: 1, isFullFloor: false }]);
  assert.deepEqual(reasons, ['collapse']);

  const fullEvents = [];
  damageBlock(localBlocks[1], 1.0);
  stepStructuralIntegrity({
    dt: 0.016,
    blocks: localBlocks,
    floorTemps: [22, 22, 22],
    numFloors: 3,
    onFloorCollapse: (f, isFullFloor) => fullEvents.push({ f, isFullFloor })
  });
  assert.deepEqual(fullEvents, [{ f: 1, isFullFloor: true }]);
});

test('upper load-bearing wall over stairwell cutout collapses when lower wall beneath it is destroyed', () => {
  const blocks = [
    // Floor 0 back walls remain intact (4/7 >= 0.42), right walls under stairwell are destroyed
    { id: 0, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: -3.075, y: 1.4, z: -2.85 } },
    { id: 1, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: -1.025, y: 1.4, z: -2.85 } },
    { id: 2, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: 1.025, y: 1.4, z: -2.85 } },
    { id: 3, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: 3.075, y: 1.4, z: -2.85 } },
    { id: 4, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: 4.05, y: 1.4, z: -1.93 } },
    { id: 5, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: 4.05, y: 1.4, z: 0.0 } },
    { id: 6, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: 4.05, y: 1.4, z: 1.93 } },
    // Floor 1 slabs (stairwell cutout is x > 2.1, z < 0.6)
    { id: 7, floor: 1, isLoadBearing: false, isSlab: true, width: 6.2, depth: 5.8, integrity: 1.0, destroyed: false, origPos: { x: -1.0, y: 2.71, z: 0 } },
    { id: 8, floor: 1, isLoadBearing: false, isSlab: true, width: 2.0, depth: 2.3, integrity: 1.0, destroyed: false, origPos: { x: 3.1, y: 2.71, z: 1.75 } },
    // Floor 1 upper right walls over stairwell cutout & back wall supported on mainSlab
    { id: 9, floor: 1, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: 4.05, y: 4.2, z: -1.93 } },
    { id: 10, floor: 1, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: 4.05, y: 4.2, z: 0.0 } },
    { id: 11, floor: 1, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: -1.025, y: 4.2, z: -2.85 } }
  ];

  // Destroy all 3 Floor 0 right walls
  damageBlock(blocks[4], 1.0);
  damageBlock(blocks[5], 1.0);
  damageBlock(blocks[6], 1.0);

  stepStructuralIntegrity({
    dt: 0.016,
    blocks,
    floorTemps: [22, 22, 22],
    numFloors: 3
  });

  assert.equal(blocks[8].destroyed, true, 'Unsupported front landing must collapse');
  assert.equal(blocks[9].destroyed, true, 'Upper right wall over stairwell cutout must not float');
  assert.equal(blocks[10].destroyed, true, 'Upper right wall over stairwell cutout must not float');
  assert.equal(blocks[7].destroyed, false, 'Main slab supported by intact back walls stays intact');
  assert.equal(blocks[11].destroyed, false, 'Upper back wall directly above intact lower back wall stays intact');
});

test('light objects float at Archimedes equilibrium waterline while heavy objects sink to the floor', () => {
  const waterDepth = 1.2;
  const surfaceY = waterDepth;
  const dt = 1 / 60;

  function simulateBody({ density, halfH, startY }) {
    let y = startY;
    let vy = 0;
    let floating = false;
    for (let i = 0; i < 360; i++) {
      const res = computeBuoyancyStep({
        y,
        halfH,
        density,
        linvel: { x: 0, y: vy, z: 0 },
        waterDepth,
        surfaceY,
        dt,
        bobPhase: 0
      });
      vy -= GRAVITY * dt;
      if (res) {
        vy += res.dv.y;
        floating = res.isFloating;
      }
      y += vy * dt;
      if (y < halfH) {
        y = halfH;
        if (vy < 0) vy = 0;
      }
    }
    return { y, vy, floating, submergedFraction: Math.max(0, Math.min(1, (surfaceY - (y - halfH)) / (2 * halfH))) };
  }

  // Ultra-light beanbag/cardboard (density 0.20) dropped from floor rises and floats ~20% submerged
  const lightBox = simulateBody({ density: 0.20, halfH: 0.25, startY: 0.25 });
  assert.equal(lightBox.floating, true, 'Light box must be marked floating');
  assert.ok(lightBox.y > 1.0, `Light box center should float high near surface (1.2m), got y=${lightBox.y}`);
  assert.ok(
    Math.abs(lightBox.submergedFraction - 0.20) < 0.05,
    `Light box (rho=0.20) should settle near 20% submerged, got ${lightBox.submergedFraction}`
  );

  // Medium-light wooden table/crate (density 0.60) floats ~60% submerged
  const woodCrate = simulateBody({ density: 0.60, halfH: 0.25, startY: 0.9 });
  assert.equal(woodCrate.floating, true, 'Wooden crate must float');
  assert.ok(
    Math.abs(woodCrate.submergedFraction - 0.60) < 0.06,
    `Wood crate (rho=0.60) should settle near 60% submerged, got ${woodCrate.submergedFraction}`
  );
  assert.ok(lightBox.y > woodCrate.y + 0.12, 'Lighter object must ride visibly higher than denser buoyant object');

  // Heavy toolbox/rubble (density 2.2) dropped from water surface sinks to the floor
  const heavyToolbox = simulateBody({ density: 2.2, halfH: 0.15, startY: 1.1 });
  assert.equal(heavyToolbox.floating, false, 'Heavy toolbox must not float');
  assert.ok(Math.abs(heavyToolbox.y - 0.15) < 1e-3, `Heavy toolbox must sink to floor (y=0.15), got y=${heavyToolbox.y}`);
});

test('shouldFloatRelease lifts light stationary objects once water exceeds draft and never lifts heavy objects', () => {
  // Light cardboard box: height 0.50m, density 0.20 -> draft = 0.10m
  assert.equal(
    shouldFloatRelease({ density: 0.20, bottomY: 0, height: 0.50, surfaceY: 0.06, waterDepth: 0.06 }),
    false,
    'Shallow water below draft should not lift light box prematurely'
  );
  assert.equal(
    shouldFloatRelease({ density: 0.20, bottomY: 0, height: 0.50, surfaceY: 0.16, waterDepth: 0.16 }),
    true,
    'Water deeper than equilibrium draft should release light box to float'
  );

  // Heavy weight bench / ceramic mug: density >= 1.0 never floats regardless of flood depth
  assert.equal(
    shouldFloatRelease({ density: 1.0, bottomY: 0, height: 0.40, surfaceY: 2.0, waterDepth: 2.0 }),
    false,
    'Neutrally dense object should not lift off floor'
  );
  assert.equal(
    shouldFloatRelease({ density: 3.2, bottomY: 0, height: 0.50, surfaceY: 2.5, waterDepth: 2.5 }),
    false,
    'Heavy weight bench must stay grounded even in 2.5m deep flood'
  );
});

test('buoyancy advects floating objects with water flow currents, wakes sleeping light bodies, and stabilizes rotation', () => {
  const dt = 1 / 60;
  let vx = 0;
  let vz = 0;
  for (let i = 0; i < 60; i++) {
    const res = computeBuoyancyStep({
      y: 0.55,
      halfH: 0.2,
      density: 0.3,
      linvel: { x: vx, y: 0, z: vz },
      waterDepth: 0.65,
      surfaceY: 0.65,
      waterVx: 1.2,
      waterVz: -0.6,
      dt
    });
    assert.ok(res && res.shouldWake, 'Buoyant body in flowing floodwater should wake from sleep');
    vx += res.dv.x;
    vz += res.dv.z;
  }
  assert.ok(vx > 0.85, `Floating object should drift with +X current, got vx=${vx}`);
  assert.ok(vz < -0.42, `Floating object should drift with -Z current, got vz=${vz}`);

  // Heavy sleeping body resting in calm water must NOT spuriously wake
  const heavyCalm = computeBuoyancyStep({
    y: 0.2,
    halfH: 0.2,
    density: 2.0,
    linvel: { x: 0, y: 0, z: 0 },
    waterDepth: 0.8,
    surfaceY: 0.8,
    waterVx: 0,
    waterVz: 0,
    dt
  });
  assert.ok(heavyCalm);
  assert.equal(heavyCalm.shouldWake, false, 'Heavy submerged body in calm water should not wake');

  // Tilted buoyant box receives restoring righting angular velocity toward upright
  const tiltedQuat = { x: 0, y: 0, z: Math.sin(0.35), w: Math.cos(0.35) }; // tilted +0.7 rad around Z
  const righting = computeBuoyancyStep({
    y: 0.5,
    halfH: 0.2,
    density: 0.4,
    linvel: { x: 0, y: 0, z: 0 },
    angvel: { x: 0, y: 0, z: 0 },
    quat: tiltedQuat,
    waterDepth: 0.6,
    surfaceY: 0.6,
    dt
  });
  assert.ok(righting.nextAngVel.z < 0, `Tilted +Z buoyant box must receive restoring -Z angular velocity, got ${righting.nextAngVel.z}`);

  // Coarse dt=0.05s remains strictly finite and non-explosive for ultra-light thin objects
  let yThin = 0.03;
  let vyThin = 0;
  for (let i = 0; i < 120; i++) {
    const res = computeBuoyancyStep({
      y: yThin,
      halfH: 0.03,
      density: 0.25,
      linvel: { x: 0, y: vyThin, z: 0 },
      waterDepth: 0.4,
      surfaceY: 0.4,
      dt: 0.05
    });
    vyThin -= GRAVITY * 0.05;
    if (res) vyThin += res.dv.y;
    yThin += vyThin * 0.05;
    assert.ok(Number.isFinite(yThin) && Number.isFinite(vyThin), 'Coarse dt buoyancy must remain finite');
  }
  assert.ok(Math.abs(yThin - 0.4) < 0.06, `Thin light object should settle cleanly at waterline 0.4m, got ${yThin}`);
});

test('computeOrientedHalfHeight accounts for 3D box orientation and WaterGrid.sampleSurfaceAt is bounded and smooth', () => {
  const halfExtents = { x: 0.6, y: 0.1, z: 0.3 };
  assert.ok(Math.abs(computeOrientedHalfHeight(halfExtents, { x: 0, y: 0, z: 0, w: 1 }) - 0.1) < 1e-6);

  // Rotate 90 degrees around Z: local X (0.6) becomes vertical Y
  const rotZ90 = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
  assert.ok(Math.abs(computeOrientedHalfHeight(halfExtents, rotZ90) - 0.6) < 1e-6);

  const grid = new WaterGrid();
  grid.h.fill(0.5);
  const inside = grid.sampleSurfaceAt(0, 0);
  assert.ok(inside && Math.abs(inside.depth - 0.5) < 1e-5, 'Inside building footprint should return smooth water depth');
  assert.equal(grid.sampleSurfaceAt(-4.5, 0), null, 'Outside cutaway left edge must return null so objects never float in mid-air');
  assert.equal(grid.sampleSurfaceAt(0, 3.2), null, 'Outside cutaway front edge must return null');
  assert.equal(WATER_DENSITY, 1.0);
});

test('load redistribution raises wall stress and accelerates thermal weakening on overloaded supports', () => {
  const intactFloor = [
    { id: 0, floor: 0, isLoadBearing: true, isSlab: false, materialType: 'plaster_masonry', integrity: 1.0, destroyed: false },
    { id: 1, floor: 0, isLoadBearing: true, isSlab: false, materialType: 'plaster_masonry', integrity: 1.0, destroyed: false },
    { id: 2, floor: 0, isLoadBearing: true, isSlab: false, materialType: 'plaster_masonry', integrity: 1.0, destroyed: false },
    { id: 3, floor: 0, isLoadBearing: true, isSlab: false, materialType: 'plaster_masonry', integrity: 1.0, destroyed: false }
  ];
  const overloadedFloor = [
    { id: 0, floor: 0, isLoadBearing: true, isSlab: false, materialType: 'plaster_masonry', integrity: 0.0, destroyed: true },
    { id: 1, floor: 0, isLoadBearing: true, isSlab: false, materialType: 'plaster_masonry', integrity: 0.0, destroyed: true },
    { id: 2, floor: 0, isLoadBearing: true, isSlab: false, materialType: 'plaster_masonry', integrity: 1.0, destroyed: false },
    { id: 3, floor: 0, isLoadBearing: true, isSlab: false, materialType: 'plaster_masonry', integrity: 1.0, destroyed: false }
  ];

  for (let i = 0; i < 60; i++) {
    stepStructuralIntegrity({ dt: 0.1, blocks: intactFloor, floorTemps: [640, 22, 22], numFloors: 3 });
    stepStructuralIntegrity({ dt: 0.1, blocks: overloadedFloor, floorTemps: [640, 22, 22], numFloors: 3 });
  }

  assert.ok(overloadedFloor[2].stress > intactFloor[2].stress + 0.15,
    `Overloaded wall must carry higher redistributed stress (${overloadedFloor[2].stress} vs ${intactFloor[2].stress})`);
  assert.ok(overloadedFloor[2].integrity < intactFloor[2].integrity,
    `Overloaded wall should degrade faster under high heat (${overloadedFloor[2].integrity} vs ${intactFloor[2].integrity})`);
});

test('hydrostatic floodwater dead load stresses upper floor slabs and accelerates failure of damaged slabs', () => {
  const drySlab = { id: 10, floor: 1, isLoadBearing: false, isSlab: true, materialType: 'timber_slab', integrity: 0.65, destroyed: false };
  const floodedSlab = { id: 11, floor: 1, isLoadBearing: false, isSlab: true, materialType: 'timber_slab', integrity: 0.65, destroyed: false };

  for (let i = 0; i < 40; i++) {
    stepStructuralIntegrity({ dt: 0.1, blocks: [drySlab], floorTemps: [22, 22, 22], numFloors: 3, floorWaterVolumes: [0, 0, 0] });
    stepStructuralIntegrity({ dt: 0.1, blocks: [floodedSlab], floorTemps: [22, 22, 22], numFloors: 3, floorWaterVolumes: [0, 140, 0] });
  }

  assert.ok(floodedSlab.stress > drySlab.stress + 0.2, 'Flooded slab should experience significant hydrostatic load stress');
  assert.ok(floodedSlab.integrity < drySlab.integrity, 'Damaged slab under deep floodwater should creep and lose integrity');
});

test('applyCollapseImpactDamage cracks weakened lower slabs for progressive pancake collapse while sparing distant slabs', () => {
  const blocks = [
    { id: 1, floor: 1, isLoadBearing: false, isSlab: true, width: 6.2, depth: 5.8, integrity: 0.35, destroyed: false, origPos: { x: -1.0, y: 2.71, z: 0 } },
    { id: 2, floor: 1, isLoadBearing: false, isSlab: true, width: 2.0, depth: 2.3, integrity: 1.0, destroyed: false, origPos: { x: 3.1, y: 2.71, z: 1.75 } }
  ];
  const reasons = [];
  const destroyed = applyCollapseImpactDamage({
    blocks,
    targetFloor: 1,
    impactPos: { x: -1.5, y: 2.8, z: 0.2 },
    impactEnergy: 1.8,
    radius: 2.5,
    onBlockDestroyed: (_b, reason) => reasons.push(reason)
  });

  assert.equal(destroyed.length, 1, 'Weakened slab directly beneath heavy impact should fracture');
  assert.equal(blocks[0].destroyed, true, 'Impacted weakened main slab should break');
  assert.deepEqual(reasons, ['impact']);
  assert.equal(blocks[1].destroyed, false, 'Intact landing outside impact zone should stay standing');
});

test('explosive solvent cans undergo BLEVE thermal rupture, spike compartment temp, and flash-ignite nearby items', () => {
  const flammables = [
    {
      name: 'Solvent Cans', floor: 2, burning: false, temp: 295, ignitionTemp: 225, fuel: 1.0, wetness: 0,
      explosive: true, ruptureTemp: 305, ruptured: false, pos: { x: 0.3, y: 5.6, z: -1.8 }
    },
    {
      name: 'Workbench', floor: 2, burning: false, temp: 40, ignitionTemp: 275, fuel: 1.0, wetness: 0,
      pos: { x: 0.5, y: 5.6, z: -1.8 }
    }
  ];
  const floorTemps = [22, 22, 340];
  const floorSoot = [0, 0, 0.1];
  const windows = [{ broken: false }, { broken: false }, { broken: false }];
  let rupturedName = null;

  for (let i = 0; i < 40; i++) {
    stepThermalCompartments({
      dt: 0.05,
      flammables,
      floorTemps,
      floorSoot,
      windows,
      getPos: (item) => item.pos,
      onRupture: (item) => { rupturedName = item.name; }
    });
  }

  assert.equal(rupturedName, 'Solvent Cans', 'Heated solvent cans should trigger onRupture BLEVE event');
  assert.equal(flammables[0].ruptured, true);
  assert.equal(flammables[1].burning, true, 'Adjacent workbench should flash-ignite from BLEVE fireball');
  assert.ok(floorTemps[2] > 420, 'BLEVE rupture should spike floor temperature');

  const drop = coolCompartmentGas(floorTemps, 2, 1.0);
  assert.ok(drop > 20, 'Water mist gas cooling should drop hot compartment air temperature');
  assert.ok(floorTemps[2] >= AMBIENT_TEMP, 'Gas cooling must never drop below ambient temperature');
});

test('porous waterlogging raises effective density while keeping buoyant items below water density and detectBodyImpact captures hard collisions', () => {
  const dryCardboard = computeEffectiveDensity(0.20, 0.0, 0.55);
  const wetCardboard = computeEffectiveDensity(0.20, 1.0, 0.55);
  assert.equal(dryCardboard, 0.20);
  assert.ok(wetCardboard > 0.55 && wetCardboard < WATER_DENSITY, `Saturated cardboard should become heavier yet stay < 1.0, got ${wetCardboard}`);

  const dryRelease = shouldFloatRelease({ density: 0.20, wetness: 0, absorbency: 0.55, bottomY: 0, height: 0.5, surfaceY: 0.18, waterDepth: 0.18 });
  const wetRelease = shouldFloatRelease({ density: 0.20, wetness: 1, absorbency: 0.55, bottomY: 0, height: 0.5, surfaceY: 0.18, waterDepth: 0.18 });
  assert.equal(dryRelease, true, 'Dry cardboard should lift in 0.18m water');
  assert.equal(wetRelease, false, 'Waterlogged cardboard needs deeper water to lift');

  // Impact detection ignores gentle motion/gravity and triggers on sudden high-speed floor collision
  const gentle = detectBodyImpact({
    prevVel: { x: 0.2, y: -0.5, z: 0 },
    currVel: { x: 0.2, y: -0.66, z: 0 },
    expectedDvY: -9.81 / 60,
    mass: 4.0
  });
  assert.equal(gentle, null, 'Normal free-fall step should not register a collision impact');

  const slam = detectBodyImpact({
    prevVel: { x: 0.3, y: -6.2, z: -0.2 },
    currVel: { x: 0.1, y: 0.5, z: -0.1 },
    expectedDvY: -9.81 / 60,
    mass: 5.0
  });
  assert.ok(slam && slam.deltaSpeed > 6.5, 'Sudden vertical stop should register a strong collision impact');
  assert.ok(slam.downwardStop > 6.0, 'Downward stop speed should be accurately captured');
  assert.ok(slam.impulse > 30, 'Impact impulse should scale with mass * deltaSpeed');
  assert.ok(MATERIAL_PHYSICS.masonry.linearDamping < 0.1, 'Air damping for masonry should be crisp and non-floaty');
});

test('prolonged extreme fire burns through timber slabs while masonry walls and concrete roof hold', () => {
  const blocks = [
    { id: 0, floor: 0, isLoadBearing: true, isSlab: false, materialType: 'plaster_masonry', integrity: 1.0, destroyed: false, origPos: { x: -3.075, y: 1.4, z: -2.85 } },
    { id: 1, floor: 0, isLoadBearing: true, isSlab: false, materialType: 'plaster_masonry', integrity: 1.0, destroyed: false, origPos: { x: -1.025, y: 1.4, z: -2.85 } },
    { id: 2, floor: 0, isLoadBearing: true, isSlab: false, materialType: 'plaster_masonry', integrity: 1.0, destroyed: false, origPos: { x: 1.025, y: 1.4, z: -2.85 } },
    { id: 3, floor: 0, isLoadBearing: true, isSlab: false, materialType: 'plaster_masonry', integrity: 1.0, destroyed: false, origPos: { x: 4.05, y: 1.4, z: 0 } },
    { id: 4, floor: 1, isLoadBearing: false, isSlab: true, materialType: 'timber_slab', width: 6.2, depth: 5.8, integrity: 1.0, destroyed: false, origPos: { x: -1.0, y: 2.71, z: 0 } },
    { id: 5, floor: 1, isLoadBearing: true, isSlab: false, materialType: 'plaster_masonry', integrity: 1.0, destroyed: false, origPos: { x: -1.025, y: 4.2, z: -2.85 } },
    { id: 6, floor: 2, isLoadBearing: false, isSlab: true, isRoof: true, materialType: 'concrete_roof', width: 8.35, depth: 5.95, integrity: 1.0, destroyed: false, origPos: { x: 0, y: 8.51, z: 0 } }
  ];
  const blockHeatExposure = new Map([
    [0, 890],
    [1, 890],
    [4, 890]
  ]);
  const destroyedEvents = [];

  // Simulate 120 seconds of full 820°C flashover across all 3 floors + direct 890°C flame contact
  for (let i = 0; i < 1200; i++) {
    stepStructuralIntegrity({
      dt: 0.1,
      blocks,
      floorTemps: [820, 820, 820],
      numFloors: 3,
      stagedCollapse: true,
      blockHeatExposure,
      onBlockDestroyed: (b, reason) => destroyedEvents.push({ id: b.id, reason })
    });
  }

  // Timber slab burns all the way through under prolonged extreme fire (option b)
  assert.equal(blocks[4].destroyed, true, 'Prolonged extreme fire should burn through timber floor slab');
  assert.ok(destroyedEvents.some((e) => e.id === 4 && e.reason === 'thermal'), 'Timber slab should fail with thermal reason');

  // Masonry walls and concrete roof still hold down to their residual structural core
  assert.equal(blocks[0].destroyed, false, 'Masonry wall must not be destroyed by fire alone');
  assert.equal(blocks[6].destroyed, false, 'Concrete roof must not be destroyed by fire alone');
  assert.ok(Math.abs(blocks[0].integrity - MIN_THERMAL_INTEGRITY.plaster_masonry) < 1e-6,
    `Masonry wall should weaken down to residual core ${MIN_THERMAL_INTEGRITY.plaster_masonry}, got ${blocks[0].integrity}`);
  assert.ok(Math.abs(blocks[6].integrity - MIN_THERMAL_INTEGRITY.concrete_roof) < 1e-6,
    `Concrete roof should weaken down to residual core ${MIN_THERMAL_INTEGRITY.concrete_roof}, got ${blocks[6].integrity}`);

  // Even a partially breached masonry wall below the thermal floor must not be finished off by fire alone
  damageBlock(blocks[1], 0.35); // 0.50 -> 0.15
  assert.equal(blocks[1].destroyed, false);
  for (let i = 0; i < 200; i++) {
    stepStructuralIntegrity({
      dt: 0.1,
      blocks,
      floorTemps: [820, 820, 820],
      numFloors: 3,
      blockHeatExposure
    });
  }
  assert.equal(blocks[1].destroyed, false, 'Fire alone must not finish off a partially breached masonry wall');
});

test('neighborhood defines 4 distinct non-overlapping houses with accurate spatial lookup', () => {
  assert.equal(HOUSE_CONFIGS.length, 4, 'Expected 4 total houses (original + 3 added houses)');
  assert.equal(HOUSE_CONFIGS[0].offsetX, 0, 'House 1 must stay anchored at x=0 for backwards compatibility');
  assert.equal(HOUSE_CONFIGS[0].offsetZ, 0);

  const houses = HOUSE_CONFIGS.map((cfg) => ({
    ...cfg,
    bounds: computeHouseBounds(cfg.offsetX, cfg.offsetZ)
  }));

  // Verify non-overlapping footprints with clear alleys between adjacent houses
  for (let i = 0; i < houses.length; i++) {
    for (let j = i + 1; j < houses.length; j++) {
      const a = houses[i].bounds;
      const b = houses[j].bounds;
      const separatedX = a.maxX < b.minX || b.maxX < a.minX;
      const separatedZ = a.maxZ < b.minZ || b.maxZ < a.minZ;
      assert.ok(separatedX || separatedZ, `Houses ${i} and ${j} footprints must not overlap`);
    }
    // Center of each house resolves back to that exact house
    const hit = findHouseAt(houses, houses[i].offsetX, houses[i].offsetZ);
    assert.equal(hit?.index, i, `Point at center of House ${i + 1} should resolve to house index ${i}`);
  }

  // Alley midpoint between House 1 and House 2 resolves to null
  assert.equal(findHouseAt(houses, HOUSE_SPACING * 0.5, 0), null, 'Alley between houses should return null');
  // Exterior beyond front/back resolves to null
  assert.equal(findHouseAt(houses, 0, HOUSE_DEPTH), null);
  assert.ok(HOUSE_SPACING > HOUSE_WIDTH + 1.5, 'Adjacent houses should have at least 1.5m alley separation');
});

test('per-house structural collapse and thermal isolation keep neighboring houses unaffected and stagger timing consistent', () => {
  const makeHouseBlocks = (offsetX, startId) => [
    { id: startId + 0, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, localX: -3.0, origPos: { x: offsetX - 3.0, y: 1.4, z: -2.85 } },
    { id: startId + 1, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, localX: 0.0, origPos: { x: offsetX, y: 1.4, z: -2.85 } },
    { id: startId + 2, floor: 0, isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, localX: 3.0, origPos: { x: offsetX + 3.0, y: 1.4, z: -2.85 } },
    { id: startId + 3, floor: 1, isLoadBearing: false, isSlab: true, integrity: 1.0, destroyed: false, localX: -1.0, origPos: { x: offsetX - 1.0, y: 2.71, z: 0 } },
    { id: startId + 4, floor: 2, isLoadBearing: false, isSlab: true, isRoof: true, integrity: 1.0, destroyed: false, localX: 0.0, origPos: { x: offsetX, y: 8.51, z: 0 } }
  ];

  const house0Blocks = makeHouseBlocks(HOUSE_CONFIGS[0].offsetX, 0);
  const house3Blocks = makeHouseBlocks(HOUSE_CONFIGS[3].offsetX, 100);

  // Trigger full Floor 1 collapse in House 4 (offsetX = 31.8) while House 1 stays intact
  damageBlock(house3Blocks[0], 1.0);
  damageBlock(house3Blocks[1], 1.0);

  stepStructuralIntegrity({ dt: 0.016, blocks: house0Blocks, floorTemps: [22, 22, 22], numFloors: 3, stagedCollapse: true });
  stepStructuralIntegrity({ dt: 0.016, blocks: house3Blocks, floorTemps: [22, 22, 22], numFloors: 3, stagedCollapse: true });

  assert.equal(house0Blocks[3].collapsing ?? false, false, 'House 1 must remain unaffected when House 4 collapses');
  assert.equal(house3Blocks[3].collapsing, true, 'House 4 upper slab should enter collapsing state');
  const h3Delay = house3Blocks[3].collapseDelay;

  // Verify House 1 with identical breach gets the exact same localX-based collapse delay as House 4
  damageBlock(house0Blocks[0], 1.0);
  damageBlock(house0Blocks[1], 1.0);
  stepStructuralIntegrity({ dt: 0.016, blocks: house0Blocks, floorTemps: [22, 22, 22], numFloors: 3, stagedCollapse: true });
  assert.ok(
    Math.abs(house0Blocks[3].collapseDelay - h3Delay) < 1e-6,
    `Collapse stagger delay should be identical regardless of house offsetX (${house0Blocks[3].collapseDelay} vs ${h3Delay})`
  );

  // Verify thermal compartments remain isolated across houses
  const h1Temps = [22, 22, 22];
  const h2Temps = [22, 22, 22];
  const h1Flammables = [{ name: 'Sofa', floor: 0, burning: true, temp: 500, ignitionTemp: 260, fuel: 1.0, wetness: 0, pos: { x: 0, y: 0, z: 0 } }];
  const h2Flammables = [{ name: 'Sofa', floor: 0, burning: false, temp: 22, ignitionTemp: 260, fuel: 1.0, wetness: 0, pos: { x: HOUSE_SPACING, y: 0, z: 0 } }];
  for (let i = 0; i < 60; i++) {
    stepThermalCompartments({ dt: 0.05, flammables: h1Flammables, floorTemps: h1Temps, floorSoot: [0, 0, 0], windows: [{}, {}, {}], getPos: (x) => x.pos });
    stepThermalCompartments({ dt: 0.05, flammables: h2Flammables, floorTemps: h2Temps, floorSoot: [0, 0, 0], windows: [{}, {}, {}], getPos: (x) => x.pos });
  }
  assert.ok(h1Temps[0] > 80, 'Burning House 1 should heat up');
  assert.equal(h2Temps[0], AMBIENT_TEMP, 'Unlit House 2 must stay at ambient temperature');
});

test('4-sided front and left wall segment breaches spill water only through breached spans', () => {
  const upperFront = new WaterGrid();
  const lowerFront = new WaterGrid();
  // Breach only front wall segment x in [-2.0, 0.0], z near +2.8
  upperFront.setOpenEdgeRect(-2.0, 0.0, 2.5, 2.8, true);

  // Intact front corner near x = 2.0, z = 2.6 stays retained
  upperFront.addWaterAt(2.0, 2.6, 0.12);
  for (let i = 0; i < 15; i++) upperFront.step(0.02, lowerFront, 22);
  assert.equal(lowerFront.getTotalVolume(), 0, 'Intact front wall segment must retain water');

  // Water near breached front segment spills down
  upperFront.addWaterAt(-1.0, 2.65, 0.6);
  for (let i = 0; i < 35; i++) upperFront.step(0.03, lowerFront, 22);
  assert.ok(lowerFront.getTotalVolume() > 0.08, 'Breached front wall segment must spill water to lower floor');

  const upperLeft = new WaterGrid();
  const lowerLeft = new WaterGrid();
  // Breach only left wall segment z in [-0.95, 0.95], x near -4.0
  upperLeft.setOpenEdgeRect(-4.0, -3.7, -0.95, 0.95, true);

  // Intact left corner near x = -3.85, z = 2.2 stays retained
  upperLeft.addWaterAt(-3.85, 2.2, 0.12);
  for (let i = 0; i < 15; i++) upperLeft.step(0.02, lowerLeft, 22);
  assert.equal(lowerLeft.getTotalVolume(), 0, 'Intact left wall segment must retain water');

  // Water near breached left segment spills down
  upperLeft.addWaterAt(-3.85, 0.0, 0.6);
  for (let i = 0; i < 35; i++) upperLeft.step(0.03, lowerLeft, 22);
  assert.ok(lowerLeft.getTotalVolume() > 0.08, 'Breached left wall segment must spill water to lower floor');
});

test('4-sided 14-wall structural floor supports upper stories until breached below threshold and supports multi-window ventilation', () => {
  const blocks = [];
  let id = 0;
  // 14 load-bearing walls on Floor 0: 4 back, 4 front, 3 right, 3 left
  for (const x of [-3.075, -1.025, 1.025, 3.075]) {
    blocks.push({ id: id++, floor: 0, wallSide: 'back', isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x, y: 1.4, z: -2.85 } });
    blocks.push({ id: id++, floor: 0, wallSide: 'front', isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x, y: 1.4, z: 2.85 } });
  }
  for (const z of [-1.93, 0.0, 1.93]) {
    blocks.push({ id: id++, floor: 0, wallSide: 'right', isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: 4.05, y: 1.4, z } });
    blocks.push({ id: id++, floor: 0, wallSide: 'left', isLoadBearing: true, isSlab: false, integrity: 1.0, destroyed: false, origPos: { x: -4.05, y: 1.4, z } });
  }
  const f1MainSlab = { id: id++, floor: 1, isLoadBearing: false, isSlab: true, width: 6.2, depth: 5.8, integrity: 1.0, destroyed: false, origPos: { x: -1.0, y: 2.71, z: 0 } };
  const f1Landing = { id: id++, floor: 1, isLoadBearing: false, isSlab: true, width: 2.0, depth: 2.3, integrity: 1.0, destroyed: false, origPos: { x: 3.1, y: 2.71, z: 1.75 } };
  blocks.push(f1MainSlab, f1Landing);

  // Breaching 8 of 14 distributed walls leaves 6/14 (42.9% >= 42%): Floor 1 stays standing
  for (const idx of [0, 1, 2, 4, 5, 8, 9, 11]) {
    damageBlock(blocks[idx], 1.0);
  }
  const beforeCollapse = stepStructuralIntegrity({ dt: 0.016, blocks, floorTemps: [22, 22, 22], numFloors: 3 });
  assert.equal(beforeCollapse[1], false, 'Floor 1 should remain standing with 6/14 intact walls across all 4 sides');

  // Breaching a 9th wall drops support to 5/14 (35.7% < 42%) and triggers full upper floor collapse
  damageBlock(blocks[3], 1.0);
  const afterCollapse = stepStructuralIntegrity({ dt: 0.016, blocks, floorTemps: [22, 22, 22], numFloors: 3 });
  assert.equal(afterCollapse[1], true, 'Breaching 9/14 load-bearing walls must collapse Floor 1');
  assert.equal(f1MainSlab.destroyed, true);
  assert.equal(f1Landing.destroyed, true);

  // Multi-window per-floor ventilation: 1 broken window vents faster than sealed, 3 broken windows vent faster than 1
  const sealedO2 = [0.10, 0.21, 0.21];
  const oneWinO2 = [0.10, 0.21, 0.21];
  const threeWinO2 = [0.10, 0.21, 0.21];
  const makeWins = (brokenCount) => [
    { floor: 0, wallSide: 'back', broken: brokenCount >= 1 },
    { floor: 0, wallSide: 'front', broken: brokenCount >= 2 },
    { floor: 0, wallSide: 'front', broken: brokenCount >= 3 },
    { floor: 0, wallSide: 'left', broken: brokenCount >= 4 },
    { floor: 0, wallSide: 'right', broken: brokenCount >= 5 }
  ];
  for (let i = 0; i < 80; i++) {
    stepThermalCompartments({ dt: 0.05, flammables: [], floorTemps: [350, 22, 22], floorSoot: [0.4, 0, 0], floorO2: sealedO2, windows: makeWins(0), getPos: () => ({ x: 0, y: 0, z: 0 }) });
    stepThermalCompartments({ dt: 0.05, flammables: [], floorTemps: [350, 22, 22], floorSoot: [0.4, 0, 0], floorO2: oneWinO2, windows: makeWins(1), getPos: () => ({ x: 0, y: 0, z: 0 }) });
    stepThermalCompartments({ dt: 0.05, flammables: [], floorTemps: [350, 22, 22], floorSoot: [0.4, 0, 0], floorO2: threeWinO2, windows: makeWins(3), getPos: () => ({ x: 0, y: 0, z: 0 }) });
  }
  assert.ok(oneWinO2[0] > sealedO2[0] + 0.03, 'Breaking 1 of 5 windows on a 4-sided floor must increase O2 inflow');
  assert.ok(threeWinO2[0] > oneWinO2[0] + 0.01, 'Breaking multiple windows on a 4-sided floor must increase cross-ventilation further');
});

test('tornado lifecycle ramps up smoothly, roams around clicked anchor, steers when dragged, and dissipates cleanly', () => {
  const torn = createTornado(10.6, 0.5, { duration: 10.0, spinUpTime: 1.0, spinDownTime: 2.0, seed: 0.7 });
  assert.equal(torn.active, true);
  assert.equal(computeTornadoIntensity(0, 10, 1, 2), 0);
  assert.equal(computeTornadoIntensity(4, 10, 1, 2), 1);
  assert.ok(computeTornadoIntensity(9, 10, 1, 2) > 0 && computeTornadoIntensity(9, 10, 1, 2) < 1);
  assert.equal(computeTornadoIntensity(10.1, 10, 1, 2), 0);

  // Step through spin-up and mid-life roaming
  for (let i = 0; i < 120; i++) {
    stepTornado(torn, 0.025);
  }
  assert.equal(torn.active, true);
  assert.equal(torn.intensity, 1);
  const roamDist = Math.hypot(torn.x - 10.6, torn.z - 0.5);
  assert.ok(roamDist > 0.2 && roamDist <= torn.wanderRadius * 1.2, `Tornado should roam around anchor, dist=${roamDist}`);

  // Manual pointer drag steering pulls tornado toward target
  torn.targetX = 21.2;
  torn.targetZ = -1.0;
  const distBefore = Math.hypot(torn.targetX - torn.x, torn.targetZ - torn.z);
  for (let i = 0; i < 40; i++) stepTornado(torn, 0.025);
  const distAfter = Math.hypot(torn.targetX - torn.x, torn.targetZ - torn.z);
  assert.ok(distAfter < distBefore - 2.0, 'Steered tornado must move smoothly toward target');
  torn.targetX = null;
  torn.targetZ = null;

  // Run past duration -> dissipates cleanly
  for (let i = 0; i < 320; i++) stepTornado(torn, 0.025);
  assert.equal(torn.active, false);
  assert.equal(torn.intensity, 0);
});

test('tornado 3D Rankine vortex wind field produces cyclonic swirl, low-level suction, updraft, high-level ejection, and zero far field', () => {
  const torn = createTornado(0, 0, { duration: 15, spinUpTime: 0.5, wanderRadius: 0, seed: 0 });
  for (let i = 0; i < 30; i++) stepTornado(torn, 0.05);
  assert.equal(torn.intensity, 1);

  // Sample just outside eyewall at low altitude (y = 1.0)
  const lowCenter = getFunnelCenterAtHeight(torn, 1.0);
  const lowPos = { x: lowCenter.x + lowCenter.coreRadius * 1.1, y: 1.0, z: lowCenter.z };
  const lowWind = computeTornadoWindAt(torn, lowPos);
  assert.equal(lowWind.inInfluence, true);
  assert.ok(lowWind.vx < -1.0, `Low-altitude wind at +X must have inward radial suction (vx < 0), got ${lowWind.vx}`);
  assert.ok(lowWind.vz > 10.0, `Cyclonic CCW wind at +X must have strong +Z tangential swirl, got ${lowWind.vz}`);
  assert.ok(lowWind.vy > 5.0, `Eyewall wind must have strong upward draft, got ${lowWind.vy}`);

  // Sample near top of funnel (y = 13.5) -> radial outflow ejection (vx > 0 at +X)
  const highCenter = getFunnelCenterAtHeight(torn, 13.5);
  const highPos = { x: highCenter.x + highCenter.coreRadius * 1.0, y: 13.5, z: highCenter.z };
  const highWind = computeTornadoWindAt(torn, highPos);
  assert.equal(highWind.inInfluence, true);
  assert.ok(highWind.vx > 0.5, `Upper-funnel wind at +X must eject debris outward (vx > 0), got ${highWind.vx}`);

  // Far away -> zero wind
  const farWind = computeTornadoWindAt(torn, { x: 40, y: 2, z: 40 });
  assert.equal(farWind.inInfluence, false);
  assert.equal(farWind.speed, 0);
});

test('tornado aerodynamic body force lifts and spins debris and structural wind load tears roofs before distant walls', () => {
  const torn = createTornado(0, 0, { duration: 15, spinUpTime: 0.5, wanderRadius: 0, seed: 0 });
  for (let i = 0; i < 30; i++) stepTornado(torn, 0.05);

  const c = getFunnelCenterAtHeight(torn, 1.0);
  const lightForce = computeTornadoBodyForce({
    tornado: torn,
    pos: { x: c.x + 1.2, y: 1.0, z: c.z },
    vel: { x: 0, y: 0, z: 0 },
    mass: 1.0,
    density: 0.45,
    halfExtents: { x: 0.35, y: 0.35, z: 0.35 },
    dt: 1 / 60
  });
  const heavyForce = computeTornadoBodyForce({
    tornado: torn,
    pos: { x: c.x + 1.2, y: 1.0, z: c.z },
    vel: { x: 0, y: 0, z: 0 },
    mass: 4.0,
    density: 2.2,
    halfExtents: { x: 0.35, y: 0.35, z: 0.35 },
    dt: 1 / 60
  });
  assert.ok(lightForce && lightForce.dv.y > 0.25, 'Light furniture/wood must receive strong upward lift acceleration');
  assert.ok(Math.abs(lightForce.torqueImpulse.y) > 0, 'Swirling torque must spin lifted objects');
  assert.ok(lightForce.dv.y > heavyForce.dv.y, 'Light low-density objects must accelerate upward faster than dense masonry');
  assert.ok(Number.isFinite(lightForce.impulse.x) && Number.isFinite(heavyForce.impulse.y));

  // Structural wind-load: roof takes heavier damage than ground wall at same offset; far house takes zero
  const roofBlock = { isRoof: true, isSlab: true, isLoadBearing: false, floor: 2, integrity: 1.0, destroyed: false, origPos: { x: c.x + 1.0, y: 8.5, z: c.z } };
  const wallBlock = { isRoof: false, isSlab: false, isLoadBearing: true, floor: 0, integrity: 1.0, destroyed: false, origPos: { x: c.x + 1.0, y: 1.4, z: c.z } };
  const farBlock = { isRoof: true, isSlab: true, isLoadBearing: false, floor: 2, integrity: 1.0, destroyed: false, origPos: { x: 31.8, y: 8.5, z: 0 } };

  const roofDmg = computeTornadoStructuralDamage({ tornado: torn, block: roofBlock, dt: 0.05 });
  const wallDmg = computeTornadoStructuralDamage({ tornado: torn, block: wallBlock, dt: 0.05 });
  const farDmg = computeTornadoStructuralDamage({ tornado: torn, block: farBlock, dt: 0.05 });

  assert.ok(roofDmg.damage > wallDmg.damage, `Roof uplift damage (${roofDmg.damage}) must exceed lower wall damage (${wallDmg.damage})`);
  assert.ok(wallDmg.damage > 0, 'Close load-bearing wall must take wind damage inside core');
  assert.equal(farDmg.damage, 0, 'Distant house outside tornado radius must take zero damage');

  // Window blowout check
  assert.equal(shouldTornadoShatterWindow(torn, { x: c.x + 2.5, y: 1.5, z: c.z }), true);
  assert.equal(shouldTornadoShatterWindow(torn, { x: 31.8, y: 1.5, z: 0 }), false);
});

test('flash flood sweeps bore wave across houses, drives hydrodynamic drag, damages floor 0 walls, and recedes cleanly', () => {
  const flood = createFlashFlood({ duration: 12.0, surgeTime: 3.0, recedeTime: 3.0 });
  assert.equal(flood.active, true);
  assert.equal(flood.phase, 'surge');

  // Before bore reaches House 4 (x = 31.8), House 4 is still dry
  stepFlashFlood(flood, 0.4);
  const h4Early = computeFloodSurfaceAt(flood, 31.8, 0);
  assert.equal(h4Early.active, false);
  assert.equal(h4Early.depth, 0);

  // Advance until bore wave engulfs House 1..4
  for (let i = 0; i < 80; i++) stepFlashFlood(flood, 0.05);
  const h1Surf = computeFloodSurfaceAt(flood, 0, 0);
  const h4Surf = computeFloodSurfaceAt(flood, 31.8, 0);
  assert.equal(h1Surf.active, true);
  assert.equal(h4Surf.active, true);
  assert.ok(h1Surf.depth > 1.2, `Flood depth at House 1 should be deep, got ${h1Surf.depth}`);
  assert.ok(h1Surf.vx > 3.0, `Flood current should push strongly in +X, got ${h1Surf.vx}`);

  // Hydrodynamic body force pushes submerged light object downstream and upward
  const bodyRes = computeFloodBodyForce({
    flood,
    pos: { x: 0, y: 0.4, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    mass: 1.0,
    density: 0.5,
    halfExtents: { x: 0.3, y: 0.3, z: 0.3 },
    dt: 1 / 60
  });
  assert.ok(bodyRes && bodyRes.dv.x > 0.05, 'Submerged body must be advected downstream');
  assert.ok(bodyRes.dv.y > 0.05, 'Light submerged body must receive buoyant uplift');
  // Object high above flood surface receives zero force
  assert.equal(computeFloodBodyForce({ flood, pos: { x: 0, y: 6.5, z: 0 }, dt: 1 / 60 }), null);

  // Structural scour targets Floor 0 walls and spares Floor 2 roof/walls
  const wallF0 = { floor: 0, wallSide: 'left', isLoadBearing: true, isRoof: false, integrity: 1.0, destroyed: false, origPos: { x: -4.0, y: 1.4, z: 0 } };
  const wallF2 = { floor: 2, wallSide: 'left', isLoadBearing: true, isRoof: false, integrity: 1.0, destroyed: false, origPos: { x: -4.0, y: 7.0, z: 0 } };
  const dmg0 = computeFloodStructuralDamage({ flood, block: wallF0, dt: 0.05 });
  const dmg2 = computeFloodStructuralDamage({ flood, block: wallF2, dt: 0.05 });
  assert.ok(dmg0.damage > 0, 'Ground-floor wall in surge must take hydrodynamic scour damage');
  assert.equal(dmg2.damage, 0, 'Upper-floor wall above flood level must take zero flood damage');

  // Ground window shatters while 3rd-floor window is spared
  assert.equal(shouldFloodShatterWindow(flood, { x: 0, y: 1.4, z: 2.8 }), true);
  assert.equal(shouldFloodShatterWindow(flood, { x: 0, y: 7.0, z: 2.8 }), false);

  // Boost re-triggers surge wave and deepens peak
  const prevDepth = flood.peakDepth;
  boostFlashFlood(flood);
  assert.ok(flood.peakDepth > prevDepth, 'Re-triggering flood should increase peak depth');
  assert.equal(flood.phase, 'surge');

  // Run past duration -> recedes and deactivates cleanly
  for (let i = 0; i < 400; i++) stepFlashFlood(flood, 0.05);
  assert.equal(flood.active, false);
  assert.equal(flood.intensity, 0);
});

test('earthquake progresses P-wave -> S-wave -> coda, amplifies upper-story drift, shears lower walls, and dissipates cleanly', () => {
  const quake = createEarthquake({ duration: 12.0, seed: 1.1 });
  assert.equal(quake.active, true);
  assert.equal(quake.phase, 'p-wave');

  // P-wave onset
  for (let i = 0; i < 12; i++) stepEarthquake(quake, 0.05);
  assert.equal(quake.phase, 'p-wave');
  const pInt = quake.intensity;
  assert.ok(pInt > 0.1 && pInt < 0.5, `P-wave intensity should be moderate onset, got ${pInt}`);

  // Mainshock S-wave peak
  for (let i = 0; i < 60; i++) stepEarthquake(quake, 0.05);
  assert.equal(quake.phase, 's-wave');
  assert.ok(quake.intensity > pInt, 'S-wave mainshock intensity must exceed P-wave onset');

  // Upper stories experience larger seismic whip/drift than ground level
  const gLow = computeQuakeGroundAccel(quake, 0, 0, 0.5);
  const gHigh = computeQuakeGroundAccel(quake, 0, 0, 7.5);
  assert.ok(Math.hypot(gHigh.dispX, gHigh.dispZ) > Math.hypot(gLow.dispX, gLow.dispZ), 'Upper floor elastic drift must exceed ground level');

  // Dynamic body receives finite seismic shaking impulse
  const bodyRes = computeQuakeBodyForce({ quake, pos: { x: 0, y: 1.0, z: 0 }, mass: 2.0, dt: 1 / 60 });
  assert.ok(bodyRes && Number.isFinite(bodyRes.impulse.x) && Number.isFinite(bodyRes.impulse.z));

  // Sample across a short window to verify ground-floor base-shear exceeds roof direct shear
  const wallF0 = { id: 1, floor: 0, isLoadBearing: true, isSlab: false, isRoof: false, integrity: 0.9, stress: 0.2, destroyed: false, origPos: { x: 0, y: 1.4, z: 0 } };
  const roof = { id: 1, floor: 2, isLoadBearing: false, isSlab: true, isRoof: true, integrity: 0.9, stress: 0.2, destroyed: false, origPos: { x: 0, y: 8.4, z: 0 } };
  let totalWallDmg = 0;
  let totalRoofDmg = 0;
  let shatteredAny = false;
  for (let i = 0; i < 40; i++) {
    stepEarthquake(quake, 0.05);
    totalWallDmg += computeQuakeStructuralDamage({ quake, block: wallF0, dt: 0.05 }).damage;
    totalRoofDmg += computeQuakeStructuralDamage({ quake, block: roof, dt: 0.05 }).damage;
    if (shouldQuakeShatterWindow(quake, { x: 0, y: 1.5, z: 2.8 }, 3)) shatteredAny = true;
  }
  assert.ok(totalWallDmg > 0, 'Mainshock S-wave must apply base-shear damage to load-bearing walls');
  assert.ok(totalWallDmg > totalRoofDmg, `Ground wall seismic base shear (${totalWallDmg}) should exceed roof direct shear (${totalRoofDmg})`);
  assert.equal(shatteredAny, true, 'Peak seismic racking should shatter windows');

  // Aftershock boosts magnitude & refreshes duration
  const magBefore = quake.magnitude;
  triggerEarthquakeAftershock(quake);
  assert.ok(quake.magnitude > magBefore, 'Aftershock should raise earthquake magnitude');

  // Run to completion -> coda then inactive
  for (let i = 0; i < 400; i++) stepEarthquake(quake, 0.05);
  assert.equal(quake.active, false);
  assert.equal(quake.intensity, 0);
});

test('meteor descends diagonally, impacts target with crater vaporization, blast overpressure, and shockwave decay', () => {
  const meteor = createMeteor(10.6, 0.2, 0.0, { startHeight: 40, entrySpeed: 50, offsetX: -12, offsetZ: -8 });
  assert.equal(meteor.phase, 'descending');
  assert.equal(meteor.impacted, false);

  let impactTicks = 0;
  for (let i = 0; i < 80; i++) {
    stepMeteor(meteor, 0.025);
    if (meteor.justImpacted) {
      impactTicks++;
      assert.equal(meteor.phase, 'impacted');
      assert.ok(Math.abs(meteor.x - 10.6) < 1e-6);
      assert.ok(Math.abs(meteor.z - 0.0) < 1e-6);
      assert.equal(meteor.flashIntensity, 1.0);
    }
  }
  assert.equal(impactTicks, 1, 'Meteor must fire justImpacted exactly once on strike');
  assert.ok(meteor.shockwaveRadius > 2.0, 'Shockwave must expand after impact');

  const origin = { x: 10.6, y: 0.2, z: 0.0 };
  const coreBlock = { isRoof: true, isSlab: true, destroyed: false, origPos: { x: 11.2, y: 2.0, z: 0.4 } };
  const midBlock = { isRoof: false, isSlab: false, destroyed: false, origPos: { x: 17.0, y: 1.4, z: 0.5 } };
  const farBlock = { isRoof: false, isSlab: false, destroyed: false, origPos: { x: 31.8, y: 1.4, z: 0.0 } };

  const coreDmg = computeMeteorImpactDamage({ origin, block: coreBlock });
  const midDmg = computeMeteorImpactDamage({ origin, block: midBlock });
  const farDmg = computeMeteorImpactDamage({ origin, block: farBlock });

  assert.equal(coreDmg.damage, 1.0, 'Blocks inside crater radius must be completely destroyed');
  assert.ok(midDmg.damage > 0 && midDmg.damage < 1.0, `Mid-range block should take partial blast damage, got ${midDmg.damage}`);
  assert.equal(farDmg.damage, 0, 'Distant house outside blast radius must take zero damage');

  // Blast wave impulse flings dynamic bodies outward and upward
  const blast = computeMeteorBlastForce({ origin, pos: { x: 13.6, y: 1.0, z: 0.0 }, mass: 2.0, density: 1.0 });
  assert.ok(blast && blast.dv.x > 4.0 && blast.dv.y > 2.0, 'Meteor blast wave must fling debris outward and upward');
  assert.equal(computeMeteorBlastForce({ origin, pos: { x: 40.0, y: 1.0, z: 0.0 }, mass: 2.0 }), null);

  // Overpressure window blowout
  assert.equal(shouldMeteorShatterWindow(origin, { x: 18.0, y: 2.0, z: 2.8 }), true);
  assert.equal(shouldMeteorShatterWindow(origin, { x: 35.0, y: 2.0, z: 2.8 }), false);

  // Run through shockwave dissipation
  for (let i = 0; i < 120; i++) stepMeteor(meteor, 0.025);
  assert.equal(meteor.active, false);
  assert.equal(meteor.flashIntensity, 0);
});

test('mobile HUD includes Flash Flood, Earthquake, and Meteor Strike buttons with responsive touch optimization', () => {
  const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const css = fs.readFileSync(path.resolve('styles.css'), 'utf8');
  assert.ok(html.includes('id="btn-flood"'), 'Missing Flash Flood button');
  assert.ok(html.includes('id="btn-quake"'), 'Missing Earthquake button');
  assert.ok(html.includes('id="btn-meteor"'), 'Missing Meteor Strike button');
  assert.ok(html.includes('id="disaster-bar"'), 'Missing dedicated disaster bar container');
  assert.ok(html.includes('viewport-fit=cover'), 'Missing safe-area viewport-fit=cover meta');
  assert.ok(html.includes('styles.css'), 'index.html should link external styles.css');
  assert.ok(css.includes('touch-action: manipulation'), 'Buttons should disable double-tap zoom delay on mobile');
  assert.ok(css.includes('grid-template-columns: repeat(4, minmax(0, 1fr))'), 'Mobile disaster bar should use 4-column no-scroll grid');
  assert.ok(css.includes('min-height: 48px'), 'Mobile disaster buttons must meet >=44px touch target sizing');
});

test('WaterGrid tracks evaporative volume, advects foam with flow, and idles cleanly when dry', () => {
  const grid = new WaterGrid(8.0, 5.6, 48, 34);
  assert.equal(grid.isActive(), false, 'Fresh dry WaterGrid should report inactive');
  assert.equal(grid.step(0.03, null, 22), 0);

  grid.addWaterAt(-1.0, 0.0, 2.5, { impulse: 1.1, dirX: 1.5, dirZ: 0 });
  assert.equal(grid.isActive(), true, 'Wet WaterGrid should report active');
  const cx = Math.floor(((-1.0 + 4.0) / 8.0) * 48);
  const cz = Math.floor(((0.0 + 2.8) / 5.6) * 34);
  grid.foam[cz * 48 + cx] = 1.0;

  // Step with directional flow at boiling temperature -> foam shifts downstream & evaporation is recorded
  let totalEvap = 0;
  for (let i = 0; i < 15; i++) {
    grid.step(0.03, null, 450);
    totalEvap += grid.lastEvaporatedVolume;
  }
  assert.ok(totalEvap > 0, `Expected positive evaporated volume at 450°C, got ${totalEvap}`);
  const downstreamFoam = grid.foam[cz * 48 + (cx + 1)] + grid.foam[cz * 48 + (cx + 2)];
  assert.ok(downstreamFoam > 0.01, `Expected foam to advect downstream, got ${downstreamFoam}`);

  grid.drain();
  assert.equal(grid.isActive(), false, 'Drained WaterGrid should return to inactive');
});

test('thermal model vents top floor through roof breach, vents smoke during active fire, and blocks downward slab radiation', () => {
  const intactTemps = [22, 22, 620];
  const intactSoot = [0, 0, 0.9];
  const breachedTemps = [22, 22, 620];
  const breachedSoot = [0, 0, 0.9];
  const flammables = [
    { floor: 1, burning: true, fuel: 1.0, temp: 700, wetness: 0, pos: { x: 0, y: 2.9, z: 0 } },
    { floor: 0, burning: false, fuel: 1.0, temp: 22, wetness: 0, pos: { x: 0, y: 1.5, z: 0 } }
  ];
  const flammablesCopy = flammables.map((f) => ({ ...f, pos: { ...f.pos } }));

  for (let i = 0; i < 40; i++) {
    stepThermalCompartments({
      dt: 0.05,
      flammables,
      floorTemps: intactTemps,
      floorSoot: intactSoot,
      floorO2: [0.21, 0.21, 0.14],
      windows: [{ floor: 2, broken: false }],
      breachedCeiling: [false, false, false],
      getPos: (it) => it.pos
    });
    stepThermalCompartments({
      dt: 0.05,
      flammables: flammablesCopy,
      floorTemps: breachedTemps,
      floorSoot: breachedSoot,
      floorO2: [0.21, 0.21, 0.14],
      windows: [{ floor: 2, broken: false }],
      breachedCeiling: [false, false, true],
      getPos: (it) => it.pos
    });
  }

  assert.ok(breachedTemps[2] < intactTemps[2] - 40, 'Breached roof must vent top-floor heat dramatically faster');
  assert.ok(breachedSoot[2] < intactSoot[2] - 0.1, 'Breached roof must vent top-floor smoke to open sky');
  assert.equal(flammables[1].burning, false, 'Intact solid slab must block downward radiation from Floor 2 to Floor 1');
});

test('hydrostatic floodwater overload still damages weakened upper slabs inside hot compartments (>460°C)', () => {
  const slabHotFlooded = {
    id: 10, floor: 1, isLoadBearing: false, isSlab: true, isRoof: false,
    materialType: 'timber_slab', integrity: 0.48, stress: 0, destroyed: false
  };
  const wallSupport = {
    id: 1, floor: 0, isLoadBearing: true, isSlab: false, isRoof: false,
    materialType: 'plaster_masonry', integrity: 1.0, stress: 0, destroyed: false
  };

  for (let i = 0; i < 60; i++) {
    stepStructuralIntegrity({
      dt: 0.1,
      blocks: [wallSupport, slabHotFlooded],
      floorTemps: [22, 620, 22],
      numFloors: 3,
      floorWaterVolumes: [0, 140, 0]
    });
  }
  assert.ok(slabHotFlooded.integrity < 0.48, `Expected hot flooded slab to suffer hydrostatic overload below thermal floor, got ${slabHotFlooded.integrity}`);
});

test('buoyancy resolves inverted upside-down righting singularity and increases drag on fast water entry', () => {
  // Inverted 180-degree quaternion around X axis: (1, 0, 0, 0) -> localUp = (0, -1, 0)
  const invertedRes = computeBuoyancyStep({
    y: 0.5, halfH: 0.25, density: 0.35,
    linvel: { x: 0, y: 0, z: 0 },
    angvel: { x: 0, y: 0, z: 0 },
    quat: { x: 1, y: 0, z: 0, w: 0 },
    waterDepth: 1.0, surfaceY: 1.0, dt: 1 / 60
  });
  assert.ok(invertedRes && Math.abs(invertedRes.nextAngVel.x) > 0.01, 'Inverted buoyant body must receive non-zero righting torque to escape singularity');

  const slowEntry = computeBuoyancyStep({
    y: 0.8, halfH: 0.2, density: 0.5,
    linvel: { x: 0, y: -0.5, z: 0 },
    waterDepth: 1.0, surfaceY: 1.0, dt: 1 / 60
  });
  const fastEntry = computeBuoyancyStep({
    y: 0.8, halfH: 0.2, density: 0.5,
    linvel: { x: 0, y: -6.0, z: 0 },
    waterDepth: 1.0, surfaceY: 1.0, dt: 1 / 60
  });
  assert.ok(fastEntry.dv.y > slowEntry.dv.y * 2.5, 'Fast water impact should experience stronger quadratic hydrodynamic splash deceleration');
});

test('tornado fire-whirl thermal feedback boosts updraft and radial transition stays continuous', () => {
  const calmTorn = createTornado(0, 0, { wanderRadius: 0, spinUpTime: 0.01 });
  stepTornado(calmTorn, 0.2);
  calmTorn.fireIntensity = 0;

  const fireTorn = createTornado(0, 0, { wanderRadius: 0, spinUpTime: 0.01, seed: calmTorn.seed });
  stepTornado(fireTorn, 0.2);
  fireTorn.fireIntensity = 0.9;

  const wCalm = computeTornadoWindAt(calmTorn, { x: 1.3, y: 3.0, z: 0 });
  const wFire = computeTornadoWindAt(fireTorn, { x: 1.3, y: 3.0, z: 0 });
  assert.ok(wFire.vy > wCalm.vy * 1.25, `Firenado updraft (${wFire.vy}) should significantly exceed cold vortex (${wCalm.vy})`);

  // Verify radial transition across hNorm = 0.62 is continuous (no abrupt jump across the old 0.62 discontinuity)
  const wBelow = computeTornadoWindAt(calmTorn, { x: 2.2, y: calmTorn.funnelHeight * 0.619, z: 0 });
  const wAbove = computeTornadoWindAt(calmTorn, { x: 2.2, y: calmTorn.funnelHeight * 0.621, z: 0 });
  assert.ok(Math.abs(wAbove.vx - wBelow.vx) < 0.5, `Radial transition across mid-funnel should be continuous, delta=${Math.abs(wAbove.vx - wBelow.vx)}`);
});

test('earthquake skips airborne flying debris and boosted flash flood damages Floor 1 & upstream walls harder', () => {
  const quake = createEarthquake({ seed: 1.1, epicenterX: 0, epicenterZ: 0 });
  for (let i = 0; i < 65; i++) stepEarthquake(quake, 0.05);

  const airborneRes = computeQuakeBodyForce({
    quake,
    pos: { x: 0, y: 4.3, z: 0 },
    vel: { x: 2.0, y: 6.5, z: 0 },
    mass: 2.0,
    dt: 1 / 60
  });
  assert.equal(airborneRes, null, 'Earthquake ground acceleration should not shake fast airborne debris in mid-air');

  const flood = createFlashFlood({ direction: 1, startX: -12, endX: 30, surgeTime: 2.0 });
  boostFlashFlood(flood);
  boostFlashFlood(flood);
  for (let i = 0; i < 35; i++) stepFlashFlood(flood, 0.05);

  const f0Left = { floor: 0, wallSide: 'left', integrity: 1.0, destroyed: false, origPos: { x: flood.waveFrontX - 1.5, y: 1.4, z: 0 } };
  const f0Right = { floor: 0, wallSide: 'right', integrity: 1.0, destroyed: false, origPos: { x: flood.waveFrontX - 1.5, y: 1.4, z: 0 } };
  const f1Wall = { floor: 1, wallSide: 'left', integrity: 1.0, destroyed: false, origPos: { x: flood.waveFrontX - 1.5, y: 4.2, z: 0 } };

  const dmgLeft = computeFloodStructuralDamage({ flood, block: f0Left, dt: 0.1 });
  const dmgRight = computeFloodStructuralDamage({ flood, block: f0Right, dt: 0.1 });
  const dmgF1 = computeFloodStructuralDamage({ flood, block: f1Wall, dt: 0.1 });

  assert.ok(dmgLeft.damage > dmgRight.damage, `Upstream wall (${dmgLeft.damage}) must absorb higher bore pressure than downstream wall (${dmgRight.damage})`);
  assert.ok(dmgF1.damage > 0, `Boosted flood crest above 2.8m should damage Floor 1 walls, got ${dmgF1.damage}`);
});

test('surface physics shader uses valid Three.js r160 normal chunk identifiers and textures.js uploads async clones', () => {
  const shadersSrc = fs.readFileSync(new URL('../engine/shaders.js', import.meta.url), 'utf8');
  const normalChunkIdx = shadersSrc.indexOf("'#include <normal_fragment_maps>'");
  assert.ok(normalChunkIdx !== -1, 'applySurfacePhysicsShader should patch #include <normal_fragment_maps>');
  const normalChunkSlice = shadersSrc.slice(normalChunkIdx, normalChunkIdx + 600);
  assert.ok(
    !normalChunkSlice.includes('geometryNormal'),
    'normal_fragment_maps patch must not reference geometryNormal (undeclared until lights_fragment_begin in Three.js r160)'
  );
  assert.ok(
    normalChunkSlice.includes('nonPerturbedNormal'),
    'normal_fragment_maps patch should blend toward nonPerturbedNormal declared in normal_fragment_begin'
  );

  const texturesSrc = fs.readFileSync(new URL('../engine/textures.js', import.meta.url), 'utf8');
  assert.ok(
    texturesSrc.includes('clone.needsUpdate = true'),
    'loadExternalTexture must mark cloned textures needsUpdate = true when async base image finishes loading'
  );
});

test('outdoor WaterGrid terrain elevation drains raised sidewalk downhill onto lower yard/road and deflects around houses', () => {
  const outdoor = new WaterGrid(64.0, 28.0, 160, 70, { hasStairwell: false, reliefAmp: 0.004, reliefFreq: 0.45 });
  // Raise sidewalk band z in [1.62, 3.08] (local to offsetZ=2.0 -> world z in [3.62, 5.08]) above grass/road
  outdoor.setBedElevationFn((lx, lz) => {
    const wz = lz + 2.0;
    if (wz >= 3.62 && wz <= 5.08) return 0.0525;
    if (wz >= 5.10 && wz <= 12.30) return 0.022;
    return 0.0;
  });
  // Block House 1 footprint around world (0, 0) -> local (-15.9, -2.0)
  outdoor.setObstacleRect(-15.9 - 4.05, -15.9 + 4.05, -2.0 - 2.85, -2.0 + 2.85, true);

  // Pour water directly on raised sidewalk in front of House 1 (local x = -15.9, local z = 2.35 -> world z = 4.35)
  outdoor.addWaterAt(-15.9, 2.35, 1.8);
  const initialSidewalkDepth = outdoor.getDepthAt(-15.9, 2.35);
  for (let i = 0; i < 90; i++) {
    outdoor.step(0.02, null, 22);
  }
  assertFiniteGrid(outdoor);

  // Water should flow downhill off the raised sidewalk into lower road (world z >= 5.10) and yard (world z < 3.62)
  const sidewalkSample = outdoor.sampleSurfaceAt(-15.9, 2.35);
  let roadVol = 0;
  let yardVol = 0;
  let sidewalkVol = 0;
  for (let z = 0; z < outdoor.nz; z++) {
    const wz = outdoor._cellWz[z] + 2.0;
    const rowOff = z * outdoor.nx;
    for (let x = 0; x < outdoor.nx; x++) {
      const h = outdoor.h[rowOff + x];
      if (h <= 0) continue;
      if (wz >= 5.10) roadVol += h;
      else if (wz < 3.62) yardVol += h;
      else sidewalkVol += h;
    }
  }
  const insideHouseDepth = outdoor.getDepthAt(-15.9, -2.0);
  assert.ok(sidewalkSample && Math.abs(sidewalkSample.bedY - 0.0525) < 0.005, `Sidewalk sample should report bedY ~0.0525, got ${sidewalkSample?.bedY}`);
  assert.ok(sidewalkSample.depth < initialSidewalkDepth * 0.35, `Raised sidewalk should drain downhill (${initialSidewalkDepth} -> ${sidewalkSample.depth})`);
  assert.ok(roadVol > 0.2, `Water on raised sidewalk should run off downhill onto road, got roadVol=${roadVol}`);
  assert.ok(yardVol > 0.2, `Water on raised sidewalk should run off downhill into front yard, got yardVol=${yardVol}`);
  assert.ok(roadVol + yardVol > sidewalkVol, `More water should drain off raised sidewalk (${roadVol + yardVol}) than stays on it (${sidewalkVol})`);
  assert.equal(insideHouseDepth, 0, 'Blocked house interior must stay completely dry in outdoor grid');
});

test('indoor-to-outdoor breach outflow and outdoor-to-indoor flooding conserve physical water volume across resolutions', () => {
  const houseF0 = new WaterGrid(8.0, 5.6, 48, 34);
  const outdoor = new WaterGrid(64.0, 28.0, 160, 70, { hasStairwell: false });
  const outdoorOffsetX = 15.9;
  const outdoorOffsetZ = 2.0;

  // Block House 1 interior in outdoor grid (world x in [-4.05, 4.05], z in [-2.85, 2.85])
  outdoor.setObstacleRect(-4.05 - outdoorOffsetX, 4.05 - outdoorOffsetX, -2.85 - outdoorOffsetZ, 2.85 - outdoorOffsetZ, true);

  // 1. Breach a front wall segment on House 1 Floor 0 and flood near it
  houseF0.setOpenEdgeRect(-2.0, 0.0, 2.5, 2.8, true);
  houseF0.addWaterAt(-1.0, 2.55, 1.5);
  const startPhysVol = houseF0.getPhysicalVolume();

  let transferredTotal = 0;
  for (let i = 0; i < 45; i++) {
    houseF0.step(0.025, null, 22, null, 2.8, { edgeSpillToLower: false });
    const res = transferHouseEdgeOutflowsToOutdoor({
      houseGrid: houseF0,
      houseOffsetX: 0,
      houseOffsetZ: 0,
      outdoorGrid: outdoor,
      outdoorOffsetX,
      outdoorOffsetZ,
      pushDist: 0.55
    });
    transferredTotal += res.transferredVolume;
    outdoor.step(0.025, null, 22);
  }

  assertFiniteGrid(houseF0);
  assertFiniteGrid(outdoor);
  const endPhysVol = houseF0.getPhysicalVolume() + outdoor.getPhysicalVolume();
  assert.ok(transferredTotal > 0.01, `Breached Floor 0 wall should spill physical volume outside, got ${transferredTotal} m^3`);
  assert.ok(outdoor.getPhysicalVolume() > 0.01, 'Outdoor grid must receive spilled house water');
  assert.ok(Math.abs(endPhysVol - startPhysVol) < 1e-4, `Physical volume (m^3) must be conserved across indoor->outdoor transfer: ${startPhysVol} -> ${endPhysVol}`);

  // 2. Two-way coupling: shallow outdoor puddle below Floor 0 slab stays outside, deep outdoor flood pours IN
  houseF0.drain();
  outdoor.drain();
  const breachedEdges = [{ wallSide: 'front', minX: -2.0, maxX: 0.0, minZ: 2.85, maxZ: 3.65, inwardX: 0, inwardZ: -1 }];

  // Shallow 0.05m outdoor puddle (surfaceY = -0.185 + 0.05 = -0.135 < 0.0) should NOT flow up into house
  outdoor.addWaterAt(-1.0 - outdoorOffsetX, 3.2 - outdoorOffsetZ, 0.08);
  const shallowInflow = coupleOutdoorToHouseFloor0({
    outdoorGrid: outdoor,
    outdoorOffsetX,
    outdoorOffsetZ,
    outdoorBaseY: -0.185,
    houseGrid: houseF0,
    houseOffsetX: 0,
    houseOffsetZ: 0,
    houseBaseY: 0.0,
    breachedEdges,
    dt: 0.03
  });
  assert.equal(shallowInflow, 0, 'Shallow puddle below Floor 0 foundation step must stay outside');

  // Deep outdoor flood (0.40m -> surfaceY = +0.215 > 0.0) pours INTO breached Floor 0 while conserving volume
  outdoor.addWaterAt(-1.0 - outdoorOffsetX, 3.2 - outdoorOffsetZ, 1.8);
  const beforeFloodVol = outdoor.getPhysicalVolume() + houseF0.getPhysicalVolume();
  let totalInflow = 0;
  for (let i = 0; i < 20; i++) {
    totalInflow += coupleOutdoorToHouseFloor0({
      outdoorGrid: outdoor,
      outdoorOffsetX,
      outdoorOffsetZ,
      outdoorBaseY: -0.185,
      houseGrid: houseF0,
      houseOffsetX: 0,
      houseOffsetZ: 0,
      houseBaseY: 0.0,
      breachedEdges,
      dt: 0.03
    });
  }
  const afterFloodVol = outdoor.getPhysicalVolume() + houseF0.getPhysicalVolume();
  assert.ok(totalInflow > 0.01, `Deep outdoor floodwater must flow into breached Floor 0, got ${totalInflow} m^3`);
  assert.ok(houseF0.getPhysicalVolume() > 0.01, 'House Floor 0 should accumulate inflowing outdoor water');
  assert.ok(Math.abs(afterFloodVol - beforeFloodVol) < 1e-4, `Physical volume must be conserved during outdoor->indoor flooding: ${beforeFloodVol} -> ${afterFloodVol}`);
});

test('CharField accumulates localized irreversible char, wider ceiling-jet plumes, window vents, and water-quenched ember heat', () => {
  const cf = new CharField(8.4, 6.0, 32, 24);
  assert.equal(cf.isActive(), false, 'Fresh CharField should start idle');
  assert.equal(cf.stepCompartmentThermal(22, 0, null, 0.03), false, 'Cool untouched CharField should not mark texture dirty');

  // Burn a localized fire at (-1.8, 0.6) for 5 seconds
  for (let i = 0; i < 100; i++) {
    cf.stampFireSource(-1.8, 0.6, 620, 1.0, 1.35, 0.05);
    cf.stepCompartmentThermal(180, 0.05, null, 0.05);
  }
  assert.equal(cf.isActive(), true);
  const atFire = cf.sampleAt(-1.8, 0.6);
  const midRing = cf.sampleAt(-0.1, 0.6); // 1.7m away -> inside ceiling-jet/soot, outside direct floor char
  const farCorner = cf.sampleAt(3.4, -2.2);

  assert.ok(atFire.char > 0.35, `Direct fire footprint must accumulate strong char, got ${atFire.char}`);
  assert.ok(atFire.heat > 0.45, `Active fire footprint must excite glowing ember heat, got ${atFire.heat}`);
  assert.ok(midRing.ceilingChar > midRing.char, `Ceiling-jet char (${midRing.ceilingChar}) must spread wider than floor char (${midRing.char})`);
  assert.ok(farCorner.char < 0.01, `Distant corner should remain uncharred before flashover, got ${farCorner.char}`);

  // Verify RGBA byte packing matches sampled values
  assert.ok(cf.rgbaData.some((v) => v > 100), 'RGBA DataTexture buffer must contain packed non-zero char/heat bytes');

  // Quench fire location with localized water wetness: ember heat drops rapidly while char stays irreversible
  const wg = new WaterGrid(8.0, 5.6, 32, 24);
  wg.addWaterAt(-1.8, 0.6, 1.4);
  wg.step(0.03, null, 22);
  const charBeforeQuench = atFire.char;
  const heatBeforeQuench = atFire.heat;
  for (let i = 0; i < 30; i++) {
    cf.stepCompartmentThermal(40, 0.02, wg, 0.05);
  }
  const afterQuench = cf.sampleAt(-1.8, 0.6);
  assert.ok(afterQuench.char >= charBeforeQuench - 1e-6, `Charring must be irreversible after water quenching (${charBeforeQuench} -> ${afterQuench.char})`);
  assert.ok(afterQuench.heat < heatBeforeQuench * 0.15, `Water wetness must rapidly quench glowing ember heat (${heatBeforeQuench} -> ${afterQuench.heat})`);

  // Window vent & blast scorch stamping
  cf.stampWindowVent(3.8, 2.7, 520, 0.65, 0.5);
  const atWin = cf.sampleAt(3.8, 2.7);
  assert.ok(atWin.soot > 0.02 && atWin.ceilingChar > 0.01, 'Broken venting window should deposit soot and upper scorch');

  cf.stampBlastScorch(1.5, -1.2, 2.2, 0.9);
  const dirtyAfterBlast = cf.stepCompartmentThermal(120, 0.1, null, 0.03);
  const atBlast = cf.sampleAt(1.5, -1.2);
  assert.equal(dirtyAfterBlast, true, 'Blast scorch must mark CharField texture dirty for GPU upload');
  assert.ok(atBlast.char > 0.65 && atBlast.heat > 0.7, `Blast scorch should leave heavy char (${atBlast.char}) and hot embers (${atBlast.heat})`);
});

test('upgraded procedural charring shader and building materials maintain Three.js r160 compatibility', () => {
  const shadersSrc = fs.readFileSync(new URL('../engine/shaders.js', import.meta.url), 'utf8');
  assert.ok(shadersSrc.includes('vec3 voronoiChar('), 'shaders.js should define procedural Voronoi alligatoring char field');
  assert.ok(shadersSrc.includes('vec3 emberBlackbody('), 'shaders.js should define blackbody ember temperature color ramp');
  assert.ok(shadersSrc.includes('uniform sampler2D uCharMap;'), 'shaders.js should bind spatial uCharMap');
  assert.ok(shadersSrc.includes('uniform sampler2D uBelowCharMap;'), 'shaders.js should bind uBelowCharMap for ceiling undersides');
  assert.ok(shadersSrc.includes('dFdx(surfCharHeight)'), 'shaders.js should perturb normals with char relief derivatives');
  assert.ok(!shadersSrc.includes('geometryNormal'), 'shaders.js must never reference undeclared geometryNormal in r160');

  const buildingSrc = fs.readFileSync(new URL('../building.js', import.meta.url), 'utf8');
  assert.ok(buildingSrc.includes('surfaceType: 0'), 'building.js should tag plaster walls as surfaceType 0');
  assert.ok(buildingSrc.includes('surfaceType: 1'), 'building.js should tag wood slabs/trims/doors as surfaceType 1');
  assert.ok(buildingSrc.includes('surfaceType: 2'), 'building.js should tag concrete/tar roof as surfaceType 2');
  assert.ok(buildingSrc.includes('isRoof: true'), 'building.js should register roof in floorSurfaces for ceiling-jet charring');
});

test('game modes define Sandbox and Deathmatch with 20-kill objective and HUD scoreboard markup', () => {
  assert.equal(GAME_MODES.SANDBOX, 'sandbox');
  assert.equal(GAME_MODES.DEATHMATCH, 'deathmatch');
  assert.equal(DEATHMATCH_KILL_LIMIT, 20);
  assert.equal(normalizeGameMode('deathmatch'), 'deathmatch');
  assert.equal(normalizeGameMode('DEATHMATCH'), 'deathmatch');
  assert.equal(normalizeGameMode('duel'), 'deathmatch');
  assert.equal(normalizeGameMode('sandbox'), 'sandbox');
  assert.equal(normalizeGameMode('unknown'), 'sandbox');

  const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.ok(html.includes('id="btn-mode-sandbox"'), 'Missing Sandbox mode toggle button');
  assert.ok(html.includes('id="btn-mode-deathmatch"'), 'Missing Deathmatch mode toggle button');
  assert.ok(html.includes('id="dm-hud"'), 'Missing Deathmatch scoreboard HUD');
  assert.ok(html.includes('20 KILLS'), 'Missing 20-kill objective display in Deathmatch HUD');
  assert.ok(html.includes('id="btn-dm-restart"'), 'Missing Deathmatch restart button');
  assert.ok(html.includes('id="btn-dm-follow"'), 'Missing Deathmatch follow-cam button');
  assert.ok(html.includes('id="btn-dm-toggle-leaderboard"'), 'Missing Deathmatch hide/show leaderboard button');
  const css = fs.readFileSync(path.resolve('styles.css'), 'utf8');
  assert.ok(css.includes('#dm-hud.leaderboard-hidden'), 'Missing collapsed leaderboard styles in styles.css');
  const mainSrc = fs.readFileSync(path.resolve('main.js'), 'utf8');
  assert.ok(mainSrc.includes("document.getElementById('btn-dm-toggle-leaderboard')"), 'main.js must bind Deathmatch leaderboard toggle button');
  assert.ok(mainSrc.includes('function setDeathmatchLeaderboardHidden('), 'main.js must define setDeathmatchLeaderboardHidden');
  assert.ok(mainSrc.includes("classList.toggle('leaderboard-hidden'"), 'main.js must toggle leaderboard-hidden class on Deathmatch HUD');
  // Verify all 7 ground weapon drop buttons exist
  for (const id of [
    'btn-dm-drop-flamer',
    'btn-dm-drop-rpg',
    'btn-dm-drop-watergun',
    'btn-dm-drop-pistol',
    'btn-dm-drop-rifle',
    'btn-dm-drop-grenade',
    'btn-dm-drop-sniper'
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Missing Deathmatch HUD weapon drop button ${id}`);
  }
});

test('Deathmatch environmental throw AI prioritizes explosives, tornadoes, fires, windows, and walls', () => {
  const dm = createDeathmatchState({ anchorX: 5.0, anchorZ: 5.0, fighterCount: 2 });
  const [f0, f1] = dm.fighters;

  const envExplosive = {
    props: [
      { id: 'c1', kind: 'explosive', name: 'Solvent Cans', x: 5.0, y: 0, z: 1.5, explosive: true, intact: true },
      { id: 't1', kind: 'furniture', name: 'Oak Coffee Table', x: 2.0, y: 0, z: 4.0, explosive: false, intact: true }
    ],
    windows: [{ id: 0, x: 5.0, y: 1.2, z: 2.9, broken: false }],
    blocks: [{ id: 10, x: 5.0, y: 1.4, z: 2.9, w: 2.0, h: 2.8, d: 0.25, isLoadBearing: true, hp: 1.0, destroyed: false }],
    hazards: { lampPosts: [{ x: 5.3, z: 4.88 }], trees: [], fires: [{ x: 8.0, y: 0, z: 4.5, intensity: 1.0 }], tornadoes: [] }
  };
  const plan1 = evaluateEnvironmentalThrowTarget(f0, f1, envExplosive);
  assert.equal(plan1.type, 'explosive', `Expected explosive throw priority, got ${plan1.type}`);

  const envTornado = {
    ...envExplosive,
    props: [envExplosive.props[1]],
    hazards: { ...envExplosive.hazards, tornadoes: [{ id: 1, active: true, intensity: 0.85, x: 6.5, z: 2.0 }] }
  };
  const plan2 = evaluateEnvironmentalThrowTarget(f0, f1, envTornado);
  assert.equal(plan2.type, 'tornado', `Expected tornado throw priority, got ${plan2.type}`);

  const envFire = {
    ...envTornado,
    hazards: { ...envExplosive.hazards, tornadoes: [] }
  };
  const plan3 = evaluateEnvironmentalThrowTarget(f0, f1, envFire);
  assert.equal(plan3.type, 'fire', `Expected fire throw priority, got ${plan3.type}`);

  const envWindow = {
    ...envFire,
    hazards: { ...envFire.hazards, fires: [] }
  };
  const plan4 = evaluateEnvironmentalThrowTarget(f0, f1, envWindow);
  assert.equal(plan4.type, 'window', `Expected window throw priority, got ${plan4.type}`);
});

test('Deathmatch fighters grapple, throw each other through walls/windows/furniture, hurl props, score kills, and respawn', () => {
  const dm = createDeathmatchState({ anchorX: 5.0, anchorZ: 4.5, separation: 3.2, fighterCount: 2, weapons: [] });
  const env = {
    getGroundY: () => -0.18,
    getWaterAt: () => ({ depth: 0, surfaceY: -0.18, flowX: 0, flowZ: 0 }),
    getTempAt: () => 22,
    blocks: [
      { id: 1, x: 5.0, y: 1.4, z: 1.6, w: 4.2, h: 2.8, d: 0.3, isLoadBearing: true, hp: 0.7, destroyed: false },
      { id: 2, x: 5.0, y: 1.4, z: 7.4, w: 4.2, h: 2.8, d: 0.3, isLoadBearing: true, hp: 0.7, destroyed: false }
    ],
    windows: [
      { id: 0, x: 3.2, y: 1.2, z: 2.2, broken: false },
      { id: 1, x: 6.8, y: 1.2, z: 2.2, broken: false }
    ],
    props: [
      { id: 'chair1', kind: 'furniture', name: 'Office Chair', x: 3.6, y: 0, z: 4.6, radius: 0.45, explosive: false, burning: false, intact: true },
      { id: 'cans1', kind: 'explosive', name: 'Solvent Cans', x: 6.6, y: 0, z: 4.4, radius: 0.4, explosive: true, burning: false, intact: true },
      { id: 'rub1', kind: 'rubble', name: 'Masonry Boulder', x: 5.0, y: 0, z: 5.4, radius: 0.34, explosive: false, burning: false, intact: true }
    ],
    hazards: {
      lampPosts: [{ x: 5.3, z: 4.88 }],
      trees: [{ x: 1.2, z: 4.5, radius: 0.5 }],
      fires: [{ x: 5.0, y: 0, z: 2.4, intensity: 1.0 }],
      tornadoes: [],
      flashFlood: null,
      earthquake: null
    }
  };

  const propPick = chooseBestThrowableProp(dm.fighters[1], dm.fighters[0], env);
  assert.ok(propPick && propPick.prop.explosive, 'Fighter should prioritize nearby explosive Solvent Cans as a thrown weapon');

  const allEvents = [];
  for (let step = 0; step < 1200; step++) {
    const evs = stepDeathmatch(dm, 0.03, env);
    for (const e of evs) allEvents.push(e);
    if (dm.stats.totalRespawns > 0) break;
  }

  const eventTypes = new Set(allEvents.map((e) => e.type));
  assert.ok(dm.stats.totalThrows > 0, `Expected fighters to throw each other, got ${dm.stats.totalThrows} throws`);
  assert.ok(dm.stats.totalEnvHits > 0, `Expected environmental advantage hits, got ${dm.stats.totalEnvHits}`);
  assert.ok(eventTypes.has('kill'), 'Extended Deathmatch combat should score at least one kill');
  assert.ok(eventTypes.has('fighter_respawn'), 'Eliminated fighter should respawn during an ongoing 30-kill Deathmatch');
  assert.equal(dm.matchOver, null, 'Match should continue past 1 kill until 30 kills are reached');
});

test('Deathmatch fighters react to fire ignition, water extinguishing, and tornado vortex lift', () => {
  const dm = createDeathmatchState({ anchorX: 0, anchorZ: 0, separation: 6.0, fighterCount: 2, weapons: [] });
  const f0 = dm.fighters[0];
  f0.x = 0; f0.z = 0;

  const fireEvents = stepDeathmatch(dm, 0.03, {
    getGroundY: () => 0,
    getWaterAt: () => ({ depth: 0, surfaceY: 0, flowX: 0, flowZ: 0 }),
    getTempAt: () => 320,
    blocks: [],
    windows: [],
    props: [],
    hazards: { lampPosts: [], trees: [], fires: [{ x: 0, y: 0, z: 0, intensity: 1.0 }], tornadoes: [] }
  });
  assert.ok(f0.burnTimer > 0, 'Fighter standing in fire should ignite');
  assert.ok(fireEvents.some((e) => e.type === 'fire_ignite'), 'Should emit fire_ignite event');

  const waterEvents = stepDeathmatch(dm, 0.03, {
    getGroundY: () => 0,
    getWaterAt: () => ({ depth: 0.25, surfaceY: 0.25, flowX: 0.4, flowZ: 0 }),
    getTempAt: () => 22,
    blocks: [],
    windows: [],
    props: [],
    hazards: { lampPosts: [], trees: [], fires: [], tornadoes: [] }
  });
  assert.equal(f0.burnTimer, 0, 'Water should extinguish burning fighter');
  assert.ok(waterEvents.some((e) => e.type === 'water_extinguish'), 'Should emit water_extinguish event');

  const tornado = createTornado(f0.x, f0.z);
  tornado.intensity = 1.0;
  tornado.age = 3.0;
  let caught = false;
  for (let i = 0; i < 40; i++) {
    const evs = stepDeathmatch(dm, 0.03, {
      getGroundY: () => 0,
      getWaterAt: () => ({ depth: 0, surfaceY: 0, flowX: 0, flowZ: 0 }),
      getTempAt: () => 22,
      blocks: [],
      windows: [],
      props: [],
      hazards: { lampPosts: [], trees: [], fires: [], tornadoes: [tornado] }
    });
    if (evs.some((e) => e.type === 'tornado_catch') || f0.y > 0.6) {
      caught = true;
      break;
    }
  }
  assert.ok(caught, 'Active tornado should lift fighter off the ground');
});

test('Deathmatch spawns all 7 ground weapons (flamethrower, rpg, watergun, pistol, assault rifle, grenades, sniper rifle) and enforces 20-kill win objective', () => {
  const dm = createDeathmatchState({ anchorX: 15.9, anchorZ: 5.8 });
  assert.equal(dm.killLimit, 20, 'Default Deathmatch kill objective should be 20 kills');
  assert.equal(dm.fighters.length, 4, 'Default Deathmatch should spawn 4 free-for-all fighters');

  // Verify every single one of the 7 requested weapon types spawns on the ground!
  const requiredTypes = [
    WEAPON_TYPES.FLAMETHROWER,
    WEAPON_TYPES.RPG,
    WEAPON_TYPES.WATERGUN,
    WEAPON_TYPES.PISTOL,
    WEAPON_TYPES.ASSAULT_RIFLE,
    WEAPON_TYPES.GRENADE,
    WEAPON_TYPES.SNIPER_RIFLE,
    WEAPON_TYPES.GRAVITY_GUN
  ];
  assert.equal(ALL_WEAPON_TYPES.length, 8);
  for (const wt of requiredTypes) {
    assert.ok(WEAPON_SPECS[wt], `Missing WEAPON_SPECS entry for ${wt}`);
    assert.ok(
      dm.weapons.some((w) => w.type === wt && w.heldBy === null && w.ammo > 0),
      `Expected ${wt} to spawn on the ground at Deathmatch start`
    );
  }
  assert.equal(normalizeWeaponType('grenades'), WEAPON_TYPES.GRENADE);
  assert.equal(normalizeWeaponType('sniper'), WEAPON_TYPES.SNIPER_RIFLE);
  assert.equal(normalizeWeaponType('ar'), WEAPON_TYPES.ASSAULT_RIFLE);

  // Verify reaching 20 kills triggers matchOver victory!
  const winDm = createDeathmatchState({ anchorX: 6.0, anchorZ: 5.6, fighterCount: 2, weapons: [] });
  const sniper = spawnDeathmatchWeapon(winDm, WEAPON_TYPES.SNIPER_RIFLE, 3.0, -0.18, 5.6);
  const f0 = winDm.fighters[0];
  const f1 = winDm.fighters[1];
  f0.kills = 19;
  winDm.kills[0] = 19;
  f0.x = 2.0; f0.z = 5.6; f0.yaw = Math.PI * 0.5;
  f1.x = 12.0; f1.z = 5.6; f1.hp = 35;
  sniper.heldBy = f0.id;
  f0.weapon = sniper;
  f0.weaponCooldown = 0;

  const flatEnv = {
    getGroundY: () => -0.18,
    getWaterAt: () => ({ depth: 0, surfaceY: -0.18, flowX: 0, flowZ: 0 }),
    getTempAt: () => 22,
    blocks: [],
    windows: [],
    props: [],
    hazards: { lampPosts: [], trees: [], fires: [], tornadoes: [] }
  };

  let sawMatchOver = false;
  let sawSniperShot = false;
  for (let step = 0; step < 60; step++) {
    const evs = stepDeathmatch(winDm, 0.03, flatEnv);
    for (const ev of evs) {
      if (ev.type === 'weapon_shot' && ev.weaponType === WEAPON_TYPES.SNIPER_RIFLE) sawSniperShot = true;
      if (ev.type === 'match_over') sawMatchOver = true;
    }
    if (winDm.matchOver) break;
  }

  assert.equal(sawSniperShot, true, 'Sniper Rifle should fire ballistic shot');
  assert.equal(sawMatchOver, true, 'Reaching 20 kills should emit match_over event');
  assert.ok(winDm.matchOver && winDm.matchOver.winnerId === 0 && winDm.matchOver.kills === 20, 'Vanguard should win at 20 kills');

  // Restarting resets kills to 0 and increments matchNumber
  const fresh = restartDeathmatch(winDm);
  assert.equal(fresh.matchNumber, 2);
  assert.equal(fresh.killLimit, 20);
  assert.equal(fresh.totalKills, 0);
  assert.equal(fresh.matchOver, null);
});

test('Deathmatch weapons cover streams, hitscan bullets (pistol/assault rifle/sniper), and explosive projectiles (RPG/grenades) with wall blocking and respawning', () => {
  const flatEnv = {
    getGroundY: () => -0.18,
    getWaterAt: () => ({ depth: 0, surfaceY: -0.18, flowX: 0, flowZ: 0 }),
    getTempAt: () => 22,
    blocks: [],
    windows: [{ id: 0, x: 7.0, y: 1.2, z: 5.6, broken: false }],
    props: [],
    hazards: { lampPosts: [], trees: [], fires: [], tornadoes: [] }
  };

  // 1. Pistol & Assault Rifle fire ballistic shots & shatter glass window along line of fire
  for (const gunType of [WEAPON_TYPES.PISTOL, WEAPON_TYPES.ASSAULT_RIFLE]) {
    const dm = createDeathmatchState({ anchorX: 6.0, anchorZ: 5.6, fighterCount: 2, weapons: [] });
    const gun = spawnDeathmatchWeapon(dm, gunType, 3.0, -0.18, 5.6);
    const f0 = dm.fighters[0];
    const f1 = dm.fighters[1];
    f0.x = 3.0; f0.z = 5.6; f0.yaw = Math.PI * 0.5;
    f1.x = 10.0; f1.z = 5.6;
    gun.heldBy = f0.id;
    f0.weapon = gun;
    f0.weaponCooldown = 0;

    const testEnv = { ...flatEnv, windows: [{ id: 0, x: 6.5, y: 1.2, z: 5.6, broken: false }] };
    let sawShot = false;
    let sawWindow = false;
    for (let i = 0; i < 40; i++) {
      const evs = stepDeathmatch(dm, 0.03, testEnv);
      if (evs.some((e) => e.type === 'weapon_shot' && e.weaponType === gunType)) sawShot = true;
      if (evs.some((e) => e.type === 'window_smash')) sawWindow = true;
      if (sawShot && sawWindow) break;
    }
    assert.equal(sawShot, true, `${gunType} should emit weapon_shot`);
    assert.equal(sawWindow, true, `${gunType} bullet should shatter glass window along ray`);
  }

  // 2. RPG launches rocket & explodes, breaching walls and damaging opponent
  const rpgDm = createDeathmatchState({ anchorX: 6.0, anchorZ: 5.6, fighterCount: 2, weapons: [] });
  const rpg = spawnDeathmatchWeapon(rpgDm, WEAPON_TYPES.RPG, 2.0, -0.18, 5.6);
  rpgDm.fighters[0].x = 2.0; rpgDm.fighters[0].z = 5.6; rpgDm.fighters[0].yaw = Math.PI * 0.5;
  rpgDm.fighters[1].x = 10.5; rpgDm.fighters[1].z = 5.6;
  rpg.heldBy = 0;
  rpgDm.fighters[0].weapon = rpg;
  rpgDm.fighters[0].weaponCooldown = 0;

  const wallEnv = {
    ...flatEnv,
    blocks: [{ id: 77, x: 9.2, y: 1.4, z: 5.6, w: 0.4, h: 2.8, d: 3.5, isLoadBearing: true, hp: 0.9, destroyed: false }],
    windows: []
  };
  let sawRpgLaunch = false;
  let sawRpgExplosion = false;
  for (let i = 0; i < 80; i++) {
    const evs = stepDeathmatch(rpgDm, 0.03, wallEnv);
    if (evs.some((e) => e.type === 'weapon_projectile_launch' && e.weaponType === WEAPON_TYPES.RPG)) sawRpgLaunch = true;
    if (evs.some((e) => e.type === 'weapon_explosion' && e.weaponType === WEAPON_TYPES.RPG)) sawRpgExplosion = true;
    if (sawRpgExplosion) break;
  }
  assert.equal(sawRpgLaunch, true, 'RPG should launch rocket projectile');
  assert.equal(sawRpgExplosion, true, 'RPG rocket should detonate on impact');
  assert.equal(wallEnv.blocks[0].destroyed, true, 'RPG explosion should breach load-bearing wall');

  // 3. Frag Grenade arcs, bounces, and detonates on fuse expiry
  const grenDm = createDeathmatchState({ anchorX: 6.0, anchorZ: 5.6, fighterCount: 2, weapons: [] });
  const gren = spawnDeathmatchWeapon(grenDm, WEAPON_TYPES.GRENADE, 2.0, -0.18, 5.6);
  grenDm.fighters[0].x = 2.0; grenDm.fighters[0].z = 5.6; grenDm.fighters[0].yaw = Math.PI * 0.5;
  grenDm.fighters[1].x = 10.0; grenDm.fighters[1].z = 5.6;
  gren.heldBy = 0;
  grenDm.fighters[0].weapon = gren;
  grenDm.fighters[0].weaponCooldown = 0;

  let sawGrenadeThrow = false;
  let sawGrenadeExplosion = false;
  for (let i = 0; i < 120; i++) {
    const evs = stepDeathmatch(grenDm, 0.03, { ...flatEnv, windows: [] });
    if (evs.some((e) => e.type === 'weapon_projectile_launch' && e.weaponType === WEAPON_TYPES.GRENADE)) sawGrenadeThrow = true;
    if (evs.some((e) => e.type === 'weapon_explosion' && e.weaponType === WEAPON_TYPES.GRENADE)) sawGrenadeExplosion = true;
    if (sawGrenadeExplosion) break;
  }
  assert.equal(sawGrenadeThrow, true, 'Grenades should launch grenade projectile');
  assert.equal(sawGrenadeExplosion, true, 'Frag Grenade should detonate when fuse expires');

  // 4. Flamethrower & Watergun streams stop at solid walls, burning fighter prioritizes Watergun, depleted weapons respawn
  const streamDm = createDeathmatchState({ anchorX: 6.0, anchorZ: 5.6, fighterCount: 2, weapons: [] });
  const flamer = spawnDeathmatchWeapon(streamDm, WEAPON_TYPES.FLAMETHROWER, 3.0, -0.18, 5.6);
  const f0 = streamDm.fighters[0];
  const f1 = streamDm.fighters[1];
  flamer.heldBy = f0.id;
  flamer.ammo = 45;
  f0.weapon = flamer;
  f0.x = 3.0; f0.z = 5.6; f0.yaw = Math.PI * 0.5;
  f1.x = 8.0; f1.z = 5.6;
  f0.state = 'firing_weapon';
  f0.weaponFireTimer = 0;

  const blockEnv = {
    ...flatEnv,
    blocks: [{ id: 99, x: 5.5, y: 1.4, z: 5.6, w: 0.4, h: 2.8, d: 4.0, isLoadBearing: true, hp: 1.0, destroyed: false }],
    windows: []
  };
  const wallEvs = stepDeathmatch(streamDm, 0.03, blockEnv);
  const streamEv = wallEvs.find((e) => e.type === 'weapon_stream');
  assert.ok(streamEv, 'Expected weapon_stream event while firing Flamethrower');
  assert.equal(streamEv.hitWall, true, 'Intact masonry wall should block weapon stream');
  assert.equal(streamEv.hitFighter, false, 'Opponent behind intact wall should not be hit through wall');

  // Depleted weapon discards & respawns onto the ground
  const dropEvents = [];
  flamer.ammo = 0;
  dropFighterWeapon(streamDm, f0, dropEvents, 1.0);
  assert.ok(!streamDm.weapons.includes(flamer), 'Depleted weapon should be removed');
  assert.equal(streamDm.weaponRespawns.length, 1, 'Depleted weapon should queue respawn');
  streamDm.weaponRespawns[0].timer = 0.01;
  const respawnEvs = stepDeathmatch(streamDm, 0.03, { ...flatEnv, windows: [] });
  assert.ok(respawnEvs.some((e) => e.type === 'weapon_spawn' && e.weaponType === WEAPON_TYPES.FLAMETHROWER), 'Queued weapon should respawn onto ground');

  // Burning fighter prioritizes Watergun over equidistant Flamethrower
  const burningDm = createDeathmatchState({
    anchorX: 6.0,
    anchorZ: 5.6,
    fighterCount: 2,
    weapons: [
      { type: WEAPON_TYPES.FLAMETHROWER, x: 3.0, y: -0.18, z: 3.8 },
      { type: WEAPON_TYPES.WATERGUN, x: 3.0, y: -0.18, z: 7.4 }
    ]
  });
  burningDm.fighters[0].burnTimer = 4.0;
  const pick = chooseBestGroundWeapon(burningDm.fighters[0], burningDm.fighters[1], burningDm);
  assert.ok(pick && pick.weapon.type === WEAPON_TYPES.WATERGUN, 'Burning fighter should prioritize picking up a ground Watergun');
});

test('Deathmatch map is enlarged 4x in area so fighters travel significant distance before encountering each other', () => {
  const width = ARENA_BOUNDS.maxX - ARENA_BOUNDS.minX;
  const depth = ARENA_BOUNDS.maxZ - ARENA_BOUNDS.minZ;
  const area = width * depth;
  const originalArea = 51.0 * 23.0; // 1,173 m^2

  assert.equal(ARENA_AREA_SCALE, 4, 'Arena area scale should be 4x');
  assert.ok(width >= 102, `Expected expanded width (>=102m), got ${width}`);
  assert.ok(depth >= 46, `Expected expanded depth (>=46m), got ${depth}`);
  assert.ok(area >= originalArea * 4, `Expected >=4x arena area (>=${originalArea * 4} m^2), got ${area}`);

  const dm = createDeathmatchState();
  assert.equal(dm.fighters.length, 4);

  // Verify all 4 fighters spawn wide apart across all 4 quadrants
  let minPairDist = Infinity;
  let maxPairDist = 0;
  for (let i = 0; i < dm.fighters.length; i++) {
    for (let j = i + 1; j < dm.fighters.length; j++) {
      const d = Math.hypot(dm.fighters[i].x - dm.fighters[j].x, dm.fighters[i].z - dm.fighters[j].z);
      if (d < minPairDist) minPairDist = d;
      if (d > maxPairDist) maxPairDist = d;
    }
  }
  assert.ok(minPairDist >= 30.0, `Fighters should spawn far apart (>=30m) so travel is required, got min ${minPairDist.toFixed(1)}m`);
  assert.ok(maxPairDist >= 80.0, `Opposite corner fighters should span the enlarged map (>=80m), got ${maxPairDist.toFixed(1)}m`);

  // Step 1.5 seconds of travel: fighters should cover real ground before clashing (no instant melee/kill at t=0)
  const prevPositions = dm.fighters.map((f) => ({ x: f.x, z: f.z }));
  const travelDistances = dm.fighters.map(() => 0);
  const flatEnv = {
    getGroundY: () => -0.18,
    getWaterAt: () => ({ depth: 0, surfaceY: -0.18, flowX: 0, flowZ: 0 }),
    getTempAt: () => 22,
    blocks: [],
    windows: [],
    props: [],
    hazards: { lampPosts: [], trees: [], fires: [], tornadoes: [] }
  };
  for (let i = 0; i < 50; i++) {
    stepDeathmatch(dm, 0.03, flatEnv);
    for (let fi = 0; fi < dm.fighters.length; fi++) {
      const f = dm.fighters[fi];
      travelDistances[fi] += Math.hypot(f.x - prevPositions[fi].x, f.z - prevPositions[fi].z);
      prevPositions[fi].x = f.x;
      prevPositions[fi].z = f.z;
    }
  }
  for (let i = 0; i < travelDistances.length; i++) {
    assert.ok(travelDistances[i] >= 6.0, `Fighter ${i} should travel meaningful distance across the 4x map, moved ${travelDistances[i].toFixed(2)}m`);
  }
  assert.equal(dm.totalKills, 0, 'Fighters should need to travel before eliminating each other on the 4x map');
});

test('Deathmatch scatters ground weapon spawn points across all quadrants of the 4x map outside house footprints', () => {
  const dm = createDeathmatchState();
  assert.ok(WEAPON_SPAWN_POINTS.length >= 18, 'Should define plenty of scattered weapon spawn points');
  assert.ok(dm.weapons.length >= 14, `Expected broad weapon distribution across 4x map, got ${dm.weapons.length}`);

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const quadrants = new Set();
  for (const w of dm.weapons) {
    assert.equal(isInsideHouseFootprint(w.x, w.z, 0.2), false, `Weapon ${w.type} at (${w.x}, ${w.z}) should not spawn trapped inside a house footprint`);
    if (w.x < minX) minX = w.x;
    if (w.x > maxX) maxX = w.x;
    if (w.z < minZ) minZ = w.z;
    if (w.z > maxZ) maxZ = w.z;
    const qx = w.x < ARENA_CENTER.x ? 'W' : 'E';
    const qz = w.z < ARENA_CENTER.z ? 'N' : 'S';
    quadrants.add(`${qz}${qx}`);
  }

  assert.equal(quadrants.size, 4, `Weapons must be scattered across all 4 quadrants (NW/NE/SW/SE), got ${[...quadrants].join(',')}`);
  assert.ok(maxX - minX >= 70.0, `Weapons X spread should cover the enlarged map (>=70m), got ${(maxX - minX).toFixed(1)}m`);
  assert.ok(maxZ - minZ >= 30.0, `Weapons Z spread should cover the enlarged map (>=30m), got ${(maxZ - minZ).toFixed(1)}m`);

  // Every weapon type must still be guaranteed to spawn
  for (const wt of ALL_WEAPON_TYPES) {
    assert.ok(dm.weapons.some((w) => w.type === wt), `Expected scattered weapon type ${wt} on the map`);
  }

  // Subsequent match scatters weapons to rotated positions
  const dm2 = restartDeathmatch(dm);
  const movedCount = dm2.weapons.filter((w, idx) => {
    const prev = dm.weapons[idx];
    return prev && Math.hypot(w.x - prev.x, w.z - prev.z) > 2.0;
  }).length;
  assert.ok(movedCount >= dm.weapons.length * 0.5, 'Rematch should reshuffle scattered weapon spawn assignments');
});

test('Deathmatch fighters can actively fight and deal damage using their fists (multi-hit combos and close-quarters brawling)', () => {
  assert.equal(FISTS_SPEC.type, 'fists');
  assert.ok(FISTS_SPEC.moves.length >= 4, 'Fists should support a multi-hit combo moveset');

  const dm = createDeathmatchState({ anchorX: 16.0, anchorZ: 16.0, separation: 2.2, fighterCount: 2, weapons: [], fireHazards: false });
  const [f0, f1] = dm.fighters;
  // Disable grappling momentarily via stamina/throwCooldown so we specifically verify fist combo chaining
  f0.throwCooldown = 10.0;
  f1.throwCooldown = 10.0;

  const flatEnv = {
    getGroundY: () => -0.18,
    getWaterAt: () => ({ depth: 0, surfaceY: -0.18, flowX: 0, flowZ: 0 }),
    getTempAt: () => 22,
    blocks: [],
    windows: [],
    props: [],
    hazards: { lampPosts: [], trees: [], fires: [], tornadoes: [] }
  };

  const fistEvents = [];
  for (let i = 0; i < 200; i++) {
    const evs = stepDeathmatch(dm, 0.03, flatEnv);
    for (const ev of evs) {
      if (ev.type === 'strike_hit' && ev.weaponType === 'fists') {
        fistEvents.push(ev);
      }
    }
    if (dm.stats.totalKills > 0) break;
  }

  assert.ok(fistEvents.length >= 4, `Expected fighters to land multiple fist strikes, got ${fistEvents.length}`);
  assert.ok(dm.stats.totalFistHits >= 4, `Expected totalFistHits >= 4, got ${dm.stats.totalFistHits}`);
  const uniqueMoves = new Set(fistEvents.map((e) => e.moveName));
  assert.ok(uniqueMoves.size >= 2, `Expected multi-hit fist combo variety, got ${[...uniqueMoves].join(', ')}`);
  assert.ok(f0.hp < 100 || f1.hp < 100 || dm.stats.totalKills > 0, 'Fist attacks must reduce opponent health');

  // Verify a fighter holding a long-range weapon (RPG) can still punch with fists at point-blank range
  const closeDm = createDeathmatchState({ anchorX: 16.0, anchorZ: 16.0, separation: 1.5, fighterCount: 2, weapons: [], fireHazards: false });
  const rpg = spawnDeathmatchWeapon(closeDm, WEAPON_TYPES.RPG, 15.0, -0.18, 16.0);
  rpg.heldBy = 0;
  closeDm.fighters[0].weapon = rpg;
  closeDm.fighters[0].throwCooldown = 10.0;
  closeDm.fighters[1].throwCooldown = 10.0;
  let armedFistHit = false;
  for (let i = 0; i < 50; i++) {
    const evs = stepDeathmatch(closeDm, 0.03, flatEnv);
    if (evs.some((e) => e.type === 'strike_hit' && e.weaponType === 'fists' && e.attackerId === 0)) {
      armedFistHit = true;
      break;
    }
  }
  assert.equal(armedFistHit, true, 'Fighter holding an RPG should use fists when an enemy closes to point-blank range');
});

test('Deathmatch fire hazards and ambient inferno heat deal fire damage that reduces player health and can eliminate players', () => {
  assert.ok(FIRE_DAMAGE_CONFIG.directFireDps >= 10, 'Direct fire contact should deal substantial DPS');
  assert.ok(FIRE_DAMAGE_CONFIG.burnDotDps >= 6, 'Afterburn should deal noticeable DPS');

  const dm = createDeathmatchState({ anchorX: 16.0, anchorZ: 16.0, separation: 55.0, fighterCount: 2, weapons: [], fireHazards: false });
  const f0 = dm.fighters[0];
  const f1 = dm.fighters[1];
  const startHp = f0.hp;

  // Spawn a burning ground fire pool directly under f0
  const fh = spawnDeathmatchFire(dm, f0.x, f0.y, f0.z, { radius: 2.2, intensity: 1.1, permanent: true });
  assert.ok(fh && dm.fireHazards.length === 1, 'spawnDeathmatchFire should register active ground fire hazard');

  const flatEnv = {
    getGroundY: () => -0.18,
    getWaterAt: () => ({ depth: 0, surfaceY: -0.18, flowX: 0, flowZ: 0 }),
    getTempAt: () => 22,
    blocks: [],
    windows: [],
    props: [],
    hazards: { lampPosts: [], trees: [], fires: [], tornadoes: [] }
  };

  let sawFireIgnite = false;
  let sawFireDamage = false;
  let sawFireKill = false;

  // Keep f0 anchored inside the fire hazard until fire reduces health from 100 to 0
  for (let i = 0; i < 240; i++) {
    f0.x = fh.x;
    f0.z = fh.z;
    const evs = stepDeathmatch(dm, 0.03, flatEnv);
    for (const ev of evs) {
      if (ev.type === 'fire_ignite' && ev.fighterId === f0.id) sawFireIgnite = true;
      if (ev.type === 'fire_damage' && ev.fighterId === f0.id) sawFireDamage = true;
      if (ev.type === 'kill' && ev.victimId === f0.id && ev.weaponType === 'fire') sawFireKill = true;
    }
    if (f0.state === 'ko') break;
  }

  assert.equal(sawFireIgnite, true, 'Ground fire hazard should ignite fighter');
  assert.equal(sawFireDamage, true, 'Ground fire hazard should emit fire_damage events');
  assert.ok(f0.fireDamageTaken >= startHp - 1, `Fire damage should drain full health (${f0.fireDamageTaken.toFixed(1)} dmg)`);
  assert.equal(f0.hp, 0, 'Sustained fire exposure should reduce player HP to 0');
  assert.equal(sawFireKill, true, 'Fire should be able to eliminate a fighter');
  assert.ok(dm.stats.totalFireDamage >= 95, `Expected totalFireDamage >= 95, got ${dm.stats.totalFireDamage}`);
  assert.ok(dm.stats.totalFireKills >= 1, 'Should track fire eliminations in stats');

  // Verify high ambient compartment temperature (>150C) also reduces fighter health even without stepping on a fire center
  const f1StartHp = f1.hp;
  for (let i = 0; i < 40; i++) {
    stepDeathmatch(dm, 0.03, { ...flatEnv, getTempAt: () => 420 });
  }
  assert.ok(f1.hp < f1StartHp - 15, `Superheated compartment (420C) should significantly reduce player HP (${f1StartHp} -> ${f1.hp.toFixed(1)})`);

  // Verify default Deathmatch spawns live environmental fire hazards across the 4x map
  const defaultDm = createDeathmatchState();
  assert.ok(defaultDm.fireHazards.length >= 4, `Default 4x Deathmatch should include scattered fire hazards, got ${defaultDm.fireHazards.length}`);
});

test('Filipino town defines diverse non-overlapping buildings, iconic street objects, and valid weapon spawns across the 4x map', () => {
  assert.equal(TOWN_NAME, 'Barangay San Isidro');
  assert.ok(FILIPINO_BUILDINGS.length >= 10, `Expected rich variety of Filipino town buildings, got ${FILIPINO_BUILDINGS.length}`);
  assert.ok(FILIPINO_PROPS.length >= 25, `Expected plenty of Filipino street props & cover objects, got ${FILIPINO_PROPS.length}`);

  const buildingKinds = new Set(FILIPINO_BUILDINGS.map((b) => b.kind));
  for (const required of [
    'simbahan',
    'sari_sari',
    'barangay_hall',
    'palengke',
    'bahay_kubo',
    'bahay_na_bato',
    'karinderya',
    'panaderia',
    'basketball_court',
    'kiosko',
    'waiting_shed'
  ]) {
    assert.ok(buildingKinds.has(required), `Missing Filipino town building type: ${required}`);
  }

  const propKinds = new Set(FILIPINO_PROPS.map((p) => p.kind));
  for (const required of ['jeepney', 'tricycle', 'street_cart', 'chb_wall', 'crate_cluster', 'monoblock_set', 'bleachers', 'arch_pillar']) {
    assert.ok(propKinds.has(required), `Missing Filipino town prop type: ${required}`);
  }
  assert.ok(COCONUT_PALMS.length >= 10, 'Expected tropical coconut palms across the town');
  assert.ok(FIESTA_BANDERITAS.length >= 8, 'Expected fiesta banderitas overhead strings');
  assert.ok(WELCOME_ARCHES.length >= 2, 'Expected Barangay welcome arches');
  assert.ok(UTILITY_POLES.length >= 5, 'Expected utility poles along the boulevard');

  // Verify zero bounding-box overlaps among all 4 core houses and all solid Filipino town obstacles
  const allBoxes = [
    ...HOUSE_CONFIGS.map((h) => ({ id: h.name, ...computeHouseBounds(h.offsetX, h.offsetZ) })),
    ...FILIPINO_TOWN_OBSTACLES.map((o) => ({ id: o.id, minX: o.minX, maxX: o.maxX, minZ: o.minZ, maxZ: o.maxZ }))
  ];
  for (let i = 0; i < allBoxes.length; i++) {
    for (let j = i + 1; j < allBoxes.length; j++) {
      const a = allBoxes[i];
      const b = allBoxes[j];
      const overlaps = a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
      assert.equal(overlaps, false, `Structure overlap detected between ${a.id} and ${b.id}`);
    }
  }

  // Verify every weapon spawn point & default fire hazard is outside all solid town buildings/objects
  for (const wp of WEAPON_SPAWN_POINTS) {
    assert.equal(isInsideAnyStructure(wp.x, wp.z, 0.25), false, `Weapon spawn (${wp.x}, ${wp.z}) overlaps a building or solid obstacle`);
  }
  for (const fh of DEFAULT_FIRE_HAZARD_POINTS) {
    assert.equal(isInsideTownObstacle(fh.x, fh.z, 0.35), false, `Fire hazard (${fh.x}, ${fh.z}) overlaps a town building or obstacle`);
  }
});

test('Deathmatch tactical cover AI uses building cover, avoids blind reckless rushes, blocks shots behind cover, and peeks to fire', () => {
  const townObstacles = getTownCoverObstacles();
  const townEnv = {
    getGroundY: () => -0.18,
    getWaterAt: () => ({ depth: 0, surfaceY: -0.18, flowX: 0, flowZ: 0 }),
    getTempAt: () => 22,
    blocks: [],
    obstacles: townObstacles,
    windows: [],
    props: [],
    hazards: { lampPosts: [], trees: [], fires: [], tornadoes: [] }
  };

  // 1. Line-of-sight & cover detection across San Isidro Parish Church (simbahan at x=-23, z=-4.2) and Church Patio CHB low wall (z=1.8)
  const blockedByChb = hasLineOfSight(-23.0, 0.72, 3.0, -23.0, 0.72, 0.2, townEnv);
  assert.equal(blockedByChb.clear, false, 'Church Patio CHB low wall should shield a crouched fighter');
  assert.equal(blockedByChb.obstacleRef?.sourceId, 'chb_church_front');

  const clearOverChb = hasLineOfSight(-23.0, 1.45, 3.0, -23.0, 1.45, 0.2, townEnv);
  assert.equal(clearOverChb.clear, true, 'Standing shooter should have clear sightline over waist-high CHB wall');

  const blockedLos = hasLineOfSight(-23.0, 1.8, 1.0, -23.0, 1.8, -10.0, townEnv);
  assert.equal(blockedLos.clear, false, 'Simbahan Parish Church should block line of sight');
  assert.equal(blockedLos.obstacleRef?.sourceId, 'simbahan');

  const clearLos = hasLineOfSight(-15.0, 1.0, 8.7, 10.0, 1.0, 8.7, townEnv);
  assert.equal(clearLos.clear, true, 'Open center boulevard lane should have clear line of sight');

  // 2. Obstacle avoidance steers cleanly around a Jeepney blocking straight-ahead movement
  const probeFighter = { x: -19.8, y: -0.18, z: 10.6, strafeSign: 1, inFire: false };
  const steer = computeObstacleAvoidanceSteering(probeFighter, 1, 0, townEnv, null);
  assert.equal(steer.deflected, true, 'Obstacle avoidance should deflect fighter around parked Jeepney');
  assert.ok(Math.abs(steer.z) > 0.25, 'Deflected steering vector should route laterally around the Jeepney');

  // 3. Anti-blind-rush: Unarmed fighter exposed to an armed Rifleman seeks nearby building/jeepney cover instead of charging straight into gunfire!
  const rushDm = createDeathmatchState({ anchorX: -12.0, anchorZ: 8.5, separation: 14.0, fighterCount: 2, weapons: [], fireHazards: false });
  const unarmed = rushDm.fighters[0];
  const shooter = rushDm.fighters[1];
  // Place unarmed fighter near Sari-Sari Store / Jeepney 1 while rifleman holds the open boulevard
  unarmed.x = -14.0; unarmed.z = 7.4;
  shooter.x = -2.0; shooter.z = 7.4;
  const rifle = spawnDeathmatchWeapon(rushDm, WEAPON_TYPES.ASSAULT_RIFLE, -2.0, -0.18, 7.4);
  rifle.heldBy = shooter.id;
  shooter.weapon = rifle;
  shooter.weaponCooldown = 0;

  const decision = shouldSeekCover(unarmed, shooter, rushDm, townEnv, true);
  assert.equal(decision.wantCover, true, 'Unarmed fighter exposed to an armed Rifleman must seek cover rather than rush blindly');
  const coverChoice = findBestCoverSpot(unarmed, shooter, rushDm.fighters, townEnv, { match: rushDm });
  assert.ok(coverChoice, 'AI should locate nearby Filipino town building/jeepney/CHB cover');
  assert.equal(
    isPositionInCoverFrom(coverChoice.x, unarmed.y, coverChoice.z, shooter, townEnv, 0.72),
    true,
    'Chosen cover spot must actually shelter the fighter from shooter LOS'
  );

  let unarmedEnteredCover = false;
  let unarmedRecklesslyDashed = false;
  for (let i = 0; i < 120; i++) {
    const evs = stepDeathmatch(rushDm, 0.03, townEnv);
    if (unarmed.state === 'dash') unarmedRecklesslyDashed = true;
    if (unarmed.state === 'in_cover' || unarmed.inCover || evs.some((e) => e.type === 'cover_enter' && e.fighterId === unarmed.id)) {
      unarmedEnteredCover = true;
      break;
    }
  }
  assert.equal(unarmedRecklesslyDashed, false, 'Unarmed fighter should NOT recklessly shoulder-ram blindly into an armed rifleman');
  assert.equal(unarmedEnteredCover, true, 'Unarmed fighter should reach and hunker down in building/object cover');
  assert.ok(unarmed.coverUses >= 1, `Expected unarmed fighter coverUses >= 1, got ${unarmed.coverUses}`);

  // 4. Armed firefight in the Filipino town: both fighters use cover and peek out to shoot!
  const firefightDm = createDeathmatchState({ anchorX: 16.0, anchorZ: 8.0, separation: 16.0, fighterCount: 2, weapons: [], fireHazards: false });
  const fA = firefightDm.fighters[0];
  const fB = firefightDm.fighters[1];
  fA.x = -11.5; fA.z = 4.2; // Near Sari-Sari Store & Tricycle
  fB.x = 1.5; fB.z = 8.4;   // Near Jeepney 4 & Waiting Shed
  const wA = spawnDeathmatchWeapon(firefightDm, WEAPON_TYPES.ASSAULT_RIFLE, fA.x, -0.18, fA.z);
  const wB = spawnDeathmatchWeapon(firefightDm, WEAPON_TYPES.PISTOL, fB.x, -0.18, fB.z);
  wA.heldBy = fA.id; fA.weapon = wA; fA.weaponCooldown = 0;
  wB.heldBy = fB.id; fB.weapon = wB; fB.weaponCooldown = 0;

  for (let i = 0; i < 320; i++) {
    stepDeathmatch(firefightDm, 0.03, townEnv);
    // Fighters must never clip inside solid town buildings
    assert.equal(isInsideTownObstacle(fA.x, fA.z, -0.15, true), false, `Fighter A clipped inside a town building at (${fA.x.toFixed(2)}, ${fA.z.toFixed(2)})`);
    assert.equal(isInsideTownObstacle(fB.x, fB.z, -0.15, true), false, `Fighter B clipped inside a town building at (${fB.x.toFixed(2)}, ${fB.z.toFixed(2)})`);
  }

  assert.ok(
    firefightDm.stats.totalCoverUses >= 1,
    `Expected armed fighters in Filipino town to actively use building/object cover, got ${firefightDm.stats.totalCoverUses}`
  );
  assert.ok(
    firefightDm.stats.totalPeekShots >= 1 || firefightDm.stats.totalShotsFired >= 2,
    `Expected fighters to engage tactically with peek/cover fire (peekShots=${firefightDm.stats.totalPeekShots}, shots=${firefightDm.stats.totalShotsFired})`
  );
});

test('Filipino town buildings and street objects are all destructible with progressive tiers, cascades, fire, and special reactions', () => {
  // Every solid town obstacle descriptor is marked destructible
  assert.ok(FILIPINO_TOWN_OBSTACLES.length > 0);
  for (const ob of FILIPINO_TOWN_OBSTACLES) {
    assert.equal(ob.destructible, true, `Expected town obstacle ${ob.id} to be destructible`);
    assert.ok(ob.maxHp > 0, `Expected town obstacle ${ob.id} to have positive maxHp`);
  }

  const town = createFilipinoTownState();
  const expectedTotal =
    FILIPINO_BUILDINGS.filter((b) => b.solidFootprint).length +
    FILIPINO_PROPS.length +
    BASKETBALL_HOOPS.length +
    WELCOME_ARCHES.length +
    COCONUT_PALMS.length +
    UTILITY_POLES.length;
  assert.equal(town.objects.length, expectedTotal, `Expected ${expectedTotal} destructible town objects, got ${town.objects.length}`);

  // 1. Progressive destruction on San Isidro Parish Church (Simbahan): roof detaches, then upper belfry, then full collapse
  const simbahan = town.byId.get('town_simbahan');
  assert.ok(simbahan, 'Simbahan should exist in town state');
  assert.equal(isInsideTownObstacle(simbahan.x, simbahan.z, 0, true, town), true, 'Intact Simbahan should block footprint');

  const hit1 = damageTownObject(town, 'town_simbahan', simbahan.maxHp * 0.56, { reason: 'breach' });
  assert.equal(hit1.roofDetached, true, 'Heavy damage should detach Simbahan roof tier first');
  assert.equal(hit1.destroyed, false, 'Simbahan should still be standing after partial breach');

  const hit2 = damageTownObject(town, 'town_simbahan', simbahan.maxHp * 0.20, { reason: 'breach' });
  assert.equal(hit2.upperDetached, true, 'Further damage should collapse Simbahan upper belfry/pediment');
  assert.equal(hit2.destroyed, false);

  const hit3 = damageTownObject(town, 'town_simbahan', simbahan.maxHp, { reason: 'breach' });
  assert.equal(hit3.destroyed, true, 'Depleting HP must collapse Simbahan');
  assert.equal(simbahan.destroyed, true);
  assert.equal(isInsideTownObstacle(simbahan.x, simbahan.z, 0, true, town), false, 'Collapsed Simbahan must no longer block footprint');

  // 2. Cascading collapse: destroying one Welcome Arch pillar collapses the overhead Welcome Arch beam!
  const westArch = town.byId.get('arch_welcome_arch_west');
  assert.equal(westArch.destroyed, false);
  const pillarBreak = damageTownObject(town, 'prop_arch_west_north_pillar', 5.0, { reason: 'blast' });
  assert.equal(pillarBreak.destroyed, true);
  assert.equal(westArch.destroyed, true, 'Overhead Welcome Arch must collapse when a supporting pillar is destroyed');
  assert.ok(pillarBreak.cascaded.some((c) => c.obj?.id === 'arch_welcome_arch_west'), 'Cascade list should report collapsed Welcome Arch');

  // 3. Special object reactions: Jeepney fuel explosion, Water Drum water release, Utility Pole electrical arc, Monoblock/Hoop/Palm shatter
  const jeepRes = damageTownObject(town, 'prop_jeep_1', 5.0, { reason: 'blast' });
  assert.equal(jeepRes.destroyed, true);
  assert.equal(jeepRes.explosiveTriggered, true, 'Destroying a Jeepney should trigger a fuel-tank explosion');

  const crateRes = damageTownObject(town, 'prop_crates_sari', 5.0, { reason: 'breach' });
  assert.equal(crateRes.destroyed, true);
  assert.equal(crateRes.waterReleased, true, 'Destroying a crate cluster with blue 200L water drum should release water');

  const poleRes = damageTownObject(town, 'pole_utility_pole_0', 5.0, { reason: 'breach' });
  assert.equal(poleRes.destroyed, true);
  assert.equal(poleRes.electricalArc, true, 'Destroying a utility pole should trigger an electrical arc');

  const monoRes = damageTownObject(town, 'prop_monoblock_sari', 1.0, { reason: 'slam' });
  const hoopRes = damageTownObject(town, 'hoop_hoop_west', 2.0, { reason: 'breach' });
  const palmRes = damageTownObject(town, 'palm_palm_0', 2.0, { reason: 'breach' });
  assert.equal(monoRes.destroyed, true, 'Monoblock table set should be destructible');
  assert.equal(hoopRes.destroyed, true, 'Basketball hoop should be destructible');
  assert.equal(palmRes.destroyed, true, 'Coconut palm should be destructible');

  // 4. Fire ignition, charring, destruction on Bahay Kubo & extinguishing with water
  const kuboWest = town.byId.get('town_bahay_kubo_west');
  const kuboNorth = town.byId.get('town_bahay_kubo_north');
  assert.equal(igniteTownObject(town, 'town_bahay_kubo_west', 420), true, 'Bamboo/nipa Bahay Kubo should ignite');
  assert.equal(igniteTownObject(town, 'town_bahay_kubo_north', 420), true);
  assert.equal(extinguishTownObject(town, 'town_bahay_kubo_north', 0.8), true, 'Water should extinguish burning Bahay Kubo');
  assert.equal(kuboNorth.burning, false);

  for (let i = 0; i < 160; i++) {
    stepTownObjects(town, 0.08);
    if (kuboWest.destroyed) break;
  }
  assert.equal(kuboWest.destroyed, true, 'Sustained fire should burn down bamboo/nipa Bahay Kubo');
  assert.equal(kuboNorth.destroyed, false, 'Extinguished Bahay Kubo should survive');
});

test('Disasters (Tornado, Flash Flood, Earthquake, Meteor) damage and destroy Filipino town buildings and objects', () => {
  // 1. Tornado over Sari-Sari Store & Tricycle
  const townT = createFilipinoTownState();
  const sari = townT.byId.get('town_sari_sari_store');
  const torn = createTornado(sari.x, sari.z, { wanderRadius: 0, spinUpTime: 0.05 });
  for (let i = 0; i < 200; i++) {
    stepTornado(torn, 0.05);
    applyTornadoToTown(townT, torn, computeTornadoWindAt, 0.05);
  }
  assert.ok(sari.roofDestroyed, 'Tornado wind uplift should tear roof off Sari-Sari Store');
  assert.ok(sari.integrity < 0.5 || sari.destroyed, `Tornado should heavily damage or destroy Sari-Sari Store (integrity=${sari.integrity})`);

  // 2. Flash Flood sweeping through street carts, monoblocks & CHB walls
  const townF = createFilipinoTownState();
  const flood = createFlashFlood({ direction: 1, startX: -32, endX: 65, surgeTime: 3.5, peakDepth: 2.6, minZ: -20, maxZ: 26 });
  boostFlashFlood(flood);
  for (let i = 0; i < 160; i++) {
    stepFlashFlood(flood, 0.05);
    applyFloodToTown(townF, flood, computeFloodSurfaceAt, 0.05);
  }
  const floodDestroyed = townF.objects.filter((o) => o.destroyed).length;
  assert.ok(floodDestroyed >= 5, `Flash Flood should demolish vulnerable Filipino town street objects & walls, destroyed=${floodDestroyed}`);

  // 3. Earthquake shearing town buildings & walls
  const townQ = createFilipinoTownState();
  const quake = createEarthquake({ seed: 2.3, epicenterX: 16, epicenterZ: 0 });
  triggerEarthquakeAftershock(quake);
  for (let i = 0; i < 180; i++) {
    stepEarthquake(quake, 0.05);
    applyEarthquakeToTown(townQ, quake, computeQuakeGroundAccel, 0.05);
  }
  const quakeDamaged = townQ.objects.filter((o) => o.integrity < 0.85).length;
  assert.ok(quakeDamaged >= 10, `Earthquake should structurally damage Filipino town buildings/objects, damaged=${quakeDamaged}`);

  // 4. Meteor Strike vaporizing Barangay Hall & blasting nearby objects
  const townM = createFilipinoTownState();
  const brgy = townM.byId.get('town_barangay_hall');
  const meteorHits = applyMeteorToTown(townM, { x: brgy.x, y: 0, z: brgy.z }, 3.4, 13.0);
  assert.ok(meteorHits.length >= 2, 'Meteor strike should hit Barangay Hall and nearby street objects');
  assert.equal(brgy.destroyed, true, 'Direct meteor impact should vaporize Barangay Hall');
});

test('Deathmatch weapons and fighter slams destroy Filipino town cover and dynamically clear line-of-sight', () => {
  const town = createFilipinoTownState();
  const townEnv = {
    getGroundY: () => -0.18,
    getWaterAt: () => ({ depth: 0, surfaceY: -0.18, flowX: 0, flowZ: 0 }),
    getTempAt: () => 22,
    blocks: [],
    obstacles: town.solidObstacles,
    townObjects: town.objects,
    windows: [],
    props: [],
    hazards: { lampPosts: [], trees: [], fires: [], tornadoes: [] }
  };

  // Church Patio CHB wall blocks crouched LOS initially
  const chb = town.byId.get('prop_chb_church_front');
  assert.equal(hasLineOfSight(-23.0, 0.72, 3.2, -23.0, 0.72, 0.2, townEnv).clear, false);

  // Fighter with RPG blasts through CHB wall shielding opponent!
  const dm = createDeathmatchState({ anchorX: -23.0, anchorZ: 3.5, separation: 4.5, fighterCount: 2, weapons: [], fireHazards: false });
  const f0 = dm.fighters[0];
  const f1 = dm.fighters[1];
  f0.x = -23.0; f0.z = 4.0;
  f1.x = -23.0; f1.z = 0.4;
  const rpg = spawnDeathmatchWeapon(dm, WEAPON_TYPES.RPG, f0.x, -0.18, f0.z);
  rpg.heldBy = f0.id;
  f0.weapon = rpg;
  f0.weaponCooldown = 0;

  let sawTownDamageEvent = false;
  for (let i = 0; i < 140; i++) {
    const evs = stepDeathmatch(dm, 0.03, townEnv);
    if (evs.some((e) => e.type === 'town_damage')) sawTownDamageEvent = true;
    if (chb.destroyed) break;
  }

  assert.equal(sawTownDamageEvent, true, 'Deathmatch combat should emit town_damage events when hitting Filipino town cover');
  assert.equal(chb.destroyed, true, 'RPG blast should demolish the Church Patio CHB wall');
  assert.equal(
    hasLineOfSight(-23.0, 0.72, 3.2, -23.0, 0.72, 0.2, townEnv).clear,
    true,
    'Once CHB wall is destroyed, line-of-sight through its former position must be clear'
  );
  assert.equal(
    getActiveTownObstacles(town).some((o) => o.id === chb.id),
    false,
    'Destroyed town cover must be excluded from active obstacles'
  );

  // High-speed thrown fighter slamming into a street cart shatters it!
  const cart = town.byId.get('prop_cart_1');
  assert.equal(cart.destroyed, false);
  const slamDm = createDeathmatchState({ anchorX: cart.x - 1.5, anchorZ: cart.z, separation: 8.0, fighterCount: 2, weapons: [], fireHazards: false });
  const thrown = slamDm.fighters[0];
  thrown.x = cart.x - 0.85;
  thrown.z = cart.z;
  thrown.y = 0.25;
  thrown.vx = 13.5;
  thrown.vy = 1.5;
  thrown.vz = 0;
  thrown.state = 'airborne';
  thrown.grounded = false;
  thrown.wallImpactCooldown = 0;

  let cartSlamEv = false;
  for (let i = 0; i < 20; i++) {
    const evs = stepDeathmatch(slamDm, 0.025, townEnv);
    if (evs.some((e) => e.type === 'town_damage' && e.townObjectId === cart.id)) cartSlamEv = true;
    if (cart.destroyed) break;
  }
  assert.equal(cartSlamEv, true, 'High-speed fighter slam into street cart should emit town_damage');
  assert.equal(cart.destroyed, true, 'High-speed fighter slam should shatter the street-food pushcart');
});

test('Deathmatch allows joining the match to replace any fighter, switching fighters, leaving, and persisting across rematch', () => {
  const dm = createDeathmatchState({ anchorX: 16.0, anchorZ: 10.0, fighterCount: 4, weapons: [], fireHazards: false });
  assert.equal(dm.playerFighterId, null, 'Deathmatch should start in spectator mode with no player fighter');
  assert.equal(getPlayerFighter(dm), null);

  // Join and replace fighter 1 (Apex)
  const apex = joinDeathmatchAsFighter(dm, 1);
  assert.ok(apex && apex.id === 1, 'joinDeathmatchAsFighter(dm, 1) should take over fighter 1');
  assert.equal(dm.playerFighterId, 1);
  assert.equal(apex.isPlayer, true);
  assert.equal(getPlayerFighter(dm), apex);
  assert.equal(dm.fighters.filter((f) => f.isPlayer).length, 1, 'Exactly one fighter should be player-controlled');

  // Switch to fighter 3 (Nova) — Apex must cleanly return to AI
  const nova = joinDeathmatchAsFighter(dm, 3);
  assert.equal(dm.playerFighterId, 3);
  assert.equal(nova.isPlayer, true);
  assert.equal(apex.isPlayer, false, 'Previous fighter must be handed back to AI when switching');
  assert.equal(dm.fighters.filter((f) => f.isPlayer).length, 1);

  // Rematch preserves player fighter slot by default
  const dm2 = restartDeathmatch(dm);
  assert.equal(dm2.playerFighterId, 3, 'restartDeathmatch should preserve player control slot by default');
  assert.equal(dm2.fighters[3].isPlayer, true);
  assert.equal(dm2.fighters.filter((f) => f.isPlayer).length, 1);

  // Leaving returns control to AI
  const left = leaveDeathmatchPlayer(dm2);
  assert.equal(left, true);
  assert.equal(dm2.playerFighterId, null);
  assert.equal(dm2.fighters[3].isPlayer, false);
  assert.equal(getPlayerFighter(dm2), null);

  // Verify HUD markup includes Join Match button, clickable fighter cards, crosshair & touch controls
  const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
  assert.ok(html.includes('id="btn-dm-join"'), 'Deathmatch HUD must include Join Match button');
  assert.ok(html.includes('data-fighter-id="0"') && html.includes('data-fighter-id="3"'), 'Fighter cards must expose data-fighter-id for direct replacement');
  assert.ok(html.includes('id="dm-player-hud"') && html.includes('id="dm-crosshair"') && html.includes('id="dm-player-bar"'), 'Player combat HUD, crosshair, and vitals bar must exist');
  assert.ok(html.includes('id="dm-touch-controls"') && html.includes('id="dm-touch-stick"'), 'Mobile touch controls must exist for player combat');
});

test('Joined Deathmatch player can move, jump, crouch, pick up weapons, shoot, punch, and grapple-throw AI opponents', () => {
  const flatEnv = {
    getGroundY: () => -0.18,
    getWaterAt: () => ({ depth: 0, surfaceY: -0.18, flowX: 0, flowZ: 0 }),
    getTempAt: () => 22,
    blocks: [],
    obstacles: [],
    windows: [],
    props: [],
    hazards: { lampPosts: [], trees: [], fires: [], tornadoes: [] }
  };

  // 1. Locomotion, Jump, Crouch, and AI non-interference
  const dm = createDeathmatchState({ anchorX: 16.0, anchorZ: 10.0, separation: 24.0, fighterCount: 2, weapons: [], fireHazards: false });
  const player = joinDeathmatchAsFighter(dm, 0);
  const startX = player.x;
  const startZ = player.z;

  // Move forward along +Z (yaw = 0)
  setDeathmatchPlayerInput(dm, { yaw: 0, moveForward: 1, moveRight: 0, sprint: true });
  for (let i = 0; i < 20; i++) stepDeathmatch(dm, 0.03, flatEnv);
  assert.ok(player.z > startZ + 3.0, `Player moving forward (yaw=0) should advance +Z (${startZ.toFixed(2)} -> ${player.z.toFixed(2)})`);
  assert.ok(Math.abs(player.x - startX) < 0.35, 'Moving straight forward should not drift laterally');

  // Strafe right (screen-right at yaw=0 is -X)
  const beforeStrafeX = player.x;
  setDeathmatchPlayerInput(dm, { yaw: 0, moveForward: 0, moveRight: 1, sprint: false });
  for (let i = 0; i < 15; i++) stepDeathmatch(dm, 0.03, flatEnv);
  assert.ok(player.x < beforeStrafeX - 1.5, `Strafing right at yaw=0 should move along -X (${beforeStrafeX.toFixed(2)} -> ${player.x.toFixed(2)})`);

  // Jump rises smoothly and lands cleanly without knockdown
  setDeathmatchPlayerInput(dm, { moveForward: 0, moveRight: 0, jump: true });
  stepDeathmatch(dm, 0.03, flatEnv);
  assert.ok(player.y > -0.10 && player.vy > 4.0, 'Jump should launch player upward');
  assert.notEqual(player.state, 'airborne', 'Normal player jump must not trigger ragdoll airborne knockdown');
  for (let i = 0; i < 40; i++) stepDeathmatch(dm, 0.03, flatEnv);
  assert.equal(player.grounded, true, 'Player should land cleanly after jump');
  assert.notEqual(player.state, 'knockdown', 'Landing from a normal jump must not cause knockdown');

  // Crouch lowers profile
  setDeathmatchPlayerInput(dm, { crouch: true });
  stepDeathmatch(dm, 0.03, flatEnv);
  assert.equal(player.crouching, true, 'Holding crouch while grounded should crouch player');
  setDeathmatchPlayerInput(dm, { crouch: false });

  // 2. Auto-pickup weapon, shoot AI fighter, deal damage & score kill!
  const shootDm = createDeathmatchState({ anchorX: 16.0, anchorZ: 10.0, separation: 8.0, fighterCount: 2, weapons: [], fireHazards: false });
  const p0 = joinDeathmatchAsFighter(shootDm, 0);
  const ai1 = shootDm.fighters[1];
  const rifle = spawnDeathmatchWeapon(shootDm, WEAPON_TYPES.ASSAULT_RIFLE, p0.x + 0.4, p0.y, p0.z);
  const interactable = findNearbyPlayerInteractable(shootDm, p0, flatEnv);
  assert.ok(interactable && interactable.kind === 'weapon' && interactable.weapon.id === rifle.id, 'Interactable finder should detect nearby ground weapon');

  stepDeathmatch(shootDm, 0.03, flatEnv);
  assert.equal(p0.weapon?.id, rifle.id, 'Unarmed player should auto-pickup ground weapon within reach');

  // Aim straight at AI opponent and fire until eliminated
  let sawShot = false;
  let sawKill = false;
  for (let i = 0; i < 90; i++) {
    const aimYaw = Math.atan2(ai1.x - p0.x, ai1.z - p0.z);
    setDeathmatchPlayerInput(shootDm, {
      yaw: aimYaw,
      pitch: 0,
      moveForward: 0,
      moveRight: 0,
      fire: true,
      aimX: ai1.x,
      aimY: ai1.y + 0.96,
      aimZ: ai1.z
    });
    const evs = stepDeathmatch(shootDm, 0.03, flatEnv);
    if (evs.some((e) => e.type === 'weapon_shot' && e.fighterId === p0.id && e.hitFighter)) sawShot = true;
    if (evs.some((e) => e.type === 'kill' && e.killerId === p0.id && e.victimId === ai1.id)) {
      sawKill = true;
      break;
    }
  }
  assert.equal(sawShot, true, 'Player shooting Assault Rifle at AI opponent should land hitscan hits');
  assert.equal(sawKill, true, 'Player shooting AI opponent should eliminate them and score a kill');
  assert.ok(p0.kills >= 1, `Player kill count should increment, got ${p0.kills}`);

  // Drop weapon with [Q] and swap with [E]
  const rpg = spawnDeathmatchWeapon(shootDm, WEAPON_TYPES.RPG, p0.x + 0.8, p0.y, p0.z);
  setDeathmatchPlayerInput(shootDm, { fire: false, interactPressed: true });
  stepDeathmatch(shootDm, 0.03, flatEnv);
  assert.equal(p0.weapon?.id, rpg.id, 'Pressing [E] near a ground weapon should swap to it');
  setDeathmatchPlayerInput(shootDm, { dropWeapon: true });
  stepDeathmatch(shootDm, 0.03, flatEnv);
  assert.equal(p0.weapon, null, 'Pressing [Q] should drop the player held weapon');

  // 3. Unarmed Fists melee combat + Grapple & Throw
  const brawlDm = createDeathmatchState({ anchorX: 16.0, anchorZ: 10.0, separation: 1.4, fighterCount: 2, weapons: [], fireHazards: false });
  const bPlayer = joinDeathmatchAsFighter(brawlDm, 0);
  const bAi = brawlDm.fighters[1];
  bAi.throwCooldown = 10.0;
  bAi.strikeCooldown = 10.0;

  let landedPunch = false;
  for (let i = 0; i < 20; i++) {
    const aimYaw = Math.atan2(bAi.x - bPlayer.x, bAi.z - bPlayer.z);
    setDeathmatchPlayerInput(brawlDm, { yaw: aimYaw, firePressed: i === 0, fire: true });
    const evs = stepDeathmatch(brawlDm, 0.03, flatEnv);
    if (evs.some((e) => e.type === 'strike_hit' && e.attackerId === bPlayer.id && e.weaponType === 'fists')) {
      landedPunch = true;
      break;
    }
  }
  assert.equal(landedPunch, true, 'Unarmed player should land Fists combo punches against nearby AI fighter');
  assert.ok(bAi.hp < 100, 'Player fist strike must reduce AI fighter HP');

  // Close in and grapple-throw the AI fighter!
  bPlayer.x = bAi.x - 1.2;
  bPlayer.z = bAi.z;
  bPlayer.state = 'approach';
  bPlayer.throwCooldown = 0;
  bPlayer.actionCooldown = 0;
  bAi.state = 'approach';
  let sawGrapple = false;
  let sawThrow = false;
  for (let i = 0; i < 30; i++) {
    const aimYaw = Math.atan2(bAi.x - bPlayer.x, bAi.z - bPlayer.z);
    setDeathmatchPlayerInput(brawlDm, { yaw: aimYaw, fire: false, grapplePressed: i === 0 });
    const evs = stepDeathmatch(brawlDm, 0.03, flatEnv);
    if (evs.some((e) => e.type === 'grapple_start' && e.attackerId === bPlayer.id)) sawGrapple = true;
    if (evs.some((e) => e.type === 'throw_launch' && e.attackerId === bPlayer.id && e.targetId === bAi.id)) {
      sawThrow = true;
      break;
    }
  }
  assert.equal(sawGrapple, true, 'Player should be able to grapple a nearby AI fighter');
  assert.equal(sawThrow, true, 'Player should hurl the grappled AI fighter across the arena');
  assert.ok(bPlayer.throwsLanded >= 1);

  // 4. Player stream weapon (Flamethrower), explosive projectile (RPG), and prop hurling
  const specDm = createDeathmatchState({ anchorX: 16.0, anchorZ: 10.0, separation: 5.5, fighterCount: 2, weapons: [], fireHazards: false });
  const sp = joinDeathmatchAsFighter(specDm, 0);
  const sAi = specDm.fighters[1];
  sAi.throwCooldown = 10.0;

  // Flamethrower stream ignites & damages AI opponent
  const flamer = spawnDeathmatchWeapon(specDm, WEAPON_TYPES.FLAMETHROWER, sp.x, sp.y, sp.z);
  stepDeathmatch(specDm, 0.03, flatEnv);
  assert.equal(sp.weapon?.id, flamer.id);
  let sawStream = false;
  for (let i = 0; i < 18; i++) {
    const yaw = Math.atan2(sAi.x - sp.x, sAi.z - sp.z);
    setDeathmatchPlayerInput(specDm, { yaw, pitch: 0, fire: true, aimX: sAi.x, aimY: sAi.y + 0.95, aimZ: sAi.z });
    const evs = stepDeathmatch(specDm, 0.03, flatEnv);
    if (evs.some((e) => e.type === 'weapon_stream' && e.fighterId === sp.id && e.hitFighter)) sawStream = true;
  }
  assert.equal(sawStream, true, 'Player Flamethrower stream should hit AI opponent');
  assert.ok(sAi.burnTimer > 0 && sAi.hp < 100, 'Player Flamethrower should ignite and damage AI opponent');

  // Swap to RPG & launch rocket toward AI
  const rpg2 = spawnDeathmatchWeapon(specDm, WEAPON_TYPES.RPG, sp.x + 0.3, sp.y, sp.z);
  setDeathmatchPlayerInput(specDm, { fire: false, interactPressed: true });
  stepDeathmatch(specDm, 0.03, flatEnv);
  assert.equal(sp.weapon?.id, rpg2.id);
  let sawRpgLaunch = false;
  for (let i = 0; i < 6; i++) {
    const yawRpg = Math.atan2(sAi.x - sp.x, sAi.z - sp.z);
    setDeathmatchPlayerInput(specDm, { yaw: yawRpg, pitch: 0, fire: true, aimX: sAi.x, aimY: sAi.y + 0.95, aimZ: sAi.z });
    const rpgEvs = stepDeathmatch(specDm, 0.03, flatEnv);
    if (rpgEvs.some((e) => e.type === 'weapon_projectile_launch' && e.fighterId === sp.id && e.weaponType === WEAPON_TYPES.RPG)) {
      sawRpgLaunch = true;
      break;
    }
  }
  assert.equal(sawRpgLaunch, true, 'Player RPG should launch a rocket projectile');

  // Drop weapon, step away from dropped weapons, grab an explosive prop with [E], and hurl it with Fire!
  setDeathmatchPlayerInput(specDm, { dropWeapon: true, fire: false });
  stepDeathmatch(specDm, 0.03, flatEnv);
  specDm.weapons = [];
  const propEnv = {
    ...flatEnv,
    props: [{ id: 'can_1', kind: 'explosive', name: 'Solvent Cans', x: sp.x + 0.6, y: sp.y, z: sp.z, radius: 0.4, explosive: true, burning: false, intact: true }]
  };
  setDeathmatchPlayerInput(specDm, { interactPressed: true, fire: false });
  stepDeathmatch(specDm, 0.03, propEnv);
  assert.ok(sp.heldProp && sp.heldProp.propId === 'can_1', 'Player pressing [E] near a prop should pick it up');
  setDeathmatchPlayerInput(specDm, { firePressed: true });
  const hurlEvs = stepDeathmatch(specDm, 0.03, propEnv);
  assert.ok(hurlEvs.some((e) => e.type === 'prop_throw' && e.fighterId === sp.id && e.propId === 'can_1'), 'Player pressing Fire while carrying a prop should hurl it');
});

test('Filipino town buildings have modular structural parts, support-path staged collapse, and segmented barrier bays', () => {
  const town = createFilipinoTownState();
  assert.ok(town.allParts.length >= 80, `Expected modular parts across all Filipino buildings & barriers, got ${town.allParts.length}`);

  // 1. Every destructible Filipino town building has load-bearing supports and roof/upper parts
  const buildings = town.objects.filter((o) => o.category === 'building');
  assert.ok(buildings.length >= 10);
  for (const b of buildings) {
    assert.equal(b.physicsMode, 'building', `${b.id} should use building physicsMode`);
    assert.ok(b.parts.length >= 3, `${b.id} should have >= 3 modular structural parts`);
    assert.ok(b.parts.some((p) => p.isLoadBearing), `${b.id} must have load-bearing structural parts`);
    assert.ok(b.parts.some((p) => p.isRoof && p.detachAsDynamic), `${b.id} must have detachable dynamic roof part`);
  }

  // 2. Pinpoint support-key dependency on Simbahan: breaching tower_base collapses upper_belfry & roof_dome while nave stays standing!
  const simbahan = town.byId.get('town_simbahan');
  const towerHit = damageTownPart(town, simbahan, 'tower_base', 5.0, { reason: 'breach', stagedCollapse: false });
  assert.equal(towerHit.hit, true);
  assert.equal(simbahan.partsByKey.get('tower_base').destroyed, true);
  assert.equal(simbahan.partsByKey.get('upper_belfry').destroyed, true, 'Breaking bell tower base must collapse belfry');
  assert.equal(simbahan.partsByKey.get('roof_dome').destroyed, true, 'Breaking bell tower base must detach dome');
  assert.equal(simbahan.partsByKey.get('wall_back').destroyed, false, 'Nave back wall must remain standing after bell tower breach');
  assert.equal(simbahan.destroyed, false, 'Simbahan nave should remain standing while >42% load-bearing supports remain');

  // 3. Red Faction staged load-bearing collapse on Barangay Hall when load-bearing walls drop below 42% support ratio
  const brgy = town.byId.get('town_barangay_hall');
  // 5 load-bearing parts: wall_front, wall_back, wall_left, wall_right, portico_cols -> break 3 -> 2/5 = 0.40 < 0.42!
  damageTownPart(town, brgy, 'wall_front', 5.0, { reason: 'breach', stagedCollapse: true });
  damageTownPart(town, brgy, 'wall_left', 5.0, { reason: 'breach', stagedCollapse: true });
  assert.equal(brgy.destroyed, false, 'Barangay Hall should remain standing with 3/5 supports intact');
  damageTownPart(town, brgy, 'portico_cols', 5.0, { reason: 'breach', stagedCollapse: true });
  assert.ok(brgy.parts.some((p) => p.collapsing), 'Remaining Barangay Hall parts should enter staged collapse below 42% support');
  assert.ok(brgy.parts.some((p) => p.sagAmount > 0.5), 'Overloaded Barangay Hall parts should exhibit progressive sag');

  let sawStagedDetachment = false;
  for (let i = 0; i < 40; i++) {
    const colRes = stepTownStructuralIntegrity(town, 0.04, { stagedCollapse: true });
    if (colRes.some((r) => r.obj.id === brgy.id && r.detachedParts.length > 0)) {
      sawStagedDetachment = true;
    }
    if (brgy.destroyed) break;
  }
  assert.equal(sawStagedDetachment, true, 'Staged collapse must detach Barangay Hall roof & remaining walls progressively');
  assert.equal(brgy.destroyed, true, 'Barangay Hall must complete collapse once staged delays elapse');

  // 4. Segmented CHB barrier allows breaching middle bay while outer bays remain intact
  const chb = town.byId.get('prop_chb_church_front');
  assert.equal(chb.parts.length, 3, 'CHB wall should have 3 modular bays');
  const bayRes = damageTownPart(town, chb, 'bay_1', 2.0, { reason: 'breach', stagedCollapse: true });
  assert.equal(bayRes.hit, true);
  assert.equal(chb.partsByKey.get('bay_1').destroyed, true);
  assert.equal(chb.partsByKey.get('bay_0').destroyed, false, 'Adjacent CHB bay_0 should stay standing');
  assert.equal(chb.partsByKey.get('bay_2').destroyed, false, 'Adjacent CHB bay_2 should stay standing');
  assert.equal(chb.destroyed, false);
});

test('Filipino street props have realistic rigid-body physics profiles, dynamic uprooting, buoyancy, and topple modes', () => {
  assert.ok(MATERIAL_PHYSICS.plastic, 'MATERIAL_PHYSICS should define plastic preset for monoblocks & crates');

  const town = createFilipinoTownState();
  const mono = town.byId.get('prop_monoblock_sari');
  const crates = town.byId.get('prop_crates_sari');
  const cart = town.byId.get('prop_cart_1');
  const trike = town.byId.get('prop_trike_1');
  const jeep = town.byId.get('prop_jeep_1');
  const palm = town.byId.get('palm_palm_0');
  const pole = town.byId.get('pole_utility_pole_0');
  const hoop = town.byId.get('hoop_hoop_west');
  const arch = town.byId.get('arch_welcome_arch_west');

  // Movable dynamic props & density hierarchy (light props buoyant < 1.0, heavy vehicles > 1.0)
  for (const p of [mono, crates, cart, trike, jeep]) {
    assert.equal(p.physicsMode, 'dynamic_prop', `${p.id} should be a dynamic_prop`);
  }
  assert.ok(mono.density < 1.0 && crates.density < 1.0 && cart.density < 1.0, 'Monoblocks, crates, and wooden pushcarts should be buoyant (< 1.0)');
  assert.ok(trike.density > 1.0 && jeep.density > trike.density, 'Tricycle & Jeepney should be heavier than water with Jeepney heaviest');

  // Topple props (palms, utility poles, hoops, overhead arches)
  for (const tp of [palm, pole, hoop, arch]) {
    assert.equal(tp.physicsMode, 'topple_prop', `${tp.id} should use topple_prop physicsMode`);
  }

  // Light buoyant street props release via shouldFloatRelease when outdoor water rises
  assert.equal(
    shouldFloatRelease({
      density: mono.density,
      wetness: 0,
      absorbency: mono.absorbency,
      bottomY: mono.minY,
      height: mono.h,
      surfaceY: mono.minY + mono.h * 0.85,
      waterDepth: mono.h * 0.85
    }),
    true,
    'Monoblock set should float-release in deep water'
  );
  assert.equal(
    shouldFloatRelease({
      density: jeep.density,
      wetness: 0,
      absorbency: jeep.absorbency,
      bottomY: jeep.minY,
      height: jeep.h,
      surfaceY: jeep.minY + jeep.h * 0.9,
      waterDepth: jeep.h * 0.9
    }),
    false,
    'Heavy steel Jeepney should NOT float-release in still water'
  );

  // Blast or breach on Jeepney sets shouldUproot so Rapier launches it as a dynamic rigid body
  const jeepBlast = damageTownObject(town, jeep, 0.35, { reason: 'blast' });
  assert.equal(jeepBlast.shouldUproot, true, 'Blast hitting Jeepney should uproot it into dynamic rigid-body physics');
  assert.equal(jeepBlast.destroyed, false);

  // Live transform sync updates AABB bounds accurately as dynamic prop moves
  syncDynamicTownObjectTransform(jeep, { x: jeep.x + 4.5, y: 1.2, z: jeep.z - 2.0 });
  assert.ok(Math.abs(jeep.x - (-16.5 + 4.5)) < 1e-4);
  assert.ok(jeep.minX < jeep.x && jeep.maxX > jeep.x);
  assert.ok(jeep.minZ < jeep.z && jeep.maxZ > jeep.z);
});

test('destruction realism: span-based slab support, physical m*g*h impact, lateral flood pressure, and blast loads', () => {
  const slab = { id: 10, floor: 1, isSlab: true, width: 6.2, depth: 5.8, integrity: 1.0, destroyed: false, origPos: { x: 0, y: 2.71, z: 0 } };
  const spanningWalls = [{ x: -3.0, y: 1.4, z: 0 }, { x: 3.0, y: 1.4, z: 0 }];
  const oneSideWall = [{ x: -3.0, y: 1.4, z: 0 }];

  const spanRes = evaluateSlabSupport(slab, spanningWalls);
  assert.equal(spanRes.supported, true);
  assert.equal(spanRes.mode, 'spanning');

  const cantiRes = evaluateSlabSupport(slab, oneSideWall);
  assert.equal(cantiRes.mode, 'cantilever');

  const noWallRes = evaluateSlabSupport(slab, [{ x: 6.5, y: 1.4, z: 0 }]);
  assert.equal(noWallRes.supported, false);

  // Physical E = m*g*h: heavy roof drop does much more damage than light plaster chunk
  const slabLight = { id: 20, floor: 1, isSlab: true, width: 4.0, depth: 4.0, integrity: 1.0, destroyed: false, origPos: { x: 0, y: 2.7, z: 0 } };
  const slabHeavy = { id: 21, floor: 1, isSlab: true, width: 4.0, depth: 4.0, integrity: 1.0, destroyed: false, origPos: { x: 0, y: 2.7, z: 0 } };
  applyCollapseImpactDamage({ blocks: [slabLight], targetFloor: 1, impactPos: { x: 0, y: 2.7, z: 0 }, fallingMass: 60, dropHeight: 2.8 });
  applyCollapseImpactDamage({ blocks: [slabHeavy], targetFloor: 1, impactPos: { x: 0, y: 2.7, z: 0 }, fallingMass: 700, dropHeight: 5.6 });
  assert.ok(slabHeavy.integrity < slabLight.integrity, 'Heavy high drop should deal significantly more pancake impact damage');

  // Lateral hydrostatic flood pressure weakens & breaks already-damaged masonry wall,
  // while intact walls and slabs are never destroyed by hose flooding alone
  const intactWall = { id: 29, floor: 0, isLoadBearing: true, isSlab: false, materialType: 'plaster_masonry', integrity: 1.0, destroyed: false };
  const intactSlab = { id: 28, floor: 1, isLoadBearing: false, isSlab: true, materialType: 'timber_slab', integrity: 1.0, destroyed: false };
  const floodWall = { id: 30, floor: 0, isLoadBearing: true, isSlab: false, materialType: 'plaster_masonry', integrity: 0.55, destroyed: false };
  const reasons = [];
  for (let i = 0; i < 200; i++) {
    stepStructuralIntegrity({
      dt: 0.1,
      blocks: [intactWall, intactSlab, floodWall],
      floorTemps: [22, 22, 22],
      numFloors: 3,
      floorWaterVolumes: [350, 350, 0],
      onBlockDestroyed: (_b, reason) => reasons.push(reason)
    });
  }
  assert.equal(intactWall.destroyed, false, 'Hose flooding alone must not destroy an intact wall');
  assert.equal(intactSlab.destroyed, false, 'Hose flooding alone must not destroy an intact floor slab');
  assert.equal(floodWall.destroyed, true, 'Deep floodwater lateral pressure should still break an already-weakened masonry wall');
  assert.ok(reasons.includes('hydrostatic'), 'Failure reason should be hydrostatic');

  // Blast load damages & fractures nearby wall
  const blastWall = { id: 31, floor: 0, isLoadBearing: true, isSlab: false, integrity: 0.4, destroyed: false, origPos: { x: 0.8, y: 1.4, z: 0 } };
  const broken = applyBlastLoadToBlocks({ blocks: [blastWall], origin: { x: 0, y: 1.4, z: 0 }, radius: 3.0, peakPressure: 0.85, floor: 0 });
  assert.equal(broken.length, 1);
  assert.equal(blastWall.destroyed, true);
});

test('fire realism: Stefan-Boltzmann T^4 radiation, two-zone smoke layer, burn curve, latent-heat suppression, and rekindling', () => {
  assert.ok(computeRadiativePower(800) > computeRadiativePower(400) * 4, 'Stefan-Boltzmann T^4 should scale super-linearly with temperature');

  const earlyCurve = computeBurnCurveMultiplier({ fuel: 0.98, burnTime: 0.5 });
  const peakCurve = computeBurnCurveMultiplier({ fuel: 0.65, burnTime: 10.0 });
  const decayCurve = computeBurnCurveMultiplier({ fuel: 0.08, burnTime: 30.0 });
  assert.ok(peakCurve > earlyCurve && peakCurve > decayCurve, 'Burn curve should follow growth -> peak -> decay');

  // Two-zone smoke layer descends and heats tall/elevated items faster than low items
  const flammables = [
    { name: 'Sofa', floor: 0, burning: true, temp: 650, ignitionTemp: 260, fuel: 1.0, wetness: 0, pos: { x: -2.0, y: 0, z: 0 } },
    { name: 'Tall Shelf', floor: 0, burning: false, temp: 22, ignitionTemp: 260, fuel: 1.0, wetness: 0, height: 2.2, pos: { x: 2.5, y: 0, z: 0 } },
    { name: 'Low Mat', floor: 0, burning: false, temp: 22, ignitionTemp: 260, fuel: 1.0, wetness: 0, height: 0.05, pos: { x: 2.5, y: 0, z: 0 } }
  ];
  const floorTemps = [220, 22, 22];
  const floorSoot = [0.65, 0, 0];
  const layerHeights = [2.8, 2.8, 2.8];
  const upperLayerTemps = [220, 22, 22];
  for (let i = 0; i < 60; i++) {
    stepThermalCompartments({
      dt: 0.05,
      flammables,
      floorTemps,
      floorSoot,
      layerHeights,
      upperLayerTemps,
      windows: [{ broken: false }, { broken: false }, { broken: false }],
      getPos: (item) => item.pos
    });
  }
  assert.ok(layerHeights[0] < 2.2, `Smoke layer should descend below ceiling, got ${layerHeights[0]}`);
  assert.ok(flammables[1].temp > flammables[2].temp, 'Tall item immersed in upper smoke layer should heat faster than low item');

  // Latent-heat water suppression cools item, displaces O2 with steam, and allows ember rekindling if dried out
  const burningCouch = { name: 'Sofa', floor: 0, burning: true, temp: 520, ignitionTemp: 260, fuel: 0.7, wetness: 0, pos: { x: 0, y: 0, z: 0 } };
  const suppTemps = [420, 22, 22];
  const suppO2 = [0.20, 0.21, 0.21];
  const res = suppressItemWithWater({ item: burningCouch, waterKg: 0.8, floorTemps: suppTemps, floorO2: suppO2 });
  assert.ok(res.steamKg > 0.3 && res.tempDrop > 100, 'Water vaporization should absorb large latent heat');
  assert.ok(suppO2[0] < 0.20, 'Generated steam should temporarily displace compartment O2');
  assert.ok((burningCouch.emberCore ?? 0) > 0.25, 'Suppressed hot fuel should retain emberCore');

  // If wetness dries out while emberCore is still hot, item can rekindle
  burningCouch.burning = false;
  burningCouch.wetness = 0.05;
  burningCouch.temp = 210;
  for (let i = 0; i < 80; i++) {
    stepThermalCompartments({
      dt: 0.05,
      flammables: [burningCouch],
      floorTemps: [120, 22, 22],
      floorSoot: [0.1, 0, 0],
      floorO2: [0.20, 0.21, 0.21],
      windows: [{ broken: false }, { broken: false }, { broken: false }],
      getPos: (item) => item.pos
    });
  }
  assert.equal(burningCouch.burning, true, 'Dry item with active emberCore should rekindle');
});

test('water realism: door threshold sill seepage, porous absorption, and dam-break surge', () => {
  // Threshold sill throttles shallow water flow compared to open floor
  const openGrid = new WaterGrid();
  const sillGrid = new WaterGrid();
  sillGrid.setThresholdRect(-0.2, 0.2, -2.8, 2.8, 0.18);
  openGrid.addWaterAt(-0.55, 0, 0.35);
  sillGrid.addWaterAt(-0.55, 0, 0.35);
  for (let i = 0; i < 60; i++) {
    openGrid.step(0.02, null, 22);
    sillGrid.step(0.02, null, 22);
  }
  assert.ok(sillGrid.getDepthAt(0.35, 0) < openGrid.getDepthAt(0.35, 0), 'Door threshold sill should restrict shallow flow across doorway');

  // Porous absorption draws standing water out of the grid
  const beforeAbsorb = openGrid.getTotalVolume();
  const absorbed = openGrid.absorbAt(-0.45, 0, 1.0, 0.05);
  assert.ok(absorbed > 0, 'Porous material should absorb standing water');
  assert.ok(openGrid.getTotalVolume() < beforeAbsorb, 'Grid volume should decrease by absorbed amount');

  // Dam-break surge injects directional flow and foam
  openGrid.triggerDamBreak(-0.45, 0, 1, 0, 1.5, 1.8);
  openGrid.step(0.02, null, 22);
  let maxFoam = 0;
  for (let i = 0; i < openGrid.foam.length; i++) if (openGrid.foam[i] > maxFoam) maxFoam = openGrid.foam[i];
  assert.ok(maxFoam > 0.3, `Dam-break surge should generate strong foam burst, got ${maxFoam}`);
});

test('Geo-Mod localized wall hole-punching carves jambs, upper lintel arch, and lower sill around impact point', () => {
  const res = computeWallHoleSubBoxes({
    width: 2.05,
    height: 2.8,
    depth: 0.16,
    localU: 0.05,
    localY: -0.1,
    holeW: 0.95,
    holeH: 1.15
  });
  assert.equal(res.boxes.length, 4, 'Centered wall breach should produce left jamb, right jamb, upper lintel, and lower sill');
  const roles = res.boxes.map((b) => b.role).sort();
  assert.deepEqual(roles, ['left_jamb', 'lintel', 'right_jamb', 'sill']);
  // Verify total solid area + carved hole area equals original wall face area
  const solidArea = res.boxes.reduce((sum, b) => sum + b.w * b.h, 0);
  const holeArea = res.holeW * res.holeH;
  assert.ok(Math.abs((solidArea + holeArea) - (2.05 * 2.8)) < 1e-4, 'Sub-boxes plus carved hole must partition wall face exactly');
});

test('Barangay Sniper Watchtower has 4 destructible joints, tumbles when 2+ joints fail, and drops perched snipers', () => {
  const town = createFilipinoTownState();
  const tower = town.byId.get(WATCHTOWER_PERCH.id);
  assert.ok(tower, 'Watchtower should exist in Filipino town state');
  assert.equal(tower.h, 18.5, `Watchtower height should be 2.5x original 7.4m tower (18.5m), got ${tower.h}`);
  assert.equal(WATCHTOWER_PERCH.y, 16.3, `Watchtower perch should sit 2.2m below 18.5m roof at 16.3m, got ${WATCHTOWER_PERCH.y}`);
  const joints = tower.parts.filter((p) => p.partKey.startsWith('joint_'));
  assert.equal(joints.length, 4, 'Watchtower must have exactly 4 destructible load-bearing corner joints');
  assert.ok(joints.every((j) => j.isLoadBearing), 'All 4 watchtower joints must be load-bearing');

  // Sniper rifle fighter climbs up the south ladder with animated climbing state before reaching perch
  const match = createDeathmatchState();
  const sniper = match.fighters[0];
  sniper.x = WATCHTOWER_PERCH.x;
  sniper.z = WATCHTOWER_PERCH.z + 2.0;
  sniper.weapon = { id: 99, type: WEAPON_TYPES.SNIPER_RIFLE, ammo: 6 };
  stepDeathmatch(match, 0.05, { townState: town });
  assert.equal(sniper.climbingWatchtower, true, 'Sniper rifle fighter near watchtower should begin climbing ladder');
  assert.equal(sniper.state, 'climbing_tower', 'Climbing fighter should enter climbing_tower animation state');
  const midClimbY = sniper.y;
  stepDeathmatch(match, 0.05, { townState: town });
  assert.ok(sniper.y > midClimbY + 0.3, `Climbing fighter should ascend smoothly up the ladder, got ${midClimbY} -> ${sniper.y}`);

  // Finish climbing all the way to the elevated crow's nest deck
  for (let i = 0; i < 80 && !sniper.onWatchtower; i++) {
    stepDeathmatch(match, 0.05, { townState: town });
  }
  assert.equal(sniper.onWatchtower, true, 'Sniper rifle fighter should reach watchtower perch after climbing');
  assert.ok(Math.abs(sniper.y - WATCHTOWER_PERCH.y) < 0.12, `Perched sniper should stand at elevated watchtower deck height, got ${sniper.y}`);

  // Destroying 1 corner joint keeps watchtower standing (3/4 = 75% > 55% threshold)
  const hit1 = damageTownPart(town, tower, 'joint_nw', 1.5, { reason: 'breach', stagedCollapse: false });
  assert.equal(hit1.part.destroyed, true);
  assert.equal(tower.destroyed, false, 'Watchtower should stay standing with 3 of 4 corner joints intact');

  // Destroying a 2nd corner joint drops support to 50% (< 55%) and tumbles the watchtower!
  const hit2 = damageTownPart(town, tower, 'joint_ne', 1.5, { reason: 'breach', stagedCollapse: false });
  assert.equal(hit2.destroyed, true, 'Watchtower should tumble when 2 of 4 corner joints fail');
  assert.equal(tower.destroyed, true);

  // Perched sniper tumbles off the collapsed watchtower with stun and fall damage
  const hpBefore = sniper.hp;
  stepDeathmatch(match, 0.05, { townState: town });
  assert.equal(sniper.onWatchtower, false, 'Sniper should fall off watchtower when it tumbles');
  assert.ok(sniper.hp < hpBefore, 'Collapsing watchtower should deal fall/collapse damage to perched sniper');
});

test('Watergun is rebalanced to handheld size and Gravity Gun pulls eligible objects then launches them at enemies', () => {
  // 1. Watergun proportional rebalance
  const wg = WEAPON_SPECS[WEAPON_TYPES.WATERGUN];
  assert.ok(wg.dps <= 5.0 && wg.knockback <= 2.5 && wg.range <= 6.0, `Watergun should be handheld-scaled, got dps=${wg.dps}, kb=${wg.knockback}, range=${wg.range}`);

  // 2. Gravity Gun exists, spawns on map, pulls nearby eligible prop to nozzle, and launches it at the enemy
  const gg = WEAPON_SPECS[WEAPON_TYPES.GRAVITY_GUN];
  assert.equal(gg.kind, 'gravity');
  const match = createDeathmatchState();
  assert.ok(match.weapons.some((w) => w.type === WEAPON_TYPES.GRAVITY_GUN), 'Gravity Gun should spawn on Deathmatch map');

  const f0 = match.fighters[0];
  const f1 = match.fighters[1];
  f0.x = 0; f0.z = 0; f0.y = 0; f0.yaw = 0;
  f1.x = 0; f1.z = 8; f1.y = 0;
  f0.weapon = { id: 501, type: WEAPON_TYPES.GRAVITY_GUN, name: gg.name, ammo: gg.maxAmmo, maxAmmo: gg.maxAmmo };
  f0.state = 'firing_weapon';
  f0.stateTimer = 0;
  f0.weaponFireTimer = 0;
  f0.weaponCooldown = 0;

  const props = [{ id: 'crate_test', kind: 'rubble', name: 'Softdrink Crate', x: 1.5, y: 0.3, z: 3.5, radius: 0.45, explosive: false, burning: false, intact: true }];
  stepDeathmatch(match, 0.05, { props });
  assert.ok(f0.gravityHeld, 'Gravity Gun should pull nearby eligible prop toward weapon nozzle');
  assert.equal(props[0].intact, false, 'Pulled prop should be detached from world');

  // Step until pull completes and Gravity Gun launches the object toward the enemy
  let launched = false;
  for (let i = 0; i < 20; i++) {
    const evs = stepDeathmatch(match, 0.05, { props });
    if (evs.some((e) => e.type === 'gravity_launch')) {
      launched = true;
      break;
    }
  }
  assert.equal(launched, true, 'Gravity Gun should launch pulled object toward the enemy');
  assert.equal(f0.gravityHeld, null, 'Gravity Gun should release held object upon launch');
  assert.equal(f0.weapon.ammo, gg.maxAmmo - 1, 'Launching an object should consume 1 Gravity Gun charge');
});

test('TerrainDeformer carves realistic craters that sink deep on repeated blasts at the same spot', () => {
  const td = new TerrainDeformer({ baseY: -0.185, maxDepth: 8.5 });
  assert.equal(td.getDeltaAt(10, 5), 0);
  assert.equal(td.getHeightAt(10, 5), -0.185);

  const crater = td.carveCrater(10, 5, 3.2, 0.65);
  assert.ok(crater);
  const depth1 = td.getDeltaAt(10, 5);
  assert.ok(depth1 < -0.60, `Expected crater bowl at center, got ${depth1}`);
  assert.ok(td.getHeightAt(10, 5) < -0.78);
  // Scorch intensity is high inside crater and 0 far away
  assert.ok(td.getScorchAt(10, 5) > 0.7);
  assert.equal(td.getScorchAt(40, 40), 0);

  // Repeated hits at the exact same spot dig progressively deeper into a deep pit!
  for (let i = 0; i < 6; i++) td.carveCrater(10, 5, 3.2, 0.85);
  const deepPit = td.getDeltaAt(10, 5);
  assert.ok(deepPit < -4.5, `Repeated hits at same spot should sink deeply (>4.5m), got ${deepPit}`);
  const deepTint = td.getVertexTintAt(10, 5);
  assert.ok(deepTint.r < 0.25 && deepTint.g < 0.20, 'Deep crater bedrock should darken realistically');

  // Extreme bombardment clamps cleanly at -maxDepth (-8.5m)
  for (let i = 0; i < 10; i++) td.carveCrater(10, 5, 3.2, 1.4);
  assert.ok(td.getDeltaAt(10, 5) >= -8.5 - 1e-6 && td.getDeltaAt(10, 5) <= -8.4, `Should reach -maxDepth clamp, got ${td.getDeltaAt(10, 5)}`);

  td.reset();
  assert.equal(td.craters.length, 0);
  assert.equal(td.getDeltaAt(10, 5), 0);
});

test('CombatJuiceManager hitstop & recoil and MatchEventDirector mid-match disaster scheduling', () => {
  // 1. Hitstop & weapon recoil (headless)
  const juice = new CombatJuiceManager(null);
  assert.equal(juice.consumeHitstop(0.016), false);
  juice.triggerHitstop(0.05);
  assert.equal(juice.consumeHitstop(0.02), true);
  assert.equal(juice.consumeHitstop(0.02), true);
  assert.equal(juice.consumeHitstop(0.02), true);
  assert.equal(juice.consumeHitstop(0.02), false);

  juice.addWeaponRecoil('sniper_rifle');
  const r1 = juice.stepRecoil(0.016);
  assert.ok(r1.dPitch > 0.005, `Expected upward sniper recoil kick, got ${r1.dPitch}`);

  // 2. Dynamic mid-match disaster director
  const warnings = [];
  const triggers = [];
  let rngVal = 0.1;
  const director = new MatchEventDirector({
    enabled: true,
    firstEventDelay: 20,
    intervalMin: 30,
    intervalMax: 30,
    warningLead: 5,
    rng: () => {
      rngVal = (rngVal + 0.37) % 1;
      return rngVal;
    },
    onWarning: (ev) => warnings.push(ev.id),
    onTrigger: (ev) => triggers.push(ev.id)
  });

  // Advance to 16s (4s before first event -> warning fires)
  for (let i = 0; i < 16; i++) director.step(1.0);
  assert.equal(warnings.length, 1);
  assert.equal(triggers.length, 0);
  assert.equal(director.getStatus().warningActive, true);

  // Advance 5 more seconds -> first disaster triggers
  for (let i = 0; i < 5; i++) director.step(1.0);
  assert.equal(triggers.length, 1);
  assert.equal(director.getStatus().eventsTriggered, 1);

  // Advance 32s -> second disaster triggers and does NOT repeat the first event
  for (let i = 0; i < 32; i++) director.step(1.0);
  assert.equal(triggers.length, 2);
  assert.notEqual(triggers[0], triggers[1], 'Consecutive match events should not repeat');
  assert.ok(MATCH_EVENT_CATALOG.some((e) => e.id === triggers[0]));

  // Match over pauses director
  const before = triggers.length;
  for (let i = 0; i < 60; i++) director.step(1.0, { matchOver: true });
  assert.equal(triggers.length, before);

  director.reset();
  assert.equal(director.getStatus().eventsTriggered, 0);
});

test('Waist-deep water puts fighters into swimming state and disables all attacks while submerged', () => {
  const dm = createDeathmatchState({ anchorX: 10, anchorZ: 8, fighterCount: 2, weapons: [] });
  joinDeathmatchAsFighter(dm, 0);
  const f0 = dm.fighters[0];
  const f1 = dm.fighters[1];
  const rifle = spawnDeathmatchWeapon(dm, WEAPON_TYPES.ASSAULT_RIFLE, 10, 0, 8);
  rifle.heldBy = f0.id;
  f0.weapon = rifle;
  f0.x = 10; f0.z = 8; f0.y = -0.18;
  f1.x = 12; f1.z = 8; f1.y = -0.18;

  const deepWaterEnv = {
    getGroundY: () => -0.18,
    getWaterAt: () => ({ depth: SWIM_WAIST_DEPTH + 0.35, surfaceY: -0.18 + SWIM_WAIST_DEPTH + 0.35, flowX: 0, flowZ: 0 }),
    getTempAt: () => 22,
    blocks: [],
    windows: [],
    props: [],
    hazards: { lampPosts: [], trees: [], fires: [], tornadoes: [] }
  };

  setDeathmatchPlayerInput(dm, { fire: true, grapple: true, moveForward: 1, yaw: Math.PI * 0.5, pitch: 0 });
  const ammoBefore = rifle.ammo;
  let sawAttackEvent = false;
  for (let i = 0; i < 20; i++) {
    const evs = stepDeathmatch(dm, 0.03, deepWaterEnv);
    for (const ev of evs) {
      if (ev.type === 'weapon_shot' || ev.type === 'strike_hit' || ev.type === 'grapple_start') {
        sawAttackEvent = true;
      }
    }
  }
  assert.equal(f0.swimming, true, 'Player should be swimming in waist-deep water');
  assert.equal(f0.state, 'swimming');
  assert.equal(f1.swimming, true, 'AI fighter should be swimming in waist-deep water');
  assert.equal(f1.state, 'swimming');
  assert.equal(sawAttackEvent, false, 'Fighters must not fire, punch, or grapple while swimming');
  assert.equal(rifle.ammo, ammoBefore, 'Ammo must not decrease while submerged and swimming');
});

test('ArticulatedRagdoll preserves bone constraints under blast impulse, drapes into deep craters, and stays finite', () => {
  const rag = new ArticulatedRagdoll({ x: 5, y: 0.2, z: 3, yaw: 0.4, vx: 2, vy: 5, vz: -1, muscleStiffness: 0.35 });
  rag.applyPartImpulse(RAGDOLL_NODES.CHEST, 9.5, 6.0, -4.0, 0.5);
  rag.applySpinImpulse(4.5, -3.2);

  // Deformable crater floor (-2.5m deep at x=7, z=2)
  const craterFloor = (x, _y, z) => {
    const d = Math.hypot(x - 7, z - 2);
    return d < 3.5 ? -0.18 - (1 - d / 3.5) * 2.5 : -0.18;
  };

  for (let i = 0; i < 120; i++) {
    rag.muscleStiffness = Math.max(0.02, rag.muscleStiffness * 0.96);
    rag.step(1 / 60, { getGroundY: craterFloor });
  }

  // Every node must remain finite and above its local crater floor
  for (let i = 0; i < rag.x.length; i++) {
    assert.ok(Number.isFinite(rag.x[i]) && Number.isFinite(rag.y[i]) && Number.isFinite(rag.z[i]), `Node ${i} must stay finite`);
    const floorY = craterFloor(rag.x[i], rag.y[i], rag.z[i]);
    assert.ok(rag.y[i] >= floorY, `Node ${i} must rest on/above crater surface`);
  }

  // Spine bone length (pelvis 0 -> chest 1, restLen = 0.50m) remains tightly constrained
  const spineLen = Math.hypot(rag.x[1] - rag.x[0], rag.y[1] - rag.y[0], rag.z[1] - rag.z[0]);
  assert.ok(Math.abs(spineLen - 0.50) < 0.05, `Expected spine length ~0.50m, got ${spineLen}`);
});

test('EngineWorld manages priority systems, prefabs/entities, event bus, hitstop, and JSON map loading/serialization', () => {
  const world = new EngineWorld();
  const order = [];
  const eventsSeen = [];

  world.on('map:loaded', (m) => eventsSeen.push(`map:${m.name}`));
  world.on('entity:spawned', (e) => eventsSeen.push(`spawn:${e.type}`));

  // Register custom prefab
  world.registerPrefab('crate', ({ x, y, z, props }) => ({ x, y, z, hp: props.hp ?? 100 }));

  // Priority-ordered systems
  world.registerSystem('renderLate', { update: () => order.push('late') }, 10);
  world.registerSystem('physicsFirst', { update: () => order.push('first') }, -5);

  const mapSpec = validateMapSchema({
    name: 'Test Arena',
    bounds: { minX: -40, maxX: 40, minZ: -30, maxZ: 30 },
    terrain: {
      baseY: -0.2,
      maxDepth: 5.0,
      surfaces: [{ width: 60, depth: 60, segX: 16, segZ: 16, x: 0, y: -0.2, z: 0, color: 0x22c55e }]
    },
    spawns: [
      { id: 'p1', type: 'player', x: -5, y: 0, z: 5 },
      { id: 'w1', type: 'weapon', x: 5, y: 0, z: -5 }
    ],
    entities: [
      { type: 'crate', x: 2, y: 0, z: 3, tags: ['destructible'], props: { hp: 50 } },
      { type: 'box', x: -3, y: 0, z: 1, tags: ['cover'], props: { w: 2, h: 2, d: 1 } }
    ]
  });

  world.loadMap(mapSpec);
  assert.equal(world.getSpawns('player').length, 1);
  assert.equal(world.getEntities('destructible').length, 1);
  assert.equal(world.getEntities().length, 2);
  assert.ok(world.terrain && world.terrain.surfaces.length === 1);
  assert.ok(eventsSeen.includes('map:Test Arena'));
  assert.ok(eventsSeen.includes('spawn:crate'));

  // Deform terrain via loaded map
  world.terrain.deformAt(0, 0, 2.5, 0.8);
  assert.ok(world.terrain.getDeltaAt(0, 0) < -0.5);

  // Step systems in priority order & test hitstop freeze
  world.step(0.016);
  assert.deepEqual(order, ['first', 'late']);
  order.length = 0;
  world.triggerHitstop(0.04);
  world.step(0.016);
  assert.deepEqual(order, [], 'Hitstop should freeze update systems');

  // Round-trip map serialization
  const saved = world.serializeMap();
  assert.equal(saved.name, 'Test Arena');
  assert.equal(saved.entities.length, 2);
  assert.equal(saved.spawns.length, 2);

  world.reset();
  assert.equal(world.terrain.craters.length, 0);
  assert.equal(world.elapsed, 0);
});

test('Normal bullets (pistol, assault rifle, sniper) cannot tear down structural walls or floors', () => {
  for (const gunType of [WEAPON_TYPES.PISTOL, WEAPON_TYPES.ASSAULT_RIFLE, WEAPON_TYPES.SNIPER_RIFLE]) {
    assert.equal(WEAPON_SPECS[gunType].wallDamage, 0, `${gunType} must not deal structural wall/floor damage`);

    const dm = createDeathmatchState({ anchorX: 6.0, anchorZ: 5.6, fighterCount: 2, weapons: [] });
    joinDeathmatchAsFighter(dm, 0);
    const f0 = dm.fighters[0];
    const f1 = dm.fighters[1];
    const gun = spawnDeathmatchWeapon(dm, gunType, f0.x, -0.18, f0.z);
    gun.heldBy = f0.id;
    f0.weapon = gun;
    f0.x = 2.0; f0.z = 5.6; f0.y = -0.18; f0.yaw = Math.PI * 0.5;
    f1.x = -25.0; f1.z = 5.6; f1.y = -0.18;

    const wallBlock = { id: 'wall_test', x: 6.0, y: 1.4, z: 5.6, w: 0.4, h: 2.8, d: 4.0, floor: 0, isLoadBearing: true, hp: 1.0, destroyed: false };
    const wallEnv = {
      getGroundY: () => -0.18,
      getWaterAt: () => ({ depth: 0, surfaceY: -0.18, flowX: 0, flowZ: 0 }),
      getTempAt: () => 22,
      blocks: [wallBlock],
      windows: [],
      props: [],
      hazards: { lampPosts: [], trees: [], fires: [], tornadoes: [] }
    };

    setDeathmatchPlayerInput(dm, { fire: true, yaw: Math.PI * 0.5, pitch: 0 });
    for (let i = 0; i < 60; i++) {
      f0.weaponCooldown = 0;
      stepDeathmatch(dm, 0.03, wallEnv);
    }

    assert.equal(wallBlock.destroyed, false, `${gunType} bullets must never destroy a structural wall/floor`);
    assert.equal(wallBlock.hp, 1.0, `${gunType} bullets must leave structural wall HP intact`);
  }
});

test('Driveable Jeepneys/Tricycles, Health Pickups (Medkits), and Shootable Explosive Red LPG Tanks', () => {
  const dm = createDeathmatchState({ anchorX: 10, anchorZ: 8, fighterCount: 2, weapons: [] });
  assert.ok(dm.vehicles.length >= 2, 'Deathmatch should expose driveable jeepneys & tricycles');
  assert.equal(dm.pickups.length, 6, 'Deathmatch should spawn 6 landmark health pickups');
  assert.equal(dm.lpgTanks.length, 8, 'Deathmatch should spawn 8 shootable red LPG tanks');

  joinDeathmatchAsFighter(dm, 0);
  const f0 = dm.fighters[0];
  const f1 = dm.fighters[1];
  const flatEnv = {
    getGroundY: () => -0.18,
    getWaterAt: () => ({ depth: 0, surfaceY: -0.18, flowX: 0, flowZ: 0 }),
    getTempAt: () => 22,
    blocks: [],
    windows: [],
    props: [],
    hazards: { lampPosts: [], trees: [], fires: [], tornadoes: [] }
  };

  // 1. Enter Jeepney with [E], accelerate forward, ram rival fighter, then exit (ghost-ride)
  const jeep = dm.vehicles.find((v) => v.kind === 'jeepney');
  assert.ok(jeep);
  jeep.x = 0; jeep.z = 8; jeep.yaw = Math.PI * 0.5;
  f0.x = 0.8; f0.z = 8.4; f0.y = -0.18;
  f1.x = 7.5; f1.z = 8.0; f1.y = -0.18; f1.hp = 100;

  const inter = findNearbyPlayerInteractable(dm, f0, flatEnv, 3.0);
  assert.equal(inter?.kind, 'vehicle', 'Nearby jeepney should be interactable');
  setDeathmatchPlayerInput(dm, { interactPressed: true, moveForward: 1 });
  stepDeathmatch(dm, 0.03, flatEnv);
  assert.equal(f0.vehicleId, jeep.id, 'Player should be driving the jeepney');
  assert.equal(jeep.driverId, f0.id);

  // Accelerate into f1
  setDeathmatchPlayerInput(dm, { interactPressed: false, moveForward: 1 });
  let rammed = false;
  for (let i = 0; i < 45; i++) {
    const evs = stepDeathmatch(dm, 0.03, flatEnv);
    if (evs.some((e) => e.type === 'strike_hit' && e.weaponType === 'vehicle_ram')) rammed = true;
  }
  assert.equal(rammed, true, 'Speeding jeepney should ram rival fighter');
  assert.ok(f1.hp < 100, 'Rammed fighter should take damage');
  assert.ok(jeep.speed > 5.0, 'Jeepney should reach driving speed');

  // Exit jeepney -> ghost-ride continues moving!
  setDeathmatchPlayerInput(dm, { interactPressed: true });
  stepDeathmatch(dm, 0.03, flatEnv);
  assert.equal(f0.vehicleId, null, 'Player should exit vehicle on [E]');
  assert.ok(jeep.speed > 3.0, 'Exited vehicle should keep rolling (ghost-ride)');

  // 2. Health pickup heals wounded fighter & extinguishes fire
  const med = dm.pickups[0];
  f0.hp = 40;
  f0.burnTimer = 4.0;
  f0.x = med.x; f0.z = med.z; f0.y = med.y;
  setDeathmatchPlayerInput(dm, { interact: false, moveForward: 0 });
  const healEvs = stepDeathmatch(dm, 0.03, flatEnv);
  assert.ok(healEvs.some((e) => e.type === 'pickup_heal'), 'Touching medkit should emit pickup_heal');
  assert.equal(f0.hp, 85, 'Medkit should restore +45 HP');
  assert.equal(f0.burnTimer, 0, 'Medkit should extinguish active fire');
  assert.equal(med.active, false, 'Consumed medkit should enter respawn cooldown');

  // 3. Shootable red LPG tank detonates on a single pistol shot!
  const tank = dm.lpgTanks[0];
  const pistol = spawnDeathmatchWeapon(dm, WEAPON_TYPES.PISTOL, tank.x - 4, tank.y, tank.z);
  pistol.heldBy = f0.id;
  f0.weapon = pistol;
  f0.weaponCooldown = 0;
  f0.x = tank.x - 4.0; f0.z = tank.z; f0.y = tank.y; f0.yaw = Math.PI * 0.5;
  setDeathmatchPlayerInput(dm, { fire: true, yaw: Math.PI * 0.5, pitch: 0 });
  const blastEvs = stepDeathmatch(dm, 0.03, flatEnv);
  assert.equal(tank.active, false, 'Shot red LPG tank should detonate');
  assert.ok(blastEvs.some((e) => e.type === 'weapon_explosion' && e.name === 'LPG Tank Blast'), 'LPG detonation should emit weapon_explosion');
});

test('Apex/Titanfall movement tech: Momentum Slope Slide (downhill boost & slide-jump) and Dynamic Vault/Mantle', () => {
  const dm = createDeathmatchState({ fighterCount: 2, groundY: 0, weapons: [], fireHazards: [] });
  joinDeathmatchAsFighter(dm, 0);
  const f0 = dm.fighters[0];
  const f1 = dm.fighters[1];
  f0.x = 0; f0.y = 4.0; f0.z = 0; f0.yaw = 0; f0.vx = 0; f0.vz = 7.5; f0.grounded = true;
  f1.x = 50; f1.y = 0; f1.z = 50; // keep opponent away

  // Sloped downhill terrain along +Z (drops 0.35m per meter forward)
  const hillEnv = {
    getGroundY: (_x, _y, z) => Math.max(0, 4.0 - z * 0.35),
    obstacles: [
      { id: 'low_wall', name: 'CHB Wall', x: 0, y: 0.7, z: 18.0, w: 3.0, h: 1.4, d: 0.5, minY: 0, maxY: 1.4, destroyed: false }
    ]
  };

  // 1. Trigger Momentum Slide by pressing Crouch while moving fast
  setDeathmatchPlayerInput(dm, { moveForward: 1, sprint: true, crouch: true, yaw: 0 });
  const slideEvs = stepDeathmatch(dm, 0.03, hillEnv);
  assert.equal(f0.state, 'sliding', 'Crouching while sprinting should enter sliding state');
  assert.equal(f0.crouching, true, 'Sliding fighter should keep low crouched hitbox');
  assert.ok(slideEvs.some((e) => e.type === 'slide_start' && e.fighterId === f0.id), 'Should emit slide_start event');
  const startSlideSpd = f0.slideSpeed;

  // Step downhill — slide should accelerate on the slope!
  for (let i = 0; i < 6; i++) {
    setDeathmatchPlayerInput(dm, { moveForward: 1, crouch: true, yaw: 0 });
    stepDeathmatch(dm, 0.03, hillEnv);
  }
  assert.ok(f0.slideSpeed > startSlideSpd, `Downhill slide should accelerate (start=${startSlideSpd.toFixed(2)}, now=${f0.slideSpeed.toFixed(2)})`);

  // 2. Slide-Jump Boost mid-slide!
  const preJumpSpd = f0.slideSpeed;
  setDeathmatchPlayerInput(dm, { crouch: true, jump: true, yaw: 0 });
  stepDeathmatch(dm, 0.03, hillEnv);
  assert.equal(f0.grounded, false, 'Slide-jump should launch fighter airborne');
  assert.ok(f0.vy > 7.5, 'Slide-jump should apply strong upward velocity');
  assert.ok(Math.hypot(f0.vx, f0.vz) >= preJumpSpd, 'Slide-jump should preserve/boost horizontal momentum');

  // 3. Dynamic Vault/Mantle onto a 1.4m CHB wall ledge
  f0.state = 'approach';
  f0.x = 0; f0.y = 0; f0.z = 16.9; f0.vx = 0; f0.vy = 0; f0.vz = 5.0; f0.yaw = 0; f0.grounded = true;
  f0.vaultCooldown = 0;
  setDeathmatchPlayerInput(dm, { moveForward: 1, crouch: false, jump: true, yaw: 0 });
  const vaultEvs = stepDeathmatch(dm, 0.03, hillEnv);
  assert.equal(f0.state, 'vaulting', 'Jumping near a 1.4m wall should trigger dynamic vault/mantle');
  assert.ok(vaultEvs.some((e) => e.type === 'vault_start' && e.fighterId === f0.id), 'Should emit vault_start event');

  // Finish the 0.30s vault arc and verify fighter lands on top of the wall (~1.44m)
  for (let i = 0; i < 12; i++) {
    setDeathmatchPlayerInput(dm, { moveForward: 1, crouch: false, yaw: 0 });
    stepDeathmatch(dm, 0.03, hillEnv);
  }
  assert.notEqual(f0.state, 'vaulting', 'Vault should complete within ~0.3s');
  assert.ok(f0.y >= 1.35, `Fighter should mantle onto top of 1.4m wall, got y=${f0.y.toFixed(2)}`);
});

test('Pressing [E] animates entering/exiting houses, AI players use doors, and menu includes Natural Disasters toggle', () => {
  const dm = createDeathmatchState({ fighterCount: 2, groundY: -0.18, weapons: [], fireHazards: [] });
  joinDeathmatchAsFighter(dm, 0);
  const f0 = dm.fighters[0];
  const f1 = dm.fighters[1];
  f1.x = 50; f1.y = 0; f1.z = 50;
  const flatEnv = { getGroundY: () => -0.18, obstacles: [], props: [] };

  // 1. Standing right outside House 1 front entry door (offsetX=0, door at x=+3.075, z=+2.9)
  f0.x = 3.075; f0.y = -0.18; f0.z = 4.1; f0.grounded = true;
  const promptIn = findNearbyPlayerInteractable(dm, f0, flatEnv, 2.35);
  assert.ok(promptIn && promptIn.kind === 'house_enter' && promptIn.houseIndex === 0, 'Should prompt to enter House 1 when outside its front door');

  setDeathmatchPlayerInput(dm, { interactPressed: true });
  const enterEvs = stepDeathmatch(dm, 0.03, flatEnv);
  assert.ok(enterEvs.some((e) => e.type === 'house_door' && e.action === 'enter' && e.houseIndex === 0), 'Pressing [E] should emit house_door enter event');
  assert.equal(f0.state, 'door_traverse', 'Player should play smooth door_traverse walk-through animation');
  assert.equal(f0.insideHouseIndex, 0, 'Player should be marked inside House 1');

  // Complete the 0.38s door walk-through animation
  for (let i = 0; i < 15; i++) {
    stepDeathmatch(dm, 0.03, flatEnv);
  }
  assert.notEqual(f0.state, 'door_traverse', 'Door traverse should complete smoothly');
  assert.ok(f0.z < 2.9 && f0.z > -2.9, `Player should step inside House 1 footprint, got z=${f0.z.toFixed(2)}`);

  // 2. AI fighter chasing player inside House 1 opens the door and enters too!
  f1.x = 3.075; f1.y = -0.18; f1.z = 4.0; f1.grounded = true; f1.doorCooldown = 0; f1.state = 'approach';
  const aiDoorEvs = stepDeathmatch(dm, 0.03, flatEnv);
  assert.ok(aiDoorEvs.some((e) => e.type === 'house_door' && e.fighterId === f1.id && e.action === 'enter' && e.houseIndex === 0), 'AI fighter should open the door and enter House 1 to chase target inside');
  assert.equal(f1.state, 'door_traverse', 'AI fighter should use smooth door_traverse animation');

  // 3. Standing inside House 1 near the front door -> [E] exits back outside
  const promptOut = findNearbyPlayerInteractable(dm, f0, flatEnv, 2.35);
  assert.ok(promptOut && promptOut.kind === 'house_exit' && promptOut.houseIndex === 0, 'Should prompt to exit House 1 when inside near the door');

  setDeathmatchPlayerInput(dm, { interactPressed: true });
  const exitEvs = stepDeathmatch(dm, 0.03, flatEnv);
  assert.ok(exitEvs.some((e) => e.type === 'house_door' && e.action === 'exit' && e.houseIndex === 0), 'Pressing [E] should emit house_door exit event');
  for (let i = 0; i < 15; i++) {
    stepDeathmatch(dm, 0.03, flatEnv);
  }
  assert.equal(f0.insideHouseIndex, null, 'Player should no longer be inside a house');
  assert.ok(f0.z > 2.9, `Player should step back outside House 1, got z=${f0.z.toFixed(2)}`);

  // 4. Natural Disasters menu toggle exists in index.html & disables MatchEventDirector
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="btn-disasters-toggle"'), 'index.html should contain Natural Disasters toggle button');
  const dir = new MatchEventDirector({ enabled: false, firstEventDelay: 1, warningLead: 0.5 });
  assert.equal(dir.step(2.0), null, 'Disabled MatchEventDirector must not trigger natural disasters');
});

test('SpatialHashGrid accelerates AABB & ray segment queries with zero duplicate results and quality toggle exists', () => {
  const grid = new SpatialHashGrid(8.0);
  const items = [];
  for (let i = 0; i < 40; i++) {
    const it = { id: i, x: (i - 20) * 3.0, z: (i % 5 - 2) * 5.0 };
    items.push(it);
    grid.insertAABB(it, it.x - 1.5, it.x + 1.5, it.z - 1.5, it.z + 1.5);
  }
  const out = [];
  grid.queryAABB(-2, 2, -2, 2, out);
  assert.ok(out.length > 0 && out.length < items.length, `AABB query should return only local subset, got ${out.length}/${items.length}`);
  assert.equal(new Set(out).size, out.length, 'AABB query must not return duplicate items');

  grid.querySegment(-30, 0, 30, 0, out);
  assert.ok(out.length > 0 && out.length < items.length, `Segment query should narrow candidates, got ${out.length}/${items.length}`);
  assert.equal(new Set(out).size, out.length, 'Segment query must not return duplicate items');

  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="btn-quality"'), 'index.html should include Graphics Quality preset toggle');
});

test('Melee mode separates pure fists/grapples brawl from Deathmatch with zero firearms and Unreal PBR tab', () => {
  assert.equal(GAME_MODES.MELEE, 'melee');
  assert.equal(normalizeGameMode('melee'), GAME_MODES.MELEE);
  assert.equal(normalizeGameMode('brawl'), GAME_MODES.MELEE);

  const meleeMatch = createDeathmatchState({ meleeOnly: true, fighterCount: 4, groundY: -0.18 });
  assert.equal(meleeMatch.mode, GAME_MODES.MELEE);
  assert.equal(meleeMatch.meleeOnly, true);
  assert.equal(meleeMatch.weapons.length, 0, 'Melee mode must spawn zero firearms/ground weapons');
  assert.equal(meleeMatch.fighters.length, 4);

  // Restart preserves meleeOnly flag and keeps weapons empty
  const restarted = restartDeathmatch(meleeMatch);
  assert.equal(restarted.mode, GAME_MODES.MELEE);
  assert.equal(restarted.meleeOnly, true);
  assert.equal(restarted.weapons.length, 0);

  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="btn-mode-melee"'), 'index.html should contain separate Melee mode tab button');
});

test('AssetPipeline & SkinnedCharacterController initialize cleanly and public/assets/manifest.json is valid', () => {
  const manifestRaw = fs.readFileSync(new URL('../public/assets/manifest.json', import.meta.url), 'utf8');
  const manifest = JSON.parse(manifestRaw);
  assert.equal(manifest.version, 1);
  assert.ok(manifest.hdri && manifest.materials && manifest.models, 'manifest.json should declare hdri, materials, and models');
  assert.ok(manifest.models.jeepney && manifest.models.fighter, 'manifest.json should include jeepney and fighter drop-in slots');

  const pipeline = new AssetPipeline();
  assert.equal(pipeline.instantiateModel('nonexistent'), null);
  pipeline.dispose();
  assert.equal(typeof SkinnedCharacterController, 'function');
});

test('Indoor AI routes to the house front door to exit instead of getting stuck against walls', () => {
  const match = createDeathmatchState({ fighterCount: 2, groundY: -0.18, meleeOnly: true });
  const h0 = HOUSE_CONFIGS[0];
  const b0 = computeHouseBounds(h0.offsetX, h0.offsetZ);
  const ai = match.fighters[0];
  const opp = match.fighters[1];

  // Place AI deep inside House 1 (far from front door) while opponent stands outside behind the north wall
  ai.x = h0.offsetX - 2.0;
  ai.y = 0.08;
  ai.z = b0.minZ + 1.2;
  ai.state = 'approach';
  ai.doorCooldown = 0;

  opp.x = h0.offsetX - 2.0;
  opp.y = -0.18;
  opp.z = b0.minZ - 6.0;
  opp.state = 'idle';
  opp.isPlayer = true;
  match.playerFighterId = opp.id;

  const doorEvs = [];
  for (let i = 0; i < 90; i++) {
    const evs = stepDeathmatch(match, 0.05, { getGroundY: () => -0.18 });
    for (const ev of evs) {
      if (ev.type === 'house_door' && ev.fighterId === ai.id && ev.action === 'exit') {
        doorEvs.push(ev);
      }
    }
    if (doorEvs.length > 0 && ai.state !== 'door_traverse') break;
  }

  assert.ok(doorEvs.length > 0, 'Indoor AI should navigate to the front door and exit when opponent is outside');
  assert.equal(ai.insideHouseIndex, null, 'AI should be outside the house after exiting through the door');
});

test('Melee dashes and airborne knockbacks cannot easily destroy load-bearing walls', () => {
  const match = createDeathmatchState({ fighterCount: 2, groundY: -0.18, meleeOnly: true });
  const f0 = match.fighters[0];
  const f1 = match.fighters[1];

  const wallBlock = {
    id: 'test_wall_1',
    x: 0,
    y: 1.4,
    z: 0,
    w: 2.0,
    h: 2.8,
    d: 0.35,
    hp: 1.0,
    isLoadBearing: true,
    destroyed: false
  };

  // 1. AI Shoulder Ram dash straight into wall should NOT damage or breach the masonry wall
  f0.x = 0;
  f0.y = 0;
  f0.z = -0.55;
  f0.vx = 0;
  f0.vy = 0;
  f0.vz = 11.2;
  f0.state = 'dash';
  f0.wallImpactCooldown = 0;

  f1.x = 20;
  f1.z = 20;

  stepDeathmatch(match, 0.05, { blocks: [wallBlock], getGroundY: () => 0 });
  assert.equal(wallBlock.destroyed, false, 'AI Shoulder Ram dash must not destroy a load-bearing wall');
  assert.equal(wallBlock.hp, 1.0, 'AI Shoulder Ram dash must not chip a load-bearing wall');

  // 2. High-speed airborne knockback into wall in Melee mode deals only minor wear (cannot 1-2 hit breach)
  f0.x = 0;
  f0.y = 0.5;
  f0.z = -0.4;
  f0.vx = 0;
  f0.vy = 0;
  f0.vz = 11.5;
  f0.state = 'airborne';
  f0.launchedById = f1.id;
  f0.wallImpactCooldown = 0;

  stepDeathmatch(match, 0.05, { blocks: [wallBlock], getGroundY: () => 0 });
  assert.equal(wallBlock.destroyed, false, 'Single melee knockback into wall must not breach it');
  assert.ok(wallBlock.hp >= 0.85, `Melee wall slam should leave wall mostly intact (hp=${wallBlock.hp})`);
});

test('Melee AI actively brawls visible opponents without hiding in cover behind walls', () => {
  const match = createDeathmatchState({ anchorX: 10.6, anchorZ: 4.5, separation: 4.2, fighterCount: 3, meleeOnly: true, groundY: -0.18 });
  const env = {
    getGroundY: () => -0.18,
    blocks: [
      { id: 'wall_cover_test', x: 10.6, y: 1.4, z: 2.0, w: 8.2, h: 2.8, d: 0.35, isLoadBearing: true, hp: 1.0, destroyed: false }
    ]
  };
  // Fighter 0 & 1 are on the south sidewalk in plain sight; Fighter 2 is behind the house wall
  match.fighters[0].x = 8.8;
  match.fighters[0].z = 4.4;
  match.fighters[0].hp = 40; // Even at low HP, melee AI must fight instead of camping in cover
  match.fighters[1].x = 12.2;
  match.fighters[1].z = 4.4;
  match.fighters[2].x = 10.6;
  match.fighters[2].z = 0.2;

  let enteredCover = false;
  for (let i = 0; i < 120; i++) {
    stepDeathmatch(match, 0.04, env);
    for (const f of match.fighters) {
      if (f.state === 'seek_cover' || f.state === 'in_cover') enteredCover = true;
    }
    if (match.stats.totalFistHits >= 2) break;
  }

  assert.equal(enteredCover, false, 'Melee mode AI should never hide in gun-cover behind walls');
  assert.ok(match.stats.totalFistHits >= 1, `Melee AI fighters should actively fight and land fist hits (got ${match.stats.totalFistHits})`);
});










