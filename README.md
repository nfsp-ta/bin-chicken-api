# bin-chicken-api

*Scavenges your hours so you don't have to.*

This repo is a REST API for the **Bin Chicken** time-tracking application we all know and !love. It is a small Express server that drives a real (Playwright-controlled) Chromium browser to sign in to the time tracking website, and facilitates reading and writing time entries using magical, cutting edge technology known as "JSON" without having to drag rectangles in a headache inducing grid UI from a time when teenagers knew who Tom Green was. Like its namesake, it rummages through something unglamorous and comes back with exactly what you needed.

It is not a database and has no storage of its own. Every request opens the site, does the thing, and closes the browser again.

## Contents

- [How it works](#how-it-works)
- [Setup](#setup)
- [Configuration](#configuration)
- [npm scripts](#npm-scripts)
- [API docs (Scalar)](#api-docs-scalar)
- [Authentication](#authentication)
- [Project layout](#project-layout)
- [Gotchas](#gotchas)

## How it works

1. A client calls the API with HTTP Basic credentials for the time tracking site.
2. The server launches Chromium with those credentials, loads the site at `BIN_CHICKEN_URL`, and reads or fills in the page.
3. The result is returned as JSON and the browser is closed.

Credentials are held only for the duration of the request. Nothing is stored.

## Setup

You need a recent Node.js (the `serve` script uses `node --env-file`, which needs Node 20.6 or later; the dependencies suggest something current).

```bash
npm install
npx playwright install chromium   # downloads the browser Playwright drives
```

Then create a `.env` file in the project root (see [Configuration](#configuration)) and run:

```bash
npm run serve
```

The server listens on **port 3000** by default (set `PORT` to change it) and prints `listening on port 3000...`.

## Configuration

The app reads these environment variables:

| Variable | Required | What it is |
| --- | --- | --- |
| `BIN_CHICKEN_URL` | yes | Full URL of the time entry home page on the time tracking site, which every request loads first. |
| `PORT` | no | Port the server listens on. Defaults to `3000`. |
| `PUBLIC_HOST` | no | Public host name behind a reverse proxy (e.g. `bin-chicken.example.com`). When set, the `/scalar` docs send requests to `https://<PUBLIC_HOST>` instead of `localhost`. |

`npm run serve` loads it from a `.env` file via `node --env-file=.env`:

```dotenv
BIN_CHICKEN_URL=https://your-time-tracking-site.example/path/to/TimeEntryHome.aspx
# PORT=3000   # optional
```

There are **no site credentials in the environment or the config**. Each caller supplies their own, per request, as HTTP Basic auth (see below). `.env` is git-ignored, so don't commit it.

## npm scripts

| Script | What it does |
| --- | --- |
| `npm run build` | Compiles TypeScript (`tsc`) into `dist/`. |
| `npm run typecheck` | Type checks only (`tsc --noEmit`), no output files. |
| `npm run swagger` | Builds, then runs `dist/swagger.js` to regenerate `swagger-output.json` (the OpenAPI/Swagger spec) from the route comments and the zod models. |
| `npm run serve` | Runs `swagger`, builds again, then starts the server with `node --env-file=.env dist/bin-chicken-api.js`. |

`swagger-output.json` is committed on purpose: `bin-chicken-api.ts` imports it, so a fresh clone needs it to build.

## API docs (Scalar)

Interactive API documentation is served by the running app at:

**<http://localhost:3000/scalar>**

It is rendered from `swagger-output.json`, so run `npm run swagger` (or just `npm run serve`) after changing a route or model to keep it current.

## Authentication

Every endpoint needs an `Authorization: Basic <base64(username:password)>` header with your credentials for the time tracking site. The password may contain colons (the punctuation mark, not the internal organ)

- No `Authorization` header: `401` with `WWW-Authenticate: Basic realm="Secure Area"` (so a browser will prompt you) and the body `Authentication required.`
- Credentials rejected by the site: `401` and `Invalid credentials.`
- Anything else going wrong while talking to the site: `500` with `{ "error": "Failed to read from the time tracking site." }`

Example:

```bash
curl -u "your.username:your-password" http://localhost:3000/projects
```

## Project layout

| Path | What it is |
| --- | --- |
| `bin-chicken-api.ts` | Entry point: Express app, `/scalar` docs, error handling |
| `site.ts` | Basic auth parsing and `withSitePage()`, which launches the browser and signs in |
| `utils.ts` | Date/time helpers and the zod body-validation middleware |
| `swagger.ts` | Generates `swagger-output.json` from the routes and zod models |
| `controllers/projects.ts` | `/projects`, roles and work types |
| `controllers/time-entries.ts` | `/time-entries` (GET, POST and DELETE) |
| `models/` | zod schemas and inferred types for requests and responses |
| `types.d.ts` | Extends Express's `Request` (`projectId`, `timeEntryId`, `date`) |
| `swagger-output.json` | Generated OpenAPI spec (committed on purpose) |
| `dist/` | Build output (git-ignored) |
| `Dockerfile`, `deploy/` | Container image and TrueNAS + nginx deployment (see [deploy/README.md](deploy/README.md)) |

## Deleting a time entry

`DELETE /time-entries/{timeEntryId}?date=YYYY-MM-DD` deletes one entry. The site only shows a week at a time, so `date` (the day the entry is on, as returned by `GET /time-entries`) is required to find it.

- `200` with the entry as it was before deleting, so a client can recreate it with `POST /time-entries` if needed.
- `400` for a non-numeric id or a missing or invalid `date`.
- `404` when no entry with that id is on that day.
- `409` when the site did not delete it, with the site's message if it showed one.

```bash
curl -u "your.username:your-password" -X DELETE "http://localhost:3000/time-entries/1370674?date=2026-12-12"
```

## Gotchas

- **Requests are slow-ish.** Each one launches a browser, signs in and loads a page, so expect seconds rather than milliseconds.
- **The Swagger spec bakes in the port.** `swagger.ts` reads `PORT` (default 3000) when it generates `swagger-output.json`, so if you change `PORT`, rerun `npm run swagger` or the Scalar "Try it" requests will point at the old port. `npm run swagger` does not load `.env`, so set `PORT` in your shell for that command.
- **No tests yet.**
- **It depends on the site's HTML.** The code reads and fills elements by id (e.g. `#ddlProject`) and reads the page's embedded `arrTimeEntries` data. If the time tracking site changes its markup, this will break, and the Bin Chicken will be displeased... most displeased indeed.
