/**
 * Pure rigid-body material contact presets and collision impact impulse detection
 * (zero Three.js, Rapier, or DOM dependencies so it can be unit-tested in Node.js).
 */

export const MATERIAL_PHYSICS = {
  masonry: { friction: 0.86, restitution: 0.08, linearDamping: 0.05, angularDamping: 0.08 },
  plaster_masonry: { friction: 0.86, restitution: 0.08, linearDamping: 0.05, angularDamping: 0.08 },
  concrete: { friction: 0.88, restitution: 0.07, linearDamping: 0.05, angularDamping: 0.08 },
  concrete_roof: { friction: 0.88, restitution: 0.07, linearDamping: 0.05, angularDamping: 0.08 },
  wood: { friction: 0.64, restitution: 0.16, linearDamping: 0.06, angularDamping: 0.09 },
  timber_slab: { friction: 0.66, restitution: 0.14, linearDamping: 0.06, angularDamping: 0.09 },
  charred_wood: { friction: 0.72, restitution: 0.08, linearDamping: 0.08, angularDamping: 0.12 },
  cardboard: { friction: 0.76, restitution: 0.06, linearDamping: 0.12, angularDamping: 0.16 },
  ceramic: { friction: 0.52, restitution: 0.22, linearDamping: 0.05, angularDamping: 0.07 },
  electronics: { friction: 0.54, restitution: 0.18, linearDamping: 0.05, angularDamping: 0.07 },
  metal: { friction: 0.48, restitution: 0.24, linearDamping: 0.04, angularDamping: 0.06 },
  glass: { friction: 0.36, restitution: 0.28, linearDamping: 0.05, angularDamping: 0.07 },
  plastic: { friction: 0.56, restitution: 0.24, linearDamping: 0.07, angularDamping: 0.10 },
  fabric: { friction: 0.82, restitution: 0.05, linearDamping: 0.10, angularDamping: 0.14 },
  default: { friction: 0.74, restitution: 0.14, linearDamping: 0.06, angularDamping: 0.09 }
};

/**
 * Computes collision impulse magnitude and kinetic energy loss from pre/post-step
 * velocities minus expected gravity/external acceleration.
 * Returns null if the velocity change is below the impact threshold.
 */
export function detectBodyImpact({
  prevVel,
  currVel,
  expectedDvX = 0,
  expectedDvY = 0,
  expectedDvZ = 0,
  mass = 1.0,
  minDeltaSpeed = 1.65
}) {
  if (!prevVel || !currVel) return null;
  const dvx = currVel.x - (prevVel.x + expectedDvX);
  const dvy = currVel.y - (prevVel.y + expectedDvY);
  const dvz = currVel.z - (prevVel.z + expectedDvZ);
  const dvSq = dvx * dvx + dvy * dvy + dvz * dvz;
  if (dvSq < minDeltaSpeed * minDeltaSpeed) return null;

  const deltaSpeed = Math.sqrt(dvSq);
  const downwardStop = Math.max(0, -prevVel.y - Math.max(0, -currVel.y));
  const safeMass = mass > 0.05 ? mass : 0.05;

  // Compute physical kinetic energy change (fallback to impulse energy for upward/rebound hits)
  const preSpeedSq = prevVel.x * prevVel.x + prevVel.y * prevVel.y + prevVel.z * prevVel.z;
  const postSpeedSq = currVel.x * currVel.x + currVel.y * currVel.y + currVel.z * currVel.z;
  const keLoss = 0.5 * safeMass * Math.max(0, preSpeedSq - postSpeedSq);
  const energy = Math.max(keLoss, 0.25 * safeMass * dvSq);

  return {
    deltaSpeed,
    downwardStop,
    dv: { x: dvx, y: dvy, z: dvz },
    impulse: deltaSpeed * safeMass,
    energy
  };
}
