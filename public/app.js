// Bolo · front end. Browser speech recognition in, browser speech synthesis out, and a timer around every stage.
const $ = (s, el = document) => el.querySelector(s)
const $$ = (s, el = document) => [...el.querySelectorAll(s)]
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const hasUrdu = (s) => /[؀-ۿ]/.test(s)
const toast = (t) => { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2800) }

// ------------------------------------------------------------------ theme, nav, reveal
const themeBtn = $('#themeBtn')
const setLabel = () => themeBtn.setAttribute('aria-label', document.documentElement.dataset.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme')
setLabel()
themeBtn.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
  const apply = () => { document.documentElement.dataset.theme = next; try { localStorage.setItem('bolo-theme', next) } catch {} setLabel() }
  if (!document.startViewTransition || reduced) return apply()
  const r = themeBtn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  document.startViewTransition(apply).ready.then(() => document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] }, { duration: 520, easing: 'cubic-bezier(.6,0,.2,1)', pseudoElement: '::view-transition-new(root)' }))
})
addEventListener('scroll', () => $('#nav').classList.toggle('scrolled', scrollY > 8), { passive: true })
const links = $$('.links a')
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) links.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#${e.target.id}`)) }), { rootMargin: '-45% 0px -50% 0px' })
;['call', 'seconds', 'how', 'tests', 'faq'].forEach((id) => io.observe($(`#${id}`)))
$$('.sec-head, .wf, .flow li, .rules, .tests, .faq-grid > *, .hire').forEach((el) => el.classList.add('rv'))
const rio = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); rio.unobserve(e.target) } }), { rootMargin: '0px 0px -8% 0px' })
$$('.rv').forEach((el) => rio.observe(el))

// ------------------------------------------------------------------ state
const phone = $('.phone'), thread = $('#thread')
let lang = 'ur', history = [], busy = false, listening = false
const sid = (() => { try { let s = sessionStorage.getItem('bolo-sid'); if (!s) { s = crypto.randomUUID(); sessionStorage.setItem('bolo-sid', s) } return s } catch { return crypto.randomUUID() } })()
const status = (t) => ($('#phStatus').textContent = t)
$$('.seg button').forEach((b) => b.addEventListener('click', () => { lang = b.dataset.l; $$('.seg button').forEach((x) => x.setAttribute('aria-checked', String(x === b))) }))

const TRIES = [['Which doctors do you have?', 'en'], ['کل ڈاکٹر ثنا کا appointment مل سکتا ہے؟', 'ur'], ['bachay ko bukhar hai, children doctor kab hain?', 'ur'], ['What is the fee for the skin specialist?', 'en'], ['Saturday shaam ko skin wali doctor free hain?', 'ur']]
$('#tries').innerHTML = TRIES.map(([t]) => `<li><button type="button" class="${hasUrdu(t) ? 'ur' : ''}">${esc(t)}</button></li>`).join('')
$$('#tries button').forEach((b, i) => b.addEventListener('click', () => { document.getElementById('call').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }); send(TRIES[i][0], null) }))

// ------------------------------------------------------------------ voices (speech out)
let voices = { ur: null, hi: null, en: null }, voiceMode = 'en'
function pickVoices() {
  const all = speechSynthesis?.getVoices?.() ?? []
  const find = (p) => all.find((v) => v.lang.toLowerCase().startsWith(p) && /natural|online|google/i.test(v.name)) ?? all.find((v) => v.lang.toLowerCase().startsWith(p)) ?? null
  voices = { ur: find('ur'), hi: find('hi'), en: find('en-in') ?? find('en-gb') ?? find('en') }
  voiceMode = voices.ur ? 'ur' : voices.hi ? 'hi' : 'en'
  $('#voiceTag').textContent = !all.length ? 'voice: none found' : `Urdu voice: ${voices.ur ? 'yes' : voices.hi ? 'Hindi stand-in' : 'none (Roman Urdu)'}`
}
if ('speechSynthesis' in window) { pickVoices(); speechSynthesis.addEventListener?.('voiceschanged', pickVoices) } else $('#voiceTag').textContent = 'voice: not supported'

function speak(text, replyLang) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) return resolve(null)
    speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    const v = replyLang === 'en' ? voices.en : voices[voiceMode] ?? voices.en
    if (v) { u.voice = v; u.lang = v.lang } else u.lang = replyLang === 'en' ? 'en-US' : 'ur-PK'
    u.rate = replyLang === 'en' ? 1.02 : 0.95
    let started = null
    u.onstart = () => { started = performance.now(); resolve(started) }
    u.onend = () => { if (!started) resolve(null); status('Reception · tap the button to talk') }
    u.onerror = () => resolve(null)
    setTimeout(() => { if (!started) resolve(null) }, 4000)
    speechSynthesis.speak(u)
  })
}

// ------------------------------------------------------------------ hearing (speech in) + mic level
const SR = window.SpeechRecognition || window.webkitSpeechRecognition
let rec = null, levelStop = null
async function startLevel() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const ctx = new AudioContext(), an = ctx.createAnalyser(); an.fftSize = 256
    ctx.createMediaStreamSource(stream).connect(an)
    const c = $('#level'), g = c.getContext('2d'), data = new Uint8Array(an.frequencyBinCount)
    let raf
    const draw = () => {
      an.getByteFrequencyData(data)
      g.clearRect(0, 0, c.width, c.height)
      const col = getComputedStyle(document.documentElement).getPropertyValue('--saffron').trim()
      for (let i = 0; i < 20; i++) { const v = data[i * 3] / 255, h = Math.max(4, v * c.height); g.fillStyle = col; g.fillRect(i * 10 + 1, (c.height - h) / 2, 6, h) }
      raf = requestAnimationFrame(draw)
    }
    draw()
    levelStop = () => { cancelAnimationFrame(raf); stream.getTracks().forEach((t) => t.stop()); ctx.close(); g.clearRect(0, 0, c.width, c.height) }
  } catch {}
}
function listen() {
  if (!SR) { toast('This browser has no speech recognition. Use Chrome or Edge, or type below.'); $('#typeIn').focus(); return }
  if (busy) return
  speechSynthesis?.cancel() // barge-in: talking over the receptionist stops it
  if (listening) { rec?.stop(); return }
  rec = new SR()
  rec.lang = lang === 'en' ? 'en-US' : 'ur-PK'
  rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1
  let bubble = null, finalText = '', tSpeechEnd = null, tFinal = null
  rec.onstart = () => { listening = true; phone.classList.add('listening'); status('Listening…'); startLevel() }
  rec.onspeechend = () => { tSpeechEnd = performance.now() }
  rec.onresult = (e) => {
    let interim = ''
    for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) { finalText += r[0].transcript; tFinal = performance.now() } else interim += r[0].transcript }
    const shown = (finalText + interim).trim()
    if (!bubble) bubble = addMsg('user', '')
    bubble.innerHTML = `<p class="${hasUrdu(shown) ? 'ur' : ''}">${esc(finalText)}<span class="interim">${esc(interim)}</span></p>`
    thread.scrollTop = thread.scrollHeight
  }
  rec.onerror = (e) => { if (e.error === 'not-allowed') toast('Microphone blocked. Allow it in the address bar, or type below.'); else if (e.error !== 'no-speech' && e.error !== 'aborted') toast(`Speech recognition: ${e.error}`) }
  rec.onend = () => {
    listening = false; phone.classList.remove('listening'); levelStop?.(); levelStop = null
    const text = finalText.trim()
    if (!text) { bubble?.remove(); status('Reception · tap the button to talk'); return }
    // hearing time: from the end of your speech to the final transcript (0 if the browser finalised before noticing the silence)
    const hearing = tSpeechEnd && tFinal ? Math.max(0, tFinal - tSpeechEnd) : null
    send(text, { bubble, hearing, t0: tSpeechEnd ?? tFinal ?? performance.now() })
  }
  rec.start()
}
$('#talkBtn').addEventListener('click', listen)
addEventListener('keydown', (e) => { if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); listen() } })
$('#typeForm').addEventListener('submit', (e) => { e.preventDefault(); const t = $('#typeIn').value.trim(); if (t) { $('#typeIn').value = ''; send(t, null) } })
$('#resetBtn').addEventListener('click', () => { speechSynthesis?.cancel(); history = []; thread.innerHTML = '<div class="msg bot"><p>New call. Demo Family Clinic, how can I help?</p></div>'; status('Reception · tap the button to talk') })

function addMsg(who, html) {
  const d = document.createElement('div'); d.className = `msg ${who}`; d.innerHTML = html; thread.appendChild(d); thread.scrollTop = thread.scrollHeight; return d
}

// ------------------------------------------------------------------ a turn
const STAGES = [
  ['hearing', 'Hearing', 'speech → text, in your browser', '--saffron'],
  ['network', 'Network', 'to the server and back', '--ink-3'],
  ['context', 'Free slots', 'read bookings from the database', '--line-2'],
  ['model', 'Model', 'Llama 3.3 70B writes the reply', '--brand'],
  ['rules', 'Checks', 'code validates the booking', '--ok'],
  ['voice', 'Voice start', 'text → speech starts, in your browser', '--saffron']
]
const turnsLog = []
async function send(text, heard) {
  if (busy) return
  busy = true; phone.classList.add('thinking'); status('Thinking…')
  const bubble = heard?.bubble ?? addMsg('user', `<p class="${hasUrdu(text) ? 'ur' : ''}">${esc(text)}</p>`)
  const t0 = heard?.t0 ?? performance.now()
  const tReq = performance.now()
  const wait = addMsg('bot', '<p class="interim">…</p>')
  try {
    const res = await fetch('/api/turn', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, history, voice: voiceMode, sid, prev: turnsLog.length ? turnsLog[turnsLog.length - 1] : undefined }) })
    const r = await res.json()
    const tRes = performance.now()
    if (!res.ok) throw new Error(r.error || `Error ${res.status}`)
    history.push({ role: 'user', content: text }, { role: 'assistant', content: r.say })
    status(r.outcome === 'booked' ? 'Booked · tap to talk' : 'Speaking… tap to interrupt')
    const tagTxt = { proposed: 'waiting for your yes', booked: '✓ booked', overruled: 'checked by code' }[r.outcome]
    wait.innerHTML = `<p class="${r.lang !== 'en' && hasUrdu(r.say) ? 'ur' : ''}">${esc(r.say)}</p>${tagTxt ? `<span class="tag ${r.outcome}">${tagTxt}</span>` : ''}`
    const tSpeak = performance.now()
    const tStart = await speak(r.tts, r.lang)
    const t = {
      hearing: heard?.hearing ?? null,
      network: Math.max(0, tRes - tReq - (r.ms?.server ?? 0)),
      context: r.ms?.context ?? 0, model: r.ms?.model ?? 0, rules: r.ms?.rules ?? 0,
      voice: tStart ? tStart - tSpeak : null
    }
    t.total = (heard?.hearing ?? 0) + (tRes - tReq) + (t.voice ?? 0)
    turnsLog.push(t)
    wait.insertAdjacentHTML('beforeend', mini(t))
    paintWaterfall()
  } catch (e) {
    wait.innerHTML = `<p class="err">${esc(e.message)}</p>`
    status('Reception · tap the button to talk')
  } finally { busy = false; phone.classList.remove('thinking'); thread.scrollTop = thread.scrollHeight }
}
const fmt = (ms) => (ms == null ? '—' : ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`)
function mini(t) {
  const parts = STAGES.filter(([k]) => t[k] != null && t[k] > 0)
  const sum = parts.reduce((s, [k]) => s + t[k], 0) || 1
  return `<div class="mini">${parts.map(([k, , , c]) => `<i style="width:${(100 * t[k]) / sum}%;background:var(${c})" title="${k} ${fmt(t[k])}"></i>`).join('')}</div><div class="mini-l"><span>silence after you stopped</span><span>${fmt(t.total)}</span></div>`
}
const median = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null }
function paintWaterfall() {
  const t = turnsLog[turnsLog.length - 1]
  let off = 0
  const total = STAGES.reduce((s, [k]) => s + (t[k] ?? 0), 0) || 1
  $('#wfChart').innerHTML = STAGES.map(([k, label, sub, c]) => {
    const w = t[k] ?? 0, left = off; off += w
    return `<div class="wf-row"><div class="lab"><b>${label}</b><small>${sub}</small></div><div class="wf-track">${t[k] == null ? '' : `<i style="left:${(100 * left) / total}%;width:${Math.max(0.6, (100 * w) / total)}%;background:var(${c})"></i>`}</div><span class="ms">${fmt(t[k])}</span></div>`
  }).join('') + `<div class="wf-total"><span>Silence you heard</span><span>${fmt(t.total)}</span></div>`
  $('#wfTable tbody').innerHTML = STAGES.map(([k, label, , c]) => `<tr><td><span class="sw" style="background:var(${c})"></span>${label}</td><td>${fmt(t[k])}</td><td>${fmt(median(turnsLog.map((x) => x[k])))}</td></tr>`).join('') + `<tr><td><b>Total</b></td><td><b>${fmt(t.total)}</b></td><td><b>${fmt(median(turnsLog.map((x) => x.total)))}</b></td></tr>`
  $('#wfNote').textContent = `${turnsLog.length} turn${turnsLog.length > 1 ? 's' : ''} this call. Typed turns have no hearing stage.`
}

// ------------------------------------------------------------------ test results
fetch('/eval.json').then((r) => (r.ok ? r.json() : null)).then((ev) => {
  if (!ev) return
  const s = ev.summary
  $('#testsTitle').textContent = `${s.passed} of ${s.calls} scripted calls passed.`
  $('#testsBox').innerHTML = `<div class="t-stats"><div><b>${s.passed}/${s.calls}</b><span>calls that ended the right way</span></div><div><b>${s.wrongBookings}</b><span>wrong or double bookings</span></div><div><b>${s.bookedWithoutReadBack}</b><span>bookings without a read-back</span></div><div><b>${(s.medianModelMs / 1000).toFixed(1)} s</b><span>median model time per turn</span></div></div>
    <div class="t-list">${ev.calls.map((c) => `<div class="t-item"><i class="${c.pass ? '' : 'f'}"></i><span class="${hasUrdu(c.title) ? 'ur' : ''}">${esc(c.title)}</span><small>${esc(c.lang)} · ${c.turns} turns${c.pass ? '' : ` · ${esc(c.why)}`}</small></div>`).join('')}</div>`
}).catch(() => {})
