# Deploy SkillGuard on Akash with the CLI

This uses the self-custody `provider-services` CLI (v0.16.x is installed on the build box). Commands follow the [Akash CLI common tasks](https://akash.network/docs/developers/deployment/cli/common-tasks/). The SDL is [deploy/deploy.yaml](deploy.yaml).

## 0. Prerequisites

```sh
provider-services version
export AKASH_NODE=https://YOUR_RPC_ENDPOINT
export AKASH_CHAIN_ID=akashnet-2
export AKASH_KEY_NAME=YOUR_KEY_NAME          # key in your keyring
export AKASH_KEYRING_BACKEND=os              # or "file" / "test", matching how the key was stored
AKASH_ADDRESS=$(provider-services keys show "$AKASH_KEY_NAME" -a --keyring-backend "$AKASH_KEYRING_BACKEND")
provider-services query bank balances "$AKASH_ADDRESS" --node "$AKASH_NODE"
```

The wallet needs ACT for the deployment escrow and a little AKT for gas. To mint ACT by burning AKT:

```sh
provider-services tx bme mint-act --help
```

## 1. Make sure the image exists and the provider can pull it

Every push to `main` runs [`.github/workflows/docker-publish.yml`](../.github/workflows/docker-publish.yml), which builds a `linux/amd64` image and pushes `ghcr.io/toxmon/skillguard:latest` and `ghcr.io/toxmon/skillguard:sha-<short>`. Pushing a `v*` tag also publishes that tag (for example `v1.1`). Check the run under the repo's Actions tab first.

The repo is private, so the GHCR package starts private. Pick one:

- **Public package (simplest):** GitHub > your profile > Packages > `skillguard` > Package settings > Change visibility > Public. The source repo stays private; only the built image becomes pullable.
- **Private package:** uncomment the `credentials:` block in `deploy/deploy.yaml` and fill in a classic PAT with only `read:packages`. Keep that edited copy out of git.

Check that the image pulls (needs Docker locally):

```sh
docker pull ghcr.io/toxmon/skillguard:latest          # works without login only if the package is public
docker run --rm -p 8080:8080 ghcr.io/toxmon/skillguard:latest
curl -I http://localhost:8080/
```

## 2. Create the deployment

```sh
provider-services tx deployment create deploy/deploy.yaml \
  --from "$AKASH_KEY_NAME" --keyring-backend "$AKASH_KEYRING_BACKEND" \
  --node "$AKASH_NODE" --chain-id "$AKASH_CHAIN_ID" -y --output json | tee /tmp/skillguard-deploy.json

export AKASH_DSEQ=$(jq -r '.logs[0].events[] | select(.type=="akash.v1.EventDeploymentCreated") | .attributes[] | select(.key=="dseq") | .value' /tmp/skillguard-deploy.json)
echo "$AKASH_DSEQ"
```

If the DSEQ isn't in that output, list your deployments with `provider-services query deployment list --owner "$AKASH_ADDRESS" --node "$AKASH_NODE"`.

## 3. Pick a bid, create the lease, send the manifest

```sh
sleep 30
provider-services query market bid list --owner "$AKASH_ADDRESS" --dseq "$AKASH_DSEQ" --node "$AKASH_NODE"

export AKASH_PROVIDER=akash1...PROVIDER_FROM_THE_BID_YOU_CHOSE

provider-services tx market lease create \
  --dseq "$AKASH_DSEQ" --provider "$AKASH_PROVIDER" \
  --from "$AKASH_KEY_NAME" --keyring-backend "$AKASH_KEYRING_BACKEND" \
  --node "$AKASH_NODE" --chain-id "$AKASH_CHAIN_ID" -y

provider-services send-manifest deploy/deploy.yaml \
  --dseq "$AKASH_DSEQ" --provider "$AKASH_PROVIDER" \
  --from "$AKASH_KEY_NAME" --keyring-backend "$AKASH_KEYRING_BACKEND" \
  --node "$AKASH_NODE"
```

## 4. Get the live URL

```sh
provider-services lease-status \
  --dseq "$AKASH_DSEQ" --provider "$AKASH_PROVIDER" \
  --from "$AKASH_KEY_NAME" --keyring-backend "$AKASH_KEYRING_BACKEND" \
  --node "$AKASH_NODE"
```

The JSON lists the service under `services.skillguard` and the public host under `forwarded_ports` / `uris` (for example `http://<random>.provider.akash.network`). If the container isn't `running`, read its logs:

```sh
provider-services lease-logs --dseq "$AKASH_DSEQ" --provider "$AKASH_PROVIDER" \
  --from "$AKASH_KEY_NAME" --keyring-backend "$AKASH_KEYRING_BACKEND" --node "$AKASH_NODE"
```

For HTTPS and a custom domain, point a Cloudflare-managed hostname at the provider URI, as the README describes.

## 5. Optional environment variables (v2.0)

Commented out in `deploy/deploy.yaml`:

- `SKILLGUARD_GITHUB_TOKEN`: raises GitHub REST quota for public repo scans (60/hr unauthenticated → 5,000/hr). No scopes required for public repos. The app does not read `GITHUB_TOKEN`.
- `SKILLGUARD_TRUST_PROXY=1`: trust `CF-Connecting-IP` / `X-Forwarded-For` for rate limiting behind a reverse proxy.
- `SKILLGUARD_SIGNING_KEY`: persistent Ed25519 private key (PEM or base64 PKCS8). If unset, the process generates an ephemeral key and marks `/api/v1/public-key` with `ephemeral: true`. Prefer a persistent key so attestations survive redeploys.
- `SKILLGUARD_LLM_API_KEY`, `SKILLGUARD_LLM_BASE_URL` (default `https://api.openai.com/v1`), `SKILLGUARD_LLM_MODEL` (default `gpt-4o-mini`): enable fail-closed deep triage for `tier=deep`. Deep triage never downgrades deterministic FAIL/AVOID findings.
- `SKILLGUARD_PUBLIC_URL`: Open Graph base URL. Must be a docker build-arg; runtime env does not rewrite prerendered pages.

Generate a persistent signing key:

```sh
node -e "const {generateKeyPairSync}=require('crypto'); const {privateKey}=generateKeyPairSync('ed25519'); console.log(privateKey.export({type:'pkcs8',format:'der'}).toString('base64'))"
```

## 6. Rebuild image and refresh the live lease

```sh
# On your Mac (this box has no docker):
echo "$GHCR_PAT" | docker login ghcr.io -u toxmon --password-stdin
docker build --build-arg SKILLGUARD_PUBLIC_URL=https://YOUR_DOMAIN -t ghcr.io/toxmon/skillguard:latest .
docker push ghcr.io/toxmon/skillguard:latest

# Then update the Akash deployment:
provider-services tx deployment update deploy/deploy.yaml --dseq "$AKASH_DSEQ" \
  --from "$AKASH_KEY_NAME" --keyring-backend "$AKASH_KEYRING_BACKEND" \
  --node "$AKASH_NODE" --chain-id "$AKASH_CHAIN_ID" -y
provider-services send-manifest deploy/deploy.yaml --dseq "$AKASH_DSEQ" --provider "$AKASH_PROVIDER" \
  --from "$AKASH_KEY_NAME" --keyring-backend "$AKASH_KEYRING_BACKEND" --node "$AKASH_NODE"
```

Pin `sha-<short>` in the SDL when you want predictable pulls instead of floating `latest`.

## Updating and closing

After a new image is pushed, or after changing `env`:

```sh
provider-services tx deployment update deploy/deploy.yaml --dseq "$AKASH_DSEQ" \
  --from "$AKASH_KEY_NAME" --keyring-backend "$AKASH_KEYRING_BACKEND" \
  --node "$AKASH_NODE" --chain-id "$AKASH_CHAIN_ID" -y
provider-services send-manifest deploy/deploy.yaml --dseq "$AKASH_DSEQ" --provider "$AKASH_PROVIDER" \
  --from "$AKASH_KEY_NAME" --keyring-backend "$AKASH_KEYRING_BACKEND" --node "$AKASH_NODE"
```

`latest` is only re-pulled if the provider pulls again, so pinning `sha-<short>` in the SDL makes updates predictable.

```sh
provider-services tx deployment close --dseq "$AKASH_DSEQ" \
  --from "$AKASH_KEY_NAME" --keyring-backend "$AKASH_KEYRING_BACKEND" \
  --node "$AKASH_NODE" --chain-id "$AKASH_CHAIN_ID" -y
```
