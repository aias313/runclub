# Alfred — Household Task Assistant

Alfred is a single-household, Claude-powered chief of staff: chat with it in natural
language and it manages recurring tasks (iCal RRULE), reminders, and vendor/service
coordination by calling tools against a Postgres database.

Built with Next.js (App Router) + TypeScript + Tailwind, Prisma, and the Anthropic
Messages API with tool use.

> Note: this repo also contains a small legacy Flask site (`runclub.py`, `templates/`,
> `static/`) that predates Alfred and is unrelated to it.

Alfred can also **find local services** ("I need a plumber", "find me a
hairdresser"): it asks a follow-up question or two, searches the web near your
home location (Anthropic's server-side `web_search` tool — no extra API key),
presents options, and saves your pick to the vendor book. First-run
**onboarding** happens in chat: Alfred interviews you for home location,
family members, and go-to providers, and remembers them across conversations.

## Views

- **Chat** (`/`) — talk to Alfred; streaming responses, conversation history, in-app reminders panel
- **Dashboard** (`/dashboard`) — overdue (red), this week, open vendor jobs
- **Vendors** (`/vendors`) — vendor address book with per-vendor job history

## Local setup

1. **Postgres** — run a local Postgres (or use a Neon branch) and create a database:

   ```sh
   createdb alfred
   ```

2. **Env** — copy `.env.example` to `.env` and fill in at minimum
   `DATABASE_URL`, `ANTHROPIC_API_KEY`, and `APP_PASSWORD`.
   `RESEND_API_KEY`/`DIGEST_EMAIL` are only needed for the email digest.

3. **Install, migrate, seed:**

   ```sh
   npm install
   npx prisma migrate dev
   npx prisma db seed
   ```

4. **Run:**

   ```sh
   npm run dev
   ```

   Open http://localhost:3000, enter `APP_PASSWORD`, and chat.

## Deploying to Vercel

1. Create a Neon Postgres database; grab the connection string.
2. Import this repo into Vercel. The build command is the default
   (`npm run build` — runs `prisma generate` first).
3. Set environment variables in the Vercel project: `DATABASE_URL`,
   `ANTHROPIC_API_KEY`, `APP_PASSWORD`, `MODEL_ID`, `RESEND_API_KEY`,
   `DIGEST_EMAIL`, and `CRON_SECRET` (any random string — Vercel sends it
   as a Bearer token to cron routes).
4. Run migrations against Neon once: `DATABASE_URL=... npx prisma migrate deploy`
   (and optionally `npx prisma db seed`).
5. `vercel.json` schedules the daily digest at **11:00 UTC = 7:00 AM EDT**.
   Vercel cron is UTC-only, so during EST (winter) it fires at 6:00 AM ET;
   change to `0 12 * * *` in winter if that matters to you.
6. Update the digest `from:` address in `src/app/api/cron/digest/route.ts`
   once you've verified a domain in Resend.

## How it works

- `POST /api/chat` runs the agent loop (`src/lib/agent.ts`): it sends the
  conversation + tool definitions to Claude, streams text deltas to the
  browser over SSE, executes any `tool_use` blocks against Prisma
  (`src/lib/tools.ts`), feeds `tool_result`s back, and repeats until Claude
  finishes. Tool failures go back to Claude as structured `is_error` results
  so it can recover conversationally.
- Conversations and messages persist as Anthropic content blocks (JSONB), so
  history — including tool calls — survives reloads.
- A compact house-status summary (overdue tasks, next 7 days, open vendor
  jobs) is injected into the system prompt on every turn.
- Recurring tasks: completing a task with an `rrule` resets it to `open` with
  the next occurrence as the due date (rolling from the later of now and the
  due date, so completing early doesn't repeat the same occurrence).
- Auth is a single env-var password (`APP_PASSWORD`); the session cookie is an
  HMAC verified by Edge middleware.

## Phase 2 (stubbed)

Calendar + email integration slots in as additional tools — see the `PHASE2`
comment in `src/lib/tools.ts`. The chat loop needs no changes; new tools are
just more entries in `toolDefinitions` + cases in `executeTool` (or an MCP
client connection).

Roadmap beyond that: vendor email outreach (Resend), outbound voice booking
via VAPI (Alfred finds the salon, a voice agent calls them and books — works
with any business, no per-platform integration), and direct booking APIs
(Square/Booksy) where a vendor happens to support them.

## Dev log

See [DEVLOG.md](./DEVLOG.md) for contemporaneous notes on non-obvious
technical problems and decisions.
