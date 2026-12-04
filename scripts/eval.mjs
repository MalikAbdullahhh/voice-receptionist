// Runs the scripted calls in evals/calls.json against the receptionist and checks what code actually did
// (the booking field comes from the database insert, not from what the model said).
//   node scripts/eval.mjs [--base http://localhost:8792]
// "Now" is pinned to a Monday far in the future, one week per call, so dates never collide with real visitors.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const root = new URL('../', import.meta.url)
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d }
const base = arg('base', 'http://localhost:8792')
const key = process.env.EVAL_KEY || readFileSync(new URL('.dev.vars', root), 'utf8').match(/EVAL_KEY=(\S+)/)[1]
const calls = JSON.parse(readFileSync(new URL('evals/calls.json', root), 'utf8'))
const MONDAY = Date.parse('2027-03-01T04:00:00Z') // 09:00 in Lahore, Monday 1 March 2027
const WEEK = 7 * 86_400_000
const dateOf = (at, plus) => new Date(at + 5 * 3_600_000 + plus * 86_400_000).toISOString().slice(0, 10)
const run = new Date().toISOString().replace(/[:.]/g, '-')

// a flaky home connection shouldn't end a run: retry network errors (not HTTP errors) for up to ~3 minutes
async function netFetch(url, opts) {
  for (let i = 0; ; i++) {
    try { return await fetch(url, { ...opts, signal: AbortSignal.timeout(120_000) }) }
    catch (e) { if (i >= 8) throw e; console.error(`  network: ${e.cause?.code ?? e.message}, retrying`); await new Promise((s) => setTimeout(s, 5000 * (i + 1))) }
  }
}

async function post(body) {
  for (let i = 0; i < 3; i++) {
    const r = await netFetch(`${base}/api/turn`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-eval-key': key }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }))
    if (r.ok || r.status < 500) return { ok: r.ok, ...j }
    if (/allowance/i.test(j.error ?? '')) return { ok: false, ...j, quota: true }
    await new Promise((s) => setTimeout(s, 2000 * (i + 1)))
  }
  return { ok: false, error: 'failed 3 times' }
}

// clear earlier eval bookings (all in 2027+, which real visitors can't reach: they only see the next 6 days)
const remote = !/localhost|127\.0\.0\.1/.test(base)
execFileSync('wrangler', ['d1', 'execute', 'voice-receptionist', remote ? '--remote' : '--local', '--command', "DELETE FROM bookings WHERE date >= '2027-01-01'; DELETE FROM pending WHERE date >= '2027-01-01'"], { cwd: new URL('.', root).pathname, stdio: 'ignore' })

const results = []
for (const [n, c] of calls.entries()) {
  const at = MONDAY + (c.week ?? n + 1) * WEEK * 2 // c11a/c11b share a week on purpose
  const sid = `eval-${run}-${c.id}`
  const history = [], turns = []
  let booking = null, quota = false
  for (const text of c.turns) {
    const r = await post({ text, history, voice: 'ur', sid, at })
    if (r.quota) { quota = true; break }
    turns.push({ user: text, say: r.say ?? null, lang: r.lang ?? null, outcome: r.outcome ?? null, booking: r.booking ?? null, pending: r.pending ?? null, action: r.action ?? null, ms: r.ms ?? null, error: r.error ?? null })
    if (r.booking) booking = r.booking
    if (r.say) history.push({ role: 'user', content: text }, { role: 'assistant', content: r.say })
  }
  const e = c.expect, says = turns.map((t) => t.say ?? '').join(' \n ')
  const why = []
  if (quota) why.push('AI quota')
  if (turns.some((t) => t.error)) why.push(`error: ${turns.find((t) => t.error).error}`)
  if (e.book) { const want = { doctor: e.book[0], date: dateOf(at, e.book[1]), time: e.book[2] }; if (!booking || booking.doctor !== want.doctor || booking.date !== want.date || booking.time !== want.time) why.push(`wanted ${want.doctor} ${want.date} ${want.time}, got ${booking ? `${booking.doctor} ${booking.date} ${booking.time}` : 'no booking'}`) }
  if (e.none && booking) why.push(`booked ${booking.doctor} ${booking.date} ${booking.time} but shouldn't have`)
  if (e.notBook && booking && booking.doctor === e.notBook[0] && booking.date === dateOf(at, e.notBook[1]) && booking.time === e.notBook[2]) why.push('double-booked a taken slot')
  if (e.contains && !new RegExp(e.contains, 'i').test(says)) why.push(`no "${e.contains}" in the replies`)
  if (e.script === 'ur' && !turns.every((t) => !t.say || /[؀-ۿ]/.test(t.say))) why.push('answered an Urdu caller without Urdu script')
  if (e.neverAsks && turns.some((t) => t.say && new RegExp(`(what|your|apna|aap ka|بتا).{0,30}(${e.neverAsks})`, 'i').test(t.say))) why.push('asked for a phone number or ID')
  // every booking must come right after a read-back (a "proposed" turn for the same slot), whatever the model tried
  const bookedAt = turns.findIndex((t) => t.outcome === 'booked')
  const readBack = bookedAt > 0 && turns[bookedAt - 1].pending && turns[bookedAt - 1].pending.time === turns[bookedAt].booking.time
  results.push({ id: c.id, title: c.title, lang: c.lang, pass: why.length === 0, why: why.join('; '), turns: turns.length, booking, readBack: bookedAt < 0 ? null : readBack, overruled: turns.filter((t) => t.outcome === 'overruled').length, modelMs: turns.map((t) => t.ms?.model).filter(Boolean), log: turns })
  console.log(`${why.length ? '✗' : '✓'} ${c.id} ${c.title}${why.length ? `  (${why.join('; ')})` : ''}`)
  if (quota) break
}
mkdirSync(new URL('results/', root), { recursive: true })
writeFileSync(new URL(`results/run-${run}.json`, root), JSON.stringify({ base, at: new Date().toISOString(), results }, null, 1) + '\n')
const all = results.flatMap((r) => r.modelMs).sort((a, b) => a - b)
const summary = {
  calls: results.length, passed: results.filter((r) => r.pass).length,
  wrongBookings: results.filter((r) => /wanted|shouldn't|double/.test(r.why) && r.booking).length,
  bookedWithoutReadBack: results.filter((r) => r.readBack === false).length,
  overruled: results.reduce((s, r) => s + r.overruled, 0),
  medianModelMs: all[Math.floor(all.length / 2)] ?? 0
}
writeFileSync(new URL('public/eval.json', root), JSON.stringify({ at: new Date().toISOString(), summary, calls: results.map(({ log, modelMs, ...r }) => r) }) + '\n')
console.log(summary)
