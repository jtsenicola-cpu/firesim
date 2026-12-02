/**
 * Reusable 3D Deformable Terrain Surface Manager for Three.js.
 * Wraps the pure TerrainDeformer heightfield and synchronizes any number of
 * registered subdivided surfaces (grass, asphalt roads, sidewalks, plazas)
 * with vertex elevation, geological depth tinting, and recomputed normals.
 */
import * as THREE from 'three';
import { TerrainDeformer } from './terrain.js';

export class DeformableTerrainSystem {
  constructor(scene, {
    baseY = -0.185,
    maxDepth = 8.5,
    maxCraters = 96,
    elevationFn = null,
    onDeform = null,
    onReset = null
  } = {}) {
    this.scene = scene;
    this.deformer = new TerrainDeformer({ baseY, maxDepth, maxCraters, elevationFn });
    this.surfaces = [];
    this.onDeform = onDeform;
    this.onReset = onReset;
  }

  getBaseElevationAt(x, z) {
    return this.deformer.getBaseElevationAt(x, z);
  }

  get craters() {
    return this.deformer.craters;
  }

  getDeltaAt(x, z) {
    return this.deformer.getDeltaAt(x, z);
  }

  getHeightAt(x, z) {
    return this.deformer.getHeightAt(x, z);
  }

  getScorchAt(x, z) {
    return this.deformer.getScorchAt(x, z);
  }

  /**
   * Creates a subdivided PlaneGeometry surface with vertexColors enabled and
   * registers it so blasts automatically dent & tint it in lockstep with terrain.
   */
  addSurface({ width, depth, segX, segZ, x, y, z, material, noRaycast = false, curveZFn = null }) {
    const geom = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geom.rotateX(-Math.PI / 2);
    const posAttr = geom.attributes.position;
    const vCount = posAttr.count;
    const colors = new Float32Array(vCount * 3);
    colors.fill(1.0);
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    // Apply optional horizontal road curve and natural rolling base topography
    let contoured = false;
    for (let i = 0; i < vCount; i++) {
      const lx = posAttr.getX(i);
      let lz = posAttr.getZ(i);
      const wx = lx + x;
      if (typeof curveZFn === 'function') {
        lz += curveZFn(wx);
        posAttr.setZ(i, lz);
        contoured = true;
      }
      const wz = lz + z;
      const dy = this.deformer.getDeltaAt(wx, wz);
      if (Math.abs(dy) > 1e-5) {
        posAttr.setY(i, dy);
        contoured = true;
      }
    }
    if (contoured) {
      posAttr.needsUpdate = true;
      geom.computeVertexNormals();
    }

    const mesh = new THREE.Mesh(geom, material);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    if (noRaycast) mesh.userData.noRaycast = true;
    this.scene.add(mesh);

    this.surfaces.push({
      mesh,
      geom,
      cx: x,
      cz: z,
      halfW: width * 0.5,
      halfD: depth * 0.5 + (typeof curveZFn === 'function' ? 4.0 : 0)
    });
    return mesh;
  }

  /**
   * Synchronizes all registered surfaces overlapping (cx, cz, radius) to the
   * current heightfield and geological depth vertex colors.
   */
  syncRegion(cx, cz, radius) {
    const affectR = radius * 1.85;
    const affectR2 = affectR * affectR;
    for (let s = 0; s < this.surfaces.length; s++) {
      const surf = this.surfaces[s];
      if (
        Math.abs(cx - surf.cx) > surf.halfW + affectR ||
        Math.abs(cz - surf.cz) > surf.halfD + affectR
      ) {
        continue;
      }
      const posAttr = surf.geom.attributes.position;
      const colAttr = surf.geom.attributes.color;
      let dirty = false;
      for (let i = 0; i < posAttr.count; i++) {
        const wx = posAttr.getX(i) + surf.cx;
        const wz = posAttr.getZ(i) + surf.cz;
        const dx = wx - cx;
        const dz = wz - cz;
        if (dx * dx + dz * dz > affectR2) continue;
        const dy = this.deformer.getDeltaAt(wx, wz);
        const tint = this.deformer.getVertexTintAt(wx, wz);
        posAttr.setY(i, dy);
        colAttr.setXYZ(i, tint.r, tint.g, tint.b);
        dirty = true;
      }
      if (dirty) {
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        surf.geom.computeVertexNormals();
      }
    }
  }

  /**
   * Carves a crater at (wx, wz) and updates all overlapping 3D ground surfaces.
   */
  deformAt(wx, wz, radius = 2.6, depth = 0.52) {
    const crater = this.deformer.carveCrater(wx, wz, radius, depth);
    if (!crater) return null;
    this.syncRegion(crater.x, crater.z, crater.radius);
    if (typeof this.onDeform === 'function') {
      this.onDeform(crater);
    }
    return crater;
  }

  /**
   * Flattens all deformed surfaces back to pristine elevation and white vertex tint.
   */
  reset() {
    if (this.deformer.craters.length === 0) return;
    this.deformer.reset();
    for (let s = 0; s < this.surfaces.length; s++) {
      const surf = this.surfaces[s];
      const posAttr = surf.geom.attributes.position;
      const colAttr = surf.geom.attributes.color;
      for (let i = 0; i < posAttr.count; i++) {
        const wx = posAttr.getX(i) + surf.cx;
        const wz = posAttr.getZ(i) + surf.cz;
        posAttr.setY(i, this.deformer.getBaseElevationAt(wx, wz));
        colAttr.setXYZ(i, 1, 1, 1);
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      surf.geom.computeVertexNormals();
    }
    if (typeof this.onReset === 'function') {
      this.onReset();
    }
  }
}
