/**
 * Pure thermal, material-specific combustion, radiative fire spread, flashover,
 * BLEVE solvent rupture, gas cooling, roof/wall ventilation, and stairwell convection model.
 * No Three.js or DOM dependencies so it can be unit-tested in Node.js.
 */

export const AMBIENT_TEMP = 22;
export const AMBIENT_O2 = 0.21;
export const FLASHOVER_TEMP = 480;

/**
 * Cools a compartment's hot upper gas layer directly when water spray vaporizes into steam.
 */
export function coolCompartmentGas(floorTemps, floor, amount = 1.0) {
  if (!floorTemps || floor < 0 || floor >= floorTemps.length || amount <= 0) return 0;
  const excess = Math.max(0, floorTemps[floor] - AMBIENT_TEMP);
  if (excess <= 1) return 0;
  const drop = Math.min(excess, (12 + excess * 0.085) * amount);
  floorTemps[floor] = Math.max(AMBIENT_TEMP, floorTemps[floor] - drop);
  return drop;
}

/**
 * Steps compartment temperatures, oxygen depletion/backdraft, stairwell convective
 * heat rise, material-specific radiative item-to-item spread, BLEVE rupture checks,
 * roof/wall breach ventilation, and upper-layer flashover preheating.
 */
export function stepThermalCompartments({
  dt,
  flammables,
  floorTemps,
  floorSoot,
  floorO2 = [AMBIENT_O2, AMBIENT_O2, AMBIENT_O2],
  windows,
  breachedCeiling = null,
  wallVentFactor = null,
  floorWaterVolumes = null,
  getPos,
  onIgnite,
  onRupture
}) {
  const numFloors = floorTemps.length;
  const fireCounts = new Array(numFloors).fill(0);

  // Fast idle early-out for cool, untouched houses
  let isActive = false;
  for (let f = 0; f < numFloors; f++) {
    if (floorTemps[f] > AMBIENT_TEMP + 0.05 || floorSoot[f] > 0.001 || (floorO2[f] ?? AMBIENT_O2) < AMBIENT_O2 - 0.001) {
      isActive = true;
      break;
    }
  }
  if (!isActive) {
    for (let i = 0; i < flammables.length; i++) {
      const it = flammables[i];
      if (it.burning || it.temp > AMBIENT_TEMP + 0.2) {
        isActive = true;
        break;
      }
    }
  }
  if (!isActive) return fireCounts;

  const RADIATIVE_RANGE = 2.65;
  const RADIATIVE_RANGE_SQ = RADIATIVE_RANGE * RADIATIVE_RANGE;
  const BLEVE_RANGE = 2.9;
  const BLEVE_RANGE_SQ = BLEVE_RANGE * BLEVE_RANGE;

  // 1. Item combustion, oxygen throttling, cooling, radiative spread, BLEVE rupture, and flashover preheating
  for (let i = 0; i < flammables.length; i++) {
    const item = flammables[i];
    if (item.shattered) continue;
    const f = item.floor;
    const o2 = floorO2[f] ?? AMBIENT_O2;
    const o2Factor = Math.max(0.18, Math.min(1.2, (o2 - 0.06) / 0.15));

    const burnRateMult = item.burnRate ?? 1.0;
    const heatYieldMult = item.heatYield ?? 1.0;
    const sootYieldMult = item.sootYield ?? 1.0;
    const ignitionTemp = item.ignitionTemp ?? 260;

    // Pressurized volatile containers (e.g. Solvent Cans) undergo BLEVE thermal rupture under intense heat
    if (item.explosive && !item.ruptured) {
      const ruptureTemp = item.ruptureTemp ?? 310;
      const ambientExposure = floorTemps[f] > 240 ? (floorTemps[f] - 240) * 0.25 * dt : 0;
      if (ambientExposure > 0 && !item.burning) {
        item.temp = Math.min(900, item.temp + ambientExposure);
      }
      if (item.temp >= ruptureTemp || (item.burning && item.fuel < 0.92)) {
        item.ruptured = true;
        item.burning = true;
        item.fuel = Math.min(item.fuel, 0.22);
        item.temp = Math.max(item.temp, 780);
        floorTemps[f] = Math.min(840, floorTemps[f] + 150);
        floorSoot[f] = Math.min(1.0, floorSoot[f] + 0.22);

        // Flash-heat / ignite nearby dry combustibles on the same floor
        const posA = getPos(item);
        for (let j = 0; j < flammables.length; j++) {
          if (i === j) continue;
          const other = flammables[j];
          if (other.shattered || other.floor !== f || other.fuel <= 0.08) continue;
          const posB = getPos(other);
          const dx = posA.x - posB.x;
          const dy = posA.y - posB.y;
          const dz = posA.z - posB.z;
          const distSq = dx * dx + dy * dy + dz * dz;
          if (distSq < BLEVE_RANGE_SQ) {
            const dist = Math.sqrt(distSq);
            const flash = (1.0 - dist / BLEVE_RANGE) * 320 * (1.0 - (other.wetness ?? 0) * 0.7);
            other.temp += flash;
            if (!other.burning && other.wetness < 0.45 && other.temp >= (other.ignitionTemp ?? 260)) {
              other.burning = true;
              if (onIgnite) onIgnite(other);
            }
          }
        }
        if (onRupture) onRupture(item, posA);
      }
    }

    if (item.burning && item.fuel > 0) {
      fireCounts[f]++;
      const heatOutput = (1.0 - item.wetness * 0.55) * o2Factor * heatYieldMult;
      item.fuel = Math.max(0, item.fuel - dt * 0.024 * burnRateMult * (1.0 - item.wetness * 0.55) * o2Factor);
      item.temp = Math.min(890, item.temp + dt * 60 * heatOutput);
      floorTemps[f] = Math.min(820, floorTemps[f] + dt * 24 * heatOutput);
      floorSoot[f] = Math.min(1.0, floorSoot[f] + dt * 0.045 * sootYieldMult);
      floorO2[f] = Math.max(0.06, o2 - dt * 0.0085 * heatOutput);

      // Emitter-temperature-aware radiative + convective heat transfer to nearby dry combustibles
      const posA = getPos(item);
      const emitterTempFactor = Math.max(0.68, Math.min(1.22, (item.temp - 80) / 480));
      const yieldScale = Math.min(1.35, 0.75 + 0.25 * heatYieldMult) * emitterTempFactor;

      for (let j = 0; j < flammables.length; j++) {
        if (i === j) continue;
        const other = flammables[j];
        if (other.burning || other.shattered || other.fuel <= 0.1 || other.wetness >= 0.4) continue;
        const df = other.floor - f;
        if (df < -1 || df > 1) continue;
        // Prevent downward radiation straight through an intact solid floor slab
        if (df === -1 && !(breachedCeiling && breachedCeiling[other.floor])) continue;

        const posB = getPos(other);
        const dx = posA.x - posB.x;
        const dy = posA.y - posB.y;
        const dz = posA.z - posB.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq < RADIATIVE_RANGE_SQ) {
          const dist = Math.sqrt(distSq);
          const dryFactor = 1.0 - other.wetness;
          const upwardBoost = posB.y > posA.y + 0.25 ? 1.38 : 1.0;
          const flux = (46 / Math.max(0.55, dist)) * yieldScale;
          other.temp += dt * flux * dryFactor * upwardBoost * o2Factor;
          if (other.temp >= (other.ignitionTemp ?? 260)) {
            other.burning = true;
            if (onIgnite) onIgnite(other);
          }
        }
      }

      if (item.fuel <= 0) item.burning = false;
    } else if (!item.burning) {
      // Ambient cooling + upper-layer radiant preheating (flashover above FLASHOVER_TEMP)
      const roomTemp = floorTemps[f];
      if (roomTemp > FLASHOVER_TEMP && item.fuel > 0.1 && item.wetness < 0.35) {
        const excess = roomTemp - FLASHOVER_TEMP;
        item.temp += dt * (0.28 * excess) * (1.0 - item.wetness);
        if (item.temp >= ignitionTemp) {
          item.burning = true;
          if (onIgnite) onIgnite(item);
        }
      } else {
        const coolTarget = Math.max(AMBIENT_TEMP, roomTemp * 0.25 + AMBIENT_TEMP * 0.75);
        if (item.temp > coolTarget) {
          item.temp = Math.max(coolTarget, item.temp - dt * 14);
        }
      }
    }
  }

  // 2. Stairwell & breached-slab chimney convection (energy/O2-balanced vertical plume transport)
  for (let f = 0; f < numFloors - 1; f++) {
    const tempDiff = floorTemps[f] - floorTemps[f + 1];
    const breachMult = breachedCeiling && breachedCeiling[f] ? 2.4 : 1.0;
    if (tempDiff > 15) {
      const convect = tempDiff * 0.045 * breachMult * dt;
      floorTemps[f + 1] += convect;
      floorTemps[f] -= convect * 0.52;
      floorSoot[f + 1] = Math.min(1.0, floorSoot[f + 1] + floorSoot[f] * 0.025 * breachMult * dt);
    }
    const o2Diff = floorO2[f + 1] - floorO2[f];
    const o2Mix = o2Diff * 0.05 * breachMult * dt;
    floorO2[f] += o2Mix;
    floorO2[f + 1] -= o2Mix * 0.72;
  }

  // Single-pass window ventilation accumulation across all floors
  const brokenWinCounts = new Array(numFloors).fill(0);
  const totalWinCounts = new Array(numFloors).fill(0);
  if (Array.isArray(windows)) {
    for (let wi = 0; wi < windows.length; wi++) {
      const w = windows[wi];
      if (!w) continue;
      const wf = w.floor != null ? w.floor : wi;
      if (wf >= 0 && wf < numFloors) {
        totalWinCounts[wf]++;
        if (w.broken) brokenWinCounts[wf]++;
      }
    }
  }

  // 3. Compartment heat loss, roof/wall breach venting, standing-water heat sink & oxygen inflow
  for (let f = 0; f < numFloors; f++) {
    const brokenWinCount = brokenWinCounts[f];
    const totalWinCount = totalWinCounts[f];
    const isWindowOpen = brokenWinCount > 0;
    const windowVentScale = totalWinCount > 1 ? Math.min(1.75, 0.75 + 0.25 * brokenWinCount) : 1.0;
    const breachOpen = wallVentFactor ? Math.max(0, Math.min(1, wallVentFactor[f] ?? 0)) : 0;
    const roofOpen = f === numFloors - 1 && Boolean(breachedCeiling && breachedCeiling[f]);
    const isOpen = isWindowOpen || breachOpen > 0.05 || roofOpen;

    let ventRate = (isWindowOpen ? 0.065 * windowVentScale : 0.018) + breachOpen * 0.085 + (roofOpen ? 0.14 : 0);
    // Standing floodwater on floor acts as a thermal heat sink
    if (floorWaterVolumes && floorWaterVolumes[f] > 2.0) {
      ventRate += Math.min(0.06, (floorWaterVolumes[f] / 400) * 0.06);
    }

    const excess = floorTemps[f] - AMBIENT_TEMP;
    if (excess > 0) {
      floorTemps[f] = Math.max(AMBIENT_TEMP, floorTemps[f] - excess * ventRate * dt);
    }

    // Smoke vents strongly once fires subside, and proportionally even during active fires when open
    if (isOpen && floorSoot[f] > 0) {
      const baseSmokeVent = (isWindowOpen ? 0.045 * windowVentScale : 0) + breachOpen * 0.08 + (roofOpen ? 0.16 : 0);
      const smokeVent = fireCounts[f] === 0 ? baseSmokeVent : baseSmokeVent * 0.38;
      floorSoot[f] = Math.max(0, floorSoot[f] - floorSoot[f] * smokeVent * dt);
    }

    const o2InflowRate = (isWindowOpen ? 0.14 * windowVentScale : 0.015) + breachOpen * 0.22 + (roofOpen ? 0.28 : 0);
    floorO2[f] = Math.min(AMBIENT_O2, floorO2[f] + (AMBIENT_O2 - floorO2[f]) * o2InflowRate * dt);

    // Backdraft flare-up if broken window or wall breach feeds fresh O2 into hot smoldering compartment
    if (isOpen && fireCounts[f] > 0 && floorTemps[f] > 320 && floorO2[f] < 0.16) {
      const o2Deficit = (0.16 - floorO2[f]) / 0.10;
      floorTemps[f] = Math.min(840, floorTemps[f] + (14 + 16 * o2Deficit) * dt);
    }
  }

  return fireCounts;
}
