# Deploying on TrueNAS SCALE behind nginx

Nothing here has been applied to the server yet. Read it, fill in the
`CHANGE_ME` values, then follow the steps.

## What the app needs

- **Runtime:** Node 22 + a headless Chromium (Playwright). The container image
  is built on `mcr.microsoft.com/playwright`, so Chromium is included.
- **Port:** 3000 inside the container (`PORT`). `compose.yaml` maps it to host port **3077**.
- **Storage:** none. The app keeps no data, so no dataset or volume is needed.
  The container runs read-only with `/tmp` as tmpfs.
- **Environment:**
  - `BIN_CHICKEN_URL` (required): the site's `TimeEntryHome.aspx` URL.
  - `PUBLIC_HOST` (optional): public host name, so the `/scalar` docs send "Try it" requests to `https://<PUBLIC_HOST>`.
- **Resources:** every request launches a Chromium (roughly 200 to 400 MB for a
  few seconds). The compose file caps the container at 2 CPUs and 2 GB, and
  nginx rate-limits each client.

## Before it goes on the internet

The API signs in to the time tracking site with whatever Basic credentials the
caller sends. Open to everyone, anyone could use it to try passwords against
that site from your home IP (possible lockouts, and the site's owner sees the
traffic coming from you), or tie up the NAS by starting browsers. Pick one gate:

1. **API key in nginx (default in `nginx/bin-chicken.conf`).** Callers send
   `X-Api-Key: <key>` as well as their Basic credentials. Requests without it get 403.
2. **IP allowlist.** Replace the key check with `allow <your IP>; deny all;`.
3. **VPN only.** Don't publish it at all, and reach it over WireGuard or Tailscale.

## Steps

### 1. Build the image (GitHub Actions)

`.github/workflows/docker-image.yml` builds on every push to `main` and pushes
`ghcr.io/nfsp-ta/bin-chicken-api:latest`. After the first run, either make the
package public (GitHub > your profile > Packages > bin-chicken-api > Package
settings > Change visibility), or add a GHCR credential in TrueNAS
(Apps > Configuration > Manage Container Image Registries) with a token that has `read:packages`.

### 2. Install the app on TrueNAS

1. Apps > Discover Apps > ⋮ > **Install via YAML**.
2. Name it `bin-chicken-api`, paste `compose.yaml`, set `BIN_CHICKEN_URL` and `PUBLIC_HOST`.
3. Save, then check from the LAN:
   `curl -i http://<truenas-ip>:3077/projects` should return `401 Authentication required.`

Don't forward port 3077 on your router. Only nginx should reach it.

### 3. nginx

1. Copy `nginx/bin-chicken.conf` into your nginx config (for example `conf.d/`).
   The `limit_*_zone` and `map` lines must sit in the `http {}` context.
2. Replace `bin-chicken.example.com`, the certificate paths, the upstream IP,
   and `CHANGE_ME_LONG_RANDOM_KEY` (`openssl rand -hex 32`).
3. Get a certificate the same way you did for Immich and Jellyfin (for example
   `certbot certonly --webroot` or your wildcard cert).
4. `nginx -t`, then `nginx -s reload`.

If you use Nginx Proxy Manager instead of hand-written config: add a Proxy Host
for the subdomain pointing at `<truenas-ip>:3077`, request an SSL cert, turn on
Force SSL and HSTS, and put the `if ($http_x_api_key != "...") { return 403; }`
check in the Advanced tab.

### 4. DNS

Add the record the same way as your other apps:

- `A bin-chicken.example.com -> <your public IP>` (or a `CNAME` to the name
  your Immich/Jellyfin records already use, if you have dynamic DNS).

Ports 80 and 443 should already be forwarded to nginx for the other apps, so no
router change is needed.

### 5. Check it

```bash
curl -i https://bin-chicken.example.com/projects                       # 403 (no key)
curl -i -H "X-Api-Key: $KEY" https://bin-chicken.example.com/projects  # 401 (no credentials)
curl -u "user:pass" -H "X-Api-Key: $KEY" https://bin-chicken.example.com/projects
```

## Updating

Push to `main`, wait for the workflow, then in TrueNAS: Apps > bin-chicken-api > **Update**
(or `docker compose pull && docker compose up -d`).
