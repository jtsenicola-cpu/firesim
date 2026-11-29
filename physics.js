import RAPIER from '@dimforge/rapier3d-compat';
import { computeBuoyancyStep, computeOrientedHalfHeight } from './buoyancy.js';

/**
 * Lightweight Rapier3D rigid-body physics wrapper for Firesim.
 * Handles static structural block colliders (removed on breach/collapse),
 * dynamic tumbling rubble, burned remnants, and fallen/floating furniture.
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
  }

  async init(blocks = []) {
    if (this.ready || this.failed) return this.ready;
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
    // Stage ground top surface sits at y = -0.18
    const groundBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.43, 0)
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(30, 0.25, 30).setFriction(0.85).setRestitution(0.15),
      groundBody
    );

    // Floor 0 building slab top surface sits at y = 0.0 (footprint x: [-4.1, 4.1], z: [-2.9, 2.9])
    const floor0Body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.09, 0)
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(4.1, 0.09, 2.9).setFriction(0.8).setRestitution(0.12),
      floor0Body
    );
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
          RAPIER.ColliderDesc.cuboid(hx, hy, hz).setFriction(0.75).setRestitution(0.12),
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

  addDynamicBox({ pos, quat, halfExtents, vel, angVel, restitution = 0.2, friction = 0.78, density = 1.2 }) {
    if (!this.ready || !this.world) return null;
    const id = this.nextId++;
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .setLinearDamping(0.35)
      .setAngularDamping(0.45);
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
    const hx = Math.max(0.04, halfExtents.x);
    const hy = Math.max(0.04, halfExtents.y);
    const hz = Math.max(0.04, halfExtents.z);
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setDensity(density)
        .setFriction(friction)
        .setRestitution(restitution),
      body
    );

    this.dynamicBodies.set(id, body);
    this.dynamicMeta.set(id, {
      halfH: Math.max(0.02, halfExtents.y),
      halfExtents: {
        x: Math.max(0.02, halfExtents.x),
        y: Math.max(0.02, halfExtents.y),
        z: Math.max(0.02, halfExtents.z)
      },
      density,
      floating: false,
      inWater: false
    });
    return id;
  }

  addFixedBox({ pos, quat, halfExtents, friction = 0.78, restitution = 0.12 }) {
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

  applyBuoyancy(getWaterSurfaceAt, dt) {
    if (!this.ready || !this.world || !getWaterSurfaceAt) return;
    for (const [id, body] of this.dynamicBodies.entries()) {
      const meta = this.dynamicMeta.get(id);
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

      // Soft cutaway glass containment along open left (-X) and front (+Z) water planes
      // so buoyant floating objects stay inside the retained water volume instead of drifting out
      if (res.isBuoyant && res.submergedFraction > 0.05 && surf.bounds) {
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
    }
  }

  applyImpulseAtPoint(origin, radius = 2.6, strength = 1.4, upwardBias = 0.35) {
    if (!this.ready || !this.world || !origin) return;
    const r2 = radius * radius;
    for (const body of this.dynamicBodies.values()) {
      const t = body.translation();
      const dx = t.x - origin.x;
      const dy = t.y - origin.y;
      const dz = t.z - origin.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > r2) continue;
      const d = Math.sqrt(d2) + 1e-4;
      const falloff = 1.0 - d / radius;
      const mag = strength * falloff;
      body.wakeUp();
      body.applyImpulse(
        {
          x: (dx / d) * mag,
          y: ((dy / d) * 0.5 + upwardBias) * mag,
          z: (dz / d) * mag
        },
        true
      );
    }
  }

  applyDirectionalImpulse(origin, dir, radius = 1.6, strength = 0.5) {
    if (!this.ready || !this.world || !origin || !dir) return;
    const r2 = radius * radius;
    const len = Math.hypot(dir.x, dir.y, dir.z) + 1e-4;
    const nx = dir.x / len;
    const ny = dir.y / len;
    const nz = dir.z / len;
    for (const body of this.dynamicBodies.values()) {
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
    }
  }

  step(dt, getWaterSurfaceAt = null) {
    if (!this.ready || !this.world) return;
    const FIXED_DT = 1 / 60;
    this.accumulator = Math.min(this.accumulator + Math.max(0, dt), FIXED_DT * 4);
    this.world.timestep = FIXED_DT;
    while (this.accumulator >= FIXED_DT) {
      this.simTime += FIXED_DT;
      if (getWaterSurfaceAt) {
        this.applyBuoyancy(getWaterSurfaceAt, FIXED_DT);
      }
      this.world.step();
      this.accumulator -= FIXED_DT;
    }
  }

  reset(blocks = []) {
    if (!this.ready) return;
    this.world = new RAPIER.World({ x: 0.0, y: -9.81, z: 0.0 });
    this.staticBlockBodies.clear();
    this.fixedBodies.clear();
    this.dynamicBodies.clear();
    this.dynamicMeta.clear();
    this.accumulator = 0;
    this.simTime = 0;
    this._createGround();
    this.syncStaticBlocks(blocks);
  }
}
