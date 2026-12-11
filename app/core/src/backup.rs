//! Sicherungsdatei: Einstellungen und Soundboard (mit den Klangdateien) in einer Datei zum Mitnehmen.
//! Aufbau: Kennung `RELAYBK1`, 4 Byte (Big Endian) Länge der Beschreibung, die Beschreibung als JSON, danach die Dateien hintereinander.
//! Die Beschreibung nennt sie unter `files` (Name, Größe). Beim Lesen wird nichts außerhalb des Zielordners angelegt.
use crate::board::MAX_FILE_BYTES;
use crate::i18n::tf;
use serde_json::{json, Value};
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

const MAGIC: &[u8; 8] = b"RELAYBK1";
/// Größe der Beschreibung, mehr ist keine Sicherung dieser App.
const MAX_MANIFEST: u32 = 4 * 1024 * 1024;
pub const VERSION: u64 = 1;

fn io(e: impl std::fmt::Display) -> String {
    tf("backup.ioFailed", &[("error", &e.to_string())])
}

/// Ein Dateiname, wie ihn die App selbst vergibt (`s1a2b.wav`): kein Pfad, kein Punkt am Anfang.
pub fn safe_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && !name.starts_with('.')
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
}

/// Schreibt die Sicherung. `files`: (Name in der Sicherung, Quelldatei). Erst eine Nebendatei, dann umbenennen.
pub fn write(path: &Path, mut manifest: Value, files: &[(String, PathBuf)]) -> Result<(), String> {
    let mut list = Vec::new();
    for (name, source) in files {
        list.push(json!({ "name": name, "size": std::fs::metadata(source).map_err(io)?.len() }));
    }
    manifest["version"] = json!(VERSION);
    manifest["files"] = Value::Array(list);
    let head = serde_json::to_vec(&manifest).map_err(io)?;
    let next = path.with_extension("neu");
    let result = (|| -> Result<(), String> {
        let mut out = std::io::BufWriter::new(File::create(&next).map_err(io)?);
        out.write_all(MAGIC).map_err(io)?;
        out.write_all(&(head.len() as u32).to_be_bytes()).map_err(io)?;
        out.write_all(&head).map_err(io)?;
        for (_, source) in files {
            std::io::copy(&mut File::open(source).map_err(io)?, &mut out).map_err(io)?;
        }
        out.flush().map_err(io)
    })();
    if let Err(e) = result {
        let _ = std::fs::remove_file(&next);
        return Err(e);
    }
    std::fs::rename(&next, path).map_err(|e| {
        let _ = std::fs::remove_file(&next);
        io(e)
    })
}

/// Liest eine Sicherung: die Beschreibung kommt zurück, die Dateien liegen danach unter ihrem Namen in `dir`.
pub fn read(path: &Path, dir: &Path) -> Result<Value, String> {
    let mut file = File::open(path).map_err(io)?;
    let total = file.metadata().map_err(io)?.len();
    let mut magic = [0u8; 8];
    if file.read_exact(&mut magic).is_err() || &magic != MAGIC {
        return Err(tf("backup.notBackup", &[]));
    }
    let mut len = [0u8; 4];
    file.read_exact(&mut len).map_err(|_| tf("backup.corrupt", &[]))?;
    let len = u32::from_be_bytes(len);
    if len > MAX_MANIFEST || u64::from(len) + 12 > total {
        return Err(tf("backup.corrupt", &[]));
    }
    let mut head = vec![0u8; len as usize];
    file.read_exact(&mut head).map_err(|_| tf("backup.corrupt", &[]))?;
    let manifest: Value = serde_json::from_slice(&head).map_err(|_| tf("backup.corrupt", &[]))?;
    if manifest["version"].as_u64().unwrap_or(0) > VERSION {
        return Err(tf("backup.tooNew", &[]));
    }
    let mut rest = total - 12 - u64::from(len);
    std::fs::create_dir_all(dir).map_err(io)?;
    for entry in manifest["files"].as_array().into_iter().flatten() {
        let name = entry["name"].as_str().unwrap_or("");
        let size = entry["size"].as_u64().unwrap_or(u64::MAX);
        if !safe_name(name) || size > MAX_FILE_BYTES || size > rest {
            return Err(tf("backup.corrupt", &[]));
        }
        let mut out = File::create(dir.join(name)).map_err(io)?;
        if std::io::copy(&mut (&mut file).take(size), &mut out).map_err(io)? != size {
            return Err(tf("backup.corrupt", &[]));
        }
        rest -= size;
    }
    Ok(manifest)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("relay-backup-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn round_trip() {
        let dir = temp("rt");
        std::fs::write(dir.join("a.wav"), b"AAAA").unwrap();
        std::fs::write(dir.join("b.mp3"), b"").unwrap();
        let file = dir.join("x.relaybackup");
        write(&file, json!({ "app": { "volume": 0.5 } }), &[("a.wav".into(), dir.join("a.wav")), ("b.mp3".into(), dir.join("b.mp3"))]).unwrap();
        let manifest = read(&file, &dir.join("out")).unwrap();
        assert_eq!(manifest["app"]["volume"], 0.5);
        assert_eq!(std::fs::read(dir.join("out/a.wav")).unwrap(), b"AAAA");
        assert!(std::fs::read(dir.join("out/b.mp3")).unwrap().is_empty());
        assert!(!dir.join("x.neu").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_foreign_cut_and_hostile_files() {
        let dir = temp("bad");
        let file = dir.join("f");
        std::fs::write(&file, b"kein Backup").unwrap();
        assert!(read(&file, &dir.join("o")).is_err());
        // abgeschnitten
        std::fs::write(dir.join("a.wav"), b"AAAAAAAA").unwrap();
        write(&file, json!({}), &[("a.wav".into(), dir.join("a.wav"))]).unwrap();
        let bytes = std::fs::read(&file).unwrap();
        std::fs::write(&file, &bytes[..bytes.len() - 3]).unwrap();
        assert!(read(&file, &dir.join("o")).is_err());
        // Pfade in Namen
        for bad in ["../x", "a/b", ".hidden", "", "a\\b"] {
            assert!(!safe_name(bad), "{bad}");
        }
        let evil = dir.join("evil");
        let head = serde_json::to_vec(&json!({ "version": 1, "files": [{ "name": "../x.wav", "size": 1 }] })).unwrap();
        let mut data = MAGIC.to_vec();
        data.extend((head.len() as u32).to_be_bytes());
        data.extend(head);
        data.push(7);
        std::fs::write(&evil, data).unwrap();
        assert!(read(&evil, &dir.join("o2")).is_err());
        assert!(!dir.join("x.wav").exists());
        // neuere Version
        let head = serde_json::to_vec(&json!({ "version": 99 })).unwrap();
        let mut data = MAGIC.to_vec();
        data.extend((head.len() as u32).to_be_bytes());
        data.extend(head);
        std::fs::write(&evil, data).unwrap();
        assert!(read(&evil, &dir.join("o3")).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
