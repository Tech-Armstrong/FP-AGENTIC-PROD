-- =============================================================================
-- DRAFT: client input store to replace Airtable "Table 1".
-- Status: draft. Not wired into any service yet.
--
-- Design (Option 1: normalised tables + JSONB):
--   * One row per client in `clients`, plus 1:1 tables for cash flow and spouse.
--   * Every numbered Airtable group (FD_1..3, home_loan_1..2, lic_policy_1..3,
--     ulip_policy_1..2, child_1..3, rsu_company_1..2 x year_1..4) becomes rows in
--     a child table, so there is no fixed slot limit.
--   * Self vs spouse holdings share tables through an `owner` column instead of
--     the duplicated spouse_investment_* columns.
--   * Airtable's is_* flags and no_* counts (is_kids, no_fd, no_home_loan,
--     is_car_loan, is_ulips, no_lic_policies, is_bonds, is_spouse_investment,
--     "No of companies") are NOT stored: they are derived from whether rows exist.
--   * Rates are stored as fractions (9% -> 0.090000), matching _rate() in
--     backend-airtable/main.py. Money is INR, NUMERIC(15,2).
--   * `extra JSONB` on the main tables holds rare or experimental fields
--     without a migration.
--   * The "-- AT:" comment next to a column names the Airtable source column.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid(), PAN encryption

-- ── Domains ──────────────────────────────────────────────────────────────────

CREATE DOMAIN money_inr AS NUMERIC(15,2) CHECK (VALUE >= 0);
CREATE DOMAIN rate_fraction AS NUMERIC(7,6) CHECK (VALUE >= 0 AND VALUE <= 1);
CREATE DOMAIN calendar_year AS SMALLINT CHECK (VALUE BETWEEN 1900 AND 2200);
CREATE DOMAIN holding_owner AS TEXT CHECK (VALUE IN ('self', 'spouse'));

-- ── Shared trigger: updated_at + optimistic-lock version ─────────────────────

CREATE OR REPLACE FUNCTION touch_row() RETURNS trigger AS $$
BEGIN
    NEW.updated_at  := now();
    NEW.row_version := OLD.row_version + 1;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- =============================================================================
-- People
-- =============================================================================

CREATE TABLE relationship_managers (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name   TEXT NOT NULL,                       -- AT: "Relationship Manager Name"
    email       TEXT UNIQUE,
    is_active   BOOLEAN NOT NULL DEFAULT true,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Human-readable client number (AC-000001, AC-000002, ...). The UUID stays the
-- internal key; this is what RMs quote and what goes on decks. Sequences can
-- skip numbers when an insert rolls back; codes are unique, not gapless.
CREATE SEQUENCE client_code_seq START 1;

CREATE TABLE clients (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_code             TEXT NOT NULL UNIQUE
                            DEFAULT ('AC-' || lpad(nextval('client_code_seq')::text, 6, '0')),
    submission_key          UUID UNIQUE,             -- one-time key the form generates when opened; a resubmit with the same key returns the existing client. NULL for imported records
    airtable_record_id      TEXT UNIQUE,             -- recXXXX, kept so existing /clients/{record_id} URLs keep working during migration
    salutation              TEXT CHECK (salutation IN ('Mr.', 'Ms.', 'Mrs.', 'Dr.')),  -- split from AT: Name ("Mr. Satish")
    full_name               TEXT NOT NULL,           -- AT: Name (without salutation)
    pan_ciphertext          BYTEA,                   -- AT: PAN, encrypted (pgp_sym_encrypt or app-side)
    pan_hmac                BYTEA UNIQUE,            -- keyed hash for duplicate check / lookup without decrypting
    pan_last4               CHAR(4),                 -- for display only
    date_of_birth           DATE,                    -- AT: dob
    organization_name       TEXT,                    -- AT: organization_name
    relationship_manager_id UUID REFERENCES relationship_managers(id),
    desired_retirement_age  SMALLINT CHECK (desired_retirement_age BETWEEN 30 AND 80),  -- AT: desired_retirement_age (mapper defaults to 60)
    status                  TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'archived')),
    extra                   JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    row_version             INTEGER NOT NULL DEFAULT 1,
    deleted_at              TIMESTAMPTZ           -- soft delete; keep records for SEBI retention
);
CREATE INDEX clients_rm_idx ON clients (relationship_manager_id) WHERE deleted_at IS NULL;
CREATE TRIGGER clients_touch BEFORE UPDATE ON clients FOR EACH ROW EXECUTE FUNCTION touch_row();

-- client_code and submission_key are fixed once assigned: a code printed on a
-- deck must always point to the same client.
CREATE OR REPLACE FUNCTION clients_freeze_ids() RETURNS trigger AS $$
BEGIN
    IF NEW.client_code IS DISTINCT FROM OLD.client_code THEN
        RAISE EXCEPTION 'client_code cannot be changed (was %)', OLD.client_code;
    END IF;
    IF OLD.submission_key IS NOT NULL
       AND NEW.submission_key IS DISTINCT FROM OLD.submission_key THEN
        RAISE EXCEPTION 'submission_key cannot be changed';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER clients_freeze_ids BEFORE UPDATE ON clients FOR EACH ROW EXECUTE FUNCTION clients_freeze_ids();

-- 1:1 monthly/annual cash flow. Nullable columns mean "not provided", which is
-- different from 0 (the planner refuses to run when expenses are missing).
CREATE TABLE client_cashflow (
    client_id                       UUID PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
    monthly_salary                  money_inr,   -- AT: current_salary
    monthly_other_income            money_inr,   -- AT: other_income
    monthly_expenses_excl_emi       money_inr,   -- AT: current_monthly_expsenses (required to make a plan)
    monthly_misc_kids_expenses      money_inr,   -- AT: miscellaneous_expenses
    annual_vacation_expenses        money_inr,   -- AT: current_annual_vaction_expenses
    vacation_frequency              TEXT,        -- AT: Vaccation_Frequency (not read by the mapper today)
    emergency_fund                  money_inr,   -- AT: emergency_fund
    lumpsum_kept_aside              money_inr,   -- AT: lumpsum_kept_aside
    cash_at_bank                    money_inr,   -- AT: cash_at_bank (total incl. emergency fund + lumpsum; excludes FDs)
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),
    row_version                     INTEGER NOT NULL DEFAULT 1
);
CREATE TRIGGER client_cashflow_touch BEFORE UPDATE ON client_cashflow FOR EACH ROW EXECUTE FUNCTION touch_row();

CREATE TABLE spouses (
    client_id       UUID PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
    full_name       TEXT,                    -- AT: spouse_name
    date_of_birth   DATE,                    -- AT: spouse_dob
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    row_version     INTEGER NOT NULL DEFAULT 1
);
CREATE TRIGGER spouses_touch BEFORE UPDATE ON spouses FOR EACH ROW EXECUTE FUNCTION touch_row();

CREATE TABLE children (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id       UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    display_order   SMALLINT NOT NULL,       -- replaces the child_N slot (mapper's airtable_slot)
    full_name       TEXT NOT NULL,           -- AT: child_N_name
    date_of_birth   DATE,                    -- AT: child_N_dob
    gender          TEXT CHECK (gender IN ('Male', 'Female', 'Other')),  -- AT: child_N_gender
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    row_version     INTEGER NOT NULL DEFAULT 1,
    UNIQUE (client_id, display_order)
);
CREATE TRIGGER children_touch BEFORE UPDATE ON children FOR EACH ROW EXECUTE FUNCTION touch_row();

-- One row per child per level (UG / PG).
CREATE TABLE child_education_plans (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    child_id                UUID NOT NULL REFERENCES children(id) ON DELETE CASCADE,
    level                   TEXT NOT NULL CHECK (level IN ('ug', 'pg')),
    stream                  TEXT,            -- AT: child_N_graduation_stream / child_N_post_graduation_stream (B.Tech, MBBS, BBA, B.Com, M.Tech, Other)
    destination             TEXT CHECK (destination IN ('Domestic', 'International')),  -- AT: child_N_graduation_destination / child_N_post_graduation_destination
    course_duration_years   SMALLINT CHECK (course_duration_years BETWEEN 1 AND 10),     -- AT: child_N_course_duration_ug / _pg
    target_corpus_override  money_inr,       -- today sent per request as education_targets; optional saved default
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    row_version             INTEGER NOT NULL DEFAULT 1,
    UNIQUE (child_id, level)
);
CREATE TRIGGER child_education_plans_touch BEFORE UPDATE ON child_education_plans FOR EACH ROW EXECUTE FUNCTION touch_row();

-- Sukanya Samriddhi Yojana and any other child-specific scheme.
CREATE TABLE child_savings_schemes (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    child_id            UUID NOT NULL REFERENCES children(id) ON DELETE CASCADE,
    scheme_type         TEXT NOT NULL DEFAULT 'ssy' CHECK (scheme_type IN ('ssy', 'other')),
    current_value       money_inr,           -- AT: child_N_ssy_current_amount / child_N_ssy_current_value
    annual_contribution money_inr,           -- AT: child_N_ssy_contribution
    commencement_date   DATE,                -- AT: child_N_ssy_commencement_date / child_N_ssy_commenecement_date
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    row_version         INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX child_savings_schemes_child_idx ON child_savings_schemes (child_id);
CREATE TRIGGER child_savings_schemes_touch BEFORE UPDATE ON child_savings_schemes FOR EACH ROW EXECUTE FUNCTION touch_row();

-- =============================================================================
-- Assets
-- =============================================================================

-- Value-only holdings: one row per (client, owner, class).
-- The mapper currently adds spouse MF / equity / ESOP values to the client's.
CREATE TABLE market_holdings (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id       UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    owner           holding_owner NOT NULL DEFAULT 'self',
    asset_class     TEXT NOT NULL CHECK (asset_class IN (
                        'mutual_fund',     -- AT: mutual_fund_current_value | spouse_investment_mutual_fund_value
                        'direct_equity',   -- AT: direct_equity_current_value | spouse_investment_direct_equity_value
                        'reit',            -- AT: riet(s)_current_value
                        'pms_aif',         -- AT: pms_aif_current_value
                        'esop_vested',     -- AT: vested_esop(s)_value | spouse_investment_vestd_esop
                        'esop_unvested'    -- AT: unvested_esop(s)_value | spouse_investment_unvested_esop
                    )),
    current_value   money_inr NOT NULL DEFAULT 0,
    monthly_sip     money_inr,           -- AT: current_sip_going_on (mutual_fund only)
    as_of_date      DATE,                -- when the value was captured
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    row_version     INTEGER NOT NULL DEFAULT 1,
    UNIQUE (client_id, owner, asset_class),
    CHECK (monthly_sip IS NULL OR asset_class = 'mutual_fund')
);
CREATE TRIGGER market_holdings_touch BEFORE UPDATE ON market_holdings FOR EACH ROW EXECUTE FUNCTION touch_row();

-- EPF / PPF / NPS / other pension.
CREATE TABLE retirement_accounts (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id               UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    owner                   holding_owner NOT NULL DEFAULT 'self',
    account_type            TEXT NOT NULL CHECK (account_type IN ('epf', 'ppf', 'nps', 'other_pension')),
    scheme_name             TEXT,        -- AT: pension_scheme_name
    current_value           money_inr,   -- AT: pf_current_value | ppf_current_value | pension_scheme_current_value | "NPS accumulated till date" | spouse_investment_pf_current_value
    contribution_amount     money_inr,   -- AT: pf_employer_monthly_contribution | ppf_contribution | pension_scheme_contribution | "Contribution " | spouse_investment_pf_contribution
    contribution_frequency  TEXT CHECK (contribution_frequency IN ('monthly', 'annual')),  -- EPF/NPS monthly, PPF annual (as the mapper treats them)
    maturity_date           DATE,        -- AT: pension_scheme_maturity_date (full date)
    maturity_year           calendar_year,  -- AT: pension_scheme_maturity_date (when only a year is given)
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    row_version             INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX retirement_accounts_client_idx ON retirement_accounts (client_id);
CREATE TRIGGER retirement_accounts_touch BEFORE UPDATE ON retirement_accounts FOR EACH ROW EXECUTE FUNCTION touch_row();

-- Fixed deposits and bonds (self or spouse). Replaces FD_1..3, bond_*, spouse_investment_fd_bond_*.
CREATE TABLE fixed_income_holdings (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id               UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    owner                   holding_owner NOT NULL DEFAULT 'self',
    instrument              TEXT NOT NULL CHECK (instrument IN ('fd', 'bond')),
    institution_name        TEXT,        -- AT: FD_N_bank_name / FD_3_Bank_name | bond_name
    principal_amount        money_inr,   -- AT: FD_N_invested_amount / FD_3_amount_invested | bond_invested_amount | spouse_investment_fd_bond_invested_amount
    interest_rate           rate_fraction,  -- AT: FD_N_rate_of_intrest / FD2_rate_of_intrest | bond_rate_interest | spouse_investment_fd_bond_rate_intrest
    start_date              DATE,
    maturity_date           DATE,        -- AT: FD_N_maturity_date / FD_3_Maturity_date | spouse_investment_fd_bond_maturity_date
    tenure_years            NUMERIC(5,2),   -- AT: bond_tenure
    periodic_contribution   money_inr,   -- AT: bond_amount_contribution
    display_order           SMALLINT NOT NULL DEFAULT 1,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    row_version             INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX fixed_income_client_idx ON fixed_income_holdings (client_id);
CREATE INDEX fixed_income_maturity_idx ON fixed_income_holdings (maturity_date);
CREATE TRIGGER fixed_income_holdings_touch BEFORE UPDATE ON fixed_income_holdings FOR EACH ROW EXECUTE FUNCTION touch_row();

CREATE TABLE real_estate (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id               UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    property_kind           TEXT NOT NULL CHECK (property_kind IN ('self_occupied', 'rental', 'other', 'land')),
                            -- AT: self_occupied_property_value | rental_property_value |
                            --     other_real_estate_investments_current_value | land_investments_current_value
    property_name           TEXT,
    location                TEXT,
    current_value           money_inr NOT NULL DEFAULT 0,
    monthly_rental_income   money_inr,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    row_version             INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX real_estate_client_idx ON real_estate (client_id);
CREATE TRIGGER real_estate_touch BEFORE UPDATE ON real_estate FOR EACH ROW EXECUTE FUNCTION touch_row();

-- RSUs: one grant per company, one row per vesting tranche.
CREATE TABLE rsu_grants (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id       UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    owner           holding_owner NOT NULL DEFAULT 'self',
    company_name    TEXT NOT NULL,       -- AT: rsu_company_N
    ticker          TEXT,                -- AT: rsu_ticker_N (stored upper-case)
    display_order   SMALLINT NOT NULL DEFAULT 1,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    row_version     INTEGER NOT NULL DEFAULT 1,
    CHECK (ticker IS NULL OR ticker = upper(ticker))
);
CREATE INDEX rsu_grants_client_idx ON rsu_grants (client_id);
CREATE TRIGGER rsu_grants_touch BEFORE UPDATE ON rsu_grants FOR EACH ROW EXECUTE FUNCTION touch_row();

CREATE TABLE rsu_vestings (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    grant_id        UUID NOT NULL REFERENCES rsu_grants(id) ON DELETE CASCADE,
    vest_year       calendar_year NOT NULL,  -- AT: rsu_N_year_M
    vesting         NUMERIC(15,4),           -- AT: rsu_N_vesting_M (meaning to confirm: % of grant or value)
    no_shares       INTEGER CHECK (no_shares >= 0),  -- AT: rsu_N_no_shares_M ("No of Shares" is likely rsu_2_no_shares_3)
    UNIQUE (grant_id, vest_year)
);
-- rsu_duration_N is derived: count(*) of vestings for the grant.

-- =============================================================================
-- Liabilities
-- =============================================================================

CREATE TABLE loans (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id                   UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    loan_type                   TEXT NOT NULL CHECK (loan_type IN ('home', 'car', 'personal', 'other')),
    lender                      TEXT,
    emi_amount                  money_inr,      -- AT: home_loan_N_emi | car_loan_emi | personal_loan_emi
    interest_rate               rate_fraction,  -- AT: home_loan_N_rate_of_intrest | car_loan_rate_intrest | personal_loan_rate_intrest
    outstanding_balance         money_inr,      -- AT: home_loan_N_outstanding_amount | car_loan_outstanding_amount | personal_loan_oustanding_amount
    property_id                 UUID REFERENCES real_estate(id) ON DELETE SET NULL,  -- which property a home loan is against
    is_under_penalty_period     BOOLEAN NOT NULL DEFAULT false,   -- prepayment engine input (mapper hard-codes false today)
    penalty_months_remaining    SMALLINT NOT NULL DEFAULT 0 CHECK (penalty_months_remaining >= 0),
    display_order               SMALLINT NOT NULL DEFAULT 1,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    row_version                 INTEGER NOT NULL DEFAULT 1,
    CHECK (property_id IS NULL OR loan_type = 'home')
);
CREATE INDEX loans_client_idx ON loans (client_id);
CREATE TRIGGER loans_touch BEFORE UPDATE ON loans FOR EACH ROW EXECUTE FUNCTION touch_row();

-- =============================================================================
-- Goals
-- =============================================================================

CREATE TABLE financial_goals (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id               UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    goal_type               TEXT NOT NULL CONSTRAINT financial_goals_goal_type_check
                            CHECK (goal_type IN ('home_purchase', 'real_estate', 'car', 'vacation', 'marriage', 'other')),
    child_id                UUID REFERENCES children(id) ON DELETE CASCADE,  -- whose marriage; set only for goal_type 'marriage'
    goal_name               TEXT NOT NULL,      -- fixed label for typed goals; AT: other_goal_name for 'other'
    capital_required_today  money_inr NOT NULL CHECK (capital_required_today > 0),
                            -- AT: capital_required_for_home_purchase | capital_required_real_estate |
                            --     capital_required_car | capital_required_vaccation | capital_required_other_goal
    target_year             calendar_year NOT NULL,
                            -- AT: target_year_home_purchase | target_year_real_estate | target_year_car |
                            --     target_year_vaccation | target_year_other_goal
    recurrence              TEXT CHECK (recurrence IN ('once', 'annual', 'every_n_years')),  -- AT: frequency? (to confirm)
    is_selected             BOOLEAN NOT NULL DEFAULT true,  -- AT: other_financial_goals (multi-select)
    priority_order          SMALLINT,           -- last advisor-chosen order (plan 0012 HITL), optional
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    row_version             INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT financial_goals_marriage_child CHECK ((goal_type = 'marriage') = (child_id IS NOT NULL)),
    CHECK (lower(trim(goal_name)) <> 'retirement')   -- mirrors financial_goals.py rule
);
CREATE INDEX financial_goals_client_idx ON financial_goals (client_id);
CREATE UNIQUE INDEX financial_goals_one_marriage_idx ON financial_goals (child_id);
CREATE UNIQUE INDEX financial_goals_dedupe_idx
    ON financial_goals (client_id, lower(trim(goal_name)), target_year, capital_required_today);
CREATE TRIGGER financial_goals_touch BEFORE UPDATE ON financial_goals FOR EACH ROW EXECUTE FUNCTION touch_row();

-- =============================================================================
-- Insurance
-- =============================================================================

-- Term/life cover, health cover, LIC traditional plans and ULIPs.
CREATE TABLE insurance_policies (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id               UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    owner                   holding_owner NOT NULL DEFAULT 'self',
    category                TEXT NOT NULL CHECK (category IN ('term_life', 'health', 'traditional', 'ulip')),
    provided_by             TEXT CHECK (provided_by IN ('employer', 'self')),  -- health only (medical_insurance_employer_* vs _self_*)
    insurer_name            TEXT,           -- AT: life_Insurance_company_name | medical_insurance_{employer,self}_name
    policy_name             TEXT,           -- AT: lic_policy_N_name | ulip_policy_N_name
    cover_amount            money_inr,      -- AT: life_insurance_coverage_value | medical_insurance_{employer,self}_coverage_value
    annual_premium          money_inr,      -- AT: lic_policy_N_premium / _premium_amount | ulip_policy_N_premium
    premium_payment_term    SMALLINT,       -- AT: lic_policy_N_ppt | ulip_policy_N_ppt (years)
    policy_term             SMALLINT,       -- AT: lic_policy_N_policy_period | ulip_policy_N_term (years)
    commencement_year       calendar_year,  -- AT: lic_policy_N_commencement_date / ulip_policy_N_commenecement_date (often only a year, e.g. "2022")
    commencement_date       DATE,           -- set when the full date is known
    maturity_value          money_inr,      -- AT: lic_policy_N_maturity_value | ulip_policy_N_maturity_value
    maturity_year           calendar_year,  -- AT: ulip_policy_N_maturity_year
    linked_goal_id          UUID REFERENCES financial_goals(id) ON DELETE SET NULL,
    linked_goal_label       TEXT,           -- AT: *_linked_goal_name, kept as text until matched to a goal
    display_order           SMALLINT NOT NULL DEFAULT 1,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    row_version             INTEGER NOT NULL DEFAULT 1,
    CHECK (provided_by IS NULL OR category = 'health'),
    CHECK (commencement_date IS NULL OR commencement_year IS NULL
           OR extract(year FROM commencement_date) = commencement_year)
);
CREATE INDEX insurance_policies_client_idx ON insurance_policies (client_id, category);
CREATE TRIGGER insurance_policies_touch BEFORE UPDATE ON insurance_policies FOR EACH ROW EXECUTE FUNCTION touch_row();

-- =============================================================================
-- Plan runs: frozen inputs and outputs of every "Make plan"
-- =============================================================================

CREATE TABLE plan_runs (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id           UUID NOT NULL REFERENCES clients(id),
    thread_id           TEXT UNIQUE,         -- LangGraph thread for interactive goal ordering
    status              TEXT NOT NULL CHECK (status IN ('running', 'awaiting_goal_order', 'completed', 'failed', 'cancelled')),
    input_snapshot      JSONB NOT NULL,      -- the mapped client_payload exactly as given to the workflow
    overrides           JSONB,               -- PlanOverrides (epf/ppf/nps/mf/rsu rates, annuity, retirement age)
    education_targets   JSONB,               -- per-child UG/PG target amounts for this run
    goal_order          JSONB,               -- advisor order submitted to /financial-plan/resume
    summary             JSONB,               -- workflow summary returned to the UI
    error_message       TEXT,
    requested_by        TEXT NOT NULL,       -- user id / email of the advisor
    started_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at         TIMESTAMPTZ
);
CREATE INDEX plan_runs_client_idx ON plan_runs (client_id, started_at DESC);

-- =============================================================================
-- Audit log: who changed what and when, for every client-data table
-- =============================================================================

CREATE TABLE audit_log (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    table_name  TEXT NOT NULL,
    row_pk      TEXT NOT NULL,
    action      TEXT NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
    changed_by  TEXT,                        -- set per request: SET LOCAL app.actor = '...'
    changed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    old_row     JSONB,
    new_row     JSONB
);
CREATE INDEX audit_log_row_idx ON audit_log (table_name, row_pk, changed_at DESC);

CREATE OR REPLACE FUNCTION write_audit() RETURNS trigger AS $$
DECLARE
    old_j JSONB := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
    new_j JSONB := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
BEGIN
    -- Never write the encrypted PAN into the log.
    old_j := old_j - 'pan_ciphertext' - 'pan_hmac';
    new_j := new_j - 'pan_ciphertext' - 'pan_hmac';
    INSERT INTO audit_log (table_name, row_pk, action, changed_by, old_row, new_row)
    VALUES (
        TG_TABLE_NAME,
        COALESCE(new_j, old_j) ->> COALESCE(TG_ARGV[0], 'id'),
        TG_OP,
        current_setting('app.actor', true),
        old_j,
        new_j
    );
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
    t RECORD;
BEGIN
    FOR t IN SELECT * FROM (VALUES
        ('clients', 'id'), ('client_cashflow', 'client_id'), ('spouses', 'client_id'),
        ('children', 'id'), ('child_education_plans', 'id'), ('child_savings_schemes', 'id'),
        ('market_holdings', 'id'), ('retirement_accounts', 'id'), ('fixed_income_holdings', 'id'),
        ('real_estate', 'id'), ('rsu_grants', 'id'), ('rsu_vestings', 'id'), ('loans', 'id'),
        ('financial_goals', 'id'), ('insurance_policies', 'id')
    ) AS v(tbl, pk)
    LOOP
        EXECUTE format(
            'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I '
            'FOR EACH ROW EXECUTE FUNCTION write_audit(%L)',
            t.tbl || '_audit', t.tbl, t.pk);
    END LOOP;
END;
$$;

-- =============================================================================
-- Browsing view: one row per client with headline numbers
-- =============================================================================

CREATE VIEW client_overview AS
SELECT
    c.client_code,
    concat_ws(' ', c.salutation, c.full_name)                                   AS client,
    c.date_of_birth,
    c.desired_retirement_age                                                    AS retire_at,
    s.full_name                                                                 AS spouse,
    cf.monthly_salary,
    cf.monthly_expenses_excl_emi                                                AS monthly_expenses,
    (SELECT count(*) FROM children k WHERE k.client_id = c.id)                  AS kids,
    (SELECT coalesce(sum(current_value), 0) FROM market_holdings m WHERE m.client_id = c.id)       AS market_assets,
    (SELECT coalesce(sum(current_value), 0) FROM retirement_accounts r WHERE r.client_id = c.id)   AS retirement_assets,
    (SELECT coalesce(sum(principal_amount), 0) FROM fixed_income_holdings f WHERE f.client_id = c.id) AS fixed_income,
    (SELECT coalesce(sum(current_value), 0) FROM real_estate e WHERE e.client_id = c.id)           AS real_estate,
    (SELECT coalesce(sum(outstanding_balance), 0) FROM loans l WHERE l.client_id = c.id)           AS loans_outstanding,
    (SELECT coalesce(sum(emi_amount), 0) FROM loans l WHERE l.client_id = c.id)                    AS monthly_emis,
    (SELECT count(*) FROM financial_goals g WHERE g.client_id = c.id)           AS goals,
    (SELECT count(*) FROM insurance_policies p WHERE p.client_id = c.id)        AS policies,
    c.extra <> '{}'::jsonb                                                      AS has_unmapped_fields,
    c.airtable_record_id,
    c.id                                                                        AS client_id
FROM clients c
LEFT JOIN spouses s          ON s.client_id = c.id
LEFT JOIN client_cashflow cf ON cf.client_id = c.id
WHERE c.deleted_at IS NULL;

-- =============================================================================
-- Airtable columns intentionally not stored (derived or unclear)
-- =============================================================================
--   is_kids, no_fd, is_bonds, no_home_loan, is_car_loan, is_personal_loan,
--   no_lic_policies, is_ulips, is_spouse_investment, "No of companies",
--   rsu_duration_N, Is_esop(s)          -> derived from row existence
--   other_financial_goals               -> financial_goals.is_selected
--   "No of Shares"                      -> appears to be rsu_2_no_shares_3; confirm
--   frequency, "NPS accumulated till date", "Contribution "
--                                       -> mapped tentatively above; confirm meaning
