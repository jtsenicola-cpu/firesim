/**
 * Pure Archimedes buoyancy, hydrodynamic drag, current advection, waterlogging,
 * and righting stability calculations (no Three.js, Rapier, or DOM dependencies).
 *
 * Specific gravity convention:
 *   WATER_DENSITY = 1.0  (1000 kg/m^3)
 *   density < 1.0  -> light object, floats at equilibrium submerged fraction = density / WATER_DENSITY
 *   density >= 1.0 -> heavy object, sinks with reduced apparent weight and water drag
 */

export const WATER_DENSITY = 1.0;
export const GRAVITY = 9.81;

/**
 * Computes effective density taking porous water absorption (waterlogging) into account.
 * Porous materials like cardboard or fabric become heavier when saturated, riding lower in water.
 */
export function computeEffectiveDensity(baseDensity = 1.2, wetness = 0, absorbency = 0) {
  const safeBase = Math.max(0.12, baseDensity);
  if (wetness <= 0 || absorbency <= 0) return safeBase;
  const w = Math.max(0, Math.min(1, wetness));
  const abs = Math.max(0, Math.min(0.65, absorbency));
  // Saturated porous objects approach water density from below without exceeding realistic soggy weight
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

  // World Y components of the 3 rotated local basis vectors (row 1 of rotation matrix)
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
 * produced by Archimedes buoyancy, hydrodynamic drag, water current advection,
 * and righting stability over timestep dt.
 *
 * Returns null if the body is not meaningfully interacting with water.
 */
export function computeBuoyancyStep({
  y,
  halfH,
  density = 1.2,
  wetness = 0,
  absorbency = 0,
  linvel = { x: 0, y: 0, z: 0 },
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

  const effHalfH = Math.max(0.02, halfH);
  const fullH = Math.max(0.05, effHalfH * 2);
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

  const submergedFraction = Math.min(1.0, submerged / fullH);
  const buoyancyRatio = WATER_DENSITY / safeDensity;

  // Upward Archimedes acceleration (capped smoothly so ultra-light objects stay numerically stable)
  const rawBuoyAccel = Math.min(GRAVITY * 4.5, buoyancyRatio * GRAVITY) * submergedFraction;
  const isFloating = isBuoyant && rawBuoyAccel > GRAVITY * 0.92;

  // Natural frequency of vertical bobbing around equilibrium: omega0 = sqrt(g / (rho * H))
  // Scale vertical drag to ~0.75 critical damping so floating objects bob briefly then settle cleanly.
  const omega0 = Math.sqrt(GRAVITY / Math.max(0.04, safeDensity * fullH));
  const vertDragRate = (isBuoyant ? Math.min(18.0, 1.45 * omega0) : 3.2) * submergedFraction;
  const horizDragRate = (isBuoyant ? 2.8 : 1.6) * submergedFraction;

  // Exponential damping factors guarantee unconditional stability for any dt
  const vertDampFactor = 1.0 - Math.exp(-vertDragRate * dt);
  const horizDampFactor = 1.0 - Math.exp(-horizDragRate * dt);

  // Horizontal current advection pushes submerged bodies toward the water's horizontal velocity
  const currentCoupling = isBuoyant ? 1.0 : 0.35;
  const targetVx = waterVx * currentCoupling;
  const targetVz = waterVz * currentCoupling;

  const dvx = (targetVx - linvel.x) * horizDampFactor;
  const dvz = (targetVz - linvel.z) * horizDampFactor;
  const dvy = rawBuoyAccel * dt - linvel.y * vertDampFactor;

  // Relative motion speed through water (used for two-way wake coupling)
  const relSpeed = Math.hypot(linvel.x - waterVx, linvel.y * 0.8, linvel.z - waterVz);

  // Angular damping + gentle self-righting torque aligned with wave surface normal
  let nextAngVel = null;
  if (angvel) {
    const angDamp = Math.exp(-(isBuoyant ? 4.8 : 2.6) * submergedFraction * dt);
    let ax = angvel.x * angDamp;
    let ay = angvel.y * angDamp;
    let az = angvel.z * angDamp;

    if (isBuoyant && quat) {
      const up = computeLocalUp(quat);
      // Target surface normal from shallow-water wave gradient (clamped to avoid extreme flips)
      const clampedSx = Math.max(-0.45, Math.min(0.45, slopeX));
      const clampedSz = Math.max(-0.45, Math.min(0.45, slopeZ));
      const invLen = 1.0 / Math.hypot(-clampedSx, 1.0, -clampedSz);
      const nx = -clampedSx * invLen;
      const ny = invLen;
      const nz = -clampedSz * invLen;

      // Cross product: localUp x targetNormal -> righting angular acceleration
      const cx = up.y * nz - up.z * ny;
      const cy = up.z * nx - up.x * nz;
      const cz = up.x * ny - up.y * nx;

      // Strength peaks when partially submerged (straddling the waterline)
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
    shouldWake: isBuoyant && (rawBuoyAccel > GRAVITY * 1.02 || Math.hypot(waterVx, waterVz) > 0.12)
  };
}
