/**
 * Pure thermal, material-specific combustion, radiative fire spread, flashover,
 * BLEVE solvent rupture, gas cooling, and stairwell convection model.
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
 * and upper-layer flashover preheating.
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
  getPos,
  onIgnite,
  onRupture
}) {
  const numFloors = floorTemps.length;
  const fireCounts = new Array(numFloors).fill(0);

  // 1. Item combustion, oxygen throttling, cooling, radiative spread, BLEVE rupture, and flashover preheating
  for (let i = 0; i < flammables.length; i++) {
    const item = flammables[i];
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
          if (other.floor !== f || other.fuel <= 0.08) continue;
          const posB = getPos(other);
          const dist = Math.hypot(posA.x - posB.x, posA.y - posB.y, posA.z - posB.z);
          if (dist < 2.9) {
            const flash = (1.0 - dist / 2.9) * 320 * (1.0 - (other.wetness ?? 0) * 0.7);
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

      // Radiative + convective heat transfer to nearby dry furniture (same floor or adjacent stairwell)
      const posA = getPos(item);
      for (let j = 0; j < flammables.length; j++) {
        if (i === j) continue;
        const other = flammables[j];
        if (!other.burning && Math.abs(other.floor - f) <= 1 && other.fuel > 0.1) {
          const posB = getPos(other);
          const dx = posA.x - posB.x;
          const dy = posA.y - posB.y;
          const dz = posA.z - posB.z;
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dist < 2.65 && other.wetness < 0.4) {
            const dryFactor = 1.0 - other.wetness;
            const upwardBoost = posB.y > posA.y + 0.25 ? 1.38 : 1.0;
            // Realistic radiant flux scales with emitter heatYield and falls off with distance
            const flux = (46 / Math.max(0.55, dist)) * Math.min(1.35, 0.75 + 0.25 * heatYieldMult);
            other.temp += dt * flux * dryFactor * upwardBoost * o2Factor;
            if (other.temp >= (other.ignitionTemp ?? 260)) {
              other.burning = true;
              if (onIgnite) onIgnite(other);
            }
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

  // 2. Stairwell & breached-slab chimney convection (hot gases & smoke rise to upper floors)
  for (let f = 0; f < numFloors - 1; f++) {
    const tempDiff = floorTemps[f] - floorTemps[f + 1];
    const breachMult = breachedCeiling && breachedCeiling[f] ? 2.4 : 1.0;
    if (tempDiff > 15) {
      const convect = tempDiff * 0.045 * breachMult * dt;
      floorTemps[f + 1] += convect;
      floorTemps[f] -= convect * 0.35;
      floorSoot[f + 1] = Math.min(1.0, floorSoot[f + 1] + floorSoot[f] * 0.025 * breachMult * dt);
    }
    // Slight O2 mixing via stairwell / ceiling breach
    const o2Diff = floorO2[f + 1] - floorO2[f];
    const o2Mix = o2Diff * 0.05 * breachMult * dt;
    floorO2[f] += o2Mix;
    floorO2[f + 1] -= o2Mix * 0.5;
  }

  // 3. Compartment heat loss & oxygen inflow (broken windows or breached exterior walls vent heat & feed fresh O2)
  for (let f = 0; f < numFloors; f++) {
    let brokenWinCount = 0;
    let totalWinCount = 0;
    if (Array.isArray(windows)) {
      for (let wi = 0; wi < windows.length; wi++) {
        const w = windows[wi];
        if (!w) continue;
        const matchesFloor = w.floor != null ? w.floor === f : wi === f;
        if (!matchesFloor) continue;
        totalWinCount++;
        if (w.broken) brokenWinCount++;
      }
    }
    const isWindowOpen = brokenWinCount > 0;
    const windowVentScale = totalWinCount > 1 ? Math.min(1.75, 0.75 + 0.25 * brokenWinCount) : 1.0;
    const breachOpen = wallVentFactor ? Math.max(0, Math.min(1, wallVentFactor[f] ?? 0)) : 0;
    const isOpen = isWindowOpen || breachOpen > 0.05;
    const ventRate = (isWindowOpen ? 0.065 * windowVentScale : 0.018) + breachOpen * 0.085;
    const excess = floorTemps[f] - AMBIENT_TEMP;
    if (excess > 0) {
      floorTemps[f] = Math.max(AMBIENT_TEMP, floorTemps[f] - excess * ventRate * dt);
    }

    // Smoke clears gradually through broken windows / breached walls once fires die down
    if (isOpen && fireCounts[f] === 0 && floorSoot[f] > 0) {
      const smokeVent = (isWindowOpen ? 0.045 * windowVentScale : 0) + breachOpen * 0.08;
      floorSoot[f] = Math.max(0, floorSoot[f] - floorSoot[f] * smokeVent * dt);
    }

    const o2InflowRate = (isWindowOpen ? 0.14 * windowVentScale : 0.015) + breachOpen * 0.22;
    floorO2[f] = Math.min(AMBIENT_O2, floorO2[f] + (AMBIENT_O2 - floorO2[f]) * o2InflowRate * dt);

    // Backdraft flare-up if broken window or wall breach feeds fresh O2 into hot smoldering compartment
    if (isOpen && fireCounts[f] > 0 && floorTemps[f] > 320 && floorO2[f] < 0.16) {
      floorTemps[f] = Math.min(840, floorTemps[f] + 18 * dt);
    }
  }

  return fireCounts;
}
