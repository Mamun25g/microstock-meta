'use strict';

/* In-memory scheduler for encrypted Gemini keys. A key is leased to one
 * request at a time; 429 responses cool down that key before it is selected
 * again. Project-level quota is still enforced by Google's service. */
class ApiKeyManager {
  constructor(options) {
    this.keys = [];
    this.projectCooldowns = new Map();
    this.cursor = 0;
    this.cooldownMs = Math.max(1000, Number(options && options.cooldownMs) || 30000);
    this.now = (options && options.now) || Date.now;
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
      for (let offset = 0; offset < this.keys.length; offset++) {
        const idx = (this.cursor + offset) % this.keys.length;
        const key = this.keys[idx];
        if (!key.inFlight && Math.max(key.cooldownUntil, this.projectCooldowns.get(key.project) || 0) <= now && !key.invalid) {
          key.inFlight++;
          this.cursor = (idx + 1) % this.keys.length;
          return key;
        }
      }
      const available = this.keys.filter(k => !k.inFlight && !k.invalid).sort((a, b) => Math.max(a.cooldownUntil, this.projectCooldowns.get(a.project) || 0) - Math.max(b.cooldownUntil, this.projectCooldowns.get(b.project) || 0))[0];
      if (available) {
        const waitMs = Math.max(25, Math.min(1000, Math.max(available.cooldownUntil, this.projectCooldowns.get(available.project) || 0) - now));
        await new Promise(resolve => setTimeout(resolve, waitMs));
        continue;
      }
      if (this.keys.every(k => k.invalid)) {
        const e = new Error('All saved Gemini API keys are invalid or rejected. Test or replace them in Settings.');
        e.status = 401; throw e;
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
  release(key, error, success) {
    if (!key || !key.inFlight) return;
    key.inFlight = Math.max(0, key.inFlight - 1);
    key.requests = (key.requests || 0) + 1;
    if (success && !error) key.successes = (key.successes || 0) + 1;
    else key.failures = (key.failures || 0) + 1;
    if (error && (error.status === 429 || /rate.?limit|quota|resource_exhausted/i.test(String(error.message || '')))) {
      key.rateLimits = (key.rateLimits || 0) + 1;
      const until = this.now() + this.cooldownMs;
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
