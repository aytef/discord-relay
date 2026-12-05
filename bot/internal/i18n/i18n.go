// Package i18n holds the texts of the bot in several languages. A language is one JSON file in locales/: the file name is
// the language code (de.json), "_name" is its name and "_discord" lists the Discord locales it serves. Adding a language
// means adding one file; the English file is the reference every other file is checked against in the tests.
package i18n

import (
	"embed"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"sync/atomic"
)

//go:embed locales/*.json
var files embed.FS

// Fallback is the language every missing text and every unknown language falls back to.
const Fallback = "en"

type catalog struct {
	code    string
	name    string
	discord []string
	msgs    map[string]string
}

var catalogs = load()

func load() map[string]*catalog {
	entries, err := files.ReadDir("locales")
	if err != nil {
		panic(err)
	}
	all := map[string]*catalog{}
	for _, entry := range entries {
		raw, err := files.ReadFile("locales/" + entry.Name())
		if err != nil {
			panic(err)
		}
		var values map[string]any
		if err := json.Unmarshal(raw, &values); err != nil {
			panic(fmt.Sprintf("i18n: %s: %v", entry.Name(), err))
		}
		c := &catalog{code: strings.TrimSuffix(entry.Name(), ".json"), msgs: map[string]string{}}
		for key, value := range values {
			switch v := value.(type) {
			case string:
				if key == "_name" {
					c.name = v
				} else {
					c.msgs[key] = v
				}
			case []any:
				if key == "_discord" {
					for _, item := range v {
						c.discord = append(c.discord, fmt.Sprint(item))
					}
				}
			}
		}
		all[c.code] = c
	}
	if all[Fallback] == nil {
		panic("i18n: locales/" + Fallback + ".json is missing")
	}
	return all
}

// Lang is a language. The zero value is the default language.
type Lang struct{ c *catalog }

var fallback atomic.Pointer[catalog]

// SetDefault sets the language used where the user's own is unknown (presence, logs of the bot, unknown Discord locales).
func SetDefault(code string) { fallback.Store(Parse(code).c) }

// Default is that language; English until SetDefault says otherwise.
func Default() Lang {
	if c := fallback.Load(); c != nil {
		return Lang{c}
	}
	return Lang{catalogs[Fallback]}
}

// Parse finds a language by code ("de", "de-DE", "en_US"); unknown codes give the default.
func Parse(code string) Lang {
	code = strings.ToLower(strings.ReplaceAll(strings.TrimSpace(code), "_", "-"))
	if c := catalogs[code]; c != nil {
		return Lang{c}
	}
	if i := strings.IndexByte(code, '-'); i > 0 {
		if c := catalogs[code[:i]]; c != nil {
			return Lang{c}
		}
	}
	return Default()
}

// FromDiscord picks the language of a Discord locale such as "de" or "en-GB": a locale a language lists, otherwise its prefix.
func FromDiscord(locale string) Lang {
	for _, c := range catalogs {
		for _, l := range c.discord {
			if strings.EqualFold(l, locale) {
				return Lang{c}
			}
		}
	}
	return Parse(locale)
}

func (l Lang) cat() *catalog {
	if l.c == nil {
		return Default().c
	}
	return l.c
}

// Code is the language code, for example "de".
func (l Lang) Code() string { return l.cat().code }

// T returns the text for key; kv are pairs of placeholder name and value for {name}. A text missing in this language comes
// from English, a missing key is returned as it is.
func (l Lang) T(key string, kv ...string) string {
	text, ok := l.cat().msgs[key]
	if !ok {
		if text, ok = catalogs[Fallback].msgs[key]; !ok {
			return key
		}
	}
	if len(kv) > 1 {
		pairs := make([]string, 0, len(kv))
		for i := 0; i+1 < len(kv); i += 2 {
			pairs = append(pairs, "{"+kv[i]+"}", kv[i+1])
		}
		text = strings.NewReplacer(pairs...).Replace(text)
	}
	return text
}

// Codes lists the available languages.
func Codes() []string {
	codes := make([]string, 0, len(catalogs))
	for code := range catalogs {
		codes = append(codes, code)
	}
	sort.Strings(codes)
	return codes
}

// DiscordLocales lists the Discord locales a language serves.
func DiscordLocales(code string) []string {
	if c := catalogs[code]; c != nil {
		return c.discord
	}
	return nil
}

// Error is an error whose text depends on the reader's language. Error() is English, Lang.Text gives the localized text.
type Error struct {
	Key   string
	KV    []string
	Cause error
}

// Errorf builds an Error from a key and placeholder pairs.
func Errorf(key string, kv ...string) *Error { return &Error{Key: key, KV: kv} }

// Wrapf is Errorf for an error caused by another one; the cause is available to the text as {cause} and through errors.Is/As.
func Wrapf(cause error, key string, kv ...string) *Error {
	return &Error{Key: key, KV: append(kv, "cause", cause.Error()), Cause: cause}
}

func (e *Error) Error() string { return Lang{catalogs[Fallback]}.T(e.Key, e.KV...) }

// Unwrap returns the cause, if any.
func (e *Error) Unwrap() error { return e.Cause }

// Text localizes an error: an *Error (also when wrapped by Unwrap) in this language, any other error as it is.
func (l Lang) Text(err error) string {
	for e := err; e != nil; {
		if typed, ok := e.(*Error); ok {
			return l.T(typed.Key, typed.KV...)
		}
		u, ok := e.(interface{ Unwrap() error })
		if !ok {
			break
		}
		e = u.Unwrap()
	}
	return err.Error()
}
