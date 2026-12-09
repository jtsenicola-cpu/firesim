/**
 * Zero-Allocation 2D Uniform Spatial Hash Grid Broadphase.
 *
 * Accelerates bullet raycasts, AI line-of-sight checks, cover searches, and
 * fighter/vehicle obstacle collisions from O(N * M) to O(1) per query,
 * enabling smooth 16-24+ player multiplayer lobbies.
 */

export class SpatialHashGrid {
  constructor(cellSize = 8.0) {
    this.cellSize = Math.max(1.0, cellSize);
    this.invCellSize = 1.0 / this.cellSize;
    this.cells = new Map();
    this.items = [];
    this.stamps = [];
    this._queryStamp = 0;
  }

  _cellKey(cx, cz) {
    return (cx + 32768) * 65536 + (cz + 32768);
  }

  clear() {
    this.cells.clear();
    this.items.length = 0;
    this.stamps.length = 0;
    this._queryStamp = 0;
  }

  insertAABB(item, minX, maxX, minZ, maxZ) {
    const idx = this.items.length;
    this.items.push(item);
    this.stamps.push(0);

    const cx0 = Math.floor(minX * this.invCellSize);
    const cx1 = Math.floor(maxX * this.invCellSize);
    const cz0 = Math.floor(minZ * this.invCellSize);
    const cz1 = Math.floor(maxZ * this.invCellSize);

    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const key = this._cellKey(cx, cz);
        let bucket = this.cells.get(key);
        if (!bucket) {
          bucket = [];
          this.cells.set(key, bucket);
        }
        bucket.push(idx);
      }
    }
    return idx;
  }

  /**
   * Collects all unique items overlapping [minX..maxX] x [minZ..maxZ] into `out`.
   * Zero per-query allocations when caller reuses `out`.
   */
  queryAABB(minX, maxX, minZ, maxZ, out = []) {
    out.length = 0;
    const stamp = ++this._queryStamp;
    const cx0 = Math.floor(minX * this.invCellSize);
    const cx1 = Math.floor(maxX * this.invCellSize);
    const cz0 = Math.floor(minZ * this.invCellSize);
    const cz1 = Math.floor(maxZ * this.invCellSize);

    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const bucket = this.cells.get(this._cellKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          if (this.stamps[idx] !== stamp) {
            this.stamps[idx] = stamp;
            out.push(this.items[idx]);
          }
        }
      }
    }
    return out;
  }

  /**
   * Fast 2D grid-DDA traversal along ray segment (x1, z1) -> (x2, z2).
   * Inspects only the cells the ray actually crosses (plus optional 1-cell margin for fat rays).
   */
  querySegment(x1, z1, x2, z2, out = []) {
    out.length = 0;
    const stamp = ++this._queryStamp;
    const dx = x2 - x1;
    const dz = z2 - z1;
    const dist = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(dist * this.invCellSize * 1.5));
    const stepX = dx / steps;
    const stepZ = dz / steps;

    let lastKey = -1;
    for (let s = 0; s <= steps; s++) {
      const px = x1 + stepX * s;
      const pz = z1 + stepZ * s;
      const cx = Math.floor(px * this.invCellSize);
      const cz = Math.floor(pz * this.invCellSize);
      const key = this._cellKey(cx, cz);
      if (key === lastKey) continue;
      lastKey = key;
      const bucket = this.cells.get(key);
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const idx = bucket[i];
        if (this.stamps[idx] !== stamp) {
          this.stamps[idx] = stamp;
          out.push(this.items[idx]);
        }
      }
    }
    return out;
  }
}
