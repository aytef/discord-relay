//! Nachrichten und Regeln aus dem Abschnitt „Protocol“ der README.
use serde::{Deserialize, Serialize};

pub const VERSION: u32 = 1;

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Outgoing<'a> {
    Pair { version: u32, code: &'a str },
    Hello { version: u32, token: &'a str },
    Start,
    Stop,
    Leave,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Status {
    #[serde(default)]
    pub streaming: bool,
    #[serde(default)]
    pub channel: Option<String>,
    #[serde(default)]
    pub buffered: u64,
    #[serde(default)]
    pub dropped: u64,
    #[serde(default)]
    pub underruns: u64,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Incoming {
    Paired {
        token: String,
    },
    Ready(Status),
    Status(Status),
    Error {
        code: String,
        #[serde(default)]
        message: Option<String>,
    },
}

/// Nach diesen Schließcodes hat neu verbinden keinen Sinn; der Text sagt, was zu tun ist.
pub fn final_reason(code: u16) -> Option<&'static str> {
    match code {
        4000 => Some("App und Bot passen nicht zusammen (Protokoll). Bitte beide aktualisieren."),
        4001 => Some("Nicht (mehr) gekoppelt oder falscher Code. Dem Bot per DM /pair schicken und neu koppeln."),
        4002 => Some("Ein anderes Gerät hat die Verbindung übernommen."),
        _ => None,
    }
}

/// Nur verschlüsselt (wss). Unverschlüsselt ausschließlich zum eigenen Rechner (Entwicklung).
pub fn check_url(raw: &str) -> Result<String, String> {
    let mut url = url::Url::parse(raw.trim())
        .map_err(|_| "Adresse ungültig, Beispiel: wss://musik.example.org/relay".to_string())?;
    let local = matches!(
        url.host_str(),
        Some("localhost") | Some("127.0.0.1") | Some("[::1]")
    );
    match url.scheme() {
        "wss" => {}
        "ws" if local => {}
        "ws" => {
            return Err(
                "Unverschlüsselt (ws://) ist nur für localhost erlaubt: bitte wss:// verwenden."
                    .into(),
            )
        }
        _ => return Err("Die Adresse muss mit wss:// beginnen.".into()),
    }
    if url.host_str().is_none() || !url.username().is_empty() || url.password().is_some() {
        return Err("Adresse ungültig (kein Benutzer oder Passwort in der Adresse).".into());
    }
    if url.path() == "/" {
        url.set_path("/relay");
    }
    Ok(url.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adressen() {
        assert_eq!(
            check_url(" wss://musik.example.org ").unwrap(),
            "wss://musik.example.org/relay"
        );
        assert_eq!(
            check_url("wss://x.example/bot/relay").unwrap(),
            "wss://x.example/bot/relay"
        );
        assert!(check_url("ws://127.0.0.1:8790").is_ok());
        for bad in [
            "ws://musik.example.org",
            "ws://localhost.evil.example",
            "https://x.example",
            "wss://user:pw@x.example",
            "musik.example.org",
            "",
        ] {
            assert!(check_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn nachrichten_wie_im_protokoll() {
        assert_eq!(
            serde_json::to_string(&Outgoing::Start).unwrap(),
            r#"{"type":"start"}"#
        );
        assert_eq!(
            serde_json::to_string(&Outgoing::Pair {
                version: 1,
                code: "AB"
            })
            .unwrap(),
            r#"{"type":"pair","version":1,"code":"AB"}"#
        );
        let m: Incoming = serde_json::from_str(r#"{"type":"ready","streaming":false,"channel":null,"buffered":0,"dropped":0,"underruns":0}"#).unwrap();
        assert!(matches!(m, Incoming::Ready(s) if s == Status::default()));
    }
}
