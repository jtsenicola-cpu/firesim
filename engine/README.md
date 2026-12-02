# Reusable 3D Physics & Destruction Engine (`engine/`)

Self-contained Three.js + Rapier3D engine folder. Copy `engine/` into any new Vite/ESM project with `three` and `@dimforge/rapier3d-compat` installed.

## Included Systems
- **World & Map Loader:** `EngineWorld`, `validateMapSchema` (`world.js`)
- **Renderer & FX:** `createRendererRig`, `ParticleSystem`, `DeformableTerrainSystem`, `createFractureAssets`, `createHoseAndWaterfallFx`
- **Physics & Active Ragdolls:** `PhysicsWorld`, `TerrainDeformer`, `ArticulatedRagdoll`, `applyRagdollToRig`, `detectBodyImpact`
- **Fluids & Buoyancy:** `WaterGrid`, `FloorWaterSystem`, `computeBuoyancyStep`
- **Fire, Charring & Destruction:** `stepThermalCompartments`, `CharField`, `damageBlock`, `stepStructuralIntegrity`, `computeWallHoleSubBoxes`
- **Disasters:** `createTornado`, `createFlashFlood`, `createEarthquake`, `createMeteor`
- **Audio, Shaders & Textures:** `FireAudioEngine`, PBR/toon/char/water shaders, procedural textures

## Quick Start (New Game in ~25 Lines)

```js
import { createRendererRig, EngineWorld } from './engine/index.js';

const rig = createRendererRig({
  container: document.getElementById('app'),
  isMobileViewport: () => window.innerWidth <= 640,
  isMobileDevice: false
});

const world = new EngineWorld({
  scene: rig.scene,
  camera: rig.camera,
  renderer: rig.renderer,
  composer: rig.composer,
  enableParticles: true
});

world.loadMap({
  name: 'Crater Arena',
  bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 },
  terrain: {
    baseY: 0,
    maxDepth: 6,
    surfaces: [{ width: 100, depth: 100, segX: 80, segZ: 80, x: 0, y: 0, z: 0, color: 0x4ade80 }]
  },
  spawns: [{ id: 'p1', type: 'player', x: 0, y: 0, z: 10 }],
  entities: [{ type: 'box', x: 0, y: 0, z: 0, props: { w: 4, h: 3, d: 4, color: 0xf97316 } }]
});

world.registerSystem('controls', {
  update() { rig.controls.update(); }
});

world.start();
```
