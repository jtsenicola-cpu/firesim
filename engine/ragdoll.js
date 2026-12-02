/**
 * Reusable Euphoria-Lite Active Ragdoll & Articulated PBD Skeleton Engine.
 *
 * Provides:
 *  - ArticulatedRagdoll: 13-node Position-Based Dynamics (PBD / Verlet) humanoid
 *    skeleton with bone-length constraints, shoulder cross-bracing, per-limb
 *    deformable terrain/crater collision, water buoyancy, localized hit impulses,
 *    and active-ragdoll ("Euphoria") muscle-bracing stiffness.
 *  - applyRagdollToRig(ragdoll, rig): Maps live world-space ragdoll nodes onto
 *    any hierarchical Three.js humanoid rig (bodyPivot, torsoPivot, headPivot,
 *    leftArm/rightArm, leftLeg/rightLeg).
 *  - HitFlinchSpring: Damped spring for standing upper-body whiplash/stumble
 *    reactions when hit by bullets, melee blows, or blast waves.
 */
import * as THREE from 'three';

export const RAGDOLL_NODES = Object.freeze({
  PELVIS: 0,
  CHEST: 1,
  HEAD: 2,
  L_SHOULDER: 3,
  L_ELBOW: 4,
  L_HAND: 5,
  R_SHOULDER: 6,
  R_ELBOW: 7,
  R_HAND: 8,
  L_KNEE: 9,
  L_FOOT: 10,
  R_KNEE: 11,
  R_FOOT: 12
});

// Rest offsets in local character space (y relative to feet = 0, +Z forward)
const REST_OFFSETS = [
  [0, 0.90, 0],         // 0: PELVIS
  [0, 1.40, 0],         // 1: CHEST
  [0, 1.74, 0],         // 2: HEAD
  [-0.36, 1.42, 0],     // 3: L_SHOULDER
  [-0.38, 1.08, 0.04],  // 4: L_ELBOW
  [-0.36, 0.76, 0.08],  // 5: L_HAND
  [0.36, 1.42, 0],      // 6: R_SHOULDER
  [0.38, 1.08, 0.04],   // 7: R_ELBOW
  [0.36, 0.76, 0.08],   // 8: R_HAND
  [-0.15, 0.48, 0.03],  // 9: L_KNEE
  [-0.15, 0.08, 0],     // 10: L_FOOT
  [0.15, 0.48, 0.03],   // 11: R_KNEE
  [0.15, 0.08, 0]       // 12: R_FOOT
];

// Protective "Euphoria" bracing offsets relative to pelvis (arms out, knees slightly curled)
const BRACE_OFFSETS = [
  [0, 0, 0],            // PELVIS
  [0, 0.50, 0.05],      // CHEST
  [0, 0.82, 0.12],      // HEAD (tucked chin)
  [-0.36, 0.52, 0.04],  // L_SHOULDER
  [-0.42, 0.44, 0.34],  // L_ELBOW (reaching out to brace)
  [-0.32, 0.50, 0.62],  // L_HAND
  [0.36, 0.52, 0.04],   // R_SHOULDER
  [0.42, 0.44, 0.34],   // R_ELBOW
  [0.32, 0.50, 0.62],   // R_HAND
  [-0.18, -0.32, 0.24], // L_KNEE (tucked)
  [-0.18, -0.70, 0.08], // L_FOOT
  [0.18, -0.32, 0.24],  // R_KNEE
  [0.18, -0.70, 0.08]   // R_FOOT
];

const NODE_RADII = [
  0.20, // PELVIS
  0.22, // CHEST
  0.18, // HEAD
  0.12, // L_SHOULDER
  0.10, // L_ELBOW
  0.10, // L_HAND
  0.12, // R_SHOULDER
  0.10, // R_ELBOW
  0.10, // R_HAND
  0.11, // L_KNEE
  0.10, // L_FOOT
  0.11, // R_KNEE
  0.10  // R_FOOT
];

const NODE_INV_MASS = [
  0.55, // PELVIS (heaviest)
  0.60, // CHEST
  0.90, // HEAD
  0.85, // L_SHOULDER
  1.10, // L_ELBOW
  1.25, // L_HAND
  0.85, // R_SHOULDER
  1.10, // R_ELBOW
  1.25, // R_HAND
  0.95, // L_KNEE
  1.15, // L_FOOT
  0.95, // R_KNEE
  1.15  // R_FOOT
];

function dist3(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

// Bone + structural bracing pairs [nodeA, nodeB, stiffness]
const RAW_CONSTRAINTS = [
  // Spine & head
  [0, 1, 1.0],  // pelvis - chest
  [1, 2, 1.0],  // chest - head
  [0, 2, 0.45], // spine anti-fold brace
  // Shoulders (rigid triangle with chest & pelvis)
  [1, 3, 1.0],  // chest - lShoulder
  [1, 6, 1.0],  // chest - rShoulder
  [3, 6, 1.0],  // lShoulder - rShoulder
  [0, 3, 0.85], // pelvis - lShoulder (prevents torso twist collapse)
  [0, 6, 0.85], // pelvis - rShoulder
  // Arms
  [3, 4, 1.0],  // lShoulder - lElbow
  [4, 5, 1.0],  // lElbow - lHand
  [6, 7, 1.0],  // rShoulder - rElbow
  [7, 8, 1.0],  // rElbow - rHand
  // Legs
  [0, 9, 1.0],  // pelvis - lKnee
  [9, 10, 1.0], // lKnee - lFoot
  [0, 11, 1.0], // pelvis - rKnee
  [11, 12, 1.0] // rKnee - rFoot
];

const CONSTRAINTS = RAW_CONSTRAINTS.map(([a, b, stiffness]) => ({
  a,
  b,
  restLen: dist3(REST_OFFSETS[a], REST_OFFSETS[b]),
  stiffness
}));

export class ArticulatedRagdoll {
  constructor({
    x = 0,
    y = 0,
    z = 0,
    yaw = 0,
    vx = 0,
    vy = 0,
    vz = 0,
    muscleStiffness = 0.25,
    gravity = 19.5
  } = {}) {
    this.gravity = gravity;
    this.muscleStiffness = muscleStiffness;
    this.age = 0;
    this.settled = false;
    this.yaw = yaw;

    const n = REST_OFFSETS.length;
    this.x = new Float32Array(n);
    this.y = new Float32Array(n);
    this.z = new Float32Array(n);
    this.px = new Float32Array(n);
    this.py = new Float32Array(n);
    this.pz = new Float32Array(n);

    this.reset(x, y, z, yaw, vx, vy, vz, muscleStiffness);
  }

  reset(x, y, z, yaw = 0, vx = 0, vy = 0, vz = 0, muscleStiffness = 0.25) {
    this.age = 0;
    this.settled = false;
    this.yaw = yaw;
    this.muscleStiffness = muscleStiffness;

    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const initDt = 1 / 60;

    for (let i = 0; i < REST_OFFSETS.length; i++) {
      const [ox, oy, oz] = REST_OFFSETS[i];
      const wx = x + ox * cosY + oz * sinY;
      const wy = y + oy;
      const wz = z - ox * sinY + oz * cosY;
      this.x[i] = wx;
      this.y[i] = wy;
      this.z[i] = wz;
      // Encode initial velocity into Verlet previous position
      this.px[i] = wx - vx * initDt;
      this.py[i] = wy - vy * initDt;
      this.pz[i] = wz - vz * initDt;
    }
  }

  /**
   * Applies a localized velocity impulse to a specific body part (e.g. HEAD for
   * sniper headshot whiplash, CHEST for RPG blast, PELVIS for tackle/explosion).
   */
  applyPartImpulse(nodeIdx, dvx, dvy, dvz, spread = 0.35) {
    const dtRef = 1 / 60;
    for (let i = 0; i < this.x.length; i++) {
      const weight = i === nodeIdx ? 1.0 : spread;
      this.px[i] -= dvx * weight * dtRef;
      this.py[i] -= dvy * weight * dtRef;
      this.pz[i] -= dvz * weight * dtRef;
    }
    this.settled = false;
  }

  /**
   * Adds angular spin impulse around chest/pelvis for dramatic blast cartwheels.
   */
  applySpinImpulse(pitchRate = 0, rollRate = 0) {
    const dtRef = 1 / 60;
    const cx = this.x[0];
    const cy = this.y[0];
    const cz = this.z[0];
    for (let i = 1; i < this.x.length; i++) {
      const rx = this.x[i] - cx;
      const ry = this.y[i] - cy;
      const rz = this.z[i] - cz;
      // Approximate omega x r
      const dvx = -rollRate * ry;
      const dvy = pitchRate * rz + rollRate * rx;
      const dvz = -pitchRate * ry;
      this.px[i] -= dvx * dtRef;
      this.py[i] -= dvy * dtRef;
      this.pz[i] -= dvz * dtRef;
    }
    this.settled = false;
  }

  /**
   * Steps the articulated PBD ragdoll skeleton with terrain/crater & water interaction.
   */
  step(dt, {
    getGroundY = null,
    getWaterAt = null,
    bounds = null,
    iterations = 4
  } = {}) {
    const clampedDt = Math.min(0.033, Math.max(0.001, dt));
    this.age += clampedDt;
    const dt2 = clampedDt * clampedDt;
    const airDrag = Math.exp(-0.45 * clampedDt);
    const n = this.x.length;

    // 1. Verlet integration + gravity + water buoyancy
    for (let i = 0; i < n; i++) {
      const vx = (this.x[i] - this.px[i]) * airDrag;
      const vy = (this.y[i] - this.py[i]) * airDrag;
      const vz = (this.z[i] - this.pz[i]) * airDrag;

      this.px[i] = this.x[i];
      this.py[i] = this.y[i];
      this.pz[i] = this.z[i];

      let ay = -this.gravity;
      if (typeof getWaterAt === 'function') {
        const w = getWaterAt(this.x[i], this.y[i], this.z[i]);
        if (w && w.depth > 0.05 && this.y[i] < w.surfaceY) {
          const sub = Math.min(1.0, (w.surfaceY - this.y[i]) / 0.35);
          ay += this.gravity * 1.18 * sub;
          // Water viscous drag
          this.x[i] += vx * 0.84 + (w.flowX || 0) * 0.4 * clampedDt;
          this.y[i] += vy * 0.80 + ay * dt2;
          this.z[i] += vz * 0.84 + (w.flowZ || 0) * 0.4 * clampedDt;
          continue;
        }
      }

      this.x[i] += vx;
      this.y[i] += vy + ay * dt2;
      this.z[i] += vz;
    }

    // 2. Euphoria active-ragdoll muscle bracing (pulls limbs softly toward protective pose)
    if (this.muscleStiffness > 0.01) {
      const pull = Math.min(0.28, this.muscleStiffness * clampedDt * 8.5);
      const px = this.x[0];
      const py = this.y[0];
      const pz = this.z[0];
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);
      for (let i = 3; i < n; i++) {
        const [bx, by, bz] = BRACE_OFFSETS[i];
        const tx = px + bx * cosY + bz * sinY;
        const ty = py + by;
        const tz = pz - bx * sinY + bz * cosY;
        this.x[i] += (tx - this.x[i]) * pull;
        this.y[i] += (ty - this.y[i]) * pull;
        this.z[i] += (tz - this.z[i]) * pull;
      }
    }

    // 3. Iterative PBD distance constraints + ground/crater collision
    for (let iter = 0; iter < iterations; iter++) {
      for (let c = 0; c < CONSTRAINTS.length; c++) {
        const { a, b, restLen, stiffness } = CONSTRAINTS[c];
        const dx = this.x[b] - this.x[a];
        const dy = this.y[b] - this.y[a];
        const dz = this.z[b] - this.z[a];
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        const diff = (d - restLen) / d;
        const wA = NODE_INV_MASS[a];
        const wB = NODE_INV_MASS[b];
        const wSum = wA + wB;
        const corr = diff * stiffness / wSum;

        this.x[a] += dx * corr * wA;
        this.y[a] += dy * corr * wA;
        this.z[a] += dz * corr * wA;
        this.x[b] -= dx * corr * wB;
        this.y[b] -= dy * corr * wB;
        this.z[b] -= dz * corr * wB;
      }

      // Per-limb deformable terrain / crater surface collision
      for (let i = 0; i < n; i++) {
        const gy = typeof getGroundY === 'function'
          ? getGroundY(this.x[i], this.y[i] + 0.35, this.z[i])
          : -0.18;
        const minY = gy + NODE_RADII[i];
        if (this.y[i] < minY) {
          const pen = minY - this.y[i];
          this.y[i] = minY;
          // Ground friction damps horizontal sliding
          const fric = iter === 0 ? 0.62 : 0.88;
          const vx = this.x[i] - this.px[i];
          const vz = this.z[i] - this.pz[i];
          this.px[i] = this.x[i] - vx * fric;
          this.pz[i] = this.z[i] - vz * fric;
          if (pen > 0.04 && iter === 0) {
            const vy = this.y[i] - this.py[i];
            if (vy < -0.06) {
              this.py[i] = this.y[i] + vy * 0.24; // gentle cushioned bounce
            }
          }
        }
        if (bounds) {
          if (this.x[i] < bounds.minX) this.x[i] = bounds.minX;
          else if (this.x[i] > bounds.maxX) this.x[i] = bounds.maxX;
          if (this.z[i] < bounds.minZ) this.z[i] = bounds.minZ;
          else if (this.z[i] > bounds.maxZ) this.z[i] = bounds.maxZ;
        }
      }
    }

    // Track settle state
    const pSpeed = Math.hypot(
      this.x[0] - this.px[0],
      this.y[0] - this.py[0],
      this.z[0] - this.pz[0]
    ) / clampedDt;
    this.settled = this.age > 0.45 && pSpeed < 0.25;
  }

  getPelvisPosition() {
    return { x: this.x[0], y: this.y[0], z: this.z[0] };
  }
}

// Reusable scratch math objects for zero-GC ragdoll-to-rig pose transfer
const _vPelvis = new THREE.Vector3();
const _vChest = new THREE.Vector3();
const _vHead = new THREE.Vector3();
const _vLS = new THREE.Vector3();
const _vRS = new THREE.Vector3();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _bodyQuat = new THREE.Quaternion();
const _invBodyQuat = new THREE.Quaternion();
const _downAxis = new THREE.Vector3(0, -1, 0);
const _upAxis = new THREE.Vector3(0, 1, 0);
const _localDir = new THREE.Vector3();
const _qUpper = new THREE.Quaternion();
const _qInvUpper = new THREE.Quaternion();
const _qLower = new THREE.Quaternion();

function setLimbChain(ragdoll, idxA, idxB, idxC, upperGroup, lowerGroup) {
  _vA.set(ragdoll.x[idxA], ragdoll.y[idxA], ragdoll.z[idxA]);
  _vB.set(ragdoll.x[idxB], ragdoll.y[idxB], ragdoll.z[idxB]);
  _localDir.subVectors(_vB, _vA);
  if (_localDir.lengthSq() > 1e-6) {
    _localDir.normalize().applyQuaternion(_invBodyQuat);
    _qUpper.setFromUnitVectors(_downAxis, _localDir);
    upperGroup.quaternion.copy(_qUpper);
  }

  _vA.set(ragdoll.x[idxB], ragdoll.y[idxB], ragdoll.z[idxB]);
  _vB.set(ragdoll.x[idxC], ragdoll.y[idxC], ragdoll.z[idxC]);
  _localDir.subVectors(_vB, _vA);
  if (_localDir.lengthSq() > 1e-6) {
    _localDir.normalize().applyQuaternion(_invBodyQuat);
    _qInvUpper.copy(_qUpper).invert();
    _localDir.applyQuaternion(_qInvUpper);
    _qLower.setFromUnitVectors(_downAxis, _localDir);
    lowerGroup.quaternion.copy(_qLower);
  }
}

/**
 * Maps an ArticulatedRagdoll's live 13-node world positions onto a Three.js
 * hierarchical fighter rig (`rig.root`, `bodyPivot`, `torsoPivot`, `headPivot`,
 * `leftArm`, `rightArm`, `leftLeg`, `rightLeg`).
 */
export function applyRagdollToRig(ragdoll, rig) {
  _vPelvis.set(ragdoll.x[0], ragdoll.y[0], ragdoll.z[0]);
  _vChest.set(ragdoll.x[1], ragdoll.y[1], ragdoll.z[1]);
  _vHead.set(ragdoll.x[2], ragdoll.y[2], ragdoll.z[2]);
  _vLS.set(ragdoll.x[3], ragdoll.y[3], ragdoll.z[3]);
  _vRS.set(ragdoll.x[6], ragdoll.y[6], ragdoll.z[6]);

  // Orthonormal torso frame from pelvis->chest (up) and lShoulder->rShoulder (right)
  _up.subVectors(_vChest, _vPelvis);
  if (_up.lengthSq() < 1e-6) _up.set(0, 1, 0);
  else _up.normalize();

  _right.subVectors(_vRS, _vLS);
  if (_right.lengthSq() < 1e-6) _right.set(1, 0, 0);
  else _right.normalize();

  _fwd.crossVectors(_right, _up);
  if (_fwd.lengthSq() < 1e-6) _fwd.set(0, 0, 1);
  else _fwd.normalize();
  _right.crossVectors(_up, _fwd).normalize();

  _basis.makeBasis(_right, _up, _fwd);
  _bodyQuat.setFromRotationMatrix(_basis);
  _invBodyQuat.copy(_bodyQuat).invert();

  // Position rig root at pelvis world coords and orient bodyPivot in world space
  rig.root.position.copy(_vPelvis);
  rig.root.rotation.set(0, 0, 0);
  rig.bodyPivot.position.set(0, 0, 0);
  rig.bodyPivot.quaternion.copy(_bodyQuat);
  rig.torsoPivot.quaternion.identity();

  // Head tilt relative to chest
  _localDir.subVectors(_vHead, _vChest);
  if (_localDir.lengthSq() > 1e-6) {
    _localDir.normalize().applyQuaternion(_invBodyQuat);
    rig.headPivot.quaternion.setFromUnitVectors(_upAxis, _localDir);
  }

  // Articulated arms & legs (shoulder->elbow->hand, pelvis->knee->foot)
  setLimbChain(ragdoll, 3, 4, 5, rig.leftArm.shoulder, rig.leftArm.elbow);
  setLimbChain(ragdoll, 6, 7, 8, rig.rightArm.shoulder, rig.rightArm.elbow);
  setLimbChain(ragdoll, 0, 9, 10, rig.leftLeg.hip, rig.leftLeg.knee);
  setLimbChain(ragdoll, 0, 11, 12, rig.rightLeg.hip, rig.rightLeg.knee);
}
