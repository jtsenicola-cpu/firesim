/**
 * Reusable EngineWorld: Fixed/Capped Game Loop, System Registry, Prefab/Entity
 * Manager, Event Bus, and Data-Driven JSON Map Loader.
 *
 * Works in both browser (with Three.js scene/renderer) and headless Node.js
 * (for unit tests, deterministic simulation, or server-side game logic).
 */
import * as THREE from 'three';
import { DeformableTerrainSystem } from './terrain-mesh.js';
import { ParticleSystem } from './particles.js';

/**
 * Validates and normalizes a declarative JSON map definition.
 */
export function validateMapSchema(raw = {}) {
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Untitled Map';
  const b = raw.bounds || {};
  const bounds = {
    minX: Number.isFinite(b.minX) ? b.minX : -60,
    maxX: Number.isFinite(b.maxX) ? b.maxX : 60,
    minZ: Number.isFinite(b.minZ) ? b.minZ : -40,
    maxZ: Number.isFinite(b.maxZ) ? b.maxZ : 40
  };
  const terrain = raw.terrain
    ? {
        baseY: Number.isFinite(raw.terrain.baseY) ? raw.terrain.baseY : -0.185,
        maxDepth: Number.isFinite(raw.terrain.maxDepth) ? raw.terrain.maxDepth : 8.5,
        maxCraters: Number.isFinite(raw.terrain.maxCraters) ? raw.terrain.maxCraters : 96,
        surfaces: Array.isArray(raw.terrain.surfaces) ? raw.terrain.surfaces.map((s) => ({
          width: Number.isFinite(s.width) ? s.width : 80,
          depth: Number.isFinite(s.depth) ? s.depth : 80,
          segX: Math.max(2, Math.floor(s.segX ?? 64)),
          segZ: Math.max(2, Math.floor(s.segZ ?? 64)),
          x: Number.isFinite(s.x) ? s.x : 0,
          y: Number.isFinite(s.y) ? s.y : (Number.isFinite(raw.terrain.baseY) ? raw.terrain.baseY : -0.185),
          z: Number.isFinite(s.z) ? s.z : 0,
          color: s.color ?? 0x4ade80,
          roughness: Number.isFinite(s.roughness) ? s.roughness : 0.86,
          metalness: Number.isFinite(s.metalness) ? s.metalness : 0.0,
          noRaycast: Boolean(s.noRaycast)
        })) : []
      }
    : null;

  const spawns = Array.isArray(raw.spawns)
    ? raw.spawns.map((sp, i) => ({
        id: sp.id || `spawn_${i}`,
        type: sp.type || 'player',
        x: Number.isFinite(sp.x) ? sp.x : 0,
        y: Number.isFinite(sp.y) ? sp.y : 0,
        z: Number.isFinite(sp.z) ? sp.z : 0,
        yaw: Number.isFinite(sp.yaw) ? sp.yaw : 0,
        tags: Array.isArray(sp.tags) ? [...sp.tags] : []
      }))
    : [];

  const entities = Array.isArray(raw.entities)
    ? raw.entities.map((e) => ({
        type: e.type || 'box',
        x: Number.isFinite(e.x) ? e.x : 0,
        y: Number.isFinite(e.y) ? e.y : 0,
        z: Number.isFinite(e.z) ? e.z : 0,
        yaw: Number.isFinite(e.yaw) ? e.yaw : 0,
        scale: Number.isFinite(e.scale) ? e.scale : 1,
        tags: Array.isArray(e.tags) ? [...e.tags] : [],
        props: e.props && typeof e.props === 'object' ? { ...e.props } : {}
      }))
    : [];

  return { name, bounds, terrain, spawns, entities };
}

export class EngineWorld {
  constructor({
    scene = null,
    camera = null,
    renderer = null,
    composer = null,
    maxDt = 0.05,
    enableParticles = false,
    maxParticles = 850
  } = {}) {
    this.scene = scene || new THREE.Scene();
    this.camera = camera;
    this.renderer = renderer;
    this.composer = composer;
    this.maxDt = maxDt;

    this.elapsed = 0;
    this.running = false;
    this.paused = false;
    this.hitstopTimer = 0;
    this._rafId = null;
    this._lastTs = 0;
    this._avgFrameMs = 16.67;

    // Registries
    this._systems = [];
    this._systemMap = new Map();
    this._prefabs = new Map();
    this._entities = new Map();
    this._nextEntityId = 1;
    this._listeners = new Map();

    // Active map & optional built-in engine systems
    this.map = null;
    this.bounds = { minX: -60, maxX: 60, minZ: -40, maxZ: 40 };
    this.spawns = [];
    this.terrain = null;
    this.particles = enableParticles ? new ParticleSystem(this.scene, { maxActive: maxParticles }) : null;

    // Built-in default 'box' prefab so maps work immediately even without custom prefabs
    this.registerPrefab('box', ({ x = 0, y = 0, z = 0, yaw = 0, scale = 1, props = {} }) => {
      const w = (props.w ?? 1) * scale;
      const h = (props.h ?? 1) * scale;
      const d = (props.d ?? 1) * scale;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({
          color: props.color ?? 0x94a3b8,
          roughness: props.roughness ?? 0.75,
          metalness: props.metalness ?? 0.05
        })
      );
      mesh.position.set(x, y + h * 0.5, z);
      mesh.rotation.y = yaw;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return { mesh, x, y, z, yaw, w, h, d, props };
    });
  }

  // --- Event Bus ---

  on(event, handler) {
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(handler);
    return () => this.off(event, handler);
  }

  off(event, handler) {
    const set = this._listeners.get(event);
    if (set) set.delete(handler);
  }

  emit(event, payload) {
    const set = this._listeners.get(event);
    if (!set || set.size === 0) return;
    for (const fn of set) {
      fn(payload, this);
    }
  }

  // --- System Registry ---

  registerSystem(name, system, priority = 0) {
    if (this._systemMap.has(name)) {
      this.unregisterSystem(name);
    }
    const entry = { name, system, priority };
    this._systems.push(entry);
    this._systems.sort((a, b) => a.priority - b.priority);
    this._systemMap.set(name, entry);
    if (typeof system.init === 'function') {
      system.init(this);
    }
    return system;
  }

  unregisterSystem(name) {
    const entry = this._systemMap.get(name);
    if (!entry) return false;
    if (typeof entry.system.dispose === 'function') {
      entry.system.dispose(this);
    }
    this._systemMap.delete(name);
    this._systems = this._systems.filter((e) => e.name !== name);
    return true;
  }

  getSystem(name) {
    return this._systemMap.get(name)?.system ?? null;
  }

  // --- Prefab & Entity Manager ---

  registerPrefab(type, factory) {
    this._prefabs.set(type, factory);
  }

  spawnEntity(type, { x = 0, y = 0, z = 0, yaw = 0, scale = 1, tags = [], props = {} } = {}) {
    const factory = this._prefabs.get(type);
    if (!factory) {
      throw new Error(`EngineWorld: Unknown prefab type "${type}"`);
    }
    const id = this._nextEntityId++;
    const data = factory({ id, type, x, y, z, yaw, scale, tags, props, world: this }) || {};
    const entity = {
      id,
      type,
      x,
      y,
      z,
      yaw,
      scale,
      tags: new Set(tags),
      props,
      mesh: data.mesh || data.group || null,
      data
    };
    if (entity.mesh && !entity.mesh.parent) {
      this.scene.add(entity.mesh);
    }
    this._entities.set(id, entity);
    this.emit('entity:spawned', entity);
    return entity;
  }

  removeEntity(id) {
    const entity = this._entities.get(id);
    if (!entity) return false;
    if (entity.mesh && entity.mesh.parent) {
      entity.mesh.parent.remove(entity.mesh);
    }
    if (typeof entity.data?.dispose === 'function') {
      entity.data.dispose(this);
    }
    this._entities.delete(id);
    this.emit('entity:removed', entity);
    return true;
  }

  getEntities(filter = null) {
    const out = [];
    for (const ent of this._entities.values()) {
      if (!filter || ent.type === filter || ent.tags.has(filter)) {
        out.push(ent);
      }
    }
    return out;
  }

  clearEntities() {
    for (const id of [...this._entities.keys()]) {
      this.removeEntity(id);
    }
  }

  // --- Data-Driven JSON Map Loader ---

  loadMap(rawMap) {
    this.clearEntities();
    if (this.terrain) {
      for (let i = 0; i < this.terrain.surfaces.length; i++) {
        const s = this.terrain.surfaces[i];
        if (s.mesh && s.mesh.parent) s.mesh.parent.remove(s.mesh);
        s.geom?.dispose?.();
      }
      this.terrain = null;
    }

    const spec = validateMapSchema(rawMap);
    this.map = spec;
    this.bounds = { ...spec.bounds };
    this.spawns = spec.spawns.map((s) => ({ ...s, tags: [...s.tags] }));

    if (spec.terrain) {
      this.terrain = new DeformableTerrainSystem(this.scene, {
        baseY: spec.terrain.baseY,
        maxDepth: spec.terrain.maxDepth,
        maxCraters: spec.terrain.maxCraters
      });
      for (const s of spec.terrain.surfaces) {
        this.terrain.addSurface({
          width: s.width,
          depth: s.depth,
          segX: s.segX,
          segZ: s.segZ,
          x: s.x,
          y: s.y,
          z: s.z,
          noRaycast: s.noRaycast,
          material: new THREE.MeshStandardMaterial({
            color: s.color,
            vertexColors: true,
            roughness: s.roughness,
            metalness: s.metalness
          })
        });
      }
    }

    for (const e of spec.entities) {
      if (this._prefabs.has(e.type)) {
        this.spawnEntity(e.type, e);
      }
    }

    this.emit('map:loaded', spec);
    return spec;
  }

  serializeMap() {
    return {
      name: this.map?.name ?? 'Untitled Map',
      bounds: { ...this.bounds },
      terrain: this.map?.terrain ? {
        ...this.map.terrain,
        surfaces: this.map.terrain.surfaces.map((s) => ({ ...s }))
      } : null,
      spawns: this.spawns.map((s) => ({ ...s, tags: [...s.tags] })),
      entities: [...this._entities.values()].map((ent) => ({
        type: ent.type,
        x: ent.x,
        y: ent.y,
        z: ent.z,
        yaw: ent.yaw,
        scale: ent.scale,
        tags: [...ent.tags],
        props: { ...ent.props }
      }))
    };
  }

  getSpawns(type = null) {
    return type ? this.spawns.filter((s) => s.type === type) : [...this.spawns];
  }

  // --- Simulation Loop & Hitstop ---

  triggerHitstop(seconds = 0.04) {
    this.hitstopTimer = Math.max(this.hitstopTimer, Math.min(0.1, seconds));
  }

  getFps() {
    return Math.round(1000 / Math.max(1, this._avgFrameMs));
  }

  step(dt) {
    const safeDt = Math.min(this.maxDt, Math.max(0, dt));
    if (safeDt <= 0 || this.paused) return;

    const frozen = this.hitstopTimer > 0;
    if (frozen) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - safeDt);
    } else {
      this.elapsed += safeDt;
      for (let i = 0; i < this._systems.length; i++) {
        const sys = this._systems[i].system;
        if (typeof sys.update === 'function') {
          sys.update(safeDt, this.elapsed, this);
        }
      }
      if (this.particles && this.camera) {
        this.particles.step(safeDt, this.elapsed, { camera: this.camera });
      }
    }

    for (let i = 0; i < this._systems.length; i++) {
      const sys = this._systems[i].system;
      if (typeof sys.render === 'function') {
        sys.render(safeDt, this.elapsed, this);
      }
    }

    if (this.composer) {
      this.composer.render();
    } else if (this.renderer && this.camera) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  reset() {
    this.elapsed = 0;
    this.hitstopTimer = 0;
    if (this.terrain) this.terrain.reset();
    if (this.particles) this.particles.clear();
    for (let i = 0; i < this._systems.length; i++) {
      const sys = this._systems[i].system;
      if (typeof sys.reset === 'function') {
        sys.reset(this);
      }
    }
    this.emit('world:reset', null);
  }

  start() {
    if (this.running || typeof requestAnimationFrame !== 'function') return;
    this.running = true;
    this._lastTs = performance.now();
    const tick = (now) => {
      if (!this.running) return;
      this._rafId = requestAnimationFrame(tick);
      if (typeof document !== 'undefined' && document.hidden) {
        this._lastTs = now;
        return;
      }
      const rawMs = Math.min(100, Math.max(1, now - this._lastTs));
      this._lastTs = now;
      this._avgFrameMs = this._avgFrameMs * 0.92 + rawMs * 0.08;
      this.step(rawMs / 1000);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    if (this._rafId != null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }
}
