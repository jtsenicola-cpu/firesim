/**
 * Pure Duel Mode state machine, fighter physics, grappling/throwing, and
 * environmental-advantage AI (zero Three.js, Rapier, or DOM dependencies so
 * it can be thoroughly unit-tested in Node.js).
 */

import { computeTornadoBodyForce } from './tornado.js';
import { computeFloodBodyForce } from './disasters.js';

export const GAME_MODES = Object.freeze({
  SANDBOX: 'sandbox',
  DUEL: 'duel'
});

export function normalizeGameMode(mode) {
  return String(mode || '').toLowerCase() === GAME_MODES.DUEL
    ? GAME_MODES.DUEL
    : GAME_MODES.SANDBOX;
}

export const FIGHTER_HEIGHT = 1.82;
export const FIGHTER_RADIUS = 0.42;
export const FIGHTER_MASS = 82.0;
export const GRAVITY = 19.5; // Crisp arcade-cinematic gravity for dramatic throws & slams
export const ARENA_BOUNDS = Object.freeze({
  minX: -9.5,
  maxX: 41.5,
  minZ: -9.5,
  maxZ: 13.5
});

export const WEAPON_TYPES = Object.freeze({
  FLAMETHROWER: 'flamethrower',
  WATERGUN: 'watergun'
});

export const WEAPON_SPECS = Object.freeze({
  [WEAPON_TYPES.FLAMETHROWER]: Object.freeze({
    type: WEAPON_TYPES.FLAMETHROWER,
    name: 'Flamethrower',
    shortName: 'FLAMETHROWER',
    range: 6.8,
    minRange: 1.4,
    coneRadius: 1.05,
    maxAmmo: 100,
    drainRate: 26,
    dps: 13.0,
    knockback: 3.2,
    burstDuration: 1.35,
    fireCooldown: 0.9,
    colorHex: 0xf97316,
    accentHex: 0xfacc15
  }),
  [WEAPON_TYPES.WATERGUN]: Object.freeze({
    type: WEAPON_TYPES.WATERGUN,
    name: 'Watergun',
    shortName: 'WATERGUN',
    range: 8.2,
    minRange: 1.35,
    coneRadius: 0.95,
    maxAmmo: 100,
    drainRate: 23,
    dps: 7.5,
    knockback: 12.5,
    burstDuration: 1.3,
    fireCooldown: 0.85,
    colorHex: 0x0ea5e9,
    accentHex: 0x38bdf8
  })
});

const DEFAULT_FIGHTER_CONFIGS = [
  {
    id: 0,
    name: 'Vanguard',
    team: 'crimson',
    colorHex: 0xef4444,
    accentHex: 0xfb923c,
    visorHex: 0xfef08a,
    aggression: 1.05,
    throwBias: 1.12,
    propBias: 1.0,
    weaponBias: WEAPON_TYPES.FLAMETHROWER
  },
  {
    id: 1,
    name: 'Apex',
    team: 'cobalt',
    colorHex: 0x0ea5e9,
    accentHex: 0x38bdf8,
    visorHex: 0xe0f2fe,
    aggression: 0.98,
    throwBias: 1.04,
    propBias: 1.15,
    weaponBias: WEAPON_TYPES.WATERGUN
  }
];

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function dist2D(ax, az, bx, bz) {
  return Math.hypot(bx - ax, bz - az);
}

function normalizeAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function lerpAngle(current, target, alpha) {
  const diff = normalizeAngle(target - current);
  return normalizeAngle(current + diff * clamp(alpha, 0, 1));
}

export function createGroundWeapon(id, type, x, y, z) {
  const normalizedType = type === WEAPON_TYPES.WATERGUN
    ? WEAPON_TYPES.WATERGUN
    : WEAPON_TYPES.FLAMETHROWER;
  const spec = WEAPON_SPECS[normalizedType];
  return {
    id,
    type: spec.type,
    name: spec.name,
    x: clamp(x, ARENA_BOUNDS.minX + 1.2, ARENA_BOUNDS.maxX - 1.2),
    y: Number.isFinite(y) ? y : -0.18,
    z: clamp(z, ARENA_BOUNDS.minZ + 1.2, ARENA_BOUNDS.maxZ - 1.2),
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: (id * 1.37) % (Math.PI * 2),
    ammo: spec.maxAmmo,
    maxAmmo: spec.maxAmmo,
    heldBy: null,
    pickupCooldown: 0,
    grounded: true,
    bobPhase: id * 1.4
  };
}

export function spawnDuelWeapon(duel, type, x, y = -0.18, z = 5.6) {
  if (!duel || !Array.isArray(duel.weapons)) return null;
  const w = createGroundWeapon(duel.nextWeaponId++, type, x, y, z);
  duel.weapons.push(w);
  return w;
}

function createDefaultGroundWeapons(anchorX, anchorZ, groundY, nextIdRef) {
  const safeZNearFront = clamp(Math.max(3.6, anchorZ - 1.4), ARENA_BOUNDS.minZ + 1.5, ARENA_BOUNDS.maxZ - 1.5);
  const safeZStreet = clamp(anchorZ + 1.75, ARENA_BOUNDS.minZ + 1.5, ARENA_BOUNDS.maxZ - 1.5);
  const safeZMid = clamp(Math.max(4.1, anchorZ + 0.6), ARENA_BOUNDS.minZ + 1.5, ARENA_BOUNDS.maxZ - 1.5);
  const specs = [
    [WEAPON_TYPES.FLAMETHROWER, anchorX - 1.5, groundY, safeZStreet],
    [WEAPON_TYPES.WATERGUN, anchorX + 1.5, groundY, safeZNearFront],
    [WEAPON_TYPES.WATERGUN, anchorX - 7.6, groundY, safeZMid],
    [WEAPON_TYPES.FLAMETHROWER, anchorX + 7.6, groundY, safeZMid]
  ];
  return specs.map(([type, wx, wy, wz]) => createGroundWeapon(nextIdRef.id++, type, wx, wy, wz));
}

export function createFighter(config, spawn = {}) {
  const x = spawn.x ?? 0;
  const y = spawn.y ?? -0.18;
  const z = spawn.z ?? 5.8;
  const yaw = spawn.yaw ?? 0;
  return {
    id: config.id,
    name: config.name,
    team: config.team,
    colorHex: config.colorHex,
    accentHex: config.accentHex,
    visorHex: config.visorHex,
    aggression: config.aggression ?? 1.0,
    throwBias: config.throwBias ?? 1.0,
    propBias: config.propBias ?? 1.0,
    weaponBias: config.weaponBias ?? WEAPON_TYPES.FLAMETHROWER,

    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw,
    tumbleX: 0,
    tumbleY: 0,
    tumbleZ: 0,
    tumbleVx: 0,
    tumbleVz: 0,

    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    rage: 0,

    state: 'approach',
    stateTimer: 0,
    actionCooldown: 0.35 + config.id * 0.18,
    throwCooldown: 0.4,
    propCooldown: 1.1 + config.id * 0.4,
    strikeCooldown: 0.25,
    weaponCooldown: 0.3,
    weaponPickupCooldown: 0.25 + config.id * 0.22,
    wallImpactCooldown: 0,
    propImpactCooldown: 0,
    stunTimer: 0,
    hitFlash: 0,
    burnTimer: 0,
    wetTimer: 0,
    grounded: true,
    animPhase: config.id * 1.7,
    strafeSign: config.id === 0 ? 1 : -1,
    strafeTimer: 1.2,

    grabbedBy: null,
    grapplingTarget: null,
    plannedThrow: null,
    targetProp: null,
    heldProp: null,
    weapon: null,
    targetWeapon: null,
    firingWeapon: false,
    weaponFireTimer: 0,
    weaponNozzleX: x,
    weaponNozzleY: y + 1.18,
    weaponNozzleZ: z,
    weaponAimX: x,
    weaponAimY: y + 1.0,
    weaponAimZ: z,
    hydroPressureTime: 0,
    _burstHitCounted: false,
    lastAttackerId: null,
    launchedById: null,

    throwsLanded: 0,
    envHitsLanded: 0,
    propsThrown: 0,
    wallsSmashed: 0,
    weaponHitsLanded: 0,
    actionLabel: 'ENGAGING'
  };
}

export function createDuelState(options = {}) {
  const anchorX = Number.isFinite(options.anchorX) ? options.anchorX : 5.3;
  const anchorZ = Number.isFinite(options.anchorZ) ? options.anchorZ : 5.6;
  const groundY = Number.isFinite(options.groundY) ? options.groundY : -0.18;
  const separation = Number.isFinite(options.separation) ? options.separation : 5.2;

  const f0 = createFighter(DEFAULT_FIGHTER_CONFIGS[0], {
    x: clamp(anchorX - separation * 0.5, ARENA_BOUNDS.minX + 2, ARENA_BOUNDS.maxX - 2),
    y: groundY,
    z: clamp(anchorZ, ARENA_BOUNDS.minZ + 2, ARENA_BOUNDS.maxZ - 2),
    yaw: Math.PI * 0.5
  });
  const f1 = createFighter(DEFAULT_FIGHTER_CONFIGS[1], {
    x: clamp(anchorX + separation * 0.5, ARENA_BOUNDS.minX + 2, ARENA_BOUNDS.maxX - 2),
    y: groundY,
    z: clamp(anchorZ, ARENA_BOUNDS.minZ + 2, ARENA_BOUNDS.maxZ - 2),
    yaw: -Math.PI * 0.5
  });

  const nextWeaponRef = { id: 1 };
  const weapons = Array.isArray(options.weapons)
    ? options.weapons.map((w) => createGroundWeapon(nextWeaponRef.id++, w.type, w.x ?? anchorX, w.y ?? groundY, w.z ?? anchorZ))
    : createDefaultGroundWeapons(anchorX, anchorZ, groundY, nextWeaponRef);

  return {
    active: true,
    round: options.round ?? 1,
    scores: Array.isArray(options.scores) ? [options.scores[0] ?? 0, options.scores[1] ?? 0] : [0, 0],
    elapsed: 0,
    koState: null, // { winnerId, loserId, timer, rematchDelay, message }
    fighters: [f0, f1],
    weapons,
    nextWeaponId: nextWeaponRef.id,
    weaponRespawns: [],
    projectiles: [],
    nextProjectileId: 1,
    lastCommentary: 'FIGHT! Grab a Flamethrower or Watergun — or smash your rival through the neighborhood!',
    commentaryAge: 0,
    stats: {
      totalThrows: 0,
      totalWallSmashes: 0,
      totalWindowSmashes: 0,
      totalPropThrows: 0,
      totalEnvHits: 0,
      totalWeaponPickups: 0,
      totalFlamethrowerHits: 0,
      totalWatergunHits: 0
    }
  };
}

/**
 * Evaluates surrounding environmental hazards, structures, fires, explosives,
 * windows, tornadoes, streetlamps, trees, and upper-story drops to pick the
 * highest-value direction and arc for throwing an opponent.
 */
export function evaluateEnvironmentalThrowTarget(thrower, target, env = {}) {
  const ox = thrower.x;
  const oy = thrower.y;
  const oz = thrower.z;
  let best = null;

  const consider = (candidate) => {
    if (!best || candidate.score > best.score) {
      best = candidate;
    }
  };

  // 1. Explosive solvent cans (top priority! Hurl enemy straight into BLEVE bomb)
  const props = env.props || [];
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p || !p.intact || !p.explosive) continue;
    const d = dist2D(ox, oz, p.x, p.z);
    const dy = Math.abs((p.y ?? 0) - oy);
    if (d < 1.0 || d > 13.5 || dy > 3.6) continue;
    const score = 112 - d * 2.8;
    consider({
      type: 'explosive',
      label: `BLAST THROW → ${p.name || 'Solvent Cans'}`,
      targetX: p.x,
      targetY: p.y ?? oy,
      targetZ: p.z,
      dist: d,
      launchSpeed: clamp(9.5 + d * 0.85, 10.5, 17.5),
      loftY: clamp(4.6 + Math.max(0, (p.y ?? oy) - oy) * 1.4, 4.4, 8.8),
      score,
      ref: p.ref ?? p.id
    });
  }

  // 2. Active tornadoes (hurl enemy straight into the vortex!)
  const tornadoes = env.hazards?.tornadoes || [];
  for (let i = 0; i < tornadoes.length; i++) {
    const t = tornadoes[i];
    if (!t || !t.active || (t.intensity ?? 0) < 0.15) continue;
    const d = dist2D(ox, oz, t.x, t.z);
    if (d < 1.2 || d > 15.0) continue;
    const score = 104 - d * 2.2 + (t.fireIntensity ?? 0) * 18;
    consider({
      type: 'tornado',
      label: 'VORTEX LAUNCH',
      targetX: t.x,
      targetY: oy + 1.5,
      targetZ: t.z,
      dist: d,
      launchSpeed: clamp(10.0 + d * 0.8, 11.0, 18.0),
      loftY: 6.8,
      score,
      ref: t.id
    });
  }

  // 3. Active fires & burning furniture (ignite opponent!)
  const fires = env.hazards?.fires || [];
  for (let i = 0; i < fires.length; i++) {
    const f = fires[i];
    if (!f) continue;
    const d = dist2D(ox, oz, f.x, f.z);
    const dy = Math.abs((f.y ?? 0) - oy);
    if (d < 0.9 || d > 12.5 || dy > 3.4) continue;
    const wetPenalty = target.wetTimer > 0.5 ? 18 : 0;
    const alreadyBurningPenalty = target.burnTimer > 1.5 ? 20 : 0;
    const score = 92 + (f.intensity ?? 1) * 8 - d * 2.6 - wetPenalty - alreadyBurningPenalty;
    consider({
      type: 'fire',
      label: 'INFERNO THROW',
      targetX: f.x,
      targetY: f.y ?? oy,
      targetZ: f.z,
      dist: d,
      launchSpeed: clamp(8.8 + d * 0.8, 9.8, 16.5),
      loftY: clamp(4.8 + Math.max(0, (f.y ?? oy) - oy) * 1.3, 4.5, 8.2),
      score,
      ref: f.ref ?? null
    });
  }

  // 4. Unbroken glass windows (crash enemy through glass into or out of a house!)
  const windows = env.windows || [];
  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    if (!w || w.broken) continue;
    const d = dist2D(ox, oz, w.x, w.z);
    const dy = Math.abs((w.y ?? 1.2) - (oy + 1.0));
    if (d < 1.1 || d > 10.5 || dy > 2.4) continue;
    const score = 82 - d * 2.5;
    consider({
      type: 'window',
      label: 'WINDOW DEFENESTRATION',
      targetX: w.x,
      targetY: w.y ?? (oy + 1.1),
      targetZ: w.z,
      dist: d,
      launchSpeed: clamp(11.5 + d * 0.7, 12.0, 18.0),
      loftY: clamp(4.2 + ((w.y ?? 1.2) - oy) * 0.9, 3.8, 7.6),
      score,
      ref: w.id
    });
  }

  // 5. Intact load-bearing walls (smash enemy straight through masonry walls!)
  const blocks = env.blocks || [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b || b.destroyed || !b.isLoadBearing) continue;
    const d = dist2D(ox, oz, b.x, b.z);
    const dy = Math.abs((b.y ?? 1.2) - (oy + 1.0));
    if (d < 1.1 || d > 10.0 || dy > 2.2) continue;
    // Slight bonus for already-cracked walls so fighters finish smashing them open
    const damageBonus = (1 - (b.hp ?? 1)) * 12;
    const score = 76 + damageBonus - d * 2.4;
    consider({
      type: 'wall',
      label: 'WALL-BREACH SLAM',
      targetX: b.x,
      targetY: b.y ?? (oy + 1.1),
      targetZ: b.z,
      dist: d,
      launchSpeed: clamp(12.2 + d * 0.65, 12.5, 18.5),
      loftY: clamp(4.0 + Math.max(0, (b.y ?? 1.2) - (oy + 1.0)) * 0.8, 3.6, 7.2),
      score,
      ref: b.id
    });
  }

  // 6. Furniture smash targets (tables, sofas, TVs, bookshelves)
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p || !p.intact || p.kind !== 'furniture') continue;
    const d = dist2D(ox, oz, p.x, p.z);
    const dy = Math.abs((p.y ?? 0) - oy);
    if (d < 1.2 || d > 9.5 || dy > 2.4) continue;
    const score = 68 + (p.burning ? 22 : 0) - d * 2.5;
    consider({
      type: 'furniture',
      label: `SMASH → ${p.name || 'Furniture'}`,
      targetX: p.x,
      targetY: p.y ?? oy,
      targetZ: p.z,
      dist: d,
      launchSpeed: clamp(9.5 + d * 0.75, 10.2, 16.0),
      loftY: 4.5,
      score,
      ref: p.ref ?? p.id
    });
  }

  // 7. Street lamp posts & trees (outdoor hazards!)
  const lampPosts = env.hazards?.lampPosts || [];
  for (let i = 0; i < lampPosts.length; i++) {
    const lp = lampPosts[i];
    const d = dist2D(ox, oz, lp.x, lp.z);
    if (d < 1.1 || d > 9.0 || oy > 2.2) continue;
    const score = 65 - d * 2.4;
    consider({
      type: 'lamp',
      label: 'STREETLIGHT SLAM',
      targetX: lp.x,
      targetY: oy + 1.1,
      targetZ: lp.z,
      dist: d,
      launchSpeed: clamp(11.0 + d * 0.7, 11.5, 17.0),
      loftY: 4.3,
      score,
      ref: i
    });
  }

  const trees = env.hazards?.trees || [];
  for (let i = 0; i < trees.length; i++) {
    const tr = trees[i];
    const d = dist2D(ox, oz, tr.x, tr.z);
    if (d < 1.2 || d > 9.5 || oy > 2.5) continue;
    const score = 60 - d * 2.3;
    consider({
      type: 'tree',
      label: 'TIMBER SLAM',
      targetX: tr.x,
      targetY: oy + 1.0,
      targetZ: tr.z,
      dist: d,
      launchSpeed: clamp(10.8 + d * 0.7, 11.2, 16.8),
      loftY: 4.6,
      score,
      ref: i
    });
  }

  // 8. High-ground drop if fighting on upper floor (Floor 2 / Floor 3)
  if (oy > 2.2) {
    const dropDirZ = oz >= 0 ? 1 : -1;
    consider({
      type: 'high_drop',
      label: 'HIGH-STORY DROP THROW',
      targetX: ox + (thrower.id === 0 ? 3.5 : -3.5),
      targetY: -0.18,
      targetZ: oz + dropDirZ * 6.5,
      dist: 7.0,
      launchSpeed: 12.8,
      loftY: 5.5,
      score: 84,
      ref: null
    });
  }

  // Fallback: dramatic giant swing toward the nearest house/arena center so the fight stays electric
  if (!best) {
    const toCenterX = clamp(15.9 - ox, -6, 6);
    const toHouseZ = oz > 1.5 ? -5.0 : 5.0;
    const len = Math.hypot(toCenterX, toHouseZ) || 1;
    best = {
      type: 'suplex',
      label: 'GIANT SWING THROW',
      targetX: ox + (toCenterX / len) * 7.5,
      targetY: oy,
      targetZ: oz + (toHouseZ / len) * 7.5,
      dist: 7.5,
      launchSpeed: 12.6,
      loftY: 6.4,
      score: 40,
      ref: null
    };
  }

  const dx = best.targetX - ox;
  const dz = best.targetZ - oz;
  const d = Math.hypot(dx, dz) || 1;
  return {
    ...best,
    dirX: dx / d,
    dirZ: dz / d
  };
}

/**
 * Evaluates nearby throwable props (explosive solvent cans, furniture, masonry rubble, timber)
 * that a fighter can lift and hurl at their opponent.
 */
export function chooseBestThrowableProp(fighter, opponent, env = {}) {
  const props = env.props || [];
  const oppDist = dist2D(fighter.x, fighter.z, opponent.x, opponent.z);
  let best = null;

  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p || !p.intact || p.heldBy != null) continue;
    const d = dist2D(fighter.x, fighter.z, p.x, p.z);
    const dy = Math.abs((p.y ?? 0) - fighter.y);
    if (d > 5.4 || dy > 1.9) continue;
    // Prefer props that aren't way farther away than the opponent
    if (d > oppDist + 2.2 && !p.explosive && !p.burning) continue;

    let base = 42;
    if (p.explosive) base = 105;
    else if (p.burning) base = 84;
    else if (p.kind === 'furniture') base = 62;
    else if (p.kind === 'rubble') base = 54;
    else if (p.kind === 'timber') base = 50;

    const score = base - d * 7.5;
    if (!best || score > best.score) {
      best = { prop: p, dist: d, score };
    }
  }
  return best;
}

/**
 * Evaluates ground weapon pickups (Flamethrower & Watergun) so fighters tactically
 * race for weapons, counter fire with water, or grab a watergun to douse themselves.
 */
export function chooseBestGroundWeapon(fighter, opponent, duel, env = {}) {
  if (!duel || !Array.isArray(duel.weapons) || fighter.weapon) return null;
  let best = null;
  const activeFires = env.hazards?.fires?.length || 0;

  for (let i = 0; i < duel.weapons.length; i++) {
    const w = duel.weapons[i];
    if (!w || w.heldBy != null || w.ammo <= 0 || w.pickupCooldown > 0) continue;
    const d = dist2D(fighter.x, fighter.z, w.x, w.z);
    const dy = Math.abs((w.y ?? 0) - fighter.y);
    if (d > 9.8 || dy > 2.2) continue;

    let score = 78 - d * 5.8 + (w.ammo / (w.maxAmmo || 100)) * 10;

    if (w.type === WEAPON_TYPES.WATERGUN) {
      if (fighter.burnTimer > 0.5) score += 48;
      if (opponent?.weapon?.type === WEAPON_TYPES.FLAMETHROWER) score += 20;
      if (activeFires > 0) score += 10;
      if (fighter.weaponBias === WEAPON_TYPES.WATERGUN) score += 7;
    } else if (w.type === WEAPON_TYPES.FLAMETHROWER) {
      if (opponent && opponent.wetTimer <= 0.2 && opponent.burnTimer <= 0.5) score += 22;
      if (opponent?.weapon?.type === WEAPON_TYPES.WATERGUN) score += 14;
      if (opponent && opponent.wetTimer > 2.0) score -= 12;
      if (fighter.weaponBias === WEAPON_TYPES.FLAMETHROWER) score += 7;
    }

    if (!best || score > best.score) {
      best = { weapon: w, dist: d, score };
    }
  }
  return best;
}

/**
 * Drops a fighter's currently held weapon onto the ground (or discards if empty
 * and queues a fresh arena respawn).
 */
export function dropFighterWeapon(duel, fighter, events = null, impulseScale = 1.0) {
  if (!fighter || !fighter.weapon) return null;
  const w = fighter.weapon;
  fighter.weapon = null;
  fighter.firingWeapon = false;
  fighter.weaponFireTimer = 0;
  fighter.hydroPressureTime = 0;
  fighter.weaponPickupCooldown = Math.max(fighter.weaponPickupCooldown, 1.0);

  w.heldBy = null;
  w.grounded = false;
  w.pickupCooldown = 0.85;

  const sideSign = fighter.id === 0 ? -1 : 1;
  const sideX = Math.cos(fighter.yaw) * sideSign;
  const sideZ = -Math.sin(fighter.yaw) * sideSign;
  w.x = clamp(fighter.x + sideX * 0.45, ARENA_BOUNDS.minX + 1.2, ARENA_BOUNDS.maxX - 1.2);
  w.y = fighter.y + 1.1;
  w.z = clamp(fighter.z + sideZ * 0.45, ARENA_BOUNDS.minZ + 1.2, ARENA_BOUNDS.maxZ - 1.2);
  w.vx = fighter.vx * 0.35 + sideX * 2.8 * impulseScale;
  w.vy = 3.2 * impulseScale;
  w.vz = fighter.vz * 0.35 + sideZ * 2.8 * impulseScale;

  const depleted = w.ammo <= 0;
  if (duel && depleted && Array.isArray(duel.weapons)) {
    const idx = duel.weapons.indexOf(w);
    if (idx >= 0) duel.weapons.splice(idx, 1);
    if (Array.isArray(duel.weaponRespawns)) {
      duel.weaponRespawns.push({ type: w.type, timer: 8.0 });
    }
  }

  if (events) {
    events.push({
      type: 'weapon_drop',
      fighterId: fighter.id,
      weaponId: w.id,
      weaponType: w.type,
      name: w.name,
      x: w.x,
      y: w.y,
      z: w.z,
      depleted
    });
  }
  return w;
}

/**
 * Casts a weapon stream ray against intact load-bearing walls so flame & water
 * jets stop realistically at solid masonry instead of shooting through buildings.
 */
function computeWeaponRayEnd(nx, ny, nz, dirX, dirY, dirZ, maxRange, env) {
  let bestDist = maxRange;
  let hitWall = false;
  let blockId = null;

  const blocks = env.blocks || [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b || b.destroyed || !b.isLoadBearing) continue;
    const minX = b.x - (b.w ?? 1.0) * 0.5;
    const maxX = b.x + (b.w ?? 1.0) * 0.5;
    const minY = (b.y ?? 1.4) - (b.h ?? 2.8) * 0.5;
    const maxY = (b.y ?? 1.4) + (b.h ?? 2.8) * 0.5;
    const minZ = b.z - (b.d ?? 0.3) * 0.5;
    const maxZ = b.z + (b.d ?? 0.3) * 0.5;

    let tmin = 0.0;
    let tmax = bestDist;

    if (Math.abs(dirX) < 1e-6) {
      if (nx < minX || nx > maxX) continue;
    } else {
      let t1 = (minX - nx) / dirX;
      let t2 = (maxX - nx) / dirX;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    if (Math.abs(dirY) < 1e-6) {
      if (ny < minY || ny > maxY) continue;
    } else {
      let t1 = (minY - ny) / dirY;
      let t2 = (maxY - ny) / dirY;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    if (Math.abs(dirZ) < 1e-6) {
      if (nz < minZ || nz > maxZ) continue;
    } else {
      let t1 = (minZ - nz) / dirZ;
      let t2 = (maxZ - nz) / dirZ;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    if (tmin > 0.15 && tmin < bestDist) {
      bestDist = tmin;
      hitWall = true;
      blockId = b.id;
    }
  }

  return { dist: bestDist, hitWall, blockId };
}

function stepGroundWeapons(duel, dt, env, events) {
  if (!Array.isArray(duel.weapons)) return;
  const tornadoes = env.hazards?.tornadoes || [];

  for (let i = 0; i < duel.weapons.length; i++) {
    const w = duel.weapons[i];
    if (w.heldBy != null) {
      const holder = duel.fighters[w.heldBy];
      if (holder) {
        w.x = holder.x;
        w.y = holder.y + 1.12;
        w.z = holder.z;
        w.yaw = holder.yaw;
      }
      continue;
    }

    w.pickupCooldown = Math.max(0, w.pickupCooldown - dt);
    w.bobPhase += dt * 2.8;
    w.yaw = normalizeAngle(w.yaw + dt * 0.95);

    // Tornado swirl can nudge ground weapons
    for (let ti = 0; ti < tornadoes.length; ti++) {
      const t = tornadoes[ti];
      if (!t || !t.active) continue;
      const res = computeTornadoBodyForce(t, { x: w.x, y: w.y + 0.35, z: w.z }, { x: w.vx, y: w.vy, z: w.vz }, 8.0, 0.35);
      if (res && res.inVortex) {
        w.vx += (res.fx / 8.0) * dt * 0.6;
        w.vy += (res.fy / 8.0) * dt * 0.5;
        w.vz += (res.fz / 8.0) * dt * 0.6;
        w.grounded = false;
      }
    }

    const groundY = typeof env.getGroundY === 'function'
      ? env.getGroundY(w.x, w.y + 0.5, w.z)
      : -0.18;

    if (!w.grounded || w.y > groundY + 0.02 || w.vy > 0.05) {
      w.vy -= GRAVITY * dt;
      w.x += w.vx * dt;
      w.y += w.vy * dt;
      w.z += w.vz * dt;
      if (w.y <= groundY) {
        w.y = groundY;
        if (w.vy < -2.6) {
          w.vy = -w.vy * 0.25;
          w.vx *= 0.55;
          w.vz *= 0.55;
        } else {
          w.vy = 0;
          w.vx *= 0.45;
          w.vz *= 0.45;
          w.grounded = true;
        }
      }
    } else {
      w.vx *= Math.exp(-8 * dt);
      w.vz *= Math.exp(-8 * dt);
      w.x += w.vx * dt;
      w.z += w.vz * dt;
    }

    if (w.x < ARENA_BOUNDS.minX + 1.2) {
      w.x = ARENA_BOUNDS.minX + 1.2;
      w.vx = Math.abs(w.vx) * 0.5;
    } else if (w.x > ARENA_BOUNDS.maxX - 1.2) {
      w.x = ARENA_BOUNDS.maxX - 1.2;
      w.vx = -Math.abs(w.vx) * 0.5;
    }
    if (w.z < ARENA_BOUNDS.minZ + 1.2) {
      w.z = ARENA_BOUNDS.minZ + 1.2;
      w.vz = Math.abs(w.vz) * 0.5;
    } else if (w.z > ARENA_BOUNDS.maxZ - 1.2) {
      w.z = ARENA_BOUNDS.maxZ - 1.2;
      w.vz = -Math.abs(w.vz) * 0.5;
    }
  }

  // Respawn depleted weapons onto open ground near the duel midpoint
  if (Array.isArray(duel.weaponRespawns) && duel.weaponRespawns.length > 0 && !duel.koState) {
    const f0 = duel.fighters[0];
    const f1 = duel.fighters[1];
    const midX = (f0.x + f1.x) * 0.5;
    const midZ = Math.max(4.0, (f0.z + f1.z) * 0.5);
    for (let i = duel.weaponRespawns.length - 1; i >= 0; i--) {
      const r = duel.weaponRespawns[i];
      r.timer -= dt;
      if (r.timer <= 0) {
        const offX = r.type === WEAPON_TYPES.FLAMETHROWER ? -2.6 : 2.6;
        const offZ = r.type === WEAPON_TYPES.FLAMETHROWER ? 1.8 : -1.2;
        const sx = clamp(midX + offX, ARENA_BOUNDS.minX + 1.8, ARENA_BOUNDS.maxX - 1.8);
        const sz = clamp(Math.max(3.6, midZ + offZ), ARENA_BOUNDS.minZ + 1.8, ARENA_BOUNDS.maxZ - 1.8);
        const sy = typeof env.getGroundY === 'function' ? env.getGroundY(sx, 1.0, sz) : -0.18;
        const spawned = spawnDuelWeapon(duel, r.type, sx, sy + 0.9, sz);
        if (spawned) {
          spawned.grounded = false;
          events.push({
            type: 'weapon_spawn',
            weaponId: spawned.id,
            weaponType: spawned.type,
            name: spawned.name,
            x: spawned.x,
            y: sy,
            z: spawned.z
          });
        }
        duel.weaponRespawns.splice(i, 1);
      }
    }
  }
}

/**
 * Finds nearest water source if fighter is on fire and wants to extinguish.
 */
function findNearestWaterPoint(fighter, env) {
  if (typeof env.getWaterAt !== 'function') return null;
  const samples = [
    [0, 0], [2.4, 0], [-2.4, 0], [0, 2.4], [0, -2.4],
    [4.5, 2.0], [-4.5, 2.0], [0, 5.2], [4.5, -2.0], [-4.5, -2.0]
  ];
  let best = null;
  for (let i = 0; i < samples.length; i++) {
    const sx = fighter.x + samples[i][0];
    const sz = fighter.z + samples[i][1];
    const w = env.getWaterAt(sx, fighter.y, sz);
    if (w && w.depth > 0.04) {
      const d = Math.hypot(samples[i][0], samples[i][1]);
      if (!best || d < best.dist) {
        best = { x: sx, z: sz, dist: d, depth: w.depth };
      }
    }
  }
  return best;
}

function applyDamage(duel, victim, attacker, amount, events, reason = '') {
  if (duel.koState || victim.state === 'ko') return;
  const dmg = Math.max(0, amount);
  if (dmg <= 0) return;
  victim.hp = Math.max(0, victim.hp - dmg);
  victim.hitFlash = 1.0;
  victim.rage = Math.min(100, victim.rage + dmg * 1.15);
  if (attacker && attacker.id !== victim.id) {
    victim.lastAttackerId = attacker.id;
    attacker.rage = Math.min(100, attacker.rage + dmg * 0.45);
  }

  if (victim.hp <= 0) {
    victim.state = 'ko';
    victim.stateTimer = 0;
    victim.actionLabel = 'KNOCKED OUT';
    victim.grapplingTarget = null;
    victim.grabbedBy = null;
    victim.heldProp = null;
    dropFighterWeapon(duel, victim, events, 0.9);

    const winner = duel.fighters[victim.id === 0 ? 1 : 0];
    winner.firingWeapon = false;
    if (winner.grapplingTarget === victim.id) {
      winner.grapplingTarget = null;
      winner.state = 'idle';
      winner.actionLabel = 'VICTORY!';
    }
    duel.scores[winner.id] = (duel.scores[winner.id] || 0) + 1;
    const msg = reason
      ? `🏆 ${winner.name} KOs ${victim.name} (${reason})!`
      : `🏆 ${winner.name} WINS Round ${duel.round}!`;
    duel.koState = {
      winnerId: winner.id,
      loserId: victim.id,
      timer: 0,
      rematchDelay: 4.5,
      message: msg
    };
    duel.lastCommentary = msg;
    duel.commentaryAge = 0;
    events.push({
      type: 'ko',
      winnerId: winner.id,
      loserId: victim.id,
      x: victim.x,
      y: victim.y + 0.9,
      z: victim.z,
      message: msg
    });
  }
}

function setCommentary(duel, events, text, fighterId = null, kind = 'combat') {
  duel.lastCommentary = text;
  duel.commentaryAge = 0;
  events.push({ type: 'commentary', text, fighterId, kind });
}

function launchFighter(victim, attacker, vx, vy, vz, tumbleScale = 1.0, duel = null, events = null) {
  if (victim.weapon) {
    dropFighterWeapon(duel, victim, events, 1.15);
  }
  victim.vx = vx;
  victim.vy = vy;
  victim.vz = vz;
  victim.grounded = false;
  victim.state = 'airborne';
  victim.stateTimer = 0;
  victim.grabbedBy = null;
  victim.grapplingTarget = null;
  victim.heldProp = null;
  victim.targetWeapon = null;
  victim.firingWeapon = false;
  victim.launchedById = attacker ? attacker.id : victim.lastAttackerId;
  victim.tumbleVx = (Math.abs(vz) + 3.0) * (vz >= 0 ? 1 : -1) * 1.15 * tumbleScale;
  victim.tumbleVz = -(Math.abs(vx) + 3.0) * (vx >= 0 ? 1 : -1) * 1.15 * tumbleScale;
  victim.actionLabel = 'LAUNCHED!';
}

function resolveFighterWallAndEnvCollisions(duel, fighter, opponent, env, events) {
  const speed = Math.hypot(fighter.vx, fighter.vy, fighter.vz);
  const isHighSpeed = fighter.state === 'airborne' || (fighter.state === 'dash' && speed > 6.5);
  const attacker = fighter.launchedById != null ? duel.fighters[fighter.launchedById] : opponent;

  // 1. Glass window collisions (shatter right through windows!)
  if (isHighSpeed && speed > 4.2 && env.windows) {
    for (let i = 0; i < env.windows.length; i++) {
      const w = env.windows[i];
      if (!w || w.broken) continue;
      const dx = fighter.x - w.x;
      const dz = fighter.z - w.z;
      const dy = (fighter.y + 0.95) - (w.y ?? 1.2);
      if (dx * dx + dz * dz < 1.15 * 1.15 && Math.abs(dy) < 1.35) {
        w.broken = true;
        duel.stats.totalWindowSmashes++;
        duel.stats.totalEnvHits++;
        if (attacker && attacker.id !== fighter.id) attacker.envHitsLanded++;
        const inv = 1 / (Math.hypot(fighter.vx, fighter.vz) || 1);
        events.push({
          type: 'window_smash',
          fighterId: fighter.id,
          windowId: w.id,
          x: w.x,
          y: w.y ?? (fighter.y + 1.0),
          z: w.z,
          dirX: fighter.vx * inv,
          dirZ: fighter.vz * inv,
          speed
        });
        applyDamage(duel, fighter, attacker, clamp(6 + speed * 0.55, 6, 15), events, 'Window Crash');
        setCommentary(duel, events, `🪟 ${fighter.name} crashed straight through a window!`, fighter.id, 'env');
        // Keep crashing through with slight speed dampening
        fighter.vx *= 0.82;
        fighter.vz *= 0.82;
        break;
      }
    }
  }

  // 2. Structural wall block collisions
  const blocks = env.blocks || [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b || b.destroyed || !b.isLoadBearing) continue;
    const halfW = (b.w ?? 1.0) * 0.5 + FIGHTER_RADIUS;
    const halfD = (b.d ?? 0.3) * 0.5 + FIGHTER_RADIUS;
    const minY = (b.y ?? 1.4) - (b.h ?? 2.8) * 0.5;
    const maxY = (b.y ?? 1.4) + (b.h ?? 2.8) * 0.5;

    // Vertical overlap check with fighter capsule
    if (fighter.y + FIGHTER_HEIGHT < minY + 0.1 || fighter.y > maxY - 0.1) continue;

    const dx = fighter.x - b.x;
    const dz = fighter.z - b.z;
    if (Math.abs(dx) >= halfW || Math.abs(dz) >= halfD) continue;

    // Overlap detected!
    if (isHighSpeed && speed > 5.8 && fighter.wallImpactCooldown <= 0) {
      fighter.wallImpactCooldown = 0.28;
      const wallDmg = clamp(0.42 + (speed - 5.8) * 0.095, 0.45, 1.35);
      const willBreach = wallDmg >= (b.hp ?? 1.0);
      const inv = 1 / (speed || 1);
      duel.stats.totalWallSmashes++;
      duel.stats.totalEnvHits++;
      if (attacker && attacker.id !== fighter.id) {
        attacker.envHitsLanded++;
        attacker.wallsSmashed++;
      }
      events.push({
        type: 'wall_smash',
        fighterId: fighter.id,
        blockId: b.id,
        x: b.x,
        y: clamp(fighter.y + 0.9, minY + 0.3, maxY - 0.3),
        z: b.z,
        dirX: fighter.vx * inv,
        dirY: fighter.vy * inv,
        dirZ: fighter.vz * inv,
        speed,
        damage: wallDmg
      });
      applyDamage(duel, fighter, attacker, clamp(7 + speed * 0.72, 8, 19), events, 'Wall Smash');
      setCommentary(
        duel,
        events,
        willBreach
          ? `🧱💥 ${fighter.name} SMASHED straight through a wall!`
          : `🧱 ${fighter.name} slammed hard into a brick wall!`,
        fighter.id,
        'env'
      );

      if (willBreach) {
        b.destroyed = true;
        // Burst right through the shattered wall!
        fighter.vx *= 0.62;
        fighter.vz *= 0.62;
        fighter.vy = Math.max(fighter.vy * 0.6, 1.6);
      } else {
        b.hp = Math.max(0.05, (b.hp ?? 1.0) - wallDmg);
        // Rebound off the cracked wall
        const penX = halfW - Math.abs(dx);
        const penZ = halfD - Math.abs(dz);
        if (penX < penZ) {
          const sgn = dx >= 0 ? 1 : -1;
          fighter.x = b.x + sgn * halfW;
          fighter.vx = -fighter.vx * 0.48 + sgn * 1.8;
        } else {
          const sgn = dz >= 0 ? 1 : -1;
          fighter.z = b.z + sgn * halfD;
          fighter.vz = -fighter.vz * 0.48 + sgn * 1.8;
        }
        fighter.vy = Math.max(fighter.vy * 0.5, 2.2);
      }
      break;
    } else {
      // Standard push-out for walking/circling fighters (or shoulder-bust if wall is weakened)
      const penX = halfW - Math.abs(dx);
      const penZ = halfD - Math.abs(dz);
      if (penX < penZ) {
        const sgn = dx >= 0 ? 1 : -1;
        fighter.x = b.x + sgn * halfW;
        if (fighter.vx * sgn < 0) fighter.vx = 0;
      } else {
        const sgn = dz >= 0 ? 1 : -1;
        fighter.z = b.z + sgn * halfD;
        if (fighter.vz * sgn < 0) fighter.vz = 0;
      }
    }
  }

  // 3. Furniture & Explosive Solvent Can collisions when launched at high speed
  if (isHighSpeed && speed > 4.4 && fighter.propImpactCooldown <= 0 && env.props) {
    for (let i = 0; i < env.props.length; i++) {
      const p = env.props[i];
      if (!p || !p.intact || p.heldBy != null) continue;
      if (p.kind !== 'furniture' && !p.explosive) continue;
      const hitRad = (p.radius ?? 0.55) + FIGHTER_RADIUS + 0.12;
      const dx = fighter.x - p.x;
      const dz = fighter.z - p.z;
      const dy = Math.abs(fighter.y - (p.y ?? 0));
      if (dx * dx + dz * dz < hitRad * hitRad && dy < 1.6) {
        p.intact = false;
        fighter.propImpactCooldown = 0.25;
        duel.stats.totalEnvHits++;
        if (attacker && attacker.id !== fighter.id) attacker.envHitsLanded++;
        const inv = 1 / (Math.hypot(fighter.vx, fighter.vz) || 1);
        events.push({
          type: 'furniture_smash',
          fighterId: fighter.id,
          propId: p.id,
          name: p.name || 'Furniture',
          x: p.x,
          y: (p.y ?? fighter.y) + 0.4,
          z: p.z,
          dirX: fighter.vx * inv,
          dirZ: fighter.vz * inv,
          explosive: Boolean(p.explosive),
          ref: p.ref ?? p.id
        });
        if (p.explosive) {
          // BLEVE blast throws fighter skyward and ignites them!
          fighter.burnTimer = Math.max(fighter.burnTimer, 5.5);
          applyDamage(duel, fighter, attacker, 24, events, 'Solvent Explosion');
          launchFighter(
            fighter,
            attacker,
            -fighter.vx * 0.4 + (fighter.id === 0 ? -4.5 : 4.5),
            9.2,
            -fighter.vz * 0.4 + 4.0,
            1.4,
            duel,
            events
          );
          setCommentary(duel, events, `💥🔥 ${fighter.name} crashed into ${p.name || 'Solvent Cans'} — MASSIVE BLAST!`, fighter.id, 'blast');
        } else {
          if (p.burning) {
            fighter.burnTimer = Math.max(fighter.burnTimer, 4.5);
          }
          applyDamage(duel, fighter, attacker, clamp(6 + speed * 0.45, 6, 14), events, `${p.name || 'Furniture'} Smash`);
          setCommentary(duel, events, `🪑 ${fighter.name} smashed through ${p.name || 'furniture'}!`, fighter.id, 'env');
          fighter.vx *= 0.84;
          fighter.vz *= 0.84;
        }
        break;
      }
    }
  }

  // 4. Street lamp posts & trees
  if (isHighSpeed && speed > 4.8 && fighter.wallImpactCooldown <= 0) {
    const lampPosts = env.hazards?.lampPosts || [];
    for (let i = 0; i < lampPosts.length; i++) {
      const lp = lampPosts[i];
      const dx = fighter.x - lp.x;
      const dz = fighter.z - lp.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.78 && fighter.y < 3.8) {
        fighter.wallImpactCooldown = 0.35;
        duel.stats.totalEnvHits++;
        if (attacker && attacker.id !== fighter.id) attacker.envHitsLanded++;
        const nx = d > 1e-4 ? dx / d : 1;
        const nz = d > 1e-4 ? dz / d : 0;
        fighter.vx = nx * Math.max(3.5, speed * 0.42);
        fighter.vz = nz * Math.max(3.5, speed * 0.42);
        fighter.vy = Math.max(fighter.vy, 3.0);
        events.push({ type: 'lamp_slam', fighterId: fighter.id, x: lp.x, y: fighter.y + 1.1, z: lp.z, speed });
        applyDamage(duel, fighter, attacker, clamp(7 + speed * 0.5, 7, 15), events, 'Streetlight Slam');
        setCommentary(duel, events, `⚡ ${fighter.name} wrapped around a steel streetlight!`, fighter.id, 'env');
        break;
      }
    }

    const trees = env.hazards?.trees || [];
    for (let i = 0; i < trees.length; i++) {
      const tr = trees[i];
      const rad = (tr.radius ?? 0.55) + FIGHTER_RADIUS;
      const dx = fighter.x - tr.x;
      const dz = fighter.z - tr.z;
      const d = Math.hypot(dx, dz);
      if (d < rad && fighter.y < 3.4) {
        fighter.wallImpactCooldown = 0.35;
        duel.stats.totalEnvHits++;
        if (attacker && attacker.id !== fighter.id) attacker.envHitsLanded++;
        const nx = d > 1e-4 ? dx / d : 1;
        const nz = d > 1e-4 ? dz / d : 0;
        fighter.vx = nx * Math.max(3.2, speed * 0.4);
        fighter.vz = nz * Math.max(3.2, speed * 0.4);
        fighter.vy = Math.max(fighter.vy, 2.8);
        events.push({ type: 'tree_slam', fighterId: fighter.id, x: tr.x, y: fighter.y + 1.0, z: tr.z, speed });
        applyDamage(duel, fighter, attacker, clamp(6 + speed * 0.48, 6, 14), events, 'Tree Impact');
        setCommentary(duel, events, `🌲 ${fighter.name} slammed into a yard tree!`, fighter.id, 'env');
        break;
      }
    }
  }
}

function stepProjectiles(duel, dt, env, events) {
  for (let i = duel.projectiles.length - 1; i >= 0; i--) {
    const proj = duel.projectiles[i];
    proj.age += dt;
    proj.vy -= GRAVITY * 0.85 * dt;
    proj.x += proj.vx * dt;
    proj.y += proj.vy * dt;
    proj.z += proj.vz * dt;
    proj.spinAngle += proj.spinSpeed * dt;

    let impacted = false;
    let hitFighter = null;

    // Check hit against opponent fighter
    const target = duel.fighters[proj.ownerId === 0 ? 1 : 0];
    const owner = duel.fighters[proj.ownerId];
    if (target && target.state !== 'ko') {
      const dx = proj.x - target.x;
      const dz = proj.z - target.z;
      const dy = proj.y - (target.y + 0.95);
      const hitR = FIGHTER_RADIUS + proj.radius + 0.22;
      if (dx * dx + dz * dz <= hitR * hitR && Math.abs(dy) <= 1.25) {
        impacted = true;
        hitFighter = target;
      }
    }

    // Check hit against walls
    if (!impacted && env.blocks) {
      for (let bi = 0; bi < env.blocks.length; bi++) {
        const b = env.blocks[bi];
        if (!b || b.destroyed || !b.isLoadBearing) continue;
        const hw = (b.w ?? 1.0) * 0.5 + proj.radius;
        const hd = (b.d ?? 0.3) * 0.5 + proj.radius;
        const hh = (b.h ?? 2.8) * 0.5;
        if (
          Math.abs(proj.x - b.x) < hw &&
          Math.abs(proj.z - b.z) < hd &&
          Math.abs(proj.y - (b.y ?? 1.4)) < hh
        ) {
          impacted = true;
          const spd = Math.hypot(proj.vx, proj.vy, proj.vz);
          const inv = 1 / (spd || 1);
          events.push({
            type: 'wall_smash',
            fighterId: proj.ownerId,
            blockId: b.id,
            x: b.x,
            y: proj.y,
            z: b.z,
            dirX: proj.vx * inv,
            dirY: proj.vy * inv,
            dirZ: proj.vz * inv,
            speed: spd,
            damage: proj.explosive ? 1.0 : 0.45
          });
          break;
        }
      }
    }

    // Check ground impact
    const groundY = typeof env.getGroundY === 'function'
      ? env.getGroundY(proj.x, proj.y + 0.3, proj.z)
      : -0.18;
    if (!impacted && proj.y <= groundY + proj.radius * 0.5) {
      proj.y = groundY + proj.radius * 0.5;
      impacted = true;
    }

    if (impacted || proj.age > 3.2) {
      const spd = Math.hypot(proj.vx, proj.vy, proj.vz);
      const inv = 1 / (spd || 1);
      events.push({
        type: 'prop_impact',
        attackerId: proj.ownerId,
        targetId: hitFighter ? hitFighter.id : null,
        propId: proj.propId,
        propKind: proj.propKind,
        name: proj.name,
        x: proj.x,
        y: proj.y,
        z: proj.z,
        dirX: proj.vx * inv,
        dirZ: proj.vz * inv,
        explosive: proj.explosive,
        burning: proj.burning,
        hitFighter: Boolean(hitFighter),
        ref: proj.ref
      });

      if (hitFighter) {
        duel.stats.totalEnvHits++;
        owner.envHitsLanded++;
        const baseDmg = proj.explosive ? 26 : (proj.burning ? 18 : (proj.propKind === 'furniture' ? 14 : 11));
        applyDamage(duel, hitFighter, owner, baseDmg, events, `${proj.name} Impact`);
        if (proj.burning || proj.explosive) {
          hitFighter.burnTimer = Math.max(hitFighter.burnTimer, 5.0);
        }
        const launchMult = proj.explosive ? 1.15 : 0.72;
        launchFighter(
          hitFighter,
          owner,
          proj.vx * launchMult,
          proj.explosive ? 8.4 : 4.8,
          proj.vz * launchMult,
          proj.explosive ? 1.35 : 0.95,
          duel,
          events
        );
        setCommentary(
          duel,
          events,
          proj.explosive
            ? `💥 ${owner.name} nailed ${hitFighter.name} with ${proj.name} — DETONATION!`
            : `🎯 ${owner.name} hurled ${proj.name} straight into ${hitFighter.name}!`,
          owner.id,
          proj.explosive ? 'blast' : 'prop'
        );
      } else if (proj.explosive) {
        // Splash damage if explosive detonates near opponent
        for (let fi = 0; fi < duel.fighters.length; fi++) {
          const f = duel.fighters[fi];
          const d = dist2D(proj.x, proj.z, f.x, f.z);
          if (d < 3.6 && Math.abs(proj.y - f.y) < 2.6) {
            const falloff = 1 - d / 3.6;
            applyDamage(duel, f, owner, 20 * falloff, events, 'Blast Shockwave');
            f.burnTimer = Math.max(f.burnTimer, 4.0 * falloff);
            const dx = f.x - proj.x;
            const dz = f.z - proj.z;
            const len = Math.hypot(dx, dz) || 1;
            launchFighter(f, owner, (dx / len) * 10.5 * falloff, 6.8 * falloff + 2.0, (dz / len) * 10.5 * falloff, 1.1, duel, events);
          }
        }
      }

      duel.projectiles.splice(i, 1);
    }
  }
}

function stepFighterEnvironmentalForces(duel, f, dt, env, events) {
  const other = duel.fighters[f.id === 0 ? 1 : 0];
  const attacker = f.launchedById != null ? duel.fighters[f.launchedById] : other;

  // 1. Water & Flood extinguishing / drag
  if (typeof env.getWaterAt === 'function') {
    const w = env.getWaterAt(f.x, f.y, f.z);
    if (w && w.depth > 0.04) {
      f.wetTimer = Math.max(f.wetTimer, 4.5);
      if (f.burnTimer > 0) {
        f.burnTimer = 0;
        events.push({ type: 'water_extinguish', fighterId: f.id, x: f.x, y: f.y + 0.6, z: f.z });
        setCommentary(duel, events, `💧 ${f.name} doused the flames in water!`, f.id, 'env');
      }
      // Current drag pushes fighter slightly
      f.vx += (w.flowX || 0) * 1.4 * dt;
      f.vz += (w.flowZ || 0) * 1.4 * dt;
    }
  }

  // 2. Active Fires & Extreme Room Temperature
  let inFire = false;
  const fires = env.hazards?.fires || [];
  for (let i = 0; i < fires.length; i++) {
    const fire = fires[i];
    const d = dist2D(f.x, f.z, fire.x, fire.z);
    if (d < 1.35 && Math.abs(f.y - (fire.y ?? 0)) < 1.6) {
      inFire = true;
      break;
    }
  }
  const ambientTemp = typeof env.getTempAt === 'function' ? env.getTempAt(f.x, f.y, f.z) : 22;
  if (inFire || ambientTemp > 210) {
    if (f.wetTimer > 0) {
      f.wetTimer = Math.max(0, f.wetTimer - dt * 2.5);
    } else {
      const wasBurning = f.burnTimer > 0;
      f.burnTimer = Math.max(f.burnTimer, inFire ? 4.2 : 2.5);
      if (!wasBurning) {
        duel.stats.totalEnvHits++;
        events.push({ type: 'fire_ignite', fighterId: f.id, x: f.x, y: f.y + 0.9, z: f.z });
        setCommentary(duel, events, `🔥 ${f.name} caught fire from the blaze!`, f.id, 'fire');
      }
    }
  }

  if (f.burnTimer > 0) {
    f.burnTimer = Math.max(0, f.burnTimer - dt);
    applyDamage(duel, f, attacker, 3.6 * dt, events, 'Burn');
  }
  if (f.wetTimer > 0) {
    f.wetTimer = Math.max(0, f.wetTimer - dt);
  }

  // 3. Tornado vortex force!
  const tornadoes = env.hazards?.tornadoes || [];
  for (let i = 0; i < tornadoes.length; i++) {
    const t = tornadoes[i];
    if (!t || !t.active) continue;
    const res = computeTornadoBodyForce(t, { x: f.x, y: f.y + 0.9, z: f.z }, { x: f.vx, y: f.vy, z: f.vz }, FIGHTER_MASS, 0.95);
    if (res && res.inVortex) {
      const scale = 1 / FIGHTER_MASS;
      f.vx += res.fx * scale * dt * 1.45;
      f.vy += res.fy * scale * dt * 1.55;
      f.vz += res.fz * scale * dt * 1.45;
      if (f.vy > 3.5 && f.state !== 'airborne' && f.state !== 'ko') {
        f.state = 'airborne';
        f.grounded = false;
        f.stateTimer = 0;
        f.actionLabel = 'IN TORNADO!';
        f.tumbleVx = 8.0;
        f.tumbleVz = -7.0;
        events.push({ type: 'tornado_catch', fighterId: f.id, x: f.x, y: f.y + 1.0, z: f.z });
        setCommentary(duel, events, `🌪️ ${f.name} got sucked into the Tornado!`, f.id, 'env');
      }
    }
  }

  // 4. Flash flood bore wave
  const flood = env.hazards?.flashFlood;
  if (flood && flood.active && flood.intensity > 0.05) {
    const res = computeFloodBodyForce(flood, { x: f.x, y: f.y + 0.5, z: f.z }, { x: f.vx, y: f.vy, z: f.vz }, FIGHTER_MASS, 0.5);
    if (res && res.inFlood) {
      const scale = 1 / FIGHTER_MASS;
      f.vx += res.fx * scale * dt * 0.95;
      f.vz += res.fz * scale * dt * 0.95;
      f.wetTimer = Math.max(f.wetTimer, 4.0);
      if (f.burnTimer > 0) {
        f.burnTimer = 0;
        events.push({ type: 'water_extinguish', fighterId: f.id, x: f.x, y: f.y + 0.6, z: f.z });
      }
    }
  }

  // 5. Earthquake stagger
  const quake = env.hazards?.earthquake;
  if (quake && quake.active && quake.intensity > 0.25 && f.grounded && f.state !== 'airborne' && f.state !== 'ko') {
    const shake = quake.intensity * 10.0;
    f.vx += Math.sin(duel.elapsed * 29 + f.id * 3.1) * shake * dt;
    f.vz += Math.cos(duel.elapsed * 23 + f.id * 2.2) * shake * dt;
  }
}

/**
 * Advances the Duel simulation by `dt` seconds and returns an array of
 * structured gameplay/environmental events for rendering, destruction, and audio.
 */
export function stepDuel(duel, rawDt, env = {}) {
  const events = [];
  if (!duel || !duel.active) return events;
  const dt = clamp(rawDt, 0.001, 0.05);
  duel.elapsed += dt;
  duel.commentaryAge += dt;

  // Handle KO celebration & auto-rematch timer
  if (duel.koState) {
    duel.koState.timer += dt;
    stepProjectiles(duel, dt, env, events);
    stepGroundWeapons(duel, dt, env, events);
    // Keep physics settling for the knocked-out fighter
    for (let i = 0; i < duel.fighters.length; i++) {
      const f = duel.fighters[i];
      f.firingWeapon = false;
      f.hitFlash = Math.max(0, f.hitFlash - dt * 3.5);
      const groundY = typeof env.getGroundY === 'function' ? env.getGroundY(f.x, f.y + 0.5, f.z) : -0.18;
      if (!f.grounded || f.y > groundY + 0.02) {
        f.vy -= GRAVITY * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.z += f.vz * dt;
        if (f.y <= groundY) {
          f.y = groundY;
          f.vy = 0;
          f.vx *= 0.45;
          f.vz *= 0.45;
          f.grounded = true;
        }
      } else {
        f.vx *= Math.exp(-8 * dt);
        f.vz *= Math.exp(-8 * dt);
        f.x += f.vx * dt;
        f.z += f.vz * dt;
      }
      f.x = clamp(f.x, ARENA_BOUNDS.minX, ARENA_BOUNDS.maxX);
      f.z = clamp(f.z, ARENA_BOUNDS.minZ, ARENA_BOUNDS.maxZ);
    }
    return events;
  }

  // Step thrown environmental projectiles & ground weapon pickups
  stepProjectiles(duel, dt, env, events);
  stepGroundWeapons(duel, dt, env, events);

  // Step each fighter's AI, combat actions, physics, and environmental coupling
  for (let i = 0; i < duel.fighters.length; i++) {
    const f = duel.fighters[i];
    const opp = duel.fighters[i === 0 ? 1 : 0];

    f.firingWeapon = false;
    f.stateTimer += dt;
    f.actionCooldown = Math.max(0, f.actionCooldown - dt);
    f.throwCooldown = Math.max(0, f.throwCooldown - dt);
    f.propCooldown = Math.max(0, f.propCooldown - dt);
    f.strikeCooldown = Math.max(0, f.strikeCooldown - dt);
    f.weaponCooldown = Math.max(0, f.weaponCooldown - dt);
    f.weaponPickupCooldown = Math.max(0, f.weaponPickupCooldown - dt);
    f.wallImpactCooldown = Math.max(0, f.wallImpactCooldown - dt);
    f.propImpactCooldown = Math.max(0, f.propImpactCooldown - dt);
    f.stunTimer = Math.max(0, f.stunTimer - dt);
    f.hitFlash = Math.max(0, f.hitFlash - dt * 3.5);
    f.stamina = Math.min(f.maxStamina, f.stamina + 14.0 * dt);

    stepFighterEnvironmentalForces(duel, f, dt, env, events);
    if (duel.koState) break;

    const dx = opp.x - f.x;
    const dz = opp.z - f.z;
    const horizDist = Math.hypot(dx, dz) || 1e-4;
    const dirToOppX = dx / horizDist;
    const dirToOppZ = dz / horizDist;
    const yawToOpp = Math.atan2(dx, dz);

    // State machine
    if (f.state === 'grabbed') {
      // Position is controlled by the grappler!
      const grappler = duel.fighters[f.grabbedBy ?? opp.id];
      if (!grappler || grappler.state !== 'grappling' || grappler.grapplingTarget !== f.id) {
        f.state = 'recover';
        f.stateTimer = 0;
        f.grabbedBy = null;
      } else {
        const hoist = clamp(grappler.stateTimer / 0.42, 0, 1);
        const fwdX = Math.sin(grappler.yaw);
        const fwdZ = Math.cos(grappler.yaw);
        f.x = grappler.x + fwdX * (0.72 * (1 - hoist * 0.55));
        f.z = grappler.z + fwdZ * (0.72 * (1 - hoist * 0.55));
        f.y = grappler.y + 0.35 + hoist * 1.48;
        f.vx = 0;
        f.vy = 0;
        f.vz = 0;
        f.grounded = false;
        f.yaw = normalizeAngle(grappler.yaw + Math.PI);
        f.tumbleZ = Math.PI * 0.45 * hoist;
        f.actionLabel = 'GRABBED!';
      }
      continue;
    }

    if (f.state === 'grappling') {
      const target = duel.fighters[f.grapplingTarget ?? opp.id];
      if (!target || target.state !== 'grabbed') {
        f.state = 'approach';
        f.stateTimer = 0;
        f.grapplingTarget = null;
        continue;
      }
      // Spin toward the chosen environmental throw target!
      if (!f.plannedThrow) {
        f.plannedThrow = evaluateEnvironmentalThrowTarget(f, target, env);
      }
      const targetYaw = Math.atan2(f.plannedThrow.dirX, f.plannedThrow.dirZ);
      f.yaw = lerpAngle(f.yaw, targetYaw, dt * 9.5);
      f.vx *= Math.exp(-10 * dt);
      f.vz *= Math.exp(-10 * dt);
      f.actionLabel = f.plannedThrow.label;

      // Release the throw after dramatic hoist wind-up!
      if (f.stateTimer >= 0.52) {
        const plan = f.plannedThrow;
        const speed = plan.launchSpeed;
        const vx = plan.dirX * speed;
        const vz = plan.dirZ * speed;
        const vy = plan.loftY;

        launchFighter(target, f, vx, vy, vz, 1.15, duel, events);
        // Transfer fire if grappler was burning!
        if (f.burnTimer > 0.5) {
          target.burnTimer = Math.max(target.burnTimer, 3.5);
        }
        applyDamage(duel, target, f, 6.0, events, plan.label);

        f.throwsLanded++;
        duel.stats.totalThrows++;
        f.grapplingTarget = null;
        f.plannedThrow = null;
        f.throwCooldown = 1.65;
        f.actionCooldown = 0.42;
        f.state = 'recover';
        f.stateTimer = 0;
        f.actionLabel = 'THREW FOE!';

        events.push({
          type: 'throw_launch',
          attackerId: f.id,
          targetId: target.id,
          targetKind: plan.type,
          label: plan.label,
          x: f.x,
          y: f.y + 1.4,
          z: f.z,
          vx,
          vy,
          vz
        });
        setCommentary(
          duel,
          events,
          `🤼 ${f.name} hurled ${target.name} (${plan.label})!`,
          f.id,
          'throw'
        );
      }
    } else if (f.state === 'airborne') {
      f.tumbleX += f.tumbleVx * dt;
      f.tumbleZ += f.tumbleVz * dt;
      f.actionLabel = 'AIRBORNE';
    } else if (f.state === 'knockdown') {
      f.vx *= Math.exp(-7 * dt);
      f.vz *= Math.exp(-7 * dt);
      f.actionLabel = 'KNOCKDOWN';
      if (f.stateTimer >= 0.65) {
        f.state = 'recover';
        f.stateTimer = 0;
        f.tumbleX = 0;
        f.tumbleZ = 0;
      }
    } else if (f.state === 'recover') {
      f.vx *= Math.exp(-9 * dt);
      f.vz *= Math.exp(-9 * dt);
      f.tumbleX *= Math.exp(-12 * dt);
      f.tumbleZ *= Math.exp(-12 * dt);
      f.yaw = lerpAngle(f.yaw, yawToOpp, dt * 8);
      if (f.stateTimer >= 0.34) {
        f.state = 'approach';
        f.stateTimer = 0;
        f.tumbleX = 0;
        f.tumbleZ = 0;
      }
    } else if (f.state === 'pickup_weapon') {
      const w = f.targetWeapon;
      if (!w || w.heldBy != null || w.ammo <= 0 || f.weapon || f.stateTimer > 3.0) {
        f.targetWeapon = null;
        f.state = 'approach';
        f.stateTimer = 0;
      } else {
        const wdx = w.x - f.x;
        const wdz = w.z - f.z;
        const wd = Math.hypot(wdx, wdz) || 1e-4;
        f.yaw = lerpAngle(f.yaw, Math.atan2(wdx, wdz), dt * 12);
        f.actionLabel = `GRAB ${w.type === WEAPON_TYPES.FLAMETHROWER ? 'FLAMER' : 'WATERGUN'}`;
        if (wd < 1.25 && Math.abs((w.y ?? f.y) - f.y) < 1.8) {
          w.heldBy = f.id;
          w.grounded = false;
          w.vx = 0;
          w.vy = 0;
          w.vz = 0;
          f.weapon = w;
          f.targetWeapon = null;
          f.weaponCooldown = 0.16;
          f.state = 'approach';
          f.stateTimer = 0;
          f.vx *= 0.4;
          f.vz *= 0.4;
          duel.stats.totalWeaponPickups++;
          events.push({
            type: 'weapon_pickup',
            fighterId: f.id,
            weaponId: w.id,
            weaponType: w.type,
            name: w.name,
            x: w.x,
            y: f.y + 0.9,
            z: w.z
          });
          if (w.type === WEAPON_TYPES.WATERGUN && f.burnTimer > 0) {
            f.burnTimer = 0;
            f.wetTimer = Math.max(f.wetTimer, 4.2);
            w.ammo = Math.max(0, w.ammo - 8);
            events.push({ type: 'water_extinguish', fighterId: f.id, x: f.x, y: f.y + 0.9, z: f.z });
            setCommentary(duel, events, `💦 ${f.name} grabbed the Watergun and doused the flames!`, f.id, 'weapon');
          } else {
            const icon = w.type === WEAPON_TYPES.FLAMETHROWER ? '🔥' : '💦';
            setCommentary(duel, events, `${icon} ${f.name} picked up the ${w.name}!`, f.id, 'weapon');
          }
        } else {
          const runSpd = 6.5;
          f.vx += ((wdx / wd) * runSpd - f.vx) * clamp(dt * 9.5, 0, 1);
          f.vz += ((wdz / wd) * runSpd - f.vz) * clamp(dt * 9.5, 0, 1);
          f.animPhase += dt * 13;
        }
      }
    } else if (f.state === 'firing_weapon') {
      const w = f.weapon;
      if (!w || w.ammo <= 0 || opp.state === 'ko') {
        if (w && w.ammo <= 0) {
          const emptyName = w.name;
          dropFighterWeapon(duel, f, events, 0.75);
          setCommentary(duel, events, `💨 ${f.name}'s ${emptyName} ran dry!`, f.id, 'weapon');
        }
        f.firingWeapon = false;
        f.weaponFireTimer = 0;
        f.hydroPressureTime = 0;
        f.state = 'approach';
        f.stateTimer = 0;
      } else {
        const spec = WEAPON_SPECS[w.type];
        f.yaw = lerpAngle(f.yaw, yawToOpp, dt * 11);
        f.weaponFireTimer += dt;
        w.ammo = Math.max(0, w.ammo - spec.drainRate * dt);

        // Mobile strafing & kiting while blasting
        const perpX = -dirToOppZ * f.strafeSign;
        const perpZ = dirToOppX * f.strafeSign;
        const idealDist = w.type === WEAPON_TYPES.FLAMETHROWER ? 4.2 : 5.0;
        const radial = horizDist < idealDist - 0.9 ? -0.65 : (horizDist > idealDist + 1.0 ? 0.55 : 0);
        const moveX = dirToOppX * radial + perpX * 0.55;
        const moveZ = dirToOppZ * radial + perpZ * 0.55;
        const ml = Math.hypot(moveX, moveZ) || 1;
        f.vx += ((moveX / ml) * 3.1 - f.vx) * clamp(dt * 7.5, 0, 1);
        f.vz += ((moveZ / ml) * 3.1 - f.vz) * clamp(dt * 7.5, 0, 1);
        f.animPhase += dt * (Math.hypot(f.vx, f.vz) * 1.9);

        // Compute nozzle origin and stream vector
        const fwdX = Math.sin(f.yaw);
        const fwdZ = Math.cos(f.yaw);
        const rightX = Math.cos(f.yaw);
        const rightZ = -Math.sin(f.yaw);
        const nx = f.x + fwdX * 0.72 + rightX * 0.22;
        const ny = f.y + 1.18;
        const nz = f.z + fwdZ * 0.72 + rightZ * 0.22;

        const aimDx = opp.x - nx;
        const aimDy = (opp.y + 1.0) - ny;
        const aimDz = opp.z - nz;
        const aimLen = Math.hypot(aimDx, aimDy, aimDz) || 1;
        let sdx = aimDx / aimLen;
        let sdy = clamp(aimDy / aimLen, -0.45, 0.45);
        let sdz = aimDz / aimLen;
        // Blend with facing direction so rapid flanking can evade stream briefly
        sdx = sdx * 0.72 + fwdX * 0.28;
        sdz = sdz * 0.72 + fwdZ * 0.28;
        const slen = Math.hypot(sdx, sdy, sdz) || 1;
        sdx /= slen;
        sdy /= slen;
        sdz /= slen;

        const rayRes = computeWeaponRayEnd(nx, ny, nz, sdx, sdy, sdz, spec.range, env);
        let streamDist = rayRes.dist;

        // Check cone hit against opponent
        const toOppX = opp.x - nx;
        const toOppY = (opp.y + 0.95) - ny;
        const toOppZ = opp.z - nz;
        const proj = toOppX * sdx + toOppY * sdy + toOppZ * sdz;
        let hitOpp = false;
        if (opp.state !== 'ko' && opp.state !== 'grabbed' && proj > 0.15 && proj <= rayRes.dist + 0.35) {
          const cx = nx + sdx * proj;
          const cy = ny + sdy * proj;
          const cz = nz + sdz * proj;
          const perpD = Math.hypot(opp.x - cx, opp.z - cz);
          if (perpD <= spec.coneRadius && Math.abs((opp.y + 0.95) - cy) <= 1.35) {
            hitOpp = true;
            streamDist = Math.min(streamDist, proj);
          }
        }

        const endX = nx + sdx * streamDist;
        const endY = ny + sdy * streamDist;
        const endZ = nz + sdz * streamDist;

        f.firingWeapon = true;
        f.weaponNozzleX = nx;
        f.weaponNozzleY = ny;
        f.weaponNozzleZ = nz;
        f.weaponAimX = endX;
        f.weaponAimY = endY;
        f.weaponAimZ = endZ;
        f.actionLabel = w.type === WEAPON_TYPES.FLAMETHROWER ? '🔥 FLAMETHROWER' : '💦 WATERGUN';

        if (hitOpp) {
          if (!f._burstHitCounted) {
            f._burstHitCounted = true;
            f.weaponHitsLanded++;
            if (w.type === WEAPON_TYPES.FLAMETHROWER) duel.stats.totalFlamethrowerHits++;
            else duel.stats.totalWatergunHits++;
          }

          if (w.type === WEAPON_TYPES.FLAMETHROWER) {
            applyDamage(duel, opp, f, spec.dps * dt, events, 'Flamethrower');
            if (opp.wetTimer > 0) {
              opp.wetTimer = Math.max(0, opp.wetTimer - dt * 4.5);
            } else {
              const wasBurning = opp.burnTimer > 0;
              opp.burnTimer = Math.max(opp.burnTimer, 4.8);
              if (!wasBurning) {
                duel.stats.totalEnvHits++;
                f.envHitsLanded++;
                events.push({ type: 'fire_ignite', fighterId: opp.id, x: opp.x, y: opp.y + 0.9, z: opp.z });
                setCommentary(duel, events, `🔥 ${f.name} roasted ${opp.name} with the Flamethrower!`, f.id, 'fire');
              }
            }
            opp.vx += sdx * spec.knockback * dt;
            opp.vz += sdz * spec.knockback * dt;
          } else {
            applyDamage(duel, opp, f, spec.dps * dt, events, 'Watergun Blast');
            opp.wetTimer = Math.max(opp.wetTimer, 5.5);
            if (opp.burnTimer > 0) {
              opp.burnTimer = 0;
              events.push({ type: 'water_extinguish', fighterId: opp.id, x: opp.x, y: opp.y + 0.9, z: opp.z });
              setCommentary(duel, events, `💦 ${f.name} extinguished ${opp.name} with the Watergun!`, f.id, 'weapon');
            }
            opp.vx += sdx * spec.knockback * dt;
            opp.vz += sdz * spec.knockback * dt;
            f.hydroPressureTime += dt;
            if (f.hydroPressureTime >= 0.48 && opp.state !== 'airborne' && opp.state !== 'grabbed' && opp.state !== 'ko') {
              f.hydroPressureTime = 0;
              duel.stats.totalEnvHits++;
              f.envHitsLanded++;
              launchFighter(opp, f, sdx * 10.2, 3.8, sdz * 10.2, 0.85, duel, events);
              setCommentary(duel, events, `💦💥 ${f.name} hydro-blasted ${opp.name} off their feet!`, f.id, 'weapon');
            }
          }
        } else {
          f.hydroPressureTime = Math.max(0, f.hydroPressureTime - dt * 0.5);
        }

        events.push({
          type: 'weapon_stream',
          fighterId: f.id,
          targetId: hitOpp ? opp.id : null,
          weaponId: w.id,
          weaponType: w.type,
          x: nx,
          y: ny,
          z: nz,
          endX,
          endY,
          endZ,
          dirX: sdx,
          dirY: sdy,
          dirZ: sdz,
          hitFighter: hitOpp,
          hitWall: rayRes.hitWall,
          dt
        });

        if (w.ammo <= 0) {
          const emptyName = w.name;
          dropFighterWeapon(duel, f, events, 0.75);
          setCommentary(duel, events, `💨 ${f.name}'s ${emptyName} ran dry!`, f.id, 'weapon');
          f.state = 'approach';
          f.stateTimer = 0;
        } else if (f.weaponFireTimer >= spec.burstDuration || horizDist > spec.range + 1.8) {
          f.weaponCooldown = spec.fireCooldown;
          f.weaponFireTimer = 0;
          f.hydroPressureTime = 0;
          f.state = 'approach';
          f.stateTimer = 0;
        }
      }
    } else if (f.state === 'pickup_prop') {
      const p = f.targetProp;
      if (!p || !p.intact || p.heldBy != null || f.stateTimer > 2.4) {
        f.targetProp = null;
        f.state = 'approach';
        f.stateTimer = 0;
      } else {
        const pdx = p.x - f.x;
        const pdz = p.z - f.z;
        const pd = Math.hypot(pdx, pdz) || 1e-4;
        f.yaw = lerpAngle(f.yaw, Math.atan2(pdx, pdz), dt * 11);
        f.actionLabel = `GRAB ${p.name || 'PROP'}`;
        if (pd < 1.18) {
          // Picked it up!
          p.heldBy = f.id;
          p.intact = false;
          f.heldProp = {
            propId: p.id,
            propKind: p.kind,
            name: p.name || 'Debris',
            radius: p.radius ?? 0.38,
            explosive: Boolean(p.explosive),
            burning: Boolean(p.burning),
            ref: p.ref ?? p.id
          };
          f.targetProp = null;
          f.state = 'carrying_prop';
          f.stateTimer = 0;
          f.vx *= 0.3;
          f.vz *= 0.3;
          events.push({
            type: 'prop_pickup',
            fighterId: f.id,
            propId: f.heldProp.propId,
            propKind: f.heldProp.propKind,
            name: f.heldProp.name,
            x: p.x,
            y: (p.y ?? f.y) + 0.5,
            z: p.z,
            ref: f.heldProp.ref
          });
        } else {
          const runSpd = 6.2;
          f.vx += ((pdx / pd) * runSpd - f.vx) * clamp(dt * 9, 0, 1);
          f.vz += ((pdz / pd) * runSpd - f.vz) * clamp(dt * 9, 0, 1);
          f.animPhase += dt * 12;
        }
      }
    } else if (f.state === 'carrying_prop') {
      f.yaw = lerpAngle(f.yaw, yawToOpp, dt * 12);
      f.vx *= Math.exp(-8 * dt);
      f.vz *= Math.exp(-8 * dt);
      f.actionLabel = `HURLING ${f.heldProp?.name || 'PROP'}`;

      if (f.stateTimer >= 0.42 && f.heldProp) {
        const hp = f.heldProp;
        // Lead prediction on moving opponent
        const leadT = clamp(horizDist / 16.5, 0.08, 0.55);
        const aimX = opp.x + opp.vx * leadT * 0.55;
        const aimY = opp.y + 1.05 + opp.vy * leadT * 0.35;
        const aimZ = opp.z + opp.vz * leadT * 0.55;
        const startX = f.x + Math.sin(f.yaw) * 0.55;
        const startY = f.y + 1.95;
        const startZ = f.z + Math.cos(f.yaw) * 0.55;

        const adx = aimX - startX;
        const ady = aimY - startY;
        const adz = aimZ - startZ;
        const ad = Math.hypot(adx, adz) || 1;
        const flightTime = clamp(ad / 16.5, 0.22, 0.85);
        const pvx = adx / flightTime;
        const pvz = adz / flightTime;
        const pvy = (ady + 0.5 * GRAVITY * 0.85 * flightTime * flightTime) / flightTime;

        duel.projectiles.push({
          id: duel.nextProjectileId++,
          ownerId: f.id,
          propId: hp.propId,
          propKind: hp.propKind,
          name: hp.name,
          radius: hp.radius,
          explosive: hp.explosive,
          burning: hp.burning || f.burnTimer > 0.5,
          ref: hp.ref,
          x: startX,
          y: startY,
          z: startZ,
          vx: pvx,
          vy: clamp(pvy, 1.5, 14.5),
          vz: pvz,
          spinAngle: 0,
          spinSpeed: 11.5,
          age: 0
        });

        f.propsThrown++;
        duel.stats.totalPropThrows++;
        f.heldProp = null;
        f.propCooldown = 2.8;
        f.actionCooldown = 0.35;
        f.state = 'recover';
        f.stateTimer = 0;

        events.push({
          type: 'prop_throw',
          fighterId: f.id,
          propId: hp.propId,
          propKind: hp.propKind,
          name: hp.name,
          x: startX,
          y: startY,
          z: startZ,
          vx: pvx,
          vy: clamp(pvy, 1.5, 14.5),
          vz: pvz,
          ref: hp.ref
        });
        setCommentary(duel, events, `🚀 ${f.name} hurled ${hp.name} at ${opp.name}!`, f.id, 'prop');
      }
    } else if (f.state === 'dash') {
      // Shoulder-ram / flying dropkick lunge!
      f.yaw = lerpAngle(f.yaw, yawToOpp, dt * 8);
      f.actionLabel = 'SHOULDER RAM';
      if (horizDist < 1.35 && Math.abs(f.y - opp.y) < 1.5 && opp.state !== 'grabbed') {
        // Impact! Either transition into a grapple-throw or blast opponent flying!
        const preferGrapple = f.throwCooldown <= 0 && opp.state !== 'airborne' && (f.id + Math.floor(duel.elapsed * 3)) % 3 !== 0;
        if (preferGrapple) {
          f.state = 'grappling';
          f.stateTimer = 0;
          f.grapplingTarget = opp.id;
          f.plannedThrow = evaluateEnvironmentalThrowTarget(f, opp, env);
          if (opp.weapon) dropFighterWeapon(duel, opp, events, 0.85);
          opp.state = 'grabbed';
          opp.stateTimer = 0;
          opp.grabbedBy = f.id;
          opp.heldProp = null;
          opp.targetWeapon = null;
          opp.firingWeapon = false;
          events.push({ type: 'grapple_start', attackerId: f.id, targetId: opp.id, x: f.x, y: f.y + 1.1, z: f.z });
        } else {
          // Heavy launching shoulder tackle toward best env target!
          const plan = evaluateEnvironmentalThrowTarget(f, opp, env);
          const launchDirX = dirToOppX * 0.65 + plan.dirX * 0.35;
          const launchDirZ = dirToOppZ * 0.65 + plan.dirZ * 0.35;
          const len = Math.hypot(launchDirX, launchDirZ) || 1;
          const dmg = 9.5 + (f.rage > 55 ? 3.5 : 0);
          applyDamage(duel, opp, f, dmg, events, 'Shoulder Ram');
          launchFighter(opp, f, (launchDirX / len) * 12.2, 5.2, (launchDirZ / len) * 12.2, 1.0, duel, events);
          events.push({
            type: 'strike_hit',
            attackerId: f.id,
            targetId: opp.id,
            heavy: true,
            damage: dmg,
            x: (f.x + opp.x) * 0.5,
            y: f.y + 1.1,
            z: (f.z + opp.z) * 0.5,
            dirX: launchDirX / len,
            dirZ: launchDirZ / len
          });
          setCommentary(duel, events, `💥 ${f.name} blasted ${opp.name} with a Shoulder Ram!`, f.id, 'strike');
          f.state = 'recover';
          f.stateTimer = 0;
          f.actionCooldown = 0.45;
          f.vx *= 0.25;
          f.vz *= 0.25;
        }
      } else if (f.stateTimer >= 0.45) {
        f.state = 'approach';
        f.stateTimer = 0;
      }
    } else if (f.state === 'attack_strike') {
      f.yaw = lerpAngle(f.yaw, yawToOpp, dt * 12);
      f.vx *= Math.exp(-8 * dt);
      f.vz *= Math.exp(-8 * dt);
      f.actionLabel = 'UPPERCUT';
      if (f.stateTimer >= 0.16 && f.strikeCooldown <= 0) {
        f.strikeCooldown = 0.65;
        if (horizDist < 1.85 && Math.abs(f.y - opp.y) < 1.6 && opp.state !== 'grabbed') {
          const plan = evaluateEnvironmentalThrowTarget(f, opp, env);
          const bx = dirToOppX * 0.6 + plan.dirX * 0.4;
          const bz = dirToOppZ * 0.6 + plan.dirZ * 0.4;
          const bl = Math.hypot(bx, bz) || 1;
          const heavy = f.rage >= 45;
          const dmg = heavy ? 11.5 : 7.5;
          applyDamage(duel, opp, f, dmg, events, heavy ? 'Power Uppercut' : 'Strike');
          if (heavy) {
            f.rage = Math.max(0, f.rage - 35);
            launchFighter(opp, f, (bx / bl) * 11.8, 6.6, (bz / bl) * 11.8, 1.15, duel, events);
            setCommentary(duel, events, `⚡ ${f.name} launched ${opp.name} sky-high!`, f.id, 'strike');
          } else {
            opp.vx += (bx / bl) * 6.5;
            opp.vz += (bz / bl) * 6.5;
            opp.vy = Math.max(opp.vy, 2.4);
            opp.grounded = false;
            opp.stunTimer = 0.22;
          }
          events.push({
            type: 'strike_hit',
            attackerId: f.id,
            targetId: opp.id,
            heavy,
            damage: dmg,
            x: (f.x + opp.x) * 0.5,
            y: f.y + 1.15,
            z: (f.z + opp.z) * 0.5,
            dirX: bx / bl,
            dirZ: bz / bl
          });
        }
        f.state = 'recover';
        f.stateTimer = 0;
      }
    } else {
      // Tactical decision-making in 'approach' / 'circle' / 'idle'
      f.yaw = lerpAngle(f.yaw, yawToOpp, dt * 10);
      f.strafeTimer -= dt;
      if (f.strafeTimer <= 0) {
        f.strafeSign = -f.strafeSign;
        f.strafeTimer = 1.1 + ((f.id * 0.47 + duel.elapsed * 0.31) % 1.2);
      }

      // Priority 0: Fire held Flamethrower / Watergun when in effective range!
      let decidedAction = false;
      if (f.weapon && f.weapon.ammo > 0) {
        const spec = WEAPON_SPECS[f.weapon.type];
        if (
          f.weaponCooldown <= 0 &&
          horizDist <= spec.range + 0.4 &&
          Math.abs(f.y - opp.y) < 2.5 &&
          opp.state !== 'grabbed' &&
          opp.state !== 'ko'
        ) {
          f.state = 'firing_weapon';
          f.stateTimer = 0;
          f.weaponFireTimer = 0;
          f.hydroPressureTime = 0;
          f._burstHitCounted = false;
          decidedAction = true;
        }
      } else if (f.weapon && f.weapon.ammo <= 0) {
        dropFighterWeapon(duel, f, events, 0.7);
      }

      // Priority 0.5: Race to pick up a ground Flamethrower or Watergun!
      if (
        !decidedAction &&
        !f.weapon &&
        f.weaponPickupCooldown <= 0 &&
        f.actionCooldown <= 0 &&
        opp.state !== 'grabbed'
      ) {
        const weaponChoice = chooseBestGroundWeapon(f, opp, duel, env);
        if (
          weaponChoice &&
          weaponChoice.score > 28 &&
          (horizDist > 1.85 || (f.burnTimer > 0.5 && weaponChoice.weapon.type === WEAPON_TYPES.WATERGUN))
        ) {
          f.targetWeapon = weaponChoice.weapon;
          f.state = 'pickup_weapon';
          f.stateTimer = 0;
          f.actionLabel = `GRAB ${weaponChoice.weapon.type === WEAPON_TYPES.FLAMETHROWER ? 'FLAMER' : 'WATERGUN'}`;
          decidedAction = true;
        }
      }

      // Priority 1: If burning and water is right nearby, dive into water to extinguish!
      if (!decidedAction && f.burnTimer > 1.5 && horizDist > 2.2) {
        const waterSpot = findNearestWaterPoint(f, env);
        if (waterSpot && waterSpot.dist < 5.5) {
          const wx = waterSpot.x - f.x;
          const wz = waterSpot.z - f.z;
          const wd = Math.hypot(wx, wz) || 1;
          f.vx += ((wx / wd) * 6.4 - f.vx) * clamp(dt * 8, 0, 1);
          f.vz += ((wz / wd) * 6.4 - f.vz) * clamp(dt * 8, 0, 1);
          f.yaw = lerpAngle(f.yaw, Math.atan2(wx, wz), dt * 10);
          f.animPhase += dt * 13;
          f.actionLabel = 'SEEKING WATER';
        }
      }

      // Priority 2: Close range grapple & environmental throw!
      if (
        !decidedAction &&
        f.actionCooldown <= 0 &&
        horizDist < 1.65 &&
        Math.abs(f.y - opp.y) < 1.4 &&
        opp.state !== 'airborne' &&
        opp.state !== 'grabbed' &&
        opp.state !== 'grappling'
      ) {
        if (f.throwCooldown <= 0 && f.stamina >= 20) {
          f.stamina -= 20;
          f.state = 'grappling';
          f.stateTimer = 0;
          f.grapplingTarget = opp.id;
          f.plannedThrow = evaluateEnvironmentalThrowTarget(f, opp, env);
          if (opp.weapon) dropFighterWeapon(duel, opp, events, 0.85);
          opp.state = 'grabbed';
          opp.stateTimer = 0;
          opp.grabbedBy = f.id;
          opp.heldProp = null;
          opp.targetWeapon = null;
          opp.firingWeapon = false;
          events.push({ type: 'grapple_start', attackerId: f.id, targetId: opp.id, x: f.x, y: f.y + 1.1, z: f.z });
        } else if (f.strikeCooldown <= 0) {
          f.state = 'attack_strike';
          f.stateTimer = 0;
        }
      } else if (
        // Priority 3: Mid-range environmental prop pickup (when unarmed)!
        !decidedAction &&
        !f.weapon &&
        f.propCooldown <= 0 &&
        f.actionCooldown <= 0 &&
        horizDist > 2.3 &&
        horizDist < 12.0 &&
        opp.state !== 'grabbed'
      ) {
        const propChoice = chooseBestThrowableProp(f, opp, env);
        if (propChoice && propChoice.score > 26) {
          f.targetProp = propChoice.prop;
          f.state = 'pickup_prop';
          f.stateTimer = 0;
          f.actionLabel = `GRAB ${propChoice.prop.name || 'PROP'}`;
        } else if (horizDist > 2.6 && horizDist < 6.4 && f.stamina >= 22) {
          // Shoulder-ram dash!
          f.stamina -= 22;
          f.state = 'dash';
          f.stateTimer = 0;
          f.vx = dirToOppX * 11.2;
          f.vz = dirToOppZ * 11.2;
          f.vy = Math.max(f.vy, 2.2);
          f.grounded = false;
        }
      } else if (
        !decidedAction &&
        !f.weapon &&
        f.actionCooldown <= 0 &&
        horizDist > 2.5 &&
        horizDist < 6.2 &&
        f.stamina >= 24 &&
        opp.state !== 'grabbed'
      ) {
        // Shoulder-ram dash to close distance violently
        f.stamina -= 24;
        f.state = 'dash';
        f.stateTimer = 0;
        f.vx = dirToOppX * 11.2;
        f.vz = dirToOppZ * 11.2;
        f.vy = Math.max(f.vy, 2.0);
        f.grounded = false;
      }

      // Locomotion toward opponent with tactical flanking strafe
      if (f.state === 'approach' || f.state === 'circle' || f.state === 'idle') {
        const perpX = -dirToOppZ * f.strafeSign;
        const perpZ = dirToOppX * f.strafeSign;
        const armed = Boolean(f.weapon && f.weapon.ammo > 0);
        const closeFactor = armed
          ? (horizDist < 3.0 ? -0.35 : (horizDist > 5.6 ? 0.92 : 0.25))
          : (horizDist < 2.2 ? 0.35 : 0.92);
        const strafeFactor = armed ? 0.62 : (horizDist < 3.4 ? 0.52 : 0.18);
        const desiredSpeed = horizDist > 4.5 ? 5.8 : 4.6;
        const moveX = dirToOppX * closeFactor + perpX * strafeFactor;
        const moveZ = dirToOppZ * closeFactor + perpZ * strafeFactor;
        const ml = Math.hypot(moveX, moveZ) || 1;
        f.vx += ((moveX / ml) * desiredSpeed - f.vx) * clamp(dt * 8.5, 0, 1);
        f.vz += ((moveZ / ml) * desiredSpeed - f.vz) * clamp(dt * 8.5, 0, 1);
        f.animPhase += dt * (Math.hypot(f.vx, f.vz) * 2.1);
        if (f.actionLabel !== 'SEEKING WATER') {
          if (armed) {
            f.actionLabel = f.weapon.type === WEAPON_TYPES.FLAMETHROWER ? 'AIMING FLAMER' : 'AIMING WATERGUN';
          } else {
            f.actionLabel = horizDist > 3.5 ? 'CLOSING IN' : 'STALKING';
          }
        }
      }
    }

    // Integrate fighter kinematics
    const groundY = typeof env.getGroundY === 'function'
      ? env.getGroundY(f.x, f.y + 0.65, f.z)
      : -0.18;

    if (!f.grounded || f.y > groundY + 0.03 || f.vy > 0.05) {
      f.vy -= GRAVITY * dt;
      f.grounded = false;
    }

    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.z += f.vz * dt;

    // Ground landing & bounce physics
    const nextGroundY = typeof env.getGroundY === 'function'
      ? env.getGroundY(f.x, f.y + 0.65, f.z)
      : -0.18;
    if (f.y <= nextGroundY) {
      const impactVy = -f.vy;
      f.y = nextGroundY;
      if (f.state === 'airborne' && impactVy > 6.2) {
        // Hard ground slam!
        const attacker = f.launchedById != null ? duel.fighters[f.launchedById] : opp;
        const slamDmg = clamp((impactVy - 5.5) * 1.15, 3, 16);
        applyDamage(duel, f, attacker, slamDmg, events, 'Ground Slam');
        events.push({ type: 'ground_slam', fighterId: f.id, x: f.x, y: f.y + 0.1, z: f.z, speed: impactVy });
        if (impactVy > 9.5 && f.hp > 0) {
          // Dramatic bounce!
          f.vy = impactVy * 0.34;
          f.vx *= 0.65;
          f.vz *= 0.65;
          f.grounded = false;
        } else {
          f.vy = 0;
          f.vx *= 0.45;
          f.vz *= 0.45;
          f.grounded = true;
          if (f.hp > 0) {
            f.state = 'knockdown';
            f.stateTimer = 0;
          }
        }
      } else {
        f.vy = 0;
        f.grounded = true;
        if (f.state === 'airborne') {
          f.state = 'knockdown';
          f.stateTimer = 0;
        }
      }
    }

    // Soft arena boundary bounce (keeps fight centered in the neighborhood!)
    if (f.x < ARENA_BOUNDS.minX) {
      f.x = ARENA_BOUNDS.minX;
      f.vx = Math.abs(f.vx) * 0.6 + 1.5;
    } else if (f.x > ARENA_BOUNDS.maxX) {
      f.x = ARENA_BOUNDS.maxX;
      f.vx = -Math.abs(f.vx) * 0.6 - 1.5;
    }
    if (f.z < ARENA_BOUNDS.minZ) {
      f.z = ARENA_BOUNDS.minZ;
      f.vz = Math.abs(f.vz) * 0.6 + 1.5;
    } else if (f.z > ARENA_BOUNDS.maxZ) {
      f.z = ARENA_BOUNDS.maxZ;
      f.vz = -Math.abs(f.vz) * 0.6 - 1.5;
    }

    // Resolve structural walls, windows, furniture, explosives, lamp posts, trees!
    resolveFighterWallAndEnvCollisions(duel, f, opp, env, events);
  }

  // Fighter-to-fighter body separation (when not grappling/grabbed)
  const a = duel.fighters[0];
  const b = duel.fighters[1];
  if (a.state !== 'grabbed' && b.state !== 'grabbed' && a.state !== 'grappling' && b.state !== 'grappling') {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const dy = Math.abs(b.y - a.y);
    const d = Math.hypot(dx, dz);
    const minSep = FIGHTER_RADIUS * 2.05;
    if (d < minSep && dy < 1.5) {
      const nx = d > 1e-4 ? dx / d : 1;
      const nz = d > 1e-4 ? dz / d : 0;
      const push = (minSep - d) * 0.5;
      a.x -= nx * push;
      a.z -= nz * push;
      b.x += nx * push;
      b.z += nz * push;
    }
  }

  return events;
}

export function rematchDuel(duel, options = {}) {
  const next = createDuelState({
    anchorX: options.anchorX ?? 5.3,
    anchorZ: options.anchorZ ?? 5.6,
    groundY: options.groundY ?? -0.18,
    round: (duel?.round ?? 0) + 1,
    scores: duel?.scores ?? [0, 0]
  });
  return next;
}
