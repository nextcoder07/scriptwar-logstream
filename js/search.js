/**
 * Plain-text and Regex search engine with incremental streaming updates,
 * filtered-index match navigation, and XSS-safe DOM highlight rendering.
 */

export function compileSearchMatcher(query, mode = "text") {
  const trimmed = typeof query === "string" ? query : "";
  if (trimmed.length === 0) {
    return {
      active: false,
      valid: true,
      mode,
      query: "",
      error: null,
      regex: null,
      lowerQuery: ""
    };
  }

  if (mode === "regex") {
    try {
      const regex = new RegExp(trimmed, "gi");
      return {
        active: true,
        valid: true,
        mode: "regex",
        query: trimmed,
        error: null,
        regex,
        lowerQuery: ""
      };
    } catch (err) {
      return {
        active: false,
        valid: false,
        mode: "regex",
        query: trimmed,
        error: err?.message || "Invalid regular expression",
        regex: null,
        lowerQuery: ""
      };
    }
  }

  return {
    active: true,
    valid: true,
    mode: "text",
    query: trimmed,
    error: null,
    regex: null,
    lowerQuery: trimmed.toLowerCase()
  };
}

export function recordMatches(record, matcher) {
  if (!matcher.active || !record) return false;

  if (matcher.mode === "regex" && matcher.regex) {
    matcher.regex.lastIndex = 0;
    return matcher.regex.test(record.message);
  }

  return record.message.toLowerCase().includes(matcher.lowerQuery);
}

/**
 * Safely populates `targetEl` with text nodes and `<mark class="log-hit">`
 * highlights without ever using innerHTML.
 */
export function renderHighlightedText(targetEl, text, matcher) {
  targetEl.textContent = "";
  if (!matcher.active || !text) {
    targetEl.textContent = text;
    return;
  }

  const fragment = document.createDocumentFragment();

  if (matcher.mode === "text") {
    const needle = matcher.lowerQuery;
    const hay = text.toLowerCase();
    let cursor = 0;
    let found = hay.indexOf(needle, cursor);

    if (found === -1) {
      targetEl.textContent = text;
      return;
    }

    while (found !== -1) {
      if (found > cursor) {
        fragment.appendChild(document.createTextNode(text.slice(cursor, found)));
      }
      const mark = document.createElement("mark");
      mark.className = "log-hit";
      mark.textContent = text.slice(found, found + needle.length);
      fragment.appendChild(mark);

      cursor = found + needle.length;
      found = hay.indexOf(needle, cursor);
    }

    if (cursor < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(cursor)));
    }
    targetEl.appendChild(fragment);
    return;
  }

  // Regex mode — guard against zero-length matches (e.g. ^ or a*) to avoid infinite loops
  const regex = matcher.regex;
  if (!regex) {
    targetEl.textContent = text;
    return;
  }

  regex.lastIndex = 0;
  let cursor = 0;
  let match = regex.exec(text);
  let matchedAny = false;
  let safety = 0;

  while (match !== null && safety < 200) {
    safety += 1;
    const start = match.index;
    const value = match[0];

    if (value.length === 0) {
      regex.lastIndex = start + 1;
      if (regex.lastIndex > text.length) break;
      match = regex.exec(text);
      continue;
    }

    matchedAny = true;
    if (start > cursor) {
      fragment.appendChild(document.createTextNode(text.slice(cursor, start)));
    }

    const mark = document.createElement("mark");
    mark.className = "log-hit";
    mark.textContent = value;
    fragment.appendChild(mark);

    cursor = start + value.length;
    match = regex.exec(text);
  }

  if (!matchedAny) {
    targetEl.textContent = text;
    return;
  }

  if (cursor < text.length) {
    fragment.appendChild(document.createTextNode(text.slice(cursor)));
  }

  targetEl.appendChild(fragment);
}

export function createSearchController(logStore) {
  let matcher = compileSearchMatcher("", "text");
  let matchFilteredIndices = [];
  let matchLookup = new Set();
  let activeCursor = -1;

  function recomputeAll() {
    matchFilteredIndices = [];
    matchLookup = new Set();
    activeCursor = -1;

    if (!matcher.active) {
      return;
    }

    const filteredCount = logStore.getFilteredCount();
    for (let i = 0; i < filteredCount; i++) {
      const record = logStore.getFilteredRecord(i);
      if (recordMatches(record, matcher)) {
        matchFilteredIndices.push(i);
        matchLookup.add(i);
      }
    }

    if (matchFilteredIndices.length > 0) {
      activeCursor = 0;
    }
  }

  return {
    setQuery(query, mode = matcher.mode) {
      matcher = compileSearchMatcher(query, mode);
      recomputeAll();
      return this.getState();
    },

    onFilterChanged() {
      recomputeAll();
      return this.getState();
    },

    /**
     * Incrementally checks only newly appended filtered indices —
     * avoids rescanning all 50,000+ historical logs on every stream tick.
     */
    onRecordsAppended(addedFilteredPositions) {
      if (!matcher.active || !addedFilteredPositions || addedFilteredPositions.length === 0) {
        return 0;
      }

      let newlyMatched = 0;
      for (let i = 0; i < addedFilteredPositions.length; i++) {
        const filteredPos = addedFilteredPositions[i];
        const record = logStore.getFilteredRecord(filteredPos);
        if (recordMatches(record, matcher)) {
          matchFilteredIndices.push(filteredPos);
          matchLookup.add(filteredPos);
          newlyMatched += 1;
        }
      }

      if (newlyMatched > 0 && activeCursor === -1) {
        activeCursor = 0;
      }

      return newlyMatched;
    },

    nextMatch() {
      if (matchFilteredIndices.length === 0) return -1;
      activeCursor = (activeCursor + 1) % matchFilteredIndices.length;
      return matchFilteredIndices[activeCursor];
    },

    prevMatch() {
      if (matchFilteredIndices.length === 0) return -1;
      activeCursor =
        activeCursor <= 0
          ? matchFilteredIndices.length - 1
          : activeCursor - 1;
      return matchFilteredIndices[activeCursor];
    },

    getActiveFilteredIndex() {
      if (activeCursor < 0 || activeCursor >= matchFilteredIndices.length) {
        return -1;
      }
      return matchFilteredIndices[activeCursor];
    },

    isFilteredIndexMatched(filteredIndex) {
      return matchLookup.has(filteredIndex);
    },

    getMatcher() {
      return matcher;
    },

    getState() {
      return {
        query: matcher.query,
        mode: matcher.mode,
        active: matcher.active,
        valid: matcher.valid,
        error: matcher.error,
        matchCount: matchFilteredIndices.length,
        activeCursor,
        activeFilteredIndex: this.getActiveFilteredIndex()
      };
    }
  };
}
