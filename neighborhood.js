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
    wallTint: 0xfffef8,
    wallRubbleColor: 0xe6eef8,
    slabTint: 0xfff5dc,
    roofColor: 0x1d4ed8,
    trimColor: 0x00d4ff,
    sofaTint: 0xff5a8a,
    rugTint: 0x7ef9ff,
    bedTint: 0xffe66d,
    beanbagTint: 0xff5a1f,
    bagTint: 0xff1e8a,
    artAccentA: '#00d4ff',
    artAccentB: '#ff1e8a',
    roofFeature: 'none'
  },
  {
    index: 1,
    name: 'House 2',
    style: 'Craftsman',
    offsetX: HOUSE_SPACING,
    offsetZ: 0,
    variant: 1,
    wallTint: 0xfff3b8,
    wallRubbleColor: 0xfde08c,
    slabTint: 0xffebc2,
    roofColor: 0xff4d4f,
    trimColor: 0xffffff,
    sofaTint: 0x38d9ff,
    rugTint: 0xffd166,
    bedTint: 0xb8ff52,
    beanbagTint: 0x00e5a0,
    bagTint: 0x3b82f6,
    artAccentA: '#ff6b00',
    artAccentB: '#00d4ff',
    roofFeature: 'chimney'
  },
  {
    index: 2,
    name: 'House 3',
    style: 'Nordic Loft',
    offsetX: HOUSE_SPACING * 2,
    offsetZ: 0,
    variant: 2,
    wallTint: 0xcffef0,
    wallRubbleColor: 0x99f6e4,
    slabTint: 0xf7fbff,
    roofColor: 0x7c3aed,
    trimColor: 0xffe600,
    sofaTint: 0xc084fc,
    rugTint: 0xf472b6,
    bedTint: 0x7dd3fc,
    beanbagTint: 0xa3ff00,
    bagTint: 0xd946ef,
    artAccentA: '#a3ff00',
    artAccentB: '#ff1e8a',
    roofFeature: 'skylight'
  },
  {
    index: 3,
    name: 'House 4',
    style: 'Clay Loft',
    offsetX: HOUSE_SPACING * 3,
    offsetZ: 0,
    variant: 3,
    wallTint: 0xffd9cc,
    wallRubbleColor: 0xfeb8a4,
    slabTint: 0xfef0dc,
    roofColor: 0x0f766e,
    trimColor: 0xff5a1f,
    sofaTint: 0xfacc15,
    rugTint: 0x67e8f9,
    bedTint: 0xfda4af,
    beanbagTint: 0x38bdf8,
    bagTint: 0xff5a1f,
    artAccentA: '#ff5a1f',
    artAccentB: '#a3ff00',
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
