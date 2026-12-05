//! Statuspunkt für das Symbol im Infobereich: das App-Symbol mit farbigem Punkt unten rechts.
use crate::i18n::t;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Health {
    /// keine Verbindung zum Bot (auch während des Verbindens)
    Offline,
    /// verbunden, aber der Bot ist in keinem Sprachkanal
    NoChannel,
    /// verbunden und in einem Sprachkanal
    InChannel,
}

impl Health {
    pub fn of(link_state: &str, channel: Option<&str>) -> Self {
        match (link_state, channel) {
            ("online", Some(_)) => Self::InChannel,
            ("online", None) => Self::NoChannel,
            _ => Self::Offline,
        }
    }

    pub fn color(self) -> [u8; 3] {
        match self {
            Self::Offline => [0xef, 0x44, 0x44],
            Self::NoChannel => [0xfa, 0xcc, 0x15],
            Self::InChannel => [0x22, 0xc5, 0x5e],
        }
    }

    pub fn label(self) -> String {
        match self {
            Self::Offline => t("health.offline"),
            Self::NoChannel => t("health.noChannel"),
            Self::InChannel => t("health.inChannel"),
        }
    }
}

/// Zeichnet den Punkt in ein RGBA-Bild. Er ist groß, weil Windows das Symbol auf 16 bis 32 Pixel verkleinert;
/// ein durchsichtiger Rand trennt ihn vom Symbol. Passen Maße und Daten nicht zusammen, bleibt alles unverändert.
pub fn with_dot(rgba: &[u8], width: u32, height: u32, health: Health) -> Vec<u8> {
    let mut out = rgba.to_vec();
    if out.len() as u64 != u64::from(width) * u64::from(height) * 4 || out.is_empty() {
        return out;
    }
    let size = width.min(height) as f32;
    let radius = size * 0.28;
    let ring = radius + size * 0.07;
    let (cx, cy) = (width as f32 - radius, height as f32 - radius);
    let [r, g, b] = health.color();
    for (i, pixel) in out.chunks_exact_mut(4).enumerate() {
        let x = (i as u32 % width) as f32 + 0.5;
        let y = (i as u32 / width) as f32 + 0.5;
        let distance = (x - cx).hypot(y - cy);
        // Anteil dieses Pixels innerhalb eines Kreises (weiche Kante)
        let inside = |limit: f32| (limit - distance + 0.5).clamp(0.0, 1.0);
        let (hole, dot) = (inside(ring), inside(radius));
        if hole == 0.0 {
            continue;
        }
        let kept = f32::from(pixel[3]) * (1.0 - hole);
        let alpha = dot * 255.0 + kept * (1.0 - dot);
        if dot > 0.0 {
            let mix = |old: u8, new: u8| {
                ((f32::from(new) * dot * 255.0 + f32::from(old) * kept * (1.0 - dot)) / alpha)
                    .round() as u8
            };
            (pixel[0], pixel[1], pixel[2]) = (mix(pixel[0], r), mix(pixel[1], g), mix(pixel[2], b));
        }
        pixel[3] = alpha.round() as u8;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zustand_aus_verbindung_und_kanal() {
        assert_eq!(Health::of("online", Some("Lounge")), Health::InChannel);
        assert_eq!(Health::of("online", None), Health::NoChannel);
        // ein alter Kanalname zählt ohne Verbindung nicht
        for state in ["offline", "connecting", "retrying", ""] {
            assert_eq!(Health::of(state, Some("Lounge")), Health::Offline);
        }
    }

    #[test]
    fn punkt_unten_rechts_rest_bleibt() {
        let white = vec![255u8; 32 * 32 * 4];
        let out = with_dot(&white, 32, 32, Health::InChannel);
        let at = |x: usize, y: usize| &out[(y * 32 + x) * 4..(y * 32 + x) * 4 + 4];
        assert_eq!(at(23, 23), [0x22, 0xc5, 0x5e, 255]);
        assert_eq!(at(2, 2), [255, 255, 255, 255]);
        assert_eq!(at(23, 13)[3], 0); // Rand um den Punkt ist durchsichtig
    }

    #[test]
    fn punkt_auch_auf_durchsichtigem_grund() {
        let out = with_dot(&vec![0u8; 16 * 16 * 4], 16, 16, Health::Offline);
        let i = (11 * 16 + 11) * 4;
        assert_eq!(&out[i..i + 4], [0xef, 0x44, 0x44, 255]);
    }

    #[test]
    fn falsche_masse_aendern_nichts() {
        assert_eq!(with_dot(&[1, 2, 3], 16, 16, Health::Offline), [1, 2, 3]);
        assert!(with_dot(&[], 0, 0, Health::Offline).is_empty());
    }
}
