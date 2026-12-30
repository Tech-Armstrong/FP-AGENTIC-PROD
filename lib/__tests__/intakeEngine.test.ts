import { describe, expect, it } from "vitest";
import { applyChange, collect, progress, fieldError, fieldsFromClientData, isoDate, toDocument } from "../intake/engine";
import { visibleFields, type Values } from "../intake/schema";

const keys = (v: Values, mode: "advisor" | "client" = "advisor") => visibleFields(v, mode).map((f) => f.key);
const set = (v: Values, pairs: Record<string, unknown>) =>
  Object.entries(pairs).reduce((acc, [k, x]) => applyChange(acc, k, x, "advisor"), v);

describe("intake form rules", () => {
  it("shows one block per child and an SSY block only for a daughter", () => {
    let v = set({}, { has_kids: "Yes", is_kids: "2", child_1_gender: "Female", child_2_gender: "Male" });
    expect(keys(v)).toContain("child_2_name");
    expect(keys(v)).not.toContain("child_3_name");
    v = set(v, { child_1_has_ssy: "Yes" });
    expect(keys(v)).toContain("child_1_ssy_current_amount");
    v = set(v, { child_2_gender: "Female", child_2_has_ssy: "Yes" });
    // Airtable names children 2 and 3's SSY columns differently from child 1's.
    expect(keys(v)).toContain("child_2_ssy_current_value");
    expect(keys(v)).toContain("child_2_ssy_commenecement_date");
  });

  it("offers PG courses that follow the UG course and drops one the change rules out", () => {
    let v = set({}, { has_kids: "Yes", is_kids: "1", child_1_graduation_stream: "B.Tech", child_1_plan_pg: "Yes" });
    const pg = () => visibleFields(v, "advisor").find((f) => f.key === "child_1_post_graduation_stream")!;
    expect(pg().options).toEqual(["M.Tech", "MBA", "Other"]);
    v = set(v, { child_1_post_graduation_stream: "M.Tech" });
    v = set(v, { child_1_graduation_stream: "MBBS" });
    expect(pg().options).toContain("MD");
    expect(v.child_1_post_graduation_stream).toBeUndefined();
    v = set(v, { child_1_post_graduation_stream: "MBA", child_1_graduation_stream: "B.Com" });
    expect(v.child_1_post_graduation_stream).toBe("MBA");
  });

  it("asks for the course length only when the stream is Other", () => {
    let v = set({}, { has_kids: "Yes", is_kids: "1", child_1_graduation_stream: "BBA" });
    expect(keys(v)).not.toContain("child_1_course_duration_ug");
    v = set(v, { child_1_graduation_stream: "Other" });
    expect(keys(v)).toContain("child_1_course_duration_ug");
  });

  it("earmarks policies only for goals that exist, and clears an earmark when its goal goes", () => {
    let v = set({}, { other_financial_goals: ["Car"], has_lic: "Yes", no_lic_policies: "1" });
    const earmark = () => visibleFields(v, "advisor").find((f) => f.key === "lic_policy_1_linked_goal_name")!;
    expect(earmark().options).toEqual(["Retirement", "Car"]);
    v = set(v, { lic_policy_1_linked_goal_name: "Car" });
    v = set(v, { other_financial_goals: [] });
    expect(v.lic_policy_1_linked_goal_name).toBeUndefined();
  });

  it("keeps an imported earmark that was never one of the options", () => {
    let v: Values = { has_lic: "Yes", no_lic_policies: "1", lic_policy_1_linked_goal_name: "Daughter's wedding" };
    v = set(v, { lic_policy_1_name: "Jeevan Anand" });
    expect(v.lic_policy_1_linked_goal_name).toBe("Daughter's wedding");
  });

  it("stores only answers still on screen, with numbers as numbers", () => {
    let v = set({}, { is_car_loan: "Yes", car_loan_emi: "21000", car_loan_rate_intrest: "9.5" });
    v = set(v, { is_car_loan: "No" });
    expect(collect(v, "advisor")).toEqual({ is_car_loan: "No" });
    v = set(v, { is_car_loan: "Yes" });
    expect(collect(v, "advisor")).toMatchObject({ car_loan_emi: 21000, car_loan_rate_intrest: 9.5 });
  });

  it("hides advisor-only fields from the client link", () => {
    expect(keys({})).toContain("Relationship Manager Name");
    expect(keys({}, "client")).not.toContain("Relationship Manager Name");
    const doc = toDocument({ Name: "A", "Relationship Manager Name": "RM" }, "client", "submitted");
    expect(doc.fields).toEqual({ Name: "A" });
  });

  it("bounds goal years by the retirement year", () => {
    const v = set({}, { dob: "1990-01-01", desired_retirement_age: "55", other_financial_goals: ["Car"] });
    const year = visibleFields(v, "advisor").find((f) => f.key === "target_year_car")!;
    expect(year.max).toBe(2045);
    expect(fieldError(year, "2050")).toMatch(/At most/);
  });

  it("validates PAN and amounts", () => {
    const pan = visibleFields({}, "advisor").find((f) => f.key === "PAN")!;
    expect(fieldError(pan, "abcde1234f")).toBeNull();
    expect(fieldError(pan, "ABC")).not.toBeNull();
  });
});

describe("existing client into the form", () => {
  const payload = {
    client_data: {
      name: "Mr. Abhishek Kapoor",
      date_of_birth: "1987-01-01",
      spouse_name: "Jitsun",
      retirement_age: 55,
      children: [
        {
          child_name: "Sera",
          child_dob: "2021-04-05",
          Gender: "Female",
          airtable_slot: 1,
          investments: [{ type: "SUKANYA SAMRIDDHI YOJANA", current_value: 336000, annual_contribution: 150000, commencement_date: "2023-05-01" }],
        },
      ],
    },
    investment_details: {
      financial_summary: [{ monthly_salary: 220000, monthly_expenses_excl_emis: 90000, annual_vacation_expenses: 100000 }],
      mutual_funds: [{ current_value: 1280000, sip_amount: 0 }],
      direct_equity: [{ portfolio_value: 1350000 }],
      retirement_investments: { epf: [{ current_value: 1800000, employee_employer_contribution_monthly: 6000 }], ppf: [], nps: [] },
      fixed_deposits: [{ name_of_bank: "Bank_1", principal_amount: 700000, interest_rate: 0.065, maturity_date: "" }],
      real_estate_investment: [
        { property_name: "Self-occupied property", current_value: 5500000 },
        { property_name: "Other real estate", current_value: 30000000 },
        { property_name: "Land", current_value: 6500000 },
      ],
      esops: [{ vested_esops_value: 0, unvested_esops_value: 0 }],
      rsu: [],
      lic_policies: [],
      ulips: [],
    },
    liabilities: [
      { type: "Home loan", outstanding_balance: 1050000, emi_amount: 25000, interest_rate: 0.09 },
      { type: "Car loan", outstanding_balance: 126000, emi_amount: 21000, interest_rate: 0.13 },
    ],
    education_planning: [{ airtable_slot: 1, graduation_stream: "B.Tech", graduation_destination: "Domestic", post_graduation_stream: "M.Tech", post_graduation_destination: "Domestic" }],
    financial_goals: [{ goal_name: "Car", capital_required_today: 4000000, target_year: 2035 }],
    life_insurance: [],
    medical_insurance: [],
  };

  it("fills the answers the planner payload came from", () => {
    const v = fieldsFromClientData(payload);
    const out = collect(v, "advisor");
    expect(out).toMatchObject({
      Name: "Mr. Abhishek Kapoor",
      dob: "1987-01-01",
      marital_status: "Married",
      spouse_name: "Jitsun",
      has_kids: "Yes",
      is_kids: "1",
      child_1_ssy_current_amount: 336000,
      child_1_graduation_stream: "B.Tech",
      child_1_post_graduation_stream: "M.Tech",
      current_salary: 220000,
      FD_1_invested_amount: 700000,
      FD_1_rate_of_intrest: 6.5,
      property_kinds: ["Home we live in", "Other real estate", "Land"],
      land_investments_current_value: 6500000,
      no_home_loan: "1",
      home_loan_1_rate_of_intrest: 9,
      is_car_loan: "Yes",
      car_loan_emi: 21000,
      is_personal_loan: "No",
      other_financial_goals: ["Car"],
      capital_required_car: 4000000,
      target_year_car: 2035,
    });
    expect(out.FD_1_bank_name).toBeUndefined();
  });

  it("reads Airtable's M/D/YYYY dates", () => {
    expect(isoDate("4/5/2021")).toBe("2021-04-05");
    expect(isoDate("2026-03-31")).toBe("2026-03-31");
    expect(isoDate("2022")).toBe("");
  });
});

describe("profile progress", () => {
  it("counts only the fields being asked for", () => {
    let v: Values = {};
    const before = progress(v, "advisor");
    expect(before.pct).toBe(0);
    v = set(v, { is_car_loan: "Yes" });
    const loans = () => progress(v, "advisor").sections[4];
    expect(loans().missingRequired).toBe(5); // home + personal answers, car's three amounts
    v = set(v, { is_car_loan: "No", has_home_loan: "No", is_personal_loan: "No" });
    expect(loans()).toMatchObject({ pct: 100, missingRequired: 0 });
  });
});

describe("marriage and custom goals", () => {
  const kids = { has_kids: "Yes", is_kids: "1", child_1_name: "Sera", child_1_dob: "2021-04-05", child_1_gender: "Female" };

  it("asks for a child's marriage cost and year once planned, from the legal age", () => {
    let v = set({}, { ...kids, dob: "1987-01-01", desired_retirement_age: "50" });
    expect(keys(v)).toContain("child_1_plan_marriage");
    expect(keys(v)).not.toContain("child_1_marriage_cost");
    v = set(v, { child_1_plan_marriage: "Yes", child_1_marriage_cost: "2500000", child_1_marriage_year: "2045" });
    const year = visibleFields(v, "advisor").find((f) => f.key === "child_1_marriage_year")!;
    expect(year.min).toBe(2039);
    expect(fieldError(year, "2045")).toBeNull(); // after the client's 2037 retirement
    expect(collect(v, "advisor")).toMatchObject({ child_1_marriage_cost: 2500000, child_1_marriage_year: 2045 });
  });

  it("takes several custom goals and offers all goals as earmarks", () => {
    const v = set({}, {
      ...kids, child_1_plan_marriage: "Yes", other_financial_goals: ["Other goal"], no_other_goals: "2",
      other_goal_name: "Boat", other_goal_name_2: "Sabbatical", has_lic: "Yes", no_lic_policies: "1",
    });
    expect(keys(v)).toEqual(expect.arrayContaining(["capital_required_other_goal", "capital_required_other_goal_2"]));
    expect(keys(v)).not.toContain("other_goal_name_3");
    const earmark = visibleFields(v, "advisor").find((f) => f.key === "lic_policy_1_linked_goal_name")!;
    expect(earmark.options).toEqual(["Retirement", "Sera Marriage", "Boat", "Sabbatical"]);
  });

  it("reads saved goals back, including Vacation and a second car", () => {
    const goal = (goal_name: string, target_year: number, child_slot?: number) =>
      ({ goal_name, capital_required_today: 100, target_year, child_slot });
    const v = fieldsFromClientData({
      financial_goals: [goal("Vacation", 2030), goal("Car", 2031), goal("Car", 2036), goal("Boat", 2033), goal("Sera Marriage", 2045, 1)],
    });
    expect(v).toMatchObject({
      other_financial_goals: ["Vaccation", "Car", "Other goal"], target_year_vaccation: "2030", target_year_car: "2031",
      no_other_goals: "2", other_goal_name: "Car", target_year_other_goal: "2036", other_goal_name_2: "Boat",
      child_1_plan_marriage: "Yes", child_1_marriage_cost: "100", child_1_marriage_year: "2045",
    });
  });
});

it("keeps an SSY account when the child's gender was never recorded", () => {
  const v = fieldsFromClientData({
    client_data: { children: [{ child_name: "Sera", airtable_slot: 1, investments: [{ type: "SUKANYA SAMRIDDHI YOJANA", current_value: 336000 }] }] },
  });
  expect(collect(v, "advisor")).toMatchObject({ child_1_gender: "Female", child_1_ssy_current_amount: 336000 });
});

it("lets a custom goal fall after retirement", () => {
  const v = set({}, { dob: "1977-01-01", desired_retirement_age: "60", other_financial_goals: ["Other goal"], no_other_goals: "1" });
  const year = visibleFields(v, "advisor").find((f) => f.key === "target_year_other_goal")!;
  expect(fieldError(year, "2038")).toBeNull();
});
