/**
 * Pure Archimedes buoyancy, quadratic hydrodynamic drag, added-mass inertia,
 * current advection, waterlogging, and righting stability calculations
 * (no Three.js, Rapier, or DOM dependencies).
 *
 * Specific gravity convention:
 *   WATER_DENSITY = 1.0  (1000 kg/m^3)
 *   density < 1.0  -> light object, floats at equilibrium submerged fraction = density / WATER_DENSITY
 *   density >= 1.0 -> heavy object, sinks with reduced apparent weight and water drag
 */

export const WATER_DENSITY = 1.0;
export const GRAVITY = 9.81;

const ZERO_VEC = Object.freeze({ x: 0, y: 0, z: 0 });

/**
 * Computes effective density taking porous water absorption (waterlogging) into account.
 * Porous materials like cardboard or fabric become heavier when saturated, riding lower in water.
 */
export function computeEffectiveDensity(baseDensity = 1.2, wetness = 0, absorbency = 0) {
  const safeBase = Math.max(0.12, baseDensity);
  if (wetness <= 0 || absorbency <= 0) return safeBase;
  const w = Math.max(0, Math.min(1, wetness));
  const abs = Math.max(0, Math.min(0.65, absorbency));
  return safeBase + Math.max(0, WATER_DENSITY * 0.94 - safeBase) * w * abs;
}

/**
 * Computes the world-space vertical half-extent of an oriented bounding box
 * from its local half-extents and unit quaternion.
 */
export function computeOrientedHalfHeight(halfExtents, quat) {
  if (!halfExtents) return 0.15;
  const hx = Math.max(0.01, halfExtents.x ?? 0.15);
  const hy = Math.max(0.01, halfExtents.y ?? 0.15);
  const hz = Math.max(0.01, halfExtents.z ?? 0.15);
  if (!quat) return hy;

  const qx = quat.x ?? 0;
  const qy = quat.y ?? 0;
  const qz = quat.z ?? 0;
  const qw = quat.w ?? 1;

  const r10 = 2 * (qx * qy + qw * qz);
  const r11 = 1 - 2 * (qx * qx + qz * qz);
  const r12 = 2 * (qy * qz - qw * qx);

  return Math.max(0.02, Math.abs(r10) * hx + Math.abs(r11) * hy + Math.abs(r12) * hz);
}

/**
 * Computes the world-space local up axis R * (0, 1, 0) from a unit quaternion.
 */
export function computeLocalUp(quat) {
  if (!quat) return { x: 0, y: 1, z: 0 };
  const qx = quat.x ?? 0;
  const qy = quat.y ?? 0;
  const qz = quat.z ?? 0;
  const qw = quat.w ?? 1;
  return {
    x: 2 * (qx * qy - qw * qz),
    y: 1 - 2 * (qx * qx + qz * qz),
    z: 2 * (qy * qz + qw * qx)
  };
}

/**
 * Returns true if a stationary object with the given density and vertical bounds
 * experiences enough upward buoyancy to lift off its resting surface and begin floating.
 */
export function shouldFloatRelease({
  density = 1.2,
  wetness = 0,
  absorbency = 0,
  bottomY,
  height,
  surfaceY,
  waterDepth,
  minClearance = 0.012
}) {
  const effDensity = computeEffectiveDensity(density, wetness, absorbency);
  if (effDensity >= WATER_DENSITY) return false;
  if (!Number.isFinite(waterDepth) || waterDepth <= 0.015) return false;
  const h = Math.max(0.03, height);
  const submerged = surfaceY - bottomY;
  const equilibriumDraft = (effDensity / WATER_DENSITY) * h;
  return submerged > equilibriumDraft + minClearance;
}

/**
 * Computes the linear velocity delta (dv) and target angular velocity (nextAngVel)
 * produced by Archimedes buoyancy (with added-mass inertia), quadratic hydrodynamic drag,
 * water current advection, and righting stability over timestep dt.
 *
 * Returns null if the body is not meaningfully interacting with water.
 */
export function computeBuoyancyStep({
  y,
  halfH,
  density = 1.2,
  wetness = 0,
  absorbency = 0,
  linvel = ZERO_VEC,
  angvel = null,
  quat = null,
  waterDepth = 0,
  surfaceY = 0,
  waterVx = 0,
  waterVz = 0,
  slopeX = 0,
  slopeZ = 0,
  dt = 1 / 60,
  bobPhase = 0
}) {
  if (dt <= 0 || waterDepth <= 0.012) return null;

  const effHalfH = halfH > 0.02 ? halfH : 0.02;
  const fullH = effHalfH * 2 > 0.05 ? effHalfH * 2 : 0.05;
  const safeDensity = computeEffectiveDensity(density, wetness, absorbency);
  const isBuoyant = safeDensity < WATER_DENSITY;

  // Subtle ambient capillary bobbing for floating objects in standing/rippling water
  const bobOffset = isBuoyant && waterDepth > 0.04
    ? Math.sin(bobPhase) * Math.min(0.008, waterDepth * 0.035)
    : 0;
  const effectiveSurfaceY = surfaceY + bobOffset;

  const bottomY = y - effHalfH;
  const submerged = effectiveSurfaceY - bottomY;
  if (submerged <= 0) return null;

  const submergedFraction = submerged < fullH ? submerged / fullH : 1.0;
  const buoyancyRatio = WATER_DENSITY / safeDensity;

  // Added-mass virtual fluid inertia: naturally bounds ultra-light upward acceleration
  // while preserving exact Archimedes equilibrium at submergedFraction = density / WATER_DENSITY
  const displacedRatio = buoyancyRatio * submergedFraction;
  const netAccel = ((displacedRatio - 1.0) * GRAVITY) / (1.0 + 0.32 * displacedRatio);
  const rawBuoyAccel = Math.max(0, Math.min(GRAVITY * 4.5, GRAVITY + netAccel));
  const isFloating = isBuoyant && rawBuoyAccel > GRAVITY * 0.92;

  const relVx = linvel.x - waterVx;
  const relVy = linvel.y;
  const relVz = linvel.z - waterVz;
  const relSpeed = Math.sqrt(relVx * relVx + relVy * relVy * 0.64 + relVz * relVz);

  // Natural frequency of vertical bobbing around equilibrium: omega0 = sqrt(g / (rho * H))
  // Blend linear viscous damping with quadratic hydrodynamic splash drag for fast entries
  const omega0 = Math.sqrt(GRAVITY / Math.max(0.04, safeDensity * fullH));
  const quadBoost = 1.0 + Math.min(3.5, relSpeed * 0.35);
  const vertDragRate = (isBuoyant ? Math.min(18.0, 1.45 * omega0) : 3.2) * submergedFraction * quadBoost;
  const horizDragRate = (isBuoyant ? 2.8 : 1.6) * submergedFraction * (1.0 + Math.min(2.5, relSpeed * 0.28));

  // Exponential damping factors guarantee unconditional stability for any dt
  const vertDampFactor = 1.0 - Math.exp(-vertDragRate * dt);
  const horizDampFactor = 1.0 - Math.exp(-horizDragRate * dt);

  const currentCoupling = isBuoyant ? 1.0 : 0.35;
  const targetVx = waterVx * currentCoupling;
  const targetVz = waterVz * currentCoupling;

  const dvx = (targetVx - linvel.x) * horizDampFactor;
  const dvz = (targetVz - linvel.z) * horizDampFactor;
  const dvy = rawBuoyAccel * dt - linvel.y * vertDampFactor;

  // Angular damping + gentle self-righting torque aligned with wave surface normal
  let nextAngVel = null;
  if (angvel) {
    const angDamp = Math.exp(-(isBuoyant ? 4.8 : 2.6) * submergedFraction * dt);
    let ax = angvel.x * angDamp;
    let ay = angvel.y * angDamp;
    let az = angvel.z * angDamp;

    if (isBuoyant && quat) {
      const qx = quat.x ?? 0;
      const qy = quat.y ?? 0;
      const qz = quat.z ?? 0;
      const qw = quat.w ?? 1;
      const upX = 2 * (qx * qy - qw * qz);
      const upY = 1 - 2 * (qx * qx + qz * qz);
      const upZ = 2 * (qy * qz + qw * qx);

      const clampedSx = Math.max(-0.45, Math.min(0.45, slopeX));
      const clampedSz = Math.max(-0.45, Math.min(0.45, slopeZ));
      const invLen = 1.0 / Math.sqrt(clampedSx * clampedSx + 1.0 + clampedSz * clampedSz);
      const nx = -clampedSx * invLen;
      const ny = invLen;
      const nz = -clampedSz * invLen;

      // Cross product: localUp x targetNormal -> righting angular acceleration
      let cx = upY * nz - upZ * ny;
      const cy = upZ * nx - upX * nz;
      const cz = upX * ny - upY * nx;

      // Break inverted upside-down singularity so capsized buoyant objects roll upright
      const alignDot = upX * nx + upY * ny + upZ * nz;
      if (alignDot < -0.94 && cx * cx + cz * cz < 0.01) {
        cx += 0.38;
      }

      const rightingStrength = 6.5 * submergedFraction * dt;
      ax += cx * rightingStrength;
      ay += cy * rightingStrength * 0.25;
      az += cz * rightingStrength;
    }

    nextAngVel = { x: ax, y: ay, z: az };
  }

  return {
    submergedFraction,
    buoyancyAccel: rawBuoyAccel,
    isBuoyant,
    isFloating,
    relSpeed,
    dv: { x: dvx, y: dvy, z: dvz },
    nextAngVel,
    shouldWake: isBuoyant && (rawBuoyAccel > GRAVITY * 1.02 || (waterVx * waterVx + waterVz * waterVz) > 0.0144)
  };
}
