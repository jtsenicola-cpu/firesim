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

  playGunshot(weaponType = 'pistol', pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const minGap = weaponType === 'assault_rifle' ? 0.05 : 0.09;
    if (now - this.lastGunshotTime < minGap) return;
    this.lastGunshotTime = now;

    const isSniper = weaponType === 'sniper_rifle';
    const isRifle = weaponType === 'assault_rifle';
    const dur = isSniper ? 0.36 : (isRifle ? 0.14 : 0.16);

    // Filtered noise crack
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isSniper ? 1650 : (isRifle ? 1200 : 1900), now);
    bp.frequency.exponentialRampToValueAtTime(isSniper ? 260 : 480, now + dur);
    bp.Q.value = isSniper ? 0.7 : 1.1;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isSniper ? 0.34 : (isRifle ? 0.18 : 0.2), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(bp).connect(g);
    const p = this._connectOutput(g, pan);
    this._autoCleanup(src, p ? [src, bp, g, p] : [src, bp, g]);
    src.start(now, Math.random() * 2.5, dur + 0.02);

    // Low punchy chamber thump
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isSniper ? 180 : 145, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + (isSniper ? 0.22 : 0.09));
    og.gain.setValueAtTime(isSniper ? 0.32 : 0.14, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + (isSniper ? 0.24 : 0.1));
    osc.connect(og);
    const op = this._connectOutput(og, pan);
    this._autoCleanup(osc, op ? [osc, og, op] : [osc, og]);
    osc.start(now);
    osc.stop(now + (isSniper ? 0.25 : 0.11));
  }

  playRocketLaunch(pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(280, now);
    bp.frequency.exponentialRampToValueAtTime(980, now + 0.14);
    bp.frequency.exponentialRampToValueAtTime(240, now + 0.44);
    bp.Q.value = 0.9;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.04, now);
    g.gain.linearRampToValueAtTime(0.28, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    src.connect(bp).connect(g);
    const p = this._connectOutput(g, pan);
    this._autoCleanup(src, p ? [src, bp, g, p] : [src, bp, g]);
    src.start(now, Math.random() * 2.2, 0.48);

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.24);
    og.gain.setValueAtTime(0.22, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(og);
    const op = this._connectOutput(og, pan);
    this._autoCleanup(osc, op ? [osc, og, op] : [osc, og]);
    osc.start(now);
    osc.stop(now + 0.28);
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

  playFistPunch(heavy = false, pan = 0) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Punchy leather-glove thump
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(heavy ? 135 : 175, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 36 : 52, now + (heavy ? 0.14 : 0.09));
    og.gain.setValueAtTime(heavy ? 0.28 : 0.18, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.15 : 0.10));
    osc.connect(og);
    const op = this._connectOutput(og, pan);
    this._autoCleanup(osc, op ? [osc, og, op] : [osc, og]);
    osc.start(now);
    osc.stop(now + (heavy ? 0.16 : 0.11));

    // Short flesh/armor snap noise burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(heavy ? 950 : 1400, now);
    bp.Q.value = 1.2;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(heavy ? 0.2 : 0.12, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.10 : 0.06));
    src.connect(bp).connect(ng);
    const np = this._connectOutput(ng, pan);
    this._autoCleanup(src, np ? [src, bp, ng, np] : [src, bp, ng]);
    src.start(now, Math.random() * 2.5, heavy ? 0.11 : 0.07);
  }
}
