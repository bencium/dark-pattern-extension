"use strict";
(() => {
  // src/shared/severity.ts
  var severityRank = {
    low: 1,
    medium: 2,
    high: 3
  };
  function highestSeverity(findings) {
    return findings.reduce((highest, finding) => {
      return severityRank[finding.severity] > severityRank[highest] ? finding.severity : highest;
    }, "low");
  }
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

  // src/analyzer/rules.ts
  var MAX_FINDINGS_PER_CATEGORY = 4;
  var urgencyTerms = [
    /\bends?\s+(soon|today|tonight)\b/i,
    /\bexpires?\s+(soon|today|tonight|in)\b/i,
    /\blimited\s+time\b/i,
    /\blast\s+chance\b/i,
    /\bact\s+now\b/i,
    /\b\d{1,2}\s*:\s*\d{2}\s*(:\s*\d{2})?\b/,
    /\b\d+\s*(minutes?|mins?|hours?|hrs?)\s+left\b/i
  ];
  var scarcityTerms = [
    /\bonly\s+\d+\s+(left|remaining|available)\b/i,
    /\b\d+\s+(left|remaining|available)\b/i,
    /\bselling\s+fast\b/i,
    /\bin\s+high\s+demand\b/i,
    /\b\d+\s+people\s+(are\s+)?(viewing|watching|looking)\b/i,
    /\bpopular\s+right\s+now\b/i
  ];
  var feeTerms = [
    /\b(service|processing|platform|booking|resort|cleaning|delivery|convenience)\s+fee\b/i,
    /\bfees?\b/i,
    /\btaxes?\b/i,
    /\bcharges?\b/i,
    /\btotal\b/i
  ];
  var forcedContinuityTerms = [
    /\bfree\s+trial\b/i,
    /\bauto[-\s]?renew/i,
    /\brenews?\s+automatically\b/i,
    /\bsubscription\b/i,
    /\bcancel\s+anytime\b/i,
    /\bafter\s+\d+\s+(days?|months?)\b/i,
    /\bthen\s+\$?\d/i
  ];
  var confirmshamingTerms = [
    /\bno\s+thanks?,?\s+i\s+(hate|dislike|do\s+not\s+want|don't\s+want|prefer)\b/i,
    /\bi\s+do\s+not\s+want\s+to\s+save\b/i,
    /\bmiss\s+out\b/i,
    /\bpay\s+full\s+price\b/i,
    /\bnot\s+interested\s+in\s+saving\b/i
  ];
  var purchaseTerms = /\b(buy|book|reserve|checkout|continue|subscribe|start trial|complete|pay|place order)\b/i;
  var declineTerms = /\b(no thanks|decline|skip|cancel|not now|continue without|maybe later)\b/i;
  var accountTerms = /\b(create account|sign up|register|log in|login|required account|continue with account)\b/i;
  var pricePattern = /(?:[$€£]\s?\d+(?:[.,]\d{2})?|\d+(?:[.,]\d{2})?\s?(?:usd|eur|gbp))/i;
  function analyzePage(snapshot, now = /* @__PURE__ */ new Date()) {
    const findings = dedupeFindings(rules.flatMap((rule) => rule.run(snapshot)));
    return {
      tabUrlHost: snapshot.host,
      scannedAt: now.toISOString(),
      severity: findings.length > 0 ? highestSeverity(findings) : "low",
      findings
    };
  }
  var rules = [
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
        return snapshot.controls.filter((control) => {
          if (!control.checked || control.kind !== "checkbox" && control.kind !== "radio") {
            return false;
          }
          const combined = normalizeText(`${control.text} ${control.nearbyText}`);
          return /\b(add|extra|protect|insurance|coverage|subscribe|trial|warranty|donation|marketing|updates|newsletter|bundle|priority)\b/i.test(combined);
        }).map((control) => ({
          category: "preselection",
          severity: "high",
          title: "Preselected optional choice",
          explanation: "An optional add-on or subscription-like choice appears to be selected before you actively choose it.",
          evidence: snippet(`${control.text} ${control.nearbyText}`),
          confidence: 0.86,
          ...control.selector ? { selector: control.selector } : {}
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
        const priceContext = snapshot.prices.filter((price) => feeTerms.some((term) => term.test(price.text))).map((price) => ({
          category: "sneaking-costs",
          severity: "medium",
          title: "Price shown near fee language",
          explanation: "A visible price is connected to fee or total-cost wording, so the final amount may need closer review.",
          evidence: snippet(price.text),
          confidence: 0.72,
          ...price.selector ? { selector: price.selector } : {}
        }));
        return [...feeFindings, ...priceContext];
      }
    },
    {
      category: "obstruction",
      run(snapshot) {
        const findings = [];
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
            ...selector ? { selector } : {}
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
        const findings = [];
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
              ...selector ? { selector } : {}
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
  function textMatches(snapshot, terms, base) {
    const matches = [];
    for (const block of snapshot.textBlocks) {
      if (terms.some((term) => term.test(block.text))) {
        matches.push({
          ...base,
          evidence: snippet(block.text),
          ...block.selector ? { selector: block.selector } : {}
        });
      }
    }
    return matches;
  }
  function dedupeFindings(findings) {
    const seen = /* @__PURE__ */ new Set();
    const counts = /* @__PURE__ */ new Map();
    const ordered = [...findings].sort((a, b) => b.confidence - a.confidence);
    const deduped = [];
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
  function countMatchingControls(controls, term) {
    return controls.filter((control) => term.test(control.text) || term.test(control.nearbyText)).length;
  }
  function snippet(value) {
    const normalized = normalizeText(value);
    return normalized.length > 160 ? `${normalized.slice(0, 157)}...` : normalized;
  }
  function normalizeText(value) {
    return value.replace(/\s+/g, " ").trim();
  }
  function severityWeight(severity) {
    if (severity === "high") {
      return 3;
    }
    if (severity === "medium") {
      return 2;
    }
    return 1;
  }

  // src/content/collector.ts
  var MAX_TEXT_BLOCKS = 260;
  var MAX_CONTROLS = 180;
  var MAX_PRICES = 120;
  var pricePattern2 = /(?:[$€£]\s?\d+(?:[.,]\d{2})?|\d+(?:[.,]\d{2})?\s?(?:usd|eur|gbp))/i;
  function collectPageSnapshot(documentRef = document) {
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
  function collectTextSignals(documentRef) {
    const signals = [];
    const walker = documentRef.createTreeWalker(documentRef.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || shouldSkipElement(parent) || !isVisible(parent)) {
          return NodeFilter.FILTER_REJECT;
        }
        const text = normalizeText2(node.textContent ?? "");
        if (text.length < 3 || isLikelySensitiveInputContext(parent)) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    while (signals.length < MAX_TEXT_BLOCKS && walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      const text = normalizeText2(node.textContent ?? "");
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
  function collectControlSignals(documentRef) {
    const controls = Array.from(
      documentRef.querySelectorAll(
        "button, a[href], input, select, textarea, [role='button'], [role='link'], [role='checkbox'], [role='radio']"
      )
    );
    const signals = [];
    for (const element of controls) {
      if (signals.length >= MAX_CONTROLS || shouldSkipElement(element) || !isVisible(element)) {
        continue;
      }
      const signal = controlSignalFor(element);
      if (signal && normalizeText2(`${signal.text} ${signal.nearbyText}`).length > 0) {
        signals.push(signal);
      }
    }
    return signals;
  }
  function collectPriceSignals(documentRef) {
    return collectTextSignals(documentRef).filter((signal) => pricePattern2.test(signal.text)).slice(0, MAX_PRICES);
  }
  function controlSignalFor(element) {
    const tagName = element.tagName.toLowerCase();
    const role = element.getAttribute("role");
    const input = element instanceof HTMLInputElement ? element : void 0;
    const type = input?.type.toLowerCase();
    const kind = controlKind(tagName, role, type);
    if (!kind) {
      return void 0;
    }
    const labelText = input ? labelForInput(input) : "";
    const ownText = input ? safeInputLabel(input) : safeElementText(element);
    const nearbyText = nearbyTextFor(element);
    return {
      kind,
      text: normalizeText2(`${ownText} ${labelText}`),
      nearbyText,
      disabled: isDisabled(element),
      selector: selectorFor(element),
      ...typeof input?.checked === "boolean" ? { checked: input.checked } : {}
    };
  }
  function controlKind(tagName, role, type) {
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
    return void 0;
  }
  function safeInputLabel(input) {
    const type = input.type.toLowerCase();
    if (["button", "submit", "reset"].includes(type)) {
      return normalizeText2(input.value);
    }
    return normalizeText2(`${input.getAttribute("aria-label") ?? ""} ${input.getAttribute("placeholder") ?? ""}`);
  }
  function labelForInput(input) {
    const labels = Array.from(input.labels ?? []);
    const explicitLabel = input.id ? input.ownerDocument.querySelector(`label[for="${cssEscape(input.id)}"]`) : null;
    const allLabels = explicitLabel instanceof HTMLLabelElement ? [...labels, explicitLabel] : labels;
    return normalizeText2(allLabels.map((label) => safeElementText(label)).join(" "));
  }
  function nearbyTextFor(element) {
    const parentText = element.parentElement ? safeElementText(element.parentElement) : "";
    const grandParentText = element.parentElement?.parentElement ? safeElementText(element.parentElement.parentElement) : "";
    return normalizeText2(`${parentText} ${grandParentText}`).slice(0, 240);
  }
  function safeElementText(element) {
    const clone = element.cloneNode(true);
    for (const field of Array.from(clone.querySelectorAll("input, textarea"))) {
      const fieldElement = field;
      if (!["button", "submit", "reset"].includes((fieldElement.getAttribute("type") ?? "").toLowerCase())) {
        fieldElement.remove();
      }
    }
    return normalizeText2(clone.textContent ?? "");
  }
  function isVisible(element) {
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0" && rect.width > 0 && rect.height > 0;
  }
  function shouldSkipElement(element) {
    const tagName = element.tagName.toLowerCase();
    return ["script", "style", "noscript", "svg", "canvas", "meta", "link"].includes(tagName);
  }
  function isLikelySensitiveInputContext(element) {
    return Boolean(element.closest("input, textarea, [contenteditable='true']"));
  }
  function isDisabled(element) {
    return element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true";
  }
  function selectorFor(element) {
    if (element.id) {
      return `#${cssEscape(element.id)}`;
    }
    const parts = [];
    let current = element;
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
  function cssEscape(value) {
    if (typeof CSS !== "undefined" && CSS.escape) {
      return CSS.escape(value);
    }
    return value.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
  }
  function normalizeText2(value) {
    return value.replace(/\s+/g, " ").trim();
  }

  // src/content/highlighter.ts
  var MAX_PAGE_HIGHLIGHTS = 12;
  var ROOT_ID = "__ux-dark-pattern-highlights";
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
  function selectHighlightableFindings(findings, limit = MAX_PAGE_HIGHLIGHTS) {
    return findings.filter((finding) => Boolean(finding.selector?.trim())).slice(0, limit);
  }
  function createPageHighlighter(documentRef = document) {
    let latestResult;
    let hidden = false;
    let rootHost;
    let shadowRoot;
    let renderFrame;
    function updateResult(result) {
      latestResult = result;
      if (hidden) {
        clearRenderedHighlights();
        return;
      }
      render();
    }
    function clear() {
      latestResult = void 0;
      hidden = false;
      clearRenderedHighlights();
    }
    function hide() {
      hidden = true;
      clearRenderedHighlights();
      return getState();
    }
    function show() {
      hidden = false;
      render();
      return getState();
    }
    function scrollToSelector(selector) {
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
    function getState() {
      const highlightableCount = latestResult ? countVisibleHighlightTargets(latestResult.findings) : 0;
      return {
        available: highlightableCount > 0,
        visible: Boolean(!hidden && shadowRoot && shadowRoot.querySelector("[data-highlight-item]")),
        hidden,
        highlightableCount
      };
    }
    function scheduleRender() {
      if (renderFrame !== void 0) {
        return;
      }
      renderFrame = window.requestAnimationFrame(() => {
        renderFrame = void 0;
        render();
      });
    }
    function render() {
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
        const contextRect = contextElement && contextElement !== target ? rectFor(contextElement) : void 0;
        if (contextRect) {
          fragment.append(createBox(contextRect, "context", finding.severity));
        }
        fragment.append(createBox(exactRect, "exact", finding.severity), createLabel(exactRect, finding));
      }
      overlayRoot.replaceChildren(fragment);
    }
    function ensureOverlayRoot() {
      if (shadowRoot) {
        const existingRoot = shadowRoot.querySelector(".uxdp-overlay");
        if (existingRoot) {
          return existingRoot;
        }
      }
      rootHost = documentRef.querySelector(`[data-ux-dark-pattern-root="true"]`) ?? documentRef.createElement("div");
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
      return shadowRoot.querySelector(".uxdp-overlay");
    }
    function clearRenderedHighlights() {
      if (renderFrame !== void 0) {
        window.cancelAnimationFrame(renderFrame);
        renderFrame = void 0;
      }
      shadowRoot?.querySelector(".uxdp-overlay")?.replaceChildren();
    }
    function elementForSelector(selector) {
      try {
        const element = documentRef.querySelector(selector);
        return element && isVisibleElement(element) ? element : void 0;
      } catch {
        return void 0;
      }
    }
    function countVisibleHighlightTargets(findings) {
      return resolveHighlightTargets(findings).length;
    }
    function resolveHighlightTargets(findings) {
      const targets = [];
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
    function flashTarget(target) {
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
  function prefersReducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  function createStyleElement() {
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
  function createOverlayElement() {
    const overlay = document.createElement("div");
    overlay.className = "uxdp-overlay";
    return overlay;
  }
  function createBox(rect, kind, severity) {
    const box = document.createElement("div");
    box.className = `uxdp-box uxdp-box-${kind}`;
    box.dataset.highlightItem = "true";
    applySeverityColors(box, severity);
    setRectStyles(box, expandedRect(rect, kind === "exact" ? 3 : 7));
    return box;
  }
  function createFocusBox(rect) {
    const box = document.createElement("div");
    box.className = "uxdp-box uxdp-box-focus";
    box.dataset.focusItem = "true";
    setRectStyles(box, expandedRect(rect, 6));
    return box;
  }
  function createLabel(rect, finding) {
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
  function applySeverityColors(element, severity) {
    const color = severity === "high" ? "#b4332a" : severity === "medium" ? "#9a6a00" : "#2e7d59";
    const softColor = severity === "high" ? "rgba(180, 51, 42, 0.38)" : severity === "medium" ? "rgba(154, 106, 0, 0.34)" : "rgba(46, 125, 89, 0.34)";
    const fillColor = severity === "high" ? "rgba(180, 51, 42, 0.08)" : severity === "medium" ? "rgba(154, 106, 0, 0.08)" : "rgba(46, 125, 89, 0.08)";
    element.style.setProperty("--uxdp-color", color);
    element.style.setProperty("--uxdp-soft-color", softColor);
    element.style.setProperty("--uxdp-fill-color", fillColor);
  }
  function setRectStyles(element, rect) {
    element.style.left = `${Math.round(rect.left)}px`;
    element.style.top = `${Math.round(rect.top)}px`;
    element.style.width = `${Math.round(rect.width)}px`;
    element.style.height = `${Math.round(rect.height)}px`;
  }
  function expandedRect(rect, amount) {
    const left = Math.max(0, rect.left - amount);
    const top = Math.max(0, rect.top - amount);
    const right = Math.min(window.innerWidth, rect.right + amount);
    const bottom = Math.min(window.innerHeight, rect.bottom + amount);
    return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
  }
  function rectFor(element) {
    const rects = Array.from(element.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0);
    if (rects.length === 0) {
      return void 0;
    }
    const left = Math.min(...rects.map((rect) => rect.left));
    const top = Math.min(...rects.map((rect) => rect.top));
    const right = Math.max(...rects.map((rect) => rect.right));
    const bottom = Math.max(...rects.map((rect) => rect.bottom));
    return new DOMRect(left, top, right - left, bottom - top);
  }
  function nearestContextElement(target) {
    let current = target.parentElement;
    let fallback;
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
  function isMeaningfulContext(element) {
    const tagName = element.tagName.toLowerCase();
    const role = element.getAttribute("role") ?? "";
    const markerText = `${element.id} ${element.className}`.toLowerCase();
    return ["article", "aside", "dialog", "fieldset", "form", "li", "section", "td", "tr"].includes(tagName) || ["dialog", "group", "listitem", "radiogroup", "region"].includes(role) || /\b(card|cart|checkout|drawer|item|modal|offer|option|panel|plan|price|product|row|summary|tile)\b/.test(markerText);
  }
  function isVisibleElement(element) {
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0" && rect.width > 0 && rect.height > 0;
  }

  // src/content/urlState.ts
  function hasUrlChanged(previousUrl, nextUrl) {
    return previousUrl !== nextUrl;
  }

  // src/content/content.ts
  var RESCAN_DEBOUNCE_MS = 900;
  var runtimeState = getRuntimeState();
  if (!runtimeState.initialized) {
    runtimeState.initialized = true;
    void initialize();
  }
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const extensionMessage = message;
    if (extensionMessage.type === "RESCAN_TAB") {
      detectUrlChange();
      if (!runtimeState.enabled) {
        sendResponse({ ok: false, error: "Extension is off." });
        return false;
      }
      runtimeState.scanArmed = true;
      void runScan().then(() => {
        sendResponse({ ok: true });
      });
      return true;
    }
    if (extensionMessage.type === "GET_PAGE_HIGHLIGHT_STATE") {
      sendResponse({ ok: true, highlightState: runtimeState.highlighter.getState() });
      return false;
    }
    if (extensionMessage.type === "HIDE_PAGE_HIGHLIGHTS") {
      sendResponse({ ok: true, highlightState: runtimeState.highlighter.hide() });
      return false;
    }
    if (extensionMessage.type === "SHOW_PAGE_HIGHLIGHTS") {
      sendResponse({ ok: true, highlightState: runtimeState.highlighter.show() });
      return false;
    }
    if (extensionMessage.type === "SCROLL_TO_FINDING") {
      const scrolled = runtimeState.highlighter.scrollToSelector(extensionMessage.selector);
      sendResponse(scrolled ? { ok: true } : { ok: false, error: "Finding is no longer visible on this page." });
      return false;
    }
    if (extensionMessage.type === "CLEAR_TAB_RESULT") {
      runtimeState.highlighter.clear();
      sendResponse({ ok: true });
      return false;
    }
    if (extensionMessage.type === "EXTENSION_ENABLED_CHANGED") {
      runtimeState.enabled = extensionMessage.enabled;
      runtimeState.scanArmed = false;
      runtimeState.highlighter.clear();
      window.clearTimeout(runtimeState.scanTimer);
      if (runtimeState.enabled && !runtimeState.paused) {
        observeChanges();
      }
      sendResponse({ ok: true });
      return false;
    }
    if (extensionMessage.type === "PAUSE_CHANGED") {
      runtimeState.paused = extensionMessage.paused;
      if (runtimeState.paused) {
        runtimeState.highlighter.clear();
      }
      if (!runtimeState.paused) {
        observeChanges();
      }
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });
  async function initialize() {
    const siteState = await getSiteState();
    runtimeState.enabled = siteState.enabled;
    runtimeState.paused = siteState.paused;
    installUrlChangeListeners();
    if (runtimeState.enabled && !runtimeState.paused) {
      observeChanges();
    }
  }
  function observeChanges() {
    if (runtimeState.observer) {
      return;
    }
    const observer = new MutationObserver(() => {
      detectUrlChange();
      if (runtimeState.enabled && !runtimeState.paused && runtimeState.scanArmed) {
        queueScan();
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["checked", "disabled", "aria-disabled", "class", "style"]
    });
    runtimeState.observer = observer;
  }
  function queueScan() {
    if (runtimeState.invalidated || !runtimeState.enabled || !runtimeState.scanArmed) {
      return;
    }
    window.clearTimeout(runtimeState.scanTimer);
    runtimeState.scanTimer = window.setTimeout(() => {
      void runScan();
    }, RESCAN_DEBOUNCE_MS);
  }
  async function runScan() {
    if (runtimeState.invalidated || !runtimeState.enabled || runtimeState.paused || !document.body) {
      return;
    }
    detectUrlChange();
    if (!runtimeState.scanArmed) {
      return;
    }
    const result = analyzePage(collectPageSnapshot(document));
    const response = await sendMessage({ type: "SCAN_RESULT", result });
    if (!response.ok && isExtensionContextInvalidated(response.error)) {
      deactivateInvalidContext();
      return;
    }
    if (response.ok) {
      runtimeState.highlighter.updateResult(result);
    }
  }
  async function getSiteState() {
    const response = await sendMessage({ type: "GET_SITE_STATE" });
    if (!response.ok && isExtensionContextInvalidated(response.error)) {
      deactivateInvalidContext();
    }
    return response.ok && "paused" in response ? { enabled: response.enabled, paused: response.paused } : { enabled: true, paused: false };
  }
  function sendMessage(message) {
    return new Promise((resolve) => {
      try {
        if (!chrome.runtime?.id) {
          resolve({ ok: false, error: "Extension context invalidated." });
          return;
        }
        chrome.runtime.sendMessage(message, (response) => {
          const error = chrome.runtime.lastError?.message;
          resolve(response ?? { ok: false, error: error ?? "No response" });
        });
      } catch (error) {
        resolve({ ok: false, error: error instanceof Error ? error.message : "Extension context invalidated." });
      }
    });
  }
  function deactivateInvalidContext() {
    runtimeState.invalidated = true;
    runtimeState.enabled = false;
    runtimeState.paused = true;
    runtimeState.scanArmed = false;
    window.clearTimeout(runtimeState.scanTimer);
    runtimeState.highlighter.clear();
    runtimeState.observer?.disconnect();
  }
  function installUrlChangeListeners() {
    if (runtimeState.urlListenersInstalled) {
      return;
    }
    runtimeState.urlListenersInstalled = true;
    const originalPushState = history.pushState.bind(history);
    const originalReplaceState = history.replaceState.bind(history);
    history.pushState = (...args) => {
      const result = originalPushState(...args);
      window.setTimeout(detectUrlChange, 0);
      return result;
    };
    history.replaceState = (...args) => {
      const result = originalReplaceState(...args);
      window.setTimeout(detectUrlChange, 0);
      return result;
    };
    window.addEventListener("popstate", detectUrlChange);
    window.addEventListener("hashchange", detectUrlChange);
  }
  function detectUrlChange() {
    const nextUrl = window.location.href;
    if (!hasUrlChanged(runtimeState.currentUrl, nextUrl)) {
      return;
    }
    runtimeState.currentUrl = nextUrl;
    runtimeState.scanArmed = false;
    window.clearTimeout(runtimeState.scanTimer);
    runtimeState.highlighter.clear();
    void sendMessage({ type: "PAGE_URL_CHANGED", url: nextUrl });
  }
  function isExtensionContextInvalidated(error) {
    return /extension context invalidated|context invalidated/i.test(error);
  }
  function getRuntimeState() {
    const globalWindow = window;
    globalWindow.__uxDarkPatternDetector ??= {
      initialized: false,
      enabled: true,
      paused: false,
      highlighter: createPageHighlighter(document),
      currentUrl: window.location.href,
      scanArmed: false
    };
    globalWindow.__uxDarkPatternDetector.highlighter ??= createPageHighlighter(document);
    globalWindow.__uxDarkPatternDetector.enabled ??= true;
    globalWindow.__uxDarkPatternDetector.currentUrl ??= window.location.href;
    globalWindow.__uxDarkPatternDetector.scanArmed ??= false;
    return globalWindow.__uxDarkPatternDetector;
  }
})();
//# sourceMappingURL=content.js.map
