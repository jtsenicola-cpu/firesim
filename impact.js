/**
 * Pure rigid-body material contact presets and collision impact impulse detection
 * (zero Three.js, Rapier, or DOM dependencies so it can be unit-tested in Node.js).
 */

export const MATERIAL_PHYSICS = {
  masonry: { friction: 0.86, restitution: 0.08, linearDamping: 0.05, angularDamping: 0.08 },
  wood: { friction: 0.64, restitution: 0.16, linearDamping: 0.06, angularDamping: 0.09 },
  metal: { friction: 0.48, restitution: 0.24, linearDamping: 0.04, angularDamping: 0.06 },
  glass: { friction: 0.36, restitution: 0.28, linearDamping: 0.05, angularDamping: 0.07 },
  fabric: { friction: 0.82, restitution: 0.05, linearDamping: 0.10, angularDamping: 0.14 },
  default: { friction: 0.74, restitution: 0.14, linearDamping: 0.06, angularDamping: 0.09 }
};

/**
 * Computes collision impulse magnitude and kinetic energy loss from pre/post-step
 * velocities minus expected gravity/buoyancy acceleration.
 * Returns null if the velocity change is below the impact threshold.
 */
export function detectBodyImpact({
  prevVel,
  currVel,
  expectedDvY = 0,
  mass = 1.0,
  minDeltaSpeed = 1.65
}) {
  if (!prevVel || !currVel) return null;
  const dvx = currVel.x - prevVel.x;
  const dvy = currVel.y - (prevVel.y + expectedDvY);
  const dvz = currVel.z - prevVel.z;
  const deltaSpeed = Math.hypot(dvx, dvy, dvz);
  if (deltaSpeed < minDeltaSpeed) return null;
  const downwardStop = Math.max(0, -prevVel.y - Math.max(0, -currVel.y));
  const safeMass = Math.max(0.05, mass);
  return {
    deltaSpeed,
    downwardStop,
    dv: { x: dvx, y: dvy, z: dvz },
    impulse: deltaSpeed * safeMass,
    energy: 0.5 * safeMass * deltaSpeed * deltaSpeed
  };
}
