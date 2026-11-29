/**
 * Pure structural integrity, load-redistribution stress, hydrostatic dead-load,
 * pancake impact damage, and load-bearing collapse solver (Red Faction Guerrilla style).
 * Zero Three.js or DOM dependencies so it can be unit-tested in Node.js.
 */

export const COLLAPSE_HEAT_THRESHOLD = 460;
export const SUPPORT_RATIO_THRESHOLD = 0.42;
export const LOCAL_SUPPORT_SPAN = 3.8;
export const DIRECT_WALL_SPAN = 0.75;

const LOCAL_SUPPORT_SPAN_SQ = LOCAL_SUPPORT_SPAN * LOCAL_SUPPORT_SPAN;
const DIRECT_WALL_SPAN_SQ = DIRECT_WALL_SPAN * DIRECT_WALL_SPAN;

const MATERIAL_THERMAL_MULT = {
  plaster_masonry: 1.0,
  timber_slab: 1.32,
  concrete_roof: 0.78
};

/**
 * Residual structural integrity floor under fire/thermal exposure alone.
 * Compartment and localized fire chars, cracks, and weakens supports down to
 * their structural core (making them far easier to breach or overload), but
 * fire alone is never enough to destroy intact supports and topple a floor.
 */
export const MIN_THERMAL_INTEGRITY = {
  plaster_masonry: 0.50,
  timber_slab: 0.48,
  concrete_roof: 0.60
};

/**
 * Applies localized damage to a structural block/panel.
 * Returns true if the block just fractured/destroyed on this hit.
 */
export function damageBlock(block, amount) {
  if (!block || block.destroyed || amount <= 0) return false;
  block.integrity = Math.max(0, block.integrity - amount);
  if (block.integrity <= 0) {
    block.destroyed = true;
    return true;
  }
  return false;
}

/**
 * Applies downward impact damage from a collapsing upper slab/debris mass onto
 * intact slabs directly below (progressive pancake collapse).
 * Returns array of blocks that fractured immediately from the impact.
 */
export function applyCollapseImpactDamage({
  blocks,
  targetFloor,
  impactPos,
  impactEnergy = 1.0,
  radius = 3.2,
  onBlockDestroyed
}) {
  if (!blocks || targetFloor <= 0 || impactEnergy <= 0) return [];
  const destroyed = [];
  const radiusSq = radius * radius;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.destroyed || b.collapsing || !b.isSlab || b.isRoof || b.floor !== targetFloor) continue;
    const bPos = b.origPos ?? b.mesh?.position;
    let falloff = 1.0;
    if (impactPos && bPos) {
      const bw = b.width ?? 2.0;
      const bd = b.depth ?? 2.0;
      const dx = Math.max(0, Math.abs(impactPos.x - bPos.x) - bw * 0.45);
      const dz = Math.max(0, Math.abs(impactPos.z - bPos.z) - bd * 0.45);
      const distSq = dx * dx + dz * dz;
      if (distSq > radiusSq) continue;
      falloff = 1.0 - Math.sqrt(distSq) / radius;
    }
    const weaknessMult = 1.0 + (1.0 - b.integrity) * 1.35;
    const dmg = Math.min(0.85, impactEnergy * 0.24 * falloff * weaknessMult);
    if (dmg > 0.01) {
      b.impactStress = Math.min(1.0, (b.impactStress ?? 0) + dmg * 1.4);
      if (damageBlock(b, dmg)) {
        destroyed.push(b);
        if (onBlockDestroyed) onBlockDestroyed(b, 'impact');
      }
    }
  }
  return destroyed;
}

/**
 * Steps thermal weakening, load redistribution stress, hydrostatic floodwater dead load,
 * and checks if upper floors lose structural support and collapse downward.
 * Supports optional stagedCollapse for progressive structural sag & staggered failure.
 */
export function stepStructuralIntegrity({
  dt,
  blocks,
  floorTemps,
  numFloors = 3,
  stagedCollapse = false,
  floorWaterVolumes = null,
  blockHeatExposure = null,
  onBlockDestroyed,
  onFloorCollapse
}) {
  const collapsedFloors = new Array(numFloors).fill(false);

  // Fast idle early-out for completely intact, cool, dry houses
  let needsStep = false;
  if (blockHeatExposure && blockHeatExposure.size > 0) {
    needsStep = true;
  } else {
    for (let f = 0; f < numFloors; f++) {
      if ((floorTemps[f] ?? 22) > COLLAPSE_HEAT_THRESHOLD || (floorWaterVolumes && (floorWaterVolumes[f] ?? 0) > 1.0)) {
        needsStep = true;
        break;
      }
    }
    if (!needsStep) {
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        if (b.destroyed || b.collapsing || b.integrity < 0.999 || (b.stress ?? 0) > 0.001 || (b.impactStress ?? 0) > 0.001) {
          needsStep = true;
          break;
        }
      }
    }
  }
  if (!needsStep) return collapsedFloors;

  const totalSupport = new Array(numFloors).fill(0);
  const intactSupport = new Array(numFloors).fill(0);
  const effectiveSupport = new Array(numFloors).fill(0);
  const totalBlocksOnFloor = new Array(numFloors).fill(0);
  const intactBlocksOnFloor = new Array(numFloors).fill(0);

  // First pass: count baseline support capacities and remaining structural mass per floor
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    totalBlocksOnFloor[b.floor]++;
    if (!b.destroyed && !b.collapsing) {
      intactBlocksOnFloor[b.floor]++;
    }
    if (b.isLoadBearing) {
      totalSupport[b.floor]++;
      if (!b.destroyed && !b.collapsing) {
        intactSupport[b.floor]++;
        effectiveSupport[b.floor] += 0.55 + 0.45 * Math.max(0, b.integrity);
      }
    }
  }

  // Compute dynamic cumulative dead load carried by each floor (remaining intact upper mass + hydrostatic water)
  const floorDeadLoad = new Array(numFloors).fill(1.0);
  let cumulativeWaterLoad = 0;
  let cumulativeUpperStories = 0;
  for (let f = numFloors - 1; f >= 0; f--) {
    const waterVol = floorWaterVolumes ? Math.max(0, floorWaterVolumes[f] ?? 0) : 0;
    const waterLoadOnFloor = Math.min(1.6, waterVol * 0.0085);
    cumulativeWaterLoad += waterLoadOnFloor;
    floorDeadLoad[f] = 1.0 + cumulativeUpperStories * 0.85 + cumulativeWaterLoad;
    const intactMassFrac = totalBlocksOnFloor[f] > 0 ? intactBlocksOnFloor[f] / totalBlocksOnFloor[f] : 1.0;
    cumulativeUpperStories += intactMassFrac;
  }

  // Second pass: advance staged collapse, compute redistributed load stress, and apply thermal/overload creep
  const postIntactSupport = new Array(numFloors).fill(0);
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.destroyed) {
      b.stress = 1.0;
      continue;
    }

    if (b.collapsing) {
      b.sagAmount = 1.0;
      b.stress = 1.0;
      b.collapseDelay = (b.collapseDelay ?? 0) - dt;
      if (b.collapseDelay <= 0) {
        b.integrity = 0;
        b.destroyed = true;
        b.collapsing = false;
        if (onBlockDestroyed) onBlockDestroyed(b, 'collapse');
        continue;
      }
    }

    const supportFloor = (b.isSlab && !b.isRoof && b.floor > 0) ? b.floor - 1 : b.floor;
    const baseCap = totalSupport[supportFloor];
    const effRatio = baseCap > 0 ? Math.max(0.15, effectiveSupport[supportFloor] / baseCap) : 1.0;
    const deadLoadRatio = floorDeadLoad[b.floor] / (1.0 + ((numFloors - 1) - b.floor) * 0.85);
    const overloadFactor = Math.max(0, (1.0 / effRatio) - 1.0);
    const waterSurcharge = floorWaterVolumes && b.isSlab && !b.isRoof
      ? Math.min(0.65, Math.max(0, floorWaterVolumes[b.floor] ?? 0) * 0.0045)
      : 0;
    const decayImpact = Math.max(0, (b.impactStress ?? 0) - dt * 0.25);
    b.impactStress = decayImpact;

    const computedStress = Math.min(
      1.0,
      overloadFactor * 0.55 * deadLoadRatio +
      (1.0 - b.integrity) * 0.72 +
      waterSurcharge +
      decayImpact * 0.5
    );
    b.stress = computedStress;

    const localHeat = blockHeatExposure ? (blockHeatExposure.get(b.id) ?? 0) : 0;
    const temp = Math.max(floorTemps[b.floor] ?? 22, localHeat);
    const matMult = MATERIAL_THERMAL_MULT[b.materialType] ?? (b.isSlab && !b.isRoof ? 1.25 : 1.0);
    const minThermalIntegrity =
      MIN_THERMAL_INTEGRITY[b.materialType] ??
      (b.isRoof ? MIN_THERMAL_INTEGRITY.concrete_roof : (b.isSlab ? MIN_THERMAL_INTEGRITY.timber_slab : MIN_THERMAL_INTEGRITY.plaster_masonry));

    if (!b.collapsing && temp > COLLAPSE_HEAT_THRESHOLD) {
      if (b.integrity > minThermalIntegrity) {
        const stressAccel = 1.0 + computedStress * 0.85;
        const heatDamage = ((temp - COLLAPSE_HEAT_THRESHOLD) / 360) * 0.045 * matMult * stressAccel * dt;
        const cappedDamage = Math.min(heatDamage, b.integrity - minThermalIntegrity);
        if (cappedDamage > 0 && damageBlock(b, cappedDamage) && onBlockDestroyed) {
          onBlockDestroyed(b, 'thermal');
        }
      }
    }
    // Independent check: heavily flooded + damaged upper slabs still suffer hydrostatic overload even in hot rooms
    if (!b.destroyed && !b.collapsing && waterSurcharge > 0.35 && b.integrity < 0.75) {
      const hydroDamage = (waterSurcharge - 0.35) * 0.06 * dt;
      if (damageBlock(b, hydroDamage) && onBlockDestroyed) {
        onBlockDestroyed(b, 'overload');
      }
    }

    if (!b.destroyed && !b.collapsing && b.isLoadBearing) {
      postIntactSupport[b.floor]++;
    }
  }

  // Compute support ratios and progressive warning sag per floor
  const supportRatios = new Array(numFloors).fill(1.0);
  for (let f = 0; f < numFloors; f++) {
    supportRatios[f] = totalSupport[f] > 0 ? postIntactSupport[f] / totalSupport[f] : 1.0;
  }

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.destroyed || b.collapsing) continue;
    const integritySag = b.integrity < 0.78 ? Math.min(1, (0.78 - b.integrity) / 0.78) : 0;
    const supportingRatio = b.floor > 0 ? supportRatios[b.floor - 1] : supportRatios[0];
    const warningSag = supportingRatio < 0.72
      ? Math.min(1, (0.72 - supportingRatio) / (0.72 - SUPPORT_RATIO_THRESHOLD))
      : 0;
    const stressSag = (b.stress ?? 0) > 0.35 ? Math.min(0.65, ((b.stress ?? 0) - 0.35) * 0.9) : 0;
    b.sagAmount = Math.max(integritySag, warningSag, stressSag);
  }

  // Cascade structural collapse upward
  for (let f = 0; f < numFloors; f++) {
    const ratio = supportRatios[f];
    const intactWallsOnF = [];
    let hasSpatialWalls = false;
    for (let i = 0; i < blocks.length; i++) {
      const w = blocks[i];
      if (w.floor === f && w.isLoadBearing && (w.origPos || w.mesh)) {
        hasSpatialWalls = true;
        if (!w.destroyed && !w.collapsing) {
          intactWallsOnF.push(w.origPos ?? w.mesh.position);
        }
      }
    }

    const triggerCollapseOnBlock = (b, idx, distFactor = 0) => {
      if (stagedCollapse) {
        b.collapsing = true;
        b.sagAmount = 1.0;
        b.stress = 1.0;
        const floorOffset = Math.max(0, b.floor - f);
        const stagger = (idx % 5) * 0.065 + distFactor * 0.05 + (b.isSlab ? 0.12 : 0.0) + (b.isRoof ? 0.16 : 0.0);
        b.collapseDelay = 0.05 + floorOffset * 0.16 + stagger;
      } else {
        b.integrity = 0;
        b.destroyed = true;
        if (onBlockDestroyed) onBlockDestroyed(b, 'collapse');
      }
    };

    if (ratio < SUPPORT_RATIO_THRESHOLD) {
      for (let cf = f + 1; cf < numFloors; cf++) collapsedFloors[cf] = true;
      let triggeredNewCollapse = false;

      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        if (b.destroyed || b.collapsing) continue;
        const isRoofOnTop = b.isRoof && b.floor >= f;
        const isUpperStructure = b.floor >= f + 1;
        if (isUpperStructure || isRoofOnTop) {
          triggeredNewCollapse = true;
          const bPos = b.origPos ?? b.mesh?.position;
          const relX = b.localX ?? (bPos ? bPos.x : 0);
          const distFactor = Math.min(3.0, Math.abs(relX) * 0.35);
          triggerCollapseOnBlock(b, i, distFactor);
        }
      }
      if (triggeredNewCollapse && onFloorCollapse) {
        onFloorCollapse(f + 1 < numFloors ? f + 1 : f, true);
      }
      break;
    } else if (hasSpatialWalls && totalSupport[f] > 0) {
      let triggeredLocal = false;
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        if (b.destroyed || b.collapsing) continue;
        const isRoofOnTop = b.isRoof && b.floor >= f;
        const isUpperStructure = b.floor >= f + 1;
        if (!isUpperStructure && !isRoofOnTop) continue;
        const bPos = b.origPos ?? b.mesh?.position;
        if (!bPos) continue;
        let hasLocalSupport = false;
        let hasDirectWallBelow = false;
        let nearestDistSq = Infinity;
        for (let k = 0; k < intactWallsOnF.length; k++) {
          const wp = intactWallsOnF[k];
          const dx = bPos.x - wp.x;
          const dz = bPos.z - wp.z;
          const distSq = dx * dx + dz * dz;
          if (distSq < nearestDistSq) nearestDistSq = distSq;
          if (distSq <= DIRECT_WALL_SPAN_SQ) {
            hasDirectWallBelow = true;
            hasLocalSupport = true;
            break;
          }
          if (distSq <= LOCAL_SUPPORT_SPAN_SQ) {
            hasLocalSupport = true;
          }
        }
        if (hasLocalSupport && b.isLoadBearing && !hasDirectWallBelow) {
          let hasSpatialSlabsOnFloor = false;
          let hasIntactSlabUnderWall = false;
          for (let s = 0; s < blocks.length; s++) {
            const slab = blocks[s];
            if (!slab.isSlab || slab.isRoof || slab.floor !== b.floor) continue;
            const sPos = slab.origPos ?? slab.mesh?.position;
            const sw = slab.width;
            const sd = slab.depth;
            if (!sPos || !sw || !sd) continue;
            hasSpatialSlabsOnFloor = true;
            if (slab.destroyed || slab.collapsing) continue;
            if (
              Math.abs(bPos.x - sPos.x) <= sw * 0.5 + 0.12 &&
              Math.abs(bPos.z - sPos.z) <= sd * 0.5 + 0.12
            ) {
              hasIntactSlabUnderWall = true;
              break;
            }
          }
          if (hasSpatialSlabsOnFloor && !hasIntactSlabUnderWall) {
            hasLocalSupport = false;
          }
        }
        if (!hasLocalSupport) {
          triggeredLocal = true;
          const nearestDist = nearestDistSq < Infinity ? Math.sqrt(nearestDistSq) : 10;
          triggerCollapseOnBlock(b, i, Math.min(2.0, nearestDist * 0.2));
        }
      }
      if (triggeredLocal && onFloorCollapse) {
        onFloorCollapse(f + 1 < numFloors ? f + 1 : f, false);
      }
    }
  }

  return collapsedFloors;
}
