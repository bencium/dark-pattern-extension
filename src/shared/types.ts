export type Severity = "low" | "medium" | "high";

export type PatternCategory =
  | "urgency"
  | "scarcity"
  | "preselection"
  | "sneaking-costs"
  | "obstruction"
  | "forced-continuity"
  | "confirmshaming"
  | "misdirection";

export type Finding = {
  category: PatternCategory;
  severity: Severity;
  title: string;
  explanation: string;
  evidence: string;
  selector?: string;
  confidence: number;
};

export type ScanResult = {
  tabUrlHost: string;
  scannedAt: string;
  severity: Severity;
  findings: Finding[];
};

export type TextSignal = {
  text: string;
  selector?: string;
};

export type ControlSignal = {
  kind: "button" | "link" | "checkbox" | "radio" | "select" | "input";
  text: string;
  nearbyText: string;
  checked?: boolean;
  disabled?: boolean;
  selector?: string;
};

export type PriceSignal = {
  text: string;
  selector?: string;
};

export type PageSnapshot = {
  url: string;
  host: string;
  title: string;
  textBlocks: TextSignal[];
  controls: ControlSignal[];
  prices: PriceSignal[];
};

export type PopupState = {
  host: string;
  enabled: boolean;
  paused: boolean;
  result?: ScanResult;
};

export type PageHighlightState = {
  available: boolean;
  visible: boolean;
  hidden: boolean;
  highlightableCount: number;
};

export type SiteSettings = {
  enabled: boolean;
  pausedHosts: string[];
};
