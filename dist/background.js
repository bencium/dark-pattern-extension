"use strict";
(() => {
  // src/shared/messages.ts
  var SESSION_RESULT_PREFIX = "tab-result:";
  var SETTINGS_KEY = "settings";

  // src/shared/severity.ts
  function badgeText(severity, findingCount = 0) {
    if (!severity || findingCount === 0) {
      return "";
    }
    return severity === "medium" ? "MED" : severity.toUpperCase();
  }
  function badgeColor(severity) {
    if (severity === "high") {
      return "#B4332A";
    }
    if (severity === "medium") {
      return "#9A6A00";
    }
    if (severity === "low") {
      return "#2E7D59";
    }
    return "#6B7280";
  }

  // src/background/background.ts
  var DEFAULT_SETTINGS = {
    enabled: true,
    pausedHosts: []
  };
  chrome.runtime.onInstalled.addListener(() => {
    void chrome.action.setBadgeBackgroundColor({ color: "#6B7280" });
  });
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    void handleMessage(message, sender).then(sendResponse);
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
  async function handleMessage(message, sender) {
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
      if (message.type === "GET_PAGE_HIGHLIGHT_STATE" || message.type === "SHOW_PAGE_HIGHLIGHTS" || message.type === "HIDE_PAGE_HIGHLIGHTS" || message.type === "SCROLL_TO_FINDING") {
        const tab = await getActiveTab();
        if (!tab?.id || !hostFromUrl(tab.url)) {
          return { ok: false, error: "No scannable site found." };
        }
        return await sendMessageToTab(tab.id, message);
      }
      if (message.type === "RESCAN_TAB") {
        if (!(await getSettings()).enabled) {
          return { ok: false, error: "Extension is off." };
        }
        const tab = await getActiveTab();
        if (!tab?.id) {
          return { ok: false, error: "No active tab found." };
        }
        await sendMessageToTab(tab.id, { type: "RESCAN_TAB" });
        return { ok: true };
      }
      if (message.type === "CLEAR_TAB_RESULT") {
        const tab = await getActiveTab();
        if (tab?.id) {
          await clearTabResult(tab.id);
          await chrome.tabs.sendMessage(tab.id, { type: "CLEAR_TAB_RESULT" }).catch(() => void 0);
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
  async function handleScanResult(result, tabId) {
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
  async function getPopupState() {
    const tab = await getActiveTab();
    const host = hostFromUrl(tab?.url) ?? "";
    const settings = await getSettings();
    const result = settings.enabled && tab?.id ? await getTabResult(tab.id) : void 0;
    return {
      host,
      enabled: settings.enabled,
      paused: host ? settings.pausedHosts.includes(host) : false,
      ...result ? { result } : {}
    };
  }
  async function togglePauseForActiveSite(paused) {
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
    await chrome.storage.local.set({ [SETTINGS_KEY]: { ...settings, pausedHosts: Array.from(pausedHosts).sort() } });
    if (tab?.id) {
      if (paused) {
        await clearTabResult(tab.id);
      }
      await sendMessageToTab(tab.id, { type: "PAUSE_CHANGED", paused }).catch(() => void 0);
    }
    return { ok: true };
  }
  async function toggleExtensionEnabled(enabled) {
    const settings = await getSettings();
    await chrome.storage.local.set({ [SETTINGS_KEY]: { ...settings, enabled } });
    const tab = await getActiveTab();
    if (tab?.id) {
      if (!enabled) {
        await clearAllTabResults();
      }
      await chrome.tabs.sendMessage(tab.id, { type: "EXTENSION_ENABLED_CHANGED", enabled }).catch(() => void 0);
    }
    return { ok: true };
  }
  async function sendMessageToTab(tabId, message) {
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
  function isMissingContentScriptError(error) {
    return error instanceof Error && /receiving end does not exist|could not establish connection/i.test(error.message);
  }
  async function clearTabResult(tabId) {
    await chrome.storage.session.remove(resultKey(tabId));
    await chrome.action.setBadgeText({ tabId, text: "" });
  }
  async function clearAllTabResults() {
    const stored = await chrome.storage.session.get(null);
    const resultKeys = Object.keys(stored).filter((key) => key.startsWith(SESSION_RESULT_PREFIX));
    if (resultKeys.length > 0) {
      await chrome.storage.session.remove(resultKeys);
    }
    const tabs = await chrome.tabs.query({}).catch(() => []);
    await Promise.all(tabs.map((tab) => tab.id ? chrome.action.setBadgeText({ tabId: tab.id, text: "" }).catch(() => void 0) : void 0));
  }
  async function getTabResult(tabId) {
    const key = resultKey(tabId);
    const stored = await chrome.storage.session.get(key);
    return stored[key];
  }
  async function updateBadge(tabId, result) {
    const text = badgeText(result?.severity, result?.findings.length ?? 0);
    await chrome.action.setBadgeText({ tabId, text });
    if (text) {
      await chrome.action.setBadgeBackgroundColor({ tabId, color: badgeColor(result?.severity) });
    }
  }
  async function getSettings() {
    const stored = await chrome.storage.local.get(SETTINGS_KEY);
    const candidate = stored[SETTINGS_KEY];
    return {
      enabled: candidate?.enabled !== false,
      pausedHosts: Array.isArray(candidate?.pausedHosts) ? candidate.pausedHosts.filter((host) => typeof host === "string") : DEFAULT_SETTINGS.pausedHosts
    };
  }
  async function getActiveTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab;
  }
  function hostFromUrl(url) {
    if (!url) {
      return void 0;
    }
    try {
      const parsed = new URL(url);
      return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.host : void 0;
    } catch {
      return void 0;
    }
  }
  function resultKey(tabId) {
    return `${SESSION_RESULT_PREFIX}${tabId}`;
  }
})();
//# sourceMappingURL=background.js.map
