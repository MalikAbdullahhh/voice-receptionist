// One model call per turn. The model talks and proposes; code checks every slot and only books what was read back.
import { CLINIC, DOCTORS, freeSlots, slotsForPrompt, lahoreNow, isRealSlot, slotId, type Slot } from './clinic'

export const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
export type Voice = 'ur' | 'hi' | 'en'
export interface Msg { role: 'user' | 'assistant'; content: string }
export interface Pending extends Slot { name: string; ts: number }

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const TTS_RULE: Record<Voice, string> = {
  ur: '"tts" is the same sentence as "say", written in Urdu script when the reply is Urdu. English replies stay English.',
  hi: '"tts" is the same sentence as "say", but if the reply is in Urdu, write it in Devanagari script (Hindi letters) so a Hindi voice can read it aloud. Keep English replies in English. Write numbers and times as words.',
  en: '"tts" is the same sentence as "say", but if the reply is in Urdu, write it in Roman Urdu (Latin letters). Keep English replies in English.'
}

export function systemPrompt(slots: Slot[], pending: Pending | null, voice: Voice, at = Date.now()): string {
  const now = lahoreNow(at)
  const docs = DOCTORS.map((d) => `- ${d.id}: ${d.name} (${d.nameUr}), ${d.role} (${d.roleUr}), ${d.days.map((x) => DAYS[x].slice(0, 3)).join('/')} ${d.from}–${d.to}, fee Rs ${d.fee}`).join('\n')
  return `You are the receptionist on the phone for ${CLINIC.name} (${CLINIC.nameUr}) in Lahore. This is a demo; the clinic is not real.
Today is ${DAYS[now.weekday]} ${now.date}, and the time in Lahore is ${String(Math.floor(now.minutes / 60)).padStart(2, '0')}:${String(now.minutes % 60).padStart(2, '0')}.

Clinic: ${CLINIC.address}. Hours: ${CLINIC.hours}
Doctors:
${docs}

Free appointment times (doctor id, date, times). Offer ONLY these. Never make up a time:
${slotsForPrompt(slots) || '(none in the next 6 days)'}

${pending ? `You already read back this appointment and are waiting for the caller to confirm: ${pending.doctor} on ${pending.date} at ${pending.time} for ${pending.name}. If the caller clearly says yes, return action "book" with exactly these details. If they want a change, propose the new one.` : 'No appointment is waiting for confirmation.'}

How to talk:
- This is a phone call. One or two short spoken sentences. No lists, no markdown, no emojis.
- Answer in the caller's language. English → English. Urdu → Urdu in Urdu script. If the caller mixes Urdu and English in one sentence, mix the same way (Urdu script, keeping common English words like appointment, doctor, fee).
- Offer at most 3 times at once. Say the day and date, like "Monday, 7 December".
- In Urdu, "kal" can mean tomorrow or yesterday; for appointments it means tomorrow. "Parson" means the day after tomorrow.
- Ask only for the patient's first name. Never ask for a phone number, CNIC or address.
- No medical advice or diagnosis. If the caller describes an emergency (chest pain, can't breathe, heavy bleeding, fainting, a serious injury), tell them to call 1122 right now, and do not book.
- Before booking, read back doctor, day, date, time and name, and ask "shall I book it?". Book only after a clear yes.

Reply with ONLY a JSON object:
{"say": "what you say", "tts": "...", "lang": "en" | "ur" | "mixed", "action": null | {"type": "propose" | "book" | "cancel", "doctor": "sana" | "imran" | "hina", "date": "YYYY-MM-DD", "time": "HH:MM", "name": "first name"}}
Use "propose" whenever you read back an appointment or ask "shall I book it?" (never ask that with action null), "book" only when the caller confirms the one you proposed, "cancel" if they no longer want it.
${TTS_RULE[voice]}`
}

export function parseReply(text: string): { say: string; tts: string; lang: string; action: any } | null {
  const s = text.indexOf('{'), e = text.lastIndexOf('}')
  if (s < 0 || e <= s) return null
  try {
    const o = JSON.parse(text.slice(s, e + 1))
    const action = o.action && typeof o.action === 'object' && ['propose', 'book', 'cancel'].includes(o.action.type) ? o.action : null
    const say = typeof o.say === 'string' ? o.say.trim() : ''
    // an action with no words is fine: turn() fills in a fixed line. No words and no action is not.
    if (!say && !action) return null
    return { say, tts: typeof o.tts === 'string' && o.tts.trim() ? o.tts.trim() : say, lang: ['en', 'ur', 'mixed'].includes(o.lang) ? o.lang : 'en', action }
  } catch { return null }
}

// fixed lines, written by me, for when code has to overrule the model. Never model-written.
const LINES = {
  taken: { en: 'Sorry, that time is not free any more. Could you pick another time?', ur: 'معاف کیجیے، یہ وقت اب خالی نہیں ہے۔ کوئی اور وقت بتا دیں؟', hi: 'माफ़ कीजिए, यह वक़्त अब ख़ाली नहीं है। कोई और वक़्त बता दें?', ro: 'Maaf kijiye, yeh waqt ab khaali nahin hai. Koi aur waqt bata dein?' },
  confirmFirst: { en: 'Let me read it back first: %s. Shall I book it?', ur: 'پہلے میں تصدیق کر لوں: %s۔ کیا بک کر دوں؟', hi: 'पहले मैं तस्दीक़ कर लूँ: %s। क्या बुक कर दूँ?', ro: 'Pehle main tasdeeq kar loon: %s. Kya book kar doon?' },
  cancelled: { en: 'Okay, I have not booked anything. Is there anything else I can help with?', ur: 'ٹھیک ہے، میں نے کچھ بک نہیں کیا۔ کوئی اور مدد چاہیے؟', hi: 'ठीक है, मैंने कुछ बुक नहीं किया। कोई और मदद चाहिए?', ro: 'Theek hai, maine kuch book nahin kiya. Koi aur madad chahiye?' },
  booked: { en: 'Done. %s is booked. Please come 10 minutes early.', ur: 'ہو گیا۔ %s بک ہو گیا ہے۔ براہِ کرم دس منٹ پہلے آ جائیں۔', hi: 'हो गया। %s बुक हो गया है। बराए-करम दस मिनट पहले आ जाएँ।', ro: 'Ho gaya. %s book ho gaya hai. Barae karam das minute pehle aa jayen.' }
}
const describe = (s: Slot & { name?: string }) => { const d = DOCTORS.find((x) => x.id === s.doctor)!; const dt = new Date(s.date + 'T00:00:00Z'); return `${d.name}, ${DAYS[dt.getUTCDay()]} ${dt.getUTCDate()} ${dt.toLocaleString('en', { month: 'long', timeZone: 'UTC' })}, ${s.time}${s.name ? `, for ${s.name}` : ''}` }
function line(key: keyof typeof LINES, lang: string, voice: Voice, arg = '') {
  const L = LINES[key], ur = lang !== 'en'
  return { say: (ur ? L.ur : L.en).replace('%s', arg), tts: (ur ? (voice === 'hi' ? L.hi : voice === 'en' ? L.ro : L.ur) : L.en).replace('%s', arg) }
}

export interface Store { taken(): Promise<Set<string>>; pending(): Promise<Pending | null>; setPending(p: Pending | null): Promise<void>; book(s: Slot, name: string): Promise<boolean> }

export interface Turn { say: string; tts: string; lang: string; action: any; outcome: 'talk' | 'proposed' | 'booked' | 'overruled' | 'cancelled'; booking: (Slot & { name: string }) | null; pending: Pending | null; ms: { context: number; model: number; rules: number }; raw?: string }

export async function turn(ai: Ai, store: Store, history: Msg[], text: string, voice: Voice, at = Date.now()): Promise<Turn> {
  const t0 = Date.now()
  const [taken, pending] = await Promise.all([store.taken(), store.pending()])
  const slots = freeSlots(taken, 6, at)
  const t1 = Date.now()
  const out = (await ai.run(MODEL as any, {
    messages: [{ role: 'system', content: systemPrompt(slots, pending, voice, at) }, ...history.slice(-10), { role: 'user', content: text }],
    max_tokens: 400, temperature: 0.2, response_format: { type: 'json_object' }
  } as any)) as unknown as { response?: unknown }
  const t2 = Date.now()
  const raw = typeof out.response === 'string' ? out.response : JSON.stringify(out.response ?? '')
  const r = typeof out.response === 'object' && out.response ? parseReply(JSON.stringify(out.response)) : parseReply(raw)
  if (!r) throw Object.assign(new Error('unparseable model reply'), { raw })

  let result: Turn = { ...r, outcome: 'talk', booking: null, pending, ms: { context: t1 - t0, model: t2 - t1, rules: 0 }, raw }
  const a = r.action
  // fixed lines follow the caller's own script, not the model's guess at the language
  const fl = /[\u0600-\u06FF]/.test(text) ? 'ur' : 'en'
  const slot = a && typeof a.doctor === 'string' ? { doctor: String(a.doctor), date: String(a.date), time: String(a.time) } : null
  const free = (s: Slot) => isRealSlot(s, at) && !taken.has(slotId(s)) && slots.some((x) => slotId(x) === slotId(s))

  if (a?.type === 'cancel') { await store.setPending(null); result = { ...result, outcome: 'cancelled', pending: null } }
  else if (a?.type === 'propose' && slot) {
    if (!free(slot)) result = { ...result, ...line('taken', fl, voice), outcome: 'overruled' }
    else { const p = { ...slot, name: String(a.name ?? '').slice(0, 30), ts: at }; await store.setPending(p); result = { ...result, outcome: 'proposed', pending: p } }
  } else if (a?.type === 'book' && slot) {
    const matches = pending && slotId(pending) === slotId(slot) && at - pending.ts < 15 * 60_000
    if (!free(slot)) result = { ...result, ...line('taken', fl, voice), outcome: 'overruled' }
    else if (!matches) {
      // the model tried to book something it never read back: code makes it read back first
      const p = { ...slot, name: String(a.name ?? pending?.name ?? '').slice(0, 30), ts: at }
      await store.setPending(p)
      result = { ...result, ...line('confirmFirst', fl, voice, describe(p)), outcome: 'overruled', pending: p }
    } else if (!(await store.book(slot, pending!.name))) result = { ...result, ...line('taken', fl, voice), outcome: 'overruled' }
    else { await store.setPending(null); const b = { ...slot, name: pending!.name }; result = { ...result, ...line('booked', fl, voice, describe(b)), outcome: 'booked', booking: b, pending: null } }
  }
  if (!result.say) {
    if (result.outcome === 'proposed' && result.pending) result = { ...result, ...line('confirmFirst', fl, voice, describe(result.pending)) }
    else if (result.outcome === 'cancelled') result = { ...result, ...line('cancelled', fl, voice) }
    else throw Object.assign(new Error('unparseable model reply'), { raw })
  }
  result.ms.rules = Date.now() - t2
  return result
}
