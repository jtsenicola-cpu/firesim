/**
 * Pure structural integrity & load-bearing collapse solver (Red Faction Guerrilla style).
 * Zero Three.js or DOM dependencies so it can be unit-tested in Node.js.
 */

export const COLLAPSE_HEAT_THRESHOLD = 460;
export const SUPPORT_RATIO_THRESHOLD = 0.42;
export const LOCAL_SUPPORT_SPAN = 3.8;
export const DIRECT_WALL_SPAN = 0.75;

/**
 * Applies localized damage to a structural block/panel.
 * Returns true if the block just fractured/destroyed on this hit.
 */
export function damageBlock(block, amount) {
  if (!block || block.destroyed) return false;
  block.integrity = Math.max(0, block.integrity - amount);
  if (block.integrity <= 0) {
    block.destroyed = true;
    return true;
  }
  return false;
}

/**
 * Steps thermal weakening of load-bearing walls and checks if upper floors
 * lose structural support and collapse downward.
 * Supports optional stagedCollapse for progressive structural sag & staggered failure.
 */
export function stepStructuralIntegrity({
  dt,
  blocks,
  floorTemps,
  numFloors = 3,
  stagedCollapse = false,
  onBlockDestroyed,
  onFloorCollapse
}) {
  const totalSupport = new Array(numFloors).fill(0);
  const intactSupport = new Array(numFloors).fill(0);

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.isLoadBearing) totalSupport[b.floor]++;
    if (b.destroyed) continue;

    // Advance any staged collapse countdowns
    if (b.collapsing) {
      b.sagAmount = 1.0;
      b.collapseDelay = (b.collapseDelay ?? 0) - dt;
      if (b.collapseDelay <= 0) {
        b.integrity = 0;
        b.destroyed = true;
        b.collapsing = false;
        if (onBlockDestroyed) onBlockDestroyed(b, 'collapse');
        continue;
      }
    }

    // Extreme compartment heat gradually weakens masonry/timber supports
    const temp = floorTemps[b.floor] ?? 22;
    if (!b.collapsing && temp > COLLAPSE_HEAT_THRESHOLD) {
      const heatDamage = ((temp - COLLAPSE_HEAT_THRESHOLD) / 360) * 0.045 * dt;
      if (damageBlock(b, heatDamage) && onBlockDestroyed) {
        onBlockDestroyed(b, 'thermal');
      }
    }

    if (!b.destroyed && !b.collapsing && b.isLoadBearing) {
      intactSupport[b.floor]++;
    }
  }

  // Compute support ratios and progressive warning sag per floor
  const supportRatios = new Array(numFloors).fill(1.0);
  for (let f = 0; f < numFloors; f++) {
    supportRatios[f] = totalSupport[f] > 0 ? intactSupport[f] / totalSupport[f] : 1.0;
  }

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.destroyed || b.collapsing) continue;
    const integritySag = b.integrity < 0.72 ? Math.min(1, (0.72 - b.integrity) / 0.72) : 0;
    const supportingRatio = b.floor > 0 ? supportRatios[b.floor - 1] : supportRatios[0];
    const warningSag = supportingRatio < 0.68
      ? Math.min(1, (0.68 - supportingRatio) / (0.68 - SUPPORT_RATIO_THRESHOLD))
      : 0;
    b.sagAmount = Math.max(integritySag, warningSag);
  }

  // Cascade structural collapse upward:
  // 1) Localized load-path check (if blocks have spatial coordinates, an upper block loses support
  //    when no intact load-bearing wall remains within LOCAL_SUPPORT_SPAN on floor f)
  // 2) Floor-wide support ratio check (< SUPPORT_RATIO_THRESHOLD)
  const collapsedFloors = new Array(numFloors).fill(false);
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

    const triggerCollapseOnBlock = (b, idx) => {
      if (stagedCollapse) {
        b.collapsing = true;
        b.sagAmount = 1.0;
        const floorOffset = Math.max(0, b.floor - f);
        const stagger = (idx % 5) * 0.08 + (b.isSlab ? 0.14 : 0.0) + (b.isRoof ? 0.18 : 0.0);
        b.collapseDelay = 0.06 + floorOffset * 0.18 + stagger;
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
          triggerCollapseOnBlock(b, i);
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
        for (let k = 0; k < intactWallsOnF.length; k++) {
          const wp = intactWallsOnF[k];
          const dist = Math.hypot(bPos.x - wp.x, bPos.z - wp.z);
          if (dist <= DIRECT_WALL_SPAN) {
            hasDirectWallBelow = true;
            hasLocalSupport = true;
            break;
          }
          if (dist <= LOCAL_SUPPORT_SPAN) {
            hasLocalSupport = true;
          }
        }
        // A vertical load-bearing wall on an upper floor cannot hover over an open cutout
        // (such as a stairwell) if no wall directly supports it below and no intact slab sits under it.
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
          triggerCollapseOnBlock(b, i);
        }
      }
      if (triggeredLocal && onFloorCollapse) {
        onFloorCollapse(f + 1 < numFloors ? f + 1 : f, false);
      }
    }
  }

  return collapsedFloors;
}
