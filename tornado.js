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
    // User is actively steering the twister toward a hovered location
    const dx = tornado.targetX - tornado.x;
    const dz = tornado.targetZ - tornado.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.02) {
      const stepDist = Math.min(dist, tornado.steerSpeed * dt);
      tornado.x += (dx / dist) * stepDist;
      tornado.z += (dz / dist) * stepDist;
    }
    // Update anchor to follow steered path so release orbits around the latest position
    tornado.anchorX = tornado.x;
    tornado.anchorZ = tornado.z;
  } else if (tornado.wanderRadius > 0) {
    // Organic Lissajous-like erratic storm track around the clicked location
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

  // Decay ingested fire & water signatures naturally unless replenished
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
 * Combines:
 * - Cyclonic tangential swirl (peaking at coreRadius)
 * - Strong low-level radial inflow suction (pulling debris/walls inward)
 * - Upper-funnel radial outflow ejection (flinging lifted debris outward)
 * - Powerful eyewall vertical updraft
 */
export function computeTornadoWindAt(tornado, pos) {
  if (!tornado || !tornado.active || tornado.intensity <= 0 || !pos) {
    return { vx: 0, vy: 0, vz: 0, speed: 0, dist: Infinity, normDist: 1, inInfluence: false };
  }

  const y = Math.max(0, pos.y ?? 0);
  if (y > tornado.funnelHeight + 3.5) {
    return { vx: 0, vy: 0, vz: 0, speed: 0, dist: Infinity, normDist: 1, inInfluence: false };
  }

  const center = getFunnelCenterAtHeight(tornado, y);
  const dx = pos.x - center.x;
  const dz = pos.z - center.z;
  const r = Math.hypot(dx, dz);
  const effectiveOuter = tornado.outerRadius + y * tornado.funnelSpread * 0.85;

  if (r >= effectiveOuter) {
    return { vx: 0, vy: 0, vz: 0, speed: 0, dist: r, normDist: 1, inInfluence: false };
  }

  const intensity = tornado.intensity;
  const rc = Math.max(0.45, center.coreRadius);
  const normOuter = Math.max(0, 1 - r / effectiveOuter);
  const outerEnvelope = normOuter * normOuter * (3 - 2 * normOuter);

  // Unit radial (outward) and tangential (CCW cyclonic when spinDir = +1) vectors
  let rx = 0;
  let rz = 0;
  let tx = 0;
  let tz = 0;
  if (r > 1e-4) {
    rx = dx / r;
    rz = dz / r;
    tx = -rz * tornado.spinDir;
    tz = rx * tornado.spinDir;
  } else {
    // At exact centerline, give a small deterministic swirl direction so objects don't stall
    tx = Math.cos(tornado.swayPhase);
    tz = Math.sin(tornado.swayPhase);
  }

  // Height fade at top of funnel
  const heightFade = y <= tornado.funnelHeight
    ? 1.0
    : Math.max(0, 1.0 - (y - tornado.funnelHeight) / 3.5);

  // 1. Rankine tangential wind profile: solid-body rotation inside core, smooth decay outside
  const tangProfile = r <= rc
    ? (r / rc)
    : Math.pow(rc / r, 0.72);
  const vTang = tornado.tangentialSpeed * intensity * tangProfile * outerEnvelope * heightFade;

  // 2. Radial velocity: strong inward suction below 65% height, outward centrifugal ejection near top
  const hNorm = center.hNorm;
  let radialSign;
  if (hNorm < 0.62) {
    // Low/mid altitude suction toward eyewall (strongest outside inner eye)
    const eyeBarrier = r < rc * 0.45 ? -0.35 : 1.0;
    radialSign = -eyeBarrier * (1.0 - hNorm * 0.75);
  } else {
    // High altitude outflow flings debris dramatically across the neighborhood
    const ejectT = (hNorm - 0.62) / 0.38;
    radialSign = 0.25 + ejectT * 1.15;
  }
  const radialProfile = r <= rc * 1.15
    ? Math.min(1, r / (rc * 0.65))
    : Math.pow((rc * 1.15) / r, 0.85);
  const vRadial = tornado.inflowSpeed * intensity * radialSign * radialProfile * outerEnvelope * heightFade;

  // 3. Vertical updraft: strongest in the eyewall ring around r ~ 0.5..1.5 * rc, tapering near top
  const eyewallDist = Math.abs(r - rc * 0.72) / (rc * 1.25);
  const updraftRadial = Math.exp(-eyewallDist * eyewallDist * 1.15);
  const updraftHeight = Math.max(0, 1.0 - Math.pow(hNorm, 1.65));
  const vUp = tornado.updraftSpeed * intensity * updraftRadial * updraftHeight * outerEnvelope * heightFade;

  const vx = rx * vRadial + tx * vTang;
  const vz = rz * vRadial + tz * vTang;
  const vy = vUp;
  const speed = Math.hypot(vx, vy, vz);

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
  vel = { x: 0, y: 0, z: 0 },
  mass = 1.0,
  density = 1.2,
  halfExtents = { x: 0.25, y: 0.25, z: 0.25 },
  dt = 1 / 60
}) {
  const wind = computeTornadoWindAt(tornado, pos);
  if (!wind.inInfluence || wind.speed < 0.05) return null;

  const safeMass = Math.max(0.08, mass);
  const safeDensity = Math.max(0.18, density);

  // Cross-sectional area scales aerodynamic catch; lighter/bulkier objects catch wind more violently
  const area = Math.max(
    0.08,
    Math.min(4.5, 4 * (halfExtents.x * halfExtents.y + halfExtents.y * halfExtents.z + halfExtents.x * halfExtents.z) * 0.38)
  );
  // Effective responsiveness inversely related to density so light furniture/wood lifts high,
  // while heavy masonry still gets violently lifted and hurled inside the eyewall.
  const aeroMobility = Math.min(2.6, Math.max(0.32, (1.35 / Math.pow(safeDensity, 0.65)) * Math.pow(area, 0.22)));

  const relVx = wind.vx - (vel.x ?? 0);
  const relVy = wind.vy - (vel.y ?? 0);
  const relVz = wind.vz - (vel.z ?? 0);

  // Quadratic-blended aerodynamic drag acceleration toward local wind velocity
  const relSpeed = Math.hypot(relVx, relVy, relVz);
  const dragGain = Math.min(9.5, (1.85 + relSpeed * 0.14) * aeroMobility);

  let ax = relVx * dragGain;
  let ay = relVy * dragGain;
  let az = relVz * dragGain;

  // Extra Bernoulli suction lift near ground/core so objects break free of gravity dramatically
  if (wind.normDist < 0.55 && (pos.y ?? 0) < tornado.funnelHeight * 0.72) {
    const coreProx = 1.0 - wind.normDist / 0.55;
    ay += (10.5 + 11.5 * coreProx) * tornado.intensity * Math.min(1.6, aeroMobility);
  }

  // Clamp acceleration proportionally to aerodynamic mobility so light objects always accelerate
  // faster than dense masonry even inside the peak eyewall, while preventing solver explosions
  const maxAccel = 28.0 + Math.min(54.0, 22.0 * aeroMobility);
  const aMag = Math.hypot(ax, ay, az);
  if (aMag > maxAccel) {
    const scale = maxAccel / aMag;
    ax *= scale;
    ay *= scale;
    az *= scale;
  }

  // Swirling aerodynamic torque makes tumbling sofas, beams, and masonry spin wildly in the funnel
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
 * Roofs experience the highest Bernoulli uplift; upper walls suffer strong lateral wind shear;
 * ground walls fail rapidly inside the core eyewall to trigger progressive structural collapse.
 */
export function computeTornadoStructuralDamage({ tornado, block, dt }) {
  if (!tornado || !tornado.active || tornado.intensity <= 0 || !block || block.destroyed || dt <= 0) {
    return { damage: 0, windSpeed: 0, inRange: false, windDir: null };
  }
  const pos = block.origPos ?? block.mesh?.position;
  if (!pos) return { damage: 0, windSpeed: 0, inRange: false, windDir: null };

  const wind = computeTornadoWindAt(tornado, pos);
  if (!wind.inInfluence) {
    return { damage: 0, windSpeed: 0, inRange: false, windDir: null };
  }

  // Only high winds near the vortex core tear structures apart
  const coreFactor = Math.max(0, 1.0 - wind.normDist / 0.72);
  if (coreFactor <= 0) {
    return { damage: 0, windSpeed: wind.speed, inRange: false, windDir: null };
  }

  // Height & element multipliers: roofs rip off first, upper stories next, floor slabs shear inside core
  let typeMult = 1.0;
  if (block.isRoof) {
    typeMult = 2.45;
  } else if (block.isSlab) {
    typeMult = 0.78 + (block.floor ?? 0) * 0.22;
  } else if (block.isLoadBearing) {
    typeMult = 1.05 + (block.floor ?? 0) * 0.28;
  }

  // Nonlinear wind-pressure load (wind pressure scales ~ v^2)
  const pressure = coreFactor * coreFactor * tornado.intensity;
  const damage = Math.min(0.65, pressure * 0.92 * typeMult * dt);

  const spd = Math.max(1e-4, wind.speed);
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
  const center = getFunnelCenterAtHeight(tornado, winPos.y ?? 1.5);
  const dist = Math.hypot(winPos.x - center.x, winPos.z - center.z);
  return dist < tornado.outerRadius * (0.58 + 0.16 * tornado.intensity);
}
