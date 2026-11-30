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
  Object.freeze({
    id: 'welcome_arch_west',
    x: -29.2,
    zNorth: 4.35,
    zSouth: 13.05,
    clearanceY: 4.4,
    label: 'BRGY. SAN ISIDRO',
    supportIds: Object.freeze(['prop_arch_west_north_pillar', 'prop_arch_west_south_pillar'])
  }),
  Object.freeze({
    id: 'welcome_arch_east',
    x: 61.2,
    zNorth: 4.35,
    zSouth: 13.05,
    clearanceY: 4.4,
    label: 'MABUHAY!',
    supportIds: Object.freeze(['prop_arch_east_north_pillar', 'prop_arch_east_south_pillar'])
  })
]);

/**
 * Destructible Basketball Court Hoops at West and East ends of the Barangay Basketball Court.
 */
export const BASKETBALL_HOOPS = Object.freeze([
  Object.freeze({ id: 'hoop_west', name: 'West Basketball Hoop', x: 16.0 - (14.4 * 0.5 - 0.35), z: 20.0, side: -1, w: 1.2, d: 1.8, h: 3.9 }),
  Object.freeze({ id: 'hoop_east', name: 'East Basketball Hoop', x: 16.0 + (14.4 * 0.5 - 0.35), z: 20.0, side: 1, w: 1.2, d: 1.8, h: 3.9 })
]);

/**
 * Tropical Coconut Palm Trees (Niyog) framing the church, bahay kubo huts, and plaza.
 */
export const COCONUT_PALMS = Object.freeze([
  Object.freeze({ id: 'palm_0', x: -29.5, z: -8.5, height: 6.2, leanX: 0.35, leanZ: 0.2 }),
  Object.freeze({ id: 'palm_1', x: -17.5, z: -8.8, height: 5.8, leanX: -0.25, leanZ: 0.3 }),
  Object.freeze({ id: 'palm_2', x: -13.5, z: -16.8, height: 6.4, leanX: 0.3, leanZ: -0.2 }),
  Object.freeze({ id: 'palm_3', x: -4.8, z: -16.5, height: 5.6, leanX: -0.3, leanZ: 0.25 }),
  Object.freeze({ id: 'palm_4', x: 9.8, z: -16.8, height: 6.1, leanX: 0.2, leanZ: 0.3 }),
  Object.freeze({ id: 'palm_5', x: 20.5, z: -17.2, height: 5.9, leanX: -0.22, leanZ: 0.28 }),
  Object.freeze({ id: 'palm_6', x: 41.2, z: -16.8, height: 6.5, leanX: 0.32, leanZ: -0.18 }),
  Object.freeze({ id: 'palm_7', x: 59.5, z: -8.2, height: 6.0, leanX: -0.35, leanZ: 0.22 }),
  Object.freeze({ id: 'palm_8', x: -24.0, z: 22.8, height: 5.8, leanX: 0.28, leanZ: -0.28 }),
  Object.freeze({ id: 'palm_9', x: -13.0, z: 22.4, height: 6.2, leanX: -0.2, leanZ: -0.32 }),
  Object.freeze({ id: 'palm_10', x: 5.8, z: 22.8, height: 6.0, leanX: 0.25, leanZ: -0.2 }),
  Object.freeze({ id: 'palm_11', x: 26.8, z: 22.8, height: 6.1, leanX: -0.25, leanZ: -0.22 }),
  Object.freeze({ id: 'palm_12', x: 41.5, z: 22.6, height: 5.7, leanX: 0.2, leanZ: -0.3 }),
  Object.freeze({ id: 'palm_13', x: 53.5, z: 22.4, height: 6.3, leanX: -0.32, leanZ: -0.2 })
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
  Object.freeze({ id: 'utility_pole_0', index: 0, x: -24.5, z: 3.85 }),
  Object.freeze({ id: 'utility_pole_1', index: 1, x: -8.5, z: 3.85 }),
  Object.freeze({ id: 'utility_pole_2', index: 2, x: 8.5, z: 3.85 }),
  Object.freeze({ id: 'utility_pole_3', index: 3, x: 24.5, z: 3.85 }),
  Object.freeze({ id: 'utility_pole_4', index: 4, x: 40.5, z: 3.85 }),
  Object.freeze({ id: 'utility_pole_5', index: 5, x: 56.5, z: 3.85 })
]);

const GROUND_BASE_Y = -0.18;

/**
 * Per-kind destruction profiles governing HP, material debris, progressive tier detachment,
 * flammability, fuel-tank blasts, water drum ruptures, and electrical arcs.
 */
export const TOWN_DESTRUCTION_SPECS = Object.freeze({
  simbahan: Object.freeze({
    maxHp: 3.6,
    materialType: 'masonry',
    flammable: false,
    fireDestroyable: false,
    hasRoofTier: true,
    hasUpperTier: true,
    glassCount: 8,
    rubbleCount: 16,
    timberCount: 6,
    windVulnerability: 0.72,
    floodVulnerability: 0.65,
    quakeVulnerability: 1.15
  }),
  barangay_hall: Object.freeze({
    maxHp: 3.0,
    materialType: 'masonry',
    flammable: false,
    fireDestroyable: false,
    hasRoofTier: true,
    hasUpperTier: true,
    glassCount: 8,
    rubbleCount: 14,
    timberCount: 4,
    windVulnerability: 0.85,
    floodVulnerability: 0.78,
    quakeVulnerability: 1.05
  }),
  bahay_na_bato: Object.freeze({
    maxHp: 2.8,
    materialType: 'mixed',
    flammable: true,
    fireDestroyable: true,
    hasRoofTier: true,
    hasUpperTier: true,
    glassCount: 10,
    rubbleCount: 12,
    timberCount: 10,
    windVulnerability: 0.92,
    floodVulnerability: 0.75,
    quakeVulnerability: 1.12
  }),
  palengke: Object.freeze({
    maxHp: 2.2,
    materialType: 'metal',
    flammable: true,
    fireDestroyable: false,
    hasRoofTier: true,
    hasUpperTier: true,
    glassCount: 0,
    rubbleCount: 10,
    timberCount: 8,
    windVulnerability: 1.35,
    floodVulnerability: 1.15,
    quakeVulnerability: 0.95
  }),
  sari_sari: Object.freeze({
    maxHp: 2.0,
    materialType: 'masonry',
    flammable: true,
    fireDestroyable: false,
    hasRoofTier: true,
    hasUpperTier: true,
    glassCount: 4,
    rubbleCount: 10,
    timberCount: 6,
    windVulnerability: 1.2,
    floodVulnerability: 1.1,
    quakeVulnerability: 1.0
  }),
  karinderya: Object.freeze({
    maxHp: 2.1,
    materialType: 'masonry',
    flammable: true,
    fireDestroyable: false,
    hasRoofTier: true,
    hasUpperTier: true,
    glassCount: 6,
    rubbleCount: 10,
    timberCount: 5,
    windVulnerability: 1.15,
    floodVulnerability: 1.05,
    quakeVulnerability: 1.0
  }),
  panaderia: Object.freeze({
    maxHp: 2.1,
    materialType: 'masonry',
    flammable: true,
    fireDestroyable: false,
    hasRoofTier: true,
    hasUpperTier: true,
    glassCount: 6,
    rubbleCount: 10,
    timberCount: 5,
    windVulnerability: 1.15,
    floodVulnerability: 1.05,
    quakeVulnerability: 1.0
  }),
  bahay_kubo: Object.freeze({
    maxHp: 1.35,
    materialType: 'wood',
    flammable: true,
    fireDestroyable: true,
    hasRoofTier: true,
    hasUpperTier: true,
    glassCount: 0,
    rubbleCount: 2,
    timberCount: 14,
    windVulnerability: 1.85,
    floodVulnerability: 1.7,
    quakeVulnerability: 1.15
  }),
  kiosko: Object.freeze({
    maxHp: 1.85,
    materialType: 'masonry',
    flammable: false,
    fireDestroyable: false,
    hasRoofTier: true,
    hasUpperTier: true,
    glassCount: 0,
    rubbleCount: 10,
    timberCount: 2,
    windVulnerability: 1.25,
    floodVulnerability: 0.95,
    quakeVulnerability: 1.05
  }),
  waiting_shed: Object.freeze({
    maxHp: 1.65,
    materialType: 'masonry',
    flammable: false,
    fireDestroyable: false,
    hasRoofTier: true,
    hasUpperTier: false,
    glassCount: 0,
    rubbleCount: 8,
    timberCount: 2,
    windVulnerability: 1.4,
    floodVulnerability: 1.2,
    quakeVulnerability: 0.95
  }),
  jeepney: Object.freeze({
    maxHp: 1.85,
    materialType: 'metal',
    flammable: true,
    fireDestroyable: true,
    explosive: true,
    blastRadius: 4.4,
    blastPower: 1.0,
    glassCount: 6,
    rubbleCount: 10,
    timberCount: 0,
    windVulnerability: 1.15,
    floodVulnerability: 1.35,
    quakeVulnerability: 0.45
  }),
  tricycle: Object.freeze({
    maxHp: 1.15,
    materialType: 'metal',
    flammable: true,
    fireDestroyable: true,
    explosive: true,
    blastRadius: 3.1,
    blastPower: 0.65,
    glassCount: 3,
    rubbleCount: 6,
    timberCount: 0,
    windVulnerability: 1.6,
    floodVulnerability: 1.75,
    quakeVulnerability: 0.55
  }),
  street_cart: Object.freeze({
    maxHp: 0.72,
    materialType: 'wood',
    flammable: true,
    fireDestroyable: true,
    glassCount: 5,
    rubbleCount: 2,
    timberCount: 8,
    windVulnerability: 2.1,
    floodVulnerability: 2.2,
    quakeVulnerability: 0.85
  }),
  chb_wall: Object.freeze({
    maxHp: 1.1,
    materialType: 'masonry',
    flammable: false,
    fireDestroyable: false,
    glassCount: 0,
    rubbleCount: 9,
    timberCount: 0,
    windVulnerability: 0.95,
    floodVulnerability: 1.45,
    quakeVulnerability: 1.45
  }),
  bleachers: Object.freeze({
    maxHp: 1.6,
    materialType: 'masonry',
    flammable: false,
    fireDestroyable: false,
    glassCount: 0,
    rubbleCount: 10,
    timberCount: 2,
    windVulnerability: 0.85,
    floodVulnerability: 1.2,
    quakeVulnerability: 1.1
  }),
  crate_cluster: Object.freeze({
    maxHp: 0.68,
    materialType: 'plastic',
    flammable: true,
    fireDestroyable: true,
    waterDrum: true,
    waterAmount: 1.85,
    glassCount: 4,
    rubbleCount: 6,
    timberCount: 2,
    windVulnerability: 2.0,
    floodVulnerability: 2.1,
    quakeVulnerability: 0.9
  }),
  monoblock_set: Object.freeze({
    maxHp: 0.35,
    materialType: 'plastic',
    flammable: true,
    fireDestroyable: true,
    glassCount: 0,
    rubbleCount: 5,
    timberCount: 0,
    windVulnerability: 2.6,
    floodVulnerability: 2.6,
    quakeVulnerability: 0.8
  }),
  arch_pillar: Object.freeze({
    maxHp: 1.6,
    materialType: 'masonry',
    flammable: false,
    fireDestroyable: false,
    glassCount: 0,
    rubbleCount: 8,
    timberCount: 0,
    windVulnerability: 0.9,
    floodVulnerability: 1.1,
    quakeVulnerability: 1.35
  }),
  welcome_arch: Object.freeze({
    maxHp: 1.3,
    materialType: 'metal',
    flammable: false,
    fireDestroyable: false,
    glassCount: 0,
    rubbleCount: 8,
    timberCount: 4,
    windVulnerability: 1.65,
    floodVulnerability: 0.45,
    quakeVulnerability: 1.4
  }),
  basketball_hoop: Object.freeze({
    maxHp: 0.85,
    materialType: 'metal',
    flammable: false,
    fireDestroyable: false,
    glassCount: 6,
    rubbleCount: 5,
    timberCount: 0,
    windVulnerability: 1.4,
    floodVulnerability: 1.0,
    quakeVulnerability: 1.05
  }),
  coconut_palm: Object.freeze({
    maxHp: 0.9,
    materialType: 'wood',
    flammable: true,
    fireDestroyable: true,
    glassCount: 0,
    rubbleCount: 3,
    timberCount: 8,
    windVulnerability: 1.75,
    floodVulnerability: 1.35,
    quakeVulnerability: 0.95
  }),
  utility_pole: Object.freeze({
    maxHp: 1.15,
    materialType: 'masonry',
    flammable: false,
    fireDestroyable: false,
    electrical: true,
    glassCount: 0,
    rubbleCount: 6,
    timberCount: 3,
    windVulnerability: 1.45,
    floodVulnerability: 1.2,
    quakeVulnerability: 1.35
  })
});

function getSpecForKind(kind) {
  return TOWN_DESTRUCTION_SPECS[kind] || TOWN_DESTRUCTION_SPECS.chb_wall;
}

/**
 * Precomputed list of solid destructible AABB obstacles (town buildings + solid street cover props)
 * used by collision resolution, projectile/bullet raycasts, and the AI tactical cover solver.
 */
export const FILIPINO_TOWN_OBSTACLES = Object.freeze([
  ...FILIPINO_BUILDINGS.filter((b) => b.solidFootprint).map((b) => {
    const effH = b.coverHeight ?? b.h;
    const spec = getSpecForKind(b.kind);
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
      fullH: b.towerHeight ?? b.h,
      d: b.d,
      minX: b.x - b.w * 0.5,
      maxX: b.x + b.w * 0.5,
      minY: GROUND_BASE_Y,
      maxY: GROUND_BASE_Y + effH,
      minZ: b.z - b.d * 0.5,
      maxZ: b.z + b.d * 0.5,
      coverType: b.coverType || 'full',
      solid: true,
      destructible: true,
      maxHp: spec.maxHp,
      materialType: spec.materialType,
      flammable: Boolean(spec.flammable),
      fireDestroyable: Boolean(spec.fireDestroyable),
      hasRoofTier: Boolean(spec.hasRoofTier),
      hasUpperTier: Boolean(spec.hasUpperTier),
      debrisColor: b.wallColor ?? 0x94a3b8,
      roofColor: b.roofColor ?? 0x64748b
    });
  }),
  ...FILIPINO_PROPS.filter((p) => p.solid).map((p) => {
    const spec = getSpecForKind(p.kind);
    return Object.freeze({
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
      fullH: p.h,
      d: p.d,
      minX: p.x - p.w * 0.5,
      maxX: p.x + p.w * 0.5,
      minY: GROUND_BASE_Y,
      maxY: GROUND_BASE_Y + p.h,
      minZ: p.z - p.d * 0.5,
      maxZ: p.z + p.d * 0.5,
      coverType: p.coverType || 'low',
      solid: true,
      destructible: true,
      maxHp: spec.maxHp,
      materialType: spec.materialType,
      flammable: Boolean(spec.flammable),
      fireDestroyable: Boolean(spec.fireDestroyable),
      explosive: Boolean(spec.explosive),
      waterDrum: Boolean(spec.waterDrum),
      debrisColor: p.bodyColor ?? p.cartColor ?? 0x94a3b8,
      roofColor: p.canopyColor ?? p.umbrellaColor ?? p.stripeColor ?? 0x64748b
    });
  })
]);

export function getTownCoverObstacles(townState = null) {
  if (townState && Array.isArray(townState.solidObstacles)) {
    return townState.solidObstacles;
  }
  return FILIPINO_TOWN_OBSTACLES;
}

/**
 * Creates mutable runtime destruction state for ALL Filipino town buildings, solid cover props,
 * light street furniture (monoblocks), basketball hoops, overhead welcome arches, coconut palms,
 * and concrete utility poles.
 */
export function createFilipinoTownState() {
  const objects = [];
  const solidObstacles = [];
  const byId = new Map();

  const register = (entry) => {
    const spec = getSpecForKind(entry.kind);
    const maxHp = entry.maxHp ?? spec.maxHp ?? 1.0;
    const obj = {
      ...entry,
      destructible: true,
      maxHp,
      hp: maxHp,
      integrity: 1.0,
      destroyed: false,
      roofDestroyed: false,
      upperDestroyed: false,
      burning: false,
      burnTemp: 22,
      wetness: 0,
      charAmount: 0,
      hitFlash: 0,
      collapseReason: null,
      materialType: entry.materialType ?? spec.materialType ?? 'masonry',
      flammable: entry.flammable ?? Boolean(spec.flammable),
      fireDestroyable: entry.fireDestroyable ?? Boolean(spec.fireDestroyable),
      explosive: entry.explosive ?? Boolean(spec.explosive),
      blastRadius: entry.blastRadius ?? spec.blastRadius ?? 0,
      blastPower: entry.blastPower ?? spec.blastPower ?? 0,
      waterDrum: entry.waterDrum ?? Boolean(spec.waterDrum),
      waterAmount: entry.waterAmount ?? spec.waterAmount ?? 0,
      electrical: entry.electrical ?? Boolean(spec.electrical),
      hasRoofTier: entry.hasRoofTier ?? Boolean(spec.hasRoofTier),
      hasUpperTier: entry.hasUpperTier ?? Boolean(spec.hasUpperTier),
      glassCount: spec.glassCount ?? 0,
      rubbleCount: spec.rubbleCount ?? 6,
      timberCount: spec.timberCount ?? 0,
      windVulnerability: spec.windVulnerability ?? 1.0,
      floodVulnerability: spec.floodVulnerability ?? 1.0,
      quakeVulnerability: spec.quakeVulnerability ?? 1.0
    };
    objects.push(obj);
    byId.set(obj.id, obj);
    if (obj.solid) {
      solidObstacles.push(obj);
    }
    return obj;
  };

  // 1. Solid buildings & solid cover props
  for (let i = 0; i < FILIPINO_TOWN_OBSTACLES.length; i++) {
    register({ ...FILIPINO_TOWN_OBSTACLES[i] });
  }

  // 2. Non-solid destructible props (monoblock dining sets)
  for (let i = 0; i < FILIPINO_PROPS.length; i++) {
    const p = FILIPINO_PROPS[i];
    if (p.solid) continue;
    register({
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
      fullH: p.h,
      d: p.d,
      minX: p.x - p.w * 0.5,
      maxX: p.x + p.w * 0.5,
      minY: GROUND_BASE_Y,
      maxY: GROUND_BASE_Y + p.h,
      minZ: p.z - p.d * 0.5,
      maxZ: p.z + p.d * 0.5,
      coverType: 'none',
      solid: false,
      debrisColor: 0xf1f5f9,
      roofColor: 0xef4444
    });
  }

  // 3. Basketball court hoops
  for (let i = 0; i < BASKETBALL_HOOPS.length; i++) {
    const hp = BASKETBALL_HOOPS[i];
    register({
      id: `hoop_${hp.id}`,
      sourceId: hp.id,
      kind: 'basketball_hoop',
      name: hp.name,
      category: 'hoop',
      x: hp.x,
      y: GROUND_BASE_Y + hp.h * 0.5,
      z: hp.z,
      w: hp.w,
      h: hp.h,
      fullH: hp.h,
      d: hp.d,
      minX: hp.x - hp.w * 0.5,
      maxX: hp.x + hp.w * 0.5,
      minY: GROUND_BASE_Y,
      maxY: GROUND_BASE_Y + hp.h,
      minZ: hp.z - hp.d * 0.5,
      maxZ: hp.z + hp.d * 0.5,
      coverType: 'none',
      solid: false,
      debrisColor: 0x334155,
      roofColor: 0xf8fafc
    });
  }

  // 4. Overhead Welcome Arches (structurally supported by their pillar pairs!)
  for (let i = 0; i < WELCOME_ARCHES.length; i++) {
    const arch = WELCOME_ARCHES[i];
    const span = Math.abs(arch.zSouth - arch.zNorth);
    const midZ = (arch.zNorth + arch.zSouth) * 0.5;
    register({
      id: `arch_${arch.id}`,
      sourceId: arch.id,
      kind: 'welcome_arch',
      name: `Welcome Arch (${arch.label})`,
      category: 'arch',
      x: arch.x,
      y: GROUND_BASE_Y + arch.clearanceY + 0.45,
      z: midZ,
      w: 0.9,
      h: 1.0,
      fullH: arch.clearanceY + 1.0,
      d: span + 0.8,
      minX: arch.x - 0.45,
      maxX: arch.x + 0.45,
      minY: GROUND_BASE_Y + arch.clearanceY,
      maxY: GROUND_BASE_Y + arch.clearanceY + 1.0,
      minZ: arch.zNorth - 0.4,
      maxZ: arch.zSouth + 0.4,
      coverType: 'none',
      solid: false,
      supportIds: [...arch.supportIds],
      debrisColor: 0x1d4ed8,
      roofColor: 0xfacc15
    });
  }

  // 5. Tropical Coconut Palms
  for (let i = 0; i < COCONUT_PALMS.length; i++) {
    const palm = COCONUT_PALMS[i];
    register({
      id: `palm_${palm.id}`,
      sourceId: palm.id,
      kind: 'coconut_palm',
      name: 'Coconut Palm',
      category: 'palm',
      x: palm.x,
      y: GROUND_BASE_Y + palm.height * 0.5,
      z: palm.z,
      w: 0.85,
      h: palm.height,
      fullH: palm.height,
      d: 0.85,
      radius: 0.36,
      minX: palm.x - 0.425,
      maxX: palm.x + 0.425,
      minY: GROUND_BASE_Y,
      maxY: GROUND_BASE_Y + palm.height,
      minZ: palm.z - 0.425,
      maxZ: palm.z + 0.425,
      coverType: 'none',
      solid: false,
      debrisColor: 0x6b4f35,
      roofColor: 0x15803d
    });
  }

  // 6. Concrete Utility Poles
  for (let i = 0; i < UTILITY_POLES.length; i++) {
    const up = UTILITY_POLES[i];
    register({
      id: `pole_${up.id}`,
      sourceId: up.id,
      poleIndex: up.index,
      kind: 'utility_pole',
      name: 'Electric Utility Pole',
      category: 'utility_pole',
      x: up.x,
      y: GROUND_BASE_Y + 3.2,
      z: up.z,
      w: 0.65,
      h: 6.4,
      fullH: 6.4,
      d: 0.65,
      radius: 0.32,
      minX: up.x - 0.325,
      maxX: up.x + 0.325,
      minY: GROUND_BASE_Y,
      maxY: GROUND_BASE_Y + 6.4,
      minZ: up.z - 0.325,
      maxZ: up.z + 0.325,
      coverType: 'none',
      solid: false,
      debrisColor: 0x94a3b8,
      roofColor: 0x5c3a21
    });
  }

  return {
    objects,
    solidObstacles,
    byId
  };
}

/**
 * Returns active (non-destroyed) solid town obstacles from a mutable town state.
 */
export function getActiveTownObstacles(townState) {
  if (!townState || !Array.isArray(townState.solidObstacles)) {
    return FILIPINO_TOWN_OBSTACLES;
  }
  return townState.solidObstacles.filter((o) => !o.destroyed);
}

/**
 * Computes closest-point 3D distance from a point (px, py, pz) to a town object's AABB.
 */
export function distanceToTownObjectAABB(obj, px, py, pz) {
  const cx = Math.max(obj.minX, Math.min(obj.maxX, px));
  const cy = Math.max(obj.minY, Math.min(obj.maxY, py));
  const cz = Math.max(obj.minZ, Math.min(obj.maxZ, pz));
  return Math.hypot(px - cx, py - cy, pz - cz);
}

/**
 * Applies damage to a destructible Filipino town building or object, handling
 * progressive roof/upper tier detachment, vehicle/structure ignition, collapse,
 * and dependent structure cascades (e.g. Welcome Arch collapsing when a pillar breaks).
 */
export function damageTownObject(townState, idOrObj, amount, opts = {}) {
  const empty = {
    hit: false,
    damaged: false,
    destroyed: false,
    roofDetached: false,
    upperDetached: false,
    ignited: false,
    explosiveTriggered: false,
    waterReleased: false,
    electricalArc: false,
    cascaded: [],
    obj: null
  };
  if (!townState || amount <= 0) return empty;
  const obj = typeof idOrObj === 'string' ? townState.byId.get(idOrObj) : idOrObj;
  if (!obj || obj.destroyed) return empty;

  const reason = opts.reason || 'breach';
  const prevIntegrity = obj.integrity;
  obj.hp = Math.max(0, obj.hp - amount);
  obj.integrity = obj.maxHp > 0 ? obj.hp / obj.maxHp : 0;
  obj.hitFlash = 1.0;

  if (reason === 'fire' || reason === 'blast' || reason === 'meteor' || reason === 'explosion') {
    obj.charAmount = Math.min(1.0, obj.charAmount + amount * (reason === 'fire' ? 0.55 : 0.4));
  }

  let roofDetached = false;
  let upperDetached = false;
  let ignited = false;

  if (obj.hasRoofTier && !obj.roofDestroyed && (obj.integrity <= 0.48 || (opts.roofBias && obj.integrity <= 0.68))) {
    obj.roofDestroyed = true;
    roofDetached = true;
  }
  if (obj.hasUpperTier && !obj.upperDestroyed && obj.integrity <= 0.32) {
    obj.upperDestroyed = true;
    upperDetached = true;
  }

  // Vehicles catch fire when critically damaged before exploding
  if (obj.explosive && !obj.burning && obj.integrity <= 0.45 && obj.integrity > 0 && obj.wetness < 0.55) {
    obj.burning = true;
    obj.burnTemp = Math.max(obj.burnTemp, 420);
    ignited = true;
  } else if (
    obj.flammable &&
    !obj.burning &&
    obj.wetness < 0.55 &&
    (reason === 'blast' || reason === 'meteor' || reason === 'explosion') &&
    amount >= 0.25
  ) {
    obj.burning = true;
    obj.burnTemp = Math.max(obj.burnTemp, 380);
    ignited = true;
  }

  let destroyed = false;
  let explosiveTriggered = false;
  let waterReleased = false;
  let electricalArc = false;
  const cascaded = [];

  if (obj.hp <= 0) {
    obj.hp = 0;
    obj.integrity = 0;
    obj.destroyed = true;
    obj.roofDestroyed = true;
    obj.upperDestroyed = true;
    obj.burning = false;
    obj.collapseReason = reason;
    destroyed = true;
    explosiveTriggered = Boolean(obj.explosive);
    waterReleased = Boolean(obj.waterDrum);
    electricalArc = Boolean(obj.electrical);

    // Cascade collapse to any structure supported by this object (e.g. Welcome Arch overhead beam)
    for (let i = 0; i < townState.objects.length; i++) {
      const dep = townState.objects[i];
      if (!dep || dep.destroyed || !dep.supportIds) continue;
      if (dep.supportIds.includes(obj.id)) {
        const sub = damageTownObject(townState, dep, dep.maxHp + 1.0, { reason: 'collapse' });
        if (sub.destroyed) {
          cascaded.push(sub);
        }
      }
    }
  }

  return {
    hit: true,
    damaged: obj.integrity < prevIntegrity,
    destroyed,
    roofDetached,
    upperDetached,
    ignited,
    explosiveTriggered,
    waterReleased,
    electricalArc,
    cascaded,
    obj
  };
}

/**
 * Ignites a flammable Filipino town building or object (Bahay Kubo, Bahay na Bato,
 * Jeepneys, Tricycles, Street Carts, Crates, Monoblocks, Coconut Palms, Shops).
 */
export function igniteTownObject(townState, idOrObj, temp = 380) {
  if (!townState) return false;
  const obj = typeof idOrObj === 'string' ? townState.byId.get(idOrObj) : idOrObj;
  if (!obj || obj.destroyed || !obj.flammable || obj.wetness >= 0.55) return false;
  obj.burning = true;
  obj.burnTemp = Math.max(obj.burnTemp, temp);
  return true;
}

/**
 * Applies water spray / flood soaking to a town object, extinguishing flames and cooling it.
 */
export function extinguishTownObject(townState, idOrObj, waterAmount = 0.25) {
  if (!townState) return false;
  const obj = typeof idOrObj === 'string' ? townState.byId.get(idOrObj) : idOrObj;
  if (!obj || obj.destroyed) return false;
  const wasBurning = obj.burning;
  obj.wetness = Math.min(1.0, obj.wetness + waterAmount);
  if (obj.burning || obj.burnTemp > 90) {
    obj.burnTemp = Math.max(22, obj.burnTemp - waterAmount * 480);
    if (obj.burnTemp < 145 || obj.wetness >= 0.65) {
      obj.burning = false;
    }
  }
  return wasBurning && !obj.burning;
}

/**
 * Steps fire charring, burn damage, fire spread, wetness drying, and hit-flash decay
 * across all destructible Filipino town buildings & objects.
 */
export function stepTownObjects(townState, dt) {
  const results = [];
  if (!townState || dt <= 0) return results;
  const objs = townState.objects;

  for (let i = 0; i < objs.length; i++) {
    const obj = objs[i];
    if (obj.hitFlash > 0) {
      obj.hitFlash = Math.max(0, obj.hitFlash - dt * 4.5);
    }
    if (obj.destroyed) continue;

    if (obj.wetness > 0 && !obj.burning) {
      obj.wetness = Math.max(0, obj.wetness - dt * 0.04);
    }

    if (!obj.burning) {
      if (obj.burnTemp > 22) {
        obj.burnTemp = Math.max(22, obj.burnTemp - dt * 28);
      }
      continue;
    }

    // Active fire heats, chars, and damages flammable buildings & objects
    obj.burnTemp = Math.min(760, obj.burnTemp + dt * 32);
    obj.charAmount = Math.min(1.0, obj.charAmount + dt * 0.14);

    // Fire destroys wooden/nipa/plastic/vehicle objects; masonry shops weaken down to 0.42 integrity
    const burnRate = obj.explosive
      ? 0.22
      : (obj.kind === 'bahay_kubo' || obj.kind === 'street_cart' || obj.kind === 'monoblock_set' || obj.kind === 'coconut_palm'
        ? 0.19
        : (obj.fireDestroyable ? 0.12 : 0.08));

    const minFloorHp = obj.fireDestroyable ? 0 : obj.maxHp * 0.42;
    const rawDmg = burnRate * dt;
    const allowedDmg = Math.max(0, Math.min(rawDmg, obj.hp - minFloorHp));
    if (allowedDmg > 0) {
      const res = damageTownObject(townState, obj, allowedDmg, { reason: 'fire' });
      if (res.destroyed || res.roofDetached || res.upperDetached) {
        results.push(res);
      }
    } else if (!obj.fireDestroyable && obj.charAmount >= 0.96) {
      // Masonry shop surface fire eventually burns out once timber trim is fully charred
      obj.burning = false;
    }

    // Spread fire to closely adjacent dry flammable town objects
    if (!obj.destroyed && obj.burnTemp > 340) {
      const spreadRange = 3.2;
      for (let j = 0; j < objs.length; j++) {
        if (i === j) continue;
        const other = objs[j];
        if (other.destroyed || other.burning || !other.flammable || other.wetness >= 0.5) continue;
        const d = distanceToTownObjectAABB(other, obj.x, obj.y, obj.z);
        if (d < spreadRange) {
          other.burnTemp = Math.min(420, other.burnTemp + dt * 75 * (1 - d / spreadRange));
          if (other.burnTemp >= 280) {
            other.burning = true;
          }
        }
      }
    }
  }

  return results;
}

/**
 * Applies radial explosion damage (RPG, grenade, solvent BLEVE, exploding vehicle)
 * across all destructible Filipino town buildings & objects in blast radius.
 */
export function applyExplosionToTown(townState, origin, radius = 4.6, power = 1.15, opts = {}) {
  const results = [];
  if (!townState || !origin || radius <= 0 || power <= 0) return results;
  const ignoreId = opts.ignoreId || null;
  const reason = opts.reason || 'blast';
  const ox = origin.x ?? 0;
  const oy = origin.y ?? 0.5;
  const oz = origin.z ?? 0;

  for (let i = 0; i < townState.objects.length; i++) {
    const obj = townState.objects[i];
    if (!obj || obj.destroyed || obj.id === ignoreId) continue;
    const dist = distanceToTownObjectAABB(obj, ox, oy, oz);
    if (dist > radius) continue;
    const falloff = Math.max(0.18, 1.0 - dist / radius);
    const dmg = power * falloff;
    const res = damageTownObject(townState, obj, dmg, {
      reason,
      roofBias: oy > obj.minY + obj.h * 0.65
    });
    if (res.hit) {
      results.push({ ...res, dist, falloff, damage: dmg });
    }
  }
  return results;
}

/**
 * Applies meteor crater vaporization & blast overpressure across all Filipino town buildings & objects.
 */
export function applyMeteorToTown(townState, origin, craterRadius = 3.2, blastRadius = 12.5) {
  const results = [];
  if (!townState || !origin) return results;
  const ox = origin.x ?? 0;
  const oy = origin.y ?? 0;
  const oz = origin.z ?? 0;

  for (let i = 0; i < townState.objects.length; i++) {
    const obj = townState.objects[i];
    if (!obj || obj.destroyed) continue;
    const dist = distanceToTownObjectAABB(obj, ox, oy, oz);
    if (dist > blastRadius) continue;

    let dmg;
    if (dist <= craterRadius) {
      dmg = obj.maxHp + 2.0; // Total crater vaporization
    } else {
      const t = 1.0 - (dist - craterRadius) / Math.max(0.5, blastRadius - craterRadius);
      dmg = Math.max(0.15, t * t * 3.8);
    }
    const res = damageTownObject(townState, obj, dmg, { reason: 'meteor', roofBias: true });
    if (res.hit) {
      results.push({ ...res, dist, damage: dmg });
    }
  }
  return results;
}

/**
 * Applies tornado aerodynamic wind-load damage to Filipino town buildings & objects.
 * Uses a supplied wind sampling function `(pos) => { inInfluence, speed, normDist, vx, vy, vz }`.
 */
export function applyTornadoToTown(townState, tornado, computeWindAt, dt) {
  const results = [];
  if (!townState || !tornado || !tornado.active || tornado.intensity <= 0.05 || dt <= 0) return results;
  const maxReach = (tornado.outerRadius ?? 9.5) + 6.5;

  for (let i = 0; i < townState.objects.length; i++) {
    const obj = townState.objects[i];
    if (!obj || obj.destroyed) continue;
    const dx = tornado.x - obj.x;
    const dz = tornado.z - obj.z;
    if (dx * dx + dz * dz > maxReach * maxReach) continue;

    const samplePos = { x: obj.x, y: Math.max(0.5, obj.y), z: obj.z };
    const wind = computeWindAt(tornado, samplePos);
    if (!wind || !wind.inInfluence) continue;

    // Firenado / waterspout interaction
    if (obj.burning) {
      tornado.fireIntensity = Math.min(1.0, (tornado.fireIntensity ?? 0) + dt * 1.1);
    } else if ((tornado.fireIntensity ?? 0) > 0.35 && obj.flammable && obj.wetness < 0.35 && wind.normDist < 0.6) {
      obj.burnTemp += dt * 140 * tornado.fireIntensity;
      if (obj.burnTemp >= 280) obj.burning = true;
    }
    if ((tornado.waterIntensity ?? 0) > 0.22 && wind.normDist < 0.65) {
      extinguishTownObject(townState, obj, dt * 0.45 * tornado.waterIntensity);
    }

    if (wind.speed < 8.5) continue;
    const windFactor = Math.min(2.4, (wind.speed - 7.5) / 14.0);
    const dmg = 0.34 * windFactor * (obj.windVulnerability ?? 1.0) * tornado.intensity * dt;
    if (dmg <= 0) continue;

    const res = damageTownObject(townState, obj, dmg, { reason: 'tornado', roofBias: true });
    if (res.hit) {
      results.push({ ...res, wind, damage: dmg });
    }
  }
  return results;
}

/**
 * Applies flash-flood hydrodynamic bore ramming & soaking to Filipino town buildings & objects.
 */
export function applyFloodToTown(townState, flood, computeSurfaceAt, dt) {
  const results = [];
  if (!townState || !flood || !flood.active || flood.intensity <= 0.05 || dt <= 0) return results;

  for (let i = 0; i < townState.objects.length; i++) {
    const obj = townState.objects[i];
    if (!obj || obj.destroyed) continue;
    const surf = computeSurfaceAt(flood, obj.x, obj.z);
    if (!surf || !surf.active || surf.depth < 0.4) continue;

    // Floodwater extinguishes fires on submerged structures
    if (surf.surfaceY > obj.minY + 0.25) {
      extinguishTownObject(townState, obj, dt * 0.75);
    }

    if (obj.minY > surf.surfaceY) continue; // Overhead welcome arches stay above shallow water
    const depthFactor = Math.min(1.6, (surf.depth - 0.35) / 1.6);
    const crestBoost = 1.0 + (surf.crestFactor ?? 0) * 2.2;
    const dmg = 0.22 * depthFactor * crestBoost * (obj.floodVulnerability ?? 1.0) * flood.intensity * dt;
    if (dmg <= 0) continue;

    const res = damageTownObject(townState, obj, dmg, { reason: 'flood' });
    if (res.hit) {
      results.push({ ...res, surf, damage: dmg });
    }
  }
  return results;
}

/**
 * Applies earthquake seismic base-shear damage to Filipino town buildings & objects.
 */
export function applyEarthquakeToTown(townState, quake, computeGroundAccel, dt) {
  const results = [];
  if (!townState || !quake || !quake.active || quake.intensity <= 0.08 || dt <= 0) return results;

  for (let i = 0; i < townState.objects.length; i++) {
    const obj = townState.objects[i];
    if (!obj || obj.destroyed) continue;
    const g = computeGroundAccel(quake, obj.x, obj.z, Math.max(0.5, obj.fullH ?? obj.h));
    if (!g || g.accelMag < 4.5) continue;

    const excess = (g.accelMag - 4.5) / 10.0;
    const heightAmp = 0.75 + Math.min(1.1, (obj.fullH ?? obj.h) * 0.14);
    const dmg = 0.24 * excess * heightAmp * (obj.quakeVulnerability ?? 1.0) * quake.intensity * dt;
    if (dmg <= 0) continue;

    const res = damageTownObject(townState, obj, dmg, { reason: 'earthquake' });
    if (res.hit) {
      results.push({ ...res, groundAccel: g, damage: dmg });
    }
  }
  return results;
}

/**
 * Checks whether (x, z) falls inside any intact solid Filipino town building or solid prop footprint.
 */
export function isInsideTownObstacle(x, z, pad = 0.65, buildingsOnly = false, townState = null) {
  const list = townState && Array.isArray(townState.solidObstacles)
    ? townState.solidObstacles
    : FILIPINO_TOWN_OBSTACLES;
  for (let i = 0; i < list.length; i++) {
    const ob = list[i];
    if (ob.destroyed) continue;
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
 * Checks whether (x, z) falls inside ANY intact building or solid obstacle across the
 * entire map (both the 4 core destructible houses and all Filipino town buildings/props).
 */
export function isInsideAnyStructure(x, z, pad = 0.65, townState = null) {
  for (let i = 0; i < CORE_HOUSE_BOUNDS.length; i++) {
    const b = CORE_HOUSE_BOUNDS[i];
    if (x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad) {
      return true;
    }
  }
  return isInsideTownObstacle(x, z, pad, false, townState);
}
