/**
 * Pure 3D Terrain Deformation engine (zero Three.js or DOM dependencies).
 * Tracks ground blast craters from strong explosives (meteors, RPGs, frag grenades,
 * solvent BLEVEs, exploding vehicles) with parabolic crater bowls + raised earthen rims.
 */
export class TerrainDeformer {
  constructor({ baseY = -0.185, maxDepth = 2.4, maxCraters = 48 } = {}) {
    this.baseY = baseY;
    this.maxDepth = maxDepth;
    this.maxCraters = maxCraters;
    this.craters = [];
  }

  /**
   * Carves a physical crater dent into the earth at (x, z).
   * Returns the created crater descriptor, or null if blast is too weak.
   */
  carveCrater(x, z, radius = 2.6, depth = 0.52) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    const r = Math.max(0.6, Math.min(14.0, Number(radius) || 2.0));
    const d = Math.max(0.08, Math.min(this.maxDepth, Number(depth) || 0.4));
    const crater = {
      x,
      z,
      radius: r,
      depth: d,
      rimHeight: d * 0.16,
      outerRadius: r * 1.38
    };
    if (this.craters.length >= this.maxCraters) {
      this.craters.shift();
    }
    this.craters.push(crater);
    return crater;
  }

  /**
   * Returns vertical ground height offset (negative inside crater bowls, slightly
   * positive along raised earthen ejecta rims) at world coordinate (x, z).
   */
  getDeltaAt(x, z) {
    if (this.craters.length === 0) return 0;
    let delta = 0;
    for (let i = 0; i < this.craters.length; i++) {
      const c = this.craters[i];
      const dx = x - c.x;
      const dz = z - c.z;
      const distSq = dx * dx + dz * dz;
      const maxR = c.outerRadius;
      if (distSq >= maxR * maxR) continue;
      const dist = Math.sqrt(distSq);
      const u = dist / c.radius;
      if (u < 1.0) {
        // Parabolic bowl depression (deepest at center, smooth lip transition)
        const bowl = Math.pow(1.0 - u * u, 1.35);
        delta -= c.depth * bowl;
      } else {
        // Subtle raised earthen ejecta rim around u in [1.0, 1.38]
        const rimT = (u - 1.0) / 0.38;
        const rim = Math.sin(rimT * Math.PI);
        delta += c.rimHeight * rim * rim;
      }
    }
    return Math.max(-this.maxDepth, Math.min(0.45, delta));
  }

  /**
   * Returns absolute deformed ground Y at world coordinate (x, z).
   */
  getHeightAt(x, z) {
    return this.baseY + this.getDeltaAt(x, z);
  }

  /**
   * Returns 0..1 scorched earth / exposed soil intensity at (x, z) for vertex coloring.
   */
  getScorchAt(x, z) {
    if (this.craters.length === 0) return 0;
    let scorch = 0;
    for (let i = 0; i < this.craters.length; i++) {
      const c = this.craters[i];
      const dx = x - c.x;
      const dz = z - c.z;
      const outer = c.radius * 1.25;
      const d2 = dx * dx + dz * dz;
      if (d2 >= outer * outer) continue;
      const u = Math.sqrt(d2) / outer;
      const s = (1.0 - u * u) * Math.min(1.0, c.depth * 1.45 + 0.35);
      if (s > scorch) scorch = s;
    }
    return Math.max(0, Math.min(1, scorch));
  }

  reset() {
    this.craters.length = 0;
  }
}
