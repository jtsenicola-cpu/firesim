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
    this.noiseBuffer = null;
    this.lastSteamTime = 0;
    this.lastCreakTime = 0;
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
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted && this.ctx) {
      if (this.fireGain) this.fireGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      if (this.hoseGain) this.hoseGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      if (this.waterfallGain) this.waterfallGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
    return this.muted;
  }

  update(fireLevel, isSpraying, waterfallFlow = 0) {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;
    const targetFire = this.muted ? 0 : Math.min(0.28, fireLevel * 0.09);
    const targetHose = this.muted || !isSpraying ? 0 : 0.16;
    const targetWaterfall = this.muted ? 0 : Math.min(0.20, waterfallFlow * 0.25);
    this.fireGain.gain.setTargetAtTime(targetFire, now, 0.08);
    this.hoseGain.gain.setTargetAtTime(targetHose, now, 0.04);
    if (this.waterfallGain) {
      this.waterfallGain.gain.setTargetAtTime(targetWaterfall, now, 0.12);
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
}
