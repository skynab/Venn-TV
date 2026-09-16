---
name: run-venn-tv
description: Launch and drive the Venn-TV Next.js app locally with no credentials (PGlite + fixture titles) — install, seed, start the dev server in the Browser pane, and walk the create-session → rate → matches flow. Use when asked to run, start, preview, or verify a change in the Venn-TV app.
---

# Run Venn-TV locally

Venn-TV is a Next.js 16 app. For local runs it uses PGlite (Postgres compiled to
WASM, running in-process against `.pglite/venn`) with 35 fixture titles, so no
Neon/TMDB/OMDb credentials are needed. Verified on Windows 10, Node 24.19.

## 1. Node

Check with `node --version` in PowerShell. If Node is missing:

```bash
winget install OpenJS.NodeJS.LTS
```

Ask the user before installing. After a fresh install, the Claude desktop app
keeps its old PATH until it restarts:

- **PowerShell tool:** prefix commands with
  `$env:Path = [Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User");`
  and call `npm.cmd`, not `npm`. `npm.ps1` may be blocked by the execution policy.
- **Bash tool:** `npm` is not on its PATH on this machine. Use PowerShell.
- **Browser pane:** `preview_start {name: "venn-tv"}` fails with
  "Command not found: `npm`". Use the `venn-tv-local-node` config instead,
  which runs `C:\Program Files\nodejs\node.exe node_modules/next/dist/bin/next dev`.

## 2. Install and configure

```bash
npm install
```

npm warns that install scripts for esbuild, sharp and unrs-resolver were not
run (`allow-scripts`). You can ignore this: tsx, seeding and `next dev` all
work without them.

If `.env` does **not** exist, create it with the following line. If it already
exists, leave it alone, because it may hold real credentials.

```
DATABASE_URL="pglite://.pglite/venn"
```

## 3. Seed the database

```bash
npm run seed:dev
```

Expected output ends with `Seeded 35 titles into .pglite/venn.` It applies the
migrations and can be re-run safely.

**Only seed while the dev server is stopped.** PGlite allows exactly one
instance per data directory, so a second process on `.pglite/venn` can abort
with `RuntimeError: Aborted()` (see `src/db/index.ts`).

## 4. Start the dev server

Use `preview_start` with `venn-tv`, or `venn-tv-local-node` if the PATH is
stale. Never start it from Bash. It listens on port 3000 and logs
`✓ Ready in ~5s`. The first request to `/` takes ~10s while Turbopack compiles.

## 5. Drive it

| Route | What's there |
|---|---|
| `/` | Browse grid: 35 titles, 2 pages, with search, sort, type, service, genre and minimum-score filters |
| `/session/new` | "Create a session" button and a "Join" form with a code field |
| `/s/<code>` | Session: share code, rated counts, rating deck (No thanks / Neutral / Sounds good / Very keen) |
| `/s/<code>?mode=mine` | Your own ratings |
| `/s/<code>/results` | Matches. Shows "Nothing yet" until every participant has rated overlapping titles |

Smoke flow:
1. Open `/` and confirm title cards render (for example, "Sinners", "Stranger Things").
2. Go to `/session/new`, click **Create a session**, and you're redirected to `/s/<10-char code>`.
3. Click a few rating buttons.
4. Confirm with `preview_logs`. Each saved rating logs a line like
   `└─ ƒ rateAction({"code":"…","score":2,…})`, and creating a session logs
   `startSessionAction()`. There should be no error lines.

Tips for the Browser pane:
- `computer` screenshots often time out ("page did not finish rendering") when
  the Claude window is behind other windows, and `read_page` may report a 0x0
  viewport. Use `get_page_text`, `find`, and `javascript_tool` instead. Clicking
  via `javascript_tool` (`button.click()`) works when coordinates don't.
- `document.body.textContent` includes the inline RSC payload. Take a slice or a
  regex match (for example `/Share this code.{0,160}/`) rather than the whole string.
- Nav results report only the origin (`http://localhost:3000`). Read
  `location.href` to get the real path.

## 6. Second participant (to see real matches)

Participant identity is an httpOnly cookie `vt_<code>`
(`src/lib/session-cookie.ts`), so every tab in the pane is the same person. To get
a second cookie jar, open the invite on a different host,
`http://127.0.0.1:3000/s/<code>`, and click **Join as a second person**. That
join is a plain form POST and works.

**Known limitation:** the Next dev server blocks cross-origin dev resources from
`127.0.0.1`, so client components never hydrate there. Rating buttons do nothing,
and the log shows `Blocked cross-origin request … from "127.0.0.1"`. Before
testing the full two-person flow this way, ask the user whether to add
`allowedDevOrigins: ["127.0.0.1"]` to `next.config.ts` and restart the server.
This path hasn't been verified yet. The single-person flow and the results page's
empty state work without it.

## Real catalog (needs credentials)

Only when the user has credentials: fill `.env` from `.env.example`, then run
`npm run db:migrate`, `npm run preflight`, `npm run ingest:catalog -- --limit=50`
and `npm run verify:catalog`. See README.md. The ingest makes real API calls
against the user's TMDB and OMDb quotas, so confirm before running it.
