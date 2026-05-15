import { SETTINGS_KEY, SESSION_RESULT_PREFIX, type ExtensionMessage, type MessageResponse } from "../shared/messages";
import { badgeColor, badgeText } from "../shared/severity";
import type { PopupState, ScanResult, SiteSettings } from "../shared/types";

const DEFAULT_SETTINGS: SiteSettings = {
  enabled: true,
  pausedHosts: []
};

chrome.runtime.onInstalled.addListener(() => {
  void chrome.action.setBadgeBackgroundColor({ color: "#6B7280" });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  void handleMessage(message as ExtensionMessage, sender).then(sendResponse);
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void chrome.storage.session.remove(resultKey(tabId));
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading") {
    void clearTabResult(tabId);
  }
});

async function handleMessage(message: ExtensionMessage, sender: chrome.runtime.MessageSender): Promise<MessageResponse> {
  try {
    if (message.type === "SCAN_RESULT") {
      return await handleScanResult(message.result, sender.tab?.id);
    }

    if (message.type === "PAGE_URL_CHANGED") {
      if (sender.tab?.id) {
        await clearTabResult(sender.tab.id);
      }
      return { ok: true };
    }

    if (message.type === "GET_SITE_STATE") {
      const host = hostFromUrl(sender.tab?.url);
      const settings = await getSettings();
      return { ok: true, enabled: settings.enabled, paused: host ? settings.pausedHosts.includes(host) : false };
    }

    if (message.type === "GET_POPUP_STATE") {
      return { ok: true, state: await getPopupState() };
    }

    if (
      message.type === "GET_PAGE_HIGHLIGHT_STATE" ||
      message.type === "SHOW_PAGE_HIGHLIGHTS" ||
      message.type === "HIDE_PAGE_HIGHLIGHTS" ||
      message.type === "SCROLL_TO_FINDING"
    ) {
      const tab = await getActiveTab();
      if (!tab?.id || !hostFromUrl(tab.url)) {
        return { ok: false, error: "No scannable site found." };
      }

      return (await sendMessageToTab(tab.id, message)) as MessageResponse;
    }

    if (message.type === "RESCAN_TAB") {
      if (!(await getSettings()).enabled) {
        return { ok: false, error: "Extension is off." };
      }

      const tab = await getActiveTab();
      if (!tab?.id) {
        return { ok: false, error: "No active tab found." };
      }

      await sendMessageToTab(tab.id, { type: "RESCAN_TAB" } satisfies ExtensionMessage);
      return { ok: true };
    }

    if (message.type === "CLEAR_TAB_RESULT") {
      const tab = await getActiveTab();
      if (tab?.id) {
        await clearTabResult(tab.id);
        await chrome.tabs.sendMessage(tab.id, { type: "CLEAR_TAB_RESULT" } satisfies ExtensionMessage).catch(() => undefined);
      }
      return { ok: true };
    }

    if (message.type === "TOGGLE_PAUSE_SITE") {
      return await togglePauseForActiveSite(message.paused);
    }

    if (message.type === "TOGGLE_EXTENSION_ENABLED") {
      return await toggleExtensionEnabled(message.enabled);
    }

    return { ok: false, error: "Unsupported message." };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Unknown extension error." };
  }
}

async function handleScanResult(result: ScanResult, tabId?: number): Promise<MessageResponse> {
  if (!tabId) {
    return { ok: false, error: "Scan result did not include a tab." };
  }

  const settings = await getSettings();

  if (!settings.enabled || settings.pausedHosts.includes(result.tabUrlHost)) {
    await clearTabResult(tabId);
    return { ok: true };
  }

  await chrome.storage.session.set({ [resultKey(tabId)]: result });
  await updateBadge(tabId, result);
  return { ok: true };
}

async function getPopupState(): Promise<PopupState> {
  const tab = await getActiveTab();
  const host = hostFromUrl(tab?.url) ?? "";
  const settings = await getSettings();
  const result = settings.enabled && tab?.id ? await getTabResult(tab.id) : undefined;

  return {
    host,
    enabled: settings.enabled,
    paused: host ? settings.pausedHosts.includes(host) : false,
    ...(result ? { result } : {})
  };
}

async function togglePauseForActiveSite(paused: boolean): Promise<MessageResponse> {
  const tab = await getActiveTab();
  const host = hostFromUrl(tab?.url);

  if (!host) {
    return { ok: false, error: "No scannable site found." };
  }

  const settings = await getSettings();
  const pausedHosts = new Set(settings.pausedHosts);

  if (paused) {
    pausedHosts.add(host);
  } else {
    pausedHosts.delete(host);
  }

  await chrome.storage.local.set({ [SETTINGS_KEY]: { ...settings, pausedHosts: Array.from(pausedHosts).sort() } satisfies SiteSettings });

  if (tab?.id) {
    if (paused) {
      await clearTabResult(tab.id);
    }

    await sendMessageToTab(tab.id, { type: "PAUSE_CHANGED", paused } satisfies ExtensionMessage).catch(() => undefined);
  }

  return { ok: true };
}

async function toggleExtensionEnabled(enabled: boolean): Promise<MessageResponse> {
  const settings = await getSettings();
  await chrome.storage.local.set({ [SETTINGS_KEY]: { ...settings, enabled } satisfies SiteSettings });

  const tab = await getActiveTab();

  if (tab?.id) {
    if (!enabled) {
      await clearAllTabResults();
    }

    await chrome.tabs.sendMessage(tab.id, { type: "EXTENSION_ENABLED_CHANGED", enabled } satisfies ExtensionMessage).catch(() => undefined);
  }

  return { ok: true };
}

async function sendMessageToTab(tabId: number, message: ExtensionMessage): Promise<unknown> {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (error) {
    if (!isMissingContentScriptError(error)) {
      throw error;
    }

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"]
    });

    return chrome.tabs.sendMessage(tabId, message);
  }
}

function isMissingContentScriptError(error: unknown): boolean {
  return error instanceof Error && /receiving end does not exist|could not establish connection/i.test(error.message);
}

async function clearTabResult(tabId: number): Promise<void> {
  await chrome.storage.session.remove(resultKey(tabId));
  await chrome.action.setBadgeText({ tabId, text: "" });
}

async function clearAllTabResults(): Promise<void> {
  const stored = await chrome.storage.session.get(null);
  const resultKeys = Object.keys(stored).filter((key) => key.startsWith(SESSION_RESULT_PREFIX));

  if (resultKeys.length > 0) {
    await chrome.storage.session.remove(resultKeys);
  }

  const tabs = await chrome.tabs.query({}).catch(() => []);
  await Promise.all(tabs.map((tab) => (tab.id ? chrome.action.setBadgeText({ tabId: tab.id, text: "" }).catch(() => undefined) : undefined)));
}

async function getTabResult(tabId: number): Promise<ScanResult | undefined> {
  const key = resultKey(tabId);
  const stored = await chrome.storage.session.get(key);
  return stored[key] as ScanResult | undefined;
}

async function updateBadge(tabId: number, result?: ScanResult): Promise<void> {
  const text = badgeText(result?.severity, result?.findings.length ?? 0);
  await chrome.action.setBadgeText({ tabId, text });

  if (text) {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: badgeColor(result?.severity) });
  }
}

async function getSettings(): Promise<SiteSettings> {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  const candidate = stored[SETTINGS_KEY] as Partial<SiteSettings> | undefined;

  return {
    enabled: candidate?.enabled !== false,
    pausedHosts: Array.isArray(candidate?.pausedHosts) ? candidate.pausedHosts.filter((host): host is string => typeof host === "string") : DEFAULT_SETTINGS.pausedHosts
  };
}

async function isHostPaused(host: string): Promise<boolean> {
  const settings = await getSettings();
  return settings.pausedHosts.includes(host);
}

async function getActiveTab(): Promise<chrome.tabs.Tab | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function hostFromUrl(url?: string): string | undefined {
  if (!url) {
    return undefined;
  }

  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.host : undefined;
  } catch {
    return undefined;
  }
}

function resultKey(tabId: number): string {
  return `${SESSION_RESULT_PREFIX}${tabId}`;
}
