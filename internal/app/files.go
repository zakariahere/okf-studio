package app

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"strings"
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

// special marks everything that is not a plain file or a plain directory:
// symbolic links, Windows junctions and other reparse points, devices, pipes.
const special = fs.ModeSymlink | fs.ModeIrregular | fs.ModeDevice | fs.ModeNamedPipe | fs.ModeSocket | fs.ModeCharDevice

var (
	errNotAFile = userError("This page is a link or a folder in the repository, not a file. The Studio does not read or write through it.")
	errLinkPath = userError("A folder on the way to this page is a link in the repository. The Studio does not read or write through it.")
)

// check walks a repository path one name at a time and refuses a link at any
// step, wherever it points. os.Root already stops a link that leaves the
// working copy; this also stops one that stays inside it, for example a
// folder that is really a link to .git. A path that does not exist yet is
// accepted up to its first missing name.
func (t *tree) check(repoPath string) error {
	parts := strings.Split(repoPath, "/")
	for i := range parts {
		info, err := t.root.Lstat(strings.Join(parts[:i+1], "/"))
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil {
			return outside(err)
		}
		mode := info.Mode()
		if i < len(parts)-1 {
			if mode&special != 0 || !mode.IsDir() {
				return errLinkPath
			}
		} else if mode&special != 0 || !mode.IsRegular() {
			return errNotAFile
		}
	}
	return nil
}

// regular reports whether a repository path is an ordinary file that is
// reached through ordinary folders only.
func (t *tree) regular(repoPath string) bool {
	if t.check(repoPath) != nil {
		return false
	}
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

// write replaces an ordinary file, or creates one. It writes a temporary file
// first, so a crash never leaves half a page. The temporary file has a random
// name and must not exist, so nothing planted in the repository can stand in
// for it.
func (t *tree) write(repoPath, content string) error {
	if err := t.check(repoPath); err != nil {
		return err
	}
	if dir := path.Dir(repoPath); dir != "." {
		if err := t.root.MkdirAll(dir, 0o755); err != nil {
			return outside(err)
		}
	}
	suffix := make([]byte, 8)
	if _, err := rand.Read(suffix); err != nil {
		return err
	}
	tmp := repoPath + "." + hex.EncodeToString(suffix) + ".okf-tmp"
	file, err := t.root.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		return outside(err)
	}
	_, err = file.WriteString(content)
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = t.root.Rename(tmp, repoPath)
	}
	if err != nil {
		_ = t.root.Remove(tmp)
		return outside(err)
	}
	return nil
}

// remove deletes an ordinary file. A missing file is not an error.
func (t *tree) remove(repoPath string) error {
	if err := t.check(repoPath); err != nil {
		return err
	}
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
