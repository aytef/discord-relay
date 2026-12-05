//! Verbindung zum Bot: anmelden, Befehle und Opus-Pakete senden, bei Netzproblemen mit wachsender Pause neu verbinden.
use crate::i18n::{language, t as tr, tf};
use crate::protocol::{final_reason, Incoming, Outgoing, Status, VERSION};
use futures_util::{SinkExt, StreamExt};
use std::time::Duration;
use tokio::sync::{mpsc, watch};
use tokio::time::{sleep, timeout, Instant};
use tokio_tungstenite::{connect_async, tungstenite::Message};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
/// Der Bot meldet alle 2 s seinen Stand; so lange nichts heißt: Leitung tot.
const SILENCE_LIMIT: Duration = Duration::from_secs(12);
const SEND_TIMEOUT: Duration = Duration::from_secs(5);
/// Gut eine halbe Sekunde Ton. Staut sich mehr, wird verworfen statt die Verzögerung wachsen zu lassen.
pub const AUDIO_QUEUE: usize = 30;

#[derive(Debug, Clone)]
pub enum Credential {
    Code(String),
    Token(String),
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Command {
    Leave,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    Connecting,
    /// Neuer Schlüssel nach dem Koppeln: sicher speichern.
    Paired(String),
    Ready(Status),
    Status(Status),
    /// Der Bot meldet ein Problem, die Verbindung bleibt.
    Problem(String),
    /// Verbindung weg, nächster Versuch nach der Pause.
    Retrying(String, Duration),
    /// Endgültig beendet; leer = auf eigenen Wunsch.
    Closed(String),
}

pub struct Channels {
    /// Soll gesendet werden? Gilt auch über Neuverbindungen hinweg.
    pub streaming: watch::Receiver<bool>,
    pub audio: mpsc::Receiver<Vec<u8>>,
    pub commands: mpsc::Receiver<Command>,
    pub stop: watch::Receiver<bool>,
    pub events: mpsc::UnboundedSender<Event>,
}

enum End {
    Quit,
    Final(String),
    Lost(String),
}

pub fn backoff(attempt: u32) -> Duration {
    Duration::from_secs(1 << attempt.min(4)).min(Duration::from_secs(15))
}

/// Läuft, bis gestoppt wird oder neu verbinden keinen Sinn hat.
pub async fn run(url: String, mut credential: Credential, mut ch: Channels) {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let mut attempt = 0;
    loop {
        if *ch.stop.borrow() {
            break;
        }
        let _ = ch.events.send(Event::Connecting);
        let started = Instant::now();
        match session(&url, &mut credential, &mut ch).await {
            End::Quit => break,
            End::Final(reason) => {
                let _ = ch.events.send(Event::Closed(reason));
                return;
            }
            End::Lost(reason) => {
                // ein Code gilt nur einmal: ist er nicht eingelöst, nicht endlos damit weiterprobieren
                if matches!(credential, Credential::Code(_)) {
                    let _ = ch
                        .events
                        .send(Event::Closed(format!("Koppeln fehlgeschlagen: {reason}")));
                    return;
                }
                if started.elapsed() > Duration::from_secs(30) {
                    attempt = 0;
                }
                let wait = backoff(attempt);
                attempt += 1;
                let _ = ch.events.send(Event::Retrying(reason, wait));
                tokio::select! {
                    _ = sleep(wait) => {}
                    _ = stopped(&mut ch.stop) => break,
                }
            }
        }
    }
    let _ = ch.events.send(Event::Closed(String::new()));
}

async fn stopped(stop: &mut watch::Receiver<bool>) {
    while !*stop.borrow_and_update() {
        if stop.changed().await.is_err() {
            return;
        }
    }
}

async fn session(url: &str, credential: &mut Credential, ch: &mut Channels) -> End {
    let socket = tokio::select! {
        r = timeout(CONNECT_TIMEOUT, connect_async(url)) => match r {
            Ok(Ok((s, _))) => s,
            Ok(Err(e)) => return End::Lost(tf("client.connectFailed", &[("error", &e.to_string())])),
            Err(_) => return End::Lost(tr("client.connectTimeout")),
        },
        _ = stopped(&mut ch.stop) => return End::Quit,
    };
    let (mut tx, mut rx) = socket.split();

    macro_rules! send {
        ($message:expr) => {
            match timeout(SEND_TIMEOUT, tx.send($message)).await {
                Ok(Ok(())) => {}
                Ok(Err(e)) => return End::Lost(tf("client.sendFailed", &[("error", &e.to_string())])),
                Err(_) => return End::Lost(tr("client.sendStuck")),
            }
        };
    }
    macro_rules! say {
        ($outgoing:expr) => {
            send!(Message::text(
                serde_json::to_string(&$outgoing).expect("Nachricht serialisierbar")
            ))
        };
    }

    match credential {
        Credential::Code(code) => say!(Outgoing::Pair {
            version: VERSION,
            code,
            lang: language()
        }),
        Credential::Token(token) => say!(Outgoing::Hello {
            version: VERSION,
            token,
            lang: language()
        }),
    }

    let mut ready = false;
    let mut last_heard = Instant::now();
    loop {
        tokio::select! {
            incoming = rx.next() => {
                last_heard = Instant::now();
                let text = match incoming {
                    Some(Ok(Message::Text(t))) => t,
                    Some(Ok(Message::Close(frame))) => {
                        let (code, reason) = frame.map(|f| (u16::from(f.code), f.reason.to_string())).unwrap_or((1005, String::new()));
                        return match final_reason(code) {
                            Some(r) => End::Final(r),
                            None => End::Lost(tf("client.closedWith", &[("code", &code.to_string()), ("reason", &reason.to_string())])),
                        };
                    }
                    Some(Ok(_)) => continue,
                    Some(Err(e)) => return End::Lost(tf("client.error", &[("error", &e.to_string())])),
                    None => return End::Lost(tr("client.closed")),
                };
                match serde_json::from_str::<Incoming>(&text) {
                    Ok(Incoming::Paired { token }) => {
                        *credential = Credential::Token(token.clone());
                        let _ = ch.events.send(Event::Paired(token));
                    }
                    Ok(Incoming::Ready(status)) => {
                        ready = true;
                        while ch.audio.try_recv().is_ok() {} // Altes nicht nachsenden
                        let wanted = *ch.streaming.borrow_and_update();
                        let _ = ch.events.send(Event::Ready(status));
                        if wanted { say!(Outgoing::Start); } // nach einem Abbruch weiterspielen
                    }
                    Ok(Incoming::Status(status)) => { let _ = ch.events.send(Event::Status(status)); }
                    // Fehler, die zum Schließen führen, erklärt danach der Schließcode
                    Ok(Incoming::Error { code, message }) => { let _ = ch.events.send(Event::Problem(message.unwrap_or(code))); }
                    Err(_) => {}
                }
            }
            changed = ch.streaming.changed(), if ready => {
                if changed.is_err() { return End::Quit; }
                let wanted = *ch.streaming.borrow_and_update();
                if wanted { while ch.audio.try_recv().is_ok() {} say!(Outgoing::Start); } else { say!(Outgoing::Stop); }
            }
            packet = ch.audio.recv() => {
                let Some(packet) = packet else { return End::Quit };
                if ready && *ch.streaming.borrow() { send!(Message::binary(packet)); }
            }
            command = ch.commands.recv() => {
                match command {
                    Some(Command::Leave) if ready => say!(Outgoing::Leave),
                    Some(_) => {}
                    None => return End::Quit,
                }
            }
            _ = stopped(&mut ch.stop) => {
                if ready { let _ = timeout(SEND_TIMEOUT, tx.send(Message::text(serde_json::to_string(&Outgoing::Stop).unwrap_or_default()))).await; }
                let _ = timeout(SEND_TIMEOUT, tx.close()).await;
                return End::Quit;
            }
            _ = tokio::time::sleep_until(last_heard + SILENCE_LIMIT) => return End::Lost("Keine Antwort vom Bot".into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pausen_wachsen_und_sind_begrenzt() {
        let waits: Vec<u64> = (0..7).map(|a| backoff(a).as_secs()).collect();
        assert_eq!(waits, [1, 2, 4, 8, 15, 15, 15]);
    }
}
