/**
 * Client intake form: the fields, and the rules that decide which fields show and what they offer.
 *
 * Every field key is the Airtable column name the planner already reads
 * (backend-airtable/main.py `airtable_record_to_client_data`), so a submitted form's `fields`
 * can go through that same mapper unchanged once it is stored in Postgres. Keys that only steer
 * the form (marital status, "has a home loan", counts) have no Airtable column; the mapper
 * ignores them.
 *
 * A section's fields are a pure function of the current answers: picking an option changes what
 * comes next (a daughter gets an SSY block, a B.Tech graduate gets M.Tech as a PG choice, each
 * picked goal asks for its amount and year, an RSU company asks for one row per vesting year).
 */

export type Values = Record<string, unknown>;

export type FieldType =
  | "text"
  | "money"
  | "percent"
  | "number"
  | "year"
  | "date"
  | "select"
  | "choice"
  | "multiselect";

export type Field = {
  key: string;
  label: string;
  type: FieldType;
  options?: readonly string[];
  required?: boolean;
  hint?: string;
  placeholder?: string;
  min?: number;
  max?: number;
  /** Sub-heading the field sits under inside its section, e.g. "Child 1". */
  group?: string;
  /** Span both columns. */
  wide?: boolean;
  /** Uppercase as typed (PAN, tickers). */
  upper?: boolean;
  /** Lay the group out in three columns (rows of related numbers). */
  cols?: 3;
  /** Only on the advisor's form, never on the link sent to a client. */
  advisorOnly?: boolean;
};

export type Section = {
  id: string;
  title: string;
  /** One short line under the title. */
  lead: string;
  fields: (v: Values) => Field[];
};

export const YES_NO = ["Yes", "No"] as const;
const COUNT = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

export const MAX_CHILDREN = 3;
export const MAX_FDS = 3;
export const MAX_HOME_LOANS = 2;
export const MAX_LIC = 3;
export const MAX_ULIPS = 2;
export const MAX_RSU_COMPANIES = 3;
export const MAX_OTHER_GOALS = 5;
/** Airtable has vesting columns for four years per company. */
export const MAX_RSU_YEARS = 4;

export const UG_DESTINATIONS = ["Domestic", "International"] as const;
/** Mirrors backend-airtable/education_fields.py UG_STREAMS. */
export const UG_STREAMS = ["B.Tech", "MBBS", "B.Com", "BBA", "Other"] as const;
/** Mirrors backend-airtable/education_fields.py PG_STREAMS. */
export const PG_STREAMS = ["M.Tech", "MBA", "MD", "Other"] as const;

/** Post-graduation courses that follow from each graduation stream. */
const PG_AFTER_UG: Record<string, readonly string[]> = {
  "B.Tech": ["M.Tech", "MBA", "Other"],
  MBBS: ["MD", "MBA", "Other"],
  "B.Com": ["MBA", "Other"],
  BBA: ["MBA", "Other"],
};

export function pgStreamsFor(ugStream: unknown): readonly string[] {
  return PG_AFTER_UG[String(ugStream ?? "")] ?? PG_STREAMS;
}

/** The goals the Airtable form offered; labels are what main.py's GOAL_COLUMN_MAP matches. */
export const GOALS = [
  { label: "Home purchase - Residential", amount: "capital_required_for_home_purchase", year: "target_year_home_purchase" },
  { label: "Real estate", amount: "capital_required_real_estate", year: "target_year_real_estate" },
  { label: "Car", amount: "capital_required_car", year: "target_year_car" },
  { label: "Vaccation", amount: "capital_required_vaccation", year: "target_year_vaccation" },
  { label: "Other goal", amount: "capital_required_other_goal", year: "target_year_other_goal" },
] as const;

/** The n-th custom goal's columns. Airtable has one, unnumbered; the API reads _2, _3... as well. */
export function otherGoalKeys(n: number) {
  const s = n === 1 ? "" : `_${n}`;
  return { name: `other_goal_name${s}`, amount: `capital_required_other_goal${s}`, year: `target_year_other_goal${s}` };
}

/** Shown to people; the stored value keeps Airtable's spelling. */
export const GOAL_DISPLAY: Record<string, string> = { Vaccation: "Vacation" };

export const PROPERTY_KINDS = [
  { label: "Home we live in", key: "self_occupied_property_value" },
  { label: "Rented-out property", key: "rental_property_value" },
  { label: "Land", key: "land_investments_current_value" },
  { label: "Other real estate", key: "other_real_estate_investments_current_value" },
] as const;

export const EQUITY_COMP = ["None", "ESOP(S)", "RSU(S)"] as const;

// ── Helpers over answers ────────────────────────────────────────────────────

export const str = (v: unknown) => (v == null ? "" : String(v).trim());
export const yes = (v: unknown) => str(v).toLowerCase() === "yes";
export const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String) : str(v) ? str(v).split(",").map((s) => s.trim()).filter(Boolean) : [];

function count(v: unknown, max: number): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0;
}

export const thisYear = () => new Date().getFullYear();

function ageOn(dob: unknown, year = thisYear()): number | null {
  const m = /^(\d{4})-\d{2}-\d{2}$/.exec(str(dob));
  return m ? year - Number(m[1]) : null;
}

/** Year the client retires, from their birth year and chosen retirement age. */
export function retirementYear(v: Values): number | null {
  const m = /^(\d{4})/.exec(str(v.dob));
  if (!m) return null;
  const age = Number(v.desired_retirement_age) || 60;
  return Number(m[1]) + age;
}

export function childName(v: Values, n: number): string {
  return str(v[`child_${n}_name`]) || `Child ${n}`;
}

/** `is_kids` holds the number of children in Airtable (1, 2, 3); `has_kids` only steers the form. */
export function childCount(v: Values): number {
  return yes(v.has_kids) ? count(v.is_kids, MAX_CHILDREN) : 0;
}

export function otherGoalCount(v: Values): number {
  return list(v.other_financial_goals).includes("Other goal") ? count(v.no_other_goals, MAX_OTHER_GOALS) : 0;
}

/** Airtable names child 1's SSY columns differently from children 2 and 3. */
export function ssyKeys(n: number) {
  return n === 1
    ? { balance: "child_1_ssy_current_amount", opened: "child_1_ssy_commencement_date" }
    : { balance: `child_${n}_ssy_current_value`, opened: `child_${n}_ssy_commenecement_date` };
}

/** Goals a policy can be earmarked for: retirement, each child's education, and the picked goals. */
export function linkableGoals(v: Values): string[] {
  const out = ["Retirement"];
  for (const n of range(childCount(v))) {
    const name = childName(v, n);
    if (str(v[`child_${n}_graduation_stream`])) out.push(`${name} graduation`);
    if (yes(v[`child_${n}_plan_pg`])) out.push(`${name} post graduation`);
    if (yes(v[`child_${n}_plan_marriage`])) out.push(`${name} Marriage`);
  }
  for (const g of list(v.other_financial_goals)) {
    if (g !== "Other goal") out.push(GOAL_DISPLAY[g] ?? g);
  }
  for (const n of range(otherGoalCount(v))) out.push(str(v[otherGoalKeys(n).name]) || `Other goal ${n}`);
  return out;
}

// ── Sections ────────────────────────────────────────────────────────────────

const personal: Section = {
  id: "personal",
  title: "About you",
  lead: "The person we are planning for.",
  fields: (v) => {
    const f: Field[] = [
      { key: "Name", label: "Full name", type: "text", required: true, wide: true },
      { key: "dob", label: "Date of birth", type: "date", required: true },
      { key: "PAN", label: "PAN", type: "text", upper: true, placeholder: "ABCDE1234F" },
      { key: "organization_name", label: "Employer", type: "text" },
      {
        key: "desired_retirement_age",
        label: "Retire at age",
        type: "number",
        min: Math.max(40, (ageOn(v.dob) ?? 0) + 1),
        max: 75,
        placeholder: "60",
        hint: retirementYear(v) ? `That is ${retirementYear(v)}.` : undefined,
      },
      { key: "marital_status", label: "Marital status", type: "choice", options: ["Married", "Single"], required: true },
      { key: "Relationship Manager Name", label: "Relationship manager", type: "text", advisorOnly: true },
    ];
    if (v.marital_status === "Married") {
      f.push(
        { key: "spouse_name", label: "Spouse's name", type: "text", required: true, group: "Spouse" },
        { key: "spouse_dob", label: "Spouse's date of birth", type: "date", group: "Spouse" },
      );
    }
    return f;
  },
};

function childFields(v: Values, n: number): Field[] {
  const p = `child_${n}_`;
  const group = childName(v, n);
  const f: Field[] = [
    { key: `${p}name`, label: "Name", type: "text", required: true, group },
    { key: `${p}dob`, label: "Date of birth", type: "date", required: true, group },
    { key: `${p}gender`, label: "Gender", type: "choice", options: ["Female", "Male"], required: true, group },
  ];

  if (v[`${p}gender`] === "Female") {
    f.push({ key: `${p}has_ssy`, label: "Sukanya Samriddhi account?", type: "choice", options: YES_NO, group });
    if (yes(v[`${p}has_ssy`])) {
      const ssy = ssyKeys(n);
      f.push(
        { key: ssy.balance, label: "SSY balance today", type: "money", group },
        { key: `${p}ssy_contribution`, label: "SSY yearly deposit", type: "money", max: 150000, hint: "Up to ₹1.5 lakh a year.", group },
        { key: ssy.opened, label: "SSY opened on", type: "date", group },
      );
    }
  }

  const age = ageOn(v[`${p}dob`]);
  if (age != null && age >= 22) return f; // past college age: no education plan to ask about

  f.push(
    { key: `${p}graduation_destination`, label: "Graduation in", type: "choice", options: UG_DESTINATIONS, group },
    { key: `${p}graduation_stream`, label: "Graduation course", type: "select", options: UG_STREAMS, group },
  );
  if (v[`${p}graduation_stream`] === "Other") {
    f.push({ key: `${p}course_duration_ug`, label: "Course length (years)", type: "number", min: 1, max: 7, group });
  }
  f.push({ key: `${p}plan_pg`, label: "Plan for post graduation?", type: "choice", options: YES_NO, group });
  if (yes(v[`${p}plan_pg`])) {
    f.push(
      { key: `${p}post_graduation_destination`, label: "Post graduation in", type: "choice", options: UG_DESTINATIONS, group },
      { key: `${p}post_graduation_stream`, label: "Post graduation course", type: "select", options: pgStreamsFor(v[`${p}graduation_stream`]), group },
    );
    if (v[`${p}post_graduation_stream`] === "Other") {
      f.push({ key: `${p}course_duration_pg`, label: "Course length (years)", type: "number", min: 1, max: 5, group });
    }
  }
  return f;
}

const children: Section = {
  id: "children",
  title: "Children",
  lead: "Their education is planned as a goal of its own.",
  fields: (v) => {
    const f: Field[] = [{ key: "has_kids", label: "Do you have children?", type: "choice", options: YES_NO, required: true }];
    if (yes(v.has_kids)) {
      f.push({ key: "is_kids", label: "How many?", type: "choice", options: COUNT(MAX_CHILDREN), required: true });
      for (const n of range(childCount(v))) f.push(...childFields(v, n));
    }
    return f;
  },
};

const cashflow: Section = {
  id: "cashflow",
  title: "Income and spending",
  lead: "Monthly figures unless the label says otherwise.",
  fields: () => [
    { key: "current_salary", label: "Take-home salary", type: "money", required: true },
    { key: "other_income", label: "Other income", type: "money", hint: "Rent, interest and the like." },
    { key: "current_monthly_expsenses", label: "Household expenses", type: "money", required: true, hint: "Leave out loan EMIs." },
    { key: "miscellaneous_expenses", label: "Children's school and other costs", type: "money" },
    { key: "current_annual_vaction_expenses", label: "Holidays, per year", type: "money" },
    { key: "emergency_fund", label: "Emergency fund kept aside", type: "money" },
    { key: "lumpsum_kept_aside", label: "Other cash available to invest", type: "money" },
  ],
};

function rsuFields(v: Values): Field[] {
  const f: Field[] = [
    { key: "No of companies", label: "Companies granting RSUs", type: "choice", options: COUNT(MAX_RSU_COMPANIES), required: true, group: "RSUs" },
  ];
  for (const i of range(count(v["No of companies"], MAX_RSU_COMPANIES))) {
    const group = str(v[`rsu_company_${i}`]) || `RSU company ${i}`;
    f.push(
      { key: `rsu_company_${i}`, label: "Company", type: "text", required: true, group },
      { key: `rsu_ticker_${i}`, label: "Stock ticker", type: "text", upper: true, placeholder: "MSFT", group },
      { key: `rsu_duration_${i}`, label: "Years still vesting", type: "select", options: COUNT(MAX_RSU_YEARS), required: true, group },
    );
    const vesting = `${group} · vesting`;
    for (const j of range(count(v[`rsu_duration_${i}`], MAX_RSU_YEARS))) {
      f.push(
        { key: `rsu_${i}_year_${j}`, label: `Year ${j}`, type: "year", min: thisYear(), max: thisYear() + 15, group: vesting, cols: 3 },
        { key: `rsu_${i}_no_shares_${j}`, label: "Shares", type: "number", min: 0, group: vesting, cols: 3 },
        { key: `rsu_${i}_vesting_${j}`, label: "% of grant", type: "percent", group: vesting, cols: 3 },
      );
    }
  }
  return f;
}

const investments: Section = {
  id: "investments",
  title: "Savings and investments",
  lead: "Today's value of what you hold.",
  fields: (v) => {
    const f: Field[] = [
      { key: "mutual_fund_current_value", label: "Mutual funds", type: "money", group: "Market" },
      { key: "current_sip_going_on", label: "SIPs running, per month", type: "money", group: "Market" },
      { key: "direct_equity_current_value", label: "Shares held directly", type: "money", group: "Market" },
      { key: "riet(s)_current_value", label: "REITs", type: "money", group: "Market" },
      { key: "pms_aif_current_value", label: "PMS / AIF", type: "money", group: "Market" },

      { key: "pf_current_value", label: "EPF balance", type: "money", group: "Retirement" },
      { key: "pf_employer_monthly_contribution", label: "EPF going in, per month", type: "money", hint: "Yours and your employer's.", group: "Retirement" },
      { key: "ppf_current_value", label: "PPF balance", type: "money", group: "Retirement" },
      { key: "ppf_contribution", label: "PPF deposit, per year", type: "money", max: 150000, group: "Retirement" },
      { key: "pension_scheme_name", label: "Pension scheme", type: "choice", options: ["NPS", "None"], group: "Retirement" },
    ];
    if (v.pension_scheme_name === "NPS") {
      f.push(
        { key: "pension_scheme_current_value", label: "NPS balance", type: "money", group: "Retirement" },
        { key: "pension_scheme_contribution", label: "NPS going in, per month", type: "money", group: "Retirement" },
        { key: "pension_scheme_maturity_date", label: "NPS matures in", type: "year", min: thisYear(), max: thisYear() + 45, placeholder: retirementYear(v) ? String(retirementYear(v)) : undefined, group: "Retirement" },
      );
    }

    f.push({ key: "has_fd", label: "Fixed deposits?", type: "choice", options: YES_NO, group: "Fixed deposits" });
    if (yes(v.has_fd)) {
      f.push({ key: "no_fd", label: "How many?", type: "choice", options: COUNT(MAX_FDS), required: true, group: "Fixed deposits" });
      for (const n of range(count(v.no_fd, MAX_FDS))) {
        const group = str(v[`FD_${n}_bank_name`]) ? `FD · ${str(v[`FD_${n}_bank_name`])}` : `Fixed deposit ${n}`;
        f.push(
          { key: `FD_${n}_bank_name`, label: "Bank", type: "text", required: true, group },
          { key: `FD_${n}_invested_amount`, label: "Amount", type: "money", required: true, group },
          { key: `FD_${n}_rate_of_intrest`, label: "Interest rate", type: "percent", group },
          { key: `FD_${n}_maturity_date`, label: "Matures on", type: "date", group },
        );
      }
    }
    f.push({ key: "is_bonds", label: "Bonds?", type: "choice", options: YES_NO, group: "Bonds" });
    if (yes(v.is_bonds)) {
      f.push(
        { key: "bond_name", label: "Bond", type: "text", group: "Bonds" },
        { key: "bond_invested_amount", label: "Amount", type: "money", required: true, group: "Bonds" },
        { key: "bond_rate_interest", label: "Interest rate", type: "percent", group: "Bonds" },
        { key: "bond_tenure", label: "Tenure (years)", type: "number", min: 1, max: 40, group: "Bonds" },
      );
    }

    f.push({ key: "Is_esop(s)", label: "Stock from your employer", type: "choice", options: EQUITY_COMP, group: "Employer stock" });
    if (v["Is_esop(s)"] === "ESOP(S)") {
      f.push(
        { key: "vested_esop(s)_value", label: "Vested ESOPs, value today", type: "money", group: "Employer stock" },
        { key: "unvested_esop(s)_value", label: "Unvested ESOPs, value today", type: "money", group: "Employer stock" },
      );
    }
    if (v["Is_esop(s)"] === "RSU(S)") f.push(...rsuFields(v));

    f.push({ key: "property_kinds", label: "Property you own", type: "multiselect", options: PROPERTY_KINDS.map((p) => p.label), wide: true, group: "Property" });
    const picked = list(v.property_kinds);
    for (const p of PROPERTY_KINDS) {
      if (picked.includes(p.label)) f.push({ key: p.key, label: `${p.label}, value today`, type: "money", required: true, group: "Property" });
    }

    if (v.marital_status === "Married") {
      const group = `${str(v.spouse_name) || "Spouse"}'s investments`;
      f.push({ key: "is_spouse_investment", label: "Investments in your spouse's name?", type: "choice", options: YES_NO, group });
    }
    if (v.marital_status === "Married" && yes(v.is_spouse_investment)) {
      const group = `${str(v.spouse_name) || "Spouse"}'s investments`;
      f.push(
        { key: "spouse_investment_mutual_fund_value", label: "Mutual funds", type: "money", group },
        { key: "spouse_investment_direct_equity_value", label: "Shares", type: "money", group },
        { key: "spouse_investment_pf_current_value", label: "EPF balance", type: "money", group },
        { key: "spouse_investment_pf_contribution", label: "EPF going in, per month", type: "money", group },
        { key: "spouse_investment_vestd_esop", label: "Vested ESOPs", type: "money", group },
        { key: "spouse_investment_unvested_esop", label: "Unvested ESOPs", type: "money", group },
        { key: "spouse_investment_fd_bond_invested_amount", label: "FDs and bonds", type: "money", group },
      );
      if (Number(v.spouse_investment_fd_bond_invested_amount) > 0) {
        f.push(
          { key: "spouse_investment_fd_bond_rate_intrest", label: "FD / bond rate", type: "percent", group },
          { key: "spouse_investment_fd_bond_maturity_date", label: "FD / bond matures on", type: "date", group },
        );
      }
    }
    return f;
  },
};

function loanFields(group: string, keys: { emi: string; balance: string; rate: string }): Field[] {
  return [
    { key: keys.balance, label: "Outstanding", type: "money", required: true, group },
    { key: keys.emi, label: "EMI", type: "money", required: true, group },
    { key: keys.rate, label: "Interest rate", type: "percent", required: true, group },
  ];
}

const loans: Section = {
  id: "loans",
  title: "Loans",
  lead: "What is still owed.",
  fields: (v) => {
    const f: Field[] = [{ key: "has_home_loan", label: "Home loan?", type: "choice", options: YES_NO, required: true }];
    if (yes(v.has_home_loan)) {
      f.push({ key: "no_home_loan", label: "How many?", type: "choice", options: COUNT(MAX_HOME_LOANS), required: true });
      for (const n of range(count(v.no_home_loan, MAX_HOME_LOANS))) {
        f.push(
          ...loanFields(count(v.no_home_loan, MAX_HOME_LOANS) > 1 ? `Home loan ${n}` : "Home loan", {
            emi: `home_loan_${n}_emi`,
            balance: `home_loan_${n}_outstanding_amount`,
            rate: `home_loan_${n}_rate_of_intrest`,
          }),
        );
      }
    }
    f.push({ key: "is_car_loan", label: "Car loan?", type: "choice", options: YES_NO, required: true });
    if (yes(v.is_car_loan)) {
      f.push(...loanFields("Car loan", { emi: "car_loan_emi", balance: "car_loan_outstanding_amount", rate: "car_loan_rate_intrest" }));
    }
    f.push({ key: "is_personal_loan", label: "Personal loan?", type: "choice", options: YES_NO, required: true });
    if (yes(v.is_personal_loan)) {
      f.push(
        ...loanFields("Personal loan", {
          emi: "personal_loan_emi",
          balance: "personal_loan_oustanding_amount",
          rate: "personal_loan_rate_intrest",
        }),
      );
    }
    return f;
  },
};

/** Each child's marriage. It can fall after the client retires, so it is not capped at that year. */
function marriageFields(v: Values, n: number): Field[] {
  const p = `child_${n}_`;
  const name = childName(v, n);
  const group = `${name}'s marriage`;
  const f: Field[] = [
    { key: `${p}plan_marriage`, label: "Plan for this?", type: "choice", options: YES_NO, wide: true, group },
  ];
  if (yes(v[`${p}plan_marriage`])) {
    const legalAge = v[`${p}gender`] === "Female" ? 18 : 21;
    const born = Number(/^(\d{4})-/.exec(str(v[`${p}dob`]))?.[1]) || null;
    const from = born ? born + legalAge : 0;
    f.push(
      { key: `${p}marriage_cost`, label: "Cost in today's money", type: "money", required: true, group },
      {
        key: `${p}marriage_year`,
        label: "Target year",
        type: "year",
        required: true,
        min: Math.max(thisYear() + 1, from),
        max: thisYear() + 50,
        hint: from > thisYear() ? `${name} turns ${legalAge} in ${from}.` : undefined,
        group,
      },
    );
  }
  return f;
}

const goals: Section = {
  id: "goals",
  title: "Goals",
  lead: "Retirement and your children's education are planned already. Anything else?",
  fields: (v) => {
    const f: Field[] = range(childCount(v)).flatMap((n) => marriageFields(v, n));
    f.push(
      {
        key: "other_financial_goals",
        label: "Other goals",
        type: "multiselect",
        options: GOALS.map((g) => g.label),
        wide: true,
      },
    );
    const picked = list(v.other_financial_goals);
    const last = retirementYear(v);
    for (const g of GOALS) {
      if (!picked.includes(g.label)) continue;
      const costAndYear = (keys: { amount: string; year: string }, group: string, by = last): Field[] => [
        { key: keys.amount, label: "Cost in today's money", type: "money", required: true, group },
        {
          key: keys.year,
          label: "Target year",
          type: "year",
          required: true,
          min: thisYear() + 1,
          max: by ?? thisYear() + 40,
          hint: by ? `By ${by}, when you retire.` : undefined,
          group,
        },
      ];
      if (g.label !== "Other goal") {
        f.push(...costAndYear(g, GOAL_DISPLAY[g.label] ?? g.label));
        continue;
      }
      f.push({ key: "no_other_goals", label: "How many other goals?", type: "choice", options: COUNT(MAX_OTHER_GOALS), required: true, group: "Other goals" });
      for (const n of range(otherGoalCount(v))) {
        const keys = otherGoalKeys(n);
        const group = str(v[keys.name]) || `Other goal ${n}`;
        f.push({ key: keys.name, label: "What is it?", type: "text", required: true, wide: true, group }, ...costAndYear(keys, group, null)); // may follow retirement, e.g. travel
      }
    }
    return f;
  },
};

function policyFields(v: Values, kind: "lic" | "ulip", n: number): Field[] {
  const goalsToLink = linkableGoals(v);
  if (kind === "lic") {
    const p = `lic_policy_${n}_`;
    const group = str(v[`${p}name`]) || `Endowment policy ${n}`;
    return [
      { key: `${p}name`, label: "Policy", type: "text", required: true, group },
      { key: `${p}commencement_date`, label: "Started in", type: "year", min: 1980, max: thisYear(), group },
      { key: n === 1 ? `${p}premium` : `${p}premium_amount`, label: "Premium, per year", type: "money", required: true, group },
      { key: `${p}ppt`, label: "Years of premium", type: "number", min: 1, max: 40, group },
      { key: `${p}policy_period`, label: "Policy term (years)", type: "number", min: 1, max: 50, group },
      { key: `${p}maturity_value`, label: "Maturity value", type: "money", group },
      { key: `${p}linked_goal_name`, label: "Earmarked for", type: "select", options: goalsToLink, group },
    ];
  }
  const p = `ulip_policy_${n}_`;
  const group = str(v[`${p}name`]) || `ULIP ${n}`;
  return [
    { key: `${p}name`, label: "Policy", type: "text", required: true, group },
    // Airtable spells ULIP 1's column "commenecement" and ULIP 2's "commencement".
    { key: n === 1 ? "ulip_policy_1_commenecement_date" : `${p}commencement_date`, label: "Started in", type: "year", min: 1980, max: thisYear(), group },
    { key: `${p}premium`, label: "Premium, per year", type: "money", required: true, group },
    { key: `${p}ppt`, label: "Years of premium", type: "number", min: 1, max: 40, group },
    { key: `${p}term`, label: "Policy term (years)", type: "number", min: 1, max: 50, group },
    { key: `${p}maturity_value`, label: "Expected maturity value", type: "money", group },
    { key: `${p}maturity_year`, label: "Matures in", type: "year", min: thisYear(), max: thisYear() + 50, group },
    { key: `${p}linked_goal_name`, label: "Earmarked for", type: "select", options: goalsToLink, group },
  ];
}

const insurance: Section = {
  id: "insurance",
  title: "Insurance and policies",
  lead: "Cover you hold today.",
  fields: (v) => {
    const f: Field[] = [{ key: "has_life_cover", label: "Term life cover?", type: "choice", options: YES_NO, required: true, group: "Life cover" }];
    if (yes(v.has_life_cover)) {
      f.push(
        { key: "life_Insurance_company_name", label: "Insurer", type: "text", group: "Life cover" },
        { key: "life_insurance_coverage_value", label: "Sum assured", type: "money", required: true, group: "Life cover" },
      );
    }
    f.push(
      { key: "medical_insurance_employer_name", label: "Employer's health cover: insurer", type: "text", group: "Health cover" },
      { key: "medical_insurance_employer_coverage_value", label: "Employer's health cover", type: "money", group: "Health cover" },
      { key: "medical_insurance_self_name", label: "Your own health cover: insurer", type: "text", group: "Health cover" },
      { key: "medical_insurance_self_coverage_value", label: "Your own health cover", type: "money", group: "Health cover" },
      { key: "has_lic", label: "Endowment or LIC policies?", type: "choice", options: YES_NO, required: true, group: "Endowment policies" },
    );
    if (yes(v.has_lic)) {
      f.push({ key: "no_lic_policies", label: "How many?", type: "choice", options: COUNT(MAX_LIC), required: true, group: "Endowment policies" });
      for (const n of range(count(v.no_lic_policies, MAX_LIC))) f.push(...policyFields(v, "lic", n));
    }
    f.push({ key: "is_ulips", label: "ULIPs?", type: "choice", options: YES_NO, required: true, group: "ULIPs" });
    if (yes(v.is_ulips)) {
      f.push({ key: "no_ulips", label: "How many?", type: "choice", options: COUNT(MAX_ULIPS), required: true, group: "ULIPs" });
      for (const n of range(count(v.no_ulips, MAX_ULIPS))) f.push(...policyFields(v, "ulip", n));
    }
    return f;
  },
};

export const SECTIONS: readonly Section[] = [personal, children, cashflow, investments, loans, goals, insurance];

export type IntakeMode = "advisor" | "client";

export function sectionFields(section: Section, v: Values, mode: IntakeMode): Field[] {
  const f = section.fields(v);
  return mode === "advisor" ? f : f.filter((x) => !x.advisorOnly);
}

export function visibleFields(v: Values, mode: IntakeMode): Field[] {
  return SECTIONS.flatMap((s) => sectionFields(s, v, mode));
}
