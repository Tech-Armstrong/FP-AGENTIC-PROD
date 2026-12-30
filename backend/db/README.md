# Postgres client store

Replacement for the Airtable "Table 1" input sheet (plans 0018, 0019). Status: draft.
The API reads it when `CLIENT_STORE=postgres` is set (see step 4); otherwise it still
reads Airtable.

| File | What it is |
|---|---|
| `schema.sql` | Tables, constraints, audit log and the `client_overview` view |
| `import_airtable.py` | Copies Airtable records (API or CSV export) into the schema |
| `tests/` | Transform tests: `python -m pytest backend/db/tests` |

## 1. Create the database (once)

With pgAdmin 4 (installed with Postgres 18):

1. Open pgAdmin, expand **Servers → PostgreSQL 18** and enter the `postgres` password.
2. Right-click **Databases → Create → Database…**, name it `fp_clients`, Save.
3. Right-click `fp_clients` → **Query Tool**, open `backend/db/schema.sql` (folder icon), press **F5**.

Or from a terminal:

```bash
psql -U postgres -c "CREATE DATABASE fp_clients"
psql -U postgres -d fp_clients -f backend/db/schema.sql
```

Then add to `.env`:

```
DATABASE_URL=postgresql://postgres:<password>@localhost:5432/fp_clients
PAN_ENCRYPTION_KEY=<long random string>   # only needed once PANs are filled in
```

## 2. Import

```bash
# Preview: what would be imported, with warnings. No database needed.
python backend/db/import_airtable.py --api --dry-run

# Import from the Airtable API (dates arrive unambiguous)
python backend/db/import_airtable.py --api

# Or from a CSV export. State how slash dates are written: mdy = 4/5/2021 is 5 April.
python backend/db/import_airtable.py --csv "Table 1-Grid view.csv" --slash-dates mdy

# Refresh clients imported earlier (keeps their client_code)
python backend/db/import_airtable.py --api --replace
```

- Clients are matched on the Airtable record id. CSV exports have no record id, so CSV
  rows are matched as `csv:<name>`. A later API import creates new rows for them, so
  use the CSV only for previews, or start from an empty database for the real import.
- Re-running without `--replace` skips clients that are already there.
- Fields the importer does not map are kept in `clients.extra`; they are listed in the
  warnings.
- Warnings also flag data the current planner ignores (for example a car loan whose
  `is_car_loan` is not ticked), so those records can be fixed.

## 3. Look at the data

In pgAdmin: **fp_clients → Schemas → public**.

- **Views → client_overview**, right-click **View/Edit Data → All Rows**: one row per client
  with totals.
- **Tables → loans** (or any table), the same right-click: the raw rows.
- **Query Tool** for joins, for example everything about one client:

```sql
SELECT * FROM client_overview WHERE client_code = 'AC-000002';

SELECT l.loan_type, l.emi_amount, l.interest_rate, l.outstanding_balance, r.property_name
FROM loans l
JOIN clients c ON c.id = l.client_id
LEFT JOIN real_estate r ON r.id = l.property_id
WHERE c.client_code = 'AC-000002';

-- Who changed what
SELECT changed_at, changed_by, table_name, action FROM audit_log ORDER BY changed_at DESC LIMIT 50;
```

pgAdmin's grid allows editing too. Edits made there pass every database check, bump
`row_version`, and are written to `audit_log` like any other change.

## 4. Point the dashboard at it

Add to `.env` and restart the API (:8001):

```
CLIENT_STORE=postgres
DATABASE_URL=postgresql://postgres:<password>@localhost:5432/fp_clients
```

`curl localhost:8001/health` then shows `"client_store": "postgres"`. The client list,
client detail, spouse / education edits and Make plan all use Postgres. To go back,
remove `CLIENT_STORE` (or set it to `airtable`) and restart.

How it works: `backend-airtable/postgres_store.py` rebuilds the same field dictionary
Airtable returned, so the mapper, the planner and the UI are unchanged. Because the
flags are rebuilt from the actual rows, records the Airtable path dropped (a ULIP with
`is_ulips` unticked, a car loan with `is_car_loan` blank, the `NPS accumulated till date`
column) do reach the plan. Until the payload is built natively, the mapper's slot limits
apply: 3 children, 3 FDs, 2 home loans, 3 LIC policies, 2 ULIPs, 1 car and 1 personal
loan, 1 bond, 1 spouse FD/bond. Extra rows are logged by the API, not shown.

Tests for the store need a throwaway database whose name contains `test`:

```bash
TEST_DATABASE_URL=postgresql://postgres:<password>@localhost:5432/fp_test python -m pytest backend-airtable/tests/test_postgres_store.py
```

## 5. Upgrading an existing database

`schema.sql` is for new databases. For one created earlier, run each file in `migrations/`
in order (they are safe to repeat), after a backup:

```bash
pg_dump -Fc -f before.dump "$DATABASE_URL"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/db/migrations/0020_marriage_goals.sql
```

## 6. Saving from the intake form (plan 0020)

`/intake` saves through `POST /clients` and `PUT /clients/{id}`, using the importer's
`transform()`. Changes appear in `audit_log` as `intake-form`. An edit replaces the client's
detail rows, so it is refused (409) if the client changed since the form was opened, or has
rows the form cannot show. A child's marriage is a `financial_goals` row with
`goal_type = 'marriage'` and `child_id` set, one per child.
