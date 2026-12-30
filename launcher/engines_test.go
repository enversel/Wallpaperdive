package main

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
)

const sampleCatalog = `{"engines":[{"id":"efficientsam-ti","name":"EfficientSAM-Ti","requirements":"CPU / RAM 8 GB","sourceUrl":"https://github.com/yformer/EfficientSAM","downloadBytes":42000000,"installed":false},{"id":"sam2-1-tiny","name":"SAM 2.1 Tiny","requirements":"GPU 4 GB","sourceUrl":"https://github.com/facebookresearch/sam2","downloadBytes":160000000,"installed":true}],"selected":"sam2-1-tiny"}`

func TestEngineCatalogValidated(t *testing.T) {
	c, e := parseEngineCatalog(sampleCatalog)
	if e != nil || !c.installed("sam2-1-tiny") || c.installed("efficientsam-ti") || c.Selected != "sam2-1-tiny" {
		t.Fatalf("catalog: %+v %v", c, e)
	}
	for _, bad := range []string{
		strings.Replace(sampleCatalog, "efficientsam-ti", "sam2-1-tiny", 1),
		strings.Replace(sampleCatalog, "efficientsam-ti", "../test", 1),
		strings.Replace(sampleCatalog, "https://github.com/yformer", "file://github.com/yformer", 1),
		strings.ReplaceAll(sampleCatalog, `"selected":"sam2-1-tiny"`, `"selected":"efficientsam-ti"`),
		strings.Replace(sampleCatalog, "42000000", "0", 1),
		`{"engines":null,"selected":null}`,
	} {
		if _, e := parseEngineCatalog(bad); e == nil {
			t.Fatalf("invalid catalog accepted: %s", bad)
		}
	}
}

func TestEngineListUsesFixedScript(t *testing.T) {
	root := t.TempDir()
	fixture(t, root)
	p := filepath.Join(root, "scripts", engineScript)
	if _, e := engineScriptPath(root); e == nil {
		t.Fatal("missing script accepted")
	}
	write(t, p, "// fixture")
	var got []string
	c, e := engineList(context.Background(), root, "fixture-node", func(ctx context.Context, dir, prog string, args ...string) (string, error) {
		if !samePath(root, dir) || prog != "fixture-node" {
			return "", fmt.Errorf("wrong workdir or node")
		}
		got = append(got, args...)
		return sampleCatalog, nil
	})
	if e != nil || c.Selected != "sam2-1-tiny" || len(got) != 2 || !samePath(got[0], p) || got[1] != "list" {
		t.Fatalf("list args %+v: %+v, %v", got, c, e)
	}
	for _, pair := range [][2]string{{"install", "../bad"}, {"predict", "sam2-1-tiny"}, {"select", "x;run"}} {
		if e := engineAction(context.Background(), root, "fixture-node", pair[0], pair[1], nil); e == nil {
			t.Fatal("unexpected engine action accepted")
		}
	}
}

func TestEngineProgressIsBoundedAndSanitized(t *testing.T) {
	var got []string
	out := engineOutput{progress: func(s string) { got = append(got, s) }}
	out.Write([]byte("model downloading 20%\r"))
	out.Write([]byte(strings.Repeat("a", 50000)+"\nmodel check failed\x00\n"))
	s := out.diagnostic()
	if len([]rune(s)) > 6503 || !strings.Contains(s, "model check failed") || strings.Contains(s, "\x00") || len(got) == 0 || !strings.Contains(got[0], "20%") {
		t.Fatalf("bad progress or tail: %d %v", len(s), got)
	}
}
