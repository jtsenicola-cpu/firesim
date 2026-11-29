import RAPIER from '@dimforge/rapier3d-compat';

/**
 * Lightweight Rapier3D rigid-body physics wrapper for Firesim.
 * Handles static structural block colliders (removed on breach/collapse),
 * dynamic tumbling rubble, burned remnants, and fallen furniture.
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
    this.dynamicMeta.set(id, { halfH: hy, density });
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
    return {
      translation: body.translation(),
      rotation: body.rotation(),
      sleeping: body.isSleeping()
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
      if (body.isSleeping()) continue;
      const t = body.translation();
      const surf = getWaterSurfaceAt(t.x, t.y, t.z);
      if (!surf || surf.depth <= 0.02) continue;
      const meta = this.dynamicMeta.get(id);
      const halfH = meta ? meta.halfH : 0.15;
      const submerged = surf.surfaceY - (t.y - halfH);
      if (submerged <= 0) continue;
      const frac = Math.min(1.0, submerged / Math.max(0.08, halfH * 2));
      const mass = body.mass();
      // Upward Archimedes lift + water drag
      const lift = mass * 11.2 * frac * dt;
      const v = body.linvel();
      body.applyImpulse(
        {
          x: -v.x * 0.45 * frac * mass * dt,
          y: lift - v.y * 0.85 * frac * mass * dt,
          z: -v.z * 0.45 * frac * mass * dt
        },
        true
      );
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

  step(dt) {
    if (!this.ready || !this.world) return;
    const FIXED_DT = 1 / 60;
    this.accumulator = Math.min(this.accumulator + Math.max(0, dt), FIXED_DT * 4);
    this.world.timestep = FIXED_DT;
    while (this.accumulator >= FIXED_DT) {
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
    this._createGround();
    this.syncStaticBlocks(blocks);
  }
}
