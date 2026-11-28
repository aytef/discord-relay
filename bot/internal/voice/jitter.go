package voice

import "sync"

// FrameMS ist die Länge eines Pakets.
const FrameMS = 20

// Jitter ist der Puffer zwischen Netz und Discord. Discord holt alle 20 ms ein Paket; über TCP kommen sie in Schüben an.
type Jitter struct {
	target, max int

	mu                 sync.Mutex
	queue              [][]byte
	filling            bool
	dropped, underruns int
}

// NewJitter: target Pakete vor dem ersten Abspielen; über max wird Altes verworfen (die Verzögerung bleibt begrenzt).
func NewJitter(target, max int) *Jitter { return &Jitter{target: target, max: max, filling: true} }

// Push hängt ein Paket an.
func (j *Jitter) Push(packet []byte) {
	j.mu.Lock()
	defer j.mu.Unlock()
	j.queue = append(j.queue, packet)
	// Stau oder schnellere Uhr beim Sender: auf den Zielstand zurück, in einem Schritt statt laufend zu knacken
	if len(j.queue) > j.max {
		drop := len(j.queue) - j.target
		j.dropped += drop
		j.queue = append([][]byte(nil), j.queue[drop:]...)
	}
}

// Pull liefert das nächste Paket; nil heißt gerade nichts (dann wird Stille gesendet).
func (j *Jitter) Pull() []byte {
	j.mu.Lock()
	defer j.mu.Unlock()
	if j.filling {
		if len(j.queue) < j.target {
			return nil
		}
		j.filling = false
	}
	if len(j.queue) == 0 {
		j.filling = true // leergelaufen: erst wieder etwas ansammeln
		j.underruns++
		return nil
	}
	next := j.queue[0]
	j.queue = j.queue[1:]
	return next
}

// Clear leert den Puffer und setzt die Zähler zurück.
func (j *Jitter) Clear() {
	j.mu.Lock()
	defer j.mu.Unlock()
	j.queue, j.filling, j.dropped, j.underruns = nil, true, 0, 0
}

// Stats liefert Füllstand, verworfene Pakete und Aussetzer.
func (j *Jitter) Stats() (size, dropped, underruns int) {
	j.mu.Lock()
	defer j.mu.Unlock()
	return len(j.queue), j.dropped, j.underruns
}
