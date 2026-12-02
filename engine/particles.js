/**
 * Reusable GPU-Instanced Particle System for Three.js with zero-GC free-list pooling.
 * Supports fire, smoke, dust, steam/mist, velocity-stretched water droplets, ripples, and sparks,
 * with optional game-supplied hooks for floor collision, indoor ceilings, water splashes, and wind vortices.
 */
import * as THREE from 'three';
import { createParticlePools } from './fracture-geoms.js';

export class ParticleSystem {
  constructor(scene, { maxActive = 1100 } = {}) {
    this.pools = createParticlePools(scene);
    this.maxActive = maxActive;
    this.particles = [];
    this.freeList = [];
    this.typeCounts = { fire: 0, smoke: 0, dust: 0, steam: 0, water: 0, ripple: 0, spark: 0 };

    this._instMat4 = new THREE.Matrix4();
    this._camRight = new THREE.Vector3();
    this._camUp = new THREE.Vector3();
    this._camFwd = new THREE.Vector3();
    this._rollQuat = new THREE.Quaternion();
    this._rippleFlatQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  }

  get count() {
    return this.particles.length;
  }

  setFireGlow(normalizedGlow) {
    if (this.pools.smoke.material.uniforms?.uFireGlow) {
      this.pools.smoke.material.uniforms.uFireGlow.value = normalizedGlow;
    }
    if (this.pools.steam.material.uniforms?.uFireGlow) {
      this.pools.steam.material.uniforms.uFireGlow.value = normalizedGlow;
    }
    if (this.pools.dust.material.uniforms?.uFireGlow) {
      this.pools.dust.material.uniforms.uFireGlow.value = normalizedGlow;
    }
  }

  spawn(type, pos, vel, floor = 0, scale = 0.55, intensity = 1.0, houseIndex = 0, camera = null) {
    if (this.particles.length >= this.maxActive) return;
    const poolKey = type === 'mist' ? 'steam' : type;
    const pool = this.pools[poolKey];
    if (!pool || this.typeCounts[poolKey] >= pool.maxCount) return;

    const seed = Math.random() * 6.283;
    const sx = type === 'fire' ? scale * 0.82 : (type === 'water' ? scale * 0.48 : (type === 'ripple' ? scale * 0.45 : scale));
    const sy = type === 'fire' ? scale * 1.65 : (type === 'water' ? scale * 0.72 : (type === 'ripple' ? scale * 0.45 : scale));
    const opacity = type === 'mist'
      ? 0.28 * intensity
      : (type === 'dust'
        ? 0.58 * Math.min(1.2, intensity)
        : (type === 'steam' ? 0.55 : 0.65));

    const initQuat = type === 'ripple' ? this._rippleFlatQuat : (camera ? camera.quaternion : this._rippleFlatQuat);
    this.typeCounts[poolKey]++;

    let pt = this.freeList.pop();
    if (pt) {
      pt.type = type;
      pt.poolKey = poolKey;
      pt.houseIndex = houseIndex;
      pt.pos.copy(pos);
      if (type === 'ripple') pt.vel.set(0, 0, 0);
      else pt.vel.copy(vel);
      pt.quat.copy(initQuat);
      pt.scaleVec.set(sx, sy, 1);
      pt.floor = floor;
      pt.life = 1.0;
      pt.baseScale = scale;
      pt.seed = seed;
      pt.intensity = intensity;
      pt.opacity = opacity;
    } else {
      pt = {
        type,
        poolKey,
        houseIndex,
        pos: pos.clone(),
        vel: type === 'ripple' ? new THREE.Vector3() : vel.clone(),
        quat: initQuat.clone(),
        scaleVec: new THREE.Vector3(sx, sy, 1),
        floor,
        life: 1.0,
        baseScale: scale,
        seed,
        intensity,
        opacity
      };
    }
    this.particles.push(pt);
  }

  clear() {
    while (this.particles.length > 0) {
      const p = this.particles.pop();
      if (this.freeList.length < this.maxActive) this.freeList.push(p);
    }
    for (const key in this.typeCounts) this.typeCounts[key] = 0;
    for (const key in this.pools) {
      this.pools[key].active = 0;
      this.pools[key].mesh.count = 0;
    }
  }

  step(dt, elapsed, {
    camera,
    houses = null,
    outdoorWater = null,
    activeTornadoes = null,
    computeTornadoWindAt = null,
    getSupportingFloorY = null,
    getHouseAt = null,
    hasCeilingAbove = null,
    floorHeight = 2.8,
    numFloors = 3
  } = {}) {
    if (camera) {
      this._camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
      this._camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
      this._camFwd.set(0, 0, 1).applyQuaternion(camera.quaternion);
    }

    for (const key in this.pools) {
      this.pools[key].active = 0;
      if (this.pools[key].material.uniforms?.uTime) {
        this.pools[key].material.uniforms.uTime.value = elapsed;
      }
    }

    const particles = this.particles;
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      const decayRate = p.type === 'fire'
        ? 1.55
        : (p.type === 'spark'
          ? 1.25
          : (p.type === 'ripple'
            ? 1.35
            : (p.type === 'mist'
              ? 1.15
              : (p.type === 'dust'
                ? 0.48
                : (p.type === 'water' ? 0.95 : 0.42)))));
      p.life -= dt * decayRate;

      if (p.type === 'fire') {
        const swirl = Math.sin(elapsed * 8.5 + p.seed) * 0.95;
        p.vel.x += swirl * dt;
        p.vel.z += Math.cos(elapsed * 6.5 + p.seed) * 0.65 * dt;
        p.vel.y += 1.05 * dt;
        const w = p.baseScale * (0.55 + p.life * 0.5);
        const h = p.baseScale * (1.25 + (1.0 - p.life) * 0.65);
        p.scaleVec.set(w, h, 1);
      } else if (p.type === 'spark') {
        p.vel.x += Math.sin(elapsed * 12.0 + p.seed) * 1.4 * dt;
        p.vel.y -= 1.6 * dt;
        const s = p.baseScale * (0.6 + p.life * 0.45);
        p.scaleVec.set(s, s, 1);
      } else if (p.type === 'water') {
        p.vel.y -= 9.8 * dt;
        const drag = Math.max(0.84, 1.0 - 0.65 * dt);
        p.vel.x *= drag;
        p.vel.z *= drag;
      } else if (p.type === 'mist') {
        const drag = Math.max(0.76, 1.0 - 2.6 * dt);
        p.vel.multiplyScalar(drag);
        p.vel.y += 0.32 * dt;
        const grow = p.baseScale * (0.85 + (1.0 - p.life) * 1.65);
        p.scaleVec.set(grow, grow, 1);
      } else if (p.type === 'dust') {
        const drag = Math.max(0.78, 1.0 - 2.1 * dt);
        p.vel.x *= drag;
        p.vel.z *= drag;
        p.vel.y = p.vel.y * drag - 0.32 * dt;
        const grow = p.baseScale * (0.8 + (1.0 - p.life) * 2.1);
        p.scaleVec.set(grow, grow, 1);
      } else if (p.type === 'ripple') {
        if ((p.floor === -1 || p.houseIndex === -1) && outdoorWater) {
          p.pos.y = outdoorWater.getSurfaceYAt(p.pos.x, p.pos.z) + 0.015;
        } else if (houses) {
          const pHouse = houses[p.houseIndex ?? 0];
          const wf = pHouse?.waterFloors[p.floor];
          if (wf) {
            const wd = wf.getDepthAt(p.pos.x, p.pos.z);
            p.pos.y = p.floor * floorHeight + wd + 0.015;
          }
        }
        const expand = p.baseScale * (0.45 + (1.0 - p.life) * 2.15);
        p.scaleVec.set(expand, expand, 1);
      }

      if (p.type !== 'ripple' && activeTornadoes && activeTornadoes.length > 0 && computeTornadoWindAt) {
        for (let k = 0; k < activeTornadoes.length; k++) {
          const wind = computeTornadoWindAt(activeTornadoes[k], p.pos);
          if (wind.inInfluence) {
            const couple = p.type === 'water' ? 2.6 : (p.type === 'spark' ? 4.8 : 3.6);
            const blend = Math.min(1.0, dt * couple);
            p.vel.x += (wind.vx * 0.52 - p.vel.x) * blend;
            p.vel.y += (wind.vy * 0.45 - p.vel.y) * blend * 0.85;
            p.vel.z += (wind.vz * 0.52 - p.vel.z) * blend;
          }
        }
      }

      p.pos.addScaledVector(p.vel, dt);

      if (p.type === 'dust' && getSupportingFloorY) {
        const dustFloorY = getSupportingFloorY(p.pos.x, p.pos.y + 0.2, p.pos.z) + 0.14;
        if (p.pos.y < dustFloorY) {
          p.pos.y = dustFloorY;
          p.vel.y = Math.max(0, p.vel.y * -0.15);
        }
      }

      if (p.type === 'water' && p.vel.y < 0) {
        const dropHouse = getHouseAt ? getHouseAt(p.pos.x, p.pos.z) : null;
        const wf = dropHouse?.waterFloors[p.floor];
        const px = p.pos.x;
        const pz = p.pos.z;
        const waterY = wf
          ? (p.floor * floorHeight + wf.getDepthAt(px, pz) + 0.012)
          : (dropHouse ? (p.floor * floorHeight + 0.012) : (outdoorWater ? outdoorWater.getSurfaceYAt(px, pz) + 0.012 : -0.17));
        if (p.pos.y <= waterY) {
          if (wf && dropHouse && p.vel.y < -2.2 && Math.abs(px - dropHouse.offsetX) < 4.0 && Math.abs(pz - dropHouse.offsetZ) < 2.8) {
            wf.addSplashImpulse(px, pz, 0.16, 0.28);
          } else if (!dropHouse && outdoorWater && outdoorWater.grid.isActive() && p.vel.y < -2.0) {
            outdoorWater.addSplashImpulse(px, pz, 0.14, 0.36);
          }
          p.life = 0;
        }
      }

      if (p.type === 'fire' || p.type === 'smoke' || p.type === 'steam') {
        const pHouse = (houses && p.houseIndex != null && p.houseIndex >= 0) ? (houses[p.houseIndex] ?? null) : null;
        const ceilLimit = (p.floor + 1) * floorHeight - 0.18;
        const blockedAbove = (pHouse && hasCeilingAbove) ? hasCeilingAbove(p.pos.x, p.floor, p.pos.z, pHouse.index) : false;
        if (p.type === 'fire' && pHouse && p.pos.y >= ceilLimit) {
          if (blockedAbove) {
            p.pos.y = ceilLimit;
            p.vel.y *= 0.1;
            p.vel.x += (Math.random() - 0.5) * 2.2 * dt;
          } else if (p.floor < numFloors - 1) {
            p.floor = Math.min(numFloors - 1, Math.floor(p.pos.y / floorHeight));
          }
        }

        if (p.type === 'smoke' || p.type === 'steam') {
          p.vel.x += Math.sin(elapsed * 2.6 + p.seed) * 0.55 * dt;
          if (pHouse && p.pos.y > p.floor * floorHeight + 1.1) {
            let nearestWin = null;
            let nearestDistSq = 12.25;
            for (let wi = 0; wi < pHouse.windows.length; wi++) {
              const w = pHouse.windows[wi];
              if (w.floor !== p.floor || !w.broken) continue;
              const ddx = w.group.position.x - p.pos.x;
              const ddz = w.group.position.z - p.pos.z;
              const d2 = ddx * ddx + ddz * ddz;
              if (d2 < nearestDistSq) {
                nearestDistSq = d2;
                nearestWin = w;
              }
            }
            if (nearestWin) {
              const ox = nearestWin.outwardDir?.x ?? 0;
              const oz = nearestWin.outwardDir?.z ?? -1;
              const targetX = nearestWin.group.position.x + ox * 0.85;
              const targetZ = nearestWin.group.position.z + oz * 0.85;
              p.vel.x += (targetX - p.pos.x) * 0.65 * dt;
              p.vel.z += (targetZ - p.pos.z) * 0.65 * dt;
            }
          }
          const ceilY = (p.floor + 1) * floorHeight - 0.25;
          if (pHouse && p.pos.y >= ceilY && blockedAbove) {
            p.pos.y = ceilY;
            p.vel.y = 0;
            const toStairX = (pHouse.offsetX + 2.9) - p.pos.x;
            const toStairZ = (pHouse.offsetZ - 0.6) - p.pos.z;
            p.vel.x += (Math.sign(toStairX) * 0.65 + (Math.random() - 0.45) * 1.9) * dt;
            p.vel.z += (Math.sign(toStairZ) * 0.35 + (Math.random() - 0.45) * 1.9) * dt;
          } else if (pHouse && !blockedAbove && p.floor < numFloors - 1) {
            p.floor = Math.min(numFloors - 1, Math.floor(p.pos.y / floorHeight));
          }
          const grow = p.baseScale * (1.0 + (1.0 - p.life) * 1.85);
          p.scaleVec.set(grow, grow, 1);
        }
      }

      if (p.life <= 0) {
        this.typeCounts[p.poolKey]--;
        particles[i] = particles[particles.length - 1];
        particles.pop();
        if (this.freeList.length < this.maxActive) this.freeList.push(p);
        continue;
      }

      if (p.type === 'water' && camera) {
        const vxScreen = p.vel.dot(this._camRight);
        const vyScreen = p.vel.dot(this._camUp);
        const screenSpeed = Math.hypot(vxScreen, vyScreen);
        p.quat.copy(camera.quaternion);
        if (screenSpeed > 0.15) {
          const angle = Math.atan2(-vxScreen, vyScreen);
          this._rollQuat.setFromAxisAngle(this._camFwd, angle);
          p.quat.premultiply(this._rollQuat);
          const stretch = 1.0 + Math.min(3.4, screenSpeed * 0.36);
          p.scaleVec.set(p.baseScale * 0.44, p.baseScale * 0.56 * stretch, 1);
        } else {
          p.scaleVec.set(p.baseScale * 0.48, p.baseScale * 0.48, 1);
        }
      } else if (p.type === 'ripple') {
        p.quat.copy(this._rippleFlatQuat);
      } else if (camera) {
        p.quat.copy(camera.quaternion);
      }

      const pool = this.pools[p.poolKey];
      if (pool && pool.active < pool.maxCount) {
        const idx = pool.active++;
        this._instMat4.compose(p.pos, p.quat, p.scaleVec);
        pool.mesh.setMatrixAt(idx, this._instMat4);
        pool.attrs.aLife.setX(idx, Math.max(0, p.life));
        if (pool.attrs.aSeed) pool.attrs.aSeed.setX(idx, p.seed);
        if (pool.attrs.aIntensity) pool.attrs.aIntensity.setX(idx, p.intensity);
        if (pool.attrs.aOpacity) pool.attrs.aOpacity.setX(idx, p.opacity);
      }
    }

    for (const key in this.pools) {
      const pool = this.pools[key];
      pool.mesh.count = pool.active;
      if (pool.active > 0) {
        pool.mesh.instanceMatrix.needsUpdate = true;
        for (const attrName in pool.attrs) {
          pool.attrs[attrName].needsUpdate = true;
        }
      }
    }
  }
}
