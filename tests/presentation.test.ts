import assert from "node:assert/strict";
import test from "node:test";
import { hasUrlChanged } from "../src/content/urlState";
import { checkCopyForTitle, knownCheckTitles, prioritizeFindings, severityMeaning, signalStrength } from "../src/popup/findingPresentation";
import type { Finding, Severity } from "../src/shared/types";

const currentFindingTitles = [
  "Time pressure language",
  "Scarcity pressure",
  "Preselected optional choice",
  "Fee or total-cost language",
  "Price shown near fee language",
  "Account path may be hard to avoid",
  "Repeated continuation prompts",
  "Automatic renewal or trial language",
  "Guilt-based decline wording",
  "Uneven action wording",
  "Multiple price-linked actions"
];

test("provides check copy for every current finding title", () => {
  assert.equal(JSON.stringify(knownCheckTitles().sort()), JSON.stringify([...currentFindingTitles].sort()));

  for (const title of currentFindingTitles) {
    assert.equal(typeof checkCopyForTitle(title), "string");
  }
});

test("omits check copy for unknown finding titles", () => {
  assert.equal(checkCopyForTitle("New future finding title"), undefined);
});

test("maps confidence scores to signal strength bands", () => {
  assert.equal(signalStrength(0.91), "Strong signal");
  assert.equal(signalStrength(0.8), "Strong signal");
  assert.equal(signalStrength(0.72), "Moderate signal");
  assert.equal(signalStrength(0.65), "Moderate signal");
  assert.equal(signalStrength(0.64), "Possible signal");
});

test("provides severity meaning copy for each severity", () => {
  assert.equal(severityMeaning("high"), "These findings may affect cost, commitment, or ability to decline.");
  assert.equal(severityMeaning("medium"), "These findings may pressure timing, attention, or comparison.");
  assert.equal(severityMeaning("low"), "These findings may make choices less clear.");
});

test("moves all high severity findings into review first", () => {
  const highOne = finding("high", "High one");
  const medium = finding("medium", "Medium");
  const highTwo = finding("high", "High two");
  const low = finding("low", "Low");
  const prioritized = prioritizeFindings([highOne, medium, highTwo, low]);

  assert.equal(JSON.stringify(prioritized.reviewFirst.map((item) => item.title)), JSON.stringify(["High one", "High two"]));
  assert.equal(JSON.stringify(prioritized.remaining.map((item) => item.title)), JSON.stringify(["Medium", "Low"]));
});

test("moves the top medium finding into review first when no high findings exist", () => {
  const low = finding("low", "Low");
  const mediumOne = finding("medium", "Medium one");
  const mediumTwo = finding("medium", "Medium two");
  const prioritized = prioritizeFindings([low, mediumOne, mediumTwo]);

  assert.equal(JSON.stringify(prioritized.reviewFirst.map((item) => item.title)), JSON.stringify(["Medium one"]));
  assert.equal(JSON.stringify(prioritized.remaining.map((item) => item.title)), JSON.stringify(["Low", "Medium two"]));
});

test("hides review first for low-only findings", () => {
  const lowOne = finding("low", "Low one");
  const lowTwo = finding("low", "Low two");
  const prioritized = prioritizeFindings([lowOne, lowTwo]);

  assert.equal(prioritized.reviewFirst.length, 0);
  assert.equal(JSON.stringify(prioritized.remaining.map((item) => item.title)), JSON.stringify(["Low one", "Low two"]));
});

test("detects any URL change", () => {
  assert.equal(hasUrlChanged("https://example.test/cart", "https://example.test/cart"), false);
  assert.equal(hasUrlChanged("https://example.test/cart", "https://example.test/checkout"), true);
  assert.equal(hasUrlChanged("https://example.test/cart", "https://example.test/cart#details"), true);
});

function finding(severity: Severity, title: string): Finding {
  return {
    category: "misdirection",
    severity,
    title,
    explanation: "Example explanation.",
    evidence: "Example evidence",
    confidence: 0.72,
    selector: "#example"
  };
}
