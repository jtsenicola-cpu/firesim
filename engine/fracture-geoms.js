import * as THREE from 'three';
import {
  createInstancedFlameMaterial,
  createInstancedSmokeMaterial,
  createInstancedDustMaterial,
  createInstancedWaterDropletMaterial,
  createInstancedRippleMaterial,
  createInstancedSparkMaterial
} from '../shaders.js';

export const MAX_RUBBLE = 200;
export const MAX_TIMBER = 110;

export function createParticlePool(scene, maxCount, material, extraAttrs = []) {
  const geom = new THREE.PlaneGeometry(1, 1);
  const attrs = {
    aLife: new THREE.InstancedBufferAttribute(new Float32Array(maxCount), 1)
  };
  attrs.aLife.setUsage(THREE.DynamicDrawUsage);
  geom.setAttribute('aLife', attrs.aLife);

  for (const name of extraAttrs) {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(maxCount), 1);
    attr.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute(name, attr);
    attrs[name] = attr;
  }

  const mesh = new THREE.InstancedMesh(geom, material, maxCount);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.userData.noRaycast = true;
  mesh.count = 0;
  scene.add(mesh);
  return { mesh, material, attrs, maxCount, active: 0 };
}

export function createParticlePools(scene) {
  const particlePools = {
    fire: createParticlePool(scene, 420, createInstancedFlameMaterial(), ['aSeed', 'aIntensity']),
    smoke: createParticlePool(scene, 360, createInstancedSmokeMaterial(false), ['aSeed', 'aOpacity']),
    dust: createParticlePool(scene, 240, createInstancedDustMaterial(), ['aSeed', 'aOpacity']),
    steam: createParticlePool(scene, 240, createInstancedSmokeMaterial(true), ['aSeed', 'aOpacity']),
    water: createParticlePool(scene, 280, createInstancedWaterDropletMaterial(), ['aSeed']),
    ripple: createParticlePool(scene, 100, createInstancedRippleMaterial(), []),
    spark: createParticlePool(scene, 240, createInstancedSparkMaterial(), ['aSeed'])
  };
  particlePools.ripple.mesh.renderOrder = 1;
  particlePools.smoke.mesh.renderOrder = 2;
  particlePools.dust.mesh.renderOrder = 2;
  particlePools.steam.mesh.renderOrder = 3;
  particlePools.water.mesh.renderOrder = 4;
  particlePools.fire.mesh.renderOrder = 5;
  particlePools.spark.mesh.renderOrder = 6;
  return particlePools;
}

function createFracturedRubbleGeometry() {
  const geom = new THREE.DodecahedronGeometry(0.17, 0);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = Math.sin(x * 23.1 + y * 17.7) * Math.cos(z * 19.3 - x * 11.4);
    const s = 0.84 + 0.32 * (n * 0.5 + 0.5);
    pos.setXYZ(i, x * s * 1.12, y * s * 0.86, z * s * 1.02);
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();
  return geom;
}

function createSplinteredTimberGeometry() {
  const geom = new THREE.BoxGeometry(0.68, 0.085, 0.13, 3, 1, 1);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (Math.abs(x) > 0.28) {
      const sign = Math.sign(x);
      const jag = Math.sin(y * 37.0 + z * 29.0) * 0.085;
      pos.setX(i, x + sign * jag);
      pos.setY(i, y * 0.85);
    }
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();
  return geom;
}

function buildJaggedPolygonExtrude(sides, depth, seed, horizontal = false) {
  const shape = new THREE.Shape();
  for (let i = 0; i < sides; i++) {
    const baseAng = (i / sides) * Math.PI * 2;
    const angJitter = Math.sin(seed * 13.7 + i * 5.3) * (Math.PI / sides) * 0.42;
    const rad = 0.42 + 0.22 * (0.5 + 0.5 * Math.cos(seed * 7.1 + i * 11.9));
    const px = Math.cos(baseAng + angJitter) * rad;
    const py = Math.sin(baseAng + angJitter) * rad;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  shape.closePath();
  const geom = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });
  geom.translate(0, 0, -depth * 0.5);
  if (horizontal) geom.rotateX(-Math.PI / 2);
  geom.computeVertexNormals();
  geom.userData.shared = true;
  return geom;
}

export function createFractureAssets(scene) {
  const rubbleGeom = createFracturedRubbleGeometry();
  const rubbleInstMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.04, flatShading: true });
  const rubbleInstMesh = new THREE.InstancedMesh(rubbleGeom, rubbleInstMat, MAX_RUBBLE);
  rubbleInstMesh.castShadow = false;
  rubbleInstMesh.receiveShadow = true;
  rubbleInstMesh.userData.noRaycast = true;
  rubbleInstMesh.frustumCulled = false;
  rubbleInstMesh.count = 0;
  scene.add(rubbleInstMesh);

  const timberGeom = createSplinteredTimberGeometry();
  const timberInstMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.02, flatShading: true });
  const timberInstMesh = new THREE.InstancedMesh(timberGeom, timberInstMat, MAX_TIMBER);
  timberInstMesh.castShadow = false;
  timberInstMesh.receiveShadow = true;
  timberInstMesh.userData.noRaycast = true;
  timberInstMesh.frustumCulled = false;
  timberInstMesh.count = 0;
  scene.add(timberInstMesh);

  const JAGGED_WALL_GEOMS_X = Array.from({ length: 6 }, (_, i) => buildJaggedPolygonExtrude(6 + (i % 2), 1.0, i + 1.3, false));
  const JAGGED_WALL_GEOMS_Z = JAGGED_WALL_GEOMS_X.map((g) => {
    const c = g.clone();
    c.rotateY(Math.PI / 2);
    c.userData.shared = true;
    return c;
  });
  const JAGGED_SLAB_GEOMS = Array.from({ length: 6 }, (_, i) => buildJaggedPolygonExtrude(6 + (i % 3), 1.0, i + 9.7, true));
  const REBAR_GEOM = new THREE.CylinderGeometry(0.014, 0.014, 0.48, 5);
  REBAR_GEOM.userData.shared = true;
  const REBAR_MAT = new THREE.MeshStandardMaterial({ color: 0x3b3532, roughness: 0.72, metalness: 0.75 });
  const STUD_GEOM = new THREE.BoxGeometry(0.07, 0.52, 0.09);
  STUD_GEOM.userData.shared = true;
  const STUD_MAT = new THREE.MeshStandardMaterial({ color: 0x7c5433, roughness: 0.88, metalness: 0.02 });

  return {
    rubbleGeom,
    rubbleInstMesh,
    timberGeom,
    timberInstMesh,
    JAGGED_WALL_GEOMS_X,
    JAGGED_WALL_GEOMS_Z,
    JAGGED_SLAB_GEOMS,
    REBAR_GEOM,
    REBAR_MAT,
    STUD_GEOM,
    STUD_MAT
  };
}
