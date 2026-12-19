'use strict';
const test=require('node:test');
const assert=require('node:assert');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const core=require('../src/lib/core.js');
const main=fs.readFileSync(path.join(root,'src/main.js'),'utf8');
const preload=fs.readFileSync(path.join(root,'src/preload.js'),'utf8');
const app=fs.readFileSync(path.join(root,'src/renderer/app.js'),'utf8');
const html=fs.readFileSync(path.join(root,'src/renderer/index.html'),'utf8');
test('v0.8.2 supports up to 10 parallel workers and preserves Gemini defaults',()=>{
 assert.strictEqual(core.APP_VERSION,'0.8.2');
 assert.strictEqual(core.clampConcurrency(10),10);
 assert.strictEqual(core.clampConcurrency(99),10);
 assert.strictEqual(core.clampConcurrency(0),1);
 assert.strictEqual(core.DEFAULTS.concurrency,10);
 assert.strictEqual(core.DEFAULTS.geminiModel,'gemini-3.5-flash-lite');
});
test('v0.8.2 Gemini multi-key management is wired end-to-end',()=>{
 for(const channel of ['keys:addBulk','keys:remove','keys:replace','keys:testAll']) assert.ok(main.includes("ipcMain.handle('"+channel+"'"));
 for(const method of ['addGeminiKeys','removeGeminiKey','replaceGeminiKey','testGeminiKeys']) assert.ok(preload.includes(method));
 for(const id of ['setApiKeysBulk','btnAddApiKeys','btnTestApiKeys','apiKeyList','apiKeyTestStatus']) assert.ok(html.includes('id="'+id+'"'));
 assert.ok(app.includes('renderApiKeyList'));
 assert.ok(main.includes('callGeminiWithRotation'));
});
test('v0.8.2 encrypts saved Gemini keys and exposes only masked summaries',()=>{
 assert.ok(main.includes('safeStorage.encryptString'));
 assert.ok(main.includes('publicGeminiKeys'));
 assert.ok(main.includes('masked:'));
 assert.ok(!main.includes('apiKeys: decryptGeminiKeys'));
});
