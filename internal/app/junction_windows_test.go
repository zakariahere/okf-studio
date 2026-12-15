//go:build windows

package app

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestAJunctionInsideTheWorkingCopyIsRefused(t *testing.T) {
	dir := t.TempDir()
	_ = os.MkdirAll(filepath.Join(dir, "real"), 0o755)
	_ = os.WriteFile(filepath.Join(dir, "real", "config"), []byte("keep"), 0o644)
	if err := exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "cmd.exe"), "/c", "mklink", "/J", filepath.Join(dir, "notes"), filepath.Join(dir, "real")).Run(); err != nil {
		t.Skip(err)
	}
	root, _ := os.OpenRoot(dir)
	defer root.Close()
	tr := &tree{root: root}
	if info, err := root.Lstat("notes"); err != nil || info.Mode()&special == 0 {
		t.Errorf("a junction is not seen as a link: %v %v", info, err)
	}
	if err := tr.write("notes/config", "changed"); err == nil {
		t.Error("write through an in-root junction accepted")
	}
	if err := tr.remove("notes/config"); err == nil {
		t.Error("remove through an in-root junction accepted")
	}
	if raw, _ := os.ReadFile(filepath.Join(dir, "real", "config")); string(raw) != "keep" {
		t.Errorf("target changed: %q", raw)
	}
}
