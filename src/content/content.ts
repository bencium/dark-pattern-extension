import { analyzePage } from "../analyzer/rules";
import type { ExtensionMessage, MessageResponse } from "../shared/messages";
import { collectPageSnapshot } from "./collector";
import { createPageHighlighter, type PageHighlighter } from "./highlighter";
import { hasUrlChanged } from "./urlState";

const RESCAN_DEBOUNCE_MS = 900;

type DetectorState = {
  initialized: boolean;
  observer?: MutationObserver;
  enabled: boolean;
  paused: boolean;
  scanTimer?: number;
  invalidated?: boolean;
  highlighter: PageHighlighter;
  currentUrl: string;
  scanArmed: boolean;
  urlListenersInstalled?: boolean;
};

const runtimeState = getRuntimeState();

if (!runtimeState.initialized) {
  runtimeState.initialized = true;
  void initialize();
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const extensionMessage = message as ExtensionMessage;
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

async function initialize(): Promise<void> {
  const siteState = await getSiteState();
  runtimeState.enabled = siteState.enabled;
  runtimeState.paused = siteState.paused;
  installUrlChangeListeners();

  if (runtimeState.enabled && !runtimeState.paused) {
    observeChanges();
  }
}

function observeChanges(): void {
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

function queueScan(): void {
  if (runtimeState.invalidated || !runtimeState.enabled || !runtimeState.scanArmed) {
    return;
  }

  window.clearTimeout(runtimeState.scanTimer);
  runtimeState.scanTimer = window.setTimeout(() => {
    void runScan();
  }, RESCAN_DEBOUNCE_MS);
}

async function runScan(): Promise<void> {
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

async function getSiteState(): Promise<{ enabled: boolean; paused: boolean }> {
  const response = await sendMessage({ type: "GET_SITE_STATE" });
  if (!response.ok && isExtensionContextInvalidated(response.error)) {
    deactivateInvalidContext();
  }

  return response.ok && "paused" in response ? { enabled: response.enabled, paused: response.paused } : { enabled: true, paused: false };
}

function sendMessage(message: ExtensionMessage): Promise<MessageResponse> {
  return new Promise((resolve) => {
    try {
      if (!chrome.runtime?.id) {
        resolve({ ok: false, error: "Extension context invalidated." });
        return;
      }

      chrome.runtime.sendMessage(message, (response) => {
        const error = chrome.runtime.lastError?.message;
        resolve((response as MessageResponse | undefined) ?? { ok: false, error: error ?? "No response" });
      });
    } catch (error) {
      resolve({ ok: false, error: error instanceof Error ? error.message : "Extension context invalidated." });
    }
  });
}

function deactivateInvalidContext(): void {
  runtimeState.invalidated = true;
  runtimeState.enabled = false;
  runtimeState.paused = true;
  runtimeState.scanArmed = false;
  window.clearTimeout(runtimeState.scanTimer);
  runtimeState.highlighter.clear();
  runtimeState.observer?.disconnect();
}

function installUrlChangeListeners(): void {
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

function detectUrlChange(): void {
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

function isExtensionContextInvalidated(error: string): boolean {
  return /extension context invalidated|context invalidated/i.test(error);
}

function getRuntimeState(): DetectorState {
  const globalWindow = window as typeof window & {
    __uxDarkPatternDetector?: DetectorState;
  };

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
