# Commit

A workout tracker built for your phone. You log what you lift, pick how many days a week you want to train, and the app keeps a weekly streak and a GitHub-style heatmap of the past year.

**[Live site](https://commit.christianhong.dev/)**

## Features

- Email and password accounts, plus Sign in with Google. A Google account with a verified email links to an existing account that uses the same address.
- Logging a workout: pick a date, choose exercises from a searchable list grouped by muscle group, and add sets with reps and an optional weight.
- A weekly streak. A week (Monday to Sunday, in your own timezone) counts when you train on at least your target number of days, and the streak is the number of weeks in a row you hit it.
- A heatmap of the past 365 days, shaded by how many workouts you logged each day.
- Workout history, 30 at a time, with expandable cards where sets are grouped by exercise. You can edit a workout or delete it.
- Repeating a workout from history, prefilled with its exercises and sets, or your last workout from home.
- Timing a workout as you log it. The workout in progress is saved on your device, so you can resume it from home after a reload, and its duration fills in when you save.
- Adding an exercise shows the sets from the last time you did it as hints.
- Templates: save a workout's exercises under a name like "Leg day" and start from it on home. In settings you can rename one, change its exercises and their order, or delete it.
- A rest timer that starts when you add a set.
- Progress per exercise: your heaviest set each workout day, charted, with personal records marked. Exercise names in history link to it.
- Your own exercises: add one from the picker when it isn't in the list, and rename or delete it in settings. Only you see the ones you add. Deleting one you've logged hides it but keeps it in your history, and adding it again brings it back.
- Weights in pounds or kilograms. Switching units in settings converts the weights you've already logged.
- Settings for your name, weekly target, timezone, weight unit and theme (light, dark or system), and an option to delete your account.

## Stack

| Part | Built with |
| --- | --- |
| API | FastAPI, async SQLAlchemy 2 with asyncpg, Alembic, Pydantic settings, PyJWT, pwdlib (Argon2), Authlib for Google OAuth |
| Frontend | Vite, React, TypeScript, Tailwind CSS, shadcn/ui, TanStack Query, React Router, React Hook Form with Zod, react-activity-calendar |
| API client | Types generated from the FastAPI OpenAPI schema with openapi-typescript, called through openapi-fetch |
| Database | PostgreSQL 16 (Docker locally, Neon in production) |
| Hosting | Render (static site and web service) |

## How it fits together

The browser only ever talks to the frontend's own address. Requests to `/api/*` are passed to the API with the `/api` prefix removed: by the Vite dev server locally, and by a rewrite rule on the Render static site in production. Because of that there is no CORS setup, and the session cookie used during Google sign-in stays on one domain.

```
browser ──> frontend (Vite dev server / Render static site)
               └── /api/* ──> FastAPI ──> Postgres
```

Login returns a JWT, which the frontend keeps in localStorage and sends as a bearer token. Any 401 response clears it and sends you to the login page. Google sign-in goes through the API: Google redirects back to `/api/auth/google/callback`, the API finds or creates the user, and then it redirects to `/auth/callback#token=...`. The token travels in the URL fragment so it never reaches a server log, and the page removes it from the address bar as soon as it has stored it.

## Running it locally

You need Docker, [uv](https://docs.astral.sh/uv/), and Node 20.19 or newer.

```sh
cp .env.example .env            # then fill in the secrets (see below)
docker compose up -d            # Postgres on localhost:5432
uv sync
uv run alembic upgrade head     # creates the tables and the exercise list
uv run fastapi dev app/main.py  # API on http://localhost:8000
```

In a second terminal:

```sh
cd frontend
npm install
npm run dev                     # app on http://localhost:5173
```

To try it on your phone, open the `Network:` address Vite prints while the phone is on the same Wi-Fi network.

### Environment variables

| Variable | Notes |
| --- | --- |
| `DATABASE_URL` | Must start with `postgresql+asyncpg://`. Locally: `postgresql+asyncpg://commit:commit@localhost:5432/commit` |
| `JWT_SECRET` | Signs login tokens. Generate one with `openssl rand -hex 32` |
| `SESSION_SECRET` | Signs the short-lived cookie used during Google sign-in. Generate it the same way |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From an OAuth client of type "Web application" in Google Cloud |
| `GOOGLE_REDIRECT_URL` | Defaults to `http://localhost:5173/api/auth/google/callback` |
| `FRONTEND_URL` | Defaults to `http://localhost:5173` |

For Google sign-in to work locally, add `http://localhost:5173/api/auth/google/callback` to the OAuth client's authorized redirect URIs. While the Google app is in testing mode, only accounts listed as test users can sign in.

### Regenerating API types

After changing a schema in the API, run this with the API running:

```sh
cd frontend && npm run gen:api
```

It rewrites `frontend/src/api/schema.d.ts`, and the type checker then points out anywhere the frontend needs updating.

## Tests and checks

The API tests run against a separate `commit_test` database on the same Docker Postgres. Create it once:

```sh
docker exec commit-db createdb -U commit commit_test
```

Then:

```sh
uv run pytest                 # streak rules and Google account linking
uv run ruff check app tests
uv run mypy app
```

```sh
cd frontend
npm test                      # heatmap filling, 422 error mapping, set grouping
npm run lint
npm run build                 # type-checks and builds to dist/
```

## API

| Method | Path | |
| --- | --- | --- |
| `POST` | `/auth/register` | Create an account |
| `POST` | `/auth/login` | Form fields `username` (email) and `password`; returns a token |
| `GET` | `/auth/google/login` | Start Google sign-in (a browser redirect) |
| `GET` | `/auth/google/callback` | Where Google sends the user back |
| `GET`, `PATCH`, `DELETE` | `/users/me` | Read, update or delete the current user |
| `GET`, `POST` | `/exercises` | List the built-in exercises plus your own, or add one |
| `PATCH`, `DELETE` | `/exercises/{id}` | Rename or delete one of your own exercises |
| `GET`, `POST` | `/workouts` | List workouts (newest first) or log one |
| `GET`, `PUT`, `DELETE` | `/workouts/{id}` | Read, edit or delete one workout |
| `GET` | `/stats/streak` | Current and best streak, days trained this week |
| `GET` | `/stats/heatmap` | Workout counts per day for the past year |
| `GET` | `/stats/exercises` | Exercises you've logged, most recent first |
| `GET` | `/stats/exercises/{id}/progress` | Heaviest set per workout day for one exercise |
| `GET` | `/stats/exercises/{id}/last` | Sets from the last workout with this exercise |
| `GET`, `POST` | `/templates` | List your templates, or save one |
| `PUT`, `PATCH`, `DELETE` | `/templates/{id}` | Replace, rename or delete one of your templates |
| `GET` | `/health` | Checks that the database answers |

With the API running, interactive docs are at http://localhost:8000/docs.

## Deployment

Production runs as two Render services in Oregon and a Neon database in AWS us-west-2.

**Database (Neon).** Use the direct connection string, not the pooled one, since the pooler breaks asyncpg's prepared statements. Change the prefix to `postgresql+asyncpg://` and replace the query string with `?ssl=require`. Apply migrations from your machine by pointing `DATABASE_URL` at Neon for that one command:

```sh
DATABASE_URL='postgresql+asyncpg://...?ssl=require' uv run alembic upgrade head
```

**API (Render web service).** Root directory left empty.

- Build: `pip install uv && uv sync --frozen --no-dev`
- Start: `uv run --no-dev uvicorn app.main:app --host 0.0.0.0 --port $PORT --root-path /api`. The root path makes the /api/docs page load its spec from /api/openapi.json.
- Health check path: `/docs`. Render checks it every few seconds, so it must not touch the database, or Neon never scales to zero.
- Environment: the variables above, with production secrets, and `FRONTEND_URL` and `GOOGLE_REDIRECT_URL` pointing at the live site.

**Frontend (Render static site).** Root directory `frontend`, build `npm ci && npm run build`, publish directory `dist`, and `NODE_VERSION=24`. Two rewrite rules, in this order:

| Source | Destination |
| --- | --- |
| `/api/*` | `https://<api-service>.onrender.com/*` |
| `/*` | `/index.html` |

**Domain.** The static site is served at `commit.christianhong.dev`, added under the static site's custom domains in Render. `FRONTEND_URL` and `GOOGLE_REDIRECT_URL` on the API use that domain.

**Google.** Production uses its own OAuth client, with `https://commit.christianhong.dev/api/auth/google/callback` as the redirect URI.

The API runs on Render's free tier, which sleeps after 15 minutes without requests. A Cloudflare Worker (`commit-keepalive`) requests `/api/docs` every 10 minutes from 6:00 to 22:50 Pacific, so it stays awake during the day and sleeps overnight. Cloudflare cron runs in UTC, so this is two triggers, `*/10 14-23 * * *` and `*/10 0-6 * * *`. They shift an hour later during daylight saving time; use `13-23` and `0-5` then. The schedule keeps it at roughly 530 of the workspace's 750 free instance hours a month, which another free service also uses. cron-job.org didn't work for this: Render answered its requests with 503 `hibernate-wake-error` and never woke the service. Render's own health checks don't count as traffic and don't keep it awake. The first request after it sleeps takes about 40 seconds. Render answers 503 until the server is up, and the frontend shows a notice after 8 seconds.

Neither the cron job nor the health check touches the database, so Neon scales to zero between real visits. The free plan's 100 CU-hours a month wouldn't cover keeping it awake all day.

