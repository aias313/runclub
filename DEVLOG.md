# DEVLOG

Contemporaneous notes on non-obvious technical problems hit while building Alfred.

## 2026-06-10 — Streaming + tool-use interaction in the agent loop

**Problem:** The Anthropic API streams text deltas, but tool use requires the
complete `tool_use` block (input JSON arrives as partial deltas) before
executing. Naively waiting for the full response kills streaming UX.

**Approaches tried:** (1) Accumulate partial `input_json_delta`s and execute
eagerly — fragile, input may be incomplete. (2) Use the SDK's `messages.stream()`
helper per loop round: forward `text_delta`s to the client as they arrive, then
call `stream.finalMessage()` to get the assembled message and check
`stop_reason === "tool_use"`.

**Chosen:** (2). Each round of the loop streams its text live and tool
execution happens between rounds. The client gets `tool_use` events (name only)
so the UI can show "Working: list tasks…" while the DB call runs. Wire format
is SSE-style `data: {json}\n\n` lines over a `ReadableStream` from the route
handler — no websockets needed.

## 2026-06-10 — Persisting tool_use/tool_result across reloads

**Problem:** Conversation history must survive page reloads, but the API
requires every `tool_use` block to be followed by a matching `tool_result` in
the next user message. Storing only display text would corrupt resumed
conversations.

**Chosen:** Store raw Anthropic content blocks in `messages.content` (JSONB),
including assistant `tool_use` and user `tool_result` messages. On resume, the
full block history replays to the API verbatim. The display layer
(`GET /api/conversations/[id]`) flattens blocks to text and hides pure
tool-result messages instead.

## 2026-06-10 — RRULE rollover off-by-one when completing early

**Problem:** Completing the weekly-Thursday garbage task on Wednesday rolled
the due date to… the same Thursday. `rrule.after(now)` returns the next
occurrence after *now*, and the not-yet-due occurrence is still in the future.

**What failed:** `nextOccurrence(rrule, due, from=now)` — correct only when
the task is completed on/after its due date.

**Chosen:** Roll over from `max(now, dueDate)` with strict inequality.
Completing early counts as completing the upcoming occurrence; completing late
skips the missed slots and schedules the next future one (no instant-overdue
zombie tasks). Verified: complete on Wed 2026-06-10, due Thu 06-11 → next due
06-18.

Also: `RRule.fromString("FREQ=WEEKLY;BYDAY=TH")` has no DTSTART, which makes
the rule anchor to "now" at parse time. We re-anchor `dtstart` to the task's
current due date so interval rules (`FREQ=MONTHLY;INTERVAL=3`) stay on their
original schedule instead of drifting to the completion date.

## 2026-06-10 — Node crypto unavailable in Edge middleware

**Problem:** The auth gate used `node:crypto` (`createHmac`, `timingSafeEqual`)
in both the login route and the middleware. Build passed, but at runtime every
authenticated request 500'd: Next.js middleware runs on the Edge runtime, which
has no Node `crypto` module. Sneaky because unauthenticated paths worked (the
no-cookie early return never touched crypto).

**Chosen:** Rewrote `src/lib/auth.ts` on Web Crypto (`crypto.subtle.sign` with
an HMAC key) plus a hand-rolled constant-time string compare. Web Crypto exists
in both Node 18+ and Edge, so the same module serves the login route and the
middleware. Cost: token helpers became async.

## 2026-06-10 — System-prompt state injection strategy

**Problem:** Alfred must always know the state of the house, but stuffing full
task rows into the prompt bloats tokens, and per-request timestamps would also
defeat prompt caching entirely.

**Chosen:** A compact plain-text summary (overdue / next-7-days / open jobs,
with record IDs so Claude can act on them without a lookup roundtrip) built
fresh per turn and appended at the *end* of the system prompt, after the stable
persona text. Date granularity is day-level (`YYYY-MM-DD`), not timestamps, so
the prompt only changes when state actually changes. The IDs in the summary let
Claude call `complete_task` directly on "mark the garbage done" without a
`list_tasks` round first.

## 2026-06-10 — Server-side web_search: pause_turn, not tool_use

**Problem:** Adding local-business search. Anthropic's server-side
`web_search` tool executes on their infrastructure — no executor on our side —
but it changes the agent loop's contract in two ways: (1) searches appear as
`server_tool_use` blocks (a different type than `tool_use`, so the
"Working: …" activity events missed them), and (2) when the server-side loop
hits its iteration limit mid-turn the response comes back with
`stop_reason: "pause_turn"`, which our loop treated as terminal — silently
truncating the turn.

**Chosen:** Emit activity events for both block types, and on `pause_turn`
just re-send the conversation as-is (assistant content already appended) — the
API detects the trailing server_tool_use block and resumes automatically. No
synthetic "continue" message needed. The existing MAX_TOOL_ROUNDS cap doubles
as the pause_turn continuation limit. Also required upgrading
`@anthropic-ai/sdk` 0.39 → 0.104 for the `web_search_20260209` tool type and
widening `toolDefinitions` from `Tool[]` to `ToolUnion[]`.

## 2026-06-10 — Onboarding as prompt state, not app state

**Problem:** Needed an onboarding flow for personal details (home location,
family, favorite providers) without building a wizard UI or a separate
onboarding agent.

**Chosen:** Onboarding is a conditional system-prompt section: when the
profile has no city/zip, the prompt gains interview instructions (location →
members → go-to providers, save via tools as you go, never block other
requests). Once `update_household_profile` lands a location, the section
disappears on the next turn — the conversation itself is the wizard. The only
UI is a dismissable-by-completion banner in chat that seeds a kickoff message.
Profile + members + preferred vendors are injected into every prompt (with
vendor IDs, so "use my usual plumber" needs no lookup roundtrip).

## 2026-06-10 — Cron schedule vs. ET daylight saving

**Problem:** Spec says daily digest at 7:00 AM ET; Vercel Cron is UTC-only and
has no timezone support, and ET flips between UTC-4 and UTC-5.

**Chosen:** `0 11 * * *` (7:00 AM EDT). In winter it lands at 6:00 AM ET.
Documented in the README rather than building DST logic into the route — a
±1 hour drift on a morning digest isn't worth the complexity. Revisit if it
bothers anyone.
