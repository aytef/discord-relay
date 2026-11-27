# macOS-Machbarkeitsprobe

Prüft auf einem echten Mac, was über die macOS-Version entscheidet. **Noch nie kompiliert oder ausgeführt:** geschrieben unter Linux nach den Beispielen
[AudioCap](https://github.com/insidegui/AudioCap) und [diesem Gist](https://gist.github.com/sudara/34f00efad69a7e8ceafa078ea0f76f6f).
Meldet der Compiler Fehler, schick die Ausgabe.

Voraussetzung: macOS 14.4 oder neuer, `xcode-select --install`.

    ./build.sh
    ./run.sh list

## Prüfungen
Lautstärke vorher auf ein normales Maß stellen. Beim ersten Aufruf sollte macOS nach der Freigabe zur Tonaufnahme fragen.

| Nr. | Aufruf | Worauf achten |
|---|---|---|
| 1 | Musik in Spotify o. Ä., `./run.sh tap spotify --wav hoerbar.wav` | Dialog? Pegel statt „Stille“? Klingt `hoerbar.wav` sauber? |
| 2 | dieselbe Stelle, `./run.sh tap spotify --mute --wav stumm.wav` | **Entscheidend:** Mac still? Pegel wie bei 1? Klingt `stumm.wav` sauber? Ton danach wieder da? |
| 3 | YouTube in Safari: `./run.sh list`, dann `./run.sh tap WebKit --mute` | Unter welcher Kennung spielt Safari (♪)? Kommt Pegel an? |
| 4 | dasselbe in Chrome oder Firefox: `./run.sh tap chrome --mute` | werden die Hilfsprozesse erfasst? |
| 5 | `./run.sh except discord` mit Musik und laufendem Discord | Musik ja, Discord-Stimmen nein? |
| 6 | `./run.sh tap spotify --mute --seconds 60`, dann in einem zweiten Terminal `pkill -9 RelayProbe` | Kommt der Ton **nach einem Absturz** von selbst zurück? |
| 7 | Prüfung 2 mit Kopfhörern bzw. Headset | gleicher Pegel? Anzahl „Puffer je Aufruf“? |

Zurückmelden: die komplette Ausgabe (mindestens von 1, 2, 3), deine Antworten zu „Worauf achten“ und die macOS-Version (`sw_vers -productVersion`).

## Wenn nur „Stille“ kommt
Unter Systemeinstellungen → Datenschutz & Sicherheit bei der Aufnahme von Bildschirm bzw. Systemaudio nachsehen, ob „RelayProbe“ erlaubt ist.
Nach jedem neuen Bau kann macOS erneut fragen. Zurücksetzen: `tccutil reset All de.aytef.discordrelay.probe`.
