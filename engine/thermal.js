/**
 * Pure thermal, material-specific combustion, radiative fire spread, flashover,
 * BLEVE solvent rupture, gas cooling, roof/wall ventilation, and stairwell convection model.
 * No Three.js or DOM dependencies so it can be unit-tested in Node.js.
 */

export const AMBIENT_TEMP = 22;
export const AMBIENT_O2 = 0.21;
export const FLASHOVER_TEMP = 480;
export const UPPER_LAYER_FLASHOVER_TEMP = 600;
export const WATER_LATENT_HEAT_KJ_KG = 2260;

const AMBIENT_K = AMBIENT_TEMP + 273.15;
const AMBIENT_K4 = AMBIENT_K * AMBIENT_K * AMBIENT_K * AMBIENT_K;
const REF_FLAME_K = 600 + 273.15;
const REF_FLAME_K4 = REF_FLAME_K * REF_FLAME_K * REF_FLAME_K * REF_FLAME_K - AMBIENT_K4;

/**
 * Returns thermal inertia factor for an item (thin fuels heat/ignite fast; thick oak/metal heat slowly).
 */
export function getItemThermalInertia(item) {
  if (item.thermalInertia != null) return Math.max(0.35, item.thermalInertia);
  const mat = item.materialType;
  if (mat === 'cardboard' || mat === 'fabric') return 0.62;
  if (mat === 'metal' || mat === 'ceramic') return 1.45;
  const name = item.name ?? '';
  if (/Magazine|Box|Rug|Runner|Mat|Poster|Painting|Beanbag/i.test(name)) return 0.65;
  if (/Oak|Workbench|Dresser|Desk|Table/i.test(name)) return 1.32;
  return 1.0;
}

/**
 * Computes normalized Stefan-Boltzmann radiative power (T^4 - T_amb^4).
 */
export function computeRadiativePower(tempC) {
  const tk = Math.max(AMBIENT_K, tempC + 273.15);
  const tk4 = tk * tk * tk * tk;
  return Math.max(0, (tk4 - AMBIENT_K4) / REF_FLAME_K4);
}

/**
 * Computes realistic fire growth -> steady peak -> smoldering decay HRR curve multiplier.
 */
export function computeBurnCurveMultiplier(item) {
  const fuel = Math.max(0, Math.min(1, item.fuel ?? 1));
  const burnTime = item.burnTime ?? 4.0;
  // Incipient t^2 growth ramp during initial seconds
  const growth = Math.min(1.0, 0.72 + 0.28 * Math.min(1.0, (burnTime / 3.5) * (burnTime / 3.5)));
  // Steady peak then decay as fuel depletes below 0.28
  const decay = fuel < 0.28 ? (0.25 + 0.75 * (fuel / 0.28)) : (fuel > 0.75 ? 1.08 : 1.15);
  return growth * decay;
}

/**
 * Suppresses a burning/hot item using water's latent heat of vaporization (2260 kJ/kg).
 * Vaporized steam cools the compartment gas and displaces oxygen; hot charred fuel retains
 * an emberCore that can rekindle if it dries out before cooling below smoldering threshold.
 */
export function suppressItemWithWater({
  item,
  waterKg = 0.25,
  floorTemps = null,
  floorO2 = null
}) {
  if (!item || waterKg <= 0) return { steamKg: 0, tempDrop: 0 };
  const excessTemp = Math.max(0, (item.temp ?? AMBIENT_TEMP) - 95);
  const boilFraction = excessTemp > 0 ? Math.min(1.0, excessTemp / 240) : 0;
  const steamKg = waterKg * boilFraction;
  // Energy absorbed by vaporizing water (kJ) + sensible heating of liquid water
  const absorbedKJ = steamKg * WATER_LATENT_HEAT_KJ_KG + waterKg * (1.0 - boilFraction) * 320;
  const thermalMassKJPerC = 6.8 * getItemThermalInertia(item);
  const tempDrop = Math.min(Math.max(0, (item.temp ?? AMBIENT_TEMP) - AMBIENT_TEMP), absorbedKJ / thermalMassKJPerC);

  if (item.burning && item.fuel > 0.08 && item.temp > 260) {
    item.emberCore = Math.max(item.emberCore ?? 0, Math.min(1.0, (item.temp - 200) / 500));
  }
  item.temp = Math.max(AMBIENT_TEMP, (item.temp ?? AMBIENT_TEMP) - tempDrop);
  item.wetness = Math.min(1.0, (item.wetness ?? 0) + waterKg * 0.36);
  if (item.temp < 145) {
    item.burning = false;
  }
  if (item.temp < 110) {
    item.emberCore = Math.max(0, (item.emberCore ?? 0) - waterKg * 0.65);
  }

  const f = item.floor ?? 0;
  if (steamKg > 0) {
    if (floorTemps && f >= 0 && f < floorTemps.length) {
      coolCompartmentGas(floorTemps, f, Math.min(1.5, steamKg * 2.4));
    }
    // Steam expansion (~1700x volume) temporarily displaces oxygen in the compartment
    if (floorO2 && f >= 0 && f < floorO2.length) {
      floorO2[f] = Math.max(0.06, floorO2[f] - Math.min(0.025, steamKg * 0.022));
    }
  }
  return { steamKg, tempDrop };
}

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
  layerHeights = null,
  upperLayerTemps = null,
  floorHeight = 2.8,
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
      if (it.burning || it.temp > AMBIENT_TEMP + 0.2 || (it.emberCore ?? 0) > 0.05) {
        isActive = true;
        break;
      }
    }
  }
  if (!isActive) return fireCounts;

  const RADIATIVE_RANGE = 2.75;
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
      item.burnTime = (item.burnTime ?? 0) + dt;
      const curveMult = computeBurnCurveMultiplier(item);
      const heatOutput = (1.0 - item.wetness * 0.55) * o2Factor * heatYieldMult * curveMult;
      item.fuel = Math.max(0, item.fuel - dt * 0.024 * burnRateMult * Math.min(1.0, curveMult) * (1.0 - item.wetness * 0.55) * o2Factor);
      item.temp = Math.min(890, item.temp + dt * 62 * heatOutput);
      item.emberCore = Math.min(1.0, (item.emberCore ?? 0) + dt * 0.08 * o2Factor);
      floorTemps[f] = Math.min(820, floorTemps[f] + dt * 24 * heatOutput);
      floorSoot[f] = Math.min(1.0, floorSoot[f] + dt * 0.045 * sootYieldMult * curveMult);
      floorO2[f] = Math.max(0.06, o2 - dt * 0.0085 * heatOutput);

      // Stefan-Boltzmann (T^4 / d^2) radiative + convective heat transfer to nearby dry combustibles
      const posA = getPos(item);
      const radPower = Math.max(0.25, Math.min(3.2, computeRadiativePower(item.temp)));
      const yieldScale = Math.min(1.4, 0.72 + 0.28 * heatYieldMult) * radPower * curveMult;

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
          const dryFactor = 1.0 - other.wetness;
          const upwardBoost = posB.y > posA.y + 0.25 ? 1.42 : 1.0;
          const invInertia = 1.0 / getItemThermalInertia(other);
          const flux = (52 / (0.38 + distSq * 0.62)) * yieldScale;
          other.temp += dt * flux * dryFactor * upwardBoost * o2Factor * invInertia;
          if (other.temp >= (other.ignitionTemp ?? 260)) {
            other.burning = true;
            if (onIgnite) onIgnite(other);
          }
        }
      }

      if (item.fuel <= 0) item.burning = false;
    } else if (!item.burning) {
      // Ember rekindling: hot charred fuel that dries out with enough O2 can flare back into flame
      if ((item.emberCore ?? 0) > 0.25 && item.fuel > 0.08 && (item.wetness ?? 0) < 0.12 && o2 > 0.14) {
        item.temp += dt * (22 + 28 * item.emberCore) * o2Factor;
        item.emberCore = Math.max(0, item.emberCore - dt * 0.015);
        if (item.temp >= ignitionTemp) {
          item.burning = true;
          if (onIgnite) onIgnite(item);
        }
      }

      // Two-zone upper smoke-layer heating: tall/elevated items immersed in the hot smoke layer heat first
      const roomTemp = floorTemps[f];
      const upperTemp = upperLayerTemps ? (upperLayerTemps[f] ?? roomTemp * 1.2) : roomTemp;
      const layerH = layerHeights ? (layerHeights[f] ?? floorHeight) : floorHeight;
      const itemPos = getPos(item);
      const localTopY = Math.max(0, (itemPos.y - f * floorHeight)) + (item.height ?? item.boundsSize?.y ?? 0.65);
      const inHotLayer = layerHeights != null && localTopY >= layerH;
      const flashThreshold = upperLayerTemps ? UPPER_LAYER_FLASHOVER_TEMP : FLASHOVER_TEMP;
      const effectiveRoomTemp = inHotLayer ? Math.max(roomTemp, upperTemp) : roomTemp;

      if ((effectiveRoomTemp > flashThreshold || roomTemp > FLASHOVER_TEMP) && item.fuel > 0.1 && item.wetness < 0.35) {
        const excess = Math.max(roomTemp - FLASHOVER_TEMP, effectiveRoomTemp - flashThreshold);
        const layerBoost = inHotLayer ? 1.45 : 1.0;
        const invInertia = 1.0 / getItemThermalInertia(item);
        item.temp += dt * (0.28 * excess) * layerBoost * invInertia * (1.0 - item.wetness);
        if (item.temp >= ignitionTemp) {
          item.burning = true;
          if (onIgnite) onIgnite(item);
        }
      } else if (inHotLayer && upperTemp > 140 && item.fuel > 0.1 && item.wetness < 0.45) {
        const invInertia = 1.0 / getItemThermalInertia(item);
        item.temp += dt * ((upperTemp - 110) * 0.095) * invInertia * (1.0 - item.wetness);
        if (item.temp >= ignitionTemp) {
          item.burning = true;
          if (onIgnite) onIgnite(item);
        }
      } else {
        const coolTarget = Math.max(AMBIENT_TEMP, roomTemp * 0.25 + AMBIENT_TEMP * 0.75);
        if (item.temp > coolTarget) {
          item.temp = Math.max(coolTarget, item.temp - dt * 14);
        }
        if ((item.emberCore ?? 0) > 0 && item.temp < 150) {
          item.emberCore = Math.max(0, item.emberCore - dt * 0.08);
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

    // Update two-zone hot smoke layer height & upper-layer temperature
    if (layerHeights && f < layerHeights.length) {
      const targetDrop = Math.min(floorHeight - 0.55, floorSoot[f] * (floorHeight * 0.68) + (fireCounts[f] > 0 ? 0.25 : 0));
      const targetHeight = Math.max(0.55, floorHeight - targetDrop);
      const currH = layerHeights[f] ?? floorHeight;
      const rate = targetHeight < currH ? 0.55 : (isOpen ? 0.45 : 0.15);
      layerHeights[f] = currH + (targetHeight - currH) * Math.min(1.0, rate * dt);
    }
    if (upperLayerTemps && f < upperLayerTemps.length) {
      const boost = fireCounts[f] > 0 ? 1.24 : 1.08;
      const targetUpper = Math.min(920, AMBIENT_TEMP + (floorTemps[f] - AMBIENT_TEMP) * boost);
      const currU = upperLayerTemps[f] ?? floorTemps[f];
      upperLayerTemps[f] = currU + (targetUpper - currU) * Math.min(1.0, 2.2 * dt);
    }
  }

  return fireCounts;
}
