/**
 * Zero-asset procedural Web Audio synthesizer for Firesim:
 * - Stereo decorrelated noise loops with staggered playback offsets (zero comb filtering)
 * - Master DynamicsCompressor limiter preventing digital clipping during layered disasters
 * - Dirty-checked parameter updates (zero redundant setTargetAtTime calls when idle/muted)
 * - Auto-disconnecting one-shot SFX with rate limiting & realistic bandpass wood crackles
 */
export class FireAudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.initialized = false;
    this.fireGain = null;
    this.hoseGain = null;
    this.waterfallGain = null;
    this.tornadoRumbleGain = null;
    this.tornadoHowlGain = null;
    this.tornadoHowlFilter = null;
    this.floodGain = null;
    this.quakeGain = null;
    this.noiseBuffer = null;
    this.whiteNoiseBuffer = null;
    this.lastSteamTime = 0;
    this.lastCreakTime = 0;
    this.lastImpactTime = 0;
    this.lastSnapTime = 0;
    this.lastThunderTime = 0;
    this.lastGlassTime = 0;
    this.lastCeramicTime = 0;
    this.lastCollapseTime = 0;
    this.lastFlamerTime = 0;
    this.lastGunshotTime = 0;
    this.lastBlowTime = 0;
    this.lastHitConfirmTime = 0;
    this.lastStreamHitTime = 0;
    this.lastDamageTakenTime = 0;
    this.lastGrappleTime = 0;
    this.lastKillTime = 0;
    this._mutedApplied = false;
    this._prev = {
      fire: -1,
      hose: -1,
      waterfall: -1,
      tRumble: -1,
      tHowl: -1,
      tFreq: -1,
      flood: -1,
      quake: -1
    };
  }

  unlock() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.initialized = true;

    // Master dynamics compressor prevents digital clipping during intense multi-disaster scenes
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 12;
    comp.ratio.value = 8;
    comp.attack.value = 0.004;
    comp.release.value = 0.14;
    comp.connect(this.ctx.destination);
    this.master = comp;

    // 4-second stereo decorrelated pink/brownish noise buffer for spacious, seamless loops
    const sampleRate = this.ctx.sampleRate;
    const len = sampleRate * 4;
    this.noiseBuffer = this.ctx.createBuffer(2, len, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = this.noiseBuffer.getChannelData(ch);
      let lastOut = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.04 * white) / 1.04;
        lastOut = data[i];
        data[i] *= 3.2;
      }
    }

    // 1-second stereo white noise buffer for crisp high-frequency hit transients, slaps, and cracks
    const whiteLen = sampleRate;
    this.whiteNoiseBuffer = this.ctx.createBuffer(2, whiteLen, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = this.whiteNoiseBuffer.getChannelData(ch);
      for (let i = 0; i < whiteLen; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }

    const startLoop = (filterType, freq, Q, offsetSec) => {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = freq;
      if (Q != null) filter.Q.value = Q;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.master);
      src.start(0, offsetSec % 4.0);
      return { filter, gain };
    };

    // Staggered start offsets prevent phase-locked comb filtering between concurrent loops
    this.fireGain = startLoop('lowpass', 340, null, 0.0).gain;
    this.hoseGain = startLoop('bandpass', 1400, 0.7, 0.57).gain;
    this.waterfallGain = startLoop('bandpass', 780, 0.55, 1.13).gain;
    this.tornadoRumbleGain = startLoop('lowpass', 175, null, 1.71).gain;
    const tHowl = startLoop('bandpass', 540, 2.4, 2.29);
    this.tornadoHowlFilter = tHowl.filter;
    this.tornadoHowlGain = tHowl.gain;
    this.floodGain = startLoop('bandpass', 430, 0.48, 2.83).gain;
    this.quakeGain = startLoop('lowpass', 95, null, 3.41).gain;
  }

  _setParamIfChanged(key, param, target, now, tau) {
    if (Math.abs(target - this._prev[key]) > 0.0015) {
      this._prev[key] = target;
      param.setTargetAtTime(target, now, tau);
    }
  }

  _autoCleanup(sourceNode, nodesToDisconnect) {
    sourceNode.onended = () => {
      for (let i = 0; i < nodesToDisconnect.length; i++) {
        try { nodesToDisconnect[i].disconnect(); } catch (_) { /* ignore */ }
      }
    };
  }

  _connectOutput(node, pan = 0) {
    if (pan !== 0 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      node.connect(panner).connect(this.master);
      return panner;
    }
    node.connect(this.master);
    return null;
  }

  toggleMute() {
    this.muted = !this.muted;
    this._mutedApplied = false;
    if (this.muted && this.ctx) {
      const now = this.ctx.currentTime;
      if (this.fireGain) this._setParamIfChanged('fire', this.fireGain.gain, 0, now, 0.05);
      if (this.hoseGain) this._setParamIfChanged('hose', this.hoseGain.gain, 0, now, 0.05);
      if (this.waterfallGain) this._setParamIfChanged('waterfall', this.waterfallGain.gain, 0, now, 0.05);
      if (this.tornadoRumbleGain) this._setParamIfChanged('tRumble', this.tornadoRumbleGain.gain, 0, now, 0.05);
      if (this.tornadoHowlGain) this._setParamIfChanged('tHowl', this.tornadoHowlGain.gain, 0, now, 0.05);
      if (this.floodGain) this._setParamIfChanged('flood', this.floodGain.gain, 0, now, 0.05);
      if (this.quakeGain) this._setParamIfChanged('quake', this.quakeGain.gain, 0, now, 0.05);
      this._mutedApplied = true;
    }
    return this.muted;
  }

  update(fireLevel, isSpraying, waterfallFlow = 0, tornadoLevel = 0, floodLevel = 0, quakeLevel = 0) {
    if (!this.initialized || !this.ctx) return;
    if (this.muted) {
      if (this._mutedApplied) return;
      this.toggleMute();
      this.muted = true;
      return;
    }

    const now = this.ctx.currentTime;
    const targetFire = Math.min(0.28, fireLevel * 0.09);
    const targetHose = isSpraying ? 0.16 : 0;
    const targetWaterfall = Math.min(0.20, waterfallFlow * 0.25);
    const clampedTornado = Math.max(0, Math.min(1.5, tornadoLevel));
    const targetTRumble = Math.min(0.42, clampedTornado * 0.34);
    const targetTHowl = Math.min(0.18, clampedTornado * 0.14);
    const targetFlood = Math.min(0.36, Math.max(0, floodLevel) * 0.32);
    const targetQuake = Math.min(0.48, Math.max(0, quakeLevel) * 0.44);

    this._setParamIfChanged('fire', this.fireGain.gain, targetFire, now, 0.08);
    this._setParamIfChanged('hose', this.hoseGain.gain, targetHose, now, 0.04);
    if (this.waterfallGain) {
      this._setParamIfChanged('waterfall', this.waterfallGain.gain, targetWaterfall, now, 0.12);
    }
    if (this.tornadoRumbleGain) {
      this._setParamIfChanged('tRumble', this.tornadoRumbleGain.gain, targetTRumble, now, 0.14);
    }
    if (this.tornadoHowlGain && this.tornadoHowlFilter) {
      this._setParamIfChanged('tHowl', this.tornadoHowlGain.gain, targetTHowl, now, 0.14);
      if (targetTHowl > 0.002) {
        const howlFreq = 460 + Math.sin(now * 1.9) * 110 + clampedTornado * 180;
        if (Math.abs(howlFreq - this._prev.tFreq) > 6.0) {
          this._prev.tFreq = howlFreq;
          this.tornadoHowlFilter.frequency.setTargetAtTime(howlFreq, now, 0.12);
        }
      }
    }
    if (this.floodGain) {
      this._setParamIfChanged('flood', this.floodGain.gain, targetFlood, now, 0.14);
    }
    if (this.quakeGain) {
      this._setParamIfChanged('quake', this.quakeGain.gain, targetQuake, now, 0.08);
    }

    // Crisp organic wood crackle & ember pops when fire is active
    if (fireLevel > 0.2 && Math.random() < Math.min(0.32, fireLevel * 0.11)) {
      this._triggerCrackle(now);
    }
  }

  _triggerCrackle(now) {
    if (!this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800 + Math.random() * 2800;
    bp.Q.value = 2.4 + Math.random() * 2.2;
    const g = this.ctx.createGain();
    const dur = 0.014 + Math.random() * 0.022;
    g.gain.setValueAtTime(0.08 + Math.random() * 0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(bp).connect(g);
    const panner = this._connectOutput(g, (Math.random() - 0.5) * 1.1);
    const cleanup = panner ? [src, bp, g, panner] : [src, bp, g];
    this._autoCleanup(src, cleanup);
    src.start(now, Math.random() * 3.5, dur + 0.01);
  }

  playSteamHiss(pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSteamTime < 0.18) return;
    this.lastSteamTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2600;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    src.connect(hp).connect(g);
    const panner = this._connectOutput(g, pan);
    this._autoCleanup(src, panner ? [src, hp, g, panner] : [src, hp, g]);
    src.start(now, Math.random() * 3.0, 0.25);
  }

  playGlassShatter(pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastGlassTime < 0.08) return;
    this.lastGlassTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2200;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.26, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    src.connect(hp).connect(g);
    const panner = this._connectOutput(g, pan);
    this._autoCleanup(src, panner ? [src, hp, g, panner] : [src, hp, g]);
    src.start(now, Math.random() * 3.0, 0.47);

    // High crystalline shard pings
    for (let i = 0; i < 3; i++) {
      const osc = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(2400 + Math.random() * 2200, now + i * 0.04);
      og.gain.setValueAtTime(0.045, now + i * 0.04);
      og.gain.exponentialRampToValueAtTime(0.001, now + i * 0.04 + 0.14);
      osc.connect(og);
      const op = this._connectOutput(og, pan + (Math.random() - 0.5) * 0.3);
      this._autoCleanup(osc, op ? [osc, og, op] : [osc, og]);
      osc.start(now + i * 0.04);
      osc.stop(now + i * 0.04 + 0.15);
    }
  }

  playImpactCrunch(pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastImpactTime < 0.05) return;
    this.lastImpactTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 650;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.30, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    src.connect(lp).connect(g);
    const panner = this._connectOutput(g, pan);
    this._autoCleanup(src, panner ? [src, lp, g, panner] : [src, lp, g]);
    src.start(now, Math.random() * 3.0, 0.3);
  }

  playCollapseRumble(pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCollapseTime < 0.22) return;
    this.lastCollapseTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
    src.connect(lp).connect(g);
    const panner = this._connectOutput(g, pan);
    this._autoCleanup(src, panner ? [src, lp, g, panner] : [src, lp, g]);
    src.start(now, Math.random() * 2.5, 1.15);
  }

  playStructuralCreak(pan = 0) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCreakTime < 1.1) return;
    this.lastCreakTime = now;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    const baseFreq = 95 + Math.random() * 55;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.linearRampToValueAtTime(baseFreq * 0.62, now + 0.35);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.075, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(lp).connect(g);
    const panner = this._connectOutput(g, pan);
    this._autoCleanup(osc, panner ? [osc, lp, g, panner] : [osc, lp, g]);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  playBackdraftBoom(pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.55);
    og.gain.setValueAtTime(0.40, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc.connect(og);
    const panner = this._connectOutput(og, pan);
    this._autoCleanup(osc, panner ? [osc, og, panner] : [osc, og]);
    osc.start(now);
    osc.stop(now + 0.62);

    this.playCollapseRumble(pan);
  }

  playExplosion(pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const crackSrc = this.ctx.createBufferSource();
    crackSrc.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100;
    bp.Q.value = 0.6;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.40, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    crackSrc.connect(bp).connect(cg);
    const cp = this._connectOutput(cg, pan);
    this._autoCleanup(crackSrc, cp ? [crackSrc, bp, cg, cp] : [crackSrc, bp, cg]);
    crackSrc.start(now, Math.random() * 3.0, 0.26);

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.72);
    og.gain.setValueAtTime(0.48, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.78);
    osc.connect(og);
    const op = this._connectOutput(og, pan);
    this._autoCleanup(osc, op ? [osc, og, op] : [osc, og]);
    osc.start(now);
    osc.stop(now + 0.8);

    this.playCollapseRumble(pan);
  }

  playDebrisImpact(intensity = 0.5, materialType = 'masonry', pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastImpactTime < 0.065) return;
    this.lastImpactTime = now;

    const clamped = Math.max(0.12, Math.min(1.0, intensity));
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = materialType === 'metal' ? 'bandpass' : 'lowpass';
    filt.frequency.value = materialType === 'metal'
      ? 1450 + Math.random() * 500
      : (materialType === 'wood' ? 520 + Math.random() * 240 : 320 + Math.random() * 220);

    const g = this.ctx.createGain();
    const peak = 0.08 + clamped * 0.22;
    const dur = 0.12 + clamped * 0.22;
    g.gain.setValueAtTime(peak, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filt).connect(g);
    const panner = this._connectOutput(g, pan);
    this._autoCleanup(src, panner ? [src, filt, g, panner] : [src, filt, g]);
    src.start(now, Math.random() * 3.0, dur + 0.02);

    if (materialType === 'masonry' && clamped > 0.35) {
      const thud = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(88 + Math.random() * 25, now);
      thud.frequency.exponentialRampToValueAtTime(32, now + 0.16);
      tg.gain.setValueAtTime(clamped * 0.20, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      thud.connect(tg);
      const tp = this._connectOutput(tg, pan);
      this._autoCleanup(thud, tp ? [thud, tg, tp] : [thud, tg]);
      thud.start(now);
      thud.stop(now + 0.19);
    } else if (materialType === 'metal') {
      const ping = this.ctx.createOscillator();
      const pg = this.ctx.createGain();
      ping.type = 'triangle';
      ping.frequency.setValueAtTime(640 + Math.random() * 480, now);
      ping.frequency.exponentialRampToValueAtTime(320, now + 0.18);
      pg.gain.setValueAtTime(clamped * 0.08, now);
      pg.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      ping.connect(pg);
      const pp = this._connectOutput(pg, pan);
      this._autoCleanup(ping, pp ? [ping, pg, pp] : [ping, pg]);
      ping.start(now);
      ping.stop(now + 0.22);
    }
  }

  playWoodSnap(pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSnapTime < 0.09) return;
    this.lastSnapTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 950 + Math.random() * 400;
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    src.connect(bp).connect(g);
    const panner = this._connectOutput(g, pan);
    this._autoCleanup(src, panner ? [src, bp, g, panner] : [src, bp, g]);
    src.start(now, Math.random() * 3.0, 0.13);
  }

  playCeramicShatter(pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCeramicTime < 0.08) return;
    this.lastCeramicTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1900;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    src.connect(hp).connect(g);
    const panner = this._connectOutput(g, pan);
    this._autoCleanup(src, panner ? [src, hp, g, panner] : [src, hp, g]);
    src.start(now, Math.random() * 3.0, 0.24);
  }

  playTornadoTouchdown(pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(220, now);
    bp.frequency.exponentialRampToValueAtTime(760, now + 0.45);
    bp.frequency.exponentialRampToValueAtTime(260, now + 1.05);
    bp.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.30, now + 0.28);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
    src.connect(bp).connect(g);
    const panner = this._connectOutput(g, pan);
    this._autoCleanup(src, panner ? [src, bp, g, panner] : [src, bp, g]);
    src.start(now, Math.random() * 2.5, 1.15);
  }

  playThunder(intensity = 0.8, pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastThunderTime < 1.2) return;
    this.lastThunderTime = now;

    const clamped = Math.max(0.25, Math.min(1.0, intensity));
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1250;
    bp.Q.value = 0.7;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.26 * clamped, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    crack.connect(bp).connect(cg);
    const cp = this._connectOutput(cg, pan);
    this._autoCleanup(crack, cp ? [crack, bp, cg, cp] : [crack, bp, cg]);
    crack.start(now, Math.random() * 3.0, 0.25);

    const rumble = this.ctx.createBufferSource();
    rumble.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(240, now);
    lp.frequency.exponentialRampToValueAtTime(65, now + 1.65);
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.02, now);
    rg.gain.linearRampToValueAtTime(0.40 * clamped, now + 0.14);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 1.75);
    rumble.connect(lp).connect(rg);
    const rp = this._connectOutput(rg, pan * 0.5);
    this._autoCleanup(rumble, rp ? [rumble, lp, rg, rp] : [rumble, lp, rg]);
    rumble.start(now, Math.random() * 2.0, 1.8);
  }

  playFloodSurge() {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(280, now);
    bp.frequency.exponentialRampToValueAtTime(920, now + 0.55);
    bp.frequency.exponentialRampToValueAtTime(360, now + 1.6);
    bp.Q.value = 0.65;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.34, now + 0.35);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.65);
    src.connect(bp).connect(g);
    this._autoCleanup(src, [src, bp, g]);
    g.connect(this.master);
    src.start(now, Math.random() * 2.0, 1.7);
  }

  playEarthquakeOnset() {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(72, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 1.15);
    og.gain.setValueAtTime(0.02, now);
    og.gain.linearRampToValueAtTime(0.42, now + 0.12);
    og.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
    osc.connect(og).connect(this.master);
    this._autoCleanup(osc, [osc, og]);
    osc.start(now);
    osc.stop(now + 1.25);

    this.playCollapseRumble();
  }

  playMeteorWhistle(pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1650, now);
    bp.frequency.exponentialRampToValueAtTime(380, now + 0.82);
    bp.Q.value = 3.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.02, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.55);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.88);
    src.connect(bp).connect(g);
    const panner = this._connectOutput(g, pan);
    this._autoCleanup(src, panner ? [src, bp, g, panner] : [src, bp, g]);
    src.start(now, Math.random() * 2.5, 0.9);
  }

  playMeteorImpact(pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400, now);
    bp.frequency.exponentialRampToValueAtTime(220, now + 0.45);
    bp.Q.value = 0.55;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.52, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    crack.connect(bp).connect(cg);
    const cp = this._connectOutput(cg, pan);
    this._autoCleanup(crack, cp ? [crack, bp, cg, cp] : [crack, bp, cg]);
    crack.start(now, Math.random() * 2.5, 0.52);

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(20, now + 1.15);
    og.gain.setValueAtTime(0.58, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
    osc.connect(og);
    const op = this._connectOutput(og, pan * 0.5);
    this._autoCleanup(osc, op ? [osc, og, op] : [osc, og]);
    osc.start(now);
    osc.stop(now + 1.3);

    this.playCollapseRumble(pan);
  }

  playWeaponPickup(weaponType = 'flamethrower', pan = 0) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const isWater = weaponType === 'watergun';
    const isHeavy = weaponType === 'rpg' || weaponType === 'sniper_rifle';

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = isWater ? 'triangle' : (isHeavy ? 'square' : 'sawtooth');
    const startFreq = isWater ? 520 : (isHeavy ? 185 : 310);
    const endFreq = isWater ? 880 : (isHeavy ? 360 : 560);
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.11);
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = isWater ? 2400 : 1400;
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(filt).connect(g);
    const p = this._connectOutput(g, pan);
    this._autoCleanup(osc, p ? [osc, filt, g, p] : [osc, filt, g]);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playFlamethrowerWhoosh(pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastFlamerTime < 0.22) return;
    this.lastFlamerTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.exponentialRampToValueAtTime(780, now + 0.12);
    bp.frequency.exponentialRampToValueAtTime(320, now + 0.26);
    bp.Q.value = 0.85;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.02, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    src.connect(bp).connect(g);
    const p = this._connectOutput(g, pan);
    this._autoCleanup(src, p ? [src, bp, g, p] : [src, bp, g]);
    src.start(now, Math.random() * 2.8, 0.30);
  }

  playGunshot(weaponType = 'pistol', pan = 0, distanceScale = 1.0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const minGap = weaponType === 'assault_rifle' ? 0.045 : 0.08;
    if (now - this.lastGunshotTime < minGap) return;
    this.lastGunshotTime = now;

    const dScale = Math.max(0.28, Math.min(1.25, distanceScale));
    const isSniper = weaponType === 'sniper_rifle';
    const isRifle = weaponType === 'assault_rifle';
    const whiteBuf = this._getWhiteNoise();

    // Layer 1: Ultra-crisp supersonic muzzle crack (white noise transient)
    this._playNoiseBurst({
      buffer: whiteBuf,
      startTime: now,
      dur: isSniper ? 0.14 : (isRifle ? 0.065 : 0.075),
      filterType: 'highpass',
      freqStart: isSniper ? 1850 : (isRifle ? 2400 : 2800),
      freqEnd: isSniper ? 720 : 1100,
      Q: 0.85,
      gainPeak: (isSniper ? 0.44 : (isRifle ? 0.28 : 0.30)) * dScale,
      attack: 0.001,
      pan
    });

    // Layer 2: Explosive mid-range gunpowder chamber bark
    this._playNoiseBurst({
      buffer: this.noiseBuffer,
      startTime: now,
      dur: isSniper ? 0.38 : (isRifle ? 0.15 : 0.17),
      filterType: 'bandpass',
      freqStart: isSniper ? 1450 : (isRifle ? 1350 : 1750),
      freqEnd: isSniper ? 220 : 410,
      Q: isSniper ? 0.65 : 1.05,
      gainPeak: (isSniper ? 0.46 : (isRifle ? 0.28 : 0.30)) * dScale,
      attack: 0.0015,
      pan
    });

    // Layer 3: Punchy low-end chest recoil thump
    this._playTone({
      type: isSniper ? 'sawtooth' : 'triangle',
      freqStart: isSniper ? 210 : (isRifle ? 168 : 185),
      freqEnd: isSniper ? 36 : 46,
      startTime: now,
      dur: isSniper ? 0.26 : (isRifle ? 0.10 : 0.11),
      gainPeak: (isSniper ? 0.48 : (isRifle ? 0.26 : 0.24)) * dScale,
      attack: 0.0015,
      pan
    });

    // Layer 4: Mechanical slide/bolt click + sniper canyon echo tail
    if (isSniper) {
      this._playNoiseBurst({
        buffer: this.noiseBuffer,
        startTime: now + 0.075,
        dur: 0.52,
        filterType: 'lowpass',
        freqStart: 780,
        freqEnd: 170,
        Q: 0.7,
        gainPeak: 0.24 * dScale,
        attack: 0.015,
        pan: pan * 0.6
      });
      this._playTone({
        type: 'triangle',
        freqStart: 2200,
        freqEnd: 1100,
        startTime: now + 0.19,
        dur: 0.045,
        gainPeak: 0.09 * dScale,
        attack: 0.002,
        pan
      });
    } else {
      this._playTone({
        type: 'square',
        freqStart: isRifle ? 2900 : 3400,
        freqEnd: 1450,
        startTime: now + 0.032,
        dur: 0.028,
        gainPeak: 0.065 * dScale,
        attack: 0.001,
        pan
      });
    }
  }

  playRocketLaunch(pan = 0, distanceScale = 1.0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dScale = Math.max(0.3, Math.min(1.2, distanceScale));
    // Hollow tube ignition THOOMP
    this._playTone({
      type: 'sawtooth',
      freqStart: 165,
      freqEnd: 42,
      startTime: now,
      dur: 0.28,
      gainPeak: 0.34 * dScale,
      attack: 0.003,
      pan
    });
    // Roaring solid-rocket motor ignition tail
    this._playNoiseBurst({
      buffer: this.noiseBuffer,
      startTime: now,
      dur: 0.52,
      filterType: 'bandpass',
      freqStart: 320,
      freqEnd: 1120,
      Q: 0.85,
      gainPeak: 0.36 * dScale,
      attack: 0.035,
      pan
    });
  }

  playGrenadeThrow(pan = 0, distanceScale = 1.0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dScale = Math.max(0.3, Math.min(1.2, distanceScale));
    this._playTone({
      type: 'triangle',
      freqStart: 3600,
      freqEnd: 2400,
      startTime: now,
      dur: 0.045,
      gainPeak: 0.11 * dScale,
      attack: 0.001,
      pan
    });
    this._playNoiseBurst({
      buffer: this._getWhiteNoise(),
      startTime: now + 0.03,
      dur: 0.16,
      filterType: 'bandpass',
      freqStart: 640,
      freqEnd: 1450,
      Q: 1.2,
      gainPeak: 0.15 * dScale,
      attack: 0.02,
      pan
    });
  }

  playGravityPull(pan = 0, distanceScale = 1.0) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const dScale = Math.max(0.3, Math.min(1.2, distanceScale));
    this._playTone({
      type: 'sine',
      freqStart: 170,
      freqEnd: 490,
      startTime: now,
      dur: 0.24,
      gainPeak: 0.22 * dScale,
      attack: 0.015,
      pan
    });
    this._playTone({
      type: 'triangle',
      freqStart: 520,
      freqEnd: 980,
      startTime: now + 0.02,
      dur: 0.18,
      gainPeak: 0.12 * dScale,
      attack: 0.01,
      pan
    });
  }

  playGravityLaunch(pan = 0, distanceScale = 1.0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dScale = Math.max(0.3, Math.min(1.2, distanceScale));
    this._playTone({
      type: 'sawtooth',
      freqStart: 420,
      freqEnd: 46,
      startTime: now,
      dur: 0.30,
      gainPeak: 0.38 * dScale,
      attack: 0.002,
      pan
    });
    this._playTone({
      type: 'sine',
      freqStart: 150,
      freqEnd: 34,
      startTime: now,
      dur: 0.32,
      gainPeak: 0.36 * dScale,
      attack: 0.002,
      pan
    });
    this._playNoiseBurst({
      buffer: this._getWhiteNoise(),
      startTime: now,
      dur: 0.16,
      filterType: 'bandpass',
      freqStart: 2600,
      freqEnd: 680,
      Q: 1.1,
      gainPeak: 0.26 * dScale,
      attack: 0.001,
      pan
    });
  }

  playGrenadeBounce(pan = 0) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1480 + Math.random() * 240, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.07);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g);
    const p = this._connectOutput(g, pan);
    this._autoCleanup(osc, p ? [osc, g, p] : [osc, g]);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  _getWhiteNoise() {
    return this.whiteNoiseBuffer || this.noiseBuffer;
  }

  _playNoiseBurst({
    buffer,
    startTime,
    dur,
    filterType = 'bandpass',
    freqStart = 1200,
    freqEnd = null,
    Q = 1.0,
    gainPeak = 0.2,
    attack = 0.002,
    pan = 0
  }) {
    if (!buffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = filterType;
    filt.frequency.setValueAtTime(Math.max(20, freqStart), startTime);
    if (freqEnd != null && freqEnd > 20) {
      filt.frequency.exponentialRampToValueAtTime(freqEnd, startTime + dur);
    }
    if (Q != null) filt.Q.value = Q;
    const g = this.ctx.createGain();
    const peak = Math.max(0.002, gainPeak);
    if (attack > 0.003) {
      g.gain.setValueAtTime(0.001, startTime);
      g.gain.linearRampToValueAtTime(peak, startTime + attack);
    } else {
      g.gain.setValueAtTime(peak, startTime);
    }
    g.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
    src.connect(filt).connect(g);
    const p = this._connectOutput(g, pan);
    this._autoCleanup(src, p ? [src, filt, g, p] : [src, filt, g]);
    const bufDur = buffer.duration || 1.0;
    const maxOffset = Math.max(0, bufDur - dur - 0.05);
    src.start(startTime, Math.random() * maxOffset, dur + 0.02);
  }

  _playTone({
    type = 'sine',
    startTime,
    dur,
    freqStart,
    freqEnd = null,
    gainPeak = 0.2,
    attack = 0.002,
    filterFreq = null,
    filterEndFreq = null,
    pan = 0
  }) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), startTime);
    if (freqEnd != null && freqEnd > 20) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, startTime + dur);
    }
    const g = this.ctx.createGain();
    const peak = Math.max(0.002, gainPeak);
    if (attack > 0.003) {
      g.gain.setValueAtTime(0.001, startTime);
      g.gain.linearRampToValueAtTime(peak, startTime + attack);
    } else {
      g.gain.setValueAtTime(peak, startTime);
    }
    g.gain.exponentialRampToValueAtTime(0.001, startTime + dur);

    const nodes = [osc, g];
    if (filterFreq != null) {
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(Math.max(40, filterFreq), startTime);
      if (filterEndFreq != null && filterEndFreq > 40) {
        filt.frequency.exponentialRampToValueAtTime(filterEndFreq, startTime + dur);
      }
      osc.connect(filt).connect(g);
      nodes.push(filt);
    } else {
      osc.connect(g);
    }
    const p = this._connectOutput(g, pan);
    if (p) nodes.push(p);
    this._autoCleanup(osc, nodes);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.02);
  }

  playFistPunch(heavy = false, pan = 0, comboStep = 0, options = {}) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastBlowTime < 0.03) return;
    this.lastBlowTime = now;

    const step = Math.max(0, Math.min(3, Number(comboStep) || 0));
    const isLaunch = Boolean(options?.launch || step >= 3);
    const isHeavy = Boolean(heavy || isLaunch);
    const isPlayer = Boolean(options?.isPlayer);
    const rawScale = isPlayer ? 1.15 : (options?.distanceScale ?? 1.0);
    const presence = Math.max(0.24, Math.min(1.25, rawScale));
    const outPan = isPlayer ? pan * 0.25 : pan;
    const jitter = 0.94 + Math.random() * 0.12;
    const stepPitch = 1 + step * 0.075;

    // 1. Deep punchy chest/body sub-bass thump
    this._playTone({
      type: 'sine',
      startTime: now,
      dur: isLaunch ? 0.22 : (isHeavy ? 0.16 : 0.105),
      freqStart: (isLaunch ? 195 : (isHeavy ? 155 : 178)) * jitter,
      freqEnd: isLaunch ? 28 : (isHeavy ? 34 : 48),
      gainPeak: (isLaunch ? 0.42 : (isHeavy ? 0.34 : 0.24)) * presence,
      pan: outPan
    });

    // 2. Midrange punch body harmonic (ensures punch hits hard on laptop/phone speakers too)
    this._playTone({
      type: 'triangle',
      startTime: now,
      dur: isHeavy ? 0.095 : 0.065,
      freqStart: (isHeavy ? 255 : 295) * stepPitch * jitter,
      freqEnd: 68,
      gainPeak: (isHeavy ? 0.20 : 0.13) * presence,
      pan: outPan
    });

    // 3. Crisp leather/flesh slap crack ("THWACK!")
    this._playNoiseBurst({
      buffer: this._getWhiteNoise(),
      startTime: now,
      dur: isHeavy ? 0.068 : 0.044,
      filterType: 'bandpass',
      freqStart: (isHeavy ? 1700 : 2150) * stepPitch * jitter,
      freqEnd: 680,
      Q: 1.05,
      gainPeak: (isHeavy ? 0.32 : 0.22) * presence,
      pan: outPan
    });

    // 4. Meaty body crunch layer
    this._playNoiseBurst({
      buffer: this.noiseBuffer,
      startTime: now,
      dur: isHeavy ? 0.13 : 0.075,
      filterType: 'bandpass',
      freqStart: (isHeavy ? 720 : 1050) * jitter,
      freqEnd: 320,
      Q: 0.95,
      gainPeak: (isHeavy ? 0.26 : 0.16) * presence,
      pan: outPan
    });

    // 5. Heavy hook / Uppercut secondary snap + kinetic lift ring
    if (isHeavy) {
      this._playNoiseBurst({
        buffer: this._getWhiteNoise(),
        startTime: now + 0.014,
        dur: 0.042,
        filterType: 'highpass',
        freqStart: 2300,
        Q: 0.8,
        gainPeak: (isLaunch ? 0.24 : 0.16) * presence,
        pan: outPan
      });
    }
    if (isLaunch) {
      this._playTone({
        type: 'triangle',
        startTime: now + 0.01,
        dur: 0.18,
        freqStart: 320,
        freqEnd: 640,
        gainPeak: 0.12 * presence,
        filterFreq: 1850,
        pan: outPan
      });
    }
  }

  playMeleeBlow(options = {}) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastBlowTime < 0.03) return;
    this.lastBlowTime = now;

    const kind = options.kind || 'ram';
    const heavy = options.heavy !== false;
    const isPlayer = Boolean(options.isPlayer);
    const intensity = Math.max(0.3, Math.min(1.2, options.intensity ?? (heavy ? 0.95 : 0.65)));
    const distScale = isPlayer ? 1.12 : (options.distanceScale ?? 1.0);
    const scale = Math.max(0.24, Math.min(1.25, intensity * distScale));
    const pan = isPlayer ? (options.pan || 0) * 0.25 : (options.pan || 0);
    const jitter = 0.93 + Math.random() * 0.14;

    // 1. Deep kinetic slam sub-thump
    this._playTone({
      type: 'sine',
      startTime: now,
      dur: heavy ? 0.24 : 0.14,
      freqStart: (kind === 'ram' ? 148 : 132) * jitter,
      freqEnd: heavy ? 26 : 42,
      gainPeak: (heavy ? 0.42 : 0.28) * scale,
      pan
    });

    // 2. Heavy body/armor crunch
    this._playNoiseBurst({
      buffer: this.noiseBuffer,
      startTime: now,
      dur: heavy ? 0.21 : 0.13,
      filterType: 'lowpass',
      freqStart: (kind === 'prop' ? 1150 : 860) * jitter,
      freqEnd: 240,
      gainPeak: (heavy ? 0.36 : 0.24) * scale,
      pan
    });

    // 3. Crisp impact snap transient
    this._playNoiseBurst({
      buffer: this._getWhiteNoise(),
      startTime: now,
      dur: 0.062,
      filterType: 'bandpass',
      freqStart: 1950 * jitter,
      freqEnd: 780,
      Q: 1.15,
      gainPeak: 0.26 * scale,
      pan
    });

    // 4. Mid-punch resonant grit
    this._playTone({
      type: 'sawtooth',
      startTime: now,
      dur: 0.11,
      freqStart: 215 * jitter,
      freqEnd: 62,
      gainPeak: 0.15 * scale,
      filterFreq: 640,
      pan
    });
  }

  playHitConfirm(options = {}) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const weaponType = options.weaponType || 'pistol';
    const isStream = weaponType === 'flamethrower' || weaponType === 'watergun';

    if (isStream) {
      if (now - this.lastStreamHitTime < 0.115) return;
      this.lastStreamHitTime = now;
    } else {
      if (now - this.lastHitConfirmTime < 0.035) return;
      this.lastHitConfirmTime = now;
    }

    const isPlayer = options.isPlayer !== false;
    const heavy = Boolean(options.heavy || weaponType === 'sniper_rifle' || (options.damage ?? 0) >= 45);
    const distScale = options.distanceScale ?? 1.0;
    const scale = isPlayer ? 1.0 : Math.max(0.18, Math.min(0.65, distScale * 0.55));
    const pan = isPlayer ? 0 : (options.pan || 0);
    const jitter = 0.96 + Math.random() * 0.08;

    if (weaponType === 'flamethrower') {
      // Crisp sear/sizzle hit tick
      this._playNoiseBurst({
        buffer: this._getWhiteNoise(),
        startTime: now,
        dur: 0.055,
        filterType: 'bandpass',
        freqStart: 3400 * jitter,
        freqEnd: 1600,
        Q: 1.7,
        gainPeak: 0.13 * scale,
        pan
      });
      this._playTone({
        type: 'triangle',
        startTime: now,
        dur: 0.032,
        freqStart: 940 * jitter,
        freqEnd: 580,
        gainPeak: 0.075 * scale,
        pan
      });
      return;
    }

    if (weaponType === 'watergun') {
      // Pressurized hydro-slap hit tick
      this._playNoiseBurst({
        buffer: this.noiseBuffer,
        startTime: now,
        dur: 0.068,
        filterType: 'bandpass',
        freqStart: 1250 * jitter,
        freqEnd: 500,
        Q: 1.1,
        gainPeak: 0.15 * scale,
        pan
      });
      this._playTone({
        type: 'sine',
        startTime: now,
        dur: 0.048,
        freqStart: 430 * jitter,
        freqEnd: 190,
        gainPeak: 0.095 * scale,
        pan
      });
      return;
    }

    if (heavy) {
      // Heavy impact / Sniper rifle / Explosive splash hit-confirm: visceral crack + resonant double-tick
      this._playNoiseBurst({
        buffer: this._getWhiteNoise(),
        startTime: now,
        dur: 0.072,
        filterType: 'bandpass',
        freqStart: 2650 * jitter,
        freqEnd: 880,
        Q: 0.9,
        gainPeak: 0.30 * scale,
        pan
      });
      this._playTone({
        type: 'sine',
        startTime: now,
        dur: 0.13,
        freqStart: 168 * jitter,
        freqEnd: 42,
        gainPeak: 0.30 * scale,
        pan
      });
      this._playTone({
        type: 'triangle',
        startTime: now,
        dur: 0.038,
        freqStart: 1780 * jitter,
        freqEnd: 1180,
        gainPeak: 0.17 * scale,
        pan
      });
      this._playTone({
        type: 'sine',
        startTime: now + 0.018,
        dur: 0.06,
        freqStart: 2360 * jitter,
        freqEnd: 1760,
        gainPeak: 0.11 * scale,
        pan
      });
      return;
    }

    // Crisp tactile bullet / blow hit-confirm ("THWIP-TICK") + compact body thud
    const comboBoost = 1 + Math.max(0, Math.min(3, Number(options.comboStep) || 0)) * 0.06;
    this._playTone({
      type: 'triangle',
      startTime: now,
      dur: 0.03,
      freqStart: 1520 * jitter * comboBoost,
      freqEnd: 780,
      gainPeak: 0.15 * scale,
      pan
    });
    this._playNoiseBurst({
      buffer: this._getWhiteNoise(),
      startTime: now,
      dur: 0.024,
      filterType: 'highpass',
      freqStart: 2700,
      Q: 0.7,
      gainPeak: 0.14 * scale,
      pan
    });
    this._playTone({
      type: 'sine',
      startTime: now,
      dur: 0.058,
      freqStart: 185 * jitter,
      freqEnd: 62,
      gainPeak: 0.16 * scale,
      pan
    });
  }

  playDamageTaken(options = {}) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastDamageTakenTime < 0.085) return;
    this.lastDamageTakenTime = now;

    const heavy = Boolean(options.heavy || (options.damage ?? 0) >= 30);
    const sev = Math.max(0.45, Math.min(1.25, ((options.damage ?? 12) / 24) + (heavy ? 0.32 : 0)));
    const jitter = 0.94 + Math.random() * 0.12;

    // 1. Muffled chest thud
    this._playTone({
      type: 'sine',
      startTime: now,
      dur: heavy ? 0.17 : 0.12,
      freqStart: 102 * jitter,
      freqEnd: 30,
      gainPeak: 0.28 * sev,
      pan: 0
    });

    // 2. Low-pass armor/fabric impact brush
    this._playNoiseBurst({
      buffer: this.noiseBuffer,
      startTime: now,
      dur: 0.11,
      filterType: 'lowpass',
      freqStart: 560,
      freqEnd: 180,
      gainPeak: 0.22 * sev,
      pan: 0
    });

    // 3. Brief tense mid-low sting
    this._playTone({
      type: 'triangle',
      startTime: now,
      dur: 0.095,
      freqStart: 245 * jitter,
      freqEnd: 148,
      gainPeak: 0.09 * sev,
      filterFreq: 760,
      pan: 0
    });
  }

  playGrappleGrab(pan = 0, distanceScale = 1.0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastGrappleTime < 0.09) return;
    this.lastGrappleTime = now;

    const scale = Math.max(0.25, Math.min(1.1, distanceScale));
    this._playTone({
      type: 'sine',
      startTime: now,
      dur: 0.08,
      freqStart: 140,
      freqEnd: 54,
      gainPeak: 0.22 * scale,
      pan
    });
    this._playNoiseBurst({
      buffer: this.noiseBuffer,
      startTime: now,
      dur: 0.075,
      filterType: 'bandpass',
      freqStart: 880,
      freqEnd: 360,
      Q: 1.0,
      gainPeak: 0.18 * scale,
      pan
    });
  }

  playElimination(options = {}) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const isPlayerKiller = Boolean(options.isPlayerKiller);
    const isPlayerVictim = Boolean(options.isPlayerVictim);
    const isSpectator = Boolean(options.isSpectator);

    // Never rate-limit the player's own kill confirm or own elimination
    if (!isPlayerKiller && !isPlayerVictim) {
      if (now - this.lastKillTime < 0.06) return;
    }
    this.lastKillTime = now;

    const pan = options.pan || 0;
    const distScale = Math.max(0.22, Math.min(1.0, options.distanceScale ?? 1.0));
    const weaponType = options.weaponType || null;

    // A. Human player was eliminated: heavy dramatic KO bass drop + descending power-down chord
    if (isPlayerVictim) {
      this._playTone({
        type: 'sine',
        startTime: now,
        dur: 0.56,
        freqStart: 122,
        freqEnd: 22,
        gainPeak: 0.48,
        pan: 0
      });
      this._playNoiseBurst({
        buffer: this.noiseBuffer,
        startTime: now,
        dur: 0.42,
        filterType: 'lowpass',
        freqStart: 1250,
        freqEnd: 170,
        gainPeak: 0.34,
        pan: 0
      });
      this._playTone({
        type: 'triangle',
        startTime: now + 0.015,
        dur: 0.52,
        freqStart: 392,
        freqEnd: 185,
        gainPeak: 0.16,
        filterFreq: 1150,
        filterEndFreq: 260,
        pan: -0.15
      });
      this._playTone({
        type: 'triangle',
        startTime: now + 0.045,
        dur: 0.52,
        freqStart: 311.13,
        freqEnd: 138.59,
        gainPeak: 0.14,
        filterFreq: 950,
        filterEndFreq: 220,
        pan: 0.15
      });
      return;
    }

    // B. Satisfying Elimination Confirm (player scored the KO, or spectator mode)
    if (isPlayerKiller || isSpectator) {
      const presence = isPlayerKiller ? 1.0 : Math.max(0.45, Math.min(0.86, 0.82 * distScale));
      const outPan = isPlayerKiller ? 0 : pan * 0.65;
      const streak = Math.max(1, Math.min(6, Math.floor(options.streak) || 1));
      const roots = [587.33, 659.25, 783.99, 880.0, 987.77, 1174.66]; // D5, E5, G5, A5, B5, D6
      const rootFreq = roots[streak - 1];
      const fifthFreq = rootFreq * 1.498;
      const octFreq = rootFreq * 2.0;

      // 1. Decisive finishing blow crunch & deep KO sub-drop
      this._playTone({
        type: 'sine',
        startTime: now,
        dur: 0.32,
        freqStart: 158,
        freqEnd: 29,
        gainPeak: 0.46 * presence,
        pan: outPan
      });
      this._playNoiseBurst({
        buffer: this._getWhiteNoise(),
        startTime: now,
        dur: 0.09,
        filterType: 'bandpass',
        freqStart: 2250,
        freqEnd: 680,
        Q: 0.85,
        gainPeak: 0.30 * presence,
        pan: outPan
      });
      this._playNoiseBurst({
        buffer: this.noiseBuffer,
        startTime: now,
        dur: 0.18,
        filterType: 'lowpass',
        freqStart: 540,
        freqEnd: 160,
        gainPeak: 0.24 * presence,
        pan: outPan
      });

      // 2. Signature crystalline elimination chime (ascending perfect fifth with bell overtone)
      this._playTone({
        type: 'triangle',
        startTime: now + 0.008,
        dur: 0.25,
        freqStart: rootFreq,
        freqEnd: rootFreq * 0.996,
        gainPeak: 0.20 * presence,
        pan: outPan
      });
      this._playTone({
        type: 'sine',
        startTime: now + 0.008,
        dur: 0.18,
        freqStart: rootFreq * 2.0,
        gainPeak: 0.085 * presence,
        pan: outPan
      });

      this._playTone({
        type: 'sine',
        startTime: now + 0.072,
        dur: 0.44,
        freqStart: fifthFreq,
        freqEnd: fifthFreq * 0.998,
        gainPeak: 0.22 * presence,
        pan: outPan
      });
      this._playTone({
        type: 'sine',
        startTime: now + 0.072,
        dur: 0.32,
        freqStart: fifthFreq * 2.0,
        gainPeak: 0.08 * presence,
        pan: outPan
      });

      // 3. Streak escalation sparkle (2x+ adds octave shimmer, 3x+ adds radiant upper harmonic)
      if (streak >= 2) {
        this._playTone({
          type: 'sine',
          startTime: now + 0.145,
          dur: 0.48,
          freqStart: octFreq,
          gainPeak: (streak >= 3 ? 0.17 : 0.11) * presence,
          pan: outPan
        });
      }
      if (streak >= 3) {
        this._playTone({
          type: 'triangle',
          startTime: now + 0.21,
          dur: 0.45,
          freqStart: octFreq * 1.25,
          gainPeak: 0.10 * presence,
          filterFreq: 4200,
          pan: outPan
        });
      }

      // 4. Heavy/Melee/Sniper/Explosive KO resonant anvil-punch body ring
      if (
        weaponType === 'fists' ||
        weaponType === 'sniper_rifle' ||
        weaponType === 'rpg' ||
        weaponType === 'grenade'
      ) {
        this._playTone({
          type: 'triangle',
          startTime: now + 0.012,
          dur: 0.28,
          freqStart: rootFreq * 0.5,
          freqEnd: rootFreq * 0.48,
          gainPeak: 0.13 * presence,
          filterFreq: 1600,
          pan: outPan
        });
      }

      // 5. Airy crystalline shimmer tail
      this._playNoiseBurst({
        buffer: this._getWhiteNoise(),
        startTime: now + 0.015,
        dur: 0.24,
        filterType: 'bandpass',
        freqStart: 4200,
        freqEnd: 1900,
        Q: 2.0,
        gainPeak: 0.065 * presence,
        pan: outPan
      });
      return;
    }

    // C. Distant AI-vs-AI elimination while human player is actively fighting
    const scale = Math.max(0.16, Math.min(0.50, distScale * 0.46));
    this._playTone({
      type: 'sine',
      startTime: now,
      dur: 0.19,
      freqStart: 128,
      freqEnd: 36,
      gainPeak: 0.24 * scale,
      pan
    });
    this._playTone({
      type: 'sine',
      startTime: now + 0.02,
      dur: 0.24,
      freqStart: 660,
      gainPeak: 0.10 * scale,
      pan
    });
  }

  playMatchVictory(isPlayerWinner = false) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const boost = isPlayerWinner ? 1.05 : 0.85;

    // Celebratory bass boom
    this._playTone({
      type: 'sine',
      startTime: now,
      dur: 0.62,
      freqStart: 120,
      freqEnd: 30,
      gainPeak: 0.40 * boost,
      pan: 0
    });

    // Bright ascending major-triad fanfare arpeggio (C5 -> E5 -> G5 -> C6)
    const notes = [523.25, 659.25, 783.99, 1046.5];
    for (let i = 0; i < notes.length; i++) {
      const t = now + i * 0.085;
      const isTop = i === notes.length - 1;
      const dur = isTop ? 0.85 : 0.42;
      const freq = notes[i];
      this._playTone({
        type: 'triangle',
        startTime: t,
        dur,
        freqStart: freq,
        gainPeak: (isTop ? 0.22 : 0.16) * boost,
        filterFreq: 3600,
        pan: (i - 1.5) * 0.16
      });
      this._playTone({
        type: 'sine',
        startTime: t,
        dur: dur * 0.85,
        freqStart: freq * 2.0,
        gainPeak: (isTop ? 0.10 : 0.06) * boost,
        pan: (i - 1.5) * 0.16
      });
    }
  }
}
