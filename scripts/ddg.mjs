#!/usr/bin/env node
// Tiny DuckDuckGo HTML search helper for discovery (no API key).
const q = process.argv.slice(2).join(' ');
if (!q) { console.error('usage: node ddg.mjs <query>'); process.exit(1); }
const res = await fetch('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q), {
  headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36' },
  signal: AbortSignal.timeout(30000),
});
const html = await res.text();
const decode = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x2F;/g, '/').replace(/&nbsp;/g, ' ');
const blocks = [...html.matchAll(/<a rel="nofollow" class="result__a" href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g)];
if (!blocks.length) {
  // fallback generic anchors
  const alt = [...html.matchAll(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
  console.log('status', res.status, 'len', html.length, 'alt', alt.length);
  for (const m of alt.slice(0, 12)) console.log('-', decode(m[2]).trim(), '::', m[1]);
} else {
  for (const m of blocks.slice(0, 12)) {
    let url = m[1];
    try { const u = new URL(url, 'https://duckduckgo.com'); const ud = u.searchParams.get('uddg'); if (ud) url = decodeURIComponent(ud); } catch {}
    console.log('-', decode(m[2]).trim(), '::', url);
    if (m[3]) console.log('   ', decode(m[3]).trim().slice(0, 240));
  }
}
