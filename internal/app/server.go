package app

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os/exec"
	"runtime"
	"strings"
	"sync/atomic"
	"time"

	"github.com/go-git/go-git/v5"
)

// Server serves the interface and its API on the loopback address.
type Server struct {
	studio *Studio
	ui     fs.FS
	// key is a secret made at each start. The window receives it once and
	// keeps it as a cookie, so no other program or web page can call the API.
	key      string
	open     bool
	lastSeen atomic.Int64
	Listener net.Listener
}

// NewServer prepares a server. With open set, the API needs no key; that mode
// is for development behind the Vite server only.
func NewServer(studio *Studio, ui fs.FS, addr string, open bool) (*Server, error) {
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return nil, err
	}
	raw := make([]byte, 24)
	if _, err := rand.Read(raw); err != nil {
		return nil, err
	}
	s := &Server{studio: studio, ui: ui, key: hex.EncodeToString(raw), open: open, Listener: listener}
	s.lastSeen.Store(time.Now().Unix())
	return s, nil
}

// URL is the address the window opens. It carries the key once.
func (s *Server) URL() string { return "http://" + s.Listener.Addr().String() + "/?key=" + s.key }

// IdleFor says how long no interface has called the API.
func (s *Server) IdleFor() time.Duration {
	return time.Since(time.Unix(s.lastSeen.Load(), 0))
}

func (s *Server) allowedHost(host string) bool {
	_, port, err := net.SplitHostPort(s.Listener.Addr().String())
	if err != nil {
		return false
	}
	return host == "127.0.0.1:"+port || host == "localhost:"+port
}

func (s *Server) authorized(r *http.Request) bool {
	if s.open {
		return true
	}
	// A request from another site cannot set this header without a preflight
	// that this server never answers, and cannot read this cookie.
	if r.Header.Get("X-OKF-Studio") != "1" {
		return false
	}
	if origin := r.Header.Get("Origin"); origin != "" {
		if u, err := url.Parse(origin); err != nil || !s.allowedHost(u.Host) {
			return false
		}
	}
	cookie, err := r.Cookie("okf_studio")
	return err == nil && subtle.ConstantTimeCompare([]byte(cookie.Value), []byte(s.key)) == 1
}

type handler func(r *http.Request) (any, error)

func (s *Server) api(h handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.open && !s.allowedHost(r.Host) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		if !s.authorized(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "This window is no longer connected to OKF Studio. Close it and start the app again."})
			return
		}
		s.lastSeen.Store(time.Now().Unix())
		r.Body = http.MaxBytesReader(w, r.Body, 8<<20)
		result, err := h(r)
		if err != nil {
			var ue *UserError
			status := http.StatusInternalServerError
			if errors.As(err, &ue) {
				status = http.StatusBadRequest
			}
			writeJSON(w, status, map[string]string{"error": err.Error()})
			return
		}
		if result == nil {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		writeJSON(w, http.StatusOK, result)
	}
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func decode[T any](r *http.Request) (T, error) {
	var value T
	if err := json.NewDecoder(r.Body).Decode(&value); err != nil {
		return value, userError("The request could not be read.")
	}
	return value, nil
}

type domainInfo struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Org        string `json:"org"`
	Repo       string `json:"repo"`
	WebURL     string `json:"webUrl"`
	Branch     string `json:"branch"`
	Owner      string `json:"owner,omitempty"`
	BundlePath string `json:"bundlePath,omitempty"`
	Kind       string `json:"kind"`
}

func info(d *Domain) domainInfo {
	return domainInfo{ID: d.ID, Name: d.Name, Org: d.Org, Repo: d.Repo, WebURL: d.WebURL, Branch: d.Branch, Owner: d.Owner, BundlePath: d.BundlePath, Kind: kindOf(d)}
}

// people maps the email addresses seen in the history to names, so a review
// by human:<email> shows as a person.
func (st *Studio) people() map[string]string {
	st.mu.Lock()
	out := map[string]string{}
	for id, name := range st.cfg.People {
		out[strings.ToLower(id)] = name
	}
	domains := append([]*Domain(nil), st.cfg.Domains...)
	st.mu.Unlock()
	for _, d := range domains {
		repo, err := git.PlainOpen(st.workDir(d))
		if err != nil {
			continue
		}
		iter, err := repo.Log(&git.LogOptions{})
		if err != nil {
			continue
		}
		for i := 0; i < 300; i++ {
			c, err := iter.Next()
			if err != nil {
				break
			}
			email := strings.ToLower(c.Author.Email)
			if _, known := out[email]; !known && email != "" && c.Author.Name != "" {
				out[email] = c.Author.Name
			}
		}
		iter.Close()
	}
	return out
}

// Handler builds the routes.
func (s *Server) Handler() http.Handler {
	st := s.studio
	mux := http.NewServeMux()

	mux.HandleFunc("GET /api/session", s.api(func(r *http.Request) (any, error) {
		st.mu.Lock()
		profile, instance := st.cfg.Profile, st.cfg.InstanceURL
		st.mu.Unlock()
		return map[string]any{"hostKind": "desktop", "version": Version, "profile": profile, "people": st.people(), "instanceUrl": instance}, nil
	}))
	mux.HandleFunc("PUT /api/profile", s.api(func(r *http.Request) (any, error) {
		p, err := decode[Profile](r)
		if err != nil {
			return nil, err
		}
		p.Name, p.Email = strings.TrimSpace(p.Name), strings.TrimSpace(p.Email)
		p.ActorID = strings.ToLower(strings.TrimSpace(p.ActorID))
		if p.Name == "" || !strings.Contains(p.Email, "@") || p.ActorID == "" || strings.ContainsAny(p.ActorID, " \t") {
			return nil, userError("Give your name and a valid email address.")
		}
		st.mu.Lock()
		defer st.mu.Unlock()
		st.cfg.Profile = &p
		return nil, st.save()
	}))
	mux.HandleFunc("GET /api/domains", s.api(func(r *http.Request) (any, error) {
		st.mu.Lock()
		defer st.mu.Unlock()
		out := []domainInfo{}
		for _, d := range st.cfg.Domains {
			out = append(out, info(d))
		}
		return out, nil
	}))
	mux.HandleFunc("POST /api/domains", s.api(func(r *http.Request) (any, error) {
		req, err := decode[struct{ RepoURL, Name, Token string }](r)
		if err != nil {
			return nil, err
		}
		d, err := st.AddDomain(req.RepoURL, req.Name, req.Token)
		if err != nil {
			return nil, err
		}
		return info(d), nil
	}))
	mux.HandleFunc("PUT /api/domains/{id}", s.api(func(r *http.Request) (any, error) {
		req, err := decode[struct{ Kind string }](r)
		if err != nil {
			return nil, err
		}
		return nil, st.SetKind(r.PathValue("id"), req.Kind)
	}))
	mux.HandleFunc("DELETE /api/domains/{id}", s.api(func(r *http.Request) (any, error) {
		return nil, st.RemoveDomain(r.PathValue("id"))
	}))
	mux.HandleFunc("POST /api/discover", s.api(func(r *http.Request) (any, error) {
		req, err := decode[struct{ InstanceURL, Token string }](r)
		if err != nil {
			return nil, err
		}
		return st.Discover(req.InstanceURL, req.Token)
	}))
	mux.HandleFunc("POST /api/demo", s.api(func(r *http.Request) (any, error) { return nil, st.CreateDemo() }))
	mux.HandleFunc("GET /api/domains/{id}/snapshot", s.api(func(r *http.Request) (any, error) { return st.Snapshot(r.PathValue("id")) }))
	mux.HandleFunc("GET /api/domains/{id}/changes", s.api(func(r *http.Request) (any, error) { return st.Changes(r.PathValue("id")) }))
	mux.HandleFunc("GET /api/domains/{id}/history", s.api(func(r *http.Request) (any, error) {
		return st.History(r.PathValue("id"), r.URL.Query().Get("path"))
	}))
	mux.HandleFunc("PUT /api/domains/{id}/file", s.api(func(r *http.Request) (any, error) {
		req, err := decode[File](r)
		if err != nil {
			return nil, err
		}
		return nil, st.WriteFile(r.PathValue("id"), req.Path, req.Content)
	}))
	mux.HandleFunc("POST /api/domains/{id}/delete", s.api(func(r *http.Request) (any, error) {
		req, err := decode[struct{ Path string }](r)
		if err != nil {
			return nil, err
		}
		return nil, st.DeleteFile(r.PathValue("id"), req.Path)
	}))
	mux.HandleFunc("POST /api/domains/{id}/revert", s.api(func(r *http.Request) (any, error) {
		req, err := decode[struct{ Paths []string }](r)
		if err != nil {
			return nil, err
		}
		return nil, st.Revert(r.PathValue("id"), req.Paths)
	}))
	mux.HandleFunc("POST /api/domains/{id}/sync", s.api(func(r *http.Request) (any, error) { return st.Sync(r.PathValue("id")) }))
	mux.HandleFunc("POST /api/domains/{id}/publish", s.api(func(r *http.Request) (any, error) {
		req, err := decode[PublishRequest](r)
		if err != nil {
			return nil, err
		}
		return st.Publish(r.PathValue("id"), req)
	}))
	mux.HandleFunc("POST /api/open", s.api(func(r *http.Request) (any, error) {
		req, err := decode[struct{ URL string }](r)
		if err != nil {
			return nil, err
		}
		return nil, OpenExternal(req.URL)
	}))
	mux.HandleFunc("GET /api/ping", s.api(func(r *http.Request) (any, error) { return map[string]bool{"ok": true}, nil }))

	files := http.FileServerFS(s.ui)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if !s.open && !s.allowedHost(r.Host) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		// The first request carries the key: keep it as a cookie and drop it from the address.
		if key := r.URL.Query().Get("key"); key != "" {
			if subtle.ConstantTimeCompare([]byte(key), []byte(s.key)) != 1 {
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
			http.SetCookie(w, &http.Cookie{Name: "okf_studio", Value: s.key, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
			http.Redirect(w, r, "/", http.StatusFound)
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
		if r.URL.Path == "/" || r.URL.Path == "/index.html" {
			w.Header().Set("Cache-Control", "no-store")
		}
		files.ServeHTTP(w, r)
	})
	return mux
}

// OpenExternal opens a web address in the person's own browser.
func OpenExternal(raw string) error {
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
		return userError("Only web addresses can be opened.")
	}
	switch runtime.GOOS {
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", u.String()).Start()
	case "darwin":
		return exec.Command("open", u.String()).Start()
	default:
		return exec.Command("xdg-open", u.String()).Start()
	}
}
