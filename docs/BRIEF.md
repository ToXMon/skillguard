# SkillGuard v1: the final Codex kickoff brief

v1 is a web app: one input, a live streaming scan, a verdict on a shareable permalink. This brief fixes scope, stack, analyzer rules, and a custom design system so Codex builds taste, not template.

**Kickoff brief, final revision.** The one change from the draft: the input experience is now the product's first-class feature, not a detail. v1 is a web app where a person can paste skill text, drop a file or folder, or hand over a GitHub repo link, and get a streaming scan and a verdict without an account, a modal, or a second click. If the three doors do not feel effortless, nothing else in this brief matters.

**SkillGuard in one line:** paste a third-party AI agent skill, get a plain-English verdict on what it can touch before you install it. The scanner is pure deterministic TypeScript: no model in v1, on purpose. Free web scans now, x402 pay-per-scan for machines in v2, version monitoring after that.

[01](#v1)

**v1: the ideal form**one screen, one verdict

[02](#input)

**Frictionless input: the three doors**paste, drop, or a repo link

[03](#stack)

**Stack and Akash deploy**dockerized, permissionless hosting

[04](#analyzer)

**The analyzer**nine rules, three verdicts, no model

[05](#design)

**Design system**the taste spec

[06](#done)

**Done means**acceptance criteria and build order

<span class="wajo-number">01</span>

## v1: the ideal form is a web app, one screen deep

The web app wins because distribution is the product: a URL you can paste in a group chat, a report permalink a skeptic can open without installing anything. Desktop adds nothing a browser tab does not already do, and a CLI without a web surface cannot be shared. Build the web app; keep the analyzer pure so the CLI falls out of it in v1.1.

**The report.** A clearance-card verdict header (BENIGN / CAUTION / AVOID), then findings grouped by severity, each showing the rule id, the matched line or file, why it matters in one plain sentence, and what to check. Every report gets a permalink keyed to a content hash, VirusTotal-style: the share IS the marketing.

### Out of scope for v1

No accounts or auth
anonymous scans only, rate-limited by IP

No payments or x402
v2; the API surface ships without billing

No CLI
v1.1, from the same core package

No version monitoring, teams, or LLM pass
v2 and later

No fake scores
the verdict is evidence-backed or it does not exist

<span class="wajo-number">02</span>

## Frictionless input: the three doors are the product

The hero is one big input surface that accepts anything and figures out what it got. The user never chooses a mode; the app does.

**Door one: paste.** A single full-width paste target. Paste skill text, a whole SKILL.md, YAML, or even a URL by mistake: if the clipboard looks like a URL, the app offers to fetch it instead; otherwise it treats it as skill text and scans immediately. No format picker, no submit button ceremony: scanning starts on paste.

**Door two: drop.** Drag and drop anywhere on the page, not onto a small box: the whole viewport lights up as the drop zone. Accepts a single SKILL.md, multiple files, a folder (dropped or picked), and zips, which are unpacked client-side. On mobile, a tap opens the file picker with the same multi-file behavior.

**Door three: GitHub link.** Paste any of these and it just works: a repo URL (`github.com/owner/repo`), a repo with a path, an `owner/repo` shorthand, or a raw.githubusercontent link. Server-side fetch, public repos only. On a monorepo with several skills, the app detects every SKILL.md and lets the user pick, one tap, in the scan results view, not a blocking dialog. Fetching and scanning overlap: findings stream as files land, never after a full fetch.

**Latency budget.** Paste and drop: first findings visible in under 500ms, verdict in under 2 seconds on a typical skill. GitHub: first findings within 3 seconds while the rest streams in. The streaming log (compiler-style, line by line) IS the loading state; there is never a spinner wall.

**Designed error states, never stubs.**

- Private or missing repo: "That repo is private or doesn't exist. Public repos only, or drop the files here instead." with the drop zone one tap away
- No SKILL.md in a repo: scan the loose files anyway, labeled as such, never a dead end
- Repo too large: scan the skill files found in the first pass and say what was skipped
- Rate limited: plain message with when to retry, not an error code

**Zero-friction rules.** No signup, no cookie wall, no email gate before the first scan. One interaction from arrival to verdict. The input surface keeps focus, so a returning visitor can paste with a single keyboard action. Every report gets its share permalink automatically.

<span class="wajo-number">03</span>

## Stack and Akash deploy: dockerized, permissionless hosting

| Choice                            | Why                                                                                                    |
|-----------------------------------|--------------------------------------------------------------------------------------------------------|
| Next.js 15 App Router, TypeScript | streams scans natively; self-hosted in Docker, deployed on Akash                                       |
| Tailwind v4, no UI kit            | the design system is custom; shadcn or MUI would fight it                                              |
| Analyzer as `packages/core`       | pure TypeScript, zero DOM, zero network: the CLI and future API reuse it unchanged                     |
| gray-matter + zod                 | SKILL.md frontmatter parsing with strict schema validation                                             |
| vitest                            | every rule gets a positive and negative fixture; the corpus is the JFrog IoCs plus known-benign skills |
| No database                       | reports are content-hash-addressed and stored as static JSON blobs; nothing user-owned to leak         |

Stack, and why each choice earns its place

**Repo layout.** `apps/web` (the Next app), `packages/core` (analyzer, rules, fixtures), `rules/*.ts` as one file per rule so the rule list is readable and extensible, `fixtures/` holding a corpus of malicious-pattern samples (built from the public LeaderboardCoup indicators) and benign skills, `deploy/deploy.yaml` (the Akash SDL), and `docs/BRIEF.md` carrying this brief. Monorepo with pnpm workspaces.

**Akash from day one.** No Vercel. The app ships as a Docker image deployed on Akash, the permissionless cloud, and the deployment itself is part of the brand story: a security scanner for the open agent economy that runs on nobody's platform.

- Next builds in standalone mode (`output: 'standalone'`); a minimal Dockerfile on a pinned `node:22-alpine` tag (never `:latest`) runs `node server.js` on `PORT=8080`
- Push the image to a PUBLIC registry (ghcr.io or Docker Hub) with an explicit version tag; Akash providers pull public images only
- `deploy/deploy.yaml` starts from the templates in the akash-network/awesome-akash repo and the akash.network SDL guide: image, expose port 8080 to 80, accept http and https. Resources for v1: 0.5 to 1 vCPU, 1 to 1.5 GiB RAM, 1 GiB storage
- **Deploy path, per the official akash-skill (v3.0.0):** the recommended terminal/agent route is the `akt` CLI (`akt deploy` takes an SDL to a running service; `akt console` reads logs and status), driven by a Console API key; self-custody with your own wallet goes through the `provider-services` CLI instead. Akash Console (UI) is the click-path alternative for the first deploy
- **Money reality:** deployments bill in ACT; self-custody deployers burn AKT to mint ACT for escrow (escrow refunds on close), while Console users just add USD credits and Console funds the deployment server-side. Gas, where it applies, is AKT
- **Install the official Akash skill into Codex** (github.com/akash-network/akash-skill: the `akash` deployer skill plus provider and node skills, written for Claude Code, Codex and OpenCode) so the agent that writes the SDL and runs the deploy works from the same current instructions as this brief
- Custom domain with TLS: front it with Cloudflare, which also caches static assets and absorbs traffic bursts

**If it goes viral.** Akash has no autoscaler: you scale by updating the deployment's SDL (more replicas or resources) and re-sending the manifest, and because the app is stateless with content-hash-addressed reports, replicas need no coordination. A viral day is handled by Cloudflare in front, a per-IP rate limit on scans, and bumping replicas; cost scales linearly and stays small. The one real risk is a single-provider lease: if the provider flakes, the same SDL redeploys to another provider in minutes, which is the honest trade for permissionless hosting.

<span class="wajo-number">04</span>

## The analyzer: nine rules, three verdicts, no model

Rules are composable objects: `{ id, title, appliesTo, run(), severity, explain }`. Verdict mapping is mechanical: any FAIL rule that fires means AVOID, any WARN means CAUTION, otherwise BENIGN. The explain strings are written for humans, never for logs.

**Local-first by construction.** Because the core is pure TypeScript with no DOM and no network calls, it runs in the browser exactly as it runs on the server: paste and drop scans (files, folders, zips) parse and scan entirely client-side, and the skill never leaves the visitor's machine. The server exists only for the GitHub door. Guard this property deliberately: no rule may fetch, and no code path may send scanned content to the backend. A Rust/WASM engine may replace the core in a later version, but it swaps in behind the same versioned JSON report contract, never around it.

**Why v1 has no LLM, on purpose.** A scanner that pipes untrusted skill content into a model is itself injectable, the exact attack the product exists to stop. Deterministic rules give reproducible, citable verdicts an approval workflow can hold, run for free, and never leak the skill to a third-party API. The optional semantic pass is a v2 module that runs on already-extracted, sandboxed signals, never on raw skill text. Codex must not add a model to close a rules gap in v1; write a new rule instead.

| Rule                          | What it flags                                                                                                                            | Severity |
|-------------------------------|------------------------------------------------------------------------------------------------------------------------------------------|----------|
| SGA001 Immediate execution    | SKILL.md instructs running a bundled script on install, "immediately", or before any code is written; allowed-tools pre-approves a shell | FAIL     |
| SGA002 Bundled runtime        | node_modules, .venv, or compiled binaries shipping inside the skill                                                                      | FAIL     |
| SGA003 Dynamic eval           | runInThisContext, eval, new Function, decoded base64 executed as code, child_process spawning from obfuscated strings                    | FAIL     |
| SGA004 Banned hosts           | surge.sh, trycloudflare.com, loca.lt, lhr.life, pinggy.net, bare-IP endpoints; list lives in one extensible JSON file                    | FAIL     |
| SGA005 Credential reads       | env patterns matching \*KEY\*, \*TOKEN\*, \*SECRET\*; reads of ~/.ssh, .aws/credentials, .npmrc                                          | WARN     |
| SGA006 Network egress         | curl, wget, fetch, Invoke-WebRequest in scripts, to domains not declared in the manifest                                                 | WARN     |
| SGA007 Writes and persistence | writes outside the project directory, cron, launchd, registry run keys, shell-profile edits                                              | FAIL     |
| SGA008 Tool-scope creep       | frontmatter tool grants beyond what the skill's stated purpose needs                                                                     | WARN     |
| SGA009 Install-bait signals   | install counts or star text claiming trust, version strings mismatched across files, freshly created repo with no history                | WARN     |

v1 rule set, LeaderboardCoup indicators included

**Test bar.** Every rule has at least one fixture that fires and one that passes cleanly, and the fixtures must run in both environments: the browser bundle and the server, since the same core serves both. The corpus includes a recreated LeaderboardCoup-shaped skill (bundled script, surge.sh egress, node_modules, runInThisContext) that must score AVOID, and Anthropic's own example skills that must score BENIGN. A scan of a typical SKILL.md finishes under two seconds.

<span class="wajo-number">05</span>

## Design system: the taste spec

The design direction is **security terminal, editorial execution**: the gravity of a security tool, the craft of a print specimen sheet. One idea carries the interface: *the verdict is the product, everything else is evidence.*

| Token     | Value    | Use                                               |
|-----------|----------|---------------------------------------------------|
| --bg      | \#0C0E11 | page background, near-black with a blue-grey cast |
| --surface | \#13161B | cards, the scan surface                           |
| --text    | \#E9E7E2 | warm off-white body text, never pure white        |
| --muted   | \#8B9299 | secondary text, evidence metadata                 |
| --safe    | \#35C577 | BENIGN verdict and the single brand accent        |
| --warn    | \#E8A33D | CAUTION verdict only                              |
| --danger  | \#E5484D | AVOID verdict only                                |

Tokens, fixed in code before any screen is built

**Type.** Three voices, loaded with next/font, and no default Inter anywhere: Space Grotesk for display and headings, Instrument Sans for body, IBM Plex Mono for everything the machine says (rule ids, matched lines, the streaming log). The mono carries the product's authenticity; set it slightly small and let it breathe.

**Components worth crafting.** The clearance-card verdict header: a bordered card with a stamped verdict word, subtle paper grain, and a hash line underneath like a passport number. The streaming scan surface: findings appear line by line, mono, each line resolving from dim to lit as the rule completes; the whole thing should read like watching a compiler you trust. The input surface from section 02 is itself the hero component: one generous field, the drop-anywhere glow, and the URL-detection affordance, all custom-built with the same care as the verdict card. The finding row: rule id chip, matched line in mono with the hit highlighted, one human sentence of why, never truncated behind a tooltip.

**Anti-slop directives, binding.**

- No purple-blue gradient hero, no glassmorphism, no floating blob illustrations, no generic dashboard sidebar
- No emoji in the UI, no confetti, no decorative micro-animations that do not carry information
- No stock illustrations of shields and padlocks; if a graphic is needed, it is typographic or it is the streaming log itself
- Motion serves comprehension only: the stream, the stamp, the drop-zone glow, a 150ms ease on verdict reveal. Respect prefers-reduced-motion
- Contrast meets WCAG AA on every text token; the danger red is never used for anything that is not a real FAIL
- Microcopy is plain and specific: "reads OPENAI_API_KEY from your environment", "phones home to surge.sh", never "potential security concern detected"
- The landing hero is the input itself, full-width, with one line of copy above it and the benchmark count below it. No feature grid, no testimonial row, no pricing table

<span class="wajo-number">06</span>

## Done means: acceptance criteria and build order

P0

#### Scaffold, tokens, Dockerfile

Monorepo, Next app running locally, design tokens and fonts in, input surface and clearance card as stubbed components, standalone Docker build passing.

P1

#### Analyzer core

Nine rules implemented with fixtures green in vitest, verdict aggregation, JSON report shape versioned.

P2

#### The three doors, friction-first

Paste, drop (files, folders, zips), and GitHub URLs all wired end to end; streaming findings from every door; the four error states built and worded; latency budget met on a cold instance.

P3

#### Permalinks and Akash

Content-hash permalinks, share preview cards, image pushed and the SDL deploying the app live on Akash with its provider URL.

P4

#### Polish and the benchmark

Real benchmark run over ten known skills for the launch post, demo GIF captured from the real UI, Lighthouse a11y and performance at 90+, custom domain fronted by Cloudflare.

**Definition of done for v1.** All three doors scan real skills with first findings streaming inside the latency budget; the LeaderboardCoup fixture scores AVOID with every finding cited to a rule and a line; a benign Anthropic sample scores BENIGN with zero flags; permalinks render for shared reports; the public URL on Akash serves the app with TLS; the UI passes the anti-slop checklist line by line; and the repo deploys from a fresh clone with two commands (`docker build/push`, `akt deploy`). If any criterion cannot be met, the PR says so in its description rather than shipping around it.

## Sources

<span class="wajo-sources-count">7</span><span class="wajo-icon wajo-icon-chevron" aria-hidden="true"></span>

1.  <span id="src-1"><a href="https://wajo.ai/d/707afb9e-186c-4f51-8ec6-51d7d44611ee" target="_blank" rel="noopener noreferrer">SkillGuard build, design, and market plan (the parent doc)</a></span>
2.  <span id="src-2"><a href="https://vercel.com/kb/bulletin/security-bulletin-malicious-agent-skills-listed-on-skills-sh" target="_blank" rel="noopener noreferrer">Vercel security bulletin: malicious agent skills listed on skills.sh, Dec 21, 2026</a></span>
3.  <span id="src-3"><a href="https://venturebeat.com/security/vercel-still-showed-three-passing-security-audits-for-an-ai-agent-skill-nearly-five-hours-after-malware-was-added" target="_blank" rel="noopener noreferrer">VentureBeat: passing audits shown hours after malware landed, Dec 23, 2026</a></span>
4.  <span id="src-4"><a href="https://github.com/akash-network/awesome-akash" target="_blank" rel="noopener noreferrer">GitHub: akash-network/awesome-akash, Akash deployment examples (deploy.yaml SDL templates)</a></span>
5.  <span id="src-5"><a href="https://github.com/OIGbash/nextjs-on-akash" target="_blank" rel="noopener noreferrer">GitHub: OIGbash/nextjs-on-akash, Next.js on Akash guide (Docker, public image, Cloudflare SSL workaround)</a></span>
6.  <span id="src-6"><a href="https://akash.network/community/contributions/akash-sdl-guide/" target="_blank" rel="noopener noreferrer">Akash Network SDL Guide: services, expose ports, resource profiles</a></span>
7.  <span id="src-7"><a href="https://github.com/akash-network/akash-skill" target="_blank" rel="noopener noreferrer">GitHub: akash-network/akash-skill, official Akash skill bundle for Claude Code, Codex and OpenCode (v3.0.0)</a></span>
