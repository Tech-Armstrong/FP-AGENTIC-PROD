import { describe, expect, it } from "vitest";
import { addItem, applyChange, collect, removeItem, progress, fieldError, fieldsFromClientData, isoDate, toDocument } from "../intake/engine";
import { GOAL_REPEAT, plannedGoals, targetValue, todaysValue, visibleFields, type Values } from "../intake/schema";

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
    let v = set({}, { no_other_goals: "1", goal_1_name: "Car", has_lic: "Yes", no_lic_policies: "1" });
    const earmark = () => visibleFields(v, "advisor").find((f) => f.key === "lic_policy_1_linked_goal_name")!;
    expect(earmark().options).toEqual(["Retirement", "Car"]);
    v = set(v, { lic_policy_1_linked_goal_name: "Car" });
    v = set(v, { goal_1_name: "" });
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
    expect(collect(v, "advisor")).toEqual({ is_car_loan: "No", pension_scheme_name: "None", "Is_esop(s)": "None" });
    v = set(v, { is_car_loan: "Yes" });
    expect(collect(v, "advisor")).toMatchObject({ car_loan_emi: 21000, car_loan_rate_intrest: 9.5 });
  });

  it("hides advisor-only fields from the client link", () => {
    expect(keys({})).toContain("Relationship Manager Name");
    expect(keys({}, "client")).not.toContain("Relationship Manager Name");
    const doc = toDocument({ Name: "A", "Relationship Manager Name": "RM" }, "client", "submitted");
    expect(doc.fields).toEqual({ Name: "A", pension_scheme_name: "None", "Is_esop(s)": "None" });
  });

  it("bounds goal years by the retirement year", () => {
    const v = set({}, { dob: "1990-01-01", desired_retirement_age: "55", no_other_goals: "1" });
    const year = visibleFields(v, "advisor").find((f) => f.key === "goal_1_year")!;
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
      no_other_goals: "1",
      goal_1_name: "Car",
      goal_1_amount: targetValue(4000000, 2035),
      goal_1_year: 2035,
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
    expect(loans().missingRequired).toBe(5); // home + personal answers, one car loan's three amounts
    v = set(v, { no_car_loan: "2" });
    expect(loans().missingRequired).toBe(8); // plus two car loans' three amounts
    v = set(v, { is_car_loan: "No", has_home_loan: "No", is_personal_loan: "No" });
    expect(loans()).toMatchObject({ pct: 100, missingRequired: 0 });
  });
});

describe("tick boxes, loans and marriage", () => {
  it("derives the NPS and employer-stock columns from the tick boxes", () => {
    const v = set({}, { retirement_kinds: ["EPF", "NPS"], employer_stock: ["ESOPs", "RSUs"], pf_current_value: "100" });
    expect(collect(v, "advisor")).toMatchObject({ pension_scheme_name: "NPS", "Is_esop(s)": "RSU(S)", pf_current_value: 100 });
    expect(visibleFields(v, "advisor").map((f) => f.key)).not.toContain("ppf_current_value");
  });

  it("numbers loans after the first and keeps loan 1 on Airtable's names", () => {
    const v = set({}, { is_personal_loan: "Yes", no_personal_loan: "2" });
    const keys = visibleFields(v, "advisor").map((f) => f.key);
    expect(keys).toContain("personal_loan_oustanding_amount");
    expect(keys).toContain("personal_loan_2_outstanding_amount");
  });

  it("asks marriage year and amount only after yes", () => {
    let v = set({}, { has_kids: "Yes", is_kids: "1", child_1_name: "Asha" });
    expect(visibleFields(v, "advisor").map((f) => f.key)).not.toContain("child_1_marriage_target_year");
    v = set(v, { child_1_plan_marriage: "Yes" });
    expect(visibleFields(v, "advisor").map((f) => f.key)).toEqual(expect.arrayContaining(["child_1_marriage_target_year", "child_1_marriage_target_amount"]));
  });
});

describe("goals", () => {
  it("lists retirement and children's goals from earlier answers", () => {
    const v = set({}, {
      dob: "1990-01-01", desired_retirement_age: "60", has_kids: "Yes", is_kids: "1", child_1_name: "Asha",
      child_1_graduation_stream: "MBBS", child_1_plan_marriage: "Yes", child_1_marriage_target_year: "2045",
    });
    expect(plannedGoals(v).map((g) => g.title)).toEqual(["Retirement", "Asha's graduation", "Asha's marriage"]);
    expect(plannedGoals(v)[0].detail).toBe("2050, at age 60");
  });

  it("puts added goals into Airtable's goal columns", () => {
    let v = addItem(addItem({}, GOAL_REPEAT, "advisor"), GOAL_REPEAT, "advisor");
    v = set(v, { goal_1_name: "Vacation", goal_1_amount: "300000", goal_1_year: "2030", goal_2_name: "Boat", goal_2_amount: "900000", goal_2_year: "2035" });
    expect(collect(v, "advisor")).toMatchObject({
      other_financial_goals: ["Vaccation", "Other goal"],
      capital_required_vaccation: todaysValue(300000, 2030),
      target_year_vaccation: 2030,
      other_goal_name: "Boat",
      capital_required_other_goal: todaysValue(900000, 2035),
    });
  });

  it("removing a goal moves the later ones up", () => {
    let v = set({}, { no_other_goals: "2", goal_1_name: "Car", goal_2_name: "Boat", goal_2_year: "2035" });
    v = removeItem(v, GOAL_REPEAT, 1, "advisor");
    expect(v).toMatchObject({ no_other_goals: "1", goal_1_name: "Boat", goal_1_year: "2035" });
    expect(v.goal_2_name).toBeUndefined();
  });
});

describe("marriage and custom goals, saved to Postgres", () => {
  const kids = { has_kids: "Yes", is_kids: "1", child_1_name: "Sera", child_1_dob: "2021-04-05", child_1_gender: "Female" };
  const field = (v: Values, key: string) => visibleFields(v, "advisor").find((f) => f.key === key)!;

  it("takes a marriage year from the legal age, even after the client retires", () => {
    const v = set({}, { ...kids, dob: "1987-01-01", desired_retirement_age: "50", child_1_plan_marriage: "Yes",
      child_1_marriage_target_amount: "2500000", child_1_marriage_target_year: "2045" });
    expect(field(v, "child_1_marriage_target_year").min).toBe(2039);
    expect(fieldError(field(v, "child_1_marriage_target_year"), "2045")).toBeNull();
    expect(collect(v, "advisor")).toMatchObject({ child_1_marriage_target_amount: 2500000, child_1_marriage_target_year: 2045 });
  });

  it("stores every custom goal and offers all goals as earmarks", () => {
    const v = set({}, { ...kids, child_1_plan_marriage: "Yes", no_other_goals: "3", goal_1_name: "Boat", goal_1_amount: "900000",
      goal_1_year: "2033", goal_2_name: "Car", goal_2_amount: "800000", goal_2_year: "2030", goal_3_name: "Sabbatical",
      goal_3_amount: "700000", goal_3_year: "2034", has_lic: "Yes", no_lic_policies: "1" });
    expect(collect(v, "advisor")).toMatchObject({
      other_financial_goals: ["Car", "Other goal"], target_year_car: 2030,
      other_goal_name: "Boat", target_year_other_goal: 2033,
      other_goal_name_2: "Sabbatical", capital_required_other_goal_2: todaysValue(700000, 2034), target_year_other_goal_2: 2034,
    });
    expect(field(v, "lic_policy_1_linked_goal_name").options).toEqual(["Retirement", "Sera Marriage", "Boat", "Car", "Sabbatical"]);
  });

  it("reads saved goals back and returns the same amounts", () => {
    const goal = (goal_name: string, target_year: number, child_slot?: number) =>
      ({ goal_name, capital_required_today: 1234567, target_year, child_slot });
    const v = fieldsFromClientData({
      client_data: { children: [{ child_name: "Sera", airtable_slot: 1 }] },
      financial_goals: [goal("Vacation", 2030), goal("Car", 2031), goal("Car", 2036), goal("Boat", 2033), goal("Sera Marriage", 2045, 1)],
    });
    expect(v).toMatchObject({ no_other_goals: "4", goal_1_name: "Vacation", child_1_plan_marriage: "Yes", child_1_marriage_target_year: "2045" });
    expect(collect(v, "advisor")).toMatchObject({
      capital_required_vaccation: 1234567, capital_required_car: 1234567, target_year_car: 2031,
      other_goal_name: "Car", target_year_other_goal: 2036, capital_required_other_goal: 1234567,
      other_goal_name_2: "Boat", child_1_marriage_target_amount: 1234567,
    });
  });

  it("lets a custom goal, but not a standard one, fall after retirement", () => {
    const v = set({}, { dob: "1977-01-01", desired_retirement_age: "60", no_other_goals: "2", goal_1_name: "Travel", goal_2_name: "Car" });
    expect(fieldError(field(v, "goal_1_year"), "2038")).toBeNull();
    expect(fieldError(field(v, "goal_2_year"), "2038")).toMatch(/At most/);
  });
});

it("keeps an SSY account when the child's gender was never recorded", () => {
  const v = fieldsFromClientData({
    client_data: { children: [{ child_name: "Sera", airtable_slot: 1, investments: [{ type: "SUKANYA SAMRIDDHI YOJANA", current_value: 336000 }] }] },
  });
  expect(collect(v, "advisor")).toMatchObject({ child_1_gender: "Female", child_1_ssy_current_amount: 336000 });
});

it("reads the vacation frequency and its tick box back", () => {
  const v = fieldsFromClientData({ investment_details: { financial_summary: [{ vacation_frequency: "Twice a year", vacation_recurring: true }] } });
  expect(collect(v, "advisor")).toMatchObject({ Vaccation_Frequency: "Twice a year", vacation_recurring: "Yes" });
});
