package discordapp

import "sync"

// PairingNotice ist die Bestätigung „gekoppelt“. Sie soll sich verwerfen lassen wie die anderen Antworten; das geht nur
// als private Folgeantwort auf eine Aktion des Benutzers. Wir merken uns die, die den Code erzeugt hat (Discord erlaubt
// Folgeantworten 15 Minuten lang, der Code gilt nur 5). Klappt die Folgeantwort nicht, kommt eine gewöhnliche
// Direktnachricht: lieber nicht verwerfbar als gar nicht, denn sie ist auch ein Warnsignal.
type PairingNotice struct {
	Direct  func() error
	OnError func(error)

	mu     sync.Mutex
	origin func() error
}

// Remember merkt sich, wie auf die neueste Aktion geantwortet werden kann.
func (n *PairingNotice) Remember(followUp func() error) {
	n.mu.Lock()
	n.origin = followUp
	n.mu.Unlock()
}

// Send schickt die Bestätigung.
func (n *PairingNotice) Send() {
	n.mu.Lock()
	followUp := n.origin
	n.origin = nil
	n.mu.Unlock()
	if followUp != nil {
		err := followUp()
		if err == nil {
			return
		}
		n.OnError(err)
	}
	if err := n.Direct(); err != nil {
		n.OnError(err)
	}
}
