/**
 * The intake form's behaviour, kept apart from its looks so it can be tested on its own:
 *  - `applyChange` is the one event: set an answer, then drop answers that the change made invalid
 *    (a PG course that no longer follows the new UG course, an "earmarked for" goal that was removed).
 *  - `collect` keeps only the answers to fields still on screen, typed for storage.
 *  - `toDocument` wraps them in the record that will be stored as JSONB.
 *  - `fieldsFromClientData` reads an existing client back into answers, to edit them in the form.
 */

import {
  GOAL_DISPLAY,
  GOAL_REPEAT,
  MAX_OTHER_GOALS,
  MAX_ULIPS,
  targetValue,
  LOAN_KINDS,
  MAX_LOANS,
  PROPERTY_KINDS,
  loanKeys,
  SECTIONS,
  derivedColumns,
  sectionFields,
  ssyKeys,
  str,
  visibleFields,
  yes,
  type Field,
  type Repeat,
  type IntakeMode,
  type Section,
  type Values,
} from "./schema";

export const INTAKE_SCHEMA_VERSION = 1;

export type IntakeDocument = {
  schema: "client-intake";
  version: number;
  status: "draft" | "submitted";
  source: IntakeMode;
  record_id: string | null;
  updated_at: string;
  /** Keyed by the Airtable column names, so `airtable_record_to_client_data(fields)` still applies. */
  fields: Record<string, string | number | string[]>;
};

const NUMERIC = new Set<Field["type"]>(["money", "percent", "number", "year"]);

export const isEmpty = (x: unknown) =>
  x == null || (typeof x === "string" && x.trim() === "") || (Array.isArray(x) && x.length === 0);

function offered(values: Values, mode: IntakeMode): Map<string, readonly string[]> {
  const m = new Map<string, readonly string[]>();
  for (const f of visibleFields(values, mode)) if (f.options) m.set(f.key, f.options);
  return m;
}

/**
 * After a change, drop answers the change made invalid: ones that were among their field's options
 * before and are not now. Values that were never offered (free text imported from Airtable, such as
 * an earmark or an old stream name) are left alone until something they depend on changes.
 */
export function settle(before: Values, after: Values, mode: IntakeMode): Values {
  let prev = before;
  let v = after;
  for (let pass = 0; pass < 8; pass++) {
    const was = offered(prev, mode);
    const now = offered(v, mode);
    const next: Values = { ...v };
    let changed = false;
    for (const [key, options] of now) {
      const cur = v[key];
      if (isEmpty(cur)) continue;
      const old = was.get(key);
      const lost = (o: string) => !!old?.includes(o) && !options.includes(o);
      if (Array.isArray(cur)) {
        const kept = cur.map(String).filter((o) => !lost(o));
        if (kept.length !== cur.length) {
          next[key] = kept;
          changed = true;
        }
      } else if (lost(String(cur))) {
        delete next[key];
        changed = true;
      }
    }
    if (!changed) return v;
    prev = v;
    v = next;
  }
  return v;
}

export function applyChange(values: Values, key: string, value: unknown, mode: IntakeMode): Values {
  const next = { ...values };
  if (isEmpty(value)) delete next[key];
  else next[key] = value;
  return settle(values, next, mode);
}

/** Append one item to a section's repeat list. */
export function addItem(values: Values, repeat: Repeat, mode: IntakeMode): Values {
  const n = Math.min(repeat.max, (Number(values[repeat.countKey]) || 0) + 1);
  return applyChange(values, repeat.countKey, String(n), mode);
}

/** Drop item n and move the later items up one place. */
export function removeItem(values: Values, repeat: Repeat, n: number, mode: IntakeMode): Values {
  const total = Number(values[repeat.countKey]) || 0;
  const next = { ...values };
  for (let i = n; i < total; i++) {
    const to = repeat.keys(i);
    const from = repeat.keys(i + 1);
    to.forEach((k, j) => {
      if (isEmpty(values[from[j]])) delete next[k];
      else next[k] = values[from[j]];
    });
  }
  for (const k of repeat.keys(total)) delete next[k];
  if (total - 1 > 0) next[repeat.countKey] = String(total - 1);
  else delete next[repeat.countKey];
  return settle(values, next, mode);
}

export function parseNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const s = str(raw).replace(/[,₹%\s]/g, "");
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Answers to the fields currently shown, numbers as numbers; hidden answers are left out. */
export function collect(values: Values, mode: IntakeMode): IntakeDocument["fields"] {
  const out: IntakeDocument["fields"] = {};
  for (const f of visibleFields(values, mode)) {
    if (f.toggle && yes(values[f.toggle.key])) out[f.toggle.key] = "Yes";
    const raw = values[f.key];
    if (isEmpty(raw)) continue;
    if (NUMERIC.has(f.type)) {
      const n = parseNumber(raw);
      if (n != null) out[f.key] = n;
    } else if (f.type === "multiselect") {
      out[f.key] = (raw as unknown[]).map(String);
    } else {
      out[f.key] = str(raw);
    }
  }
  for (const s of SECTIONS) {
    const n = s.repeat && Number(values[s.repeat.countKey]);
    if (s.repeat && n) out[s.repeat.countKey] = String(n); // how many added items, so they reload
  }
  return { ...out, ...derivedColumns(values) };
}

export function toDocument(
  values: Values,
  mode: IntakeMode,
  status: IntakeDocument["status"],
  recordId: string | null = null,
): IntakeDocument {
  return {
    schema: "client-intake",
    version: INTAKE_SCHEMA_VERSION,
    status,
    source: mode,
    record_id: recordId,
    updated_at: new Date().toISOString(),
    fields: collect(values, mode),
  };
}

// ── Validation ──────────────────────────────────────────────────────────────

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export function fieldError(f: Field, raw: unknown): string | null {
  if (isEmpty(raw)) return f.required ? "Required" : null;
  if (f.key === "PAN" && !PAN.test(str(raw).toUpperCase())) return "Ten characters, like ABCDE1234F";
  if (f.type === "date") {
    const s = str(raw);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) return "Not a date";
    if (/date of birth|dob/i.test(`${f.label} ${f.key}`) && Date.parse(s) > Date.now()) return "In the future";
  }
  if (NUMERIC.has(f.type)) {
    const n = parseNumber(raw);
    if (n == null) return "Numbers only";
    if (n < 0) return "Can't be negative";
    if (f.type === "year" && !Number.isInteger(n)) return "A year, like 2032";
    if (f.type === "percent" && n > 100) return "At most 100%";
    if (f.min != null && n < f.min) return `At least ${f.min}`;
    if (f.max != null && n > f.max) return `At most ${f.max.toLocaleString("en-IN")}`;
  }
  return null;
}

export function sectionErrors(section: Section, values: Values, mode: IntakeMode): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of sectionFields(section, values, mode)) {
    const e = fieldError(f, values[f.key]);
    if (e) errors[f.key] = e;
  }
  return errors;
}

export function firstInvalidSection(values: Values, mode: IntakeMode): number {
  return SECTIONS.findIndex((s) => Object.keys(sectionErrors(s, values, mode)).length > 0);
}

// ── Existing client → answers ───────────────────────────────────────────────

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const arr = (x: unknown): Obj[] => (Array.isArray(x) ? x.map(obj) : []);
const num = (x: unknown) => parseNumber(x) ?? 0;
const YN = (b: boolean) => (b ? "Yes" : "No");

/** Rates arrive as fractions (0.085); the form asks for percent (8.5). */
const pct = (x: unknown) => {
  const n = num(x);
  return n > 0 && n <= 1 ? String(Math.round(n * 1e6) / 1e4) : n ? String(n) : "";
};

/** ISO stays; Airtable's "M/D/YYYY" export becomes ISO; anything else is dropped. */
export function isoDate(x: unknown): string {
  const s = str(x);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : "";
}

/** Read the planner's client payload (main.py's output) back into form answers. */
export function fieldsFromClientData(payload: unknown): Values {
  const p = obj(payload);
  const cd = obj(p.client_data);
  const inv = obj(p.investment_details);
  const ret = obj(inv.retirement_investments);
  const spouse = obj(cd.spouse);
  const v: Values = {};
  const put = (k: string, x: unknown) => {
    const s = typeof x === "number" ? (x ? String(x) : "") : str(x);
    if (s) v[k] = s;
  };

  put("Name", cd.name === "Unknown" ? "" : cd.name);
  put("PAN", cd.pan);
  put("organization_name", cd.organization_name);
  put("dob", isoDate(cd.date_of_birth));
  put("desired_retirement_age", num(cd.retirement_age));
  v.marital_status = str(cd.spouse_name) ? "Married" : "Single";
  put("spouse_name", cd.spouse_name);
  put("spouse_dob", isoDate(cd.spouse_dob));

  // Children and their education, by Airtable slot.
  const kids = arr(cd.children);
  const edu = new Map(arr(p.education_planning).map((e) => [num(e.airtable_slot), e]));
  v.has_kids = YN(kids.length > 0);
  if (kids.length) v.is_kids = String(Math.min(3, Math.max(kids.length, ...kids.map((k) => num(k.airtable_slot)))));
  kids.forEach((k, i) => {
    const n = num(k.airtable_slot) || i + 1;
    const c = `child_${n}_`;
    put(`${c}name`, k.child_name);
    put(`${c}dob`, isoDate(k.child_dob));
    put(`${c}gender`, k.Gender);
    const ssy = arr(k.investments).find((x) => /SUKANYA/i.test(str(x.type)));
    if (ssy) {
      const keys = ssyKeys(n);
      v[`${c}has_ssy`] = "Yes";
      // Only a girl can have an SSY account; without this a blank gender would hide it, and a save drop it.
      if (!v[`${c}gender`]) v[`${c}gender`] = "Female";
      put(keys.balance, num(ssy.current_value));
      put(`${c}ssy_contribution`, num(ssy.annual_contribution));
      put(keys.opened, isoDate(ssy.commencement_date));
    }
    const e = obj(edu.get(n));
    put(`${c}graduation_destination`, e.graduation_destination);
    put(`${c}graduation_stream`, e.graduation_stream);
    put(`${c}course_duration_ug`, num(e.course_duration_ug));
    if (str(e.post_graduation_stream) || str(e.post_graduation_destination)) v[`${c}plan_pg`] = "Yes";
    put(`${c}post_graduation_destination`, e.post_graduation_destination);
    put(`${c}post_graduation_stream`, e.post_graduation_stream);
    put(`${c}course_duration_pg`, num(e.course_duration_pg));
  });

  const fs = obj(arr(inv.financial_summary)[0]);
  put("current_salary", num(fs.monthly_salary));
  put("other_income", num(fs["other_income(rental/interest/other)"]));
  put("current_monthly_expsenses", num(fs.monthly_expenses_excl_emis));
  put("current_annual_vaction_expenses", num(fs.annual_vacation_expenses));
  put("Vaccation_Frequency", fs.vacation_frequency);
  if (fs.vacation_recurring) v.vacation_recurring = "Yes";
  put("emergency_fund", num(fs.emergency_fund_maintained));
  put("lumpsum_kept_aside", num(fs.lump_sum_available));

  // Market investments; main.py adds the spouse's holdings in, so take them back out.
  const sMf = num(spouse.spouse_investment_mutual_fund_value);
  const sEq = num(spouse.spouse_investment_direct_equity_value);
  const sEsop = obj(spouse.esop);
  const mf = obj(arr(inv.mutual_funds)[0]);
  put("mutual_fund_current_value", Math.max(0, num(mf.current_value) - sMf));
  put("current_sip_going_on", num(mf.sip_amount));
  put("direct_equity_current_value", Math.max(0, num(obj(arr(inv.direct_equity)[0]).portfolio_value) - sEq));
  put("riet(s)_current_value", num(obj(arr(inv.reits)[0]).current_value));
  put("pms_aif_current_value", num(obj(arr(inv.pms_aif)[0]).current_value));

  const epf = obj(arr(ret.epf)[0]);
  put("pf_current_value", num(epf.current_value));
  put("pf_employer_monthly_contribution", num(epf.employee_employer_contribution_monthly));
  const ppf = obj(arr(ret.ppf)[0]);
  put("ppf_current_value", num(ppf.current_value));
  put("ppf_contribution", num(ppf.annual_contribution));
  const nps = arr(ret.nps)[0];
  const retKinds: string[] = [];
  if (num(epf.current_value) || num(epf.employee_employer_contribution_monthly)) retKinds.push("EPF");
  if (num(ppf.current_value) || num(ppf.annual_contribution)) retKinds.push("PPF");
  if (nps) retKinds.push("NPS");
  if (retKinds.length) v.retirement_kinds = retKinds;
  if (nps) {
    put("pension_scheme_current_value", num(nps.current_value));
    put("pension_scheme_contribution", num(nps.monthly_contribution));
  }

  const fds = arr(inv.fixed_deposits).filter((f) => f.name_of_bank !== "Spouse FD/Bond").slice(0, 3);
  v.has_fd = YN(fds.length > 0);
  if (fds.length) v.no_fd = String(fds.length);
  fds.forEach((f, i) => {
    const n = i + 1;
    put(`FD_${n}_bank_name`, /^Bank_\d$/.test(str(f.name_of_bank)) ? "" : f.name_of_bank);
    put(`FD_${n}_invested_amount`, num(f.principal_amount));
    put(`FD_${n}_rate_of_intrest`, pct(f.interest_rate));
    put(`FD_${n}_maturity_date`, isoDate(f.maturity_date));
  });

  const rsu = arr(inv.rsu).slice(0, 3);
  const esop = obj(arr(inv.esops)[0]);
  const vested = Math.max(0, num(esop.vested_esops_value) - num(sEsop.vested));
  const unvested = Math.max(0, num(esop.unvested_esops_value) - num(sEsop.unvested));
  const stockKinds: string[] = [];
  if (vested || unvested) stockKinds.push("ESOPs");
  if (rsu.length) stockKinds.push("RSUs");
  if (stockKinds.length) v.employer_stock = stockKinds;
  put("vested_esop(s)_value", vested);
  put("unvested_esop(s)_value", unvested);
  if (rsu.length) v["No of companies"] = String(rsu.length);
  rsu.forEach((r, idx) => {
    const i = idx + 1;
    const rows = arr(r.vesting_schedule).slice(0, 4);
    put(`rsu_company_${i}`, r.company_name);
    put(`rsu_ticker_${i}`, r.ticker);
    if (rows.length) v[`rsu_duration_${i}`] = String(rows.length);
    rows.forEach((row, jdx) => {
      const j = jdx + 1;
      put(`rsu_${i}_year_${j}`, str(row.year).slice(0, 4));
      put(`rsu_${i}_no_shares_${j}`, num(row.no_shares));
      put(`rsu_${i}_vesting_${j}`, num(row.vesting));
    });
  });

  const kinds: string[] = [];
  const byName: Record<string, (typeof PROPERTY_KINDS)[number]> = {
    "Self-occupied property": PROPERTY_KINDS[0],
    "Rental property": PROPERTY_KINDS[1],
    Land: PROPERTY_KINDS[2],
    "Other real estate": PROPERTY_KINDS[3],
  };
  for (const re of arr(inv.real_estate_investment)) {
    const kind = byName[str(re.property_name)];
    if (!kind || !num(re.current_value)) continue;
    kinds.push(kind.label);
    put(kind.key, num(re.current_value));
  }
  if (kinds.length) v.property_kinds = kinds;

  const fd = obj(spouse.fd_bond);
  const pf = obj(spouse.provident_fund);
  const spouseAny = sMf || sEq || num(sEsop.vested) || num(sEsop.unvested) || num(pf.current_value) || num(fd.invested_amount);
  if (v.marital_status === "Married") v.is_spouse_investment = YN(!!spouseAny);
  put("spouse_investment_mutual_fund_value", sMf);
  put("spouse_investment_direct_equity_value", sEq);
  put("spouse_investment_vestd_esop", num(sEsop.vested));
  put("spouse_investment_unvested_esop", num(sEsop.unvested));
  put("spouse_investment_pf_current_value", num(pf.current_value));
  put("spouse_investment_pf_contribution", num(pf.monthly_contribution));
  put("spouse_investment_fd_bond_invested_amount", num(fd.invested_amount));
  put("spouse_investment_fd_bond_rate_intrest", pct(fd.interest_rate));
  put("spouse_investment_fd_bond_maturity_date", isoDate(fd.maturity_date));

  const loans = arr(p.liabilities);
  for (const { kind, has, count: countKey } of LOAN_KINDS) {
    const mine = loans.filter((l) => new RegExp(kind, "i").test(str(l.type))).slice(0, MAX_LOANS);
    v[has] = YN(mine.length > 0);
    if (mine.length) v[countKey] = String(mine.length);
    mine.forEach((l, i) => {
      const k = loanKeys(kind, i + 1);
      put(k.balance, num(l.outstanding_balance));
      put(k.emi, num(l.emi_amount));
      put(k.rate, pct(l.interest_rate));
    });
  }

  // A child's marriage is asked with the child; every other goal is in the added list.
  const goals: Record<string, any>[] = [];
  for (const g of arr(p.financial_goals)) {
    const child = num(g.child_slot);
    if (!child) {
      goals.push(g);
      continue;
    }
    v[`child_${child}_plan_marriage`] = "Yes";
    put(`child_${child}_marriage_target_amount`, num(g.capital_required_today));
    put(`child_${child}_marriage_target_year`, num(g.target_year));
  }
  // The API refuses to save a client with more goals than the form can show.
  goals.slice(0, MAX_OTHER_GOALS).forEach((g, i) => {
    const n = i + 1;
    put(`goal_${n}_name`, GOAL_DISPLAY[str(g.goal_name)] ?? g.goal_name);
    put(`goal_${n}_amount`, targetValue(num(g.capital_required_today), num(g.target_year)));
    put(`goal_${n}_year`, num(g.target_year));
  });
  if (goals.length) v[GOAL_REPEAT.countKey] = String(Math.min(goals.length, MAX_OTHER_GOALS));

  const life = arr(p.life_insurance)[0];
  v.has_life_cover = YN(!!life);
  if (life) {
    put("life_Insurance_company_name", life.company_name);
    put("life_insurance_coverage_value", num(life.coverage_value));
  }
  for (const m of arr(p.medical_insurance)) {
    const slot = /employer/i.test(str(m.policy_type)) ? "employer" : "self";
    put(`medical_insurance_${slot}_name`, m.company_name);
    put(`medical_insurance_${slot}_coverage_value`, num(m.coverage_value));
  }

  const lic = arr(inv.lic_policies).slice(0, 3);
  v.has_lic = YN(lic.length > 0);
  if (lic.length) v.no_lic_policies = String(lic.length);
  lic.forEach((x, i) => {
    const n = i + 1;
    const c = `lic_policy_${n}_`;
    put(`${c}name`, x.policy_name);
    put(`${c}commencement_date`, str(x.commencement_date).slice(0, 4));
    put(n === 1 ? `${c}premium` : `${c}premium_amount`, num(x.annual_premium));
    put(`${c}ppt`, num(x.premium_payment_term));
    put(`${c}policy_period`, num(x.policy_period));
    put(`${c}maturity_value`, num(x.maturity_value));
    put(`${c}linked_goal_name`, x.linked_goal);
  });
  const ulips = arr(inv.ulips).slice(0, MAX_ULIPS);
  v.is_ulips = YN(ulips.length > 0);
  if (ulips.length) v.no_ulips = String(ulips.length);
  ulips.forEach((x, i) => {
    const n = i + 1;
    const c = `ulip_policy_${n}_`;
    put(`${c}name`, x.policy_name);
    put(n === 1 ? "ulip_policy_1_commenecement_date" : `${c}commencement_date`, str(x.commencement_date).slice(0, 4));
    put(`${c}premium`, num(x.annual_premium));
    put(`${c}ppt`, num(x.premium_payment_term));
    put(`${c}term`, num(x.policy_term));
    put(`${c}maturity_value`, num(x.maturity_value));
    put(`${c}maturity_year`, num(x.maturity_year));
    put(`${c}linked_goal_name`, x.linked_goal);
  });

  return v;
}

export { SECTIONS };

// ── Progress ────────────────────────────────────────────────────────────────

export type SectionProgress = { done: number; total: number; pct: number; missingRequired: number };

/**
 * How much of the profile is filled in, over the fields currently asked for. Answering "No" to a
 * loan removes its fields, so a finished profile reaches 100% whatever applies to the client.
 */
export function progress(values: Values, mode: IntakeMode): { pct: number; sections: SectionProgress[] } {
  let done = 0;
  let total = 0;
  const sections = SECTIONS.map((s) => {
    const fields = sectionFields(s, values, mode);
    const filled = fields.filter((f) => !isEmpty(values[f.key]) && !fieldError(f, values[f.key]));
    const missingRequired = fields.filter((f) => f.required && fieldError(f, values[f.key])).length;
    done += filled.length;
    total += fields.length;
    return {
      done: filled.length,
      total: fields.length,
      pct: fields.length ? Math.round((filled.length / fields.length) * 100) : 100,
      missingRequired,
    };
  });
  return { pct: total ? Math.round((done / total) * 100) : 0, sections };
}
