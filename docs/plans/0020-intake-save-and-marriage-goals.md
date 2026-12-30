# Plan 0020 — Save the intake form to Postgres; marriage goals per child; several custom goals

- **Status:** executed
- **Branch / PR:** `intake-save-marriage-goals` (from `postgres-client-store`)
- **Owner:** Claude Code

## Goal
An advisor or client can enter each child's marriage (cost today, target year) and several
custom goals in `/intake`, and submitting saves the whole form to Postgres.

## Context & rationale
- `financial_goals` holds any number of goals, but marriage had no type or link to a child,
  the form offered one "Other goal", and submissions stayed in the browser.
- The form's keys are Airtable column names, so the importer's `transform()` already turns a
  submission into rows. The save step reuses it instead of adding a second mapping.
- The planner matches SSY to goals by name (`<first name> ... Marriage`). The mapper builds
  `"<child name> Marriage"` from the linked child, so the planner needs no change.
- An edit rewrites the client's detail rows, as `import --replace` does. Three guards:
  1. `version` (hash of the client's fields) comes with GET and must match on PUT, else 409.
     A stale browser draft cannot overwrite newer data.
  2. If the client has rows the form cannot represent (a 4th child, a second car loan), PUT
     is refused with 409. Detected by rewriting the current fields in a savepoint and
     comparing rows.
  3. Values the form does not ask for (cash at bank, vacation frequency, bond contribution,
     `clients.extra`, PAN, RM) and goals whose year has passed are carried over.
- `submission_key` (already in the schema) makes a repeated POST return the first client.

## Affected files
- create `backend/db/migrations/0020_marriage_goals.sql`; edit `backend/db/schema.sql`,
  `backend/db/import_airtable.py`, `backend/db/README.md`
- edit `backend-airtable/{financial_goals,postgres_store,main}.py`
- edit `app/api/airtable/clients/route.ts`, `app/api/airtable/clients/[id]/route.ts`
- edit `lib/intake/{schema,engine}.ts`, `components/intake/IntakeForm.tsx`
- tests: importer, financial goals, Postgres store, intake engine, intake form (create)

## Implementation steps
1. Schema + migration: `goal_type` gains `marriage`; `child_id` references `children`
   (cascade), set exactly when the type is `marriage`; one marriage goal per child.
2. `transform()`: `child_N_marriage_target_amount` / `child_N_marriage_target_year` -> marriage goal. Split
   `load()` so the row writing (`write_client_details`) is shared with the API.
3. `read_financial_goals()`: emit `"<child> Marriage"` with `child_slot`.
4. `postgres_store`: rebuild the marriage fields; `create_client`, `replace_client`,
   `fields_version`.
5. API: `POST /clients`, `PUT /clients/{id}`; `version` in GET. 501 in Airtable mode.
6. Next proxies: `POST`, `PUT`.
7. Form: "Plan for marriage?" per child in Goals; 1-5 custom goals; submit saves, shows
   errors and keeps the draft on failure. Autosave only after a change.

## Contract / interface changes
- `POST /clients` `{source, submission_key, fields}` -> `{record_id, client_code, status: "created"|"already_saved", version, warnings}`
- `PUT /clients/{id}` `{fields, base_version}` -> same, `status: "updated"`; 409 on conflict
- `GET /clients/{id}` adds `version` (Postgres mode)
- `financial_goals[]` in the payload: optional `child_slot` on marriage goals
- Form keys: `child_N_plan_marriage`, `child_N_marriage_target_amount`, `child_N_marriage_target_year`,
  `no_other_goals`, `other_goal_name_2..5` with matching amount/year

## Env / ports touched
None new. `CLIENT_STORE=postgres`, `DATABASE_URL`, optional `PAN_ENCRYPTION_KEY`. Port 8001.

## Acceptance criteria & how to verify
- On a copy of the real database, opening and saving each client unchanged leaves the
  planner payload unchanged.
- Marriage goals entered in the form appear in the dashboard and reach a plan.

## Tests
Listed above. Store tests need `TEST_DATABASE_URL`.

## Risks & rollback
The migration only adds a column and widens a check. Revert the branch; marriage rows must
be deleted before restoring the old check.

## Out of scope
Login for the client link, writing to Airtable, more than 3 children, planner changes.

## Docs to update
`PROJECT_OVERVIEW.md` (intake, routes, store), `backend/db/README.md`.

## Execution notes (2026-12-29)
- Round trip on a copy of the 21 real clients: every payload is unchanged after open + save,
  except one child whose blank gender is now filled in (next point).
- Found by that check and fixed: a child with an SSY account but no gender lost the account
  on save (now read as Female, since SSY is for girls only); an NPS account with no
  contribution frequency was wrongly treated as unsaveable.
- Changed from the original form rule: custom goals may fall after retirement (a real client
  has one). The standard goals are still capped at the retirement year.
- Not fixed, existed before: Make plan returns 500 (`current_fees_of_graduation`) when a child has
  no education details.
- Tests: importer 25, backend-airtable 57 (with `TEST_DATABASE_URL`), vitest 172.

## Revision (2026-12-30): merged with main's intake redesign (`f25c026`)
Main reworked the same form while this branch was open. Combined design:
- Main's form layout and field names win (hence `child_N_marriage_target_*` above); custom goals
  are its Add/Remove list, entered as target-year amounts and stored in today's money.
- Every added goal is saved (main kept only the first custom one), as are car and personal
  loans 2-5 and up to 5 ULIPs. All of them reach the planner.
- Bonds, NPS maturity and school costs left the form; an edit carries their stored values over.
- A client with more than 5 goals is refused (409), since the list shows 5.
- Kept from this branch: legal-age minimum for marriage, custom goals after retirement.
- Checked by opening and saving the 21 real clients on a copy: planner input unchanged.
