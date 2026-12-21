package common

import (
	"bytes"
	"cmp"
	"encoding/json"
	"slices"
	"strings"
	"sync"
)

// Shorter values are left alone so masking never rewrites ordinary words.
const minRedactedSecretLength = 8

const redactedSecret = "***"

// Counted, because stages of one repo share a token.
type SecretSet struct {
	mu      sync.Mutex
	secrets map[string]int
}

func NewSecretSet() *SecretSet {
	return &SecretSet{secrets: map[string]int{}}
}

func (s *SecretSet) Add(secret string) {
	if len(secret) < minRedactedSecretLength {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.secrets[secret]++
}

func (s *SecretSet) Remove(secret string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.secrets[secret] <= 1 {
		delete(s.secrets, secret)
		return
	}
	s.secrets[secret]--
}

func (s *SecretSet) RedactJson(document []byte) []byte {
	for _, secret := range s.longestFirst() {
		encoded, err := json.Marshal(secret)
		if err != nil {
			continue
		}
		document = bytes.ReplaceAll(document, encoded[1:len(encoded)-1], []byte(redactedSecret))
	}
	return document
}

func (s *SecretSet) Redact(text string) string {
	return redactText(text, s.longestFirst())
}

// longestFirst lists the secrets so that one contained in another never
// leaves part of the longer one visible.
func (s *SecretSet) longestFirst() []string {
	s.mu.Lock()
	secrets := make([]string, 0, len(s.secrets))
	for secret := range s.secrets {
		secrets = append(secrets, secret)
	}
	s.mu.Unlock()
	sortLongestFirst(secrets)
	return secrets
}

func sortLongestFirst(secrets []string) {
	slices.SortFunc(secrets, func(a, b string) int {
		return cmp.Or(cmp.Compare(len(b), len(a)), strings.Compare(a, b))
	})
}

func redactText(text string, secrets []string) string {
	for _, secret := range secrets {
		text = strings.ReplaceAll(text, secret, redactedSecret)
	}
	return text
}

var envSecretSuffixes = []string{"_TOKEN", "_KEY", "_SECRET", "_PASSWORD"}

// EnvSecrets returns the non-empty values of the variables in environ whose
// name ends in one of envSecretSuffixes.
func EnvSecrets(environ []string) []string {
	var secrets []string
	for _, entry := range environ {
		name, value, isFound := strings.Cut(entry, "=")
		if !isFound || value == "" {
			continue
		}
		for _, suffix := range envSecretSuffixes {
			if strings.HasSuffix(name, suffix) {
				secrets = append(secrets, value)
				break
			}
		}
	}
	return secrets
}
