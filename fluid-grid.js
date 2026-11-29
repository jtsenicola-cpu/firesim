/**
 * Pure 2D volume-conserving shallow-water heightfield grid (no Three.js or DOM dependencies).
 * Features:
 * - dt-invariant substepped pipe-model shallow-water wave equations with momentum & reflections
 * - Smooth capillary surface tension & micro-relief for organic puddle formation and merging
 * - 2D horizontal velocity field (vx, vz) for flow-advected surface ripples
 * - Dynamic turbulence/impact/boil-off foam field & persistent floor wetness with thermal drying
 * - Radial/directional splash impulse injection, stairwell drainage, breached-slab waterfalls,
 *   and upward floor-to-floor flood overflow.
 */
export class WaterGrid {
  constructor(width = 8.0, depth = 5.6, nx = 48, nz = 34) {
    this.width = width;
    this.depth = depth;
    this.nx = nx;
    this.nz = nz;
    this.dx = width / nx;
    this.dz = depth / nz;

    const count = nx * nz;
    this.h = new Float32Array(count);
    this.fluxR = new Float32Array(count); // Volumetric flux rate across right face (+X)
    this.fluxD = new Float32Array(count); // Volumetric flux rate across down face (+Z)
    this.vx = new Float32Array(count);    // Horizontal flow velocity X (m/s)
    this.vz = new Float32Array(count);    // Horizontal flow velocity Z (m/s)
    this.vel = new Float32Array(count);   // Vertical surface velocity dh/dt (m/s)
    this.foam = new Float32Array(count);  // Surface turbulence/splash/boil foam (0..1)
    this.wetness = new Float32Array(count); // Persistent floor wetness (0..1)
    this._prevH = new Float32Array(count);
    this.breached = new Uint8Array(count);
    this.blocked = new Uint8Array(count);
    this.edgeOpen = new Uint8Array(count);
    this.openEdges = { left: false, right: false, back: false, front: false };
    this.spillPoints = [];

    // Multi-frequency deterministic floor micro-relief (0..0.0038m) so small spills form organic puddles
    this.relief = new Float32Array(count);
    for (let z = 0; z < nz; z++) {
      const wz = ((z + 0.5) / nz) * depth - depth * 0.5;
      for (let x = 0; x < nx; x++) {
        const wx = ((x + 0.5) / nx) * width - width * 0.5;
        const i = z * nx + x;
        const n1 = Math.sin(wx * 1.45 + wz * 1.15) * Math.cos(wx * 0.92 - wz * 1.65);
        const n2 = Math.sin(wx * 3.1 - wz * 2.4 + 1.3) * 0.35;
        const combined = Math.max(-1, Math.min(1, n1 * 0.72 + n2));
        this.relief[i] = (combined * 0.5 + 0.5) * 0.0038;
      }
    }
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
    const { gx, gz } = this._worldToGrid(worldX, worldZ);

    let weightSum = 0;
    let useUnblockedOnly = true;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const ix = gx + dx;
        const iz = gz + dz;
        if (ix >= 0 && ix < this.nx && iz >= 0 && iz < this.nz) {
          if (this.blocked[iz * this.nx + ix]) continue;
          const d2 = dx * dx + dz * dz;
          weightSum += d2 === 0 ? 0.52 : (d2 === 1 ? 0.085 : 0.035);
        }
      }
    }
    if (weightSum <= 0) {
      // Fallback: search outer 5x5 ring for unblocked floor cells around an obstacle before injecting onto blocked cell
      let outerCount = 0;
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          const ix = gx + dx;
          const iz = gz + dz;
          if (ix >= 0 && ix < this.nx && iz >= 0 && iz < this.nz && !this.blocked[iz * this.nx + ix]) {
            outerCount++;
          }
        }
      }
      if (outerCount > 0) {
        const w = 1 / outerCount;
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            const ix = gx + dx;
            const iz = gz + dz;
            if (ix >= 0 && ix < this.nx && iz >= 0 && iz < this.nz && !this.blocked[iz * this.nx + ix]) {
              const idx = iz * this.nx + ix;
              this.h[idx] = Math.min(12.0, this.h[idx] + amount * w);
              this.wetness[idx] = Math.min(1.0, this.wetness[idx] + Math.min(1.0, amount * 14.0) * w + 0.12 * w);
            }
          }
        }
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
        for (let dx = -1; dx <= 1; dx++) {
          const ix = gx + dx;
          const iz = gz + dz;
          if (ix >= 0 && ix < this.nx && iz >= 0 && iz < this.nz) {
            const d2 = dx * dx + dz * dz;
            weightSum += d2 === 0 ? 0.52 : (d2 === 1 ? 0.085 : 0.035);
          }
        }
      }
    }
    if (weightSum <= 0) return;

    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const ix = gx + dx;
        const iz = gz + dz;
        if (ix >= 0 && ix < this.nx && iz >= 0 && iz < this.nz) {
          const idx = iz * this.nx + ix;
          if (useUnblockedOnly && this.blocked[idx]) continue;
          const d2 = dx * dx + dz * dz;
          const rawW = d2 === 0 ? 0.52 : (d2 === 1 ? 0.085 : 0.035);
          const w = rawW / weightSum;
          this.h[idx] = Math.min(12.0, this.h[idx] + amount * w);
          this.wetness[idx] = Math.min(1.0, this.wetness[idx] + Math.min(1.0, amount * 14.0) * w + 0.12 * w);
        }
      }
    }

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
    const { gx, gz } = this._worldToGrid(worldX, worldZ);
    const radX = Math.max(1, Math.ceil(radius / this.dx));
    const radZ = Math.max(1, Math.ceil(radius / this.dz));
    const nx = this.nx;
    const nz = this.nz;

    for (let dz = -radZ - 1; dz <= radZ + 1; dz++) {
      const iz = gz + dz;
      if (iz < 0 || iz >= nz) continue;
      const cellWz = ((iz + 0.5) / nz) * this.depth - this.depth * 0.5;
      for (let dx = -radX - 1; dx <= radX + 1; dx++) {
        const ix = gx + dx;
        if (ix < 0 || ix >= nx) continue;

        const cellWx = ((ix + 0.5) / nx) * this.width - this.width * 0.5;
        const i = iz * nx + ix;
        const hC = this.h[i];

        // Foam blooms symmetrically around impact center
        const cellDist = Math.hypot(cellWx - worldX, cellWz - worldZ);
        if (cellDist < radius && hC > 0.0015) {
          const f0 = 1.0 - cellDist / radius;
          const sf = f0 * f0 * (3.0 - 2.0 * f0);
          this.foam[i] = Math.min(1.0, this.foam[i] + sf * Math.min(0.85, strength * 0.65));
        }

        // Exact world-space right face (+X) at ((ix + 1) / nx) * width - width / 2
        if (ix < nx - 1) {
          const hR = this.h[i + 1];
          const wet = Math.max(hC, hR);
          if (wet > 0.004) {
            const faceWx = ((ix + 1.0) / nx) * this.width - this.width * 0.5;
            const rx = faceWx - worldX;
            const rz = cellWz - worldZ;
            const faceDist = Math.hypot(rx, rz);
            if (faceDist < radius && faceDist > 1e-4) {
              const f = 1.0 - faceDist / radius;
              const sf = f * f * (3.0 - 2.0 * f);
              const radial = (rx / faceDist) * sf * strength * 1.4;
              const directional = dirX * sf * strength * 0.9;
              this.fluxR[i] += (radial + directional) * Math.min(1.0, wet * 22.0);
            }
          }
        }

        // Exact world-space down face (+Z) at ((iz + 1) / nz) * depth - depth / 2
        if (iz < nz - 1) {
          const hD = this.h[i + nx];
          const wet = Math.max(hC, hD);
          if (wet > 0.004) {
            const faceWz = ((iz + 1.0) / nz) * this.depth - this.depth * 0.5;
            const rx = cellWx - worldX;
            const rz = faceWz - worldZ;
            const faceDist = Math.hypot(rx, rz);
            if (faceDist < radius && faceDist > 1e-4) {
              const f = 1.0 - faceDist / radius;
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

  getVelocityAt(worldX, worldZ) {
    const ix = Math.max(0, Math.min(this.nx - 1, Math.floor(((worldX + this.width * 0.5) / this.width) * this.nx)));
    const iz = Math.max(0, Math.min(this.nz - 1, Math.floor(((worldZ + this.depth * 0.5) / this.depth) * this.nz)));
    const idx = iz * this.nx + ix;
    return { x: this.vx[idx], z: this.vz[idx] };
  }

  /**
   * Bilinearly samples water depth, horizontal flow velocity (vx, vz), and surface slope
   * (slopeX, slopeZ) at (worldX, worldZ). Returns null when outside the floor footprint.
   */
  sampleSurfaceAt(worldX, worldZ) {
    const halfW = this.width * 0.5;
    const halfD = this.depth * 0.5;
    if (worldX < -halfW || worldX > halfW || worldZ < -halfD || worldZ > halfD) {
      return null;
    }

    const nx = this.nx;
    const nz = this.nz;
    const fx = Math.max(0, Math.min(nx - 1, ((worldX + halfW) / this.width) * nx - 0.5));
    const fz = Math.max(0, Math.min(nz - 1, ((worldZ + halfD) / this.depth) * nz - 0.5));
    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const x1 = Math.min(nx - 1, x0 + 1);
    const z1 = Math.min(nz - 1, z0 + 1);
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
      return { depth: 0, vx: 0, vz: 0, slopeX: 0, slopeZ: 0 };
    }

    const invW = 1.0 / wSum;
    const depth = (
      (this.breached[i00] ? 0 : this.h[i00]) * w00 +
      (this.breached[i10] ? 0 : this.h[i10]) * w10 +
      (this.breached[i01] ? 0 : this.h[i01]) * w01 +
      (this.breached[i11] ? 0 : this.h[i11]) * w11
    ) * invW;
    const vx = (this.vx[i00] * w00 + this.vx[i10] * w10 + this.vx[i01] * w01 + this.vx[i11] * w11) * invW;
    const vz = (this.vz[i00] * w00 + this.vz[i10] * w10 + this.vz[i01] * w01 + this.vz[i11] * w11) * invW;

    const ix = Math.round(fx);
    const iz = Math.round(fz);
    const iL = iz * nx + Math.max(0, ix - 1);
    const iR = iz * nx + Math.min(nx - 1, ix + 1);
    const iU = Math.max(0, iz - 1) * nx + ix;
    const iD = Math.min(nz - 1, iz + 1) * nx + ix;
    const hL = this.blocked[iL] || this.breached[iL] ? depth : this.h[iL];
    const hR = this.blocked[iR] || this.breached[iR] ? depth : this.h[iR];
    const hU = this.blocked[iU] || this.breached[iU] ? depth : this.h[iU];
    const hD = this.blocked[iD] || this.breached[iD] ? depth : this.h[iD];

    const slopeX = (hR - hL) / (2.0 * this.dx);
    const slopeZ = (hD - hU) / (2.0 * this.dz);

    return { depth, vx, vz, slopeX, slopeZ };
  }

  getTotalVolume() {
    let sum = 0;
    for (let i = 0; i < this.h.length; i++) sum += this.h[i];
    return sum;
  }

  getAverageWetness() {
    let sum = 0;
    for (let i = 0; i < this.wetness.length; i++) sum += this.wetness[i];
    return sum / this.wetness.length;
  }

  clearBreaches() {
    this.breached.fill(0);
  }

  clearObstacles() {
    this.blocked.fill(0);
  }

  setObstacleRect(minX, maxX, minZ, maxZ, isBlocked = true) {
    const val = isBlocked ? 1 : 0;
    for (let z = 0; z < this.nz; z++) {
      const wz = ((z + 0.5) / this.nz) * this.depth - this.depth / 2;
      if (wz < minZ || wz > maxZ) continue;
      for (let x = 0; x < this.nx; x++) {
        const wx = ((x + 0.5) / this.nx) * this.width - this.width / 2;
        if (wx >= minX && wx <= maxX) {
          this.blocked[z * this.nx + x] = val;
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
      const wz = ((z + 0.5) / this.nz) * this.depth - this.depth * 0.5;
      if (wz < minZ || wz > maxZ) continue;
      for (let x = 0; x < this.nx; x++) {
        const wx = ((x + 0.5) / this.nx) * this.width - this.width * 0.5;
        if (wx >= minX && wx <= maxX) {
          this.edgeOpen[z * this.nx + x] = val;
        }
      }
    }
  }

  setBreachedRect(minX, maxX, minZ, maxZ) {
    for (let z = 0; z < this.nz; z++) {
      const wz = ((z + 0.5) / this.nz) * this.depth - this.depth * 0.5;
      if (wz < minZ || wz > maxZ) continue;
      for (let x = 0; x < this.nx; x++) {
        const wx = ((x + 0.5) / this.nx) * this.width - this.width * 0.5;
        if (wx >= minX && wx <= maxX) {
          this.breached[z * this.nx + x] = 1;
        }
      }
    }
  }

  step(dt, lowerGrid = null, floorTemp = 22, upperGrid = null, floorHeight = 2.8) {
    if (dt <= 0) return this.getTotalVolume();
    this.spillPoints.length = 0;

    const nx = this.nx;
    const nz = this.nz;
    const dx = this.dx;
    const dz = this.dz;
    const gravity = 9.8;
    const cellSize = (dx + dz) * 0.5;
    const invCell = 1.0 / cellSize;

    // Resolution-independent shallow-water wave acceleration (physical speed ~2.85 m/s)
    const pipeAccel = 0.84 * gravity * invCell * invCell;
    const cflMaxDt = Math.min(0.012, 0.34 / Math.sqrt(pipeAccel));
    const subSteps = Math.max(1, Math.min(8, Math.ceil(dt / cflMaxDt)));
    const subDt = dt / subSteps;

    // Smooth surface-tension transition so small puddles stay localized & organic without jagged freezing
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

    let totalVolume = 0;

    for (let s = 0; s < subSteps; s++) {
      // 1. Update horizontal pipe flux rates from total surface elevation (relief + water depth), respecting obstacles
      for (let z = 0; z < nz; z++) {
        for (let x = 0; x < nx; x++) {
          const i = z * nx + x;
          if (this.blocked[i]) {
            this.fluxR[i] = 0;
            this.fluxD[i] = 0;
            continue;
          }
          const hC = this.h[i];
          const surfC = hC + this.relief[i];

          if (x < nx - 1 && !this.blocked[i + 1]) {
            const hR = this.h[i + 1];
            const surfR = hR + this.relief[i + 1];
            const dhR = surfC - surfR;
            const donorH = dhR > 0 ? hC : hR;
            const avgH = 0.5 * (hC + hR);
            // Depth-dependent viscous bed drag: low drag in deep water (lively ripples), higher drag in thin films
            const friction = 0.85 + 2.6 * Math.exp(-avgH * 65.0);
            const damp = Math.exp(-friction * subDt);

            if (donorH > tensionMin) {
              const t = Math.min(1.0, (donorH - tensionMin) * invTensionSpan);
              const mob = t * t * (3.0 - 2.0 * t);
              this.fluxR[i] = this.fluxR[i] * damp + subDt * pipeAccel * dhR * mob;
            } else {
              this.fluxR[i] *= damp * 0.65;
            }
          } else {
            this.fluxR[i] = 0;
          }

          if (z < nz - 1 && !this.blocked[i + nx]) {
            const hD = this.h[i + nx];
            const surfD = hD + this.relief[i + nx];
            const dhD = surfC - surfD;
            const donorH = dhD > 0 ? hC : hD;
            const avgH = 0.5 * (hC + hD);
            const friction = 0.85 + 2.6 * Math.exp(-avgH * 65.0);
            const damp = Math.exp(-friction * subDt);

            if (donorH > tensionMin) {
              const t = Math.min(1.0, (donorH - tensionMin) * invTensionSpan);
              const mob = t * t * (3.0 - 2.0 * t);
              this.fluxD[i] = this.fluxD[i] * damp + subDt * pipeAccel * dhD * mob;
            } else {
              this.fluxD[i] *= damp * 0.65;
            }
          } else {
            this.fluxD[i] = 0;
          }
        }
      }

      // 2. Clamp per-cell total outflow so no cell can ever go negative (strict mass conservation)
      for (let z = 0; z < nz; z++) {
        for (let x = 0; x < nx; x++) {
          const i = z * nx + x;
          let outRate = 0;
          if (x < nx - 1 && this.fluxR[i] > 0) outRate += this.fluxR[i];
          if (x > 0 && this.fluxR[i - 1] < 0) outRate -= this.fluxR[i - 1];
          if (z < nz - 1 && this.fluxD[i] > 0) outRate += this.fluxD[i];
          if (z > 0 && this.fluxD[i - nx] < 0) outRate -= this.fluxD[i - nx];

          const outVol = outRate * subDt;
          const maxOut = this.h[i] * 0.999;
          if (outVol > maxOut && outVol > 1e-12) {
            const scale = maxOut / outVol;
            if (x < nx - 1 && this.fluxR[i] > 0) this.fluxR[i] *= scale;
            if (x > 0 && this.fluxR[i - 1] < 0) this.fluxR[i - 1] *= scale;
            if (z < nz - 1 && this.fluxD[i] > 0) this.fluxD[i] *= scale;
            if (z > 0 && this.fluxD[i - nx] < 0) this.fluxD[i - nx] *= scale;
          }
        }
      }

      // 3. Apply conservative flux exchange, evaporation, drainage, foam & wetness
      totalVolume = 0;
      const lowerStairDepth = lowerGrid ? lowerGrid.getDepthAt(2.8, -0.4) : 0;
      const lowerCenterDepth = lowerGrid ? lowerGrid.getDepthAt(0, 0) : 0;

      for (let z = 0; z < nz; z++) {
        const wz = ((z + 0.5) / nz) * this.depth - this.depth * 0.5;
        const inStairZ = wz >= stairMinZ && wz <= stairMaxZ;

        for (let x = 0; x < nx; x++) {
          const i = z * nx + x;
          const prevH = this.h[i];

          let netRate = 0;
          if (x < nx - 1) netRate -= this.fluxR[i];
          if (x > 0) netRate += this.fluxR[i - 1];
          if (z < nz - 1) netRate -= this.fluxD[i];
          if (z > 0) netRate += this.fluxD[i - nx];

          let nextH = Math.max(0, prevH + netRate * subDt - evapPerSub);

          const wx = ((x + 0.5) / nx) * this.width - this.width * 0.5;

          // Breached floor slab drainage directly to lower floor (drain completely to 0 so no ghost film floats)
          if (lowerGrid && this.breached[i] && nextH > 0 && lowerCenterDepth < floorHeight * 0.95) {
            const spill = nextH > 0.002
              ? Math.min(nextH, nextH * Math.min(0.92, 4.8 * subDt))
              : nextH;
            nextH -= spill;
            lowerGrid.addWaterAt(wx, wz, spill, {
              impulse: spill > 0.001 ? Math.min(0.9, spill * 14.0) : 0,
              radius: 0.45
            });
            if (spill > 0.0007 && this.spillPoints.length < 20) {
              this.spillPoints.push({ x: wx, z: wz, amount: spill, isStairwell: false });
            }
          }

          // Stairwell opening drainage on right side unless lower floor is flooded to ceiling
          if (lowerGrid && wx >= stairMinX && inStairZ && nextH > 0.012 && lowerStairDepth < floorHeight * 0.95) {
            const spill = Math.min(nextH, nextH * Math.min(0.85, 3.2 * subDt));
            nextH -= spill;
            lowerGrid.addWaterAt(2.8, -0.4, spill, { impulse: Math.min(0.85, spill * 10.0), radius: 0.6 });
            this.foam[i] = Math.min(1.0, this.foam[i] + spill * 6.0);
            if (spill > 0.0007 && this.spillPoints.length < 20) {
              this.spillPoints.push({ x: 2.8, z: -0.4, amount: spill, isStairwell: true });
            }
          }

          // Open-edge slab spilloff when exterior walls are breached/destroyed
          const onOpenEdge =
            this.edgeOpen[i] === 1 ||
            (this.openEdges.left && x === 0) ||
            (this.openEdges.right && x === nx - 1) ||
            (this.openEdges.back && z === 0) ||
            (this.openEdges.front && z === nz - 1);
          if (onOpenEdge && nextH > 0.008) {
            const spill = Math.min(nextH, nextH * Math.min(0.85, 3.2 * subDt));
            nextH -= spill;
            if (lowerGrid && lowerGrid.getDepthAt(wx, wz) < floorHeight * 0.95) {
              lowerGrid.addWaterAt(wx, wz, spill, { impulse: Math.min(0.7, spill * 10.0), radius: 0.4 });
            }
            if (spill > 0.0007 && this.spillPoints.length < 24) {
              this.spillPoints.push({ x: wx, z: wz, amount: spill, isStairwell: false, isEdge: true });
            }
          }

          // Upward stairwell flood overflow when water rises above ceiling height
          if (upperGrid && nextH > floorHeight) {
            const overflow = nextH - floorHeight;
            nextH = floorHeight;
            upperGrid.addWaterAt(2.8, -0.4, overflow, { impulse: Math.min(0.6, overflow * 4.0) });
          }

          this.h[i] = nextH;
          totalVolume += nextH;

          // Horizontal velocity (m/s) derived from average face fluxes
          const qx = 0.5 * ((x > 0 ? this.fluxR[i - 1] : 0) + (x < nx - 1 ? this.fluxR[i] : 0));
          const qz = 0.5 * ((z > 0 ? this.fluxD[i - nx] : 0) + (z < nz - 1 ? this.fluxD[i] : 0));
          const effH = Math.max(nextH, 0.018);
          const vx = Math.max(-3.0, Math.min(3.0, (qx * dx) / effH));
          const vz = Math.max(-3.0, Math.min(3.0, (qz * dz) / effH));
          this.vx[i] = vx;
          this.vz[i] = vz;

          // Dynamic foam from wave convergence, flow turbulence, and thermal boil-off
          if (nextH > 0.0012 && !this.breached[i]) {
            const speed = Math.hypot(vx, vz);
            const convergence = Math.max(0, netRate) * 2.2;
            const shearFoam = Math.max(0, speed - 0.32) * 0.75;
            const boilFoam = heatBoilFactor * 1.35;
            const nextFoam = this.foam[i] * foamDecay + (convergence + shearFoam + boilFoam) * subDt;
            this.foam[i] = Math.min(1.0, nextFoam);

            // Rapid surface wetting
            this.wetness[i] = Math.min(1.0, this.wetness[i] + subDt * 5.0);
          } else if (this.breached[i]) {
            this.foam[i] = 0;
            this.wetness[i] = 0;
          } else {
            this.foam[i] *= foamDecay * 0.5;
            // Gradual floor drying accelerated by compartment heat
            this.wetness[i] = Math.max(0.0, this.wetness[i] - dryRate);
          }
        }
      }
    }

    // Update vertical surface velocity over full frame dt
    const invDt = 1.0 / dt;
    for (let i = 0; i < this.h.length; i++) {
      this.vel[i] = (this.h[i] - this._prevH[i]) * invDt;
    }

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
  }
}
