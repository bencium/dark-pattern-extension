import assert from "node:assert/strict";
import test from "node:test";
import { selectHighlightableFindings } from "../src/content/highlighter";
import type { Finding } from "../src/shared/types";

test("highlight selection skips findings without selectors", () => {
  const selected = selectHighlightableFindings([
    finding({ selector: "button" }),
    finding({}),
    finding({ selector: "   " }),
    finding({ selector: "#trial" })
  ]);

  assert.equal(JSON.stringify(selected.map((item) => item.selector)), JSON.stringify(["button", "#trial"]));
});

test("highlight selection caps findings at twelve", () => {
  const selected = selectHighlightableFindings(
    Array.from({ length: 15 }, (_, index) => finding({ selector: `.item-${index}` }))
  );

  assert.equal(selected.length, 12);
  assert.equal(selected.at(0)?.selector, ".item-0");
  assert.equal(selected.at(-1)?.selector, ".item-11");
});

test("highlight selection preserves existing result order", () => {
  const selected = selectHighlightableFindings([
    finding({ title: "High confidence", selector: "#high", confidence: 0.9 }),
    finding({ title: "Low confidence", selector: "#low", confidence: 0.2 }),
    finding({ title: "Medium confidence", selector: "#medium", confidence: 0.6 })
  ]);

  assert.equal(JSON.stringify(selected.map((item) => item.title)), JSON.stringify(["High confidence", "Low confidence", "Medium confidence"]));
});

function finding(overrides: Partial<Finding>): Finding {
  return {
    category: "forced-continuity",
    severity: "high",
    title: "Automatic renewal or trial language",
    explanation: "This page may involve a future charge.",
    evidence: "Start a free trial that renews automatically",
    confidence: 0.82,
    ...overrides
  };
}
