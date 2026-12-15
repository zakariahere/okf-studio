package app

import (
	"errors"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"unicode/utf8"
)

// A downloaded repository is content that someone else wrote. It can hold a
// link that points outside its own directory. Every read and write of a
// working copy therefore goes through an os.Root, which the operating system
// keeps inside that directory, links included.
type tree struct{ root *os.Root }

func (s *Studio) tree(d *Domain) (*tree, error) {
	root, err := os.OpenRoot(s.workDir(d))
	if err != nil {
		return nil, userError("The local copy of this domain is missing or damaged. Disconnect it and connect it again.")
	}
	return &tree{root: root}, nil
}

func (t *tree) Close() { _ = t.root.Close() }

// regular reports whether a repository path is an ordinary file. A link is
// not, wherever it points.
func (t *tree) regular(repoPath string) bool {
	info, err := t.root.Lstat(repoPath)
	return err == nil && info.Mode().IsRegular()
}

// read returns the text of an ordinary file, or nil.
func (t *tree) read(repoPath string) *string {
	if !t.regular(repoPath) {
		return nil
	}
	raw, err := t.root.ReadFile(repoPath)
	if err != nil || len(raw) > maxTextFile || !utf8.Valid(raw) {
		return nil
	}
	text := string(raw)
	return &text
}

var errNotAFile = userError("This page is a link or a folder in the repository, not a file. The Studio does not write through it.")

// write replaces an ordinary file, or creates one. It writes a temporary file
// first, so a crash never leaves half a page.
func (t *tree) write(repoPath, content string) error {
	if _, err := t.root.Lstat(repoPath); err == nil && !t.regular(repoPath) {
		return errNotAFile
	}
	if dir := path.Dir(repoPath); dir != "." {
		if err := t.root.MkdirAll(dir, 0o755); err != nil {
			return outside(err)
		}
	}
	tmp := repoPath + ".okf-tmp"
	if err := t.root.WriteFile(tmp, []byte(content), 0o644); err != nil {
		return outside(err)
	}
	if err := t.root.Rename(tmp, repoPath); err != nil {
		_ = t.root.Remove(tmp)
		return outside(err)
	}
	return nil
}

// remove deletes a file. A missing file is not an error.
func (t *tree) remove(repoPath string) error {
	if err := t.root.Remove(repoPath); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return outside(err)
	}
	return nil
}

// put writes the text, or removes the file when there is none.
func (t *tree) put(repoPath string, text *string) error {
	if text == nil {
		return t.remove(repoPath)
	}
	return t.write(repoPath, *text)
}

// outside gives a readable message when the operating system refused a path
// that leaves the working copy.
func outside(err error) error {
	var pathErr *fs.PathError
	if errors.As(err, &pathErr) && pathErr.Err != nil && pathErr.Err.Error() == "path escapes from parent" {
		return userError("This path leads outside the knowledge base, through a link in the repository. The Studio does not follow it.")
	}
	return err
}

// secureURL says whether an access token may travel to this address: over
// HTTPS only. Plain HTTP is accepted for this computer itself and nothing else.
func secureURL(u *url.URL) bool {
	if u == nil || u.Host == "" {
		return false
	}
	if u.Scheme == "https" {
		return true
	}
	if u.Scheme != "http" {
		return false
	}
	host := u.Hostname()
	ip := net.ParseIP(host)
	return host == "localhost" || (ip != nil && ip.IsLoopback())
}

const httpsOnly = "Only https:// addresses are accepted, so that your access token is never sent unprotected."

// refuseDowngrade stops a server from redirecting a request that carries a
// token to an unprotected address.
func refuseDowngrade(req *http.Request, via []*http.Request) error {
	if !secureURL(req.URL) {
		return errors.New("the server redirected to an unprotected address; refused")
	}
	if len(via) >= 10 {
		return errors.New("stopped after 10 redirects")
	}
	return nil
}
