import type { PageHighlightState, PopupState, ScanResult } from "./types";

export type ExtensionMessage =
  | { type: "SCAN_RESULT"; result: ScanResult }
  | { type: "PAGE_URL_CHANGED"; url: string }
  | { type: "GET_SITE_STATE" }
  | { type: "GET_POPUP_STATE" }
  | { type: "GET_PAGE_HIGHLIGHT_STATE" }
  | { type: "RESCAN_TAB" }
  | { type: "CLEAR_TAB_RESULT" }
  | { type: "SHOW_PAGE_HIGHLIGHTS" }
  | { type: "HIDE_PAGE_HIGHLIGHTS" }
  | { type: "SCROLL_TO_FINDING"; selector: string }
  | { type: "TOGGLE_EXTENSION_ENABLED"; enabled: boolean }
  | { type: "EXTENSION_ENABLED_CHANGED"; enabled: boolean }
  | { type: "TOGGLE_PAUSE_SITE"; paused: boolean }
  | { type: "PAUSE_CHANGED"; paused: boolean };

export type MessageResponse =
  | { ok: true }
  | { ok: true; enabled: boolean; paused: boolean }
  | { ok: true; state: PopupState }
  | { ok: true; highlightState: PageHighlightState }
  | { ok: false; error: string };

export const SESSION_RESULT_PREFIX = "tab-result:";
export const SETTINGS_KEY = "settings";
