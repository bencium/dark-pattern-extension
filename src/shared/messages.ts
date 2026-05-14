import type { PopupState, ScanResult } from "./types";

export type ExtensionMessage =
  | { type: "SCAN_RESULT"; result: ScanResult }
  | { type: "GET_SITE_STATE" }
  | { type: "GET_POPUP_STATE" }
  | { type: "RESCAN_TAB" }
  | { type: "CLEAR_TAB_RESULT" }
  | { type: "TOGGLE_PAUSE_SITE"; paused: boolean }
  | { type: "PAUSE_CHANGED"; paused: boolean };

export type MessageResponse =
  | { ok: true }
  | { ok: true; paused: boolean }
  | { ok: true; state: PopupState }
  | { ok: false; error: string };

export const SESSION_RESULT_PREFIX = "tab-result:";
export const SETTINGS_KEY = "settings";
