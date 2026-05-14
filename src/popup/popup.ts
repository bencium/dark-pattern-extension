import type { ExtensionMessage, MessageResponse } from "../shared/messages";
import { severityLabel } from "../shared/severity";
import type { Finding, PatternCategory, PopupState, Severity } from "../shared/types";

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
const findings = byId("findings");
const rescanButton = byId<HTMLButtonElement>("rescanButton");
const pauseButton = byId<HTMLButtonElement>("pauseButton");
const clearButton = byId<HTMLButtonElement>("clearButton");

let currentState: PopupState | undefined;

void loadState();

rescanButton.addEventListener("click", () => {
  void actionWithReload({ type: "RESCAN_TAB" }, "Requested a fresh scan for this page.");
});

pauseButton.addEventListener("click", () => {
  const paused = !currentState?.paused;
  void actionWithReload({ type: "TOGGLE_PAUSE_SITE", paused }, paused ? "Scanning paused for this site." : "Scanning resumed for this site.");
});

clearButton.addEventListener("click", () => {
  void actionWithReload({ type: "CLEAR_TAB_RESULT" }, "Current scan result cleared.");
});

async function loadState(message?: string): Promise<void> {
  setBusy(true);
  const response = await sendMessage({ type: "GET_POPUP_STATE" });
  setBusy(false);

  if (!response.ok || !("state" in response)) {
    renderError(response.ok ? "Could not load current page state." : response.error);
    return;
  }

  currentState = response.state;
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

function render(state: PopupState, message?: string): void {
  const result = state.result;
  const hasFindings = Boolean(result?.findings.length);

  severityBadge.textContent = state.paused ? "Paused" : hasFindings ? severityLabel(result?.severity) : "Clear";
  severityBadge.className = `severity ${state.paused ? "severity-none" : severityClass(result?.severity, hasFindings)}`;

  pauseButton.textContent = state.paused ? "Resume on this site" : "Pause on this site";
  rescanButton.disabled = state.paused || !state.host;
  pauseButton.disabled = !state.host;
  clearButton.disabled = !result;

  if (!state.host) {
    status.textContent = "This page cannot be scanned by the extension.";
    findings.replaceChildren();
    return;
  }

  if (state.paused) {
    status.textContent = `${state.host} is paused. Resume scanning to check this page again.`;
    findings.replaceChildren();
    return;
  }

  if (!result) {
    status.textContent = message ?? "Waiting for the first scan result on this page.";
    findings.replaceChildren();
    return;
  }

  status.textContent = message ?? `${result.findings.length} likely issue${result.findings.length === 1 ? "" : "s"} found on ${state.host}.`;

  if (!hasFindings) {
    findings.replaceChildren(emptyState());
    return;
  }

  findings.replaceChildren(...findingGroups(result.findings));
}

function findingGroups(items: Finding[]): HTMLElement[] {
  const grouped = new Map<PatternCategory, Finding[]>();

  for (const item of items) {
    const group = grouped.get(item.category) ?? [];
    group.push(item);
    grouped.set(item.category, group);
  }

  return Array.from(grouped.entries()).map(([category, groupItems]) => {
    const section = document.createElement("section");
    section.className = "group";

    const heading = document.createElement("h2");
    heading.textContent = categoryLabels[category];
    section.append(heading);

    for (const finding of groupItems) {
      section.append(findingCard(finding));
    }

    return section;
  });
}

function findingCard(finding: Finding): HTMLElement {
  const article = document.createElement("article");
  article.className = "finding";

  const title = document.createElement("div");
  title.className = "finding-title";
  title.append(textElement("span", finding.title), severityPill(finding.severity));

  const explanation = textElement("p", finding.explanation);

  const meta = document.createElement("div");
  meta.className = "meta";
  meta.append(textElement("span", `Confidence ${Math.round(finding.confidence * 100)}%`));

  if (finding.selector) {
    meta.append(textElement("span", finding.selector));
  }

  const evidence = textElement("div", finding.evidence);
  evidence.className = "evidence";

  article.append(title, explanation, meta, evidence);
  return article;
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
  rescanButton.disabled = busy;
  pauseButton.disabled = busy;
  clearButton.disabled = busy;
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
