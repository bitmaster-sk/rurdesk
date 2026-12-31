package report

import _ "embed"

//go:embed guide.md
var guide string

// Guide explains to an agent how to write a report definition; the catalog complements it.
func Guide() string {
	return guide
}
