# SkillGuard

SkillGuard scans third-party agent skills with nine deterministic rules and cites the evidence for each finding. Paste skill text, choose or drop files, folders or ZIPs, or paste a public GitHub link.

## Development

Requires Node.js 22.22 or later and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm test
pnpm build
```

The Next.js app is in `apps/web`. The pure TypeScript analyzer, rules and fixtures are in `packages/core`. See the [project brief](docs/BRIEF.md) and the [verification results](docs/VERIFICATION.md).

## Scan and share

Paste and file scans run in the browser and never send inputs to the backend. The GitHub endpoint streams line-delimited JSON with progress, findings and one versioned report per detected skill. It only fetches from GitHub's public API and raw content host. To increase the anonymous API quota on a self-hosted instance, optionally set a server-side `SKILLGUARD_GITHUB_TOKEN` for public metadata requests.

Reports are keyed by a SHA-256 hash of the scanned representation. Share links include compressed report JSON with evidence excerpts in the URL fragment, so they work across browsers without uploading local evidence, coordinating replica storage, or retaining user content on the server. Link previews describe SkillGuard because URL fragments are private to the browser. Anyone with a share link can read its excerpts. A verdict reflects the files examined and the rules that fired.

## Docker and Akash

```sh
docker build --build-arg SKILLGUARD_PUBLIC_URL=https://YOUR_DOMAIN -t ghcr.io/toxmon/skillguard:latest .
docker run --rm -p 8080:8080 ghcr.io/toxmon/skillguard:latest
```

Pushes to `main` build and publish `ghcr.io/toxmon/skillguard` (`latest` and `sha-<short>`) through [`.github/workflows/docker-publish.yml`](.github/workflows/docker-publish.yml). The [Akash SDL](deploy/deploy.yaml) points at that image. Step-by-step `provider-services` CLI commands, including how to handle the private GHCR package, are in [deploy/AKASH.md](deploy/AKASH.md). Point a Cloudflare-managed hostname at the resulting provider and configure TLS there. The deployment needs a funded Akash account. The service runs as an unprivileged user and listens on port 8080.
