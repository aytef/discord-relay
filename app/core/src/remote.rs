//! Soundboard per Handy: ein kleiner Webserver im lokalen Netz. Er liefert eine Seite mit den Knöpfen und nimmt „abspielen“ und „alle stoppen“
//! an, sonst nichts (Klänge anlegen, Tastenkürzel, Einstellungen bleiben am PC).
//!
//! Zugang: ein zufälliger Code, der nur im Teil nach `#` der Adresse steht (der geht nie an einen Server oder in ein Protokoll) und mit jeder Anfrage
//! als `Authorization: Bearer` mitkommt. Der Code steht im QR-Code des Soundboards. Der Server spricht schlichtes HTTP: Verschlüsselung (Reverse Proxy,
//! VPN) ist Sache dessen, der ihn erreichbar macht; dafür gibt es die „öffentliche Adresse“, die der QR-Code dann statt der lokalen enthält.
use crate::i18n::{language, t};
use crate::soundboard::Store;
use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tiny_http::{Header, Method, Request, Response};

const PAGE: &str = include_str!("remote_page.html");
const WORKERS: usize = 4;
/// Nach so vielen Fehlversuchen in einer Minute wird eine Minute lang alles abgewiesen (der Code ist ohnehin nicht zu erraten).
const MAX_FAILURES: u32 = 20;

/// Ein neuer Zugangscode: 128 Bit aus dem Zufallsgenerator des Betriebssystems, hexadezimal.
pub fn new_token() -> String {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).expect("Zufallsgenerator des Betriebssystems");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Die Adresse dieses Rechners im lokalen Netz. Es wird nichts gesendet: `connect` bei UDP wählt nur die Route.
pub fn lan_ip() -> Option<IpAddr> {
    // die Oberfläche fragt oft; die Adresse ändert sich selten
    static CACHE: Mutex<Option<(Instant, Option<IpAddr>)>> = Mutex::new(None);
    let mut cache = CACHE.lock().unwrap();
    if let Some((at, ip)) = *cache {
        if at.elapsed() < Duration::from_secs(10) {
            return ip;
        }
    }
    let ip = find_lan_ip();
    *cache = Some((Instant::now(), ip));
    ip
}

fn find_lan_ip() -> Option<IpAddr> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:9").ok()?;
    let ip = socket.local_addr().ok()?.ip();
    (!ip.is_unspecified() && !ip.is_loopback()).then_some(ip)
}

/// Adresse zum Öffnen am Handy samt Code: die öffentliche Adresse, falls eingetragen, sonst die lokale.
pub fn access_url(public_url: &str, port: u16, token: &str) -> String {
    let base = public_url.trim().trim_end_matches('/');
    if !base.is_empty() {
        return format!("{base}/#{token}");
    }
    let host = lan_ip().map(|ip| ip.to_string()).unwrap_or_else(|| "127.0.0.1".into());
    format!("http://{host}:{port}/#{token}")
}

/// Der QR-Code zu einer Adresse als SVG (schwarz auf weiß mit Rand, damit er sich auch im dunklen Fenster lesen lässt).
pub fn qr_svg(text: &str) -> Result<String, String> {
    let code = qrcode::QrCode::new(text.as_bytes()).map_err(|e| e.to_string())?;
    Ok(code
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(220, 220)
        .quiet_zone(true)
        .dark_color(qrcode::render::svg::Color("#000000"))
        .light_color(qrcode::render::svg::Color("#ffffff"))
        .build())
}

pub struct Reply {
    pub status: u16,
    pub content_type: &'static str,
    pub body: Vec<u8>,
}

impl Reply {
    fn json(status: u16, value: serde_json::Value) -> Self {
        Self { status, content_type: "application/json", body: value.to_string().into_bytes() }
    }
    fn message(status: u16, text: String) -> Self {
        Self::json(status, serde_json::json!({ "message": text }))
    }
    fn empty(status: u16) -> Self {
        Self { status, content_type: "text/plain", body: Vec::new() }
    }
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// Die Seite in der Sprache der App.
fn page() -> String {
    let texts = serde_json::json!({
        "empty": t("remote.empty"),
        "groupEmpty": t("remote.groupEmpty"),
        "notStreaming": t("remote.notStreaming"),
        "noAccess": t("remote.noAccess"),
        "offline": t("remote.offline"),
    })
    .to_string()
    .replace('<', "\\u003c"); // kein "</script>" aus einem Text
    PAGE.replace("{{lang}}", &escape(language()))
        .replace("{{title}}", &escape(&t("remote.title")))
        .replace("{{stopAll}}", &escape(&t("remote.stopAll")))
        .replace("{{connecting}}", &escape(&t("remote.connecting")))
        .replace("{{texts}}", &texts)
}

/// Gleich lang prüfen, damit die Antwortzeit nichts über den Code verrät.
fn same(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    let mut diff = (a.len() != b.len()) as u8;
    for i in 0..a.len().max(b.len()) {
        diff |= a.get(i).copied().unwrap_or(0) ^ b.get(i).copied().unwrap_or(0);
    }
    diff == 0
}

/// Die Antwort auf eine Anfrage. `bearer` ist der Code aus dem Kopf `Authorization: Bearer …`.
pub fn route(store: &Store, method: &str, path: &str, bearer: Option<&str>) -> Reply {
    let path = path.split(['?', '#']).next().unwrap_or("");
    if path == "/" || path == "/index.html" {
        return if method == "GET" {
            Reply { status: 200, content_type: "text/html; charset=utf-8", body: page().into_bytes() }
        } else {
            Reply::empty(405)
        };
    }
    if !path.starts_with("/api/") {
        return Reply::empty(404);
    }
    let token = store.remote().token;
    if token.is_empty() || !bearer.is_some_and(|b| same(b, &token)) {
        return Reply::message(401, t("remote.noAccess"));
    }
    match (method, path) {
        ("GET", "/api/state") => Reply::json(200, store.remote_view()),
        ("POST", "/api/stop") => {
            store.stop_all();
            Reply::empty(204)
        }
        ("POST", p) if p.starts_with("/api/play/") => {
            let id = &p["/api/play/".len()..];
            if id.is_empty() || !id.bytes().all(|b| b.is_ascii_alphanumeric()) {
                return Reply::empty(404);
            }
            match store.play(id) {
                Ok(()) => Reply::empty(204),
                Err(message) => Reply::message(409, message),
            }
        }
        ("GET" | "POST", _) => Reply::empty(404),
        _ => Reply::empty(405),
    }
}

/// Der laufende Server; beim Wegwerfen hört er auf.
pub struct Server {
    inner: Arc<tiny_http::Server>,
    stop: Arc<AtomicBool>,
    pub addr: SocketAddr,
}

impl Server {
    /// Auf `addr` lauschen (z. B. `0.0.0.0:8787`; Port 0 sucht einen freien).
    pub fn start(addr: &str, store: Arc<Store>) -> Result<Self, String> {
        let inner = Arc::new(tiny_http::Server::http(addr).map_err(|e| e.to_string())?);
        let bound = inner.server_addr().to_ip().ok_or("no address")?;
        let stop = Arc::new(AtomicBool::new(false));
        let failures = Arc::new(Mutex::new((0u32, Instant::now())));
        for _ in 0..WORKERS {
            let (server, store, stop, failures) = (inner.clone(), store.clone(), stop.clone(), failures.clone());
            std::thread::spawn(move || {
                for request in server.incoming_requests() {
                    if stop.load(Ordering::Relaxed) {
                        break;
                    }
                    serve(&store, request, &failures);
                }
            });
        }
        Ok(Self { inner, stop, addr: bound })
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        for _ in 0..WORKERS {
            self.inner.unblock(); // weckt je einen Arbeiter, der auf eine Anfrage wartet
        }
    }
}

fn header(request: &Request, name: &str) -> Option<String> {
    request.headers().iter().find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name)).map(|h| h.value.to_string())
}

fn serve(store: &Store, request: Request, failures: &Mutex<(u32, Instant)>) {
    let method = match request.method() {
        Method::Get => "GET",
        Method::Post => "POST",
        _ => "OTHER",
    };
    let path = request.url().to_string();
    let bearer = header(&request, "Authorization").and_then(|v| v.strip_prefix("Bearer ").map(str::to_owned));
    // Eine Seite von woanders kann nichts auslösen: der Code muss als Authorization-Kopf kommen, und das lässt der Browser über Seiten hinweg nicht zu.
    let limited = {
        let mut f = failures.lock().unwrap();
        if f.1.elapsed() > Duration::from_secs(60) {
            *f = (0, Instant::now());
        }
        f.0 >= MAX_FAILURES
    };
    let reply = if limited {
        Reply::empty(429)
    } else {
        let reply = route(store, method, &path, bearer.as_deref());
        if reply.status == 401 {
            failures.lock().unwrap().0 += 1;
        }
        reply
    };
    let mut response = Response::from_data(reply.body).with_status_code(reply.status);
    for (name, value) in [
        ("Content-Type", reply.content_type),
        ("Cache-Control", "no-store"),
        ("X-Content-Type-Options", "nosniff"),
        ("Referrer-Policy", "no-referrer"),
        ("X-Frame-Options", "DENY"),
        // die Seite hat ein eigenes Skript und Stil; nach außen darf sie nichts laden
        ("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'"),
    ] {
        if let Ok(h) = Header::from_bytes(name, value) {
            response.add_header(h);
        }
    }
    let _ = request.respond(response);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::soundboard::tests::Fixture;
    use std::io::{Read, Write};
    use std::net::TcpStream;

    fn setup(name: &str) -> (Fixture, String, String) {
        let f = Fixture::new(name);
        let sound = f.store.add(&f.source("Air Horn.wav", 0.5)).unwrap();
        f.store.set_remote(true, 8787, "").unwrap();
        let token = f.store.remote().token;
        (f, sound.id, token)
    }

    #[test]
    fn die_seite_kommt_ohne_zugang_und_ohne_leere_stellen() {
        let (f, _, token) = setup("page");
        let reply = route(&f.store, "GET", "/", None);
        let html = String::from_utf8(reply.body).unwrap();
        assert_eq!((reply.status, reply.content_type), (200, "text/html; charset=utf-8"));
        assert!(!html.contains("{{"), "ein Platzhalter blieb stehen");
        assert!(!html.contains(&token), "der Code gehört nicht in die Seite");
        assert_eq!(route(&f.store, "POST", "/", None).status, 405);
        assert_eq!(route(&f.store, "GET", "/index.html?x=1", None).status, 200);
    }

    #[test]
    fn die_schnittstelle_braucht_den_code() {
        let (f, _, token) = setup("auth");
        for bearer in [None, Some(""), Some("falsch"), Some(&token[..31])] {
            assert_eq!(route(&f.store, "GET", "/api/state", bearer).status, 401, "{bearer:?}");
        }
        assert_eq!(route(&f.store, "GET", "/api/state", Some(&token)).status, 200);
        // neuer Code: der alte ist sofort ungültig
        f.store.new_remote_token().unwrap();
        assert_eq!(route(&f.store, "GET", "/api/state", Some(&token)).status, 401);
        // nie eingeschaltet: es gibt keinen Code, auch ein leerer öffnet nichts
        let off = Fixture::new("auth-off");
        assert_eq!(route(&off.store, "GET", "/api/state", Some("")).status, 401);
    }

    #[test]
    fn die_handy_ansicht_zeigt_nur_was_sie_soll() {
        let (f, id, token) = setup("view");
        f.store.update(&id, "Air Horn", "Ctrl+KeyA", 1.0).unwrap();
        let group = f.store.add_group("Memes").unwrap();
        f.store.move_sound(&id, &group.id, None).unwrap();
        let reply = route(&f.store, "GET", "/api/state", Some(&token));
        let text = String::from_utf8(reply.body).unwrap();
        let json: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(json["sounds"][0]["name"], "Air Horn");
        assert_eq!(json["sounds"][0]["group"], group.id);
        assert_eq!(json["groups"][0]["name"], "Memes");
        assert_eq!(json["streaming"], false);
        for secret in ["Ctrl+KeyA", "shortcut", ".wav", &token, "volume"] {
            assert!(!text.contains(secret), "{secret} gehört nicht in die Antwort");
        }
    }

    #[test]
    fn abspielen_und_stoppen() {
        let (f, id, token) = setup("play");
        let play = |id: &str| route(&f.store, "POST", &format!("/api/play/{id}"), Some(&token));
        // ohne laufende Übertragung: verständliche Meldung
        let busy = play(&id);
        assert_eq!(busy.status, 409);
        assert!(String::from_utf8(busy.body).unwrap().contains("Start"));
        f.switch.start().unwrap();
        assert_eq!(play(&id).status, 204);
        assert_eq!(f.board.playing().len(), 1);
        assert_eq!(route(&f.store, "POST", "/api/stop", Some(&token)).status, 204);
        assert!(f.board.playing().is_empty());
        // unbekannt, ungültig, falsche Methode, Pfade außerhalb
        assert_eq!(play("gibtesnicht").status, 409);
        assert_eq!(play("../../etc").status, 404);
        assert_eq!(play("").status, 404);
        assert_eq!(route(&f.store, "GET", &format!("/api/play/{id}"), Some(&token)).status, 404);
        assert_eq!(route(&f.store, "DELETE", "/api/state", Some(&token)).status, 405);
        assert_eq!(route(&f.store, "GET", "/geheim", None).status, 404);
    }

    #[test]
    fn code_vergleich_und_zugangsdaten() {
        assert!(same("abc", "abc") && !same("abc", "abd") && !same("abc", "abcd") && !same("", "a"));
        let (a, b) = (new_token(), new_token());
        assert_eq!((a.len(), a.chars().all(|c| c.is_ascii_hexdigit())), (32, true));
        assert_ne!(a, b);
        assert_eq!(access_url("https://sb.example.org/", 1, "T"), "https://sb.example.org/#T");
        assert!(access_url("", 8787, "T").ends_with(":8787/#T"));
        let svg = qr_svg("http://192.168.0.5:8787/#abc").unwrap();
        assert!(svg.starts_with("<?xml") || svg.contains("<svg"), "{}", &svg[..40]);
    }

    #[test]
    fn einstellungen_des_zugangs() {
        let f = Fixture::new("remote-cfg");
        assert!(!f.store.remote().enabled && f.store.remote().token.is_empty());
        assert!(f.store.set_remote(true, 80, "").is_err());
        assert!(f.store.set_remote(true, 8787, "ftp://x").is_err());
        assert!(f.store.set_remote(true, 8787, "https://a b").is_err());
        let first = f.store.set_remote(true, 9000, " https://sb.example.org/ ").unwrap();
        assert_eq!((first.port, first.public_url.as_str(), first.token.len()), (9000, "https://sb.example.org/", 32));
        // erneutes Speichern behält den Code
        assert_eq!(f.store.set_remote(true, 9001, "").unwrap().token, first.token);
        f.store.set_remote(false, 9001, "").unwrap();
        assert_eq!(f.store.state().remote.url, "");
        // gespeichert
        let again = Fixture::at(f.dir.clone());
        assert_eq!((again.store.remote().port, again.store.remote().token), (9001, first.token));
        std::mem::forget(again);
    }

    fn request(addr: SocketAddr, raw: &str) -> (u16, String, String) {
        let mut stream = TcpStream::connect(addr).unwrap();
        stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        stream.write_all(raw.as_bytes()).unwrap();
        let mut text = String::new();
        stream.read_to_string(&mut text).unwrap();
        let (head, body) = text.split_once("\r\n\r\n").unwrap_or((&text, ""));
        let status = head.split_whitespace().nth(1).unwrap().parse().unwrap();
        (status, head.to_string(), body.to_string())
    }

    #[test]
    fn der_echte_server_antwortet_schuetzt_sich_und_hoert_auf() {
        let (f, id, token) = setup("server");
        f.switch.start().unwrap();
        let server = Server::start("127.0.0.1:0", f.store.clone()).unwrap();
        let get = |auth: &str| request(server.addr, &format!("GET /api/state HTTP/1.1\r\nHost: x\r\n{auth}Connection: close\r\n\r\n"));
        let (status, head, body) = get(&format!("Authorization: Bearer {token}\r\n"));
        assert_eq!(status, 200);
        assert!(body.contains("Air Horn"), "{body}");
        let lower = head.to_lowercase();
        assert!(lower.contains("cache-control: no-store") && lower.contains("content-security-policy") && lower.contains("x-content-type-options: nosniff"), "{head}");
        let (status, _, _) = request(server.addr, &format!("POST /api/play/{id} HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer {token}\r\nConnection: close\r\n\r\n"));
        assert_eq!(status, 204);
        assert_eq!(f.board.playing().len(), 1);
        // Seite von woanders (Origin) mit falschem Code: abgewiesen; zu viele Fehlversuche sperren auch den richtigen Code kurz
        for _ in 0..MAX_FAILURES {
            assert_eq!(get("Authorization: Bearer falsch\r\n").0, 401);
        }
        assert_eq!(get("Authorization: Bearer falsch\r\n").0, 429);
        assert_eq!(get(&format!("Authorization: Bearer {token}\r\n")).0, 429);
        let addr = server.addr;
        drop(server);
        std::thread::sleep(Duration::from_millis(300));
        assert!(TcpStream::connect_timeout(&addr, Duration::from_millis(500)).is_err(), "der Port sollte frei sein");
    }
}
