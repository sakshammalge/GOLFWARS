# Put GolfWars online (free, about 10 minutes)

One free Render service runs the game server and the website together. You share one link with your friends. No Cloudflare, no credit card.

## Steps

1. Sign up at https://render.com with your GitHub account.
2. Click **New > Blueprint**, pick the `sakshammalge/golfwars` repository, then **Apply**. Render reads `render.yaml` and creates the service `golfwars-server` (free plan, Singapore region).
3. Wait for the deploy to finish (first build takes a few minutes). Open the URL Render shows, normally https://golfwars-server.onrender.com. You should see the GolfWars title screen. (`/health` should answer `{"ok":true,"protocol":1}`.)
4. Click **Create room**, copy the share link from the lobby, and send it to your friends.

Every push to `main` redeploys automatically.

## Good to know

- **Free tier sleeps.** After about 15 minutes with nobody connected, Render pauses the service. The first visit after that takes about 1 minute to wake up; then it is fast. Open the link yourself a minute before game night.
- **Single instance.** Rooms live in memory in one process, so keep it at 1 instance (the free plan already is). A redeploy or restart ends running matches.
- **Never set `GOLFWARS_CHEATS`** on Render (it is a test-only hook). `NODE_ENV=production` is already set, which also disables the dev balance file.
- The build uses `pnpm install --prod=false` on purpose: `NODE_ENV=production` would otherwise skip the build tools (TypeScript, Vite).

## Optional: client on Cloudflare Pages

Not needed any more. `.github/workflows/deploy-client.yml` can still publish just the website to Cloudflare Pages if you add the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` and the variable `VITE_SERVER_URL` (`wss://golfwars-server.onrender.com`) in GitHub > Settings > Secrets and variables > Actions. Without the secrets the workflow succeeds and skips. Build settings if you connect the repo in the Cloudflare dashboard instead: build command `pnpm install --frozen-lockfile && pnpm build:libs && pnpm --filter @golfwars/client build`, output `apps/client/dist`, `NODE_VERSION=20`, `VITE_SERVER_URL` as above.

## How it works

The Node server (`apps/server`) answers `/health`, serves the built client from `apps/client/dist` (override with the `CLIENT_DIST` env var; skipped if the folder is missing, as in dev) and accepts WebSockets on the same `PORT`. The client connects to its own origin (`wss://` on https). `VITE_SERVER_URL`, if set at build time, wins. Under the Vite dev server (`pnpm dev`, port 5173) it uses `ws://<page host>:2567`, so LAN play still works.

## Check a production build locally

```sh
NODE_ENV=production pnpm install --frozen-lockfile --prod=false
pnpm build:libs && pnpm --filter @golfwars/server build && pnpm --filter @golfwars/client build
PORT=10000 NODE_ENV=production pnpm --filter @golfwars/server start
node tools/e2e-prod.mjs   # in another terminal; needs Chrome
```
