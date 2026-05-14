import { highestSeverity } from "../shared/severity";
import type { ControlSignal, Finding, PageSnapshot, PatternCategory, ScanResult, Severity, TextSignal } from "../shared/types";

type RuleMatch = Omit<Finding, "confidence"> & {
  confidence: number;
};

type RuleDefinition = {
  category: PatternCategory;
  run(snapshot: PageSnapshot): RuleMatch[];
};

const MAX_FINDINGS_PER_CATEGORY = 4;

const urgencyTerms = [
  /\bends?\s+(soon|today|tonight)\b/i,
  /\bexpires?\s+(soon|today|tonight|in)\b/i,
  /\blimited\s+time\b/i,
  /\blast\s+chance\b/i,
  /\bact\s+now\b/i,
  /\b\d{1,2}\s*:\s*\d{2}\s*(:\s*\d{2})?\b/,
  /\b\d+\s*(minutes?|mins?|hours?|hrs?)\s+left\b/i
];

const scarcityTerms = [
  /\bonly\s+\d+\s+(left|remaining|available)\b/i,
  /\b\d+\s+(left|remaining|available)\b/i,
  /\bselling\s+fast\b/i,
  /\bin\s+high\s+demand\b/i,
  /\b\d+\s+people\s+(are\s+)?(viewing|watching|looking)\b/i,
  /\bpopular\s+right\s+now\b/i
];

const feeTerms = [
  /\b(service|processing|platform|booking|resort|cleaning|delivery|convenience)\s+fee\b/i,
  /\bfees?\b/i,
  /\btaxes?\b/i,
  /\bcharges?\b/i,
  /\btotal\b/i
];

const forcedContinuityTerms = [
  /\bfree\s+trial\b/i,
  /\bauto[-\s]?renew/i,
  /\brenews?\s+automatically\b/i,
  /\bsubscription\b/i,
  /\bcancel\s+anytime\b/i,
  /\bafter\s+\d+\s+(days?|months?)\b/i,
  /\bthen\s+\$?\d/i
];

const confirmshamingTerms = [
  /\bno\s+thanks?,?\s+i\s+(hate|dislike|do\s+not\s+want|don't\s+want|prefer)\b/i,
  /\bi\s+do\s+not\s+want\s+to\s+save\b/i,
  /\bmiss\s+out\b/i,
  /\bpay\s+full\s+price\b/i,
  /\bnot\s+interested\s+in\s+saving\b/i
];

const purchaseTerms = /\b(buy|book|reserve|checkout|continue|subscribe|start trial|complete|pay|place order)\b/i;
const declineTerms = /\b(no thanks|decline|skip|cancel|not now|continue without|maybe later)\b/i;
const accountTerms = /\b(create account|sign up|register|log in|login|required account|continue with account)\b/i;
const pricePattern = /(?:[$€£]\s?\d+(?:[.,]\d{2})?|\d+(?:[.,]\d{2})?\s?(?:usd|eur|gbp))/i;

export function analyzePage(snapshot: PageSnapshot, now = new Date()): ScanResult {
  const findings = dedupeFindings(rules.flatMap((rule) => rule.run(snapshot)));

  return {
    tabUrlHost: snapshot.host,
    scannedAt: now.toISOString(),
    severity: findings.length > 0 ? highestSeverity(findings) : "low",
    findings
  };
}

const rules: RuleDefinition[] = [
  {
    category: "urgency",
    run(snapshot) {
      return textMatches(snapshot, urgencyTerms, {
        category: "urgency",
        severity: "medium",
        title: "Time pressure language",
        explanation: "This page may be pressuring you to decide quickly instead of giving you time to compare options.",
        confidence: 0.78
      });
    }
  },
  {
    category: "scarcity",
    run(snapshot) {
      return textMatches(snapshot, scarcityTerms, {
        category: "scarcity",
        severity: "medium",
        title: "Scarcity pressure",
        explanation: "This page may be using limited availability claims to make the choice feel more urgent.",
        confidence: 0.76
      });
    }
  },
  {
    category: "preselection",
    run(snapshot) {
      return snapshot.controls
        .filter((control) => {
          if (!control.checked || (control.kind !== "checkbox" && control.kind !== "radio")) {
            return false;
          }

          const combined = normalizeText(`${control.text} ${control.nearbyText}`);
          return /\b(add|extra|protect|insurance|coverage|subscribe|trial|warranty|donation|marketing|updates|newsletter|bundle|priority)\b/i.test(combined);
        })
        .map((control) => ({
          category: "preselection",
          severity: "high",
          title: "Preselected optional choice",
          explanation: "An optional add-on or subscription-like choice appears to be selected before you actively choose it.",
          evidence: snippet(`${control.text} ${control.nearbyText}`),
          confidence: 0.86,
          ...(control.selector ? { selector: control.selector } : {})
        }));
    }
  },
  {
    category: "sneaking-costs",
    run(snapshot) {
      const feeFindings = textMatches(snapshot, feeTerms, {
        category: "sneaking-costs",
        severity: "medium",
        title: "Fee or total-cost language",
        explanation: "This page mentions fees, charges, taxes, or totals that can make the final price different from the first price shown.",
        confidence: 0.68
      });

      const priceContext = snapshot.prices
        .filter((price) => feeTerms.some((term) => term.test(price.text)))
        .map((price) => ({
          category: "sneaking-costs" as const,
          severity: "medium" as const,
          title: "Price shown near fee language",
          explanation: "A visible price is connected to fee or total-cost wording, so the final amount may need closer review.",
          evidence: snippet(price.text),
          confidence: 0.72,
          ...(price.selector ? { selector: price.selector } : {})
        }));

      return [...feeFindings, ...priceContext];
    }
  },
  {
    category: "obstruction",
    run(snapshot) {
      const findings: RuleMatch[] = [];
      const accountControls = snapshot.controls.filter((control) => accountTerms.test(control.text) || accountTerms.test(control.nearbyText));
      const declineControls = snapshot.controls.filter((control) => declineTerms.test(control.text));
      const purchaseControls = snapshot.controls.filter((control) => purchaseTerms.test(control.text));

      const requiredAccountControls = accountControls.filter((control) => /\brequired\b/i.test(`${control.text} ${control.nearbyText}`));
      if (accountControls.length > 0 && purchaseControls.length > 0 && (declineControls.length === 0 || requiredAccountControls.length > 0)) {
        const selector = (requiredAccountControls[0] ?? accountControls[0])?.selector;
        findings.push({
          category: "obstruction",
          severity: "medium",
          title: "Account path may be hard to avoid",
          explanation: "The page emphasizes continuing or creating an account, and the account path may be required or hard to avoid.",
          evidence: snippet((requiredAccountControls.length > 0 ? requiredAccountControls : accountControls).map((control) => control.text || control.nearbyText).join(" ")),
          confidence: 0.7,
          ...(selector ? { selector } : {})
        });
      }

      const repeatedPrompts = countMatchingControls(snapshot.controls, /\b(continue|keep|stay|are you sure|one more step)\b/i);
      if (repeatedPrompts >= 4) {
        findings.push({
          category: "obstruction",
          severity: "low",
          title: "Repeated continuation prompts",
          explanation: "Several prompts ask you to continue or stay, which may make leaving or declining feel harder.",
          evidence: `${repeatedPrompts} continuation-style controls found`,
          confidence: 0.58
        });
      }

      return findings;
    }
  },
  {
    category: "forced-continuity",
    run(snapshot) {
      return textMatches(snapshot, forcedContinuityTerms, {
        category: "forced-continuity",
        severity: "high",
        title: "Automatic renewal or trial language",
        explanation: "This page may involve a trial, subscription, or automatic renewal that could create future charges.",
        confidence: 0.82
      });
    }
  },
  {
    category: "confirmshaming",
    run(snapshot) {
      return textMatches(snapshot, confirmshamingTerms, {
        category: "confirmshaming",
        severity: "medium",
        title: "Guilt-based decline wording",
        explanation: "The page may be framing refusal in a negative or guilt-based way instead of offering a neutral choice.",
        confidence: 0.8
      });
    }
  },
  {
    category: "misdirection",
    run(snapshot) {
      const findings: RuleMatch[] = [];
      const purchaseControls = snapshot.controls.filter((control) => purchaseTerms.test(control.text));
      const declineControls = snapshot.controls.filter((control) => declineTerms.test(control.text));

      if (purchaseControls.length > 0 && declineControls.length > 0) {
        const shortDeclines = declineControls.filter((control) => control.text.length <= 12);
        const longPurchase = purchaseControls.filter((control) => control.text.length >= 14);

        if (shortDeclines.length > 0 && longPurchase.length > 0) {
          const selector = longPurchase[0]?.selector ?? shortDeclines[0]?.selector;
          findings.push({
            category: "misdirection",
            severity: "low",
            title: "Uneven action wording",
            explanation: "The accepting path appears more descriptive than the declining path, which may steer attention toward one choice.",
            evidence: snippet(`${longPurchase[0]?.text ?? ""} / ${shortDeclines[0]?.text ?? ""}`),
            confidence: 0.55,
            ...(selector ? { selector } : {})
          });
        }
      }

      const dangerNearPurchase = snapshot.controls.filter((control) => purchaseTerms.test(control.text) && pricePattern.test(control.nearbyText));
      if (dangerNearPurchase.length >= 2) {
        findings.push({
          category: "misdirection",
          severity: "low",
          title: "Multiple price-linked actions",
          explanation: "Several action controls appear near prices, which may make comparison or choice hierarchy harder to understand.",
          evidence: `${dangerNearPurchase.length} price-linked action controls found`,
          confidence: 0.52
        });
      }

      return findings;
    }
  }
];

function textMatches(
  snapshot: PageSnapshot,
  terms: RegExp[],
  base: Omit<RuleMatch, "evidence" | "selector">
): RuleMatch[] {
  const matches: RuleMatch[] = [];

  for (const block of snapshot.textBlocks) {
    if (terms.some((term) => term.test(block.text))) {
      matches.push({
        ...base,
        evidence: snippet(block.text),
        ...(block.selector ? { selector: block.selector } : {})
      });
    }
  }

  return matches;
}

function dedupeFindings(findings: RuleMatch[]): Finding[] {
  const seen = new Set<string>();
  const counts = new Map<PatternCategory, number>();
  const ordered = [...findings].sort((a, b) => b.confidence - a.confidence);
  const deduped: Finding[] = [];

  for (const finding of ordered) {
    const categoryCount = counts.get(finding.category) ?? 0;
    const key = `${finding.category}:${finding.title}:${finding.evidence.toLowerCase()}`;

    if (seen.has(key) || categoryCount >= MAX_FINDINGS_PER_CATEGORY) {
      continue;
    }

    seen.add(key);
    counts.set(finding.category, categoryCount + 1);
    deduped.push({
      ...finding,
      confidence: Math.min(0.99, Math.max(0.1, Number(finding.confidence.toFixed(2))))
    });
  }

  return deduped.sort((a, b) => severityWeight(b.severity) - severityWeight(a.severity) || b.confidence - a.confidence);
}

function countMatchingControls(controls: ControlSignal[], term: RegExp): number {
  return controls.filter((control) => term.test(control.text) || term.test(control.nearbyText)).length;
}

function snippet(value: string): string {
  const normalized = normalizeText(value);
  return normalized.length > 160 ? `${normalized.slice(0, 157)}...` : normalized;
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function severityWeight(severity: Severity): number {
  if (severity === "high") {
    return 3;
  }

  if (severity === "medium") {
    return 2;
  }

  return 1;
}
