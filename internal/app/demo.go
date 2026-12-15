package app

import (
	"encoding/json"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/go-git/go-git/v5"
	"github.com/go-git/go-git/v5/config"
	"github.com/go-git/go-git/v5/plumbing"
	"github.com/go-git/go-git/v5/plumbing/object"

	"okfstudio/sample"
)

type catalog struct {
	Instance string `json:"instance"`
	Domains  []struct {
		ID, Name, Org, Repo, Branch, Owner, BundlePath, Kind string
	} `json:"domains"`
	People []struct {
		ID, Name string
	} `json:"people"`
	History []struct {
		Domain, Date, Author, Email, Message string
		Paths                                []string
	} `json:"history"`
}

// CreateDemo turns the embedded sample bundles into real repositories on this
// computer: one "server" repository per domain, and a working copy of each.
// Publishing and syncing then work exactly as against GitHub, with no network.
func (s *Studio) CreateDemo() error {
	raw, err := sample.FS.ReadFile("catalog.json")
	if err != nil {
		return err
	}
	var cat catalog
	if err := json.Unmarshal(raw, &cat); err != nil {
		return err
	}
	for _, entry := range cat.Domains {
		s.mu.Lock()
		exists := false
		for _, d := range s.cfg.Domains {
			if d.ID == entry.ID {
				exists = true
			}
		}
		s.mu.Unlock()
		if exists {
			continue
		}
		remoteDir := filepath.Join(s.dataDir, "demo-server", entry.Org, entry.Repo+".git")
		dir := path.Join("workspaces", "demo", entry.Org, entry.Repo)
		workDir := filepath.Join(s.dataDir, filepath.FromSlash(dir))
		_ = os.RemoveAll(remoteDir)
		_ = os.RemoveAll(workDir)
		if _, err := git.PlainInitWithOptions(remoteDir, &git.PlainInitOptions{Bare: true, InitOptions: git.InitOptions{DefaultBranch: plumbing.NewBranchReferenceName(entry.Branch)}}); err != nil {
			return err
		}
		repo, err := git.PlainInitWithOptions(workDir, &git.PlainInitOptions{InitOptions: git.InitOptions{DefaultBranch: plumbing.NewBranchReferenceName(entry.Branch)}})
		if err != nil {
			return err
		}
		wt, err := repo.Worktree()
		if err != nil {
			return err
		}

		// Copy the sample files into the working copy.
		root := path.Join("domains", entry.ID)
		var files []string
		err = fs.WalkDir(sample.FS, root, func(p string, e fs.DirEntry, walkErr error) error {
			if walkErr != nil || e.IsDir() {
				return walkErr
			}
			content, err := sample.FS.ReadFile(p)
			if err != nil {
				return err
			}
			// A technical bundle sits in a folder of its service's repository.
			rel := path.Join(entry.BundlePath, strings.TrimPrefix(p, root+"/"))
			target := filepath.Join(workDir, filepath.FromSlash(rel))
			if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
				return err
			}
			files = append(files, rel)
			return os.WriteFile(target, []byte(strings.ReplaceAll(string(content), "\r\n", "\n")), 0o644)
		})
		if err != nil {
			return err
		}

		if entry.BundlePath != "" {
			// Stand-ins for the code that such a repository is really about.
			for name, text := range map[string]string{
				"README.md":       "# " + entry.Repo + "\n\nThe code of the " + entry.Name + " service. What it knows about itself is in `" + entry.BundlePath + "/`.\n",
				"src/main.go.txt": "// The service code would be here.\n",
			} {
				target := filepath.Join(workDir, filepath.FromSlash(name))
				if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
					return err
				}
				if err := os.WriteFile(target, []byte(text), 0o644); err != nil {
					return err
				}
				files = append(files, name)
			}
		}

		// Replay the catalog history, oldest first, so pages have a real past:
		// the first change holds every file that no later change names.
		type step struct {
			when                   time.Time
			author, email, message string
			paths                  []string
		}
		var steps []step
		later := map[string]bool{}
		for _, h := range cat.History {
			if h.Domain != entry.ID {
				continue
			}
			when, _ := time.Parse(time.RFC3339, h.Date)
			steps = append(steps, step{when, h.Author, h.Email, h.Message, h.Paths})
		}
		sort.Slice(steps, func(i, j int) bool { return steps[i].when.Before(steps[j].when) })
		for _, st := range steps[1:] {
			for _, p := range st.paths {
				if p != "log.md" && !strings.HasSuffix(p, "index.md") {
					later[path.Join(entry.BundlePath, p)] = true
				}
			}
		}
		added := map[string]bool{}
		for i, st := range steps {
			if i == 0 {
				for _, f := range files {
					if !later[f] {
						if _, err := wt.Add(f); err != nil {
							return err
						}
						added[f] = true
					}
				}
			} else {
				for _, p := range st.paths {
					p = path.Join(entry.BundlePath, p)
					if later[p] && !added[p] {
						if _, err := wt.Add(p); err != nil {
							return err
						}
						added[p] = true
					}
				}
			}
			sig := &object.Signature{Name: st.author, Email: st.email, When: st.when}
			if _, err := wt.Commit(st.message, &git.CommitOptions{Author: sig, AllowEmptyCommits: true}); err != nil {
				return err
			}
		}
		if _, err := repo.CreateRemote(&config.RemoteConfig{Name: "origin", URLs: []string{remoteDir}}); err != nil {
			return err
		}
		ref := plumbing.NewBranchReferenceName(entry.Branch)
		if err := repo.Push(&git.PushOptions{RemoteName: "origin", RefSpecs: []config.RefSpec{config.RefSpec(ref + ":" + ref)}}); err != nil {
			return friendly(err, "create the sample repository")
		}
		_ = repo.Fetch(&git.FetchOptions{RemoteName: "origin"})

		s.mu.Lock()
		s.cfg.Domains = append(s.cfg.Domains, &Domain{
			ID: entry.ID, Name: entry.Name, Org: entry.Org, Repo: entry.Repo, RepoURL: remoteDir,
			WebURL: cat.Instance + "/" + entry.Org + "/" + entry.Repo, Branch: entry.Branch, Owner: entry.Owner, Dir: dir, BundlePath: entry.BundlePath, Kind: entry.Kind,
		})
		if s.cfg.People == nil {
			s.cfg.People = map[string]string{}
		}
		for _, p := range cat.People {
			s.cfg.People[p.ID] = p.Name
		}
		if s.cfg.InstanceURL == "" {
			s.cfg.InstanceURL = cat.Instance
		}
		err = s.save()
		s.mu.Unlock()
		if err != nil {
			return err
		}
	}
	return nil
}
