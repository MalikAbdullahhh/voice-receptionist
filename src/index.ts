import { turn, MODEL, type Msg, type Voice, type Pending, type Store } from './brain'
import { CLINIC, DOCTORS, freeSlots, lahoreNow, slotId, type Slot } from './clinic'

export interface Env { AI: Ai; DB: D1Database; ASSETS: Fetcher; RL: RateLimit; DAILY_CAP: string; EVAL_KEY?: string }

const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('')

function store(db: D1Database, sid: string, today: string): Store {
  return {
    async taken() { const r = await db.prepare('SELECT slot FROM bookings WHERE date >= ?').bind(today).all<{ slot: string }>(); return new Set(r.results.map((x) => x.slot)) },
    async pending() { const r = await db.prepare('SELECT doctor, date, time, name, ts FROM pending WHERE sid = ?').bind(sid).first<Pending>(); return r ?? null },
    async setPending(p) { if (!p) await db.prepare('DELETE FROM pending WHERE sid = ?').bind(sid).run(); else await db.prepare('INSERT INTO pending (sid, doctor, date, time, name, ts) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(sid) DO UPDATE SET doctor = excluded.doctor, date = excluded.date, time = excluded.time, name = excluded.name, ts = excluded.ts').bind(sid, p.doctor, p.date, p.time, p.name, p.ts).run() },
    async book(s: Slot, name: string) {
      // slot is the primary key: two callers can't get the same time, even at the same moment
      const r = await db.prepare('INSERT OR IGNORE INTO bookings (slot, date, sid, name, ts) VALUES (?, ?, ?, ?, ?)').bind(slotId(s), s.date, sid, name, Date.now()).run()
      return (r.meta.changes ?? 0) > 0
    }
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname === '/api/health') return json({ ok: true, model: MODEL })
    if (url.pathname === '/api/clinic') {
      const today = lahoreNow().date
      const taken = new Set((await env.DB.prepare('SELECT slot FROM bookings WHERE date >= ?').bind(today).all<{ slot: string }>()).results.map((x) => x.slot))
      return json({ clinic: CLINIC, doctors: DOCTORS, free: freeSlots(taken).length, booked: taken.size, today })
    }
    if (url.pathname !== '/api/turn') return env.ASSETS.fetch(req)
    if (req.method !== 'POST') return json({ error: 'POST' }, 405)

    const isEval = !!env.EVAL_KEY && req.headers.get('x-eval-key') === env.EVAL_KEY
    const ip = req.headers.get('cf-connecting-ip') ?? 'local'
    const today = lahoreNow().date
    if (!isEval) {
      if (!(await env.RL.limit({ key: ip })).success) return json({ error: 'Too fast. Wait a few seconds.' }, 429)
      const row = await env.DB.prepare('INSERT INTO daily (day, n) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1 RETURNING n').bind(today).first<{ n: number }>()
      if ((row?.n ?? 0) > Number(env.DAILY_CAP)) return json({ error: "Today's free calls are used up. The receptionist is back tomorrow." }, 503)
    }
    let body: { text?: string; history?: Msg[]; voice?: Voice; sid?: string; at?: number; prev?: Record<string, unknown> }
    try { body = await req.json() } catch { return json({ error: 'Bad JSON' }, 400) }
    const text = String(body.text ?? '').trim().slice(0, 400)
    if (!text) return json({ error: 'Say something first.' }, 400)
    const history = (Array.isArray(body.history) ? body.history : []).filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').slice(-10).map((m) => ({ role: m.role, content: m.content.slice(0, 600) }))
    const voice: Voice = body.voice === 'hi' || body.voice === 'en' ? body.voice : 'ur'
    const sid = await sha(`${String(body.sid ?? '')}|${isEval ? 'eval' : ip}`)
    // the eval may pin "now" so its conversations always see the same week
    const at = isEval && typeof body.at === 'number' ? body.at : Date.now()

    // timings of the previous turn, measured in the browser (numbers only)
    const p = body.prev, n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x < 60_000 ? Math.round(x) : null)
    if (!isEval && p && typeof p === 'object') await env.DB.prepare('INSERT INTO client_timings (ts, hearing, network, voice, total, spoken, voice_kind) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(Date.now(), n(p.hearing), n(p.network), n(p.voice), n(p.total), p.hearing != null ? 1 : 0, String(body.voice ?? '')).run()

    const t0 = Date.now()
    try {
      const r = await turn(env.AI, store(env.DB, sid, isEval ? lahoreNow(at).date : today), history, text, voice, at)
      const ms = { ...r.ms, server: Date.now() - t0 }
      if (!isEval) await env.DB.prepare('INSERT INTO turns (ts, lang, outcome, ms_model, ms_server) VALUES (?, ?, ?, ?, ?)').bind(Date.now(), r.lang, r.outcome, r.ms.model, ms.server).run()
      return json({ say: r.say, tts: r.tts, lang: r.lang, outcome: r.outcome, booking: r.booking, pending: r.pending, action: isEval ? r.action : undefined, raw: isEval ? r.raw : undefined, ms })
    } catch (e: any) {
      const quota = /4006|neurons/i.test(String(e?.message))
      return json({ error: quota ? "Today's free AI allowance is used up. Try again tomorrow." : 'The receptionist had a problem. Try again.', detail: isEval ? String(e?.message ?? e) : undefined, raw: isEval ? e?.raw : undefined }, quota ? 503 : 502)
    }
  }
} satisfies ExportedHandler<Env>
