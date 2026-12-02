/**
 * Dynamic Mid-Match Event Director for Deathmatch.
 * Periodically schedules dramatic arena-wide disasters (Tornado, Flash Flood,
 * Earthquake, Meteor Strike) with a countdown warning banner before impact,
 * forcing fighters to adapt, seek high ground, or weaponize the chaos.
 */

export const MATCH_EVENT_CATALOG = Object.freeze([
  {
    id: 'tornado',
    title: '🌪️ TORNADO WARNING',
    warningText: '🌪️ TORNADO WARNING — Vortex touching down in 5s!',
    triggerText: '🌪️ TORNADO TOUCHDOWN! Watch for flying debris & fighters!',
    accent: '#38bdf8'
  },
  {
    id: 'flash_flood',
    title: '🌊 FLASH FLOOD ALERT',
    warningText: '🌊 FLASH FLOOD INCOMING — Seek high ground in 5s!',
    triggerText: '🌊 FLASH FLOOD SURGE! Street level is flooding!',
    accent: '#22d3ee'
  },
  {
    id: 'earthquake',
    title: '🌋 SEISMIC WARNING',
    warningText: '🌋 EARTHQUAKE WARNING — Tremors hitting in 5s!',
    triggerText: '🌋 MAJOR EARTHQUAKE! Buildings are destabilizing!',
    accent: '#fb923c'
  },
  {
    id: 'meteor',
    title: '☄️ METEOR STRIKE',
    warningText: '☄️ METEOR INBOUND — Clear the blast zone in 5s!',
    triggerText: '☄️ METEOR IMPACT INCOMING! Take cover!',
    accent: '#f43f5e'
  }
]);

export class MatchEventDirector {
  constructor({
    enabled = true,
    firstEventDelay = 28,
    intervalMin = 38,
    intervalMax = 58,
    warningLead = 5.0,
    rng = Math.random,
    onWarning = null,
    onTrigger = null
  } = {}) {
    this.enabled = enabled;
    this.firstEventDelay = firstEventDelay;
    this.intervalMin = intervalMin;
    this.intervalMax = intervalMax;
    this.warningLead = warningLead;
    this.rng = rng;
    this.onWarning = onWarning;
    this.onTrigger = onTrigger;

    this.reset();
  }

  reset() {
    this.elapsed = 0;
    this.nextEventTime = this.firstEventDelay;
    this.pendingEvent = null;
    this.warningIssued = false;
    this.lastEventId = null;
    this.eventsTriggered = 0;
  }

  _pickNextEvent() {
    const pool = MATCH_EVENT_CATALOG.filter((e) => e.id !== this.lastEventId);
    const list = pool.length > 0 ? pool : MATCH_EVENT_CATALOG;
    const idx = Math.floor(this.rng() * list.length) % list.length;
    return list[idx];
  }

  step(dt, { matchOver = false } = {}) {
    if (!this.enabled || matchOver || dt <= 0) return null;
    this.elapsed += dt;

    if (!this.pendingEvent) {
      this.pendingEvent = this._pickNextEvent();
      this.warningIssued = false;
    }

    const timeRemaining = this.nextEventTime - this.elapsed;

    // Issue countdown warning
    if (!this.warningIssued && timeRemaining <= this.warningLead && timeRemaining > 0) {
      this.warningIssued = true;
      if (typeof this.onWarning === 'function') {
        this.onWarning(this.pendingEvent, Math.ceil(timeRemaining));
      }
      return { phase: 'warning', event: this.pendingEvent, timeRemaining };
    }

    // Trigger disaster event
    if (timeRemaining <= 0) {
      const triggered = this.pendingEvent;
      this.lastEventId = triggered.id;
      this.eventsTriggered++;
      this.pendingEvent = null;
      this.warningIssued = false;
      const span = Math.max(1, this.intervalMax - this.intervalMin);
      this.nextEventTime = this.elapsed + this.intervalMin + this.rng() * span;

      if (typeof this.onTrigger === 'function') {
        this.onTrigger(triggered);
      }
      return { phase: 'trigger', event: triggered };
    }

    return null;
  }

  getStatus() {
    return {
      enabled: this.enabled,
      eventsTriggered: this.eventsTriggered,
      lastEventId: this.lastEventId,
      nextEventId: this.pendingEvent ? this.pendingEvent.id : null,
      secondsToNext: Math.max(0, Number((this.nextEventTime - this.elapsed).toFixed(1))),
      warningActive: this.warningIssued
    };
  }
}
