'use strict';
const test = require('node:test');
const assert = require('node:assert');
const core = require('../src/lib/core');
const providers = require('../src/lib/providers');

test('buildPrompt includes rules, count, banned and custom instructions', () => {
  const p = core.buildPrompt({ keywordCount: 40, bannedWords: 'nike, disney', customInstructions: 'Focus on Eid concepts' });
  assert.match(p, /exactly 40 keywords/);
  assert.match(p, /ordered by relevance/);
  assert.match(p, /nike, disney/);
  assert.match(p, /Focus on Eid concepts/);
  assert.match(p, /"keywords":\[/);
});

test('parseMetadata strips code fences and cleans fields', () => {
  const raw = '```json\n{"title":"  Red   Apple on White ","description":"A red apple.","category":"Food and Drink","keywords":["Apple","apple","RED APPLE","fruit"]}\n```';
  const m = core.parseMetadata(raw, { keywordCount: 45 });
  assert.strictEqual(m.title, 'Red Apple on White.'); // period toggle default ON
  assert.deepStrictEqual(m.keywords, ['apple', 'red apple', 'fruit']);
});

test('parseMetadata extracts JSON from surrounding prose', () => {
  const m = core.parseMetadata('Here you go: {"title":"Cat","description":"A cat.","category":"Animals","keywords":["cat","pet"]} hope it helps', {});
  assert.strictEqual(m.title, 'Cat.');
  assert.deepStrictEqual(m.keywords, ['cat', 'pet']);
});

test('keyword dedupe, banned removal and trim to count', () => {
  const kws = Array.from({ length: 60 }, (_, i) => 'kw' + i);
  kws.push('KW0', 'nike shoes', 'nike');
  const out = core.cleanKeywords(kws, { keywordCount: 10, bannedWords: 'nike' });
  assert.strictEqual(out.length, 10);
  assert.ok(!out.some(k => k.includes('nike')));
});

test('title truncated to <=70 chars at word boundary', () => {
  const t = core.cleanTitle('Beautiful Ramadan Kareem lantern with crescent moon and mosque silhouette at sunset over the city skyline');
  assert.ok(t.length <= 70, t);
  assert.ok(!t.endsWith(' '));
});

test('malformed output throws', () => {
  assert.throws(() => core.parseMetadata('not json at all', {}));
  assert.throws(() => core.parseMetadata('{"title":"","description":"","keywords":[]}', {}));
});

test('CSV per agency: headers, quoting, escaping, BOM', () => {
  const items = [{ filename: 'a,b.jpg', title: 'He said "Hi"', description: 'Line one\nLine two', category: 'Business', keywords: ['team work', 'office'] }];
  const adobe = core.csvForAgency(items, 'adobe');
  assert.ok(adobe.startsWith('\uFEFFFilename,Title,Keywords,Category,Releases\r\n'));
  // Adobe Category is the NUMBER (Business = 3), Releases blank
  assert.ok(adobe.includes('"a,b.jpg","He said ""Hi","team work, office",3,'));
  assert.strictEqual(core.adobeCategoryNumber('Graphic Resources'), '8');
  assert.strictEqual(core.adobeCategoryNumber('18'), '18');
  assert.strictEqual(core.adobeCategoryNumber('Unknown Thing'), '');
  const ss = core.csvForAgency(items, 'shutterstock');
  assert.ok(ss.startsWith('\uFEFFFilename,Description,Keywords,Categories\r\n'));
  assert.ok(ss.includes('"Line one\nLine two"'));
  // Magnific (Freepik): semicolon-separated, no Description/Category columns
  const fp = core.csvForAgency(items, 'freepik');
  assert.ok(fp.startsWith('\uFEFFFile name;Title;Keywords;Prompt;Model\r\n'));
  assert.ok(fp.includes('"a,b.jpg";'));
  const fpAi = core.csvForAgency([{ filename: 'ai.jpg', title: 'AI cat portrait on white background', keywords: ['cat'], aiGenerated: true, aiPrompt: 'a cat', aiModel: 'Midjourney' }], 'freepik');
  assert.ok(fpAi.includes('_ai_generated'));
  assert.ok(fpAi.includes(';a cat;Midjourney'));
  const al = core.csvForAgency(items, 'alamy');
  assert.ok(al.startsWith('\uFEFFFilename,Title,Description,Keywords,Category\r\n'));
});

test('queue: malformed JSON retried once then succeeds', async () => {
  const items = [{ filename: 'x.jpg', status: 'pending' }];
  let calls = 0;
  const prov = {
    gemini: async () => (++calls === 1 ? 'garbage' : JSON.stringify({ title: 'T', description: 'D.', category: 'C', keywords: ['a'] }))
  };
  await core.processBatch(items, prov, { requestsPerMinute: 1000 }, { paused: false, stopped: false }, {}, async () => {});
  assert.strictEqual(calls, 2);
  assert.strictEqual(items[0].status, 'done');
  assert.strictEqual(items[0].provider, 'Gemini');
});

test('queue: stop flag halts batch', async () => {
  const items = [{ filename: '1.jpg', status: 'pending' }, { filename: '2.jpg', status: 'pending' }];
  const ctl = { paused: false, stopped: false };
  const prov = {
    gemini: async () => { ctl.stopped = true; return JSON.stringify({ title: 'T', description: 'D.', category: 'C', keywords: ['a'] }); }
  };
  await core.processBatch(items, prov, { paceSeconds: 0, concurrency: 1 }, ctl, {}, async () => {});
  assert.strictEqual(items[0].status, 'done');
  assert.strictEqual(items[1].status, 'pending');
});

test('gemini provider: sends key in header, parses candidate text (mock fetch)', async () => {
  let seen = null;
  const fetchFn = async (url, opts) => {
    seen = { url, opts };
    return { ok: true, status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"title":"T"}' }] } }] }) };
  };
  const out = await providers.geminiGenerate({ apiKey: 'SECRET-KEY', model: 'gemini-3.5-flash-lite', prompt: 'p', imageBase64: 'AAA', mimeType: 'image/jpeg', fetchFn });
  assert.strictEqual(out, '{"title":"T"}');
  assert.strictEqual(seen.opts.headers['x-goog-api-key'], 'SECRET-KEY');
  assert.ok(!seen.url.includes('SECRET-KEY'));
  const body = JSON.parse(seen.opts.body);
  assert.strictEqual(body.contents[0].parts[1].inline_data.data, 'AAA');
});

test('gemini provider: 429 surfaces status (mock fetch)', async () => {
  const fetchFn = async () => ({ ok: false, status: 429, text: async () => JSON.stringify({ error: { message: 'Quota exceeded', status: 'RESOURCE_EXHAUSTED' } }) });
  await assert.rejects(
    providers.geminiGenerate({ apiKey: 'k', model: 'm', prompt: 'p', imageBase64: 'A', fetchFn }),
    e => e.status === 429 && /Quota/.test(e.message)
  );
});

test('Shutterstock categories: official list, normalization, Adobe fallback, CSV', () => {
  assert.strictEqual(core.SHUTTERSTOCK_CATEGORIES.length, 26);
  assert.ok(core.SHUTTERSTOCK_CATEGORIES.includes('Animals/Wildlife'));
  assert.ok(core.SHUTTERSTOCK_CATEGORIES.includes('Food and Drink'));
  const p = core.buildPrompt({});
  assert.match(p, /shutterstockCategories/);
  assert.match(p, /"Backgrounds\/Textures"/);
  // case-insensitive exact match + alias + invalid dropped + max 2
  assert.deepStrictEqual(
    core.normalizeShutterstockCategories(['holidays', 'Religion', 'Bogus', 'Nature'], ''),
    ['Holidays', 'Religion']);
  assert.deepStrictEqual(core.normalizeShutterstockCategories(['animals'], ''), ['Animals/Wildlife']);
  // fallback derives from Adobe category when AI omits SS categories
  assert.deepStrictEqual(core.normalizeShutterstockCategories([], 'Culture and Religion'), ['Religion', 'Holidays']);
  assert.deepStrictEqual(core.normalizeShutterstockCategories(undefined, 'Business'), ['Business/Finance']);
  const m = core.parseMetadata(JSON.stringify({
    title: 'Lantern', description: 'D.', category: 'Culture and Religion',
    shutterstockCategories: ['Holidays', 'religion'], keywords: ['lantern']
  }), {});
  assert.deepStrictEqual(m.shutterstockCategories, ['Holidays', 'Religion']);
  // Shutterstock CSV Categories uses exact names, comma-joined (quoted cell)
  const ss = core.csvForAgency([{ filename: 'a.jpg', description: 'D.', category: 'Culture and Religion',
    shutterstockCategories: ['Holidays', 'Religion'], keywords: ['lantern'] }], 'shutterstock');
  assert.ok(ss.includes('"Holidays, Religion"'), ss);
  // Adobe numeric mapping still works alongside
  const ad = core.csvForAgency([{ filename: 'a.jpg', title: 'Lantern', category: 'Culture and Religion',
    shutterstockCategories: ['Holidays'], keywords: ['lantern'] }], 'adobe');
  assert.ok(ad.includes(',15,'), ad);
});

const OK_JSON = JSON.stringify({ title: 'T', description: 'D.', category: 'Business', keywords: ['a', 'b'] });

test('queue: concurrency runs parallel workers up to the limit', async () => {
  const items = Array.from({ length: 9 }, (_, i) => ({ filename: i + '.jpg', status: 'pending' }));
  let active = 0; let maxActive = 0;
  const prov = {
    gemini: async () => {
      active++; maxActive = Math.max(maxActive, active);
      await new Promise(r => setTimeout(r, 150)); // > 60ms pacing interval at 1000/min
      active--;
      return OK_JSON;
    }
  };
  await core.processBatch(items, prov,
    { concurrency: 3, requestsPerMinute: 1000, freeTierSafeMode: false },
    { paused: false, stopped: false }, {});
  assert.strictEqual(maxActive, 3);
  assert.ok(items.every(i => i.status === 'done'));
});

test('queue: requestsPerMinute paces Gemini request starts', async () => {
  const items = [1, 2, 3].map(i => ({ filename: i + '.jpg', status: 'pending' }));
  const waits = [];
  const prov = { gemini: async () => OK_JSON };
  await core.processBatch(items, prov,
    { concurrency: 3, requestsPerMinute: 60, freeTierSafeMode: false }, // 1 start/sec
    { paused: false, stopped: false }, {},
    async ms => { waits.push(ms); });
  assert.ok(items.every(i => i.status === 'done'));
  // first starts immediately; 2nd/3rd wait ~1s/~2s for their slots
  assert.strictEqual(waits.length, 2, JSON.stringify(waits));
  assert.ok(waits[0] > 900 && waits[0] <= 1000, JSON.stringify(waits));
  assert.ok(waits[1] > 1900 && waits[1] <= 2000, JSON.stringify(waits));
});

test('queue: Gemini 429 backoff-retries, then succeeds', async () => {
  const items = [{ filename: 'x.jpg', status: 'pending' }];
  let calls = 0;
  const err = new Error('HTTP 429: RESOURCE_EXHAUSTED'); err.status = 429;
  const sleeps = [];
  const prov = {
    gemini: async () => { calls++; if (calls < 3) throw err; return OK_JSON; }
  };
  await core.processBatch(items, prov,
    { concurrency: 1, requestsPerMinute: 1000, backoffBaseMs: 100 },
    { paused: false, stopped: false }, {},
    async ms => { sleeps.push(ms); });
  assert.strictEqual(calls, 3);
  assert.strictEqual(items[0].status, 'done');
  assert.ok(sleeps.includes(100) && sleeps.includes(300), JSON.stringify(sleeps)); // 10s/30s scaled
});

test('queue: persistent 429 exhausts backoff retries and fails item cleanly', async () => {
  const items = [{ filename: 'x.jpg', status: 'pending' }];
  let calls = 0;
  const err = new Error('HTTP 429: quota'); err.status = 429;
  const prov = { gemini: async () => { calls++; throw err; } };
  await core.processBatch(items, prov,
    { concurrency: 1, requestsPerMinute: 1000, backoffBaseMs: 10 },
    { paused: false, stopped: false }, {}, async () => {});
  assert.strictEqual(calls, 3); // initial + 2 backoff retries
  assert.strictEqual(items[0].status, 'error');
  assert.match(items[0].error, /quota exhausted/);
  assert.match(items[0].error, /paid tier/);
});

test('speed settings clamp to safe ranges', () => {
  assert.strictEqual(core.clampConcurrency(0), 1);
  assert.strictEqual(core.clampConcurrency(99), 10);
  assert.strictEqual(core.clampConcurrency('x'), core.DEFAULTS.concurrency);
  assert.strictEqual(core.clampRequestsPerMinute(0), core.DEFAULTS.requestsPerMinute);
  assert.strictEqual(core.clampRequestsPerMinute(15), 15);
  assert.strictEqual(core.clampRequestsPerMinute(99999), 1000);
});

test('friendlyError strips Electron IPC wrapper', () => {
  const e = new Error("Error invoking remote method 'ai:generate': Error: Gemini returned an empty response");
  assert.strictEqual(core.friendlyError(e), 'Gemini returned an empty response');
});


test('migration: old Hybrid/Local settings are ignored, Gemini still runs', async () => {
  const old = { mode: 'local', ollamaHost: 'http://localhost:11434', ollamaModel: 'qwen3-vl:8b',
    autoFallback: true, geminiModel: 'gemini-3.5-flash-lite', concurrency: 2, requestsPerMinute: 1000 };
  const clean = core.sanitizeSettings(old);
  assert.strictEqual(clean.mode, undefined);
  assert.strictEqual(clean.ollamaHost, undefined);
  assert.strictEqual(clean.ollamaModel, undefined);
  assert.strictEqual(clean.autoFallback, undefined);
  assert.strictEqual(clean.geminiModel, 'gemini-3.5-flash-lite');
  assert.strictEqual(clean.concurrency, 2);
  assert.ok(!('mode' in core.DEFAULTS) && !('ollamaModel' in core.DEFAULTS));
  // A pre-v0.3.0 project/settings blob must not crash the queue; Gemini is used.
  const items = [{ filename: 'x.jpg', status: 'pending' }];
  await core.processBatch(items, { gemini: async () => OK_JSON }, old,
    { paused: false, stopped: false }, {}, async () => {});
  assert.strictEqual(items[0].status, 'done');
  assert.strictEqual(items[0].provider, 'Gemini');
  // Local provider surface is gone.
  assert.strictEqual(providers.ollamaGenerate, undefined);
  assert.strictEqual(providers.ollamaStatus, undefined);
  assert.strictEqual(providers.ollamaPull, undefined);
});
