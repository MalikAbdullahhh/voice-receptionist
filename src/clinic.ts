// The demo clinic. Everything here is made up: the clinic, the doctors, the fees.
export interface Doctor { id: string; name: string; nameUr: string; role: string; roleUr: string; days: number[]; from: string; to: string; every: number; fee: number }

export const CLINIC = {
  name: 'Demo Family Clinic',
  nameUr: 'ڈیمو فیملی کلینک',
  address: '12 Sample Road, Lahore (a made-up address for this demo)',
  hours: 'Monday to Saturday, 10 am to 8 pm. Closed on Sunday.',
  emergency: 'For an emergency, call 1122 (Rescue 1122) or go to the nearest hospital emergency. Do not book an appointment.'
}

// days: 0 = Sunday … 6 = Saturday
export const DOCTORS: Doctor[] = [
  { id: 'sana', name: 'Dr. Sana Malik', nameUr: 'ڈاکٹر ثنا ملک', role: 'general physician', roleUr: 'جنرل فزیشن', days: [1, 2, 3, 4, 5, 6], from: '10:00', to: '13:00', every: 20, fee: 2000 },
  { id: 'imran', name: 'Dr. Imran Qureshi', nameUr: 'ڈاکٹر عمران قریشی', role: "children's doctor (paediatrician)", roleUr: 'بچوں کے ڈاکٹر', days: [1, 3, 5], from: '16:00', to: '19:00', every: 20, fee: 2500 },
  { id: 'hina', name: 'Dr. Hina Raza', nameUr: 'ڈاکٹر حنا رضا', role: 'skin specialist (dermatologist)', roleUr: 'جلد کی ماہر', days: [2, 4, 6], from: '17:00', to: '20:00', every: 30, fee: 3000 }
]

const PKT = 5 * 60 // minutes ahead of UTC; Pakistan has no daylight saving
const pad = (n: number) => String(n).padStart(2, '0')

/** "now" in Lahore as a date string and minutes since midnight */
export function lahoreNow(at = Date.now()) {
  const d = new Date(at + PKT * 60_000)
  return { date: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes(), weekday: d.getUTCDay() }
}
const addDays = (date: string, n: number) => new Date(Date.parse(date + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)
const weekday = (date: string) => new Date(date + 'T00:00:00Z').getUTCDay()
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
const toTime = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`

export interface Slot { doctor: string; date: string; time: string }
export const slotId = (s: Slot) => `${s.doctor}|${s.date}|${s.time}`

/** every bookable slot in the next `days` days (from now), minus the taken ones */
export function freeSlots(taken: Set<string>, days = 6, at = Date.now()): Slot[] {
  const now = lahoreNow(at)
  const out: Slot[] = []
  for (let i = 0; i < days; i++) {
    const date = addDays(now.date, i)
    for (const d of DOCTORS) {
      if (!d.days.includes(weekday(date))) continue
      for (let m = toMin(d.from); m + d.every <= toMin(d.to); m += d.every) {
        if (i === 0 && m < now.minutes + 30) continue // not in the past, and not in the next half hour
        const s = { doctor: d.id, date, time: toTime(m) }
        if (!taken.has(slotId(s))) out.push(s)
      }
    }
  }
  return out
}

/** the slot list as compact text for the prompt: one line per doctor per day */
export function slotsForPrompt(slots: Slot[]): string {
  const by = new Map<string, string[]>()
  for (const s of slots) { const k = `${s.doctor}|${s.date}`; by.set(k, [...(by.get(k) ?? []), s.time]) }
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  return [...by.entries()].map(([k, times]) => { const [doc, date] = k.split('|'); return `${doc} ${date} (${names[weekday(date)]}): ${times.join(' ')}` }).join('\n')
}

export function isRealSlot(s: Slot, at = Date.now()): boolean {
  return freeSlots(new Set(), 6, at).some((x) => slotId(x) === slotId(s))
}
