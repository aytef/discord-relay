package store

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"math/big"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Kopplung: /pair liefert einen kurzen Einmalcode, die App tauscht ihn gegen einen langen Schlüssel. Gespeichert wird nur
// dessen Hash. Jeder Benutzer hat genau ein gekoppeltes Gerät.
const (
	alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789" // ohne leicht verwechselbare Zeichen
	// CodeTTL ist die Gültigkeit eines Codes.
	CodeTTL  = 5 * time.Minute
	maxWrong = 5
)

type openCode struct {
	hash    [32]byte
	expires time.Time
	wrong   int
}

// Pairing verwaltet offene Codes und gekoppelte Geräte.
type Pairing struct {
	file, owner string
	now         func() time.Time

	mu    sync.Mutex
	codes map[string]*openCode // je Benutzer höchstens ein offener Code
}

// NewPairing; now darf nil sein (dann die echte Uhr).
func NewPairing(dir, owner string, now func() time.Time) *Pairing {
	if now == nil {
		now = time.Now
	}
	return &Pairing{file: filepath.Join(dir, "pairing.json"), owner: owner, now: now, codes: map[string]*openCode{}}
}

type pairingFile struct {
	Users map[string]string `json:"users"`
	// früheres Format mit nur einem Gerät: das war das des Verwalters
	TokenHash string `json:"tokenHash,omitempty"`
}

// load liefert Benutzer → Hash seines Schlüssels (hexadezimal).
func (p *Pairing) load() map[string]string {
	var saved pairingFile
	if !readJSON(p.file, &saved) {
		return map[string]string{}
	}
	if saved.TokenHash != "" {
		return map[string]string{p.owner: saved.TokenHash}
	}
	if saved.Users == nil {
		return map[string]string{}
	}
	return saved.Users
}

func normalize(code string) string {
	return strings.Map(func(r rune) rune {
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			return r
		}
		return -1
	}, strings.ToUpper(code))
}

// CreateCode erzeugt einen neuen Code; ein früherer dieses Benutzers wird ungültig.
func (p *Pairing) CreateCode(user string) string {
	raw := make([]byte, 8)
	for i := range raw {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(alphabet))))
		if err != nil {
			panic("kein Zufall: " + err.Error()) // ohne sicheren Zufall darf es keinen Code geben
		}
		raw[i] = alphabet[n.Int64()]
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	p.codes[user] = &openCode{hash: sha256.Sum256(raw), expires: p.now().Add(CodeTTL)}
	return string(raw[:4]) + "-" + string(raw[4:])
}

// Redeem löst einen Code ein und liefert den Schlüssel genau einmal. Ein falscher Versuch lässt sich keinem Benutzer
// zuordnen und zählt deshalb für alle offenen Codes; nach einigen verfallen sie.
func (p *Pairing) Redeem(input string) (user, token string, ok bool, err error) {
	tried := sha256.Sum256([]byte(normalize(input)))
	p.mu.Lock()
	defer p.mu.Unlock()
	for id, code := range p.codes {
		if p.now().After(code.expires) {
			delete(p.codes, id)
		} else if subtle.ConstantTimeCompare(tried[:], code.hash[:]) == 1 {
			user, ok = id, true
		}
	}
	if !ok {
		for id, code := range p.codes {
			if code.wrong++; code.wrong >= maxWrong {
				delete(p.codes, id)
			}
		}
		return "", "", false, nil
	}
	delete(p.codes, user)
	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return "", "", false, err
	}
	token = base64.RawURLEncoding.EncodeToString(secret)
	users := p.load()
	hash := sha256.Sum256([]byte(token))
	users[user] = hex.EncodeToString(hash[:])
	if err := writeJSON(p.file, map[string]any{"users": users}); err != nil {
		return "", "", false, err
	}
	return user, token, true, nil
}

// Verify: wessen Schlüssel ist das?
func (p *Pairing) Verify(token string) (user string, ok bool) {
	given := sha256.Sum256([]byte(token))
	p.mu.Lock()
	defer p.mu.Unlock()
	for id, stored := range p.load() {
		if raw, err := hex.DecodeString(stored); err == nil && subtle.ConstantTimeCompare(given[:], raw) == 1 {
			user, ok = id, true
		}
	}
	return user, ok
}

// Paired: hat dieser Benutzer ein gekoppeltes Gerät?
func (p *Pairing) Paired(user string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.load()[user] != ""
}

// Revoke meldet das Gerät eines Benutzers ab und verwirft seinen offenen Code.
func (p *Pairing) Revoke(user string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	delete(p.codes, user)
	users := p.load()
	if _, found := users[user]; !found {
		return nil
	}
	delete(users, user)
	return writeJSON(p.file, map[string]any{"users": users})
}
