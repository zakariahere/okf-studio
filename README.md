# OKF Studio

**The knowledge base your developers keep in Git, made readable and maintainable by the business.**

Developers write documentation in the Open Knowledge Format (OKF v0.3): Markdown files with YAML frontmatter, in a Git repository. That is a good format for machines and engineers, and a wall for everyone else. OKF Studio is a single portable Windows executable that lets a finance lead, a risk officer or a product owner **read, review and correct** that knowledge without knowing Git, YAML or OKF.

![All domains at a glance](docs/federation.png)

## What a business user sees

| They see | What it is underneath |
|---|---|
| **Reviewed by Claire Martin on 20 Aug** | a `verified[]` event by a `human:` actor, newer than `generated.at` |
| **Changed since the last review** | the page was rewritten after its last review, so that review no longer counts |
| **Checked automatically only** | only `process:` or tool actors verified it |
| **Review overdue** | `stale_after` is in the past (or unreadable) |
| **Sources**, numbered, next to each statement | `sources[]` bound to `[^id]` footnotes |
| **Replaced by …** | `status: deprecated` + `superseded_by` |
| **"A link points to a page that does not exist"** | validator finding `W115` (all codes of the reference validator, in plain words) |
| **Confirm it is correct** | appends exactly one `verified` line. Nothing else in the file changes |
| **Send for review / Publish now** | a commit on a `studio/<name>/…` branch with a compare link, or a push to the shared branch |
| **Get the latest version** | fetch, then a three-way merge of unpublished edits, page by page |

Trust is never stored: it is derived from the file on every read, by a TypeScript port of the reference validator and trust scanner. A parity test compares its findings with the Python reference, code by code and line by line.

## One domain per organization

At many companies each business domain ("application") owns a GitHub organization, all on one GitHub Enterprise instance. OKF Studio is built for that:

- **Discovery**: give the instance address and a token. The Studio lists your organizations and finds the repositories that hold an OKF bundle: the knowledge base of each domain, and every service with a `.okf/` folder.
- **Access control is GitHub's**: you see the domains your token can read, and can publish where you can push. There is no second permission system to administer.
- **Business and technical knowledge, side by side.** A domain has one repository of business knowledge, kept by its owners in the Studio, and any number of services that keep their own knowledge beside their code in `.okf/`. The Studio groups them by organization. Review figures count the business knowledge only; service pages stay readable and linkable.
- **Cross-domain links** are plain repository URLs, which the OKF spec already allows. The Studio resolves them to pages of the other connected domains.
- **One health view** over every domain: reviewed, overdue, never reviewed, problems, unpublished.
- **Shared vocabulary**: when two domains define the same term differently ("Active customer": 30 days in Billing, 90 days in Customer 360), the Studio shows both and says which one OKF's own precedence rules prefer: current status, then a person's review, then freshness.

## Try it in two minutes

1. Build `okf-studio.exe` with the command below.
2. Double-click it. No installer, no admin rights, no Git needed.
3. **Domains and profile → Create the sample domains.** This creates four real Git repositories on your disk (the knowledge bases of Billing, Customer 360 and Risk & Compliance, plus the Invoice API service of Billing), each with its own "server", so reviewing, publishing and syncing all work offline.
4. Open *Billing → Churn rate → Confirm it is correct*, then *Changes → Publish now*.

Everything the app stores lives in `okf-studio-data\` beside the executable. Delete the folder and the app is gone. Access tokens are the exception: they go to the Windows Credential Manager, never to disk.

## Build

```powershell
.\build.ps1
```

Needs Go 1.26+ and Bun 1.3+. The result is `dist\okf-studio.exe`, about 12 MB.

Run the tests:

```powershell
go test ./...; cd web; bun test; cd ..
```

Set `OKF_REFERENCE_VALIDATOR` to the path of the reference `validate.py` to also run the parity tests.

## How it is built

```
web/                 The whole product: OKF engine + interface (TypeScript, React)
  src/okf/           parse, validate, derive trust, byte-preserving edits
  src/host/          the Host interface, and its two implementations
  src/ui/            screens
cmd/okf-studio/      main: start the local server, open the window
internal/app/        the desktop host: files, Git, credentials, GitHub discovery
internal/webui/      the built interface, embedded into the executable
sample/              OKF v0.3 bundles (three domains, one service) used by the demo and the tests
```

**One interface, two hosts.** All OKF logic runs in the interface, behind a small `Host` interface (read files, write a file, publish, sync). `HttpHost` talks to the Go process in the executable; `DemoHost` keeps everything in memory, so the same application runs as a single HTML page for demos. The Go side knows nothing about OKF beyond finding the bundle root.

Design choices that matter in an enterprise:

- **Pure Go Git** ([go-git](https://github.com/go-git/go-git)). The tests run with an empty `PATH` to prove no `git.exe` is needed.
- **Edits are surgical.** Changing one field replaces only that key's bytes; comments, key order and spacing stay. A review appends one line. Reviewers get a diff they can read.
- **The working copy never changes branch.** A proposal is a commit that a new remote branch points to; the shared branch then moves back.
- **Local only.** The server listens on `127.0.0.1`, on a random port, and each start makes a new secret that only the app's own window holds. Requests need that cookie, a custom header and a matching `Host`.
- **Untrusted content stays inert.** Raw HTML in Markdown is escaped, `javascript:` and `data:` links are refused, and a strict Content Security Policy applies. `web/test/engine.test.ts` pins this.
- **A repository stays in its folder.** A downloaded repository is someone else's content. Every read and write goes through an `os.Root`, so a link inside the repository (symbolic link or junction) cannot lead the Studio outside the working copy. A link that stays inside it is refused too, at every step of a path, so no page can stand in for `.git`. The address that receives a token is the one you connected, never the one stored in the working copy.
- **Tokens travel over HTTPS only.** `http://` addresses are refused, and so is a redirect from HTTPS to HTTP.
- **The person states who they are.** The Studio never takes an identity from the machine or from Git settings to sign a review.

## How this differs from a knowledge graph product

Tools such as [Embabel Worlds](https://worlds.embabel.com) (read from its public site in December 2026) build a runtime knowledge graph that agents query, fed by connectors, and run as a server appliance for developers. OKF Studio answers a different question: **who vouches for this sentence, and is that still true?**

| | A runtime knowledge graph | OKF Studio |
|---|---|---|
| Where knowledge lives | in the graph, behind a query API | in Markdown files in your own Git repositories |
| Who maintains it | developers, through connectors | the business owners of each domain |
| Trust | answers cite sources | each page shows who reviewed which version, and when that review expires |
| Many domains | many sources feed one graph | one repository per organization, joined at read time, with GitHub's access control |
| Footprint | a server to run | one 12 MB file on a Windows laptop |

The two fit together: a graph can ingest OKF bundles, and is better for it when those bundles are reviewed.

## Status

Version 0.1.0, a first demo. Works today: reading, trust and freshness, validation in plain words, search across domains, block editing, sources and citations, new pages from templates, review, publish, proposals, sync with merge, GitHub discovery, sample domains. Not there yet: creating the pull request through the GitHub API (the Studio opens the compare page instead), an application icon, code signing, macOS and Linux windows (the code builds there and uses the browser).
