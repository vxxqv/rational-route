# Accounts and daily standings

Guest play and practice use the same puzzle engine as ranked play. Sign in with a passkey and choose Start ranked run while the daily board is empty. The server records the start and verifies the solved path against its own copy of the board. The standings rank completed runs by server-measured time and moves. Each display name can record one ranked run per Dubai calendar day.

The public standings include a display name, date, elapsed time, and move count. The database stores a passkey public key, never the private key. Session tokens are hashed in storage and expire after a day. The browser keeps a session for its tab. Signed-in players can reopen a started run without resetting its time. Players can use a display name that does not identify them.

## Local verification

With Node 24 and pnpm installed, run:

    pnpm install --frozen-lockfile
    pnpm run db:local
    pnpm run api:local

Serve the `site` directory on `http://localhost:4173` in another terminal.

    python -m http.server 4173 --directory site

Use `localhost` in the browser address, since the origin is part of passkey verification. Choose Create account in the leaderboard dialog. Use Sign out and Sign in with a passkey to verify the same credential can return.

The engine and Worker tests run with:

    pnpm test

## Deploy the shared service

Create a D1 database in the Cloudflare account that owns the Worker. Make a production Wrangler config using the local file as a starting point. Set the real database ID, a production Worker name, and `APP_ORIGIN` to the exact HTTPS origin that will serve the leaderboard UI. For GitHub Pages that is `https://vxxqv.github.io`. If the game uses a permanent Vercel hostname, configure that hostname before registering production passkeys.

Apply the D1 migration and deploy the worker with the production config. Verify `/api/health` and `/api/leaderboard` on its URL. Set `ACCOUNT_API` in `site/leaderboard-config.mjs` to that URL and deploy the frontend to the configured origin. UI activation follows a successful registration, sign-in, and timed-route check for that production origin.

[Cloudflare Wrangler authorization](https://developers.cloudflare.com/workers/wrangler/commands/general/) · [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/) · [Passkey server verification](https://simplewebauthn.dev/docs/packages/server/)
