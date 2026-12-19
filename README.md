# Gridlock XO

Tic-tac-toe with a twist. Classic and **Bolt** (keep only 3 marks; the oldest fades), 4 AI levels, pass and play, and ranked online play with a leaderboard. Installable as a PWA and as an Android APK.

**Stack:** React + Vite + Tailwind client. One Cloudflare Worker serves the app, the API (D1), and the multiplayer lobby (Durable Object over WebSocket). All ranked results are computed on the server.

## Run locally

```bash
npm ci
npm run db:migrate:local
npm run dev:api     # terminal 1: Worker + D1 + Durable Object on :8787
npm run dev         # terminal 2: Vite on :5173 (proxies /api and /ws)
npm test            # game logic + AI
node scripts/e2e.mjs   # multiplayer tests (needs dev:api running)
```

## Deploy to Cloudflare

First time, from your machine:

```bash
npx wrangler login
npm run setup       # creates the D1 database, saves its id in wrangler.jsonc, migrates, deploys
git add wrangler.jsonc && git commit -m "Set D1 database id"
```

Then connect GitHub so every push to `main` deploys:

1. Cloudflare dashboard → My Profile → API Tokens → Create Token → template **Edit Cloudflare Workers**. Add D1 edit permission.
2. GitHub repo → Settings → Secrets and variables → Actions → add secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
3. Push to `main`. `.github/workflows/deploy.yml` runs lint, tests, build, D1 migrations, and `wrangler deploy`.

Alternative: Cloudflare dashboard → Workers & Pages → Create → Import a repository. Build command `npm run build`; deploy command `npx wrangler d1 migrations apply DB --remote && npx wrangler deploy`.

## Android APK

One-time:

1. Create a signing key and **back it up** (losing it means users can't update):
   `keytool -genkeypair -v -keystore gridlock-release.jks -alias gridlock -keyalg RSA -keysize 2048 -validity 10000`
2. Base64 it. Linux/macOS: `base64 -w0 gridlock-release.jks`. Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("gridlock-release.jks"))`
3. GitHub secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`gridlock`), `ANDROID_KEY_PASSWORD`.
4. GitHub variable (Variables tab): `APP_URL` = your deployed Worker URL, e.g. `https://gridlock-xo.<you>.workers.dev`. Without it the APK is offline-only.

Each release:

```bash
git tag v2.0.0 && git push origin v2.0.0
```

`Gridlock-XO.apk` and a `.sha256` appear under **Releases** after about 5 minutes.

## How ranking works

Players get an `XO-XXXX` ID and a secret token (kept on the device; only its hash is stored). Online rounds are validated by the server, scored with Elo (bounded -40 to +50), and written to D1 by the Worker. Leaving a round in progress forfeits it, and a dropped connection has 30 seconds to return. At most 8 ranked rounds per pair of players per hour count, to limit rank farming. Solo and pass-and-play games are not ranked.
