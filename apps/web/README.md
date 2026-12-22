# S&F Office

The partners' office app: Next.js 16, English by default with Arabic, installable on a phone. It talks only to the API
in `apps/api`.

## Run it locally

From the repository root, start the database with `npm run db:up`, then the API with
`cd apps/api && npm ci && npm run start:dev` (port 3001; its settings are in `.env.example` there). Then, in this
folder:

```bash
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). `NEXT_PUBLIC_API_URL` points it at another API.

## Check it

```bash
npx tsc --noEmit && npm run lint
npx vitest run
```

The browser tests in `tests/` run on GitHub. They reseed the database they are pointed at: read section 6 of
[CLAUDE.md](../../CLAUDE.md) before running any locally.

## Where it runs

`admin.sfmotostore.com`, on our own server, as the Coolify application `sf-office`. A push to `prod` releases it: see
[deployment](../../docs/deployment.md). The design rules are in [DESIGN.md](../../docs/DESIGN.md).
