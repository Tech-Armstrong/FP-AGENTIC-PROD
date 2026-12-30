-- Plan 0020: marriage goals linked to a child. For databases created from an earlier
-- schema.sql; new databases get this from schema.sql. Safe to run more than once.
BEGIN;

ALTER TABLE financial_goals ADD COLUMN IF NOT EXISTS child_id UUID REFERENCES children(id) ON DELETE CASCADE;

ALTER TABLE financial_goals DROP CONSTRAINT IF EXISTS financial_goals_goal_type_check;
ALTER TABLE financial_goals ADD CONSTRAINT financial_goals_goal_type_check
    CHECK (goal_type IN ('home_purchase', 'real_estate', 'car', 'vacation', 'marriage', 'other'));

ALTER TABLE financial_goals DROP CONSTRAINT IF EXISTS financial_goals_marriage_child;
ALTER TABLE financial_goals ADD CONSTRAINT financial_goals_marriage_child
    CHECK ((goal_type = 'marriage') = (child_id IS NOT NULL));

CREATE UNIQUE INDEX IF NOT EXISTS financial_goals_one_marriage_idx ON financial_goals (child_id);

COMMIT;
