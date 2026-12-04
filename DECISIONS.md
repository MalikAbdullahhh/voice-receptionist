# Decisions

**Browser speech, not a speech API.** The account runs on Cloudflare's free plan, and its daily AI allowance is shared with four other demos. Browser speech recognition and synthesis cost nothing per turn and add no server round trip. The trade-off: quality depends on the visitor's browser and installed voices, and Chrome sends audio to Google for recognition. The page says so.

**One model call per turn.** The free slots for the next 6 days go into the prompt (about 100 slots, a few hundred tokens). A tool-calling loop would need a second call to phrase the result, which doubles the wait on a phone call.

**The model proposes, code books.** Post 02 (Break My Agent) showed that rules in a prompt get talked around. Here a booking only happens if the slot is free, real, and is the exact one read back in the previous turn. If the model jumps straight to "book", code turns it into a read-back.

**Fixed lines when code overrules.** "That time is taken" and "let me read it back first" are written in code in English, Urdu, Devanagari and Roman Urdu, never generated, so they can't promise anything.

**A Hindi voice as a stand-in.** Most laptops have no Urdu voice. Rather than read Urdu in an English voice, the model writes the reply in Devanagari for a Hindi voice. It's a stand-in, and the FAQ says so.

**No phone numbers.** A demo that collects strangers' phone numbers would be a liability. It asks for a first name, and bookings for past days are irrelevant once the day passes.
