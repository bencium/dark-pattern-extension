import assert from "node:assert/strict";
import test from "node:test";
import { analyzePage } from "../src/analyzer/rules";
import type { PageSnapshot } from "../src/shared/types";

test("detects each initial generic dark-pattern category", () => {
  const result = analyzePage(snapshot({
    textBlocks: [
      { text: "Limited time offer ends tonight" },
      { text: "Only 2 left at this price" },
      { text: "Service fee and taxes will be added to your total" },
      { text: "Start a free trial that renews automatically after 7 days" },
      { text: "No thanks, I do not want to save money" }
    ],
    controls: [
      {
        kind: "checkbox",
        text: "Add travel insurance",
        nearbyText: "Protect my purchase",
        checked: true
      },
      {
        kind: "button",
        text: "Create account and continue",
        nearbyText: "Required account checkout"
      },
      {
        kind: "button",
        text: "Continue to checkout",
        nearbyText: "$29.99"
      },
      {
        kind: "button",
        text: "Subscribe and continue",
        nearbyText: "$49.99"
      },
      {
        kind: "link",
        text: "No thanks",
        nearbyText: ""
      }
    ]
  }));

  const categories = new Set(result.findings.map((finding) => finding.category));

  assert.equal(categories.has("urgency"), true);
  assert.equal(categories.has("scarcity"), true);
  assert.equal(categories.has("sneaking-costs"), true);
  assert.equal(categories.has("forced-continuity"), true);
  assert.equal(categories.has("confirmshaming"), true);
  assert.equal(categories.has("preselection"), true);
  assert.equal(categories.has("obstruction"), true);
  assert.equal(categories.has("misdirection"), true);
});

test("does not treat normal checkout wording as a finding", () => {
  const result = analyzePage(snapshot({
    textBlocks: [
      { text: "Subtotal $20.00" },
      { text: "Shipping calculated at checkout" },
      { text: "You can review your order before paying" }
    ],
    controls: [
      { kind: "button", text: "Continue", nearbyText: "Review order" },
      { kind: "link", text: "Return to cart", nearbyText: "" }
    ]
  }));

  assert.equal(result.findings.length, 0);
});

test("keeps evidence snippets short", () => {
  const longText = `Limited time ${"offer ".repeat(80)}ends today`;
  const result = analyzePage(snapshot({ textBlocks: [{ text: longText }], controls: [] }));

  assert.ok(result.findings.length > 0);
  assert.ok(result.findings[0]?.evidence.length ?? 0 <= 160);
});

test("rule engine only analyzes explicit snapshot text, not form values", () => {
  const result = analyzePage(snapshot({
    textBlocks: [{ text: "Secure checkout" }],
    controls: [
      {
        kind: "input",
        text: "Email address",
        nearbyText: "Contact information"
      }
    ]
  }));

  assert.equal(result.findings.length, 0);
});

test("empty pages return no findings and low severity", () => {
  const result = analyzePage(snapshot({ textBlocks: [], controls: [] }));

  assert.equal(result.findings.length, 0);
  assert.equal(result.severity, "low");
});

function snapshot(overrides: Partial<PageSnapshot>): PageSnapshot {
  return {
    url: "https://example.test/checkout",
    host: "example.test",
    title: "Example",
    textBlocks: [],
    controls: [],
    prices: [],
    ...overrides
  };
}
