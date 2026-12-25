# SkillGuard

SkillGuard is a deterministic, static pre-install scanner for Agent Skills. Paste, file, folder, and ZIP scans run locally in your browser without uploading files; public GitHub URLs are fetched server-side from `api.github.com` and `raw.githubusercontent.com`. SkillGuard flags concrete static risk signals with file-and-line evidence—it does not execute skills, inspect runtime behavior, or enforce sandbox policies. A `NO FINDINGS` result means no built-in rules matched the examined files, not that a skill is safe to install. Share links carry compressed report excerpts in the URL fragment and are not cryptographically signed.

## Development

Requires Node.js 22.22 or later and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm test
pnpm build
```

The Next.js app is in `apps/web`. The pure TypeScript analyzer, eleven deterministic rules (`SGA001`–`SGA011`), and regression fixtures are in `packages/core`. See the [project brief](docs/BRIEF.md) and the [verification results](docs/VERIFICATION.md).

## Scan and share

Paste and file scans run in the browser and never send inputs to the backend. The GitHub endpoint streams line-delimited JSON with progress, findings, resolved commit provenance, and one versioned report (`version: 2`) per detected skill. It only fetches from GitHub's public API and raw content host. Incomplete, truncated, or skipped scans receive an `INCOMPLETE` verdict instead of `NO FINDINGS`.

Optional server environment variables:
- `SKILLGUARD_GITHUB_TOKEN`: increases the GitHub API quota for public metadata requests on a self-hosted instance.
- `SKILLGUARD_TRUST_PROXY=1`: enables reading `CF-Connecting-IP` / `X-Forwarded-For` for per-client rate limiting when deployed behind a trusted reverse proxy. Leave unset if exposed directly.

Reports are keyed by a SHA-256 hash of the scanned files, engine version, and scan limits. Share links include compressed report JSON with redacted secret excerpts in the URL fragment, so they work across browsers without uploading local evidence or retaining user content on the server. Imported share links are always labeled unverified until re-scanned locally.

## Docker and Akash

```sh
docker build --build-arg SKILLGUARD_PUBLIC_URL=https://YOUR_DOMAIN -t ghcr.io/toxmon/skillguard:latest .
docker run --rm -p 8080:8080 ghcr.io/toxmon/skillguard:latest
```

The [Akash SDL](deploy/deploy.yaml) points at `ghcr.io/toxmon/skillguard`. Step-by-step `provider-services` CLI commands, including how to handle the private GHCR package, are in [deploy/AKASH.md](deploy/AKASH.md). Point a Cloudflare-managed hostname at the resulting provider and configure TLS there. The deployment needs a funded Akash account. The service runs as an unprivileged user and listens on port 8080.

## CLI (`@skillguard/cli`)

```sh
pnpm cli scan ./path/to/skill --format text|json|sarif
pnpm cli scan ./path/to/skill --osv --baseline .skillguard-baseline.json --fail-on caution
pnpm cli scan https://github.com/org/repo --format json
```

Exit codes: `0` below threshold, `1` at/above `--fail-on`, `2` usage/error.

## Hosted API (v2)

- `GET /api/v1/public-key` — Ed25519 public key for attestation verification
- `GET|POST /api/v1/scan?url=...&tier=static|deep&format=json|ndjson` — signed Report v2 + capabilities + `X-SkillGuard-Cache`
- `/api/scan` remains the web UI NDJSON stream and now also signs + caches + runs OSV
