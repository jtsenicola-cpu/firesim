import RAPIER from '@dimforge/rapier3d-compat';
import { computeBuoyancyStep, computeOrientedHalfHeight } from './buoyancy.js';
import { MATERIAL_PHYSICS, detectBodyImpact } from './impact.js';
import { computeTornadoBodyForce } from './tornado.js';
import { computeFloodBodyForce, computeQuakeBodyForce, computeMeteorBlastForce } from './disasters.js';

export { MATERIAL_PHYSICS, detectBodyImpact };

/**
 * Lightweight Rapier3D rigid-body physics wrapper for Firesim.
 * Handles static structural block colliders (removed on breach/collapse),
 * dynamic tumbling masonry/timber/remnants, collision impact detection,
 * off-center blast torque, and two-way fluid-body buoyancy coupling.
 */
export class PhysicsWorld {
  constructor() {
    this.ready = false;
    this.failed = false;
    this.world = null;
    this.staticBlockBodies = new Map();
    this.fixedBodies = new Map();
    this.dynamicBodies = new Map();
    this.dynamicMeta = new Map();
    this.nextId = 1;
    this.accumulator = 0;
    this.simTime = 0;
    this.recentImpacts = [];
    this.houseOrigins = [{ x: 0, z: 0 }];
  }

  async init(blocks = [], houseOrigins = [{ x: 0, z: 0 }]) {
    if (this.ready || this.failed) return this.ready;
    if (Array.isArray(houseOrigins) && houseOrigins.length > 0) {
      this.houseOrigins = houseOrigins;
    }
    try {
      await RAPIER.init();
      this.world = new RAPIER.World({ x: 0.0, y: -9.81, z: 0.0 });
      this._createGround();
      this.syncStaticBlocks(blocks);
      this.ready = true;
    } catch (err) {
      console.warn('Rapier3D initialization failed, using fallback kinematics:', err);
      this.failed = true;
    }
    return this.ready;
  }

  _createGround() {
    if (!this.world) return;
    const origins = this.houseOrigins?.length ? this.houseOrigins : [{ x: 0, z: 0 }];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const o of origins) {
      if (o.x < minX) minX = o.x;
      if (o.x > maxX) maxX = o.x;
      if (o.z < minZ) minZ = o.z;
      if (o.z > maxZ) maxZ = o.z;
    }
    const centerX = (minX + maxX) * 0.5;
    const centerZ = (minZ + maxZ) * 0.5;
    const halfX = Math.max(30, (maxX - minX) * 0.5 + 30);
    const halfZ = Math.max(30, (maxZ - minZ) * 0.5 + 30);

    // Stage ground top surface sits at y = -0.18
    const groundBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(centerX, -0.43, centerZ)
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(halfX, 0.25, halfZ).setFriction(0.88).setRestitution(0.10),
      groundBody
    );

    // Floor 0 building slab top surface sits at y = 0.0 for every house
    for (const o of origins) {
      const floor0Body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(o.x, -0.09, o.z)
      );
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(4.1, 0.09, 2.9).setFriction(0.82).setRestitution(0.10),
        floor0Body
      );
    }
  }

  syncStaticBlocks(blocks) {
    if (!this.world) return;
    let removedMinY = Infinity;
    for (const block of blocks) {
      const existing = this.staticBlockBodies.get(block.id);
      if (block.destroyed) {
        if (existing) {
          const t = existing.translation();
          if (t.y < removedMinY) removedMinY = t.y;
          this.world.removeRigidBody(existing);
          this.staticBlockBodies.delete(block.id);
        }
        continue;
      }

      const pos = block.origPos ?? block.mesh?.position;
      const w = block.size ? block.size[0] : block.width;
      const h = block.size ? block.size[1] : block.height;
      const d = block.size ? block.size[2] : block.depth;

      if (!existing && pos && w && h && d) {
        const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(pos.x, pos.y, pos.z);
        const body = this.world.createRigidBody(bodyDesc);
        const hx = Math.max(0.05, w * 0.5);
        const hy = Math.max(0.04, h * 0.5);
        const hz = Math.max(0.05, d * 0.5);
        this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(hx, hy, hz).setFriction(0.78).setRestitution(0.10),
          body
        );
        this.staticBlockBodies.set(block.id, body);
      } else if (existing && block.mesh) {
        // Keep collider synced with progressive sag/tilt before collapse
        existing.setTranslation(
          { x: block.mesh.position.x, y: block.mesh.position.y, z: block.mesh.position.z },
          true
        );
        existing.setRotation(
          {
            x: block.mesh.quaternion.x,
            y: block.mesh.quaternion.y,
            z: block.mesh.quaternion.z,
            w: block.mesh.quaternion.w
          },
          true
        );
      }
    }
    if (removedMinY < Infinity) {
      this.wakeBodiesAbove(removedMinY - 0.5);
    }
  }

  wakeBodiesAbove(minY = -Infinity) {
    if (!this.ready || !this.world) return;
    for (const body of this.dynamicBodies.values()) {
      if (body.translation().y >= minY) {
        body.wakeUp();
      }
    }
  }

  nudgeDynamicBody(id, linVel, angVel = null) {
    if (!this.ready || !this.world || id == null) return;
    const body = this.dynamicBodies.get(id);
    if (!body) return;
    body.wakeUp();
    if (linVel) {
      body.setLinvel({ x: linVel.x, y: linVel.y, z: linVel.z }, true);
    }
    if (angVel) {
      body.setAngvel({ x: angVel.x, y: angVel.y, z: angVel.z }, true);
    }
  }

  setBodyWetness(id, wetness) {
    const meta = this.dynamicMeta.get(id);
    if (meta) {
      meta.wetness = Math.max(0, Math.min(1, wetness));
    }
  }

  addDynamicBox({
    pos,
    quat,
    halfExtents,
    vel,
    angVel,
    restitution,
    friction,
    linearDamping,
    angularDamping,
    density = 1.2,
    materialType = 'default',
    absorbency = 0,
    wetness = 0,
    tag = null
  }) {
    if (!this.ready || !this.world) return null;
    const id = this.nextId++;
    const matPreset = MATERIAL_PHYSICS[materialType] ?? MATERIAL_PHYSICS.default;
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .setLinearDamping(linearDamping ?? matPreset.linearDamping)
      .setAngularDamping(angularDamping ?? matPreset.angularDamping);
    if (quat) {
      bodyDesc.setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w });
    }
    if (vel) {
      bodyDesc.setLinvel(vel.x, vel.y, vel.z);
    }
    if (angVel) {
      bodyDesc.setAngvel({ x: angVel.x, y: angVel.y, z: angVel.z });
    }

    const body = this.world.createRigidBody(bodyDesc);
    const hx = Math.max(0.03, halfExtents.x);
    const hy = Math.max(0.03, halfExtents.y);
    const hz = Math.max(0.03, halfExtents.z);
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setDensity(density)
        .setFriction(friction ?? matPreset.friction)
        .setRestitution(restitution ?? matPreset.restitution),
      body
    );

    const initV = vel ? { x: vel.x, y: vel.y, z: vel.z } : { x: 0, y: 0, z: 0 };
    this.dynamicBodies.set(id, body);
    this.dynamicMeta.set(id, {
      halfH: Math.max(0.02, halfExtents.y),
      halfExtents: {
        x: Math.max(0.02, halfExtents.x),
        y: Math.max(0.02, halfExtents.y),
        z: Math.max(0.02, halfExtents.z)
      },
      density,
      absorbency,
      wetness,
      materialType,
      tag,
      floating: false,
      inWater: false,
      prevVel: initV,
      lastBuoyDvY: 0,
      lastWindDvY: 0,
      lastDisasterDvY: 0,
      lastImpactTime: -1,
      lastWakeTime: -1
    });
    return id;
  }

  addFixedBox({ pos, quat, halfExtents, friction = 0.78, restitution = 0.10 }) {
    if (!this.ready || !this.world) return null;
    const id = this.nextId++;
    const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(pos.x, pos.y, pos.z);
    if (quat) {
      bodyDesc.setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w });
    }
    const body = this.world.createRigidBody(bodyDesc);
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(
        Math.max(0.04, halfExtents.x),
        Math.max(0.04, halfExtents.y),
        Math.max(0.04, halfExtents.z)
      )
        .setFriction(friction)
        .setRestitution(restitution),
      body
    );
    this.fixedBodies.set(id, body);
    return id;
  }

  removeFixedBody(id) {
    if (!this.world || id == null) return;
    const body = this.fixedBodies.get(id);
    if (body) {
      const y = body.translation().y;
      this.world.removeRigidBody(body);
      this.fixedBodies.delete(id);
      this.wakeBodiesAbove(y - 0.5);
    }
  }

  getBodyState(id) {
    const body = this.dynamicBodies.get(id);
    if (!body) return null;
    const meta = this.dynamicMeta.get(id);
    return {
      translation: body.translation(),
      rotation: body.rotation(),
      linvel: body.linvel(),
      sleeping: body.isSleeping(),
      floating: meta ? meta.floating : false,
      inWater: meta ? meta.inWater : false
    };
  }

  removeDynamicBody(id) {
    if (!this.world || id == null) return;
    const body = this.dynamicBodies.get(id);
    if (body) {
      this.world.removeRigidBody(body);
      this.dynamicBodies.delete(id);
      this.dynamicMeta.delete(id);
    }
  }

  applyBuoyancy(getWaterSurfaceAt, dt, onBodyWake = null) {
    if (!this.ready || !this.world || !getWaterSurfaceAt) return;
    for (const [id, body] of this.dynamicBodies.entries()) {
      const meta = this.dynamicMeta.get(id);
      if (meta) meta.lastBuoyDvY = 0;
      const t = body.translation();
      const q = body.rotation();
      const halfH = meta?.halfExtents
        ? computeOrientedHalfHeight(meta.halfExtents, q)
        : (meta ? meta.halfH : 0.15);

      const surf = getWaterSurfaceAt(t.x, t.y, t.z, halfH);
      if (!surf || surf.depth <= 0.012) {
        if (meta) {
          meta.floating = false;
          meta.inWater = false;
        }
        continue;
      }

      const v = body.linvel();
      const av = typeof body.angvel === 'function' ? body.angvel() : null;
      const res = computeBuoyancyStep({
        y: t.y,
        halfH,
        density: meta ? meta.density : 1.2,
        wetness: meta ? meta.wetness : 0,
        absorbency: meta ? meta.absorbency : 0,
        linvel: v,
        angvel: av,
        quat: q,
        waterDepth: surf.depth,
        surfaceY: surf.surfaceY,
        waterVx: surf.vx ?? 0,
        waterVz: surf.vz ?? 0,
        slopeX: surf.slopeX ?? 0,
        slopeZ: surf.slopeZ ?? 0,
        dt,
        bobPhase: this.simTime * 2.6 + id * 1.73
      });

      if (!res) {
        if (meta) {
          meta.floating = false;
          meta.inWater = false;
        }
        continue;
      }

      // Gradually soak porous submerged bodies
      if (meta && meta.absorbency > 0) {
        meta.wetness = Math.min(1.0, meta.wetness + dt * 0.055 * res.submergedFraction);
      }

      if (body.isSleeping()) {
        if (!res.shouldWake) {
          if (meta) {
            meta.floating = false;
            meta.inWater = true;
          }
          continue;
        }
        body.wakeUp();
      }

      if (meta) {
        meta.inWater = true;
        meta.floating = res.isFloating;
      }

      let dvx = res.dv.x;
      let dvy = res.dv.y;
      let dvz = res.dv.z;

      // Optional soft containment when open cutaway planes are used without physical walls
      if (surf.containOpenEdges && res.isBuoyant && res.submergedFraction > 0.05 && surf.bounds) {
        const horizPad = meta?.halfExtents ? Math.max(meta.halfExtents.x, meta.halfExtents.z) * 0.7 : 0.2;
        const leftPen = (surf.bounds.minX + horizPad) - t.x;
        if (leftPen > 0) {
          dvx += Math.min(2.5, leftPen * 12.0) * dt;
          if (v.x + dvx < 0) dvx -= (v.x + dvx) * 0.65;
        }
        const frontPen = t.z - (surf.bounds.maxZ - horizPad);
        if (frontPen > 0) {
          dvz -= Math.min(2.5, frontPen * 12.0) * dt;
          if (v.z + dvz > 0) dvz -= (v.z + dvz) * 0.65;
        }
      }

      if (meta) meta.lastBuoyDvY = dvy;

      const mass = body.mass();
      body.applyImpulse(
        {
          x: dvx * mass,
          y: dvy * mass,
          z: dvz * mass
        },
        res.isBuoyant
      );

      if (res.nextAngVel && typeof body.setAngvel === 'function') {
        body.setAngvel(res.nextAngVel, res.isBuoyant);
      }

      // Two-way fluid-body coupling: fast moving submerged bodies push ripples into the water grid
      if (onBodyWake && res.relSpeed > 0.55 && meta && this.simTime - meta.lastWakeTime > 0.14) {
        meta.lastWakeTime = this.simTime;
        const wakeStrength = Math.min(0.65, res.relSpeed * 0.18 * res.submergedFraction);
        if (wakeStrength > 0.06) {
          onBodyWake({
            houseIndex: surf.houseIndex ?? 0,
            floor: surf.floor,
            x: t.x,
            z: t.z,
            vx: v.x,
            vz: v.z,
            strength: wakeStrength,
            radius: Math.max(0.26, Math.min(0.75, halfH * 1.9))
          });
        }
      }
    }
  }

  applyImpulseAtPoint(origin, radius = 2.6, strength = 1.4, upwardBias = 0.35) {
    if (!this.ready || !this.world || !origin) return;
    const r2 = radius * radius;
    for (const [id, body] of this.dynamicBodies.entries()) {
      const t = body.translation();
      const dx = t.x - origin.x;
      const dy = t.y - origin.y;
      const dz = t.z - origin.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > r2) continue;
      const d = Math.sqrt(d2) + 1e-4;
      const falloff = 1.0 - d / radius;
      const mag = strength * falloff * falloff;
      const ix = (dx / d) * mag;
      const iy = ((dy / d) * 0.5 + upwardBias) * mag;
      const iz = (dz / d) * mag;
      body.wakeUp();
      body.applyImpulse({ x: ix, y: iy, z: iz }, true);

      // Off-center blast torque makes rubble & furniture tumble realistically instead of pure sliding
      if (typeof body.applyTorqueImpulse === 'function') {
        const meta = this.dynamicMeta.get(id);
        const lever = meta ? Math.min(0.45, meta.halfH * 0.85) : 0.18;
        const torqueScale = lever * 0.65;
        body.applyTorqueImpulse(
          {
            x: iz * torqueScale + ((id % 3) - 1) * mag * 0.08,
            y: ((id % 5) - 2) * mag * 0.05,
            z: -ix * torqueScale
          },
          true
        );
      }
    }
  }

  applyDirectionalImpulse(origin, dir, radius = 1.6, strength = 0.5) {
    if (!this.ready || !this.world || !origin || !dir) return;
    const r2 = radius * radius;
    const len = Math.hypot(dir.x, dir.y, dir.z) + 1e-4;
    const nx = dir.x / len;
    const ny = dir.y / len;
    const nz = dir.z / len;
    for (const [id, body] of this.dynamicBodies.entries()) {
      const t = body.translation();
      const dx = t.x - origin.x;
      const dy = t.y - origin.y;
      const dz = t.z - origin.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > r2) continue;
      const falloff = 1.0 - Math.sqrt(d2) / radius;
      const mag = strength * falloff;
      body.wakeUp();
      body.applyImpulse({ x: nx * mag, y: (ny + 0.18) * mag, z: nz * mag }, true);

      if (typeof body.applyTorqueImpulse === 'function') {
        const meta = this.dynamicMeta.get(id);
        const lever = meta ? Math.min(0.4, meta.halfH * 0.7) : 0.15;
        body.applyTorqueImpulse(
          {
            x: nz * mag * lever * 0.55,
            y: ((dx * nz - dz * nx) * mag * 0.35),
            z: -nx * mag * lever * 0.55
          },
          true
        );
      }
    }
  }

  applyTornadoForces(tornadoes, dt) {
    if (!this.ready || !this.world || !Array.isArray(tornadoes) || tornadoes.length === 0) return;
    for (const [id, body] of this.dynamicBodies.entries()) {
      const meta = this.dynamicMeta.get(id);
      if (meta) meta.lastWindDvY = 0;
      const t = body.translation();
      const v = body.linvel();
      const mass = body.mass();
      const halfExtents = meta?.halfExtents ?? { x: 0.2, y: 0.2, z: 0.2 };
      const density = meta?.density ?? 1.2;

      let impX = 0;
      let impY = 0;
      let impZ = 0;
      let tqX = 0;
      let tqY = 0;
      let tqZ = 0;
      let dvY = 0;
      let affected = false;

      for (let k = 0; k < tornadoes.length; k++) {
        const torn = tornadoes[k];
        if (!torn.active || torn.intensity <= 0) continue;
        const res = computeTornadoBodyForce({
          tornado: torn,
          pos: t,
          vel: v,
          mass,
          density,
          halfExtents,
          dt
        });
        if (!res) continue;
        affected = true;
        impX += res.impulse.x;
        impY += res.impulse.y;
        impZ += res.impulse.z;
        tqX += res.torqueImpulse.x;
        tqY += res.torqueImpulse.y;
        tqZ += res.torqueImpulse.z;
        dvY += res.dv.y;
      }

      if (!affected) continue;
      if (body.isSleeping()) body.wakeUp();
      if (meta) meta.lastWindDvY = dvY;
      body.applyImpulse({ x: impX, y: impY, z: impZ }, true);
      if (typeof body.applyTorqueImpulse === 'function') {
        body.applyTorqueImpulse({ x: tqX, y: tqY, z: tqZ }, true);
      }

      // Cap extreme linear velocity for solver stability
      const nv = body.linvel();
      const speed = Math.hypot(nv.x, nv.y, nv.z);
      if (speed > 26.0) {
        const s = 26.0 / speed;
        body.setLinvel({ x: nv.x * s, y: nv.y * s, z: nv.z * s }, true);
      }
    }
  }

  applyFlashFloodForces(flood, dt) {
    if (!this.ready || !this.world || !flood || !flood.active || flood.intensity <= 0.01) return;
    for (const [id, body] of this.dynamicBodies.entries()) {
      const meta = this.dynamicMeta.get(id);
      const t = body.translation();
      const v = body.linvel();
      const res = computeFloodBodyForce({
        flood,
        pos: t,
        vel: v,
        mass: body.mass(),
        density: meta?.density ?? 1.2,
        halfExtents: meta?.halfExtents ?? { x: 0.2, y: 0.2, z: 0.2 },
        dt
      });
      if (!res) continue;
      if (body.isSleeping()) body.wakeUp();
      if (meta) {
        meta.lastDisasterDvY = (meta.lastDisasterDvY ?? 0) + res.dv.y;
        meta.inWater = true;
        if (meta.absorbency > 0) {
          meta.wetness = Math.min(1.0, meta.wetness + dt * 0.14 * res.submergence);
        }
      }
      body.applyImpulse(res.impulse, true);
      if (typeof body.applyTorqueImpulse === 'function') {
        body.applyTorqueImpulse(res.torqueImpulse, true);
      }
      const nv = body.linvel();
      const speed = Math.hypot(nv.x, nv.y, nv.z);
      if (speed > 18.0) {
        const s = 18.0 / speed;
        body.setLinvel({ x: nv.x * s, y: nv.y * s, z: nv.z * s }, true);
      }
    }
  }

  applyEarthquakeForces(quake, dt) {
    if (!this.ready || !this.world || !quake || !quake.active || quake.intensity <= 0.04) return;
    for (const [id, body] of this.dynamicBodies.entries()) {
      const meta = this.dynamicMeta.get(id);
      const t = body.translation();
      const res = computeQuakeBodyForce({
        quake,
        pos: t,
        mass: body.mass(),
        halfExtents: meta?.halfExtents ?? { x: 0.2, y: 0.2, z: 0.2 },
        dt
      });
      if (!res) continue;
      if (body.isSleeping()) body.wakeUp();
      if (meta) {
        meta.lastDisasterDvY = (meta.lastDisasterDvY ?? 0) + res.dv.y;
      }
      body.applyImpulse(res.impulse, true);
      if (typeof body.applyTorqueImpulse === 'function') {
        body.applyTorqueImpulse(res.torqueImpulse, true);
      }
    }
  }

  applyMeteorBlast(origin, blastRadius = 11.0, strength = 18.5) {
    if (!this.ready || !this.world || !origin) return;
    for (const [id, body] of this.dynamicBodies.entries()) {
      const meta = this.dynamicMeta.get(id);
      const t = body.translation();
      const res = computeMeteorBlastForce({
        origin,
        pos: t,
        mass: body.mass(),
        density: meta?.density ?? 1.2,
        blastRadius,
        strength
      });
      if (!res) continue;
      body.wakeUp();
      body.applyImpulse(res.impulse, true);
      if (typeof body.applyTorqueImpulse === 'function') {
        body.applyTorqueImpulse(res.torqueImpulse, true);
      }
      const nv = body.linvel();
      const speed = Math.hypot(nv.x, nv.y, nv.z);
      if (speed > 32.0) {
        const s = 32.0 / speed;
        body.setLinvel({ x: nv.x * s, y: nv.y * s, z: nv.z * s }, true);
      }
    }
  }

  step(dt, getWaterSurfaceAt = null, callbacks = null) {
    this.recentImpacts.length = 0;
    if (!this.ready || !this.world) return this.recentImpacts;
    const FIXED_DT = 1 / 60;
    this.accumulator = Math.min(this.accumulator + Math.max(0, dt), FIXED_DT * 4);
    this.world.timestep = FIXED_DT;
    const onImpact = callbacks?.onImpact ?? null;
    const onBodyWake = callbacks?.onBodyWake ?? null;
    const tornadoes = callbacks?.tornadoes ?? null;
    const flashFlood = callbacks?.flashFlood ?? null;
    const earthquake = callbacks?.earthquake ?? null;

    while (this.accumulator >= FIXED_DT) {
      this.simTime += FIXED_DT;
      for (const meta of this.dynamicMeta.values()) {
        meta.lastDisasterDvY = 0;
      }
      if (getWaterSurfaceAt) {
        this.applyBuoyancy(getWaterSurfaceAt, FIXED_DT, onBodyWake);
      }
      if (tornadoes && tornadoes.length > 0) {
        this.applyTornadoForces(tornadoes, FIXED_DT);
      } else {
        for (const meta of this.dynamicMeta.values()) {
          meta.lastWindDvY = 0;
        }
      }
      if (flashFlood && flashFlood.active) {
        this.applyFlashFloodForces(flashFlood, FIXED_DT);
      }
      if (earthquake && earthquake.active) {
        this.applyEarthquakeForces(earthquake, FIXED_DT);
      }

      // Snapshot pre-step velocities for collision impact detection
      for (const [id, body] of this.dynamicBodies.entries()) {
        const meta = this.dynamicMeta.get(id);
        if (!meta) continue;
        const v = body.linvel();
        meta.prevVel.x = v.x;
        meta.prevVel.y = v.y;
        meta.prevVel.z = v.z;
      }

      this.world.step();

      // Detect high-energy rigid-body collisions from velocity discontinuities
      for (const [id, body] of this.dynamicBodies.entries()) {
        if (body.isSleeping()) continue;
        const meta = this.dynamicMeta.get(id);
        if (!meta || this.simTime - meta.lastImpactTime < 0.12) continue;
        const v = body.linvel();
        const hit = detectBodyImpact({
          prevVel: meta.prevVel,
          currVel: v,
          expectedDvY: -9.81 * FIXED_DT + (meta.lastBuoyDvY ?? 0) + (meta.lastWindDvY ?? 0) + (meta.lastDisasterDvY ?? 0),
          mass: body.mass(),
          minDeltaSpeed: 2.15
        });
        if (hit) {
          meta.lastImpactTime = this.simTime;
          const t = body.translation();
          const impactEvent = {
            id,
            pos: { x: t.x, y: t.y - meta.halfH * 0.7, z: t.z },
            center: { x: t.x, y: t.y, z: t.z },
            deltaSpeed: hit.deltaSpeed,
            downwardStop: hit.downwardStop,
            impulse: hit.impulse,
            energy: hit.energy,
            mass: body.mass(),
            materialType: meta.materialType,
            tag: meta.tag
          };
          this.recentImpacts.push(impactEvent);
          if (onImpact) onImpact(impactEvent);
        }
      }

      this.accumulator -= FIXED_DT;
    }
    return this.recentImpacts;
  }

  reset(blocks = [], houseOrigins = null) {
    if (!this.ready) return;
    if (Array.isArray(houseOrigins) && houseOrigins.length > 0) {
      this.houseOrigins = houseOrigins;
    }
    this.world = new RAPIER.World({ x: 0.0, y: -9.81, z: 0.0 });
    this.staticBlockBodies.clear();
    this.fixedBodies.clear();
    this.dynamicBodies.clear();
    this.dynamicMeta.clear();
    this.recentImpacts.length = 0;
    this.accumulator = 0;
    this.simTime = 0;
    this._createGround();
    this.syncStaticBlocks(blocks);
  }
}
