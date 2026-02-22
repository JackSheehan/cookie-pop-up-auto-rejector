(() => {
  "use strict";

  const CONFIG = {
    debug: false,
    minScoreToClick: 8,
    maxClicksPerScan: 3,
    maxClicksPerPage: 12,
    scanDebounceMs: 250,
    periodicScanMs: 1800,
    ancestorDepth: 6
  };

  const CLICKABLE_SELECTOR = [
    "button",
    "[role='button']",
    "a[href]",
    "input[type='button']",
    "input[type='submit']",
    "summary",
    "div[role='button']",
    "span[role='button']"
  ].join(", ");

  const COOKIE_CONTAINER_SELECTORS = [
    "#onetrust-banner-sdk",
    "#onetrust-consent-sdk",
    ".onetrust-pc-dark-filter",
    "#didomi-host",
    "#didomi-popup",
    ".qc-cmp2-container",
    "[id*='cookie' i]",
    "[class*='cookie' i]",
    "[id*='consent' i]",
    "[class*='consent' i]",
    "[id*='gdpr' i]",
    "[class*='gdpr' i]",
    "[id*='privacy' i]",
    "[class*='privacy' i]",
    "[id*='sp_message' i]",
    "[class*='sp_message' i]",
    "[id*='trustarc' i]",
    "[class*='trustarc' i]",
    "[aria-label*='cookie' i]",
    "[role='dialog']",
    "dialog"
  ].join(", ");

  const KNOWN_REJECT_SELECTORS = [
    "#onetrust-reject-all-handler",
    "button#onetrust-reject-all-handler",
    "button[aria-label*='reject' i]",
    "[id*='didomi-notice-disagree' i]",
    "[id*='disagree' i]",
    "[id*='reject' i][id*='cookie' i]",
    "[class*='reject' i][class*='cookie' i]",
    "[data-testid*='reject' i]",
    "[aria-label*='decline' i]",
    "button[title*='decline' i]",
    ".qc-cmp2-summary-buttons button[mode='secondary']"
  ];

  const COOKIE_CONTEXT_PATTERNS = [
    /\bcookies?\b/i,
    /\bconsent\b/i,
    /\bgdpr\b/i,
    /\btracking\b/i,
    /\badvertising\b/i,
    /\blegitimate interest\b/i,
    /\bpersonal data\b/i,
    /\bvendors?\b/i,
    /\bpartners?\b/i,
    /\bcookie settings?\b/i,
    /\bdo not sell\b/i
  ];

  const CMP_HINT_PATTERNS = [
    /onetrust/i,
    /didomi/i,
    /trustarc/i,
    /quantcast/i,
    /qc-cmp/i,
    /cookiebot/i,
    /iubenda/i,
    /usercentrics/i,
    /sp_message/i
  ];

  const STRONG_REJECT_PATTERNS = [
    /\breject all\b/i,
    /\bdecline all\b/i,
    /\bdeny all\b/i,
    /\bonly necessary\b/i,
    /\bonly essential\b/i,
    /\bnecessary cookies only\b/i,
    /\bessential cookies only\b/i,
    /\bcontinue without accepting\b/i,
    /\bdo not accept\b/i,
    /\bdo not allow\b/i,
    /\bdo not sell\b/i,
    /\btout refuser\b/i,
    /\balles ablehnen\b/i,
    /\brechazar todo\b/i
  ];

  const REJECT_PATTERNS = [
    /\breject\b/i,
    /\bdecline\b/i,
    /\bdeny\b/i,
    /\brefuse\b/i,
    /\bdisagree\b/i,
    /\bopt ?out\b/i,
    /\bno thanks?\b/i,
    /\bablehnen\b/i,
    /\brefuser\b/i,
    /\brechazar\b/i,
    /\brifiuta\b/i
  ];

  const ACCEPT_PATTERNS = [
    /\baccept\b/i,
    /\ballow\b/i,
    /\bagree\b/i,
    /\bconsent\b/i,
    /\bok(ay)?\b/i,
    /\bgot it\b/i,
    /\byes\b/i,
    /\benable\b/i
  ];

  const DISMISS_PATTERNS = [/\bclose\b/i, /\bdismiss\b/i, /\bskip\b/i, /\bcontinue without accepting\b/i, /^×$/];

  const clickedElements = new WeakSet();
  let clicksPerformed = 0;
  let running = false;
  let scanTimer = null;
  let observer = null;

  function log(...args) {
    if (CONFIG.debug) {
      console.debug("[Cookie Auto Rejector]", ...args);
    }
  }

  function normalizeText(value) {
    return String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  function shortText(value, maxLength = 1500) {
    const text = String(value ?? "");
    return text.length > maxLength ? text.slice(0, maxLength) : text;
  }

  function getClassName(el) {
    if (!el) return "";
    if (typeof el.className === "string") return el.className;
    if (typeof el.className?.baseVal === "string") return el.className.baseVal;
    return "";
  }

  function getElementSignals(el) {
    if (!(el instanceof Element)) return "";
    const text = shortText(el.innerText || el.textContent || "");
    const attrs = [
      el.getAttribute("aria-label"),
      el.getAttribute("title"),
      el.getAttribute("value"),
      el.getAttribute("name"),
      el.id,
      getClassName(el)
    ];
    return normalizeText([text, ...attrs].filter(Boolean).join(" "));
  }

  function matchesAny(text, patterns) {
    if (!text) return false;
    return patterns.some((pattern) => pattern.test(text));
  }

  function isVisible(el) {
    if (!(el instanceof Element) || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    if (Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1;
  }

  function isClickable(el) {
    if (!isVisible(el)) return false;
    if (el.getAttribute("disabled") !== null) return false;
    if (el.getAttribute("aria-disabled") === "true") return false;
    return true;
  }

  function hasCookieContext(el) {
    let current = el;
    let depth = 0;

    while (current && depth < CONFIG.ancestorDepth) {
      const signals = getElementSignals(current);
      if (matchesAny(signals, COOKIE_CONTEXT_PATTERNS) || matchesAny(signals, CMP_HINT_PATTERNS)) {
        return true;
      }
      current = current.parentElement;
      depth += 1;
    }

    return false;
  }

  function scoreCandidate(el) {
    const text = getElementSignals(el);
    if (!text) return -Infinity;

    let score = 0;
    if (matchesAny(text, STRONG_REJECT_PATTERNS)) score += 12;
    if (matchesAny(text, REJECT_PATTERNS)) score += 8;
    if (matchesAny(text, ACCEPT_PATTERNS)) score -= 10;
    if (hasCookieContext(el)) score += 7;

    if (/\b(all|alles|todo|tous)\b/.test(text)) score += 2;
    if (/\b(only|essential|necessary)\b/.test(text)) score += 2;

    const tag = el.tagName.toLowerCase();
    if (tag === "button" || el.getAttribute("role") === "button") score += 2;

    const rect = el.getBoundingClientRect();
    if (rect.width >= 36 && rect.height >= 16) score += 1;

    return score;
  }

  function collectKnownCandidates() {
    const found = new Set();

    for (const selector of KNOWN_REJECT_SELECTORS) {
      let matches;
      try {
        matches = document.querySelectorAll(selector);
      } catch {
        continue;
      }
      for (const el of matches) {
        found.add(el);
      }
    }

    return [...found];
  }

  function findCookieContainers() {
    const containers = new Set();

    let primaryMatches = [];
    try {
      primaryMatches = document.querySelectorAll(COOKIE_CONTAINER_SELECTORS);
    } catch {
      primaryMatches = [];
    }

    for (const el of primaryMatches) {
      if (!isVisible(el)) continue;
      const signals = getElementSignals(el);
      if (matchesAny(signals, COOKIE_CONTEXT_PATTERNS) || matchesAny(signals, CMP_HINT_PATTERNS)) {
        containers.add(el);
      }
    }

    const fallbackSelector = "[role='dialog'], dialog, aside, section, form, div[aria-modal='true']";
    for (const el of document.querySelectorAll(fallbackSelector)) {
      if (!isVisible(el)) continue;
      const signals = getElementSignals(el);
      if (matchesAny(signals, COOKIE_CONTEXT_PATTERNS) || matchesAny(signals, CMP_HINT_PATTERNS)) {
        containers.add(el);
      }
    }

    return [...containers];
  }

  function collectGenericCandidates() {
    const found = new Set();
    const containers = findCookieContainers();

    for (const container of containers) {
      let candidates = [];
      try {
        candidates = container.querySelectorAll(CLICKABLE_SELECTOR);
      } catch {
        candidates = [];
      }
      for (const el of candidates) {
        found.add(el);
      }
    }

    for (const el of document.querySelectorAll(CLICKABLE_SELECTOR)) {
      const text = getElementSignals(el);
      if (!text) continue;
      if (matchesAny(text, STRONG_REJECT_PATTERNS) || matchesAny(text, REJECT_PATTERNS)) {
        found.add(el);
      }
    }

    return [...found];
  }

  function collectRejectCandidates() {
    const merged = [...collectKnownCandidates(), ...collectGenericCandidates()];
    const deduped = [...new Set(merged)];

    return deduped
      .filter((el) => !clickedElements.has(el))
      .filter(isClickable)
      .map((el) => {
        const text = getElementSignals(el);
        return {
          el,
          text,
          score: scoreCandidate(el),
          inCookieContext: hasCookieContext(el)
        };
      })
      .filter((entry) => entry.score >= CONFIG.minScoreToClick)
      .filter((entry) => entry.inCookieContext || matchesAny(entry.text, STRONG_REJECT_PATTERNS))
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.el);
  }

  function collectDismissCandidates() {
    const found = [];
    const containers = findCookieContainers();

    for (const container of containers) {
      let clickables = [];
      try {
        clickables = container.querySelectorAll(CLICKABLE_SELECTOR);
      } catch {
        clickables = [];
      }

      for (const el of clickables) {
        if (!isClickable(el) || clickedElements.has(el)) continue;
        const text = getElementSignals(el);
        if (!text) continue;
        if (!hasCookieContext(el)) continue;
        if (matchesAny(text, DISMISS_PATTERNS)) {
          found.push(el);
        }
      }
    }

    return found;
  }

  function clickCandidate(el) {
    if (!isClickable(el)) return false;

    const label = shortText(getElementSignals(el), 100);

    try {
      el.focus({ preventScroll: true });
    } catch {
      // Ignore focus errors
    }

    const events = ["pointerdown", "mousedown", "pointerup", "mouseup", "click"];
    for (const type of events) {
      try {
        el.dispatchEvent(
          new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            view: window,
            buttons: 1
          })
        );
      } catch {
        // Ignore dispatch errors
      }
    }

    try {
      el.click();
    } catch {
      // Ignore click errors
    }

    clickedElements.add(el);
    clicksPerformed += 1;
    log("Clicked:", label);

    return true;
  }

  function unlockScrollIfNeeded() {
    const html = document.documentElement;
    if (!html) return;

    const htmlStyle = window.getComputedStyle(html);
    if (htmlStyle.overflow === "hidden") {
      html.style.setProperty("overflow", "auto", "important");
    }

    if (document.body) {
      const bodyStyle = window.getComputedStyle(document.body);
      if (bodyStyle.overflow === "hidden") {
        document.body.style.setProperty("overflow", "auto", "important");
      }
    }
  }

  function hideResidualOverlays() {
    const overlaySelector = [
      "[id*='cookie' i]",
      "[class*='cookie' i]",
      "[id*='consent' i]",
      "[class*='consent' i]",
      "[id*='onetrust' i]",
      "[class*='onetrust' i]",
      "[id*='didomi' i]",
      "[class*='didomi' i]",
      "[id*='sp_message' i]",
      "[class*='sp_message' i]",
      "dialog",
      "[role='dialog']"
    ].join(", ");

    let overlays = [];
    try {
      overlays = document.querySelectorAll(overlaySelector);
    } catch {
      overlays = [];
    }

    let hidden = 0;
    for (const el of overlays) {
      if (hidden >= 4) break;
      if (!isVisible(el)) continue;

      const style = window.getComputedStyle(el);
      if (style.position !== "fixed" && style.position !== "sticky") continue;

      const rect = el.getBoundingClientRect();
      const isLarge = rect.width >= window.innerWidth * 0.65 && rect.height >= 80;
      if (!isLarge) continue;

      const signals = getElementSignals(el);
      if (!matchesAny(signals, COOKIE_CONTEXT_PATTERNS) && !matchesAny(signals, CMP_HINT_PATTERNS)) {
        continue;
      }

      el.style.setProperty("display", "none", "important");
      hidden += 1;
    }

    if (hidden > 0) {
      log("Hidden overlays:", hidden);
    }

    unlockScrollIfNeeded();
  }

  function runScan(reason = "manual") {
    if (running) return;
    if (clicksPerformed >= CONFIG.maxClicksPerPage) return;

    running = true;
    log("Scanning:", reason);

    try {
      const rejectCandidates = collectRejectCandidates();
      let clickedSomething = false;

      for (const candidate of rejectCandidates.slice(0, CONFIG.maxClicksPerScan)) {
        if (clicksPerformed >= CONFIG.maxClicksPerPage) break;
        if (clickCandidate(candidate)) {
          clickedSomething = true;
        }
      }

      if (!clickedSomething) {
        const dismissCandidates = collectDismissCandidates();
        if (dismissCandidates.length > 0) {
          clickedSomething = clickCandidate(dismissCandidates[0]);
        }
      }

      if (clickedSomething) {
        setTimeout(hideResidualOverlays, 300);
        setTimeout(() => runScan("follow-up"), 850);
      } else {
        hideResidualOverlays();
      }
    } finally {
      running = false;
    }
  }

  function scheduleScan(reason = "scheduled") {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(() => runScan(reason), CONFIG.scanDebounceMs);
  }

  function start() {
    runScan("startup");

    observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.addedNodes && mutation.addedNodes.length > 0) {
          scheduleScan("mutation");
          break;
        }
      }
    });

    if (document.documentElement) {
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true
      });
    }

    setInterval(() => runScan("interval"), CONFIG.periodicScanMs);
    window.addEventListener("load", () => runScan("window-load"), { once: true });
    document.addEventListener("click", () => scheduleScan("user-click"), true);
  }

  start();
})();
