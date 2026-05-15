import { severityLabel } from "../shared/severity";
import type { Finding, PageHighlightState, PatternCategory, ScanResult } from "../shared/types";

export type HighlightableFinding = Finding & {
  selector: string;
};

export type PageHighlighter = {
  updateResult(result: ScanResult): void;
  clear(): void;
  hide(): PageHighlightState;
  show(): PageHighlightState;
  scrollToSelector(selector: string): boolean;
  getState(): PageHighlightState;
};

const MAX_PAGE_HIGHLIGHTS = 12;
const ROOT_ID = "__ux-dark-pattern-highlights";

const categoryLabels: Record<PatternCategory, string> = {
  urgency: "Urgency",
  scarcity: "Scarcity",
  preselection: "Preselection",
  "sneaking-costs": "Sneaking costs",
  obstruction: "Obstruction",
  "forced-continuity": "Forced continuity",
  confirmshaming: "Confirmshaming",
  misdirection: "Misdirection"
};

export function selectHighlightableFindings(findings: Finding[], limit = MAX_PAGE_HIGHLIGHTS): HighlightableFinding[] {
  return findings
    .filter((finding): finding is HighlightableFinding => Boolean(finding.selector?.trim()))
    .slice(0, limit);
}

export function createPageHighlighter(documentRef: Document = document): PageHighlighter {
  let latestResult: ScanResult | undefined;
  let hidden = false;
  let rootHost: HTMLElement | undefined;
  let shadowRoot: ShadowRoot | undefined;
  let renderFrame: number | undefined;

  function updateResult(result: ScanResult): void {
    latestResult = result;

    if (hidden) {
      clearRenderedHighlights();
      return;
    }

    render();
  }

  function clear(): void {
    latestResult = undefined;
    hidden = false;
    clearRenderedHighlights();
  }

  function hide(): PageHighlightState {
    hidden = true;
    clearRenderedHighlights();
    return getState();
  }

  function show(): PageHighlightState {
    hidden = false;
    render();
    return getState();
  }

  function scrollToSelector(selector: string): boolean {
    const target = elementForSelector(selector);

    if (!target) {
      return false;
    }

    target.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "center",
      inline: "nearest"
    });

    if (!hidden) {
      scheduleRender();
    }

    window.setTimeout(() => {
      flashTarget(target);
    }, prefersReducedMotion() ? 0 : 350);

    return true;
  }

  function getState(): PageHighlightState {
    const highlightableCount = latestResult ? countVisibleHighlightTargets(latestResult.findings) : 0;

    return {
      available: highlightableCount > 0,
      visible: Boolean(!hidden && shadowRoot && shadowRoot.querySelector("[data-highlight-item]")),
      hidden,
      highlightableCount
    };
  }

  function scheduleRender(): void {
    if (renderFrame !== undefined) {
      return;
    }

    renderFrame = window.requestAnimationFrame(() => {
      renderFrame = undefined;
      render();
    });
  }

  function render(): void {
    if (!latestResult || hidden) {
      clearRenderedHighlights();
      return;
    }

    const highlightTargets = resolveHighlightTargets(latestResult.findings);

    if (highlightTargets.length === 0) {
      clearRenderedHighlights();
      return;
    }

    const overlayRoot = ensureOverlayRoot();
    const fragment = documentRef.createDocumentFragment();

    for (const { finding, target } of highlightTargets) {
      const exactRect = rectFor(target);

      if (!exactRect) {
        continue;
      }

      const contextElement = nearestContextElement(target);
      const contextRect = contextElement && contextElement !== target ? rectFor(contextElement) : undefined;

      if (contextRect) {
        fragment.append(createBox(contextRect, "context", finding.severity));
      }

      fragment.append(createBox(exactRect, "exact", finding.severity), createLabel(exactRect, finding));
    }

    overlayRoot.replaceChildren(fragment);
  }

  function ensureOverlayRoot(): HTMLElement {
    if (shadowRoot) {
      const existingRoot = shadowRoot.querySelector<HTMLElement>(".uxdp-overlay");
      if (existingRoot) {
        return existingRoot;
      }
    }

    rootHost = documentRef.querySelector<HTMLElement>(`[data-ux-dark-pattern-root="true"]`) ?? documentRef.createElement("div");
    rootHost.id = ROOT_ID;
    rootHost.dataset.uxDarkPatternRoot = "true";
    rootHost.style.position = "fixed";
    rootHost.style.inset = "0";
    rootHost.style.zIndex = "2147483647";
    rootHost.style.pointerEvents = "none";

    if (!rootHost.parentElement) {
      documentRef.documentElement.append(rootHost);
    }

    shadowRoot = rootHost.shadowRoot ?? rootHost.attachShadow({ mode: "open" });
    shadowRoot.replaceChildren(createStyleElement(), createOverlayElement());
    window.addEventListener("scroll", scheduleRender, true);
    window.addEventListener("resize", scheduleRender);

    return shadowRoot.querySelector<HTMLElement>(".uxdp-overlay")!;
  }

  function clearRenderedHighlights(): void {
    if (renderFrame !== undefined) {
      window.cancelAnimationFrame(renderFrame);
      renderFrame = undefined;
    }

    shadowRoot?.querySelector(".uxdp-overlay")?.replaceChildren();
  }

  function elementForSelector(selector: string): Element | undefined {
    try {
      const element = documentRef.querySelector(selector);
      return element && isVisibleElement(element) ? element : undefined;
    } catch {
      return undefined;
    }
  }

  function countVisibleHighlightTargets(findings: Finding[]): number {
    return resolveHighlightTargets(findings).length;
  }

  function resolveHighlightTargets(findings: Finding[]): Array<{ finding: HighlightableFinding; target: Element }> {
    const targets: Array<{ finding: HighlightableFinding; target: Element }> = [];

    for (const finding of selectHighlightableFindings(findings, findings.length)) {
      const target = elementForSelector(finding.selector);
      if (target) {
        targets.push({ finding, target });
      }

      if (targets.length >= MAX_PAGE_HIGHLIGHTS) {
        break;
      }
    }

    return targets;
  }

  function flashTarget(target: Element): void {
    const rect = rectFor(target);

    if (!rect) {
      return;
    }

    const overlayRoot = ensureOverlayRoot();
    const focusBox = createFocusBox(rect);
    overlayRoot.querySelectorAll("[data-focus-item]").forEach((item) => item.remove());
    overlayRoot.append(focusBox);

    window.setTimeout(() => {
      focusBox.style.opacity = "0";
      window.setTimeout(() => {
        focusBox.remove();
      }, 280);
    }, 1200);
  }

  return {
    updateResult,
    clear,
    hide,
    show,
    scrollToSelector,
    getState
  };
}

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function createStyleElement(): HTMLStyleElement {
  const style = document.createElement("style");
  style.textContent = `
    :host {
      all: initial;
      color-scheme: light;
      pointer-events: none;
    }

    .uxdp-overlay {
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      pointer-events: none;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }

    .uxdp-box {
      position: fixed;
      border-radius: 7px;
      pointer-events: none;
      box-sizing: border-box;
    }

    .uxdp-box-exact {
      border: 3px solid var(--uxdp-color);
      box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.86), 0 8px 24px rgba(24, 32, 47, 0.2);
    }

    .uxdp-box-context {
      border: 2px solid var(--uxdp-soft-color);
      background: var(--uxdp-fill-color);
    }

    .uxdp-box-focus {
      border: 4px solid #18202f;
      box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.92), 0 10px 30px rgba(24, 32, 47, 0.26);
      opacity: 1;
      transition: opacity 260ms ease;
    }

    .uxdp-label {
      position: fixed;
      max-width: 220px;
      border: 1px solid rgba(24, 32, 47, 0.22);
      border-radius: 6px;
      padding: 4px 7px;
      background: #ffffff;
      color: #18202f;
      box-shadow: 0 8px 18px rgba(24, 32, 47, 0.2);
      font-size: 12px;
      font-weight: 800;
      line-height: 1.25;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      pointer-events: none;
      box-sizing: border-box;
    }
  `;

  return style;
}

function createOverlayElement(): HTMLDivElement {
  const overlay = document.createElement("div");
  overlay.className = "uxdp-overlay";
  return overlay;
}

function createBox(rect: DOMRect, kind: "exact" | "context", severity: Finding["severity"]): HTMLDivElement {
  const box = document.createElement("div");
  box.className = `uxdp-box uxdp-box-${kind}`;
  box.dataset.highlightItem = "true";
  applySeverityColors(box, severity);
  setRectStyles(box, expandedRect(rect, kind === "exact" ? 3 : 7));
  return box;
}

function createFocusBox(rect: DOMRect): HTMLDivElement {
  const box = document.createElement("div");
  box.className = "uxdp-box uxdp-box-focus";
  box.dataset.focusItem = "true";
  setRectStyles(box, expandedRect(rect, 6));
  return box;
}

function createLabel(rect: DOMRect, finding: Finding): HTMLDivElement {
  const label = document.createElement("div");
  label.className = "uxdp-label";
  label.dataset.highlightItem = "true";
  label.textContent = `${categoryLabels[finding.category]} ${severityLabel(finding.severity)}`;
  applySeverityColors(label, finding.severity);

  const labelTop = rect.top >= 30 ? rect.top - 28 : rect.bottom + 6;
  const labelLeft = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - 232));

  label.style.left = `${Math.round(labelLeft)}px`;
  label.style.top = `${Math.round(Math.max(8, labelTop))}px`;

  return label;
}

function applySeverityColors(element: HTMLElement, severity: Finding["severity"]): void {
  const color = severity === "high" ? "#b4332a" : severity === "medium" ? "#9a6a00" : "#2e7d59";
  const softColor = severity === "high" ? "rgba(180, 51, 42, 0.38)" : severity === "medium" ? "rgba(154, 106, 0, 0.34)" : "rgba(46, 125, 89, 0.34)";
  const fillColor = severity === "high" ? "rgba(180, 51, 42, 0.08)" : severity === "medium" ? "rgba(154, 106, 0, 0.08)" : "rgba(46, 125, 89, 0.08)";

  element.style.setProperty("--uxdp-color", color);
  element.style.setProperty("--uxdp-soft-color", softColor);
  element.style.setProperty("--uxdp-fill-color", fillColor);
}

function setRectStyles(element: HTMLElement, rect: DOMRect): void {
  element.style.left = `${Math.round(rect.left)}px`;
  element.style.top = `${Math.round(rect.top)}px`;
  element.style.width = `${Math.round(rect.width)}px`;
  element.style.height = `${Math.round(rect.height)}px`;
}

function expandedRect(rect: DOMRect, amount: number): DOMRect {
  const left = Math.max(0, rect.left - amount);
  const top = Math.max(0, rect.top - amount);
  const right = Math.min(window.innerWidth, rect.right + amount);
  const bottom = Math.min(window.innerHeight, rect.bottom + amount);
  return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
}

function rectFor(element: Element): DOMRect | undefined {
  const rects = Array.from(element.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0);

  if (rects.length === 0) {
    return undefined;
  }

  const left = Math.min(...rects.map((rect) => rect.left));
  const top = Math.min(...rects.map((rect) => rect.top));
  const right = Math.max(...rects.map((rect) => rect.right));
  const bottom = Math.max(...rects.map((rect) => rect.bottom));

  return new DOMRect(left, top, right - left, bottom - top);
}

function nearestContextElement(target: Element): Element | undefined {
  let current = target.parentElement;
  let fallback: Element | undefined;
  let depth = 0;

  while (current && current !== document.body && current !== document.documentElement && depth < 8) {
    if (isVisibleElement(current)) {
      fallback ??= current;

      if (isMeaningfulContext(current)) {
        return current;
      }
    }

    current = current.parentElement;
    depth += 1;
  }

  return fallback;
}

function isMeaningfulContext(element: Element): boolean {
  const tagName = element.tagName.toLowerCase();
  const role = element.getAttribute("role") ?? "";
  const markerText = `${element.id} ${element.className}`.toLowerCase();

  return (
    ["article", "aside", "dialog", "fieldset", "form", "li", "section", "td", "tr"].includes(tagName) ||
    ["dialog", "group", "listitem", "radiogroup", "region"].includes(role) ||
    /\b(card|cart|checkout|drawer|item|modal|offer|option|panel|plan|price|product|row|summary|tile)\b/.test(markerText)
  );
}

function isVisibleElement(element: Element): boolean {
  const style = window.getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0" && rect.width > 0 && rect.height > 0;
}
