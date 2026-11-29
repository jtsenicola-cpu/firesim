/**
 * Zero-asset procedural Web Audio synthesizer for Firesim:
 * - Continuous fire roar & crackle scaled by active fire intensity
 * - Water hose spray & steam hiss
 * - Thermal glass shatter burst
 */
export class FireAudioEngine {
  constructor() {
    this.ctx = null;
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

    // 2-second looping pink/brownish noise buffer
    const sampleRate = this.ctx.sampleRate;
    const len = sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.04 * white) / 1.04;
      lastOut = data[i];
      data[i] *= 3.2;
    }

    // Fire roar loop (lowpass filtered noise)
    const fireSrc = this.ctx.createBufferSource();
    fireSrc.buffer = this.noiseBuffer;
    fireSrc.loop = true;
    const fireFilter = this.ctx.createBiquadFilter();
    fireFilter.type = 'lowpass';
    fireFilter.frequency.value = 340;
    this.fireGain = this.ctx.createGain();
    this.fireGain.gain.value = 0;
    fireSrc.connect(fireFilter).connect(this.fireGain).connect(this.ctx.destination);
    fireSrc.start();

    // Water hose loop (bandpass filtered noise)
    const hoseSrc = this.ctx.createBufferSource();
    hoseSrc.buffer = this.noiseBuffer;
    hoseSrc.loop = true;
    const hoseFilter = this.ctx.createBiquadFilter();
    hoseFilter.type = 'bandpass';
    hoseFilter.frequency.value = 1400;
    hoseFilter.Q.value = 0.7;
    this.hoseGain = this.ctx.createGain();
    this.hoseGain.gain.value = 0;
    hoseSrc.connect(hoseFilter).connect(this.hoseGain).connect(this.ctx.destination);
    hoseSrc.start();

    // Waterfall / cascade loop (broadband rushing water filtered around 780Hz)
    const wfSrc = this.ctx.createBufferSource();
    wfSrc.buffer = this.noiseBuffer;
    wfSrc.loop = true;
    const wfFilter = this.ctx.createBiquadFilter();
    wfFilter.type = 'bandpass';
    wfFilter.frequency.value = 780;
    wfFilter.Q.value = 0.55;
    this.waterfallGain = this.ctx.createGain();
    this.waterfallGain.gain.value = 0;
    wfSrc.connect(wfFilter).connect(this.waterfallGain).connect(this.ctx.destination);
    wfSrc.start();

    // Tornado freight-train sub-bass roar loop
    const tRumbleSrc = this.ctx.createBufferSource();
    tRumbleSrc.buffer = this.noiseBuffer;
    tRumbleSrc.loop = true;
    const tRumbleFilter = this.ctx.createBiquadFilter();
    tRumbleFilter.type = 'lowpass';
    tRumbleFilter.frequency.value = 175;
    this.tornadoRumbleGain = this.ctx.createGain();
    this.tornadoRumbleGain.gain.value = 0;
    tRumbleSrc.connect(tRumbleFilter).connect(this.tornadoRumbleGain).connect(this.ctx.destination);
    tRumbleSrc.start();

    // Tornado high-velocity howling wind vortex loop
    const tHowlSrc = this.ctx.createBufferSource();
    tHowlSrc.buffer = this.noiseBuffer;
    tHowlSrc.loop = true;
    this.tornadoHowlFilter = this.ctx.createBiquadFilter();
    this.tornadoHowlFilter.type = 'bandpass';
    this.tornadoHowlFilter.frequency.value = 540;
    this.tornadoHowlFilter.Q.value = 2.4;
    this.tornadoHowlGain = this.ctx.createGain();
    this.tornadoHowlGain.gain.value = 0;
    tHowlSrc.connect(this.tornadoHowlFilter).connect(this.tornadoHowlGain).connect(this.ctx.destination);
    tHowlSrc.start();

    // Flash flood rushing torrent loop
    const floodSrc = this.ctx.createBufferSource();
    floodSrc.buffer = this.noiseBuffer;
    floodSrc.loop = true;
    const floodFilter = this.ctx.createBiquadFilter();
    floodFilter.type = 'bandpass';
    floodFilter.frequency.value = 430;
    floodFilter.Q.value = 0.48;
    this.floodGain = this.ctx.createGain();
    this.floodGain.gain.value = 0;
    floodSrc.connect(floodFilter).connect(this.floodGain).connect(this.ctx.destination);
    floodSrc.start();

    // Earthquake tectonic sub-bass rumble loop
    const quakeSrc = this.ctx.createBufferSource();
    quakeSrc.buffer = this.noiseBuffer;
    quakeSrc.loop = true;
    const quakeFilter = this.ctx.createBiquadFilter();
    quakeFilter.type = 'lowpass';
    quakeFilter.frequency.value = 95;
    this.quakeGain = this.ctx.createGain();
    this.quakeGain.gain.value = 0;
    quakeSrc.connect(quakeFilter).connect(this.quakeGain).connect(this.ctx.destination);
    quakeSrc.start();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted && this.ctx) {
      if (this.fireGain) this.fireGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      if (this.hoseGain) this.hoseGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      if (this.waterfallGain) this.waterfallGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      if (this.tornadoRumbleGain) this.tornadoRumbleGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      if (this.tornadoHowlGain) this.tornadoHowlGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      if (this.floodGain) this.floodGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      if (this.quakeGain) this.quakeGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
    return this.muted;
  }

  update(fireLevel, isSpraying, waterfallFlow = 0, tornadoLevel = 0, floodLevel = 0, quakeLevel = 0) {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;
    const targetFire = this.muted ? 0 : Math.min(0.28, fireLevel * 0.09);
    const targetHose = this.muted || !isSpraying ? 0 : 0.16;
    const targetWaterfall = this.muted ? 0 : Math.min(0.20, waterfallFlow * 0.25);
    const clampedTornado = Math.max(0, Math.min(1.5, tornadoLevel));
    const targetTRumble = this.muted ? 0 : Math.min(0.42, clampedTornado * 0.34);
    const targetTHowl = this.muted ? 0 : Math.min(0.18, clampedTornado * 0.14);
    const targetFlood = this.muted ? 0 : Math.min(0.36, Math.max(0, floodLevel) * 0.32);
    const targetQuake = this.muted ? 0 : Math.min(0.48, Math.max(0, quakeLevel) * 0.44);
    this.fireGain.gain.setTargetAtTime(targetFire, now, 0.08);
    this.hoseGain.gain.setTargetAtTime(targetHose, now, 0.04);
    if (this.waterfallGain) {
      this.waterfallGain.gain.setTargetAtTime(targetWaterfall, now, 0.12);
    }
    if (this.tornadoRumbleGain) {
      this.tornadoRumbleGain.gain.setTargetAtTime(targetTRumble, now, 0.14);
    }
    if (this.tornadoHowlGain && this.tornadoHowlFilter) {
      this.tornadoHowlGain.gain.setTargetAtTime(targetTHowl, now, 0.14);
      const howlFreq = 460 + Math.sin(now * 1.9) * 110 + clampedTornado * 180;
      this.tornadoHowlFilter.frequency.setTargetAtTime(howlFreq, now, 0.12);
    }
    if (this.floodGain) {
      this.floodGain.gain.setTargetAtTime(targetFlood, now, 0.14);
    }
    if (this.quakeGain) {
      this.quakeGain.gain.setTargetAtTime(targetQuake, now, 0.08);
    }

    // Random wood crackle pops when fire is active
    if (!this.muted && fireLevel > 0.2 && Math.random() < Math.min(0.35, fireLevel * 0.12)) {
      this._triggerCrackle(now);
    }
  }

  _triggerCrackle(now) {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160 + Math.random() * 520, now);
    osc.frequency.exponentialRampToValueAtTime(50, now + 0.035);
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  playSteamHiss() {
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
    src.connect(hp).connect(g).connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.24);
  }

  playGlassShatter() {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2200;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    src.connect(hp).connect(g).connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.46);

    // High crystalline shard pings
    for (let i = 0; i < 3; i++) {
      const osc = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(2400 + Math.random() * 2200, now + i * 0.04);
      og.gain.setValueAtTime(0.05, now + i * 0.04);
      og.gain.exponentialRampToValueAtTime(0.001, now + i * 0.04 + 0.14);
      osc.connect(og).connect(this.ctx.destination);
      osc.start(now + i * 0.04);
      osc.stop(now + i * 0.04 + 0.15);
    }
  }

  playImpactCrunch() {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 650;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    src.connect(lp).connect(g).connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.3);
  }

  playCollapseRumble() {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
    src.connect(lp).connect(g).connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 1.15);
  }

  playStructuralCreak() {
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
    osc.connect(lp).connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  playBackdraftBoom() {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.55);
    og.gain.setValueAtTime(0.42, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc.connect(og).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.62);

    this.playCollapseRumble();
  }

  playExplosion() {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Sharp initial blast crack
    const crackSrc = this.ctx.createBufferSource();
    crackSrc.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100;
    bp.Q.value = 0.6;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.42, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    crackSrc.connect(bp).connect(cg).connect(this.ctx.destination);
    crackSrc.start(now);
    crackSrc.stop(now + 0.26);

    // Deep sub-bass BLEVE shockwave thump
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.72);
    og.gain.setValueAtTime(0.5, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.78);
    osc.connect(og).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.8);

    this.playCollapseRumble();
  }

  playDebrisImpact(intensity = 0.5, materialType = 'masonry') {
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
    const peak = 0.08 + clamped * 0.24;
    const dur = 0.12 + clamped * 0.22;
    g.gain.setValueAtTime(peak, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filt).connect(g).connect(this.ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.02);

    if (materialType === 'masonry' && clamped > 0.35) {
      const thud = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(88 + Math.random() * 25, now);
      thud.frequency.exponentialRampToValueAtTime(32, now + 0.16);
      tg.gain.setValueAtTime(clamped * 0.22, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      thud.connect(tg).connect(this.ctx.destination);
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
      ping.connect(pg).connect(this.ctx.destination);
      ping.start(now);
      ping.stop(now + 0.22);
    }
  }

  playWoodSnap() {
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
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    src.connect(bp).connect(g).connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.13);
  }

  playCeramicShatter() {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1900;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    src.connect(hp).connect(g).connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.24);
  }

  playTornadoTouchdown() {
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
    g.gain.linearRampToValueAtTime(0.32, now + 0.28);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
    src.connect(bp).connect(g).connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 1.15);
  }

  playThunder(intensity = 0.8) {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastThunderTime < 1.2) return;
    this.lastThunderTime = now;

    const clamped = Math.max(0.25, Math.min(1.0, intensity));
    // Initial lightning crack
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1250;
    bp.Q.value = 0.7;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.28 * clamped, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    crack.connect(bp).connect(cg).connect(this.ctx.destination);
    crack.start(now);
    crack.stop(now + 0.25);

    // Rolling low-frequency thunderclap
    const rumble = this.ctx.createBufferSource();
    rumble.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(240, now);
    lp.frequency.exponentialRampToValueAtTime(65, now + 1.65);
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.02, now);
    rg.gain.linearRampToValueAtTime(0.42 * clamped, now + 0.14);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 1.75);
    rumble.connect(lp).connect(rg).connect(this.ctx.destination);
    rumble.start(now);
    rumble.stop(now + 1.8);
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
    g.gain.linearRampToValueAtTime(0.36, now + 0.35);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.65);
    src.connect(bp).connect(g).connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 1.7);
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
    og.gain.linearRampToValueAtTime(0.45, now + 0.12);
    og.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
    osc.connect(og).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 1.25);

    this.playCollapseRumble();
  }

  playMeteorWhistle() {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Supersonic atmospheric entry whistle + plasma roar
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1650, now);
    bp.frequency.exponentialRampToValueAtTime(380, now + 0.82);
    bp.Q.value = 3.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.02, now);
    g.gain.linearRampToValueAtTime(0.26, now + 0.55);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.88);
    src.connect(bp).connect(g).connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.9);
  }

  playMeteorImpact() {
    if (!this.initialized || !this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Massive bolide shockwave crack
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400, now);
    bp.frequency.exponentialRampToValueAtTime(220, now + 0.45);
    bp.Q.value = 0.55;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.55, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    crack.connect(bp).connect(cg).connect(this.ctx.destination);
    crack.start(now);
    crack.stop(now + 0.52);

    // Earth-shattering sub-bass impact drop
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(20, now + 1.15);
    og.gain.setValueAtTime(0.6, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
    osc.connect(og).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 1.3);

    this.playCollapseRumble();
  }
}
