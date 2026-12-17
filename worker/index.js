// Cloudflare port of serve.py: the static page is served as assets, /api/* lands here.
// One Durable Object holds the state, so requests run one at a time like serve.py's lock.
import { DurableObject } from 'cloudflare:workers';

const NAME = /^[a-z][a-z0-9_-]{0,15}$/;
const PIN = /^[0-9]{4}$/;
const DOING = /^[a-z0-9-]{1,16}$/;
const MAX_BODY = 2048, MAX_TEXT = 200;
const BREAKS = ['11:00', '13:00', '16:00', '18:00'];
const BREAK_MINUTES = 15;
const MAX_PRESENCE = 200, MAX_POSTS_PER_MIN = 20, MAX_CREW = 50;
const FIRST_CREW = ['victor', 'dan'];
const KEEP_SECONDS = 7 * 24 * 3600;
const COOKIE = 'sb_session';
const SESSION_SECONDS = 400 * 24 * 3600;  // browsers cap cookies at 400 days; every page load renews it
// a name nobody used for this long is free again, so a lost browser or a forgotten PIN can't keep it forever
const CLAIM_SECONDS = 30 * 24 * 3600, NO_PIN_CLAIM_SECONDS = 24 * 3600;
const PIN_TRIES = 5, PIN_LOCK_SECONDS = 3600;  // 10000 PINs at 5 guesses an hour take months
const TOUCH_SECONDS = 3600;       // how often a session in use saves that it is (every poll would be too many writes)
const LINK_SECONDS = 600, LINK_TRIES = 5;
const LINK_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';  // no 0/O or 1/I/L

const json = (status, payload) => new Response(JSON.stringify(payload), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

const cookie = (token, maxAge) =>
  `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

function withCookie(res, value) {
  res.headers.append('Set-Cookie', value);
  return res;
}

function randomToken() {
  return [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
}

function randomCode() {
  return [...crypto.getRandomValues(new Uint8Array(6))].map(b => LINK_ALPHABET[b % LINK_ALPHABET.length]).join('');
}

async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// ponytail: a plain salted hash; no hash protects 4 digits from someone who can read the database, the lock is what stops guessing
const hashPin = (who, pin) => sha256(`pin:${who}:${pin}`);

// the session token from the cookie, or '' when there is none
function cookieToken(request) {
  const m = /(?:^|;\s*)sb_session=([0-9a-f]{64})(?:;|$)/.exec(request.headers.get('Cookie') || '');
  return m ? m[1] : '';
}

function safeEqual(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export default {
  async fetch(request, env) {
    const key = env.SMOKE_KEY || '';
    if (key && !safeEqual(request.headers.get('X-Smoke-Key') || '', key)) return json(403, { error: 'bad key' });
    return env.SMOKE.get(env.SMOKE.idFromName('main')).fetch(request);
  },
};

export class Smoke extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.tz = env.TZ_NAME || 'UTC';
    this.presence = new Map();     // who -> check-in; transient on purpose
    this.recentPosts = new Map();  // ip -> POST times in the last minute
    // Every poll needs the same chat, crew and RSVPs, so they are read once and kept until something is written
    // (the free plan allows 5M rows read a day; uncached, a poll reads about 100). Lost when the object sleeps, which is fine.
    this.cached = null;            // { since, events, rsvp, people }
    this.sessions = new Map();     // token hash -> { name ('' when unknown), seen }; cleared on login and logout
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, who TEXT NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL, at REAL NOT NULL)`);
    this.sql.exec('CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, created_at REAL NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS events_kind_at ON events (kind, at)');
    // one row per logged-in browser; only the token's hash is stored. created_at is really "last used": sessionName keeps it fresh
    this.sql.exec('CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, name TEXT NOT NULL, created_at REAL NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS sessions_name ON sessions (name)');
    // a name is claimed while its PIN was used (seen) in the last CLAIM_SECONDS. Names from before PINs have no row until
    // their browser sets one; until then they are claimed while a session was used in the last NO_PIN_CLAIM_SECONDS
    this.sql.exec('CREATE TABLE IF NOT EXISTS pins (name TEXT PRIMARY KEY, hash TEXT NOT NULL, seen REAL NOT NULL, tries INTEGER NOT NULL, locked_until REAL NOT NULL)');
    // one short-lived code per name lets another device of the same person log in
    this.sql.exec('CREATE TABLE IF NOT EXISTS link_codes (name TEXT PRIMARY KEY, code TEXT NOT NULL, expires REAL NOT NULL, tries INTEGER NOT NULL)');
    if (!this.sql.exec('SELECT 1 FROM users LIMIT 1').toArray().length)
      for (const name of FIRST_CREW) this.sql.exec('INSERT INTO users (name, created_at) VALUES (?, ?)', name, Date.now() / 1000);
    this.sql.exec('DELETE FROM events WHERE at < ?', Date.now() / 1000 - KEEP_SECONDS);
  }

  addEvent(who, kind, value) {
    this.sql.exec('INSERT INTO events (who, kind, value, at) VALUES (?, ?, ?, ?)', who, kind, value, Date.now() / 1000);
    this.cached = null;
  }

  // An answer counts for the next break, so only answers after the previous break ended are current.
  rsvpSince(nowMs) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone: this.tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    }).formatToParts(nowMs).map(x => [x.type, +x.value]));
    const wallNow = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const offset = Math.round((wallNow - nowMs) / 60000) * 60000;  // tz offset at "now"
    const ends = [];
    for (const back of [0, 1]) for (const b of BREAKS) {
      const [h, m] = b.split(':').map(Number);
      ends.push(Date.UTC(p.year, p.month - 1, p.day - back, h, m + BREAK_MINUTES) - offset);
    }
    return Math.max(...ends.filter(e => e <= nowMs)) / 1000;
  }

  // presence comes from the session, so nobody can show up as someone else
  checkIn(who, q) {
    if (!who) return;
    const doing = q.get('doing') || '';
    this.presence.delete(who);
    this.presence.set(who, { seen: Date.now() / 1000, typing: q.get('typing') === '1', away: q.get('away') === '1', doing: DOING.test(doing) ? doing : '' });
    if (this.presence.size > MAX_PRESENCE) this.presence.delete(this.presence.keys().next().value);  // oldest check-in
  }

  isRateLimited(ip) {
    const now = Date.now() / 1000;
    const times = (this.recentPosts.get(ip) || []).filter(t => now - t < 60);
    const limited = times.length >= MAX_POSTS_PER_MIN;
    this.recentPosts.delete(ip);
    this.recentPosts.set(ip, limited ? times : [...times, now]);
    if (this.recentPosts.size > MAX_PRESENCE) this.recentPosts.delete(this.recentPosts.keys().next().value);
    return limited;
  }

  snapshot() {
    const since = this.rsvpSince(Date.now());  // changes when a break ends, which also starts a fresh RSVP list
    if (!this.cached || this.cached.since !== since) {
      const events = this.sql.exec('SELECT id, who, kind, value, at FROM events ORDER BY id DESC LIMIT 50').toArray().reverse();
      const rsvp = {};
      for (const r of this.sql.exec("SELECT who, value FROM events WHERE kind = 'rsvp' AND at >= ? ORDER BY id", since))
        rsvp[r.who] = r.value;
      const people = this.sql.exec('SELECT name FROM users ORDER BY rowid LIMIT ?', MAX_CREW).toArray().map(r => r.name);
      this.cached = { since, events, rsvp, people };
    }
    const { events, rsvp, people } = this.cached;
    const now = Date.now() / 1000, presence = {};
    for (const [who, p] of this.presence) presence[who] = { ago: Math.floor(now - p.seen), typing: p.typing, away: p.away, doing: p.doing };
    return { breaks: BREAKS, break_minutes: BREAK_MINUTES, people, rsvp, presence, events };
  }

  sessionName(tokenHash) {
    if (!tokenHash) return '';
    let session = this.sessions.get(tokenHash);
    if (!session) {
      session = this.sql.exec('SELECT name, created_at AS seen FROM sessions WHERE token_hash = ?', tokenHash).toArray()[0] || { name: '', seen: 0 };
      if (this.sessions.size >= 1000) this.sessions.clear();  // made-up cookies can't grow it without bound
      this.sessions.set(tokenHash, session);
    }
    const now = Date.now() / 1000;
    if (session.name && now - session.seen > TOUCH_SECONDS) {
      this.sql.exec('UPDATE sessions SET created_at = ? WHERE token_hash = ?', now, tokenHash);
      this.sql.exec('UPDATE pins SET seen = ? WHERE name = ?', now, session.name);
      session.seen = now;
    }
    return session.name;
  }

  savePin(who, hash) {
    this.sql.exec('INSERT OR REPLACE INTO pins (name, hash, seen, tries, locked_until) VALUES (?, ?, ?, 0, 0)', who, hash, Date.now() / 1000);
  }

  // Claims `who` for this browser. A free name needs a new PIN; a claimed one its PIN or a code from `link` on a device that has it.
  // Everything after the hashing runs without an await, so two browsers can't both claim the same free name.
  async login(data, token, tokenHash) {
    const who = String(data.who ?? '').toLowerCase();
    if (!NAME.test(who)) return json(400, { error: 'bad name' });
    const pin = String(data.pin ?? ''), pinHash = PIN.test(pin) ? await hashPin(who, pin) : '';
    const fresh = randomToken(), freshHash = await sha256(fresh);  // hashed up front: no await below this line
    const now = Date.now() / 1000;
    const current = this.sessionName(tokenHash);
    const saved = this.sql.exec('SELECT hash, seen, tries, locked_until FROM pins WHERE name = ?', who).toArray()[0];
    if (current === who) return withCookie(json(200, { ...this.snapshot(), pin: !!saved }), cookie(token, SESSION_SECONDS));  // renews the cookie
    const claimed = saved ? saved.seen > now - CLAIM_SECONDS
      : this.sql.exec('SELECT 1 FROM sessions WHERE name = ? AND created_at > ? LIMIT 1', who, now - NO_PIN_CLAIM_SECONDS).toArray().length > 0;
    const code = String(data.code ?? '').trim().toUpperCase();
    if (!claimed) {
      if (!pinHash) return json(409, { error: 'pick a pin' });
      this.sql.exec('DELETE FROM sessions WHERE name = ?', who);  // only idle ones are left: log them out
      this.savePin(who, pinHash);
    } else if (code) {
      const link = this.sql.exec('SELECT code, expires, tries FROM link_codes WHERE name = ?', who).toArray()[0];
      if (!link || link.expires < now || !safeEqual(code, link.code)) {
        if (link && link.tries + 1 >= LINK_TRIES) this.sql.exec('DELETE FROM link_codes WHERE name = ?', who);
        else if (link) this.sql.exec('UPDATE link_codes SET tries = tries + 1 WHERE name = ?', who);
        return json(403, { error: 'bad code' });
      }
      this.sql.exec('DELETE FROM link_codes WHERE name = ?', who);
    } else {
      if (!saved) return json(409, { error: 'name taken' });
      if (!pin) return json(409, { error: 'pin needed' });
      if (saved.locked_until > now) return json(429, { error: 'pin locked' });
      if (!safeEqual(pinHash, saved.hash)) {
        const lock = saved.tries + 1 >= PIN_TRIES;
        this.sql.exec('UPDATE pins SET tries = ?, locked_until = ? WHERE name = ?', lock ? 0 : saved.tries + 1, lock ? now + PIN_LOCK_SECONDS : 0, who);
        return json(403, { error: 'wrong pin' });
      }
      this.savePin(who, pinHash);  // resets the tries
    }
    if (current) this.sql.exec('DELETE FROM sessions WHERE token_hash = ?', tokenHash);  // switching names logs the old one out
    this.sql.exec('INSERT INTO sessions (token_hash, name, created_at) VALUES (?, ?, ?)', freshHash, who, now);
    this.sql.exec('INSERT OR IGNORE INTO users (name, created_at) VALUES (?, ?)', who, now);
    this.sessions.clear();
    this.cached = null;  // a new name joins the crew
    return withCookie(json(200, { ...this.snapshot(), pin: !claimed || !!saved }), cookie(fresh, SESSION_SECONDS));
  }

  apply(path, who, data) {
    if (path === '/api/link') {
      const code = randomCode();
      this.sql.exec('INSERT OR REPLACE INTO link_codes (name, code, expires, tries) VALUES (?, ?, ?, 0)', who, code, Date.now() / 1000 + LINK_SECONDS);
      return json(200, { code, expires_in: LINK_SECONDS });
    }
    if (path === '/api/rsvp') {
      if (data.answer !== 'yes' && data.answer !== 'no') return json(400, { error: 'answer must be yes or no' });
      this.addEvent(who, 'rsvp', data.answer);
    } else if (path === '/api/say') {
      const text = String(data.text ?? '').split(/\s+/).filter(Boolean).join(' ').slice(0, MAX_TEXT);
      if (!text) return json(400, { error: 'empty message' });
      this.addEvent(who, 'say', text);
    } else if (path === '/api/poke') {
      const to = String(data.to ?? '').toLowerCase();
      if (!NAME.test(to)) return json(400, { error: 'bad name' });
      this.addEvent(who, 'poke', to);
    } else return json(404, { error: 'not found' });
    return json(200, this.snapshot());
  }

  async fetch(request) {
    const url = new URL(request.url);
    const token = cookieToken(request);
    const tokenHash = token ? await sha256(token) : '';
    if (request.method === 'GET') {
      if (url.pathname !== '/api/state') return json(404, { error: 'not found' });
      this.checkIn(this.sessionName(tokenHash), url.searchParams);
      return json(200, this.snapshot());
    }
    if (request.method !== 'POST') return json(405, { error: 'method not allowed' });
    const body = await request.text();
    if (new TextEncoder().encode(body).length > MAX_BODY) return json(413, { error: 'body too large' });
    let data;
    try { data = body ? JSON.parse(body) : {}; } catch { return json(400, { error: 'bad json' }); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return json(400, { error: 'bad json' });
    if (this.isRateLimited(request.headers.get('CF-Connecting-IP') || 'unknown')) return json(429, { error: 'slow down' });
    if (url.pathname === '/api/login') return this.login(data, token, tokenHash);
    if (url.pathname === '/api/logout') {
      // every browser with this name, so a login nobody can reach any more can't keep it claimed
      this.sql.exec('DELETE FROM sessions WHERE name = ?', this.sessionName(tokenHash));
      this.sessions.clear();
      return withCookie(json(200, this.snapshot()), cookie('', 0));
    }
    // writes act as the session's name; a `who` in the body is ignored (serve.py still reads it)
    const who = this.sessionName(tokenHash);
    if (!who) return json(401, { error: 'login first' });
    if (url.pathname === '/api/pin') {  // no old PIN needed: a logged-in browser is how a forgotten one gets replaced
      const pin = String(data.pin ?? '');
      if (!PIN.test(pin)) return json(400, { error: 'a PIN is 4 digits' });
      this.savePin(who, await hashPin(who, pin));
      return json(200, { pin: true });
    }
    return this.apply(url.pathname, who, data);
  }
}
