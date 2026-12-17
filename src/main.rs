//! Serves the 11:00 page plus a tiny shared login / RSVP / chat / poke API, stored in SQLite
//! (smoke.db next to index.html).
//!
//! Run: cargo run --release -- [port]   (default 8765, loopback only; the tunnel connects locally)
//! Optional: set SMOKE_KEY=<key> to lock the API, then share the link as https://<tunnel>/#k=<key>
//! Optional: set SMOKE_ROOT=<dir> to serve the page and keep smoke.db somewhere other than this
//! repository (the default is the directory holding Cargo.toml, so a copied binary needs it).

use std::collections::HashMap;
use std::io::{Cursor, Read};
use std::net::{Ipv4Addr, Ipv6Addr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::{self, JoinHandle};
use std::time::{SystemTime, UNIX_EPOCH};

use chrono::{Local, NaiveDateTime, NaiveTime, TimeDelta, TimeZone};
use rusqlite::{params, Connection};
use serde_json::{json, Map, Value};
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

const MAX_BODY: i64 = 2048;
const MAX_TEXT: usize = 200;
const BREAKS: [&str; 4] = ["11:00", "13:00", "16:00", "18:00"]; // the page takes this list and BREAK_MINUTES from /api/state
const BREAK_MINUTES: i64 = 15;
const MAX_PRESENCE: usize = 200;
const MAX_POSTS_PER_MIN: usize = 20; // per client IP; summon sends one poke per crew member
const FIRST_CREW: [&str; 2] = ["victor", "dan"]; // who the crew starts with; grisha is left out on purpose
const MAX_CREW: i64 = 50; // the page lists the oldest users, so names added later by a spammer can't push the crew out
const KEEP_SECS: f64 = 7.0 * 24.0 * 3600.0; // the page shows the last 50 events and today's RSVPs, so older rows are never read
const WORKERS: usize = 8; // request threads per listening socket

type Body = Response<Cursor<Vec<u8>>>;

fn now() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0.0, |d| d.as_secs_f64())
}

/// `^[a-z][a-z0-9_-]{0,15}$`
fn is_name(s: &str) -> bool {
    let b = s.as_bytes();
    (1..=16).contains(&b.len())
        && b[0].is_ascii_lowercase()
        && b.iter().all(|&c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_' || c == b'-')
}

/// `^[a-z0-9-]{1,16}$`
fn is_doing(s: &str) -> bool {
    (1..=16).contains(&s.len()) && s.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
}

/// Only the page's own files, never smoke.db or the sources: `/`, `/index.html` and `/cmds/<name>.js`.
fn static_file(path: &str) -> Option<String> {
    if path == "/" || path == "/index.html" {
        return Some("index.html".into());
    }
    let name = path.strip_prefix("/cmds/")?.strip_suffix(".js")?;
    let ok = !name.is_empty()
        && name.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_' || c == b'-');
    ok.then(|| format!("cmds/{name}.js"))
}

fn unquote_plus(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let hex = |i: usize| b.get(i).and_then(|&c| (c as char).to_digit(16));
    let mut i = 0;
    while i < b.len() {
        match (b[i], hex(i + 1), hex(i + 2)) {
            (b'+', ..) => out.push(b' '),
            (b'%', Some(h), Some(l)) => {
                out.push((h * 16 + l) as u8);
                i += 2;
            }
            (c, ..) => out.push(c),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Like Python's `dict(parse_qsl(query))`: pairs without a value are dropped, the last duplicate wins.
fn parse_query(query: &str) -> HashMap<String, String> {
    query
        .split('&')
        .filter_map(|pair| {
            let (k, v) = pair.split_once('=')?;
            let v = unquote_plus(v);
            (!v.is_empty()).then(|| (unquote_plus(k), v))
        })
        .collect()
}

/// Python's `str()` of a JSON value, as the original server applied it to request fields.
fn py_str(v: Option<&Value>) -> String {
    match v {
        None => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Null) => "None".into(),
        Some(Value::Bool(b)) => (if *b { "True" } else { "False" }).into(),
        Some(other) => other.to_string(),
    }
}

/// Constant-time comparison for the API key (length is not hidden, as with hmac.compare_digest).
fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn break_time(b: &str) -> NaiveTime {
    NaiveTime::parse_from_str(b, "%H:%M").expect("BREAKS holds HH:MM times")
}

/// The end of the latest break that is already over, today or yesterday.
fn last_break_end(now: NaiveDateTime) -> Option<NaiveDateTime> {
    let today = now.date();
    let days = [today, today.pred_opt().unwrap_or(today)];
    days.iter()
        .flat_map(|day| BREAKS.iter().map(move |b| day.and_time(break_time(b)) + TimeDelta::minutes(BREAK_MINUTES)))
        .filter(|end| *end <= now)
        .max()
}

/// An answer counts for the next break, so only answers given after the previous break ended are current.
fn rsvp_since(now: NaiveDateTime) -> f64 {
    last_break_end(now)
        .and_then(|end| Local.from_local_datetime(&end).earliest())
        .map_or(0.0, |end| end.timestamp() as f64)
}

fn error(msg: &str) -> Value {
    json!({ "error": msg })
}

struct Presence {
    seen: f64,
    typing: bool,
    away: bool,
    doing: String,
}

struct App {
    db: Connection,
    presence: HashMap<String, Presence>, // transient on purpose, it is only about "right now"
    recent_posts: HashMap<String, Vec<f64>>, // client IP -> times of its POSTs in the last minute
}

impl App {
    fn open(path: &Path) -> rusqlite::Result<App> {
        App::init(Connection::open(path)?)
    }

    fn init(db: Connection) -> rusqlite::Result<App> {
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS events (
                id    INTEGER PRIMARY KEY AUTOINCREMENT,
                who   TEXT NOT NULL,
                kind  TEXT NOT NULL,
                value TEXT NOT NULL,
                at    REAL NOT NULL);
             CREATE TABLE IF NOT EXISTS users (
                name       TEXT PRIMARY KEY,
                created_at REAL NOT NULL);",
        )?;
        let tx = db.unchecked_transaction()?;
        if !tx.query_row("SELECT EXISTS (SELECT 1 FROM users)", [], |r| r.get::<_, bool>(0))? {
            // first run with a users table: the first crew, then everyone who already used the page (before the prune below)
            for name in FIRST_CREW {
                tx.execute("INSERT INTO users (name, created_at) VALUES (?1, ?2)", params![name, now()])?;
            }
            tx.execute(
                "INSERT OR IGNORE INTO users (name, created_at) SELECT who, MIN(at) FROM events GROUP BY who ORDER BY MIN(at)",
                [],
            )?;
        }
        tx.execute("CREATE INDEX IF NOT EXISTS events_kind_at ON events (kind, at)", [])?;
        // pruned at startup only; prune in add_event too if the server ever runs for weeks
        tx.execute("DELETE FROM events WHERE at < ?1", [now() - KEEP_SECS])?;
        tx.commit()?;
        Ok(App { db, presence: HashMap::new(), recent_posts: HashMap::new() })
    }

    fn add_event(&self, who: &str, kind: &str, value: &str) -> rusqlite::Result<()> {
        self.db.execute(
            "INSERT INTO events (who, kind, value, at) VALUES (?1, ?2, ?3, ?4)",
            params![who, kind, value, now()],
        )?;
        Ok(())
    }

    /// Creates the user's row the first time the name logs in; later logins leave it as it is.
    fn add_user(&self, name: &str) -> rusqlite::Result<()> {
        self.db.execute("INSERT OR IGNORE INTO users (name, created_at) VALUES (?1, ?2)", params![name, now()])?;
        Ok(())
    }

    /// Records who polled, whether they are typing, which command they run and whether their tab is hidden.
    fn check_in(&mut self, query: &HashMap<String, String>) {
        let who = query.get("who").map_or(String::new(), |w| w.to_lowercase());
        if !is_name(&who) {
            return;
        }
        let flag = |k: &str| query.get(k).is_some_and(|v| v == "1");
        let doing = query.get("doing").filter(|d| is_doing(d)).cloned().unwrap_or_default();
        let entry = Presence { seen: now(), typing: flag("typing"), away: flag("away"), doing };
        self.presence.insert(who, entry);
        if self.presence.len() > MAX_PRESENCE {
            if let Some(oldest) = min_key(&self.presence, |p| p.seen) {
                self.presence.remove(&oldest);
            }
        }
    }

    /// Counts a POST from ip unless ip is already at the limit for the last minute.
    fn is_rate_limited(&mut self, ip: &str) -> bool {
        let now = now();
        let mut times: Vec<f64> = self.recent_posts.get(ip).map_or(vec![], |t| t.iter().copied().filter(|t| now - t < 60.0).collect());
        let limited = times.len() >= MAX_POSTS_PER_MIN;
        if !limited {
            times.push(now);
        }
        self.recent_posts.insert(ip.to_owned(), times);
        if self.recent_posts.len() > MAX_PRESENCE {
            if let Some(oldest) = min_key(&self.recent_posts, |t| t.last().copied().unwrap_or(0.0)) {
                self.recent_posts.remove(&oldest);
            }
        }
        limited
    }

    fn snapshot(&self) -> rusqlite::Result<Value> {
        let mut stmt = self.db.prepare("SELECT id, who, kind, value, at FROM events ORDER BY id DESC LIMIT 50")?;
        let mut events = stmt
            .query_map([], |r| {
                Ok(json!({
                    "id": r.get::<_, i64>(0)?,
                    "who": r.get::<_, String>(1)?,
                    "kind": r.get::<_, String>(2)?,
                    "value": r.get::<_, String>(3)?,
                    "at": r.get::<_, f64>(4)?,
                }))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        events.reverse();

        let since = rsvp_since(Local::now().naive_local());
        let mut stmt = self.db.prepare("SELECT who, value FROM events WHERE kind = 'rsvp' AND at >= ?1 ORDER BY id")?;
        let mut rsvp = Map::new();
        for row in stmt.query_map([since], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
            let (who, value) = row?;
            rsvp.insert(who, Value::String(value));
        }

        let mut stmt = self.db.prepare("SELECT name FROM users ORDER BY rowid LIMIT ?1")?;
        let people = stmt.query_map([MAX_CREW], |r| r.get::<_, String>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;

        let now = now();
        let presence: Map<String, Value> = self
            .presence
            .iter()
            .map(|(who, p)| {
                let seen = json!({ "ago": (now - p.seen) as i64, "typing": p.typing, "away": p.away, "doing": p.doing });
                (who.clone(), seen)
            })
            .collect();

        Ok(json!({
            "breaks": BREAKS,
            "break_minutes": BREAK_MINUTES,
            "people": people,
            "rsvp": rsvp,
            "presence": presence,
            "events": events,
        }))
    }

    fn apply(&self, path: &str, data: &Map<String, Value>) -> rusqlite::Result<(u16, Value)> {
        let who = py_str(data.get("who")).to_lowercase();
        if !is_name(&who) {
            return Ok((400, error("bad name")));
        }
        match path {
            "/api/login" => self.add_user(&who)?,
            "/api/rsvp" => match data.get("answer").and_then(Value::as_str) {
                Some(answer @ ("yes" | "no")) => self.add_event(&who, "rsvp", answer)?,
                _ => return Ok((400, error("answer must be yes or no"))),
            },
            "/api/say" => {
                let text: String = py_str(data.get("text")).split_whitespace().collect::<Vec<_>>().join(" ").chars().take(MAX_TEXT).collect();
                if text.is_empty() {
                    return Ok((400, error("empty message")));
                }
                self.add_event(&who, "say", &text)?;
            }
            "/api/poke" => {
                let to = py_str(data.get("to")).to_lowercase();
                if !is_name(&to) {
                    return Ok((400, error("bad name")));
                }
                self.add_event(&who, "poke", &to)?;
            }
            _ => return Ok((404, error("not found"))),
        }
        Ok((200, self.snapshot()?))
    }
}

fn min_key<V>(map: &HashMap<String, V>, by: impl Fn(&V) -> f64) -> Option<String> {
    map.iter().min_by(|a, b| by(a.1).total_cmp(&by(b.1))).map(|(k, _)| k.clone())
}

struct Ctx {
    root: PathBuf,
    key: String,
    app: Mutex<App>,
}

impl Ctx {
    fn app(&self) -> MutexGuard<'_, App> {
        self.app.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name, value).expect("static header is valid")
}

fn request_header<'a>(rq: &'a Request, name: &'static str) -> Option<&'a str> {
    rq.headers().iter().find(|h| h.field.equiv(name)).map(|h| h.value.as_str())
}

fn json_response(status: u16, payload: &Value) -> Body {
    Response::from_data(serde_json::to_vec(payload).unwrap_or_default())
        .with_status_code(StatusCode(status))
        .with_header(header("Content-Type", "application/json"))
        .with_header(header("Cache-Control", "no-store"))
}

fn text_response(status: u16, text: &str) -> Body {
    Response::from_data(text.as_bytes().to_vec())
        .with_status_code(StatusCode(status))
        .with_header(header("Content-Type", "text/plain; charset=utf-8"))
}

fn db_failed(e: rusqlite::Error) -> (u16, Value) {
    eprintln!("database error: {e}");
    (500, error("server error"))
}

fn serve_static(ctx: &Ctx, path: &str) -> Body {
    let Some(rel) = static_file(path) else {
        return text_response(404, "404 not found");
    };
    match std::fs::read(ctx.root.join(&rel)) {
        Ok(bytes) => {
            let kind = if rel.ends_with(".js") { "text/javascript; charset=utf-8" } else { "text/html; charset=utf-8" };
            Response::from_data(bytes).with_header(header("Content-Type", kind))
        }
        Err(_) => text_response(404, "404 not found"),
    }
}

fn has_key(ctx: &Ctx, rq: &Request) -> bool {
    ctx.key.is_empty() || ct_eq(request_header(rq, "X-Smoke-Key").unwrap_or("").as_bytes(), ctx.key.as_bytes())
}

fn get_state(ctx: &Ctx, rq: &Request, query: &str) -> Body {
    if !has_key(ctx, rq) {
        return json_response(403, &error("bad key"));
    }
    let mut app = ctx.app();
    app.check_in(&parse_query(query));
    let (status, payload) = app.snapshot().map_or_else(db_failed, |s| (200, s));
    json_response(status, &payload)
}

fn post(ctx: &Ctx, rq: &mut Request, path: &str, ip: &str) -> Body {
    if !has_key(ctx, rq) {
        return json_response(403, &error("bad key"));
    }
    let length = match request_header(rq, "Content-Length").map(str::trim) {
        None | Some("") => 0,
        Some(v) => v.parse::<i64>().unwrap_or(-1),
    };
    if !(0..=MAX_BODY).contains(&length) {
        return json_response(413, &error("body too large"));
    }
    let mut body = Vec::new();
    if rq.as_reader().take(length as u64).read_to_end(&mut body).is_err() {
        return json_response(400, &error("bad json"));
    }
    let data = if body.is_empty() { Ok(json!({})) } else { serde_json::from_slice::<Value>(&body) };
    let Ok(Value::Object(data)) = data else {
        return json_response(400, &error("bad json"));
    };
    let mut app = ctx.app();
    let (status, payload) = if app.is_rate_limited(ip) {
        (429, error("slow down"))
    } else {
        app.apply(path, &data).unwrap_or_else(db_failed)
    };
    json_response(status, &payload)
}

fn handle(ctx: &Ctx, mut rq: Request) {
    let url = rq.url().to_owned();
    let (path, query) = url.split_once('?').unwrap_or((&url, ""));
    // behind the tunnel every request comes from loopback, so the client is the one cloudflared names
    let ip = request_header(&rq, "Cf-Connecting-Ip")
        .filter(|ip| !ip.is_empty())
        .map(str::to_owned)
        .or_else(|| rq.remote_addr().map(|a| a.ip().to_string()))
        .unwrap_or_else(|| "-".into());
    let method = rq.method().clone();
    let response = match method {
        Method::Get if path == "/api/state" => get_state(ctx, &rq, query),
        Method::Get | Method::Head => serve_static(ctx, path),
        Method::Post => post(ctx, &mut rq, path, &ip),
        _ => text_response(501, "501 unsupported method"),
    };
    let status = response.status_code().0;
    // successful polls every 2 s would flood the console; failed ones (403, 500) still show
    if status != 200 || !url.starts_with("/api/state") {
        eprintln!("{ip} - - [{}] \"{method} {url}\" {status}", Local::now().format("%d/%b/%Y %H:%M:%S"));
    }
    let _ = rq.respond(response);
}

fn spawn_workers(server: Server, ctx: &Arc<Ctx>) -> Vec<JoinHandle<()>> {
    let server = Arc::new(server);
    (0..WORKERS)
        .map(|_| {
            let (server, ctx) = (Arc::clone(&server), Arc::clone(ctx));
            thread::spawn(move || {
                for rq in server.incoming_requests() {
                    handle(&ctx, rq);
                }
            })
        })
        .collect()
}

fn main() {
    let port: u16 = match std::env::args().nth(1) {
        None => 8765,
        Some(arg) => arg.parse().unwrap_or_else(|_| {
            eprintln!("usage: smoke-break [port]");
            std::process::exit(2)
        }),
    };
    let root = std::env::var_os("SMOKE_ROOT").map_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")), PathBuf::from);
    let key = std::env::var("SMOKE_KEY").unwrap_or_default(); // empty: anyone with the link can use the API
    let db_path = root.join("smoke.db");
    let app = App::open(&db_path).unwrap_or_else(|e| {
        eprintln!("cannot open {}: {e}", db_path.display());
        std::process::exit(1)
    });
    let ctx = Arc::new(Ctx { root, key, app: Mutex::new(app) });

    // cloudflared resolves "localhost" to ::1 first, so listen on both loopbacks (never on the network)
    match Server::http(SocketAddr::from((Ipv6Addr::LOCALHOST, port))) {
        Ok(v6) => drop(spawn_workers(v6, &ctx)),
        Err(e) => println!("no IPv6 loopback ({e}), serving on 127.0.0.1 only"),
    }
    println!("Serving {} on http://localhost:{port}  (messages in smoke.db, Ctrl+C to stop)", ctx.root.display());
    if !ctx.key.is_empty() {
        println!("API locked: share the link as https://<tunnel>/#k=<SMOKE_KEY>");
    }
    let v4 = Server::http(SocketAddr::from((Ipv4Addr::LOCALHOST, port))).unwrap_or_else(|e| {
        eprintln!("cannot listen on 127.0.0.1:{port}: {e}");
        std::process::exit(1)
    });
    for worker in spawn_workers(v4, &ctx) {
        let _ = worker.join();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDate;

    fn at(d: u32, h: u32, m: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(2026, 12, d).unwrap().and_hms_opt(h, m, 0).unwrap()
    }

    fn app() -> App {
        App::init(Connection::open_in_memory().unwrap()).unwrap()
    }

    fn obj(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    fn people(app: &App) -> Vec<String> {
        serde_json::from_value(app.snapshot().unwrap()["people"].clone()).unwrap()
    }

    #[test]
    fn names_follow_the_python_patterns() {
        assert!(is_name("victor") && is_name("a") && is_name("x_1-y") && is_name("abcdefghijklmnop"));
        assert!(!is_name("") && !is_name("1abc") && !is_name("Victor") && !is_name("abcdefghijklmnopq"));
        assert!(!is_name("a b") && !is_name("vic\n"));
        assert!(is_doing("ps") && is_doing("9-lives") && !is_doing("") && !is_doing("a_b"));
    }

    #[test]
    fn only_the_page_files_are_served() {
        assert_eq!(static_file("/").as_deref(), Some("index.html"));
        assert_eq!(static_file("/index.html").as_deref(), Some("index.html"));
        assert_eq!(static_file("/cmds/fx.js").as_deref(), Some("cmds/fx.js"));
        for bad in ["/smoke.db", "/serve.py", "/cmds/.js", "/cmds/../x.js", "/cmds/a/b.js", "/cmds/X.js", "/src/main.rs", "/index.htm", "//"] {
            assert_eq!(static_file(bad), None, "{bad}");
        }
    }

    #[test]
    fn query_is_decoded_like_parse_qsl() {
        let q = parse_query("who=Vic%74or&typing=1&doing=&away&x=a+b&who=dan&bad=%zz%4");
        assert_eq!(q.get("who").map(String::as_str), Some("dan"));
        assert_eq!(q.get("typing").map(String::as_str), Some("1"));
        assert_eq!(q.get("x").map(String::as_str), Some("a b"));
        assert_eq!(q.get("bad").map(String::as_str), Some("%zz%4"));
        assert!(!q.contains_key("doing") && !q.contains_key("away"));
        assert_eq!(parse_query("w=%C3%A9").get("w").map(String::as_str), Some("é"));
    }

    #[test]
    fn rsvp_window_starts_at_the_end_of_the_previous_break() {
        assert_eq!(last_break_end(at(17, 10, 0)), Some(at(16, 18, 15)));
        assert_eq!(last_break_end(at(17, 11, 14)), Some(at(16, 18, 15)));
        assert_eq!(last_break_end(at(17, 11, 15)), Some(at(17, 11, 15)));
        assert_eq!(last_break_end(at(17, 16, 30)), Some(at(17, 16, 15)));
        assert_eq!(last_break_end(at(17, 23, 59)), Some(at(17, 18, 15)));
    }

    #[test]
    fn py_str_matches_python() {
        assert_eq!(py_str(None), "");
        assert_eq!(py_str(Some(&json!("Dan"))), "Dan");
        assert_eq!(py_str(Some(&json!(null))), "None");
        assert_eq!(py_str(Some(&json!(true))), "True");
        assert_eq!(py_str(Some(&json!(5))), "5");
    }

    #[test]
    fn key_comparison() {
        assert!(ct_eq(b"k3y", b"k3y"));
        assert!(!ct_eq(b"k3y", b"k3z") && !ct_eq(b"k3y", b"k3") && !ct_eq(b"", b"k"));
    }

    #[test]
    fn a_new_database_starts_with_the_first_crew_and_logins_append() {
        let app = app();
        assert_eq!(people(&app), ["victor", "dan"]);
        app.apply("/api/login", &obj(json!({ "who": "Grisha" }))).unwrap();
        app.apply("/api/login", &obj(json!({ "who": "victor" }))).unwrap();
        assert_eq!(people(&app), ["victor", "dan", "grisha"]);
    }

    #[test]
    fn an_old_database_keeps_everyone_who_already_used_the_page() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, who TEXT NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL, at REAL NOT NULL);",
        )
        .unwrap();
        let t = now();
        for (who, at) in [("zed", t - 10.0), ("amy", t - 20.0), ("zed", t - 30.0), ("dan", t - 40.0)] {
            db.execute("INSERT INTO events (who, kind, value, at) VALUES (?1, 'say', 'hi', ?2)", params![who, at]).unwrap();
        }
        let app = App::init(db).unwrap();
        assert_eq!(people(&app), ["victor", "dan", "zed", "amy"]);
    }

    #[test]
    fn requests_are_validated() {
        let app = app();
        let call = |path: &str, v: Value| app.apply(path, &obj(v)).unwrap();
        assert_eq!(call("/api/login", json!({})), (400, error("bad name")));
        assert_eq!(call("/api/nope", json!({ "who": "dan" })), (404, error("not found")));
        assert_eq!(call("/api/nope", json!({ "who": "1" })).0, 400);
        assert_eq!(call("/api/rsvp", json!({ "who": "dan", "answer": "maybe" })), (400, error("answer must be yes or no")));
        assert_eq!(call("/api/rsvp", json!({ "who": "dan", "answer": true })).0, 400);
        assert_eq!(call("/api/say", json!({ "who": "dan", "text": " \t\n " })), (400, error("empty message")));
        assert_eq!(call("/api/poke", json!({ "who": "dan", "to": "no one" })), (400, error("bad name")));
    }

    #[test]
    fn events_and_rsvps_show_up_in_the_snapshot() {
        let app = app();
        app.apply("/api/rsvp", &obj(json!({ "who": "dan", "answer": "no" }))).unwrap();
        app.apply("/api/rsvp", &obj(json!({ "who": "dan", "answer": "yes" }))).unwrap();
        app.apply("/api/say", &obj(json!({ "who": "dan", "text": "  smoke\n\n  now  " }))).unwrap();
        let (status, s) = app.apply("/api/poke", &obj(json!({ "who": "dan", "to": "Victor" }))).unwrap();
        assert_eq!(status, 200);
        assert_eq!(s["rsvp"], json!({ "dan": "yes" }));
        assert_eq!(s["breaks"], json!(BREAKS));
        assert_eq!(s["break_minutes"], json!(15));
        let events = s["events"].as_array().unwrap();
        let kinds: Vec<(&str, &str)> = events.iter().map(|e| (e["kind"].as_str().unwrap(), e["value"].as_str().unwrap())).collect();
        assert_eq!(kinds, [("rsvp", "no"), ("rsvp", "yes"), ("say", "smoke now"), ("poke", "victor")]);
        assert!(events.windows(2).all(|w| w[0]["id"].as_i64() < w[1]["id"].as_i64()));
    }

    #[test]
    fn chat_text_is_cut_to_200_characters() {
        let app = app();
        let (_, s) = app.apply("/api/say", &obj(json!({ "who": "dan", "text": "é".repeat(300) }))).unwrap();
        assert_eq!(s["events"][0]["value"].as_str().unwrap().chars().count(), MAX_TEXT);
    }

    #[test]
    fn snapshot_returns_the_last_50_events() {
        let app = app();
        for i in 0..60 {
            app.add_event("dan", "say", &i.to_string()).unwrap();
        }
        let s = app.snapshot().unwrap();
        let events = s["events"].as_array().unwrap();
        assert_eq!(events.len(), 50);
        assert_eq!(events[0]["value"], "10");
        assert_eq!(events[49]["value"], "59");
    }

    #[test]
    fn check_in_records_presence() {
        let mut app = app();
        app.check_in(&parse_query("who=Dan&typing=1&doing=ps"));
        app.check_in(&parse_query("who=amy&away=1&doing=Bad!"));
        app.check_in(&parse_query("who=1bad"));
        let s = app.snapshot().unwrap();
        assert_eq!(s["presence"]["dan"], json!({ "ago": 0, "typing": true, "away": false, "doing": "ps" }));
        assert_eq!(s["presence"]["amy"], json!({ "ago": 0, "typing": false, "away": true, "doing": "" }));
        assert_eq!(s["presence"].as_object().unwrap().len(), 2);
    }

    #[test]
    fn presence_forgets_the_longest_unseen_past_the_cap() {
        let mut app = app();
        for i in 0..=MAX_PRESENCE {
            app.check_in(&parse_query(&format!("who=u{i}")));
            app.presence.get_mut(&format!("u{i}")).unwrap().seen = i as f64;
        }
        app.check_in(&parse_query("who=late"));
        assert_eq!(app.presence.len(), MAX_PRESENCE);
        assert!(!app.presence.contains_key("u0") && !app.presence.contains_key("u1") && app.presence.contains_key("late"));
    }

    #[test]
    fn posts_are_limited_per_ip() {
        let mut app = app();
        for _ in 0..MAX_POSTS_PER_MIN {
            assert!(!app.is_rate_limited("1.2.3.4"));
        }
        assert!(app.is_rate_limited("1.2.3.4"));
        assert!(!app.is_rate_limited("5.6.7.8"));
        app.recent_posts.get_mut("1.2.3.4").unwrap().iter_mut().for_each(|t| *t -= 61.0);
        assert!(!app.is_rate_limited("1.2.3.4"));
    }
}
