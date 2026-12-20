/**
 * Standalone development-fallback log generator for LogStream 50K.
 * Designed behind a clean, swappable interface so an official organizer
 * generator can be substituted without touching virtualizer, search, or UI code.
 *
 * Log record schema:
 *   { id: number, timestamp: string, level: "INFO"|"WARN"|"ERROR"|"DEBUG", message: string }
 */

export const INITIAL_LOG_COUNT = 50000;
export const STREAM_RATE_PER_SEC = 25;

const LEVELS = ["INFO", "INFO", "INFO", "INFO", "INFO", "DEBUG", "DEBUG", "WARN", "WARN", "ERROR"];

const SERVICES = [
  "auth-gateway",
  "api-router",
  "billing-worker",
  "cache-redis",
  "db-replica-02",
  "edge-proxy",
  "ingest-queue",
  "media-transcoder",
  "notify-mailer",
  "search-indexer"
];

const TEMPLATES = {
  INFO: [
    () => `GET /api/v2/users?page=${randInt(1, 24)} 200 OK (${randInt(8, 145)}ms)`,
    () => `POST /api/v2/sessions token issued for uid=${randHex(8)} (${randInt(18, 92)}ms)`,
    () => `Worker heartbeat healthy; active_jobs=${randInt(0, 18)} queue_depth=${randInt(0, 140)}`,
    () => `Cache HIT key=profile:${randHex(6)} ttl=${randInt(30, 900)}s`,
    () => `Batch flush completed: ${randInt(25, 400)} events committed in ${randInt(12, 85)}ms`,
    () => `Health check passed node=worker-${randInt(1, 8)} mem=${randInt(24, 78)}% cpu=${randInt(4, 62)}%`
  ],
  DEBUG: [
    () => `Resolved upstream pool=${pick(SERVICES)} latency_p95=${randInt(15, 220)}ms`,
    () => `Serialized payload bytes=${randInt(120, 8400)} gzip=${randInt(1, 1) ? "on" : "off"} req=${randHex(10)}`,
    () => `Retry backoff state attempt=1/3 jitter=${randInt(10, 90)}ms`,
    () => `SQL plan cached stmt=find_orders_${randInt(1, 12)} rows=${randInt(0, 50)}`,
    () => `Rate limiter bucket remaining=${randInt(12, 100)}/100 ip=10.0.${randInt(1, 254)}.${randInt(1, 254)}`
  ],
  WARN: [
    () => `Slow query detected (${randInt(420, 1850)}ms) table=audit_events index=idx_created_at`,
    () => `Cache MISS surge on prefix=session:* hit_rate=${randInt(52, 74)}%`,
    () => `Upstream retry triggered target=${pick(SERVICES)} reason=timeout attempt=${randInt(1, 3)}`,
    () => `Connection pool nearing saturation active=${randInt(82, 96)}/100`,
    () => `Deprecated header X-Client-Version received from client=web-${randInt(2, 4)}.${randInt(0, 9)}`
  ],
  ERROR: [
    () => `ECONNRESET while reading from ${pick(SERVICES)}:5432 req=${randHex(10)}`,
    () => `Unhandled rejection in job=${randHex(8)}: upstream returned 503 Service Unavailable`,
    () => `Failed to write audit record: deadlock detected on shard_${randInt(0, 7)}`,
    () => `TLS handshake timeout peer=192.168.${randInt(1, 254)}.${randInt(1, 254)} after 5000ms`,
    () => `Signature verification failed for webhook=evt_${randHex(10)} status=401`
  ]
};

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randHex(len) {
  let out = "";
  for (let i = 0; i < len; i++) {
    out += Math.floor(Math.random() * 16).toString(16);
  }
  return out;
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function formatTimestamp(ms) {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  const mmm = String(d.getMilliseconds()).padStart(3, "0");
  return `${hh}:${mm}:${ss}.${mmm}`;
}

export function createLogGenerator(options = {}) {
  const initialCount = Number.isInteger(options.initialCount)
    ? options.initialCount
    : INITIAL_LOG_COUNT;
  const ratePerSecond = Number.isFinite(options.ratePerSecond) && options.ratePerSecond > 0
    ? options.ratePerSecond
    : STREAM_RATE_PER_SEC;

  const tickIntervalMs = 200; // 5 ticks/sec for smooth batch delivery (5 logs/tick at 25/s)
  const exactLogsPerTick = (ratePerSecond * tickIntervalMs) / 1000;

  let nextId = 1;
  let running = false;
  let paused = false;
  let timerId = null;
  let carry = 0;
  const listeners = new Set();

  function createRecord(timestampMs = Date.now()) {
    const level = pick(LEVELS);
    const service = pick(SERVICES);
    const detail = pick(TEMPLATES[level])();
    return {
      id: nextId++,
      timestamp: formatTimestamp(timestampMs),
      level,
      message: `[${service}] ${detail}`
    };
  }

  function emit(batch) {
    if (batch.length === 0 || listeners.size === 0) return;
    for (const listener of listeners) {
      listener(batch);
    }
  }

  function clearTimer() {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function startTimer() {
    if (timerId !== null) return; // Prevent duplicate timers
    carry = 0;
    timerId = setInterval(() => {
      if (!running || paused) return;
      carry += exactLogsPerTick;
      const count = Math.floor(carry);
      if (count <= 0) return;
      carry -= count;

      const now = Date.now();
      const batch = new Array(count);
      for (let i = 0; i < count; i++) {
        batch[i] = createRecord(now);
      }
      emit(batch);
    }, tickIntervalMs);
  }

  return {
    /**
     * Generates `count` historical log records in chronological order.
     */
    generateInitial(count = initialCount) {
      const startMs = Date.now() - count * 40;
      const logs = new Array(count);
      for (let i = 0; i < count; i++) {
        logs[i] = createRecord(startMs + i * 40);
      }
      return logs;
    },

    /**
     * Subscribes to incoming live batches. Set deduplication prevents duplicate
     * subscriptions for the same callback reference.
     */
    subscribe(callback) {
      if (typeof callback !== "function") {
        throw new TypeError("Log generator subscriber must be a function.");
      }
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },

    start() {
      if (running) {
        if (paused) {
          paused = false;
        }
        return;
      }
      running = true;
      paused = false;
      startTimer();
    },

    pause() {
      if (!running || paused) return;
      paused = true;
    },

    resume() {
      if (!running || !paused) return;
      paused = false;
      carry = 0;
    },

    stop() {
      running = false;
      paused = false;
      carry = 0;
      clearTimer();
      listeners.clear();
    },

    getState() {
      return {
        running,
        paused,
        ratePerSecond,
        listenerCount: listeners.size,
        nextId
      };
    }
  };
}

export default createLogGenerator;
