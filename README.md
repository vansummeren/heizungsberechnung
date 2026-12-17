# Heizungsabgleich

Web app that guides DIY homeowners through thermal balancing and heating-curve optimisation: house, circuits and rooms; weather gate; lowering the curve shift; slope check on cold days; room-by-room valve balancing; change log with rollback.

Specifications: [`spec/`](spec/). Where they leave something open, [`spec/decisions.md`](spec/decisions.md) applies.

## Layout

| Path | Content |
| :--- | :--- |
| `packages/shared` | Domain types shared by server and web (later also the decision engine, so it runs offline) |
| `apps/server` | Fastify backend-for-frontend: OIDC login, sessions, REST API `/api/v1`, SQL migrations, serves the web app |
| `apps/web` | React + Vite + Tailwind PWA, UI in German (de-CH) via i18next |

## Development

Requires Node 26 and PostgreSQL 19.

```sh
npm ci
docker compose -f docker-compose.dev.yml up -d      # database
cp apps/server/.env.example apps/server/.env         # DEV_LOGIN_EMAIL skips OIDC locally
npm run build -w @hb/shared
npm run dev:server                                   # API on :3000, migrations run on start
npm run dev:web                                      # UI on :5173, proxies /api and /auth
```

Checks (as in CI):

```sh
export TEST_DATABASE_URL=postgres://hb:hb@localhost:5432/hb_test   # disposable: its schema is wiped
npm run build -w @hb/shared && npm run typecheck && npm test && npm run build
```

The server tests run a full OIDC login (PKCE, state, nonce, JIT user) against a mock IdP in `apps/server/test/mock-idp.ts`.

## Configuration

| Variable | Required | Description |
| :--- | :--- | :--- |
| `DATABASE_URL` | yes | PostgreSQL connection URL |
| `PUBLIC_URL` | yes | Public base URL without trailing slash. OIDC redirect URI: `<PUBLIC_URL>/auth/callback`; post-logout redirect: `<PUBLIC_URL>/` |
| `OIDC_ISSUER` | yes | Issuer URL (Authentik: `https://<host>/application/o/<slug>/`) |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | yes | Confidential client of the IdP |
| `SESSION_SECRET` | yes | ≥ 32 random characters. Signs the login cookie and encrypts stored ID tokens |
| `SESSION_TTL_DAYS` | no | Sliding session lifetime, default 30 |
| `PLAN_STORAGE_PATH` | no | Floor-plan uploads, default `/data/plans` (mount a volume) |
| `OIDC_SCOPES` | no | Default `openid profile email` |
| `LOG_LEVEL`, `PORT` | no | Defaults `info`, `3000` |

Who may log in is decided by the IdP (bind the application to the right group). Every user who gets through is created on first login; what they can see is decided by house and process memberships in the app.

## Container

`ghcr.io/vansummeren/heizungsberechnung`, built by CI: `sha-<short>` for every push to `main`, plus `latest`; `X.Y.Z` for tags `vX.Y.Z`. The container runs as `node` (uid 1000), applies database migrations on start, logs JSON to stdout and has `GET /healthz` (liveness) and `GET /readyz` (database + plan storage) probes.
