# Protokoll zwischen Companion-App und Bot (Version 1)

Eine WebSocket-Verbindung auf `/relay`, über den Reverse Proxy mit TLS (`wss://`). Textnachrichten sind JSON,
Binärnachrichten sind **genau ein Opus-Paket**: 20 ms, 48 kHz, Stereo, höchstens 4000 Bytes.

## Anmeldung (erste Nachricht, innerhalb von 5 s)

| App → Bot | Antwort |
|---|---|
| `{"type":"pair","version":1,"code":"ABCD-EFGH"}` | `{"type":"paired","token":"…"}`, dann `ready` |
| `{"type":"hello","version":1,"token":"…"}` | `ready` |

Der Schlüssel steht nie in der Adresse (Proxys protokollieren Adressen). Anfragen mit `Origin`-Kopf (Browser) werden abgelehnt.

## Danach

| App → Bot | Wirkung |
|---|---|
| `{"type":"start"}` | Bot tritt bei Bedarf deinem Sprachkanal bei und spielt ab |
| Binärnachricht | ein Opus-Paket (vor `start` wird es verworfen) |
| `{"type":"stop"}` | Wiedergabe aus, Bot bleibt noch 5 Minuten im Kanal |
| `{"type":"leave"}` | Bot verlässt den Kanal |

Bot → App: `ready` bzw. `status` (alle 2 s und nach Befehlen):
`{"type":"status","streaming":true,"channel":"Lounge","buffered":6,"dropped":0,"underruns":0}`.
Fehler: `{"type":"error","code":"…","message":"…"}`.

Der Schlüssel gehört zu einem Benutzer; mehrere Benutzer können gleichzeitig verbunden sein. `channel` und die Messwerte sieht nur, wem der Bot gerade
gehört. Übernimmt der Verwalter den Bot, während die App sendet, kommt erst `status` mit `streaming:false`, dann `error` mit `code:"taken"`.

| Schließcode | Bedeutung | App soll neu verbinden? |
|---|---|---|
| 4000 | Protokollfehler / falsche Version | nein |
| 4001 | nicht (mehr) berechtigt, falscher Code | nein, neu koppeln |
| 4002 | ein anderes Gerät **desselben Benutzers** hat übernommen | nein |
| 4003 | Anmeldung zu spät | ja |
| alles andere | Netz, Neustart, Proxy | ja, mit wachsender Pause |

Während der Funkstille am PC sendet die App weiter (Opus-Pakete mit Stille), damit der Puffer nicht leerläuft.
