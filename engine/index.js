/**
 * Self-contained 3D Physics, Destruction, Fluid, Fire, Terrain & FX Engine.
 * Dependencies: `three` and `@dimforge/rapier3d-compat`.
 * Drop this `engine/` folder into any Three.js project to reuse all systems.
 */

// World, Loop, Entities & Map Loader
export * from './world.js';
export * from './asset-loader.js';

// Renderer, FX & Scene Systems
export * from './renderer-setup.js';
export * from './particles.js';
export * from './terrain-mesh.js';
export * from './fracture-geoms.js';
export * from './hose-fx.js';

// Core Physics, Terrain, Ragdoll, Vehicles & Impact
export * from './physics.js';
export * from './spatial-hash.js';
export * from './terrain.js';
export * from './ragdoll.js';
export * from './character-rig.js';
export * from './vehicle.js';
export * from './impact.js';

// Fluids & Buoyancy
export * from './fluid-grid.js';
export * from './fluid.js';
export * from './buoyancy.js';

// Fire, Charring & Structural Destruction
export * from './thermal.js';
export * from './char-field.js';
export * from './destruction.js';

// Environmental Disasters
export * from './tornado.js';
export * from './disasters.js';

// Procedural Audio, Shaders & Textures
export * from './audio.js';
export * from './shaders.js';
export * from './textures.js';
