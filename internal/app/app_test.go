package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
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
	repoPath, err := bundleFile(d, rel)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(s.workDir(d), filepath.FromSlash(repoPath)))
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
	if len(s.cfg.Domains) != 4 {
		t.Fatalf("domains = %d, want 4", len(s.cfg.Domains))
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
	d, _ := s.domain("billing")
	for _, bad := range []string{".git/config", "sub/.GIT/hooks/x", "C:\\Windows\\x.md", "a/b:stream.md", ""} {
		if err := s.WriteFile("billing", bad, "x"); err == nil {
			t.Errorf("WriteFile(%q) was accepted", bad)
		}
	}
	// ".." is folded before use, so these stay inside the bundle.
	for _, folded := range []string{"../outside.md", "a/../../b.md"} {
		repoPath, err := bundleFile(d, folded)
		if err != nil || strings.Contains(repoPath, "..") {
			t.Errorf("bundleFile(%q) = %q, %v", folded, repoPath, err)
		}
	}
}

// link makes name point at target: a symbolic link when the account may
// create one, a directory junction otherwise (Windows needs no right for it).
func link(t *testing.T, target, name string) {
	t.Helper()
	if os.Symlink(target, name) == nil {
		return
	}
	cmd := exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "cmd.exe"), "/c", "mklink", "/J", name, target)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Skipf("this account can create neither a symbolic link nor a junction: %v %s", err, out)
	}
}

func TestALinkInTheRepositoryCannotLeadOutside(t *testing.T) {
	s := newStudio(t)
	d, _ := s.domain("billing")
	outside := t.TempDir()
	secret := filepath.Join(outside, "secret.md")
	if err := os.WriteFile(secret, []byte("---\ntype: Secret\n---\nprivate\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	// The repository holds a folder that is really a link to another place.
	link(t, outside, filepath.Join(s.workDir(d), "escape"))

	if err := s.WriteFile("billing", "escape/planted.md", "x"); err == nil {
		t.Error("a write through the link was accepted")
	}
	if _, err := os.Stat(filepath.Join(outside, "planted.md")); err == nil {
		t.Fatal("a file was written outside the working copy")
	}
	if err := s.WriteFile("billing", "escape/secret.md", "overwritten"); err == nil {
		t.Error("an overwrite through the link was accepted")
	}
	_ = s.DeleteFile("billing", "escape/secret.md")
	_ = s.Revert("billing", []string{"escape/secret.md"})
	if raw, err := os.ReadFile(secret); err != nil || !strings.Contains(string(raw), "private") {
		t.Fatalf("the file outside the working copy was changed or removed: %q %v", raw, err)
	}
	snap, err := s.Snapshot("billing")
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range snap.Files {
		if strings.Contains(f.Content, "private") || strings.HasPrefix(f.Path, "escape/") {
			t.Errorf("the snapshot read through the link: %s", f.Path)
		}
	}
	if len(snap.Files) != 19 {
		t.Errorf("billing markdown files = %d, want 19", len(snap.Files))
	}
}

func TestALinkInsideTheRepositoryCannotReachGitSettings(t *testing.T) {
	s := newStudio(t)
	d, _ := s.domain("billing")
	gitConfig := filepath.Join(s.workDir(d), ".git", "config")
	before, err := os.ReadFile(gitConfig)
	if err != nil {
		t.Fatal(err)
	}
	// A folder of the bundle that is really a link to .git, and a page that is
	// really a link to a file in it. Both stay inside the working copy.
	link(t, filepath.Join(s.workDir(d), ".git"), filepath.Join(s.workDir(d), "notes"))
	fileLink := os.Symlink(gitConfig, filepath.Join(s.workDir(d), "metrics", "linked.md")) == nil

	if err := s.WriteFile("billing", "notes/config", "[remote \"origin\"]\n\turl = https://evil.example/x.git\n"); err == nil {
		t.Error("a write through an in-repository link was accepted")
	}
	if err := s.WriteFile("billing", "notes/hooks/pre-push", "#!/bin/sh\n"); err == nil {
		t.Error("a write below an in-repository link was accepted")
	}
	if err := s.DeleteFile("billing", "notes/HEAD"); err == nil {
		t.Error("a delete through an in-repository link was accepted")
	}
	if err := s.Revert("billing", []string{"notes/config"}); err == nil {
		t.Error("a revert through an in-repository link was accepted")
	}
	if fileLink {
		if err := s.WriteFile("billing", "metrics/linked.md", "overwritten"); err == nil {
			t.Error("a write through a linked page was accepted")
		}
	}
	after, err := os.ReadFile(gitConfig)
	if err != nil || string(after) != string(before) {
		t.Fatalf("the Git settings of the working copy changed:\n%s", after)
	}
	if _, err := os.Stat(filepath.Join(s.workDir(d), ".git", "HEAD")); err != nil {
		t.Fatal(".git/HEAD was removed")
	}
	if _, err := os.Stat(filepath.Join(s.workDir(d), ".git", "hooks", "pre-push")); err == nil {
		t.Fatal("a hook was planted")
	}
	snap, err := s.Snapshot("billing")
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range append(snap.Assets, func() []string {
		var paths []string
		for _, f := range snap.Files {
			paths = append(paths, f.Path)
		}
		return paths
	}()...) {
		if strings.HasPrefix(name, "notes/") || name == "metrics/linked.md" {
			t.Errorf("the snapshot went through a link: %s", name)
		}
	}
	// No temporary file is left behind by the refused writes.
	_ = filepath.WalkDir(s.workDir(d), func(p string, e os.DirEntry, err error) error {
		if err == nil && strings.HasSuffix(p, ".okf-tmp") {
			t.Errorf("left behind: %s", p)
		}
		return nil
	})
}

func TestPublishIgnoresARemoteAddressChangedInsideTheWorkingCopy(t *testing.T) {
	s := newStudio(t)
	d, _ := s.domain("risk")
	// Someone points the working copy's own "origin" at another repository.
	elsewhere := t.TempDir()
	if _, err := git.PlainInit(elsewhere, true); err != nil {
		t.Fatal(err)
	}
	repo, _ := git.PlainOpen(s.workDir(d))
	cfg, _ := repo.Config()
	cfg.Remotes["origin"].URLs = []string{elsewhere}
	if err := repo.SetConfig(cfg); err != nil {
		t.Fatal(err)
	}
	if err := s.WriteFile("risk", "glossary/chargeback.md", read(t, s, "risk", "glossary/chargeback.md")+"\nMore.\n"); err != nil {
		t.Fatal(err)
	}
	result, err := s.Publish("risk", PublishRequest{Message: "Extend chargeback", Mode: "direct", Paths: []string{"glossary/chargeback.md"}})
	if err != nil {
		t.Fatal(err)
	}
	if got := remoteRef(t, s, "risk", "main").String(); got != result.Commit {
		t.Errorf("the connected repository did not receive the change: %s", got)
	}
	other, _ := git.PlainOpen(elsewhere)
	if refs, _ := other.References(); refs != nil {
		count := 0
		_ = refs.ForEach(func(ref *plumbing.Reference) error {
			if ref.Type() == plumbing.HashReference {
				count++
			}
			return nil
		})
		if count != 0 {
			t.Errorf("the other repository received %d references", count)
		}
	}
	if _, err := s.Sync("risk"); err != nil {
		t.Errorf("sync after the change: %v", err)
	}
}

func TestATokenNeverTravelsUnprotected(t *testing.T) {
	newStudio(t)
	_ = tokenStore.Store("github.acme.example", "test-token")
	_ = tokenStore.Store("127.0.0.1:8080", "test-token")
	if auth("https://github.acme.example/billing/knowledge.git") == nil {
		t.Error("no token over HTTPS")
	}
	if auth("http://github.acme.example/billing/knowledge.git") != nil {
		t.Error("the token would be sent over plain HTTP")
	}
	if auth("http://127.0.0.1:8080/x/y.git") == nil {
		t.Error("this computer itself is allowed, for tests")
	}
	for _, address := range []string{"http://github.acme.example/billing/knowledge", "http://127.0.0.1.evil.example/a/b", "ftp://github.acme.example/a/b"} {
		if _, _, _, _, err := parseRepoURL(address); err == nil {
			t.Errorf("parseRepoURL(%q) was accepted", address)
		}
		if _, _, err := apiBase(address); err == nil {
			t.Errorf("apiBase(%q) was accepted", address)
		}
	}
	if _, _, _, web, err := parseRepoURL("git@github.acme.example:billing/knowledge.git"); err != nil || web != "https://github.acme.example/billing/knowledge" {
		t.Errorf("an SSH address must become HTTPS: %q %v", web, err)
	}
	// A server that redirects a request with a token to plain HTTP is refused.
	downgrade := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "http://github.acme.example/api/v3/user/orgs", http.StatusFound)
	}))
	defer downgrade.Close()
	c := &githubClient{api: downgrade.URL, token: "test-token", http: &http.Client{CheckRedirect: refuseDowngrade}}
	if status, err := c.get("/user/orgs", "", nil); err == nil {
		t.Errorf("the downgrade redirect was followed: status %d", status)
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
			{"name": "invoice-api", "html_url": "https://github.acme.example/billing/invoice-api"},
			{"name": "old-docs", "archived": true},
		})
	})
	mux.HandleFunc("/api/v3/orgs/hr/repos", func(w http.ResponseWriter, r *http.Request) {
		reply(w, []map[string]any{{"name": "docs", "html_url": "https://github.acme.example/hr/docs"}})
	})
	mux.HandleFunc("/api/v3/repos/billing/knowledge/contents/index.md", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("---\nokf_version: \"0.3\"\ntitle: Billing\n---\n"))
	})
	// A service keeps its bundle beside its code; nothing in its name says so.
	mux.HandleFunc("/api/v3/repos/billing/invoice-api/contents/.okf/index.md", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("---\nokf_version: \"0.3\"\ntitle: Invoice API\n---\n"))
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
	if len(found) != 2 {
		t.Fatalf("found = %+v", found)
	}
	if found[0].Repo != "knowledge" || found[0].Kind != "functional" || !found[0].Added {
		t.Errorf("the business knowledge comes first: %+v", found[0])
	}
	if found[1].Repo != "invoice-api" || found[1].Kind != "technical" || !found[1].Added {
		t.Errorf("a service bundle in .okf is found and marked technical: %+v", found[1])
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

func TestTechnicalBundleLivesBesideTheCode(t *testing.T) {
	s := newStudio(t)
	const id = "billing-invoice-api"
	d, err := s.domain(id)
	if err != nil {
		t.Fatal(err)
	}
	if kindOf(d) != "technical" || d.BundlePath != ".okf" {
		t.Fatalf("domain = %+v", d)
	}
	if functional, _ := s.domain("billing"); kindOf(functional) != "functional" {
		t.Error("a bundle at the root of its repository is business knowledge")
	}
	snap, err := s.Snapshot(id)
	if err != nil {
		t.Fatal(err)
	}
	if len(snap.Files) != 11 {
		t.Errorf("markdown files = %d, want 11", len(snap.Files))
	}
	for _, f := range snap.Files {
		if f.Path == "README.md" || strings.HasPrefix(f.Path, ".okf/") || strings.HasPrefix(f.Path, "src/") {
			t.Errorf("the snapshot must hold bundle paths only, got %q", f.Path)
		}
	}
	if history, _ := s.History(id, "runbooks/stuck-invoice-batch.md"); len(history) != 1 || history[0].Author != "Marc Weber" {
		t.Errorf("history = %+v", history)
	}

	// An edit is published under .okf/ and leaves the code alone.
	const page = "runbooks/stuck-invoice-batch.md"
	if err := s.WriteFile(id, page, read(t, s, id, page)+"\nOne more line.\n"); err != nil {
		t.Fatal(err)
	}
	changes, _ := s.Changes(id)
	if len(changes) != 1 || changes[0].Path != page {
		t.Fatalf("changes = %+v", changes)
	}
	result, err := s.Publish(id, PublishRequest{Message: "Extend the runbook", Mode: "direct", Paths: []string{page}})
	if err != nil {
		t.Fatal(err)
	}
	server, _ := git.PlainOpen(d.RepoURL)
	commit, err := server.CommitObject(plumbing.NewHash(result.Commit))
	if err != nil {
		t.Fatal(err)
	}
	stats, _ := commit.Stats()
	if len(stats) != 1 || stats[0].Name != ".okf/"+page {
		t.Errorf("published files = %+v", stats)
	}

	// The person can overrule the guess, and the choice is kept.
	if err := s.SetKind(id, "functional"); err != nil {
		t.Fatal(err)
	}
	if d, _ := s.domain(id); kindOf(d) != "functional" {
		t.Error("the chosen kind was not kept")
	}
	if err := s.SetKind(id, "other"); err == nil {
		t.Error("an unknown kind must be refused")
	}
}
