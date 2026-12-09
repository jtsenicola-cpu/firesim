/**
 * Pure Deathmatch Mode state machine, multi-fighter free-for-all AI,
 * 30-kill objective, respawn loop, grappling/throwing, and 7 ground weapons
 * (Flamethrower, RPG, Watergun, Pistol, Assault Rifle, Grenades, Sniper Rifle).
 * Zero Three.js, Rapier, or DOM dependencies so it can be unit-tested in Node.js.
 */

import { computeTornadoBodyForce } from './engine/tornado.js';
import { computeFloodBodyForce, computeFloodSurfaceAt } from './engine/disasters.js';
import { ArticulatedRagdoll, RAGDOLL_NODES } from './engine/ragdoll.js';
import { createVehicleState, stepVehicle } from './engine/vehicle.js';
import { SpatialHashGrid } from './engine/spatial-hash.js';
import { HOUSE_CONFIGS, computeHouseBounds } from './neighborhood.js';
import { isInsideTownObstacle, isInsideAnyStructure, WATCHTOWER_PERCH, FILIPINO_PROPS } from './filipino-town.js';
import { getBarangayElevation } from './game/topography.js';

export const GAME_MODES = Object.freeze({
  SANDBOX: 'sandbox',
  DEATHMATCH: 'deathmatch',
  MELEE: 'melee'
});

export function normalizeGameMode(mode) {
  const m = String(mode || '').toLowerCase();
  if (m === GAME_MODES.MELEE || m === 'brawl' || m === 'fists') {
    return GAME_MODES.MELEE;
  }
  if (m === GAME_MODES.DEATHMATCH || m === 'dm' || m === 'duel') {
    return GAME_MODES.DEATHMATCH;
  }
  return GAME_MODES.SANDBOX;
}

export const DEATHMATCH_KILL_LIMIT = 20;
export const SWIM_WAIST_DEPTH = 0.78;

export const HEALTH_PICKUP_SPOTS = Object.freeze([
  { id: 'med_fire_station', label: 'BFP Medkit', x: -37.0, z: -11.5 },
  { id: 'med_karinderya', label: 'Karinderya Halo-Halo', x: -18.8, z: 16.5 },
  { id: 'med_panaderia', label: 'Hot Pandesal', x: 47.2, z: 15.2 },
  { id: 'med_school', label: 'Clinic Medkit', x: 63.5, z: 16.0 },
  { id: 'med_warehouse', label: 'First-Aid Kit', x: 64.0, z: -10.5 },
  { id: 'med_kiosko', label: 'Plaza Medkit', x: 24.5, z: -11.2 }
]);

export const LPG_TANK_SPOTS = Object.freeze([
  { id: 'lpg_gas_station', x: -33.2, z: 17.5 },
  { id: 'lpg_karinderya', x: -15.2, z: 18.2 },
  { id: 'lpg_sari_sari', x: -8.2, z: 1.5 },
  { id: 'lpg_palengke', x: 39.2, z: 1.8 },
  { id: 'lpg_warehouse', x: 62.0, z: -14.2 },
  { id: 'lpg_simbahan', x: -18.2, z: -3.2 },
  { id: 'lpg_pisonet', x: 12.0, z: 26.2 },
  { id: 'lpg_court', x: 23.8, z: 18.2 }
]);
export const FIGHTER_HEIGHT = 1.82;
export const FIGHTER_RADIUS = 0.42;
export const FIGHTER_MASS = 82.0;
export const GRAVITY = 19.5;
export const ARENA_AREA_SCALE = 4;
// Expanded Barangay arena (124m wide x 60m deep -> 7,440 m^2)
export const ARENA_BOUNDS = Object.freeze({
  minX: -46.0,
  maxX: 78.0,
  minZ: -28.0,
  maxZ: 32.0
});
export const ARENA_CENTER = Object.freeze({
  x: (ARENA_BOUNDS.minX + ARENA_BOUNDS.maxX) * 0.5,
  z: (ARENA_BOUNDS.minZ + ARENA_BOUNDS.maxZ) * 0.5
});

export const FISTS_SPEC = Object.freeze({
  type: 'fists',
  kind: 'melee',
  name: 'Fists',
  shortName: 'FISTS',
  icon: '🥊',
  range: 1.85,
  moves: Object.freeze([
    Object.freeze({ name: 'Left Jab', label: '🥊 LEFT JAB', hand: 'left', windup: 0.10, cooldown: 0.28, damage: 9.0, knockback: 4.8, loft: 1.8, heavy: false, launch: false }),
    Object.freeze({ name: 'Right Cross', label: '🥊 RIGHT CROSS', hand: 'right', windup: 0.12, cooldown: 0.30, damage: 11.5, knockback: 6.2, loft: 2.2, heavy: false, launch: false }),
    Object.freeze({ name: 'Left Hook', label: '🥊 POWER HOOK', hand: 'left', windup: 0.14, cooldown: 0.36, damage: 14.5, knockback: 8.4, loft: 2.8, heavy: true, launch: false }),
    Object.freeze({ name: 'Uppercut', label: '🥊 UPPERCUT!', hand: 'right', windup: 0.16, cooldown: 0.50, damage: 18.0, knockback: 11.5, loft: 6.5, heavy: true, launch: true })
  ])
});

export const FIRE_DAMAGE_CONFIG = Object.freeze({
  directFireDps: 15.0,
  wetScaldDps: 4.5,
  burnDotDps: 8.5,
  ambientHeatStartC: 150,
  ambientHeatDpsPer100C: 6.0,
  ignitionTempC: 210,
  defaultBurnDuration: 4.6,
  defaultFireRadius: 1.75
});

const HOUSE_FOOTPRINTS = HOUSE_CONFIGS.map((cfg) => computeHouseBounds(cfg.offsetX, cfg.offsetZ));

export function isInsideHouseFootprint(x, z, pad = 0.75) {
  for (let i = 0; i < HOUSE_FOOTPRINTS.length; i++) {
    const b = HOUSE_FOOTPRINTS[i];
    if (x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad) {
      return true;
    }
  }
  return false;
}

export function getHouseIndexAt(x, z, pad = 0.08) {
  for (let i = 0; i < HOUSE_FOOTPRINTS.length; i++) {
    const b = HOUSE_FOOTPRINTS[i];
    if (x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad) {
      return HOUSE_CONFIGS[i].index;
    }
  }
  return null;
}

export function getHouseDoorWaypoint(houseIndex, side = 'outside') {
  const h = HOUSE_CONFIGS.find((cfg) => cfg.index === houseIndex);
  if (!h) return null;
  const b = computeHouseBounds(h.offsetX, h.offsetZ);
  const doorX = h.offsetX + 3.075;
  const doorZ = b.maxZ;
  return {
    houseIndex: h.index,
    houseName: h.name,
    doorX,
    doorZ,
    x: doorX,
    z: side === 'inside' ? b.maxZ - 0.95 : b.maxZ + 1.05
  };
}

// Scattered open-ground weapon spawn locations across all quadrants of the 4x Filipino town map
// (all kept cleanly outside core houses, town buildings, and solid street vehicles/walls)
export const WEAPON_SPAWN_POINTS = Object.freeze([
  // Northwest sector & Church plaza
  Object.freeze({ x: -29.0, z: -15.0 }),
  Object.freeze({ x: -23.0, z: 3.4 }),
  Object.freeze({ x: -31.5, z: 6.5 }),
  Object.freeze({ x: -16.2, z: -14.5 }),
  // Southwest sector, Karinderya street & West boulevard
  Object.freeze({ x: -28.0, z: 16.5 }),
  Object.freeze({ x: -16.5, z: 7.4 }),
  Object.freeze({ x: -11.5, z: 22.0 }),
  // North barrio yards & alleys behind houses
  Object.freeze({ x: -3.2, z: -15.5 }),
  Object.freeze({ x: 10.6, z: -11.5 }),
  Object.freeze({ x: 19.2, z: -16.5 }),
  Object.freeze({ x: 29.5, z: -10.0 }),
  // Central boulevard, house alleys & sidewalks
  Object.freeze({ x: 5.3, z: 6.2 }),
  Object.freeze({ x: 15.9, z: 10.4 }),
  Object.freeze({ x: 26.5, z: 6.2 }),
  // South Barangay Basketball Court & Plaza flanks
  Object.freeze({ x: 2.5, z: 19.5 }),
  Object.freeze({ x: 16.0, z: 20.0 }),
  Object.freeze({ x: 31.5, z: 19.2 }),
  // Northeast sector & Barangay Hall forecourt
  Object.freeze({ x: 46.5, z: -15.0 }),
  Object.freeze({ x: 59.5, z: -13.5 }),
  Object.freeze({ x: 53.5, z: 4.1 }),
  Object.freeze({ x: 63.5, z: 8.7 }),
  // Southeast sector, Panaderia street & East boulevard
  Object.freeze({ x: 42.5, z: 7.2 }),
  Object.freeze({ x: 59.0, z: 17.5 }),
  Object.freeze({ x: 53.5, z: 19.5 })
]);

// Scattered tactical burning fire hazards across the 4x arena (well away from spawn corners and house walls)
export const DEFAULT_FIRE_HAZARD_POINTS = Object.freeze([
  Object.freeze({ x: -14.5, z: 4.5, radius: 1.85, intensity: 1.0 }),
  Object.freeze({ x: 46.5, z: 4.5, radius: 1.85, intensity: 1.0 }),
  Object.freeze({ x: 15.9, z: 15.5, radius: 1.95, intensity: 1.05 }),
  Object.freeze({ x: 15.9, z: -12.5, radius: 1.85, intensity: 1.0 }),
  Object.freeze({ x: -13.5, z: 15.5, radius: 1.75, intensity: 0.95 }),
  Object.freeze({ x: 45.5, z: -11.0, radius: 1.75, intensity: 0.95 })
]);

export const WEAPON_TYPES = Object.freeze({
  FLAMETHROWER: 'flamethrower',
  RPG: 'rpg',
  WATERGUN: 'watergun',
  PISTOL: 'pistol',
  ASSAULT_RIFLE: 'assault_rifle',
  GRENADE: 'grenade',
  SNIPER_RIFLE: 'sniper_rifle',
  GRAVITY_GUN: 'gravity_gun'
});

export const ALL_WEAPON_TYPES = Object.freeze([
  WEAPON_TYPES.FLAMETHROWER,
  WEAPON_TYPES.RPG,
  WEAPON_TYPES.WATERGUN,
  WEAPON_TYPES.PISTOL,
  WEAPON_TYPES.ASSAULT_RIFLE,
  WEAPON_TYPES.GRENADE,
  WEAPON_TYPES.SNIPER_RIFLE,
  WEAPON_TYPES.GRAVITY_GUN
]);

export function normalizeWeaponType(type) {
  const raw = String(type || '').toLowerCase().trim();
  if (raw === 'flamethrower' || raw === 'flamer') return WEAPON_TYPES.FLAMETHROWER;
  if (raw === 'rpg' || raw === 'rocket' || raw === 'rocket_launcher') return WEAPON_TYPES.RPG;
  if (raw === 'watergun' || raw === 'water' || raw === 'soaker') return WEAPON_TYPES.WATERGUN;
  if (raw === 'pistol' || raw === 'handgun') return WEAPON_TYPES.PISTOL;
  if (raw === 'assault_rifle' || raw === 'assault' || raw === 'rifle' || raw === 'ar') return WEAPON_TYPES.ASSAULT_RIFLE;
  if (raw === 'grenade' || raw === 'grenades' || raw === 'frag') return WEAPON_TYPES.GRENADE;
  if (raw === 'sniper_rifle' || raw === 'sniper') return WEAPON_TYPES.SNIPER_RIFLE;
  if (raw === 'gravity_gun' || raw === 'gravity' || raw === 'gravgun' || raw === 'grav') return WEAPON_TYPES.GRAVITY_GUN;
  return WEAPON_TYPES.ASSAULT_RIFLE;
}

export const WEAPON_SPECS = Object.freeze({
  [WEAPON_TYPES.FLAMETHROWER]: Object.freeze({
    type: WEAPON_TYPES.FLAMETHROWER,
    kind: 'stream',
    name: 'Flamethrower',
    shortName: 'FLAMER',
    icon: '🔥',
    range: 7.0,
    minRange: 1.2,
    idealRange: 4.2,
    coneRadius: 1.1,
    maxAmmo: 100,
    ammoUnit: '%',
    drainRate: 25,
    dps: 17.5,
    knockback: 3.4,
    burstDuration: 1.35,
    fireCooldown: 0.72,
    priorityBonus: 22,
    colorHex: 0xf97316,
    accentHex: 0xfacc15
  }),
  [WEAPON_TYPES.RPG]: Object.freeze({
    type: WEAPON_TYPES.RPG,
    kind: 'projectile',
    projectileKind: 'rocket',
    name: 'RPG',
    shortName: 'RPG',
    icon: '🚀',
    range: 24.0,
    minRange: 4.4,
    idealRange: 11.0,
    maxAmmo: 4,
    ammoUnit: '',
    damage: 74,
    splashDamage: 54,
    blastRadius: 4.6,
    wallDamage: 1.15,
    knockback: 14.0,
    projectileSpeed: 21.5,
    aimDelay: 0.22,
    fireCooldown: 1.45,
    priorityBonus: 32,
    colorHex: 0xef4444,
    accentHex: 0xfb923c
  }),
  [WEAPON_TYPES.WATERGUN]: Object.freeze({
    type: WEAPON_TYPES.WATERGUN,
    kind: 'stream',
    name: 'Watergun',
    shortName: 'WATERGUN',
    icon: '💦',
    range: 5.2,
    minRange: 1.0,
    idealRange: 3.4,
    coneRadius: 0.48,
    maxAmmo: 100,
    ammoUnit: '%',
    drainRate: 30,
    dps: 4.0,
    knockback: 1.8,
    burstDuration: 1.15,
    fireCooldown: 0.85,
    priorityBonus: 9,
    colorHex: 0x0ea5e9,
    accentHex: 0x38bdf8
  }),
  [WEAPON_TYPES.PISTOL]: Object.freeze({
    type: WEAPON_TYPES.PISTOL,
    kind: 'hitscan',
    name: 'Pistol',
    shortName: 'PISTOL',
    icon: '🔫',
    range: 16.0,
    minRange: 1.4,
    idealRange: 7.5,
    maxAmmo: 18,
    ammoUnit: '',
    damage: 19,
    wallDamage: 0,
    knockback: 2.8,
    spread: 0.042,
    aimDelay: 0.08,
    fireInterval: 0.30,
    burstShots: 3,
    fireCooldown: 0.55,
    tracerColor: 0xfef08a,
    tracerThickness: 0.028,
    priorityBonus: 12,
    colorHex: 0x94a3b8,
    accentHex: 0xe2e8f0
  }),
  [WEAPON_TYPES.ASSAULT_RIFLE]: Object.freeze({
    type: WEAPON_TYPES.ASSAULT_RIFLE,
    kind: 'hitscan',
    name: 'Assault Rifle',
    shortName: 'RIFLE',
    icon: '🪖',
    range: 20.0,
    minRange: 2.0,
    idealRange: 9.5,
    maxAmmo: 36,
    ammoUnit: '',
    damage: 12.5,
    wallDamage: 0,
    knockback: 2.4,
    spread: 0.058,
    aimDelay: 0.08,
    fireInterval: 0.11,
    burstShots: 6,
    fireCooldown: 0.52,
    tracerColor: 0xfde047,
    tracerThickness: 0.032,
    priorityBonus: 24,
    colorHex: 0x22c55e,
    accentHex: 0x86efac
  }),
  [WEAPON_TYPES.GRENADE]: Object.freeze({
    type: WEAPON_TYPES.GRENADE,
    kind: 'projectile',
    projectileKind: 'grenade',
    name: 'Grenades',
    shortName: 'GRENADES',
    icon: '💣',
    range: 15.5,
    minRange: 3.6,
    idealRange: 8.5,
    maxAmmo: 4,
    ammoUnit: '',
    damage: 12,
    splashDamage: 62,
    blastRadius: 4.3,
    wallDamage: 0.85,
    knockback: 12.5,
    projectileSpeed: 13.5,
    fuse: 1.4,
    aimDelay: 0.24,
    fireCooldown: 1.25,
    priorityBonus: 20,
    colorHex: 0x84cc16,
    accentHex: 0xfacc15
  }),
  [WEAPON_TYPES.SNIPER_RIFLE]: Object.freeze({
    type: WEAPON_TYPES.SNIPER_RIFLE,
    kind: 'hitscan',
    name: 'Sniper Rifle',
    shortName: 'SNIPER',
    icon: '🎯',
    range: 34.0,
    minRange: 4.2,
    idealRange: 15.0,
    maxAmmo: 6,
    ammoUnit: '',
    damage: 68,
    wallDamage: 0,
    knockback: 8.5,
    spread: 0.012,
    aimDelay: 0.34,
    fireInterval: 1.15,
    burstShots: 1,
    fireCooldown: 1.05,
    tracerColor: 0xe879f9,
    tracerThickness: 0.055,
    hasLaserSight: true,
    priorityBonus: 30,
    colorHex: 0xa855f7,
    accentHex: 0xe879f9
  }),
  [WEAPON_TYPES.GRAVITY_GUN]: Object.freeze({
    type: WEAPON_TYPES.GRAVITY_GUN,
    kind: 'gravity',
    name: 'Gravity Gun',
    shortName: 'GRAV-GUN',
    icon: '🧲',
    range: 15.0,
    pullRange: 13.5,
    minRange: 1.4,
    idealRange: 8.5,
    maxAmmo: 10,
    ammoUnit: '',
    damage: 56,
    wallDamage: 0.65,
    knockback: 13.5,
    projectileSpeed: 24.0,
    aimDelay: 0.14,
    fireCooldown: 0.92,
    priorityBonus: 26,
    colorHex: 0xf59e0b,
    accentHex: 0x38bdf8
  })
});

const DEFAULT_FIGHTER_CONFIGS = [
  {
    id: 0,
    name: 'Vanguard',
    team: 'crimson',
    colorHex: 0xff5a1f,
    accentHex: 0xffe600,
    visorHex: 0xffffff,
    aggression: 1.04,
    cautiousness: 0.96,
    throwBias: 1.08,
    propBias: 1.0,
    weaponBias: WEAPON_TYPES.ASSAULT_RIFLE
  },
  {
    id: 1,
    name: 'Apex',
    team: 'cobalt',
    colorHex: 0x00d4ff,
    accentHex: 0x2563eb,
    visorHex: 0xffe600,
    aggression: 1.0,
    cautiousness: 1.02,
    throwBias: 1.04,
    propBias: 1.05,
    weaponBias: WEAPON_TYPES.RPG
  },
  {
    id: 2,
    name: 'Viper',
    team: 'emerald',
    colorHex: 0xa3ff00,
    accentHex: 0x00e5a0,
    visorHex: 0xffffff,
    aggression: 0.94,
    cautiousness: 1.18,
    throwBias: 0.96,
    propBias: 1.02,
    weaponBias: WEAPON_TYPES.SNIPER_RIFLE
  },
  {
    id: 3,
    name: 'Nova',
    team: 'violet',
    colorHex: 0xff1e8a,
    accentHex: 0xd946ef,
    visorHex: 0x7ef9ff,
    aggression: 1.04,
    cautiousness: 0.9,
    throwBias: 1.02,
    propBias: 1.1,
    weaponBias: WEAPON_TYPES.FLAMETHROWER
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

function pseudoSigned(seed) {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

export function createGroundWeapon(id, type, x, y, z) {
  const normalizedType = normalizeWeaponType(type);
  const spec = WEAPON_SPECS[normalizedType];
  return {
    id,
    type: spec.type,
    name: spec.name,
    shortName: spec.shortName,
    icon: spec.icon,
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
    bobPhase: id * 1.15
  };
}

export function spawnDeathmatchWeapon(match, type, x, y = -0.18, z = 5.6) {
  if (!match || !Array.isArray(match.weapons)) return null;
  const w = createGroundWeapon(match.nextWeaponId++, type, x, y, z);
  match.weapons.push(w);
  return w;
}

export function createFireHazard(id, x, y, z, options = {}) {
  const radius = clamp(options.radius ?? FIRE_DAMAGE_CONFIG.defaultFireRadius, 0.75, 4.5);
  const intensity = clamp(options.intensity ?? 1.0, 0.25, 2.0);
  const permanent = Boolean(options.permanent);
  const maxTtl = permanent ? Infinity : Math.max(1.5, options.ttl ?? 8.5);
  return {
    id,
    x: clamp(x, ARENA_BOUNDS.minX + 1.0, ARENA_BOUNDS.maxX - 1.0),
    y: Number.isFinite(y) ? y : -0.18,
    z: clamp(z, ARENA_BOUNDS.minZ + 1.0, ARENA_BOUNDS.maxZ - 1.0),
    radius,
    intensity,
    ttl: maxTtl,
    maxTtl,
    permanent,
    ownerId: options.ownerId ?? null
  };
}

export function spawnDeathmatchFire(match, x, y = -0.18, z = 5.6, options = {}) {
  if (!match || !Array.isArray(match.fireHazards)) return null;
  const cx = clamp(x, ARENA_BOUNDS.minX + 1.0, ARENA_BOUNDS.maxX - 1.0);
  const cz = clamp(z, ARENA_BOUNDS.minZ + 1.0, ARENA_BOUNDS.maxZ - 1.0);
  const cy = Number.isFinite(y) ? y : -0.18;

  // Merge into an overlapping existing fire hazard so ground fires intensify smoothly instead of stacking infinitely
  for (let i = 0; i < match.fireHazards.length; i++) {
    const existing = match.fireHazards[i];
    if (dist2D(existing.x, existing.z, cx, cz) < Math.max(1.15, existing.radius * 0.65) && Math.abs(existing.y - cy) < 1.5) {
      existing.intensity = Math.min(1.8, Math.max(existing.intensity, options.intensity ?? 1.0) + 0.12);
      if (!existing.permanent) {
        const nextTtl = Math.max(existing.ttl, options.ttl ?? 7.5);
        existing.ttl = nextTtl;
        existing.maxTtl = Math.max(existing.maxTtl, nextTtl);
      }
      if (options.ownerId != null) existing.ownerId = options.ownerId;
      return existing;
    }
  }

  // Cap active transient fire pools for consistent performance
  if (match.fireHazards.length >= 26) {
    const evictIdx = match.fireHazards.findIndex((fh) => !fh.permanent);
    if (evictIdx >= 0) match.fireHazards.splice(evictIdx, 1);
  }

  const fire = createFireHazard(match.nextFireId++, cx, cy, cz, options);
  match.fireHazards.push(fire);
  return fire;
}

function createDefaultGroundWeapons(groundY, nextIdRef, matchNumber = 1) {
  // Guaranteed spawn of all 7 weapon types (18 total pickups) scattered widely across all sectors of the 4x map
  const weaponTypes = [
    WEAPON_TYPES.FLAMETHROWER,
    WEAPON_TYPES.RPG,
    WEAPON_TYPES.WATERGUN,
    WEAPON_TYPES.PISTOL,
    WEAPON_TYPES.ASSAULT_RIFLE,
    WEAPON_TYPES.GRENADE,
    WEAPON_TYPES.SNIPER_RIFLE,
    // Second full cycle across distant flanks & backyards
    WEAPON_TYPES.ASSAULT_RIFLE,
    WEAPON_TYPES.PISTOL,
    WEAPON_TYPES.GRENADE,
    WEAPON_TYPES.FLAMETHROWER,
    WEAPON_TYPES.WATERGUN,
    WEAPON_TYPES.SNIPER_RIFLE,
    WEAPON_TYPES.RPG,
    // Extra tactical pickups across outer corners & park
    WEAPON_TYPES.GRAVITY_GUN,
    WEAPON_TYPES.PISTOL,
    WEAPON_TYPES.ASSAULT_RIFLE,
    WEAPON_TYPES.GRENADE,
    WEAPON_TYPES.GRAVITY_GUN,
    WEAPON_TYPES.FLAMETHROWER
  ];

  // Deterministic per-match scatter permutation across all WEAPON_SPAWN_POINTS
  const totalPts = WEAPON_SPAWN_POINTS.length;
  const stride = 7; // coprime to 24 so we walk all quadrants evenly
  const offset = ((Math.max(1, matchNumber) - 1) * 5) % totalPts;

  const weapons = [];
  for (let i = 0; i < weaponTypes.length; i++) {
    const pt = WEAPON_SPAWN_POINTS[(offset + i * stride) % totalPts];
    // Deterministic slight jitter (kept outside house walls) so spawns look organic
    const jx = pseudoSigned((matchNumber * 19 + i * 7.3)) * 1.4;
    const jz = pseudoSigned((matchNumber * 31 + i * 11.7)) * 1.2;
    let wx = clamp(pt.x + jx, ARENA_BOUNDS.minX + 2.0, ARENA_BOUNDS.maxX - 2.0);
    let wz = clamp(pt.z + jz, ARENA_BOUNDS.minZ + 2.0, ARENA_BOUNDS.maxZ - 2.0);
    if (isInsideHouseFootprint(wx, wz, 1.0) || isInsideTownObstacle(wx, wz, 0.9)) {
      wx = pt.x;
      wz = pt.z;
    }
    weapons.push(createGroundWeapon(nextIdRef.id++, weaponTypes[i], wx, groundY, wz));
  }
  return weapons;
}

function createDefaultFireHazards(groundY, nextFireIdRef) {
  return DEFAULT_FIRE_HAZARD_POINTS.map((pt) =>
    createFireHazard(nextFireIdRef.id++, pt.x, groundY, pt.z, {
      radius: pt.radius,
      intensity: pt.intensity,
      permanent: true
    })
  );
}

export function createDefaultPlayerInput() {
  return {
    moveForward: 0,
    moveRight: 0,
    yaw: null,
    pitch: 0,
    sprint: false,
    crouch: false,
    jump: false,
    fire: false,
    firePressed: false,
    grapple: false,
    grapplePressed: false,
    interact: false,
    interactPressed: false,
    dropWeapon: false,
    aimX: null,
    aimY: null,
    aimZ: null
  };
}

export function createFighter(config, spawn = {}) {
  const x = spawn.x ?? 0;
  const y = spawn.y ?? -0.18;
  const z = spawn.z ?? 5.8;
  const yaw = spawn.yaw ?? 0;
  return {
    id: config.id,
    name: config.name,
    originalName: config.name,
    isPlayer: false,
    team: config.team,
    colorHex: config.colorHex,
    accentHex: config.accentHex,
    visorHex: config.visorHex,
    aggression: config.aggression ?? 1.0,
    cautiousness: config.cautiousness ?? 0.98,
    throwBias: config.throwBias ?? 1.0,
    propBias: config.propBias ?? 1.0,
    weaponBias: config.weaponBias ?? WEAPON_TYPES.ASSAULT_RIFLE,

    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw,
    pitch: 0,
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
    actionCooldown: 0.25 + config.id * 0.14,
    throwCooldown: 0.45,
    propCooldown: 1.2 + config.id * 0.35,
    strikeCooldown: 0.25,
    weaponCooldown: 0.25,
    weaponPickupCooldown: 0.12 + config.id * 0.14,
    wallImpactCooldown: 0,
    propImpactCooldown: 0,
    stunTimer: 0,
    hitFlash: 0,
    burnTimer: 0,
    wetTimer: 0,
    inFire: false,
    _fireDmgEventCooldown: 0,
    _fireBurnSourceId: null,
    respawnTimer: 0,
    spawnProtection: 0,
    grounded: true,
    animPhase: config.id * 1.7,
    strafeSign: config.id % 2 === 0 ? 1 : -1,
    strafeTimer: 1.1 + config.id * 0.2,

    fistComboStep: 0,
    fistComboTimer: 0,
    fistHand: 'right',
    fistMoveName: 'Right Cross',
    fistHitsLanded: 0,
    fireDamageTaken: 0,

    // Tactical cover & anti-blind-rush AI state
    inCover: false,
    crouching: false,
    coverSpot: null,
    coverTimer: 0,
    peekTimer: 0,
    peekDirSign: 1,
    underFireTimer: 0,
    recentDamageTaken: 0,
    repositionCooldown: 0,
    lastCoverId: null,
    coverUses: 0,
    peekShotsFired: 0,

    // Apex/Titanfall movement tech: Momentum Slope Slide & Dynamic Vault/Mantle
    slideTimer: 0,
    slideCooldown: 0,
    slideDirX: 0,
    slideDirZ: 1,
    slideSpeed: 0,
    vaultCooldown: 0,
    vaultData: null,
    insideHouseIndex: null,
    doorCooldown: 0,
    doorTraverse: null,

    targetFighterId: null,
    grabbedBy: null,
    grapplingTarget: null,
    plannedThrow: null,
    targetProp: null,
    heldProp: null,
    gravityHeld: null,
    weapon: null,
    targetWeapon: null,
    firingWeapon: false,
    aimingLaser: false,
    weaponFireTimer: 0,
    weaponShotTimer: 0,
    weaponBurstShotsFired: 0,
    weaponNozzleX: x,
    weaponNozzleY: y + 1.18,
    weaponNozzleZ: z,
    weaponAimX: x,
    weaponAimY: y + 1.0,
    weaponAimZ: z,
    hydroPressureTime: 0,
    _burstHitCounted: false,
    _flamerFirePoolCooldown: 0,
    lastAttackerId: null,
    lastDamageAge: 99,
    launchedById: null,

    kills: 0,
    deaths: 0,
    streak: 0,
    throwsLanded: 0,
    envHitsLanded: 0,
    propsThrown: 0,
    wallsSmashed: 0,
    weaponHitsLanded: 0,
    actionLabel: '🥊 FISTS READY'
  };
}

export function createDeathmatchState(options = {}) {
  const anchorX = Number.isFinite(options.anchorX) ? options.anchorX : ARENA_CENTER.x;
  const anchorZ = Number.isFinite(options.anchorZ) ? options.anchorZ : ARENA_CENTER.z;
  const groundY = Number.isFinite(options.groundY) ? options.groundY : -0.18;
  const hasExplicitSeparation = Number.isFinite(options.separation);
  const fighterCount = clamp(Math.floor(options.fighterCount ?? 4), 2, DEFAULT_FIGHTER_CONFIGS.length);
  const killLimit = Math.max(1, Math.floor(options.killLimit ?? DEATHMATCH_KILL_LIMIT));
  const matchNumber = options.matchNumber ?? 1;

  // Spread fighters far apart across the 4x enlarged map so there is real distance travelled before encountering each other
  const meleeOnly = Boolean(options.meleeOnly);
  const fighters = [];
  if (hasExplicitSeparation) {
    const separation = options.separation;
    const spawnOffsets = fighterCount === 2
      ? [
          [-separation * 0.5, 0, Math.PI * 0.5],
          [separation * 0.5, 0, -Math.PI * 0.5]
        ]
      : [
          [-separation * 0.72, -separation * 0.45, Math.PI * 0.35],
          [separation * 0.72, -separation * 0.45, -Math.PI * 0.35],
          [-separation * 0.72, separation * 0.45, Math.PI * 0.65],
          [separation * 0.72, separation * 0.45, -Math.PI * 0.65]
        ];
    for (let i = 0; i < fighterCount; i++) {
      const [ox, oz, yaw] = spawnOffsets[i];
      fighters.push(
        createFighter(DEFAULT_FIGHTER_CONFIGS[i], {
          x: clamp(anchorX + ox, ARENA_BOUNDS.minX + 2, ARENA_BOUNDS.maxX - 2),
          y: groundY,
          z: clamp(anchorZ + oz, ARENA_BOUNDS.minZ + 2, ARENA_BOUNDS.maxZ - 2),
          yaw
        })
      );
    }
  } else if (fighterCount === 2) {
    const separation = 16.0;
    const twoSpawns = [
      [anchorX - separation * 0.5, anchorZ, Math.PI * 0.5],
      [anchorX + separation * 0.5, anchorZ, -Math.PI * 0.5]
    ];
    for (let i = 0; i < 2; i++) {
      const [sx, sz, yaw] = twoSpawns[i];
      fighters.push(
        createFighter(DEFAULT_FIGHTER_CONFIGS[i], {
          x: clamp(sx, ARENA_BOUNDS.minX + 2, ARENA_BOUNDS.maxX - 2),
          y: groundY,
          z: clamp(sz, ARENA_BOUNDS.minZ + 2, ARENA_BOUNDS.maxZ - 2),
          yaw
        })
      );
    }
  } else if (meleeOnly) {
    // Tighter central plaza brawl spawns for immediate fists, grapples & environmental throws!
    const brawlSpawns = [
      { x: anchorX - 6.5, z: anchorZ + 5.8 },
      { x: anchorX + 6.5, z: anchorZ + 5.8 },
      { x: anchorX - 6.5, z: anchorZ - 5.2 },
      { x: anchorX + 6.5, z: anchorZ - 5.2 }
    ];
    for (let i = 0; i < fighterCount; i++) {
      const sp = brawlSpawns[i % brawlSpawns.length];
      const yaw = Math.atan2(anchorX - sp.x, anchorZ - sp.z);
      fighters.push(
        createFighter(DEFAULT_FIGHTER_CONFIGS[i], {
          x: clamp(sp.x, ARENA_BOUNDS.minX + 2, ARENA_BOUNDS.maxX - 2),
          y: groundY + getBarangayElevation(sp.x, sp.z),
          z: clamp(sp.z, ARENA_BOUNDS.minZ + 2, ARENA_BOUNDS.maxZ - 2),
          yaw
        })
      );
    }
  } else {
    // 4-quadrant wide perimeter spawns across the 102m x 46m arena (~34m to 90m separation!)
    const wideSpawns = [
      { x: ARENA_BOUNDS.minX + 8.5, z: ARENA_BOUNDS.minZ + 6.5 }, // NW corner (-26.5, -14.5)
      { x: ARENA_BOUNDS.maxX - 8.5, z: ARENA_BOUNDS.minZ + 6.5 }, // NE corner (58.5, -14.5)
      { x: ARENA_BOUNDS.minX + 8.5, z: ARENA_BOUNDS.maxZ - 6.0 }, // SW corner (-26.5, 19.0)
      { x: ARENA_BOUNDS.maxX - 8.5, z: ARENA_BOUNDS.maxZ - 6.0 }  // SE corner (58.5, 19.0)
    ];
    for (let i = 0; i < fighterCount; i++) {
      const sp = wideSpawns[i];
      const yaw = Math.atan2(ARENA_CENTER.x - sp.x, ARENA_CENTER.z - sp.z);
      fighters.push(
        createFighter(DEFAULT_FIGHTER_CONFIGS[i], {
          x: sp.x,
          y: groundY,
          z: sp.z,
          yaw
        })
      );
    }
  }

  const nextWeaponRef = { id: 1 };
  const weapons = meleeOnly
    ? []
    : (Array.isArray(options.weapons)
      ? options.weapons.map((w) => createGroundWeapon(nextWeaponRef.id++, w.type, w.x ?? anchorX, w.y ?? groundY, w.z ?? anchorZ))
      : createDefaultGroundWeapons(groundY, nextWeaponRef, matchNumber));

  const nextFireIdRef = { id: 1 };
  let fireHazards;
  if (Array.isArray(options.fireHazards)) {
    fireHazards = options.fireHazards.map((fh) =>
      createFireHazard(nextFireIdRef.id++, fh.x ?? anchorX, fh.y ?? groundY, fh.z ?? anchorZ, fh)
    );
  } else if (options.fireHazards === false || (Array.isArray(options.weapons) && options.weapons.length === 0)) {
    fireHazards = [];
  } else {
    fireHazards = createDefaultFireHazards(groundY, nextFireIdRef);
  }

  const weaponHits = {};
  for (const wt of ALL_WEAPON_TYPES) weaponHits[wt] = 0;

  // Driveable Barangay jeepneys & tricycles
  const vehicles = [];
  let nextVehId = 1;
  for (let i = 0; i < FILIPINO_PROPS.length; i++) {
    const p = FILIPINO_PROPS[i];
    if (p.kind !== 'jeepney' && p.kind !== 'tricycle') continue;
    const vy = groundY + getBarangayElevation(p.x, p.z);
    vehicles.push(createVehicleState({
      id: nextVehId++,
      propId: `prop_${p.id}`,
      kind: p.kind,
      name: p.name,
      x: p.x,
      y: vy,
      z: p.z,
      // Jeepney/Tricycle mesh nose is +X at rotY=0, so physics forward (+Z) starts at p.yaw + PI/2
      yaw: (p.yaw ?? p.rotY ?? 0) + Math.PI * 0.5
    }));
  }

  // Strategic landmark health pickups (+45 HP + extinguish fire)
  const pickups = HEALTH_PICKUP_SPOTS.map((sp) => ({
    id: sp.id,
    kind: 'medkit',
    label: sp.label,
    x: sp.x,
    y: groundY + getBarangayElevation(sp.x, sp.z),
    z: sp.z,
    heal: 45,
    active: true,
    respawnTimer: 0
  }));

  // Shootable / rammable explosive red LPG gas cylinders
  const lpgTanks = LPG_TANK_SPOTS.map((sp) => ({
    id: sp.id,
    x: sp.x,
    y: groundY + getBarangayElevation(sp.x, sp.z),
    z: sp.z,
    radius: 0.45,
    active: true,
    respawnTimer: 0
  }));

  const state = {
    active: true,
    mode: meleeOnly ? GAME_MODES.MELEE : GAME_MODES.DEATHMATCH,
    meleeOnly,
    matchNumber,
    killLimit,
    kills: fighters.map(() => 0),
    totalKills: 0,
    anchorX,
    anchorZ,
    elapsed: 0,
    shotCounter: 0,
    playerFighterId: null,
    playerInput: createDefaultPlayerInput(),
    matchOver: null, // { winnerId, winnerName, kills, killLimit, timer, rematchDelay, message }
    fighters,
    weapons,
    vehicles,
    pickups,
    lpgTanks,
    nextWeaponId: nextWeaponRef.id,
    weaponRespawns: [],
    fireHazards,
    nextFireId: nextFireIdRef.id,
    projectiles: [],
    nextProjectileId: 1,
    lastCommentary: meleeOnly
      ? `🥊 MELEE BRAWL · Unreal PBR Arena — First to ${killLimit} KOs! Pure fists, grapples, slides, vaults & environmental throws!`
      : `☠️ DEATHMATCH · Barangay San Isidro — First to ${killLimit} kills! Fighters use building cover, peek-fire, flank, brawl & dodge fire!`,
    commentaryAge: 0,
    stats: {
      totalKills: 0,
      totalRespawns: 0,
      totalThrows: 0,
      totalFistHits: 0,
      totalFireDamage: 0,
      totalFireKills: 0,
      totalWallSmashes: 0,
      totalWindowSmashes: 0,
      totalPropThrows: 0,
      totalEnvHits: 0,
      totalWeaponPickups: 0,
      totalShotsFired: 0,
      totalExplosions: 0,
      totalCoverUses: 0,
      totalPeekShots: 0,
      weaponHits
    }
  };

  if (Number.isInteger(options.playerFighterId) && options.playerFighterId >= 0 && options.playerFighterId < fighters.length) {
    joinDeathmatchAsFighter(state, options.playerFighterId, { silent: true });
  }
  return state;
}

/**
 * Returns the currently player-controlled fighter in a Deathmatch, or null if spectating.
 */
export function getPlayerFighter(match) {
  if (!match || match.playerFighterId == null || !Array.isArray(match.fighters)) return null;
  const f = match.fighters[match.playerFighterId];
  return f && f.isPlayer ? f : null;
}

/**
 * Joins an active Deathmatch by replacing one of the fighters (0..fighterCount-1).
 * Hands any previously controlled fighter cleanly back to AI.
 */
export function joinDeathmatchAsFighter(match, fighterId = 0, options = {}) {
  if (!match || !Array.isArray(match.fighters) || match.fighters.length === 0) return null;
  const idx = clamp(Math.floor(Number(fighterId) || 0), 0, match.fighters.length - 1);
  const nextFighter = match.fighters[idx];
  if (!nextFighter) return null;

  // Hand back any previously player-controlled fighter to AI
  for (let i = 0; i < match.fighters.length; i++) {
    const other = match.fighters[i];
    if (!other) continue;
    if (other.id !== nextFighter.id && other.isPlayer) {
      other.isPlayer = false;
      other.firingWeapon = false;
      other.aimingLaser = false;
      other.crouching = false;
      if (other.state !== 'ko' && other.state !== 'grabbed' && other.state !== 'airborne') {
        other.state = 'approach';
        other.stateTimer = 0;
        other.actionLabel = '🥊 FISTS READY';
      }
    }
  }

  match.playerFighterId = nextFighter.id;
  nextFighter.isPlayer = true;
  nextFighter.pitch = 0;

  // Interrupt AI-only transitional states so the player has immediate crisp control
  const aiOnlyStates = new Set(['seek_cover', 'in_cover', 'peek_fire', 'pickup_weapon', 'pickup_prop', 'firing_weapon', 'recover', 'circle', 'idle']);
  if (aiOnlyStates.has(nextFighter.state)) {
    nextFighter.state = 'approach';
    nextFighter.stateTimer = 0;
  }
  nextFighter.inCover = false;
  nextFighter.crouching = false;
  nextFighter.coverSpot = null;
  nextFighter.targetWeapon = null;
  nextFighter.targetProp = null;
  nextFighter.firingWeapon = false;
  nextFighter.aimingLaser = false;
  nextFighter.weaponFireTimer = 0;
  nextFighter.weaponShotTimer = 0;
  nextFighter.weaponBurstShotsFired = 0;
  nextFighter.weaponPickupCooldown = 0;
  nextFighter.actionCooldown = 0;

  match.playerInput = createDefaultPlayerInput();
  match.playerInput.yaw = nextFighter.yaw;

  if (nextFighter.state !== 'ko') {
    nextFighter.actionLabel = '🎮 PLAYER CONTROL';
  }
  if (!options.silent) {
    match.lastCommentary = `🎮 YOU joined the Deathmatch as ${nextFighter.name}! Fight the other fighters to ${match.killLimit} kills!`;
    match.commentaryAge = 0;
  }
  return nextFighter;
}

/**
 * Releases player control and hands the replaced fighter back to Deathmatch AI.
 */
export function leaveDeathmatchPlayer(match, options = {}) {
  if (!match || match.playerFighterId == null || !Array.isArray(match.fighters)) return false;
  const f = match.fighters[match.playerFighterId];
  match.playerFighterId = null;
  match.playerInput = createDefaultPlayerInput();
  if (f) {
    f.isPlayer = false;
    f.pitch = 0;
    f.firingWeapon = false;
    f.aimingLaser = false;
    f.crouching = false;
    f.inCover = false;
    if (f.state !== 'ko' && f.state !== 'grabbed' && f.state !== 'airborne') {
      f.state = 'approach';
      f.stateTimer = 0;
      f.actionLabel = '🥊 FISTS READY';
    }
    if (!options.silent) {
      match.lastCommentary = `👁️ Returned ${f.name} to AI control — Spectating Deathmatch!`;
      match.commentaryAge = 0;
    }
  }
  return true;
}

/**
 * Updates the current player input state for the controlled fighter.
 * One-shot press latches (firePressed, grapplePressed, interactPressed, dropWeapon, jump)
 * are OR-latched until consumed by the next stepDeathmatch tick.
 */
export function setDeathmatchPlayerInput(match, patch = {}) {
  if (!match) return null;
  if (!match.playerInput) match.playerInput = createDefaultPlayerInput();
  const inp = match.playerInput;
  if (typeof patch.moveForward === 'number' && Number.isFinite(patch.moveForward)) inp.moveForward = clamp(patch.moveForward, -1, 1);
  if (typeof patch.moveRight === 'number' && Number.isFinite(patch.moveRight)) inp.moveRight = clamp(patch.moveRight, -1, 1);
  if (patch.yaw === null) inp.yaw = null;
  else if (typeof patch.yaw === 'number' && Number.isFinite(patch.yaw)) inp.yaw = normalizeAngle(patch.yaw);
  if (typeof patch.pitch === 'number' && Number.isFinite(patch.pitch)) inp.pitch = clamp(patch.pitch, -0.6, 0.6);
  if (typeof patch.sprint === 'boolean') inp.sprint = patch.sprint;
  if (typeof patch.crouch === 'boolean') inp.crouch = patch.crouch;
  if (typeof patch.jump === 'boolean') inp.jump = inp.jump || patch.jump;
  if (typeof patch.fire === 'boolean') inp.fire = patch.fire;
  if (typeof patch.firePressed === 'boolean') inp.firePressed = inp.firePressed || patch.firePressed;
  if (typeof patch.grapple === 'boolean') inp.grapple = patch.grapple;
  if (typeof patch.grapplePressed === 'boolean') inp.grapplePressed = inp.grapplePressed || patch.grapplePressed;
  if (typeof patch.interact === 'boolean') inp.interact = patch.interact;
  if (typeof patch.interactPressed === 'boolean') inp.interactPressed = inp.interactPressed || patch.interactPressed;
  if (typeof patch.dropWeapon === 'boolean') inp.dropWeapon = inp.dropWeapon || patch.dropWeapon;
  if (patch.aimX === null || patch.aimY === null || patch.aimZ === null) {
    inp.aimX = null;
    inp.aimY = null;
    inp.aimZ = null;
  } else if (Number.isFinite(patch.aimX) && Number.isFinite(patch.aimY) && Number.isFinite(patch.aimZ)) {
    inp.aimX = patch.aimX;
    inp.aimY = patch.aimY;
    inp.aimZ = patch.aimZ;
  }
  return inp;
}

/**
 * Checks whether a fighter is near one of the 4 neighborhood houses' front doors
 * (either outside to enter, or inside on floor 1 to exit).
 * Front glazed entry door sits on the front porch at localX = +3.075, localZ = +2.85.
 */
export function findNearbyHouseDoor(fighter, maxDist = 2.8) {
  if (!fighter || fighter.state === 'ko' || fighter.vehicleId != null) return null;
  if ((fighter.y ?? 0) > 2.3) return null;

  let best = null;
  for (let i = 0; i < HOUSE_CONFIGS.length; i++) {
    const h = HOUSE_CONFIGS[i];
    const b = computeHouseBounds(h.offsetX, h.offsetZ);
    const doorX = h.offsetX + 3.075;
    const doorZ = b.maxZ;
    const inside =
      fighter.x >= b.minX - 0.15 &&
      fighter.x <= b.maxX + 0.15 &&
      fighter.z >= b.minZ - 0.15 &&
      fighter.z <= b.maxZ + 0.15;

    if (inside) {
      const dDoor = dist2D(fighter.x, fighter.z, doorX, doorZ);
      // Generous exit range when inside ground floor so player & AI can always exit smoothly
      if (dDoor <= Math.max(4.6, maxDist + 1.8)) {
        if (!best || dDoor < best.dist) {
          best = {
            kind: 'house_exit',
            house: h,
            houseIndex: h.index,
            doorX,
            doorZ,
            dist: dDoor,
            targetX: doorX,
            targetY: -0.18,
            targetZ: b.maxZ + 1.25,
            label: `[E] Exit 🚪 ${h.name}`
          };
        }
      }
    } else {
      const clampedX = clamp(fighter.x, b.minX, b.maxX);
      const clampedZ = clamp(fighter.z, b.minZ, b.maxZ);
      const distToWall = dist2D(fighter.x, fighter.z, clampedX, clampedZ);
      const distToDoor = dist2D(fighter.x, fighter.z, doorX, doorZ);
      const effectiveDist = Math.min(distToDoor, distToWall + 0.35);
      if (distToDoor <= maxDist || distToWall <= 1.65) {
        if (!best || effectiveDist < best.dist) {
          best = {
            kind: 'house_enter',
            house: h,
            houseIndex: h.index,
            doorX,
            doorZ,
            dist: effectiveDist,
            targetX: doorX,
            targetY: 0.08,
            targetZ: b.maxZ - 1.25,
            label: `[E] Enter 🏠 ${h.name} (${h.style})`
          };
        }
      }
    }
  }
  return best;
}

export function startHouseDoorTraverse(fighter, doorInfo, env = {}, events = null) {
  if (!fighter || !doorInfo) return false;
  const entering = doorInfo.kind === 'house_enter';
  const targetGroundY = typeof env.getGroundY === 'function'
    ? env.getGroundY(doorInfo.targetX, doorInfo.targetY + 0.5, doorInfo.targetZ)
    : doorInfo.targetY;
  const endY = Math.max(doorInfo.targetY, targetGroundY);
  const dx = doorInfo.targetX - fighter.x;
  const dz = doorInfo.targetZ - fighter.z;

  fighter.state = 'door_traverse';
  fighter.stateTimer = 0;
  fighter.vx = 0;
  fighter.vy = 0;
  fighter.vz = 0;
  fighter.grounded = true;
  fighter.crouching = false;
  fighter.firingWeapon = false;
  fighter.aimingLaser = false;
  fighter.doorCooldown = 1.45;
  fighter.insideHouseIndex = entering ? doorInfo.houseIndex : null;
  if (Math.hypot(dx, dz) > 0.05) {
    fighter.yaw = Math.atan2(dx, dz);
  }
  fighter.doorTraverse = {
    action: entering ? 'enter' : 'exit',
    houseIndex: doorInfo.houseIndex,
    houseName: doorInfo.house.name,
    startX: fighter.x,
    startY: fighter.y,
    startZ: fighter.z,
    midX: doorInfo.doorX,
    midZ: doorInfo.doorZ,
    endX: doorInfo.targetX,
    endY,
    endZ: doorInfo.targetZ,
    elapsed: 0,
    duration: 0.38
  };
  fighter.actionLabel = entering
    ? `🚪 ENTERING ${doorInfo.house.name.toUpperCase()}`
    : `🚪 EXITING ${doorInfo.house.name.toUpperCase()}`;

  if (events) {
    events.push({
      type: 'house_door',
      action: entering ? 'enter' : 'exit',
      fighterId: fighter.id,
      houseIndex: doorInfo.houseIndex,
      houseName: doorInfo.house.name,
      x: doorInfo.doorX,
      y: endY,
      z: doorInfo.doorZ
    });
  }
  return true;
}

export function stepFighterDoorTraverse(fighter, dt) {
  const tr = fighter.doorTraverse;
  if (!tr) {
    fighter.state = 'approach';
    fighter.stateTimer = 0;
    return false;
  }
  tr.elapsed += dt;
  const t = clamp(tr.elapsed / tr.duration, 0, 1);
  // Smooth S-curve walk from start -> doorway center -> interior/exterior target
  const s = t * t * (3 - 2 * t);
  const omt = 1 - s;
  fighter.x = omt * omt * tr.startX + 2 * omt * s * tr.midX + s * s * tr.endX;
  fighter.z = omt * omt * tr.startZ + 2 * omt * s * tr.midZ + s * s * tr.endZ;
  fighter.y = tr.startY + (tr.endY - tr.startY) * s;
  fighter.vx = 0;
  fighter.vy = 0;
  fighter.vz = 0;
  fighter.grounded = true;
  fighter.animPhase = (fighter.animPhase || 0) + dt * 9.5;
  fighter.actionLabel = tr.action === 'enter'
    ? `🚪 ENTERING ${tr.houseName.toUpperCase()}`
    : `🚪 EXITING ${tr.houseName.toUpperCase()}`;

  if (t >= 1) {
    fighter.x = tr.endX;
    fighter.y = tr.endY;
    fighter.z = tr.endZ;
    fighter.doorTraverse = null;
    fighter.state = 'approach';
    fighter.stateTimer = 0;
  }
  return true;
}

/**
 * Finds the closest nearby vehicle, ground weapon, throwable prop, or house door for the player interact prompt ([E]).
 */
export function findNearbyPlayerInteractable(match, fighter, env = {}, maxDist = 2.25) {
  if (!match || !fighter || fighter.state === 'ko') return null;

  // Currently driving -> [E] Exit Vehicle
  if (fighter.vehicleId != null && Array.isArray(match.vehicles)) {
    const curVeh = match.vehicles.find((vh) => vh.id === fighter.vehicleId);
    if (curVeh) {
      return {
        kind: 'vehicle_exit',
        vehicle: curVeh,
        dist: 0,
        label: `[E] Exit ${curVeh.icon} ${curVeh.name}`
      };
    }
  }

  // Nearby intact driveable vehicle (Jeepney / Tricycle)
  if (Array.isArray(match.vehicles)) {
    let bestVeh = null;
    let bestVehDist = Math.max(3.4, maxDist + 1.1);
    for (let i = 0; i < match.vehicles.length; i++) {
      const vh = match.vehicles[i];
      if (!vh || vh.destroyed || vh.driverId != null) continue;
      const d = dist2D(fighter.x, fighter.z, vh.x, vh.z);
      if (d < bestVehDist && Math.abs((vh.y ?? fighter.y) - fighter.y) < 2.2) {
        bestVehDist = d;
        bestVeh = vh;
      }
    }
    if (bestVeh) {
      return {
        kind: 'vehicle',
        vehicle: bestVeh,
        dist: bestVehDist,
        label: `[E] Drive ${bestVeh.icon} ${bestVeh.name}`
      };
    }
  }
  let bestWeapon = null;
  let bestWeaponDist = maxDist;
  const weapons = match.weapons || [];
  for (let i = 0; i < weapons.length; i++) {
    const w = weapons[i];
    if (!w || w.heldBy != null || w.ammo <= 0) continue;
    const d = dist2D(fighter.x, fighter.z, w.x, w.z);
    if (d < bestWeaponDist && Math.abs((w.y ?? fighter.y) - fighter.y) < 1.9) {
      bestWeaponDist = d;
      bestWeapon = w;
    }
  }
  if (bestWeapon) {
    const spec = WEAPON_SPECS[bestWeapon.type];
    return {
      kind: 'weapon',
      weapon: bestWeapon,
      dist: bestWeaponDist,
      label: fighter.weapon
        ? `[E] Swap to ${spec?.icon || '🔫'} ${spec?.name || bestWeapon.name}`
        : `[E] Pick up ${spec?.icon || '🔫'} ${spec?.name || bestWeapon.name}`
    };
  }
  if (!fighter.heldProp && Array.isArray(env.props)) {
    let bestProp = null;
    let bestPropDist = maxDist;
    for (let i = 0; i < env.props.length; i++) {
      const p = env.props[i];
      if (!p || !p.intact || p.heldBy != null) continue;
      const d = dist2D(fighter.x, fighter.z, p.x, p.z);
      if (d < bestPropDist && Math.abs((p.y ?? fighter.y) - fighter.y) < 1.9) {
        bestPropDist = d;
        bestProp = p;
      }
    }
    if (bestProp) {
      return {
        kind: 'prop',
        prop: bestProp,
        dist: bestPropDist,
        label: `[E] Grab ${bestProp.explosive ? '💥 ' : '🪨 '}${bestProp.name || 'Prop'}`
      };
    }
  }
  const houseDoor = findNearbyHouseDoor(fighter, Math.max(2.8, maxDist + 0.45));
  if (houseDoor) return houseDoor;
  return null;
}

/**
 * Selects the highest-priority living opponent for a fighter in Free-For-All Deathmatch.
 */
export function chooseBestOpponent(fighter, match, env = null) {
  if (!match || !Array.isArray(match.fighters)) return null;
  let best = null;
  let bestScore = -Infinity;
  const spec = fighter.weapon ? WEAPON_SPECS[fighter.weapon.type] : null;
  const canCheckLOS = Boolean(env && ((env.blocks && env.blocks.length > 0) || (env.obstacles && env.obstacles.length > 0)));

  for (let i = 0; i < match.fighters.length; i++) {
    const cand = match.fighters[i];
    if (!cand || cand.id === fighter.id || cand.state === 'ko') continue;
    const d = dist2D(fighter.x, fighter.z, cand.x, cand.z);
    let score = 100 - d * 3.4;
    // Finish off low-HP enemies
    score += (100 - cand.hp) * 0.35;
    // Slight stickiness to current target so fighters don't jitter back and forth
    if (fighter.targetFighterId === cand.id) score += 8;
    // Strongly prefer visible/reachable targets over enemies behind solid buildings
    if (canCheckLOS) {
      const los = hasLineOfSight(
        fighter.x,
        (fighter.y ?? 0) + 1.24,
        fighter.z,
        cand.x,
        (cand.y ?? 0) + 1.05,
        cand.z,
        env
      );
      score += los.clear ? 26 : -20;
    }
    // Snipers & RPGs prefer targets beyond their minRange
    if (spec && spec.minRange && d < spec.minRange) score -= 18;
    if (cand.spawnProtection > 0.3) score -= 22;

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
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

  // 1. Explosive solvent cans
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

  // 2. Active tornadoes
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

  // 3. Active fires & burning furniture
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

  // 4. Unbroken glass windows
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

  // 5. Intact load-bearing walls
  const blocks = env.blocks || [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b || b.destroyed || !b.isLoadBearing) continue;
    const d = dist2D(ox, oz, b.x, b.z);
    const dy = Math.abs((b.y ?? 1.2) - (oy + 1.0));
    if (d < 1.1 || d > 10.0 || dy > 2.2) continue;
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

  // 6. Furniture smash targets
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

  // 7. Street lamp posts & trees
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

  // 8. High-ground drop
  if (oy > 2.2) {
    const dropDirZ = oz >= 0 ? 1 : -1;
    consider({
      type: 'high_drop',
      label: 'HIGH-STORY DROP THROW',
      targetX: ox + (thrower.id % 2 === 0 ? 3.5 : -3.5),
      targetY: -0.18,
      targetZ: oz + dropDirZ * 6.5,
      dist: 7.0,
      launchSpeed: 12.8,
      loftY: 5.5,
      score: 84,
      ref: null
    });
  }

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
 * Evaluates nearby throwable props (explosive solvent cans, furniture, rubble, timber).
 */
export function chooseBestThrowableProp(fighter, opponent, env = {}) {
  const props = env.props || [];
  const oppDist = opponent ? dist2D(fighter.x, fighter.z, opponent.x, opponent.z) : 8.0;
  let best = null;

  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p || !p.intact || p.heldBy != null) continue;
    const d = dist2D(fighter.x, fighter.z, p.x, p.z);
    const dy = Math.abs((p.y ?? 0) - fighter.y);
    if (d > 5.4 || dy > 1.9) continue;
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
 * Evaluates all 7 ground weapon pickups so fighters race for power weapons,
 * grab waterguns to extinguish fire, or pick up ranged firearms & explosives.
 */
export function chooseBestGroundWeapon(fighter, opponent, match, env = {}) {
  if (!match || !Array.isArray(match.weapons) || fighter.weapon) return null;
  let best = null;
  const activeFires = (env.hazards?.fires?.length || 0) + (match.fireHazards?.length || 0);
  const oppDist = opponent ? dist2D(fighter.x, fighter.z, opponent.x, opponent.z) : 12.0;

  for (let i = 0; i < match.weapons.length; i++) {
    const w = match.weapons[i];
    if (!w || w.heldBy != null || w.ammo <= 0 || w.pickupCooldown > 0) continue;
    const d = dist2D(fighter.x, fighter.z, w.x, w.z);
    const dy = Math.abs((w.y ?? 0) - fighter.y);
    if (d > 48.0 || dy > 2.4) continue;

    const spec = WEAPON_SPECS[w.type];
    let score = 80 + (spec?.priorityBonus ?? 15) - d * 1.45 + (w.ammo / (w.maxAmmo || 1)) * 10;

    if (fighter.weaponBias === w.type) score += 9;

    if (w.type === WEAPON_TYPES.WATERGUN) {
      if (fighter.burnTimer > 0.5) score += 58;
      if (opponent?.weapon?.type === WEAPON_TYPES.FLAMETHROWER) score += 18;
      if (activeFires > 0) score += 10;
    } else if (w.type === WEAPON_TYPES.FLAMETHROWER) {
      if (opponent && opponent.wetTimer <= 0.2 && opponent.burnTimer <= 0.5) score += 14;
      if (opponent && opponent.wetTimer > 2.0) score -= 10;
    } else if (w.type === WEAPON_TYPES.SNIPER_RIFLE) {
      if (oppDist > 12.0) score += 16;
    } else if (w.type === WEAPON_TYPES.RPG) {
      if (oppDist > 8.0) score += 12;
    } else if (w.type === WEAPON_TYPES.GRENADE) {
      if (oppDist > 4.5 && oppDist < 16.0) score += 8;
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
export function dropFighterWeapon(match, fighter, events = null, impulseScale = 1.0) {
  if (!fighter || !fighter.weapon) return null;
  const w = fighter.weapon;
  fighter.weapon = null;
  fighter.gravityHeld = null;
  fighter.firingWeapon = false;
  fighter.aimingLaser = false;
  fighter.weaponFireTimer = 0;
  fighter.weaponShotTimer = 0;
  fighter.weaponBurstShotsFired = 0;
  fighter.hydroPressureTime = 0;
  fighter.weaponPickupCooldown = Math.max(fighter.weaponPickupCooldown, 0.9);

  w.heldBy = null;
  w.grounded = false;
  w.pickupCooldown = 0.8;

  const sideSign = fighter.id % 2 === 0 ? -1 : 1;
  const sideX = Math.cos(fighter.yaw) * sideSign;
  const sideZ = -Math.sin(fighter.yaw) * sideSign;
  w.x = clamp(fighter.x + sideX * 0.45, ARENA_BOUNDS.minX + 1.2, ARENA_BOUNDS.maxX - 1.2);
  w.y = fighter.y + 1.08;
  w.z = clamp(fighter.z + sideZ * 0.45, ARENA_BOUNDS.minZ + 1.2, ARENA_BOUNDS.maxZ - 1.2);
  w.vx = fighter.vx * 0.35 + sideX * 2.8 * impulseScale;
  w.vy = 3.2 * impulseScale;
  w.vz = fighter.vz * 0.35 + sideZ * 2.8 * impulseScale;

  const depleted = w.ammo <= 0;
  if (match && depleted && Array.isArray(match.weapons)) {
    const idx = match.weapons.indexOf(w);
    if (idx >= 0) match.weapons.splice(idx, 1);
    if (Array.isArray(match.weaponRespawns)) {
      match.weaponRespawns.push({ type: w.type, timer: 6.5 });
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
 * Casts a 3D ray against intact load-bearing walls AND solid town obstacles
 * (buildings, jeepneys, CHB walls, market stalls) so streams, bullets, lasers,
 * and AI line-of-sight stop realistically at solid cover.
 */
function intersectRayAABB(nx, ny, nz, dirX, dirY, dirZ, maxDist, minX, maxX, minY, maxY, minZ, maxZ) {
  let tmin = 0.0;
  let tmax = maxDist;

  if (Math.abs(dirX) < 1e-6) {
    if (nx < minX || nx > maxX) return -1;
  } else {
    let t1 = (minX - nx) / dirX;
    let t2 = (maxX - nx) / dirX;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return -1;
  }

  if (Math.abs(dirY) < 1e-6) {
    if (ny < minY || ny > maxY) return -1;
  } else {
    let t1 = (minY - ny) / dirY;
    let t2 = (maxY - ny) / dirY;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return -1;
  }

  if (Math.abs(dirZ) < 1e-6) {
    if (nz < minZ || nz > maxZ) return -1;
  } else {
    let t1 = (minZ - nz) / dirZ;
    let t2 = (maxZ - nz) / dirZ;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return -1;
  }

  return tmin;
}

const _envSpatialCache = new WeakMap();
const _rayBlocksScratch = [];
const _rayObstaclesScratch = [];
const _colBlocksScratch = [];
const _colObstaclesScratch = [];

function getEnvSpatialGrids(env) {
  if (!env || typeof env !== 'object') return null;
  let cached = _envSpatialCache.get(env);
  const blocks = env.blocks;
  const obstacles = env.obstacles;
  const bLen = Array.isArray(blocks) ? blocks.length : 0;
  const oLen = Array.isArray(obstacles) ? obstacles.length : 0;
  if (cached && cached.bLen === bLen && cached.oLen === oLen) {
    return cached;
  }
  const blockGrid = bLen >= 16 ? new SpatialHashGrid(8.0) : null;
  if (blockGrid) {
    for (let i = 0; i < bLen; i++) {
      const b = blocks[i];
      if (!b || b.destroyed || !b.isLoadBearing) continue;
      const hw = (b.w ?? 1.0) * 0.5;
      const hd = (b.d ?? 0.3) * 0.5;
      blockGrid.insertAABB(b, b.x - hw, b.x + hw, b.z - hd, b.z + hd);
    }
  }
  const obstacleGrid = oLen >= 16 ? new SpatialHashGrid(8.0) : null;
  if (obstacleGrid) {
    for (let i = 0; i < oLen; i++) {
      const ob = obstacles[i];
      if (!ob || ob.destroyed) continue;
      const minX = ob.minX ?? (ob.x - (ob.w ?? 1.0) * 0.5);
      const maxX = ob.maxX ?? (ob.x + (ob.w ?? 1.0) * 0.5);
      const minZ = ob.minZ ?? (ob.z - (ob.d ?? 1.0) * 0.5);
      const maxZ = ob.maxZ ?? (ob.z + (ob.d ?? 1.0) * 0.5);
      obstacleGrid.insertAABB(ob, minX, maxX, minZ, maxZ);
    }
  }
  cached = { blockGrid, obstacleGrid, bLen, oLen };
  _envSpatialCache.set(env, cached);
  return cached;
}

function computeWeaponRayEnd(nx, ny, nz, dirX, dirY, dirZ, maxRange, env) {
  let bestDist = maxRange;
  let hitWall = false;
  let hitObstacle = false;
  let blockId = null;
  let blockRef = null;
  let obstacleRef = null;

  const grids = getEnvSpatialGrids(env);
  const endX = nx + dirX * maxRange;
  const endZ = nz + dirZ * maxRange;

  const blocks = grids?.blockGrid
    ? grids.blockGrid.querySegment(nx, nz, endX, endZ, _rayBlocksScratch)
    : (env?.blocks || []);
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b || b.destroyed || !b.isLoadBearing) continue;
    const minX = b.x - (b.w ?? 1.0) * 0.5;
    const maxX = b.x + (b.w ?? 1.0) * 0.5;
    const minY = (b.y ?? 1.4) - (b.h ?? 2.8) * 0.5;
    const maxY = (b.y ?? 1.4) + (b.h ?? 2.8) * 0.5;
    const minZ = b.z - (b.d ?? 0.3) * 0.5;
    const maxZ = b.z + (b.d ?? 0.3) * 0.5;

    const tmin = intersectRayAABB(nx, ny, nz, dirX, dirY, dirZ, bestDist, minX, maxX, minY, maxY, minZ, maxZ);
    if (tmin > 0.15 && tmin < bestDist) {
      bestDist = tmin;
      hitWall = true;
      hitObstacle = true;
      blockId = b.id;
      blockRef = b;
      obstacleRef = null;
    }
  }

  const obstacles = grids?.obstacleGrid
    ? grids.obstacleGrid.querySegment(nx, nz, nx + dirX * bestDist, nz + dirZ * bestDist, _rayObstaclesScratch)
    : (env?.obstacles || []);
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    if (!ob || ob.destroyed) continue;
    const minX = ob.minX ?? (ob.x - (ob.w ?? 1.0) * 0.5);
    const maxX = ob.maxX ?? (ob.x + (ob.w ?? 1.0) * 0.5);
    const minY = ob.minY ?? ((ob.y ?? 1.0) - (ob.h ?? 2.0) * 0.5);
    const maxY = ob.maxY ?? ((ob.y ?? 1.0) + (ob.h ?? 2.0) * 0.5);
    const minZ = ob.minZ ?? (ob.z - (ob.d ?? 1.0) * 0.5);
    const maxZ = ob.maxZ ?? (ob.z + (ob.d ?? 1.0) * 0.5);

    const tmin = intersectRayAABB(nx, ny, nz, dirX, dirY, dirZ, bestDist, minX, maxX, minY, maxY, minZ, maxZ);
    if (tmin > 0.15 && tmin < bestDist) {
      bestDist = tmin;
      hitWall = true;
      hitObstacle = true;
      blockId = null;
      blockRef = null;
      obstacleRef = ob;
    }
  }

  return { dist: bestDist, hitWall, hitObstacle, blockId, blockRef, obstacleRef };
}

/**
 * Checks whether a clear 3D line-of-sight exists between point A and point B
 * across all intact house walls and solid Filipino town buildings/objects.
 */
export function hasLineOfSight(ax, ay, az, bx, by, bz, env = {}) {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.2) {
    return { clear: true, dist, hitWall: false, hitObstacle: false, blockRef: null, obstacleRef: null };
  }
  const inv = 1 / dist;
  const ray = computeWeaponRayEnd(ax, ay, az, dx * inv, dy * inv, dz * inv, dist - 0.12, env);
  const blocked = ray.hitObstacle && ray.dist < dist - 0.18;
  return {
    clear: !blocked,
    dist: ray.dist,
    hitWall: blocked && ray.hitWall,
    hitObstacle: blocked,
    blockRef: blocked ? ray.blockRef : null,
    obstacleRef: blocked ? ray.obstacleRef : null
  };
}

/**
 * Tests whether a candidate fighter position (x, y, z) is sheltered in cover
 * from a given threat (ray from threat eye height to crouched fighter height is blocked).
 */
export function isPositionInCoverFrom(x, y, z, threat, env = {}, crouchHeight = 0.72) {
  if (!threat) return false;
  const los = hasLineOfSight(
    threat.x,
    (threat.y ?? -0.18) + 1.24,
    threat.z,
    x,
    y + crouchHeight,
    z,
    env
  );
  return !los.clear;
}

function isPointBlockedBySolidEnv(x, y, z, pad, env) {
  const blocks = env?.blocks || [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b || b.destroyed || !b.isLoadBearing) continue;
    const minY = (b.y ?? 1.4) - (b.h ?? 2.8) * 0.5;
    const maxY = (b.y ?? 1.4) + (b.h ?? 2.8) * 0.5;
    if (y + FIGHTER_HEIGHT < minY + 0.1 || y > maxY - 0.1) continue;
    const hw = (b.w ?? 1.0) * 0.5 + pad;
    const hd = (b.d ?? 0.3) * 0.5 + pad;
    if (Math.abs(x - b.x) < hw && Math.abs(z - b.z) < hd) return true;
  }
  const obstacles = env?.obstacles || [];
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    if (!ob || ob.destroyed) continue;
    const minY = ob.minY ?? ((ob.y ?? 1.0) - (ob.h ?? 2.0) * 0.5);
    const maxY = ob.maxY ?? ((ob.y ?? 1.0) + (ob.h ?? 2.0) * 0.5);
    if (y + FIGHTER_HEIGHT < minY + 0.1 || y > maxY - 0.1) continue;
    const minX = (ob.minX ?? (ob.x - (ob.w ?? 1.0) * 0.5)) - pad;
    const maxX = (ob.maxX ?? (ob.x + (ob.w ?? 1.0) * 0.5)) + pad;
    const minZ = (ob.minZ ?? (ob.z - (ob.d ?? 1.0) * 0.5)) - pad;
    const maxZ = (ob.maxZ ?? (ob.z + (ob.d ?? 1.0) * 0.5)) + pad;
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) return true;
  }
  return false;
}

function isPointNearFire(x, z, match, env, extraPad = 1.15) {
  const check = (list) => {
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const fh = list[i];
      if (!fh) continue;
      if (dist2D(x, z, fh.x, fh.z) < (fh.radius ?? FIRE_DAMAGE_CONFIG.defaultFireRadius) + extraPad) {
        return true;
      }
    }
    return false;
  };
  return check(match?.fireHazards) || check(env?.hazards?.fires);
}

/**
 * Evaluates surrounding buildings, intact house walls, jeepneys, CHB walls, and
 * street structures to find the highest-value tactical cover & corner-peek position.
 */
export function findBestCoverSpot(fighter, primaryThreat, allThreats = [], env = {}, options = {}) {
  if (!fighter || !primaryThreat) return null;
  const maxSearchRadius = options.maxSearchRadius ?? 22.0;
  const match = options.match ?? null;
  const goalX = options.goalX ?? null;
  const goalZ = options.goalZ ?? null;
  const fy = fighter.y ?? -0.18;
  const spec = fighter.weapon && fighter.weapon.ammo > 0 ? WEAPON_SPECS[fighter.weapon.type] : null;
  const idealRange = spec ? spec.idealRange : 8.5;

  // Gather candidate cover AABBs within search radius from both town obstacles & intact house walls
  const coverBoxes = [];
  const obstacles = env?.obstacles || [];
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    if (!ob || ob.destroyed) continue;
    const minY = ob.minY ?? ((ob.y ?? 1.0) - (ob.h ?? 2.0) * 0.5);
    const maxY = ob.maxY ?? ((ob.y ?? 1.0) + (ob.h ?? 2.0) * 0.5);
    if (fy + 1.4 < minY || fy > maxY - 0.5) continue;
    if (maxY - fy < 0.92) continue;
    const cx = ob.x;
    const cz = ob.z;
    const w = ob.w ?? ((ob.maxX ?? 0) - (ob.minX ?? 0));
    const d = ob.d ?? ((ob.maxZ ?? 0) - (ob.minZ ?? 0));
    if (Math.max(w, d) < 0.85) continue;
    const approxDist = dist2D(fighter.x, fighter.z, cx, cz) - Math.hypot(w, d) * 0.5;
    if (approxDist > maxSearchRadius) continue;
    coverBoxes.push({
      id: ob.id ?? `ob_${i}`,
      name: ob.name || 'Building Cover',
      x: cx,
      z: cz,
      w,
      d,
      maxY,
      coverType: ob.coverType || (maxY - fy < 1.85 ? 'low' : 'full')
    });
  }

  const blocks = env?.blocks || [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b || b.destroyed || !b.isLoadBearing) continue;
    const minY = (b.y ?? 1.4) - (b.h ?? 2.8) * 0.5;
    const maxY = (b.y ?? 1.4) + (b.h ?? 2.8) * 0.5;
    if (fy + 1.4 < minY || fy > maxY - 0.6) continue;
    const w = b.w ?? 1.0;
    const d = b.d ?? 0.3;
    if (Math.max(w, d) < 0.95) continue;
    const approxDist = dist2D(fighter.x, fighter.z, b.x, b.z) - Math.hypot(w, d) * 0.5;
    if (approxDist > maxSearchRadius) continue;
    coverBoxes.push({
      id: `blk_${b.id ?? i}`,
      name: 'House Wall',
      x: b.x,
      z: b.z,
      w,
      d,
      maxY,
      coverType: maxY - fy < 1.85 ? 'low' : 'full'
    });
  }

  if (coverBoxes.length === 0) return null;

  const toThreatX = primaryThreat.x - fighter.x;
  const toThreatZ = primaryThreat.z - fighter.z;
  const curThreatDist = Math.hypot(toThreatX, toThreatZ) || 1;
  const toThreatDirX = toThreatX / curThreatDist;
  const toThreatDirZ = toThreatZ / curThreatDist;

  const pad = FIGHTER_RADIUS + 0.44;
  const peekOut = 1.05;
  let best = null;

  for (let i = 0; i < coverBoxes.length; i++) {
    const ob = coverBoxes[i];
    const hw = ob.w * 0.5;
    const hd = ob.d * 0.5;
    const minX = ob.x - hw;
    const maxX = ob.x + hw;
    const minZ = ob.z - hd;
    const maxZ = ob.z + hd;

    // Generate corner-cover + center-face cover candidates around the sheltered sides of the obstacle
    const cornerInsetX = Math.min(0.45, hw * 0.45);
    const cornerInsetZ = Math.min(0.45, hd * 0.45);
    const rawSpots = [];

    // Sheltered side opposite threat in Z
    if (primaryThreat.z > ob.z - hd) {
      // North face (-Z) shields against threat to the South
      rawSpots.push({ x: ob.x, z: minZ - pad, peekX: ob.x, peekZ: minZ - pad, isCorner: false });
      if (ob.w >= 1.5) {
        rawSpots.push({ x: minX + cornerInsetX, z: minZ - pad, peekX: minX - peekOut, peekZ: minZ - pad * 0.5, isCorner: true, peekSign: -1 });
        rawSpots.push({ x: maxX - cornerInsetX, z: minZ - pad, peekX: maxX + peekOut, peekZ: minZ - pad * 0.5, isCorner: true, peekSign: 1 });
      }
    }
    if (primaryThreat.z < ob.z + hd) {
      // South face (+Z) shields against threat to the North
      rawSpots.push({ x: ob.x, z: maxZ + pad, peekX: ob.x, peekZ: maxZ + pad, isCorner: false });
      if (ob.w >= 1.5) {
        rawSpots.push({ x: minX + cornerInsetX, z: maxZ + pad, peekX: minX - peekOut, peekZ: maxZ + pad * 0.5, isCorner: true, peekSign: -1 });
        rawSpots.push({ x: maxX - cornerInsetX, z: maxZ + pad, peekX: maxX + peekOut, peekZ: maxZ + pad * 0.5, isCorner: true, peekSign: 1 });
      }
    }
    if (primaryThreat.x > ob.x - hw) {
      // West face (-X) shields against threat to the East
      rawSpots.push({ x: minX - pad, z: ob.z, peekX: minX - pad, peekZ: ob.z, isCorner: false });
      if (ob.d >= 1.5) {
        rawSpots.push({ x: minX - pad, z: minZ + cornerInsetZ, peekX: minX - pad * 0.5, peekZ: minZ - peekOut, isCorner: true, peekSign: -1 });
        rawSpots.push({ x: minX - pad, z: maxZ - cornerInsetZ, peekX: minX - pad * 0.5, peekZ: maxZ + peekOut, isCorner: true, peekSign: 1 });
      }
    }
    if (primaryThreat.x < ob.x + hw) {
      // East face (+X) shields against threat to the West
      rawSpots.push({ x: maxX + pad, z: ob.z, peekX: maxX + pad, peekZ: ob.z, isCorner: false });
      if (ob.d >= 1.5) {
        rawSpots.push({ x: maxX + pad, z: minZ + cornerInsetZ, peekX: maxX + pad * 0.5, peekZ: minZ - peekOut, isCorner: true, peekSign: -1 });
        rawSpots.push({ x: maxX + pad, z: maxZ - cornerInsetZ, peekX: maxX + pad * 0.5, peekZ: maxZ + peekOut, isCorner: true, peekSign: 1 });
      }
    }

    for (let si = 0; si < rawSpots.length; si++) {
      const sp = rawSpots[si];
      if (
        sp.x < ARENA_BOUNDS.minX + 1.1 ||
        sp.x > ARENA_BOUNDS.maxX - 1.1 ||
        sp.z < ARENA_BOUNDS.minZ + 1.1 ||
        sp.z > ARENA_BOUNDS.maxZ - 1.1
      ) {
        continue;
      }
      if (isPointBlockedBySolidEnv(sp.x, fy, sp.z, FIGHTER_RADIUS + 0.08, env)) continue;
      if (isPointNearFire(sp.x, sp.z, match, env, 1.25)) continue;

      const travelDist = dist2D(fighter.x, fighter.z, sp.x, sp.z);
      if (travelDist > maxSearchRadius) continue;

      // Must actually block line-of-sight from primary threat at crouch height!
      if (!isPositionInCoverFrom(sp.x, fy, sp.z, primaryThreat, env, 0.72)) continue;

      const threatDistFromCover = dist2D(sp.x, sp.z, primaryThreat.x, primaryThreat.z);
      let score = 70.0 - travelDist * 2.85;

      // Multi-threat protection bonus (avoid getting crossfired from behind!)
      for (let ti = 0; ti < allThreats.length; ti++) {
        const th = allThreats[ti];
        if (!th || th.id === fighter.id || th.id === primaryThreat.id || th.state === 'ko') continue;
        if (dist2D(sp.x, sp.z, th.x, th.z) < 28.0) {
          if (isPositionInCoverFrom(sp.x, fy, sp.z, th, env, 0.72)) {
            score += 18.0;
          } else if (th.weapon && th.weapon.ammo > 0) {
            score -= 14.0;
          }
        }
      }

      // Check peek viability: either corner peek (peekX, peekZ) OR standing pop-up over low cover!
      const px = clamp(sp.peekX, ARENA_BOUNDS.minX + 1.0, ARENA_BOUNDS.maxX - 1.0);
      const pz = clamp(sp.peekZ, ARENA_BOUNDS.minZ + 1.0, ARENA_BOUNDS.maxZ - 1.0);
      let canPeek = false;
      if (ob.coverType === 'low' && ob.maxY - fy < 1.55) {
        const overLos = hasLineOfSight(sp.x, fy + 1.36, sp.z, primaryThreat.x, (primaryThreat.y ?? fy) + 1.05, primaryThreat.z, env);
        if (overLos.clear) {
          canPeek = true;
          score += 24.0;
        }
      }
      if (!canPeek && sp.isCorner && !isPointBlockedBySolidEnv(px, fy, pz, FIGHTER_RADIUS + 0.05, env)) {
        const cornerLos = hasLineOfSight(px, fy + 1.24, pz, primaryThreat.x, (primaryThreat.y ?? fy) + 1.0, primaryThreat.z, env);
        if (cornerLos.clear) {
          canPeek = true;
          score += 28.0;
        }
      }

      // Anti-frontal-rush: penalize running straight toward an armed threat across open space
      if (travelDist > 1.2 && primaryThreat.weapon && primaryThreat.weapon.ammo > 0) {
        const moveDot = ((sp.x - fighter.x) / travelDist) * toThreatDirX + ((sp.z - fighter.z) / travelDist) * toThreatDirZ;
        if (moveDot > 0.55 && threatDistFromCover < curThreatDist - 1.5) {
          score -= 22.0;
        }
      }

      // Tactical range preference for armed fighters vs safe flanking for unarmed
      if (spec) {
        const rangeErr = Math.abs(threatDistFromCover - idealRange);
        score += Math.max(-18, 16 - rangeErr * 1.15);
      } else if (goalX != null && goalZ != null) {
        const curGoalDist = dist2D(fighter.x, fighter.z, goalX, goalZ);
        const newGoalDist = dist2D(sp.x, sp.z, goalX, goalZ);
        score += clamp((curGoalDist - newGoalDist) * 2.2, -14, 24);
      }

      // Don't take cover right in melee arm's reach of an enemy
      if (threatDistFromCover < 3.2) {
        score -= 42.0;
      }
      // Encourage rotating cover if already used this spot recently
      if (fighter.lastCoverId && fighter.lastCoverId === ob.id && travelDist < 2.2) {
        score -= 8.0;
      }

      if (!best || score > best.score) {
        best = {
          x: sp.x,
          z: sp.z,
          peekX: ob.coverType === 'low' && ob.maxY - fy < 1.55 && !sp.isCorner ? sp.x : px,
          peekZ: ob.coverType === 'low' && ob.maxY - fy < 1.55 && !sp.isCorner ? sp.z : pz,
          obstacleId: ob.id,
          obstacleName: ob.name,
          coverType: ob.coverType,
          isCorner: sp.isCorner,
          peekSign: sp.peekSign || 1,
          canPeek,
          dist: travelDist,
          threatDist: threatDistFromCover,
          score
        };
      }
    }
  }

  return best && best.score > 10 ? best : null;
}

/**
 * Evaluates whether a fighter should seek building/object cover rather than
 * rushing blindly or standing exposed in open line-of-fire.
 */
export function shouldSeekCover(fighter, opp, match, env = {}, hasLOS = true) {
  if (!fighter || !opp || opp.state === 'ko') return { wantCover: false, urgency: 0, reason: '' };
  const hasObstacles = (env?.obstacles?.length || 0) > 0 || (env?.blocks?.length || 0) > 0;
  if (!hasObstacles) return { wantCover: false, urgency: 0, reason: '' };

  const horizDist = dist2D(fighter.x, fighter.z, opp.x, opp.z);
  if (horizDist < 2.5) return { wantCover: false, urgency: 0, reason: 'melee_range' };
  if (fighter.inFire) return { wantCover: false, urgency: 0, reason: 'escape_fire' };

  const oppArmed = Boolean(opp.weapon && opp.weapon.ammo > 0);
  const selfArmed = Boolean(fighter.weapon && fighter.weapon.ammo > 0);
  // Pure melee brawls (or two unarmed fighters): never hide behind walls — stay aggressive and fight!
  if (match?.meleeOnly || (!selfArmed && !oppArmed)) {
    return { wantCover: false, urgency: 0, reason: 'melee_brawl' };
  }
  const cautious = fighter.cautiousness ?? 0.98;

  // 1. Actively taking damage / under fire while exposed -> urgent cover!
  if ((fighter.recentDamageTaken >= 10 || fighter.underFireTimer > 0.35) && hasLOS && horizDist > 2.8) {
    return { wantCover: true, urgency: 1.0, reason: 'under_fire' };
  }

  // 2. Low health while exposed -> fall back to cover!
  if (fighter.hp < 58 * cautious && hasLOS && horizDist > 3.2) {
    return { wantCover: true, urgency: 0.92, reason: 'low_hp' };
  }

  // 3. Weapon on cooldown while exposed to an enemy -> duck behind cover between bursts!
  if (selfArmed && fighter.weaponCooldown > 0.16 && hasLOS && horizDist > 3.5) {
    return { wantCover: true, urgency: 0.85, reason: 'weapon_cooldown' };
  }

  // 4. Unarmed fighter exposed to an armed opponent at active threat range -> DO NOT rush blindly into bullets!
  if (!selfArmed && oppArmed && hasLOS && horizDist > 3.8 && horizDist < 24.0) {
    return { wantCover: true, urgency: 0.95, reason: 'avoid_blind_rush' };
  }

  // 5. Armed fighter facing an armed opponent in open ground -> establish a tactical cover/peek angle!
  if (selfArmed && oppArmed && hasLOS && horizDist > 5.5 && horizDist < 24.0 && fighter.repositionCooldown <= 0) {
    return { wantCover: true, urgency: 0.72, reason: 'tactical_position' };
  }

  return { wantCover: false, urgency: 0, reason: '' };
}

/**
 * Steers a desired 2D movement vector smoothly around buildings, jeepneys,
 * CHB walls, and active ground fire hazards so fighters bound cleanly around corners
 * instead of walking head-first into walls or flames.
 */
export function computeObstacleAvoidanceSteering(fighter, dirX, dirZ, env = {}, match = null) {
  const len = Math.hypot(dirX, dirZ);
  if (len < 1e-4) return { x: 0, z: 0, deflected: false };
  const ux = dirX / len;
  const uz = dirZ / len;
  const fy = fighter.y ?? -0.18;

  const isProbeBlocked = (px, pz) => {
    if (
      px < ARENA_BOUNDS.minX + 0.8 ||
      px > ARENA_BOUNDS.maxX - 0.8 ||
      pz < ARENA_BOUNDS.minZ + 0.8 ||
      pz > ARENA_BOUNDS.maxZ - 0.8
    ) {
      return true;
    }
    if (isPointBlockedBySolidEnv(px, fy, pz, FIGHTER_RADIUS + 0.16, env)) return true;
    if (!fighter.inFire && isPointNearFire(px, pz, match, env, 0.55)) return true;
    return false;
  };

  const insideRoom = fighter.insideHouseIndex != null;
  const lookNear = insideRoom ? 0.56 : 1.15;
  const lookFar = insideRoom ? 1.16 : 2.25;
  const blockedAhead =
    isProbeBlocked(fighter.x + ux * lookNear, fighter.z + uz * lookNear) ||
    isProbeBlocked(fighter.x + ux * lookFar, fighter.z + uz * lookFar);

  if (!blockedAhead) {
    return { x: ux, z: uz, deflected: false };
  }

  // Test left & right angled steering rays to find the clearest corner path
  const angles = insideRoom
    ? [0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.85, -1.85, 2.4, -2.4, Math.PI]
    : [0.55, -0.55, 1.05, -1.05, 1.55, -1.55, 2.1, -2.1];
  const baseAng = Math.atan2(ux, uz);
  // Prefer fighter's strafeSign side first for consistent non-oscillating corner navigation
  const ordered = fighter.strafeSign >= 0
    ? angles
    : angles.map((a) => -a);

  for (let i = 0; i < ordered.length; i++) {
    const ang = baseAng + ordered[i];
    const cx = Math.sin(ang);
    const cz = Math.cos(ang);
    if (
      !isProbeBlocked(fighter.x + cx * lookNear, fighter.z + cz * lookNear) &&
      !isProbeBlocked(fighter.x + cx * lookFar, fighter.z + cz * lookFar)
    ) {
      return { x: cx, z: cz, deflected: true };
    }
  }

  // Tight interior fallback: accept any ray clear at near distance before sliding
  if (insideRoom) {
    for (let i = 0; i < ordered.length; i++) {
      const ang = baseAng + ordered[i];
      const cx = Math.sin(ang);
      const cz = Math.cos(ang);
      if (!isProbeBlocked(fighter.x + cx * lookNear, fighter.z + cz * lookNear)) {
        return { x: cx, z: cz, deflected: true };
      }
    }
  }

  // Fallback: perpendicular slide along strafeSign
  const px = -uz * (fighter.strafeSign || 1);
  const pz = ux * (fighter.strafeSign || 1);
  return { x: px, z: pz, deflected: true };
}

function stepGroundWeapons(match, dt, env, events) {
  if (!Array.isArray(match.weapons)) return;
  const tornadoes = env.hazards?.tornadoes || [];

  for (let i = 0; i < match.weapons.length; i++) {
    const w = match.weapons[i];
    if (w.heldBy != null) {
      const holder = match.fighters[w.heldBy];
      if (holder && holder.state !== 'ko') {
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

    for (let ti = 0; ti < tornadoes.length; ti++) {
      const t = tornadoes[ti];
      if (!t || !t.active) continue;
      const res = computeTornadoBodyForce({
        tornado: t,
        pos: { x: w.x, y: w.y + 0.35, z: w.z },
        vel: { x: w.vx, y: w.vy, z: w.vz },
        mass: 8.0,
        density: 1.4,
        halfExtents: { x: 0.35, y: 0.25, z: 0.35 },
        dt
      });
      if (res && res.dv) {
        w.vx += res.dv.x * 0.65;
        w.vy += res.dv.y * 0.55;
        w.vz += res.dv.z * 0.65;
        if (res.dv.y > 0.05) w.grounded = false;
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

  // Respawn depleted weapons at scattered open spawn points around the 4x map
  if (Array.isArray(match.weaponRespawns) && match.weaponRespawns.length > 0 && !match.matchOver) {
    for (let i = match.weaponRespawns.length - 1; i >= 0; i--) {
      const r = match.weaponRespawns[i];
      r.timer -= dt;
      if (r.timer <= 0) {
        const typeIdx = ALL_WEAPON_TYPES.indexOf(r.type);
        const startIdx = (typeIdx * 5 + match.nextWeaponId * 7 + match.matchNumber * 3) % WEAPON_SPAWN_POINTS.length;
        let chosenPt = WEAPON_SPAWN_POINTS[startIdx];
        let bestSpreadScore = -Infinity;

        for (let k = 0; k < WEAPON_SPAWN_POINTS.length; k++) {
          const pt = WEAPON_SPAWN_POINTS[(startIdx + k) % WEAPON_SPAWN_POINTS.length];
          let minWeaponDist = 999;
          for (let wi = 0; wi < match.weapons.length; wi++) {
            const existing = match.weapons[wi];
            if (!existing || existing.heldBy != null) continue;
            const d = dist2D(pt.x, pt.z, existing.x, existing.z);
            if (d < minWeaponDist) minWeaponDist = d;
          }
          // Prefer unoccupied spawn points scattered far from existing pickups
          const score = Math.min(minWeaponDist, 24.0) + ((k + match.nextWeaponId) % 5) * 0.25;
          if (score > bestSpreadScore) {
            bestSpreadScore = score;
            chosenPt = pt;
          }
        }

        const sx = clamp(chosenPt.x, ARENA_BOUNDS.minX + 1.8, ARENA_BOUNDS.maxX - 1.8);
        const sz = clamp(chosenPt.z, ARENA_BOUNDS.minZ + 1.8, ARENA_BOUNDS.maxZ - 1.8);
        const sy = typeof env.getGroundY === 'function' ? env.getGroundY(sx, 1.0, sz) : -0.18;
        const spawned = spawnDeathmatchWeapon(match, r.type, sx, sy + 0.9, sz);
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
        match.weaponRespawns.splice(i, 1);
      }
    }
  }
}

function stepFireHazards(match, dt, env, events) {
  if (!Array.isArray(match.fireHazards) || match.fireHazards.length === 0) return;
  const flood = env.hazards?.flashFlood;
  for (let i = match.fireHazards.length - 1; i >= 0; i--) {
    const fh = match.fireHazards[i];
    if (!fh.permanent) {
      fh.ttl -= dt;
      if (fh.ttl <= 0) {
        match.fireHazards.splice(i, 1);
        continue;
      }
      if (fh.ttl < 1.5) {
        fh.intensity = Math.max(0.2, (fh.ttl / 1.5) * 0.9);
      }
    }

    // Water puddles or flash flood extinguish active ground fire pools
    let extinguished = false;
    if (typeof env.getWaterAt === 'function') {
      const w = env.getWaterAt(fh.x, fh.y, fh.z);
      if (w && w.depth > 0.04) {
        if (fh.permanent) {
          fh.intensity = Math.max(0.25, fh.intensity - dt * 0.65);
        } else {
          fh.ttl -= dt * 6.5;
          if (fh.ttl <= 0) extinguished = true;
        }
      }
    }
    if (!extinguished && flood && flood.active && flood.intensity > 0.15) {
      const res = computeFloodBodyForce({
        flood,
        pos: { x: fh.x, y: fh.y + 0.2, z: fh.z },
        vel: { x: 0, y: 0, z: 0 },
        mass: 50,
        density: 1.0,
        halfExtents: { x: 0.5, y: 0.2, z: 0.5 },
        dt
      });
      if (res && !fh.permanent) {
        extinguished = true;
      }
    }
    if (extinguished) {
      events.push({ type: 'water_extinguish', fighterId: null, x: fh.x, y: fh.y + 0.4, z: fh.z });
      match.fireHazards.splice(i, 1);
    }
  }
}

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

function pickSafeRespawnPoint(match, fighter, env) {
  const candidates = [
    [ARENA_BOUNDS.minX + 7.5, ARENA_BOUNDS.minZ + 6.0],
    [ARENA_BOUNDS.maxX - 7.5, ARENA_BOUNDS.minZ + 6.0],
    [ARENA_BOUNDS.minX + 7.5, ARENA_BOUNDS.maxZ - 5.5],
    [ARENA_BOUNDS.maxX - 7.5, ARENA_BOUNDS.maxZ - 5.5],
    [-25.0, 5.5],
    [57.0, 5.5],
    [0.0, -14.5],
    [32.0, -14.5],
    [-4.0, 19.0],
    [36.0, 19.0],
    [15.9, -16.0],
    [15.9, 20.5]
  ];
  let bestPt = { x: clamp(match.anchorX, ARENA_BOUNDS.minX + 2, ARENA_BOUNDS.maxX - 2), z: 18.0 };
  let bestScore = -Infinity;
  const allFires = [...(env.hazards?.fires || []), ...(match.fireHazards || [])];

  for (let i = 0; i < candidates.length; i++) {
    const cx = clamp(candidates[i][0], ARENA_BOUNDS.minX + 2.2, ARENA_BOUNDS.maxX - 2.2);
    const cz = clamp(candidates[i][1], ARENA_BOUNDS.minZ + 2.2, ARENA_BOUNDS.maxZ - 2.2);
    if (isInsideHouseFootprint(cx, cz, 0.9) || isInsideTownObstacle(cx, cz, 0.9)) continue;

    let minEnemyDist = 999;
    for (let fi = 0; fi < match.fighters.length; fi++) {
      const other = match.fighters[fi];
      if (!other || other.id === fighter.id || other.state === 'ko') continue;
      const d = dist2D(cx, cz, other.x, other.z);
      if (d < minEnemyDist) minEnemyDist = d;
    }

    let firePenalty = 0;
    for (let fhi = 0; fhi < allFires.length; fhi++) {
      const fh = allFires[fhi];
      const fd = dist2D(cx, cz, fh.x, fh.z);
      if (fd < (fh.radius ?? 1.8) + 2.5) firePenalty += 45;
    }

    // Prefer open respawn spots with real travel distance from active enemies & safe from fire
    const score = Math.min(minEnemyDist, 36.0) - firePenalty + ((fighter.id + i + match.stats.totalRespawns) % 4) * 0.45;
    if (score > bestScore) {
      bestScore = score;
      bestPt = { x: cx, z: cz };
    }
  }

  const gy = typeof env.getGroundY === 'function' ? env.getGroundY(bestPt.x, 1.0, bestPt.z) : -0.18;
  return { x: bestPt.x, y: gy, z: bestPt.z };
}

function respawnFighter(match, fighter, env, events) {
  const pt = pickSafeRespawnPoint(match, fighter, env);
  fighter.x = pt.x;
  fighter.y = pt.y;
  fighter.z = pt.z;
  fighter.vx = 0;
  fighter.vy = 0;
  fighter.vz = 0;
  fighter.tumbleX = 0;
  fighter.tumbleY = 0;
  fighter.tumbleZ = 0;
  fighter.tumbleVx = 0;
  fighter.tumbleVz = 0;
  fighter.hp = fighter.maxHp;
  fighter.stamina = fighter.maxStamina;
  fighter.rage = 0;
  fighter.burnTimer = 0;
  fighter.wetTimer = 0;
  fighter.waterDepth = 0;
  fighter.swimming = false;
  fighter.onWatchtower = false;
  fighter.climbingWatchtower = false;
  fighter.ragdoll = null;
  fighter.vehicleId = null;
  fighter.flinchPitch = 0;
  fighter.flinchRoll = 0;
  fighter.flinchVelPitch = 0;
  fighter.flinchVelRoll = 0;
  fighter.inFire = false;
  fighter._fireBurnSourceId = null;
  fighter.stunTimer = 0;
  fighter.hitFlash = 0;
  fighter.respawnTimer = 0;
  fighter.spawnProtection = 1.1;
  fighter.grounded = true;
  fighter.state = 'approach';
  fighter.stateTimer = 0;
  fighter.actionCooldown = 0.25;
  fighter.weaponPickupCooldown = 0.1;
  fighter.fistComboStep = 0;
  fighter.fistComboTimer = 0;
  fighter.grabbedBy = null;
  fighter.grapplingTarget = null;
  fighter.heldProp = null;
  fighter.gravityHeld = null;
  fighter.targetProp = null;
  fighter.targetWeapon = null;
  fighter.weapon = null;
  fighter.gravityHeld = null;
  fighter.firingWeapon = false;
  fighter.aimingLaser = false;
  fighter.lastAttackerId = null;
  fighter.launchedById = null;
  fighter.inCover = false;
  fighter.crouching = false;
  fighter.coverSpot = null;
  fighter.coverTimer = 0;
  fighter.peekTimer = 0;
  fighter.underFireTimer = 0;
  fighter.recentDamageTaken = 0;
  fighter.repositionCooldown = 0;
  fighter.lastCoverId = null;
  fighter.streak = 0;
  fighter.pitch = 0;
  fighter.actionLabel = fighter.isPlayer ? '🎮 RESPAWNED' : '🥊 RESPAWNED';

  match.stats.totalRespawns++;
  events.push({
    type: 'fighter_respawn',
    fighterId: fighter.id,
    name: fighter.name,
    x: fighter.x,
    y: fighter.y,
    z: fighter.z
  });
}

function setCommentary(match, events, text, fighterId = null, kind = 'combat') {
  match.lastCommentary = text;
  match.commentaryAge = 0;
  events.push({ type: 'commentary', text, fighterId, kind });
}

function applyDamage(match, victim, attacker, amount, events, reason = '', weaponType = null) {
  if (match.matchOver || victim.state === 'ko') return;
  let dmg = Math.max(0, amount);
  if (dmg <= 0) return;
  if (victim.spawnProtection > 0) {
    dmg *= 0.3;
  }

  victim.hp = Math.max(0, victim.hp - dmg);
  victim.hitFlash = 1.0;
  victim.rage = Math.min(100, victim.rage + dmg * 1.1);
  victim.underFireTimer = Math.max(victim.underFireTimer || 0, 2.4);
  victim.recentDamageTaken = (victim.recentDamageTaken || 0) + dmg;
  if (weaponType === 'fire') {
    victim.fireDamageTaken = (victim.fireDamageTaken || 0) + dmg;
    if (match.stats) {
      match.stats.totalFireDamage = (match.stats.totalFireDamage || 0) + dmg;
    }
  }
  if (attacker && attacker.id !== victim.id) {
    victim.lastAttackerId = attacker.id;
    victim.lastDamageAge = 0;
    attacker.rage = Math.min(100, attacker.rage + dmg * 0.45);
    // Euphoria-lite standing upper-body hit flinch / whiplash away from incoming hit
    const hdx = victim.x - attacker.x;
    const hdz = victim.z - attacker.z;
    const hd = Math.hypot(hdx, hdz) || 1;
    const kx = hdx / hd;
    const kz = hdz / hd;
    const fwdX = Math.sin(victim.yaw || 0);
    const fwdZ = Math.cos(victim.yaw || 0);
    const rightX = Math.cos(victim.yaw || 0);
    const rightZ = -Math.sin(victim.yaw || 0);
    const localFwd = kx * fwdX + kz * fwdZ;
    const localRight = kx * rightX + kz * rightZ;
    const kick = clamp(dmg * 0.24, 1.8, 9.5);
    victim.flinchVelPitch = (victim.flinchVelPitch || 0) - localFwd * kick;
    victim.flinchVelRoll = (victim.flinchVelRoll || 0) + localRight * kick * 0.85;
  }

  const willKill = victim.hp <= 0;
  if (dmg >= 2 || willKill) {
    events.push({
      type: 'damage_number',
      victimId: victim.id,
      attackerId: attacker ? attacker.id : null,
      attackerX: attacker ? attacker.x : null,
      attackerZ: attacker ? attacker.z : null,
      x: victim.x,
      y: victim.y + 1.55,
      z: victim.z,
      amount: dmg,
      weaponType,
      crit: weaponType === 'sniper_rifle' || weaponType === 'rpg' || dmg >= 34,
      fire: weaponType === 'fire',
      kill: willKill
    });
  }

  if (willKill) {
    victim.state = 'ko';
    victim.stateTimer = 0;
    victim.respawnTimer = 2.6;
    victim.actionLabel = 'ELIMINATED';
    if (victim.vehicleId != null && Array.isArray(match.vehicles)) {
      const vh = match.vehicles.find((v) => v.id === victim.vehicleId);
      if (vh && vh.driverId === victim.id) vh.driverId = null;
      victim.vehicleId = null;
    }

    // Ragdoll knockback & tumble impulse away from killer or blast
    let kbX = 0;
    let kbZ = 0;
    if (attacker && attacker.id !== victim.id) {
      const dx = victim.x - attacker.x;
      const dz = victim.z - attacker.z;
      const d = Math.hypot(dx, dz) || 1;
      kbX = dx / d;
      kbZ = dz / d;
    } else {
      const ang = Math.random() * Math.PI * 2;
      kbX = Math.cos(ang);
      kbZ = Math.sin(ang);
    }
    const kbForce = weaponType === 'rpg' || weaponType === 'grenade'
      ? 9.2
      : (weaponType === 'sniper_rifle' || weaponType === 'gravity_gun' ? 7.4 : 5.2);
    if (Math.hypot(victim.vx, victim.vz) < kbForce * 0.75) {
      victim.vx += kbX * kbForce;
      victim.vz += kbZ * kbForce;
    }
    victim.vy = Math.max(victim.vy, weaponType === 'rpg' || weaponType === 'grenade' ? 6.2 : 3.9);
    victim.grounded = false;
    victim.koSpinX = (Math.random() > 0.5 ? 1 : -1) * (5.5 + Math.random() * 4.5);
    victim.koSpinZ = (Math.random() - 0.5) * 7.5;
    victim.koBounced = false;

    // Spawn 13-node articulated Euphoria-lite ragdoll on KO
    const rag = new ArticulatedRagdoll({
      x: victim.x,
      y: victim.y,
      z: victim.z,
      yaw: victim.yaw || 0,
      vx: victim.vx * 0.7,
      vy: victim.vy * 0.7,
      vz: victim.vz * 0.7,
      muscleStiffness: 0.22
    });
    if (weaponType === WEAPON_TYPES.SNIPER_RIFLE) {
      rag.applyPartImpulse(RAGDOLL_NODES.HEAD, kbX * 9.5, 4.2, kbZ * 9.5, 0.22);
    } else if (weaponType === WEAPON_TYPES.RPG || weaponType === WEAPON_TYPES.GRENADE) {
      rag.applyPartImpulse(RAGDOLL_NODES.CHEST, kbX * 10.5, 6.8, kbZ * 10.5, 0.52);
      rag.applySpinImpulse((Math.random() > 0.5 ? 1 : -1) * 5.2, (Math.random() - 0.5) * 4.5);
    } else {
      rag.applyPartImpulse(RAGDOLL_NODES.CHEST, kbX * 6.0, 3.8, kbZ * 6.0, 0.38);
      rag.applySpinImpulse((Math.random() - 0.5) * 3.4, (Math.random() - 0.5) * 3.0);
    }
    victim.ragdoll = rag;
    victim.firingWeapon = false;
    victim.aimingLaser = false;
    victim.grapplingTarget = null;
    victim.grabbedBy = null;
    victim.heldProp = null;
    victim.targetWeapon = null;
    victim.targetProp = null;
    victim.inFire = false;
    victim.inCover = false;
    victim.crouching = false;
    victim.coverSpot = null;
    victim.deaths++;
    victim.streak = 0;
    if (weaponType === 'fire' && match.stats) {
      match.stats.totalFireKills = (match.stats.totalFireKills || 0) + 1;
    }
    dropFighterWeapon(match, victim, events, 0.9);

    // Release anyone grappling or grabbed by this victim
    for (let fi = 0; fi < match.fighters.length; fi++) {
      const other = match.fighters[fi];
      if (!other || other.id === victim.id) continue;
      if (other.grapplingTarget === victim.id) {
        other.grapplingTarget = null;
        other.plannedThrow = null;
        other.state = 'recover';
        other.stateTimer = 0;
      }
      if (other.grabbedBy === victim.id) {
        other.grabbedBy = null;
        other.state = 'recover';
        other.stateTimer = 0;
      }
    }

    // Determine killer (never award self-kill)
    let killer = null;
    if (attacker && attacker.id !== victim.id) {
      killer = attacker;
    } else if (victim.lastAttackerId != null && victim.lastAttackerId !== victim.id && victim.lastDamageAge < 8.0) {
      killer = match.fighters[victim.lastAttackerId] || null;
    }

    let msg;
    const icon = weaponType === 'fists'
      ? FISTS_SPEC.icon
      : (weaponType === 'fire'
        ? '🔥'
        : (weaponType && WEAPON_SPECS[weaponType] ? WEAPON_SPECS[weaponType].icon : '☠️'));
    if (killer) {
      killer.kills++;
      killer.streak++;
      match.kills[killer.id] = killer.kills;
      match.totalKills++;
      match.stats.totalKills++;
      const streakTag = killer.streak >= 3 ? ` 🔥${killer.streak}x STREAK` : '';
      msg = reason
        ? `${icon} ${killer.name} eliminated ${victim.name} (${reason}) [${killer.kills}/${match.killLimit}]${streakTag}`
        : `${icon} ${killer.name} eliminated ${victim.name} [${killer.kills}/${match.killLimit}]${streakTag}`;
    } else {
      msg = reason
        ? `${weaponType === 'fire' ? '🔥' : '💀'} ${victim.name} was eliminated (${reason})!`
        : `💀 ${victim.name} was eliminated!`;
    }

    match.lastCommentary = msg;
    match.commentaryAge = 0;

    const lowReason = (reason || '').toLowerCase();
    const killBadge = lowReason.includes('wall')
      ? '🧱 WALL SLAM'
      : (lowReason.includes('window')
        ? '🪟 WINDOW CRASH'
        : (lowReason.includes('tornado')
          ? '🌪️ TORNADO TOSS'
          : (lowReason.includes('fire') || weaponType === 'fire' || weaponType === 'flamethrower'
            ? '🔥 INFERNO'
            : (weaponType === 'rpg'
              ? '💥 CRATERED'
              : (weaponType === 'grenade'
                ? '💣 BLASTED'
                : (weaponType === 'sniper_rifle'
                  ? '🎯 SNIPED'
                  : (weaponType === 'gravity_gun'
                    ? '⚡ GRAV SLAM'
                    : (weaponType === 'fists' ? '🥊 KNOCKOUT' : '☠️ ELIMINATED'))))))));

    events.push({
      type: 'kill',
      killerId: killer ? killer.id : null,
      victimId: victim.id,
      killerName: killer ? killer.name : null,
      victimName: victim.name,
      killerKills: killer ? killer.kills : 0,
      killerStreak: killer ? killer.streak : 0,
      killLimit: match.killLimit,
      weaponType,
      reason,
      killBadge,
      x: victim.x,
      y: victim.y + 0.9,
      z: victim.z,
      message: msg
    });

    // Check 30-kill objective!
    if (killer && killer.kills >= match.killLimit) {
      const winMsg = `🏆 VICTORY! ${killer.name} reached ${killer.kills}/${match.killLimit} kills and wins the Deathmatch!`;
      match.matchOver = {
        winnerId: killer.id,
        winnerName: killer.name,
        kills: killer.kills,
        killLimit: match.killLimit,
        timer: 0,
        rematchDelay: 6.0,
        message: winMsg
      };
      match.lastCommentary = winMsg;
      match.commentaryAge = 0;
      for (let fi = 0; fi < match.fighters.length; fi++) {
        match.fighters[fi].firingWeapon = false;
        match.fighters[fi].aimingLaser = false;
        if (match.fighters[fi].id === killer.id) {
          match.fighters[fi].actionLabel = 'CHAMPION!';
        }
      }
      events.push({
        type: 'match_over',
        winnerId: killer.id,
        winnerName: killer.name,
        kills: killer.kills,
        killLimit: match.killLimit,
        x: killer.x,
        y: killer.y + 1.0,
        z: killer.z,
        message: winMsg
      });
    }
  }
}

function launchFighter(victim, attacker, vx, vy, vz, tumbleScale = 1.0, match = null, events = null) {
  if (victim.weapon) {
    dropFighterWeapon(match, victim, events, 1.15);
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
  victim.aimingLaser = false;
  victim.launchedById = attacker ? attacker.id : victim.lastAttackerId;
  victim.tumbleVx = (Math.abs(vz) + 3.0) * (vz >= 0 ? 1 : -1) * 1.15 * tumbleScale;
  victim.tumbleVz = -(Math.abs(vx) + 3.0) * (vx >= 0 ? 1 : -1) * 1.15 * tumbleScale;
  victim.actionLabel = 'LAUNCHED!';

  // Active-ragdoll airborne bracing skeleton
  const rag = new ArticulatedRagdoll({
    x: victim.x,
    y: victim.y,
    z: victim.z,
    yaw: victim.yaw || 0,
    vx: vx * 0.72,
    vy: vy * 0.72,
    vz: vz * 0.72,
    muscleStiffness: 0.45
  });
  rag.applySpinImpulse(clamp(victim.tumbleVx * 0.25, -4.5, 4.5), clamp(victim.tumbleVz * 0.25, -4.5, 4.5));
  victim.ragdoll = rag;
}

function detonateLpgTank(match, tank, attacker, env, events) {
  if (!tank || !tank.active) return;
  tank.active = false;
  tank.respawnTimer = 28.0;
  const radius = 5.2;
  const maxDmg = 78;

  match.stats.totalExplosions++;
  let hitCount = 0;
  for (let i = 0; i < match.fighters.length; i++) {
    const f = match.fighters[i];
    if (!f || f.state === 'ko') continue;
    const d = Math.hypot(f.x - tank.x, f.z - tank.z);
    if (d > radius) continue;
    const falloff = clamp(1 - d / radius, 0.22, 1.0);
    const dmg = maxDmg * falloff;
    hitCount++;
    applyDamage(match, f, attacker, dmg, events, 'LPG Tank Blast', WEAPON_TYPES.RPG);
    if (f.state !== 'ko') {
      const dx = f.x - tank.x;
      const dz = f.z - tank.z;
      const len = Math.hypot(dx, dz) || 1;
      launchFighter(f, attacker, (dx / len) * 13.5 * falloff, 5.6 + falloff * 3.8, (dz / len) * 13.5 * falloff, 1.15, match, events);
    }
  }

  events.push({
    type: 'weapon_explosion',
    attackerId: attacker ? attacker.id : null,
    weaponType: WEAPON_TYPES.RPG,
    name: 'LPG Tank Blast',
    x: tank.x,
    y: tank.y + 0.55,
    z: tank.z,
    radius,
    wallDamage: 1.05,
    hitCount
  });
  setCommentary(match, events, `💥🔥 ${attacker ? attacker.name : 'An explosion'} detonated an LPG tank!`, attacker?.id ?? null, 'explosion');

  // Chain-detonate any neighboring active LPG tanks within blast radius
  if (Array.isArray(match.lpgTanks)) {
    for (let i = 0; i < match.lpgTanks.length; i++) {
      const other = match.lpgTanks[i];
      if (!other || !other.active) continue;
      if (dist2D(tank.x, tank.z, other.x, other.z) <= radius) {
        detonateLpgTank(match, other, attacker, env, events);
      }
    }
  }
}

function detonateExplosiveWeapon(match, owner, weaponType, x, y, z, env, events, directHitFighter = null) {
  const spec = WEAPON_SPECS[weaponType] || WEAPON_SPECS[WEAPON_TYPES.GRENADE];
  const radius = spec.blastRadius ?? 4.3;
  const splashDmg = spec.splashDamage ?? 55;
  const wallDmg = spec.wallDamage ?? 0.9;
  const reason = weaponType === WEAPON_TYPES.RPG ? 'RPG Blast' : 'Frag Grenade';

  match.stats.totalExplosions++;
  const explosionEvent = {
    type: 'weapon_explosion',
    attackerId: owner ? owner.id : null,
    weaponType,
    name: spec.name,
    x,
    y,
    z,
    radius,
    wallDamage: wallDmg,
    hitCount: 0,
    hitFighterIds: []
  };
  events.push(explosionEvent);

  // RPG explosions leave a lingering burning fuel pool on the ground
  if (weaponType === WEAPON_TYPES.RPG) {
    const gy = typeof env.getGroundY === 'function' ? env.getGroundY(x, y + 0.5, z) : -0.18;
    spawnDeathmatchFire(match, x, gy, z, {
      radius: 2.25,
      intensity: 1.15,
      ttl: 8.5,
      ownerId: owner ? owner.id : null
    });
  }

  // Damage & launch all living fighters in blast radius
  let hitCount = 0;
  for (let fi = 0; fi < match.fighters.length; fi++) {
    const f = match.fighters[fi];
    if (!f || f.state === 'ko') continue;
    const d = Math.hypot(f.x - x, (f.y + 0.9) - y, f.z - z);
    if (d > radius) continue;
    const isDirect = directHitFighter && f.id === directHitFighter.id;
    const falloff = isDirect ? 1.0 : clamp(1 - d / radius, 0.2, 1.0);
    const selfScale = owner && f.id === owner.id ? 0.42 : 1.0;
    const dmg = (isDirect && weaponType === WEAPON_TYPES.RPG ? spec.damage : splashDmg * falloff) * selfScale;

    explosionEvent.hitFighterIds.push(f.id);
    if (owner && f.id !== owner.id) {
      hitCount++;
      owner.weaponHitsLanded++;
      match.stats.weaponHits[weaponType] = (match.stats.weaponHits[weaponType] || 0) + 1;
    }

    applyDamage(match, f, owner, dmg, events, reason, weaponType);
    if (weaponType === WEAPON_TYPES.RPG && falloff > 0.45 && f.wetTimer <= 0.2) {
      f.burnTimer = Math.max(f.burnTimer, 3.8 * falloff);
    }

    if (f.state !== 'ko') {
      const dx = f.x - x;
      const dz = f.z - z;
      const hlen = Math.hypot(dx, dz) || 1;
      const kb = (spec.knockback ?? 12.0) * (0.45 + 0.55 * falloff);
      launchFighter(f, owner, (dx / hlen) * kb, 5.2 + 4.0 * falloff, (dz / hlen) * kb, 1.25, match, events);
    }
  }
  explosionEvent.hitCount = hitCount;

  // Shatter unbroken windows inside blast radius
  if (env.windows) {
    for (let wi = 0; wi < env.windows.length; wi++) {
      const w = env.windows[wi];
      if (!w || w.broken) continue;
      const d = Math.hypot(w.x - x, (w.y ?? 1.2) - y, w.z - z);
      if (d <= radius * 1.15) {
        w.broken = true;
        match.stats.totalWindowSmashes++;
        const dx = w.x - x;
        const dz = w.z - z;
        const inv = 1 / (Math.hypot(dx, dz) || 1);
        events.push({
          type: 'window_smash',
          fighterId: owner ? owner.id : null,
          windowId: w.id,
          x: w.x,
          y: w.y ?? y,
          z: w.z,
          dirX: dx * inv,
          dirZ: dz * inv,
          speed: 14.0
        });
      }
    }
  }

  // Damage / breach load-bearing walls inside blast radius (using closest point on wall AABB!)
  if (env.blocks) {
    let wallsHit = 0;
    for (let bi = 0; bi < env.blocks.length && wallsHit < 3; bi++) {
      const b = env.blocks[bi];
      if (!b || b.destroyed || !b.isLoadBearing) continue;
      const halfW = (b.w ?? 1.0) * 0.5;
      const halfH = (b.h ?? 2.8) * 0.5;
      const halfD = (b.d ?? 0.3) * 0.5;
      const by = b.y ?? 1.4;
      const nearX = clamp(x, b.x - halfW, b.x + halfW);
      const nearY = clamp(y, by - halfH, by + halfH);
      const nearZ = clamp(z, b.z - halfD, b.z + halfD);
      const d = Math.hypot(nearX - x, nearY - y, nearZ - z);
      if (d <= radius * 0.78) {
        wallsHit++;
        const falloff = clamp(1 - d / (radius * 0.85), 0.35, 1.0);
        const applied = wallDmg * falloff;
        if (applied >= (b.hp ?? 1.0)) b.destroyed = true;
        else b.hp = Math.max(0.05, (b.hp ?? 1.0) - applied);
        match.stats.totalWallSmashes++;
        if (owner) owner.wallsSmashed++;
        const dx = b.x - x;
        const dz = b.z - z;
        const inv = 1 / (Math.hypot(dx, dz) || 1);
        events.push({
          type: 'wall_smash',
          fighterId: owner ? owner.id : null,
          blockId: b.id,
          x: b.x,
          y: b.y ?? y,
          z: b.z,
          dirX: dx * inv,
          dirY: 0.25,
          dirZ: dz * inv,
          speed: 16.0,
          damage: applied
        });
      }
    }
  }

  // Damage / demolish destructible Filipino town buildings, vehicles, walls & street objects in blast radius
  const townPool = env.townObjects && env.townObjects.length > 0 ? env.townObjects : (env.obstacles || []);
  if (townPool.length > 0) {
    for (let oi = 0; oi < townPool.length; oi++) {
      const ob = townPool[oi];
      if (!ob || ob.destroyed || ob.destructible === false) continue;
      const minX = ob.minX ?? (ob.x - (ob.w ?? 1.0) * 0.5);
      const maxX = ob.maxX ?? (ob.x + (ob.w ?? 1.0) * 0.5);
      const minY = ob.minY ?? ((ob.y ?? 1.0) - (ob.h ?? 2.0) * 0.5);
      const maxY = ob.maxY ?? ((ob.y ?? 1.0) + (ob.h ?? 2.0) * 0.5);
      const minZ = ob.minZ ?? (ob.z - (ob.d ?? 1.0) * 0.5);
      const maxZ = ob.maxZ ?? (ob.z + (ob.d ?? 1.0) * 0.5);
      const nearX = clamp(x, minX, maxX);
      const nearY = clamp(y, minY, maxY);
      const nearZ = clamp(z, minZ, maxZ);
      const d = Math.hypot(nearX - x, nearY - y, nearZ - z);
      if (d <= radius * 0.95) {
        const falloff = clamp(1 - d / (radius * 1.05), 0.28, 1.0);
        const applied = wallDmg * 1.15 * falloff;
        let broke = false;
        if (!Object.isFrozen(ob)) {
          const curHp = ob.hp ?? ob.maxHp ?? 1.0;
          const nextHp = Math.max(0, curHp - applied);
          ob.hp = nextHp;
          ob.integrity = (ob.maxHp ?? 1.0) > 0 ? nextHp / (ob.maxHp ?? 1.0) : 0;
          if (nextHp <= 0) {
            ob.destroyed = true;
            broke = true;
          }
        }
        if (broke) {
          match.stats.totalWallSmashes++;
          if (owner) owner.wallsSmashed++;
        }
        const dx = ob.x - x;
        const dz = ob.z - z;
        const inv = 1 / (Math.hypot(dx, dz) || 1);
        events.push({
          type: 'town_damage',
          fighterId: owner ? owner.id : null,
          townObjectId: ob.id,
          name: ob.name || 'Town Structure',
          x: nearX,
          y: nearY,
          z: nearZ,
          dirX: dx * inv,
          dirY: 0.28,
          dirZ: dz * inv,
          damage: applied,
          reason: 'blast',
          destroyed: broke,
          alreadyApplied: !Object.isFrozen(ob)
        });
      }
    }
  }

  // Smash / trigger nearby furniture & solvent cans
  if (env.props) {
    for (let pi = 0; pi < env.props.length; pi++) {
      const p = env.props[pi];
      if (!p || !p.intact || p.heldBy != null) continue;
      const d = Math.hypot(p.x - x, (p.y ?? 0) - y, p.z - z);
      if (d <= radius * 0.85) {
        p.intact = false;
        const dx = p.x - x;
        const dz = p.z - z;
        const inv = 1 / (Math.hypot(dx, dz) || 1);
        events.push({
          type: 'furniture_smash',
          fighterId: owner ? owner.id : null,
          propId: p.id,
          name: p.name || 'Furniture',
          x: p.x,
          y: (p.y ?? y) + 0.3,
          z: p.z,
          dirX: dx * inv,
          dirZ: dz * inv,
          explosive: Boolean(p.explosive),
          ref: p.ref ?? p.id
        });
      }
    }
  }

  if (owner && hitCount > 0 && !match.matchOver) {
    const icon = spec.icon;
    setCommentary(
      match,
      events,
      hitCount > 1
        ? `${icon}💥 ${owner.name} blasted ${hitCount} rivals with the ${spec.name}!`
        : `${icon}💥 ${owner.name} rocked the arena with the ${spec.name}!`,
      owner.id,
      'blast'
    );
  }
}

function fireHitscanWeapon(match, fighter, opp, w, spec, nx, ny, nz, sdx, sdy, sdz, env, events) {
  match.shotCounter++;
  match.stats.totalShotsFired++;
  w.ammo = Math.max(0, w.ammo - 1);

  // Apply realistic deterministic spread (tighter for human player aim)
  const spread = (spec.spread ?? 0.03) * (fighter.isPlayer ? 0.42 : 1.0);
  const jitterX = pseudoSigned(match.shotCounter * 3.1 + fighter.id * 7.7) * spread;
  const jitterY = pseudoSigned(match.shotCounter * 5.3 + fighter.id * 2.9) * spread * 0.65;
  const jitterZ = pseudoSigned(match.shotCounter * 7.9 + fighter.id * 4.1) * spread;
  let dx = sdx + jitterX;
  let dy = sdy + jitterY;
  let dz = sdz + jitterZ;
  const len = Math.hypot(dx, dy, dz) || 1;
  dx /= len;
  dy /= len;
  dz /= len;

  const rayRes = computeWeaponRayEnd(nx, ny, nz, dx, dy, dz, spec.range, env);
  let bestDist = rayRes.dist;
  let hitFighter = null;

  // Check living opponents along the bullet ray (respecting crouched low-cover profile!)
  for (let fi = 0; fi < match.fighters.length; fi++) {
    const cand = match.fighters[fi];
    if (!cand || cand.id === fighter.id || cand.state === 'ko') continue;
    const bodyCenterY = cand.y + (cand.crouching ? 0.66 : 0.96);
    const bodyHalfH = cand.crouching ? 0.66 : 1.08;
    const toX = cand.x - nx;
    const toY = bodyCenterY - ny;
    const toZ = cand.z - nz;
    const proj = toX * dx + toY * dy + toZ * dz;
    if (proj <= 0.1 || proj >= bestDist) continue;
    const cx = nx + dx * proj;
    const cy = ny + dy * proj;
    const cz = nz + dz * proj;
    const perpH = Math.hypot(cand.x - cx, cand.z - cz);
    const hitRad = w.type === WEAPON_TYPES.SNIPER_RIFLE ? 0.68 : 0.62;
    if (perpH <= hitRad && Math.abs(bodyCenterY - cy) <= bodyHalfH) {
      bestDist = proj;
      hitFighter = cand;
    }
  }

  // Shatter unbroken glass windows pierced by the bullet along [0, bestDist]
  if (env.windows) {
    for (let wi = 0; wi < env.windows.length; wi++) {
      const win = env.windows[wi];
      if (!win || win.broken) continue;
      const toX = win.x - nx;
      const toY = (win.y ?? 1.2) - ny;
      const toZ = win.z - nz;
      const proj = toX * dx + toY * dy + toZ * dz;
      if (proj <= 0.2 || proj >= bestDist) continue;
      const cx = nx + dx * proj;
      const cy = ny + dy * proj;
      const cz = nz + dz * proj;
      if (Math.hypot(win.x - cx, win.z - cz) < 0.9 && Math.abs((win.y ?? 1.2) - cy) < 1.1) {
        win.broken = true;
        match.stats.totalWindowSmashes++;
        events.push({
          type: 'window_smash',
          fighterId: fighter.id,
          windowId: win.id,
          x: win.x,
          y: win.y ?? cy,
          z: win.z,
          dirX: dx,
          dirZ: dz,
          speed: 18.0
        });
      }
    }
  }

  // Check if bullet hits any active explosive red LPG tank along the ray
  if (Array.isArray(match.lpgTanks)) {
    for (let ti = 0; ti < match.lpgTanks.length; ti++) {
      const tank = match.lpgTanks[ti];
      if (!tank || !tank.active) continue;
      const toX = tank.x - nx;
      const toY = (tank.y + 0.52) - ny;
      const toZ = tank.z - nz;
      const proj = toX * dx + toY * dy + toZ * dz;
      if (proj <= 0.1 || proj >= bestDist) continue;
      const cx = nx + dx * proj;
      const cy = ny + dy * proj;
      const cz = nz + dz * proj;
      if (Math.hypot(tank.x - cx, tank.z - cz) < (tank.radius + 0.35) && Math.abs((tank.y + 0.52) - cy) < 0.85) {
        bestDist = proj;
        detonateLpgTank(match, tank, fighter, env, events);
        break;
      }
    }
  }

  const endX = nx + dx * bestDist;
  const endY = ny + dy * bestDist;
  const endZ = nz + dz * bestDist;
  const hitWall = !hitFighter && rayRes.hitWall;

  if (hitFighter) {
    fighter.weaponHitsLanded++;
    match.stats.weaponHits[w.type] = (match.stats.weaponHits[w.type] || 0) + 1;
    applyDamage(match, hitFighter, fighter, spec.damage, events, spec.name, w.type);
    const kb = spec.knockback ?? 3.0;
    hitFighter.vx += dx * kb;
    hitFighter.vz += dz * kb;
    if (w.type === WEAPON_TYPES.SNIPER_RIFLE && hitFighter.state !== 'ko') {
      hitFighter.vy = Math.max(hitFighter.vy, 2.8);
      hitFighter.grounded = false;
      hitFighter.stunTimer = Math.max(hitFighter.stunTimer, 0.25);
    }
  } else if (hitWall && rayRes.blockRef && (spec.wallDamage ?? 0) > 0) {
    const b = rayRes.blockRef;
    if (spec.wallDamage >= (b.hp ?? 1.0)) {
      b.destroyed = true;
      match.stats.totalWallSmashes++;
      fighter.wallsSmashed++;
    } else {
      b.hp = Math.max(0.05, (b.hp ?? 1.0) - spec.wallDamage);
    }
    events.push({
      type: 'wall_smash',
      fighterId: fighter.id,
      blockId: b.id,
      x: endX,
      y: endY,
      z: endZ,
      dirX: dx,
      dirY: dy,
      dirZ: dz,
      speed: 12.0,
      damage: spec.wallDamage,
      subtle: spec.wallDamage < 0.3
    });
  } else if (hitWall && rayRes.obstacleRef && rayRes.obstacleRef.destructible !== false && !rayRes.obstacleRef.destroyed && (spec.wallDamage ?? 0) > 0) {
    const ob = rayRes.obstacleRef;
    let broke = false;
    if (!Object.isFrozen(ob)) {
      const curHp = ob.hp ?? ob.maxHp ?? 1.0;
      const nextHp = Math.max(0, curHp - spec.wallDamage);
      ob.hp = nextHp;
      ob.integrity = (ob.maxHp ?? 1.0) > 0 ? nextHp / (ob.maxHp ?? 1.0) : 0;
      if (nextHp <= 0) {
        ob.destroyed = true;
        broke = true;
      }
    }
    if (broke) {
      match.stats.totalWallSmashes++;
      fighter.wallsSmashed++;
    }
    events.push({
      type: 'town_damage',
      fighterId: fighter.id,
      townObjectId: ob.id,
      name: ob.name || 'Town Structure',
      x: endX,
      y: endY,
      z: endZ,
      dirX: dx,
      dirY: dy,
      dirZ: dz,
      damage: spec.wallDamage,
      reason: 'bullet',
      subtle: spec.wallDamage < 0.28,
      destroyed: broke,
      alreadyApplied: !Object.isFrozen(ob)
    });
  }

  events.push({
    type: 'weapon_shot',
    fighterId: fighter.id,
    targetId: hitFighter ? hitFighter.id : null,
    weaponId: w.id,
    weaponType: w.type,
    name: spec.name,
    damage: spec.damage,
    x: nx,
    y: ny,
    z: nz,
    endX,
    endY,
    endZ,
    dirX: dx,
    dirY: dy,
    dirZ: dz,
    hitFighter: Boolean(hitFighter),
    hitWall,
    tracerColor: spec.tracerColor,
    tracerThickness: spec.tracerThickness
  });
}

function launchWeaponProjectile(match, fighter, opp, w, spec, nx, ny, nz, sdx, sdy, sdz, events) {
  match.shotCounter++;
  match.stats.totalShotsFired++;
  w.ammo = Math.max(0, w.ammo - 1);

  if (w.type === WEAPON_TYPES.RPG) {
    const spd = spec.projectileSpeed ?? 21.5;
    const pvx = sdx * spd;
    const pvy = sdy * spd + 0.55;
    const pvz = sdz * spd;
    match.projectiles.push({
      id: match.nextProjectileId++,
      kind: 'rocket',
      weaponType: WEAPON_TYPES.RPG,
      ownerId: fighter.id,
      name: 'RPG Rocket',
      radius: 0.24,
      explosive: true,
      burning: true,
      x: nx,
      y: ny,
      z: nz,
      vx: pvx,
      vy: pvy,
      vz: pvz,
      spinAngle: 0,
      spinSpeed: 8.0,
      age: 0,
      maxAge: 2.6
    });
    events.push({
      type: 'weapon_projectile_launch',
      fighterId: fighter.id,
      weaponId: w.id,
      weaponType: WEAPON_TYPES.RPG,
      x: nx,
      y: ny,
      z: nz,
      dirX: sdx,
      dirY: sdy,
      dirZ: sdz
    });
  } else {
    // High-arc lobbed Frag Grenade (player lobs directly along aim vector; AI leads target)
    let pvx, pvy, pvz;
    if (fighter.isPlayer || !opp) {
      const throwSpd = spec.projectileSpeed ?? 13.5;
      const horizSpd = throwSpd * 0.96;
      pvx = sdx * horizSpd;
      pvz = sdz * horizSpd;
      pvy = clamp(sdy * throwSpd + 4.8, 3.2, 11.8);
    } else {
      const dist = dist2D(nx, nz, opp.x, opp.z);
      const flightTime = clamp(dist / (spec.projectileSpeed ?? 13.5), 0.35, 1.05);
      const targetX = opp.x + opp.vx * flightTime * 0.45;
      const targetY = opp.y + 0.55;
      const targetZ = opp.z + opp.vz * flightTime * 0.45;
      pvx = (targetX - nx) / flightTime;
      pvz = (targetZ - nz) / flightTime;
      pvy = clamp((targetY - ny + 0.5 * GRAVITY * 0.92 * flightTime * flightTime) / flightTime, 3.8, 12.8);
    }

    match.projectiles.push({
      id: match.nextProjectileId++,
      kind: 'grenade',
      weaponType: WEAPON_TYPES.GRENADE,
      ownerId: fighter.id,
      name: 'Frag Grenade',
      radius: 0.16,
      explosive: true,
      burning: false,
      x: nx,
      y: ny + 0.28,
      z: nz,
      vx: pvx,
      vy: pvy,
      vz: pvz,
      spinAngle: 0,
      spinSpeed: 14.0,
      age: 0,
      fuse: spec.fuse ?? 1.4,
      bounces: 0,
      maxAge: 3.0
    });
    events.push({
      type: 'weapon_projectile_launch',
      fighterId: fighter.id,
      weaponId: w.id,
      weaponType: WEAPON_TYPES.GRENADE,
      x: nx,
      y: ny + 0.28,
      z: nz,
      dirX: sdx,
      dirY: sdy,
      dirZ: sdz
    });
  }
}

function resolveFighterWallAndEnvCollisions(match, fighter, fallbackOpp, env, events) {
  const speed = Math.hypot(fighter.vx, fighter.vy, fighter.vz);
  // Only genuinely launched airborne bodies can slam into walls/windows; melee dashes never batter through masonry
  const isHighSpeed = fighter.state === 'airborne';
  const attacker = fighter.launchedById != null ? match.fighters[fighter.launchedById] : fallbackOpp;

  // 1. Glass window collisions
  if (isHighSpeed && speed > 4.2 && env.windows) {
    for (let i = 0; i < env.windows.length; i++) {
      const w = env.windows[i];
      if (!w || w.broken) continue;
      const dx = fighter.x - w.x;
      const dz = fighter.z - w.z;
      const dy = (fighter.y + 0.95) - (w.y ?? 1.2);
      if (dx * dx + dz * dz < 1.15 * 1.15 && Math.abs(dy) < 1.35) {
        w.broken = true;
        match.stats.totalWindowSmashes++;
        match.stats.totalEnvHits++;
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
        applyDamage(match, fighter, attacker, clamp(6 + speed * 0.55, 6, 15), events, 'Window Crash');
        setCommentary(match, events, `🪟 ${fighter.name} crashed straight through a window!`, fighter.id, 'env');
        fighter.vx *= 0.82;
        fighter.vz *= 0.82;
        break;
      }
    }
  }

  // 2. Structural wall block collisions (accelerated via O(1) SpatialHashGrid broadphase)
  const grids = getEnvSpatialGrids(env);
  const qPad = FIGHTER_RADIUS + 0.35;
  const blocks = grids?.blockGrid
    ? grids.blockGrid.queryAABB(fighter.x - qPad, fighter.x + qPad, fighter.z - qPad, fighter.z + qPad, _colBlocksScratch)
    : (env.blocks || []);
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b || b.destroyed || !b.isLoadBearing) continue;
    const halfW = (b.w ?? 1.0) * 0.5 + FIGHTER_RADIUS;
    const halfD = (b.d ?? 0.3) * 0.5 + FIGHTER_RADIUS;
    const minY = (b.y ?? 1.4) - (b.h ?? 2.8) * 0.5;
    const maxY = (b.y ?? 1.4) + (b.h ?? 2.8) * 0.5;

    if (fighter.y + FIGHTER_HEIGHT < minY + 0.1 || fighter.y > maxY - 0.1) continue;

    const dx = fighter.x - b.x;
    const dz = fighter.z - b.z;
    if (Math.abs(dx) >= halfW || Math.abs(dz) >= halfD) continue;

    if (isHighSpeed && speed > 5.8 && fighter.wallImpactCooldown <= 0) {
      fighter.wallImpactCooldown = 0.32;
      const wallDmg = match.meleeOnly
        ? clamp(0.04 + (speed - 5.8) * 0.012, 0.04, 0.12)
        : clamp(0.08 + (speed - 5.8) * 0.020, 0.08, 0.22);
      const willBreach = wallDmg >= (b.hp ?? 1.0);
      const inv = 1 / (speed || 1);
      if (willBreach) {
        match.stats.totalWallSmashes++;
        if (attacker && attacker.id !== fighter.id) {
          attacker.wallsSmashed++;
        }
      }
      match.stats.totalEnvHits++;
      if (attacker && attacker.id !== fighter.id) {
        attacker.envHitsLanded++;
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
        damage: wallDmg,
        subtle: !willBreach && wallDmg < 0.25
      });
      applyDamage(match, fighter, attacker, clamp(7 + speed * 0.72, 8, 19), events, 'Wall Smash');
      setCommentary(
        match,
        events,
        willBreach
          ? `🧱💥 ${fighter.name} SMASHED straight through a wall!`
          : `🧱 ${fighter.name} slammed hard into a brick wall!`,
        fighter.id,
        'env'
      );

      if (willBreach) {
        b.destroyed = true;
        fighter.vx *= 0.62;
        fighter.vz *= 0.62;
        fighter.vy = Math.max(fighter.vy * 0.6, 1.6);
      } else {
        b.hp = Math.max(0.05, (b.hp ?? 1.0) - wallDmg);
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

  // 2b. Solid destructible Filipino town buildings & street cover objects (accelerated via O(1) SpatialHashGrid)
  const obstacles = grids?.obstacleGrid
    ? grids.obstacleGrid.queryAABB(fighter.x - qPad, fighter.x + qPad, fighter.z - qPad, fighter.z + qPad, _colObstaclesScratch)
    : (env.obstacles || []);
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    if (!ob || ob.destroyed) continue;
    const halfW = (ob.w ?? 1.0) * 0.5 + FIGHTER_RADIUS;
    const halfD = (ob.d ?? 1.0) * 0.5 + FIGHTER_RADIUS;
    const minY = ob.minY ?? ((ob.y ?? 1.0) - (ob.h ?? 2.0) * 0.5);
    const maxY = ob.maxY ?? ((ob.y ?? 1.0) + (ob.h ?? 2.0) * 0.5);
    if (fighter.y + FIGHTER_HEIGHT < minY + 0.1 || fighter.y > maxY - 0.1) continue;

    const dx = fighter.x - ob.x;
    const dz = fighter.z - ob.z;
    if (Math.abs(dx) >= halfW || Math.abs(dz) >= halfD) continue;

    const penX = halfW - Math.abs(dx);
    const penZ = halfD - Math.abs(dz);
    if (isHighSpeed && speed > 5.8 && fighter.wallImpactCooldown <= 0) {
      fighter.wallImpactCooldown = 0.32;
      match.stats.totalEnvHits++;
      if (attacker && attacker.id !== fighter.id) attacker.envHitsLanded++;
      const isLightPropCover = (ob.maxHp ?? ob.hp ?? 1.0) <= 1.25 || ob.kind === 'prop' || /cart|stall|kiosk|stand|booth|bench|table/i.test(ob.name || '');
      const slamDmg = isLightPropCover
        ? clamp(0.65 + (speed - 5.8) * 0.10, 0.65, 1.35)
        : (match.meleeOnly
          ? clamp(0.04 + (speed - 5.8) * 0.012, 0.04, 0.12)
          : clamp(0.08 + (speed - 5.8) * 0.020, 0.08, 0.20));
      let broke = false;
      if (ob.destructible !== false) {
        if (!Object.isFrozen(ob)) {
          const curHp = ob.hp ?? ob.maxHp ?? 1.0;
          const nextHp = Math.max(0, curHp - slamDmg);
          ob.hp = nextHp;
          ob.integrity = (ob.maxHp ?? 1.0) > 0 ? nextHp / (ob.maxHp ?? 1.0) : 0;
          if (nextHp <= 0) {
            ob.destroyed = true;
            broke = true;
          }
        }
        if (broke) {
          match.stats.totalWallSmashes++;
          if (attacker && attacker.id !== fighter.id) attacker.wallsSmashed++;
        }
        const inv = 1 / (speed || 1);
        events.push({
          type: 'town_damage',
          fighterId: fighter.id,
          townObjectId: ob.id,
          name: ob.name || 'Town Structure',
          x: fighter.x,
          y: fighter.y + 0.9,
          z: fighter.z,
          dirX: fighter.vx * inv,
          dirY: 0.18,
          dirZ: fighter.vz * inv,
          damage: slamDmg,
          reason: 'slam',
          destroyed: broke,
          alreadyApplied: !Object.isFrozen(ob)
        });
      }
      applyDamage(match, fighter, attacker, clamp(6 + speed * 0.62, 7, 16), events, `${ob.name || 'Building'} Impact`);
      if (broke) {
        setCommentary(match, events, `💥 ${fighter.name} crashed RIGHT THROUGH ${ob.name || 'a town structure'}!`, fighter.id, 'env');
        fighter.vx *= 0.68;
        fighter.vz *= 0.68;
        fighter.vy = Math.max(fighter.vy * 0.45, 1.6);
      } else {
        setCommentary(match, events, `💥 ${fighter.name} slammed into ${ob.name || 'a town building'}!`, fighter.id, 'env');
        if (penX < penZ) {
          const sgn = dx >= 0 ? 1 : -1;
          fighter.x = ob.x + sgn * halfW;
          fighter.vx = -fighter.vx * 0.45 + sgn * 1.8;
        } else {
          const sgn = dz >= 0 ? 1 : -1;
          fighter.z = ob.z + sgn * halfD;
          fighter.vz = -fighter.vz * 0.45 + sgn * 1.8;
        }
        fighter.vy = Math.max(fighter.vy * 0.45, 2.0);
      }
    } else {
      // AI parkour: smoothly vault over low street cover & barriers (never clipping into full building footprints!)
      if (
        !fighter.isPlayer &&
        fighter.grounded &&
        fighter.vaultCooldown <= 0 &&
        !fighter.heldProp &&
        fighter.state !== 'ko' &&
        fighter.state !== 'in_cover' &&
        ob.category !== 'building' &&
        (ob.w ?? 1) < 4.5 &&
        (ob.d ?? 1) < 4.5 &&
        maxY <= fighter.y + 1.65 &&
        maxY >= fighter.y + 0.45 &&
        speed > 2.4
      ) {
        if (tryStartVault(fighter, fighter.vx, fighter.vz, env, match, events)) {
          return;
        }
      }
      if (penX < penZ) {
        const sgn = dx >= 0 ? 1 : -1;
        fighter.x = ob.x + sgn * halfW;
        if (fighter.vx * sgn < 0) fighter.vx = 0;
      } else {
        const sgn = dz >= 0 ? 1 : -1;
        fighter.z = ob.z + sgn * halfD;
        if (fighter.vz * sgn < 0) fighter.vz = 0;
      }
    }
  }

  // 2c. Light destructible non-solid street clutter (monoblock tables & chairs) smashed when fighters crash through
  if (isHighSpeed && speed > 4.2 && env.townObjects) {
    for (let i = 0; i < env.townObjects.length; i++) {
      const ob = env.townObjects[i];
      if (!ob || ob.destroyed || ob.solid || ob.kind !== 'monoblock_set') continue;
      if (Math.abs(fighter.x - ob.x) < ob.w * 0.5 + FIGHTER_RADIUS && Math.abs(fighter.z - ob.z) < ob.d * 0.5 + FIGHTER_RADIUS && fighter.y < ob.maxY + 0.3) {
        if (!Object.isFrozen(ob)) {
          ob.hp = 0;
          ob.integrity = 0;
          ob.destroyed = true;
        }
        const inv = 1 / (speed || 1);
        events.push({
          type: 'town_damage',
          fighterId: fighter.id,
          townObjectId: ob.id,
          name: ob.name,
          x: ob.x,
          y: fighter.y + 0.5,
          z: ob.z,
          dirX: fighter.vx * inv,
          dirY: 0.25,
          dirZ: fighter.vz * inv,
          damage: 1.0,
          reason: 'slam',
          destroyed: true,
          alreadyApplied: !Object.isFrozen(ob)
        });
        break;
      }
    }
  }

  // 3. Furniture & Explosive Solvent Can collisions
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
        match.stats.totalEnvHits++;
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
          fighter.burnTimer = Math.max(fighter.burnTimer, 5.5);
          applyDamage(match, fighter, attacker, 24, events, 'Solvent Explosion');
          launchFighter(
            fighter,
            attacker,
            -fighter.vx * 0.4 + (fighter.id % 2 === 0 ? -4.5 : 4.5),
            9.2,
            -fighter.vz * 0.4 + 4.0,
            1.4,
            match,
            events
          );
          setCommentary(match, events, `💥🔥 ${fighter.name} crashed into ${p.name || 'Solvent Cans'} — MASSIVE BLAST!`, fighter.id, 'blast');
        } else {
          if (p.burning) fighter.burnTimer = Math.max(fighter.burnTimer, 4.5);
          applyDamage(match, fighter, attacker, clamp(6 + speed * 0.45, 6, 14), events, `${p.name || 'Furniture'} Smash`);
          setCommentary(match, events, `🪑 ${fighter.name} smashed through ${p.name || 'furniture'}!`, fighter.id, 'env');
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
        match.stats.totalEnvHits++;
        if (attacker && attacker.id !== fighter.id) attacker.envHitsLanded++;
        const nx = d > 1e-4 ? dx / d : 1;
        const nz = d > 1e-4 ? dz / d : 0;
        fighter.vx = nx * Math.max(3.5, speed * 0.42);
        fighter.vz = nz * Math.max(3.5, speed * 0.42);
        fighter.vy = Math.max(fighter.vy, 3.0);
        events.push({ type: 'lamp_slam', fighterId: fighter.id, townObjectId: lp.townId || null, x: lp.x, y: fighter.y + 1.1, z: lp.z, speed });
        if (lp.townId) {
          events.push({
            type: 'town_damage',
            fighterId: fighter.id,
            townObjectId: lp.townId,
            name: 'Electric Utility Pole',
            x: lp.x,
            y: fighter.y + 1.1,
            z: lp.z,
            dirX: -nx,
            dirY: 0.2,
            dirZ: -nz,
            damage: clamp(0.45 + speed * 0.08, 0.5, 1.2),
            reason: 'slam'
          });
        }
        applyDamage(match, fighter, attacker, clamp(7 + speed * 0.5, 7, 15), events, 'Streetlight Slam');
        setCommentary(match, events, `⚡ ${fighter.name} wrapped around a steel streetlight!`, fighter.id, 'env');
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
        match.stats.totalEnvHits++;
        if (attacker && attacker.id !== fighter.id) attacker.envHitsLanded++;
        const nx = d > 1e-4 ? dx / d : 1;
        const nz = d > 1e-4 ? dz / d : 0;
        fighter.vx = nx * Math.max(3.2, speed * 0.4);
        fighter.vz = nz * Math.max(3.2, speed * 0.4);
        fighter.vy = Math.max(fighter.vy, 2.8);
        events.push({ type: 'tree_slam', fighterId: fighter.id, townObjectId: tr.townId || null, x: tr.x, y: fighter.y + 1.0, z: tr.z, speed });
        if (tr.townId) {
          events.push({
            type: 'town_damage',
            fighterId: fighter.id,
            townObjectId: tr.townId,
            name: 'Coconut Palm',
            x: tr.x,
            y: fighter.y + 1.0,
            z: tr.z,
            dirX: -nx,
            dirY: 0.2,
            dirZ: -nz,
            damage: clamp(0.45 + speed * 0.08, 0.5, 1.2),
            reason: 'slam'
          });
        }
        applyDamage(match, fighter, attacker, clamp(6 + speed * 0.48, 6, 14), events, 'Tree Impact');
        setCommentary(match, events, `🌲 ${fighter.name} slammed into a yard tree!`, fighter.id, 'env');
        break;
      }
    }
  }
}

function stepProjectiles(match, dt, env, events) {
  for (let i = match.projectiles.length - 1; i >= 0; i--) {
    const proj = match.projectiles[i];
    proj.age += dt;
    const owner = match.fighters[proj.ownerId] || null;
    const kind = proj.kind || 'prop';

    if (kind === 'rocket') {
      // RPG rocket: fast flight with slight gravity arc
      proj.vy -= GRAVITY * 0.08 * dt;
      proj.x += proj.vx * dt;
      proj.y += proj.vy * dt;
      proj.z += proj.vz * dt;
      proj.spinAngle += proj.spinSpeed * dt;

      let detonated = false;
      let directHit = null;

      // Check fighter collision (after 0.08s arming distance from shooter)
      for (let fi = 0; fi < match.fighters.length; fi++) {
        const cand = match.fighters[fi];
        if (!cand || cand.state === 'ko') continue;
        if (cand.id === proj.ownerId && proj.age < 0.25) continue;
        const dx = proj.x - cand.x;
        const dz = proj.z - cand.z;
        const dy = proj.y - (cand.y + 0.95);
        const hitR = FIGHTER_RADIUS + proj.radius + 0.24;
        if (dx * dx + dz * dz <= hitR * hitR && Math.abs(dy) <= 1.15) {
          detonated = true;
          directHit = cand;
          break;
        }
      }

      // Check solid wall & town obstacle collision
      if (!detonated && env.blocks) {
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
            detonated = true;
            break;
          }
        }
      }
      if (!detonated && env.obstacles) {
        for (let oi = 0; oi < env.obstacles.length; oi++) {
          const ob = env.obstacles[oi];
          if (!ob || ob.destroyed) continue;
          const hw = (ob.w ?? 1.0) * 0.5 + proj.radius;
          const hd = (ob.d ?? 1.0) * 0.5 + proj.radius;
          const minY = ob.minY ?? ((ob.y ?? 1.0) - (ob.h ?? 2.0) * 0.5);
          const maxY = ob.maxY ?? ((ob.y ?? 1.0) + (ob.h ?? 2.0) * 0.5);
          if (
            Math.abs(proj.x - ob.x) < hw &&
            Math.abs(proj.z - ob.z) < hd &&
            proj.y >= minY &&
            proj.y <= maxY
          ) {
            detonated = true;
            break;
          }
        }
      }

      // Check ground impact or arena boundary
      const groundY = typeof env.getGroundY === 'function' ? env.getGroundY(proj.x, proj.y + 0.3, proj.z) : -0.18;
      if (!detonated && proj.y <= groundY + 0.15) {
        proj.y = groundY + 0.15;
        detonated = true;
      }
      if (
        !detonated &&
        (proj.x < ARENA_BOUNDS.minX || proj.x > ARENA_BOUNDS.maxX || proj.z < ARENA_BOUNDS.minZ || proj.z > ARENA_BOUNDS.maxZ)
      ) {
        detonated = true;
      }

      if (detonated || proj.age >= (proj.maxAge ?? 2.6)) {
        detonateExplosiveWeapon(match, owner, WEAPON_TYPES.RPG, proj.x, proj.y, proj.z, env, events, directHit);
        match.projectiles.splice(i, 1);
      }
      continue;
    }

    if (kind === 'grenade') {
      // Frag Grenade: bouncing physics + fuse countdown!
      proj.vy -= GRAVITY * 0.92 * dt;
      proj.x += proj.vx * dt;
      proj.y += proj.vy * dt;
      proj.z += proj.vz * dt;
      proj.spinAngle += proj.spinSpeed * dt;
      proj.fuse = (proj.fuse ?? 1.4) - dt;

      // Bounce off intact walls & town obstacles
      if (env.blocks) {
        for (let bi = 0; bi < env.blocks.length; bi++) {
          const b = env.blocks[bi];
          if (!b || b.destroyed || !b.isLoadBearing) continue;
          const hw = (b.w ?? 1.0) * 0.5 + proj.radius;
          const hd = (b.d ?? 0.3) * 0.5 + proj.radius;
          const hh = (b.h ?? 2.8) * 0.5;
          const dx = proj.x - b.x;
          const dz = proj.z - b.z;
          if (Math.abs(dx) < hw && Math.abs(dz) < hd && Math.abs(proj.y - (b.y ?? 1.4)) < hh) {
            const penX = hw - Math.abs(dx);
            const penZ = hd - Math.abs(dz);
            if (penX < penZ) {
              const sgn = dx >= 0 ? 1 : -1;
              proj.x = b.x + sgn * hw;
              proj.vx = -proj.vx * 0.45;
            } else {
              const sgn = dz >= 0 ? 1 : -1;
              proj.z = b.z + sgn * hd;
              proj.vz = -proj.vz * 0.45;
            }
            proj.bounces++;
            events.push({ type: 'grenade_bounce', x: proj.x, y: proj.y, z: proj.z });
            break;
          }
        }
      }
      if (env.obstacles) {
        for (let oi = 0; oi < env.obstacles.length; oi++) {
          const ob = env.obstacles[oi];
          if (!ob || ob.destroyed) continue;
          const hw = (ob.w ?? 1.0) * 0.5 + proj.radius;
          const hd = (ob.d ?? 1.0) * 0.5 + proj.radius;
          const minY = ob.minY ?? ((ob.y ?? 1.0) - (ob.h ?? 2.0) * 0.5);
          const maxY = ob.maxY ?? ((ob.y ?? 1.0) + (ob.h ?? 2.0) * 0.5);
          const dx = proj.x - ob.x;
          const dz = proj.z - ob.z;
          if (Math.abs(dx) < hw && Math.abs(dz) < hd && proj.y >= minY && proj.y <= maxY) {
            const penX = hw - Math.abs(dx);
            const penZ = hd - Math.abs(dz);
            if (penX < penZ) {
              const sgn = dx >= 0 ? 1 : -1;
              proj.x = ob.x + sgn * hw;
              proj.vx = -proj.vx * 0.45;
            } else {
              const sgn = dz >= 0 ? 1 : -1;
              proj.z = ob.z + sgn * hd;
              proj.vz = -proj.vz * 0.45;
            }
            proj.bounces++;
            events.push({ type: 'grenade_bounce', x: proj.x, y: proj.y, z: proj.z });
            break;
          }
        }
      }

      // Bounce off ground
      const groundY = typeof env.getGroundY === 'function' ? env.getGroundY(proj.x, proj.y + 0.3, proj.z) : -0.18;
      if (proj.y <= groundY + proj.radius) {
        proj.y = groundY + proj.radius;
        if (proj.vy < -1.6) {
          proj.vy = -proj.vy * 0.42;
          proj.vx *= 0.68;
          proj.vz *= 0.68;
          proj.bounces++;
          events.push({ type: 'grenade_bounce', x: proj.x, y: proj.y, z: proj.z });
        } else {
          proj.vy = 0;
          proj.vx *= Math.exp(-5 * dt);
          proj.vz *= Math.exp(-5 * dt);
        }
      }

      // Shorten fuse on direct body bonk against an enemy
      if (proj.age > 0.14) {
        for (let fi = 0; fi < match.fighters.length; fi++) {
          const cand = match.fighters[fi];
          if (!cand || cand.id === proj.ownerId || cand.state === 'ko') continue;
          const d = dist2D(proj.x, proj.z, cand.x, cand.z);
          if (d < FIGHTER_RADIUS + proj.radius + 0.2 && Math.abs(proj.y - (cand.y + 0.95)) < 1.05) {
            proj.fuse = Math.min(proj.fuse, 0.18);
            proj.vx *= -0.25;
            proj.vz *= -0.25;
            break;
          }
        }
      }

      proj.x = clamp(proj.x, ARENA_BOUNDS.minX + 0.5, ARENA_BOUNDS.maxX - 0.5);
      proj.z = clamp(proj.z, ARENA_BOUNDS.minZ + 0.5, ARENA_BOUNDS.maxZ - 0.5);

      if (proj.fuse <= 0 || proj.age >= (proj.maxAge ?? 3.0)) {
        detonateExplosiveWeapon(match, owner, WEAPON_TYPES.GRENADE, proj.x, proj.y, proj.z, env, events, null);
        match.projectiles.splice(i, 1);
      }
      continue;
    }

    // Default: thrown environmental prop (furniture, solvent cans, rubble, timber)
    proj.vy -= GRAVITY * 0.85 * dt;
    proj.x += proj.vx * dt;
    proj.y += proj.vy * dt;
    proj.z += proj.vz * dt;
    proj.spinAngle += proj.spinSpeed * dt;

    let impacted = false;
    let hitFighter = null;

    for (let fi = 0; fi < match.fighters.length; fi++) {
      const target = match.fighters[fi];
      if (!target || target.id === proj.ownerId || target.state === 'ko') continue;
      const dx = proj.x - target.x;
      const dz = proj.z - target.z;
      const dy = proj.y - (target.y + 0.95);
      const hitR = FIGHTER_RADIUS + proj.radius + 0.22;
      if (dx * dx + dz * dz <= hitR * hitR && Math.abs(dy) <= 1.25) {
        impacted = true;
        hitFighter = target;
        break;
      }
    }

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
            damage: proj.explosive ? 1.0 : 0.10,
            subtle: !proj.explosive
          });
          break;
        }
      }
    }

    if (!impacted && env.obstacles) {
      for (let oi = 0; oi < env.obstacles.length; oi++) {
        const ob = env.obstacles[oi];
        if (!ob || ob.destroyed) continue;
        const hw = (ob.w ?? 1.0) * 0.5 + proj.radius;
        const hd = (ob.d ?? 1.0) * 0.5 + proj.radius;
        const minY = ob.minY ?? ((ob.y ?? 1.0) - (ob.h ?? 2.0) * 0.5);
        const maxY = ob.maxY ?? ((ob.y ?? 1.0) + (ob.h ?? 2.0) * 0.5);
        if (
          Math.abs(proj.x - ob.x) < hw &&
          Math.abs(proj.z - ob.z) < hd &&
          proj.y >= minY &&
          proj.y <= maxY
        ) {
          impacted = true;
          if (ob.destructible !== false) {
            const dmg = proj.explosive ? 1.15 : 0.12;
            let broke = false;
            if (!Object.isFrozen(ob)) {
              const curHp = ob.hp ?? ob.maxHp ?? 1.0;
              const nextHp = Math.max(0, curHp - dmg);
              ob.hp = nextHp;
              ob.integrity = (ob.maxHp ?? 1.0) > 0 ? nextHp / (ob.maxHp ?? 1.0) : 0;
              if (nextHp <= 0) {
                ob.destroyed = true;
                broke = true;
              }
            }
            const spd = Math.hypot(proj.vx, proj.vy, proj.vz);
            const inv = 1 / (spd || 1);
            events.push({
              type: 'town_damage',
              fighterId: proj.ownerId,
              townObjectId: ob.id,
              name: ob.name || 'Town Structure',
              x: proj.x,
              y: proj.y,
              z: proj.z,
              dirX: proj.vx * inv,
              dirY: proj.vy * inv,
              dirZ: proj.vz * inv,
              damage: dmg,
              reason: proj.explosive ? 'blast' : 'slam',
              destroyed: broke,
              alreadyApplied: !Object.isFrozen(ob)
            });
          }
          break;
        }
      }
    }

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

      if (hitFighter && owner) {
        match.stats.totalEnvHits++;
        owner.envHitsLanded++;
        const baseDmg = proj.explosive ? 28 : (proj.burning ? 18 : (proj.propKind === 'furniture' ? 14 : 11));
        applyDamage(match, hitFighter, owner, baseDmg, events, `${proj.name} Impact`);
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
          match,
          events
        );
        setCommentary(
          match,
          events,
          proj.explosive
            ? `💥 ${owner.name} nailed ${hitFighter.name} with ${proj.name} — DETONATION!`
            : `🎯 ${owner.name} hurled ${proj.name} straight into ${hitFighter.name}!`,
          owner.id,
          proj.explosive ? 'blast' : 'prop'
        );
      } else if (proj.explosive) {
        for (let fi = 0; fi < match.fighters.length; fi++) {
          const f = match.fighters[fi];
          if (!f || f.state === 'ko') continue;
          const d = dist2D(proj.x, proj.z, f.x, f.z);
          if (d < 3.6 && Math.abs(proj.y - f.y) < 2.6) {
            const falloff = 1 - d / 3.6;
            applyDamage(match, f, owner, 22 * falloff, events, 'Blast Shockwave');
            f.burnTimer = Math.max(f.burnTimer, 4.0 * falloff);
            const dx = f.x - proj.x;
            const dz = f.z - proj.z;
            const len = Math.hypot(dx, dz) || 1;
            launchFighter(f, owner, (dx / len) * 10.5 * falloff, 6.8 * falloff + 2.0, (dz / len) * 10.5 * falloff, 1.1, match, events);
          }
        }
      }

      match.projectiles.splice(i, 1);
    }
  }
}

function stepFighterEnvironmentalForces(match, f, dt, env, events) {
  const attacker = f.launchedById != null
    ? match.fighters[f.launchedById]
    : (f.lastAttackerId != null ? match.fighters[f.lastAttackerId] : null);

  // 1. Water & Flood extinguishing / drag / waist-deep swimming detection
  let submergedDepth = 0;
  let waterSurfaceY = f.y;
  if (typeof env.getWaterAt === 'function') {
    const w = env.getWaterAt(f.x, f.y, f.z);
    if (w && w.depth > 0.04) {
      submergedDepth = Math.max(submergedDepth, w.depth);
      if (Number.isFinite(w.surfaceY)) waterSurfaceY = Math.max(waterSurfaceY, w.surfaceY);
      f.wetTimer = Math.max(f.wetTimer, 4.5);
      if (f.burnTimer > 0) {
        f.burnTimer = 0;
        events.push({ type: 'water_extinguish', fighterId: f.id, x: f.x, y: f.y + 0.6, z: f.z });
        setCommentary(match, events, `💧 ${f.name} doused the flames in water!`, f.id, 'env');
      }
      f.vx += (w.flowX || 0) * 1.4 * dt;
      f.vz += (w.flowZ || 0) * 1.4 * dt;
    }
  }
  const floodCheck = env.hazards?.flashFlood;
  if (floodCheck && floodCheck.active && floodCheck.intensity > 0.05) {
    const fSurf = computeFloodSurfaceAt(floodCheck, f.x, f.z);
    if (fSurf && fSurf.depth > 0.04) {
      const fSub = fSurf.surfaceY - f.y;
      if (fSub > submergedDepth) {
        submergedDepth = fSub;
        waterSurfaceY = Math.max(waterSurfaceY, fSurf.surfaceY);
      }
    }
  }
  f.waterDepth = submergedDepth;
  const wasSwimming = Boolean(f.swimming);
  f.swimming = !f.onWatchtower && !f.climbingWatchtower && f.state !== 'ko' && submergedDepth >= SWIM_WAIST_DEPTH;
  if (f.swimming) {
    f.wetTimer = Math.max(f.wetTimer, 4.5);
    f.firingWeapon = false;
    f.aimingLaser = false;
    f.gravityHeld = null;
    if (f.heldProp) f.heldProp = null;
    if (f.grapplingTarget != null) {
      const gt = match.fighters[f.grapplingTarget];
      if (gt && gt.grabbedBy === f.id) {
        gt.grabbedBy = null;
        gt.state = 'recover';
      }
      f.grapplingTarget = null;
    }
    // Gentle buoyancy keeps swimming fighters floating near chest/waist level
    const targetSwimY = waterSurfaceY - 0.92;
    if (f.y < targetSwimY) {
      const buoyAccel = clamp((targetSwimY - f.y) * 18.0, 0, 24.0);
      f.vy += buoyAccel * dt;
      f.vy *= Math.exp(-5.0 * dt);
      f.grounded = false;
    }
    // Water drag
    const drag = Math.exp(-2.6 * dt);
    f.vx *= drag;
    f.vz *= drag;
    if (!wasSwimming && f.state !== 'airborne') {
      f.state = 'swimming';
      f.stateTimer = 0;
    }
  } else if (wasSwimming && f.state === 'swimming') {
    f.state = 'approach';
    f.stateTimer = 0;
  }

  // 2. Active Fires (both building fires & ground fire hazards) & Extreme Room Temperature
  let inFire = false;
  let maxFireIntensity = 0;
  let fireOwnerId = null;
  const checkFireList = (list) => {
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const fire = list[i];
      if (!fire) continue;
      const fireRadius = fire.radius ?? FIRE_DAMAGE_CONFIG.defaultFireRadius;
      const d = dist2D(f.x, f.z, fire.x, fire.z);
      if (d < fireRadius && Math.abs(f.y - (fire.y ?? 0)) < 1.85) {
        const proximity = clamp(1 - (d / fireRadius) * 0.45, 0.55, 1.0);
        const effIntensity = (fire.intensity ?? 1.0) * proximity;
        inFire = true;
        if (effIntensity > maxFireIntensity) {
          maxFireIntensity = effIntensity;
          if (fire.ownerId != null) fireOwnerId = fire.ownerId;
        }
      }
    }
  };
  checkFireList(env.hazards?.fires);
  checkFireList(match.fireHazards);

  f.inFire = inFire;
  f._fireDmgEventCooldown = Math.max(0, (f._fireDmgEventCooldown || 0) - dt);

  const fireAttacker = fireOwnerId != null && fireOwnerId !== f.id
    ? (match.fighters[fireOwnerId] || attacker)
    : (f._fireBurnSourceId != null && f._fireBurnSourceId !== f.id
      ? (match.fighters[f._fireBurnSourceId] || attacker)
      : attacker);

  const ambientTemp = typeof env.getTempAt === 'function' ? env.getTempAt(f.x, f.y, f.z) : 22;
  let fireDmgThisStep = 0;

  if (inFire) {
    if (f.wetTimer > 0) {
      f.wetTimer = Math.max(0, f.wetTimer - dt * 3.5);
      // Even while wet, standing directly in flames deals scalding steam damage
      fireDmgThisStep += FIRE_DAMAGE_CONFIG.wetScaldDps * maxFireIntensity * dt;
    } else {
      const wasBurning = f.burnTimer > 0;
      f.burnTimer = Math.max(f.burnTimer, FIRE_DAMAGE_CONFIG.defaultBurnDuration);
      if (fireOwnerId != null && fireOwnerId !== f.id) {
        f._fireBurnSourceId = fireOwnerId;
      }
      // Direct contact flame damage on top of afterburn DoT
      fireDmgThisStep += FIRE_DAMAGE_CONFIG.directFireDps * maxFireIntensity * dt;
      if (!wasBurning) {
        match.stats.totalEnvHits++;
        events.push({ type: 'fire_ignite', fighterId: f.id, x: f.x, y: f.y + 0.9, z: f.z });
        setCommentary(match, events, `🔥 ${f.name} caught fire from the blaze!`, f.id, 'fire');
      }
    }
  }

  if (ambientTemp > FIRE_DAMAGE_CONFIG.ambientHeatStartC) {
    const excessTemp = ambientTemp - FIRE_DAMAGE_CONFIG.ambientHeatStartC;
    fireDmgThisStep += (excessTemp / 100) * FIRE_DAMAGE_CONFIG.ambientHeatDpsPer100C * dt;
    if (ambientTemp > FIRE_DAMAGE_CONFIG.ignitionTempC) {
      if (f.wetTimer > 0) {
        f.wetTimer = Math.max(0, f.wetTimer - dt * 2.5);
      } else {
        const wasBurning = f.burnTimer > 0;
        f.burnTimer = Math.max(f.burnTimer, 3.2);
        if (!wasBurning) {
          match.stats.totalEnvHits++;
          events.push({ type: 'fire_ignite', fighterId: f.id, x: f.x, y: f.y + 0.9, z: f.z });
          setCommentary(match, events, `🔥 ${f.name} caught fire from extreme heat!`, f.id, 'fire');
        }
      }
    }
  }

  if (f.burnTimer > 0) {
    f.burnTimer = Math.max(0, f.burnTimer - dt);
    fireDmgThisStep += FIRE_DAMAGE_CONFIG.burnDotDps * dt;
    if (f.burnTimer <= 0) {
      f._fireBurnSourceId = null;
    }
  }

  if (fireDmgThisStep > 0) {
    const fireReason = inFire ? 'Engulfed in Flames' : (ambientTemp > FIRE_DAMAGE_CONFIG.ambientHeatStartC ? 'Superheated Inferno' : 'Fire');
    applyDamage(match, f, fireAttacker, fireDmgThisStep, events, fireReason, 'fire');
    if (f._fireDmgEventCooldown <= 0 && f.state !== 'ko') {
      f._fireDmgEventCooldown = 0.35;
      events.push({
        type: 'fire_damage',
        fighterId: f.id,
        damage: fireDmgThisStep,
        inFire,
        burning: f.burnTimer > 0,
        hp: f.hp,
        x: f.x,
        y: f.y + 0.9,
        z: f.z
      });
    }
  }

  if (f.wetTimer > 0) {
    f.wetTimer = Math.max(0, f.wetTimer - dt);
  }

  // 3. Tornado vortex force
  const tornadoes = env.hazards?.tornadoes || [];
  for (let i = 0; i < tornadoes.length; i++) {
    const t = tornadoes[i];
    if (!t || !t.active) continue;
    const res = computeTornadoBodyForce({
      tornado: t,
      pos: { x: f.x, y: f.y + 0.9, z: f.z },
      vel: { x: f.vx, y: f.vy, z: f.vz },
      mass: FIGHTER_MASS,
      density: 1.05,
      halfExtents: { x: FIGHTER_RADIUS, y: FIGHTER_HEIGHT * 0.5, z: FIGHTER_RADIUS },
      dt
    });
    if (res && res.dv) {
      f.vx += res.dv.x * 1.15;
      f.vy += res.dv.y * 1.35;
      f.vz += res.dv.z * 1.15;
      if (res.dv.y > 0.2) f.grounded = false;
      if (f.vy > 3.5 && f.state !== 'airborne' && f.state !== 'ko') {
        f.state = 'airborne';
        f.grounded = false;
        f.stateTimer = 0;
        f.actionLabel = 'IN TORNADO!';
        f.tumbleVx = 8.0;
        f.tumbleVz = -7.0;
        events.push({ type: 'tornado_catch', fighterId: f.id, x: f.x, y: f.y + 1.0, z: f.z });
        setCommentary(match, events, `🌪️ ${f.name} got sucked into the Tornado!`, f.id, 'env');
      }
    }
  }

  // 4. Flash flood bore wave
  const flood = env.hazards?.flashFlood;
  if (flood && flood.active && flood.intensity > 0.05) {
    const res = computeFloodBodyForce({
      flood,
      pos: { x: f.x, y: f.y + 0.5, z: f.z },
      vel: { x: f.vx, y: f.vy, z: f.vz },
      mass: FIGHTER_MASS,
      density: 1.05,
      halfExtents: { x: FIGHTER_RADIUS, y: 0.5, z: FIGHTER_RADIUS },
      dt
    });
    if (res && res.dv) {
      f.vx += res.dv.x * 0.95;
      f.vz += res.dv.z * 0.95;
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
    f.vx += Math.sin(match.elapsed * 29 + f.id * 3.1) * shake * dt;
    f.vz += Math.cos(match.elapsed * 23 + f.id * 2.2) * shake * dt;
  }
}

function equipGroundWeapon(match, f, w, events) {
  if (!w || w.heldBy != null || w.ammo <= 0) return false;
  const spec = WEAPON_SPECS[w.type];
  w.heldBy = f.id;
  w.grounded = false;
  w.vx = 0;
  w.vy = 0;
  w.vz = 0;
  f.weapon = w;
  f.targetWeapon = null;
  f.weaponCooldown = 0.12;
  match.stats.totalWeaponPickups++;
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
    setCommentary(match, events, `💦 ${f.name} grabbed the Watergun and doused the flames!`, f.id, 'weapon');
  } else {
    setCommentary(match, events, `${spec?.icon || '🔫'} ${f.name} picked up the ${w.name}!`, f.id, 'weapon');
  }
  return true;
}

function findPlayerMeleeTarget(match, f, maxRange, minDot = 0.15) {
  const fwdX = Math.sin(f.yaw);
  const fwdZ = Math.cos(f.yaw);
  let best = null;
  let bestScore = -Infinity;
  for (let i = 0; i < match.fighters.length; i++) {
    const cand = match.fighters[i];
    if (!cand || cand.id === f.id || cand.state === 'ko' || cand.state === 'grabbed') continue;
    const dx = cand.x - f.x;
    const dz = cand.z - f.z;
    const d = Math.hypot(dx, dz);
    if (d > maxRange || Math.abs(f.y - cand.y) > 1.65) continue;
    const dot = d > 1e-4 ? (dx * fwdX + dz * fwdZ) / d : 1;
    if (dot < minDot && d > 1.15) continue;
    const score = (maxRange - d) * 2.5 + dot * 2.0;
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

/**
 * Steps the human player-controlled fighter inside Deathmatch.
 * Returns true if shared kinematics should be skipped (e.g. while hoisted/grabbed).
 */
/**
 * Gravity Gun helpers: scan eligible environmental props, tractor-pull them
 * toward the weapon nozzle, and launch them at high speed toward enemies.
 */
function findBestGravityProp(fighter, env, maxRange = 13.5, aimDir = null) {
  if (!Array.isArray(env?.props) || env.props.length === 0) return null;
  let best = null;
  let bestScore = -1e9;
  for (let i = 0; i < env.props.length; i++) {
    const p = env.props[i];
    if (!p || p.intact === false) continue;
    const dx = p.x - fighter.x;
    const dz = p.z - fighter.z;
    const d = Math.hypot(dx, dz);
    if (d > maxRange || d < 0.25) continue;
    let score = (maxRange - d) * 3.0;
    if (p.explosive) score += 34;
    else if (p.burning) score += 16;
    if (aimDir) {
      const inv = 1 / Math.max(0.001, d);
      const dot = (dx * inv) * aimDir.x + (dz * inv) * aimDir.z;
      score += dot * 18;
    }
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
}

function pullGravityProp(match, fighter, prop, events) {
  if (!prop) return null;
  prop.intact = false;
  fighter.gravityHeld = {
    propId: prop.id,
    propKind: prop.kind || 'rubble',
    name: prop.name || 'Object',
    explosive: Boolean(prop.explosive),
    burning: Boolean(prop.burning),
    x: prop.x,
    y: Math.max(-0.05, prop.y ?? 0.3),
    z: prop.z,
    pullProgress: 0,
    radius: prop.radius ?? 0.44,
    ref: prop.ref ?? null
  };
  events.push({
    type: 'prop_pickup',
    fighterId: fighter.id,
    propId: prop.id,
    propKind: fighter.gravityHeld.propKind,
    name: fighter.gravityHeld.name,
    x: prop.x,
    y: prop.y ?? 0.3,
    z: prop.z,
    ref: prop.ref ?? null
  });
  return fighter.gravityHeld;
}

function updateGravityHeld(fighter, nx, ny, nz, sdx, sdy, sdz, dt) {
  const held = fighter.gravityHeld;
  if (!held) return;
  const targetX = nx + sdx * 1.35;
  const targetY = ny + sdy * 1.35 + 0.06;
  const targetZ = nz + sdz * 1.35;
  held.pullProgress = Math.min(1.0, (held.pullProgress || 0) + dt * 3.6);
  const lerpAlpha = Math.min(1.0, dt * (7.5 + held.pullProgress * 12.0));
  held.x += (targetX - held.x) * lerpAlpha;
  held.y += (targetY - held.y) * lerpAlpha;
  held.z += (targetZ - held.z) * lerpAlpha;
  fighter.weaponAimX = held.x;
  fighter.weaponAimY = held.y;
  fighter.weaponAimZ = held.z;
}

function launchGravityProp(match, fighter, opp, w, spec, nx, ny, nz, sdx, sdy, sdz, events) {
  const held = fighter.gravityHeld;
  if (!held) return null;
  fighter.gravityHeld = null;
  const speed = spec.projectileSpeed ?? 24.0;
  const proj = {
    id: match.nextProjectileId++,
    kind: 'prop',
    weaponType: WEAPON_TYPES.GRAVITY_GUN,
    propKind: held.propKind,
    name: held.name,
    ownerId: fighter.id,
    targetId: opp ? opp.id : null,
    x: held.x,
    y: held.y,
    z: held.z,
    vx: sdx * speed,
    vy: sdy * speed + 1.4,
    vz: sdz * speed,
    radius: held.radius ?? 0.45,
    damage: held.explosive ? 72 : (spec.damage ?? 56),
    wallDamage: spec.wallDamage ?? 0.65,
    explosive: Boolean(held.explosive),
    burning: Boolean(held.burning),
    gravity: 6.2,
    age: 0,
    maxAge: 2.2,
    ref: held.ref ?? null
  };
  match.projectiles.push(proj);
  w.ammo = Math.max(0, w.ammo - 1);
  fighter.propsThrown++;
  match.stats.totalPropThrows++;
  match.stats.totalShotsFired++;
  events.push({
    type: 'gravity_launch',
    fighterId: fighter.id,
    targetId: opp ? opp.id : null,
    propKind: held.propKind,
    name: held.name,
    x: held.x,
    y: held.y,
    z: held.z,
    dirX: sdx,
    dirY: sdy,
    dirZ: sdz,
    explosive: Boolean(held.explosive)
  });
  setCommentary(
    match,
    events,
    `🧲💥 ${fighter.name} Gravity-Launched ${held.name}${opp ? ` at ${opp.name}` : ''}!`,
    fighter.id,
    'weapon'
  );
  return proj;
}

/**
 * Shared continuous stream-weapon step (Flamethrower & Watergun) used by both
 * human players and AI fighters. Returns true if the weapon ran dry and was dropped.
 */
function stepStreamWeaponFire(match, f, w, spec, nx, ny, nz, sdx, sdy, sdz, dt, env, events) {
  w.ammo = Math.max(0, w.ammo - spec.drainRate * dt);
  const rayRes = computeWeaponRayEnd(nx, ny, nz, sdx, sdy, sdz, spec.range, env);
  let streamDist = rayRes.dist;
  let hitAny = false;
  let primaryHitId = null;

  for (let fi = 0; fi < match.fighters.length; fi++) {
    const cand = match.fighters[fi];
    if (!cand || cand.id === f.id || cand.state === 'ko' || cand.state === 'grabbed') continue;
    const toX = cand.x - nx;
    const toY = (cand.y + 0.95) - ny;
    const toZ = cand.z - nz;
    const proj = toX * sdx + toY * sdy + toZ * sdz;
    if (proj <= 0.15 || proj > rayRes.dist + 0.35) continue;
    const cx = nx + sdx * proj;
    const cy = ny + sdy * proj;
    const cz = nz + sdz * proj;
    const perpD = Math.hypot(cand.x - cx, cand.z - cz);
    if (perpD <= spec.coneRadius && Math.abs((cand.y + 0.95) - cy) <= 1.35) {
      hitAny = true;
      if (primaryHitId == null) primaryHitId = cand.id;
      streamDist = Math.min(streamDist, proj);

      if (!f._burstHitCounted) {
        f._burstHitCounted = true;
        f.weaponHitsLanded++;
        match.stats.weaponHits[w.type] = (match.stats.weaponHits[w.type] || 0) + 1;
      }

      if (w.type === WEAPON_TYPES.FLAMETHROWER) {
        applyDamage(match, cand, f, spec.dps * dt, events, 'Flamethrower', w.type);
        if (cand.wetTimer > 0) {
          cand.wetTimer = Math.max(0, cand.wetTimer - dt * 4.5);
        } else {
          const wasBurning = cand.burnTimer > 0;
          cand.burnTimer = Math.max(cand.burnTimer, 4.8);
          if (!wasBurning) {
            match.stats.totalEnvHits++;
            f.envHitsLanded++;
            events.push({ type: 'fire_ignite', fighterId: cand.id, x: cand.x, y: cand.y + 0.9, z: cand.z });
            setCommentary(match, events, `🔥 ${f.name} roasted ${cand.name} with the Flamethrower!`, f.id, 'fire');
          }
        }
      } else {
        applyDamage(match, cand, f, spec.dps * dt, events, 'Watergun Splash', w.type);
        cand.wetTimer = Math.max(cand.wetTimer, 3.2);
        if (cand.burnTimer > 0) {
          cand.burnTimer = Math.max(0, cand.burnTimer - dt * 5.5);
          if (cand.burnTimer === 0) {
            events.push({ type: 'water_extinguish', fighterId: cand.id, x: cand.x, y: cand.y + 0.9, z: cand.z });
            setCommentary(match, events, `💦 ${f.name} extinguished ${cand.name} with the Watergun!`, f.id, 'weapon');
          }
        }
      }
      cand.vx += sdx * spec.knockback * dt;
      cand.vz += sdz * spec.knockback * dt;
    }
  }

  if (!hitAny) {
    f.hydroPressureTime = Math.max(0, f.hydroPressureTime - dt * 0.5);
  }

  const endX = nx + sdx * streamDist;
  const endY = ny + sdy * streamDist;
  const endZ = nz + sdz * streamDist;

  if (w.type === WEAPON_TYPES.FLAMETHROWER && f._flamerFirePoolCooldown <= 0) {
    f._flamerFirePoolCooldown = 0.45;
    const gy = typeof env.getGroundY === 'function' ? env.getGroundY(endX, endY + 0.4, endZ) : -0.18;
    spawnDeathmatchFire(match, endX, gy, endZ, {
      radius: 1.55,
      intensity: 1.0,
      ttl: 6.5,
      ownerId: f.id
    });
  } else if (w.type === WEAPON_TYPES.WATERGUN && Array.isArray(match.fireHazards)) {
    for (let fhi = match.fireHazards.length - 1; fhi >= 0; fhi--) {
      const fh = match.fireHazards[fhi];
      if (dist2D(endX, endZ, fh.x, fh.z) <= (fh.radius ?? 1.75) + 1.2) {
        if (fh.permanent) {
          fh.intensity = Math.max(0.25, fh.intensity - dt * 1.4);
        } else {
          fh.ttl -= dt * 8.0;
          if (fh.ttl <= 0) {
            events.push({ type: 'water_extinguish', fighterId: f.id, x: fh.x, y: fh.y + 0.5, z: fh.z });
            match.fireHazards.splice(fhi, 1);
          }
        }
      }
    }
  }

  f.firingWeapon = true;
  f.weaponAimX = endX;
  f.weaponAimY = endY;
  f.weaponAimZ = endZ;

  events.push({
    type: 'weapon_stream',
    fighterId: f.id,
    targetId: primaryHitId,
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
    hitFighter: hitAny,
    hitWall: rayRes.hitWall,
    dt
  });

  if (w.ammo <= 0) {
    const emptyName = w.name;
    dropFighterWeapon(match, f, events, 0.75);
    setCommentary(match, events, `💨 ${f.name}'s ${emptyName} ran dry!`, f.id, 'weapon');
    return true;
  }
  return false;
}

export function findVaultableLedge(fighter, dirX, dirZ, env = {}, match = null) {
  if (!fighter || fighter.swimming) return null;
  const len = Math.hypot(dirX, dirZ);
  const dx = len > 1e-4 ? dirX / len : Math.sin(fighter.yaw || 0);
  const dz = len > 1e-4 ? dirZ / len : Math.cos(fighter.yaw || 0);

  const probeX = fighter.x + dx * 0.95;
  const probeZ = fighter.z + dz * 0.95;
  const minLedgeY = fighter.y + 0.42;
  const maxLedgeY = fighter.y + 2.38;
  let best = null;

  const considerBox = (cx, cz, w, d, minY, maxY, name) => {
    if (maxY < minLedgeY || maxY > maxLedgeY) return;
    if (minY > fighter.y + 1.35) return;
    const halfW = w * 0.5 + FIGHTER_RADIUS + 0.32;
    const halfD = d * 0.5 + FIGHTER_RADIUS + 0.32;
    if (Math.abs(probeX - cx) > halfW || Math.abs(probeZ - cz) > halfD) return;
    const dist = Math.hypot(cx - fighter.x, cz - fighter.z);
    if (!best || dist < best.dist) {
      // Landing point just on top of the ledge edge in movement direction
      const landDist = Math.min(1.55, Math.max(0.85, dist * 0.65));
      const ex = clamp(fighter.x + dx * landDist, ARENA_BOUNDS.minX + 0.6, ARENA_BOUNDS.maxX - 0.6);
      const ez = clamp(fighter.z + dz * landDist, ARENA_BOUNDS.minZ + 0.6, ARENA_BOUNDS.maxZ - 0.6);
      // Never auto-vault an AI fighter onto a building's 2D footprint
      if (!fighter.isPlayer && isInsideTownObstacle(ex, ez, 0.25, env.obstacles)) return;
      best = {
        name: name || 'Ledge',
        dist,
        topY: maxY,
        endX: ex,
        endY: maxY + 0.04,
        endZ: ez,
        dirX: dx,
        dirZ: dz
      };
    }
  };

  const obstacles = env.obstacles || [];
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    if (!ob || ob.destroyed) continue;
    const minY = ob.minY ?? ((ob.y ?? 1.0) - (ob.h ?? 2.0) * 0.5);
    const maxY = ob.maxY ?? ((ob.y ?? 1.0) + (ob.h ?? 2.0) * 0.5);
    considerBox(ob.x, ob.z, ob.w ?? 1.0, ob.d ?? 1.0, minY, maxY, ob.name || 'Cover');
  }

  const blocks = env.blocks || [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b || b.destroyed || !b.isLoadBearing) continue;
    const minY = (b.y ?? 1.0) - (b.h ?? 2.0) * 0.5;
    const maxY = (b.y ?? 1.0) + (b.h ?? 2.0) * 0.5;
    considerBox(b.x, b.z, b.w ?? 1.0, b.d ?? 0.35, minY, maxY, 'Wall');
  }

  const vehicles = match?.vehicles || [];
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!v || v.destroyed || v.driverId === fighter.id) continue;
    const maxY = v.y + (v.height ?? 1.75);
    considerBox(v.x, v.z, v.width ?? 2.0, v.length ?? 4.2, v.y, maxY, v.name || 'Vehicle');
  }

  return best;
}

export function tryStartVault(fighter, dirX, dirZ, env, match, events = null) {
  if (!fighter || fighter.vaultCooldown > 0 || fighter.swimming || fighter.heldProp) return false;
  const ledge = findVaultableLedge(fighter, dirX, dirZ, env, match);
  if (!ledge) return false;

  fighter.state = 'vaulting';
  fighter.stateTimer = 0;
  fighter.grounded = false;
  fighter.crouching = false;
  fighter.firingWeapon = false;
  fighter.aimingLaser = false;
  fighter.vaultCooldown = 0.55;
  fighter.vaultData = {
    startX: fighter.x,
    startY: fighter.y,
    startZ: fighter.z,
    endX: ledge.endX,
    endY: ledge.endY,
    endZ: ledge.endZ,
    dirX: ledge.dirX,
    dirZ: ledge.dirZ,
    duration: 0.30,
    elapsed: 0,
    targetName: ledge.name
  };
  fighter.actionLabel = fighter.isPlayer ? `🧗 VAULT ${ledge.name.toUpperCase()}` : '🧗 VAULTING';
  if (events) {
    events.push({
      type: 'vault_start',
      fighterId: fighter.id,
      x: fighter.x,
      y: fighter.y,
      z: fighter.z,
      targetY: ledge.topY,
      targetName: ledge.name
    });
  }
  return true;
}

export function stepFighterVault(fighter, dt) {
  const vd = fighter.vaultData;
  if (!vd) {
    fighter.state = 'approach';
    fighter.stateTimer = 0;
    return false;
  }
  vd.elapsed += dt;
  const t = clamp(vd.elapsed / vd.duration, 0, 1);
  // Smooth ease-out-cubic horizontally, parabolic lift vertically
  const ease = 1 - Math.pow(1 - t, 3);
  const arcLift = Math.sin(t * Math.PI) * 0.38;

  fighter.x = vd.startX + (vd.endX - vd.startX) * ease;
  fighter.z = vd.startZ + (vd.endZ - vd.startZ) * ease;
  fighter.y = vd.startY + (vd.endY - vd.startY) * ease + arcLift;
  fighter.vx = vd.dirX * 5.4;
  fighter.vz = vd.dirZ * 5.4;
  fighter.vy = 0;
  fighter.grounded = false;
  fighter.actionLabel = fighter.isPlayer ? `🧗 VAULT ${vd.targetName.toUpperCase()}` : '🧗 VAULTING';

  if (t >= 1) {
    fighter.x = vd.endX;
    fighter.y = vd.endY;
    fighter.z = vd.endZ;
    fighter.vx = vd.dirX * 5.6;
    fighter.vz = vd.dirZ * 5.6;
    fighter.vy = 1.2;
    fighter.grounded = true;
    fighter.vaultData = null;
    fighter.state = 'approach';
    fighter.stateTimer = 0;
  }
  return true;
}

export function tryStartSlide(fighter, dirX, dirZ, horizSpd, events = null) {
  if (!fighter || !fighter.grounded || fighter.swimming || fighter.heldProp || fighter.slideCooldown > 0) return false;
  if (horizSpd < 5.0) return false;
  const len = Math.hypot(dirX, dirZ);
  const dx = len > 1e-4 ? dirX / len : Math.sin(fighter.yaw || 0);
  const dz = len > 1e-4 ? dirZ / len : Math.cos(fighter.yaw || 0);

  const boostSpeed = clamp(horizSpd * 1.38 + 2.4, 9.8, 13.8);
  fighter.state = 'sliding';
  fighter.stateTimer = 0;
  fighter.crouching = true;
  fighter.slideTimer = 0;
  fighter.slideDirX = dx;
  fighter.slideDirZ = dz;
  fighter.slideSpeed = boostSpeed;
  fighter.vx = dx * boostSpeed;
  fighter.vz = dz * boostSpeed;
  fighter.actionLabel = fighter.isPlayer ? '⚡ SLIDING' : '⚡ TACTICAL SLIDE';
  if (events) {
    events.push({
      type: 'slide_start',
      fighterId: fighter.id,
      x: fighter.x,
      y: fighter.y,
      z: fighter.z,
      vx: fighter.vx,
      vz: fighter.vz
    });
  }
  return true;
}

export function stepFighterSlide(fighter, dt, env = {}, options = {}) {
  const { crouchHeld = true, jumpPressed = false } = options;
  fighter.slideTimer = (fighter.slideTimer || 0) + dt;
  fighter.crouching = true;

  // Sample Barangay terrain slope along slide direction (downhill accelerates & extends slide!)
  const eHere = typeof env.getGroundY === 'function'
    ? env.getGroundY(fighter.x, fighter.y + 0.5, fighter.z)
    : getBarangayElevation(fighter.x, fighter.z);
  const eAhead = typeof env.getGroundY === 'function'
    ? env.getGroundY(fighter.x + fighter.slideDirX * 1.2, fighter.y + 0.5, fighter.z + fighter.slideDirZ * 1.2)
    : getBarangayElevation(fighter.x + fighter.slideDirX * 1.2, fighter.z + fighter.slideDirZ * 1.2);
  const slopeGrade = clamp((eAhead - eHere) / 1.2, -0.55, 0.55); // negative = downhill!

  if (slopeGrade < -0.025) {
    // Downhill momentum boost (Apex Legends hill slide!)
    fighter.slideSpeed = Math.min(16.2, fighter.slideSpeed + (-slopeGrade) * 18.5 * dt);
  } else {
    // Flat/uphill friction drag
    const drag = 2.6 + Math.max(0, slopeGrade) * 9.5;
    fighter.slideSpeed *= Math.exp(-drag * dt);
  }

  fighter.vx = fighter.slideDirX * fighter.slideSpeed;
  fighter.vz = fighter.slideDirZ * fighter.slideSpeed;
  fighter.actionLabel = slopeGrade < -0.04 ? '⚡ HILL SLIDE!' : (fighter.isPlayer ? '⚡ SLIDING' : '⚡ TACTICAL SLIDE');

  // Keep sliding fighter hugged to downhill terrain slopes so they stay grounded & can Slide-Jump!
  if (fighter.vy <= 0.1 && fighter.y - eHere <= 0.45 && fighter.y >= eHere - 0.15) {
    fighter.y = eHere;
    fighter.vy = 0;
    fighter.grounded = true;
  }

  // Slide-Jump Boost (classic Titanfall / Apex bunny-hop!)
  if (jumpPressed && fighter.grounded) {
    const hopBoost = Math.min(16.8, fighter.slideSpeed * 1.12);
    fighter.vx = fighter.slideDirX * hopBoost;
    fighter.vz = fighter.slideDirZ * hopBoost;
    fighter.vy = 8.9;
    fighter.grounded = false;
    fighter.crouching = false;
    fighter.slideCooldown = 0.42;
    fighter.state = 'approach';
    fighter.stateTimer = 0;
    return false;
  }

  const maxDur = slopeGrade < -0.03 ? 1.85 : 0.92;
  if (!fighter.grounded || !crouchHeld || fighter.slideSpeed < 4.1 || fighter.slideTimer >= maxDur) {
    fighter.slideCooldown = 0.45;
    fighter.state = 'approach';
    fighter.stateTimer = 0;
    return false;
  }
  return true;
}

function stepPlayerFighter(match, f, nearestOpp, dt, env, events) {
  if (!match.playerInput) match.playerInput = createDefaultPlayerInput();
  const inp = match.playerInput;

  // Consume one-shot press latches at the start and reset them on inp
  const firePressed = Boolean(inp.firePressed);
  const grapplePressed = Boolean(inp.grapplePressed);
  const interactPressed = Boolean(inp.interactPressed);
  const dropPressed = Boolean(inp.dropWeapon);
  const jumpPressed = Boolean(inp.jump);
  inp.firePressed = false;
  inp.grapplePressed = false;
  inp.interactPressed = false;
  inp.dropWeapon = false;
  inp.jump = false;

  // Sync player facing yaw & pitch from controls
  if (Number.isFinite(inp.yaw)) {
    f.yaw = normalizeAngle(inp.yaw);
  }
  f.pitch = clamp(Number.isFinite(inp.pitch) ? inp.pitch : 0, -0.6, 0.6);

  const fwdX = Math.sin(f.yaw);
  const fwdZ = Math.cos(f.yaw);
  // Fighter right (weapon side in rig local +X) and camera screen-right (fwd x up = (-cos, 0, sin))
  const rigRightX = Math.cos(f.yaw);
  const rigRightZ = -Math.sin(f.yaw);
  const screenRightX = -Math.cos(f.yaw);
  const screenRightZ = Math.sin(f.yaw);

  // Compute weapon nozzle and 3D aim direction
  const computeAim = () => {
    const nx = f.x + fwdX * 0.74 + rigRightX * 0.22;
    const ny = f.y + (f.crouching ? 0.96 : 1.24);
    const nz = f.z + fwdZ * 0.74 + rigRightZ * 0.22;
    let sdx, sdy, sdz;
    if (Number.isFinite(inp.aimX) && Number.isFinite(inp.aimY) && Number.isFinite(inp.aimZ)) {
      const adx = inp.aimX - nx;
      const ady = inp.aimY - ny;
      const adz = inp.aimZ - nz;
      const aheadDot = adx * fwdX + adz * fwdZ;
      const alen = Math.hypot(adx, ady, adz);
      if (aheadDot > 0.65 && alen > 0.85) {
        sdx = adx / alen;
        sdy = clamp(ady / alen, -0.65, 0.65);
        sdz = adz / alen;
        const renorm = Math.hypot(sdx, sdy, sdz) || 1;
        sdx /= renorm;
        sdy /= renorm;
        sdz /= renorm;
        return { nx, ny, nz, sdx, sdy, sdz };
      }
    }
    const cosP = Math.cos(f.pitch);
    sdx = fwdX * cosP;
    sdy = Math.sin(f.pitch);
    sdz = fwdZ * cosP;
    return { nx, ny, nz, sdx, sdy, sdz };
  };

  // Involuntary state: Grabbed by an enemy fighter
  if (f.state === 'grabbed') {
    const grappler = f.grabbedBy != null ? match.fighters[f.grabbedBy] : null;
    if (!grappler || grappler.state !== 'grappling' || grappler.grapplingTarget !== f.id) {
      f.state = 'recover';
      f.stateTimer = 0;
      f.grabbedBy = null;
    } else {
      const hoist = clamp(grappler.stateTimer / 0.42, 0, 1);
      const gfwdX = Math.sin(grappler.yaw);
      const gfwdZ = Math.cos(grappler.yaw);
      f.x = grappler.x + gfwdX * (0.72 * (1 - hoist * 0.55));
      f.z = grappler.z + gfwdZ * (0.72 * (1 - hoist * 0.55));
      f.y = grappler.y + 0.35 + hoist * 1.48;
      f.vx = 0;
      f.vy = 0;
      f.vz = 0;
      f.grounded = false;
      f.yaw = normalizeAngle(grappler.yaw + Math.PI);
      f.tumbleZ = Math.PI * 0.45 * hoist;
      f.actionLabel = 'GRABBED!';
    }
    return true;
  }

  // Involuntary state: Launched airborne (ragdoll tumble until landing)
  if (f.state === 'airborne') {
    f.tumbleX += f.tumbleVx * dt;
    f.tumbleZ += f.tumbleVz * dt;
    f.actionLabel = 'AIRBORNE';
    return false;
  }

  // Involuntary state: Knockdown recovery
  if (f.state === 'knockdown') {
    f.vx *= Math.exp(-7 * dt);
    f.vz *= Math.exp(-7 * dt);
    f.actionLabel = 'KNOCKDOWN';
    if (f.stateTimer >= 0.50) {
      f.state = 'approach';
      f.stateTimer = 0;
      f.tumbleX = 0;
      f.tumbleZ = 0;
    }
    return false;
  }

  // Player-controlled Grappling & Aimed Throw
  if (f.state === 'grappling') {
    const target = f.grapplingTarget != null ? match.fighters[f.grapplingTarget] : null;
    if (!target || target.state !== 'grabbed') {
      f.state = 'approach';
      f.stateTimer = 0;
      f.grapplingTarget = null;
      f.plannedThrow = null;
      return false;
    }
    f.vx *= Math.exp(-10 * dt);
    f.vz *= Math.exp(-10 * dt);
    f.actionLabel = '🎮 THROWING FOE!';

    const earlyThrow = f.stateTimer >= 0.16 && (firePressed || grapplePressed);
    if (f.stateTimer >= 0.42 || earlyThrow) {
      const throwSpeed = 15.6;
      const vx = fwdX * throwSpeed;
      const vz = fwdZ * throwSpeed;
      const vy = clamp(5.8 + f.pitch * 4.5, 3.8, 9.2);

      launchFighter(target, f, vx, vy, vz, 1.15, match, events);
      if (f.burnTimer > 0.5) {
        target.burnTimer = Math.max(target.burnTimer, 3.5);
      }
      applyDamage(match, target, f, 8.0, events, 'Player Throw');

      f.throwsLanded++;
      match.stats.totalThrows++;
      f.grapplingTarget = null;
      f.plannedThrow = null;
      f.throwCooldown = 1.35;
      f.actionCooldown = 0.22;
      f.state = 'approach';
      f.stateTimer = 0;
      f.actionLabel = '🎮 THREW FOE!';

      events.push({
        type: 'throw_launch',
        attackerId: f.id,
        targetId: target.id,
        targetKind: 'player_throw',
        label: 'AIMED THROW',
        x: f.x,
        y: f.y + 1.4,
        z: f.z,
        vx,
        vy,
        vz
      });
      setCommentary(match, events, `🤼 ${f.name} hurled ${target.name} across the arena!`, f.id, 'throw');
    }
    return false;
  }

  // Player-controlled Shoulder Ram Dash
  if (f.state === 'dash') {
    f.actionLabel = '🎮 SHOULDER RAM';
    const hitTarget = findPlayerMeleeTarget(match, f, 1.55, -0.1);
    if (hitTarget && hitTarget.state !== 'ko') {
      const dx = hitTarget.x - f.x;
      const dz = hitTarget.z - f.z;
      const len = Math.hypot(dx, dz) || 1;
      const dirX = dx / len;
      const dirZ = dz / len;
      const dmg = 11.5 + (f.rage > 55 ? 4.0 : 0);
      applyDamage(match, hitTarget, f, dmg, events, 'Shoulder Ram');
      launchFighter(hitTarget, f, dirX * 12.6, 5.2, dirZ * 12.6, 1.0, match, events);
      events.push({
        type: 'strike_hit',
        attackerId: f.id,
        targetId: hitTarget.id,
        weaponType: 'shoulder_ram',
        heavy: true,
        damage: dmg,
        x: (f.x + hitTarget.x) * 0.5,
        y: f.y + 1.1,
        z: (f.z + hitTarget.z) * 0.5,
        dirX,
        dirZ
      });
      setCommentary(match, events, `💥 ${f.name} blasted ${hitTarget.name} with a Shoulder Ram!`, f.id, 'strike');
      f.state = 'approach';
      f.stateTimer = 0;
      f.actionCooldown = 0.28;
      f.vx *= 0.35;
      f.vz *= 0.35;
    } else if (f.stateTimer >= 0.36) {
      f.state = 'approach';
      f.stateTimer = 0;
    }
    return false;
  }

  // Player-controlled Fists Combo Strike
  if (f.state === 'attack_strike') {
    const moveIdx = clamp(f.fistComboStep || 0, 0, FISTS_SPEC.moves.length - 1);
    const move = FISTS_SPEC.moves[moveIdx];
    f.fistHand = move.hand;
    f.fistMoveName = move.name;
    f.actionLabel = move.label;

    // Allow responsive drift movement during punches
    const moveF = clamp(inp.moveForward || 0, -1, 1);
    const moveR = clamp(inp.moveRight || 0, -1, 1);
    let wishX = fwdX * moveF + screenRightX * moveR;
    let wishZ = fwdZ * moveF + screenRightZ * moveR;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }
    f.vx += (wishX * 3.8 - f.vx) * clamp(dt * 9, 0, 1);
    f.vz += (wishZ * 3.8 - f.vz) * clamp(dt * 9, 0, 1);

    if (f.stateTimer >= move.windup && f.strikeCooldown <= 0) {
      f.strikeCooldown = move.cooldown;
      const target = findPlayerMeleeTarget(match, f, FISTS_SPEC.range + 0.45, 0.15);
      if (target) {
        const dx = target.x - f.x;
        const dz = target.z - f.z;
        const bl = Math.hypot(dx, dz) || 1;
        const bx = dx / bl;
        const bz = dz / bl;
        const enraged = f.rage >= 50;
        const heavy = move.heavy || enraged;
        const dmg = move.damage + (enraged ? 3.5 : 0);
        f.fistHitsLanded++;
        match.stats.totalFistHits++;
        applyDamage(match, target, f, dmg, events, `Fists - ${move.name}`, 'fists');

        if (f.burnTimer > 0.3 && target.wetTimer <= 0.2 && target.state !== 'ko') {
          const wasBurning = target.burnTimer > 0;
          target.burnTimer = Math.max(target.burnTimer, 3.2);
          target._fireBurnSourceId = f.id;
          if (!wasBurning) {
            events.push({ type: 'fire_ignite', fighterId: target.id, x: target.x, y: target.y + 0.9, z: target.z });
          }
        }

        if (target.state !== 'ko') {
          if (move.launch || (enraged && moveIdx >= 2)) {
            f.rage = Math.max(0, f.rage - 30);
            launchFighter(target, f, bx * move.knockback, move.loft, bz * move.knockback, 1.12, match, events);
            setCommentary(match, events, `🥊 ${f.name} floored ${target.name} with a ${move.name}!`, f.id, 'strike');
          } else {
            target.vx += bx * move.knockback;
            target.vz += bz * move.knockback;
            target.vy = Math.max(target.vy, move.loft);
            target.grounded = false;
            target.stunTimer = Math.max(target.stunTimer, heavy ? 0.26 : 0.16);
            if (moveIdx === 2) {
              setCommentary(match, events, `🥊 ${f.name} rocked ${target.name} with a ${move.name}!`, f.id, 'strike');
            }
          }
        }

        events.push({
          type: 'strike_hit',
          attackerId: f.id,
          targetId: target.id,
          weaponType: 'fists',
          moveName: move.name,
          hand: move.hand,
          comboStep: moveIdx,
          heavy,
          launch: Boolean(move.launch),
          damage: dmg,
          x: (f.x + target.x) * 0.5,
          y: f.y + 1.15,
          z: (f.z + target.z) * 0.5,
          dirX: bx,
          dirZ: bz
        });

        f.fistComboStep = (moveIdx + 1) % FISTS_SPEC.moves.length;
        f.fistComboTimer = 1.85;
      } else {
        f.fistComboStep = (moveIdx + 1) % FISTS_SPEC.moves.length;
        f.fistComboTimer = 0.85;
      }
      f.state = 'approach';
      f.stateTimer = 0;
    }
    return false;
  }

  // Currently driving a Barangay Jeepney or Tricycle!
  if (f.vehicleId != null && Array.isArray(match.vehicles)) {
    const v = match.vehicles.find((vh) => vh.id === f.vehicleId);
    if (!v || v.destroyed || interactPressed) {
      if (v) {
        v.driverId = null;
        // Step out cleanly to the side; vehicle keeps rolling (ghost-riding!)
        f.x = clamp(v.x + Math.cos(v.yaw) * 1.9, ARENA_BOUNDS.minX + 1, ARENA_BOUNDS.maxX - 1);
        f.z = clamp(v.z - Math.sin(v.yaw) * 1.9, ARENA_BOUNDS.minZ + 1, ARENA_BOUNDS.maxZ - 1);
        f.y = typeof env.getGroundY === 'function' ? env.getGroundY(f.x, v.y + 0.8, f.z) : v.y;
      }
      f.vehicleId = null;
      f.state = 'approach';
      f.stateTimer = 0;
      return false;
    }

    stepVehicle(v, dt, {
      throttle: inp.moveForward || 0,
      steer: -(inp.moveRight || 0),
      handbrake: Boolean(inp.jump)
    }, {
      getGroundY: env.getGroundY,
      getWaterAt: env.getWaterAt,
      bounds: ARENA_BOUNDS,
      gravity: GRAVITY
    });
    f.x = v.x;
    f.y = v.y + 0.35;
    f.z = v.z;
    f.yaw = v.yaw;
    f.vx = v.vx;
    f.vz = v.vz;
    f.vy = v.vy;
    f.grounded = v.grounded;
    f.state = 'driving';
    f.firingWeapon = false;
    f.aimingLaser = false;
    f.actionLabel = `${v.icon} ${Math.round(v.speed * 3.6)} KM/H`;
    return true;
  }

  // Recover smoothly back to active player locomotion
  if (f.state === 'recover') {
    f.tumbleX *= Math.exp(-12 * dt);
    f.tumbleZ *= Math.exp(-12 * dt);
    if (f.stateTimer >= 0.18) {
      f.state = 'approach';
      f.stateTimer = 0;
      f.tumbleX = 0;
      f.tumbleZ = 0;
    }
  }

  // Player-controlled Dynamic Vault / Mantle arc (skips normal gravity & obstacle push-out)
  if (f.state === 'vaulting') {
    stepFighterVault(f, dt);
    return true;
  }

  // Player-controlled smooth doorway enter/exit walk (while 3D hinged door swings open/shut)
  if (f.state === 'door_traverse') {
    stepFighterDoorTraverse(f, dt);
    return true;
  }

  // Normal Player Locomotion (WASD + Sprint + Crouch + Slope Slide + Vault/Mantle + Jump)
  const moveF = clamp(inp.moveForward || 0, -1, 1);
  const moveR = clamp(inp.moveRight || 0, -1, 1);
  let wishX = fwdX * moveF + screenRightX * moveR;
  let wishZ = fwdZ * moveF + screenRightZ * moveR;
  const wishLen = Math.hypot(wishX, wishZ);
  if (wishLen > 1) {
    wishX /= wishLen;
    wishZ /= wishLen;
  }

  const prevHorizSpd = Math.hypot(f.vx, f.vz);
  // Trigger Apex-style Momentum Slide when pressing Crouch while moving fast/sprinting on ground
  if (
    f.state !== 'sliding' &&
    Boolean(inp.crouch) &&
    f.grounded &&
    !f.heldProp &&
    !f.swimming &&
    f.slideCooldown <= 0 &&
    prevHorizSpd >= 5.2
  ) {
    const sdx = wishLen > 0.15 ? wishX : f.vx;
    const sdz = wishLen > 0.15 ? wishZ : f.vz;
    tryStartSlide(f, sdx, sdz, prevHorizSpd, events);
  }

  if (f.state === 'sliding') {
    stepFighterSlide(f, dt, env, { crouchHeld: Boolean(inp.crouch), jumpPressed });
  } else {
    f.crouching = Boolean(inp.crouch) && f.grounded && !f.heldProp;
    const sprinting = Boolean(inp.sprint) && wishLen > 0.15 && !f.crouching && !f.heldProp && f.stamina > 4;
    if (sprinting) {
      f.stamina = Math.max(0, f.stamina - 22.0 * dt);
    }
    const baseSpeed = f.swimming
      ? 4.2
      : (f.crouching
        ? 3.7
        : (f.heldProp ? 5.2 : (sprinting ? 9.1 : 6.9)));
    const accel = f.swimming ? 8.5 : (f.grounded ? 14.5 : 5.5);
    f.vx += (wishX * baseSpeed - f.vx) * clamp(dt * accel, 0, 1);
    f.vz += (wishZ * baseSpeed - f.vz) * clamp(dt * accel, 0, 1);
    const horizSpd = Math.hypot(f.vx, f.vz);
    if (f.swimming) {
      f.animPhase += dt * (4.6 + horizSpd * 1.8);
      if (jumpPressed) {
        f.vy = Math.max(f.vy, 5.8);
        f.grounded = false;
      }
      f.state = 'swimming';
      f.firingWeapon = false;
      f.aimingLaser = false;
      f.actionLabel = '🏊 SWIMMING';
      return false;
    }
    if (horizSpd > 0.15) {
      f.animPhase += dt * (horizSpd * 2.1);
    }

    // Player Jump OR Dynamic Vault/Mantle onto nearby cover, walls, or Jeepneys!
    if (jumpPressed && !f.crouching) {
      const vDirX = wishLen > 0.15 ? wishX : fwdX;
      const vDirZ = wishLen > 0.15 ? wishZ : fwdZ;
      if (!f.heldProp && f.vaultCooldown <= 0 && tryStartVault(f, vDirX, vDirZ, env, match, events)) {
        return true;
      }
      if (f.grounded) {
        f.vy = 8.4;
        f.grounded = false;
      }
    }
  }

  // Carrying an environmental prop -> hurl it on Fire or Interact!
  if (f.heldProp) {
    f.state = 'carrying_prop';
    f.actionLabel = `🎮 HURL ${f.heldProp.name || 'PROP'}`;
    if ((firePressed || inp.fire || (interactPressed && f.stateTimer > 0.14))) {
      const hp = f.heldProp;
      const { sdx, sdy, sdz } = computeAim();
      const startX = f.x + fwdX * 0.65;
      const startY = f.y + 1.92;
      const startZ = f.z + fwdZ * 0.65;
      const throwSpd = 18.0;
      const pvx = sdx * throwSpd;
      const pvz = sdz * throwSpd;
      const pvy = clamp(sdy * throwSpd + 3.6, 1.8, 14.0);

      match.projectiles.push({
        id: match.nextProjectileId++,
        kind: 'prop',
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
        vy: pvy,
        vz: pvz,
        spinAngle: 0,
        spinSpeed: 11.5,
        age: 0
      });

      f.propsThrown++;
      match.stats.totalPropThrows++;
      f.heldProp = null;
      f.actionCooldown = 0.25;
      f.state = 'approach';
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
        vy: pvy,
        vz: pvz,
        ref: hp.ref
      });
      setCommentary(match, events, `🪨 ${f.name} hurled ${hp.name}!`, f.id, 'prop');
    }
    return false;
  }

  // Drop current weapon on [Q]
  if (dropPressed && f.weapon) {
    dropFighterWeapon(match, f, events, 1.0);
    f.weaponPickupCooldown = 0.65;
    f.weaponFireTimer = 0;
  }

  // Auto-pickup ground weapon when walking over one unarmed
  if (!f.weapon && f.weaponPickupCooldown <= 0) {
    const nearby = findNearbyPlayerInteractable(match, f, env, 1.55);
    if (nearby && nearby.kind === 'weapon') {
      equipGroundWeapon(match, f, nearby.weapon, events);
    }
  }

  // Explicit [E] Interact: Enter vehicle, swap weapon, OR grab nearby throwable prop
  if (interactPressed) {
    const nearby = findNearbyPlayerInteractable(match, f, env, 2.35);
    if (nearby && nearby.kind === 'vehicle') {
      const vh = nearby.vehicle;
      vh.driverId = f.id;
      vh.lastDriverId = f.id;
      f.vehicleId = vh.id;
      f.state = 'driving';
      f.stateTimer = 0;
      f.firingWeapon = false;
      f.aimingLaser = false;
      f.heldProp = null;
      f.actionLabel = `${vh.icon} DRIVING`;
      setCommentary(match, events, `${vh.icon} ${f.name} hopped into the ${vh.name}!`, f.id, 'env');
      return true;
    } else if (nearby && nearby.kind === 'weapon') {
      if (f.weapon) {
        dropFighterWeapon(match, f, events, 0.85);
      }
      equipGroundWeapon(match, f, nearby.weapon, events);
    } else if (nearby && nearby.kind === 'prop') {
      const p = nearby.prop;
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
      f.state = 'carrying_prop';
      f.stateTimer = 0;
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
      return false;
    } else if (nearby && (nearby.kind === 'house_enter' || nearby.kind === 'house_exit')) {
      startHouseDoorTraverse(f, nearby, env, events);
      return true;
    }
  }

  // Grapple & Throw / Shoulder Ram on [RMB] or [G]
  if ((grapplePressed || inp.grapple) && f.throwCooldown <= 0 && f.actionCooldown <= 0) {
    const grabTarget = findPlayerMeleeTarget(match, f, 2.25, 0.15);
    if (
      grabTarget &&
      f.stamina >= 15 &&
      grabTarget.state !== 'airborne' &&
      grabTarget.state !== 'grabbed' &&
      grabTarget.state !== 'grappling'
    ) {
      f.stamina -= 15;
      f.state = 'grappling';
      f.stateTimer = 0;
      f.grapplingTarget = grabTarget.id;
      f.plannedThrow = null;
      if (grabTarget.weapon) dropFighterWeapon(match, grabTarget, events, 0.85);
      grabTarget.state = 'grabbed';
      grabTarget.stateTimer = 0;
      grabTarget.grabbedBy = f.id;
      grabTarget.heldProp = null;
      grabTarget.targetWeapon = null;
      grabTarget.firingWeapon = false;
      grabTarget.aimingLaser = false;
      events.push({ type: 'grapple_start', attackerId: f.id, targetId: grabTarget.id, x: f.x, y: f.y + 1.1, z: f.z });
      return false;
    } else if (f.stamina >= 18 && f.grounded) {
      f.stamina -= 18;
      f.throwCooldown = 1.05;
      f.state = 'dash';
      f.stateTimer = 0;
      f.vx = fwdX * 12.2;
      f.vz = fwdZ * 12.2;
      f.vy = Math.max(f.vy, 2.0);
      f.grounded = false;
      return false;
    }
  }

  // Decay brief visual firing stance timer for hitscan/projectile shots
  f.weaponFireTimer = Math.max(0, (f.weaponFireTimer || 0) - dt);

  // Primary Attack / Fire on [LMB] or [F]
  const w = f.weapon;
  if (w && w.ammo > 0) {
    const spec = WEAPON_SPECS[w.type];
    const { nx, ny, nz, sdx, sdy, sdz } = computeAim();
    f.weaponNozzleX = nx;
    f.weaponNozzleY = ny;
    f.weaponNozzleZ = nz;

    // Show live sniper laser sight while holding sniper rifle
    if (spec.kind === 'hitscan' && spec.hasLaserSight) {
      const rayPreview = computeWeaponRayEnd(nx, ny, nz, sdx, sdy, sdz, spec.range, env);
      f.weaponAimX = nx + sdx * rayPreview.dist;
      f.weaponAimY = ny + sdy * rayPreview.dist;
      f.weaponAimZ = nz + sdz * rayPreview.dist;
      f.aimingLaser = true;
    }

    // Keep any Gravity Gun pulled object hovering in the tractor beam in front of the nozzle
    if (spec.kind === 'gravity' && f.gravityHeld) {
      updateGravityHeld(f, nx, ny, nz, sdx, sdy, sdz, dt);
      f.firingWeapon = true;
    }

    const wantFire = Boolean(inp.fire || firePressed);
    const wantGravityPull = spec.kind === 'gravity' && Boolean(inp.grapple || grapplePressed);
    if (wantFire || wantGravityPull) {
      f.spawnProtection = 0;
      if (spec.kind === 'stream') {
        stepStreamWeaponFire(match, f, w, spec, nx, ny, nz, sdx, sdy, sdz, dt, env, events);
      } else if (spec.kind === 'hitscan') {
        if (f.weaponCooldown <= 0) {
          fireHitscanWeapon(match, f, nearestOpp, w, spec, nx, ny, nz, sdx, sdy, sdz, env, events);
          f.weaponCooldown = spec.fireInterval ?? 0.28;
          f.weaponFireTimer = 0.11;
          f.firingWeapon = true;
          if (w.ammo <= 0) {
            const emptyName = w.name;
            dropFighterWeapon(match, f, events, 0.75);
            setCommentary(match, events, `💨 ${f.name}'s ${emptyName} is out of ammo!`, f.id, 'weapon');
          }
        }
      } else if (spec.kind === 'gravity') {
        if (!f.gravityHeld) {
          if (f.weaponCooldown <= 0) {
            const prop = findBestGravityProp(f, env, spec.pullRange ?? 13.5, { x: sdx, z: sdz });
            if (prop) {
              pullGravityProp(match, f, prop, events);
              updateGravityHeld(f, nx, ny, nz, sdx, sdy, sdz, dt);
              f.firingWeapon = true;
              f.weaponCooldown = 0.22;
            }
          }
        } else if (wantFire && f.gravityHeld.pullProgress >= 0.45 && f.weaponCooldown <= 0) {
          launchGravityProp(match, f, nearestOpp, w, spec, nx, ny, nz, sdx, sdy, sdz, events);
          f.weaponCooldown = spec.fireCooldown ?? 0.92;
          f.weaponFireTimer = 0.18;
          f.firingWeapon = true;
          if (w.ammo <= 0) {
            const emptyName = w.name;
            dropFighterWeapon(match, f, events, 0.75);
            setCommentary(match, events, `💨 ${f.name}'s ${emptyName} ran out of charge!`, f.id, 'weapon');
          }
        }
      } else {
        // Projectile weapon: RPG or Frag Grenade
        if (f.weaponCooldown <= 0) {
          launchWeaponProjectile(match, f, null, w, spec, nx, ny, nz, sdx, sdy, sdz, events);
          f.weaponCooldown = (spec.fireCooldown ?? 1.2) * 0.85;
          f.weaponFireTimer = 0.16;
          f.firingWeapon = true;
          if (w.ammo <= 0) {
            const emptyName = w.name;
            dropFighterWeapon(match, f, events, 0.75);
            setCommentary(match, events, `💨 ${f.name} fired their last ${emptyName}!`, f.id, 'weapon');
          }
        }
      }
    } else {
      f._burstHitCounted = false;
      f.hydroPressureTime = Math.max(0, f.hydroPressureTime - dt * 0.8);
    }

    if (f.weaponFireTimer > 0 && f.weapon && f.weapon.ammo > 0) {
      f.firingWeapon = true;
    }

    f.actionLabel = f.state === 'sliding'
      ? (f.firingWeapon ? `⚡ SLIDE ${spec.shortName}` : '⚡ SLIDING')
      : (f.crouching ? `🎮 🛡️ CROUCH` : `🎮 ${spec.icon} ${spec.shortName}`);
  } else {
    if (w && w.ammo <= 0) {
      dropFighterWeapon(match, f, events, 0.7);
    }
    // Unarmed Fists Boxing Combo on [LMB] or [F]
    if ((inp.fire || firePressed) && f.strikeCooldown <= 0 && f.actionCooldown <= 0) {
      f.spawnProtection = 0;
      f.state = 'attack_strike';
      f.stateTimer = 0;
      const nextMove = FISTS_SPEC.moves[clamp(f.fistComboStep || 0, 0, FISTS_SPEC.moves.length - 1)];
      f.fistHand = nextMove.hand;
      f.fistMoveName = nextMove.name;
      f.actionLabel = nextMove.label;
      f.vx += fwdX * 2.2;
      f.vz += fwdZ * 2.2;
      return false;
    }
    f.actionLabel = f.state === 'sliding'
      ? '⚡ SLIDING'
      : (f.crouching ? '🎮 🛡️ CROUCH' : '🎮 🥊 FISTS');
  }

  return false;
}

/**
 * Advances the Deathmatch simulation by `dt` seconds and returns structured
 * gameplay, weapon, kill, and environmental events for rendering and audio.
 */
export function stepDeathmatch(match, rawDt, env = {}) {
  const events = [];
  if (!match || !match.active) return events;
  const dt = clamp(rawDt, 0.001, 0.05);

  // Step coasting/ghost-riding vehicles & handle vehicle ramming (fighters, LPG tanks, destructible cover)
  if (Array.isArray(match.vehicles)) {
    for (let vi = 0; vi < match.vehicles.length; vi++) {
      const v = match.vehicles[vi];
      if (!v || v.destroyed) continue;
      if (v.driverId == null && (v.speed > 0.05 || !v.grounded)) {
        stepVehicle(v, dt, null, {
          getGroundY: env.getGroundY,
          getWaterAt: env.getWaterAt,
          bounds: ARENA_BOUNDS,
          gravity: GRAVITY
        });
      }
      if (v.speed > 4.6) {
        const driver = v.driverId != null
          ? match.fighters[v.driverId]
          : (v.lastDriverId != null ? match.fighters[v.lastDriverId] : null);
        // 1. Ram rival fighters into Euphoria-lite active ragdolls!
        if (v.ramCooldown <= 0) {
          for (let fi = 0; fi < match.fighters.length; fi++) {
            const target = match.fighters[fi];
            if (!target || target.state === 'ko' || target.id === v.driverId) continue;
            const d = dist2D(v.x, v.z, target.x, target.z);
            if (d < Math.max(v.halfW, v.halfL) + 0.65 && Math.abs(v.y - target.y) < 1.8) {
              const dmg = clamp(v.speed * 3.1 * v.ramMass, 22, 72);
              applyDamage(match, target, driver, dmg, events, `${v.name} Ram`);
              if (target.state !== 'ko') {
                const dirX = v.vx / (v.speed || 1);
                const dirZ = v.vz / (v.speed || 1);
                launchFighter(target, driver, dirX * (v.speed * 0.95 + 4.5), 5.2 + v.speed * 0.18, dirZ * (v.speed * 0.95 + 4.5), 1.25, match, events);
              }
              events.push({
                type: 'strike_hit',
                attackerId: driver ? driver.id : null,
                targetId: target.id,
                weaponType: 'vehicle_ram',
                heavy: true,
                damage: dmg,
                x: target.x,
                y: target.y + 1.0,
                z: target.z
              });
              setCommentary(match, events, `${v.icon}💥 ${driver ? driver.name : 'A runaway ' + v.name} plowed into ${target.name}!`, driver?.id ?? null, 'strike');
              v.ramCooldown = 0.35;
              break;
            }
          }
        }
        // 2. Detonate LPG tanks on ram!
        if (Array.isArray(match.lpgTanks)) {
          for (let ti = 0; ti < match.lpgTanks.length; ti++) {
            const tank = match.lpgTanks[ti];
            if (!tank || !tank.active) continue;
            if (dist2D(v.x, v.z, tank.x, tank.z) < Math.max(v.halfW, v.halfL) + tank.radius + 0.3) {
              detonateLpgTank(match, tank, driver, env, events);
            }
          }
        }
        // 3. Smash through destructible cover obstacles at high speed!
        if (v.speed > 7.5 && Array.isArray(env.obstacles)) {
          for (let oi = 0; oi < env.obstacles.length; oi++) {
            const ob = env.obstacles[oi];
            if (!ob || ob.destroyed || ob.id === v.propId || ob.destructible === false) continue;
            if (dist2D(v.x, v.z, ob.x, ob.z) < Math.max(v.halfW, v.halfL) + Math.max(ob.w || 1, ob.d || 1) * 0.45) {
              events.push({
                type: 'town_damage',
                fighterId: driver ? driver.id : null,
                townObjectId: ob.id,
                name: ob.name || 'Cover',
                x: ob.x,
                y: v.y + 0.8,
                z: ob.z,
                dirX: v.vx / (v.speed || 1),
                dirY: 0.15,
                dirZ: v.vz / (v.speed || 1),
                damage: 0.95 * v.ramMass,
                reason: 'vehicle_ram',
                subtle: false
              });
              v.vx *= 0.68;
              v.vz *= 0.68;
              break;
            }
          }
        }
      }
    }
  }

  // Step Health Pickups (+45 HP + extinguish fire) & respawns
  if (Array.isArray(match.pickups)) {
    for (let pi = 0; pi < match.pickups.length; pi++) {
      const pk = match.pickups[pi];
      if (!pk) continue;
      if (!pk.active) {
        pk.respawnTimer = Math.max(0, pk.respawnTimer - dt);
        if (pk.respawnTimer <= 0) pk.active = true;
        continue;
      }
      for (let fi = 0; fi < match.fighters.length; fi++) {
        const f = match.fighters[fi];
        if (!f || f.state === 'ko' || (f.hp >= f.maxHp - 0.5 && f.burnTimer <= 0)) continue;
        if (dist2D(f.x, f.z, pk.x, pk.z) < 1.55 && Math.abs(f.y - pk.y) < 1.8) {
          const healed = Math.min(pk.heal, f.maxHp - f.hp);
          f.hp = Math.min(f.maxHp, f.hp + pk.heal);
          f.burnTimer = 0;
          pk.active = false;
          pk.respawnTimer = 18.0;
          events.push({
            type: 'pickup_heal',
            fighterId: f.id,
            label: pk.label,
            healed,
            x: pk.x,
            y: pk.y + 0.8,
            z: pk.z
          });
          setCommentary(match, events, `💚 ${f.name} grabbed ${pk.label} (+${Math.round(healed)} HP)!`, f.id, 'env');
          break;
        }
      }
    }
  }

  // Step LPG Tank respawns
  if (Array.isArray(match.lpgTanks)) {
    for (let ti = 0; ti < match.lpgTanks.length; ti++) {
      const tank = match.lpgTanks[ti];
      if (!tank || tank.active) continue;
      tank.respawnTimer = Math.max(0, tank.respawnTimer - dt);
      if (tank.respawnTimer <= 0) tank.active = true;
    }
  }
  match.elapsed += dt;
  match.commentaryAge += dt;

  // Match-over celebration & auto-restart countdown
  if (match.matchOver) {
    match.matchOver.timer += dt;
    stepProjectiles(match, dt, env, events);
    stepGroundWeapons(match, dt, env, events);
    for (let i = 0; i < match.fighters.length; i++) {
      const f = match.fighters[i];
      f.firingWeapon = false;
      f.aimingLaser = false;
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

  stepProjectiles(match, dt, env, events);
  stepGroundWeapons(match, dt, env, events);
  stepFireHazards(match, dt, env, events);

  // Step each fighter
  for (let i = 0; i < match.fighters.length; i++) {
    const f = match.fighters[i];
    f.firingWeapon = false;
    f.aimingLaser = false;
    f.stateTimer += dt;
    f.lastDamageAge += dt;
    f.hitFlash = Math.max(0, f.hitFlash - dt * 3.5);
    f.spawnProtection = Math.max(0, f.spawnProtection - dt);

    // Step standing Euphoria-lite upper-body hit-flinch spring
    if (Math.abs(f.flinchPitch || 0) > 1e-4 || Math.abs(f.flinchVelPitch || 0) > 1e-4 || Math.abs(f.flinchRoll || 0) > 1e-4 || Math.abs(f.flinchVelRoll || 0) > 1e-4) {
      const kSpring = 115.0;
      const kDamp = 13.5;
      f.flinchVelPitch = (f.flinchVelPitch || 0) + (-kSpring * (f.flinchPitch || 0) - kDamp * (f.flinchVelPitch || 0)) * dt;
      f.flinchVelRoll = (f.flinchVelRoll || 0) + (-kSpring * (f.flinchRoll || 0) - kDamp * (f.flinchVelRoll || 0)) * dt;
      f.flinchPitch = clamp((f.flinchPitch || 0) + f.flinchVelPitch * dt, -0.58, 0.58);
      f.flinchRoll = clamp((f.flinchRoll || 0) + f.flinchVelRoll * dt, -0.48, 0.48);
    }
    if (f.fistComboTimer > 0) {
      f.fistComboTimer = Math.max(0, f.fistComboTimer - dt);
      if (f.fistComboTimer <= 0) f.fistComboStep = 0;
    }
    f._flamerFirePoolCooldown = Math.max(0, (f._flamerFirePoolCooldown || 0) - dt);

    // Handle eliminated fighters waiting to respawn!
    if (f.state === 'ko') {
      f.respawnTimer = Math.max(0, f.respawnTimer - dt);
      f.actionLabel = `RESPAWN ${Math.ceil(f.respawnTimer)}s`;
      const groundY = typeof env.getGroundY === 'function' ? env.getGroundY(f.x, f.y + 0.5, f.z) : -0.18;
      if (f.ragdoll) {
        // Fade reflexive muscle bracing into limp ragdoll
        f.ragdoll.muscleStiffness = Math.max(0.02, f.ragdoll.muscleStiffness * Math.exp(-3.8 * dt));
        f.ragdoll.step(dt, {
          getGroundY: env.getGroundY,
          getWaterAt: env.getWaterAt,
          bounds: ARENA_BOUNDS
        });
        const pel = f.ragdoll.getPelvisPosition();
        f.x = clamp(pel.x, ARENA_BOUNDS.minX, ARENA_BOUNDS.maxX);
        f.y = Math.max(groundY, pel.y - 0.2);
        f.z = clamp(pel.z, ARENA_BOUNDS.minZ, ARENA_BOUNDS.maxZ);
        f.grounded = f.ragdoll.settled;
      } else if (!f.grounded || f.y > groundY + 0.02) {
        f.vy -= GRAVITY * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.z += f.vz * dt;
        f.tumbleX = (f.tumbleX || 0) + (f.koSpinX || 6.0) * dt;
        f.tumbleZ = (f.tumbleZ || 0) + (f.koSpinZ || 3.0) * dt;
        if (f.y <= groundY) {
          f.y = groundY;
          if (!f.koBounced && f.vy < -2.4) {
            f.vy = Math.abs(f.vy) * 0.34;
            f.vx *= 0.62;
            f.vz *= 0.62;
            f.koSpinX = (f.koSpinX || 0) * 0.5;
            f.koSpinZ = (f.koSpinZ || 0) * 0.5;
            f.koBounced = true;
          } else {
            f.vy = 0;
            f.vx *= 0.4;
            f.vz *= 0.4;
            f.grounded = true;
          }
        }
      } else {
        f.vx *= Math.exp(-8 * dt);
        f.vz *= Math.exp(-8 * dt);
        f.x += f.vx * dt;
        f.z += f.vz * dt;
      }
      f.x = clamp(f.x, ARENA_BOUNDS.minX, ARENA_BOUNDS.maxX);
      f.z = clamp(f.z, ARENA_BOUNDS.minZ, ARENA_BOUNDS.maxZ);

      if (f.respawnTimer <= 0 && !match.matchOver) {
        respawnFighter(match, f, env, events);
      }
      continue;
    }

    f.actionCooldown = Math.max(0, f.actionCooldown - dt);
    f.throwCooldown = Math.max(0, f.throwCooldown - dt);
    f.propCooldown = Math.max(0, f.propCooldown - dt);
    f.strikeCooldown = Math.max(0, f.strikeCooldown - dt);
    f.weaponCooldown = Math.max(0, f.weaponCooldown - dt);
    f.weaponPickupCooldown = Math.max(0, f.weaponPickupCooldown - dt);
    f.wallImpactCooldown = Math.max(0, f.wallImpactCooldown - dt);
    f.propImpactCooldown = Math.max(0, f.propImpactCooldown - dt);
    f.stunTimer = Math.max(0, f.stunTimer - dt);
    f.underFireTimer = Math.max(0, (f.underFireTimer || 0) - dt);
    f.recentDamageTaken = (f.recentDamageTaken || 0) * Math.exp(-0.9 * dt);

    // Barangay Sniper Watchtower perch & ladder climb: snipers climb the south access ladder
    // rung-by-rung onto the elevated crow's nest to scope targets, and tumble down if 2+ joints fail!
    const wtObj = env.townState?.byId?.get(WATCHTOWER_PERCH.id)
      ?? (Array.isArray(env.townObjects) ? env.townObjects.find((o) => o.id === WATCHTOWER_PERCH.id) : null)
      ?? null;
    const wtDeck = wtObj?.parts?.find((p) => p.partKey === 'upper_deck') ?? null;
    const wtIntact = wtObj
      ? (!wtObj.destroyed && !wtObj.upperDestroyed && !(wtDeck && (wtDeck.destroyed || wtDeck.collapsing)))
      : !env.watchtowerDestroyed;
    const distToTower = Math.hypot(f.x - WATCHTOWER_PERCH.x, f.z - WATCHTOWER_PERCH.z);
    if (f.climbingWatchtower) {
      if (!wtIntact || f.state === 'ko') {
        f.climbingWatchtower = false;
        f.grounded = false;
        if (f.state !== 'ko') {
          f.state = 'airborne';
          f.vy = -2.2;
          f.vx += (Math.random() - 0.5) * 3.2;
          f.vz += (Math.random() - 0.5) * 3.2;
          f.stunTimer = Math.max(f.stunTimer, 0.9);
          f.hp = Math.max(1, f.hp - 12);
          f.actionLabel = '💥 TOWER COLLAPSE!';
        }
      } else {
        // Climb smoothly up the south access ladder facing north toward the rungs
        f.x = WATCHTOWER_PERCH.x;
        f.z = WATCHTOWER_PERCH.z + 1.56;
        f.yaw = Math.PI;
        f.y = Math.min(WATCHTOWER_PERCH.y, f.y + 8.2 * dt);
        f.vx = 0;
        f.vy = 0;
        f.vz = 0;
        f.grounded = false;
        f.state = 'climbing_tower';
        f.animPhase = (f.animPhase || 0) + dt * 11.5;
        f.actionLabel = '🪜 CLIMBING';
        if (f.y >= WATCHTOWER_PERCH.y - 0.02) {
          f.climbingWatchtower = false;
          f.onWatchtower = true;
          f.x = WATCHTOWER_PERCH.x;
          f.z = WATCHTOWER_PERCH.z;
          f.y = WATCHTOWER_PERCH.y;
          f.grounded = true;
          f.state = 'approach';
          f.actionLabel = '🔭 WATCHTOWER';
        } else {
          continue;
        }
      }
    } else if (f.onWatchtower) {
      if (!wtIntact) {
        f.onWatchtower = false;
        f.grounded = false;
        f.state = 'airborne';
        f.stateTimer = 0;
        f.vy = -2.2;
        f.vx += (Math.random() - 0.5) * 3.2;
        f.vz += (Math.random() - 0.5) * 3.2;
        f.stunTimer = Math.max(f.stunTimer, 0.9);
        f.hp = Math.max(1, f.hp - 14);
        f.actionLabel = '💥 TOWER COLLAPSE!';
      } else if (distToTower > WATCHTOWER_PERCH.radius + 0.45) {
        f.onWatchtower = false;
        f.grounded = false;
      } else {
        f.y = WATCHTOWER_PERCH.y;
        f.vy = 0;
        f.grounded = true;
        if (f.weapon?.type === WEAPON_TYPES.SNIPER_RIFLE) {
          f.aimingLaser = true;
          f.actionLabel = '🔭 WATCHTOWER';
        }
      }
    } else if (wtIntact && distToTower < 3.4) {
      const wantsClimb = f.isPlayer
        ? Boolean(match.playerInput?.jump && distToTower < 2.5)
        : (f.weapon?.type === WEAPON_TYPES.SNIPER_RIFLE && f.stunTimer <= 0);
      if (wantsClimb) {
        f.climbingWatchtower = true;
        f.x = WATCHTOWER_PERCH.x;
        f.z = WATCHTOWER_PERCH.z + 1.56;
        f.yaw = Math.PI;
        f.y = Math.max(0.05, f.y + 8.2 * dt);
        f.vx = 0;
        f.vy = 0;
        f.vz = 0;
        f.grounded = false;
        f.state = 'climbing_tower';
        f.animPhase = (f.animPhase || 0) + dt * 11.5;
        f.actionLabel = '🪜 CLIMBING';
        continue;
      }
    }
    f.repositionCooldown = Math.max(0, (f.repositionCooldown || 0) - dt);
    f.slideCooldown = Math.max(0, (f.slideCooldown || 0) - dt);
    f.vaultCooldown = Math.max(0, (f.vaultCooldown || 0) - dt);
    f.doorCooldown = Math.max(0, (f.doorCooldown || 0) - dt);
    if (f.state !== 'door_traverse') {
      f.insideHouseIndex = (f.y ?? 0) <= 2.3 ? getHouseIndexAt(f.x, f.z, 0.12) : null;
    }
    f.inCover = false;
    f.crouching = f.state === 'sliding';
    f.stamina = Math.min(f.maxStamina, f.stamina + 14.5 * dt);

    stepFighterEnvironmentalForces(match, f, dt, env, events);
    if (f.state === 'ko' || match.matchOver) continue;

    const opp = chooseBestOpponent(f, match, env);
    f.targetFighterId = opp ? opp.id : null;

    if (f.isPlayer && match.playerFighterId === f.id) {
      const skipKinematics = stepPlayerFighter(match, f, opp, dt, env, events);
      if (skipKinematics) continue;
    } else if (f.state === 'vaulting') {
      stepFighterVault(f, dt);
      continue;
    } else if (f.state === 'door_traverse') {
      stepFighterDoorTraverse(f, dt);
      continue;
    } else if (f.state === 'sliding') {
      stepFighterSlide(f, dt, env, { crouchHeld: true, jumpPressed: false });
    } else {
      // AI House Door Interaction: open & enter houses for cover/chasing, or exit when target is outside / house is burning!
      if (f.grounded && f.doorCooldown <= 0 && !f.heldProp && !f.gravityHeld && !f.firingWeapon && f.vehicleId == null && f.state !== 'ko' && f.state !== 'grabbed' && f.state !== 'grappling') {
        const aiDoor = findNearbyHouseDoor(f, 2.2);
        if (aiDoor) {
          const maxDoorTriggerDist = aiDoor.kind === 'house_exit' ? 2.5 : 1.9;
          if (aiDoor.dist <= maxDoorTriggerDist) {
            const oppDistNow = opp ? dist2D(f.x, f.z, opp.x, opp.z) : 99;
            const wantEnter = aiDoor.kind === 'house_enter' && !f.inFire && (
              (opp && opp.insideHouseIndex === aiDoor.houseIndex) ||
              (f.underFireTimer > 0.4 && f.hp < 60 && oppDistNow > 6.5 && (!opp || opp.insideHouseIndex == null))
            );
            const wantExit = aiDoor.kind === 'house_exit' && (
              f.inFire ||
              f.burnTimer > 0.25 ||
              (opp && opp.insideHouseIndex !== aiDoor.houseIndex)
            );
            if (wantEnter || wantExit) {
              startHouseDoorTraverse(f, aiDoor, env, events);
              if (wantExit) f.doorCooldown = 2.1;
              continue;
            }
          }
        }
      }
    if (!opp) {
      f.vx *= Math.exp(-6 * dt);
      f.vz *= Math.exp(-6 * dt);
      f.actionLabel = 'SCANNING';
      continue;
    }

    const dx = opp.x - f.x;
    const dz = opp.z - f.z;
    const horizDist = Math.hypot(dx, dz) || 1e-4;
    const dirToOppX = dx / horizDist;
    const dirToOppZ = dz / horizDist;
    const yawToOpp = Math.atan2(dx, dz);

    // Line-of-sight & active gunfire threat awareness
    const losToOpp = hasLineOfSight(f.x, f.y + 1.24, f.z, opp.x, opp.y + 1.05, opp.z, env);
    if (
      losToOpp.clear &&
      opp.weapon &&
      opp.weapon.ammo > 0 &&
      (opp.firingWeapon || opp.state === 'firing_weapon' || opp.state === 'peek_fire' || horizDist <= (WEAPON_SPECS[opp.weapon.type]?.range ?? 16))
    ) {
      f.underFireTimer = Math.max(f.underFireTimer, opp.firingWeapon ? 1.4 : 0.65);
    }

    // Helper: checks if fighter's held weapon has a valid line of fire (never waste bullets into distant solid cover)
    const canWeaponEngageOpp = (weaponObj) => {
      if (!weaponObj || weaponObj.ammo <= 0) return false;
      const wSpec = WEAPON_SPECS[weaponObj.type];
      if (!wSpec) return false;
      if (weaponObj.type === WEAPON_TYPES.GRENADE) return true; // Can lob over low cover
      if (losToOpp.clear) return true;
      // RPG can intentionally breach a destructible wall or town cover shielding an opponent within blast radius!
      if (weaponObj.type === WEAPON_TYPES.RPG) {
        if (losToOpp.blockRef && !losToOpp.blockRef.destroyed) {
          const wallToOpp = dist2D(losToOpp.blockRef.x, losToOpp.blockRef.z, opp.x, opp.z);
          if (wallToOpp <= (wSpec.blastRadius ?? 4.6) + 0.6) return true;
        }
        if (losToOpp.obstacleRef && !losToOpp.obstacleRef.destroyed && losToOpp.obstacleRef.destructible !== false) {
          const ob = losToOpp.obstacleRef;
          const nearX = clamp(opp.x, ob.minX ?? (ob.x - (ob.w ?? 1) * 0.5), ob.maxX ?? (ob.x + (ob.w ?? 1) * 0.5));
          const nearZ = clamp(opp.z, ob.minZ ?? (ob.z - (ob.d ?? 1) * 0.5), ob.maxZ ?? (ob.z + (ob.d ?? 1) * 0.5));
          if (dist2D(nearX, nearZ, opp.x, opp.z) <= (wSpec.blastRadius ?? 4.6) + 0.4) return true;
        }
      }
      return false;
    };

    // State machine
    if (f.swimming) {
      // Submerged at waist depth: fighters must swim and cannot attack until reaching shallower ground!
      f.state = 'swimming';
      f.firingWeapon = false;
      f.aimingLaser = false;
      f.actionLabel = '🏊 SWIMMING';
      const goalX = opp ? opp.x : ARENA_CENTER.x;
      const goalZ = opp ? opp.z : ARENA_CENTER.z;
      const sdx = goalX - f.x;
      const sdz = goalZ - f.z;
      const sdist = Math.hypot(sdx, sdz) || 1;
      const swimSpd = 3.8;
      f.vx += ((sdx / sdist) * swimSpd - f.vx) * clamp(dt * 5.0, 0, 1);
      f.vz += ((sdz / sdist) * swimSpd - f.vz) * clamp(dt * 5.0, 0, 1);
      f.yaw = lerpAngle(f.yaw, Math.atan2(f.vx, f.vz), clamp(dt * 8, 0, 1));
      f.animPhase = (f.animPhase || 0) + dt * (4.6 + Math.hypot(f.vx, f.vz) * 1.8);
    } else if (f.state === 'grabbed') {
      const grappler = f.grabbedBy != null ? match.fighters[f.grabbedBy] : null;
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
    } else if (f.state === 'grappling') {
      const target = f.grapplingTarget != null ? match.fighters[f.grapplingTarget] : null;
      if (!target || target.state !== 'grabbed') {
        f.state = 'approach';
        f.stateTimer = 0;
        f.grapplingTarget = null;
        continue;
      }
      if (!f.plannedThrow) {
        f.plannedThrow = evaluateEnvironmentalThrowTarget(f, target, env);
      }
      const targetYaw = Math.atan2(f.plannedThrow.dirX, f.plannedThrow.dirZ);
      f.yaw = lerpAngle(f.yaw, targetYaw, dt * 9.5);
      f.vx *= Math.exp(-10 * dt);
      f.vz *= Math.exp(-10 * dt);
      f.actionLabel = f.plannedThrow.label;

      if (f.stateTimer >= 0.52) {
        const plan = f.plannedThrow;
        const speed = plan.launchSpeed;
        const vx = plan.dirX * speed;
        const vz = plan.dirZ * speed;
        const vy = plan.loftY;

        launchFighter(target, f, vx, vy, vz, 1.15, match, events);
        if (f.burnTimer > 0.5) {
          target.burnTimer = Math.max(target.burnTimer, 3.5);
        }
        applyDamage(match, target, f, 8.0, events, plan.label);

        f.throwsLanded++;
        match.stats.totalThrows++;
        f.grapplingTarget = null;
        f.plannedThrow = null;
        f.throwCooldown = 1.65;
        f.actionCooldown = 0.4;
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
        setCommentary(match, events, `🤼 ${f.name} hurled ${target.name} (${plan.label})!`, f.id, 'throw');
      }
    } else if (f.state === 'airborne') {
      f.tumbleX += f.tumbleVx * dt;
      f.tumbleZ += f.tumbleVz * dt;
      f.actionLabel = 'AIRBORNE';
    } else if (f.state === 'knockdown') {
      f.vx *= Math.exp(-7 * dt);
      f.vz *= Math.exp(-7 * dt);
      f.actionLabel = 'KNOCKDOWN';
      if (f.stateTimer >= 0.58) {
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
      if (f.stateTimer >= 0.30) {
        f.state = 'approach';
        f.stateTimer = 0;
        f.tumbleX = 0;
        f.tumbleZ = 0;
      }
    } else if (f.state === 'seek_cover') {
      const cs = f.coverSpot;
      const crossHouseCover = Boolean(
        cs && f.insideHouseIndex != null && getHouseIndexAt(cs.x, cs.z, 0.2) !== f.insideHouseIndex
      );
      if (!cs || crossHouseCover || f.inFire || horizDist < 2.3 || f.stateTimer > 3.6) {
        f.state = 'approach';
        f.stateTimer = 0;
        f.repositionCooldown = 1.4;
      } else {
        const cdx = cs.x - f.x;
        const cdz = cs.z - f.z;
        const cd = Math.hypot(cdx, cdz);
        f.crouching = true;
        f.actionLabel = '🛡️ TAKING COVER';
        if (cd < 0.48) {
          f.x = f.x + cdx * 0.45;
          f.z = f.z + cdz * 0.45;
          f.vx *= 0.2;
          f.vz *= 0.2;
          f.state = 'in_cover';
          f.stateTimer = 0;
          f.coverTimer = 0;
          f.inCover = true;
          f.crouching = true;
          if (f.lastCoverId !== cs.obstacleId || f.repositionCooldown <= 0) {
            f.coverUses = (f.coverUses || 0) + 1;
            if (match.stats) match.stats.totalCoverUses = (match.stats.totalCoverUses || 0) + 1;
          }
          f.lastCoverId = cs.obstacleId;
          f.repositionCooldown = 1.5;
          events.push({
            type: 'cover_enter',
            fighterId: f.id,
            obstacleId: cs.obstacleId,
            obstacleName: cs.obstacleName,
            coverType: cs.coverType,
            x: f.x,
            y: f.y,
            z: f.z
          });
        } else {
          const steer = computeObstacleAvoidanceSteering(f, cdx, cdz, env, match);
          const sprintSpd = 7.2;
          f.vx += (steer.x * sprintSpd - f.vx) * clamp(dt * 10.5, 0, 1);
          f.vz += (steer.z * sprintSpd - f.vz) * clamp(dt * 10.5, 0, 1);
          f.yaw = lerpAngle(f.yaw, Math.atan2(steer.x, steer.z), dt * 12);
          f.animPhase += dt * 13.0;
        }
      }
    } else if (f.state === 'in_cover') {
      const cs = f.coverSpot;
      f.inCover = true;
      f.crouching = true;
      f.coverTimer += dt;
      f.stamina = Math.min(f.maxStamina, f.stamina + 11.5 * dt); // Extra tactical breather in cover
      f.vx *= Math.exp(-11 * dt);
      f.vz *= Math.exp(-11 * dt);
      f.yaw = lerpAngle(f.yaw, yawToOpp, dt * 10);
      f.actionLabel = f.hp < 55 ? '🛡️ RECOVERING' : '🛡️ IN COVER';

      const stillProtected = isPositionInCoverFrom(f.x, f.y, f.z, opp, env, 0.72);
      const armed = Boolean(f.weapon && f.weapon.ammo > 0);
      const spec = armed ? WEAPON_SPECS[f.weapon.type] : null;
      const holdDuration = f.hp < 52 ? 0.85 : (f.underFireTimer > 1.2 ? 0.55 : 0.36);

      if (match.meleeOnly || f.inFire || horizDist < 2.6) {
        // Enemy closed to melee, pure melee mode, or fire broke out here -> leave cover immediately
        f.inCover = false;
        f.crouching = false;
        f.state = 'approach';
        f.stateTimer = 0;
        f.repositionCooldown = 1.4;
      } else if (!stillProtected && f.coverTimer > 0.22) {
        // Enemy flanked our cover! Rotate to a DIFFERENT sheltered cover or counter-engage
        const altCover = findBestCoverSpot(f, opp, match.fighters, env, { maxSearchRadius: 13.0, match });
        if (altCover && altCover.dist > 1.5 && altCover.obstacleId !== cs?.obstacleId && (f.hp < 65 || !armed || f.weaponCooldown > 0.15)) {
          f.coverSpot = altCover;
          f.state = 'seek_cover';
          f.stateTimer = 0;
        } else {
          f.inCover = false;
          f.crouching = false;
          f.state = 'approach';
          f.stateTimer = 0;
          f.repositionCooldown = 1.8;
        }
      } else if (armed && spec && f.weaponCooldown <= 0 && f.coverTimer >= holdDuration) {
        const safeMin = spec.kind === 'projectile' ? (spec.minRange ?? 3.6) : 0.5;
        if (horizDist <= spec.range + 0.8 && horizDist >= safeMin && cs) {
          // Peek out from cover corner (or pop up over low cover) to fire a tactical burst!
          f.state = 'peek_fire';
          f.stateTimer = 0;
          f.peekTimer = 0;
          f.weaponFireTimer = 0;
          f.weaponShotTimer = 0;
          f.weaponBurstShotsFired = 0;
          f.hydroPressureTime = 0;
          f._burstHitCounted = false;
          f.peekDirSign = cs.peekSign || 1;
          f.inCover = false;
          f.crouching = false;
          f.actionLabel = `${spec.icon} PEEK FIRE`;
        } else if (f.coverTimer >= 0.75) {
          // Enemy is outside weapon range -> bound forward to closer cover or flank!
          const nextCover = findBestCoverSpot(f, opp, match.fighters, env, {
            maxSearchRadius: 18.0,
            match,
            goalX: opp.x,
            goalZ: opp.z
          });
          if (nextCover && nextCover.obstacleId !== cs?.obstacleId && nextCover.threatDist < horizDist - 2.0 && nextCover.dist > 1.8) {
            f.coverSpot = nextCover;
            f.state = 'seek_cover';
            f.stateTimer = 0;
          } else {
            f.inCover = false;
            f.crouching = false;
            f.state = 'approach';
            f.stateTimer = 0;
            f.repositionCooldown = 2.0;
          }
        }
      } else if (!armed && f.coverTimer >= holdDuration) {
        // Unarmed in cover: grab a nearby ground weapon OR bound cover-to-cover to flank!
        const weaponChoice = f.weaponPickupCooldown <= 0 ? chooseBestGroundWeapon(f, opp, match, env) : null;
        if (weaponChoice && weaponChoice.score > 16 && weaponChoice.dist < 22.0) {
          const wSpec = WEAPON_SPECS[weaponChoice.weapon.type];
          f.targetWeapon = weaponChoice.weapon;
          f.inCover = false;
          f.crouching = false;
          f.state = 'pickup_weapon';
          f.stateTimer = 0;
          f.repositionCooldown = 1.6;
          f.actionLabel = `GRAB ${wSpec?.shortName || 'WEAPON'}`;
        } else if (f.coverTimer >= 1.1) {
          const flankCover = findBestCoverSpot(f, opp, match.fighters, env, {
            maxSearchRadius: 16.0,
            match,
            goalX: opp.x,
            goalZ: opp.z
          });
          if (flankCover && flankCover.obstacleId !== cs?.obstacleId && flankCover.dist > 1.8) {
            f.coverSpot = flankCover;
            f.state = 'seek_cover';
            f.stateTimer = 0;
          } else {
            f.inCover = false;
            f.crouching = false;
            f.state = 'approach';
            f.stateTimer = 0;
            f.repositionCooldown = 2.0;
          }
        }
      } else if (f.coverTimer >= 1.8) {
        // Never camp indefinitely — flank cleanly!
        f.inCover = false;
        f.crouching = false;
        f.state = 'approach';
        f.stateTimer = 0;
        f.repositionCooldown = 2.0;
      }
    } else if (f.state === 'peek_fire') {
      const w = f.weapon;
      const cs = f.coverSpot;
      f.peekTimer += dt;
      if (!w || w.ammo <= 0 || !cs || opp.state === 'ko' || f.inFire || horizDist < 2.2) {
        if (w && w.ammo <= 0) {
          const emptyName = w.name;
          dropFighterWeapon(match, f, events, 0.75);
          setCommentary(match, events, `💨 ${f.name}'s ${emptyName} ran dry!`, f.id, 'weapon');
        }
        f.firingWeapon = false;
        f.aimingLaser = false;
        f.state = 'approach';
        f.stateTimer = 0;
      } else {
        const spec = WEAPON_SPECS[w.type];
        f.spawnProtection = 0;
        f.yaw = lerpAngle(f.yaw, yawToOpp, dt * 14);
        f.actionLabel = `${spec.icon} PEEK FIRE`;

        // Step smoothly to corner peek coordinate (or stand upright behind low cover)
        const pdx = cs.peekX - f.x;
        const pdz = cs.peekZ - f.z;
        const pd = Math.hypot(pdx, pdz);
        if (pd > 0.22) {
          const stepSpd = clamp(pd * 5.6, 2.2, 6.2);
          f.vx += ((pdx / pd) * stepSpd - f.vx) * clamp(dt * 11, 0, 1);
          f.vz += ((pdz / pd) * stepSpd - f.vz) * clamp(dt * 11, 0, 1);
          f.animPhase += dt * 7.5;
        } else {
          f.vx *= Math.exp(-10 * dt);
          f.vz *= Math.exp(-10 * dt);
        }

        const fwdX = Math.sin(f.yaw);
        const fwdZ = Math.cos(f.yaw);
        const rightX = Math.cos(f.yaw);
        const rightZ = -Math.sin(f.yaw);
        const nx = f.x + fwdX * 0.74 + rightX * 0.22;
        const ny = f.y + (cs.coverType === 'low' ? 1.38 : 1.24);
        const nz = f.z + fwdZ * 0.74 + rightZ * 0.22;

        const aimDx = opp.x - nx;
        const aimDy = (opp.y + 0.96) - ny;
        const aimDz = opp.z - nz;
        const aimLen = Math.hypot(aimDx, aimDy, aimDz) || 1;
        const sdx = aimDx / aimLen;
        const sdy = clamp(aimDy / aimLen, -0.45, 0.45);
        const sdz = aimDz / aimLen;
        const slen = Math.hypot(sdx, sdy, sdz) || 1;
        const ndx = sdx / slen;
        const ndy = sdy / slen;
        const ndz = sdz / slen;

        f.weaponNozzleX = nx;
        f.weaponNozzleY = ny;
        f.weaponNozzleZ = nz;

        const peekLos = hasLineOfSight(nx, ny, nz, opp.x, opp.y + 0.96, opp.z, env);
        const readyToShoot = (pd < 0.75 || f.peekTimer >= 0.26) && (peekLos.clear || w.type === WEAPON_TYPES.GRENADE);

        // If enemy also ducked out of sight behind another building -> flank around to break the stalemate!
        if (!readyToShoot && f.peekTimer >= 0.48 && !peekLos.clear) {
          f.firingWeapon = false;
          f.aimingLaser = false;
          f.state = 'approach';
          f.stateTimer = 0;
          f.repositionCooldown = 2.2;
        } else {
          let finishedPeek = false;
          if (readyToShoot) {
            f.weaponFireTimer += dt;
            f.firingWeapon = true;
            f.weaponAimX = opp.x;
            f.weaponAimY = opp.y + 0.96;
            f.weaponAimZ = opp.z;

            if (spec.kind === 'hitscan') {
              f.aimingLaser = Boolean(spec.hasLaserSight);
              const aimDelay = (spec.aimDelay ?? 0.08) * 0.85;
              if (f.weaponFireTimer >= aimDelay) {
                f.weaponShotTimer -= dt;
                if (f.weaponShotTimer <= 0 && w.ammo > 0) {
                  fireHitscanWeapon(match, f, opp, w, spec, nx, ny, nz, ndx, ndy, ndz, env, events);
                  f.weaponBurstShotsFired++;
                  f.peekShotsFired = (f.peekShotsFired || 0) + 1;
                  if (match.stats) match.stats.totalPeekShots = (match.stats.totalPeekShots || 0) + 1;
                  f.weaponShotTimer = spec.fireInterval ?? 0.24;
                }
              }
              const maxPeekBurst = Math.min(spec.burstShots ?? 1, 4);
              if (w.ammo <= 0 || f.weaponBurstShotsFired >= maxPeekBurst) {
                finishedPeek = true;
              }
            } else if (spec.kind === 'projectile') {
              if (f.weaponFireTimer >= (spec.aimDelay ?? 0.2) * 0.85) {
                launchWeaponProjectile(match, f, opp, w, spec, nx, ny, nz, ndx, ndy, ndz, events);
                f.peekShotsFired = (f.peekShotsFired || 0) + 1;
                if (match.stats) match.stats.totalPeekShots = (match.stats.totalPeekShots || 0) + 1;
                finishedPeek = true;
              }
            } else {
              // Short controlled stream peek (flamethrower / watergun)
              w.ammo = Math.max(0, w.ammo - spec.drainRate * dt);
              const rayRes = computeWeaponRayEnd(nx, ny, nz, ndx, ndy, ndz, spec.range, env);
              const endX = nx + ndx * rayRes.dist;
              const endY = ny + ndy * rayRes.dist;
              const endZ = nz + ndz * rayRes.dist;
              f.weaponAimX = endX;
              f.weaponAimY = endY;
              f.weaponAimZ = endZ;
              if (!f._burstHitCounted) {
                f._burstHitCounted = true;
                f.peekShotsFired = (f.peekShotsFired || 0) + 1;
                if (match.stats) match.stats.totalPeekShots = (match.stats.totalPeekShots || 0) + 1;
              }
              events.push({
                type: 'weapon_stream',
                fighterId: f.id,
                targetId: null,
                weaponId: w.id,
                weaponType: w.type,
                x: nx,
                y: ny,
                z: nz,
                endX,
                endY,
                endZ,
                dirX: ndx,
                dirY: ndy,
                dirZ: ndz,
                hitFighter: false,
                hitWall: rayRes.hitWall,
                dt
              });
              if (w.ammo <= 0 || f.weaponFireTimer >= 0.75) {
                finishedPeek = true;
              }
            }
          }

          // Duck back behind cover once burst finishes, under heavy return fire, or peek window expires!
          if (finishedPeek || (f.recentDamageTaken >= 14 && f.peekTimer > 0.32) || f.peekTimer >= 1.4) {
            if (w.ammo <= 0) {
              const emptyName = w.name;
              dropFighterWeapon(match, f, events, 0.75);
              setCommentary(match, events, `💨 ${f.name}'s ${emptyName} ran dry!`, f.id, 'weapon');
            }
            f.weaponCooldown = spec.fireCooldown;
            f.weaponFireTimer = 0;
            f.weaponShotTimer = 0;
            f.weaponBurstShotsFired = 0;
            f.firingWeapon = false;
            f.aimingLaser = false;
            // Retreat back behind the cover spot!
            f.state = 'seek_cover';
            f.stateTimer = 0;
          }
        }
      }
    } else if (f.state === 'pickup_weapon') {
      const w = f.targetWeapon;
      const closeEnoughToBrawl = horizDist < 2.0 && !(f.burnTimer > 0.5 && w?.type === WEAPON_TYPES.WATERGUN);
      if (!w || w.heldBy != null || w.ammo <= 0 || f.weapon || f.stateTimer > 8.5 || closeEnoughToBrawl) {
        f.targetWeapon = null;
        f.state = 'approach';
        f.stateTimer = 0;
      } else {
        const wdx = w.x - f.x;
        const wdz = w.z - f.z;
        const wd = Math.hypot(wdx, wdz) || 1e-4;
        const spec = WEAPON_SPECS[w.type];
        f.actionLabel = `GRAB ${spec?.shortName || 'WEAPON'}`;
        if (wd < 1.28 && Math.abs((w.y ?? f.y) - f.y) < 1.8) {
          w.heldBy = f.id;
          w.grounded = false;
          w.vx = 0;
          w.vy = 0;
          w.vz = 0;
          f.weapon = w;
          f.targetWeapon = null;
          f.weaponCooldown = 0.14;
          f.state = 'approach';
          f.stateTimer = 0;
          f.vx *= 0.4;
          f.vz *= 0.4;
          match.stats.totalWeaponPickups++;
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
            setCommentary(match, events, `💦 ${f.name} grabbed the Watergun and doused the flames!`, f.id, 'weapon');
          } else {
            setCommentary(match, events, `${spec?.icon || '🔫'} ${f.name} picked up the ${w.name}!`, f.id, 'weapon');
          }
        } else if (f.recentDamageTaken >= 16 && wd > 4.5 && losToOpp.clear) {
          // Under heavy fire while running for a distant weapon -> duck into nearby cover first!
          const emergencyCover = findBestCoverSpot(f, opp, match.fighters, env, {
            maxSearchRadius: 12.0,
            match,
            goalX: w.x,
            goalZ: w.z
          });
          if (emergencyCover) {
            f.targetWeapon = null;
            f.coverSpot = emergencyCover;
            f.state = 'seek_cover';
            f.stateTimer = 0;
          } else {
            const steer = computeObstacleAvoidanceSteering(f, wdx, wdz, env, match);
            const runSpd = 7.4;
            f.vx += (steer.x * runSpd - f.vx) * clamp(dt * 9.5, 0, 1);
            f.vz += (steer.z * runSpd - f.vz) * clamp(dt * 9.5, 0, 1);
            f.yaw = lerpAngle(f.yaw, Math.atan2(steer.x, steer.z), dt * 12);
            f.animPhase += dt * 13.5;
          }
        } else {
          const steer = computeObstacleAvoidanceSteering(f, wdx, wdz, env, match);
          const runSpd = 7.4;
          f.vx += (steer.x * runSpd - f.vx) * clamp(dt * 9.5, 0, 1);
          f.vz += (steer.z * runSpd - f.vz) * clamp(dt * 9.5, 0, 1);
          f.yaw = lerpAngle(f.yaw, Math.atan2(steer.x, steer.z), dt * 12);
          f.animPhase += dt * 13.5;
        }
      }
    } else if (f.state === 'firing_weapon') {
      const w = f.weapon;
      if (!w || w.ammo <= 0 || opp.state === 'ko') {
        if (w && w.ammo <= 0) {
          const emptyName = w.name;
          dropFighterWeapon(match, f, events, 0.75);
          setCommentary(match, events, `💨 ${f.name}'s ${emptyName} ran dry!`, f.id, 'weapon');
        }
        f.firingWeapon = false;
        f.aimingLaser = false;
        f.weaponFireTimer = 0;
        f.weaponShotTimer = 0;
        f.weaponBurstShotsFired = 0;
        f.hydroPressureTime = 0;
        f.state = 'approach';
        f.stateTimer = 0;
      } else {
        const spec = WEAPON_SPECS[w.type];
        f.spawnProtection = 0;
        f.yaw = lerpAngle(f.yaw, yawToOpp, dt * 12);
        f.weaponFireTimer += dt;

        // Tactical movement while firing (with obstacle avoidance)
        const perpX = -dirToOppZ * f.strafeSign;
        const perpZ = dirToOppX * f.strafeSign;
        const idealDist = spec.idealRange ?? 6.0;
        const radial = horizDist < idealDist - 1.2 ? -0.7 : (horizDist > idealDist + 1.8 ? 0.5 : 0);
        const moveScale = w.type === WEAPON_TYPES.SNIPER_RIFLE ? 1.15 : 3.2;
        const moveX = dirToOppX * radial + perpX * 0.55;
        const moveZ = dirToOppZ * radial + perpZ * 0.55;
        const steerFire = computeObstacleAvoidanceSteering(f, moveX, moveZ, env, match);
        f.vx += (steerFire.x * moveScale - f.vx) * clamp(dt * 7.5, 0, 1);
        f.vz += (steerFire.z * moveScale - f.vz) * clamp(dt * 7.5, 0, 1);
        f.animPhase += dt * (Math.hypot(f.vx, f.vz) * 1.9);

        // If taking heavy return fire mid-burst, break off and duck into nearby cover!
        if (f.recentDamageTaken >= 18 && f.weaponFireTimer > 0.35 && horizDist > 3.5) {
          const midBurstCover = findBestCoverSpot(f, opp, match.fighters, env, { maxSearchRadius: 12.0, match });
          if (midBurstCover) {
            f.coverSpot = midBurstCover;
            f.weaponCooldown = Math.max(f.weaponCooldown, spec.fireCooldown * 0.7);
            f.weaponFireTimer = 0;
            f.weaponShotTimer = 0;
            f.weaponBurstShotsFired = 0;
            f.firingWeapon = false;
            f.aimingLaser = false;
            f.state = 'seek_cover';
            f.stateTimer = 0;
            continue;
          }
        }

        // Compute nozzle origin and aim vector
        const fwdX = Math.sin(f.yaw);
        const fwdZ = Math.cos(f.yaw);
        const rightX = Math.cos(f.yaw);
        const rightZ = -Math.sin(f.yaw);
        const nx = f.x + fwdX * 0.74 + rightX * 0.22;
        const ny = f.y + 1.2;
        const nz = f.z + fwdZ * 0.74 + rightZ * 0.22;

        const aimDx = opp.x - nx;
        const aimDy = (opp.y + 0.98) - ny;
        const aimDz = opp.z - nz;
        const aimLen = Math.hypot(aimDx, aimDy, aimDz) || 1;
        let sdx = aimDx / aimLen;
        let sdy = clamp(aimDy / aimLen, -0.45, 0.45);
        let sdz = aimDz / aimLen;
        if (spec.kind === 'stream') {
          sdx = sdx * 0.75 + fwdX * 0.25;
          sdz = sdz * 0.75 + fwdZ * 0.25;
        }
        const slen = Math.hypot(sdx, sdy, sdz) || 1;
        sdx /= slen;
        sdy /= slen;
        sdz /= slen;

        f.weaponNozzleX = nx;
        f.weaponNozzleY = ny;
        f.weaponNozzleZ = nz;

        if (spec.kind === 'stream') {
          f.actionLabel = `${spec.icon} ${spec.shortName}`;
          const ranDry = stepStreamWeaponFire(match, f, w, spec, nx, ny, nz, sdx, sdy, sdz, dt, env, events);
          if (ranDry) {
            f.state = 'approach';
            f.stateTimer = 0;
          } else if (f.weaponFireTimer >= spec.burstDuration || horizDist > spec.range + 1.8) {
            f.weaponCooldown = spec.fireCooldown;
            f.weaponFireTimer = 0;
            f.hydroPressureTime = 0;
            f.state = 'approach';
            f.stateTimer = 0;
          }
        } else if (spec.kind === 'hitscan') {
          // Ballistic hitscan weapons: Pistol, Assault Rifle, Sniper Rifle
          const rayPreview = computeWeaponRayEnd(nx, ny, nz, sdx, sdy, sdz, Math.min(spec.range, horizDist + 2.0), env);
          f.weaponAimX = nx + sdx * rayPreview.dist;
          f.weaponAimY = ny + sdy * rayPreview.dist;
          f.weaponAimZ = nz + sdz * rayPreview.dist;
          f.firingWeapon = true;
          f.aimingLaser = Boolean(spec.hasLaserSight);
          f.actionLabel = `${spec.icon} ${spec.shortName}`;

          const aimDelay = spec.aimDelay ?? 0.08;
          if (f.weaponFireTimer >= aimDelay) {
            f.weaponShotTimer -= dt;
            if (f.weaponShotTimer <= 0 && w.ammo > 0) {
              fireHitscanWeapon(match, f, opp, w, spec, nx, ny, nz, sdx, sdy, sdz, env, events);
              f.weaponBurstShotsFired++;
              f.weaponShotTimer = spec.fireInterval ?? 0.25;
            }
          }

          if (w.ammo <= 0) {
            const emptyName = w.name;
            dropFighterWeapon(match, f, events, 0.75);
            setCommentary(match, events, `💨 ${f.name}'s ${emptyName} is out of ammo!`, f.id, 'weapon');
            f.state = 'approach';
            f.stateTimer = 0;
          } else if (f.weaponBurstShotsFired >= (spec.burstShots ?? 1) || horizDist > spec.range + 2.5) {
            f.weaponCooldown = spec.fireCooldown;
            f.weaponFireTimer = 0;
            f.weaponShotTimer = 0;
            f.weaponBurstShotsFired = 0;
            f.state = 'approach';
            f.stateTimer = 0;
          }
        } else if (spec.kind === 'gravity') {
          // Gravity Gun AI: pull an eligible nearby object to the nozzle, then launch it at the enemy!
          f.firingWeapon = true;
          if (!f.gravityHeld) {
            const prop = findBestGravityProp(f, env, spec.pullRange ?? 13.5, { x: sdx, z: sdz });
            if (prop) {
              pullGravityProp(match, f, prop, events);
              updateGravityHeld(f, nx, ny, nz, sdx, sdy, sdz, dt);
              f.actionLabel = `🧲 PULL ${f.gravityHeld.name}`;
            } else {
              f.weaponCooldown = 0.45;
              f.weaponFireTimer = 0;
              f.firingWeapon = false;
              f.state = 'approach';
              f.stateTimer = 0;
            }
          } else {
            updateGravityHeld(f, nx, ny, nz, sdx, sdy, sdz, dt);
            f.actionLabel = f.gravityHeld.pullProgress < 0.9
              ? `🧲 PULLING ${f.gravityHeld.name}`
              : `🧲 LAUNCH ${f.gravityHeld.name}`;
            if (f.gravityHeld.pullProgress >= 0.92 && f.weaponFireTimer >= (spec.aimDelay ?? 0.14)) {
              launchGravityProp(match, f, opp, w, spec, nx, ny, nz, sdx, sdy, sdz, events);
              if (w.ammo <= 0) {
                const emptyName = w.name;
                dropFighterWeapon(match, f, events, 0.75);
                setCommentary(match, events, `💨 ${f.name}'s ${emptyName} ran out of charge!`, f.id, 'weapon');
              }
              f.weaponCooldown = spec.fireCooldown ?? 0.92;
              f.weaponFireTimer = 0;
              f.state = 'approach';
              f.stateTimer = 0;
            }
          }
        } else {
          // Explosive projectile weapons: RPG & Frag Grenades
          f.firingWeapon = true;
          f.weaponAimX = opp.x;
          f.weaponAimY = opp.y + 0.95;
          f.weaponAimZ = opp.z;
          f.actionLabel = `${spec.icon} ${spec.shortName}`;

          if (f.weaponFireTimer >= (spec.aimDelay ?? 0.2)) {
            launchWeaponProjectile(match, f, opp, w, spec, nx, ny, nz, sdx, sdy, sdz, events);
            if (w.ammo <= 0) {
              const emptyName = w.name;
              dropFighterWeapon(match, f, events, 0.75);
              setCommentary(match, events, `💨 ${f.name} fired their last ${emptyName}!`, f.id, 'weapon');
            }
            f.weaponCooldown = spec.fireCooldown;
            f.weaponFireTimer = 0;
            f.state = 'approach';
            f.stateTimer = 0;
          }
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

        match.projectiles.push({
          id: match.nextProjectileId++,
          kind: 'prop',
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
        match.stats.totalPropThrows++;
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
        setCommentary(match, events, `🪨 ${f.name} hurled ${hp.name} at ${opp.name}!`, f.id, 'prop');
      }
    } else if (f.state === 'dash') {
      f.yaw = lerpAngle(f.yaw, yawToOpp, dt * 8);
      f.actionLabel = 'SHOULDER RAM';
      if (horizDist < 1.35 && Math.abs(f.y - opp.y) < 1.5 && opp.state !== 'grabbed' && opp.state !== 'ko') {
        const preferGrapple = f.throwCooldown <= 0 && opp.state !== 'airborne' && (f.id + Math.floor(match.elapsed * 3)) % 3 !== 0;
        if (preferGrapple) {
          f.state = 'grappling';
          f.stateTimer = 0;
          f.grapplingTarget = opp.id;
          f.plannedThrow = evaluateEnvironmentalThrowTarget(f, opp, env);
          if (opp.weapon) dropFighterWeapon(match, opp, events, 0.85);
          opp.state = 'grabbed';
          opp.stateTimer = 0;
          opp.grabbedBy = f.id;
          opp.heldProp = null;
          opp.targetWeapon = null;
          opp.firingWeapon = false;
          opp.aimingLaser = false;
          events.push({ type: 'grapple_start', attackerId: f.id, targetId: opp.id, x: f.x, y: f.y + 1.1, z: f.z });
        } else {
          const plan = evaluateEnvironmentalThrowTarget(f, opp, env);
          const launchDirX = dirToOppX * 0.65 + plan.dirX * 0.35;
          const launchDirZ = dirToOppZ * 0.65 + plan.dirZ * 0.35;
          const len = Math.hypot(launchDirX, launchDirZ) || 1;
          const dmg = 10.5 + (f.rage > 55 ? 4.0 : 0);
          applyDamage(match, opp, f, dmg, events, 'Shoulder Ram');
          launchFighter(opp, f, (launchDirX / len) * 12.2, 5.2, (launchDirZ / len) * 12.2, 1.0, match, events);
          events.push({
            type: 'strike_hit',
            attackerId: f.id,
            targetId: opp.id,
            weaponType: 'shoulder_ram',
            heavy: true,
            damage: dmg,
            x: (f.x + opp.x) * 0.5,
            y: f.y + 1.1,
            z: (f.z + opp.z) * 0.5,
            dirX: launchDirX / len,
            dirZ: launchDirZ / len
          });
          setCommentary(match, events, `💥 ${f.name} blasted ${opp.name} with a Shoulder Ram!`, f.id, 'strike');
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
      const moveIdx = clamp(f.fistComboStep || 0, 0, FISTS_SPEC.moves.length - 1);
      const move = FISTS_SPEC.moves[moveIdx];
      f.fistHand = move.hand;
      f.fistMoveName = move.name;
      f.yaw = lerpAngle(f.yaw, yawToOpp, dt * 13);
      f.vx *= Math.exp(-8 * dt);
      f.vz *= Math.exp(-8 * dt);
      f.actionLabel = move.label;

      if (f.stateTimer >= move.windup && f.strikeCooldown <= 0) {
        f.strikeCooldown = move.cooldown;
        if (horizDist <= FISTS_SPEC.range + 0.15 && Math.abs(f.y - opp.y) < 1.6 && opp.state !== 'grabbed' && opp.state !== 'ko') {
          const plan = evaluateEnvironmentalThrowTarget(f, opp, env);
          const bx = dirToOppX * 0.65 + plan.dirX * 0.35;
          const bz = dirToOppZ * 0.65 + plan.dirZ * 0.35;
          const bl = Math.hypot(bx, bz) || 1;
          const enraged = f.rage >= 50;
          const heavy = move.heavy || enraged;
          const dmg = move.damage + (enraged ? 3.5 : 0);
          f.fistHitsLanded++;
          match.stats.totalFistHits++;
          applyDamage(match, opp, f, dmg, events, `Fists - ${move.name}`, 'fists');

          // Flaming fists ignite dry opponents on contact!
          if (f.burnTimer > 0.3 && opp.wetTimer <= 0.2 && opp.state !== 'ko') {
            const wasBurning = opp.burnTimer > 0;
            opp.burnTimer = Math.max(opp.burnTimer, 3.2);
            opp._fireBurnSourceId = f.id;
            if (!wasBurning) {
              events.push({ type: 'fire_ignite', fighterId: opp.id, x: opp.x, y: opp.y + 0.9, z: opp.z });
            }
          }

          if (opp.state !== 'ko') {
            if (move.launch || (enraged && moveIdx >= 2)) {
              f.rage = Math.max(0, f.rage - 30);
              launchFighter(opp, f, (bx / bl) * move.knockback, move.loft, (bz / bl) * move.knockback, 1.12, match, events);
              setCommentary(match, events, `🥊 ${f.name} floored ${opp.name} with a ${move.name}!`, f.id, 'strike');
            } else {
              opp.vx += (bx / bl) * move.knockback;
              opp.vz += (bz / bl) * move.knockback;
              opp.vy = Math.max(opp.vy, move.loft);
              opp.grounded = false;
              opp.stunTimer = Math.max(opp.stunTimer, heavy ? 0.26 : 0.16);
              if (moveIdx === 2) {
                setCommentary(match, events, `🥊 ${f.name} rocked ${opp.name} with a ${move.name}!`, f.id, 'strike');
              }
            }
          }

          events.push({
            type: 'strike_hit',
            attackerId: f.id,
            targetId: opp.id,
            weaponType: 'fists',
            moveName: move.name,
            hand: move.hand,
            comboStep: moveIdx,
            heavy,
            launch: Boolean(move.launch),
            damage: dmg,
            x: (f.x + opp.x) * 0.5,
            y: f.y + 1.15,
            z: (f.z + opp.z) * 0.5,
            dirX: bx / bl,
            dirZ: bz / bl
          });

          f.fistComboStep = (moveIdx + 1) % FISTS_SPEC.moves.length;
          f.fistComboTimer = 1.65;
        } else {
          f.fistComboStep = 0;
        }
        f.state = 'recover';
        f.stateTimer = 0;
      }
    } else {
      // Tactical decision-making in 'approach' / 'circle' / 'idle'
      f.yaw = lerpAngle(f.yaw, yawToOpp, dt * 10);
      f.strafeTimer -= dt;
      // Only flip strafe direction when we have clear sightlines; when blocked by a wide building,
      // stay committed to one side so we cleanly wrap around the corner instead of oscillating!
      if (f.strafeTimer <= 0 && losToOpp.clear) {
        f.strafeSign = -f.strafeSign;
        f.strafeTimer = 1.0 + ((f.id * 0.47 + match.elapsed * 0.31) % 1.2);
      }

      // Anti-stuck detector: if AI makes <0.55m progress over 0.75s while trying to move, break away from wall/pole
      f._unstuckTimer = Math.max(0, (f._unstuckTimer || 0) - dt);
      f._stuckTimer = (f._stuckTimer || 0) + dt;
      if (f._stuckX == null) {
        f._stuckX = f.x;
        f._stuckZ = f.z;
      }
      if (f._stuckTimer >= 0.75) {
        const movedDist = dist2D(f.x, f.z, f._stuckX, f._stuckZ);
        if (movedDist < 0.55 && horizDist > 2.2) {
          f.strafeSign = -(f.strafeSign || 1);
          const escX = -dirToOppX * 0.45 + (-dirToOppZ * f.strafeSign) * 0.92;
          const escZ = -dirToOppZ * 0.45 + (dirToOppX * f.strafeSign) * 0.92;
          const escLen = Math.hypot(escX, escZ) || 1;
          f._unstuckX = escX / escLen;
          f._unstuckZ = escZ / escLen;
          f._unstuckTimer = 1.15;
        }
        f._stuckTimer = 0;
        f._stuckX = f.x;
        f._stuckZ = f.z;
      }

      let decidedAction = false;
      const coverCheck = shouldSeekCover(f, opp, match, env, losToOpp.clear);

      // Priority -0.5: Urgent cover-seeking when under fire, wounded, weapon on cooldown,
      // or unarmed/outgunned in the open — NEVER rush blindly into gunfire!
      if (
        coverCheck.wantCover &&
        (f.repositionCooldown <= 0 || f.recentDamageTaken >= 14 || f.hp < 50) &&
        (
          coverCheck.urgency >= 0.85 ||
          !(f.weapon && f.weapon.ammo > 0 && f.weaponCooldown <= 0 && canWeaponEngageOpp(f.weapon))
        )
      ) {
        const goalWeapon = !f.weapon ? chooseBestGroundWeapon(f, opp, match, env) : null;
        const bestCover = findBestCoverSpot(f, opp, match.fighters, env, {
          maxSearchRadius: coverCheck.urgency >= 0.9 ? 18.0 : 13.0,
          match,
          goalX: goalWeapon ? goalWeapon.weapon.x : opp.x,
          goalZ: goalWeapon ? goalWeapon.weapon.z : opp.z
        });
        if (bestCover) {
          f.coverSpot = bestCover;
          f.state = 'seek_cover';
          f.stateTimer = 0;
          f.actionLabel = '🛡️ TAKING COVER';
          decidedAction = true;
        }
      }

      // Priority 0: Fire held weapon when in effective range & line-of-fire is valid!
      if (!decidedAction && f.weapon && f.weapon.ammo > 0) {
        const spec = WEAPON_SPECS[f.weapon.type];
        const safeMin = spec.kind === 'projectile' ? (spec.minRange ?? 3.6) : 0.4;
        if (
          f.weaponCooldown <= 0 &&
          horizDist <= spec.range + 0.5 &&
          horizDist >= safeMin &&
          Math.abs(f.y - opp.y) < 3.6 &&
          opp.state !== 'grabbed' &&
          opp.state !== 'ko' &&
          canWeaponEngageOpp(f.weapon)
        ) {
          f.state = 'firing_weapon';
          f.stateTimer = 0;
          f.weaponFireTimer = 0;
          f.weaponShotTimer = 0;
          f.weaponBurstShotsFired = 0;
          f.hydroPressureTime = 0;
          f._burstHitCounted = false;
          decidedAction = true;
        }
      } else if (f.weapon && f.weapon.ammo <= 0) {
        dropFighterWeapon(match, f, events, 0.7);
      }

      // Priority 0.25: Tactical positioning — if armed & nearby cover exists, establish a strong firing cover position!
      if (!decidedAction && coverCheck.wantCover && coverCheck.urgency >= 0.7) {
        const tacticalCover = findBestCoverSpot(f, opp, match.fighters, env, {
          maxSearchRadius: 11.5,
          match,
          goalX: opp.x,
          goalZ: opp.z
        });
        if (tacticalCover && tacticalCover.canPeek) {
          f.coverSpot = tacticalCover;
          f.state = 'seek_cover';
          f.stateTimer = 0;
          f.actionLabel = '🛡️ TAKING COVER';
          decidedAction = true;
        }
      }

      // Priority 0.5: Race to pick up one of the scattered ground weapons (unless brawling right next to an enemy)
      if (
        !decidedAction &&
        !f.weapon &&
        f.weaponPickupCooldown <= 0 &&
        f.actionCooldown <= 0 &&
        opp.state !== 'grabbed'
      ) {
        const weaponChoice = chooseBestGroundWeapon(f, opp, match, env);
        if (
          weaponChoice &&
          weaponChoice.score > 20 &&
          (
            (horizDist > 2.4 && weaponChoice.dist < horizDist + 14.0) ||
            (f.burnTimer > 0.5 && weaponChoice.weapon.type === WEAPON_TYPES.WATERGUN)
          )
        ) {
          const spec = WEAPON_SPECS[weaponChoice.weapon.type];
          f.targetWeapon = weaponChoice.weapon;
          f.state = 'pickup_weapon';
          f.stateTimer = 0;
          f.actionLabel = `GRAB ${spec?.shortName || 'WEAPON'}`;
          decidedAction = true;
        }
      }

      // Priority 1: Burning & water nearby
      if (!decidedAction && f.burnTimer > 1.5 && horizDist > 2.2) {
        const waterSpot = findNearestWaterPoint(f, env);
        if (waterSpot && waterSpot.dist < 6.5) {
          const wx = waterSpot.x - f.x;
          const wz = waterSpot.z - f.z;
          const steerW = computeObstacleAvoidanceSteering(f, wx, wz, env, match);
          f.vx += (steerW.x * 6.8 - f.vx) * clamp(dt * 8, 0, 1);
          f.vz += (steerW.z * 6.8 - f.vz) * clamp(dt * 8, 0, 1);
          f.yaw = lerpAngle(f.yaw, Math.atan2(steerW.x, steerW.z), dt * 10);
          f.animPhase += dt * 13;
          f.actionLabel = 'SEEKING WATER';
        }
      }

      // Priority 2: Close-range Fists combo brawling & environmental grapple/throws!
      // Fighters use fists when unarmed OR when an enemy rushes inside a long-range weapon's minimum safe range.
      if (
        !decidedAction &&
        f.actionCooldown <= 0 &&
        horizDist < FISTS_SPEC.range &&
        Math.abs(f.y - opp.y) < 1.5 &&
        opp.state !== 'airborne' &&
        opp.state !== 'grabbed' &&
        opp.state !== 'grappling'
      ) {
        const continueFistCombo = (f.fistComboStep === 1 || f.fistComboStep === 3) && f.fistComboTimer > 0;
        const preferGrapple = !continueFistCombo &&
          horizDist < 1.75 &&
          f.throwCooldown <= 0 &&
          f.stamina >= 20 &&
          ((f.id + f.fistHitsLanded) % 2 === 0);

        if (preferGrapple) {
          f.stamina -= 20;
          f.state = 'grappling';
          f.stateTimer = 0;
          f.grapplingTarget = opp.id;
          f.plannedThrow = evaluateEnvironmentalThrowTarget(f, opp, env);
          if (opp.weapon) dropFighterWeapon(match, opp, events, 0.85);
          opp.state = 'grabbed';
          opp.stateTimer = 0;
          opp.grabbedBy = f.id;
          opp.heldProp = null;
          opp.targetWeapon = null;
          opp.firingWeapon = false;
          opp.aimingLaser = false;
          events.push({ type: 'grapple_start', attackerId: f.id, targetId: opp.id, x: f.x, y: f.y + 1.1, z: f.z });
          decidedAction = true;
        } else if (f.strikeCooldown <= 0) {
          f.state = 'attack_strike';
          f.stateTimer = 0;
          const nextMove = FISTS_SPEC.moves[clamp(f.fistComboStep || 0, 0, FISTS_SPEC.moves.length - 1)];
          f.fistHand = nextMove.hand;
          f.fistMoveName = nextMove.name;
          f.actionLabel = nextMove.label;
          decidedAction = true;
        }
      } else if (
        // Priority 3: Environmental prop pickup when unarmed (smart shoulder-ram only when path is clear & not charging into gunfire!)
        !decidedAction &&
        !f.weapon &&
        f.propCooldown <= 0 &&
        f.actionCooldown <= 0 &&
        horizDist > 2.3 &&
        horizDist < 12.0 &&
        opp.state !== 'grabbed'
      ) {
        const propChoice = chooseBestThrowableProp(f, opp, env);
        const oppHasGunAtRange = Boolean(opp.weapon && opp.weapon.ammo > 0 && horizDist > 3.4);
        if (propChoice && propChoice.score > 26) {
          f.targetProp = propChoice.prop;
          f.state = 'pickup_prop';
          f.stateTimer = 0;
          f.actionLabel = `GRAB ${propChoice.prop.name || 'PROP'}`;
        } else if (losToOpp.clear && !oppHasGunAtRange && horizDist > 2.6 && horizDist < 6.4 && f.stamina >= 22) {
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
        losToOpp.clear &&
        !(opp.weapon && opp.weapon.ammo > 0 && horizDist > 3.4) &&
        horizDist > 2.5 &&
        horizDist < 6.2 &&
        f.stamina >= 24 &&
        opp.state !== 'grabbed'
      ) {
        f.stamina -= 24;
        f.state = 'dash';
        f.stateTimer = 0;
        f.vx = dirToOppX * 11.2;
        f.vz = dirToOppZ * 11.2;
        f.vy = Math.max(f.vy, 2.0);
        f.grounded = false;
      }

      // Tactical locomotion: flanking, obstacle avoidance, spacing & fire evasion (never rush blindly into walls or gunfire!)
      if (f.state === 'approach' || f.state === 'circle' || f.state === 'idle') {
        const perpX = -dirToOppZ * f.strafeSign;
        const perpZ = dirToOppX * f.strafeSign;
        const armed = Boolean(f.weapon && f.weapon.ammo > 0);
        const oppArmed = Boolean(opp.weapon && opp.weapon.ammo > 0);
        const spec = armed ? WEAPON_SPECS[f.weapon.type] : null;
        const ideal = spec ? spec.idealRange : 1.75;
        let closeFactor = 0.85;
        let strafeFactor = armed ? 0.65 : (horizDist < 3.4 ? 0.48 : 0.25);

        if (armed) {
          if (horizDist < Math.max(spec.minRange ?? 1.5, ideal * 0.55)) closeFactor = -0.68;
          else if (!losToOpp.clear) {
            // Building blocking line of sight -> flank cleanly around the corner to get an angle!
            closeFactor = 0.52;
            strafeFactor = 0.85;
          } else if (horizDist > ideal + 2.0) closeFactor = 0.88;
          else closeFactor = 0.18;
        } else if (oppArmed && losToOpp.clear && horizDist > 3.8) {
          // Unarmed facing a shooter in the open -> flank laterally instead of suicidal straight-line rush!
          closeFactor = 0.28;
          strafeFactor = 0.94;
        } else if (!losToOpp.clear) {
          closeFactor = 0.65;
          strafeFactor = 0.72;
        } else {
          closeFactor = horizDist < 2.0 ? 0.45 : 0.92;
        }

        const desiredSpeed = horizDist > 12.0 ? 7.4 : (horizDist > 5.0 ? 6.1 : 5.0);
        let moveX = dirToOppX * closeFactor + perpX * strafeFactor;
        let moveZ = dirToOppZ * closeFactor + perpZ * strafeFactor;
        let doorNavLabel = null;

        // Doorway routing: when separated from opponent by a house wall (or burning indoors), navigate directly to the house's front door!
        if (f.insideHouseIndex != null && (f.inFire || f.burnTimer > 0.25 || opp.insideHouseIndex !== f.insideHouseIndex)) {
          const exitWp = getHouseDoorWaypoint(f.insideHouseIndex, 'inside');
          if (exitWp) {
            const ex = exitWp.x - f.x;
            const ez = exitWp.z - f.z;
            const ed = Math.hypot(ex, ez);
            if (ed > 0.25) {
              moveX = ex / ed;
              moveZ = ez / ed;
              doorNavLabel = '🚪 EXITING HOUSE';
            }
          }
        } else if (f.insideHouseIndex == null && opp.insideHouseIndex != null && !losToOpp.clear) {
          const enterWp = getHouseDoorWaypoint(opp.insideHouseIndex, 'outside');
          if (enterWp) {
            const ex = enterWp.x - f.x;
            const ez = enterWp.z - f.z;
            const ed = Math.hypot(ex, ez);
            if (ed > 0.35) {
              moveX = ex / ed;
              moveZ = ez / ed;
              doorNavLabel = '🚪 BREACHING DOOR';
            }
          }
        }

        // If standing inside an active fire, steer urgently out of the flames!
        if (f.inFire) {
          let escapeX = 0;
          let escapeZ = 0;
          const allFires = [...(env.hazards?.fires || []), ...(match.fireHazards || [])];
          for (let fi = 0; fi < allFires.length; fi++) {
            const fh = allFires[fi];
            if (!fh) continue;
            const fdx = f.x - fh.x;
            const fdz = f.z - fh.z;
            const fd = Math.hypot(fdx, fdz);
            const r = (fh.radius ?? FIRE_DAMAGE_CONFIG.defaultFireRadius) + 0.8;
            if (fd < r) {
              const inv = fd > 1e-4 ? 1 / fd : 1;
              escapeX += (fd > 1e-4 ? fdx * inv : 1) * 2.2;
              escapeZ += (fd > 1e-4 ? fdz * inv : 0) * 2.2;
            }
          }
          moveX += escapeX;
          moveZ += escapeZ;
        }

        // If anti-stuck corner-escape is active, steer briskly away from the wall/pole to round the corner
        if ((f._unstuckTimer || 0) > 0 && f._unstuckX != null && f._unstuckZ != null) {
          moveX = f._unstuckX;
          moveZ = f._unstuckZ;
          doorNavLabel = '↪️ FLANKING WALL';
        }

        const steered = computeObstacleAvoidanceSteering(f, moveX, moveZ, env, match);
        f.vx += (steered.x * desiredSpeed - f.vx) * clamp(dt * 8.5, 0, 1);
        f.vz += (steered.z * desiredSpeed - f.vz) * clamp(dt * 8.5, 0, 1);
        f.animPhase += dt * (Math.hypot(f.vx, f.vz) * 2.1);
        if (f.actionLabel !== 'SEEKING WATER') {
          if (doorNavLabel) {
            f.actionLabel = doorNavLabel;
          } else if (f.inFire) {
            f.actionLabel = '🔥 BURNING!';
          } else if (!losToOpp.clear) {
            f.actionLabel = armed && spec ? `${spec.icon} FLANKING` : '🛡️ FLANKING';
          } else if (armed && spec) {
            f.actionLabel = `${spec.icon} ${spec.shortName}`;
          } else if (oppArmed && horizDist > 3.8) {
            f.actionLabel = '🛡️ EVADING FIRE';
          } else {
            f.actionLabel = horizDist > 10.0 ? '🥊 ADVANCING' : (horizDist > 3.2 ? '🥊 CLOSING IN' : '🥊 FISTS UP');
          }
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
        const attacker = f.launchedById != null ? match.fighters[f.launchedById] : opp;
        const slamDmg = clamp((impactVy - 5.5) * 1.15, 3, 16);
        applyDamage(match, f, attacker, slamDmg, events, 'Ground Slam');
        events.push({ type: 'ground_slam', fighterId: f.id, x: f.x, y: f.y + 0.1, z: f.z, speed: impactVy });
        if (impactVy > 9.5 && f.hp > 0) {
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

    // Step active-ragdoll while airborne or knocked down; clear once standing/recovering
    if (f.ragdoll) {
      if (f.state === 'airborne' || f.state === 'knockdown') {
        f.ragdoll.muscleStiffness = f.state === 'airborne' ? 0.44 : 0.18;
        f.ragdoll.step(dt, {
          getGroundY: env.getGroundY,
          getWaterAt: env.getWaterAt,
          bounds: ARENA_BOUNDS
        });
      } else {
        f.ragdoll = null;
      }
    }

    // Soft arena boundary bounce (smooth clamp for walking player)
    if (f.x < ARENA_BOUNDS.minX) {
      f.x = ARENA_BOUNDS.minX;
      f.vx = f.isPlayer ? Math.max(0, f.vx) : Math.abs(f.vx) * 0.6 + 1.5;
    } else if (f.x > ARENA_BOUNDS.maxX) {
      f.x = ARENA_BOUNDS.maxX;
      f.vx = f.isPlayer ? Math.min(0, f.vx) : -Math.abs(f.vx) * 0.6 - 1.5;
    }
    if (f.z < ARENA_BOUNDS.minZ) {
      f.z = ARENA_BOUNDS.minZ;
      f.vz = f.isPlayer ? Math.max(0, f.vz) : Math.abs(f.vz) * 0.6 + 1.5;
    } else if (f.z > ARENA_BOUNDS.maxZ) {
      f.z = ARENA_BOUNDS.maxZ;
      f.vz = f.isPlayer ? Math.min(0, f.vz) : -Math.abs(f.vz) * 0.6 - 1.5;
    }

    // AI tactical downhill slope slide when sprinting downhill under fire or closing distance!
    if (
      !f.isPlayer &&
      f.grounded &&
      !f.swimming &&
      !f.heldProp &&
      f.slideCooldown <= 0 &&
      (f.state === 'approach' || f.state === 'seek_cover')
    ) {
      const aiSpd = Math.hypot(f.vx, f.vz);
      if (aiSpd >= 5.8) {
        const dnx = f.vx / aiSpd;
        const dnz = f.vz / aiSpd;
        const eNow = getBarangayElevation(f.x, f.z);
        const eFwd = getBarangayElevation(f.x + dnx * 1.4, f.z + dnz * 1.4);
        if (eFwd - eNow < -0.10 || (f.underFireTimer > 0.3 && f.state === 'seek_cover' && Math.random() < dt * 2.5)) {
          tryStartSlide(f, dnx, dnz, aiSpd, events);
        }
      }
    }

    resolveFighterWallAndEnvCollisions(match, f, opp, env, events);
  }

  // Pairwise fighter body separation for all living fighters
  for (let i = 0; i < match.fighters.length; i++) {
    const a = match.fighters[i];
    if (!a || a.state === 'ko' || a.state === 'grabbed' || a.state === 'grappling') continue;
    for (let j = i + 1; j < match.fighters.length; j++) {
      const b = match.fighters[j];
      if (!b || b.state === 'ko' || b.state === 'grabbed' || b.state === 'grappling') continue;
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
  }

  return events;
}

export function restartDeathmatch(match, options = {}) {
  const preservePlayer = options.preservePlayer !== false;
  const nextPlayerId = options.playerFighterId !== undefined
    ? options.playerFighterId
    : (preservePlayer ? match?.playerFighterId : null);
  return createDeathmatchState({
    anchorX: options.anchorX ?? match?.anchorX ?? ARENA_CENTER.x,
    anchorZ: options.anchorZ ?? match?.anchorZ ?? ARENA_CENTER.z,
    groundY: options.groundY ?? -0.18,
    fighterCount: options.fighterCount ?? match?.fighters?.length ?? 4,
    killLimit: options.killLimit ?? match?.killLimit ?? DEATHMATCH_KILL_LIMIT,
    matchNumber: (match?.matchNumber ?? 0) + 1,
    playerFighterId: nextPlayerId,
    meleeOnly: options.meleeOnly !== undefined ? Boolean(options.meleeOnly) : Boolean(match?.meleeOnly)
  });
}
