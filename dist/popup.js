"use strict";
(() => {
  // src/shared/severity.ts
  function severityLabel(severity) {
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

  // src/popup/findingPresentation.ts
  var checkCopyByTitle = {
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
  var severityMeaningByLevel = {
    high: "These findings may affect cost, commitment, or ability to decline.",
    medium: "These findings may pressure timing, attention, or comparison.",
    low: "These findings may make choices less clear."
  };
  function checkCopyForTitle(title) {
    return checkCopyByTitle[title];
  }
  function severityMeaning(severity) {
    return severityMeaningByLevel[severity];
  }
  function signalStrength(confidence) {
    if (confidence >= 0.8) {
      return "Strong signal";
    }
    if (confidence >= 0.65) {
      return "Moderate signal";
    }
    return "Possible signal";
  }
  function prioritizeFindings(findings2) {
    const highSeverity = findings2.filter((finding) => finding.severity === "high");
    if (highSeverity.length > 0) {
      const reviewFirst = new Set(highSeverity);
      return {
        reviewFirst: highSeverity,
        remaining: findings2.filter((finding) => !reviewFirst.has(finding))
      };
    }
    const firstMedium = findings2.find((finding) => finding.severity === "medium");
    if (!firstMedium) {
      return {
        reviewFirst: [],
        remaining: findings2
      };
    }
    return {
      reviewFirst: [firstMedium],
      remaining: findings2.filter((finding) => finding !== firstMedium)
    };
  }

  // src/popup/popup.ts
  var categoryLabels = {
    urgency: "Urgency",
    scarcity: "Scarcity",
    preselection: "Preselection",
    "sneaking-costs": "Sneaking costs",
    obstruction: "Obstruction",
    "forced-continuity": "Forced continuity",
    confirmshaming: "Confirmshaming",
    misdirection: "Misdirection"
  };
  var severityBadge = byId("severityBadge");
  var status = byId("status");
  var severityMeaningElement = byId("severityMeaning");
  var findings = byId("findings");
  var enabledSwitch = byId("enabledSwitch");
  var rescanButton = byId("rescanButton");
  var pauseButton = byId("pauseButton");
  var clearButton = byId("clearButton");
  var pageHighlightButton = byId("pageHighlightButton");
  var currentState;
  var currentHighlightState;
  var initialScanRequested = false;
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
    const message = currentHighlightState?.hidden ? { type: "SHOW_PAGE_HIGHLIGHTS" } : { type: "HIDE_PAGE_HIGHLIGHTS" };
    const successMessage = currentHighlightState?.hidden ? "Page highlights shown." : "Page highlights hidden.";
    void actionWithReload(message, successMessage);
  });
  async function loadState(message) {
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
  async function actionWithReload(message, successMessage) {
    setBusy(true);
    const response = await sendMessage(message);
    setBusy(false);
    if (!response.ok) {
      renderError(response.error);
      return;
    }
    await loadState(successMessage);
  }
  async function getHighlightState(state) {
    if (!state.enabled || !state.host || state.paused || !state.result?.findings.length) {
      return void 0;
    }
    const response = await sendMessage({ type: "GET_PAGE_HIGHLIGHT_STATE" });
    return response.ok && "highlightState" in response ? response.highlightState : void 0;
  }
  function shouldScanOnPopupOpen(state, message) {
    return !message && !initialScanRequested && Boolean(state.enabled && state.host && !state.paused && !state.result);
  }
  function render(state, message) {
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
  function findingSections(reviewFirst, remaining) {
    return [
      ...reviewFirst.length > 0 ? [findingSection("Review first", reviewFirst, "group-review-first")] : [],
      ...findingGroups(remaining)
    ];
  }
  function findingGroups(items) {
    const grouped = /* @__PURE__ */ new Map();
    for (const item of items) {
      const group = grouped.get(item.category) ?? [];
      group.push(item);
      grouped.set(item.category, group);
    }
    return Array.from(grouped.entries()).map(([category, groupItems]) => findingSection(categoryLabels[category], groupItems));
  }
  function findingSection(label, items, extraClass) {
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
  function findingCard(finding) {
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
    const checkRow = checkCopy ? findingCheckRow(checkCopy) : void 0;
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.append(textElement("span", signalStrength(finding.confidence)));
    if (finding.selector) {
      meta.append(textElement("span", finding.selector));
    }
    const evidence = textElement("div", finding.evidence);
    evidence.className = "evidence";
    card.append(title, explanation, ...checkRow ? [checkRow] : [], meta, evidence);
    return card;
  }
  function findingCheckRow(copy) {
    const row = document.createElement("div");
    row.className = "check-row";
    row.append(textElement("strong", "Check"), textElement("span", copy));
    return row;
  }
  async function scrollToFinding(selector) {
    const response = await sendMessage({ type: "SCROLL_TO_FINDING", selector });
    if (!response.ok) {
      renderError(response.error);
      return;
    }
    status.textContent = "Scrolled to the selected finding on the page.";
  }
  function severityPill(severity) {
    const pill = textElement("span", severityLabel(severity));
    pill.className = `severity severity-${severity}`;
    return pill;
  }
  function emptyState() {
    const element = document.createElement("section");
    element.className = "status";
    element.textContent = "No likely dark patterns were found in the current page structure.";
    return element;
  }
  function renderError(message) {
    severityBadge.textContent = "Error";
    severityBadge.className = "severity severity-high";
    status.textContent = message;
  }
  function setBusy(busy) {
    enabledSwitch.disabled = busy;
    rescanButton.disabled = busy;
    pauseButton.disabled = busy;
    clearButton.disabled = busy;
    pageHighlightButton.disabled = busy;
  }
  function severityClass(severity, hasFindings = false) {
    if (!severity || !hasFindings) {
      return "severity-low";
    }
    return `severity-${severity}`;
  }
  function textElement(tagName, text) {
    const element = document.createElement(tagName);
    element.textContent = text;
    return element;
  }
  function byId(id) {
    const element = document.getElementById(id);
    if (!element) {
      throw new Error(`Missing popup element: ${id}`);
    }
    return element;
  }
  function sendMessage(message) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(message, (response) => {
        resolve(response ?? { ok: false, error: chrome.runtime.lastError?.message ?? "No response" });
      });
    });
  }
})();
//# sourceMappingURL=popup.js.map
