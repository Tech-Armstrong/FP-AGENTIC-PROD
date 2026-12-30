# Plan 0019 — Dashboard reads clients from Postgres (switchable)

- **Status:** executed
- **Branch / PR:** `0019-dashboard-reads-postgres`
- **Owner:** Claude Code (planner)

## Goal
Let the FastAPI backend (:8001) serve the client list, client detail, PATCH and
Make plan from the Postgres store (plan 0018) instead of Airtable, selected by
an env var, with no change to the frontend or the planning workflow.

## Context & rationale
- Plan 0018 built the schema (`backend/db/schema.sql`) and the importer.
- Airtable's API is over its monthly billing limit (2026-12-29), so the
  dashboard cannot load clients at all right now.
- Lowest-risk switch: a Postgres store that **rebuilds the Airtable-shaped
  `fields` dict** from the tables. `airtable_record_to_client_data`, the
  workflow, the deck and the UI keep working unchanged, and parity can be
  checked mechanically (same mapper output for the same data).
- Because the rebuild writes the flags (`is_ulips`, `is_car_loan`, ...) and the
  mapper's own FD spellings from the actual rows, the data the mapper used to
  drop (plan 0018 findings) reaches the planner for Postgres clients.
- Known limits of the rebuild (the mapper's fixed slots): first 3 children,
  3 FDs, 2 home loans, 3 LIC policies, 2 ULIPs, 1 car / personal loan, 1 bond,
  1 spouse FD. Extra rows are logged, not shown. No client has more today.
  A native payload builder can lift this later.
- `record_id` for Postgres clients is `clients.id` (UUID). The frontend treats
  `record_id` as an opaque string, so no UI change is needed.

## Affected files
- `backend-airtable/postgres_store.py` — create: `list_clients`, `get_fields`,
  `patch_fields`, errors `ClientNotFound`, `StoreUnavailable`.
- `backend-airtable/main.py` — edit: `CLIENT_STORE` switch; `store_*` helpers;
  `/clients`, `/clients/{id}` GET/PATCH and `/financial-plan/run` use them;
  `/health` reports the store.
- `backend-airtable/tests/test_postgres_store.py` — create: round-trip parity
  (skipped unless `TEST_DATABASE_URL` is set).
- `.env.example`, `PROJECT_OVERVIEW.md`, `backend/db/README.md` — edit.

## Implementation steps
1. `postgres_store.py`: connect with `DATABASE_URL` (5 s timeout, clear
   `StoreUnavailable` message); `list_clients()` ordered by `client_code`;
   `get_fields(record_id)` rebuilds every field the mapper reads (see the
   column notes in `schema.sql`); `patch_fields(record_id, fields)` writes the
   whitelisted spouse and education-destination fields to their tables in one
   transaction with `app.actor = 'dashboard'`.
2. `main.py`: `CLIENT_STORE = airtable | postgres` (default `airtable`, so
   nothing changes unless set). Map `ClientNotFound` → 404,
   `StoreUnavailable` → 503, `ValueError` → 422. `/financial-plan/run` uses
   `store_get_fields` instead of its inline Airtable GET (Airtable mode still
   goes through `http_requests.get`, so the existing tests keep working).
3. Tests and a parity run over all imported clients.
4. Docs.

## Contract / interface changes
- New env vars for the backend: `CLIENT_STORE` (`airtable` default |
  `postgres`), `DATABASE_URL` (already used by the importer).
- `GET /clients` items gain `client_code` in Postgres mode (extra key).
- `GET /health` gains `client_store`.
- No route, request body or response-shape changes otherwise.

## Env / ports touched
`CLIENT_STORE`, `DATABASE_URL`, `AIRTABLE_*` (unchanged). Port 8001.

## Acceptance criteria & how to verify
- `curl :8001/health` shows `"client_store": "postgres"`.
- `/clients` lists the 21 imported clients; `/clients/{id}` returns the same
  mapper output as the CSV row did, except the plan-0018 dropped-data cases.
- Dashboard shows the clients; editing a spouse field saves and reloads.
- Existing backend tests still pass with `CLIENT_STORE` unset.

## Tests
`backend-airtable/tests/test_postgres_store.py` (needs a Postgres with the
schema: `TEST_DATABASE_URL`); existing `backend-airtable/tests`.

## Risks & rollback
Rollback: unset `CLIENT_STORE` (or set `airtable`) and restart :8001.

## Out of scope
Input form, writes beyond the existing PATCH whitelist, native payload builder,
renaming the `/api/airtable/*` Next routes.

## Docs to update
`PROJECT_OVERVIEW.md` (providers, env vars, data source), `.env.example`,
`backend/db/README.md`.

## Execution notes (2026-12-29)
- Parity: for all 21 imported clients, the mapper output from Postgres equals the
  output from the original CSV row field-for-field for 16 clients; the other 5
  differ only by the records the Airtable path dropped (2 ULIPs, 2 NPS balances,
  1 car loan), which now reach the plan.
- `test_postgres_store.py`: 7 tests (round-trip equality on a client with FDs,
  NPS, LIC, ULIP, RSUs and goals; PATCH writes, clears and errors; audit actor;
  API routes in Postgres mode). Existing backend tests: 59 passed in Airtable mode.
- Checked in the browser: the dashboard lists the 21 clients and renders a
  client's summary from Postgres.
- `psycopg[binary]==3.3.4` installed into `.venv` (already in
  `backend/requirements.txt` from plan 0018).

## Renumbered
Written as plan 0017; renumbered to 0019 when merging origin/main (see plan 0018).
After the merge the store also writes the new stream PATCH fields
(`child_N_graduation_stream`, `child_N_post_graduation_stream`, from commit 5924f3b).
