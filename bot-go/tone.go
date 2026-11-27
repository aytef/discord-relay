package main

import (
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"sync/atomic"
)

// Dieselben 150 Opus-Pakete wie in der Bun-Variante (dort mit tools/make-tone.ts erzeugt): 3 s, erst tief, dann hoch.
//
//go:embed assets/tone-frames.json
var toneFile []byte

func toneFrames() ([][]byte, error) {
	var encoded []string
	if err := json.Unmarshal(toneFile, &encoded); err != nil {
		return nil, err
	}
	frames := make([][]byte, len(encoded))
	for i, text := range encoded {
		frame, err := base64.StdEncoding.DecodeString(text)
		if err != nil {
			return nil, err
		}
		frames[i] = frame
	}
	return frames, nil
}

// player gibt die Pakete einmal der Reihe nach heraus. Die Sprachbibliothek holt alle 20 ms eines ab, aber erst, wenn die
// DAVE-Verschlüsselung bereit ist: das erste Abholen belegt also, dass sie steht.
type player struct {
	frames  [][]byte
	next    atomic.Int64
	onFirst func()
}

func (p *player) ProvideOpusFrame() ([]byte, error) {
	i := p.next.Add(1) - 1
	if i == 0 && p.onFirst != nil {
		p.onFirst()
	}
	if i >= int64(len(p.frames)) {
		return nil, nil // nichts mehr: die Bibliothek sendet kurz Stille und meldet „spricht nicht“
	}
	return p.frames[i], nil
}

func (p *player) Close() {}
