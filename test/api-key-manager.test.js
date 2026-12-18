'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ApiKeyManager } = require('../src/lib/api-key-manager');

test('API key manager rotates keys and leases each key exclusively', async () => {
  const manager = new ApiKeyManager();
  manager.setKeys([{ id: 'a', name: 'A', key: 'secret-a' }, { id: 'b', name: 'B', key: 'secret-b' }]);
  const a = await manager.acquire();
  const b = await manager.acquire();
  assert.equal(a.id, 'a');
  assert.equal(b.id, 'b');
  manager.release(a);
  const again = await manager.acquire();
  assert.equal(again.id, 'a');
  manager.release(b); manager.release(again);
});

test('429 cools down a key and rotation selects the next key', async () => {
  let now = 1000;
  const manager = new ApiKeyManager({ now: () => now, cooldownMs: 5000 });
  manager.setKeys([{ id: 'a', key: 'secret-a', project: 'project-a' }, { id: 'b', key: 'secret-b', project: 'project-b' }]);
  const a = await manager.acquire();
  manager.release(a, { status: 429, message: 'quota' });
  const b = await manager.acquire();
  assert.equal(b.id, 'b');
  assert.equal(manager.snapshot()[0].status, 'cooldown');
  manager.release(b);
  now += 5001;
  const next = await manager.acquire();
  assert.equal(next.id, 'a');
  manager.release(next);
});

test('no keys returns a clear error', async () => {
  const manager = new ApiKeyManager();
  await assert.rejects(manager.acquire(), /No active Gemini API keys/);
});

test('429 cools down every key assigned to the same project', async () => {
  let now = 1000;
  const manager = new ApiKeyManager({ now: () => now, cooldownMs: 5000 });
  manager.setKeys([{ id: 'a', key: 'secret-a', project: 'project-1' }, { id: 'b', key: 'secret-b', project: 'project-1' }, { id: 'c', key: 'secret-c', project: 'project-2' }]);
  const a = await manager.acquire();
  manager.release(a, { status: 429, message: 'quota' });
  const c = await manager.acquire();
  assert.equal(c.id, 'c');
  manager.release(c);
  now += 5001;
  const next = await manager.acquire();
  assert.ok(['a', 'b'].includes(next.id));
  manager.release(next);
});


test('fallback mode serializes requests and switches to another project after 429', async () => {
  let now = 1000;
  const manager = new ApiKeyManager({ now: () => now, cooldownMs: 5000 });
  manager.setKeys([
    { id: 'a', key: 'secret-a', project: 'project-a' },
    { id: 'a2', key: 'secret-a2', project: 'project-a' },
    { id: 'b', key: 'secret-b', project: 'project-b' }
  ]);
  manager.setMode('fallback');
  const first = await manager.acquire();
  assert.equal(first.id, 'a');
  const pending = manager.acquire();
  let resolved = false;
  pending.then(() => { resolved = true; });
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(resolved, false, 'fallback mode must not run concurrent requests');
  manager.release(first);
  const again = await pending;
  assert.equal(again.id, 'a', 'healthy first key remains preferred');
  manager.release(again, { status: 429, message: 'quota exceeded' });
  const nextProject = await manager.acquire();
  assert.equal(nextProject.id, 'b', 'same-project keys share cooldown; next project is selected');
  manager.release(nextProject);
  now += 5001;
  const recovered = await manager.acquire();
  assert.equal(recovered.id, 'a');
  manager.release(recovered);
});

test('unknown scheduling mode safely defaults to balanced', () => {
  const manager = new ApiKeyManager();
  manager.setMode('something-else');
  assert.equal(manager.mode, 'balanced');
});


test('503 high-demand cools down the whole project and selects another project', async () => {
  let now = 1000;
  const manager = new ApiKeyManager({ now: () => now, cooldownMs: 5000, overloadCooldownMs: 2000 });
  manager.setKeys([
    { id: 'a', key: 'secret-a', project: 'project-a' },
    { id: 'a2', key: 'secret-a2', project: 'project-a' },
    { id: 'b', key: 'secret-b', project: 'project-b' }
  ]);
  manager.setMode('fallback');
  const first = await manager.acquire();
  manager.release(first, { status: 503, message: 'This model is currently experiencing high demand.' });
  assert.equal(manager.snapshot()[0].status, 'cooldown');
  assert.equal(manager.snapshot()[1].status, 'cooldown');
  const next = await manager.acquire();
  assert.equal(next.id, 'b');
  manager.release(next, null, true);
  now += 2001;
  const recovered = await manager.acquire();
  assert.equal(recovered.id, 'a');
  manager.release(recovered, null, true);
});
