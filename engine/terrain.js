/**
 * Pure 3D Terrain Deformation engine (zero Three.js or DOM dependencies).
 * Models realistic cumulative blast craters with organic radial asymmetry,
 * non-healing ejecta rims, deep repeated-impact excavation (up to 8.5m deep),
 * and geological depth stratification (topsoil -> clay/rock -> dark bedrock).
 */
export class TerrainDeformer {
  constructor({ baseY = -0.185, maxDepth = 8.5, maxCraters = 96, elevationFn = null } = {}) {
    this.baseY = baseY;
    this.maxDepth = maxDepth;
    this.maxCraters = maxCraters;
    this.elevationFn = typeof elevationFn === 'function' ? elevationFn : null;
    this.craters = [];
  }

  /**
   * Returns natural base topography elevation offset (0 on flat maps).
   */
  getBaseElevationAt(x, z) {
    return this.elevationFn ? this.elevationFn(x, z) : 0;
  }

  /**
   * Carves a physical crater dent into the earth at (x, z).
   * Repeated hits at the same spot excavate progressively deeper into loosened ground.
   */
  carveCrater(x, z, radius = 2.6, depth = 0.52) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    const r = Math.max(0.7, Math.min(16.0, Number(radius) || 2.0));
    const baseD = Math.max(0.1, Math.min(this.maxDepth, Number(depth) || 0.45));

    // Fractured/loosened ground from prior blasts excavates slightly wider & deeper on repeated hits
    const existingDepth = Math.max(0, -this.getCraterDeltaAt(x, z));
    const loosenBoost = 1.0 + Math.min(0.45, existingDepth * 0.14);
    const effectiveDepth = Math.min(this.maxDepth, baseD * loosenBoost);
    const effectiveRadius = Math.min(16.0, r * (1.0 + Math.min(0.22, existingDepth * 0.05)));

    const seed = ((Math.sin(x * 12.9898 + z * 78.233 + this.craters.length * 37.719) * 43758.5453) % 1 + 1) % 1;
    const crater = {
      x,
      z,
      radius: effectiveRadius,
      depth: effectiveDepth,
      rimHeight: Math.min(0.55, effectiveDepth * 0.18),
      outerRadius: effectiveRadius * 1.48,
      seed: seed * Math.PI * 2
    };
    if (this.craters.length >= this.maxCraters) {
      this.craters.shift();
    }
    this.craters.push(crater);
    return crater;
  }

  /**
   * Deterministic organic radial distortion so craters have natural jagged/rocky rims
   * instead of sterile geometric circles.
   */
  _radialFactor(dx, dz, seed) {
    const ang = Math.atan2(dz, dx);
    return 1.0
      + 0.11 * Math.sin(ang * 3.0 + seed)
      + 0.07 * Math.cos(ang * 5.0 - seed * 1.7)
      + 0.04 * Math.sin(ang * 7.0 + seed * 2.3);
  }

  /**
   * Returns crater-only vertical offset (negative inside crater bowls, slightly
   * positive along raised earthen ejecta rims) at world coordinate (x, z).
   */
  getCraterDeltaAt(x, z) {
    if (this.craters.length === 0) return 0;
    let pitDepth = 0;
    let rimLift = 0;
    for (let i = 0; i < this.craters.length; i++) {
      const c = this.craters[i];
      const dx = x - c.x;
      const dz = z - c.z;
      const distSq = dx * dx + dz * dz;
      const maxR = c.outerRadius * 1.24;
      if (distSq >= maxR * maxR) continue;

      const dist = Math.sqrt(distSq);
      const rFactor = dist > 1e-4 ? this._radialFactor(dx, dz, c.seed) : 1.0;
      const localRadius = c.radius * rFactor;
      const u = dist / localRadius;

      if (u < 1.0) {
        // Steep terraced bowl with rocky wall micro-ledges
        const bowlBase = Math.pow(1.0 - u * u, 1.22);
        const terrace = 1.0 + 0.045 * Math.sin(u * Math.PI * 5.0 + c.seed);
        pitDepth += c.depth * bowlBase * terrace;
      } else if (u < 1.46) {
        // Raised earthen ejecta rim outside the crater lip
        const rimT = (u - 1.0) / 0.46;
        const rim = Math.sin(rimT * Math.PI);
        rimLift += c.rimHeight * rim * rim;
      }
    }

    // Ejecta rim only builds on unexcavated / shallow soil — never fills in an already-carved deep pit!
    const rimAttenuation = Math.max(0, 1.0 - pitDepth / 0.75);
    const delta = Math.min(0.65, rimLift * rimAttenuation) - pitDepth;
    return Math.max(-this.maxDepth, Math.min(0.65, delta));
  }

  /**
   * Returns total vertical offset (natural topography + blast craters) at (x, z).
   */
  getDeltaAt(x, z) {
    return this.getBaseElevationAt(x, z) + this.getCraterDeltaAt(x, z);
  }

  /**
   * Returns absolute deformed ground Y at world coordinate (x, z).
   */
  getHeightAt(x, z) {
    return this.baseY + this.getDeltaAt(x, z);
  }

  /**
   * Returns 0..1 scorched earth / exposed soil intensity at (x, z).
   */
  getScorchAt(x, z) {
    if (this.craters.length === 0) return 0;
    let scorch = 0;
    for (let i = 0; i < this.craters.length; i++) {
      const c = this.craters[i];
      const dx = x - c.x;
      const dz = z - c.z;
      const outer = c.radius * 1.38;
      const d2 = dx * dx + dz * dz;
      if (d2 >= outer * outer) continue;
      const u = Math.sqrt(d2) / outer;
      const s = (1.0 - u * u) * Math.min(1.0, c.depth * 1.35 + 0.35);
      if (s > scorch) scorch = s;
    }
    return Math.max(0, Math.min(1, scorch));
  }

  /**
   * Computes realistic geological vertex tint (r, g, b in 0..1) based on excavation depth
   * and blast scorch: surface -> brown topsoil -> rocky clay -> dark scorched bedrock pit.
   */
  getVertexTintAt(x, z) {
    const dy = this.getCraterDeltaAt(x, z);
    const scorch = this.getScorchAt(x, z);
    if (scorch <= 0.005 && Math.abs(dy) <= 0.005) {
      return { r: 1.0, g: 1.0, b: 1.0 };
    }
    const depth = Math.max(0, -dy);
    if (depth < 0.04) {
      // Raised dusty/charred earthen rim
      return {
        r: 1.0 - scorch * 0.42,
        g: 1.0 - scorch * 0.50,
        b: 1.0 - scorch * 0.58
      };
    }
    if (depth < 0.9) {
      // Exposed brown topsoil & blast soot
      const t = depth / 0.9;
      return {
        r: 0.58 - t * 0.22,
        g: 0.46 - t * 0.19,
        b: 0.36 - t * 0.16
      };
    }
    if (depth < 2.6) {
      // Compacted clay & fractured subsoil bedrock
      const t = (depth - 0.9) / 1.7;
      return {
        r: 0.36 - t * 0.16,
        g: 0.27 - t * 0.12,
        b: 0.20 - t * 0.08
      };
    }
    // Deep excavated bedrock pit (dark ambient occlusion in deep chasm)
    const t = Math.min(1.0, (depth - 2.6) / 5.0);
    return {
      r: 0.20 - t * 0.12,
      g: 0.15 - t * 0.09,
      b: 0.12 - t * 0.07
    };
  }

  reset() {
    this.craters.length = 0;
  }
}
