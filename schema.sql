-- the daily cap, demo bookings (made-up clinic; first names only), the appointment waiting for a yes, and per-turn timing (no text)
CREATE TABLE IF NOT EXISTS daily (day TEXT PRIMARY KEY, n INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bookings (slot TEXT PRIMARY KEY, date TEXT NOT NULL, sid TEXT NOT NULL, name TEXT, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS pending (sid TEXT PRIMARY KEY, doctor TEXT, date TEXT, time TEXT, name TEXT, ts INTEGER);
CREATE TABLE IF NOT EXISTS turns (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, lang TEXT, outcome TEXT, ms_model INTEGER, ms_server INTEGER);
-- the browser-side stages of the previous turn, sent with the next one (numbers only)
CREATE TABLE IF NOT EXISTS client_timings (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, hearing INTEGER, network INTEGER, voice INTEGER, total INTEGER, spoken INTEGER, voice_kind TEXT);
