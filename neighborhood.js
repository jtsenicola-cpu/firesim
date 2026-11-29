/**
 * Pure neighborhood layout configuration & spatial house lookup helpers.
 * Zero Three.js or DOM dependencies so it can be unit-tested in Node.js.
 */

export const HOUSE_WIDTH = 8.2;
export const HOUSE_DEPTH = 5.8;
export const HOUSE_SPACING = 10.6;

export const HOUSE_CONFIGS = [
  {
    index: 0,
    name: 'House 1',
    style: 'Townhouse',
    offsetX: 0,
    offsetZ: 0,
    variant: 0,
    wallTint: 0xffffff,
    wallRubbleColor: 0xd1d6de,
    slabTint: 0xffffff,
    roofColor: 0x1e293b,
    trimColor: 0xf8fafc,
    sofaTint: 0xffffff,
    rugTint: 0xffffff,
    bedTint: 0xffffff,
    beanbagTint: 0xd97757,
    bagTint: 0xb94a5a,
    artAccentA: '#0284c7',
    artAccentB: '#f97316',
    roofFeature: 'none'
  },
  {
    index: 1,
    name: 'House 2',
    style: 'Craftsman',
    offsetX: HOUSE_SPACING,
    offsetZ: 0,
    variant: 1,
    wallTint: 0xf3e4ce,
    wallRubbleColor: 0xd8c3a8,
    slabTint: 0xebd8c0,
    roofColor: 0x4c231c,
    trimColor: 0xfef3c7,
    sofaTint: 0xd8a88c,
    rugTint: 0xf2dfc4,
    bedTint: 0xf7ecd8,
    beanbagTint: 0x9cb380,
    bagTint: 0x7a8fa6,
    artAccentA: '#b45309',
    artAccentB: '#0f766e',
    roofFeature: 'chimney'
  },
  {
    index: 2,
    name: 'House 3',
    style: 'Nordic Loft',
    offsetX: HOUSE_SPACING * 2,
    offsetZ: 0,
    variant: 2,
    wallTint: 0xd7e6e0,
    wallRubbleColor: 0xb6cbc3,
    slabTint: 0xf5efe6,
    roofColor: 0x1e353b,
    trimColor: 0xf8fafc,
    sofaTint: 0x9fb8cc,
    rugTint: 0xdce6ed,
    bedTint: 0xdfe8f2,
    beanbagTint: 0x7c98b6,
    bagTint: 0x9b82a8,
    artAccentA: '#0d9488',
    artAccentB: '#e11d48',
    roofFeature: 'skylight'
  },
  {
    index: 3,
    name: 'House 4',
    style: 'Clay Loft',
    offsetX: HOUSE_SPACING * 3,
    offsetZ: 0,
    variant: 3,
    wallTint: 0xe8d2c6,
    wallRubbleColor: 0xc9b1a3,
    slabTint: 0xdfd0c2,
    roofColor: 0x2c221e,
    trimColor: 0xf5f0eb,
    sofaTint: 0xc9b4b0,
    rugTint: 0xe6dcd5,
    bedTint: 0xf2dfe3,
    beanbagTint: 0xb88ea8,
    bagTint: 0xa6635c,
    artAccentA: '#c2410c',
    artAccentB: '#ca8a04',
    roofFeature: 'hvac'
  }
];

export function computeHouseBounds(offsetX = 0, offsetZ = 0) {
  return {
    minX: offsetX - HOUSE_WIDTH * 0.5,
    maxX: offsetX + HOUSE_WIDTH * 0.5,
    minZ: offsetZ - HOUSE_DEPTH * 0.5,
    maxZ: offsetZ + HOUSE_DEPTH * 0.5
  };
}

export function findHouseAt(houses, x, z) {
  for (let i = 0; i < houses.length; i++) {
    const h = houses[i];
    const b = h.bounds ?? computeHouseBounds(h.offsetX ?? 0, h.offsetZ ?? 0);
    if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) {
      return h;
    }
  }
  return null;
}
