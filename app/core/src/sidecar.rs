//! Der mitgelieferte Bot als Beiprogramm (Schnittstelle: README, Abschnitt „The bot“). Die App hält seine Standardeingabe offen:
//! schließt sie, oder stirbt die App, beendet sich der Bot. Er meldet sich mit Zeilen „@relay {JSON}“.
use serde::Deserialize;
use std::io::{BufRead, BufReader, Read};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{channel, Receiver};
use std::time::{Duration, Instant};

const PREFIX: &str = "@relay ";
/// So lange darf der Bot nach dem Schließen der Leitung aufräumen (Sprachkanal verlassen), dann wird er beendet.
const GRACE: Duration = Duration::from_secs(4);

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "event", rename_all = "lowercase")]
pub enum LocalEvent {
    Ready {
        port: u16,
        code: String,
        bot: String,
        invite: String,
        servers: u32,
    },
    Servers {
        servers: u32,
    },
    Error {
        code: String,
        message: String,
    },
    /// Der Bot heißt jetzt so (Antwort auf `rename`).
    Renamed {
        bot: String,
    },
    /// Discord hat den neuen Namen nicht angenommen; `message` ist schon in der Sprache des Bots.
    RenameFailed {
        code: String,
        message: String,
    },
    /// Nicht vom Bot gemeldet: der Prozess ist zu Ende.
    #[serde(skip)]
    Exited,
}

/// `None` für gewöhnliche Logzeilen.
pub fn parse(line: &str) -> Option<LocalEvent> {
    serde_json::from_str(line.trim_end().strip_prefix(PREFIX)?).ok()
}

/// Nur Discords Einladungsseite wird im Browser geöffnet, egal was der Bot meldet.
pub fn is_invite(url: &str) -> bool {
    url.starts_with("https://discord.com/oauth2/authorize?")
        && url.bytes().all(|b| b.is_ascii_graphic())
}

pub fn check_owner_id(raw: &str) -> Result<String, String> {
    let id = raw.trim();
    if (15..=22).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit()) {
        return Ok(id.into());
    }
    Err(crate::i18n::t("input.ownerId"))
}

/// Grobe Prüfung gegen Vertipper und das falsche Feld aus dem Entwicklerportal. Ob er stimmt, sagt erst Discord.
pub fn check_token(raw: &str) -> Result<String, String> {
    let token = raw.trim();
    let allowed = |b: u8| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_');
    if (50..=120).contains(&token.len())
        && token.bytes().all(allowed)
        && token.split('.').count() == 3
    {
        return Ok(token.into());
    }
    Err(crate::i18n::t("input.token"))
}

pub struct Sidecar {
    child: Child,
    line: Option<ChildStdin>,
    events: Receiver<LocalEvent>,
}

impl Sidecar {
    /// `command` bringt Programm und Umgebung mit; die Leitungen setzt diese Funktion.
    pub fn spawn(mut command: Command) -> std::io::Result<Self> {
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let line = child.stdin.take();
        let output = child.stdout.take();
        let (sender, events) = channel();
        std::thread::spawn(move || {
            if let Some(output) = output {
                read_events(output, |e| sender.send(e).is_ok());
            }
            let _ = sender.send(LocalEvent::Exited);
        });
        Ok(Self {
            child,
            line,
            events,
        })
    }

    /// Alles, was seit dem letzten Aufruf gemeldet wurde.
    pub fn poll(&mut self) -> Vec<LocalEvent> {
        self.events.try_iter().collect()
    }

    /// Einen Befehl an den Bot schicken (eine Zeile JSON auf seiner Standardeingabe).
    pub fn send(&mut self, command: &serde_json::Value) -> Result<(), String> {
        use std::io::Write;
        let line = self.line.as_mut().ok_or_else(|| crate::i18n::t("engine.botNotRunning"))?;
        writeln!(line, "{command}").and_then(|_| line.flush()).map_err(|e| e.to_string())
    }

    pub fn stop(&mut self) {
        self.line = None; // Leitung zu: der Bot räumt auf und geht
        let began = Instant::now();
        while began.elapsed() < GRACE {
            if !matches!(self.child.try_wait(), Ok(None)) {
                return;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Drop for Sidecar {
    fn drop(&mut self) {
        self.stop();
    }
}

/// Liest bis zum Ende. Muss auch Logzeilen abholen, sonst bliebe der Bot an einer vollen Leitung hängen.
fn read_events(output: impl Read, mut deliver: impl FnMut(LocalEvent) -> bool) {
    let mut reader = BufReader::new(output);
    let mut raw = Vec::new();
    loop {
        raw.clear();
        match reader.read_until(b'\n', &mut raw) {
            Ok(0) | Err(_) => return,
            Ok(_) => {
                if let Some(event) = parse(&String::from_utf8_lossy(&raw)) {
                    if !deliver(event) {
                        return;
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn collect(output: &[u8]) -> Vec<LocalEvent> {
        let mut found = Vec::new();
        read_events(output, |e| {
            found.push(e);
            true
        });
        found
    }

    #[test]
    fn namensmeldungen_werden_gelesen() {
        let output = b"@relay {\"event\":\"renamed\",\"bot\":\"Neu\"}\n@relay {\"event\":\"renamefailed\",\"code\":\"rate\",\"message\":\"sp\xc3\xa4ter\"}\n";
        assert_eq!(
            collect(output),
            [
                LocalEvent::Renamed { bot: "Neu".into() },
                LocalEvent::RenameFailed { code: "rate".into(), message: "später".into() }
            ]
        );
    }

    #[test]
    fn nur_gekennzeichnete_zeilen_zaehlen_auch_neben_muell() {
        let output = b"Relay h\xc3\xb6rt\n\xff\xfe kaputt\n@relay {kein json}\n@relay {\"event\":\"ready\",\"port\":5123,\"code\":\"ABCD-2345\",\"bot\":\"b#1\",\"invite\":\"https://x\",\"servers\":2}\r\n@relay {\"event\":\"exited\"}\n@relay {\"event\":\"servers\",\"servers\":3}";
        assert_eq!(
            collect(output),
            [
                LocalEvent::Ready {
                    port: 5123,
                    code: "ABCD-2345".into(),
                    bot: "b#1".into(),
                    invite: "https://x".into(),
                    servers: 2
                },
                LocalEvent::Servers { servers: 3 }
            ]
        );
    }

    #[test]
    fn nur_discords_einladungsseite_wird_geoeffnet() {
        assert!(is_invite(
            "https://discord.com/oauth2/authorize?client_id=1&scope=bot%20applications.commands"
        ));
        for bad in [
            "",
            "https://discord.com.example.org/oauth2/authorize?x",
            "http://discord.com/oauth2/authorize?x",
            "file:///etc/passwd",
            "https://discord.com/oauth2/authorize?a b",
        ] {
            assert!(!is_invite(bad), "{bad}");
        }
    }

    #[test]
    fn eingaben_pruefen() {
        assert_eq!(
            check_owner_id(" 123456789012345678 ").unwrap(),
            "123456789012345678"
        );
        for bad in ["", "ich", "1234", "12345678901234567a"] {
            assert!(check_owner_id(bad).is_err(), "{bad}");
        }
        let token = format!("{}.{}.{}", "A".repeat(26), "B".repeat(6), "c-_".repeat(13));
        assert_eq!(check_token(&format!("  {token}\n")).unwrap(), token);
        for bad in [
            "",
            "abc",
            &"x".repeat(72),
            &format!("Bot {token}"),
            &"a.b.c".repeat(20),
        ] {
            assert!(check_token(bad).is_err(), "{bad}");
        }
    }

    #[cfg(unix)]
    fn shell(script: &str) -> Sidecar {
        let mut c = Command::new("sh");
        c.args(["-c", script]);
        Sidecar::spawn(c).unwrap()
    }
    #[cfg(unix)]
    fn wait_for(s: &mut Sidecar, count: usize) -> Vec<LocalEvent> {
        let mut all = Vec::new();
        let began = Instant::now();
        while all.len() < count && began.elapsed() < Duration::from_secs(20) {
            all.extend(s.poll());
            std::thread::sleep(Duration::from_millis(10));
        }
        all
    }

    #[cfg(unix)]
    #[test]
    fn ende_wird_gemeldet_und_viel_log_blockiert_nicht() {
        let mut s = shell("i=0; while [ $i -lt 5000 ]; do echo 'eine gewoehnliche Logzeile, lang genug fuer volle Leitungen'; i=$((i+1)); done; echo '@relay {\"event\":\"servers\",\"servers\":1}'");
        assert_eq!(
            wait_for(&mut s, 2),
            [LocalEvent::Servers { servers: 1 }, LocalEvent::Exited]
        );
    }

    #[cfg(unix)]
    #[test]
    fn leitung_zu_beendet_ihn_und_haengende_werden_abgeschossen() {
        let began = Instant::now();
        shell("cat >/dev/null").stop(); // endet mit der Leitung
        assert!(began.elapsed() < Duration::from_secs(2));
        let mut stubborn = shell("exec sleep 60");
        let began = Instant::now();
        stubborn.stop();
        assert!(began.elapsed() >= GRACE && began.elapsed() < GRACE + Duration::from_secs(2));
        assert!(matches!(stubborn.child.try_wait(), Ok(Some(_))));
    }

    /// Mit dem echten, kompilierten Bot:  RELAY_BOT=/pfad/relay-bot cargo test -p relay-core echter_bot -- --ignored
    #[test]
    #[ignore = "braucht den kompilierten Bot und Netz"]
    fn echter_bot_meldet_falschen_token_und_endet() {
        let mut c = Command::new(std::env::var("RELAY_BOT").expect("RELAY_BOT"));
        c.env("RELAY_LOCAL", "1")
            .env("DISCORD_TOKEN", "ungueltig")
            .env("DISCORD_OWNER_ID", "123456789012345678")
            .env("DATA_DIR", std::env::temp_dir().join("relay-bot-test"));
        let mut s = Sidecar::spawn(c).unwrap();
        let mut all = Vec::new();
        let began = Instant::now();
        while !all.contains(&LocalEvent::Exited) && began.elapsed() < Duration::from_secs(30) {
            all.extend(s.poll());
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(
            matches!(&all[..], [LocalEvent::Error { code, .. }, LocalEvent::Exited] if code == "token"),
            "{all:?}"
        );
    }
}
