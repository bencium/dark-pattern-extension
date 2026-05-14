import { analyzePage } from "../analyzer/rules";
import type { ExtensionMessage, MessageResponse } from "../shared/messages";
import { collectPageSnapshot } from "./collector";

const RESCAN_DEBOUNCE_MS = 900;

type DetectorState = {
  initialized: boolean;
  observer?: MutationObserver;
  paused: boolean;
  scanTimer?: number;
  invalidated?: boolean;
};

const runtimeState = getRuntimeState();

if (!runtimeState.initialized) {
  runtimeState.initialized = true;
  void initialize();
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const extensionMessage = message as ExtensionMessage;
  if (extensionMessage.type === "RESCAN_TAB") {
    void runScan();
    sendResponse({ ok: true });
    return false;
  }

  if (extensionMessage.type === "PAUSE_CHANGED") {
    runtimeState.paused = extensionMessage.paused;
    if (!runtimeState.paused) {
      observeChanges();
      queueScan();
    }
    sendResponse({ ok: true });
    return false;
  }

  return false;
});

async function initialize(): Promise<void> {
  runtimeState.paused = await getPausedState();

  if (!runtimeState.paused) {
    queueScan();
    observeChanges();
  }
}

function observeChanges(): void {
  if (runtimeState.observer) {
    return;
  }

  const observer = new MutationObserver(() => {
    if (!runtimeState.paused) {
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
  if (runtimeState.invalidated) {
    return;
  }

  window.clearTimeout(runtimeState.scanTimer);
  runtimeState.scanTimer = window.setTimeout(() => {
    void runScan();
  }, RESCAN_DEBOUNCE_MS);
}

async function runScan(): Promise<void> {
  if (runtimeState.invalidated || runtimeState.paused || !document.body) {
    return;
  }

  const result = analyzePage(collectPageSnapshot(document));
  const response = await sendMessage({ type: "SCAN_RESULT", result });
  if (!response.ok && isExtensionContextInvalidated(response.error)) {
    deactivateInvalidContext();
  }
}

async function getPausedState(): Promise<boolean> {
  const response = await sendMessage({ type: "GET_SITE_STATE" });
  if (!response.ok && isExtensionContextInvalidated(response.error)) {
    deactivateInvalidContext();
  }

  return response.ok && "paused" in response ? response.paused : false;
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
  runtimeState.paused = true;
  window.clearTimeout(runtimeState.scanTimer);
  runtimeState.observer?.disconnect();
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
    paused: false
  };

  return globalWindow.__uxDarkPatternDetector;
}
