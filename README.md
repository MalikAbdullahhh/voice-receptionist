# Bolo: a clinic receptionist that speaks English, Urdu, or both in one sentence

**Live:** https://voice.abdullahmalik.work

Call a made-up clinic in Lahore from your browser. Ask about doctors, fees and timings, and book an appointment, in English, Urdu, Roman Urdu, or all three mixed. Every turn is timed in stages, so you can see where the silence after you stop talking goes.

## How it works

1. **Hear:** the browser's speech recognition (`ur-PK` or `en-US`) turns speech into text. No audio reaches the server.
2. **Think:** one call to Llama 3.3 70B on Workers AI per turn. The prompt already holds the clinic, the doctors and every free slot for the next 6 days, so there is no second "look up availability" call.
3. **Check:** the model may only *propose* a slot. Code ([src/brain.ts](src/brain.ts)) refuses a time that isn't free, and books only the exact slot that was read back in the previous turn. The slot is the primary key in D1, so two callers can't get the same one.
4. **Speak:** the browser reads the reply aloud. With no Urdu voice on the device, the model writes the Urdu reply in Devanagari and a Hindi voice reads it: everyday spoken Urdu and Hindi sound nearly the same.

Rules in code, not just the prompt: read-back before every booking, a first name only (never a phone number or CNIC), emergencies get "call 1122", and "kal" is read as tomorrow with the date read back.

## Tests

[evals/calls.json](evals/calls.json): 20 scripted calls in English, Urdu script, Roman Urdu and mixed, including emergencies, a prompt injection, a double booking, a change of mind and a "thanks" that isn't a yes. [scripts/eval.mjs](scripts/eval.mjs) runs them against the live Worker with "now" pinned to future Mondays, and checks the booking that code actually made. Results: [public/eval.json](public/eval.json).

```bash
wrangler d1 execute voice-receptionist --local --file schema.sql
printf 'EVAL_KEY=any-secret\n' > .dev.vars && wrangler dev --port 8792
node scripts/eval.mjs --base http://localhost:8792
```

## Stack

Cloudflare Workers, Workers AI (Llama 3.3 70B), D1 (demo bookings with first names only, the slot waiting for a yes, and per-turn timings). Plain HTML, CSS and JS with the Web Speech API. No audio and no transcript is stored.

## Limits

Browser speech recognition is best in Chrome and Edge; in Chrome it runs on Google's servers. Urdu text-to-speech depends on the voices installed on the device. A real phone line needs a telephony provider streaming audio to a speech service; the booking logic stays the same.

MIT licence. See [DECISIONS.md](DECISIONS.md).
