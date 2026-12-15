package app

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/epiclabs-io/diff3"
	"github.com/go-git/go-git/v5"
	"github.com/go-git/go-git/v5/config"
	"github.com/go-git/go-git/v5/plumbing"
	"github.com/go-git/go-git/v5/plumbing/object"
	"github.com/go-git/go-git/v5/plumbing/transport"
	"github.com/go-git/go-git/v5/plumbing/transport/client"
	githttp "github.com/go-git/go-git/v5/plumbing/transport/http"
	"github.com/go-git/go-git/v5/plumbing/transport/server"
)

func init() {
	// A repository on the local disk is served by go-git's own Git server, so
	// the Studio needs no git.exe on the machine, not even for the samples.
	client.InstallProtocol("file", server.NewClient(server.DefaultLoader))
	// A server must not be able to redirect a request that carries a token to
	// an unprotected address.
	guarded := githttp.NewClient(&http.Client{CheckRedirect: refuseDowngrade})
	client.InstallProtocol("https", guarded)
	client.InstallProtocol("http", guarded)
}

const maxTextFile = 2 << 20

// File is one Markdown file of a bundle.
type File struct {
	Path    string `json:"path"`
	Content string `json:"content"`
}

// Snapshot is a bundle as it is on disk now.
type Snapshot struct {
	Files  []File   `json:"files"`
	Assets []string `json:"assets"`
	Head   string   `json:"head"`
	Branch string   `json:"branch"`
}

// Change is one file that differs from the last published version.
type Change struct {
	Path   string  `json:"path"`
	Kind   string  `json:"kind"`
	Before *string `json:"before"`
	After  *string `json:"after"`
}

// Commit is one published change.
type Commit struct {
	ID      string `json:"id"`
	Author  string `json:"author"`
	Email   string `json:"email"`
	Date    string `json:"date"`
	Message string `json:"message"`
}

// PublishRequest says what to share and how.
type PublishRequest struct {
	Message string   `json:"message"`
	Mode    string   `json:"mode"`
	Paths   []string `json:"paths"`
}

// PublishResult says where the changes went.
type PublishResult struct {
	Commit    string `json:"commit"`
	Branch    string `json:"branch"`
	Mode      string `json:"mode"`
	ReviewURL string `json:"reviewUrl,omitempty"`
}

// SyncResult reports what the shared version brought.
type SyncResult struct {
	Updated   int      `json:"updated"`
	Conflicts []string `json:"conflicts"`
}

// ---- paths -----------------------------------------------------------------

// bundleFile maps a bundle-relative path to its path in the repository. It
// refuses anything that would leave the bundle by its name; the tree type
// refuses what would leave it through a link.
func bundleFile(d *Domain, rel string) (repoPath string, err error) {
	clean := path.Clean("/" + strings.ReplaceAll(rel, "\\", "/"))[1:]
	if clean == "" || clean == "." {
		return "", userError("A file path is missing.")
	}
	for _, segment := range strings.Split(clean, "/") {
		if segment == ".." || strings.EqualFold(segment, ".git") || strings.ContainsAny(segment, `:*?"<>|`) {
			return "", userError("This file path is not allowed.")
		}
	}
	return path.Join(d.BundlePath, clean), nil
}

func (s *Studio) open(d *Domain) (*git.Repository, *git.Worktree, error) {
	repo, err := git.PlainOpen(s.workDir(d))
	if err != nil {
		return nil, nil, userError("The local copy of this domain is missing or damaged. Disconnect it and connect it again.")
	}
	wt, err := repo.Worktree()
	if err != nil {
		return nil, nil, err
	}
	return repo, wt, nil
}

func auth(repoURL string) transport.AuthMethod {
	u, err := url.Parse(repoURL)
	if err != nil || !secureURL(u) {
		return nil
	}
	if token := tokenStore.Load(u.Host); token != "" {
		return &githttp.BasicAuth{Username: "x-access-token", Password: token}
	}
	return nil
}

// The address that receives a token is always the one the person connected
// (Domain.RepoURL, kept in the Studio's own settings). It is passed to every
// fetch and push, so the remote address stored inside the working copy is
// never trusted: that file is part of the downloaded content.

// friendly turns a Git failure into words for a person who does not know Git.
func friendly(err error, doing string) error {
	if err == nil {
		return nil
	}
	var ue *UserError
	if errors.As(err, &ue) {
		return err
	}
	text := err.Error()
	switch {
	case errors.Is(err, transport.ErrAuthenticationRequired), errors.Is(err, transport.ErrAuthorizationFailed),
		strings.Contains(text, "authentication required"), strings.Contains(text, "authorization failed"):
		return userError("GitHub did not accept your access. Add or renew your access token under \"Domains and profile\".")
	case errors.Is(err, transport.ErrRepositoryNotFound), strings.Contains(text, "repository not found"):
		return userError("The repository was not found, or you have no access to it.")
	case strings.Contains(text, "non-fast-forward"), strings.Contains(text, "fetch first"):
		return userError("Someone published before you. Choose \"Get the latest version\", then publish again.")
	case strings.Contains(text, "protected branch"), strings.Contains(text, "pre-receive hook declined"), strings.Contains(text, "GH006"), strings.Contains(text, "GH013"):
		return userError("This domain does not allow direct publishing. Choose \"Send for review\" instead.")
	case strings.Contains(text, "no such host"), strings.Contains(text, "dial tcp"), strings.Contains(text, "i/o timeout"):
		return userError("The server could not be reached. Check your network or VPN, then try again.")
	}
	return userError(fmt.Sprintf("Could not %s: %s", doing, text))
}

// ---- reading ---------------------------------------------------------------

// Snapshot reads every file of the bundle from the working copy.
func (s *Studio) Snapshot(id string) (*Snapshot, error) {
	d, err := s.domain(id)
	if err != nil {
		return nil, err
	}
	defer s.lockDomain(id)()
	repo, _, err := s.open(d)
	if err != nil {
		return nil, err
	}
	snap := &Snapshot{Files: []File{}, Assets: []string{}, Branch: d.Branch}
	if head, err := repo.Head(); err == nil {
		snap.Head = head.Hash().String()
	}
	t, err := s.tree(d)
	if err != nil {
		return nil, err
	}
	defer t.Close()
	base := d.BundlePath
	if base == "" {
		base = "."
	} else if t.check(base+"/index.md") != nil {
		return nil, errLinkPath
	}
	err = fs.WalkDir(t.root.FS(), base, func(p string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			if p == base {
				return walkErr
			}
			return nil // An unreadable entry, or a link that leaves the copy: not part of the bundle.
		}
		rel := strings.TrimPrefix(strings.TrimPrefix(p, base), "/")
		if entry.Type()&special != 0 {
			// A link or a junction, wherever it points: not part of the bundle.
			if entry.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if entry.IsDir() {
			// Section 3.2: dot-paths are not part of the bundle. This also skips .git.
			if p != base && strings.HasPrefix(entry.Name(), ".") {
				return fs.SkipDir
			}
			return nil
		}
		if strings.HasPrefix(entry.Name(), ".") || !entry.Type().IsRegular() {
			return nil
		}
		if strings.HasSuffix(entry.Name(), ".md") {
			if text := t.read(p); text != nil {
				snap.Files = append(snap.Files, File{Path: rel, Content: *text})
				return nil
			}
		}
		snap.Assets = append(snap.Assets, rel)
		return nil
	})
	return snap, err
}

func headCommit(repo *git.Repository) (*object.Commit, error) {
	head, err := repo.Head()
	if err != nil {
		return nil, err
	}
	return repo.CommitObject(head.Hash())
}

// blob returns the content of a repository path in a commit, or nil.
func blob(commit *object.Commit, repoPath string) *string {
	if commit == nil {
		return nil
	}
	file, err := commit.File(repoPath)
	if err != nil {
		return nil
	}
	text, err := file.Contents()
	if err != nil {
		return nil
	}
	return &text
}

// changes lists the files of the bundle that differ from HEAD. The caller
// holds the domain lock.
func (s *Studio) changes(d *Domain, repo *git.Repository, wt *git.Worktree) ([]Change, error) {
	t, err := s.tree(d)
	if err != nil {
		return nil, err
	}
	defer t.Close()
	status, err := wt.Status()
	if err != nil {
		return nil, err
	}
	commit, _ := headCommit(repo)
	prefix := ""
	if d.BundlePath != "" {
		prefix = strings.TrimSuffix(d.BundlePath, "/") + "/"
	}
	out := []Change{}
	for repoPath, st := range status {
		if st.Worktree == git.Unmodified && st.Staging == git.Unmodified {
			continue
		}
		if !strings.HasPrefix(repoPath, prefix) {
			continue
		}
		rel := strings.TrimPrefix(repoPath, prefix)
		if hidden(rel) {
			continue
		}
		before := blob(commit, repoPath)
		after := t.read(repoPath)
		switch {
		case before == nil && after == nil:
			continue
		case before == nil:
			out = append(out, Change{Path: rel, Kind: "added", After: after})
		case after == nil:
			out = append(out, Change{Path: rel, Kind: "deleted", Before: before})
		case *before != *after:
			// Compare the bytes too: a status can differ for reasons that are not content.
			out = append(out, Change{Path: rel, Kind: "modified", Before: before, After: after})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Path < out[j].Path })
	return out, nil
}

func hidden(rel string) bool {
	for _, segment := range strings.Split(rel, "/") {
		if strings.HasPrefix(segment, ".") {
			return true
		}
	}
	return false
}

// Changes lists what is not published yet.
func (s *Studio) Changes(id string) ([]Change, error) {
	d, err := s.domain(id)
	if err != nil {
		return nil, err
	}
	defer s.lockDomain(id)()
	repo, wt, err := s.open(d)
	if err != nil {
		return nil, err
	}
	return s.changes(d, repo, wt)
}

// History lists published changes, newest first, for a page or the bundle.
func (s *Studio) History(id, rel string) ([]Commit, error) {
	d, err := s.domain(id)
	if err != nil {
		return nil, err
	}
	defer s.lockDomain(id)()
	repo, _, err := s.open(d)
	if err != nil {
		return nil, err
	}
	options := &git.LogOptions{Order: git.LogOrderCommitterTime}
	if rel != "" {
		repoPath, err := bundleFile(d, rel)
		if err != nil {
			return nil, err
		}
		options.PathFilter = func(p string) bool { return p == repoPath }
	} else if d.BundlePath != "" {
		prefix := strings.TrimSuffix(d.BundlePath, "/") + "/"
		options.PathFilter = func(p string) bool { return strings.HasPrefix(p, prefix) }
	}
	iter, err := repo.Log(options)
	if err != nil {
		return []Commit{}, nil
	}
	defer iter.Close()
	out := []Commit{}
	for len(out) < 30 {
		c, err := iter.Next()
		if err != nil {
			break
		}
		out = append(out, Commit{
			ID: c.Hash.String(), Author: c.Author.Name, Email: c.Author.Email,
			Date: c.Author.When.UTC().Format(time.RFC3339), Message: strings.SplitN(strings.TrimSpace(c.Message), "\n", 2)[0],
		})
	}
	return out, nil
}

// ---- writing ---------------------------------------------------------------

// WriteFile saves one file of the bundle in the working copy.
func (s *Studio) WriteFile(id, rel, content string) error {
	d, err := s.domain(id)
	if err != nil {
		return err
	}
	defer s.lockDomain(id)()
	repoPath, err := bundleFile(d, rel)
	if err != nil {
		return err
	}
	t, err := s.tree(d)
	if err != nil {
		return err
	}
	defer t.Close()
	return t.write(repoPath, content)
}

// DeleteFile removes one file of the bundle from the working copy.
func (s *Studio) DeleteFile(id, rel string) error {
	d, err := s.domain(id)
	if err != nil {
		return err
	}
	defer s.lockDomain(id)()
	repoPath, err := bundleFile(d, rel)
	if err != nil {
		return err
	}
	t, err := s.tree(d)
	if err != nil {
		return err
	}
	defer t.Close()
	return t.remove(repoPath)
}

// restore puts a repository path back to its content in a commit.
func restore(t *tree, commit *object.Commit, repoPath string) error {
	return t.put(repoPath, blob(commit, repoPath))
}

// Revert discards the unpublished changes of some files.
func (s *Studio) Revert(id string, rels []string) error {
	d, err := s.domain(id)
	if err != nil {
		return err
	}
	defer s.lockDomain(id)()
	repo, _, err := s.open(d)
	if err != nil {
		return err
	}
	commit, _ := headCommit(repo)
	t, err := s.tree(d)
	if err != nil {
		return err
	}
	defer t.Close()
	for _, rel := range rels {
		repoPath, err := bundleFile(d, rel)
		if err != nil {
			return err
		}
		if err := restore(t, commit, repoPath); err != nil {
			return err
		}
	}
	return nil
}

// ---- sync ------------------------------------------------------------------

// merge3 merges two edits of the same text. ok is false on a real conflict.
func merge3(base, mine, theirs string) (merged string, ok bool) {
	result, err := diff3.Merge(strings.NewReader(mine), strings.NewReader(base), strings.NewReader(theirs), false, "mine", "theirs")
	if err != nil || result.Conflicts {
		return "", false
	}
	raw, err := io.ReadAll(result.Result)
	if err != nil {
		return "", false
	}
	merged = string(raw)
	// diff3 works on lines and can drop the final newline; keep the author's.
	if strings.HasSuffix(mine, "\n") && !strings.HasSuffix(merged, "\n") {
		merged += "\n"
	}
	return merged, true
}

// Sync brings the working copy to the shared version and puts the person's
// unpublished changes back on top of it. A page that both sides changed is
// merged when the edits do not overlap; otherwise the local text is kept and
// the page is reported.
func (s *Studio) Sync(id string) (*SyncResult, error) {
	d, err := s.domain(id)
	if err != nil {
		return nil, err
	}
	defer s.lockDomain(id)()
	repo, wt, err := s.open(d)
	if err != nil {
		return nil, err
	}
	result := &SyncResult{Conflicts: []string{}}
	err = repo.Fetch(&git.FetchOptions{
		RemoteName: "origin", RemoteURL: d.RepoURL, Auth: auth(d.RepoURL), Force: true,
		RefSpecs: []config.RefSpec{"+refs/heads/*:refs/remotes/origin/*"},
	})
	if err != nil && !errors.Is(err, git.NoErrAlreadyUpToDate) {
		return nil, friendly(err, "get the latest version")
	}
	remote, err := repo.Reference(plumbing.NewRemoteReferenceName("origin", d.Branch), true)
	if err != nil {
		return nil, userError(fmt.Sprintf("The shared version (%s) no longer exists on the server.", d.Branch))
	}
	oldCommit, err := headCommit(repo)
	if err != nil {
		return nil, err
	}
	if remote.Hash() == oldCommit.Hash {
		return result, nil
	}
	newCommit, err := repo.CommitObject(remote.Hash())
	if err != nil {
		return nil, err
	}
	local, err := s.changes(d, repo, wt)
	if err != nil {
		return nil, err
	}
	if oldTree, err := oldCommit.Tree(); err == nil {
		if newTree, err := newCommit.Tree(); err == nil {
			if diff, err := oldTree.Diff(newTree); err == nil {
				result.Updated = len(diff)
			}
		}
	}
	if err := wt.Reset(&git.ResetOptions{Commit: remote.Hash(), Mode: git.HardReset}); err != nil {
		return nil, friendly(err, "update the local copy")
	}
	t, err := s.tree(d)
	if err != nil {
		return nil, err
	}
	defer t.Close()
	for _, change := range local {
		repoPath, err := bundleFile(d, change.Path)
		if err != nil {
			return nil, err
		}
		theirs := blob(newCommit, repoPath)
		same := func(a, b *string) bool { return (a == nil && b == nil) || (a != nil && b != nil && *a == *b) }
		write := func(text *string) error { return t.put(repoPath, text) }
		switch {
		case same(theirs, change.Before): // Only this person changed it.
			err = write(change.After)
		case same(theirs, change.After): // Both made the same change.
		case change.Before != nil && change.After != nil && theirs != nil:
			if merged, ok := merge3(*change.Before, *change.After, *theirs); ok {
				err = write(&merged)
			} else {
				err = write(change.After)
				result.Conflicts = append(result.Conflicts, change.Path)
			}
		case change.After == nil: // Removed here, changed there: keep theirs.
			result.Conflicts = append(result.Conflicts, change.Path)
		default:
			err = write(change.After)
			result.Conflicts = append(result.Conflicts, change.Path)
		}
		if err != nil {
			return nil, err
		}
	}
	return result, nil
}

// ---- publish ---------------------------------------------------------------

var slugRE = regexp.MustCompile(`[^a-z0-9]+`)

func slug(text string, max int) string {
	out := strings.Trim(slugRE.ReplaceAllString(strings.ToLower(text), "-"), "-")
	if len(out) > max {
		out = strings.Trim(out[:max], "-")
	}
	if out == "" {
		out = "change"
	}
	return out
}

// reviewURL builds the address where a person opens the review request.
func reviewURL(d *Domain, branch string) string {
	if !strings.HasPrefix(d.WebURL, "http") {
		return ""
	}
	base := strings.TrimSuffix(d.WebURL, "/")
	return fmt.Sprintf("%s/compare/%s...%s?expand=1", base, url.PathEscape(d.Branch), strings.ReplaceAll(url.PathEscape(branch), "%2F", "/"))
}

// Publish shares the chosen files. In "direct" mode they go to the shared
// branch. In "proposal" mode they go to a new branch for an approver, and the
// working copy returns to the shared version. The working copy never switches
// branch: the commit is made in place and, for a proposal, the shared branch
// is then moved back.
func (s *Studio) Publish(id string, req PublishRequest) (*PublishResult, error) {
	d, err := s.domain(id)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	profile := s.cfg.Profile
	s.mu.Unlock()
	if profile == nil || profile.Name == "" || profile.Email == "" {
		return nil, userError("Set your name and email under \"Domains and profile\" first. Published changes carry them.")
	}
	if len(req.Paths) == 0 {
		return nil, userError("Nothing is selected to publish.")
	}
	message := strings.TrimSpace(req.Message)
	if message == "" {
		message = "Update the knowledge base"
	}
	defer s.lockDomain(id)()
	repo, wt, err := s.open(d)
	if err != nil {
		return nil, err
	}
	previous, err := headCommit(repo)
	if err != nil {
		return nil, err
	}
	t, err := s.tree(d)
	if err != nil {
		return nil, err
	}
	defer t.Close()
	repoPaths := make([]string, 0, len(req.Paths))
	for _, rel := range req.Paths {
		repoPath, err := bundleFile(d, rel)
		if err != nil {
			return nil, err
		}
		if t.regular(repoPath) {
			_, err = wt.Add(repoPath)
		} else if blob(previous, repoPath) != nil {
			_, err = wt.Remove(repoPath)
		}
		if err != nil {
			return nil, friendly(err, "prepare the changes")
		}
		repoPaths = append(repoPaths, repoPath)
	}
	now := time.Now()
	signature := &object.Signature{Name: profile.Name, Email: profile.Email, When: now}
	hash, err := wt.Commit(message+"\n\nPublished with OKF Studio.\n", &git.CommitOptions{Author: signature})
	if err != nil {
		_ = wt.Reset(&git.ResetOptions{Commit: previous.Hash, Mode: git.MixedReset})
		if errors.Is(err, git.ErrEmptyCommit) {
			return nil, userError("These files are already the same as the published version.")
		}
		return nil, friendly(err, "record the changes")
	}
	// undo keeps the person's edits as unpublished changes when sharing fails.
	undo := func() { _ = wt.Reset(&git.ResetOptions{Commit: previous.Hash, Mode: git.MixedReset}) }

	result := &PublishResult{Commit: hash.String(), Mode: req.Mode, Branch: d.Branch}
	if req.Mode == "proposal" {
		branch := fmt.Sprintf("studio/%s/%s-%s", slug(profile.Name, 24), now.UTC().Format("20060102-1504"), slug(message, 40))
		ref := plumbing.NewBranchReferenceName(branch)
		if err := repo.Storer.SetReference(plumbing.NewHashReference(ref, hash)); err != nil {
			undo()
			return nil, err
		}
		spec := config.RefSpec(fmt.Sprintf("%s:%s", ref, ref))
		if err := repo.Push(&git.PushOptions{RemoteName: "origin", RemoteURL: d.RepoURL, RefSpecs: []config.RefSpec{spec}, Auth: auth(d.RepoURL)}); err != nil {
			_ = repo.Storer.RemoveReference(ref)
			undo()
			return nil, friendly(err, "send the changes for review")
		}
		// Back to the shared version: the proposal lives on its own branch now.
		if err := wt.Reset(&git.ResetOptions{Commit: previous.Hash, Mode: git.MixedReset}); err != nil {
			return nil, err
		}
		for _, repoPath := range repoPaths {
			if err := restore(t, previous, repoPath); err != nil {
				return nil, err
			}
		}
		result.Branch = branch
		result.ReviewURL = reviewURL(d, branch)
		return result, nil
	}

	ref := plumbing.NewBranchReferenceName(d.Branch)
	spec := config.RefSpec(fmt.Sprintf("%s:%s", ref, ref))
	if err := repo.Push(&git.PushOptions{RemoteName: "origin", RemoteURL: d.RepoURL, RefSpecs: []config.RefSpec{spec}, Auth: auth(d.RepoURL)}); err != nil {
		undo()
		return nil, friendly(err, "publish")
	}
	return result, nil
}

// ---- connecting a domain ---------------------------------------------------

var okfVersionRE = regexp.MustCompile(`(?m)^okf_version\s*:`)

// findBundle locates the bundle root in a working copy: the directory whose
// index.md declares okf_version (section 8.1).
func findBundle(root string) string {
	dir, err := os.OpenRoot(root)
	if err != nil {
		return ""
	}
	defer dir.Close()
	declares := func(candidate string) bool {
		raw, err := dir.ReadFile(path.Join(candidate, "index.md"))
		if err != nil || !bytes.HasPrefix(bytes.TrimPrefix(raw, []byte("\xef\xbb\xbf")), []byte("---")) {
			return false
		}
		end := bytes.Index(raw[3:], []byte("\n---"))
		return end > 0 && okfVersionRE.Match(raw[:end+3])
	}
	for _, candidate := range []string{"", ".okf", "okf", "knowledge", "docs/knowledge", "docs/okf", "docs"} {
		if declares(candidate) {
			return candidate
		}
	}
	found := ""
	_ = fs.WalkDir(dir.FS(), ".", func(p string, entry fs.DirEntry, err error) error {
		if err != nil || !entry.IsDir() {
			return nil
		}
		if entry.Name() == ".git" || entry.Name() == "node_modules" || strings.Count(p, "/") > 3 {
			return fs.SkipDir
		}
		if p != "." && declares(p) {
			found = p
			return fs.SkipAll
		}
		return nil
	})
	return found
}

// parseRepoURL reads host, organization and repository from a clone address.
func parseRepoURL(raw string) (host, org, repo, web string, err error) {
	raw = strings.TrimSpace(raw)
	if m := regexp.MustCompile(`^git@([^:]+):([^/]+)/(.+?)(\.git)?$`).FindStringSubmatch(raw); m != nil {
		raw = fmt.Sprintf("https://%s/%s/%s", m[1], m[2], m[3])
	}
	u, perr := url.Parse(raw)
	if perr == nil && u.Scheme == "http" && !secureURL(u) {
		return "", "", "", "", userError(httpsOnly)
	}
	if perr != nil || !secureURL(u) {
		return "", "", "", "", userError("Give the web address of the repository, for example https://github.example.com/billing/knowledge")
	}
	parts := strings.Split(strings.Trim(strings.TrimSuffix(u.Path, ".git"), "/"), "/")
	if len(parts) < 2 {
		return "", "", "", "", userError("The address must name an organization and a repository.")
	}
	org, repo = parts[len(parts)-2], parts[len(parts)-1]
	web = fmt.Sprintf("%s://%s/%s", u.Scheme, u.Host, strings.Join(parts, "/"))
	return u.Host, org, repo, web, nil
}

var titleRE = regexp.MustCompile(`(?m)^title\s*:\s*["']?(.+?)["']?\s*$`)

// AddDomain downloads the repository of a domain and starts following it.
func (s *Studio) AddDomain(repoURL, name, token string) (*Domain, error) {
	host, org, repo, web, err := parseRepoURL(repoURL)
	if err != nil {
		return nil, err
	}
	if token != "" {
		if err := tokenStore.Store(host, token); err != nil {
			return nil, userError("The access token could not be stored in the Windows Credential Manager: " + err.Error())
		}
	}
	s.mu.Lock()
	id := slug(org, 40)
	for _, d := range s.cfg.Domains {
		if d.WebURL == web {
			s.mu.Unlock()
			return nil, userError("This domain is already connected.")
		}
		if d.ID == id {
			id = slug(org+"-"+repo, 60)
		}
	}
	s.mu.Unlock()

	dir := path.Join("workspaces", slug(host, 60), slug(org, 60), slug(repo, 60))
	target := filepath.Join(s.dataDir, filepath.FromSlash(dir))
	if _, err := os.Stat(target); err == nil {
		if err := os.RemoveAll(target); err != nil {
			return nil, err
		}
	}
	cloneURL := web + ".git"
	repository, err := git.PlainClone(target, false, &git.CloneOptions{URL: cloneURL, Auth: auth(cloneURL)})
	if err != nil {
		_ = os.RemoveAll(target)
		return nil, friendly(err, "download the repository")
	}
	head, err := repository.Head()
	if err != nil {
		_ = os.RemoveAll(target)
		return nil, userError("The repository is empty.")
	}
	d := &Domain{ID: id, Name: name, Org: org, Repo: repo, RepoURL: cloneURL, WebURL: web, Branch: head.Name().Short(), Dir: dir}
	d.BundlePath = findBundle(target)
	if d.Name == "" {
		d.Name = bundleTitle(target, d.BundlePath, org)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.cfg.Domains = append(s.cfg.Domains, d)
	if s.cfg.InstanceURL == "" {
		s.cfg.InstanceURL = strings.TrimSuffix(web, "/"+org+"/"+repo)
	}
	return d, s.save()
}

func bundleTitle(workDir, bundlePath, fallback string) string {
	var raw []byte
	dir, err := os.OpenRoot(workDir)
	if err == nil {
		raw, err = dir.ReadFile(path.Join(bundlePath, "index.md"))
		dir.Close()
	}
	if err == nil {
		if m := titleRE.FindSubmatch(raw); m != nil {
			title := strings.TrimSpace(string(m[1]))
			title = regexp.MustCompile(`(?i)\s+knowledge\s+base$`).ReplaceAllString(title, "")
			if title != "" {
				return title
			}
		}
	}
	return fallback
}

// RemoveDomain stops following a domain and deletes its local copy. The
// repository on the server is not touched.
func (s *Studio) RemoveDomain(id string) error {
	d, err := s.domain(id)
	if err != nil {
		return err
	}
	defer s.lockDomain(id)()
	s.mu.Lock()
	kept := s.cfg.Domains[:0]
	for _, other := range s.cfg.Domains {
		if other.ID != id {
			kept = append(kept, other)
		}
	}
	s.cfg.Domains = kept
	err = s.save()
	s.mu.Unlock()
	if err != nil {
		return err
	}
	return os.RemoveAll(s.workDir(d))
}
