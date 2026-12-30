import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IntakeForm } from "../intake/IntakeForm";

const VALUES = {
  Name: "Test Client", dob: "1987-01-01", marital_status: "Single", has_kids: "No", current_salary: "100000",
  current_monthly_expsenses: "50000", has_home_loan: "No", is_car_loan: "No", is_personal_loan: "No",
  has_life_cover: "No", has_lic: "No", is_ulips: "No",
};
const KEY = "11111111-1111-4111-8111-111111111111";
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;
const draft = (key: string, extra = {}) =>
  localStorage.setItem(key, JSON.stringify({ values: VALUES, step: 7, submissionKey: KEY, ...extra }));

describe("saving the intake form", () => {
  beforeEach(() => {
    localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("creates a client once and clears the draft", async () => {
    const fetchMock = vi.fn(async () => reply(201, { status: "created", record_id: "r1", client_code: "AC-000022", version: "v", warnings: ["PAN: not stored"] }));
    vi.stubGlobal("fetch", fetchMock);
    draft("intake:draft:advisor");
    render(<IntakeForm mode="advisor" />);
    fireEvent.click(await screen.findByText("Save details"));
    expect(await screen.findByText("Saved as AC-000022")).toBeTruthy();
    expect(screen.getByText("PAN: not stored")).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect([url, init.method]).toEqual(["/api/airtable/clients", "POST"]);
    expect(JSON.parse(String(init.body))).toMatchObject({ source: "advisor", submission_key: KEY, fields: { Name: "Test Client" } });
    expect(localStorage.getItem("intake:draft:advisor")).toBeNull();
  });

  it("sends the loaded version on an edit, and keeps the draft when the save is refused", async () => {
    const fetchMock = vi.fn(async () => reply(409, { error: "This client was changed after you opened the form." }));
    vi.stubGlobal("fetch", fetchMock);
    draft("intake:draft:r1", { version: "abc" });
    render(<IntakeForm mode="advisor" recordId="r1" />);
    fireEvent.click(await screen.findByText("Save details"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("changed after"));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect([url, init.method]).toEqual(["/api/airtable/clients/r1", "PUT"]);
    expect(JSON.parse(String(init.body)).base_version).toBe("abc");
    expect(localStorage.getItem("intake:draft:r1")).not.toBeNull();
  });

  it("does not keep a draft of a client that was only looked at", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply(200, { client_data: { client_data: { name: "A" } }, version: "abc" })));
    render(<IntakeForm mode="advisor" recordId="r2" />);
    await screen.findByDisplayValue("A");
    await new Promise((r) => setTimeout(r, 700));
    expect(localStorage.getItem("intake:draft:r2")).toBeNull();
  });

  it("keeps a draft when only the Add a goal button was used", async () => {
    draft("intake:draft:r3", { step: 5, version: "abc" });
    const saved = localStorage.getItem("intake:draft:r3")!;
    render(<IntakeForm mode="advisor" recordId="r3" />);
    fireEvent.click(await screen.findByText("Add a goal"));
    await waitFor(() => expect(localStorage.getItem("intake:draft:r3")).not.toBe(saved), { timeout: 2000 });
    expect(JSON.parse(localStorage.getItem("intake:draft:r3")!).values.no_other_goals).toBe("1");
  });
});
