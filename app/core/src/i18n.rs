//! Texts of the app's Rust side (tray menu, error messages, hints) in several languages. A language is one JSON file in
//! `locales/`: the file name is the language code (`de.json`), `_name` its name. Adding a language means adding that file;
//! `en.json` is the reference every other file is checked against in the tests.
//!
//! The user interface (app/ui) has its own texts and tells this module which language is active (command `set_language`).
use std::collections::HashMap;
use std::sync::{OnceLock, RwLock};

include!(concat!(env!("OUT_DIR"), "/locales.rs"));

/// The language every missing text and every unknown language falls back to.
pub const FALLBACK: &str = "en";

type Catalog = HashMap<String, String>;

fn catalogs() -> &'static HashMap<&'static str, Catalog> {
    static ALL: OnceLock<HashMap<&'static str, Catalog>> = OnceLock::new();
    ALL.get_or_init(|| {
        LOCALES
            .iter()
            .map(|(code, raw)| {
                let parsed: Catalog = serde_json::from_str::<HashMap<String, serde_json::Value>>(raw)
                    .unwrap_or_else(|e| panic!("locales/{code}.json: {e}"))
                    .into_iter()
                    .filter_map(|(k, v)| v.as_str().map(|s| (k, s.to_string())))
                    .collect();
                (*code, parsed)
            })
            .collect()
    })
}

static CURRENT: RwLock<&'static str> = RwLock::new(FALLBACK);

/// The available languages as (code, name).
pub fn languages() -> Vec<(&'static str, String)> {
    let mut all: Vec<_> = catalogs()
        .iter()
        .map(|(code, c)| (*code, c.get("_name").cloned().unwrap_or_else(|| code.to_string())))
        .collect();
    all.sort();
    all
}

/// Finds a language by code ("de", "de-DE", "en_US"); `None` for an unknown one.
pub fn find(code: &str) -> Option<&'static str> {
    let code = code.trim().to_lowercase().replace('_', "-");
    let all = catalogs();
    if let Some((found, _)) = all.get_key_value(code.as_str()) {
        return Some(found);
    }
    let prefix = code.split('-').next().unwrap_or("");
    all.get_key_value(prefix).map(|(found, _)| *found)
}

/// Sets the language of all texts from here on; an unknown code leaves English. Returns the language now in use.
pub fn set_language(code: &str) -> &'static str {
    let chosen = find(code).unwrap_or(FALLBACK);
    *CURRENT.write().unwrap() = chosen;
    chosen
}

/// The language in use, for example "de".
pub fn language() -> &'static str {
    *CURRENT.read().unwrap()
}

/// The text for `key` in the current language; a missing text comes from English, a missing key is returned as it is.
pub fn t(key: &str) -> String {
    tf(key, &[])
}

/// Like [`t`], with `{name}` placeholders filled from `args`.
pub fn tf(key: &str, args: &[(&str, &str)]) -> String {
    let all = catalogs();
    let mut text = all
        .get(language())
        .and_then(|c| c.get(key))
        .or_else(|| all.get(FALLBACK).and_then(|c| c.get(key)))
        .cloned()
        .unwrap_or_else(|| key.to_string());
    for (name, value) in args {
        text = text.replace(&format!("{{{name}}}"), value);
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    fn placeholders(text: &str) -> Vec<String> {
        let mut found: Vec<String> = text
            .split('{')
            .skip(1)
            .filter_map(|rest| rest.split_once('}').map(|(name, _)| name.to_string()))
            .collect();
        found.sort();
        found
    }

    #[test]
    fn every_language_matches_english() {
        let all = catalogs();
        let english = &all[FALLBACK];
        for (code, catalog) in all {
            assert!(catalog.contains_key("_name"), "{code}: _name is missing");
            for (key, text) in english {
                let other = catalog
                    .get(key)
                    .unwrap_or_else(|| panic!("{code}: missing key {key}"));
                assert_eq!(placeholders(text), placeholders(other), "{code}: placeholders of {key}");
            }
            for key in catalog.keys() {
                assert!(english.contains_key(key), "{code}: unknown key {key}");
            }
        }
    }

    #[test]
    fn lookup_and_fallback() {
        assert_eq!(find("de-DE"), Some("de"));
        assert_eq!(find("EN_us"), Some("en"));
        assert_eq!(find("xx"), None);
        assert_eq!(set_language("xx"), FALLBACK);
        assert_eq!(tf("health.offline", &[]), "no connection");
        assert_eq!(set_language("de"), "de");
        assert_eq!(t("health.offline"), "keine Verbindung");
        assert_eq!(t("no.such.key"), "no.such.key");
        assert_eq!(tf("tray.runningSuffix", &[]), ", läuft");
        set_language(FALLBACK);
    }
}
