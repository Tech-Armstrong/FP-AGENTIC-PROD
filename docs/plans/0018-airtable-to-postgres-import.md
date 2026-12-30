# Plan 0018 — Import Airtable client records into the Postgres schema

- **Status:** executed
- **Branch / PR:** `0018-airtable-to-postgres-import`
- **Owner:** Claude Code (planner)

## Goal
Load every Airtable "Table 1" client into the draft normalised Postgres schema
(`backend/db/schema.sql`) without losing data, so the team can inspect the new
store before the API is switched over.

## Context & rationale
- Airtable is being replaced by our own form + Postgres (Option 1: normalised
  tables + JSONB). The schema is in `backend/db/schema.sql` (draft).
- On 2026-12-29 the Airtable API returned `PUBLIC_API_BILLING_LIMIT_EXCEEDED`
  (monthly request limit reached), so the importer must also accept a CSV export.
- CSV exports write dates as `4/5/2021`, which is ambiguous (day/month order
  depends on the Airtable field's format). The importer requires the order to be
  stated with `--slash-dates` and warns on every ambiguous value. The API
  returns date fields in ISO format, so API imports avoid the problem.
- The importer is lossless: any non-empty Airtable field it does not map lands
  in `clients.extra` (JSONB) and is listed in the report.
- Found while mapping (pre-existing bugs in `airtable_record_to_client_data`,
  not fixed here):
  - FD 2's rate is in `FD2_rate_of_intrest` and FD 3 uses `FD_3_Bank_name`,
    `FD_3_amount_invested`, `FD_3_Maturity_date`; the mapper reads
    `FD_{n}_rate_of_intrest` etc., so FD 2's rate and all of FD 3 are dropped.
  - Car / personal loans are read only when `is_car_loan` / `is_personal_loan`
    is Yes; a loan with values but no flag is silently ignored.
  - ULIPs are read only when `is_ulips` is ticked.
  - `NPS accumulated till date` is never read (only `pension_scheme_*` with the
    name "NPS").

## Execution notes (2026-12-29)
- Parity check against `airtable_record_to_client_data` on the 21-row CSV:
  16 rows match exactly on every total; the 5 that differ are all data the
  planner drops (bugs above): Arun Menon and Srinidhi S Pai (ULIP, flag not
  ticked), Pratik Sharma and Vinay Nagaraj (NPS column), Navaneeth K T (car
  loan EMI, flag not set). The importer imports them and warns.
- Added during implementation: warnings for the ULIP and NPS cases;
  `.env.example` entries for `DATABASE_URL` / `PAN_ENCRYPTION_KEY`.
- Verified: schema loads on Postgres 18; CSV import inserts 21 clients; a second
  run skips all 21; `--replace` keeps every `client_code`; 22 tests pass.

## Affected files
- `backend/db/schema.sql` — edit: `retirement_accounts.maturity_year`
  (pension maturity is often a bare year); `client_overview` view for browsing.
- `backend/db/import_airtable.py` — create: the importer (transform + loader).
- `backend/db/tests/test_import_airtable.py` — create: transform tests.
- `backend/db/README.md` — create: how to create the DB, run the import, view it.
- `backend/requirements.txt` — edit: add `psycopg[binary]`.

## Implementation steps
1. Schema tweaks above.
2. `import_airtable.py`:
   - Sources: `--api` (paginated Airtable REST, clear message on 429) or
     `--csv PATH` (requires `--slash-dates mdy|dmy`).
   - `transform(fields, slash_order) -> Transformed`: pure; tracks which fields
     it read; unread non-empty fields go to `extra`; derived flags (`is_*`,
     `no_*`, `No of companies`, `rsu_duration_N`, `Is_esop(s)`) are dropped.
   - Parsing: money as Decimal; rates as fractions (`>1` divided by 100, same as
     `_rate`); ISO / year-only / slash dates; Yes/1/true booleans.
   - Loader: one transaction per client, `app.actor = 'airtable-import'` for the
     audit log; key = `airtable_record_id` (`csv:<name>` for CSV rows); existing
     clients are skipped unless `--replace` (client row and `client_code` kept,
     its child rows deleted and re-inserted). PAN is encrypted with
     `PAN_ENCRYPTION_KEY` via pgcrypto; without a key it is not stored.
   - `--dry-run` prints per-client row counts and warnings without a database.
3. Tests for the transform (CSV row for Abhishek Kapoor, FD slot spellings,
   loans without flags, date handling, goals, `extra`).
4. README with the pgAdmin steps.

## Contract / interface changes
None to the running app. New env vars used only by the importer:
`DATABASE_URL`, `PAN_ENCRYPTION_KEY`.

## Env / ports touched
`AIRTABLE_*` (read-only, `--api` only); Postgres on 5432 via `DATABASE_URL`.
No app ports.

## Acceptance criteria & how to verify
- `pytest backend/db/tests` passes.
- Loading the CSV into an empty database creates one client per row with no
  errors; re-running without `--replace` skips all of them.
- `SELECT * FROM client_overview` shows every client with sensible totals.

## Tests
`backend/db/tests/test_import_airtable.py` (pure transform, no database), plus a
manual load into a throwaway Postgres.

## Risks & rollback
Writes only to the database named in `DATABASE_URL`. Rollback: drop that
database. Airtable is never written to.

## Out of scope
Switching `backend-airtable/main.py` to read Postgres; the input form; fixing
the mapper bugs listed above.

## Docs to update
None yet — no architecture change until the API reads from Postgres.

## Renumbered
Written as plan 0016; renumbered to 0018 when merging origin/main, which already had
plans 0016 (header logo) and 0017 (brand palette).
