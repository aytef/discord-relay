package voice

import (
	"context"
	"log/slog"
)

// StepLogger ist das Log der Sprachverschlüsselung für die Fehlersuche. dave-go schreibt auf der Debug-Stufe Anfangsstücke
// geheimer Schlüssel mit. Deshalb gehen von Debug-Einträgen nur der Text (welcher Schritt, wann) weiter, nie ein Wert.
//
// Aus demselben Grund läuft sonst NIRGENDS die Debug-Stufe: disgo schriebe dort jede gesendete Nachricht mit, auch die
// Anmeldung samt Bot-Token.
func StepLogger(out *slog.Logger) *slog.Logger {
	return slog.New(steps{plain: out.Handler(), full: out.Handler()})
}

type steps struct {
	plain slog.Handler // ohne angehängte Werte, für Debug-Einträge
	full  slog.Handler // mit ihnen, ab der gewöhnlichen Stufe
}

func (s steps) Enabled(context.Context, slog.Level) bool { return true }

func (s steps) Handle(ctx context.Context, r slog.Record) error {
	if r.Level < slog.LevelInfo {
		return s.plain.Handle(ctx, slog.NewRecord(r.Time, slog.LevelInfo, "dave-Schritt: "+r.Message, r.PC))
	}
	return s.full.Handle(ctx, r)
}

func (s steps) WithAttrs(a []slog.Attr) slog.Handler { return steps{s.plain, s.full.WithAttrs(a)} }

// Gruppen betreffen nur die Werte; Debug-Einträge haben keine.
func (s steps) WithGroup(name string) slog.Handler { return steps{s.plain, s.full.WithGroup(name)} }
