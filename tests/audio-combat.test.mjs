import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FireAudioEngine } from '../engine/audio.js';
import {
  WEAPON_TYPES,
  createDeathmatchState,
  joinDeathmatchAsFighter,
  setDeathmatchPlayerInput,
  stepDeathmatch
} from '../deathmatch.js';

function createMockAudioParam(initial = 0) {
  const events = [];
  return {
    value: initial,
    events,
    setValueAtTime(v, t) {
      assert.ok(Number.isFinite(v) && Number.isFinite(t), `Invalid setValueAtTime(${v}, ${t})`);
      this.value = v;
      events.push({ op: 'set', v, t });
    },
    linearRampToValueAtTime(v, t) {
      assert.ok(Number.isFinite(v) && Number.isFinite(t), `Invalid linearRamp(${v}, ${t})`);
      events.push({ op: 'linear', v, t });
    },
    exponentialRampToValueAtTime(v, t) {
      assert.ok(Number.isFinite(v) && v > 0 && Number.isFinite(t), `Invalid exponentialRamp(${v}, ${t})`);
      events.push({ op: 'exp', v, t });
    },
    setTargetAtTime(v, t, tau) {
      assert.ok(Number.isFinite(v) && Number.isFinite(t) && Number.isFinite(tau), `Invalid setTarget(${v}, ${t}, ${tau})`);
      this.value = v;
      events.push({ op: 'target', v, t, tau });
    }
  };
}

function createMockAudioContext() {
  const createdNodes = [];
  const startedSources = [];
  const panners = [];
  const oscillators = [];
  const bufferSources = [];

  function makeNode(kind, extra = {}) {
    const node = {
      kind,
      connectedTo: [],
      disconnected: false,
      connect(dest) {
        this.connectedTo.push(dest);
        return dest;
      },
      disconnect() {
        this.disconnected = true;
      },
      ...extra
    };
    createdNodes.push(node);
    return node;
  }

  const ctx = {
    currentTime: 10.0,
    sampleRate: 44100,
    state: 'running',
    destination: makeNode('destination'),
    resume() { this.state = 'running'; },
    createDynamicsCompressor() {
      return makeNode('compressor', {
        threshold: createMockAudioParam(-10),
        knee: createMockAudioParam(12),
        ratio: createMockAudioParam(8),
        attack: createMockAudioParam(0.004),
        release: createMockAudioParam(0.14)
      });
    },
    createBuffer(channels, length, sampleRate) {
      const channelData = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData(ch) { return channelData[ch]; }
      };
    },
    createBufferSource() {
      const src = makeNode('bufferSource', {
        buffer: null,
        loop: false,
        onended: null,
        startedArgs: null,
        start(...args) {
          this.startedArgs = args;
          startedSources.push(this);
        }
      });
      bufferSources.push(src);
      return src;
    },
    createOscillator() {
      const osc = makeNode('oscillator', {
        type: 'sine',
        frequency: createMockAudioParam(440),
        onended: null,
        startTime: null,
        stopTime: null,
        start(t = 0) {
          this.startTime = t;
          startedSources.push(this);
        },
        stop(t = 0) {
          this.stopTime = t;
          assert.ok(t > this.startTime, `Oscillator stop (${t}) must be after start (${this.startTime})`);
        }
      });
      oscillators.push(osc);
      return osc;
    },
    createBiquadFilter() {
      return makeNode('biquad', {
        type: 'lowpass',
        frequency: createMockAudioParam(1000),
        Q: createMockAudioParam(1)
      });
    },
    createGain() {
      return makeNode('gain', {
        gain: createMockAudioParam(1)
      });
    },
    createStereoPanner() {
      const p = makeNode('panner', { pan: createMockAudioParam(0) });
      panners.push(p);
      return p;
    },
    _stats: { createdNodes, startedSources, panners, oscillators, bufferSources }
  };
  return ctx;
}

function createUnlockedEngine() {
  const mockCtx = createMockAudioContext();
  const prevWindow = globalThis.window;
  globalThis.window = { AudioContext: function MockAudioContext() { return mockCtx; } };
  const engine = new FireAudioEngine();
  try {
    engine.unlock();
  } finally {
    globalThis.window = prevWindow;
  }
  // Reset counters after ambient loop setup so assertions inspect only triggered SFX
  mockCtx._stats.createdNodes.length = 0;
  mockCtx._stats.startedSources.length = 0;
  mockCtx._stats.panners.length = 0;
  mockCtx._stats.oscillators.length = 0;
  mockCtx._stats.bufferSources.length = 0;
  return { engine, ctx: mockCtx };
}

test('FireAudioEngine synthesizes layered fist combos, heavy melee blows, hit confirms, and cleans up nodes', () => {
  const { engine, ctx } = createUnlockedEngine();
  assert.ok(engine.noiseBuffer, 'Pink/brown noise buffer should be initialized');
  assert.ok(engine.whiteNoiseBuffer, 'White noise buffer should be initialized for crisp hit transients');

  // 1. Light jab vs Uppercut launcher
  engine.playFistPunch(false, 0.2, 0, { isPlayer: true });
  const jabOscCount = ctx._stats.oscillators.length;
  const jabBufCount = ctx._stats.bufferSources.length;
  assert.ok(jabOscCount >= 2, 'Jab should layer sub-thump + midrange punch oscillators');
  assert.ok(jabBufCount >= 2, 'Jab should layer crisp slap + meaty crunch noise bursts');

  ctx.currentTime += 0.1;
  engine.playFistPunch(true, 0.2, 3, { launch: true, isPlayer: true });
  const uppercutOscCount = ctx._stats.oscillators.length - jabOscCount;
  const uppercutBufCount = ctx._stats.bufferSources.length - jabBufCount;
  assert.ok(uppercutOscCount > jabOscCount, 'Uppercut launcher should add kinetic lift tone layer');
  assert.ok(uppercutBufCount > jabBufCount, 'Uppercut launcher should add secondary heavy snap layer');

  // 2. Heavy melee blow (Shoulder Ram)
  ctx.currentTime += 0.1;
  const beforeBlow = ctx._stats.startedSources.length;
  engine.playMeleeBlow({ kind: 'ram', heavy: true, pan: -0.4, isPlayer: false, distanceScale: 0.9 });
  assert.ok(ctx._stats.startedSources.length - beforeBlow >= 4, 'Shoulder Ram blow should synthesize 4 layered impact voices');

  // 3. Hit confirms: rifle bullet, sniper heavy, flamethrower stream, watergun stream
  ctx.currentTime += 0.1;
  const beforeShotHit = ctx._stats.startedSources.length;
  engine.playHitConfirm({ weaponType: 'assault_rifle', damage: 12.5, isPlayer: true, pan: 0.6 });
  assert.ok(ctx._stats.startedSources.length - beforeShotHit >= 3, 'Bullet hit-confirm should layer tick, click, and body thud');
  // Player hit-confirm must stay centered (pan 0 -> no StereoPanner created for that call)
  const pannersAfterPlayerHit = ctx._stats.panners.length;
  ctx.currentTime += 0.1;
  engine.playHitConfirm({ weaponType: 'sniper_rifle', heavy: true, damage: 68, isPlayer: true, pan: 0.7 });
  assert.equal(ctx._stats.panners.length, pannersAfterPlayerHit, 'Player hit-confirm should stay centered (no stereo panner)');

  // Stream hit confirms use separate rate limiter and synthesize distinct audio
  const beforeStream = ctx._stats.startedSources.length;
  engine.playHitConfirm({ weaponType: 'flamethrower', isPlayer: true });
  assert.ok(ctx._stats.startedSources.length > beforeStream, 'Flamethrower hit-confirm should trigger immediately');
  const afterFlame = ctx._stats.startedSources.length;
  // Immediate second call within 0.115s should be rate-limited
  engine.playHitConfirm({ weaponType: 'watergun', isPlayer: true });
  assert.equal(ctx._stats.startedSources.length, afterFlame, 'Stream hit-confirm should rate-limit rapid ticks');
  ctx.currentTime += 0.15;
  engine.playHitConfirm({ weaponType: 'watergun', isPlayer: true });
  assert.ok(ctx._stats.startedSources.length > afterFlame, 'Watergun hit-confirm should trigger after rate-limit window');

  // 4. Incoming damage & grapple grab
  const beforeDmg = ctx._stats.startedSources.length;
  engine.playDamageTaken({ heavy: true, damage: 35, weaponType: 'sniper_rifle' });
  assert.ok(ctx._stats.startedSources.length - beforeDmg >= 3, 'Damage taken should synthesize multi-layer thud + brush + sting');
  const beforeGrapple = ctx._stats.startedSources.length;
  engine.playGrappleGrab(0.3, 0.8);
  assert.ok(ctx._stats.startedSources.length - beforeGrapple >= 2, 'Grapple grab should synthesize clinch impact');

  // 5. Triggering onended on every started source disconnects all created audio nodes (zero leaks)
  for (const src of ctx._stats.startedSources) {
    assert.equal(typeof src.onended, 'function', 'Every one-shot source must register onended cleanup');
    src.onended();
  }
  const leaked = ctx._stats.createdNodes.filter((n) => !n.disconnected);
  assert.equal(leaked.length, 0, `Expected 0 leaked audio nodes, found ${leaked.length}`);
});

test('FireAudioEngine synthesizes satisfying elimination confirms with streak escalation, player KO downfall, and victory fanfare', () => {
  const { engine, ctx } = createUnlockedEngine();

  // 1. Player elimination confirm (streak 1 vs streak 3)
  engine.playElimination({ isPlayerKiller: true, streak: 1, weaponType: 'pistol' });
  const s1Oscs = ctx._stats.oscillators.slice();
  assert.ok(s1Oscs.length >= 5, 'Elimination confirm should layer sub-drop + harmonic double-chime');
  const s1ChimeFreq = s1Oscs[1].frequency.events[0].v;

  // Player kill confirm is NEVER dropped by rate limit even at identical timestamp
  const beforeStreak3 = ctx._stats.oscillators.length;
  engine.playElimination({ isPlayerKiller: true, streak: 3, weaponType: 'fists' });
  const s3Oscs = ctx._stats.oscillators.slice(beforeStreak3);
  assert.ok(s3Oscs.length > s1Oscs.length, '3x streak melee KO should add streak sparkle notes and melee body ring');
  const s3ChimeFreq = s3Oscs[1].frequency.events[0].v;
  assert.ok(s3ChimeFreq > s1ChimeFreq, `Streak 3 chime pitch (${s3ChimeFreq}Hz) should escalate above streak 1 (${s1ChimeFreq}Hz)`);

  // 2. Player victim elimination downfall (distinct descending tones, never rate-limited)
  const beforeVictim = ctx._stats.oscillators.length;
  engine.playElimination({ isPlayerVictim: true, weaponType: 'rpg' });
  const victimOscs = ctx._stats.oscillators.slice(beforeVictim);
  assert.equal(victimOscs.length, 3, 'Player eliminated should play sub-drop + descending dyad');
  const descTone = victimOscs[1].frequency.events;
  assert.ok(descTone[1].v < descTone[0].v, 'Player eliminated chord should descend in pitch');

  // 3. Distant AI-vs-AI KO while human is playing uses stereo panner
  ctx.currentTime += 0.2;
  const pannersBefore = ctx._stats.panners.length;
  engine.playElimination({ isPlayerKiller: false, isPlayerVictim: false, isSpectator: false, pan: -0.65, distanceScale: 0.6 });
  assert.ok(ctx._stats.panners.length > pannersBefore, 'Distant AI-vs-AI KO should apply stereo panning');

  // 4. Match victory fanfare
  const beforeVictory = ctx._stats.oscillators.length;
  engine.playMatchVictory(true);
  assert.ok(ctx._stats.oscillators.length - beforeVictory >= 9, 'Match victory should play bass boom + 4-note harmonic fanfare');

  // 5. Muted engine produces zero nodes
  engine.toggleMute();
  const beforeMuted = ctx._stats.startedSources.length;
  engine.playElimination({ isPlayerKiller: true, streak: 2 });
  engine.playHitConfirm({ weaponType: 'sniper_rifle', isPlayer: true });
  engine.playFistPunch(true, 0, 3, { launch: true });
  assert.equal(ctx._stats.startedSources.length, beforeMuted, 'Muted audio engine must not start any SFX nodes');
});

test('Deathmatch combat events emit streak, damage, launch, and explosion hit metadata wired to main.js audio SFX', () => {
  const flatEnv = { getGroundY: () => 0 };
  const match = createDeathmatchState({ anchorX: 16.0, anchorZ: 10.0, separation: 5.0, fighterCount: 2, weapons: [], fireHazards: false, killLimit: 30 });
  const p0 = joinDeathmatchAsFighter(match, 0);
  const ai1 = match.fighters[1];
  p0.spawnProtection = 0;
  ai1.hp = 15;
  ai1.spawnProtection = 0;
  p0.weapon = { id: 77, type: WEAPON_TYPES.PISTOL, ammo: 10, maxAmmo: 18, name: 'Pistol' };

  let shotEvent = null;
  let killEvent = null;
  for (let i = 0; i < 40; i++) {
    const aimYaw = Math.atan2(ai1.x - p0.x, ai1.z - p0.z);
    setDeathmatchPlayerInput(match, {
      yaw: aimYaw,
      pitch: 0,
      moveForward: 0,
      moveRight: 0,
      fire: true,
      aimX: ai1.x,
      aimY: ai1.y + 0.96,
      aimZ: ai1.z
    });
    const evs = stepDeathmatch(match, 0.03, flatEnv);
    for (const ev of evs) {
      if (ev.type === 'weapon_shot' && ev.fighterId === p0.id && ev.hitFighter) shotEvent = ev;
      if (ev.type === 'kill' && ev.killerId === p0.id && ev.victimId === ai1.id) killEvent = ev;
    }
    if (shotEvent && killEvent) break;
  }
  assert.ok(shotEvent, 'Player should land a pistol shot');
  assert.ok(shotEvent.damage > 0, 'weapon_shot event should include positive damage for hit-confirm intensity');
  assert.ok(killEvent, 'Player shot should eliminate low-HP opponent');
  assert.equal(killEvent.killerStreak, 1, 'kill event should include killerStreak for pitch-escalating kill chimes');

  // Verify fists combo uppercut emits launch: true on strike_hit
  const brawl = createDeathmatchState({ anchorX: 16.0, anchorZ: 10.0, separation: 1.5, fighterCount: 2, weapons: [], fireHazards: false });
  const bp = joinDeathmatchAsFighter(brawl, 0);
  const bAi = brawl.fighters[1];
  bp.fistComboStep = 3; // Uppercut
  let uppercutEvent = null;
  for (let i = 0; i < 20; i++) {
    const aimYaw = Math.atan2(bAi.x - bp.x, bAi.z - bp.z);
    setDeathmatchPlayerInput(brawl, { yaw: aimYaw, firePressed: i === 0, fire: true });
    const evs = stepDeathmatch(brawl, 0.03, flatEnv);
    const hit = evs.find((e) => e.type === 'strike_hit' && e.attackerId === bp.id && e.weaponType === 'fists');
    if (hit) {
      uppercutEvent = hit;
      break;
    }
  }
  assert.ok(uppercutEvent, 'Player fists combo step 3 should land a strike_hit');
  assert.equal(uppercutEvent.launch, true, 'Uppercut strike_hit should include launch: true for heavy audio layer');

  // Verify main.js hooks up all new combat and elimination audio calls
  const mainSrc = fs.readFileSync(path.join(process.cwd(), 'main.js'), 'utf8');
  assert.ok(mainSrc.includes('audio.playElimination('), 'main.js must invoke audio.playElimination on kill events');
  assert.ok(mainSrc.includes('audio.playHitConfirm('), 'main.js must invoke audio.playHitConfirm when blows/shots hit');
  assert.ok(mainSrc.includes('audio.playMeleeBlow('), 'main.js must invoke audio.playMeleeBlow for heavy melee/prop/slam blows');
  assert.ok(mainSrc.includes('audio.playDamageTaken('), 'main.js must invoke audio.playDamageTaken when player is struck');
  assert.ok(mainSrc.includes('audio.playMatchVictory('), 'main.js must invoke audio.playMatchVictory on match_over');
});
