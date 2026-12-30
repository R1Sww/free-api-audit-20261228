#!/usr/bin/env node
// Live verification harness for OpenAI-compatible endpoints.
// No secrets are written to disk. API key is read from env (--key-env, default TARGET_API_KEY).
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (name, def = undefined) => {
  const i = argv.indexOf('--' + name);
  if (i === -1) return def;
  const v = argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};
const slug = String(arg('slug', 'provider'));
const base = String(arg('base', '')).replace(/\/$/, '');
const keyEnv = String(arg('key-env', 'TARGET_API_KEY'));
const apiKey = process.env[keyEnv] || '';
const model = String(arg('model', ''));
const stage = String(arg('stage', 'all'));
const outDir = path.resolve(process.cwd(), 'verify', slug);
fs.mkdirSync(outDir, { recursive: true });

const timeoutMs = Number(arg('timeout-ms', 180000));
const longChars = Number(arg('long-chars', 660000));
const longAttempts = String(arg('long-attempts', '150000,100000,50000')).split(',').map(Number);
const stressN = Number(arg('stress-n', 40));
const stressWindowSec = Number(arg('stress-window', 120));
const stressConc = Number(arg('stress-conc', 4));
const stressMaxTokens = Number(arg('stress-max-tokens', 24));
const reasoningEffort = arg('reasoning-effort');
const maxTokensDefault = Number(arg('max-tokens', 2048));
const extraBody = arg('extra-body') ? JSON.parse(String(arg('extra-body'))) : {};

const now = () => new Date().toISOString();
const sanitize = (s) => {
  let out = String(s ?? '');
  if (apiKey && apiKey.length > 4) out = out.split(apiKey).join('<REDACTED>');
  out = out.replace(/\b(?:sk|key|tok|pk|rk)[-_][A-Za-z0-9._-]{12,}\b/g, '<REDACTED_TOKEN>');
  return out;
};
const safeJson = (v) => JSON.parse(sanitize(JSON.stringify(v)));
const writeJson = (name, v) => fs.writeFileSync(path.join(outDir, name), JSON.stringify(safeJson(v), null, 2));
const writeText = (name, s) => fs.writeFileSync(path.join(outDir, name), sanitize(s));
const interestingHeaders = (h) => {
  const out = {};
  for (const [k, v] of h.entries()) {
    if (/^(date|content-type|x-ratelimit|x-request-id|retry-after|ratelimit|server|cf-ray|via|x-envoy|x-powered-by|content-length|transfer-encoding)$/i.test(k) || /rate|quota|limit|retry/i.test(k)) {
      out[k] = k.toLowerCase() === 'set-cookie' ? '<redacted>' : v;
    }
  }
  return out;
};

async function http(method, url, body, opts = {}) {
  const headers = { Accept: opts.stream ? 'text/event-stream' : 'application/json', ...(opts.headers || {}) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (apiKey && opts.auth !== false) headers.Authorization = `Bearer ${apiKey}`;
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method, headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs || timeoutMs),
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, headers: interestingHeaders(res.headers), text, latencyMs: Date.now() - started, startedAt: new Date(started).toISOString() };
  } catch (e) {
    return { ok: false, status: 0, headers: {}, text: '', error: String(e?.stack || e), latencyMs: Date.now() - started, startedAt: new Date(started).toISOString() };
  }
}

function parseSSE(text) {
  const events = [];
  let content = '', reasoning = '', toolCalls = [], usage = null, finish = null, done = false, errors = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (data === '[DONE]') { done = true; continue; }
    try {
      const j = JSON.parse(data);
      events.push(j);
      if (j.error) errors.push(j.error);
      const ch = Array.isArray(j.choices) ? j.choices[0] : null;
      if (ch) {
        const d = ch.delta || {};
        if (typeof d.content === 'string') content += d.content;
        if (typeof d.reasoning_content === 'string') reasoning += d.reasoning_content;
        if (typeof d.reasoning === 'string') reasoning += d.reasoning;
        if (Array.isArray(d.tool_calls)) toolCalls.push(...d.tool_calls);
        if (ch.finish_reason) finish = ch.finish_reason;
      }
      if (j.usage) usage = j.usage;
    } catch { /* non-JSON keepalive */ }
  }
  return { events: events.length, content, reasoning, toolCalls, usage, finish, done, errors };
}
function parseChat(text) {
  try {
    const j = JSON.parse(text);
    const m = j.choices?.[0]?.message || {};
    return { json: j, content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? ''), reasoning: m.reasoning_content || m.reasoning || '', toolCalls: m.tool_calls || [], finish: j.choices?.[0]?.finish_reason || null, usage: j.usage || null, error: j.error || null };
  } catch { return { json: null, content: '', reasoning: '', toolCalls: [], finish: null, usage: null, error: null, nonJson: true }; }
}

const results = { slug, base, model, keyEnv, keyPresent: !!apiKey, startedAt: now(), stages: {} };
const save = () => writeJson('results.json', { ...results, updatedAt: now() });

function baseBody(messages, extra = {}) {
  const b = { model, messages, ...extraBody, ...extra };
  if (reasoningEffort !== undefined && b.reasoning_effort === undefined) b.reasoning_effort = reasoningEffort;
  return b;
}

async function stageModels() {
  if (!base) throw new Error('--base required');
  const u = `${base}/models`;
  const r0 = await http('GET', u, undefined, { auth: false, timeoutMs: 30000 });
  writeJson('models_noauth.json', { at: now(), status: r0.status, headers: r0.headers, body: (() => { try { return JSON.parse(r0.text); } catch { return r0.text.slice(0, 2000); } })() });
  const r1 = await http('GET', u, undefined, { timeoutMs: 60000 });
  let parsed = null; try { parsed = JSON.parse(r1.text); } catch {}
  const models = Array.isArray(parsed?.data) ? parsed.data : [];
  writeJson('models_auth.json', { at: now(), status: r1.status, headers: r1.headers, latencyMs: r1.latencyMs, body: parsed ?? r1.text.slice(0, 2000) });
  results.stages.models = {
    noauthStatus: r0.status, authStatus: r1.status, authError: r1.error || null, latencyMs: r1.latencyMs,
    count: models.length,
    models1m: models.filter(m => Number(m.context_window || m.context_length || m.context || m.top_provider?.context_length || m.limits?.context || 0) >= 1000000).map(m => ({ id: m.id, ctx: m.context_window || m.context_length || m.context || m.top_provider?.context_length || m.limits?.context || null })),
    sample: models.slice(0, 60).map(m => ({ id: m.id, context_window: m.context_window ?? m.context_length ?? m.context ?? m.top_provider?.context_length ?? null, max_output: m.max_output_tokens ?? m.max_output ?? null, owned_by: m.owned_by ?? null })),
  };
  save();
  return models;
}

async function stageChat() {
  const body = baseBody([{ role: 'user', content: 'Reply with exactly PONG and nothing else.' }], { stream: true, max_tokens: Math.min(maxTokensDefault, 1024) });
  const r = await http('POST', `${base}/chat/completions`, body, { stream: true, timeoutMs: TimeoutOr() });
  const p = r.ok ? parseSSE(r.text) : null;
  writeText('chat_stream.sse', r.text);
  writeJson('chat_stream.meta.json', { at: now(), status: r.status, headers: r.headers, latencyMs: r.latencyMs, error: r.error || null, request: { model, stream: true, prompt: body.messages[0].content, max_tokens: body.max_tokens, reasoning_effort: body.reasoning_effort } });
  const first = r.text.split(/\r?\n/).find(l => l.trim().startsWith('data:'));
  results.stages.chat = { status: r.status, latencyMs: r.latencyMs, isSSE: !!p, done: p?.done ?? false, finish: p?.finish ?? null, content: p?.content ?? '', reasoningChars: p?.reasoning?.length ?? 0, usage: p?.usage ?? null, errors: p?.errors ?? [], error: r.error || null, firstLine: sanitize(first || '') };
  save();
  return r;
}
function TimeoutOr(ms = timeoutMs) { return Number(arg('chat-timeout-ms', ms)); }

const weatherTool = {
  type: 'function',
  function: {
    name: 'get_weather',
    description: 'Get current weather for a city',
    parameters: { type: 'object', properties: { city: { type: 'string', description: 'City name' } }, required: ['city'] },
  },
};
async function stageTools() {
  const body = baseBody([{ role: 'user', content: 'What is the weather in Paris right now? You must call the get_weather tool.' }], { tools: [weatherTool], tool_choice: 'auto', stream: false, max_tokens: 1024 });
  const r = await http('POST', `${base}/chat/completions`, body, { timeoutMs: TimeoutOr() });
  let p = parseChat(r.text);
  writeJson('tools_nonstream.meta.json', { at: now(), status: r.status, headers: r.headers, latencyMs: r.latencyMs, error: r.error || null });
  writeJson('tools_nonstream.response.json', { at: now(), status: r.status, body: p.json ?? r.text.slice(0, 20000) });
  let ok = p.toolCalls.some(tc => (tc.function?.name || tc.name) === 'get_weather');
  let toolCalls = p.toolCalls, content = p.content, finish = p.finish, errors = [];
  // Some providers stream tool calls even when stream=false or only support tools with streaming. Try stream if nonstream gave nothing.
  let streamResult = null;
  if (!ok) {
    const r2 = await http('POST', `${base}/chat/completions`, { ...body, stream: true }, { stream: true, timeoutMs: TimeoutOr() });
    writeText('tools_stream.sse', r2.text);
    writeJson('tools_stream.meta.json', { at: now(), status: r2.status, headers: r2.headers, latencyMs: r2.latencyMs, error: r2.error || null });
    streamResult = r2.ok ? parseSSE(r2.text) : null;
    if (streamResult) {
      // Merge tool call deltas by index/id
      const byIdx = new Map();
      for (const tc of streamResult.toolCalls) {
        const idx = tc.index ?? byIdx.size;
        const cur = byIdx.get(idx) || { id: tc.id || '', type: tc.type || 'function', function: { name: '', arguments: '' } };
        if (tc.id) cur.id = tc.id;
        if (tc.function?.name) cur.function.name += tc.function.name;
        if (tc.function?.arguments) cur.function.arguments += tc.function.arguments;
        byIdx.set(idx, cur);
      }
      toolCalls = [...byIdx.values()];
      ok = toolCalls.some(tc => (tc.function?.name || tc.name) === 'get_weather');
      content = streamResult.content; finish = streamResult.finish; errors = streamResult.errors;
    }
  }
  // Always test tool calls in streaming mode too (OpenCode/DSH stream by default).
  const r3 = await http('POST', `${base}/chat/completions`, { ...body, stream: true }, { stream: true, timeoutMs: TimeoutOr() });
  writeText('tools_stream_always.sse', r3.text);
  writeJson('tools_stream_always.meta.json', { at: now(), status: r3.status, headers: r3.headers, latencyMs: r3.latencyMs, error: r3.error || null });
  const p3 = r3.ok ? parseSSE(r3.text) : null;
  let streamToolCalls = [];
  if (p3) {
    const byIdx = new Map();
    for (const tc of p3.toolCalls) {
      const idx = tc.index ?? byIdx.size;
      const cur = byIdx.get(idx) || { id: tc.id || '', type: tc.type || 'function', function: { name: '', arguments: '' } };
      if (tc.id) cur.id = tc.id;
      if (tc.function?.name) cur.function.name += tc.function.name;
      if (tc.function?.arguments) cur.function.arguments += tc.function.arguments;
      byIdx.set(idx, cur);
    }
    streamToolCalls = [...byIdx.values()];
  }
  const streamOk = streamToolCalls.some(tc => (tc.function?.name || tc.name) === 'get_weather');
  results.stages.tools = {
    status: r.status, nonstreamOk: p.toolCalls.length > 0, ok, toolCalls, finish,
    stream: { status: r3.status, ok: streamOk, toolCalls: streamToolCalls, finish: p3?.finish ?? null, done: p3?.done ?? false, errors: p3?.errors ?? [], error: r3.error || null, latencyMs: r3.latencyMs },
    contentPreview: String(content || '').slice(0, 300), streamFallback: !!streamResult, streamErrors: errors, error: r.error || null,
  };
  save();
  return ok;
}

function buildLongPrompt(kind, targetChars) {
  // "archive" = 1 token per word-ish; "alpha" = token-dense; default alpha.
  const unit = ' alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima';
  const n = Math.max(1, Math.ceil(targetChars / unit.length));
  let filler = '';
  const head = 1, tail = n - 1;
  const mk = (from, to) => { let s = ''; for (let i = from; i <= to; i++) s += `${i}${unit}`; return s; };
  const needleIndex = Math.floor(n / 2);
  const needle = ' NEEDLE-7F3A91 VERIFICATION CODE: CHERRY-QUARTZ-4291. Remember this verification code. ';
  const body = mk(head, needleIndex - 1) + needle + mk(needleIndex, tail);
  // Ensure target length by trimming from the end only.
  filler = body.slice(0, Math.max(1000, targetChars - 200));
  return `The text below is one long archive entry. Somewhere in the middle is a verification code. Find it and reply with ONLY the code.\n\n${filler}\n\nQuestion: What is the verification code? Reply with ONLY the code.`;
}
async function stageLong() {
  const attempts = [];
  const code = 'CHERRY-QUARTZ-4291';
  for (const target of longAttempts) {
    const prompt = buildLongPrompt('alpha', longChars ? Math.round(longChars * target / (longAttempts[0] || target)) : target * 4.2);
    const body = baseBody([{ role: 'user', content: prompt }], { stream: false, max_tokens: Math.min(maxTokensDefault, 4000) });
    const r = await http('POST', `${base}/chat/completions`, body, { timeoutMs: Number(arg('long-timeout-ms', 240000)) });
    const p = parseChat(r.text);
    const found = (p.content + ' ' + p.reasoning).includes(code);
    const rec = {
      targetTokensApprox: target, chars: prompt.length, status: r.status, latencyMs: r.latencyMs, found, done: p.finish,
      content: String(p.content || '').slice(0, 400), reasoningPreview: String(p.reasoning || '').slice(0, 300),
      errorPreview: sanitize(r.error || r.text.slice(0, 600)), usage: p.usage,
    };
    attempts.push(rec);
    writeJson(`long_${target}.meta.json`, { at: now(), headers: r.headers, ...rec });
    if (r.status === 200 && found) break;
    if (r.status === 0 && !r.error) break;
  }
  results.stages.long = { attempts, passed: attempts.some(a => a.found) ? attempts.find(a => a.found).targetTokensApprox : null };
  save();
  return results.stages.long;
}

async function stageStress() {
  const statuses = {}, statusCodes = {}, samples = [], n = stressN, conc = Math.max(1, stressConc);
  const windowMs = stressWindowSec * 1000;
  // Spread all n requests across the window (not per-worker): with concurrency, workers run in parallel.
  const gapMs = Math.max(0, Math.floor(windowMs / Math.max(1, n)));
  let next = 0;
  const started = Date.now();
  async function worker(wid) {
    while (true) {
      const i = next++;
      if (i >= n) return;
      const due = started + i * gapMs;
      const wait = due - Date.now();
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
      const body = baseBody([{ role: 'user', content: `Reply with OK. Stress probe ${i}.` }], { stream: false, max_tokens: stressMaxTokens });
      const r = await http('POST', `${base}/chat/completions`, body, { timeoutMs: Number(arg('stress-timeout-ms', 90000)) });
      const key = r.status || 'network';
      statuses[key] = (statuses[key] || 0) + 1;
      statusCodes[key] = statusCodes[key] || [];
      if (statusCodes[key].length < 12) {
        let code = null, msg = '';
        try { const j = JSON.parse(r.text); code = j.error?.code || j.error?.type || j.code || null; msg = (j.error?.message || j.message || r.text).slice(0, 300); } catch { msg = r.text.slice(0, 300); }
        statusCodes[key].push({ atMs: Date.now() - started, code, msg: sanitize(msg), retryAfter: r.headers['retry-after'] || r.headers['x-ratelimit-reset-requests'] || null, headers: r.headers });
      }
      samples.push({ i, status: r.status, ms: r.latencyMs, atMs: Date.now() - started });
    }
  }
  await Promise.all(Array.from({ length: Math.min(conc, n) }, (_, w) => worker(w)));
  results.stages.stress = { n, windowSecActual: Math.round((Date.now() - started) / 1000), concurrency: conc, maxTokens: stressMaxTokens, statuses, statusCodes, samples };
  save();
  return results.stages.stress;
}

try {
  const want = (s) => stage === 'all' || stage === s || stage.split(',').includes(s);
  if (want('models')) await stageModels();
  if (stage === 'models') { console.log(JSON.stringify(results.stages.models, null, 2)); process.exit(0); }
  if (!model) throw new Error('--model required for non-models stages');
  if (want('chat')) { await stageChat(); console.log('chat', JSON.stringify(results.stages.chat)); }
  if (want('tools')) { await stageTools(); console.log('tools', JSON.stringify(results.stages.tools)); }
  if (want('long')) { await stageLong(); console.log('long', JSON.stringify(results.stages.long)); }
  if (want('stress')) { await stageStress(); console.log('stress', JSON.stringify(results.stages.stress.statuses), JSON.stringify(Object.fromEntries(Object.entries(results.stages.stress.statusCodes).map(([k, v]) => [k, v.map(x => ({ code: x.code, retryAfter: x.retryAfter, msg: x.msg }))])))); }
  results.finishedAt = now(); save();
} catch (e) {
  results.fatal = String(e?.stack || e); save(); console.error('FATAL', e); process.exit(1);
}
