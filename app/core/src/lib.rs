//! Plattformunabhängiger Kern der Companion-App: Takten, Lautstärke, Opus und die Verbindung zum Bot.
//! Hier steckt alles, was sich ohne Windows testen lässt.
pub mod apps;
pub mod audio;
pub mod backup;
pub mod board;
pub mod client;
pub mod i18n;
pub mod mute;
pub mod procs;
pub mod protocol;
pub mod remote;
pub mod resample;
pub mod sidecar;
pub mod soundboard;
pub mod status_icon;
pub mod switch;
