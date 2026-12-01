import * as THREE from 'three';
import { createHoseStreamMaterial, createWaterfallMaterial } from '../shaders.js';

export function createHoseAndWaterfallFx(scene) {
  const HOSE_SEGMENTS = 22;
  const HOSE_RADIAL = 8;
  const hoseVertCount = (HOSE_SEGMENTS + 1) * (HOSE_RADIAL + 1);
  const hosePositions = new Float32Array(hoseVertCount * 3);
  const hoseNormals = new Float32Array(hoseVertCount * 3);
  const hoseUvs = new Float32Array(hoseVertCount * 2);
  const hoseIndices = [];

  for (let i = 0; i <= HOSE_SEGMENTS; i++) {
    const u = i / HOSE_SEGMENTS;
    for (let j = 0; j <= HOSE_RADIAL; j++) {
      const v = j / HOSE_RADIAL;
      const idx = i * (HOSE_RADIAL + 1) + j;
      hoseUvs[idx * 2] = u;
      hoseUvs[idx * 2 + 1] = v;
    }
  }
  for (let i = 0; i < HOSE_SEGMENTS; i++) {
    for (let j = 0; j < HOSE_RADIAL; j++) {
      const a = i * (HOSE_RADIAL + 1) + j;
      const b = (i + 1) * (HOSE_RADIAL + 1) + j;
      const c = (i + 1) * (HOSE_RADIAL + 1) + j + 1;
      const d = i * (HOSE_RADIAL + 1) + j + 1;
      hoseIndices.push(a, b, d, b, c, d);
    }
  }

  const hoseStreamGeom = new THREE.BufferGeometry();
  hoseStreamGeom.setAttribute('position', new THREE.BufferAttribute(hosePositions, 3));
  hoseStreamGeom.setAttribute('normal', new THREE.BufferAttribute(hoseNormals, 3));
  hoseStreamGeom.setAttribute('uv', new THREE.BufferAttribute(hoseUvs, 2));
  hoseStreamGeom.setIndex(hoseIndices);

  const hoseStreamMat = createHoseStreamMaterial();
  const hoseStreamMesh = new THREE.Mesh(hoseStreamGeom, hoseStreamMat);
  hoseStreamMesh.visible = false;
  hoseStreamMesh.frustumCulled = false;
  hoseStreamMesh.userData.noRaycast = true;
  scene.add(hoseStreamMesh);

  const _hosePts = Array.from({ length: HOSE_SEGMENTS + 1 }, () => new THREE.Vector3());
  const _hoseTan = new THREE.Vector3();
  const _hoseSide = new THREE.Vector3();
  const _hoseUp = new THREE.Vector3();
  const _worldUp = new THREE.Vector3(0, 1, 0);
  const _fallbackUp = new THREE.Vector3(1, 0, 0);

  function updateHoseStreamMesh(nozzle, target, elapsed, pressure = 0.4) {
    const dist = nozzle.distanceTo(target);
    const arcLift = Math.min(1.5, dist * 0.145);

    for (let i = 0; i <= HOSE_SEGMENTS; i++) {
      const t = i / HOSE_SEGMENTS;
      const p = _hosePts[i];
      p.lerpVectors(nozzle, target, t);
      p.y += arcLift * 4.0 * t * (1.0 - t);
      const wobble = (0.006 + t * t * (0.026 + pressure * 0.016)) * Math.sin(t * Math.PI);
      p.x += Math.sin(t * 10.0 - elapsed * 25.0) * wobble;
      p.y += Math.cos(t * 8.5 - elapsed * 21.0) * wobble * 0.55;
      p.z += Math.sin(t * 9.0 - elapsed * 23.0 + 1.3) * wobble;
    }

    for (let i = 0; i <= HOSE_SEGMENTS; i++) {
      const t = i / HOSE_SEGMENTS;
      if (i === 0) _hoseTan.subVectors(_hosePts[1], _hosePts[0]);
      else if (i === HOSE_SEGMENTS) _hoseTan.subVectors(_hosePts[HOSE_SEGMENTS], _hosePts[HOSE_SEGMENTS - 1]);
      else _hoseTan.subVectors(_hosePts[i + 1], _hosePts[i - 1]);
      if (_hoseTan.lengthSq() < 1e-8) _hoseTan.set(0, -1, 0);
      else _hoseTan.normalize();

      const refUp = Math.abs(_hoseTan.dot(_worldUp)) > 0.96 ? _fallbackUp : _worldUp;
      _hoseSide.crossVectors(_hoseTan, refUp).normalize();
      _hoseUp.crossVectors(_hoseSide, _hoseTan).normalize();

      const baseR = (0.019 + pressure * 0.008) * (1.0 - t) + (0.052 + pressure * 0.036) * t;
      const pulseR = Math.sin(t * 15.0 - elapsed * 28.0) * (0.002 + t * 0.006);
      const r = Math.max(0.012, baseR + pulseR);
      const center = _hosePts[i];

      for (let j = 0; j <= HOSE_RADIAL; j++) {
        const ang = (j / HOSE_RADIAL) * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const nx = _hoseSide.x * ca + _hoseUp.x * sa;
        const ny = _hoseSide.y * ca + _hoseUp.y * sa;
        const nz = _hoseSide.z * ca + _hoseUp.z * sa;
        const idx = (i * (HOSE_RADIAL + 1) + j) * 3;
        hosePositions[idx] = center.x + nx * r;
        hosePositions[idx + 1] = center.y + ny * r;
        hosePositions[idx + 2] = center.z + nz * r;
        hoseNormals[idx] = nx;
        hoseNormals[idx + 1] = ny;
        hoseNormals[idx + 2] = nz;
      }
    }

    hoseStreamGeom.attributes.position.needsUpdate = true;
    hoseStreamGeom.attributes.normal.needsUpdate = true;
    hoseStreamMat.uniforms.uTime.value = elapsed;
    hoseStreamMat.uniforms.uPressure.value = pressure;
    hoseStreamMesh.visible = true;
  }

  // Pooled animated volumetric waterfall curtains for stairwell cascades & breached-slab waterfalls
  const waterfallGeom = new THREE.PlaneGeometry(1, 1, 4, 10);
  {
    const pos = waterfallGeom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const yNorm = 0.5 - pos.getY(i);
      pos.setZ(i, Math.sin(yNorm * Math.PI * 0.5) * 0.22);
    }
    pos.needsUpdate = true;
  }
  const waterfallPool = Array.from({ length: 24 }, (_, idx) => {
    const mat = createWaterfallMaterial(idx * 1.73);
    const mesh = new THREE.Mesh(waterfallGeom, mat);
    mesh.visible = false;
    mesh.userData.noRaycast = true;
    scene.add(mesh);
    return { mesh, mat };
  });

  return { hoseStreamMesh, updateHoseStreamMesh, waterfallPool };
}
