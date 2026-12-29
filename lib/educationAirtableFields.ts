export const EDUCATION_DESTINATION_OPTIONS = ["Domestic", "International"] as const;

export type EducationDestination = (typeof EDUCATION_DESTINATION_OPTIONS)[number];

export function educationDestinationAirtableKey(
  childSlot: number,
  side: "ug" | "pg",
): string {
  if (childSlot < 1 || childSlot > 3) {
    throw new Error(`Invalid child slot: ${childSlot}`);
  }
  const suffix =
    side === "ug" ? "graduation_destination" : "post_graduation_destination";
  return `child_${childSlot}_${suffix}`;
}

export function normalizeEducationDestination(raw: string): EducationDestination {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "domestic") return "Domestic";
  if (normalized === "international") return "International";
  throw new Error(`Invalid education destination: ${raw}`);
}

export function destinationSelectValue(raw: string | null | undefined): string {
  if (!raw || raw.trim() === "") return "";
  try {
    return normalizeEducationDestination(raw);
  } catch {
    return "";
  }
}

/** Stream choices; mirror backend-airtable/education_fields.py (UG_STREAMS / PG_STREAMS). */
export const EDUCATION_STREAM_OPTIONS = {
  ug: ["B.Tech", "MBBS", "B.Com", "BBA", "Other"],
  pg: ["M.Tech", "MBA", "MD", "Other"],
} as const;

export function educationStreamAirtableKey(childSlot: number, side: "ug" | "pg"): string {
  if (childSlot < 1 || childSlot > 3) {
    throw new Error(`Invalid child slot: ${childSlot}`);
  }
  return `child_${childSlot}_${side === "ug" ? "graduation_stream" : "post_graduation_stream"}`;
}

const courseKey = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * Value for the stream <select>: the matching option when the stored stream is one of them,
 * the stored text as-is when it isn't (so an existing stream stays the default), or "" when unset.
 */
export function streamSelectValue(raw: string | null | undefined, side: "ug" | "pg"): string {
  if (!raw || raw.trim() === "") return "";
  const hit = EDUCATION_STREAM_OPTIONS[side].find((o) => courseKey(o) === courseKey(raw));
  return hit ?? raw.trim();
}
