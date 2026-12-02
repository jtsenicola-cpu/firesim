/**
 * Pure 3D Tornado Vortex Physics, Lifecycle, Aerodynamic Drag/Lift, and Structural Wind-Load Solver.
 * Zero Three.js or DOM dependencies so it can be unit-tested in Node.js.
 */

export const TORNADO_DEFAULTS = {
  duration: 18.0,
  spinUpTime: 1.1,
  spinDownTime: 2.8,
  baseCoreRadius: 1.55,
  funnelSpread: 0.22,
  outerRadius: 9.2,
  funnelHeight: 15.0,
  tangentialSpeed: 28.0,
  inflowSpeed: 13.5,
  updraftSpeed: 20.5,
  wanderRadius: 4.2,
  wanderSpeed: 0.55,
  steerSpeed: 7.5
};

const ZERO_WIND = Object.freeze({
  vx: 0, vy: 0, vz: 0, speed: 0, dist: Infinity, normDist: 1, inInfluence: false
});
const ZERO_DAMAGE = Object.freeze({
  damage: 0, windSpeed: 0, inRange: false, windDir: null
});
const ZERO_VEC = Object.freeze({ x: 0, y: 0, z: 0 });
const DEFAULT_HALF_EXTENTS = Object.freeze({ x: 0.25, y: 0.25, z: 0.25 });

function smoothstep(edge0, edge1, x) {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

let nextTornadoId = 1;

/**
 * Creates a new tornado state anchored around a clicked (x, z) world position.
 */
export function createTornado(x, z, options = {}) {
  const seed = options.seed ?? (Math.random() * Math.PI * 2);
  return {
    id: options.id ?? nextTornadoId++,
    anchorX: x,
    anchorZ: z,
    x,
    z,
    vx: 0,
    vz: 0,
    targetX: null,
    targetZ: null,
    age: 0,
    duration: options.duration ?? TORNADO_DEFAULTS.duration,
    spinUpTime: options.spinUpTime ?? TORNADO_DEFAULTS.spinUpTime,
    spinDownTime: options.spinDownTime ?? TORNADO_DEFAULTS.spinDownTime,
    baseCoreRadius: options.baseCoreRadius ?? TORNADO_DEFAULTS.baseCoreRadius,
    funnelSpread: options.funnelSpread ?? TORNADO_DEFAULTS.funnelSpread,
    outerRadius: options.outerRadius ?? TORNADO_DEFAULTS.outerRadius,
    funnelHeight: options.funnelHeight ?? TORNADO_DEFAULTS.funnelHeight,
    tangentialSpeed: options.tangentialSpeed ?? TORNADO_DEFAULTS.tangentialSpeed,
    inflowSpeed: options.inflowSpeed ?? TORNADO_DEFAULTS.inflowSpeed,
    updraftSpeed: options.updraftSpeed ?? TORNADO_DEFAULTS.updraftSpeed,
    wanderRadius: options.wanderRadius ?? TORNADO_DEFAULTS.wanderRadius,
    wanderSpeed: options.wanderSpeed ?? TORNADO_DEFAULTS.wanderSpeed,
    steerSpeed: options.steerSpeed ?? TORNADO_DEFAULTS.steerSpeed,
    spinDir: options.spinDir ?? 1, // +1 = cyclonic CCW
    intensity: 0.05,
    fireIntensity: 0,
    waterIntensity: 0,
    swayPhase: seed,
    seed,
    active: true
  };
}

/**
 * Computes smooth [0..1] vortex intensity across spin-up, sustained fury, and dissipation phases.
 */
export function computeTornadoIntensity(age, duration, spinUpTime = TORNADO_DEFAULTS.spinUpTime, spinDownTime = TORNADO_DEFAULTS.spinDownTime) {
  if (age < 0 || age >= duration) return 0;
  const rampIn = spinUpTime > 0 ? Math.min(1, age / spinUpTime) : 1;
  const remaining = duration - age;
  const rampOut = spinDownTime > 0 ? Math.min(1, remaining / spinDownTime) : 1;
  const smoothIn = rampIn * rampIn * (3 - 2 * rampIn);
  const smoothOut = rampOut * rampOut * (3 - 2 * rampOut);
  return Math.max(0, Math.min(1, Math.min(smoothIn, smoothOut)));
}

/**
 * Advances tornado lifecycle, autonomous erratic roaming around its clicked anchor,
 * or user-steered path while pointer is held down.
 */
export function stepTornado(tornado, dt) {
  if (!tornado || !tornado.active || dt <= 0) return false;
  tornado.age += dt;
  tornado.swayPhase += dt * (2.6 + tornado.intensity * 2.4);
  tornado.intensity = computeTornadoIntensity(
    tornado.age,
    tornado.duration,
    tornado.spinUpTime,
    tornado.spinDownTime
  );

  if (tornado.age >= tornado.duration || tornado.intensity <= 0) {
    tornado.intensity = 0;
    tornado.active = false;
    return false;
  }

  const prevX = tornado.x;
  const prevZ = tornado.z;

  if (tornado.targetX != null && tornado.targetZ != null) {
    const dx = tornado.targetX - tornado.x;
    const dz = tornado.targetZ - tornado.z;
    const distSq = dx * dx + dz * dz;
    if (distSq > 0.0004) {
      const dist = Math.sqrt(distSq);
      const stepDist = Math.min(dist, tornado.steerSpeed * dt);
      tornado.x += (dx / dist) * stepDist;
      tornado.z += (dz / dist) * stepDist;
    }
    tornado.anchorX = tornado.x;
    tornado.anchorZ = tornado.z;
  } else if (tornado.wanderRadius > 0) {
    const t = tornado.age * tornado.wanderSpeed;
    const s = tornado.seed;
    const roamScale = Math.min(1.0, tornado.age / 1.8) * tornado.wanderRadius;
    const desiredX = tornado.anchorX + Math.sin(t * 1.15 + s) * roamScale * 0.85 + Math.cos(t * 2.1 - s) * roamScale * 0.25;
    const desiredZ = tornado.anchorZ + Math.cos(t * 0.92 + s * 1.3) * roamScale * 0.65 + Math.sin(t * 1.75 + s) * roamScale * 0.2;
    const blend = Math.min(1, dt * 1.8);
    tornado.x += (desiredX - tornado.x) * blend;
    tornado.z += (desiredZ - tornado.z) * blend;
  }

  tornado.vx = (tornado.x - prevX) / Math.max(dt, 1e-4);
  tornado.vz = (tornado.z - prevZ) / Math.max(dt, 1e-4);

  tornado.fireIntensity = Math.max(0, (tornado.fireIntensity ?? 0) - dt * 0.45);
  tornado.waterIntensity = Math.max(0, (tornado.waterIntensity ?? 0) - dt * 0.55);

  return true;
}

/**
 * Returns the swayed funnel centerline (x, z) and core radius at a given altitude y.
 */
export function getFunnelCenterAtHeight(tornado, y) {
  const clampedY = Math.max(0, Math.min(tornado.funnelHeight, y));
  const hNorm = clampedY / Math.max(1, tornado.funnelHeight);
  const bend = hNorm * hNorm * 1.35 * (0.4 + 0.6 * tornado.intensity);
  const cx = tornado.x + Math.sin(tornado.swayPhase + hNorm * 2.6) * bend;
  const cz = tornado.z + Math.cos(tornado.swayPhase * 0.85 + hNorm * 2.2) * bend * 0.85;
  const coreRadius = tornado.baseCoreRadius * (0.72 + 0.35 * tornado.intensity) + clampedY * tornado.funnelSpread;
  return { x: cx, z: cz, coreRadius, hNorm };
}

/**
 * Evaluates the 3D Rankine-Burgers-Rott tornado wind velocity vector at world position `pos`.
 */
export function computeTornadoWindAt(tornado, pos) {
  if (!tornado || !tornado.active || tornado.intensity <= 0 || !pos) {
    return ZERO_WIND;
  }

  const y = pos.y > 0 ? pos.y : 0;
  if (y > tornado.funnelHeight + 3.5) {
    return ZERO_WIND;
  }

  const effectiveOuter = tornado.outerRadius + y * tornado.funnelSpread * 0.85;
  // Coarse squared-distance reject before trig in getFunnelCenterAtHeight (max bend <= 1.35m)
  const coarseReach = effectiveOuter + 1.45;
  const cdx = pos.x - tornado.x;
  const cdz = pos.z - tornado.z;
  if (cdx * cdx + cdz * cdz >= coarseReach * coarseReach) {
    return ZERO_WIND;
  }

  const clampedY = y < tornado.funnelHeight ? y : tornado.funnelHeight;
  const hNorm = clampedY / Math.max(1, tornado.funnelHeight);
  const intensity = tornado.intensity;
  const bend = hNorm * hNorm * 1.35 * (0.4 + 0.6 * intensity);
  const cx = tornado.x + Math.sin(tornado.swayPhase + hNorm * 2.6) * bend;
  const cz = tornado.z + Math.cos(tornado.swayPhase * 0.85 + hNorm * 2.2) * bend * 0.85;

  const dx = pos.x - cx;
  const dz = pos.z - cz;
  const rSq = dx * dx + dz * dz;
  if (rSq >= effectiveOuter * effectiveOuter) {
    return ZERO_WIND;
  }

  const r = Math.sqrt(rSq);
  const coreRadius = tornado.baseCoreRadius * (0.72 + 0.35 * intensity) + clampedY * tornado.funnelSpread;
  const rc = coreRadius > 0.45 ? coreRadius : 0.45;
  const normOuter = Math.max(0, 1 - r / effectiveOuter);
  const outerEnvelope = normOuter * normOuter * (3 - 2 * normOuter);

  let rx = 0, rz = 0, tx = 0, tz = 0;
  if (r > 1e-4) {
    const invR = 1.0 / r;
    rx = dx * invR;
    rz = dz * invR;
    tx = -rz * tornado.spinDir;
    tz = rx * tornado.spinDir;
  } else {
    tx = Math.cos(tornado.swayPhase);
    tz = Math.sin(tornado.swayPhase);
  }

  const heightFade = y <= tornado.funnelHeight
    ? 1.0
    : Math.max(0, 1.0 - (y - tornado.funnelHeight) / 3.5);

  // 1. Rankine tangential wind profile
  const tangProfile = r <= rc ? (r / rc) : Math.pow(rc / r, 0.72);
  const vTang = tornado.tangentialSpeed * intensity * tangProfile * outerEnvelope * heightFade;

  // 2. Smooth radial velocity: low-level inflow suction smoothly transitions to upper-level outward ejection
  const eyeBarrier = -0.32 + 1.32 * smoothstep(rc * 0.25, rc * 0.62, r);
  const suctionTerm = -eyeBarrier * (1.0 - Math.min(1.0, hNorm * 1.1));
  const ejectT = Math.max(0, (hNorm - 0.56) / 0.44);
  const ejectTerm = 0.32 + ejectT * 1.15;
  const radialBlend = smoothstep(0.54, 0.70, hNorm);
  const radialSign = suctionTerm * (1.0 - radialBlend) + ejectTerm * radialBlend;

  const radialProfile = r <= rc * 1.15
    ? Math.min(1, r / (rc * 0.65))
    : Math.pow((rc * 1.15) / r, 0.85);
  const vRadial = tornado.inflowSpeed * intensity * radialSign * radialProfile * outerEnvelope * heightFade;

  // 3. Vertical eyewall updraft (thermally boosted into firenado when ingesting active fires)
  const eyewallDist = Math.abs(r - rc * 0.72) / (rc * 1.25);
  const updraftRadial = Math.exp(-eyewallDist * eyewallDist * 1.15);
  const updraftHeight = Math.max(0, 1.0 - Math.pow(hNorm, 1.65));
  const fireThermalBoost = 1.0 + Math.min(0.45, (tornado.fireIntensity ?? 0) * 0.45);
  const vUp = tornado.updraftSpeed * intensity * fireThermalBoost * updraftRadial * updraftHeight * outerEnvelope * heightFade;

  // Include translational storm motion asymmetry (stronger winds on advancing right-front flank)
  const transScale = 0.35 * outerEnvelope * heightFade;
  const vx = rx * vRadial + tx * vTang + (tornado.vx ?? 0) * transScale;
  const vz = rz * vRadial + tz * vTang + (tornado.vz ?? 0) * transScale;
  const vy = vUp;
  const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);

  return {
    vx,
    vy,
    vz,
    speed,
    dist: r,
    normDist: r / effectiveOuter,
    inInfluence: true
  };
}

/**
 * Computes aerodynamic drag + Bernoulli lift impulse and swirling torque for a dynamic rigid body.
 */
export function computeTornadoBodyForce({
  tornado,
  pos,
  vel = ZERO_VEC,
  mass = 1.0,
  density = 1.2,
  halfExtents = DEFAULT_HALF_EXTENTS,
  dt = 1 / 60
}) {
  const wind = computeTornadoWindAt(tornado, pos);
  if (!wind.inInfluence || wind.speed < 0.05) return null;

  const safeMass = mass > 0.08 ? mass : 0.08;
  const safeDensity = density > 0.18 ? density : 0.18;

  const area = Math.max(
    0.08,
    Math.min(4.5, 4 * (halfExtents.x * halfExtents.y + halfExtents.y * halfExtents.z + halfExtents.x * halfExtents.z) * 0.38)
  );
  const aeroMobility = Math.min(2.6, Math.max(0.32, (1.35 / Math.pow(safeDensity, 0.65)) * Math.pow(area, 0.22)));

  const relVx = wind.vx - (vel.x ?? 0);
  const relVy = wind.vy - (vel.y ?? 0);
  const relVz = wind.vz - (vel.z ?? 0);

  const relSpeed = Math.sqrt(relVx * relVx + relVy * relVy + relVz * relVz);
  const dragGain = Math.min(9.5, (1.85 + relSpeed * 0.14) * aeroMobility);

  let ax = relVx * dragGain;
  let ay = relVy * dragGain;
  let az = relVz * dragGain;

  if (wind.normDist < 0.55 && (pos.y ?? 0) < tornado.funnelHeight * 0.72) {
    const coreProx = 1.0 - wind.normDist / 0.55;
    ay += (10.5 + 11.5 * coreProx) * tornado.intensity * Math.min(1.6, aeroMobility);
  }

  const maxAccel = 28.0 + Math.min(54.0, 22.0 * aeroMobility);
  const aMagSq = ax * ax + ay * ay + az * az;
  if (aMagSq > maxAccel * maxAccel) {
    const scale = maxAccel / Math.sqrt(aMagSq);
    ax *= scale;
    ay *= scale;
    az *= scale;
  }

  const torqueStrength = Math.min(12.0, wind.speed * 0.16 * tornado.intensity) * safeMass * dt;
  const lever = Math.max(0.12, Math.min(0.65, (halfExtents.x + halfExtents.y + halfExtents.z) / 3));

  return {
    impulse: {
      x: ax * safeMass * dt,
      y: ay * safeMass * dt,
      z: az * safeMass * dt
    },
    dv: {
      x: ax * dt,
      y: ay * dt,
      z: az * dt
    },
    torqueImpulse: {
      x: (relVz * 0.08 + Math.sin(tornado.swayPhase + pos.y) * 0.9) * torqueStrength * lever,
      y: tornado.spinDir * (1.2 + (1 - wind.normDist)) * torqueStrength * lever,
      z: (-relVx * 0.08 + Math.cos(tornado.swayPhase + pos.x) * 0.9) * torqueStrength * lever
    },
    wind
  };
}

/**
 * Computes wind-load structural damage rate and barometric window blowout for a building block.
 * Blends dynamic wind pressure (v^2, peaking in the eyewall) with core barometric suction.
 */
export function computeTornadoStructuralDamage({ tornado, block, dt }) {
  if (!tornado || !tornado.active || tornado.intensity <= 0 || !block || block.destroyed || dt <= 0) {
    return ZERO_DAMAGE;
  }
  const pos = block.origPos ?? block.mesh?.position;
  if (!pos) return ZERO_DAMAGE;

  const wind = computeTornadoWindAt(tornado, pos);
  if (!wind.inInfluence) {
    return ZERO_DAMAGE;
  }

  const coreFactor = Math.max(0, 1.0 - wind.normDist / 0.72);
  if (coreFactor <= 0) {
    return ZERO_DAMAGE;
  }

  let typeMult = 1.0;
  if (block.isRoof) {
    typeMult = 2.45;
  } else if (block.isSlab) {
    typeMult = 0.78 + (block.floor ?? 0) * 0.22;
  } else if (block.isLoadBearing) {
    typeMult = 1.05 + (block.floor ?? 0) * 0.28;
  }

  // Blend eyewall dynamic wind pressure (v^2) with barometric core suction
  const refSpeed = Math.max(12.0, tornado.tangentialSpeed * 0.85);
  const dynSpeedNorm = Math.min(1.4, wind.speed / refSpeed);
  const barometricPressure = coreFactor * coreFactor;
  const windPressure = dynSpeedNorm * dynSpeedNorm * coreFactor;
  const pressure = (barometricPressure * 0.42 + windPressure * 0.68) * tornado.intensity;
  const damage = Math.min(0.65, pressure * 0.96 * typeMult * dt);

  const spd = wind.speed > 1e-4 ? wind.speed : 1e-4;
  return {
    damage,
    windSpeed: wind.speed,
    inRange: true,
    windDir: {
      x: wind.vx / spd,
      y: Math.max(0.35, wind.vy / spd),
      z: wind.vz / spd
    }
  };
}

/**
 * Checks whether barometric pressure drop + wind shear from a tornado shatters an intact window.
 */
export function shouldTornadoShatterWindow(tornado, winPos) {
  if (!tornado || !tornado.active || tornado.intensity < 0.2 || !winPos) return false;
  const shatterRad = tornado.outerRadius * (0.58 + 0.16 * tornado.intensity);
  const coarse = shatterRad + 1.45;
  const cdx = winPos.x - tornado.x;
  const cdz = winPos.z - tornado.z;
  if (cdx * cdx + cdz * cdz >= coarse * coarse) return false;

  const center = getFunnelCenterAtHeight(tornado, winPos.y ?? 1.5);
  const dx = winPos.x - center.x;
  const dz = winPos.z - center.z;
  return dx * dx + dz * dz < shatterRad * shatterRad;
}
