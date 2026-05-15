import type { ExtensionMessage, MessageResponse } from "../shared/messages";
import { severityLabel } from "../shared/severity";
import type { Finding, PageHighlightState, PatternCategory, PopupState, Severity } from "../shared/types";
import { checkCopyForTitle, prioritizeFindings, severityMeaning, signalStrength } from "./findingPresentation";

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

const severityBadge = byId("severityBadge");
const status = byId("status");
const severityMeaningElement = byId("severityMeaning");
const findings = byId("findings");
const enabledSwitch = byId<HTMLInputElement>("enabledSwitch");
const rescanButton = byId<HTMLButtonElement>("rescanButton");
const pauseButton = byId<HTMLButtonElement>("pauseButton");
const clearButton = byId<HTMLButtonElement>("clearButton");
const pageHighlightButton = byId<HTMLButtonElement>("pageHighlightButton");

let currentState: PopupState | undefined;
let currentHighlightState: PageHighlightState | undefined;
let initialScanRequested = false;

void loadState();

rescanButton.addEventListener("click", () => {
  const hasResult = Boolean(currentState?.result);
  void actionWithReload({ type: "RESCAN_TAB" }, hasResult ? "Scan refreshed for this page." : "Scan complete for this page.");
});

enabledSwitch.addEventListener("change", () => {
  void actionWithReload(
    { type: "TOGGLE_EXTENSION_ENABLED", enabled: enabledSwitch.checked },
    enabledSwitch.checked ? "Extension turned on." : "Extension turned off."
  );
});

pauseButton.addEventListener("click", () => {
  const paused = !currentState?.paused;
  void actionWithReload({ type: "TOGGLE_PAUSE_SITE", paused }, paused ? "Scanning paused for this site." : "Scanning resumed for this site.");
});

clearButton.addEventListener("click", () => {
  void actionWithReload({ type: "CLEAR_TAB_RESULT" }, "Current scan result cleared.");
});

pageHighlightButton.addEventListener("click", () => {
  const message: ExtensionMessage = currentHighlightState?.hidden ? { type: "SHOW_PAGE_HIGHLIGHTS" } : { type: "HIDE_PAGE_HIGHLIGHTS" };
  const successMessage = currentHighlightState?.hidden ? "Page highlights shown." : "Page highlights hidden.";
  void actionWithReload(message, successMessage);
});

async function loadState(message?: string): Promise<void> {
  setBusy(true);
  const response = await sendMessage({ type: "GET_POPUP_STATE" });

  if (!response.ok || !("state" in response)) {
    setBusy(false);
    renderError(response.ok ? "Could not load current page state." : response.error);
    return;
  }

  currentState = response.state;
  currentHighlightState = await getHighlightState(response.state);
  setBusy(false);

  if (shouldScanOnPopupOpen(response.state, message)) {
    initialScanRequested = true;
    render(response.state, "Scanning this page...");
    await actionWithReload({ type: "RESCAN_TAB" }, "Scan complete for this page.");
    return;
  }

  render(response.state, message);
}

async function actionWithReload(message: ExtensionMessage, successMessage: string): Promise<void> {
  setBusy(true);
  const response = await sendMessage(message);
  setBusy(false);

  if (!response.ok) {
    renderError(response.error);
    return;
  }

  await loadState(successMessage);
}

async function getHighlightState(state: PopupState): Promise<PageHighlightState | undefined> {
  if (!state.enabled || !state.host || state.paused || !state.result?.findings.length) {
    return undefined;
  }

  const response = await sendMessage({ type: "GET_PAGE_HIGHLIGHT_STATE" });
  return response.ok && "highlightState" in response ? response.highlightState : undefined;
}

function shouldScanOnPopupOpen(state: PopupState, message?: string): boolean {
  return !message && !initialScanRequested && Boolean(state.enabled && state.host && !state.paused && !state.result);
}

function render(state: PopupState, message?: string): void {
  const result = state.result;
  const hasFindings = Boolean(result?.findings.length);
  const canUsePageHighlights = Boolean(state.enabled && state.host && !state.paused && hasFindings && currentHighlightState?.available);

  severityBadge.textContent = !state.enabled ? "Off" : state.paused ? "Paused" : hasFindings ? severityLabel(result?.severity) : "Clear";
  severityBadge.className = `severity ${!state.enabled || state.paused ? "severity-none" : severityClass(result?.severity, hasFindings)}`;

  enabledSwitch.checked = state.enabled;
  pauseButton.textContent = state.paused ? "Resume on this site" : "Pause on this site";
  pageHighlightButton.textContent = currentHighlightState?.hidden ? "Show highlights" : "Hide highlights";
  rescanButton.textContent = result ? "Rescan" : "Scan page";
  rescanButton.disabled = !state.enabled || state.paused || !state.host;
  pauseButton.disabled = !state.enabled || !state.host;
  clearButton.disabled = !state.enabled || !result;
  pageHighlightButton.disabled = !canUsePageHighlights;

  if (!state.enabled) {
    status.textContent = "Extension is off. Turn it on to scan this page.";
    severityMeaningElement.textContent = "";
    findings.replaceChildren();
    return;
  }

  if (!state.host) {
    status.textContent = "This page cannot be scanned by the extension.";
    severityMeaningElement.textContent = "";
    findings.replaceChildren();
    return;
  }

  if (state.paused) {
    status.textContent = `${state.host} is paused. Resume scanning to check this page again.`;
    severityMeaningElement.textContent = "";
    findings.replaceChildren();
    return;
  }

  if (!result) {
    status.textContent = message ?? "This page has not been scanned yet. Run a scan to check this page.";
    severityMeaningElement.textContent = "";
    findings.replaceChildren();
    return;
  }

  status.textContent = message ?? `${result.findings.length} likely issue${result.findings.length === 1 ? "" : "s"} found on ${state.host}.`;
  severityMeaningElement.textContent = hasFindings ? severityMeaning(result.severity) : "";

  if (!hasFindings) {
    findings.replaceChildren(emptyState());
    return;
  }

  const prioritized = prioritizeFindings(result.findings);
  findings.replaceChildren(...findingSections(prioritized.reviewFirst, prioritized.remaining));
}

function findingSections(reviewFirst: Finding[], remaining: Finding[]): HTMLElement[] {
  return [
    ...(reviewFirst.length > 0 ? [findingSection("Review first", reviewFirst, "group-review-first")] : []),
    ...findingGroups(remaining)
  ];
}

function findingGroups(items: Finding[]): HTMLElement[] {
  const grouped = new Map<PatternCategory, Finding[]>();

  for (const item of items) {
    const group = grouped.get(item.category) ?? [];
    group.push(item);
    grouped.set(item.category, group);
  }

  return Array.from(grouped.entries()).map(([category, groupItems]) => findingSection(categoryLabels[category], groupItems));
}

function findingSection(label: string, items: Finding[], extraClass?: string): HTMLElement {
  const section = document.createElement("section");
  section.className = extraClass ? `group ${extraClass}` : "group";

  const heading = document.createElement("h2");
  heading.textContent = label;
  section.append(heading);

  for (const finding of items) {
    section.append(findingCard(finding));
  }

  return section;
}

function findingCard(finding: Finding): HTMLElement {
  const selector = finding.selector;
  const card = selector ? document.createElement("button") : document.createElement("article");
  card.className = selector ? "finding finding-clickable" : "finding";

  if (selector && card instanceof HTMLButtonElement) {
    card.type = "button";
    card.title = "Scroll to this finding on the page";
    card.addEventListener("click", () => {
      void scrollToFinding(selector);
    });
  }

  const title = document.createElement("div");
  title.className = "finding-title";
  title.append(textElement("span", finding.title), severityPill(finding.severity));

  const explanation = textElement("p", finding.explanation);

  const checkCopy = checkCopyForTitle(finding.title);
  const checkRow = checkCopy ? findingCheckRow(checkCopy) : undefined;

  const meta = document.createElement("div");
  meta.className = "meta";
  meta.append(textElement("span", signalStrength(finding.confidence)));

  if (finding.selector) {
    meta.append(textElement("span", finding.selector));
  }

  const evidence = textElement("div", finding.evidence);
  evidence.className = "evidence";

  card.append(title, explanation, ...(checkRow ? [checkRow] : []), meta, evidence);
  return card;
}

function findingCheckRow(copy: string): HTMLElement {
  const row = document.createElement("div");
  row.className = "check-row";
  row.append(textElement("strong", "Check"), textElement("span", copy));
  return row;
}

async function scrollToFinding(selector: string): Promise<void> {
  const response = await sendMessage({ type: "SCROLL_TO_FINDING", selector });

  if (!response.ok) {
    renderError(response.error);
    return;
  }

  status.textContent = "Scrolled to the selected finding on the page.";
}

function severityPill(severity: Severity): HTMLElement {
  const pill = textElement("span", severityLabel(severity));
  pill.className = `severity severity-${severity}`;
  return pill;
}

function emptyState(): HTMLElement {
  const element = document.createElement("section");
  element.className = "status";
  element.textContent = "No likely dark patterns were found in the current page structure.";
  return element;
}

function renderError(message: string): void {
  severityBadge.textContent = "Error";
  severityBadge.className = "severity severity-high";
  status.textContent = message;
}

function setBusy(busy: boolean): void {
  enabledSwitch.disabled = busy;
  rescanButton.disabled = busy;
  pauseButton.disabled = busy;
  clearButton.disabled = busy;
  pageHighlightButton.disabled = busy;
}

function severityClass(severity?: Severity, hasFindings = false): string {
  if (!severity || !hasFindings) {
    return "severity-low";
  }

  return `severity-${severity}`;
}

function textElement<K extends keyof HTMLElementTagNameMap>(tagName: K, text: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tagName);
  element.textContent = text;
  return element;
}

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing popup element: ${id}`);
  }

  return element as T;
}

function sendMessage(message: ExtensionMessage): Promise<MessageResponse> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => {
      resolve((response as MessageResponse | undefined) ?? { ok: false, error: chrome.runtime.lastError?.message ?? "No response" });
    });
  });
}
