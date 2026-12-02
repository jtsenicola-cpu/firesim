/**
 * Reusable 3D Arcade Vehicle Physics Module for Three.js.
 * Supports multi-type driveable vehicles (jeepneys, tricycles, cars, trucks) with:
 *  - Smooth throttle, reverse, steering & handbrake drift physics
 *  - 4-point terrain elevation sampling for natural hillside pitch/roll & jumps
 *  - Ghost-riding coasting when driver exits at speed
 *  - Shallow-water drag and deep-water buoyancy slowdown
 */

export const VEHICLE_SPECS = Object.freeze({
  jeepney: Object.freeze({
    kind: 'jeepney',
    name: 'Jeepney',
    icon: '🚌',
    maxSpeed: 18.5,
    reverseSpeed: 7.5,
    accel: 16.5,
    brake: 24.0,
    turnRate: 2.05,
    grip: 6.2,
    driftGrip: 2.2,
    halfW: 1.05,
    halfL: 2.35,
    ramMass: 1.55,
    maxHp: 145
  }),
  tricycle: Object.freeze({
    kind: 'tricycle',
    name: 'Tricycle',
    icon: '🛺',
    maxSpeed: 15.5,
    reverseSpeed: 6.0,
    accel: 19.0,
    brake: 26.0,
    turnRate: 2.85,
    grip: 7.4,
    driftGrip: 2.6,
    halfW: 0.92,
    halfL: 1.25,
    ramMass: 0.95,
    maxHp: 95
  })
});

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function createVehicleState({
  id,
  propId = null,
  kind = 'jeepney',
  name = null,
  x = 0,
  y = -0.18,
  z = 0,
  yaw = 0
} = {}) {
  const spec = VEHICLE_SPECS[kind] || VEHICLE_SPECS.jeepney;
  return {
    id,
    propId,
    kind: spec.kind,
    name: name || spec.name,
    icon: spec.icon,
    x,
    y,
    z,
    yaw,
    pitch: 0,
    roll: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    speed: 0,
    grounded: true,
    driverId: null,
    lastDriverId: null,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    destroyed: false,
    halfW: spec.halfW,
    halfL: spec.halfL,
    ramMass: spec.ramMass,
    ramCooldown: 0,
    inWater: false
  };
}

/**
 * Steps a single vehicle's arcade physics, hillside pitch/roll alignment,
 * drift traction, water drag, and arena boundary containment.
 */
export function stepVehicle(v, dt, input = null, {
  getGroundY = null,
  getWaterAt = null,
  bounds = null,
  gravity = 19.5
} = {}) {
  if (!v || v.destroyed || dt <= 0) return;
  const spec = VEHICLE_SPECS[v.kind] || VEHICLE_SPECS.jeepney;
  v.ramCooldown = Math.max(0, (v.ramCooldown || 0) - dt);

  const sinY = Math.sin(v.yaw);
  const cosY = Math.cos(v.yaw);
  // Forward vector (+Z rotated by yaw) and Right vector
  const fwdX = sinY;
  const fwdZ = cosY;
  const rightX = cosY;
  const rightZ = -sinY;

  let fwdSpeed = v.vx * fwdX + v.vz * fwdZ;
  let latSpeed = v.vx * rightX + v.vz * rightZ;

  // Water drag check
  let waterDrag = 1.0;
  v.inWater = false;
  if (typeof getWaterAt === 'function') {
    const w = getWaterAt(v.x, v.y, v.z);
    if (w && w.depth > 0.25) {
      v.inWater = true;
      waterDrag = w.depth > 0.75 ? 0.52 : 0.78;
    }
  }

  if (input && v.driverId != null) {
    const throttle = clamp(input.throttle || 0, -1, 1);
    const steer = clamp(input.steer || 0, -1, 1);
    const handbrake = Boolean(input.handbrake);

    if (v.grounded) {
      if (throttle > 0.05) {
        const accel = fwdSpeed < 0 ? spec.brake : spec.accel;
        fwdSpeed += throttle * accel * waterDrag * dt;
      } else if (throttle < -0.05) {
        const accel = fwdSpeed > 0 ? spec.brake : spec.accel * 0.72;
        fwdSpeed += throttle * accel * waterDrag * dt;
      } else {
        fwdSpeed *= Math.exp(-2.4 * dt);
      }

      if (handbrake) {
        fwdSpeed *= Math.exp(-3.2 * dt);
      }

      const maxF = spec.maxSpeed * waterDrag;
      const maxR = spec.reverseSpeed * waterDrag;
      fwdSpeed = clamp(fwdSpeed, -maxR, maxF);

      // Speed-sensitive steering (only turns while rolling)
      const steerFactor = clamp(Math.abs(fwdSpeed) / 3.2, 0, 1) * (fwdSpeed >= -0.1 ? 1 : -1);
      v.yaw += steer * spec.turnRate * steerFactor * (handbrake ? 1.28 : 1.0) * dt;

      // Lateral tire grip (drifts smoothly when handbrake is held)
      const grip = handbrake ? spec.driftGrip : spec.grip;
      latSpeed *= Math.exp(-grip * dt);
    }
  } else {
    // Coasting / ghost-riding slowdown
    const coastDamp = v.grounded ? 1.55 : 0.25;
    fwdSpeed *= Math.exp(-coastDamp * dt);
    latSpeed *= Math.exp(-4.5 * dt);
    if (Math.abs(fwdSpeed) < 0.08 && Math.abs(latSpeed) < 0.08) {
      fwdSpeed = 0;
      latSpeed = 0;
    }
  }

  // Recompute world velocity from updated yaw
  const nSin = Math.sin(v.yaw);
  const nCos = Math.cos(v.yaw);
  v.vx = nSin * fwdSpeed + nCos * latSpeed;
  v.vz = nCos * fwdSpeed - nSin * latSpeed;
  v.speed = Math.hypot(v.vx, v.vz);

  // Gravity & terrain following
  const gCenter = typeof getGroundY === 'function' ? getGroundY(v.x, v.y + 0.8, v.z) : -0.18;
  if (!v.grounded || v.y > gCenter + 0.06 || v.vy > 0.1) {
    v.vy -= gravity * dt;
    v.grounded = false;
  }

  v.x += v.vx * dt;
  v.y += v.vy * dt;
  v.z += v.vz * dt;

  // Arena bounds containment with gentle wall bounce
  if (bounds) {
    const pad = Math.max(v.halfW, v.halfL) + 0.4;
    if (v.x < bounds.minX + pad) {
      v.x = bounds.minX + pad;
      v.vx = Math.abs(v.vx) * 0.35;
    } else if (v.x > bounds.maxX - pad) {
      v.x = bounds.maxX - pad;
      v.vx = -Math.abs(v.vx) * 0.35;
    }
    if (v.z < bounds.minZ + pad) {
      v.z = bounds.minZ + pad;
      v.vz = Math.abs(v.vz) * 0.35;
    } else if (v.z > bounds.maxZ - pad) {
      v.z = bounds.maxZ - pad;
      v.vz = -Math.abs(v.vz) * 0.35;
    }
  }

  const nextG = typeof getGroundY === 'function' ? getGroundY(v.x, v.y + 0.8, v.z) : -0.18;
  if (v.y <= nextG) {
    v.y = nextG;
    v.vy = 0;
    v.grounded = true;
  }

  // 4-point terrain slope alignment for realistic pitch/roll over hills & craters
  if (typeof getGroundY === 'function') {
    const probeL = spec.halfL * 0.85;
    const probeW = spec.halfW * 0.85;
    const gFront = getGroundY(v.x + nSin * probeL, v.y + 1.0, v.z + nCos * probeL);
    const gBack = getGroundY(v.x - nSin * probeL, v.y + 1.0, v.z - nCos * probeL);
    const gRight = getGroundY(v.x + nCos * probeW, v.y + 1.0, v.z - nSin * probeW);
    const gLeft = getGroundY(v.x - nCos * probeW, v.y + 1.0, v.z + nSin * probeW);
    const targetPitch = clamp(-Math.atan2(gFront - gBack, probeL * 2), -0.42, 0.42);
    const targetRoll = clamp(Math.atan2(gRight - gLeft, probeW * 2), -0.35, 0.35);
    const blend = Math.min(1, dt * 10);
    v.pitch += (targetPitch - v.pitch) * blend;
    v.roll += (targetRoll - v.roll) * blend;
  }
}
