// Checks the live updates (WebSockets) with stand-in sockets. Needs Node 22.13+ (node:sqlite): node worker/live.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const source = readFileSync(new URL('./index.js', import.meta.url), 'utf8')
  .replace("import { DurableObject } from 'cloudflare:workers';", 'class DurableObject {}');
const { Smoke } = await import('data:text/javascript,' + encodeURIComponent(source));

let now = Date.UTC(2026, 0, 5, 9);
Date.now = () => now;
const db = new DatabaseSync(':memory:');
const sql = { exec: (q, ...args) => { const rows = db.prepare(q).all(...args); return { toArray: () => rows, [Symbol.iterator]: () => rows[Symbol.iterator]() }; } };

// what the runtime hands the object: the sockets it accepted, each with an attachment and a send()
let accepted = [];
class FakeSocket {
  constructor() { this.readyState = 1; this.sent = []; this.att = null; }
  send(m) { if (this.readyState !== 1) throw new Error('closed'); this.sent.push(JSON.parse(m)); }
  close() { this.readyState = 3; }
  serializeAttachment(a) { this.att = structuredClone(a); }
  deserializeAttachment() { return structuredClone(this.att); }
  last() { return this.sent.at(-1); }
}
globalThis.WebSocketPair = class { constructor() { this[0] = new FakeSocket(); this[1] = new FakeSocket(); } };
const OrigResponse = Response;
globalThis.Response = class extends OrigResponse {  // Node's Response refuses status 101
  constructor(body, init = {}) { super(body, init.status === 101 ? { status: 200 } : init); if (init.webSocket) this.webSocket = init.webSocket; }
};
const host = { storage: { sql }, getWebSockets: () => accepted, acceptWebSocket: ws => accepted.push(ws) };
let smoke = new Smoke(host, {});

// signs a name in the way login does, without the PIN dance: a session row and the cookie for it
async function sessionFor(name) {
  const token = name.padEnd(64, '0').replace(/[^0-9a-f]/g, 'a').slice(0, 64);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map(b => b.toString(16).padStart(2, '0')).join('');
  db.prepare('INSERT OR REPLACE INTO sessions (token_hash, name, created_at) VALUES (?, ?, ?)').run(hash, name, now / 1000);
  db.prepare('INSERT OR IGNORE INTO users (name, created_at) VALUES (?, ?)').run(name, now / 1000);
  smoke.sessions.clear(); smoke.cached = null;
  return `sb_session=${token}`;
}
async function connect(cookie = '') {
  const before = accepted.length;
  const res = await smoke.fetch(new Request('https://x/api/ws', { headers: { Upgrade: 'websocket', Cookie: cookie } }));
  assert.ok(res.webSocket, 'upgrade answered with a socket');
  return accepted[before];  // the server end, which the object talks to
}
const presence = (ws, who) => ws.last().presence[who];

// a page that connects gets the state at once; others are told it arrived
const alex = await connect(await sessionFor('alex'));
assert.equal(alex.last().t, 'state');
assert.deepEqual(presence(alex, 'alex'), { ago: 0, live: true, typing: false, away: false, doing: '' });
const guest = await connect();
assert.equal(guest.last().presence.alex.live, true, 'guests see who is here');
assert.equal(Object.keys(guest.last().presence).length, 1, 'but are not listed themselves');

// presence messages: only changes are broadcast, and only from logged-in sockets
let count = guest.sent.length;
smoke.webSocketMessage(alex, JSON.stringify({ t: 'presence', typing: true, away: false, doing: '' }));
assert.equal(guest.sent.length, count + 1);
assert.equal(presence(guest, 'alex').typing, true);
smoke.webSocketMessage(alex, JSON.stringify({ t: 'presence', typing: true, away: false, doing: '' }));
assert.equal(guest.sent.length, count + 1, 'no change, no broadcast');
smoke.webSocketMessage(alex, JSON.stringify({ t: 'presence', typing: false, away: false, doing: 'rm -rf /' }));
assert.equal(presence(guest, 'alex').doing, '', 'doing is checked like the polled one');
count = guest.sent.length;
smoke.webSocketMessage(guest, JSON.stringify({ t: 'presence', typing: true, away: false, doing: '' }));
smoke.webSocketMessage(guest, 'not json');
smoke.webSocketMessage(guest, 'x'.repeat(5000));
assert.equal(guest.sent.length, count, 'guest and junk messages change nothing');

// two tabs: away only when both are, typing when either is
const alexTab2 = await connect(await sessionFor('alex'));
smoke.webSocketMessage(alex, JSON.stringify({ t: 'presence', typing: false, away: true, doing: '' }));
assert.equal(presence(guest, 'alex').away, false, 'one tab still in front');
smoke.webSocketMessage(alexTab2, JSON.stringify({ t: 'presence', typing: false, away: true, doing: '' }));
assert.equal(presence(guest, 'alex').away, true);

// a flood is cut off at 60 messages a minute, and allowed again a minute later
const before = guest.sent.length;
for (let i = 0; i < 100; i++) smoke.webSocketMessage(alexTab2, JSON.stringify({ t: 'presence', typing: i % 2 === 0, away: true, doing: '' }));
const flood = guest.sent.length - before;
assert.ok(flood <= 60, `at most 60 broadcasts, got ${flood}`);
now += 61000;
const after = guest.sent.length;
smoke.webSocketMessage(alexTab2, JSON.stringify({ t: 'presence', typing: true, away: true, doing: 'vim' }));
assert.equal(guest.sent.length, after + 1, 'a minute later it counts again');

// a chat message reaches every socket without anyone polling
const dan = await connect(await sessionFor('dan'));
const res = await smoke.fetch(new Request('https://x/api/say', { method: 'POST', headers: { Cookie: await sessionFor('dan') }, body: JSON.stringify({ text: 'balcony?' }) }));
assert.equal(res.status, 200);
for (const ws of [alex, alexTab2, guest, dan]) assert.equal(ws.last().events.at(-1).value, 'balcony?');

// closing both of alex's tabs: gone from "here", remembered as seen, also after the object wakes up again
alex.close(); smoke.webSocketClose(alex);
assert.equal(presence(guest, 'alex').live, true, 'the other tab is still open');
alexTab2.close(); smoke.webSocketClose(alexTab2);
assert.equal(presence(guest, 'alex').live, undefined);
assert.equal(presence(guest, 'alex').ago, 0);
assert.equal(presence(guest, 'alex').left, true, 'shown as gone at once, not as a fresh check-in');
accepted = accepted.filter(ws => ws.readyState === 1);
smoke = new Smoke(host, {});  // hibernation: memory is gone, sockets and the table stay
now += 300000;
smoke.broadcast();
assert.equal(presence(guest, 'alex').ago, 300, 'seen 5 minutes ago, after waking up');
assert.equal(presence(guest, 'dan').live, true, 'open sockets survive the wake-up');

// logout closes that name's sockets, and everyone hears about it
const danCookie = await sessionFor('dan');
await smoke.fetch(new Request('https://x/api/logout', { method: 'POST', headers: { Cookie: danCookie }, body: '{}' }));
assert.equal(dan.readyState, 3, "dan's page is closed, so it reconnects as a guest");
assert.equal(presence(guest, 'dan')?.live, undefined);

console.log('live ok');
