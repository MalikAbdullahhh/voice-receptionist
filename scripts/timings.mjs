// Pulls per-stage timings from the live database (numbers only) and writes results/timings.json for the waterfall post.
//   node scripts/timings.mjs [--since 2026-12-05]
import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
const root = new URL('../', import.meta.url)
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d }
const since = Date.parse(arg('since', '2026-12-05') + 'T00:00:00Z')
const q = (sql) => { const o = execFileSync('wrangler', ['d1', 'execute', 'voice-receptionist', '--remote', '--json', '--command', sql], { cwd: new URL('.', root).pathname, encoding: 'utf8', maxBuffer: 32 << 20 }); return JSON.parse(o.slice(o.indexOf('[')))[0].results }
const client = q(`SELECT hearing, network, voice, total, spoken, voice_kind FROM client_timings WHERE ts >= ${since}`)
const server = q(`SELECT ms_model, ms_server, lang, outcome FROM turns WHERE ts >= ${since}`)
const pct = (xs, p) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null }
const stat = (xs) => ({ n: xs.filter((x) => x != null).length, p50: pct(xs, 0.5), p90: pct(xs, 0.9) })
const spoken = client.filter((c) => c.spoken)
const out = {
  at: new Date().toISOString(), since: new Date(since).toISOString(),
  turns: server.length, spokenTurns: spoken.length,
  stages: {
    hearing: stat(spoken.map((c) => c.hearing)),
    network: stat(client.map((c) => c.network)),
    server: stat(server.map((s) => s.ms_server)),
    model: stat(server.map((s) => s.ms_model)),
    voice: stat(client.map((c) => c.voice)),
    total: stat(spoken.map((c) => c.total))
  },
  byLang: Object.fromEntries(['en', 'ur', 'mixed'].map((l) => [l, stat(server.filter((s) => s.lang === l).map((s) => s.ms_model))])),
  voices: Object.fromEntries([...new Set(client.map((c) => c.voice_kind))].map((v) => [v, client.filter((c) => c.voice_kind === v).length]))
}
mkdirSync(new URL('results/', root), { recursive: true })
writeFileSync(new URL('results/timings.json', root), JSON.stringify(out, null, 1) + '\n')
console.log(JSON.stringify(out, null, 1))
