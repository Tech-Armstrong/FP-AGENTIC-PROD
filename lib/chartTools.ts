/** Shared chart styling helpers (Zod schemas live on BarChart/PieChart components). */

import { formatIndianCurrency } from "./formatIndianNumber";

export function formatChartValue(value: number): string {
  return formatIndianCurrency(value);
}

export function getChartPalette(isDark: boolean): string[] {
  return isDark
    ? [
        "#3aaddc",
        "#75cf51",
        "#9da3e2",
        "#78c7eb",
        "#b5e39d",
        "#b8b3ba",
        "#0a8ac4",
        "#55b238",
      ]
    : [
        "#046696",
        "#1f7836",
        "#02025c",
        "#0a8ac4",
        "#75cf51",
        "#7b7a7f",
        "#3aaddc",
        "#3d932b",
      ];
}

export function getBrandAccent(isDark: boolean): string {
  return isDark ? "#3aaddc" : "#046696";
}
