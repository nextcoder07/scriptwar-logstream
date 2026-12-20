/**
 * Authoritative log store and severity filter engine.
 * Preserves the raw `logs` array intact and maintains `filteredIndices`
 * (indices into `logs`) so filtering never mutates or copies record objects.
 */

export const VALID_LEVELS = ["INFO", "WARN", "ERROR", "DEBUG"];

export function normalizeLogRecord(raw, fallbackId) {
  if (!raw || typeof raw !== "object") {
    return {
      id: fallbackId,
      timestamp: "--:--:--.---",
      level: "INFO",
      message: String(raw ?? "")
    };
  }

  const level = VALID_LEVELS.includes(raw.level) ? raw.level : "INFO";
  return {
    id: raw.id ?? fallbackId,
    timestamp: typeof raw.timestamp === "string" ? raw.timestamp : "--:--:--.---",
    level,
    message: typeof raw.message === "string" ? raw.message : String(raw.message ?? "")
  };
}

export function createLogStore() {
  const logs = [];
  let filteredIndices = [];
  const activeLevels = new Set(VALID_LEVELS);
  const counts = {
    INFO: 0,
    WARN: 0,
    ERROR: 0,
    DEBUG: 0
  };

  function allLevelsActive() {
    return activeLevels.size === VALID_LEVELS.length;
  }

  function passesLevel(record) {
    return activeLevels.has(record.level);
  }

  function rebuildFilteredIndices() {
    if (activeLevels.size === 0) {
      filteredIndices = [];
      return;
    }

    if (allLevelsActive()) {
      const next = new Array(logs.length);
      for (let i = 0; i < logs.length; i++) {
        next[i] = i;
      }
      filteredIndices = next;
      return;
    }

    const next = [];
    for (let i = 0; i < logs.length; i++) {
      if (passesLevel(logs[i])) {
        next.push(i);
      }
    }
    filteredIndices = next;
  }

  return {
    /**
     * Appends a batch of records in O(batch.length) time without
     * reprocessing historical logs. Returns newly added filtered indices
     * (positions inside `filteredIndices`) and the number of ERROR records.
     */
    appendBatch(rawRecords) {
      const addedFilteredPositions = [];
      let errorCount = 0;

      if (!Array.isArray(rawRecords) || rawRecords.length === 0) {
        return { addedCount: 0, addedFilteredPositions, errorCount };
      }

      for (let i = 0; i < rawRecords.length; i++) {
        const record = normalizeLogRecord(rawRecords[i], logs.length + 1);
        const rawIndex = logs.length;
        logs.push(record);
        counts[record.level] += 1;

        if (record.level === "ERROR") {
          errorCount += 1;
        }

        if (passesLevel(record)) {
          const filteredPos = filteredIndices.length;
          filteredIndices.push(rawIndex);
          addedFilteredPositions.push(filteredPos);
        }
      }

      return {
        addedCount: rawRecords.length,
        addedFilteredPositions,
        errorCount
      };
    },

    toggleLevel(level) {
      if (!VALID_LEVELS.includes(level)) return false;
      if (activeLevels.has(level)) {
        activeLevels.delete(level);
      } else {
        activeLevels.add(level);
      }
      rebuildFilteredIndices();
      return activeLevels.has(level);
    },

    isLevelActive(level) {
      return activeLevels.has(level);
    },

    getActiveLevels() {
      return VALID_LEVELS.filter((lvl) => activeLevels.has(lvl));
    },

    getTotalCount() {
      return logs.length;
    },

    getFilteredCount() {
      return filteredIndices.length;
    },

    getFilteredRecord(filteredIndex) {
      const rawIndex = filteredIndices[filteredIndex];
      if (rawIndex === undefined) return null;
      return logs[rawIndex] ?? null;
    },

    getCounts() {
      return { ...counts };
    },

    getFilteredIndicesRef() {
      return filteredIndices;
    },

    getRawLogsRef() {
      return logs;
    },

    clear() {
      logs.length = 0;
      filteredIndices = [];
      counts.INFO = 0;
      counts.WARN = 0;
      counts.ERROR = 0;
      counts.DEBUG = 0;
    }
  };
}
