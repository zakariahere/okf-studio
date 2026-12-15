package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/go-git/go-git/v5"
	"github.com/go-git/go-git/v5/config"
	"github.com/go-git/go-git/v5/plumbing"
	"github.com/go-git/go-git/v5/plumbing/object"
)

type memoryTokenStore map[string]string

func (m memoryTokenStore) Store(host, token string) error { m[host] = token; return nil }
func (m memoryTokenStore) Load(host string) string        { return m[host] }

// newStudio makes a Studio with the sample domains. PATH is emptied first, so
// the test fails if anything needs a git executable.
func newStudio(t *testing.T) *Studio {
	t.Helper()
	t.Setenv("PATH", "")
	tokenStore = memoryTokenStore{}
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := s.CreateDemo(); err != nil {
		t.Fatalf("CreateDemo: %v", err)
	}
	s.cfg.Profile = &Profile{Name: "Claire Martin", Email: "claire.martin@acme.example", ActorID: "claire.martin@acme.example"}
	return s
}

func read(t *testing.T, s *Studio, id, rel string) string {
	t.Helper()
	d, _ := s.domain(id)
	disk, _, err := s.bundleFile(d, rel)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(disk)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

// colleague publishes an edit to the shared branch from another working copy.
func colleague(t *testing.T, s *Studio, id, rel string, edit func(string) string) {
	t.Helper()
	d, _ := s.domain(id)
	dir := t.TempDir()
	repo, err := git.PlainClone(dir, false, &git.CloneOptions{URL: d.RepoURL})
	if err != nil {
		t.Fatalf("colleague clone: %v", err)
	}
	file := filepath.Join(dir, filepath.FromSlash(rel))
	raw, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte(edit(string(raw))), 0o644); err != nil {
		t.Fatal(err)
	}
	wt, _ := repo.Worktree()
	if _, err := wt.Add(rel); err != nil {
		t.Fatal(err)
	}
	sig := &object.Signature{Name: "Youssef Benali", Email: "youssef.benali@acme.example", When: time.Now()}
	if _, err := wt.Commit("Colleague edit", &git.CommitOptions{Author: sig}); err != nil {
		t.Fatal(err)
	}
	ref := plumbing.NewBranchReferenceName(d.Branch)
	if err := repo.Push(&git.PushOptions{RefSpecs: []config.RefSpec{config.RefSpec(ref + ":" + ref)}}); err != nil {
		t.Fatalf("colleague push: %v", err)
	}
}

func remoteRef(t *testing.T, s *Studio, id, branch string) plumbing.Hash {
	t.Helper()
	d, _ := s.domain(id)
	repo, err := git.PlainOpen(d.RepoURL)
	if err != nil {
		t.Fatal(err)
	}
	ref, err := repo.Reference(plumbing.NewBranchReferenceName(branch), true)
	if err != nil {
		t.Fatalf("remote branch %s: %v", branch, err)
	}
	return ref.Hash()
}

func TestDemoHasThreeDomainsWithHistory(t *testing.T) {
	s := newStudio(t)
	if len(s.cfg.Domains) != 3 {
		t.Fatalf("domains = %d, want 3", len(s.cfg.Domains))
	}
	snap, err := s.Snapshot("billing")
	if err != nil {
		t.Fatal(err)
	}
	if len(snap.Files) != 19 {
		t.Errorf("billing markdown files = %d, want 19", len(snap.Files))
	}
	if len(snap.Assets) != 1 || snap.Assets[0] != "references/attesters/sql-equality.py" {
		t.Errorf("assets = %v", snap.Assets)
	}
	changes, _ := s.Changes("billing")
	if len(changes) != 0 {
		t.Errorf("a fresh copy has changes: %+v", changes)
	}
	history, _ := s.History("billing", "metrics/churn-rate.md")
	if len(history) != 1 || !strings.HasPrefix(history[0].Message, "Churn rate") || history[0].Author != "Youssef Benali" {
		t.Errorf("history of churn-rate = %+v", history)
	}
	if all, _ := s.History("billing", ""); len(all) != 4 {
		t.Errorf("billing history = %d commits, want 4", len(all))
	}
}

func TestPublishDirect(t *testing.T) {
	s := newStudio(t)
	before := read(t, s, "billing", "metrics/churn-rate.md")
	if err := s.WriteFile("billing", "metrics/churn-rate.md", strings.Replace(before, "2.3 %", "2.4 %", 1)); err != nil {
		t.Fatal(err)
	}
	if err := s.WriteFile("billing", "policies/late-fee.md", "---\ntype: Policy\ntitle: Late fee\n---\n\nA late fee applies after 30 days.\n"); err != nil {
		t.Fatal(err)
	}
	changes, _ := s.Changes("billing")
	if len(changes) != 2 || changes[0].Kind != "modified" || changes[1].Kind != "added" {
		t.Fatalf("changes = %+v", changes)
	}
	// Publish only one of the two.
	result, err := s.Publish("billing", PublishRequest{Message: "Fix the churn example", Mode: "direct", Paths: []string{"metrics/churn-rate.md"}})
	if err != nil {
		t.Fatal(err)
	}
	if got := remoteRef(t, s, "billing", "main").String(); got != result.Commit {
		t.Errorf("server main = %s, want %s", got, result.Commit)
	}
	changes, _ = s.Changes("billing")
	if len(changes) != 1 || changes[0].Path != "policies/late-fee.md" {
		t.Errorf("the unselected file must stay unpublished: %+v", changes)
	}
	history, _ := s.History("billing", "metrics/churn-rate.md")
	if history[0].Message != "Fix the churn example" || history[0].Author != "Claire Martin" {
		t.Errorf("history[0] = %+v", history[0])
	}
}

func TestPublishProposalLeavesSharedVersionUntouched(t *testing.T) {
	s := newStudio(t)
	mainBefore := remoteRef(t, s, "risk", "main")
	original := read(t, s, "risk", "glossary/chargeback.md")
	if err := s.WriteFile("risk", "glossary/chargeback.md", original+"\nA second paragraph.\n"); err != nil {
		t.Fatal(err)
	}
	result, err := s.Publish("risk", PublishRequest{Message: "Clarify chargeback", Mode: "proposal", Paths: []string{"glossary/chargeback.md"}})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(result.Branch, "studio/claire-martin/") || !strings.HasSuffix(result.Branch, "-clarify-chargeback") {
		t.Errorf("branch = %q", result.Branch)
	}
	if !strings.Contains(result.ReviewURL, "https://github.acme.example/risk/knowledge/compare/main...studio/claire-martin/") {
		t.Errorf("review URL = %q", result.ReviewURL)
	}
	if got := remoteRef(t, s, "risk", result.Branch).String(); got != result.Commit {
		t.Errorf("server proposal branch = %s, want %s", got, result.Commit)
	}
	if remoteRef(t, s, "risk", "main") != mainBefore {
		t.Error("the shared branch moved on the server")
	}
	if read(t, s, "risk", "glossary/chargeback.md") != original {
		t.Error("the working copy did not return to the shared version")
	}
	if changes, _ := s.Changes("risk"); len(changes) != 0 {
		t.Errorf("changes after a proposal: %+v", changes)
	}
}

func TestSyncMergesAndReportsConflicts(t *testing.T) {
	s := newStudio(t)
	const page = "policies/data-retention.md"
	// A colleague edits the table; this person edits the first paragraph.
	colleague(t, s, "customer360", page, func(text string) string {
		return strings.Replace(text, "| Support conversations | 2 years |", "| Support conversations | 3 years |", 1)
	})
	mine := strings.Replace(read(t, s, "customer360", page), "for a fixed period after", "for a fixed period, set below, after", 1)
	if err := s.WriteFile("customer360", page, mine); err != nil {
		t.Fatal(err)
	}
	result, err := s.Sync("customer360")
	if err != nil {
		t.Fatal(err)
	}
	if result.Updated != 1 || len(result.Conflicts) != 0 {
		t.Fatalf("sync = %+v", result)
	}
	merged := read(t, s, "customer360", page)
	if !strings.Contains(merged, "3 years |") || !strings.Contains(merged, "set below, after") {
		t.Errorf("the merge lost an edit:\n%s", merged)
	}
	changes, _ := s.Changes("customer360")
	if len(changes) != 1 || !strings.Contains(*changes[0].Before, "3 years |") || strings.Contains(*changes[0].Before, "set below") {
		t.Errorf("after the merge only this person's edit must be unpublished: %+v", changes)
	}

	// Now both edit the same sentence.
	colleague(t, s, "customer360", page, func(text string) string {
		return strings.Replace(text, "Contact details | 3 years", "Contact details | 4 years", 1)
	})
	clash := strings.Replace(read(t, s, "customer360", page), "Contact details | 3 years", "Contact details | 5 years", 1)
	if err := s.WriteFile("customer360", page, clash); err != nil {
		t.Fatal(err)
	}
	result, err = s.Sync("customer360")
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Conflicts) != 1 || result.Conflicts[0] != page {
		t.Fatalf("conflicts = %v", result.Conflicts)
	}
	if !strings.Contains(read(t, s, "customer360", page), "Contact details | 5 years") {
		t.Error("the local text was not kept on a conflict")
	}

	// Publishing now is refused by nothing, but a stale copy is: the server moved again.
	colleague(t, s, "customer360", "glossary/household.md", func(text string) string { return text + "\nMore.\n" })
	_, err = s.Publish("customer360", PublishRequest{Message: "x", Mode: "direct", Paths: []string{page}})
	if err == nil || !strings.Contains(err.Error(), "Get the latest version") {
		t.Errorf("publishing a stale copy: err = %v", err)
	}
	if changes, _ := s.Changes("customer360"); len(changes) != 1 {
		t.Errorf("a failed publish must keep the edits as unpublished changes: %+v", changes)
	}
}

func TestPathsCannotLeaveTheBundle(t *testing.T) {
	s := newStudio(t)
	for _, bad := range []string{"../outside.md", ".git/config", "a/../../b.md", "C:\\Windows\\x.md", ""} {
		if err := s.WriteFile("billing", bad, "x"); err == nil {
			d, _ := s.domain("billing")
			if disk, _, _ := s.bundleFile(d, bad); !strings.HasPrefix(disk, s.workDir(d)) {
				t.Errorf("WriteFile(%q) wrote outside the bundle: %s", bad, disk)
			}
		}
	}
	if _, err := os.Stat(filepath.Join(s.dataDir, "workspaces", "demo", "billing", "outside.md")); err == nil {
		t.Error("a file was written outside the working copy")
	}
}

func TestDiscoverFindsBundlesPerOrganization(t *testing.T) {
	s := newStudio(t)
	mux := http.NewServeMux()
	reply := func(w http.ResponseWriter, v any) { _ = json.NewEncoder(w).Encode(v) }
	mux.HandleFunc("/api/v3/user/orgs", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer test-token" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		reply(w, []map[string]string{{"login": "billing"}, {"login": "hr"}})
	})
	mux.HandleFunc("/api/v3/orgs/billing/repos", func(w http.ResponseWriter, r *http.Request) {
		reply(w, []map[string]any{
			{"name": "knowledge", "description": "Billing knowledge base", "html_url": "https://github.acme.example/billing/knowledge"},
			{"name": "billing-api"},
			{"name": "old-docs", "archived": true},
		})
	})
	mux.HandleFunc("/api/v3/orgs/hr/repos", func(w http.ResponseWriter, r *http.Request) {
		reply(w, []map[string]any{{"name": "docs", "html_url": "https://github.acme.example/hr/docs"}})
	})
	mux.HandleFunc("/api/v3/repos/billing/knowledge/contents/index.md", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("---\nokf_version: \"0.3\"\ntitle: Billing\n---\n"))
	})
	mux.HandleFunc("/api/v3/repos/hr/docs/contents/index.md", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("# Just a readme\n"))
	})
	fake := httptest.NewServer(mux)
	defer fake.Close()

	found, err := s.Discover(fake.URL, "test-token")
	if err != nil {
		t.Fatal(err)
	}
	if len(found) != 1 || found[0].Org != "billing" || found[0].Repo != "knowledge" || !found[0].Added {
		t.Errorf("found = %+v", found)
	}
	if _, err := s.Discover(fake.URL, "wrong"); err == nil {
		t.Error("a wrong token must be reported")
	}
}

func TestFindBundleInSubdirectory(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "docs", "knowledge")
	_ = os.MkdirAll(dir, 0o755)
	_ = os.WriteFile(filepath.Join(root, "index.md"), []byte("# Not a bundle\n"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "index.md"), []byte("---\nokf_version: \"0.3\"\ntitle: X\n---\n"), 0o644)
	if got := findBundle(root); got != "docs/knowledge" {
		t.Errorf("findBundle = %q", got)
	}
}
