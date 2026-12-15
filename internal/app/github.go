package app

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"
)

// Candidate is a repository that looks like the knowledge base of a domain.
type Candidate struct {
	Org         string `json:"org"`
	Repo        string `json:"repo"`
	RepoURL     string `json:"repoUrl"`
	Description string `json:"description,omitempty"`
	// Kind is "functional" for a knowledge base of its own, "technical" for a
	// bundle kept beside the code of a service.
	Kind  string `json:"kind"`
	Added bool   `json:"added"`
}

type githubClient struct {
	api   string
	token string
	http  *http.Client
}

// apiBase maps a GitHub web address to its REST address: api.github.com for
// github.com, <host>/api/v3 for GitHub Enterprise Server.
func apiBase(instance string) (api string, web string, err error) {
	u, perr := url.Parse(strings.TrimSpace(instance))
	if perr == nil && u.Scheme == "http" && !secureURL(u) {
		return "", "", userError(httpsOnly)
	}
	if perr != nil || !secureURL(u) {
		return "", "", userError("Give the address of your GitHub, for example https://github.example.com")
	}
	web = u.Scheme + "://" + u.Host
	if strings.EqualFold(u.Host, "github.com") || strings.EqualFold(u.Host, "www.github.com") {
		return "https://api.github.com", "https://github.com", nil
	}
	return web + "/api/v3", web, nil
}

func (c *githubClient) get(path string, accept string, out any) (int, error) {
	req, err := http.NewRequest(http.MethodGet, c.api+path, nil)
	if err != nil {
		return 0, err
	}
	if accept == "" {
		accept = "application/vnd.github+json"
	}
	req.Header.Set("Accept", accept)
	req.Header.Set("User-Agent", "okf-studio")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return 0, userError("GitHub could not be reached. Check the address, your network or VPN.")
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return resp.StatusCode, err
	}
	if resp.StatusCode == http.StatusUnauthorized {
		return resp.StatusCode, userError("GitHub did not accept the access token.")
	}
	if resp.StatusCode >= 400 {
		return resp.StatusCode, nil
	}
	switch target := out.(type) {
	case nil:
	case *string:
		*target = string(body)
	default:
		if err := json.Unmarshal(body, out); err != nil {
			return resp.StatusCode, err
		}
	}
	return resp.StatusCode, nil
}

type ghRepo struct {
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Archived    bool     `json:"archived"`
	Topics      []string `json:"topics"`
	CloneURL    string   `json:"clone_url"`
	HTMLURL     string   `json:"html_url"`
}

// looksLikeBundle is a cheap first filter before the Studio reads index.md.
func looksLikeBundle(r ghRepo) bool {
	for _, topic := range r.Topics {
		if topic == "okf" || topic == "okf-bundle" || topic == "open-knowledge-format" || topic == "knowledge-base" {
			return true
		}
	}
	name := strings.ToLower(r.Name)
	for _, hint := range []string{"knowledge", "okf", "-kb", "kb-", "glossary", "docs"} {
		if strings.Contains(name, hint) {
			return true
		}
	}
	return name == "kb"
}

// Discover lists, for each organization the person belongs to, the
// repositories that hold an OKF bundle. This matches a setup where each
// domain lives in its own organization on one GitHub instance.
func (s *Studio) Discover(instance, token string) ([]Candidate, error) {
	api, web, err := apiBase(instance)
	if err != nil {
		return nil, err
	}
	u, _ := url.Parse(web)
	if token != "" {
		if err := tokenStore.Store(u.Host, token); err != nil {
			return nil, userError("The access token could not be stored: " + err.Error())
		}
	} else {
		token = tokenStore.Load(u.Host)
	}
	if token == "" {
		return nil, userError("An access token is needed to list your organizations.")
	}
	c := &githubClient{api: api, token: token, http: &http.Client{Timeout: 20 * time.Second, CheckRedirect: refuseDowngrade}}

	var orgs []struct {
		Login string `json:"login"`
	}
	for page := 1; page <= 5; page++ {
		var batch []struct {
			Login string `json:"login"`
		}
		status, err := c.get(fmt.Sprintf("/user/orgs?per_page=100&page=%d", page), "", &batch)
		if err != nil {
			return nil, err
		}
		if status >= 400 {
			return nil, userError(fmt.Sprintf("GitHub refused to list your organizations (code %d). The token needs the read:org permission.", status))
		}
		orgs = append(orgs, batch...)
		if len(batch) < 100 {
			break
		}
	}

	s.mu.Lock()
	connected := map[string]bool{}
	for _, d := range s.cfg.Domains {
		connected[strings.ToLower(d.WebURL)] = true
	}
	s.cfg.InstanceURL = web
	_ = s.save()
	s.mu.Unlock()

	out := []Candidate{}
	for _, org := range orgs {
		var repos []ghRepo
		for page := 1; page <= 3; page++ {
			var batch []ghRepo
			status, err := c.get(fmt.Sprintf("/orgs/%s/repos?per_page=100&page=%d&type=all", url.PathEscape(org.Login), page), "", &batch)
			if err != nil {
				return nil, err
			}
			if status >= 400 {
				break
			}
			repos = append(repos, batch...)
			if len(batch) < 100 {
				break
			}
		}
		// Every repository is asked one question: does it keep a bundle beside
		// its code, in .okf? Only a repository whose name or topics suggest a
		// knowledge base is also searched in the other usual places.
		var live []ghRepo
		for _, r := range repos {
			if !r.Archived {
				live = append(live, r)
			}
		}
		kinds := make([]string, len(live))
		var wg sync.WaitGroup
		slots := make(chan struct{}, 8)
		for i, r := range live {
			wg.Add(1)
			go func() {
				defer wg.Done()
				slots <- struct{}{}
				defer func() { <-slots }()
				kinds[i] = c.bundleKind(org.Login, r.Name, looksLikeBundle(r))
			}()
		}
		wg.Wait()
		for i, r := range live {
			if kinds[i] == "" {
				continue
			}
			webURL := r.HTMLURL
			if webURL == "" {
				webURL = web + "/" + org.Login + "/" + r.Name
			}
			out = append(out, Candidate{
				Org: org.Login, Repo: r.Name, RepoURL: webURL, Description: r.Description, Kind: kinds[i],
				Added: connected[strings.ToLower(webURL)],
			})
		}
	}
	// Within an organization: the business knowledge first, then the services.
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Org != out[j].Org {
			return false
		}
		return out[i].Kind == kindFunctional && out[j].Kind != kindFunctional
	})
	return out, nil
}

// bundleKind looks for a bundle in a repository and says which kind it is,
// or returns "" when there is none. It mirrors findBundle: the root first.
func (c *githubClient) bundleKind(org, repo string, likely bool) string {
	places := []string{".okf/index.md"}
	if likely {
		places = []string{"index.md", ".okf/index.md", "knowledge/index.md", "docs/index.md"}
	}
	for _, p := range places {
		var text string
		status, err := c.get(fmt.Sprintf("/repos/%s/%s/contents/%s", url.PathEscape(org), url.PathEscape(repo), p), "application/vnd.github.raw+json", &text)
		if err == nil && status == http.StatusOK && strings.HasPrefix(strings.TrimPrefix(text, "\ufeff"), "---") && okfVersionRE.MatchString(text) {
			if p == "index.md" {
				return kindFunctional
			}
			return kindTechnical
		}
	}
	return ""
}
