import type { Finding, Severity } from "./types";

const severityRank: Record<Severity, number> = {
  low: 1,
  medium: 2,
  high: 3
};

export function highestSeverity(findings: Finding[]): Severity {
  return findings.reduce<Severity>((highest, finding) => {
    return severityRank[finding.severity] > severityRank[highest] ? finding.severity : highest;
  }, "low");
}

export function severityLabel(severity?: Severity): string {
  if (!severity) {
    return "No scan";
  }

  if (severity === "medium") {
    return "Medium";
  }

  if (severity === "high") {
    return "High";
  }

  return "Low";
}

export function badgeText(severity?: Severity, findingCount = 0): string {
  if (!severity || findingCount === 0) {
    return "";
  }

  return severity === "medium" ? "MED" : severity.toUpperCase();
}

export function badgeColor(severity?: Severity): string {
  if (severity === "high") {
    return "#B4332A";
  }

  if (severity === "medium") {
    return "#9A6A00";
  }

  if (severity === "low") {
    return "#2E7D59";
  }

  return "#6B7280";
}
