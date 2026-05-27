"use strict";

/*
 * TubeTool – Playlist Search  (content script)
 * ============================================
 * Injects a live-filter search input into YouTube's "Save to playlist"
 * desktop popup so users can quickly find a playlist by title.
 *
 * Approach
 * --------
 * YouTube is a single-page application that renders its UI with custom
 * elements.  The "Save to playlist" panel appears inside a
 * <yt-sheet-view-model> dropped into <ytd-popup-container> whenever the
 * user clicks the Save button on a video.  We use a MutationObserver on
 * document.body to detect that element appearing, verify it is the right
 * dialog, and then inject our search bar.
 *
 * Multiple selector fallbacks are maintained so the extension keeps working
 * across YouTube A/B experiments and future UI iterations.
 */


// ─── Selectors ──────────────────────────────────────────────────────────────

/*
 * The root element of the "Save to…" contextual sheet.
 * Listed most-specific first; the first match wins.
 */
const SHEET_SELECTORS = [
  "yt-contextual-sheet-layout",           // current (2025-2026) UI
  "ytd-add-to-playlist-renderer[dialog]", // legacy dialog renderer
];

/*
 * The scrollable list that contains the individual playlist entries.
 */
const LIST_SELECTORS = [
  "yt-list-view-model[role='list']",
  "yt-list-view-model",
  "#playlists.ytd-add-to-playlist-renderer",
];

/*
 * One wrapper element per playlist row.
 */
const ITEM_SELECTORS = [
  "toggleable-list-item-view-model",      // new UI
  "ytd-playlist-add-to-option-renderer",  // legacy UI
];

/*
 * The header element whose aria-label identifies this as a "Save" dialog.
 */
const HEADER_SELECTOR = "yt-panel-header-view-model";


// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Returns the playlist title for a given item element using several strategies
 * so the extension stays resilient to DOM changes.
 *
 * @param {Element} item  A playlist row element (toggleable-list-item-view-model
 *                        or ytd-playlist-add-to-option-renderer).
 * @returns {string}      The playlist title, or an empty string if not found.
 */
function getPlaylistTitle(item) {
  // Strategy 1 — aria-label on the inner list-item view-model.
  // Format: "Playlist name, Private, Not selected"
  const listItem = item.querySelector("yt-list-item-view-model[role='listitem']");
  if (listItem) {
    const label = (listItem.getAttribute("aria-label") || "").trim();
    if (label) return label.split(",")[0].trim();
  }

  // Strategy 2 — aria-label directly on the item wrapper itself.
  const selfLabel = (item.getAttribute("aria-label") || "").trim();
  if (selfLabel) return selfLabel.split(",")[0].trim();

  // Strategy 3 — visible title text in a known element.
  for (const sel of [
    ".ytListItemViewModelTitleText",
    "#video-title",
    "#label",
    ".label",
    "span[role='text']",
  ]) {
    const el = item.querySelector(sel);
    if (el) {
      const text = (el.textContent || "").trim();
      if (text) return text;
    }
  }

  // Strategy 4 — first non-empty text node anywhere in the item.
  const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const t = node.nodeValue.trim();
    if (t) return t;
  }

  return "";
}

/**
 * Normalises a string for case-insensitive, accent-insensitive comparison.
 *
 * @param {string} str
 * @returns {string}
 */
function normalise(str) {
  return str
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // strip combining diacritics
    .toLowerCase();
}

/**
 * Detects whether YouTube is currently in dark mode.
 *
 * Checks the attributes YouTube adds to <html>, then falls back to sampling
 * the computed background colour of the popup panel itself.
 *
 * @param {Element|null} sheetEl  The sheet element, used as fallback.
 * @returns {boolean}
 */
function isDarkMode(sheetEl) {
  const html = document.documentElement;
  if (html.hasAttribute("dark") || html.hasAttribute("darker-dark-theme")) {
    return true;
  }

  if (sheetEl) {
    const bg = window.getComputedStyle(sheetEl).backgroundColor;
    const m  = bg.match(/\d+/g);
    if (m && m.length >= 3) {
      const avg = (parseInt(m[0]) + parseInt(m[1]) + parseInt(m[2])) / 3;
      if (avg < 128) return true;
    }
  }

  return false;
}


// ─── Search UI ───────────────────────────────────────────────────────────────

const WRAPPER_ID = "yt-playlist-search-wrapper";
const INPUT_ID   = "yt-playlist-search-input";
const CLEAR_ID   = "yt-playlist-search-clear";
const EMPTY_ID   = "yt-playlist-search-empty";

/**
 * Builds the search-bar DOM nodes.
 *
 * @returns {{ wrapper: HTMLElement, input: HTMLInputElement,
 *             clear: HTMLButtonElement, empty: HTMLParagraphElement }}
 */
function buildSearchBar() {
  const wrapper = document.createElement("div");
  wrapper.id = WRAPPER_ID;

  const input = document.createElement("input");
  input.id           = INPUT_ID;
  input.type         = "text";
  input.placeholder  = "Search playlists…";
  input.autocomplete = "off";
  input.spellcheck   = false;
  // Accessibility
  input.setAttribute("aria-label", "Search playlists");
  input.setAttribute("role", "searchbox");

  const clear = document.createElement("button");
  clear.id    = CLEAR_ID;
  clear.type  = "button";
  clear.title = "Clear search";
  clear.setAttribute("aria-label", "Clear search");
  clear.textContent = "✕";

  const empty = document.createElement("p");
  empty.id          = EMPTY_ID;
  empty.textContent = "No playlists match your search.";
  empty.setAttribute("aria-live", "polite");

  wrapper.appendChild(input);
  wrapper.appendChild(clear);

  return { wrapper, input, clear, empty };
}

/**
 * Wires up the search bar so it filters the given playlist items.
 * Also blocks all mouse/keyboard events from bubbling to YouTube's player
 * (which would otherwise trigger e.g. fullscreen on double-click).
 *
 * @param {Element}       sheetEl  The sheet root element.
 * @param {Element}       list     The playlist list element.
 * @param {Element[]}     items    Playlist row elements to filter.
 * @param {{ wrapper, input, clear, empty }} nodes  The search bar elements.
 */
function attachSearch(sheetEl, list, items, { wrapper, input, clear, empty }) {
  let rafId = null;

  /** Re-evaluates visibility for every item against the current query. */
  function doFilter() {
    const query   = normalise(input.value);
    let   visible = 0;

    for (const item of items) {
      const title   = normalise(getPlaylistTitle(item));
      const matches = !query || title.includes(query);
      item.classList.toggle("ytps-hidden", !matches);
      if (matches) visible++;
    }

    const hasQuery = input.value.length > 0;
    clear.classList.toggle("visible", hasQuery);
    empty.classList.toggle("visible", hasQuery && visible === 0);
  }

  // Live filtering on every keystroke, throttled to one paint frame.
  input.addEventListener("input", () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(doFilter);
  });

  // Clear button resets the filter.
  clear.addEventListener("click", () => {
    input.value = "";
    doFilter();
    input.focus();
  });

  /*
   * Block all mouse and keyboard events from escaping the search bar.
   *
   * Without this:
   *   - dblclick  → YouTube toggles fullscreen on the video player.
   *   - keydown   → YouTube intercepts shortcut keys (e.g. "/" focuses YT search,
   *                 "f" toggles fullscreen, "k" pauses).
   * We stop propagation at the wrapper level so it covers the input, the clear
   * button, and any future children.
   */
  const BLOCKED_EVENTS = [
    "keydown", "keypress", "keyup",
    "mousedown", "mouseup", "click", "dblclick",
  ];
  for (const evt of BLOCKED_EVENTS) {
    wrapper.addEventListener(evt, (e) => e.stopPropagation(), true);
  }

  // Escape clears the query (but keeps the dialog open).
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && input.value) {
      e.preventDefault(); // prevent the dialog from closing
      input.value = "";
      doFilter();
    }
  });

  // Auto-focus after the dialog has finished its open animation.
  setTimeout(() => input.focus(), 150);
}


// ─── Dialog detection ────────────────────────────────────────────────────────

/**
 * Finds the first matching sheet element in the given root.
 *
 * @param {Document|Element} root
 * @returns {Element|null}
 */
function findSheet(root) {
  root = root || document;
  for (const sel of SHEET_SELECTORS) {
    const el = root.querySelector(sel);
    if (el) return el;
  }
  return null;
}

/**
 * Returns true when sheetEl is the "Save to playlist" dialog
 * (as opposed to some other contextual sheet YouTube may open).
 *
 * @param {Element} sheetEl
 * @returns {boolean}
 */
function isSaveToPlaylistDialog(sheetEl) {
  // Current UI: panel header with aria-label containing "Save".
  const header = sheetEl.querySelector(HEADER_SELECTOR);
  if (header) {
    const label = header.getAttribute("aria-label") || "";
    if (/save/i.test(label)) return true;
  }

  // Legacy renderer is always the save dialog.
  if (sheetEl.tagName === "YTD-ADD-TO-PLAYLIST-RENDERER") return true;

  // Fallback: look for the text "Save to" anywhere in the header area.
  const headerArea = sheetEl.querySelector(
    ".ytContextualSheetLayoutHeaderContainer, #header"
  );
  if (headerArea && /save\s+to/i.test(headerArea.textContent || "")) {
    return true;
  }

  return false;
}

/**
 * Finds the scrollable playlist list inside the sheet.
 *
 * @param {Element} sheetEl
 * @returns {Element|null}
 */
function findList(sheetEl) {
  for (const sel of LIST_SELECTORS) {
    const el = sheetEl.querySelector(sel);
    if (el) return el;
  }
  return null;
}

/**
 * Returns all playlist row elements inside the list.
 *
 * @param {Element} list
 * @returns {Element[]}
 */
function findItems(list) {
  for (const sel of ITEM_SELECTORS) {
    const els = Array.from(list.querySelectorAll(sel));
    if (els.length) return els;
  }
  return [];
}


// ─── Injection ───────────────────────────────────────────────────────────────

/*
 * Tracks which sheet elements have already been processed so we never inject
 * the search bar more than once per dialog instance.
 */
const injectedSheets = new WeakSet();

/**
 * Injects the search bar into a sheet element.
 *
 * YouTube renders playlist items lazily, so this function retries until the
 * list is populated before injecting.
 *
 * @param {Element} sheetEl
 */
function injectSearchBar(sheetEl) {
  if (injectedSheets.has(sheetEl)) return;
  if (!isSaveToPlaylistDialog(sheetEl)) return;

  // Reserve the slot immediately to prevent concurrent injection attempts.
  injectedSheets.add(sheetEl);

  const MAX_ATTEMPTS = 25;
  const RETRY_MS     = 80;
  let   attempts     = 0;

  function tryInject() {
    attempts++;

    const list  = findList(sheetEl);
    const items = list ? findItems(list) : [];

    if (!list || items.length === 0) {
      if (attempts < MAX_ATTEMPTS) {
        setTimeout(tryInject, RETRY_MS);
      }
      return;
    }

    const { wrapper, input, clear, empty } = buildSearchBar();

    // Apply the correct colour scheme before the first paint.
    if (isDarkMode(sheetEl)) {
      wrapper.classList.add("ytps-dark");
    }

    // Insert the search bar between the dialog header and the playlist list.
    const contentContainer =
      sheetEl.querySelector(".ytContextualSheetLayoutContentContainer") ||
      sheetEl.querySelector("#playlists") ||
      list.parentElement;

    if (contentContainer && contentContainer.parentElement) {
      contentContainer.parentElement.insertBefore(wrapper, contentContainer);
      contentContainer.parentElement.insertBefore(empty, contentContainer);
    } else {
      // Graceful fallback: prepend inside the sheet itself.
      sheetEl.insertBefore(empty, sheetEl.firstChild);
      sheetEl.insertBefore(wrapper, sheetEl.firstChild);
    }

    attachSearch(sheetEl, list, items, { wrapper, input, clear, empty });

    /*
     * Watch for items added lazily (e.g. when the user scrolls down or
     * YouTube renders them in batches) and re-apply the current filter.
     */
    const listObserver = new MutationObserver(() => {
      const freshItems = findItems(list);
      if (freshItems.length !== items.length) {
        // Splice new items into the tracked array in-place.
        items.length = 0;
        freshItems.forEach((el) => items.push(el));
        // Re-run the filter with the updated item set.
        input.dispatchEvent(new Event("input"));
      }
    });
    listObserver.observe(list, { childList: true, subtree: true });

    /*
     * Clean up observers when the sheet is removed from the DOM
     * (i.e. when the user closes the dialog).
     */
    const removalObserver = new MutationObserver(() => {
      if (!document.contains(sheetEl)) {
        listObserver.disconnect();
        removalObserver.disconnect();
      }
    });
    removalObserver.observe(document.body, { childList: true, subtree: true });
  }

  tryInject();
}


// ─── Global MutationObserver ──────────────────────────────────────────────────

/**
 * Checks whether `node` (or any descendant) is a sheet element and, if so,
 * attempts to inject the search bar.
 *
 * @param {Node} node
 */
function scanForSheets(node) {
  if (!(node instanceof Element)) return;

  for (const sel of SHEET_SELECTORS) {
    if (node.matches(sel)) {
      injectSearchBar(node);
      return; // the node itself matched; no need to query descendants
    }
  }

  for (const sel of SHEET_SELECTORS) {
    for (const el of node.querySelectorAll(sel)) {
      injectSearchBar(el);
    }
  }
}

/*
 * Main observer — watches the entire document body for new nodes.
 * YouTube's SPA navigation and popup rendering both add nodes to the body
 * subtree, so this catches all dialog open events.
 */
const globalObserver = new MutationObserver((mutations) => {
  for (const mutation of mutations) {
    for (const node of mutation.addedNodes) {
      scanForSheets(node);
    }
  }
});

/**
 * Starts the global observer and handles the edge case where the dialog is
 * already open when the content script loads.
 */
function start() {
  globalObserver.observe(document.body, {
    childList: true,
    subtree:   true,
  });

  // Also watch <ytd-popup-container> for attribute-based show/hide toggling.
  const popupContainer = document.querySelector("ytd-popup-container");
  if (popupContainer) {
    new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "attributes") {
          scanForSheets(mutation.target);
        }
      }
    }).observe(popupContainer, {
      attributes:      true,
      subtree:         true,
      attributeFilter: ["class", "hidden", "aria-hidden"],
    });
  }

  // Handle the case where the dialog is already visible on script load.
  const existingSheet = findSheet(document);
  if (existingSheet) injectSearchBar(existingSheet);
}

// Wait for the document body to be ready before attaching observers.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start);
} else {
  start();
}
