/**
 * Combat Feel & "Game Juice" Manager.
 * Provides:
 *  - Brief hitstop freeze-frames on heavy blows, explosions, and kills
 *  - Camera weapon recoil kick with smooth spring recovery
 *  - Pooled 3D-projected floating damage numbers (zero DOM churn)
 *  - Directional damage-taken indicator around the player crosshair
 *  - Stylish environmental / streak kill callout popups
 */
import * as THREE from 'three';

const _projVec = new THREE.Vector3();

const RECOIL_PROFILES = {
  pistol: { pitch: 0.022, yaw: 0.008 },
  assault_rifle: { pitch: 0.017, yaw: 0.011 },
  sniper_rifle: { pitch: 0.068, yaw: 0.016 },
  rpg: { pitch: 0.085, yaw: 0.020 },
  flamethrower: { pitch: 0.004, yaw: 0.004 },
  watergun: { pitch: 0.003, yaw: 0.003 },
  grenade: { pitch: 0.026, yaw: 0.006 },
  gravity_gun: { pitch: 0.042, yaw: 0.010 },
  fists: { pitch: 0.018, yaw: 0.014 }
};

export class CombatJuiceManager {
  constructor(parentEl = typeof document !== 'undefined' ? document.body : null) {
    this.hitstopTimer = 0;
    this.recoilPitchVel = 0;
    this.recoilYawVel = 0;
    this.recoilPitchOffset = 0;

    this.floatingNumbers = [];
    this.freeNumberEls = [];
    this.maxNumbers = 24;

    this.hitIndicators = [];
    this.calloutTimer = 0;

    this.rootEl = null;
    this.indicatorEl = null;
    this.calloutEl = null;

    if (parentEl && typeof document !== 'undefined') {
      this._initDom(parentEl);
    }
  }

  _initDom(parentEl) {
    const root = document.createElement('div');
    root.id = 'combat-juice-layer';
    root.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:26;';
    parentEl.appendChild(root);
    this.rootEl = root;

    // Directional hit indicator ring around screen center
    const ind = document.createElement('div');
    ind.id = 'dm-hit-indicator';
    ind.style.cssText = [
      'position:absolute',
      'left:50%',
      'top:50%',
      'width:150px',
      'height:150px',
      'margin-left:-75px',
      'margin-top:-75px',
      'border-radius:50%',
      'opacity:0',
      'transition:opacity 0.06s linear',
      'background:conic-gradient(from -28deg, rgba(239,68,68,0.88) 0deg, rgba(239,68,68,0.88) 56deg, transparent 62deg, transparent 360deg)',
      '-webkit-mask-image:radial-gradient(circle, transparent 58%, black 62%, black 72%, transparent 75%)',
      'mask-image:radial-gradient(circle, transparent 58%, black 62%, black 72%, transparent 75%)',
      'filter:drop-shadow(0 0 8px rgba(239,68,68,0.75))'
    ].join(';');
    root.appendChild(ind);
    this.indicatorEl = ind;

    // Center-top kill / style badge callout
    const callout = document.createElement('div');
    callout.id = 'dm-kill-callout';
    callout.style.cssText = [
      'position:absolute',
      'left:50%',
      'top:16%',
      'transform:translate(-50%, -50%) scale(0.85)',
      'padding:6px 16px',
      'border-radius:999px',
      'background:rgba(15,23,42,0.84)',
      'border:1.5px solid rgba(250,204,21,0.85)',
      'color:#fef08a',
      'font-family:system-ui,-apple-system,sans-serif',
      'font-weight:900',
      'font-size:15px',
      'letter-spacing:0.06em',
      'text-transform:uppercase',
      'text-shadow:0 2px 8px rgba(0,0,0,0.85)',
      'box-shadow:0 6px 24px rgba(0,0,0,0.45)',
      'opacity:0',
      'transition:opacity 0.14s ease, transform 0.18s cubic-bezier(0.22,1,0.36,1)',
      'white-space:nowrap'
    ].join(';');
    root.appendChild(callout);
    this.calloutEl = callout;
  }

  /**
   * Triggers a brief simulation freeze-frame (hitstop) for punchy impact feel.
   */
  triggerHitstop(seconds = 0.04) {
    this.hitstopTimer = Math.max(this.hitstopTimer, Math.min(0.085, seconds));
  }

  /**
   * Returns true if simulation should freeze this frame for hitstop.
   */
  consumeHitstop(dt) {
    if (this.hitstopTimer <= 0) return false;
    this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
    return true;
  }

  /**
   * Adds weapon recoil kick to player aim.
   */
  addWeaponRecoil(weaponType) {
    const prof = RECOIL_PROFILES[weaponType] || RECOIL_PROFILES.pistol;
    this.recoilPitchVel += prof.pitch * 18.0;
    this.recoilYawVel += (Math.random() - 0.5) * 2.0 * prof.yaw * 14.0;
  }

  /**
   * Advances recoil spring and returns per-frame pitch/yaw delta for the player camera.
   */
  stepRecoil(dt) {
    if (Math.abs(this.recoilPitchVel) < 1e-4 && Math.abs(this.recoilYawVel) < 1e-4 && Math.abs(this.recoilPitchOffset) < 1e-4) {
      return { dPitch: 0, dYaw: 0 };
    }
    const kickPitch = this.recoilPitchVel * dt;
    const kickYaw = this.recoilYawVel * dt;
    this.recoilPitchOffset += kickPitch;
    this.recoilPitchVel *= Math.exp(-22 * dt);
    this.recoilYawVel *= Math.exp(-18 * dt);

    // Smoothly recover half of accumulated upward pitch kick so aiming feels responsive
    const recover = this.recoilPitchOffset * Math.min(1, dt * 7.5);
    this.recoilPitchOffset -= recover;
    return {
      dPitch: kickPitch - recover * 0.65,
      dYaw: kickYaw
    };
  }

  /**
   * Spawns a 3D-projected floating damage number above a hit target.
   */
  spawnDamageNumber(x, y, z, amount, { crit = false, fire = false, kill = false } = {}) {
    if (!this.rootEl || !Number.isFinite(amount) || amount < 1) return;
    if (this.floatingNumbers.length >= this.maxNumbers) {
      const oldest = this.floatingNumbers.shift();
      this._recycleNumberEl(oldest.el);
    }

    let el = this.freeNumberEls.pop();
    if (!el) {
      el = document.createElement('div');
      el.style.cssText = [
        'position:absolute',
        'left:0',
        'top:0',
        'font-family:system-ui,-apple-system,sans-serif',
        'font-weight:900',
        'text-shadow:0 2px 5px rgba(0,0,0,0.9)',
        'will-change:transform,opacity',
        'white-space:nowrap'
      ].join(';');
      this.rootEl.appendChild(el);
    }

    const rounded = Math.max(1, Math.round(amount));
    el.textContent = kill ? `☠ ${rounded}` : (crit ? `${rounded}!` : `${rounded}`);
    el.style.color = kill
      ? '#fb7185'
      : (crit ? '#fde047' : (fire ? '#fb923c' : '#f8fafc'));
    el.style.fontSize = kill ? '20px' : (crit ? '18px' : '14px');
    el.style.display = 'block';
    el.style.opacity = '1';

    this.floatingNumbers.push({
      el,
      x: x + (Math.random() - 0.5) * 0.45,
      y: y + 0.25,
      z: z + (Math.random() - 0.5) * 0.45,
      vy: crit || kill ? 2.1 : 1.55,
      age: 0,
      life: kill ? 0.95 : (crit ? 0.85 : 0.65)
    });
  }

  /**
   * Flashes the directional hit indicator pointing toward the attacker in world space.
   */
  triggerHitDirection(attackerX, attackerZ) {
    if (!Number.isFinite(attackerX) || !Number.isFinite(attackerZ)) return;
    this.hitIndicators.push({
      ax: attackerX,
      az: attackerZ,
      age: 0,
      life: 0.72
    });
    if (this.hitIndicators.length > 4) this.hitIndicators.shift();
  }

  /**
   * Displays a punchy style / environmental / streak kill callout badge.
   */
  showKillCallout(text, accentColor = '#fef08a') {
    if (!this.calloutEl || !text) return;
    this.calloutEl.textContent = text;
    this.calloutEl.style.color = accentColor;
    this.calloutEl.style.borderColor = accentColor;
    this.calloutEl.style.opacity = '1';
    this.calloutEl.style.transform = 'translate(-50%, -50%) scale(1.06)';
    this.calloutTimer = 2.0;
  }

  _recycleNumberEl(el) {
    el.style.display = 'none';
    this.freeNumberEls.push(el);
  }

  /**
   * Projects floating numbers and updates directional hit arc & callout banner.
   */
  update(dt, camera, playerFighter = null, playerYaw = 0) {
    if (!this.rootEl) return;

    const w = window.innerWidth;
    const h = window.innerHeight;

    // 1. Update floating 3D damage numbers
    for (let i = this.floatingNumbers.length - 1; i >= 0; i--) {
      const n = this.floatingNumbers[i];
      n.age += dt;
      if (n.age >= n.life) {
        this._recycleNumberEl(n.el);
        this.floatingNumbers.splice(i, 1);
        continue;
      }
      n.y += n.vy * dt;
      n.vy *= Math.exp(-2.8 * dt);

      _projVec.set(n.x, n.y, n.z).project(camera);
      if (_projVec.z > 1.0) {
        n.el.style.opacity = '0';
        continue;
      }
      const sx = (_projVec.x * 0.5 + 0.5) * w;
      const sy = (-_projVec.y * 0.5 + 0.5) * h;
      const t = n.age / n.life;
      const pop = t < 0.16 ? (0.75 + (t / 0.16) * 0.4) : (1.15 - (t - 0.16) * 0.25);
      const alpha = t > 0.65 ? Math.max(0, 1 - (t - 0.65) / 0.35) : 1;
      n.el.style.opacity = alpha.toFixed(2);
      n.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${pop.toFixed(2)})`;
    }

    // 2. Update directional hit indicator around center crosshair
    if (this.indicatorEl) {
      let strongest = null;
      let maxAlpha = 0;
      for (let i = this.hitIndicators.length - 1; i >= 0; i--) {
        const hi = this.hitIndicators[i];
        hi.age += dt;
        if (hi.age >= hi.life) {
          this.hitIndicators.splice(i, 1);
          continue;
        }
        const a = 1 - hi.age / hi.life;
        if (a > maxAlpha) {
          maxAlpha = a;
          strongest = hi;
        }
      }
      if (strongest && playerFighter && playerFighter.state !== 'ko') {
        const dx = strongest.ax - playerFighter.x;
        const dz = strongest.az - playerFighter.z;
        const worldAngle = Math.atan2(dx, dz);
        const relAngle = worldAngle - playerYaw;
        const deg = -(relAngle * 180) / Math.PI;
        this.indicatorEl.style.opacity = Math.min(0.95, maxAlpha * 1.15).toFixed(2);
        this.indicatorEl.style.transform = `rotate(${deg.toFixed(1)}deg)`;
      } else {
        this.indicatorEl.style.opacity = '0';
      }
    }

    // 3. Fade kill callout badge
    if (this.calloutEl && this.calloutTimer > 0) {
      this.calloutTimer = Math.max(0, this.calloutTimer - dt);
      if (this.calloutTimer <= 0) {
        this.calloutEl.style.opacity = '0';
        this.calloutEl.style.transform = 'translate(-50%, -50%) scale(0.88)';
      } else if (this.calloutTimer < 1.82) {
        this.calloutEl.style.transform = 'translate(-50%, -50%) scale(1.0)';
      }
    }
  }

  clear() {
    this.hitstopTimer = 0;
    this.recoilPitchVel = 0;
    this.recoilYawVel = 0;
    this.recoilPitchOffset = 0;
    while (this.floatingNumbers.length > 0) {
      const n = this.floatingNumbers.pop();
      this._recycleNumberEl(n.el);
    }
    this.hitIndicators.length = 0;
    this.calloutTimer = 0;
    if (this.indicatorEl) this.indicatorEl.style.opacity = '0';
    if (this.calloutEl) this.calloutEl.style.opacity = '0';
  }
}
