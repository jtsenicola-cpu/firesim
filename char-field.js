/**
 * Pure-JS 2D per-floor spatial charring, dynamic ember heat, persistent soot staining,
 * and ceiling-jet char accumulation field.
 *
 * Packed into an RGBA Uint8Array (4 channels per cell) for direct upload to a WebGL DataTexture:
 *   R: irreversible surface char (floor & lower/mid wall footprint, 0..1)
 *   G: dynamic smoldering ember heat (rises near flames/blasts, cools & water-quenches, 0..1)
 *   B: persistent baked-on soot plume staining (wall & exterior vent stains, 0..1)
 *   A: irreversible ceiling-jet char & upper-wall scorching (0..1)
 *
 * Zero Three.js or DOM dependencies so it can be unit-tested in Node.js.
 */

export class CharField {
  constructor(width = 8.4, depth = 6.0, nx = 32, nz = 24) {
    this.width = width;
    this.depth = depth;
    this.nx = nx;
    this.nz = nz;
    this.size = nx * nz;

    this.char = new Float32Array(this.size);
    this.heat = new Float32Array(this.size);
    this.soot = new Float32Array(this.size);
    this.ceilingChar = new Float32Array(this.size);
    this._heatScratch = new Float32Array(this.size);

    this.rgbaData = new Uint8Array(this.size * 4);
    this.dirty = false;
    this._active = false;
    this._hasHeat = false;
  }

  isActive() {
    return this._active;
  }

  /**
   * Maps house-local (lx, lz) in [-width/2, width/2] x [-depth/2, depth/2] to grid float coords.
   */
  _toGrid(lx, lz) {
    const u = (lx + this.width * 0.5) / this.width;
    const v = (lz + this.depth * 0.5) / this.depth;
    return {
      gx: Math.max(0, Math.min(this.nx - 1, u * (this.nx - 1))),
      gz: Math.max(0, Math.min(this.nz - 1, v * (this.nz - 1)))
    };
  }

  /**
   * Stamps a burning fire source into the floor/wall/ceiling char & dynamic ember heat fields.
   * Plume widens near the ceiling (ceiling-jet mushrooming) and carries persistent soot outward.
   */
  stampFireSource(lx, lz, temp, intensity = 1.0, radius = 1.25, dt = 0.03) {
    if (dt <= 0 || intensity <= 0.01 || temp < 140) return;

    const heatStrength = Math.max(0, Math.min(1.4, (temp - 140) / 520)) * Math.max(0.25, Math.min(1.5, intensity));
    if (heatStrength <= 0.005) return;

    const ceilRadius = radius * 1.75;
    const sootRadius = radius * 2.15;
    const maxR = sootRadius;

    const dxCell = this.width / (this.nx - 1);
    const dzCell = this.depth / (this.nz - 1);
    const { gx, gz } = this._toGrid(lx, lz);
    const rx = Math.ceil(maxR / dxCell) + 1;
    const rz = Math.ceil(maxR / dzCell) + 1;
    const ixMin = Math.max(0, Math.floor(gx) - rx);
    const ixMax = Math.min(this.nx - 1, Math.ceil(gx) + rx);
    const izMin = Math.max(0, Math.floor(gz) - rz);
    const izMax = Math.min(this.nz - 1, Math.ceil(gz) + rz);

    const invR = 1.0 / Math.max(0.25, radius);
    const invCeilR = 1.0 / Math.max(0.35, ceilRadius);
    const invSootR = 1.0 / Math.max(0.45, sootRadius);

    for (let iz = izMin; iz <= izMax; iz++) {
      const cellZ = (iz / (this.nz - 1) - 0.5) * this.depth;
      const dz = cellZ - lz;
      const rowOff = iz * this.nx;
      for (let ix = ixMin; ix <= ixMax; ix++) {
        const cellX = (ix / (this.nx - 1) - 0.5) * this.width;
        const dx = cellX - lx;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist > maxR) continue;

        const idx = rowOff + ix;

        // 1. Direct floor & adjacent wall char + dynamic glowing ember excitation
        if (dist < radius) {
          const t = 1.0 - dist * invR;
          const falloff = t * t * (3.0 - 2.0 * t); // smoothstep falloff
          const charInc = dt * 0.115 * heatStrength * falloff;
          const nextChar = Math.min(1.0, this.char[idx] + charInc);
          if (nextChar > this.char[idx]) this.char[idx] = nextChar;

          const targetHeat = Math.min(1.0, heatStrength * (0.45 + 0.65 * falloff));
          if (targetHeat > this.heat[idx]) {
            this.heat[idx] = Math.min(1.0, this.heat[idx] + (targetHeat - this.heat[idx]) * Math.min(1.0, dt * 3.8));
          }
        }

        // 2. Wider buoyant ceiling-jet char directly overhead & high wall licks
        if (dist < ceilRadius) {
          const tc = 1.0 - dist * invCeilR;
          const cFalloff = tc * tc * (3.0 - 2.0 * tc);
          const ceilInc = dt * 0.135 * heatStrength * cFalloff;
          const nextCeil = Math.min(1.0, this.ceilingChar[idx] + ceilInc);
          if (nextCeil > this.ceilingChar[idx]) this.ceilingChar[idx] = nextCeil;

          // Subtle radiant ceiling heat halo
          const ceilHeat = Math.min(0.85, heatStrength * 0.68 * cFalloff);
          if (ceilHeat > this.heat[idx]) {
            this.heat[idx] = Math.min(1.0, this.heat[idx] + (ceilHeat - this.heat[idx]) * Math.min(1.0, dt * 2.2));
          }
        }

        // 3. Broad persistent smoke/soot plume deposition
        if (dist < sootRadius) {
          const ts = 1.0 - dist * invSootR;
          const sFalloff = ts * ts;
          const sootInc = dt * 0.085 * heatStrength * sFalloff;
          const nextSoot = Math.min(1.0, this.soot[idx] + sootInc);
          if (nextSoot > this.soot[idx]) this.soot[idx] = nextSoot;
        }
      }
    }

    this._active = true;
    this._hasHeat = true;
  }

  /**
   * Stamps radial blast scorching (e.g. BLEVE solvent rupture or meteor strike).
   */
  stampBlastScorch(lx, lz, radius = 2.8, strength = 0.85) {
    if (radius <= 0.05 || strength <= 0.01) return;

    const dxCell = this.width / (this.nx - 1);
    const dzCell = this.depth / (this.nz - 1);
    const { gx, gz } = this._toGrid(lx, lz);
    const rx = Math.ceil(radius / dxCell) + 1;
    const rz = Math.ceil(radius / dzCell) + 1;
    const ixMin = Math.max(0, Math.floor(gx) - rx);
    const ixMax = Math.min(this.nx - 1, Math.ceil(gx) + rx);
    const izMin = Math.max(0, Math.floor(gz) - rz);
    const izMax = Math.min(this.nz - 1, Math.ceil(gz) + rz);
    const invR = 1.0 / radius;

    for (let iz = izMin; iz <= izMax; iz++) {
      const cellZ = (iz / (this.nz - 1) - 0.5) * this.depth;
      const dz = cellZ - lz;
      const rowOff = iz * this.nx;
      for (let ix = ixMin; ix <= ixMax; ix++) {
        const cellX = (ix / (this.nx - 1) - 0.5) * this.width;
        const dx = cellX - lx;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist > radius) continue;

        const t = 1.0 - dist * invR;
        const falloff = t * t * (2.2 - 1.2 * t);
        const idx = rowOff + ix;
        const amt = strength * falloff;

        this.char[idx] = Math.min(1.0, this.char[idx] + amt * 0.92);
        this.ceilingChar[idx] = Math.min(1.0, this.ceilingChar[idx] + amt * 0.95);
        this.soot[idx] = Math.min(1.0, this.soot[idx] + amt * 0.88);
        this.heat[idx] = Math.min(1.0, Math.max(this.heat[idx], amt * 0.98));
      }
    }

    this._active = true;
    this._hasHeat = true;
  }

  /**
   * Stamps exterior & jamb soot/flame-lick plumes at a broken venting window opening.
   */
  stampWindowVent(lx, lz, floorTemp, floorSoot, dt = 0.03) {
    if (dt <= 0) return;
    const ventDrive = Math.max(
      Math.max(0, (floorTemp - 180) / 480),
      Math.max(0, (floorSoot - 0.10) * 1.15)
    );
    if (ventDrive <= 0.01) return;

    const radius = 1.35;
    const dxCell = this.width / (this.nx - 1);
    const dzCell = this.depth / (this.nz - 1);
    const { gx, gz } = this._toGrid(lx, lz);
    const rx = Math.ceil(radius / dxCell) + 1;
    const rz = Math.ceil(radius / dzCell) + 1;
    const ixMin = Math.max(0, Math.floor(gx) - rx);
    const ixMax = Math.min(this.nx - 1, Math.ceil(gx) + rx);
    const izMin = Math.max(0, Math.floor(gz) - rz);
    const izMax = Math.min(this.nz - 1, Math.ceil(gz) + rz);
    const invR = 1.0 / radius;

    for (let iz = izMin; iz <= izMax; iz++) {
      const cellZ = (iz / (this.nz - 1) - 0.5) * this.depth;
      const dz = cellZ - lz;
      const rowOff = iz * this.nx;
      for (let ix = ixMin; ix <= ixMax; ix++) {
        const cellX = (ix / (this.nx - 1) - 0.5) * this.width;
        const dx = cellX - lx;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist > radius) continue;

        const t = 1.0 - dist * invR;
        const f = t * t;
        const idx = rowOff + ix;
        this.soot[idx] = Math.min(1.0, this.soot[idx] + dt * 0.14 * ventDrive * f);
        if (floorTemp > 290) {
          const flameDrive = Math.min(1.0, (floorTemp - 290) / 380);
          this.ceilingChar[idx] = Math.min(1.0, this.ceilingChar[idx] + dt * 0.095 * flameDrive * f);
          this.heat[idx] = Math.max(this.heat[idx], flameDrive * 0.65 * f);
          this._hasHeat = true;
        }
      }
    }

    this._active = true;
  }

  /**
   * Advances compartment-wide hot upper-layer charring, persistent soot baking,
   * gentle ember heat diffusion, radiative cooling, water quenching, and packs RGBA bytes.
   * Returns true if the GPU texture needs re-upload.
   */
  stepCompartmentThermal(floorTemp, floorSoot, waterGrid = null, dt = 0.03) {
    const hasCompartmentDrive = floorTemp > 195 || floorSoot > 0.08;
    if (!this._active && !hasCompartmentDrive) {
      return false;
    }

    const upperCharRate = floorTemp > 210 ? Math.min(1.0, (floorTemp - 210) / 480) * 0.048 * dt : 0;
    const flashCharRate = floorTemp > 420 ? Math.min(1.0, (floorTemp - 420) / 360) * 0.042 * dt : 0;
    const sootBakeRate = floorSoot > 0.08 ? Math.min(1.0, floorSoot) * 0.032 * dt : 0;
    const ambientHeatFloor = floorTemp > 330 ? Math.min(0.75, (floorTemp - 330) / 500) : 0;

    // Gentle 4-neighbor heat diffusion so ember rims feel cohesive
    const nx = this.nx;
    const nz = this.nz;
    if (this._hasHeat) {
      const diffAlpha = Math.min(0.22, dt * 1.4);
      for (let iz = 0; iz < nz; iz++) {
        const rowOff = iz * nx;
        const upOff = (iz > 0 ? iz - 1 : iz) * nx;
        const dnOff = (iz < nz - 1 ? iz + 1 : iz) * nx;
        for (let ix = 0; ix < nx; ix++) {
          const idx = rowOff + ix;
          const hC = this.heat[idx];
          const avg = 0.25 * (
            this.heat[rowOff + (ix > 0 ? ix - 1 : ix)] +
            this.heat[rowOff + (ix < nx - 1 ? ix + 1 : ix)] +
            this.heat[upOff + ix] +
            this.heat[dnOff + ix]
          );
          this._heatScratch[idx] = hC + (avg - hC) * diffAlpha;
        }
      }
      this.heat.set(this._heatScratch);
    }

    const wetArr = waterGrid && waterGrid.wetness ? waterGrid.wetness : null;
    const wetNx = waterGrid ? waterGrid.nx : 0;
    const wetNz = waterGrid ? waterGrid.nz : 0;

    const coolRate = 0.24 * dt;
    let anyHeat = false;
    let anyDirty = false;
    const rgba = this.rgbaData;

    for (let iz = 0; iz < nz; iz++) {
      const rowOff = iz * nx;
      const wzIdx = wetArr ? Math.min(wetNz - 1, Math.floor((iz / (nz - 1)) * (wetNz - 1))) * wetNx : 0;
      for (let ix = 0; ix < nx; ix++) {
        const idx = rowOff + ix;

        let wet = 0;
        if (wetArr) {
          const wxIdx = Math.min(wetNx - 1, Math.floor((ix / (nx - 1)) * (wetNx - 1)));
          wet = wetArr[wzIdx + wxIdx];
        }
        const dryFactor = 1.0 - wet * 0.85;

        if (upperCharRate > 0) {
          this.ceilingChar[idx] = Math.min(1.0, this.ceilingChar[idx] + upperCharRate * dryFactor);
        }
        if (flashCharRate > 0) {
          this.char[idx] = Math.min(1.0, this.char[idx] + flashCharRate * dryFactor);
        }
        if (sootBakeRate > 0) {
          this.soot[idx] = Math.min(1.0, this.soot[idx] + sootBakeRate);
        }

        // Dynamic ember heat: rises with severe compartment heat, cools naturally, quenches rapidly under water
        let h = this.heat[idx];
        const charFactor = Math.max(this.char[idx], this.ceilingChar[idx]);
        if (ambientHeatFloor > 0 && charFactor > 0.12 && wet < 0.25) {
          const target = ambientHeatFloor * Math.min(1.0, charFactor * 1.45);
          if (target > h) {
            h += (target - h) * Math.min(1.0, dt * 1.6);
          }
        }
        if (h > 0) {
          const quench = wet > 0.04 ? (1.8 + wet * 4.2) * dt : 0;
          h = Math.max(0, h - coolRate - quench);
          this.heat[idx] = h;
          if (h > 0.004) anyHeat = true;
        }

        // Pack into RGBA Uint8Array with change detection
        const b4 = idx * 4;
        const rByte = (this.char[idx] * 255 + 0.5) | 0;
        const gByte = (h * 255 + 0.5) | 0;
        const bByte = (this.soot[idx] * 255 + 0.5) | 0;
        const aByte = (this.ceilingChar[idx] * 255 + 0.5) | 0;

        if (rgba[b4] !== rByte || rgba[b4 + 1] !== gByte || rgba[b4 + 2] !== bByte || rgba[b4 + 3] !== aByte) {
          rgba[b4] = rByte;
          rgba[b4 + 1] = gByte;
          rgba[b4 + 2] = bByte;
          rgba[b4 + 3] = aByte;
          anyDirty = true;
        }
      }
    }

    this._hasHeat = anyHeat;
    if (anyDirty) {
      this._active = true;
      this.dirty = true;
    }
    return anyDirty;
  }

  /**
   * Bilinearly samples { char, heat, soot, ceilingChar } at house-local (lx, lz).
   */
  sampleAt(lx, lz) {
    if (!this._active) {
      return { char: 0, heat: 0, soot: 0, ceilingChar: 0 };
    }
    const { gx, gz } = this._toGrid(lx, lz);
    const x0 = Math.floor(gx);
    const z0 = Math.floor(gz);
    const x1 = Math.min(this.nx - 1, x0 + 1);
    const z1 = Math.min(this.nz - 1, z0 + 1);
    const fx = gx - x0;
    const fz = gz - z0;

    const i00 = z0 * this.nx + x0;
    const i10 = z0 * this.nx + x1;
    const i01 = z1 * this.nx + x0;
    const i11 = z1 * this.nx + x1;

    const bilerp = (arr) => {
      const top = arr[i00] + (arr[i10] - arr[i00]) * fx;
      const bot = arr[i01] + (arr[i11] - arr[i01]) * fx;
      return top + (bot - top) * fz;
    };

    return {
      char: bilerp(this.char),
      heat: bilerp(this.heat),
      soot: bilerp(this.soot),
      ceilingChar: bilerp(this.ceilingChar)
    };
  }

  /**
   * Computes average char across the floor for telemetry / diagnostics.
   */
  getAverageChar() {
    if (!this._active) return 0;
    let sum = 0;
    for (let i = 0; i < this.size; i++) sum += this.char[i];
    return sum / this.size;
  }

  reset() {
    this.char.fill(0);
    this.heat.fill(0);
    this.soot.fill(0);
    this.ceilingChar.fill(0);
    this.rgbaData.fill(0);
    this.dirty = true;
    this._active = false;
    this._hasHeat = false;
  }
}
