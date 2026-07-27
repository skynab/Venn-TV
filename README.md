# Venn-TV

An app that allows two people to pick movies or shows they like then get a ranked list of ones they both liked.

One person rates a batch of titles, shares a short code, and their friend rates
the same batch. Venn-TV returns the titles **neither person rejected**, ranked by
mutual enthusiasm and filterable down to the services they actually pay for.
No accounts.

## Setup

You need three credentials of your own:

| Variable | Where to get it | Notes |
|---|---|---|
| `DATABASE_URL` | [neon.tech](https://neon.tech) | Use the **pooled** connection string. Free tier is plenty. |
| `TMDB_API_TOKEN` | [TMDB API settings](https://www.themoviedb.org/settings/api) | The **v4 read access token**, not the v3 `api_key`. |
| `OMDB_API_KEY` | [omdbapi.com](http://www.omdbapi.com/apikey.aspx) | Free tier is 1,000 requests/day — see below. |

```bash
cp .env.example .env
# fill in the three values, then:
npm install
npm run db:migrate
```

### Seeding the catalog

```bash
npm run ingest:catalog -- --pages=15
```

Walks TMDB's discover endpoint for each tracked service, keeping only what is
included with a subscription (`flatrate`), and pulls full metadata plus current
streaming availability. Roughly 5–10k titles in 10–15 minutes. Safe to re-run —
every write is an upsert.

Useful flags: `--pages=N` (titles per service), `--limit=N` (stop early, good
for a smoke test), `--concurrency=N`.

Then backfill IMDb and Rotten Tomatoes scores:

```bash
npm run ingest:ratings
```

**This is the one slow step.** OMDb's free tier allows 1,000 requests/day, so a
full catalog takes about a week of daily runs. The job stops cleanly when the
quota is spent and resumes where it left off. Their ~$5/mo Patreon tier lifts the
cap to ~100k/day and turns this into a single pass — worth it if you want to sort
by Rotten Tomatoes on day one.

### Keeping it fresh

Streaming availability rots fast — titles leave services weekly.

```bash
npm run refresh:providers -- --max=1000
```

Re-checks availability least-recently-refreshed first, so sizing `--max` to about
(catalog size ÷ 7) rotates everything weekly. Titles that fall off every service
are marked inactive rather than deleted, so existing ratings survive.

## Development

```bash
npm run dev        # http://localhost:3000
npm test           # unit + database tests
npm run typecheck
```

Tests run against a real Postgres via [PGlite](https://pglite.dev) in-process —
the project's actual migrations are applied, so the ranking SQL and schema
constraints are exercised for real. No database server needed.

## Design notes

**The two-secret split.** `sessions.code` is the string you share; it grants join
and read access. `participants.token` is a separate per-person secret held in an
httpOnly cookie and is the *only* thing that authorizes writing ratings. Without
this split, anyone holding the shared link could overwrite their friend's
ratings. Note that anyone with the code can *see* both people's ratings — that is
intended, but it is a property worth knowing.

**Ranking.** A frown is an absolute veto. Among survivors, titles are ordered by
total enthusiasm, then by the *floor* — the least enthusiastic score. That
tie-break is deliberate: `(smile, smile)` and `(excited, neutral)` both total 2,
but the first is a good joint pick and the second is one person dragging the
other along.

**Provider grouping.** TMDB splits one subscription across several provider ids
("Netflix", "Netflix basic with Ads", "Netflix Kids"), so filtering on raw ids
silently drops titles. `src/lib/provider-groups.ts` maps them onto canonical
services. Two distinctions there are load-bearing: Prime Video is not Amazon
Video, and Apple TV+ is not Apple TV — in both cases the second is a rent/buy
storefront.

## Attribution

Required, and enforced — TMDB revokes API access for non-compliance:

- "This product uses the TMDB API but is not endorsed or certified by TMDB",
  plus the TMDB logo
- **JustWatch** credited wherever streaming availability is shown

TMDB's free tier is for non-commercial use; monetizing needs a commercial license.
