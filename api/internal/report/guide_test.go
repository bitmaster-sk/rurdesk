package report

import (
	"encoding/json"
	"regexp"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestGuide_EveryExampleIsAValidDraft(t *testing.T) {
	examples := regexp.MustCompile("(?s)```json\n(.*?)```").FindAllStringSubmatch(Guide(), -1)
	require.Len(t, examples, 4)
	for _, example := range examples {
		_, err := CheckDraft(json.RawMessage(example[1]))
		require.NoError(t, err, example[1])
	}
}

func TestGuide_EveryExampleFillsItsRows(t *testing.T) {
	for _, example := range regexp.MustCompile("(?s)```json\n(.*?)```").FindAllStringSubmatch(Guide(), -1) {
		var definition struct {
			Blocks []struct {
				Id string `json:"id"`
				W  int    `json:"w"`
			} `json:"blocks"`
		}
		require.NoError(t, json.Unmarshal([]byte(example[1]), &definition))

		used := 0
		for _, block := range definition.Blocks {
			if used+block.W > 12 {
				require.Equal(t, 12, used, "the row before %q has a gap", block.Id)
				used = 0
			}
			used += block.W
		}
		require.Equal(t, 12, used, "the last row has a gap")
	}
}
