/**
 * Pure 3D Natural Disaster Physics & Lifecycle Solvers:
 * - Flash Flood (surging bore wave, hydrodynamic drag/buoyancy, lower-story structural loading)
 * - Earthquake (multi-phase P-wave/S-wave/coda seismic spectrum, traveling ground shear, building drift)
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
    return { depth: 0, surfaceY: FLASH_FLOOD_DEFAULTS.groundY, crestFactor: 0, vx: 0, vz: 0, active: false };
  }

  const zMargin = 3.5;
  if (z < flood.minZ - zMargin || z > flood.maxZ + zMargin) {
    return { depth: 0, surfaceY: flood.groundY, crestFactor: 0, vx: 0, vz: 0, active: false };
  }

  // Distance behind the advancing bore front (positive = engulfed by floodwater, negative = still ahead)
  const behindFront = (flood.waveFrontX - x) * flood.direction;
  if (behindFront < -2.6) {
    return { depth: 0, surfaceY: flood.groundY, crestFactor: 0, vx: 0, vz: 0, active: false };
  }

  // Steep foaming leading bore wall
  const frontEnvelope = smoothstep(-2.4, 2.2, behindFront);
  const zEdge =
    smoothstep(flood.minZ - zMargin, flood.minZ + 1.5, z) *
    (1.0 - smoothstep(flood.maxZ - 1.5, flood.maxZ + zMargin, z));

  // Prominent foaming crest right behind the leading bore edge
  const crestDist = (behindFront - 1.4) / 3.0;
  const crestFactor = Math.exp(-crestDist * crestDist) * frontEnvelope * zEdge * flood.intensity;

  // Rolling secondary hydraulic surges in the rushing torrent
  const surgeWave =
    0.16 * Math.sin(x * 0.42 - flood.age * 4.4 * flood.direction + z * 0.18) +
    0.09 * Math.cos(x * 0.85 - flood.age * 6.8 * flood.direction - z * 0.36);

  const rawDepth =
    (flood.peakDepth * frontEnvelope * flood.intensity + flood.boreCrestHeight * crestFactor + surgeWave * frontEnvelope * flood.intensity) *
    zEdge;
  const depth = Math.max(0, rawDepth);

  if (depth <= 0.01) {
    return { depth: 0, surfaceY: flood.groundY, crestFactor: 0, vx: 0, vz: 0, active: false };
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
  vel = { x: 0, y: 0, z: 0 },
  mass = 1.0,
  density = 1.2,
  halfExtents = { x: 0.25, y: 0.25, z: 0.25 },
  dt = 1 / 60
}) {
  if (!flood || !flood.active || flood.intensity <= 0.01 || !pos) return null;
  const surf = computeFloodSurfaceAt(flood, pos.x, pos.z);
  if (!surf.active || surf.depth <= 0.03) return null;

  const halfH = Math.max(0.04, halfExtents.y ?? 0.2);
  const bottomY = pos.y - halfH;
  if (bottomY >= surf.surfaceY) return null;

  const submergence = Math.max(0, Math.min(1, (surf.surfaceY - bottomY) / (2 * halfH)));
  const safeMass = Math.max(0.08, mass);
  const safeDensity = Math.max(0.2, density);

  // Lateral drag accelerates submerged furniture/debris along the raging flood current
  const relVx = surf.vx - (vel.x ?? 0);
  const relVz = surf.vz - (vel.z ?? 0);
  const mobility = Math.min(2.2, Math.max(0.32, 1.15 / Math.pow(safeDensity, 0.55)));
  const dragGain = Math.min(7.5, (2.4 + surf.crestFactor * 2.8) * submergence * mobility);

  let ax = relVx * dragGain;
  let az = relVz * dragGain;

  // Archimedes + turbulent boil uplift (buoyant wood/sofas pop up fast; heavy rubble still gets jostled)
  const buoyRatio = 1.0 / safeDensity;
  let ay = (buoyRatio * 9.81 * submergence - (vel.y ?? 0) * 3.8 * submergence) + surf.crestFactor * 4.2 * mobility;

  const maxAccel = 34.0;
  const aMag = Math.hypot(ax, ay, az);
  if (aMag > maxAccel) {
    const s = maxAccel / aMag;
    ax *= s;
    ay *= s;
    az *= s;
  }

  const lever = Math.max(0.1, Math.min(0.55, (halfExtents.x + halfExtents.y + halfExtents.z) / 3));
  const spinMag = Math.min(8.0, Math.hypot(relVx, relVz) * 0.25 * submergence) * safeMass * dt * lever;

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
 * Hydrodynamic bore-impact and scouring load on lower-story walls during a flash flood.
 */
export function computeFloodStructuralDamage({ flood, block, dt }) {
  if (!flood || !flood.active || flood.intensity <= 0.05 || !block || block.destroyed || dt <= 0) {
    return { damage: 0, inRange: false, pushDir: null };
  }
  if ((block.floor ?? 0) > 0 || block.isRoof) {
    return { damage: 0, inRange: false, pushDir: null };
  }
  const pos = block.origPos ?? block.mesh?.position;
  if (!pos) return { damage: 0, inRange: false, pushDir: null };

  const surf = computeFloodSurfaceAt(flood, pos.x, pos.z);
  if (!surf.active || surf.depth < 0.75) {
    return { damage: 0, inRange: false, pushDir: null };
  }

  // Side walls facing the oncoming torrent absorb higher hydrodynamic ramming pressure
  let orientationMult = 0.75;
  if (block.wallSide === 'left' || block.wallSide === 'right') {
    orientationMult = 1.45;
  } else if (block.wallSide === 'front' || block.wallSide === 'back') {
    orientationMult = 0.95;
  }

  // Bore crest slams hardest; sustained deep water scours weakened foundations
  const depthFactor = Math.min(1.5, (surf.depth - 0.5) / 1.8);
  const crestBoost = 1.0 + surf.crestFactor * 2.4;
  const weaknessAmplifier = 1.0 + (1.0 - (block.integrity ?? 1.0)) * 0.7;
  const damage = Math.min(0.42, 0.135 * depthFactor * crestBoost * orientationMult * weaknessAmplifier * flood.intensity * dt);

  return {
    damage,
    inRange: damage > 0,
    pushDir: { x: flood.direction * 0.92, y: 0.22, z: 0.15 * Math.sin(pos.x) }
  };
}

export function shouldFloodShatterWindow(flood, winPos) {
  if (!flood || !flood.active || flood.intensity < 0.25 || !winPos) return false;
  if ((winPos.y ?? 0) > 2.6) return false;
  const surf = computeFloodSurfaceAt(flood, winPos.x, winPos.z);
  return surf.active && surf.surfaceY >= (winPos.y - 0.65);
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
    // Rapid P-wave onset
    const pEnv = 0.12 + 0.28 * smoothstep(0, quake.pWaveEnd, age);
    return { env: pEnv, phase: 'p-wave' };
  }
  if (age < quake.mainshockEnd) {
    // Violent S-wave & Rayleigh surface-wave mainshock with surging pulses
    const ramp = smoothstep(quake.pWaveEnd, quake.sWavePeak, age);
    const pulse = 0.82 + 0.18 * Math.sin((age - quake.pWaveEnd) * 3.1);
    return { env: Math.min(1.0, (0.4 + 0.6 * ramp) * pulse), phase: 's-wave' };
  }
  // Coda decay with a brief resonant aftershock bump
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
 * Computes traveling multi-axis seismic ground acceleration (m/s^2) and elastic structural displacement (m)
 * at world coordinate (x, z, y).
 */
export function computeQuakeGroundAccel(quake, x = 0, z = 0, y = 0) {
  if (!quake || !quake.active || quake.intensity <= 0.005) {
    return { ax: 0, ay: 0, az: 0, dispX: 0, dispY: 0, dispZ: 0, accelMag: 0, intensity: 0 };
  }

  // Traveling surface wave phase lag across the neighborhood
  const travelLag = (x - quake.epicenterX) / Math.max(5.0, quake.waveSpeed) + (z - quake.epicenterZ) * 0.025;
  const t = quake.age - travelLag;
  const s = quake.seed;
  const env = quake.intensity;

  // Height-dependent inter-story drift amplification (upper stories whip wider than ground)
  const driftAmp = 1.0 + Math.max(0, y) * 0.13;

  // P-wave is dominated by high-frequency vertical jolts; S-wave adds huge horizontal shear oscillations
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

  // Visual elastic building sway displacement (meters)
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
    accelMag: Math.hypot(ax, ay, az),
    intensity: env
  };
}

/**
 * Computes inertial seismic shaking impulse & rocking torque for a dynamic rigid body.
 */
export function computeQuakeBodyForce({
  quake,
  pos,
  mass = 1.0,
  halfExtents = { x: 0.2, y: 0.2, z: 0.2 },
  dt = 1 / 60
}) {
  if (!quake || !quake.active || quake.intensity <= 0.04 || !pos) return null;
  if (pos.y > 12.0) return null;

  const g = computeQuakeGroundAccel(quake, pos.x, pos.z, Math.max(0, pos.y));
  if (g.accelMag < 0.8) return null;

  const safeMass = Math.max(0.08, mass);
  // Pseudo-force F = -m * a_ground; vertical component gives realistic rattling hops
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
 * Lower-floor load-bearing walls bear maximum base shear from upper-story mass,
 * cracking and failing along shear lines to trigger realistic progressive collapses.
 */
export function computeQuakeStructuralDamage({ quake, block, dt }) {
  if (!quake || !quake.active || quake.intensity <= 0.12 || !block || block.destroyed || dt <= 0) {
    return { damage: 0, shearMag: 0, inRange: false };
  }
  const pos = block.origPos ?? block.mesh?.position;
  if (!pos) return { damage: 0, shearMag: 0, inRange: false };

  // Base shear depends on ground-level seismic acceleration transmitted into the foundation,
  // weighted by cumulative upper-story mass carried by each floor (soft-story failure mechanism).
  const g = computeQuakeGroundAccel(quake, pos.x, pos.z, 0);
  const horizShear = Math.hypot(g.ax, g.az);
  // Elastic masonry survives mild tremors below threshold; severe mainshock shear cracks walls
  const yieldThreshold = 4.2;
  if (horizShear <= yieldThreshold) {
    return { damage: 0, shearMag: horizShear, inRange: false };
  }

  const excess = (horizShear - yieldThreshold) / 9.5;
  const floor = block.floor ?? 0;

  let typeMult = 1.0;
  if (block.isLoadBearing) {
    // Ground-floor walls carry highest cumulative base shear from upper stories
    typeMult = floor === 0 ? 1.65 : (floor === 1 ? 1.12 : 0.78);
  } else if (block.isRoof) {
    typeMult = 0.36;
  } else if (block.isSlab) {
    typeMult = 0.48;
  }

  // Pre-damaged or fire-stressed masonry fails much faster under cyclic seismic loading
  const brittleMult = 1.0 + (1.0 - (block.integrity ?? 1.0)) * 0.85 + (block.stress ?? 0) * 0.45;
  // Deterministic spatial variation so walls crack unevenly along realistic failure lines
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
  const totalDist = Math.max(1.0, Math.hypot(dx, dy, dz));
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
    phase: 'descending', // 'descending' -> 'impacted' -> 'ended'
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
    // Fast initial shockwave expansion slowing down nonlinearly (Sedov-Taylor blast scaling ~ t^0.45)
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
    return { damage: 0, inRange: false, dist: Infinity, blastDir: null };
  }
  const pos = block.origPos ?? block.mesh?.position;
  if (!pos) return { damage: 0, inRange: false, dist: Infinity, blastDir: null };

  const dx = pos.x - origin.x;
  const dy = (pos.y - origin.y) * 0.72; // Tall blast column tears roofs & upper floors cleanly
  const dz = pos.z - origin.z;
  const dist = Math.hypot(dx, dy, dz);

  if (dist >= blastRadius) {
    return { damage: 0, inRange: false, dist, blastDir: null };
  }

  const safeDist = Math.max(0.1, dist);
  const blastDir = {
    x: dx / safeDist,
    y: Math.max(0.28, (pos.y - origin.y) / safeDist + 0.42),
    z: dz / safeDist
  };
  const dLen = Math.hypot(blastDir.x, blastDir.y, blastDir.z);
  blastDir.x /= dLen;
  blastDir.y /= dLen;
  blastDir.z /= dLen;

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
  const dist = Math.hypot(dx, dy, dz);
  if (dist >= blastRadius) return null;

  const safeDist = Math.max(0.35, dist);
  const falloff = 1.0 - dist / blastRadius;
  const safeMass = Math.max(0.08, mass);
  const safeDensity = Math.max(0.2, density);
  const mobility = Math.min(2.0, Math.max(0.4, 1.15 / Math.pow(safeDensity, 0.45)));

  const dvMag = Math.min(24.0, strength * falloff * falloff * mobility);
  const nx = dx / safeDist;
  const ny = dy / safeDist;
  const nz = dz / safeDist;
  const dirY = Math.max(0.38, ny * 0.55 + 0.58);
  const dirLen = Math.hypot(nx, dirY, nz);

  const dvx = (nx / dirLen) * dvMag;
  const dvy = (dirY / dirLen) * dvMag;
  const dvz = (nz / dirLen) * dvMag;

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
  const dist = Math.hypot(winPos.x - origin.x, (winPos.y - origin.y) * 0.8, winPos.z - origin.z);
  return dist <= blastRadius * 1.32;
}
