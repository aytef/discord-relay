package voice

import (
	_ "embed"
	"encoding/base64"
	"encoding/json"
)

// Der Testton als fertige Opus-Pakete (3 s: erst tief, dann hoch), dieselbe Datei wie in bot-bun (dort mit
// tools/make-tone.ts erzeugt).
//
//go:embed tone-frames.json
var toneFile []byte

// TestTone liefert die 150 Pakete.
func TestTone() [][]byte {
	var encoded []string
	if err := json.Unmarshal(toneFile, &encoded); err != nil {
		panic("eingebetteter Testton unlesbar: " + err.Error())
	}
	frames := make([][]byte, len(encoded))
	for i, text := range encoded {
		frame, err := base64.StdEncoding.DecodeString(text)
		if err != nil {
			panic("eingebetteter Testton unlesbar: " + err.Error())
		}
		frames[i] = frame
	}
	return frames
}
