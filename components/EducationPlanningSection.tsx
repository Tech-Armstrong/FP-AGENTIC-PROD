"use client";

import { useCallback, useEffect, useState } from "react";
import type { EducationChildBlock, EducationStageView } from "@/lib/educationPlanningView";
import {
  destinationSelectValue,
  EDUCATION_DESTINATION_OPTIONS,
  EDUCATION_STREAM_OPTIONS,
  educationDestinationAirtableKey,
  educationStreamAirtableKey,
  normalizeEducationDestination,
  streamSelectValue,
} from "@/lib/educationAirtableFields";
import { cn } from "@/lib/utils";

const TH = "align-middle px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground";
const TD = "align-middle px-4 py-2.5 text-body";
const CONTROL =
  "rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-heading transition focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-500/10 disabled:opacity-60";

type Side = "ug" | "pg";
type Kind = "stream" | "destination";
type FieldStatus = "idle" | "saving" | "saved" | "error";
type FieldKey = `${string}:${Side}:${Kind}`;

const fieldKey = (childName: string, side: Side, kind: Kind): FieldKey => `${childName}:${side}:${kind}`;

function fmtYear(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "—";
  return String(n);
}

function statusText(status: FieldStatus, error?: string): string | null {
  if (status === "saving") return "Saving…";
  if (status === "saved") return "Saved";
  if (status === "error") return error ?? "Save failed";
  return null;
}

function statusBorder(status: FieldStatus): string {
  if (status === "error") return "border-red-400 dark:border-red-500";
  if (status === "saved") return "border-green-400 dark:border-green-600";
  if (status === "saving") return "border-blue-300 dark:border-blue-600";
  return "";
}

function initialValue(stage: EducationStageView, side: Side, kind: Kind): string {
  return kind === "stream" ? streamSelectValue(stage.stream, side) : destinationSelectValue(stage.destination);
}

/** A select that saves to Airtable on change, with its save status underneath. */
function SavingSelect({
  label,
  value,
  options,
  onChange,
  status,
  error,
  disabled,
  align = "center",
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
  status: FieldStatus;
  error?: string;
  disabled?: boolean;
  align?: "left" | "center";
}) {
  const hint = statusText(status, error);
  // Keep a stored value that isn't one of the options selectable, so it stays the default.
  const all = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <>
      <select
        aria-label={label}
        value={value}
        disabled={disabled || status === "saving"}
        onChange={(e) => onChange(e.target.value)}
        className={cn(CONTROL, "w-full min-w-[7.5rem]", align === "center" && "text-center", statusBorder(status))}
      >
        <option value="" disabled>
          Select…
        </option>
        {all.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      {hint ? (
        <p
          className={cn(
            "mt-1 text-[11px]",
            status === "error"
              ? "text-red-600 dark:text-red-400"
              : status === "saved"
                ? "text-green-700 dark:text-green-400"
                : "text-muted-foreground",
          )}
        >
          {hint}
        </p>
      ) : null}
    </>
  );
}

/** Target Amount = user-entered final corpus (no inflation). */
function StageTable({
  stage,
  side,
  value,
  onChange,
  select,
}: {
  stage: EducationStageView;
  side: Side;
  value: string;
  onChange: (v: string) => void;
  select: (kind: Kind) => {
    value: string;
    onChange: (v: string) => void;
    status: FieldStatus;
    error?: string;
    disabled?: boolean;
  };
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-border bg-canvas/70">
            <th className={`${TH} text-left`}>Stream</th>
            <th className={`${TH} text-center`}>Destination</th>
            <th className={`${TH} text-center`}>Course Duration</th>
            <th className={`${TH} text-center`}>Start Year</th>
            <th className={`${TH} text-center`}>End Year</th>
            <th className={`${TH} text-right`}>Target Amount</th>
          </tr>
        </thead>
        <tbody>
          <tr className="bg-surface">
            <td className={`${TD} text-left`}>
              <SavingSelect label="Stream" options={EDUCATION_STREAM_OPTIONS[side]} align="left" {...select("stream")} />
            </td>
            <td className={`${TD} text-center`}>
              <SavingSelect label="Destination" options={EDUCATION_DESTINATION_OPTIONS} {...select("destination")} />
            </td>
            <td className={`${TD} figure text-center`}>{stage.duration != null ? `${stage.duration} yrs` : "—"}</td>
            <td className={`${TD} figure text-center`}>{fmtYear(stage.startYear)}</td>
            <td className={`${TD} figure text-center`}>{fmtYear(stage.endYear)}</td>
            <td className={`${TD} text-right`}>
              <input
                type="number"
                min="0"
                inputMode="numeric"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder="Enter amount"
                className={cn(CONTROL, "figure w-36 text-right")}
              />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function EducationPlanningSection({
  recordId,
  blocks,
  targets,
  onTargetChange,
  onEducationSaved,
  disabled = false,
}: {
  recordId: string;
  blocks: EducationChildBlock[];
  targets: Record<string, { ug?: string; pg?: string }>;
  onTargetChange: (childName: string, side: Side, value: string) => void;
  onEducationSaved: (clientData: Record<string, unknown>) => void;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState<Partial<Record<FieldKey, string>>>({});
  const [baseline, setBaseline] = useState<Partial<Record<FieldKey, string>>>({});
  const [fieldStatus, setFieldStatus] = useState<Partial<Record<FieldKey, FieldStatus>>>({});
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldKey, string>>>({});

  useEffect(() => {
    const next: Partial<Record<FieldKey, string>> = {};
    for (const child of blocks) {
      const stages: [Side, EducationStageView | null][] = [["ug", child.ug], ["pg", child.hasPg ? child.pg : null]];
      for (const [side, stage] of stages) {
        if (!stage) continue;
        for (const kind of ["stream", "destination"] as const) next[fieldKey(child.name, side, kind)] = initialValue(stage, side, kind);
      }
    }
    setDraft(next);
    setBaseline(next);
    setFieldStatus({});
    setFieldErrors({});
    // Reset only when switching clients or refreshed education blocks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordId]);

  const saveField = useCallback(
    async (child: EducationChildBlock, side: Side, kind: Kind, rawValue: string) => {
      const key = fieldKey(child.name, side, kind);
      if (!rawValue || rawValue === (baseline[key] ?? "")) return;

      setFieldStatus((prev) => ({ ...prev, [key]: "saving" }));
      setFieldErrors((prev) => ({ ...prev, [key]: undefined }));

      try {
        const value = kind === "destination" ? normalizeEducationDestination(rawValue) : rawValue;
        const airtableKey =
          kind === "destination"
            ? educationDestinationAirtableKey(child.airtableSlot, side)
            : educationStreamAirtableKey(child.airtableSlot, side);
        const res = await fetch(`/api/airtable/clients/${recordId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fields: { [airtableKey]: value } }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error ?? `Save failed (${res.status})`);
        }
        onEducationSaved(data.client_data);
        setBaseline((prev) => ({ ...prev, [key]: value }));
        setDraft((prev) => ({ ...prev, [key]: value }));
        setFieldStatus((prev) => ({ ...prev, [key]: "saved" }));
      } catch (err) {
        setFieldStatus((prev) => ({ ...prev, [key]: "error" }));
        setFieldErrors((prev) => ({ ...prev, [key]: err instanceof Error ? err.message : "Save failed" }));
      }
    },
    [baseline, onEducationSaved, recordId],
  );

  const selectProps = (child: EducationChildBlock, side: Side, stage: EducationStageView) => (kind: Kind) => {
    const key = fieldKey(child.name, side, kind);
    return {
      value: draft[key] ?? initialValue(stage, side, kind),
      onChange: (value: string) => {
        setDraft((prev) => ({ ...prev, [key]: value }));
        setFieldStatus((prev) => ({ ...prev, [key]: "idle" }));
        if (!disabled && value) void saveField(child, side, kind, value);
      },
      status: fieldStatus[key] ?? "idle",
      error: fieldErrors[key],
      disabled,
    };
  };

  if (!blocks.length) return null;

  return (
    <div className="education-planning-section mt-0">
      {blocks.map((child, idx) => (
        <div className={cn("child-education-block", idx < blocks.length - 1 && "mb-8")} key={child.name}>
          <div className="mb-3 flex items-baseline gap-2">
            <span className="text-base font-semibold text-heading">{child.name}</span>
            {child.age != null && <span className="text-sm text-muted-foreground">Age {child.age}</span>}
          </div>

          <div className="ug-section mb-4">
            <div className="mb-2 text-sm font-medium text-body">Undergraduate</div>
            <StageTable
              stage={child.ug}
              side="ug"
              value={targets[child.name]?.ug ?? ""}
              onChange={(v) => onTargetChange(child.name, "ug", v)}
              select={selectProps(child, "ug", child.ug)}
            />
          </div>

          {child.hasPg && child.pg ? (
            <div className="pg-section">
              <div className="mb-2 text-sm font-medium text-body">Postgraduate</div>
              <StageTable
                stage={child.pg}
                side="pg"
                value={targets[child.name]?.pg ?? ""}
                onChange={(v) => onTargetChange(child.name, "pg", v)}
                select={selectProps(child, "pg", child.pg)}
              />
            </div>
          ) : (
            <div className="text-xs italic text-muted-foreground">No postgraduate education planned for {child.name}.</div>
          )}
        </div>
      ))}
    </div>
  );
}
