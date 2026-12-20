/**
 * Windowed virtual scroller with a hard fixed reusable pool of <= 60 `.log-row` nodes.
 *
 * Zoom-out safety:
 *   When the viewport grows tall enough that displaying all visible rows at
 *   BASE_ROW_HEIGHT would exceed MAX_DOM_ROWS (60), overscan shrinks first to 0,
 *   and then `effectiveRowHeight` scales up cleanly so spacer height, row offsets,
 *   and scrollToIndex() stay 100% consistent with zero overlap or drift.
 */

import { renderHighlightedText } from "./search.js";

export const MAX_DOM_ROWS = 60;
export const BASE_ROW_HEIGHT = 26;
export const DEFAULT_OVERSCAN = 5;

/**
 * Pure layout math helper (exported for automated unit testing).
 */
export function computeVirtualLayout({
  scrollTop,
  viewportHeight,
  totalCount,
  baseRowHeight = BASE_ROW_HEIGHT,
  maxDomRows = MAX_DOM_ROWS,
  overscan = DEFAULT_OVERSCAN
}) {
  const safeViewportHeight = Math.max(baseRowHeight, viewportHeight || baseRowHeight * 20);
  const safeTotal = Math.max(0, totalCount);

  // Determine how many base-height rows fit inside the viewport
  const baseVisibleCount = Math.ceil(safeViewportHeight / baseRowHeight);

  let effectiveOverscan = overscan;
  let effectiveRowHeight = baseRowHeight;

  if (baseVisibleCount + overscan * 2 > maxDomRows) {
    // Step 1: reduce overscan first while keeping base row height
    effectiveOverscan = Math.max(0, Math.floor((maxDomRows - baseVisibleCount) / 2));

    // Step 2: if even with 0 overscan the viewport exceeds maxDomRows, increase effectiveRowHeight
    if (Math.ceil(safeViewportHeight / baseRowHeight) > maxDomRows) {
      effectiveOverscan = 0;
      effectiveRowHeight = Math.ceil(safeViewportHeight / maxDomRows);
    }
  }

  const visibleCount = Math.min(
    maxDomRows,
    Math.ceil(safeViewportHeight / effectiveRowHeight) + effectiveOverscan * 2
  );

  const totalHeight = safeTotal * effectiveRowHeight;
  const maxScrollTop = Math.max(0, totalHeight - safeViewportHeight);
  const clampedScrollTop = Math.min(maxScrollTop, Math.max(0, scrollTop || 0));

  let start = Math.max(0, Math.floor(clampedScrollTop / effectiveRowHeight) - effectiveOverscan);
  const maxStart = Math.max(0, safeTotal - visibleCount);
  if (start > maxStart) {
    start = maxStart;
  }

  const end = Math.min(safeTotal, start + visibleCount);
  const renderCount = Math.min(maxDomRows, Math.max(0, end - start));

  return {
    start,
    end: start + renderCount,
    renderCount,
    offsetY: start * effectiveRowHeight,
    totalHeight,
    maxScrollTop,
    effectiveRowHeight,
    effectiveOverscan,
    visibleCapacity: visibleCount
  };
}

function createRowElement() {
  const row = document.createElement("div");
  row.className = "log-row";
  row.setAttribute("role", "row");
  row.hidden = true;
  row.setAttribute("aria-hidden", "true");

  const idxEl = document.createElement("span");
  idxEl.className = "log-idx";
  idxEl.setAttribute("role", "cell");

  const timeEl = document.createElement("span");
  timeEl.className = "log-time";
  timeEl.setAttribute("role", "cell");

  const levelEl = document.createElement("span");
  levelEl.className = "log-level";
  levelEl.setAttribute("role", "cell");

  const msgEl = document.createElement("span");
  msgEl.className = "log-msg";
  msgEl.setAttribute("role", "cell");

  row.append(idxEl, timeEl, levelEl, msgEl);

  return {
    el: row,
    idxEl,
    timeEl,
    levelEl,
    msgEl,
    lastLevel: "",
    lastActive: false,
    lastMatched: false,
    lastRowHeight: 0
  };
}

export function createVirtualizer({
  viewportEl,
  spacerEl,
  windowEl,
  logStore,
  searchController
}) {
  // Build the fixed pool ONCE — never creates or destroys rows on scroll or filter
  const pool = new Array(MAX_DOM_ROWS);
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < MAX_DOM_ROWS; i++) {
    const item = createRowElement();
    pool[i] = item;
    fragment.appendChild(item.el);
  }
  windowEl.appendChild(fragment);

  let currentLayout = computeVirtualLayout({
    scrollTop: 0,
    viewportHeight: viewportEl.clientHeight,
    totalCount: 0
  });

  function updateRow(slot, filteredIndex, record, layout, matcher, activeFilteredIndex, isMatched) {
    const el = slot.el;
    el.hidden = false;
    el.removeAttribute("aria-hidden");
    el.dataset.filteredIndex = String(filteredIndex);
    el.dataset.logId = String(record.id);

    if (slot.lastRowHeight !== layout.effectiveRowHeight) {
      el.style.height = `${layout.effectiveRowHeight}px`;
      el.style.lineHeight = `${layout.effectiveRowHeight}px`;
      slot.lastRowHeight = layout.effectiveRowHeight;
    }

    if (slot.lastLevel !== record.level) {
      el.classList.remove("level-INFO", "level-WARN", "level-ERROR", "level-DEBUG");
      el.classList.add(`level-${record.level}`);
      slot.lastLevel = record.level;
    }

    const isActive = filteredIndex === activeFilteredIndex;
    if (slot.lastActive !== isActive) {
      el.classList.toggle("is-active-match", isActive);
      slot.lastActive = isActive;
    }

    if (slot.lastMatched !== isMatched) {
      el.classList.toggle("is-match", isMatched);
      slot.lastMatched = isMatched;
    }

    slot.idxEl.textContent = String(filteredIndex + 1);
    slot.timeEl.textContent = record.timestamp;
    slot.levelEl.textContent = record.level;

    if (isMatched && matcher.active) {
      renderHighlightedText(slot.msgEl, record.message, matcher);
    } else {
      slot.msgEl.textContent = record.message;
    }
  }

  function hideSlot(slot) {
    if (!slot.el.hidden) {
      slot.el.hidden = true;
      slot.el.setAttribute("aria-hidden", "true");
      slot.el.classList.remove("is-active-match", "is-match");
      slot.lastActive = false;
      slot.lastMatched = false;
    }
  }

  function render() {
    const totalCount = logStore.getFilteredCount();
    const layout = computeVirtualLayout({
      scrollTop: viewportEl.scrollTop,
      viewportHeight: viewportEl.clientHeight,
      totalCount
    });
    currentLayout = layout;

    spacerEl.style.height = `${layout.totalHeight}px`;
    windowEl.style.transform = `translate3d(0, ${layout.offsetY}px, 0)`;

    const matcher = searchController.getMatcher();
    const activeFilteredIndex = searchController.getActiveFilteredIndex();

    for (let i = 0; i < MAX_DOM_ROWS; i++) {
      const slot = pool[i];
      if (i < layout.renderCount) {
        const filteredIndex = layout.start + i;
        const record = logStore.getFilteredRecord(filteredIndex);
        if (record) {
          const isMatched = matcher.active && searchController.isFilteredIndexMatched(filteredIndex);
          updateRow(slot, filteredIndex, record, layout, matcher, activeFilteredIndex, isMatched);
        } else {
          hideSlot(slot);
        }
      } else {
        hideSlot(slot);
      }
    }

    return layout;
  }

  function getScrollTopForFilteredIndex(filteredIndex) {
    const totalCount = logStore.getFilteredCount();
    const layout = computeVirtualLayout({
      scrollTop: viewportEl.scrollTop,
      viewportHeight: viewportEl.clientHeight,
      totalCount
    });

    const targetTop = filteredIndex * layout.effectiveRowHeight;
    // Center the match vertically in the viewport when possible
    const centered = targetTop - Math.floor((viewportEl.clientHeight - layout.effectiveRowHeight) / 2);
    return Math.min(layout.maxScrollTop, Math.max(0, centered));
  }

  function getMaxScrollTop() {
    const totalCount = logStore.getFilteredCount();
    const layout = computeVirtualLayout({
      scrollTop: viewportEl.scrollTop,
      viewportHeight: viewportEl.clientHeight,
      totalCount
    });
    return layout.maxScrollTop;
  }

  function getCurrentLayout() {
    return currentLayout;
  }

  function getDomNodeCount() {
    return document.querySelectorAll(".log-row").length;
  }

  return {
    render,
    getScrollTopForFilteredIndex,
    getMaxScrollTop,
    getCurrentLayout,
    getDomNodeCount,
    MAX_DOM_ROWS
  };
}
