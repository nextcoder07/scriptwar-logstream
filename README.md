<div align="center">

# LogStream 50K (Lite) — Zero-Jank Virtualized Terminal

### *50,000 initial logs. 25 live logs/sec. Never more than 60 DOM nodes.*

A high-performance browser log inspector built with pure Vanilla HTML5, CSS3, ES6+ JavaScript, and native Canvas — featuring a fixed reusable `.log-row` pool, sticky auto-scroll, severity filtering, plain-text & regex search, jump-to-match navigation, and a live error-rate sparkline.

<p>
  <kbd>TASK_04 · MODERATE</kbd>
  &nbsp;
  <kbd>200 POINTS</kbd>
  &nbsp;
  <kbd>2 CHECKPOINTS</kbd>
  &nbsp;
  <kbd>VANILLA JS</kbd>
  &nbsp;
  <kbd>HARD CAP: 60 DOM NODES</kbd>
</p>

<br>

**[Overview](#overview)** &nbsp;·&nbsp;
**[Features](#features)** &nbsp;·&nbsp;
**[Screenshots](#screenshots)** &nbsp;·&nbsp;
**[Architecture](#architecture)** &nbsp;·&nbsp;
**[Run Locally](#run-locally)** &nbsp;·&nbsp;
**[Technical Q&A](#technical-qa)**

<br>

<img src="./assets/screenshots/01-live-stream.jpg" alt="LogStream 50K live pinned virtualized terminal with 50,070 logs and 60/60 DOM nodes" width="900">

</div>

---

## Overview

**LogStream 50K** renders 50,000 initial server log records plus 25 live streaming logs per second smoothly in the browser without creating 50,000 DOM elements. Only a **fixed reusable pool of 60 `.log-row` elements** ever exists in the DOM, positioned inside a full-height spacer container using `translate3d` transforms and `requestAnimationFrame` batching.

---

## Features

<table>
  <thead>
    <tr>
      <th>Feature</th>
      <th>Checkpoint</th>
      <th>What It Does</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><b>50K Load + 25/s Live Stream</b></td>
      <td><code>CP 1 · 100 PTS</code></td>
      <td>Loads 50,000 initial records and streams 25 new logs/sec via a standalone swappable <code>generator.js</code> with Pause/Resume support.</td>
    </tr>
    <tr>
      <td><b>Fixed-Pool Virtualization (≤ 60 Nodes)</b></td>
      <td><code>CP 1 · 100 PTS</code></td>
      <td>Creates exactly 60 reusable <code>.log-row</code> elements once and recycles them across scroll, filter, resize, and zoom-out events.</td>
    </tr>
    <tr>
      <td><b>Live Stats Bar</b></td>
      <td><code>CP 1 · 100 PTS</code></td>
      <td>Displays real Total Logs, Filtered Count, Active DOM Nodes (<code>document.querySelectorAll('.log-row').length</code>), Stream Rate, and Matches.</td>
    </tr>
    <tr>
      <td><b>Sticky Auto-Scroll</b></td>
      <td><code>CP 2 · 100 PTS</code></td>
      <td>Follows incoming logs when pinned to the bottom, pauses immediately on upward user scroll, and reveals a <b>Jump to Latest</b> button.</td>
    </tr>
    <tr>
      <td><b>Severity Filtering</b></td>
      <td><code>CP 2 · 100 PTS</code></td>
      <td>Independent toggles for <code>INFO</code>, <code>WARN</code>, <code>ERROR</code>, and <code>DEBUG</code> backed by non-destructive filtered index arrays.</td>
    </tr>
    <tr>
      <td><b>Keyword Search &amp; Jump-to-Match</b></td>
      <td><code>CP 2 · 100 PTS</code></td>
      <td>Case-insensitive live search with XSS-safe <code>&lt;mark&gt;</code> highlighting and <b>Prev / Next</b> navigation using filtered indices.</td>
    </tr>
    <tr>
      <td><b>Regex Search Mode</b></td>
      <td><code>OPTIONAL</code></td>
      <td>Toggle between plain-text and regex modes with safe <code>try/catch</code> compilation, inline error reporting, and zero-length match protection.</td>
    </tr>
    <tr>
      <td><b>Canvas Error-Rate Sparkline</b></td>
      <td><code>OPTIONAL</code></td>
      <td>Native Canvas rolling 60-second sparkline counting actual incoming <code>ERROR</code> records per second with DPR scaling and <code>ResizeObserver</code>.</td>
    </tr>
  </tbody>
</table>

---

## Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./assets/screenshots/01-live-stream.jpg" alt="Live streaming terminal with 50,070 total logs, 60/60 DOM nodes, and pinned auto-scroll" width="100%">
      <br><sub><b>1. Live Stream (Pinned)</b> — <code>50,070</code> logs, <code>60 / 60</code> DOM nodes, <code>25/s</code> rate &amp; live sparkline</sub>
    </td>
    <td width="50%" align="center">
      <img src="./assets/screenshots/02-autoscroll-paused.jpg" alt="Scrolled upward while live streaming showing Jump to Latest button and active error sparkline" width="100%">
      <br><sub><b>2. Sticky Auto-Scroll Paused</b> — Scrolled up while live; <b>Jump to Latest ↓</b> shown &amp; active <code>ERR / SEC</code> sparkline</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./assets/screenshots/03-stream-paused.jpg" alt="Paused stream state showing 0/s rate and Resume Stream button" width="100%">
      <br><sub><b>3. Stream Paused</b> — <code>PAUSED</code> badge, <code>0/s</code> rate, no records dropped</sub>
    </td>
    <td width="50%" align="center">
      <img src="./assets/screenshots/04-filtered-search.jpg" alt="ERROR severity filter with keyword search timeout highlighting and match navigation" width="100%">
      <br><sub><b>4. Filtered Search &amp; Match Nav</b> — <code>ERROR</code> only (<code>5,073</code>), <code>timeout</code> (<code>8 / 1,032</code>), highlighted row <code>#25</code></sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="./assets/screenshots/05-regex-error.jpg" alt="Regex mode displaying inline validation error for invalid pattern [shoutout" width="75%">
      <br><sub><b>5. Regex Error Handling (Optional)</b> — Safe inline error banner for invalid pattern <code>[shoutout</code></sub>
    </td>
  </tr>
</table>

---

## Architecture

```mermaid
flowchart LR
  G["generator.js<br/>(50K init + 25/s stream)"] --> L["js/logs.js<br/>(raw[] + filteredIndices[])"]
  L --> S["js/search.js<br/>(text / regex matcher)"]
  L --> P["js/sparkline.js<br/>(Canvas ERROR/s buckets)"]
  L --> V["js/virtualizer.js<br/>(60-row fixed pool)"]
  S --> V
  V --> DOM["Terminal Viewport<br/>translate3d + spacer"]
```

### Generator Integration Note
`generator.js` is a standalone development fallback that implements `generateInitial(count)`, `subscribe(cb)`, `start()`, `pause()`, `resume()`, `stop()`, and `getState()` using the schema `{ id, timestamp, level, message }`. Because it is isolated behind this interface, an official organizer generator can be adapted into `generator.js` without modifying the virtualizer, search, sparkline, or UI modules.

---

## Tech Stack & Project Structure

```text
scriptwar-logstream/
├── index.html          # Semantic dark terminal layout, stats strip, toolbar & sparkline
├── css/
│   └── style.css       # Charcoal monospace theme, fixed row height, will-change: transform
├── generator.js        # Standalone swappable fallback generator (50,000 init + 25/s)
├── js/
│   ├── app.js          # rAF batching, sticky auto-scroll detection, controls & teardown
│   ├── logs.js         # Raw log store + non-destructive severity filtering
│   ├── search.js       # Plain-text/Regex search, incremental stream matching & safe highlight
│   ├── virtualizer.js  # Fixed 60-node reusable .log-row pool & zoom-safe layout math
│   └── sparkline.js    # Native Canvas live ERROR/sec rolling sparkline (DPR + ResizeObserver)
├── assets/
│   └── screenshots/    # Application screenshots (live, paused auto-scroll, paused stream, filtered search, regex error)
├── README.md
└── .gitignore
```

---

## Run Locally

Serve over HTTP so browsers allow native ES module imports (`<script type="module">` is blocked over `file://`):

```bash
# Option 1: Python 3
python -m http.server 4176

# Option 2: Node.js
npx serve -l 4176 .
```

Then open **`http://127.0.0.1:4176`** in any modern browser.

<details>
<summary><b>Verification &amp; Automated Checks Executed (Node.js)</b></summary>

<br>

- `node --check` passed on `generator.js` and all 5 modules under `js/`.
- All 27 DOM element IDs referenced in `js/app.js` verified against `index.html`.
- Zero `innerHTML`, `document.write`, `eval(`, or external URLs/CDNs in executable code (all highlighting uses `createTextNode` + `<mark>` elements).
- Unit test suite passed for:
  - `generator.js`: exactly 50,000 initial records, schema check, duplicate subscription prevention, live ~25/s timing, pause/resume/stop.
  - `logs.js`: O(batch) append, non-destructive severity filtering, zero-match handling, XSS-like message storage.
  - `search.js`: plain-text & regex compilation, invalid regex error reporting, zero-length regex guard, filtered-index match navigation & wraparound, incremental append matching.
  - `virtualizer.js`: `computeVirtualLayout()` verified at `600px`, `1200px`, `1800px`, `4000px`, and `10000px` viewport heights — `renderCount <= 60` and `visibleCapacity <= 60` at all zoom levels, accurate bottom alignment, empty (`0`) and small (`7`) datasets.

- **Note:** Automated checks above ran in Node.js (module syntax, DOM IDs, security scan, layout math, and store/search/generator unit tests). Full live-browser verification (zoom-out DOM cap, resize, continuous auto-follow, and 0 Chrome Console errors) should be confirmed in a real browser.

</details>

---

## Security & Performance Notes

- **XSS prevention:** Log messages are always treated as untrusted text. Normal rows use `textContent`, and highlighted search matches are built with `document.createTextNode()` + `<mark class="log-hit">` elements — never raw `innerHTML`.
- **Incremental pipeline:** Incoming batches append directly to `logs` and `filteredIndices` in `O(batch)` time. Active searches test **only** newly appended filtered rows instead of rescanning all 50,000+ historical entries.
- **No duplicate timers or leaks:** `generator.js` deduplicates subscribers with a `Set` and guards against duplicate intervals; `beforeunload` unsubscribes, stops timers, and disconnects `ResizeObserver` instances.

---

## Technical Q&A

### Question 01 — Row Reuse & Hard 60-Node Cap on Zoom-Out

> *"Show me how you update .log-row elements on scroll. Are you reusing a fixed pool of nodes or re-rendering the visible slice, and how do you guarantee it never goes above 60 nodes even if I zoom out?"*

I reuse a **fixed pool of exactly 60 `.log-row` DOM nodes** created once during initialization in `createVirtualizer()` (`js/virtualizer.js`) — scrolling, streaming, and filtering never create or destroy rows. When zooming out makes the viewport taller than 60 rows at `26 px` each, `computeVirtualLayout()` shrinks `overscan` to `0` first and then scales up `effectiveRowHeight = Math.ceil(viewportHeight / MAX_DOM_ROWS)` so `renderCount` can never exceed `60` while spacer height and offsets stay synchronized.

```js
// js/virtualizer.js — fixed 60-node pool created once
const pool = new Array(MAX_DOM_ROWS); // MAX_DOM_ROWS = 60
const fragment = document.createDocumentFragment();
for (let i = 0; i < MAX_DOM_ROWS; i++) {
  const item = createRowElement();
  pool[i] = item;
  fragment.appendChild(item.el);
}
windowEl.appendChild(fragment);

// Zoom-out protection inside computeVirtualLayout()
if (baseVisibleCount + overscan * 2 > maxDomRows) {
  effectiveOverscan = Math.max(0, Math.floor((maxDomRows - baseVisibleCount) / 2));

  if (Math.ceil(safeViewportHeight / baseRowHeight) > maxDomRows) {
    effectiveOverscan = 0;
    effectiveRowHeight = Math.ceil(safeViewportHeight / maxDomRows);
  }
}
```

On each `render()`, `spacerEl.style.height` is set to `totalHeight`, `windowEl.style.transform` shifts to `translate3d(0, offsetY, 0)`, and each pooled slot either updates its text/level/height in place (`updateRow()`) or hides (`hideSlot()`) when unused.

---

### Question 02 — Distinguishing User Scroll & Filtered Next Match Math

> *"While 25 new logs are coming in every second, how does your code know the difference between me scrolling up and your own auto-scroll? Also, how does 'Next Match' figure out the exact scrollTop when a level filter is turned on?"*

Before any code-driven scroll (`auto-scroll`, `Jump to Latest`, resize, or `Prev`/`Next Match`), `setProgrammaticScroll()` sets `isProgrammaticScroll = true` and `programmaticTargetTop` (with no `scroll-behavior: smooth` multi-frame lag), while genuine user intent (`wheel`, `touch`, scrollbar-track `pointerdown` checked via `getBoundingClientRect()`, and `ArrowUp`/`PageUp`/`Home` keys) is tracked separately — so clicking/selecting log text, spacer growth, and zoom rounding cannot unpin `isPinnedToBottom`. For **Next Match**, `searchController` stores match positions as **indices inside `filteredIndices`** (the active severity-filtered list, not the raw 50,000-log array), so `getScrollTopForFilteredIndex()` computes the exact offset with the current `effectiveRowHeight`.

```js
// js/app.js — viewport-relative scrollbar hit-test (not child-relative offsetX)
function isPointerOnScrollbar(event) {
  const rect = dom.viewport.getBoundingClientRect();
  const scrollbarWidth = dom.viewport.offsetWidth - dom.viewport.clientWidth;
  const gutter = scrollbarWidth > 0 ? scrollbarWidth : 16;
  return (
    event.clientX >= rect.right - gutter &&
    event.clientX <= rect.right &&
    event.clientY >= rect.top &&
    event.clientY <= rect.bottom
  );
}

// js/app.js — directional user scroll intent prevents pending programmatic events from repinning
function handleViewportScroll() {
  const currentTop = dom.viewport.scrollTop;
  const movedUp = currentTop < lastScrollTop - 1;
  const movedDown = currentTop > lastScrollTop + 1;
  lastScrollTop = currentTop;

  if (isProgrammaticScroll) {
    const matchesTarget =
      programmaticTargetTop !== null &&
      Math.abs(currentTop - programmaticTargetTop) <= PROGRAMMATIC_SCROLL_EPSILON_PX;
    isProgrammaticScroll = false;
    programmaticTargetTop = null;
    if (matchesTarget) {
      scheduleRender();
      return;
    }
  }

  const nearBottom = virtualizer.getMaxScrollTop() - currentTop <= BOTTOM_PIN_THRESHOLD_PX;
  if (userScrollDirection === "up" || (isUserPointerScrolling && movedUp)) {
    if (isPinnedToBottom) {
      isPinnedToBottom = false;
      updateAutoScrollUi();
    }
  } else if (userScrollDirection === "down" || (isUserPointerScrolling && movedDown)) {
    if (nearBottom && !isPinnedToBottom) {
      isPinnedToBottom = true;
      updateAutoScrollUi();
    } else if (!nearBottom && isPinnedToBottom) {
      isPinnedToBottom = false;
      updateAutoScrollUi();
    }
  }

  if (!isUserPointerScrolling) userScrollDirection = "none";
  scheduleRender();
}

// js/virtualizer.js — filtered-index scrollTop math
function getScrollTopForFilteredIndex(filteredIndex) {
  const totalCount = logStore.getFilteredCount();
  const layout = computeVirtualLayout({
    scrollTop: viewportEl.scrollTop,
    viewportHeight: viewportEl.clientHeight,
    totalCount
  });
  const targetTop = filteredIndex * layout.effectiveRowHeight;
  const centered = targetTop - Math.floor((viewportEl.clientHeight - layout.effectiveRowHeight) / 2);
  return Math.min(layout.maxScrollTop, Math.max(0, centered));
}
```

---

<div align="center">

<sub>Built with pure Vanilla HTML, CSS &amp; JavaScript — <b>by nextcoder07</b></sub>

</div>
