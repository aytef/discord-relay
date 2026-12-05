package i18n

import (
	"regexp"
	"slices"
	"sort"
	"testing"
)

var placeholder = regexp.MustCompile(`\{[a-zA-Z]+\}`)

func names(s string) []string {
	found := placeholder.FindAllString(s, -1)
	sort.Strings(found)
	return found
}

// Every language has exactly the keys of English and the same placeholders in every text.
func TestAllLanguagesMatchEnglish(t *testing.T) {
	reference := catalogs[Fallback]
	for code, c := range catalogs {
		if c.name == "" || len(c.discord) == 0 {
			t.Errorf("%s: _name and _discord are required", code)
		}
		for key, text := range reference.msgs {
			other, ok := c.msgs[key]
			if !ok {
				t.Errorf("%s: missing key %s", code, key)
				continue
			}
			if a, b := names(text), names(other); !slices.Equal(a, b) {
				t.Errorf("%s: %s has other placeholders than English: %v vs %v", code, key, b, a)
			}
		}
		for key := range c.msgs {
			if _, ok := reference.msgs[key]; !ok {
				t.Errorf("%s: unknown key %s", code, key)
			}
		}
	}
}

func TestLookup(t *testing.T) {
	if got := Parse("de-DE").Code(); got != "de" {
		t.Fatalf("de-DE: %s", got)
	}
	if got := Parse("xx").Code(); got != Fallback {
		t.Fatalf("unknown: %s", got)
	}
	if got := FromDiscord("en-GB").Code(); got != "en" {
		t.Fatalf("en-GB: %s", got)
	}
	if got := FromDiscord("de").T("yes"); got != "ja" {
		t.Fatalf("yes: %s", got)
	}
	if got := Parse("de").T("users.count", "n", "2", "max", "25"); got != "2 von 25" {
		t.Fatalf("placeholders: %s", got)
	}
	if got := Parse("de").T("no.such.key"); got != "no.such.key" {
		t.Fatalf("missing key: %s", got)
	}
}

func TestDefaultLanguage(t *testing.T) {
	defer SetDefault(Fallback)
	SetDefault("de")
	if got := Parse("xx").Code(); got != "de" {
		t.Fatalf("unknown codes follow the default: %s", got)
	}
	if got := (Lang{}).T("yes"); got != "ja" {
		t.Fatalf("zero value follows the default: %s", got)
	}
}

func TestErrorsAreLocalized(t *testing.T) {
	err := Errorf("err.cannotEnter", "channel", "Lounge")
	if err.Error() != "I am not allowed to enter “Lounge” (permission: Connect)" {
		t.Fatalf("english text: %s", err.Error())
	}
	wrapped := wrap{err}
	if got := Parse("de").Text(wrapped); got != "Ich darf „Lounge“ nicht betreten (Rechte: Verbinden)" {
		t.Fatalf("german text: %s", got)
	}
}

type wrap struct{ error }

func (w wrap) Unwrap() error { return w.error }
