/**
 * Pure 2D volume-conserving shallow-water heightfield grid (no Three.js or DOM dependencies).
 * Features:
 * - dt-invariant substepped pipe-model shallow-water wave equations with depth-aware celerity & reflections
 * - Smooth capillary surface tension & micro-relief for organic puddle formation and merging
 * - 2D horizontal velocity field (vx, vz) for flow-advected surface ripples & semi-Lagrangian foam advection
 * - Dynamic turbulence/impact/boil-off foam field & persistent floor wetness with thermal drying
 * - Radial/directional splash impulse injection, stairwell drainage, breached-slab waterfalls,
 *   and upward floor-to-floor flood overflow.
 */
export class WaterGrid {
  constructor(width = 8.0, depth = 5.6, nx = 48, nz = 34, options = null) {
    this.width = width;
    this.depth = depth;
    this.nx = nx;
    this.nz = nz;
    this.dx = width / nx;
    this.dz = depth / nz;
    this.cellArea = this.dx * this.dz;
    this.hasStairwell = options?.hasStairwell ?? true;

    const count = nx * nz;
    this.h = new Float32Array(count);
    this.fluxR = new Float32Array(count); // Volumetric flux rate across right face (+X)
    this.fluxD = new Float32Array(count); // Volumetric flux rate across down face (+Z)
    this.vx = new Float32Array(count);    // Horizontal flow velocity X (m/s)
    this.vz = new Float32Array(count);    // Horizontal flow velocity Z (m/s)
    this.vel = new Float32Array(count);   // Vertical surface velocity dh/dt (m/s)
    this.foam = new Float32Array(count);  // Surface turbulence/splash/boil foam (0..1)
    this._foamScratch = new Float32Array(count);
    this.wetness = new Float32Array(count); // Persistent floor wetness (0..1)
    this._prevH = new Float32Array(count);
    this.breached = new Uint8Array(count);
    this.blocked = new Uint8Array(count);
    this.threshold = new Float32Array(count); // Door threshold sill height (m); slow under-door seep below sill
    this.edgeOpen = new Uint8Array(count);
    this.openEdges = { left: false, right: false, back: false, front: false };
    this.spillPoints = [];
    this.edgeOutflows = [];
    this._edgeOutflowMap = new Float32Array(count);
    this._edgeOutflowIndices = [];

    this._hasWater = false;
    this._hasWetness = false;
    this.lastEvaporatedVolume = 0;

    // Precomputed cell center world coordinates to avoid divisions inside substep loops
    this._cellWx = new Float32Array(nx);
    for (let x = 0; x < nx; x++) {
      this._cellWx[x] = ((x + 0.5) / nx) * width - width * 0.5;
    }
    this._cellWz = new Float32Array(nz);
    for (let z = 0; z < nz; z++) {
      this._cellWz[z] = ((z + 0.5) / nz) * depth - depth * 0.5;
    }

    // Multi-frequency deterministic micro-relief + optional terrain bedElevation
    const reliefAmp = options?.reliefAmp ?? 0.0038;
    const reliefFreq = options?.reliefFreq ?? 1.0;
    this.bedElevation = new Float32Array(count);
    this._microRelief = new Float32Array(count);
    this.relief = new Float32Array(count);
    for (let z = 0; z < nz; z++) {
      const wz = this._cellWz[z] * reliefFreq;
      for (let x = 0; x < nx; x++) {
        const wx = this._cellWx[x] * reliefFreq;
        const i = z * nx + x;
        const n1 = Math.sin(wx * 1.45 + wz * 1.15) * Math.cos(wx * 0.92 - wz * 1.65);
        const n2 = Math.sin(wx * 3.1 - wz * 2.4 + 1.3) * 0.35;
        const combined = Math.max(-1, Math.min(1, n1 * 0.72 + n2));
        const micro = (combined * 0.5 + 0.5) * reliefAmp;
        this._microRelief[i] = micro;
        this.relief[i] = micro;
      }
    }
  }

  isActive() {
    if (this._hasWater || this._hasWetness) return true;
    const h = this.h;
    for (let i = 0; i < h.length; i++) {
      if (h[i] > 0) {
        this._hasWater = true;
        return true;
      }
    }
    return false;
  }

  _worldToGrid(worldX, worldZ) {
    const gx = Math.floor(((worldX + this.width * 0.5) / this.width) * this.nx);
    const gz = Math.floor(((worldZ + this.depth * 0.5) / this.depth) * this.nz);
    return { gx, gz };
  }

  /**
   * Injects water volume at (worldX, worldZ) with optional splash impulse and horizontal hose momentum.
   * Strictly adds `amount` distributed across a smooth normalized 3x3 stencil.
   */
  addWaterAt(worldX, worldZ, amount, options = null) {
    if (amount <= 0) return;
    const nx = this.nx;
    const nz = this.nz;
    const gx = Math.floor(((worldX + this.width * 0.5) / this.width) * nx);
    const gz = Math.floor(((worldZ + this.depth * 0.5) / this.depth) * nz);

    let weightSum = 0;
    let useUnblockedOnly = true;
    for (let dz = -1; dz <= 1; dz++) {
      const iz = gz + dz;
      if (iz < 0 || iz >= nz) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const ix = gx + dx;
        if (ix < 0 || ix >= nx) continue;
        if (this.blocked[iz * nx + ix]) continue;
        const d2 = dx * dx + dz * dz;
        weightSum += d2 === 0 ? 0.52 : (d2 === 1 ? 0.085 : 0.035);
      }
    }

    if (weightSum <= 0) {
      // Fallback: search outer 5x5 ring for unblocked floor cells around an obstacle before injecting onto blocked cell
      let outerCount = 0;
      for (let dz = -2; dz <= 2; dz++) {
        const iz = gz + dz;
        if (iz < 0 || iz >= nz) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const ix = gx + dx;
          if (ix >= 0 && ix < nx && !this.blocked[iz * nx + ix]) {
            outerCount++;
          }
        }
      }
      if (outerCount > 0) {
        const w = 1 / outerCount;
        const wetAdd = Math.min(1.0, amount * 14.0) * w + 0.12 * w;
        for (let dz = -2; dz <= 2; dz++) {
          const iz = gz + dz;
          if (iz < 0 || iz >= nz) continue;
          for (let dx = -2; dx <= 2; dx++) {
            const ix = gx + dx;
            if (ix >= 0 && ix < nx && !this.blocked[iz * nx + ix]) {
              const idx = iz * nx + ix;
              this.h[idx] = Math.min(12.0, this.h[idx] + amount * w);
              this.wetness[idx] = Math.min(1.0, this.wetness[idx] + wetAdd);
            }
          }
        }
        this._hasWater = true;
        this._hasWetness = true;
        const impulseStrength = options?.impulse ?? Math.min(1.2, amount * 6.5);
        if (impulseStrength > 0.001) {
          this.addSplashImpulse(
            worldX,
            worldZ,
            impulseStrength,
            options?.radius ?? 0.55,
            options?.dirX ?? 0,
            options?.dirZ ?? 0
          );
        }
        return;
      }
      useUnblockedOnly = false;
      for (let dz = -1; dz <= 1; dz++) {
        const iz = gz + dz;
        if (iz < 0 || iz >= nz) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const ix = gx + dx;
          if (ix < 0 || ix >= nx) continue;
          const d2 = dx * dx + dz * dz;
          weightSum += d2 === 0 ? 0.52 : (d2 === 1 ? 0.085 : 0.035);
        }
      }
    }
    if (weightSum <= 0) return;

    const invWeight = 1.0 / weightSum;
    const wetScale = Math.min(1.0, amount * 14.0) + 0.12;
    for (let dz = -1; dz <= 1; dz++) {
      const iz = gz + dz;
      if (iz < 0 || iz >= nz) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const ix = gx + dx;
        if (ix < 0 || ix >= nx) continue;
        const idx = iz * nx + ix;
        if (useUnblockedOnly && this.blocked[idx]) continue;
        const d2 = dx * dx + dz * dz;
        const rawW = d2 === 0 ? 0.52 : (d2 === 1 ? 0.085 : 0.035);
        const w = rawW * invWeight;
        this.h[idx] = Math.min(12.0, this.h[idx] + amount * w);
        this.wetness[idx] = Math.min(1.0, this.wetness[idx] + wetScale * w);
      }
    }
    this._hasWater = true;
    this._hasWetness = true;

    const impulseStrength = options?.impulse ?? Math.min(1.2, amount * 6.5);
    if (impulseStrength > 0.001) {
      this.addSplashImpulse(
        worldX,
        worldZ,
        impulseStrength,
        options?.radius ?? 0.55,
        options?.dirX ?? 0,
        options?.dirZ ?? 0
      );
    }
  }

  /**
   * Injects a mass-conserving radial ripple wave impulse and aerated splash foam at (worldX, worldZ).
   * Modifies only flux rates and foam; cell heights remain strictly conserved.
   */
  addSplashImpulse(worldX, worldZ, strength = 0.6, radius = 0.55, dirX = 0, dirZ = 0) {
    if (strength <= 0) return;
    const nx = this.nx;
    const nz = this.nz;
    const gx = Math.floor(((worldX + this.width * 0.5) / this.width) * nx);
    const gz = Math.floor(((worldZ + this.depth * 0.5) / this.depth) * nz);
    const radX = Math.max(1, Math.ceil(radius / this.dx));
    const radZ = Math.max(1, Math.ceil(radius / this.dz));
    const radSq = radius * radius;
    const invRad = 1.0 / radius;
    const foamBoost = Math.min(0.85, strength * 0.65);

    for (let dz = -radZ - 1; dz <= radZ + 1; dz++) {
      const iz = gz + dz;
      if (iz < 0 || iz >= nz) continue;
      const cellWz = this._cellWz[iz];
      const dWz = cellWz - worldZ;
      const rowOff = iz * nx;

      for (let dx = -radX - 1; dx <= radX + 1; dx++) {
        const ix = gx + dx;
        if (ix < 0 || ix >= nx) continue;

        const cellWx = this._cellWx[ix];
        const i = rowOff + ix;
        const hC = this.h[i];

        const dWx = cellWx - worldX;
        const cellDistSq = dWx * dWx + dWz * dWz;
        if (cellDistSq < radSq && hC > 0.0015) {
          const f0 = 1.0 - Math.sqrt(cellDistSq) * invRad;
          const sf = f0 * f0 * (3.0 - 2.0 * f0);
          this.foam[i] = Math.min(1.0, this.foam[i] + sf * foamBoost);
        }

        if (ix < nx - 1) {
          const hR = this.h[i + 1];
          const wet = hC > hR ? hC : hR;
          if (wet > 0.004) {
            const rx = cellWx + this.dx * 0.5 - worldX;
            const faceDistSq = rx * rx + dWz * dWz;
            if (faceDistSq < radSq && faceDistSq > 1e-8) {
              const faceDist = Math.sqrt(faceDistSq);
              const f = 1.0 - faceDist * invRad;
              const sf = f * f * (3.0 - 2.0 * f);
              const radial = (rx / faceDist) * sf * strength * 1.4;
              const directional = dirX * sf * strength * 0.9;
              this.fluxR[i] += (radial + directional) * Math.min(1.0, wet * 22.0);
            }
          }
        }

        if (iz < nz - 1) {
          const hD = this.h[i + nx];
          const wet = hC > hD ? hC : hD;
          if (wet > 0.004) {
            const rz = cellWz + this.dz * 0.5 - worldZ;
            const faceDistSq = dWx * dWx + rz * rz;
            if (faceDistSq < radSq && faceDistSq > 1e-8) {
              const faceDist = Math.sqrt(faceDistSq);
              const f = 1.0 - faceDist * invRad;
              const sf = f * f * (3.0 - 2.0 * f);
              const radial = (rz / faceDist) * sf * strength * 1.4;
              const directional = dirZ * sf * strength * 0.9;
              this.fluxD[i] += (radial + directional) * Math.min(1.0, wet * 22.0);
            }
          }
        }
      }
    }
  }

  getDepthAt(worldX, worldZ) {
    const ix = Math.max(0, Math.min(this.nx - 1, Math.floor(((worldX + this.width * 0.5) / this.width) * this.nx)));
    const iz = Math.max(0, Math.min(this.nz - 1, Math.floor(((worldZ + this.depth * 0.5) / this.depth) * this.nz)));
    return this.h[iz * this.nx + ix];
  }

  getVelocityAt(worldX, worldZ, out = null) {
    const ix = Math.max(0, Math.min(this.nx - 1, Math.floor(((worldX + this.width * 0.5) / this.width) * this.nx)));
    const iz = Math.max(0, Math.min(this.nz - 1, Math.floor(((worldZ + this.depth * 0.5) / this.depth) * this.nz)));
    const idx = iz * this.nx + ix;
    if (out) {
      out.x = this.vx[idx];
      out.z = this.vz[idx];
      return out;
    }
    return { x: this.vx[idx], z: this.vz[idx] };
  }

  /**
   * Bilinearly samples water depth, terrain bed elevation (bedY), horizontal flow velocity (vx, vz),
   * and free-surface slope (slopeX, slopeZ) at (worldX, worldZ). Returns null when outside the grid footprint.
   */
  sampleSurfaceAt(worldX, worldZ, out = null) {
    const halfW = this.width * 0.5;
    const halfD = this.depth * 0.5;
    if (worldX < -halfW || worldX > halfW || worldZ < -halfD || worldZ > halfD) {
      return null;
    }

    const res = out || { depth: 0, bedY: 0, vx: 0, vz: 0, slopeX: 0, slopeZ: 0 };

    const nx = this.nx;
    const nz = this.nz;
    const fx = Math.max(0, Math.min(nx - 1, ((worldX + halfW) / this.width) * nx - 0.5));
    const fz = Math.max(0, Math.min(nz - 1, ((worldZ + halfD) / this.depth) * nz - 0.5));
    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const x1 = x0 + 1 < nx ? x0 + 1 : nx - 1;
    const z1 = z0 + 1 < nz ? z0 + 1 : nz - 1;
    const tx = fx - x0;
    const tz = fz - z0;

    const i00 = z0 * nx + x0;
    const i10 = z0 * nx + x1;
    const i01 = z1 * nx + x0;
    const i11 = z1 * nx + x1;

    const w00 = (1 - tx) * (1 - tz) * (this.blocked[i00] ? 0 : 1);
    const w10 = tx * (1 - tz) * (this.blocked[i10] ? 0 : 1);
    const w01 = (1 - tx) * tz * (this.blocked[i01] ? 0 : 1);
    const w11 = tx * tz * (this.blocked[i11] ? 0 : 1);
    const wSum = w00 + w10 + w01 + w11;

    if (wSum <= 1e-6) {
      res.depth = 0;
      res.bedY = 0;
      res.vx = 0;
      res.vz = 0;
      res.slopeX = 0;
      res.slopeZ = 0;
      return res;
    }

    const invW = 1.0 / wSum;
    const depth = (
      (this.breached[i00] ? 0 : this.h[i00]) * w00 +
      (this.breached[i10] ? 0 : this.h[i10]) * w10 +
      (this.breached[i01] ? 0 : this.h[i01]) * w01 +
      (this.breached[i11] ? 0 : this.h[i11]) * w11
    ) * invW;
    const bedY = (
      this.bedElevation[i00] * w00 +
      this.bedElevation[i10] * w10 +
      this.bedElevation[i01] * w01 +
      this.bedElevation[i11] * w11
    ) * invW;
    const vx = (this.vx[i00] * w00 + this.vx[i10] * w10 + this.vx[i01] * w01 + this.vx[i11] * w11) * invW;
    const vz = (this.vz[i00] * w00 + this.vz[i10] * w10 + this.vz[i01] * w01 + this.vz[i11] * w11) * invW;

    const etaC = bedY + depth;
    const ix = Math.round(fx);
    const iz = Math.round(fz);
    const iL = iz * nx + (ix > 0 ? ix - 1 : 0);
    const iR = iz * nx + (ix + 1 < nx ? ix + 1 : nx - 1);
    const iU = (iz > 0 ? iz - 1 : 0) * nx + ix;
    const iD = (iz + 1 < nz ? iz + 1 : nz - 1) * nx + ix;
    const etaL = this.blocked[iL] || this.breached[iL] || this.h[iL] <= 0.0004 ? etaC : (this.bedElevation[iL] + this.h[iL]);
    const etaR = this.blocked[iR] || this.breached[iR] || this.h[iR] <= 0.0004 ? etaC : (this.bedElevation[iR] + this.h[iR]);
    const etaU = this.blocked[iU] || this.breached[iU] || this.h[iU] <= 0.0004 ? etaC : (this.bedElevation[iU] + this.h[iU]);
    const etaD = this.blocked[iD] || this.breached[iD] || this.h[iD] <= 0.0004 ? etaC : (this.bedElevation[iD] + this.h[iD]);

    res.depth = depth;
    res.bedY = bedY;
    res.vx = vx;
    res.vz = vz;
    res.slopeX = (etaR - etaL) / (2.0 * this.dx);
    res.slopeZ = (etaD - etaU) / (2.0 * this.dz);
    return res;
  }

  getBedElevationAt(worldX, worldZ) {
    const ix = Math.max(0, Math.min(this.nx - 1, Math.floor(((worldX + this.width * 0.5) / this.width) * this.nx)));
    const iz = Math.max(0, Math.min(this.nz - 1, Math.floor(((worldZ + this.depth * 0.5) / this.depth) * this.nz)));
    return this.bedElevation[iz * this.nx + ix];
  }

  setBedElevationRect(minX, maxX, minZ, maxZ, elevation = 0) {
    for (let z = 0; z < this.nz; z++) {
      const wz = this._cellWz[z];
      if (wz < minZ || wz > maxZ) continue;
      const rowOff = z * this.nx;
      for (let x = 0; x < this.nx; x++) {
        const wx = this._cellWx[x];
        if (wx >= minX && wx <= maxX) {
          const i = rowOff + x;
          this.bedElevation[i] = elevation;
          this.relief[i] = elevation + this._microRelief[i];
        }
      }
    }
  }

  setBedElevationFn(fn) {
    if (typeof fn !== 'function') return;
    for (let z = 0; z < this.nz; z++) {
      const wz = this._cellWz[z];
      const rowOff = z * this.nx;
      for (let x = 0; x < this.nx; x++) {
        const wx = this._cellWx[x];
        const i = rowOff + x;
        const elev = Number(fn(wx, wz)) || 0;
        this.bedElevation[i] = elev;
        this.relief[i] = elev + this._microRelief[i];
      }
    }
  }

  getPhysicalVolume() {
    return this.getTotalVolume() * this.cellArea;
  }

  addVolumeAt(worldX, worldZ, volumeM3, options = null) {
    if (volumeM3 <= 0 || this.cellArea <= 0) return;
    this.addWaterAt(worldX, worldZ, volumeM3 / this.cellArea, options);
  }

  getTotalVolume() {
    let sum = 0;
    const h = this.h;
    for (let i = 0; i < h.length; i++) sum += h[i];
    if (sum > 1e-7) this._hasWater = true;
    return sum;
  }

  getAverageWetness() {
    let sum = 0;
    const w = this.wetness;
    for (let i = 0; i < w.length; i++) sum += w[i];
    if (sum > 1e-7) this._hasWetness = true;
    return sum / w.length;
  }

  clearBreaches() {
    this.breached.fill(0);
  }

  clearObstacles() {
    this.blocked.fill(0);
  }

  clearThresholds() {
    this.threshold.fill(0);
  }

  setThresholdRect(minX, maxX, minZ, maxZ, sillHeight = 0.04) {
    const val = Math.max(0, sillHeight);
    for (let z = 0; z < this.nz; z++) {
      const wz = this._cellWz[z];
      if (wz < minZ || wz > maxZ) continue;
      for (let x = 0; x < this.nx; x++) {
        const wx = this._cellWx[x];
        if (wx >= minX && wx <= maxX) {
          this.threshold[z * this.nx + x] = val;
        }
      }
    }
  }

  /**
   * Absorbs standing water from cells within radius into a porous material (rugs, sofas, cardboard).
   * Returns total grid height-units absorbed so callers can convert to waterlogged mass.
   */
  absorbAt(worldX, worldZ, radius = 0.5, maxAmount = 0.01) {
    if (maxAmount <= 0 || radius <= 0 || !this._hasWater) return 0;
    const nx = this.nx;
    const nz = this.nz;
    const rSq = radius * radius;
    let available = 0;
    const indices = [];
    for (let z = 0; z < nz; z++) {
      const dz = this._cellWz[z] - worldZ;
      if (dz * dz > rSq) continue;
      const row = z * nx;
      for (let x = 0; x < nx; x++) {
        const dx = this._cellWx[x] - worldX;
        if (dx * dx + dz * dz > rSq) continue;
        const idx = row + x;
        const h = this.h[idx];
        if (h > 0.001) {
          available += h;
          indices.push(idx);
        }
      }
    }
    if (available <= 0 || indices.length === 0) return 0;
    const take = Math.min(maxAmount, available * 0.5);
    const ratio = take / available;
    let absorbed = 0;
    for (let k = 0; k < indices.length; k++) {
      const idx = indices[k];
      const delta = this.h[idx] * ratio;
      this.h[idx] = Math.max(0, this.h[idx] - delta);
      absorbed += delta;
    }
    return absorbed;
  }

  /**
   * Triggers a directional dam-break surge wave and foam burst when a flood-loaded wall fails.
   */
  triggerDamBreak(worldX, worldZ, dirX, dirZ, radius = 1.4, strength = 1.6) {
    if (!this._hasWater) return;
    const len = Math.hypot(dirX, dirZ) || 1;
    const ndx = dirX / len;
    const ndz = dirZ / len;
    this.addSplashImpulse(worldX, worldZ, strength, radius, ndx, ndz);
    const rSq = radius * radius;
    for (let z = 0; z < this.nz; z++) {
      const dz = this._cellWz[z] - worldZ;
      if (dz * dz > rSq) continue;
      const row = z * this.nx;
      for (let x = 0; x < this.nx; x++) {
        const dx = this._cellWx[x] - worldX;
        const dSq = dx * dx + dz * dz;
        if (dSq > rSq) continue;
        const idx = row + x;
        if (this.h[idx] > 0.005) {
          const falloff = 1.0 - Math.sqrt(dSq) / radius;
          this.foam[idx] = Math.min(1.0, this.foam[idx] + falloff * 0.85);
        }
      }
    }
  }

  setObstacleRect(minX, maxX, minZ, maxZ, isBlocked = true) {
    const val = isBlocked ? 1 : 0;
    for (let z = 0; z < this.nz; z++) {
      const wz = this._cellWz[z];
      if (wz < minZ || wz > maxZ) continue;
      const rowOff = z * this.nx;
      for (let x = 0; x < this.nx; x++) {
        const wx = this._cellWx[x];
        if (wx >= minX && wx <= maxX) {
          this.blocked[rowOff + x] = val;
        }
      }
    }
  }

  setOpenEdges(edges) {
    Object.assign(this.openEdges, edges);
  }

  clearOpenEdgeCells() {
    this.edgeOpen.fill(0);
  }

  setOpenEdgeRect(minX, maxX, minZ, maxZ, isOpen = true) {
    const val = isOpen ? 1 : 0;
    for (let z = 0; z < this.nz; z++) {
      const wz = this._cellWz[z];
      if (wz < minZ || wz > maxZ) continue;
      const rowOff = z * this.nx;
      for (let x = 0; x < this.nx; x++) {
        const wx = this._cellWx[x];
        if (wx >= minX && wx <= maxX) {
          this.edgeOpen[rowOff + x] = val;
        }
      }
    }
  }

  setBreachedRect(minX, maxX, minZ, maxZ) {
    for (let z = 0; z < this.nz; z++) {
      const wz = this._cellWz[z];
      if (wz < minZ || wz > maxZ) continue;
      const rowOff = z * this.nx;
      for (let x = 0; x < this.nx; x++) {
        const wx = this._cellWx[x];
        if (wx >= minX && wx <= maxX) {
          this.breached[rowOff + x] = 1;
        }
      }
    }
  }

  step(dt, lowerGrid = null, floorTemp = 22, upperGrid = null, floorHeight = 2.8, options = null) {
    this.lastEvaporatedVolume = 0;
    this.spillPoints.length = 0;
    this.edgeOutflows.length = 0;
    if (this._edgeOutflowIndices.length > 0) {
      for (let k = 0; k < this._edgeOutflowIndices.length; k++) {
        this._edgeOutflowMap[this._edgeOutflowIndices[k]] = 0;
      }
      this._edgeOutflowIndices.length = 0;
    }
    if (dt <= 0) return this.getTotalVolume();
    const edgeSpillToLower = options?.edgeSpillToLower ?? true;

    // Fast idle early-out when completely dry and un-wetted (also detects direct grid.h writes)
    if (!this._hasWater) {
      const hCheck = this.h;
      for (let i = 0; i < hCheck.length; i++) {
        if (hCheck[i] > 0) {
          this._hasWater = true;
          break;
        }
      }
    }
    if (!this._hasWater && !this._hasWetness) {
      return 0;
    }

    // Fast single-pass drying when no standing water exists (only residual dampness drying out)
    if (!this._hasWater) {
      const dryDelta = (0.016 + Math.max(0, floorTemp - 24) * 0.00055) * dt;
      const foamDecayFull = Math.exp(-1.15 * dt);
      const wArr = this.wetness;
      const fArr = this.foam;
      const bArr = this.breached;
      let anyWet = false;
      for (let i = 0; i < wArr.length; i++) {
        if (bArr[i]) {
          wArr[i] = 0;
          fArr[i] = 0;
        } else if (wArr[i] > 0) {
          const nw = wArr[i] - dryDelta;
          if (nw > 0) {
            wArr[i] = nw;
            anyWet = true;
          } else {
            wArr[i] = 0;
          }
        }
        if (fArr[i] > 0.001) fArr[i] *= foamDecayFull;
        else fArr[i] = 0;
      }
      this._hasWetness = anyWet;
      return 0;
    }

    const nx = this.nx;
    const nz = this.nz;
    const dx = this.dx;
    const dz = this.dz;
    const gravity = 9.8;
    const pipeAccelX = 0.84 * gravity / (dx * dx);
    const pipeAccelZ = 0.84 * gravity / (dz * dz);
    const maxPipeAccel = pipeAccelX > pipeAccelZ ? pipeAccelX : pipeAccelZ;

    // CFL-safe dt-invariant substepping (accounting for max depth-aware celerity factor ~1.25)
    const cflMaxDt = Math.min(0.012, 0.31 / Math.sqrt(maxPipeAccel));
    const subSteps = Math.max(1, Math.min(8, Math.ceil(dt / cflMaxDt)));
    const subDt = dt / subSteps;

    // Smooth surface-tension transition so small puddles stay localized & organic
    const tensionMin = 0.0044;
    const tensionMax = 0.0095;
    const invTensionSpan = 1.0 / (tensionMax - tensionMin);

    this._prevH.set(this.h);
    const evapPerSub = floorTemp > 100 ? (floorTemp - 100) * 0.000012 * subDt : 0;
    const heatBoilFactor = floorTemp > 95 ? Math.min(1.0, (floorTemp - 95) / 220) : 0;
    const foamDecay = Math.exp(-1.15 * subDt);
    const dryRate = (0.016 + Math.max(0, floorTemp - 24) * 0.00055) * subDt;

    // World-space stairwell drainage opening bounds (matches building.js cutout on right side)
    const stairMinX = 2.2;
    const stairMinZ = -2.0;
    const stairMaxZ = 0.72;

    const hArr = this.h;
    const relArr = this.relief;
    const fluxR = this.fluxR;
    const fluxD = this.fluxD;
    const vxArr = this.vx;
    const vzArr = this.vz;
    const foamArr = this.foam;
    const wetArr = this.wetness;
    const blocked = this.blocked;
    const threshold = this.threshold;
    const breached = this.breached;
    const edgeOpen = this.edgeOpen;
    const cellWx = this._cellWx;
    const cellWz = this._cellWz;
    const openLeft = this.openEdges.left;
    const openRight = this.openEdges.right;
    const openBack = this.openEdges.back;
    const openFront = this.openEdges.front;
    const sameResLower = Boolean(lowerGrid && lowerGrid.nx === nx && lowerGrid.nz === nz);
    const sameResUpper = Boolean(upperGrid && upperGrid.nx === nx && upperGrid.nz === nz);

    let totalVolume = 0;
    let totalEvap = 0;
    let stairSpillTotal = 0;
    let breachSpillTotal = 0;
    let breachSpillWxSum = 0;
    let breachSpillWzSum = 0;
    let overflowTotal = 0;
    let anyWet = false;

    for (let s = 0; s < subSteps; s++) {
      // 1. Update horizontal pipe flux rates from total surface elevation (skipping dry zero-flux pairs)
      for (let z = 0; z < nz; z++) {
        const rowOff = z * nx;
        for (let x = 0; x < nx; x++) {
          const i = rowOff + x;
          if (blocked[i]) {
            fluxR[i] = 0;
            fluxD[i] = 0;
            continue;
          }
          const hC = hArr[i];
          const surfC = hC + relArr[i];

          if (x < nx - 1 && !blocked[i + 1]) {
            const hR = hArr[i + 1];
            const fR = fluxR[i];
            if (hC === 0 && hR === 0 && fR === 0) {
              // Dry pair fast-path: skip expensive Math.exp
            } else {
              const dhR = surfC - (hR + relArr[i + 1]);
              const donorH = dhR > 0 ? hC : hR;
              const avgH = 0.5 * (hC + hR);
              const friction = 0.85 + 2.6 * Math.exp(-avgH * 65.0);
              const damp = Math.exp(-friction * subDt);

              if (donorH > tensionMin) {
                const t = Math.min(1.0, (donorH - tensionMin) * invTensionSpan);
                const mob = t * t * (3.0 - 2.0 * t);
                // Door threshold sill: slow under-door gap seep below sill, full flow once overtopped
                const sillR = threshold[i] > threshold[i + 1] ? threshold[i] : threshold[i + 1];
                const sillMult = (sillR > 0 && donorH <= sillR) ? 0.14 : 1.0;
                // Depth-aware wave acceleration (shallow-water celerity scales with depth)
                const depthScale = 0.78 + 0.44 * Math.min(1.0, avgH * 4.5);
                fluxR[i] = fR * damp + subDt * pipeAccelX * depthScale * dhR * mob * sillMult;
              } else {
                const nf = fR * damp * 0.65;
                fluxR[i] = Math.abs(nf) < 1e-8 ? 0 : nf;
              }
            }
          } else {
            fluxR[i] = 0;
          }

          if (z < nz - 1 && !blocked[i + nx]) {
            const hD = hArr[i + nx];
            const fD = fluxD[i];
            if (hC === 0 && hD === 0 && fD === 0) {
              // Dry pair fast-path
            } else {
              const dhD = surfC - (hD + relArr[i + nx]);
              const donorH = dhD > 0 ? hC : hD;
              const avgH = 0.5 * (hC + hD);
              const friction = 0.85 + 2.6 * Math.exp(-avgH * 65.0);
              const damp = Math.exp(-friction * subDt);

              if (donorH > tensionMin) {
                const t = Math.min(1.0, (donorH - tensionMin) * invTensionSpan);
                const mob = t * t * (3.0 - 2.0 * t);
                const sillD = threshold[i] > threshold[i + nx] ? threshold[i] : threshold[i + nx];
                const sillMult = (sillD > 0 && donorH <= sillD) ? 0.14 : 1.0;
                const depthScale = 0.78 + 0.44 * Math.min(1.0, avgH * 4.5);
                fluxD[i] = fD * damp + subDt * pipeAccelZ * depthScale * dhD * mob * sillMult;
              } else {
                const nf = fD * damp * 0.65;
                fluxD[i] = Math.abs(nf) < 1e-8 ? 0 : nf;
              }
            }
          } else {
            fluxD[i] = 0;
          }
        }
      }

      // 2. Clamp per-cell total outflow so no cell can ever go negative (strict mass conservation)
      for (let z = 0; z < nz; z++) {
        const rowOff = z * nx;
        for (let x = 0; x < nx; x++) {
          const i = rowOff + x;
          let outRate = 0;
          if (x < nx - 1 && fluxR[i] > 0) outRate += fluxR[i];
          if (x > 0 && fluxR[i - 1] < 0) outRate -= fluxR[i - 1];
          if (z < nz - 1 && fluxD[i] > 0) outRate += fluxD[i];
          if (z > 0 && fluxD[i - nx] < 0) outRate -= fluxD[i - nx];

          if (outRate > 0) {
            const outVol = outRate * subDt;
            const maxOut = hArr[i] * 0.999;
            if (outVol > maxOut && outVol > 1e-12) {
              const scale = maxOut / outVol;
              if (x < nx - 1 && fluxR[i] > 0) fluxR[i] *= scale;
              if (x > 0 && fluxR[i - 1] < 0) fluxR[i - 1] *= scale;
              if (z < nz - 1 && fluxD[i] > 0) fluxD[i] *= scale;
              if (z > 0 && fluxD[i - nx] < 0) fluxD[i - nx] *= scale;
            }
          }
        }
      }

      // 3. Apply conservative flux exchange, evaporation, drainage, foam & wetness
      totalVolume = 0;
      anyWet = false;
      const lowerStairDepth = lowerGrid ? lowerGrid.getDepthAt(2.8, -0.4) : 0;
      const maxLowerFill = floorHeight * 0.95;

      for (let z = 0; z < nz; z++) {
        const wz = cellWz[z];
        const inStairZ = wz >= stairMinZ && wz <= stairMaxZ;
        const rowOff = z * nx;

        for (let x = 0; x < nx; x++) {
          const i = rowOff + x;
          const prevH = hArr[i];

          let netRate = 0;
          if (x < nx - 1) netRate -= fluxR[i];
          if (x > 0) netRate += fluxR[i - 1];
          if (z < nz - 1) netRate -= fluxD[i];
          if (z > 0) netRate += fluxD[i - nx];

          const rawH = prevH + netRate * subDt;
          let nextH = rawH > evapPerSub ? rawH - evapPerSub : 0;
          if (evapPerSub > 0 && rawH > 0) {
            totalEvap += rawH > evapPerSub ? evapPerSub : rawH;
          }

          const wx = cellWx[x];

          // Breached floor slab drainage directly to lower floor (uses local lower depth!)
          if (lowerGrid && breached[i] && nextH > 0) {
            const localLowerH = sameResLower ? lowerGrid.h[i] : lowerGrid.getDepthAt(wx, wz);
            if (localLowerH < maxLowerFill) {
              const spill = nextH > 0.002
                ? Math.min(nextH, nextH * Math.min(0.92, 4.8 * subDt))
                : nextH;
              nextH -= spill;
              // Pass impulse: 0 inside substep loop and batch splash impulse once per frame
              lowerGrid.addWaterAt(wx, wz, spill, { impulse: 0 });
              breachSpillTotal += spill;
              breachSpillWxSum += wx * spill;
              breachSpillWzSum += wz * spill;
              if (spill > 0.0007 && this.spillPoints.length < 20) {
                this.spillPoints.push({ x: wx, z: wz, amount: spill, isStairwell: false });
              }
            }
          }

          // Stairwell opening drainage on right side unless lower floor is flooded to ceiling
          if (this.hasStairwell && lowerGrid && wx >= stairMinX && inStairZ && nextH > 0.012 && lowerStairDepth < maxLowerFill) {
            const spill = Math.min(nextH, nextH * Math.min(0.85, 3.2 * subDt));
            nextH -= spill;
            lowerGrid.addWaterAt(2.8, -0.4, spill, { impulse: 0 });
            stairSpillTotal += spill;
            foamArr[i] = Math.min(1.0, foamArr[i] + spill * 6.0);
            if (spill > 0.0007 && this.spillPoints.length < 20) {
              this.spillPoints.push({ x: 2.8, z: -0.4, amount: spill, isStairwell: true });
            }
          }

          // Open-edge slab spilloff when exterior walls are breached/destroyed
          const onOpenEdge =
            edgeOpen[i] === 1 ||
            (openLeft && x === 0) ||
            (openRight && x === nx - 1) ||
            (openBack && z === 0) ||
            (openFront && z === nz - 1);
          if (onOpenEdge && nextH > 0.008) {
            const spill = Math.min(nextH, nextH * Math.min(0.85, 3.2 * subDt));
            nextH -= spill;
            if (lowerGrid && edgeSpillToLower) {
              const localLowerH = sameResLower ? lowerGrid.h[i] : lowerGrid.getDepthAt(wx, wz);
              if (localLowerH < maxLowerFill) {
                lowerGrid.addWaterAt(wx, wz, spill, { impulse: 0 });
                breachSpillTotal += spill;
                breachSpillWxSum += wx * spill;
                breachSpillWzSum += wz * spill;
              }
            } else {
              if (this._edgeOutflowMap[i] === 0) {
                this._edgeOutflowIndices.push(i);
              }
              this._edgeOutflowMap[i] += spill;
            }
            if (spill > 0.0007 && this.spillPoints.length < 24) {
              this.spillPoints.push({ x: wx, z: wz, amount: spill, isStairwell: false, isEdge: true });
            }
          }

          // Upward flood overflow when water rises above ceiling height (uses direct ceiling breach if open)
          if (upperGrid && nextH > floorHeight) {
            const overflow = nextH - floorHeight;
            nextH = floorHeight;
            if (sameResUpper && upperGrid.breached[i]) {
              upperGrid.addWaterAt(wx, wz, overflow, { impulse: 0 });
            } else {
              upperGrid.addWaterAt(2.8, -0.4, overflow, { impulse: 0 });
            }
            overflowTotal += overflow;
          }

          hArr[i] = nextH;
          totalVolume += nextH;

          // Horizontal velocity (m/s) derived from average face fluxes
          const qx = 0.5 * ((x > 0 ? fluxR[i - 1] : 0) + (x < nx - 1 ? fluxR[i] : 0));
          const qz = 0.5 * ((z > 0 ? fluxD[i - nx] : 0) + (z < nz - 1 ? fluxD[i] : 0));
          const effH = nextH > 0.018 ? nextH : 0.018;
          const vx = Math.max(-3.0, Math.min(3.0, (qx * dx) / effH));
          const vz = Math.max(-3.0, Math.min(3.0, (qz * dz) / effH));
          vxArr[i] = vx;
          vzArr[i] = vz;

          // Dynamic foam from wave convergence, flow turbulence, and thermal boil-off
          if (nextH > 0.0012 && !breached[i]) {
            const speed = Math.sqrt(vx * vx + vz * vz);
            const convergence = netRate > 0 ? netRate * 2.2 : 0;
            const shearFoam = speed > 0.32 ? (speed - 0.32) * 0.75 : 0;
            const boilFoam = heatBoilFactor * 1.35;
            const nextFoam = foamArr[i] * foamDecay + (convergence + shearFoam + boilFoam) * subDt;
            foamArr[i] = nextFoam > 1.0 ? 1.0 : nextFoam;

            const nw = wetArr[i] + subDt * 5.0;
            wetArr[i] = nw > 1.0 ? 1.0 : nw;
            anyWet = true;
          } else if (breached[i]) {
            foamArr[i] = 0;
            wetArr[i] = 0;
          } else {
            foamArr[i] *= foamDecay * 0.5;
            const nw = wetArr[i] - dryRate;
            if (nw > 0) {
              wetArr[i] = nw;
              anyWet = true;
            } else {
              wetArr[i] = 0;
            }
          }
        }
      }
    }

    // Emit consolidated batched drainage splash impulses once per frame (O(1) instead of O(subSteps * drainCells))
    if (lowerGrid) {
      if (stairSpillTotal > 0.001) {
        lowerGrid.addSplashImpulse(2.8, -0.4, Math.min(0.95, stairSpillTotal * 6.5), 0.65);
      }
      if (breachSpillTotal > 0.001) {
        const bx = breachSpillWxSum / breachSpillTotal;
        const bz = breachSpillWzSum / breachSpillTotal;
        lowerGrid.addSplashImpulse(bx, bz, Math.min(0.95, breachSpillTotal * 7.5), 0.55);
      }
    }
    if (upperGrid && overflowTotal > 0.001) {
      upperGrid.addSplashImpulse(2.8, -0.4, Math.min(0.7, overflowTotal * 3.5), 0.55);
    }

    // Semi-Lagrangian advection of surface foam along (vx, vz) so foam visibly rides currents
    if (totalVolume > 0.002) {
      const scratch = this._foamScratch;
      const invDx = 1.0 / dx;
      const invDz = 1.0 / dz;
      for (let z = 0; z < nz; z++) {
        const rowOff = z * nx;
        for (let x = 0; x < nx; x++) {
          const i = rowOff + x;
          if (hArr[i] <= 0.0012 || breached[i]) {
            scratch[i] = foamArr[i];
            continue;
          }
          const vx = vxArr[i];
          const vz = vzArr[i];
          if (vx * vx + vz * vz < 0.0025) {
            scratch[i] = foamArr[i];
            continue;
          }
          const sx = Math.max(0, Math.min(nx - 1.001, x - vx * dt * invDx));
          const sz = Math.max(0, Math.min(nz - 1.001, z - vz * dt * invDz));
          const x0 = sx | 0;
          const z0 = sz | 0;
          const fx = sx - x0;
          const fz = sz - z0;
          const i00 = z0 * nx + x0;
          const fAdv = (
            foamArr[i00] * (1 - fx) * (1 - fz) +
            foamArr[i00 + 1] * fx * (1 - fz) +
            foamArr[i00 + nx] * (1 - fx) * fz +
            foamArr[i00 + nx + 1] * fx * fz
          );
          scratch[i] = fAdv * 0.72 + foamArr[i] * 0.28;
        }
      }
      foamArr.set(scratch);
    }

    // Emit exact exterior edge outflows for volume-conserving transfer onto outdoor ground water
    if (this._edgeOutflowIndices.length > 0) {
      const cellArea = this.cellArea;
      for (let k = 0; k < this._edgeOutflowIndices.length; k++) {
        const idx = this._edgeOutflowIndices[k];
        const amount = this._edgeOutflowMap[idx];
        if (amount <= 0) continue;
        const x = idx % nx;
        const z = (idx - x) / nx;
        const wx = cellWx[x];
        const wz = cellWz[z];
        let dirX = 0;
        let dirZ = 0;
        if (x <= 1) dirX = -1;
        else if (x >= nx - 2) dirX = 1;
        if (z <= 1) dirZ = -1;
        else if (z >= nz - 2) dirZ = 1;
        if (dirX === 0 && dirZ === 0) {
          // Fallback outward normal based on nearest boundary
          const distX = (this.width * 0.5) - Math.abs(wx);
          const distZ = (this.depth * 0.5) - Math.abs(wz);
          if (distX < distZ) dirX = wx >= 0 ? 1 : -1;
          else dirZ = wz >= 0 ? 1 : -1;
        }
        const dLen = Math.hypot(dirX, dirZ) || 1;
        this.edgeOutflows.push({
          x: wx,
          z: wz,
          amount,
          volume: amount * cellArea,
          dirX: dirX / dLen,
          dirZ: dirZ / dLen
        });
      }
    }

    // Update vertical surface velocity over full frame dt
    const invDt = 1.0 / dt;
    for (let i = 0; i < hArr.length; i++) {
      this.vel[i] = (hArr[i] - this._prevH[i]) * invDt;
    }

    this._hasWater = totalVolume > 1e-7;
    this._hasWetness = anyWet || this._hasWater;
    this.lastEvaporatedVolume = totalEvap;
    return totalVolume;
  }

  drain() {
    this.h.fill(0);
    this.fluxR.fill(0);
    this.fluxD.fill(0);
    this.vx.fill(0);
    this.vz.fill(0);
    this.vel.fill(0);
    this.foam.fill(0);
    this.wetness.fill(0);
    this.spillPoints.length = 0;
    this.edgeOutflows.length = 0;
    if (this._edgeOutflowIndices.length > 0) {
      for (let k = 0; k < this._edgeOutflowIndices.length; k++) {
        this._edgeOutflowMap[this._edgeOutflowIndices[k]] = 0;
      }
      this._edgeOutflowIndices.length = 0;
    }
    this._hasWater = false;
    this._hasWetness = false;
    this.lastEvaporatedVolume = 0;
  }
}

/**
 * Transfers exact exterior edge outflow volume from an indoor house WaterGrid onto the outdoor WaterGrid,
 * conserving physical water volume (m^3) across differing grid resolutions and injecting outward momentum.
 */
export function transferHouseEdgeOutflowsToOutdoor({
  houseGrid,
  houseOffsetX = 0,
  houseOffsetZ = 0,
  outdoorGrid,
  outdoorOffsetX = 0,
  outdoorOffsetZ = 0,
  pushDist = 0.55,
  splashScale = 1.0
}) {
  if (!houseGrid || !outdoorGrid || !houseGrid.edgeOutflows || houseGrid.edgeOutflows.length === 0) {
    return { transferredVolume: 0, landings: [] };
  }

  let transferredVolume = 0;
  const landings = [];
  const outflows = houseGrid.edgeOutflows;

  for (let i = 0; i < outflows.length; i++) {
    const out = outflows[i];
    if (out.volume <= 0) continue;
    const worldX = houseOffsetX + out.x + out.dirX * pushDist;
    const worldZ = houseOffsetZ + out.z + out.dirZ * pushDist;
    const localOutX = worldX - outdoorOffsetX;
    const localOutZ = worldZ - outdoorOffsetZ;
    outdoorGrid.addVolumeAt(localOutX, localOutZ, out.volume, {
      impulse: Math.min(0.85, out.volume * 18.0 * splashScale),
      radius: 0.75,
      dirX: out.dirX,
      dirZ: out.dirZ
    });
    transferredVolume += out.volume;
    landings.push({
      x: worldX,
      z: worldZ,
      edgeX: houseOffsetX + out.x,
      edgeZ: houseOffsetZ + out.z,
      volume: out.volume,
      amount: out.amount,
      dirX: out.dirX,
      dirZ: out.dirZ
    });
  }

  return { transferredVolume, landings };
}

/**
 * Couples deep outdoor floodwater into a house's Floor 0 grid through breached exterior walls
 * whenever the outdoor water surface rises above the Floor 0 slab elevation.
 * Strictly conserves physical water volume (m^3).
 */
export function coupleOutdoorToHouseFloor0({
  outdoorGrid,
  outdoorOffsetX = 0,
  outdoorOffsetZ = 0,
  outdoorBaseY = -0.185,
  houseGrid,
  houseOffsetX = 0,
  houseOffsetZ = 0,
  houseBaseY = 0.0,
  breachedEdges = [],
  dt = 0.016
}) {
  if (!outdoorGrid || !houseGrid || !outdoorGrid.isActive() || !breachedEdges.length || dt <= 0) {
    return 0;
  }

  const nx = outdoorGrid.nx;
  const nz = outdoorGrid.nz;
  const cellWx = outdoorGrid._cellWx;
  const cellWz = outdoorGrid._cellWz;
  const hArr = outdoorGrid.h;
  const bedArr = outdoorGrid.bedElevation;
  const blocked = outdoorGrid.blocked;
  const outArea = outdoorGrid.cellArea;
  const flowRate = Math.min(0.65, 2.4 * dt);
  const halfHouseW = houseGrid.width * 0.5;
  const halfHouseD = houseGrid.depth * 0.5;
  let totalInflow = 0;

  for (let e = 0; e < breachedEdges.length; e++) {
    const edge = breachedEdges[e];
    const minLocalX = edge.minX - outdoorOffsetX;
    const maxLocalX = edge.maxX - outdoorOffsetX;
    const minLocalZ = edge.minZ - outdoorOffsetZ;
    const maxLocalZ = edge.maxZ - outdoorOffsetZ;

    const ix0 = Math.max(0, Math.floor(((minLocalX + outdoorGrid.width * 0.5) / outdoorGrid.width) * nx));
    const ix1 = Math.min(nx - 1, Math.ceil(((maxLocalX + outdoorGrid.width * 0.5) / outdoorGrid.width) * nx));
    const iz0 = Math.max(0, Math.floor(((minLocalZ + outdoorGrid.depth * 0.5) / outdoorGrid.depth) * nz));
    const iz1 = Math.min(nz - 1, Math.ceil(((maxLocalZ + outdoorGrid.depth * 0.5) / outdoorGrid.depth) * nz));

    for (let z = iz0; z <= iz1; z++) {
      const wz = cellWz[z];
      if (wz < minLocalZ || wz > maxLocalZ) continue;
      const rowOff = z * nx;
      for (let x = ix0; x <= ix1; x++) {
        const wx = cellWx[x];
        if (wx < minLocalX || wx > maxLocalX) continue;
        const idx = rowOff + x;
        if (blocked[idx] || hArr[idx] <= 0.01) continue;

        const outSurfY = outdoorBaseY + bedArr[idx] + hArr[idx];
        if (outSurfY <= houseBaseY + 0.008) continue;

        const worldX = outdoorOffsetX + wx;
        const worldZ = outdoorOffsetZ + wz;
        const inLocalX = Math.max(-halfHouseW + 0.2, Math.min(halfHouseW - 0.2, worldX - houseOffsetX));
        const inLocalZ = Math.max(-halfHouseD + 0.2, Math.min(halfHouseD - 0.2, worldZ - houseOffsetZ));
        const inDepth = houseGrid.getDepthAt(inLocalX, inLocalZ);
        const inSurfY = houseBaseY + inDepth;

        if (outSurfY <= inSurfY + 0.006) continue;
        const head = outSurfY - Math.max(houseBaseY, inSurfY);
        const dh = Math.min(hArr[idx] * 0.45, head * flowRate);
        if (dh <= 1e-6) continue;

        hArr[idx] -= dh;
        const volM3 = dh * outArea;
        houseGrid.addVolumeAt(inLocalX, inLocalZ, volM3, {
          impulse: Math.min(0.45, dh * 4.5),
          radius: 0.65,
          dirX: edge.inwardX ?? 0,
          dirZ: edge.inwardZ ?? 0
        });
        totalInflow += volM3;
      }
    }
  }

  return totalInflow;
}
