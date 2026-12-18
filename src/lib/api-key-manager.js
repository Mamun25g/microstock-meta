'use strict';

/* In-memory scheduler for encrypted Gemini keys. Quotas are project-scoped:
 * keys labelled with the same project share cooldowns. This is not a way to
 * multiply a single project's Google quota. */
class ApiKeyManager {
  constructor(options) {
    this.keys = [];
    this.projectCooldowns = new Map();
    this.cursor = 0;
    this.mode = 'balanced';
    this.cooldownMs = Math.max(1000, Number(options && options.cooldownMs) || 60000);
    this.overloadCooldownMs = Math.max(1000, Number(options && options.overloadCooldownMs) || 15000);
    this.now = (options && options.now) || Date.now;
  }
  setMode(mode) {
    this.mode = mode === 'fallback' ? 'fallback' : 'balanced';
  }
  setKeys(keys) {
    const previous = new Map(this.keys.map(k => [k.id, k]));
    this.keys = (Array.isArray(keys) ? keys : []).filter(k => k && k.id && k.key && k.enabled !== false)
      .map(k => {
        const old = previous.get(k.id) || {};
        return Object.assign({}, k, { project: String(k.project || 'default'), inFlight: old.inFlight || 0, cooldownUntil: old.cooldownUntil || 0, invalid: old.invalid || false, requests: old.requests || 0, successes: old.successes || 0, failures: old.failures || 0, rateLimits: old.rateLimits || 0 });
      });
    if (this.cursor >= this.keys.length) this.cursor = 0;
  }
  async acquire() {
    for (;;) {
      if (!this.keys.length) {
        const e = new Error('No active Gemini API keys. Add a key in Settings → Gemini API.');
        e.status = 401; throw e;
      }
      const now = this.now();
      if (this.mode === 'fallback') {
        // Conservative mode: only one request at a time, preferring the first
        // healthy key/project. Move to another project only while this one cools.
        const candidate = this.keys.find(k => !k.invalid &&
          Math.max(k.cooldownUntil, this.projectCooldowns.get(k.project) || 0) <= now);
        if (candidate && !this.keys.some(k => k.inFlight)) {
          candidate.inFlight++;
          return candidate;
        }
      } else {
        for (let offset = 0; offset < this.keys.length; offset++) {
          const idx = (this.cursor + offset) % this.keys.length;
          const key = this.keys[idx];
          if (!key.inFlight && Math.max(key.cooldownUntil, this.projectCooldowns.get(key.project) || 0) <= now && !key.invalid) {
            key.inFlight++;
            this.cursor = (idx + 1) % this.keys.length;
            return key;
          }
        }
      }
      const valid = this.keys.filter(k => !k.invalid);
      if (!valid.length) {
        const e = new Error('All saved Gemini API keys are invalid or rejected. Test or replace them in Settings.');
        e.status = 401; throw e;
      }
      const cooldowns = valid.map(k => Math.max(k.cooldownUntil, this.projectCooldowns.get(k.project) || 0));
      const future = cooldowns.filter(t => t > now);
      if (future.length && !valid.some(k => k.inFlight) && (this.mode === 'fallback' || valid.every(k => k.inFlight || Math.max(k.cooldownUntil, this.projectCooldowns.get(k.project) || 0) > now))) {
        await new Promise(resolve => setTimeout(resolve, Math.max(25, Math.min(1000, Math.min(...future) - now))));
      } else {
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
  }
  release(key, error, success) {
    if (!key || !key.inFlight) return;
    key.inFlight = Math.max(0, key.inFlight - 1);
    key.requests = (key.requests || 0) + 1;
    if (success && !error) key.successes = (key.successes || 0) + 1;
    else key.failures = (key.failures || 0) + 1;
    const message = String(error && error.message || '');
    const rateLimited = !!error && (Number(error.status) === 429 || /rate.?limit|quota|resource_exhausted/i.test(message));
    const overloaded = !!error && (Number(error.status) === 503 || /high demand|overloaded|temporarily unavailable|service unavailable/i.test(message));
    if (rateLimited || overloaded) {
      if (rateLimited) key.rateLimits = (key.rateLimits || 0) + 1;
      // Gemini 503 high-demand responses are temporary project/model pressure,
      // not invalid credentials. Cool the whole project briefly so fallback
      // can move to a genuinely different project instead of retrying its keys.
      const until = this.now() + (rateLimited ? this.cooldownMs : this.overloadCooldownMs);
      key.cooldownUntil = until;
      this.projectCooldowns.set(key.project || 'default', until);
    }
    if (error && (error.status === 401 || error.status === 403)) key.invalid = true;
  }
  snapshot() {
    const now = this.now();
    return this.keys.map(k => ({ id: k.id, name: k.name, masked: '••••••••' + k.key.slice(-4),
      status: k.invalid ? 'invalid' : (Math.max(k.cooldownUntil, this.projectCooldowns.get(k.project) || 0) > now ? 'cooldown' : 'active'),
      project: k.project, requests: k.requests || 0, successes: k.successes || 0, failures: k.failures || 0, rateLimits: k.rateLimits || 0,
      inFlight: k.inFlight || 0 }));
  }
}
module.exports = { ApiKeyManager };
