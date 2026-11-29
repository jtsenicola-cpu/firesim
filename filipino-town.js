/**
 * Pure Filipino town ("Barangay San Isidro") layout configuration, building
 * footprints, street objects, and solid tactical cover obstacles.
 * Zero Three.js or DOM dependencies so it can be shared between main.js,
 * deathmatch.js, and Node.js unit tests.
 */

import { HOUSE_CONFIGS, computeHouseBounds } from './neighborhood.js';

export const TOWN_NAME = 'Barangay San Isidro';

/**
 * Distinct Filipino town buildings placed across the 4x enlarged map without
 * overlapping the 4 core destructible houses, street lanes, or fighter spawns.
 */
export const FILIPINO_BUILDINGS = Object.freeze([
  Object.freeze({
    id: 'simbahan',
    kind: 'simbahan',
    name: 'San Isidro Parish Church',
    tag: 'SIMBAHAN',
    x: -23.0,
    z: -4.2,
    w: 8.4,
    d: 6.2,
    h: 5.4,
    towerHeight: 9.2,
    solidFootprint: true,
    coverType: 'full',
    wallColor: 0xf2e9dc,
    roofColor: 0x9a3412,
    accentColor: 0xd97706
  }),
  Object.freeze({
    id: 'sari_sari_store',
    kind: 'sari_sari',
    name: "Aling Nena's Sari-Sari Store",
    tag: 'SARI-SARI',
    x: -11.2,
    z: -0.2,
    w: 4.8,
    d: 4.0,
    h: 3.1,
    solidFootprint: true,
    coverType: 'full',
    wallColor: 0x38bdf8,
    roofColor: 0xb91c1c,
    accentColor: 0xfacc15
  }),
  Object.freeze({
    id: 'barangay_hall',
    kind: 'barangay_hall',
    name: 'Barangay Hall',
    tag: 'BRGY. HALL',
    x: 53.5,
    z: -4.2,
    w: 8.8,
    d: 6.0,
    h: 4.4,
    solidFootprint: true,
    coverType: 'full',
    wallColor: 0xfef3c7,
    roofColor: 0x1d4ed8,
    accentColor: 0xdc2626
  }),
  Object.freeze({
    id: 'palengke',
    kind: 'palengke',
    name: 'Barangay Palengke Market',
    tag: 'PALENGKE',
    x: 42.2,
    z: -0.2,
    w: 6.4,
    d: 4.2,
    h: 3.4,
    solidFootprint: true,
    coverType: 'full',
    wallColor: 0xe2e8f0,
    roofColor: 0x0f766e,
    accentColor: 0xf97316
  }),
  Object.freeze({
    id: 'bahay_kubo_west',
    kind: 'bahay_kubo',
    name: 'Bahay Kubo (West Yard)',
    tag: 'BAHAY KUBO',
    x: -9.5,
    z: -14.2,
    w: 4.6,
    d: 4.0,
    h: 4.0,
    solidFootprint: true,
    coverType: 'full',
    wallColor: 0xc29b61,
    roofColor: 0x7c5c32,
    accentColor: 0x926c3b
  }),
  Object.freeze({
    id: 'bahay_kubo_north',
    kind: 'bahay_kubo',
    name: 'Bahay Kubo (North Garden)',
    tag: 'BAHAY KUBO',
    x: 5.0,
    z: -14.4,
    w: 4.6,
    d: 4.0,
    h: 3.9,
    solidFootprint: true,
    coverType: 'full',
    wallColor: 0xc8a46c,
    roofColor: 0x6f502b,
    accentColor: 0x8a6434
  }),
  Object.freeze({
    id: 'kiosko',
    kind: 'kiosko',
    name: 'Town Plaza Kiosko',
    tag: 'KIOSKO',
    x: 24.5,
    z: -14.4,
    w: 4.4,
    d: 4.4,
    h: 4.2,
    solidFootprint: true,
    coverType: 'low',
    coverHeight: 1.38,
    wallColor: 0xf8fafc,
    roofColor: 0xb91c1c,
    accentColor: 0xf59e0b
  }),
  Object.freeze({
    id: 'bahay_na_bato',
    kind: 'bahay_na_bato',
    name: 'Ancestral Bahay na Bato',
    tag: 'BAHAY NA BATO',
    x: 35.5,
    z: -14.4,
    w: 7.2,
    d: 5.2,
    h: 5.6,
    solidFootprint: true,
    coverType: 'full',
    wallColor: 0xd6cfc2,
    upperWallColor: 0x5c3a21,
    roofColor: 0x8c2d19,
    accentColor: 0xe2e8f0
  }),
  Object.freeze({
    id: 'karinderya',
    kind: 'karinderya',
    name: 'Turo-Turo Karinderya',
    tag: 'KARINDERYA',
    x: -18.8,
    z: 19.2,
    w: 6.2,
    d: 4.2,
    h: 3.2,
    solidFootprint: true,
    coverType: 'full',
    wallColor: 0xfdba74,
    roofColor: 0x15803d,
    accentColor: 0xdc2626
  }),
  Object.freeze({
    id: 'panaderia',
    kind: 'panaderia',
    name: 'Pandesal Panaderia',
    tag: 'PANADERIA',
    x: 47.2,
    z: 19.2,
    w: 6.2,
    d: 4.4,
    h: 3.4,
    solidFootprint: true,
    coverType: 'full',
    wallColor: 0xfef08a,
    roofColor: 0x9a3412,
    accentColor: 0x0d9488
  }),
  Object.freeze({
    id: 'basketball_court',
    kind: 'basketball_court',
    name: 'Barangay Basketball Court',
    tag: 'PLAZA COURT',
    x: 16.0,
    z: 20.0,
    w: 14.4,
    d: 6.8,
    h: 0.08,
    solidFootprint: false, // Open playable court; bleachers & hoops provide solid cover
    coverType: 'none',
    courtColor: 0x1d4ed8,
    paintColor: 0xc2410c,
    accentColor: 0xf8fafc
  }),
  Object.freeze({
    id: 'waiting_shed_west',
    kind: 'waiting_shed',
    name: 'West PUV Waiting Shed',
    tag: 'WAITING SHED',
    x: -3.2,
    z: 14.9,
    w: 3.8,
    d: 1.8,
    h: 2.7,
    solidFootprint: true,
    coverType: 'full',
    wallColor: 0xfacc15,
    roofColor: 0x1d4ed8,
    accentColor: 0xef4444
  }),
  Object.freeze({
    id: 'waiting_shed_east',
    kind: 'waiting_shed',
    name: 'East PUV Waiting Shed',
    tag: 'WAITING SHED',
    x: 33.5,
    z: 14.9,
    w: 3.8,
    d: 1.8,
    h: 2.7,
    solidFootprint: true,
    coverType: 'full',
    wallColor: 0xfacc15,
    roofColor: 0x1d4ed8,
    accentColor: 0xef4444
  })
]);

/**
 * Typical Filipino town street objects & tactical cover props:
 * Jeepneys, tricycles, CHB hollow-block walls, street-food pushcarts,
 * stacked soda crates & blue water drums, plaza bleachers, monoblock sets,
 * town welcome arches, coconut palms, and utility poles.
 */
export const FILIPINO_PROPS = Object.freeze([
  // 4 Iconic Philippine Jeepneys parked along the boulevard (tall vehicle cover)
  Object.freeze({
    id: 'jeep_1',
    kind: 'jeepney',
    name: 'Jeepney (Manila Express)',
    x: -16.5,
    z: 10.6,
    w: 4.8,
    d: 2.0,
    h: 2.15,
    yaw: 0,
    solid: true,
    coverType: 'full',
    bodyColor: 0xdc2626,
    stripeColor: 0xfacc15,
    trimColor: 0xe2e8f0
  }),
  Object.freeze({
    id: 'jeep_2',
    kind: 'jeepney',
    name: 'Jeepney (Barangay King)',
    x: 20.5,
    z: 6.7,
    w: 4.8,
    d: 2.0,
    h: 2.15,
    yaw: Math.PI,
    solid: true,
    coverType: 'full',
    bodyColor: 0x2563eb,
    stripeColor: 0xfef08a,
    trimColor: 0xf97316
  }),
  Object.freeze({
    id: 'jeep_3',
    kind: 'jeepney',
    name: 'Jeepney (Fiesta Star)',
    x: 42.5,
    z: 10.6,
    w: 4.8,
    d: 2.0,
    h: 2.15,
    yaw: 0,
    solid: true,
    coverType: 'full',
    bodyColor: 0x16a34a,
    stripeColor: 0xfb923c,
    trimColor: 0xf8fafc
  }),
  Object.freeze({
    id: 'jeep_4',
    kind: 'jeepney',
    name: 'Jeepney (Bayanihan)',
    x: 2.5,
    z: 10.5,
    w: 4.8,
    d: 2.0,
    h: 2.15,
    yaw: 0,
    solid: true,
    coverType: 'full',
    bodyColor: 0x7c3aed,
    stripeColor: 0xfacc15,
    trimColor: 0x38bdf8
  }),

  // 5 Motorized Tricycles parked near shops & waiting sheds
  Object.freeze({
    id: 'trike_1',
    kind: 'tricycle',
    name: 'Tricycle (Sari-Sari)',
    x: -7.2,
    z: 6.3,
    w: 2.2,
    d: 1.5,
    h: 1.72,
    yaw: 0,
    solid: true,
    coverType: 'low',
    bodyColor: 0xef4444,
    canopyColor: 0xf8fafc
  }),
  Object.freeze({
    id: 'trike_2',
    kind: 'tricycle',
    name: 'Tricycle (Palengke)',
    x: 36.8,
    z: 6.4,
    w: 2.2,
    d: 1.5,
    h: 1.72,
    yaw: Math.PI,
    solid: true,
    coverType: 'low',
    bodyColor: 0x0284c7,
    canopyColor: 0xfacc15
  }),
  Object.freeze({
    id: 'trike_3',
    kind: 'tricycle',
    name: 'Tricycle (Simbahan)',
    x: -26.2,
    z: 10.7,
    w: 2.2,
    d: 1.5,
    h: 1.72,
    yaw: 0,
    solid: true,
    coverType: 'low',
    bodyColor: 0x16a34a,
    canopyColor: 0xfef08a
  }),
  Object.freeze({
    id: 'trike_4',
    kind: 'tricycle',
    name: 'Tricycle (Brgy. Hall)',
    x: 56.0,
    z: 6.6,
    w: 2.2,
    d: 1.5,
    h: 1.72,
    yaw: Math.PI,
    solid: true,
    coverType: 'low',
    bodyColor: 0xea580c,
    canopyColor: 0xf8fafc
  }),
  Object.freeze({
    id: 'trike_5',
    kind: 'tricycle',
    name: 'Tricycle (Plaza)',
    x: 28.8,
    z: 15.6,
    w: 2.2,
    d: 1.5,
    h: 1.72,
    yaw: 0,
    solid: true,
    coverType: 'low',
    bodyColor: 0x0d9488,
    canopyColor: 0xfde047
  }),

  // 4 Street-Food Pushcarts (Fishball / Kwek-Kwek / Taho) with colorful umbrellas
  Object.freeze({
    id: 'cart_1',
    kind: 'street_cart',
    name: 'Fishball & Kwek-Kwek Cart',
    x: -8.0,
    z: 14.8,
    w: 1.6,
    d: 1.15,
    h: 1.32,
    yaw: 0,
    solid: true,
    coverType: 'low',
    cartColor: 0xf59e0b,
    umbrellaColor: 0xef4444
  }),
  Object.freeze({
    id: 'cart_2',
    kind: 'street_cart',
    name: 'Sorbetes Dirty Ice Cream Cart',
    x: 8.2,
    z: 14.9,
    w: 1.6,
    d: 1.15,
    h: 1.32,
    yaw: 0,
    solid: true,
    coverType: 'low',
    cartColor: 0x0ea5e9,
    umbrellaColor: 0xfacc15
  }),
  Object.freeze({
    id: 'cart_3',
    kind: 'street_cart',
    name: 'Ihaw-Ihaw BBQ Stand',
    x: 24.2,
    z: 14.9,
    w: 1.6,
    d: 1.15,
    h: 1.32,
    yaw: 0,
    solid: true,
    coverType: 'low',
    cartColor: 0x78350f,
    umbrellaColor: 0x22c55e
  }),
  Object.freeze({
    id: 'cart_4',
    kind: 'street_cart',
    name: 'Palengke Fruit Stand',
    x: 39.2,
    z: 3.0,
    w: 1.8,
    d: 1.2,
    h: 1.35,
    yaw: 0,
    solid: true,
    coverType: 'low',
    cartColor: 0x15803d,
    umbrellaColor: 0xf97316
  }),

  // Concrete Hollow-Block (CHB) Low Boundary Walls & Corner Barriers (waist-high / tactical cover)
  Object.freeze({
    id: 'chb_church_front',
    kind: 'chb_wall',
    name: 'Church Patio CHB Wall',
    x: -23.0,
    z: 1.8,
    w: 4.2,
    d: 0.45,
    h: 1.32,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),
  Object.freeze({
    id: 'chb_west_alley',
    kind: 'chb_wall',
    name: 'West Yard CHB Fence',
    x: -5.5,
    z: -6.8,
    w: 0.45,
    d: 3.8,
    h: 1.45,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),
  Object.freeze({
    id: 'chb_north_mid',
    kind: 'chb_wall',
    name: 'North Backyard CHB Wall',
    x: 15.9,
    z: -6.4,
    w: 4.0,
    d: 0.45,
    h: 1.38,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),
  Object.freeze({
    id: 'chb_east_alley',
    kind: 'chb_wall',
    name: 'East Yard CHB Fence',
    x: 37.5,
    z: -6.8,
    w: 0.45,
    d: 3.8,
    h: 1.45,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),
  Object.freeze({
    id: 'chb_brgy_front',
    kind: 'chb_wall',
    name: 'Barangay Hall Low Wall',
    x: 53.5,
    z: 2.0,
    w: 4.4,
    d: 0.45,
    h: 1.32,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),
  Object.freeze({
    id: 'chb_south_west',
    kind: 'chb_wall',
    name: 'South Plaza West Barrier',
    x: -9.5,
    z: 19.2,
    w: 3.8,
    d: 0.45,
    h: 1.38,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),
  Object.freeze({
    id: 'chb_south_east',
    kind: 'chb_wall',
    name: 'South Plaza East Barrier',
    x: 38.5,
    z: 19.2,
    w: 3.8,
    d: 0.45,
    h: 1.38,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),
  Object.freeze({
    id: 'chb_far_west',
    kind: 'chb_wall',
    name: 'West Road CHB Wall',
    x: -30.5,
    z: -1.5,
    w: 0.45,
    d: 4.0,
    h: 1.42,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),
  Object.freeze({
    id: 'chb_far_east',
    kind: 'chb_wall',
    name: 'East Road CHB Wall',
    x: 62.0,
    z: -1.5,
    w: 0.45,
    d: 4.0,
    h: 1.42,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),

  // Basketball Court Solid South Bleachers (waist-to-chest tactical cover along the plaza)
  Object.freeze({
    id: 'plaza_bleachers',
    kind: 'bleachers',
    name: 'Plaza Basketball Bleachers',
    x: 16.0,
    z: 23.6,
    w: 9.6,
    d: 1.25,
    h: 1.55,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),

  // Stacked Softdrink Crates & Iconic Blue 200L Water Drums
  Object.freeze({
    id: 'crates_sari',
    kind: 'crate_cluster',
    name: 'Sari-Sari Crates & Water Drum',
    x: -14.6,
    z: 0.6,
    w: 1.5,
    d: 1.25,
    h: 1.28,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),
  Object.freeze({
    id: 'crates_palengke',
    kind: 'crate_cluster',
    name: 'Palengke Crates & Water Drum',
    x: 46.5,
    z: 0.6,
    w: 1.5,
    d: 1.25,
    h: 1.28,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),
  Object.freeze({
    id: 'crates_karinderya',
    kind: 'crate_cluster',
    name: 'Karinderya Water Drums',
    x: -14.2,
    z: 20.0,
    w: 1.5,
    d: 1.25,
    h: 1.28,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),
  Object.freeze({
    id: 'crates_panaderia',
    kind: 'crate_cluster',
    name: 'Panaderia Crates & Drum',
    x: 42.6,
    z: 20.0,
    w: 1.5,
    d: 1.25,
    h: 1.28,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),
  Object.freeze({
    id: 'crates_alley_1',
    kind: 'crate_cluster',
    name: 'Alley Water Drums & Crates',
    x: 5.3,
    z: -1.8,
    w: 1.4,
    d: 1.2,
    h: 1.26,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),
  Object.freeze({
    id: 'crates_alley_2',
    kind: 'crate_cluster',
    name: 'East Alley Drums & Crates',
    x: 26.5,
    z: -1.8,
    w: 1.4,
    d: 1.2,
    h: 1.26,
    yaw: 0,
    solid: true,
    coverType: 'low'
  }),

  // Outdoor Monoblock Dining Sets (decorative light street clutter outside eateries)
  Object.freeze({
    id: 'monoblock_karinderya',
    kind: 'monoblock_set',
    name: 'Karinderya Monoblock Table',
    x: -18.8,
    z: 15.8,
    w: 1.4,
    d: 1.4,
    h: 0.85,
    yaw: 0,
    solid: false,
    coverType: 'none'
  }),
  Object.freeze({
    id: 'monoblock_sari',
    kind: 'monoblock_set',
    name: 'Sari-Sari Monoblock Table',
    x: -11.2,
    z: 2.8,
    w: 1.3,
    d: 1.3,
    h: 0.85,
    yaw: 0,
    solid: false,
    coverType: 'none'
  }),
  Object.freeze({
    id: 'monoblock_panaderia',
    kind: 'monoblock_set',
    name: 'Panaderia Monoblock Table',
    x: 47.2,
    z: 15.8,
    w: 1.4,
    d: 1.4,
    h: 0.85,
    yaw: 0,
    solid: false,
    coverType: 'none'
  }),

  // Town Welcome Arch ("MALIGAYANG PAGDATING · BRGY. SAN ISIDRO") spanning the West boulevard entrance
  // Overhead beam is high (4.6m); the two concrete pillars sit on the sidewalks as solid cover!
  Object.freeze({
    id: 'arch_west_north_pillar',
    kind: 'arch_pillar',
    name: 'Welcome Arch North Pillar',
    x: -29.2,
    z: 4.35,
    w: 0.95,
    d: 0.95,
    h: 4.8,
    yaw: 0,
    solid: true,
    coverType: 'full'
  }),
  Object.freeze({
    id: 'arch_west_south_pillar',
    kind: 'arch_pillar',
    name: 'Welcome Arch South Pillar',
    x: -29.2,
    z: 13.05,
    w: 0.95,
    d: 0.95,
    h: 4.8,
    yaw: 0,
    solid: true,
    coverType: 'full'
  }),
  Object.freeze({
    id: 'arch_east_north_pillar',
    kind: 'arch_pillar',
    name: 'East Arch North Pillar',
    x: 61.2,
    z: 4.35,
    w: 0.95,
    d: 0.95,
    h: 4.8,
    yaw: 0,
    solid: true,
    coverType: 'full'
  }),
  Object.freeze({
    id: 'arch_east_south_pillar',
    kind: 'arch_pillar',
    name: 'East Arch South Pillar',
    x: 61.2,
    z: 13.05,
    w: 0.95,
    d: 0.95,
    h: 4.8,
    yaw: 0,
    solid: true,
    coverType: 'full'
  })
]);

/**
 * Overhead town welcome arches (visual trusses connecting the pillar pairs above head height).
 */
export const WELCOME_ARCHES = Object.freeze([
  Object.freeze({ id: 'welcome_arch_west', x: -29.2, zNorth: 4.35, zSouth: 13.05, clearanceY: 4.4, label: 'BRGY. SAN ISIDRO' }),
  Object.freeze({ id: 'welcome_arch_east', x: 61.2, zNorth: 4.35, zSouth: 13.05, clearanceY: 4.4, label: 'MABUHAY!' })
]);

/**
 * Tropical Coconut Palm Trees (Niyog) framing the church, bahay kubo huts, and plaza.
 */
export const COCONUT_PALMS = Object.freeze([
  Object.freeze({ x: -29.5, z: -8.5, height: 6.2, leanX: 0.35, leanZ: 0.2 }),
  Object.freeze({ x: -17.5, z: -8.8, height: 5.8, leanX: -0.25, leanZ: 0.3 }),
  Object.freeze({ x: -13.5, z: -16.8, height: 6.4, leanX: 0.3, leanZ: -0.2 }),
  Object.freeze({ x: -4.8, z: -16.5, height: 5.6, leanX: -0.3, leanZ: 0.25 }),
  Object.freeze({ x: 9.8, z: -16.8, height: 6.1, leanX: 0.2, leanZ: 0.3 }),
  Object.freeze({ x: 20.5, z: -17.2, height: 5.9, leanX: -0.22, leanZ: 0.28 }),
  Object.freeze({ x: 41.2, z: -16.8, height: 6.5, leanX: 0.32, leanZ: -0.18 }),
  Object.freeze({ x: 59.5, z: -8.2, height: 6.0, leanX: -0.35, leanZ: 0.22 }),
  Object.freeze({ x: -24.0, z: 22.8, height: 5.8, leanX: 0.28, leanZ: -0.28 }),
  Object.freeze({ x: -13.0, z: 22.4, height: 6.2, leanX: -0.2, leanZ: -0.32 }),
  Object.freeze({ x: 5.8, z: 22.8, height: 6.0, leanX: 0.25, leanZ: -0.2 }),
  Object.freeze({ x: 26.8, z: 22.8, height: 6.1, leanX: -0.25, leanZ: -0.22 }),
  Object.freeze({ x: 41.5, z: 22.6, height: 5.7, leanX: 0.2, leanZ: -0.3 }),
  Object.freeze({ x: 53.5, z: 22.4, height: 6.3, leanX: -0.32, leanZ: -0.2 })
]);

/**
 * Overhead Fiesta Banderitas (festive triangular pennant garlands criss-crossing streets & plaza).
 */
export const FIESTA_BANDERITAS = Object.freeze([
  Object.freeze({ x1: -26.0, z1: 4.5, x2: -17.0, z2: 12.9, y: 4.35 }),
  Object.freeze({ x1: -17.0, z1: 4.5, x2: -6.0, z2: 12.9, y: 4.35 }),
  Object.freeze({ x1: -6.0, z1: 4.5, x2: 5.5, z2: 12.9, y: 4.35 }),
  Object.freeze({ x1: 5.5, z1: 4.5, x2: 16.0, z2: 12.9, y: 4.35 }),
  Object.freeze({ x1: 16.0, z1: 4.5, x2: 26.5, z2: 12.9, y: 4.35 }),
  Object.freeze({ x1: 26.5, z1: 4.5, x2: 37.5, z2: 12.9, y: 4.35 }),
  Object.freeze({ x1: 37.5, z1: 4.5, x2: 49.0, z2: 12.9, y: 4.35 }),
  Object.freeze({ x1: 49.0, z1: 4.5, x2: 59.0, z2: 12.9, y: 4.35 }),
  // Over the Barangay Basketball Court plaza
  Object.freeze({ x1: 9.2, z1: 16.8, x2: 22.8, z2: 23.0, y: 4.65 }),
  Object.freeze({ x1: 9.2, z1: 23.0, x2: 22.8, z2: 16.8, y: 4.65 })
]);

/**
 * Concrete Meralco-style electric utility poles running along the boulevard.
 */
export const UTILITY_POLES = Object.freeze([
  Object.freeze({ x: -24.5, z: 3.85 }),
  Object.freeze({ x: -8.5, z: 3.85 }),
  Object.freeze({ x: 8.5, z: 3.85 }),
  Object.freeze({ x: 24.5, z: 3.85 }),
  Object.freeze({ x: 40.5, z: 3.85 }),
  Object.freeze({ x: 56.5, z: 3.85 })
]);

const GROUND_BASE_Y = -0.18;

/**
 * Precomputed list of solid AABB obstacles (town buildings + solid street cover props)
 * used by collision resolution, projectile/bullet raycasts, and the AI tactical cover solver.
 */
export const FILIPINO_TOWN_OBSTACLES = Object.freeze([
  ...FILIPINO_BUILDINGS.filter((b) => b.solidFootprint).map((b) => {
    const effH = b.coverHeight ?? b.h;
    return Object.freeze({
      id: `town_${b.id}`,
      sourceId: b.id,
      kind: b.kind,
      name: b.name,
      category: 'building',
      x: b.x,
      y: GROUND_BASE_Y + effH * 0.5,
      z: b.z,
      w: b.w,
      h: effH,
      d: b.d,
      minX: b.x - b.w * 0.5,
      maxX: b.x + b.w * 0.5,
      minY: GROUND_BASE_Y,
      maxY: GROUND_BASE_Y + effH,
      minZ: b.z - b.d * 0.5,
      maxZ: b.z + b.d * 0.5,
      coverType: b.coverType || 'full',
      destructible: false
    });
  }),
  ...FILIPINO_PROPS.filter((p) => p.solid).map((p) =>
    Object.freeze({
      id: `prop_${p.id}`,
      sourceId: p.id,
      kind: p.kind,
      name: p.name,
      category: 'prop',
      x: p.x,
      y: GROUND_BASE_Y + p.h * 0.5,
      z: p.z,
      w: p.w,
      h: p.h,
      d: p.d,
      minX: p.x - p.w * 0.5,
      maxX: p.x + p.w * 0.5,
      minY: GROUND_BASE_Y,
      maxY: GROUND_BASE_Y + p.h,
      minZ: p.z - p.d * 0.5,
      maxZ: p.z + p.d * 0.5,
      coverType: p.coverType || 'low',
      destructible: false
    })
  )
]);

export function getTownCoverObstacles() {
  return FILIPINO_TOWN_OBSTACLES;
}

/**
 * Checks whether (x, z) falls inside any solid Filipino town building or solid prop footprint.
 */
export function isInsideTownObstacle(x, z, pad = 0.65, buildingsOnly = false) {
  for (let i = 0; i < FILIPINO_TOWN_OBSTACLES.length; i++) {
    const ob = FILIPINO_TOWN_OBSTACLES[i];
    if (buildingsOnly && ob.category !== 'building') continue;
    if (
      x >= ob.minX - pad &&
      x <= ob.maxX + pad &&
      z >= ob.minZ - pad &&
      z <= ob.maxZ + pad
    ) {
      return true;
    }
  }
  return false;
}

const CORE_HOUSE_BOUNDS = HOUSE_CONFIGS.map((cfg) => computeHouseBounds(cfg.offsetX, cfg.offsetZ));

/**
 * Checks whether (x, z) falls inside ANY building or solid obstacle across the
 * entire map (both the 4 core destructible houses and all Filipino town buildings/props).
 */
export function isInsideAnyStructure(x, z, pad = 0.65) {
  for (let i = 0; i < CORE_HOUSE_BOUNDS.length; i++) {
    const b = CORE_HOUSE_BOUNDS[i];
    if (x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad) {
      return true;
    }
  }
  return isInsideTownObstacle(x, z, pad, false);
}
