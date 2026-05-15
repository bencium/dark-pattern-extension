import type { Finding, Severity } from "../shared/types";

const checkCopyByTitle: Record<string, string> = {
  "Time pressure language": "Check whether the offer still makes sense without the deadline.",
  "Scarcity pressure": "Check whether the limited-availability claim changes the actual value.",
  "Preselected optional choice": "Check whether this option was selected before you chose it.",
  "Fee or total-cost language": "Check the final total before comparing prices.",
  "Price shown near fee language": "Check which fees are included in the price shown.",
  "Account path may be hard to avoid": "Check whether you can continue without creating an account.",
  "Repeated continuation prompts": "Check whether leaving or declining still works as expected.",
  "Automatic renewal or trial language": "Check when billing starts and how cancellation works.",
  "Guilt-based decline wording": "Check whether the decline option still does what you want.",
  "Uneven action wording": "Check both choices before following the more prominent path.",
  "Multiple price-linked actions": "Check which action matches the price or option you intend."
};

const severityMeaningByLevel: Record<Severity, string> = {
  high: "These findings may affect cost, commitment, or ability to decline.",
  medium: "These findings may pressure timing, attention, or comparison.",
  low: "These findings may make choices less clear."
};

export type SignalStrength = "Strong signal" | "Moderate signal" | "Possible signal";

export type PrioritizedFindings = {
  reviewFirst: Finding[];
  remaining: Finding[];
};

export function checkCopyForTitle(title: string): string | undefined {
  return checkCopyByTitle[title];
}

export function knownCheckTitles(): string[] {
  return Object.keys(checkCopyByTitle);
}

export function severityMeaning(severity: Severity): string {
  return severityMeaningByLevel[severity];
}

export function signalStrength(confidence: number): SignalStrength {
  if (confidence >= 0.8) {
    return "Strong signal";
  }

  if (confidence >= 0.65) {
    return "Moderate signal";
  }

  return "Possible signal";
}

export function prioritizeFindings(findings: Finding[]): PrioritizedFindings {
  const highSeverity = findings.filter((finding) => finding.severity === "high");

  if (highSeverity.length > 0) {
    const reviewFirst = new Set(highSeverity);
    return {
      reviewFirst: highSeverity,
      remaining: findings.filter((finding) => !reviewFirst.has(finding))
    };
  }

  const firstMedium = findings.find((finding) => finding.severity === "medium");

  if (!firstMedium) {
    return {
      reviewFirst: [],
      remaining: findings
    };
  }

  return {
    reviewFirst: [firstMedium],
    remaining: findings.filter((finding) => finding !== firstMedium)
  };
}
