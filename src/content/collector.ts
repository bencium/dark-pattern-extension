import type { ControlSignal, PageSnapshot, PriceSignal, TextSignal } from "../shared/types";

const MAX_TEXT_BLOCKS = 260;
const MAX_CONTROLS = 180;
const MAX_PRICES = 120;
const pricePattern = /(?:[$€£]\s?\d+(?:[.,]\d{2})?|\d+(?:[.,]\d{2})?\s?(?:usd|eur|gbp))/i;

export function collectPageSnapshot(documentRef: Document = document): PageSnapshot {
  const location = documentRef.location;

  return {
    url: location.href,
    host: location.host,
    title: documentRef.title,
    textBlocks: collectTextSignals(documentRef),
    controls: collectControlSignals(documentRef),
    prices: collectPriceSignals(documentRef)
  };
}

function collectTextSignals(documentRef: Document): TextSignal[] {
  const signals: TextSignal[] = [];
  const walker = documentRef.createTreeWalker(documentRef.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || shouldSkipElement(parent) || !isVisible(parent)) {
        return NodeFilter.FILTER_REJECT;
      }

      const text = normalizeText(node.textContent ?? "");
      if (text.length < 3 || isLikelySensitiveInputContext(parent)) {
        return NodeFilter.FILTER_REJECT;
      }

      return NodeFilter.FILTER_ACCEPT;
    }
  });

  while (signals.length < MAX_TEXT_BLOCKS && walker.nextNode()) {
    const node = walker.currentNode;
    const parent = node.parentElement;
    const text = normalizeText(node.textContent ?? "");

    if (!parent || !text) {
      continue;
    }

    signals.push({
      text,
      selector: selectorFor(parent)
    });
  }

  return signals;
}

function collectControlSignals(documentRef: Document): ControlSignal[] {
  const controls = Array.from(
    documentRef.querySelectorAll<HTMLElement>(
      "button, a[href], input, select, textarea, [role='button'], [role='link'], [role='checkbox'], [role='radio']"
    )
  );

  const signals: ControlSignal[] = [];

  for (const element of controls) {
    if (signals.length >= MAX_CONTROLS || shouldSkipElement(element) || !isVisible(element)) {
      continue;
    }

    const signal = controlSignalFor(element);
    if (signal && normalizeText(`${signal.text} ${signal.nearbyText}`).length > 0) {
      signals.push(signal);
    }
  }

  return signals;
}

function collectPriceSignals(documentRef: Document): PriceSignal[] {
  return collectTextSignals(documentRef)
    .filter((signal) => pricePattern.test(signal.text))
    .slice(0, MAX_PRICES);
}

function controlSignalFor(element: HTMLElement): ControlSignal | undefined {
  const tagName = element.tagName.toLowerCase();
  const role = element.getAttribute("role");
  const input = element instanceof HTMLInputElement ? element : undefined;
  const type = input?.type.toLowerCase();
  const kind = controlKind(tagName, role, type);

  if (!kind) {
    return undefined;
  }

  const labelText = input ? labelForInput(input) : "";
  const ownText = input ? safeInputLabel(input) : safeElementText(element);
  const nearbyText = nearbyTextFor(element);

  return {
    kind,
    text: normalizeText(`${ownText} ${labelText}`),
    nearbyText,
    disabled: isDisabled(element),
    selector: selectorFor(element),
    ...(typeof input?.checked === "boolean" ? { checked: input.checked } : {})
  };
}

function controlKind(tagName: string, role: string | null, type?: string): ControlSignal["kind"] | undefined {
  if (role === "button" || tagName === "button") {
    return "button";
  }

  if (role === "link" || tagName === "a") {
    return "link";
  }

  if (role === "checkbox" || type === "checkbox") {
    return "checkbox";
  }

  if (role === "radio" || type === "radio") {
    return "radio";
  }

  if (tagName === "select") {
    return "select";
  }

  if (tagName === "input" && ["button", "submit", "reset"].includes(type ?? "")) {
    return "button";
  }

  if (tagName === "textarea" || tagName === "input") {
    return "input";
  }

  return undefined;
}

function safeInputLabel(input: HTMLInputElement): string {
  const type = input.type.toLowerCase();

  if (["button", "submit", "reset"].includes(type)) {
    return normalizeText(input.value);
  }

  return normalizeText(`${input.getAttribute("aria-label") ?? ""} ${input.getAttribute("placeholder") ?? ""}`);
}

function labelForInput(input: HTMLInputElement): string {
  const labels = Array.from(input.labels ?? []);
  const explicitLabel = input.id ? input.ownerDocument.querySelector(`label[for="${cssEscape(input.id)}"]`) : null;
  const allLabels = explicitLabel instanceof HTMLLabelElement ? [...labels, explicitLabel] : labels;

  return normalizeText(allLabels.map((label) => safeElementText(label)).join(" "));
}

function nearbyTextFor(element: HTMLElement): string {
  const parentText = element.parentElement ? safeElementText(element.parentElement) : "";
  const grandParentText = element.parentElement?.parentElement ? safeElementText(element.parentElement.parentElement) : "";
  return normalizeText(`${parentText} ${grandParentText}`).slice(0, 240);
}

function safeElementText(element: Element): string {
  const clone = element.cloneNode(true) as Element;
  for (const field of Array.from(clone.querySelectorAll("input, textarea"))) {
    const fieldElement = field as HTMLInputElement | HTMLTextAreaElement;
    if (!["button", "submit", "reset"].includes((fieldElement.getAttribute("type") ?? "").toLowerCase())) {
      fieldElement.remove();
    }
  }

  return normalizeText(clone.textContent ?? "");
}

function isVisible(element: HTMLElement): boolean {
  const style = window.getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0" && rect.width > 0 && rect.height > 0;
}

function shouldSkipElement(element: Element): boolean {
  const tagName = element.tagName.toLowerCase();
  return ["script", "style", "noscript", "svg", "canvas", "meta", "link"].includes(tagName);
}

function isLikelySensitiveInputContext(element: HTMLElement): boolean {
  return Boolean(element.closest("input, textarea, [contenteditable='true']"));
}

function isDisabled(element: HTMLElement): boolean {
  return element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true";
}

function selectorFor(element: Element): string {
  if (element.id) {
    return `#${cssEscape(element.id)}`;
  }

  const parts: string[] = [];
  let current: Element | null = element;

  while (current && current !== document.body && parts.length < 4) {
    const tagName = current.tagName.toLowerCase();
    const className = Array.from(current.classList).slice(0, 2).map((name) => `.${cssEscape(name)}`).join("");
    const siblings = current.parentElement ? Array.from(current.parentElement.children).filter((child) => child.tagName === current?.tagName) : [];
    const index = siblings.length > 1 ? `:nth-of-type(${siblings.indexOf(current) + 1})` : "";
    parts.unshift(`${tagName}${className}${index}`);
    current = current.parentElement;
  }

  return parts.join(" > ");
}

function cssEscape(value: string): string {
  if (typeof CSS !== "undefined" && CSS.escape) {
    return CSS.escape(value);
  }

  return value.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}
