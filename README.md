# UX Dark Pattern Detector

A local-only Chrome extension that flags likely UX dark patterns from page structure.

The extension analyzes the page the browser receives, including visible text, buttons, forms, selected options, prices, and dynamic checkout changes. It does not inspect private server-side source code, take screenshots, use a cloud model, or send page data to a backend.

![UX Dark Pattern Detector screenshot](public/Screenshot.png)

## Features

- Local source/DOM analysis for common dark-pattern signals.
- Extension badge with `LOW`, `MED`, or `HIGH` risk state.
- Popup analysis grouped by dark-pattern category.
- Plain-English explanations, evidence snippets, signal strength, and severity.
- Scan-on-popup-open behavior for the current page, plus manual rescan control.
- Global on/off switch.
- Debounced rescans after a page has been manually scanned and then changes during checkout or product interactions.
- Automatic clearing of old findings and highlights when the current URL changes.
- Per-site pause control.
- Clear current result control.
- Closed-by-default disclaimer dropdown.
- Generated extension icon in the Chrome toolbar.

## Detection Categories

- Urgency: countdowns, expiring offers, limited-time pressure.
- Scarcity: limited inventory, high-demand claims, active-viewer pressure.
- Preselection: optional add-ons or subscription-like choices selected by default.
- Sneaking costs: fee, charge, tax, or total-cost language that may affect final price.
- Obstruction: account pressure, repeated continuation prompts, or hard-to-avoid flows.
- Forced continuity: free trials, auto-renewal, subscription, or future-charge language.
- Confirmshaming: guilt-based decline wording.
- Misdirection: confusing or uneven action wording.

## Privacy

This extension is designed to keep analysis on the device.

- No backend.
- No screenshots.
- No cloud LLM calls.
- No analytics.
- No `localStorage`.
- No scan history.
- No raw page HTML storage.
- No user-typed form values are read or stored.
- Current-tab findings are stored only in `chrome.storage.session`.
- Settings, such as the global on/off switch and paused sites, are stored in `chrome.storage.local`.
- Page content, URLs, screenshots, and findings are not sent to external services.

The extension asks for broad `http://*/*` and `https://*/*` host access so it can analyze the current page when you open the extension popup or rescan it, and update the toolbar badge. It also uses the `scripting` permission to recover when a tab was already open before the unpacked extension was loaded.

## Disclaimer

This automated review is for general informational and UX best-practice purposes only. It is not legal, financial, or professional advice and does not determine whether any law, regulation, contract, or platform policy has been violated. Results may be incomplete or incorrect. To the fullest extent permitted by law, the author accepts no responsibility for decisions, losses, or disputes arising from use of this analysis. For concerns about a site, contact the relevant site owner or seek advice from a qualified professional.

## Install For Local Testing

1. Install dependencies:

   ```bash
   npm install
   ```

2. Build the extension:

   ```bash
   npm run build
   ```

3. Open `chrome://extensions`.
4. Enable Developer mode.
5. Choose Load unpacked.
6. Select the `dist` folder.

## Development

Run the checks:

```bash
npm run typecheck
npm run test
npm run build
```

Run a rebuild loop while developing:

```bash
npm run watch
```

After rebuilding, reload the unpacked extension from `chrome://extensions` and refresh any already-open tabs.
