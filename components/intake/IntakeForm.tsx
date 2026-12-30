"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, CheckCircle, Copy, DownloadSimple, Plus, Trash } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/ui/Modal";
import { GOAL_DISPLAY, SECTIONS, sectionFields, upgradeValues, type Field, type IntakeMode, type Values } from "@/lib/intake/schema";
import {
  addItem,
  applyChange,
  removeItem,
  fieldError,
  fieldsFromClientData,
  firstInvalidSection,
  isEmpty,
  parseNumber,
  progress,
  toDocument,
  type IntakeDocument,
} from "@/lib/intake/engine";

const INPUT =
  "w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-heading placeholder:text-muted-foreground/70 transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20";

/** What the API returns after a save. The client link gets only the status. */
type Saved = { status: "created" | "already_saved" | "updated"; record_id?: string; client_code?: string; version?: string; warnings: string[] };

type Draft = { values: Values; step?: number; version?: string | null; submissionKey?: string };

/** One key per new form, so sending twice cannot create two clients. (randomUUID needs https or localhost.) */
function newSubmissionKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const draftKey = (mode: IntakeMode, recordId: string | null) => `intake:draft:${recordId ?? mode}`;

// ── Money helpers ───────────────────────────────────────────────────────────

const groupIndian = (digits: string) => {
  const [int, dec] = digits.split(".");
  const n = int.replace(/^0+(?=\d)/, "");
  const last3 = n.slice(-3);
  const rest = n.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return (rest ? `${rest},${last3}` : last3) + (dec != null ? `.${dec}` : "");
};

function inWords(raw: unknown): string | null {
  const n = parseNumber(raw);
  if (n == null || n < 1000) return null;
  const fmt = (x: number) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)).replace(/\.?0+$/, "");
  if (n >= 1e7) return `₹${fmt(n / 1e7)} crore`;
  if (n >= 1e5) return `₹${fmt(n / 1e5)} lakh`;
  return `₹${fmt(n / 1e3)} thousand`;
}

/** Stored values keep Airtable's spelling; people see plainer words. */
const optionLabel = (o: string) => (o === "ESOP(S)" ? "ESOPs" : o === "RSU(S)" ? "RSUs" : GOAL_DISPLAY[o] ?? o);

// ── Inputs ──────────────────────────────────────────────────────────────────

function Choice({ field, value, onChange }: { field: Field; value: unknown; onChange: (v: string) => void }) {
  return (
    <div role="radiogroup" aria-label={field.label} className="flex flex-wrap gap-1.5">
      {field.options!.map((o) => {
        const on = value === o;
        return (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(on && !field.required ? "" : o)}
            className={cn(
              "min-w-12 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
              on
                ? "border-brand bg-brand text-brand-foreground"
                : "border-border bg-surface text-body hover:border-brand/50 hover:text-heading",
            )}
          >
            {optionLabel(o)}
          </button>
        );
      })}
    </div>
  );
}

function Multi({ field, value, onChange }: { field: Field; value: unknown; onChange: (v: string[]) => void }) {
  const picked = Array.isArray(value) ? value.map(String) : [];
  return (
    <div role="group" aria-label={field.label} className="flex flex-wrap gap-1.5">
      {field.options!.map((o) => {
        const on = picked.includes(o);
        return (
          <button
            key={o}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? picked.filter((x) => x !== o) : [...picked, o])}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors",
              on
                ? "border-brand bg-brand-muted font-medium text-heading"
                : "border-border bg-surface text-body hover:border-brand/50 hover:text-heading",
            )}
          >
            {on && <Check className="h-3.5 w-3.5 text-brand" weight="bold" aria-hidden />}
            {optionLabel(o)}
          </button>
        );
      })}
    </div>
  );
}

function MoneyInput({ id, value, onChange, invalid }: { id: string; value: unknown; onChange: (v: string) => void; invalid: boolean }) {
  const raw = value == null ? "" : String(value);
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₹</span>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        value={raw ? groupIndian(raw) : ""}
        onChange={(e) => {
          const clean = e.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
          onChange(clean);
        }}
        aria-invalid={invalid}
        className={cn(INPUT, "figure pl-7")}
      />
    </div>
  );
}

function FieldInput({
  field,
  value,
  error,
  onChange,
  toggleValue,
  onToggle,
}: {
  field: Field;
  value: unknown;
  error: string | null;
  onChange: (v: unknown) => void;
  toggleValue?: unknown;
  onToggle?: (v: unknown) => void;
}) {
  const id = `f-${field.key.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  const words = field.type === "money" ? inWords(value) : null;
  const note = error ?? words ?? field.hint;
  const label = (
    <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-heading">
      {field.label}
      {field.required && <span className="ml-0.5 text-muted-foreground" aria-hidden>*</span>}
    </label>
  );

  let control: ReactNode;
  switch (field.type) {
    case "choice":
      control = <Choice field={field} value={value} onChange={onChange} />;
      break;
    case "multiselect":
      control = <Multi field={field} value={value} onChange={onChange} />;
      break;
    case "select": {
      const cur = value == null ? "" : String(value);
      const opts = cur && !field.options!.includes(cur) ? [...field.options!, cur] : field.options!;
      control = (
        <select id={id} value={cur} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} className={INPUT}>
          <option value="">{field.placeholder ?? "Choose…"}</option>
          {opts.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
      break;
    }
    case "money":
      control = <MoneyInput id={id} value={value} onChange={onChange} invalid={!!error} />;
      break;
    case "percent":
      control = (
        <div className="relative">
          <input
            id={id}
            type="number"
            step="any"
            min={0}
            max={100}
            value={value == null ? "" : String(value)}
            onChange={(e) => onChange(e.target.value)}
            aria-invalid={!!error}
            className={cn(INPUT, "figure pr-8")}
          />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
        </div>
      );
      break;
    case "number":
    case "year":
      control = (
        <input
          id={id}
          type="number"
          step={1}
          min={field.min}
          max={field.max}
          placeholder={field.placeholder}
          value={value == null ? "" : String(value)}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={!!error}
          className={cn(INPUT, "figure")}
        />
      );
      break;
    case "date":
      control = (
        <input
          id={id}
          type="date"
          value={value == null ? "" : String(value)}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={!!error}
          className={INPUT}
        />
      );
      break;
    default:
      control = (
        <input
          id={id}
          type="text"
          autoComplete="off"
          placeholder={field.placeholder}
          value={value == null ? "" : String(value)}
          onChange={(e) => onChange(field.upper ? e.target.value.toUpperCase() : e.target.value)}
          aria-invalid={!!error}
          className={INPUT}
        />
      );
  }

  const isGroupControl = field.type === "choice" || field.type === "multiselect";
  return (
    <div
      className={cn("tab-panel-enter min-w-0", (field.wide || field.type === "multiselect") && "sm:col-span-2")}
      style={{ "--tab-shift": "6px" } as CSSProperties}
    >
      {isGroupControl ? <p className="mb-1.5 text-[13px] font-medium text-heading">{field.label}</p> : label}
      {field.toggle ? (
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">{control}</div>
          <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-sm text-body">
            <input
              type="checkbox"
              checked={toggleValue === "Yes"}
              onChange={(e) => onToggle?.(e.target.checked ? "Yes" : "")}
              className="h-4 w-4 cursor-pointer rounded border-border accent-brand"
            />
            {field.toggle.label}
          </label>
        </div>
      ) : (
        control
      )}
      {note && (
        <p className={cn("mt-1 text-xs", error ? "text-red-600 dark:text-red-400" : "text-muted-foreground")}>{note}</p>
      )}
    </div>
  );
}

/** Consecutive fields that share a group are drawn together under its heading. */
function grouped(fields: Field[]) {
  const out: { id: string; title?: string; fields: Field[] }[] = [];
  for (const f of fields) {
    const last = out[out.length - 1];
    if (last && last.title === f.group) last.fields.push(f);
    else out.push({ id: f.key, title: f.group, fields: [f] });
  }
  return out;
}

// ── Review ──────────────────────────────────────────────────────────────────

function display(field: Field, raw: unknown): string {
  if (Array.isArray(raw)) return raw.map((o) => optionLabel(String(o))).join(", ");
  if (field.type === "money") return `₹${groupIndian(String(raw))}`;
  if (field.type === "percent") return `${raw}%`;
  if (field.type === "date") {
    const d = new Date(String(raw));
    return Number.isNaN(d.getTime()) ? String(raw) : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  }
  return optionLabel(String(raw));
}

function Review({ values, mode, onEdit }: { values: Values; mode: IntakeMode; onEdit: (i: number) => void }) {
  return (
    <div className="flex flex-col gap-4">
      {SECTIONS.map((s, i) => {
        const rows = sectionFields(s, values, mode).filter((f) => !isEmpty(values[f.key]) || (f.toggle && values[f.toggle.key] === "Yes"));
        return (
          <section key={s.id} className="rounded-xl border border-border p-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-heading">{s.title}</h3>
              <button type="button" onClick={() => onEdit(i)} className="text-xs font-semibold text-brand hover:underline">
                Edit
              </button>
            </div>
            {rows.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">Nothing entered.</p>
            ) : (
              <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
                {rows.map((f) => (
                  <div key={f.key} className="flex min-w-0 justify-between gap-3 border-b border-border/60 pb-1.5 text-sm">
                    <dt className="min-w-0 truncate text-muted-foreground">
                      {f.group && f.group !== s.title ? `${f.group} · ` : ""}
                      {f.label}
                    </dt>
                    <dd className="figure shrink-0 text-right font-medium text-heading">
                      {[isEmpty(values[f.key]) ? "" : display(f, values[f.key]), f.toggle && values[f.toggle.key] === "Yes" ? f.toggle.label : ""]
                        .filter(Boolean)
                        .join(" · ")}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        );
      })}
    </div>
  );
}

// ── Done ────────────────────────────────────────────────────────────────────

function download(doc: IntakeDocument) {
  const name = String(doc.fields.Name ?? "client").trim().replace(/[^\w]+/g, "-").toLowerCase() || "client";
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name}-intake.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function Done({ doc, saved, mode, onBack }: { doc: IntakeDocument; saved: Saved; mode: IntakeMode; onBack: () => void }) {
  const [copied, setCopied] = useState(false);
  const json = useMemo(() => JSON.stringify(doc, null, 2), [doc]);
  return (
    <div className="tab-panel-enter flex flex-col gap-5">
      <div className="flex items-start gap-3">
        <CheckCircle className="mt-0.5 h-7 w-7 shrink-0 text-green-600 dark:text-green-400" weight="duotone" aria-hidden />
        <div>
          <h2 className="font-display text-xl font-semibold text-heading">
            {mode === "client" ? "Thank you" : `Saved${saved.client_code ? ` as ${saved.client_code}` : ""}`}
          </h2>
          <p className="mt-1 text-sm text-body">
            {mode === "client"
              ? "Your advisor will be in touch to walk you through your plan."
              : saved.status === "already_saved"
                ? "This form was already saved. Changes made after the first save are not included; use Make changes to add them."
                : `${doc.fields.Name ?? "The client"} is up to date in the client database.`}
          </p>
          {mode === "advisor" && saved.warnings.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-sm text-amber-700 dark:text-amber-400">
              {saved.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => download(doc)} className={BTN_PRIMARY}>
          <DownloadSimple className="h-4 w-4" weight="bold" aria-hidden />
          Download a copy
        </button>
        {mode === "advisor" && (
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(json).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
            className={BTN_SECONDARY}
          >
            <Copy className="h-4 w-4" aria-hidden />
            {copied ? "Copied" : "Copy JSON"}
          </button>
        )}
        {mode === "advisor" &&
          (saved.status === "updated" ? (
            <button type="button" onClick={onBack} className={BTN_SECONDARY}>
              Make changes
            </button>
          ) : (
            saved.record_id && (
              <Link href={`/intake?client=${encodeURIComponent(saved.record_id)}`} className={BTN_SECONDARY}>
                Make changes
              </Link>
            )
          ))}
      </div>
      {mode === "advisor" && (
        <pre className="max-h-[28rem] overflow-auto rounded-xl border border-border bg-canvas p-4 font-mono text-xs leading-relaxed text-body">
          {json}
        </pre>
      )}
    </div>
  );
}

// ── Form ────────────────────────────────────────────────────────────────────

export function IntakeForm({ mode, recordId = null }: { mode: IntakeMode; recordId?: string | null }) {
  const key = draftKey(mode, recordId);
  const [values, setValues] = useState<Values>({});
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [showErrors, setShowErrors] = useState(false);
  const [doc, setDoc] = useState<IntakeDocument | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** Something was typed since loading: only then is a draft worth keeping. */
  const [dirty, setDirty] = useState(false);
  /** The version of the client these answers started from; the API refuses a save over a newer one. */
  const [version, setVersion] = useState<string | null>(null);
  const [submissionKey, setSubmissionKey] = useState("");
  const topRef = useRef<HTMLDivElement>(null);
  const reviewStep = SECTIONS.length;

  // Load: a saved draft wins; otherwise an existing client's record; otherwise blank.
  useEffect(() => {
    let cancelled = false;
    const draft = typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
    if (draft) {
      try {
        const d = JSON.parse(draft) as Draft;
        setValues(upgradeValues(d.values ?? {}));
        setStep(Math.min(d.step ?? 0, reviewStep));
        setVersion(d.version ?? null);
        setSubmissionKey(d.submissionKey || newSubmissionKey());
        setDirty(true);
        setReady(true);
        return;
      } catch {
        window.localStorage.removeItem(key);
      }
    }
    setSubmissionKey(newSubmissionKey());
    if (!recordId) {
      setReady(true);
      return;
    }
    fetch(`/api/airtable/clients/${encodeURIComponent(recordId)}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(`Could not load the client (${r.status}).`);
        return body;
      })
      .then((body) => {
        if (cancelled) return;
        setValues(fieldsFromClientData(body.client_data));
        setVersion(typeof body.version === "string" ? body.version : null);
      })
      .catch((e: Error) => !cancelled && setLoadError(e.message))
      .finally(() => !cancelled && setReady(true));
    return () => {
      cancelled = true;
    };
  }, [key, recordId, reviewStep]);

  // Autosave the draft a moment after typing stops.
  useEffect(() => {
    if (!ready || doc || !dirty) return;
    const t = setTimeout(() => {
      window.localStorage.setItem(key, JSON.stringify({ values, step, version, submissionKey } satisfies Draft));
      setSavedAt(Date.now());
    }, 500);
    return () => clearTimeout(t);
  }, [values, step, key, ready, doc, dirty, version, submissionKey]);

  const change = useCallback(
    (k: string, v: unknown) => {
      setDirty(true);
      setValues((cur) => applyChange(cur, k, v, mode));
      setTouched((t) => (t.has(k) ? t : new Set(t).add(k)));
    },
    [mode],
  );

  const repeat = SECTIONS[step]?.repeat;
  const editList = (next: (cur: Values) => Values) => {
    setDirty(true);
    setValues(next);
  };
  const add = () => repeat && editList((cur) => addItem(cur, repeat, mode));
  const remove = (n: number) => repeat && editList((cur) => removeItem(cur, repeat, n, mode));

  const go = (i: number) => {
    setStep(i);
    setShowErrors(false);
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const prog = useMemo(() => progress(values, mode), [values, mode]);
  const section = SECTIONS[step];
  const fields = section ? sectionFields(section, values, mode) : [];

  const next = () => go(step + 1);

  const submit = async () => {
    if (saving) return;
    const bad = firstInvalidSection(values, mode);
    if (bad >= 0) {
      go(bad);
      setShowErrors(true);
      return;
    }
    const finished = toDocument(values, mode, "submitted", recordId);
    setSaveError(null);
    if (recordId && !version) {
      setSaveError("These answers are not linked to the client's saved details. Choose Start over to load them, then make your changes again.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(recordId ? `/api/airtable/clients/${encodeURIComponent(recordId)}` : "/api/airtable/clients", {
        method: recordId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          recordId
            ? { fields: finished.fields, base_version: version }
            : { source: mode, submission_key: submissionKey, fields: finished.fields },
        ),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : `Could not save (${res.status}).`);
      window.localStorage.removeItem(key);
      setDirty(false);
      setVersion(body.version ?? null);
      setSaved(body as Saved);
      setDoc(finished);
    } catch (e) {
      setSaveError((e as Error).message); // the draft stays, so nothing typed is lost
    } finally {
      setSaving(false);
    }
  };

  const startOver = () => {
    window.localStorage.removeItem(key);
    window.location.reload();
  };

  if (!ready) {
    return (
      <div className="flex justify-center py-24">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-brand/30 border-t-brand" />
      </div>
    );
  }

  return (
    <div ref={topRef} className="grid scroll-mt-24 grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] [&_button:not(:disabled)]:cursor-pointer [&_select]:cursor-pointer">
      {/* Steps */}
      <nav aria-label="Form sections" className="min-w-0 lg:sticky lg:top-24 lg:self-start">
        <div className="mb-3 rounded-xl border border-border bg-surface px-3.5 py-3 shadow-elevation-sm">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">Profile complete</p>
            <p className="figure font-display text-lg font-semibold text-heading">{prog.pct}%</p>
          </div>
          <div
            role="progressbar"
            aria-label="Profile complete"
            aria-valuenow={prog.pct}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-canvas"
          >
            <div
              className="h-full rounded-full bg-brand transition-[width] duration-500 ease-out"
              style={{ width: `${prog.pct}%` }}
            />
          </div>
        </div>
        <ol className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
          {[...SECTIONS.map((s) => s.title), "Review"].map((title, i) => {
            const active = !doc && i === step;
            const sp = prog.sections[i];
            const complete = sp ? sp.missingRequired === 0 && sp.pct === 100 : prog.pct === 100;
            return (
              <li key={title} className="shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (doc) setDoc(null);
                    go(i);
                  }}
                  aria-current={active ? "step" : undefined}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors",
                    active ? "bg-brand-muted font-semibold text-heading" : "text-body hover:bg-canvas hover:text-heading",
                  )}
                >
                  <span
                    className={cn(
                      "figure inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px]",
                      active
                        ? "border-brand bg-brand text-brand-foreground"
                        : complete
                          ? "border-brand/50 text-brand"
                          : "border-border text-muted-foreground",
                    )}
                  >
                    {complete && !active ? <Check className="h-3 w-3" weight="bold" aria-hidden /> : i + 1}
                  </span>
                  <span className="whitespace-nowrap">{title}</span>
                  {sp && (
                    <span
                      className={cn(
                        "figure ml-auto pl-2 text-[11px] font-medium",
                        sp.missingRequired > 0 && sp.done > 0 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground",
                      )}
                      title={sp.missingRequired ? `${sp.missingRequired} required left` : undefined}
                    >
                      {sp.pct}%
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
        {!doc && (
          <div className="mt-4 hidden px-3 text-xs text-muted-foreground lg:block">
            {savedAt ? "Draft kept on this device." : "A draft is kept on this device as you type."}
            <button type="button" onClick={startOver} className="mt-1 block font-semibold text-body hover:text-heading">
              Start over
            </button>
          </div>
        )}
      </nav>

      {/* Body */}
      <div className="min-w-0 rounded-2xl border border-border bg-surface p-5 shadow-elevation-sm sm:p-7">
        {loadError && (
          <p className="mb-5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            {loadError} Reload the page to try again.
          </p>
        )}

        {doc && saved ? (
          <Done doc={doc} saved={saved} mode={mode} onBack={() => { setDoc(null); go(reviewStep); }} />
        ) : (
          <div key={step} className="tab-panel-enter" style={{ "--tab-shift": "10px" } as CSSProperties}>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Step {step + 1} of {reviewStep + 1}
            </p>
            <h2 className="mt-1 font-display text-2xl font-semibold text-heading">{section ? section.title : "Review"}</h2>
            <p className="mt-1 text-sm text-body">{section ? section.lead : "Check everything once before sending it."}</p>

            <div className="mt-6">
              {section ? (
                <div className="flex flex-col gap-6">
                  {section.summary && (
                    <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-canvas/60">
                      {section.summary(values).map((g) => (
                        <li key={g.title} className="flex items-start gap-3 px-4 py-3">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-600 dark:text-green-400" weight="bold" aria-hidden />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-heading">{g.title}</p>
                            <p className="text-xs text-muted-foreground">{g.detail}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {grouped(fields).map((g) => {
                    const grid = (
                      <div className={cn("grid gap-x-5 gap-y-4", g.fields.every((f) => f.cols === 3) ? "grid-cols-3" : "sm:grid-cols-2")}>
                        {g.fields.map((f) => (
                          <FieldInput
                            key={f.key}
                            field={f}
                            value={values[f.key]}
                            error={showErrors || (touched.has(f.key) && !isEmpty(values[f.key])) ? fieldError(f, values[f.key]) : null}
                            onChange={(v) => change(f.key, v)}
                            toggleValue={f.toggle ? values[f.toggle.key] : undefined}
                            onToggle={f.toggle ? (v) => change(f.toggle!.key, v) : undefined}
                          />
                        ))}
                      </div>
                    );
                    return g.title ? (
                      <fieldset key={g.id} className="tab-panel-enter rounded-xl border border-border p-4 sm:p-5" style={{ "--tab-shift": "8px" } as CSSProperties}>
                        <legend className="px-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">{g.title}</legend>
                        {g.fields[0].item != null && (
                          <div className="-mt-1 mb-3 flex justify-end">
                            <button
                              type="button"
                              onClick={() => remove(g.fields[0].item!)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-red-600 dark:hover:text-red-400"
                            >
                              <Trash className="h-3.5 w-3.5" aria-hidden />
                              Remove
                            </button>
                          </div>
                        )}
                        {grid}
                      </fieldset>
                    ) : (
                      <div key={g.id}>{grid}</div>
                    );
                  })}
                  {repeat && (Number(values[repeat.countKey]) || 0) < repeat.max && (
                    <button
                      type="button"
                      onClick={add}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-border px-4 py-3 text-sm font-medium text-body transition-colors hover:border-brand hover:text-brand"
                    >
                      <Plus className="h-4 w-4" aria-hidden />
                      {repeat.addLabel}
                    </button>
                  )}
                </div>
              ) : (
                <Review values={values} mode={mode} onEdit={go} />
              )}
            </div>

            {saveError && !section && (
              <div role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                <p>{saveError}</p>
                <p className="mt-1">
                  Your answers are still here.{" "}
                  <button type="button" onClick={() => download(toDocument(values, mode, "draft", recordId))} className="font-semibold underline">
                    Download a copy
                  </button>
                </p>
              </div>
            )}

            <div className="mt-8 flex items-center justify-between gap-3 border-t border-border pt-5">
              <button type="button" onClick={() => go(step - 1)} disabled={step === 0} className={cn(BTN_SECONDARY, step === 0 && "invisible")}>
                <ArrowLeft className="h-4 w-4" aria-hidden />
                Back
              </button>
              {section ? (
                <button type="button" onClick={next} className={BTN_PRIMARY}>
                  {step === reviewStep - 1 ? "Review" : "Continue"}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </button>
              ) : (
                <button type="button" onClick={() => void submit()} disabled={saving} className={BTN_PRIMARY}>
                  {saving ? "Saving…" : mode === "client" ? "Send to my advisor" : "Save details"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
