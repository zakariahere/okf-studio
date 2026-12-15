// Package app is the desktop host of OKF Studio: it owns the files, Git and
// the credentials, and serves the interface on the loopback address.
package app

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
)

// Version of the desktop host.
const Version = "0.1.0"

// Profile is the person who uses this copy of the Studio. The person states
// it; the Studio never derives it from the machine or from Git settings.
type Profile struct {
	Name    string `json:"name"`
	Email   string `json:"email"`
	ActorID string `json:"actorId"`
}

// Domain is one knowledge base: a repository of one organization.
type Domain struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Org        string `json:"org"`
	Repo       string `json:"repo"`
	RepoURL    string `json:"repoUrl"`
	WebURL     string `json:"webUrl"`
	Branch     string `json:"branch"`
	Owner      string `json:"owner,omitempty"`
	BundlePath string `json:"bundlePath,omitempty"`
	// Dir is the working copy, relative to the data directory.
	Dir string `json:"dir"`
}

type settings struct {
	Profile     *Profile          `json:"profile"`
	Domains     []*Domain         `json:"domains"`
	InstanceURL string            `json:"instanceUrl,omitempty"`
	People      map[string]string `json:"people,omitempty"`
}

// Studio is the state of the host.
type Studio struct {
	mu      sync.Mutex
	dataDir string
	cfg     settings
	// One lock per domain: Git commands on one working copy never overlap.
	locks sync.Map
}

// DataDir picks where the Studio keeps its files. A portable app keeps them
// beside the executable; a read-only location falls back to the user profile.
func DataDir(override string) (string, error) {
	if override != "" {
		return override, os.MkdirAll(override, 0o755)
	}
	if exe, err := os.Executable(); err == nil {
		dir := filepath.Join(filepath.Dir(exe), "okf-studio-data")
		if os.MkdirAll(dir, 0o755) == nil {
			probe := filepath.Join(dir, ".write-test")
			if f, err := os.Create(probe); err == nil {
				f.Close()
				os.Remove(probe)
				return dir, nil
			}
		}
	}
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	dir := filepath.Join(base, "OKF Studio")
	return dir, os.MkdirAll(dir, 0o755)
}

// Open loads the Studio state from a data directory.
func Open(dataDir string) (*Studio, error) {
	s := &Studio{dataDir: dataDir}
	raw, err := os.ReadFile(s.configPath())
	if errors.Is(err, os.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(raw, &s.cfg); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Studio) configPath() string { return filepath.Join(s.dataDir, "config.json") }

// save writes the state. The caller holds s.mu.
func (s *Studio) save() error {
	raw, err := json.MarshalIndent(&s.cfg, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.configPath() + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.configPath())
}

func (s *Studio) domain(id string) (*Domain, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, d := range s.cfg.Domains {
		if d.ID == id {
			copy := *d
			return &copy, nil
		}
	}
	return nil, userError("This domain is not connected.")
}

func (s *Studio) lockDomain(id string) func() {
	value, _ := s.locks.LoadOrStore(id, &sync.Mutex{})
	mu := value.(*sync.Mutex)
	mu.Lock()
	return mu.Unlock
}

func (s *Studio) workDir(d *Domain) string {
	return filepath.Join(s.dataDir, filepath.FromSlash(d.Dir))
}

// UserError is a message written for the person at the screen.
type UserError struct{ Message string }

func (e *UserError) Error() string { return e.Message }

func userError(message string) error { return &UserError{Message: message} }

// tokenStore keeps access tokens. The default is the credential store of the
// operating system; tests replace it so they never touch a real one.
var tokenStore interface {
	Store(host, token string) error
	Load(host string) string
} = osTokens{}

type osTokens struct{}

func (osTokens) Store(host, token string) error { return storeToken(host, token) }
func (osTokens) Load(host string) string        { return loadToken(host) }
