/**
 * Pure 3D Natural Disaster Physics & Lifecycle Solvers:
 * - Flash Flood (surging bore wave, hydrodynamic drag/buoyancy, directional lower/mid-story loading)
 * - Earthquake (multi-phase P-wave/S-wave/coda radial seismic spectrum, grounded shaking, directional wall shear)
 * - Meteor Strike (diagonal atmospheric entry, hypervelocity crater & blast overpressure, shockwave impulse)
 *
 * Zero Three.js or DOM dependencies so every equation can be unit-tested deterministically in Node.js.
 */

export const FLASH_FLOOD_DEFAULTS = {
  duration: 18.0,
  surgeTime: 4.0,
  recedeTime: 4.8,
  startX: -15.0,
  endX: 48.0,
  peakDepth: 2.35,
  boreCrestHeight: 1.0,
  flowSpeed: 10.5,
  direction: 1, // +1 sweeps left -> right across H1..H4
  minZ: -16.0,
  maxZ: 16.0,
  groundY: -0.18
};

export const EARTHQUAKE_DEFAULTS = {
  duration: 13.5,
  magnitude: 7.8,
  pWaveEnd: 1.35,
  sWavePeak: 3.3,
  mainshockEnd: 8.5,
  peakAccel: 14.8,
  waveSpeed: 18.0,
  epicenterX: 15.9,
  epicenterZ: 0.0
};

export const METEOR_DEFAULTS = {
  startHeight: 46.0,
  entrySpeed: 54.0,
  offsetX: -15.0,
  offsetZ: -11.5,
  coreRadius: 0.92,
  craterRadius: 3.55,
  blastRadius: 11.0,
  shockwaveDuration: 1.65,
  blastStrength: 18.5
};

const ZERO_FLOOD_SURFACE = Object.freeze({
  depth: 0, surfaceY: FLASH_FLOOD_DEFAULTS.groundY, crestFactor: 0, vx: 0, vz: 0, active: false
});
const ZERO_FLOOD_DAMAGE = Object.freeze({ damage: 0, inRange: false, pushDir: null });
const ZERO_QUAKE_ACCEL = Object.freeze({
  ax: 0, ay: 0, az: 0, dispX: 0, dispY: 0, dispZ: 0, accelMag: 0, intensity: 0
});
const ZERO_QUAKE_DAMAGE = Object.freeze({ damage: 0, shearMag: 0, inRange: false });
const ZERO_METEOR_DAMAGE = Object.freeze({ damage: 0, inRange: false, dist: Infinity, blastDir: null });
const ZERO_VEC = Object.freeze({ x: 0, y: 0, z: 0 });
const DEFAULT_HALF_EXTENTS = Object.freeze({ x: 0.25, y: 0.25, z: 0.25 });

let nextDisasterId = 1;

function smoothstep(edge0, edge1, x) {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// ============================================================================
// 1. FLASH FLOOD
// ============================================================================

export function createFlashFlood(options = {}) {
  const dir = options.direction ?? FLASH_FLOOD_DEFAULTS.direction;
  const startX = options.startX ?? (dir >= 0 ? FLASH_FLOOD_DEFAULTS.startX : FLASH_FLOOD_DEFAULTS.endX);
  const endX = options.endX ?? (dir >= 0 ? FLASH_FLOOD_DEFAULTS.endX : FLASH_FLOOD_DEFAULTS.startX);
  return {
    id: options.id ?? nextDisasterId++,
    age: 0,
    duration: options.duration ?? FLASH_FLOOD_DEFAULTS.duration,
    surgeTime: options.surgeTime ?? FLASH_FLOOD_DEFAULTS.surgeTime,
    recedeTime: options.recedeTime ?? FLASH_FLOOD_DEFAULTS.recedeTime,
    startX,
    endX,
    waveFrontX: startX,
    peakDepth: options.peakDepth ?? FLASH_FLOOD_DEFAULTS.peakDepth,
    boreCrestHeight: options.boreCrestHeight ?? FLASH_FLOOD_DEFAULTS.boreCrestHeight,
    flowSpeed: options.flowSpeed ?? FLASH_FLOOD_DEFAULTS.flowSpeed,
    direction: dir >= 0 ? 1 : -1,
    minZ: options.minZ ?? FLASH_FLOOD_DEFAULTS.minZ,
    maxZ: options.maxZ ?? FLASH_FLOOD_DEFAULTS.maxZ,
    groundY: options.groundY ?? FLASH_FLOOD_DEFAULTS.groundY,
    surgeCount: 1,
    intensity: 0.08,
    phase: 'surge',
    active: true
  };
}

/**
 * Boosts an active flash flood with a fresh secondary bore surge if re-triggered.
 */
export function boostFlashFlood(flood) {
  if (!flood || !flood.active) return createFlashFlood();
  flood.surgeCount = Math.min(4, (flood.surgeCount ?? 1) + 1);
  flood.peakDepth = Math.min(3.15, flood.peakDepth + 0.35);
  flood.duration = Math.max(flood.duration, flood.age + 11.5);
  flood.waveFrontX = flood.startX;
  flood.phase = 'surge';
  return flood;
}

export function stepFlashFlood(flood, dt) {
  if (!flood || !flood.active || dt <= 0) return false;
  flood.age += dt;
  if (flood.age >= flood.duration) {
    flood.intensity = 0;
    flood.active = false;
    flood.phase = 'ended';
    return false;
  }

  const remaining = flood.duration - flood.age;
  const rampIn = smoothstep(0, 1.0, flood.age);
  const rampOut = smoothstep(0, flood.recedeTime, remaining);
  flood.intensity = Math.max(0, Math.min(1, Math.min(rampIn, rampOut)));

  const span = Math.abs(flood.endX - flood.startX);
  const boreSpeed = span / Math.max(0.5, flood.surgeTime);
  flood.waveFrontX += flood.direction * boreSpeed * dt;
  if (flood.direction > 0) {
    flood.waveFrontX = Math.min(flood.endX + 12.0, flood.waveFrontX);
  } else {
    flood.waveFrontX = Math.max(flood.endX - 12.0, flood.waveFrontX);
  }

  if (remaining <= flood.recedeTime) {
    flood.phase = 'recede';
  } else if (
    (flood.direction > 0 && flood.waveFrontX < flood.endX) ||
    (flood.direction < 0 && flood.waveFrontX > flood.endX)
  ) {
    flood.phase = 'surge';
  } else {
    flood.phase = 'peak';
  }

  return true;
}

/**
 * Evaluates local flash-flood depth, surface elevation, bore crest factor, and horizontal flow velocity at (x, z).
 */
export function computeFloodSurfaceAt(flood, x, z) {
  if (!flood || !flood.active || flood.intensity <= 0.005) {
    return ZERO_FLOOD_SURFACE;
  }

  const zMargin = 3.5;
  if (z < flood.minZ - zMargin || z > flood.maxZ + zMargin) {
    return ZERO_FLOOD_SURFACE;
  }

  const behindFront = (flood.waveFrontX - x) * flood.direction;
  if (behindFront < -2.6) {
    return ZERO_FLOOD_SURFACE;
  }

  const frontEnvelope = smoothstep(-2.4, 2.2, behindFront);
  const zEdge =
    smoothstep(flood.minZ - zMargin, flood.minZ + 1.5, z) *
    (1.0 - smoothstep(flood.maxZ - 1.5, flood.maxZ + zMargin, z));

  const crestDist = (behindFront - 1.4) / 3.0;
  const crestFactor = Math.exp(-crestDist * crestDist) * frontEnvelope * zEdge * flood.intensity;

  const surgeWave =
    0.16 * Math.sin(x * 0.42 - flood.age * 4.4 * flood.direction + z * 0.18) +
    0.09 * Math.cos(x * 0.85 - flood.age * 6.8 * flood.direction - z * 0.36);

  const rawDepth =
    (flood.peakDepth * frontEnvelope * flood.intensity + flood.boreCrestHeight * crestFactor + surgeWave * frontEnvelope * flood.intensity) *
    zEdge;
  const depth = rawDepth > 0 ? rawDepth : 0;

  if (depth <= 0.01) {
    return ZERO_FLOOD_SURFACE;
  }

  const speedScale = flood.phase === 'recede' ? 0.55 : 1.0;
  const vx = flood.direction * flood.flowSpeed * flood.intensity * speedScale * (0.72 + 0.55 * crestFactor) * zEdge;
  const vz = Math.sin(x * 0.35 + flood.age * 3.2 + z * 0.5) * 1.45 * flood.intensity * zEdge;

  return {
    depth,
    surfaceY: flood.groundY + depth,
    crestFactor,
    vx,
    vz,
    active: true
  };
}

/**
 * Computes hydrodynamic surge drag, buoyant lift, and churning torque on a dynamic rigid body
 * submerged in the outdoor/ground-level flash flood sheet.
 */
export function computeFloodBodyForce({
  flood,
  pos,
  vel = ZERO_VEC,
  mass = 1.0,
  density = 1.2,
  halfExtents = DEFAULT_HALF_EXTENTS,
  dt = 1 / 60
}) {
  if (!flood || !flood.active || flood.intensity <= 0.01 || !pos) return null;
  const surf = computeFloodSurfaceAt(flood, pos.x, pos.z);
  if (!surf.active || surf.depth <= 0.03) return null;

  const halfH = Math.max(0.04, halfExtents.y ?? 0.2);
  const bottomY = pos.y - halfH;
  if (bottomY >= surf.surfaceY) return null;

  const submergence = Math.max(0, Math.min(1, (surf.surfaceY - bottomY) / (2 * halfH)));
  const safeMass = mass > 0.08 ? mass : 0.08;
  const safeDensity = density > 0.2 ? density : 0.2;

  const relVx = surf.vx - (vel.x ?? 0);
  const relVz = surf.vz - (vel.z ?? 0);
  const mobility = Math.min(2.2, Math.max(0.32, 1.15 / Math.pow(safeDensity, 0.55)));
  const dragGain = Math.min(7.5, (2.4 + surf.crestFactor * 2.8) * submergence * mobility);

  let ax = relVx * dragGain;
  let az = relVz * dragGain;

  // Unconditionally stable exponential vertical damping + Archimedes uplift
  const buoyRatio = 1.0 / safeDensity;
  const vertDamp = (1.0 - Math.exp(-3.8 * submergence * dt)) / Math.max(dt, 1e-4);
  let ay = (buoyRatio * 9.81 * submergence - (vel.y ?? 0) * vertDamp) + surf.crestFactor * 4.2 * mobility;

  const maxAccel = 34.0;
  const aMagSq = ax * ax + ay * ay + az * az;
  if (aMagSq > maxAccel * maxAccel) {
    const s = maxAccel / Math.sqrt(aMagSq);
    ax *= s;
    ay *= s;
    az *= s;
  }

  const lever = Math.max(0.1, Math.min(0.55, (halfExtents.x + halfExtents.y + halfExtents.z) / 3));
  const relHoriz = Math.sqrt(relVx * relVx + relVz * relVz);
  const spinMag = Math.min(8.0, relHoriz * 0.25 * submergence) * safeMass * dt * lever;

  return {
    impulse: { x: ax * safeMass * dt, y: ay * safeMass * dt, z: az * safeMass * dt },
    dv: { x: ax * dt, y: ay * dt, z: az * dt },
    torqueImpulse: {
      x: -relVz * 0.14 * spinMag,
      y: Math.sin(flood.age * 5.0 + pos.x) * 0.8 * spinMag,
      z: -relVx * 0.22 * spinMag
    },
    submergence,
    surf
  };
}

/**
 * Hydrodynamic bore-impact and scouring load on submerged walls during a flash flood.
 * Damages Floor 0 walls normally and reaches Floor 1 walls if a boosted flood crest rises above 2.8m.
 */
export function computeFloodStructuralDamage({ flood, block, dt }) {
  if (!flood || !flood.active || flood.intensity <= 0.05 || !block || block.destroyed || dt <= 0) {
    return ZERO_FLOOD_DAMAGE;
  }
  const floor = block.floor ?? 0;
  if (floor > 1 || block.isRoof) {
    return ZERO_FLOOD_DAMAGE;
  }
  const pos = block.origPos ?? block.mesh?.position;
  if (!pos) return ZERO_FLOOD_DAMAGE;

  const surf = computeFloodSurfaceAt(flood, pos.x, pos.z);
  const floorBaseY = floor * 2.8;
  const depthOnFloor = surf.surfaceY - floorBaseY;
  if (!surf.active || (floor === 0 && surf.depth < 0.75) || (floor === 1 && depthOnFloor < 0.35)) {
    return ZERO_FLOOD_DAMAGE;
  }

  // Upstream wall facing the oncoming bore takes maximum ramming pressure; downstream wall takes less
  const upstreamSide = flood.direction >= 0 ? 'left' : 'right';
  const downstreamSide = flood.direction >= 0 ? 'right' : 'left';
  let orientationMult = 0.75;
  if (block.wallSide === upstreamSide) {
    orientationMult = 1.55;
  } else if (block.wallSide === downstreamSide) {
    orientationMult = 1.25;
  } else if (block.wallSide === 'front' || block.wallSide === 'back') {
    orientationMult = 0.95;
  }

  const effDepth = floor === 0 ? surf.depth : depthOnFloor;
  const depthFactor = Math.min(1.5, Math.max(0.15, (effDepth - 0.35) / 1.8));
  const crestBoost = 1.0 + surf.crestFactor * 2.4;
  const weaknessAmplifier = 1.0 + (1.0 - (block.integrity ?? 1.0)) * 0.7;
  const floorMult = floor === 0 ? 1.0 : 0.72;
  const damage = Math.min(0.42, 0.135 * depthFactor * crestBoost * orientationMult * weaknessAmplifier * floorMult * flood.intensity * dt);

  return {
    damage,
    inRange: damage > 0,
    pushDir: { x: flood.direction * 0.92, y: 0.22, z: 0.15 * Math.sin(pos.x) }
  };
}

export function shouldFloodShatterWindow(flood, winPos) {
  if (!flood || !flood.active || flood.intensity < 0.25 || !winPos) return false;
  const wy = winPos.y ?? 0;
  // Quick vertical reject above maximum possible boosted crest
  if (wy > 4.6) return false;
  const surf = computeFloodSurfaceAt(flood, winPos.x, winPos.z);
  return surf.active && surf.surfaceY >= (wy - 0.65);
}

// ============================================================================
// 2. EARTHQUAKE
// ============================================================================

export function createEarthquake(options = {}) {
  const seed = options.seed ?? (Math.random() * Math.PI * 2);
  return {
    id: options.id ?? nextDisasterId++,
    age: 0,
    duration: options.duration ?? EARTHQUAKE_DEFAULTS.duration,
    magnitude: options.magnitude ?? EARTHQUAKE_DEFAULTS.magnitude,
    pWaveEnd: options.pWaveEnd ?? EARTHQUAKE_DEFAULTS.pWaveEnd,
    sWavePeak: options.sWavePeak ?? EARTHQUAKE_DEFAULTS.sWavePeak,
    mainshockEnd: options.mainshockEnd ?? EARTHQUAKE_DEFAULTS.mainshockEnd,
    peakAccel: options.peakAccel ?? EARTHQUAKE_DEFAULTS.peakAccel,
    waveSpeed: options.waveSpeed ?? EARTHQUAKE_DEFAULTS.waveSpeed,
    epicenterX: options.epicenterX ?? EARTHQUAKE_DEFAULTS.epicenterX,
    epicenterZ: options.epicenterZ ?? EARTHQUAKE_DEFAULTS.epicenterZ,
    aftershockCount: 0,
    intensity: 0.05,
    phase: 'p-wave',
    seed,
    active: true
  };
}

/**
 * Triggers a violent aftershock pulse if Earthquake is tapped while already active.
 */
export function triggerEarthquakeAftershock(quake) {
  if (!quake || !quake.active) return createEarthquake();
  quake.aftershockCount = Math.min(4, (quake.aftershockCount ?? 0) + 1);
  quake.magnitude = Math.min(9.0, Number((quake.magnitude + 0.3).toFixed(1)));
  quake.peakAccel = Math.min(22.0, quake.peakAccel + 2.6);
  quake.age = Math.min(quake.age, quake.pWaveEnd + 0.35);
  quake.duration = Math.max(quake.duration, quake.age + 10.5);
  quake.phase = 's-wave';
  return quake;
}

export function computeQuakeEnvelope(quake) {
  const age = quake.age;
  if (age < 0 || age >= quake.duration) return { env: 0, phase: 'ended' };

  if (age < quake.pWaveEnd) {
    const pEnv = 0.12 + 0.28 * smoothstep(0, quake.pWaveEnd, age);
    return { env: pEnv, phase: 'p-wave' };
  }
  if (age < quake.mainshockEnd) {
    const ramp = smoothstep(quake.pWaveEnd, quake.sWavePeak, age);
    const pulse = 0.82 + 0.18 * Math.sin((age - quake.pWaveEnd) * 3.1);
    return { env: Math.min(1.0, (0.4 + 0.6 * ramp) * pulse), phase: 's-wave' };
  }
  const codaT = (age - quake.mainshockEnd) / Math.max(0.5, quake.duration - quake.mainshockEnd);
  const decay = (1.0 - codaT) * (1.0 - codaT);
  const afterPulse = Math.exp(-Math.pow((codaT - 0.38) / 0.14, 2)) * 0.34;
  return { env: Math.max(0, Math.min(1, decay * 0.78 + afterPulse)), phase: 'coda' };
}

export function stepEarthquake(quake, dt) {
  if (!quake || !quake.active || dt <= 0) return false;
  quake.age += dt;
  if (quake.age >= quake.duration) {
    quake.intensity = 0;
    quake.phase = 'ended';
    quake.active = false;
    return false;
  }

  const { env, phase } = computeQuakeEnvelope(quake);
  quake.intensity = env;
  quake.phase = phase;
  return true;
}

/**
 * Computes radial traveling multi-axis seismic ground acceleration (m/s^2) and elastic structural displacement (m)
 * at world coordinate (x, z, y).
 */
export function computeQuakeGroundAccel(quake, x = 0, z = 0, y = 0) {
  if (!quake || !quake.active || quake.intensity <= 0.005) {
    return ZERO_QUAKE_ACCEL;
  }

  // Radial outward wave propagation from epicenter (non-negative travel lag + gentle geometric attenuation)
  const dx = x - quake.epicenterX;
  const dz = z - quake.epicenterZ;
  const dist = Math.sqrt(dx * dx + dz * dz);
  const travelLag = dist / Math.max(5.0, quake.waveSpeed);
  const t = Math.max(0, quake.age - travelLag);
  const distAtten = 1.0 / (1.0 + dist * 0.0085);
  const s = quake.seed;
  const env = quake.intensity * distAtten;

  // Height-dependent inter-story drift amplification (upper stories whip wider than ground)
  const driftAmp = 1.0 + (y > 0 ? y : 0) * 0.13;

  const pWeight = quake.phase === 'p-wave' ? 1.0 : 0.45;
  const sWeight = quake.phase === 'p-wave' ? 0.35 : 1.0;

  const waveX =
    Math.sin(t * 14.5 + s) * 0.52 +
    Math.sin(t * 24.8 - s * 1.4) * 0.32 +
    Math.cos(t * 7.8 + s * 0.6) * 0.16;
  const waveZ =
    Math.cos(t * 12.2 + s * 1.7) * 0.50 +
    Math.sin(t * 21.4 + s * 0.8) * 0.30 +
    Math.sin(t * 6.9 - s) * 0.20;
  const waveY =
    Math.sin(t * 29.5 + s * 2.1) * 0.58 +
    Math.cos(t * 17.8 - s * 0.5) * 0.42;

  const ax = waveX * quake.peakAccel * env * sWeight * driftAmp;
  const az = waveZ * quake.peakAccel * env * sWeight * 0.88 * driftAmp;
  const ay = waveY * quake.peakAccel * env * (0.48 + 0.32 * pWeight);

  const dispScale = 0.0115 * env * driftAmp;
  const dispX = waveX * dispScale * sWeight;
  const dispZ = waveZ * dispScale * 0.82 * sWeight;
  const dispY = waveY * dispScale * 0.32;

  return {
    ax,
    ay,
    az,
    dispX,
    dispY,
    dispZ,
    accelMag: Math.sqrt(ax * ax + ay * ay + az * az),
    intensity: env
  };
}

/**
 * Computes inertial seismic shaking impulse & rocking torque for a grounded/supported dynamic rigid body.
 * Skips high-velocity airborne debris so flying objects aren't shaken in mid-air.
 */
export function computeQuakeBodyForce({
  quake,
  pos,
  vel = null,
  mass = 1.0,
  halfExtents = DEFAULT_HALF_EXTENTS,
  dt = 1 / 60
}) {
  if (!quake || !quake.active || quake.intensity <= 0.04 || !pos) return null;
  if (pos.y > 10.5) return null;

  // Skip clearly airborne flying debris (high vertical velocity far from floor slabs)
  if (vel && Math.abs(vel.y ?? 0) > 2.4) {
    const halfH = halfExtents.y ?? 0.2;
    const bottomY = pos.y - halfH;
    const nearFloor =
      Math.abs(bottomY + 0.18) < 0.45 ||
      Math.abs(bottomY) < 0.45 ||
      Math.abs(bottomY - 2.8) < 0.45 ||
      Math.abs(bottomY - 5.6) < 0.45;
    if (!nearFloor) return null;
  }

  const g = computeQuakeGroundAccel(quake, pos.x, pos.z, pos.y > 0 ? pos.y : 0);
  if (g.accelMag < 0.8) return null;

  const safeMass = mass > 0.08 ? mass : 0.08;
  const fx = -g.ax * 0.72 * safeMass;
  const fy = Math.max(-4.0, g.ay * 0.52) * safeMass;
  const fz = -g.az * 0.72 * safeMass;

  const lever = Math.max(0.08, Math.min(0.45, halfExtents.y ?? 0.2));
  return {
    impulse: { x: fx * dt, y: fy * dt, z: fz * dt },
    dv: { x: (fx / safeMass) * dt, y: (fy / safeMass) * dt, z: (fz / safeMass) * dt },
    torqueImpulse: {
      x: -fz * lever * 0.45 * dt,
      y: (g.ax - g.az) * 0.06 * safeMass * lever * dt,
      z: fx * lever * 0.45 * dt
    },
    ground: g
  };
}

/**
 * Seismic shear damage to structural elements.
 * Supports optional precomputed `groundAccel` to avoid duplicate trig calls per block.
 */
export function computeQuakeStructuralDamage({ quake, block, dt, groundAccel = null }) {
  if (!quake || !quake.active || quake.intensity <= 0.12 || !block || block.destroyed || dt <= 0) {
    return ZERO_QUAKE_DAMAGE;
  }
  const pos = block.origPos ?? block.mesh?.position;
  if (!pos) return ZERO_QUAKE_DAMAGE;

  const g = groundAccel ?? computeQuakeGroundAccel(quake, pos.x, pos.z, 0);
  // Directional out-of-plane + in-plane shear sensitivity relative to wall orientation
  let horizShear;
  if (block.wallSide === 'front' || block.wallSide === 'back') {
    horizShear = Math.sqrt(g.ax * g.ax * 0.85 + g.az * g.az * 1.25);
  } else if (block.wallSide === 'left' || block.wallSide === 'right') {
    horizShear = Math.sqrt(g.ax * g.ax * 1.25 + g.az * g.az * 0.85);
  } else {
    horizShear = Math.sqrt(g.ax * g.ax + g.az * g.az);
  }

  const yieldThreshold = 4.2;
  if (horizShear <= yieldThreshold) {
    return ZERO_QUAKE_DAMAGE;
  }

  const excess = (horizShear - yieldThreshold) / 9.5;
  const floor = block.floor ?? 0;

  let typeMult = 1.0;
  if (block.isLoadBearing) {
    typeMult = floor === 0 ? 1.65 : (floor === 1 ? 1.12 : 0.78);
  } else if (block.isRoof) {
    typeMult = 0.36;
  } else if (block.isSlab) {
    typeMult = 0.48;
  }

  const brittleMult = 1.0 + (1.0 - (block.integrity ?? 1.0)) * 0.85 + (block.stress ?? 0) * 0.45;
  const spatialVar = 0.72 + 0.56 * Math.abs(Math.sin((block.id ?? 1) * 2.31 + quake.seed));
  const damage = Math.min(0.48, excess * excess * 0.165 * typeMult * brittleMult * spatialVar * dt);

  return {
    damage,
    shearMag: horizShear,
    inRange: damage > 0
  };
}

export function shouldQuakeShatterWindow(quake, winPos, windowId = 0) {
  if (!quake || !quake.active || quake.intensity < 0.48 || !winPos) return false;
  const g = computeQuakeGroundAccel(quake, winPos.x, winPos.z, Math.max(0, winPos.y ?? 1.5));
  const threshold = 9.5 + (Math.abs(Math.sin(windowId * 3.17 + quake.seed)) * 4.5);
  return g.accelMag > threshold;
}

// ============================================================================
// 3. METEOR STRIKE
// ============================================================================

export function createMeteor(targetX, targetY, targetZ, options = {}) {
  const startHeight = options.startHeight ?? METEOR_DEFAULTS.startHeight;
  const offsetX = options.offsetX ?? (METEOR_DEFAULTS.offsetX + (Math.random() - 0.5) * 6.0);
  const offsetZ = options.offsetZ ?? (METEOR_DEFAULTS.offsetZ + (Math.random() - 0.5) * 5.0);
  const startX = targetX + offsetX;
  const startY = Math.max(targetY + 24, startHeight);
  const startZ = targetZ + offsetZ;

  const dx = targetX - startX;
  const dy = targetY - startY;
  const dz = targetZ - startZ;
  const totalDist = Math.max(1.0, Math.sqrt(dx * dx + dy * dy + dz * dz));
  const speed = options.entrySpeed ?? METEOR_DEFAULTS.entrySpeed;

  return {
    id: options.id ?? nextDisasterId++,
    startX,
    startY,
    startZ,
    targetX,
    targetY,
    targetZ,
    x: startX,
    y: startY,
    z: startZ,
    dirX: dx / totalDist,
    dirY: dy / totalDist,
    dirZ: dz / totalDist,
    vx: (dx / totalDist) * speed,
    vy: (dy / totalDist) * speed,
    vz: (dz / totalDist) * speed,
    speed,
    totalDist,
    traveled: 0,
    coreRadius: options.coreRadius ?? METEOR_DEFAULTS.coreRadius,
    craterRadius: options.craterRadius ?? METEOR_DEFAULTS.craterRadius,
    blastRadius: options.blastRadius ?? METEOR_DEFAULTS.blastRadius,
    blastStrength: options.blastStrength ?? METEOR_DEFAULTS.blastStrength,
    shockwaveDuration: options.shockwaveDuration ?? METEOR_DEFAULTS.shockwaveDuration,
    shockwaveRadius: 0,
    flashIntensity: 0,
    age: 0,
    impactAge: 0,
    phase: 'descending',
    justImpacted: false,
    impacted: false,
    active: true
  };
}

export function stepMeteor(meteor, dt) {
  if (!meteor || !meteor.active || dt <= 0) return false;
  meteor.age += dt;
  meteor.justImpacted = false;

  if (meteor.phase === 'descending') {
    const stepDist = meteor.speed * dt;
    meteor.traveled += stepDist;
    if (meteor.traveled >= meteor.totalDist || meteor.y + meteor.vy * dt <= meteor.targetY) {
      meteor.x = meteor.targetX;
      meteor.y = meteor.targetY;
      meteor.z = meteor.targetZ;
      meteor.phase = 'impacted';
      meteor.impacted = true;
      meteor.justImpacted = true;
      meteor.impactAge = 0;
      meteor.shockwaveRadius = 0.8;
      meteor.flashIntensity = 1.0;
    } else {
      meteor.x += meteor.vx * dt;
      meteor.y += meteor.vy * dt;
      meteor.z += meteor.vz * dt;
    }
    return true;
  }

  if (meteor.phase === 'impacted') {
    meteor.impactAge += dt;
    const t = meteor.impactAge / Math.max(0.2, meteor.shockwaveDuration);
    if (t >= 1.0) {
      meteor.flashIntensity = 0;
      meteor.phase = 'ended';
      meteor.active = false;
      return false;
    }
    meteor.shockwaveRadius = 0.8 + meteor.blastRadius * 1.25 * Math.pow(t, 0.48);
    meteor.flashIntensity = Math.pow(Math.max(0, 1.0 - t * 1.45), 2.2);
    return true;
  }

  meteor.active = false;
  return false;
}

/**
 * Evaluates hypervelocity crater vaporization + blast overpressure structural damage for a single building block.
 */
export function computeMeteorImpactDamage({
  origin,
  block,
  craterRadius = METEOR_DEFAULTS.craterRadius,
  blastRadius = METEOR_DEFAULTS.blastRadius
}) {
  if (!origin || !block || block.destroyed) {
    return ZERO_METEOR_DAMAGE;
  }
  const pos = block.origPos ?? block.mesh?.position;
  if (!pos) return ZERO_METEOR_DAMAGE;

  const dx = pos.x - origin.x;
  const dy = (pos.y - origin.y) * 0.72;
  const dz = pos.z - origin.z;
  const distSq = dx * dx + dy * dy + dz * dz;
  if (distSq >= blastRadius * blastRadius) {
    return ZERO_METEOR_DAMAGE;
  }

  const dist = Math.sqrt(distSq);
  const safeDist = dist > 0.1 ? dist : 0.1;
  let bdx = dx / safeDist;
  let bdy = Math.max(0.28, (pos.y - origin.y) / safeDist + 0.42);
  let bdz = dz / safeDist;
  const invLen = 1.0 / Math.sqrt(bdx * bdx + bdy * bdy + bdz * bdz);
  const blastDir = { x: bdx * invLen, y: bdy * invLen, z: bdz * invLen };

  if (dist <= craterRadius) {
    return { damage: 1.0, inRange: true, dist, blastDir };
  }

  const norm = 1.0 - (dist - craterRadius) / Math.max(0.5, blastRadius - craterRadius);
  const typeMult = block.isRoof ? 1.35 : (block.isSlab ? 1.05 : 1.0);
  const damage = Math.min(1.0, norm * norm * 1.15 * typeMult);
  return { damage, inRange: damage > 0.01, dist, blastDir };
}

/**
 * Evaluates single-shot blast wave impulse and violent tumbling torque on a dynamic body.
 */
export function computeMeteorBlastForce({
  origin,
  pos,
  mass = 1.0,
  density = 1.2,
  blastRadius = METEOR_DEFAULTS.blastRadius,
  strength = METEOR_DEFAULTS.blastStrength
}) {
  if (!origin || !pos) return null;
  const dx = pos.x - origin.x;
  const dy = pos.y - origin.y;
  const dz = pos.z - origin.z;
  const distSq = dx * dx + dy * dy + dz * dz;
  if (distSq >= blastRadius * blastRadius) return null;

  const dist = Math.sqrt(distSq);
  const safeDist = dist > 0.35 ? dist : 0.35;
  const falloff = 1.0 - dist / blastRadius;
  const safeMass = mass > 0.08 ? mass : 0.08;
  const safeDensity = density > 0.2 ? density : 0.2;
  const mobility = Math.min(2.0, Math.max(0.4, 1.15 / Math.pow(safeDensity, 0.45)));

  const dvMag = Math.min(24.0, strength * falloff * falloff * mobility);
  const nx = dx / safeDist;
  const ny = dy / safeDist;
  const nz = dz / safeDist;
  const dirY = Math.max(0.38, ny * 0.55 + 0.58);
  const invDirLen = 1.0 / Math.sqrt(nx * nx + dirY * dirY + nz * nz);

  const dvx = nx * invDirLen * dvMag;
  const dvy = dirY * invDirLen * dvMag;
  const dvz = nz * invDirLen * dvMag;

  return {
    impulse: { x: dvx * safeMass, y: dvy * safeMass, z: dvz * safeMass },
    dv: { x: dvx, y: dvy, z: dvz },
    torqueImpulse: {
      x: dvz * safeMass * 0.24,
      y: (nx - nz) * dvMag * safeMass * 0.14,
      z: -dvx * safeMass * 0.24
    },
    falloff
  };
}

export function shouldMeteorShatterWindow(origin, winPos, blastRadius = METEOR_DEFAULTS.blastRadius) {
  if (!origin || !winPos) return false;
  const dx = winPos.x - origin.x;
  const dy = (winPos.y - origin.y) * 0.8;
  const dz = winPos.z - origin.z;
  const maxR = blastRadius * 1.32;
  return dx * dx + dy * dy + dz * dz <= maxR * maxR;
}
