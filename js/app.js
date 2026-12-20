/**
 * LogStream 50K — Application controller.
 * Wires the swappable `generator.js` stream into the log store, search engine,
 * fixed-pool virtualizer, live Canvas error sparkline, and sticky auto-scroll.
 */

import { createLogGenerator, INITIAL_LOG_COUNT, STREAM_RATE_PER_SEC } from "../generator.js";
import { createLogStore, VALID_LEVELS } from "./logs.js";
import { createSearchController } from "./search.js";
import { createVirtualizer } from "./virtualizer.js";
import { createErrorSparkline } from "./sparkline.js";

const BOTTOM_PIN_THRESHOLD_PX = 28;
const PROGRAMMATIC_SCROLL_EPSILON_PX = 2;

const dom = {
  viewport: document.getElementById("log-viewport"),
  spacer: document.getElementById("log-spacer"),
  window: document.getElementById("log-window"),
  emptyState: document.getElementById("empty-state"),
  btnJumpLatest: document.getElementById("btn-jump-latest"),
  btnToggleStream: document.getElementById("btn-toggle-stream"),
  streamBadge: document.getElementById("stream-badge"),
  streamBadgeText: document.getElementById("stream-badge-text"),
  statTotal: document.getElementById("stat-total"),
  statFiltered: document.getElementById("stat-filtered"),
  statDom: document.getElementById("stat-dom"),
  statRate: document.getElementById("stat-rate"),
  statMatches: document.getElementById("stat-matches"),
  searchInput: document.getElementById("search-input"),
  searchMode: document.getElementById("search-mode"),
  searchError: document.getElementById("search-error"),
  btnPrevMatch: document.getElementById("btn-prev-match"),
  btnNextMatch: document.getElementById("btn-next-match"),
  filterChips: Array.from(document.querySelectorAll(".filter-chip")),
  levelCounts: {
    INFO: document.getElementById("count-INFO"),
    WARN: document.getElementById("count-WARN"),
    ERROR: document.getElementById("count-ERROR"),
    DEBUG: document.getElementById("count-DEBUG")
  },
  sparklineCanvas: document.getElementById("error-sparkline"),
  errRateValue: document.getElementById("err-rate-value"),
  footerStream: document.getElementById("footer-stream"),
  footerFilters: document.getElementById("footer-filters"),
  footerAutoscroll: document.getElementById("footer-autoscroll")
};

// Core modules
const generator = createLogGenerator({
  initialCount: INITIAL_LOG_COUNT,
  ratePerSecond: STREAM_RATE_PER_SEC
});
const logStore = createLogStore();
const searchController = createSearchController(logStore);
const virtualizer = createVirtualizer({
  viewportEl: dom.viewport,
  spacerEl: dom.spacer,
  windowEl: dom.window,
  logStore,
  searchController
});
const sparkline = createErrorSparkline(dom.sparklineCanvas, {
  bucketCount: 60,
  bucketMs: 1000,
  redrawMs: 500
});

// UI & scroll coordination state
let isPaused = false;
let isPinnedToBottom = true;
let isProgrammaticScroll = false;
let programmaticTargetTop = null;
let isUserPointerScrolling = false;
let userScrollDirection = "none"; // "none" | "up" | "down"
let lastScrollTop = 0;
let lastTouchY = null;
let rafScheduled = false;
let pendingStatsRefresh = true;
let pendingJumpToBottom = false;

// Measured live stream rate (rolling 1s window)
let recentIngestCount = 0;
let measuredRate = STREAM_RATE_PER_SEC;
let rateTimerId = null;
let unsubscribeStream = null;
let viewportResizeObserver = null;

function formatNumber(n) {
  return n.toLocaleString("en-US");
}

function setProgrammaticScroll(targetTop) {
  const maxScroll = virtualizer.getMaxScrollTop();
  const clamped = Math.min(maxScroll, Math.max(0, Math.round(targetTop)));
  const prevTop = dom.viewport.scrollTop;

  // If already at the exact target position, no scroll event will fire.
  if (Math.abs(prevTop - clamped) <= 0.5) {
    return;
  }

  isProgrammaticScroll = true;
  programmaticTargetTop = clamped;
  dom.viewport.scrollTop = clamped;
}

function updateAutoScrollUi() {
  dom.btnJumpLatest.hidden = isPinnedToBottom;
  dom.footerAutoscroll.textContent = isPinnedToBottom
    ? "Auto-scroll: PINNED"
    : "Auto-scroll: PAUSED (scrolled up)";
  dom.footerAutoscroll.classList.toggle("is-pinned", isPinnedToBottom);
  dom.footerAutoscroll.classList.toggle("is-unpinned", !isPinnedToBottom);
}

function updateSearchUi() {
  const s = searchController.getState();

  dom.searchInput.classList.toggle("is-invalid", !s.valid);
  if (!s.valid && s.error) {
    dom.searchError.hidden = false;
    const msg = s.error.replace(/^Invalid regular expression:\s*/i, "");
    dom.searchError.textContent = `Invalid regular expression: ${msg}`;
  } else {
    dom.searchError.hidden = true;
    dom.searchError.textContent = "";
  }

  const hasMatches = s.active && s.valid && s.matchCount > 0;
  dom.btnPrevMatch.disabled = !hasMatches;
  dom.btnNextMatch.disabled = !hasMatches;

  if (!s.active) {
    dom.statMatches.textContent = "0";
  } else if (!s.valid) {
    dom.statMatches.textContent = "ERR";
  } else if (s.matchCount === 0) {
    dom.statMatches.textContent = "0";
  } else {
    dom.statMatches.textContent = `${formatNumber(s.activeCursor + 1)} / ${formatNumber(s.matchCount)}`;
  }
}

function updateStatsUi() {
  const total = logStore.getTotalCount();
  const filtered = logStore.getFilteredCount();
  const counts = logStore.getCounts();
  const domNodes = virtualizer.getDomNodeCount();

  dom.statTotal.textContent = formatNumber(total);
  dom.statFiltered.textContent = formatNumber(filtered);
  dom.statDom.textContent = `${domNodes} / ${virtualizer.MAX_DOM_ROWS}`;
  dom.statRate.textContent = isPaused ? "0/s" : `${measuredRate}/s`;
  dom.errRateValue.textContent = String(sparkline.getLatestRate());

  for (const level of VALID_LEVELS) {
    dom.levelCounts[level].textContent = formatNumber(counts[level]);
  }

  dom.emptyState.hidden = filtered > 0;
  const activeLevels = logStore.getActiveLevels();
  dom.footerFilters.textContent =
    activeLevels.length > 0
      ? `Filters: ${activeLevels.join(", ")}`
      : "Filters: NONE";

  updateSearchUi();
  updateAutoScrollUi();
}

function scheduleRender({ refreshStats = false, scrollToBottom = false } = {}) {
  if (refreshStats) pendingStatsRefresh = true;
  if (scrollToBottom) pendingJumpToBottom = true;

  if (rafScheduled) return;
  rafScheduled = true;

  window.requestAnimationFrame(() => {
    rafScheduled = false;

    // Render first so spacerEl.style.height reflects the latest filtered count
    // BEFORE pinning scrollTop to the true new bottom (prevents stale maxScrollTop).
    virtualizer.render();

    if (pendingJumpToBottom && isPinnedToBottom) {
      pendingJumpToBottom = false;
      const maxTop = virtualizer.getMaxScrollTop();
      if (Math.abs(dom.viewport.scrollTop - maxTop) > 1) {
        setProgrammaticScroll(maxTop);
        virtualizer.render();
      }
    } else {
      pendingJumpToBottom = false;
    }

    if (pendingStatsRefresh) {
      pendingStatsRefresh = false;
      updateStatsUi();
    }
  });
}

function updateStreamUi() {
  dom.streamBadge.classList.toggle("is-live", !isPaused);
  dom.streamBadge.classList.toggle("is-paused", isPaused);
  dom.streamBadgeText.textContent = isPaused ? "PAUSED" : `LIVE · ${measuredRate}/s`;

  dom.btnToggleStream.textContent = isPaused ? "Resume Stream" : "Pause Stream";
  dom.btnToggleStream.classList.toggle("is-paused", isPaused);
  dom.footerStream.textContent = isPaused
    ? "Stream: paused (no records dropped)"
    : "Stream: active (fallback generator)";
  dom.statRate.textContent = isPaused ? "0/s" : `${measuredRate}/s`;
}

// Event handlers
function handleIncomingBatch(batch) {
  const wasPinned = isPinnedToBottom;
  const { addedCount, addedFilteredPositions, errorCount } = logStore.appendBatch(batch);
  if (addedCount === 0) return;

  recentIngestCount += addedCount;
  if (errorCount > 0) {
    sparkline.recordErrors(errorCount, Date.now());
  }

  searchController.onRecordsAppended(addedFilteredPositions);
  scheduleRender({
    refreshStats: true,
    scrollToBottom: wasPinned
  });
}

function pauseAutoScrollForUser() {
  if (isPinnedToBottom) {
    isPinnedToBottom = false;
    updateAutoScrollUi();
  }
}

function handleViewportWheel(event) {
  if (event.deltaY < 0) {
    userScrollDirection = "up";
    pauseAutoScrollForUser();
  } else if (event.deltaY > 0 && !isPinnedToBottom) {
    userScrollDirection = "down";
  }
}

function handleViewportTouchStart(event) {
  if (event.touches.length === 1) {
    lastTouchY = event.touches[0].clientY;
    userScrollDirection = "none";
  }
}

function handleViewportTouchMove(event) {
  if (event.touches.length === 1 && lastTouchY !== null) {
    const currentY = event.touches[0].clientY;
    // Dragging finger downward scrolls the viewport upward toward older logs
    if (currentY > lastTouchY + 2) {
      userScrollDirection = "up";
      pauseAutoScrollForUser();
    } else if (currentY < lastTouchY - 2) {
      userScrollDirection = "down";
    }
    lastTouchY = currentY;
  }
}

function handleViewportTouchEnd() {
  lastTouchY = null;
  userScrollDirection = "none";
}

function isPointerOnScrollbar(event) {
  const rect = dom.viewport.getBoundingClientRect();
  const scrollbarWidth = dom.viewport.offsetWidth - dom.viewport.clientWidth;
  // Classic scrollbar: exact gutter width.
  // Overlay scrollbar (width 0): treat only the rightmost 16px edge as scrollbar track.
  const gutter = scrollbarWidth > 0 ? scrollbarWidth : 16;
  return (
    event.clientX >= rect.right - gutter &&
    event.clientX <= rect.right &&
    event.clientY >= rect.top &&
    event.clientY <= rect.bottom
  );
}

function handleViewportPointerDown(event) {
  // Only classify scrollbar-track drags (or middle-click autoscroll) as scrolling.
  // Ordinary clicks and text selection inside log rows must not pause auto-scroll.
  if (event.button === 1 || (event.button === 0 && isPointerOnScrollbar(event))) {
    isUserPointerScrolling = true;
    userScrollDirection = "none";
  }
}

function handleGlobalPointerUp() {
  isUserPointerScrolling = false;
  userScrollDirection = "none";
}

function handleViewportKeydown(event) {
  if (event.key === "ArrowUp" || event.key === "PageUp" || event.key === "Home") {
    userScrollDirection = "up";
    pauseAutoScrollForUser();
  } else if (event.key === "ArrowDown" || event.key === "PageDown" || event.key === "End") {
    userScrollDirection = "down";
  }
}

function handleViewportScroll() {
  const currentTop = dom.viewport.scrollTop;
  const movedUp = currentTop < lastScrollTop - 1;
  const movedDown = currentTop > lastScrollTop + 1;
  lastScrollTop = currentTop;

  // 1. Consume application-controlled scroll events without EVER repinning
  //    (so a pending programmatic event arriving after user upward scroll cannot cancel pause).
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

  const maxScroll = virtualizer.getMaxScrollTop();
  const nearBottom = maxScroll - currentTop <= BOTTOM_PIN_THRESHOLD_PX;

  // 2. Genuine upward user input always takes priority — never repin on upward intent.
  if (userScrollDirection === "up" || (isUserPointerScrolling && movedUp)) {
    if (isPinnedToBottom) {
      isPinnedToBottom = false;
      updateAutoScrollUi();
    }
  } else if (userScrollDirection === "down" || (isUserPointerScrolling && movedDown)) {
    // 3. Only restore pinned mode when the user deliberately scrolls back down to the bottom.
    if (nearBottom && !isPinnedToBottom) {
      isPinnedToBottom = true;
      updateAutoScrollUi();
    } else if (!nearBottom && isPinnedToBottom) {
      isPinnedToBottom = false;
      updateAutoScrollUi();
    }
  }

  if (!isUserPointerScrolling) {
    userScrollDirection = "none";
  }

  scheduleRender();
}

function handleToggleStream() {
  isPaused = !isPaused;
  if (isPaused) {
    generator.pause();
    recentIngestCount = 0;
  } else {
    generator.resume();
  }
  updateStreamUi();
}

function handleJumpToLatest() {
  userScrollDirection = "none";
  isUserPointerScrolling = false;
  isPinnedToBottom = true;
  virtualizer.render();
  setProgrammaticScroll(virtualizer.getMaxScrollTop());
  updateAutoScrollUi();
  scheduleRender({ refreshStats: true });
}

function handleFilterClick(event) {
  const btn = event.currentTarget;
  const level = btn.dataset.level;
  const active = logStore.toggleLevel(level);
  btn.classList.toggle("is-active", active);
  btn.setAttribute("aria-pressed", String(active));

  searchController.onFilterChanged();

  if (isPinnedToBottom) {
    setProgrammaticScroll(virtualizer.getMaxScrollTop());
  } else {
    setProgrammaticScroll(Math.min(dom.viewport.scrollTop, virtualizer.getMaxScrollTop()));
  }

  scheduleRender({ refreshStats: true });
}

function applySearch() {
  searchController.setQuery(dom.searchInput.value, dom.searchMode.value);
  updateSearchUi();
  scheduleRender({ refreshStats: true });
}

function navigateMatch(direction) {
  const filteredIndex =
    direction === "next"
      ? searchController.nextMatch()
      : searchController.prevMatch();

  if (filteredIndex < 0) return;

  // Pause auto-scroll while inspecting a specific match
  userScrollDirection = "none";
  isPinnedToBottom = false;
  const targetTop = virtualizer.getScrollTopForFilteredIndex(filteredIndex);
  setProgrammaticScroll(targetTop);
  updateAutoScrollUi();
  updateSearchUi();
  scheduleRender({ refreshStats: true });
}

function handleSearchKeydown(event) {
  if (event.key === "Enter") {
    event.preventDefault();
    navigateMatch(event.shiftKey ? "prev" : "next");
  }
}

function handleTeardown() {
  if (unsubscribeStream) {
    unsubscribeStream();
    unsubscribeStream = null;
  }
  generator.stop();
  sparkline.stop();
  if (rateTimerId !== null) {
    window.clearInterval(rateTimerId);
    rateTimerId = null;
  }
  if (viewportResizeObserver) {
    viewportResizeObserver.disconnect();
    viewportResizeObserver = null;
  }
  dom.viewport.removeEventListener("scroll", handleViewportScroll);
  dom.viewport.removeEventListener("wheel", handleViewportWheel);
  dom.viewport.removeEventListener("touchstart", handleViewportTouchStart);
  dom.viewport.removeEventListener("touchmove", handleViewportTouchMove);
  dom.viewport.removeEventListener("touchend", handleViewportTouchEnd);
  dom.viewport.removeEventListener("touchcancel", handleViewportTouchEnd);
  dom.viewport.removeEventListener("pointerdown", handleViewportPointerDown);
  dom.viewport.removeEventListener("keydown", handleViewportKeydown);
  window.removeEventListener("pointerup", handleGlobalPointerUp);
  window.removeEventListener("pointercancel", handleGlobalPointerUp);
  window.removeEventListener("blur", handleGlobalPointerUp);
  window.removeEventListener("beforeunload", handleTeardown);
}

// Wire listeners
dom.viewport.addEventListener("scroll", handleViewportScroll, { passive: true });
dom.viewport.addEventListener("wheel", handleViewportWheel, { passive: true });
dom.viewport.addEventListener("touchstart", handleViewportTouchStart, { passive: true });
dom.viewport.addEventListener("touchmove", handleViewportTouchMove, { passive: true });
dom.viewport.addEventListener("touchend", handleViewportTouchEnd, { passive: true });
dom.viewport.addEventListener("touchcancel", handleViewportTouchEnd, { passive: true });
dom.viewport.addEventListener("pointerdown", handleViewportPointerDown, { passive: true });
dom.viewport.addEventListener("keydown", handleViewportKeydown);
window.addEventListener("pointerup", handleGlobalPointerUp);
window.addEventListener("pointercancel", handleGlobalPointerUp);
window.addEventListener("blur", handleGlobalPointerUp);
dom.btnToggleStream.addEventListener("click", handleToggleStream);
dom.btnJumpLatest.addEventListener("click", handleJumpToLatest);
dom.searchInput.addEventListener("input", applySearch);
dom.searchInput.addEventListener("keydown", handleSearchKeydown);
dom.searchMode.addEventListener("change", applySearch);
dom.btnPrevMatch.addEventListener("click", () => navigateMatch("prev"));
dom.btnNextMatch.addEventListener("click", () => navigateMatch("next"));
for (const chip of dom.filterChips) {
  chip.addEventListener("click", handleFilterClick);
}
window.addEventListener("beforeunload", handleTeardown);

if (typeof ResizeObserver === "function") {
  viewportResizeObserver = new ResizeObserver(() => {
    scheduleRender({
      refreshStats: true,
      scrollToBottom: isPinnedToBottom
    });
  });
  viewportResizeObserver.observe(dom.viewport);
} else {
  window.addEventListener("resize", () => {
    scheduleRender({ refreshStats: true, scrollToBottom: isPinnedToBottom });
  });
}

// Load 50,000 initial records and pin to bottom
const initialRecords = generator.generateInitial(INITIAL_LOG_COUNT);
const initialInfo = logStore.appendBatch(initialRecords);
if (initialInfo.errorCount > 0) {
  // Seed sparkline with recent tail error slice only (keeps live rate realistic)
  sparkline.recordErrors(0, Date.now());
}

virtualizer.render();
setProgrammaticScroll(virtualizer.getMaxScrollTop());
virtualizer.render();
updateStatsUi();
updateStreamUi();

// Start sparkline & live stream (single subscription)
sparkline.start();
unsubscribeStream = generator.subscribe(handleIncomingBatch);
generator.start();

// Refresh measured stream rate once per second
rateTimerId = window.setInterval(() => {
  measuredRate = isPaused ? 0 : recentIngestCount;
  recentIngestCount = 0;
  dom.statRate.textContent = `${measuredRate}/s`;
  dom.errRateValue.textContent = String(sparkline.getLatestRate());
  if (!isPaused) {
    dom.streamBadgeText.textContent = `LIVE · ${measuredRate}/s`;
  }
}, 1000);
