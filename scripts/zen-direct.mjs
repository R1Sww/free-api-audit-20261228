#!/usr/bin/env node
// Direct probe of OpenCode's anonymous free lane with OpenCode-CLI-shaped headers.
// Usage: node zen-direct.mjs [model] [prompt] [stream]
import crypto from 'node:crypto';
import fs from 'node:fs';
const model = process.argv[2] || 'nemotron-3.5-super-vl-free';
const prompt = process.argv[3] || 'Reply with exactly PONG';
const stream = (process.argv[4] || 'true') !== 'false';
const outDir = 'verify/opencode-zen';
fs.mkdirSync(outDir, { recursive: true });
const rand = crypto.randomBytes(14).toString('base64url').replace(/[^A-Za-z0-9]/g, '').slice(0, 18);
const session = 'ses_' + rand;
const project = crypto.createHash('sha256').update('opencode-project\0' + session).digest('hex').slice(0, 40);
const ent = crypto.randomBytes(32).toString('hex');
const headers = {
  'content-type': 'application/json',
  accept: stream ? 'text/event-stream' : 'application/json',
  authorization: 'Bearer public',
  'user-agent': 'opencode/latest/2.2.3/cli',
  'x-opencode-client': 'cli',
  'x-opencode-session-id': session,
  'x-opencode-project': project,
  'x-session-affinity': session,
  'x-session-id': session,
  'x-opencode-session': session,
  traceparent: `00-${ent.slice(0, 32)}-${ent.slice(32, 48)}-01`,
  b3: `${ent.slice(0, 32)}-${ent.slice(32, 48)}-1-${ent.slice(48)}`,
};
const body = { model, messages: [{ role: 'user', content: prompt }], stream, max_tokens: 32 };
const started = Date.now();
const res = await fetch('https://opencode.ai/inference/openai/v1/chat/completions', {
  method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(90000),
});
const text = await res.text();
const safeHeaders = {};
for (const [k, v] of res.headers) if (/rate|retry|log|cf-|server|date|content-type/i.test(k)) safeHeaders[k] = v;
fs.writeFileSync(`${outDir}/direct_${model}_${stream ? 'sse' : 'json'}.txt`,
  `at=${new Date().toISOString()}\nstatus=${res.status}\nmodel=${model}\nheaders=${JSON.stringify(safeHeaders)}\n\n${text}\n`);
console.log(JSON.stringify({ at: new Date().toISOString(), model, stream, status: res.status, latencyMs: Date.now() - started, headers: safeHeaders, bodyPreview: text.slice(0, 500) }));
