/**
 * Native Canvas live error-rate sparkline.
 * Aggregates actual incoming ERROR records into rolling 1-second time buckets
 * with DPR scaling and ResizeObserver support.
 */

export function createErrorSparkline(canvasEl, options = {}) {
  const bucketCount = options.bucketCount || 60;
  const bucketMs = options.bucketMs || 1000;
  const redrawMs = options.redrawMs || 500;

  const ctx = canvasEl.getContext("2d");
  const buckets = new Array(bucketCount).fill(0);
  let lastBucketEpoch = Math.floor(Date.now() / bucketMs);
  let timerId = null;
  let dirty = true;
  let width = 160;
  let height = 34;

  function advanceBuckets(nowMs = Date.now()) {
    const currentEpoch = Math.floor(nowMs / bucketMs);
    const delta = currentEpoch - lastBucketEpoch;
    if (delta <= 0) return false;

    const shifts = Math.min(delta, bucketCount);
    for (let i = 0; i < shifts; i++) {
      buckets.shift();
      buckets.push(0);
    }
    lastBucketEpoch = currentEpoch;
    dirty = true;
    return true;
  }

  function resize() {
    const rect = canvasEl.getBoundingClientRect();
    const cssWidth = Math.max(80, Math.round(rect.width || canvasEl.clientWidth || 160));
    const cssHeight = Math.max(24, Math.round(rect.height || canvasEl.clientHeight || 34));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    width = cssWidth;
    height = cssHeight;
    canvasEl.width = Math.round(cssWidth * dpr);
    canvasEl.height = Math.round(cssHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dirty = true;
    draw();
  }

  function draw() {
    if (!ctx) return;
    dirty = false;

    ctx.clearRect(0, 0, width, height);

    const padTop = 4;
    const padBottom = 4;
    const chartHeight = Math.max(10, height - padTop - padBottom);
    const maxVal = Math.max(5, ...buckets);
    const stepX = width / Math.max(1, bucketCount - 1);

    // Subtle baseline
    ctx.strokeStyle = "rgba(148, 163, 184, 0.2)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, height - padBottom);
    ctx.lineTo(width, height - padBottom);
    ctx.stroke();

    // Soft fill under line
    ctx.beginPath();
    for (let i = 0; i < bucketCount; i++) {
      const x = i * stepX;
      const y = padTop + chartHeight * (1 - buckets[i] / maxVal);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineTo(width, height - padBottom);
    ctx.lineTo(0, height - padBottom);
    ctx.closePath();
    ctx.fillStyle = "rgba(239, 68, 68, 0.16)";
    ctx.fill();

    // Crisp error-rate line
    ctx.beginPath();
    for (let i = 0; i < bucketCount; i++) {
      const x = i * stepX;
      const y = padTop + chartHeight * (1 - buckets[i] / maxVal);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = "#f87171";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Highlight latest point
    const lastVal = buckets[bucketCount - 1];
    const lastX = (bucketCount - 1) * stepX;
    const lastY = padTop + chartHeight * (1 - lastVal / maxVal);
    ctx.fillStyle = lastVal > 0 ? "#ef4444" : "#94a3b8";
    ctx.beginPath();
    ctx.arc(lastX, lastY, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  let resizeObserver = null;
  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(canvasEl);
  }

  return {
    recordErrors(count, timestampMs = Date.now()) {
      if (!Number.isFinite(count) || count <= 0) return;
      advanceBuckets(timestampMs);
      buckets[bucketCount - 1] += count;
      dirty = true;
    },

    getLatestRate() {
      return buckets[bucketCount - 1];
    },

    start() {
      resize();
      if (timerId !== null) return;
      timerId = window.setInterval(() => {
        const shifted = advanceBuckets(Date.now());
        if (shifted || dirty) {
          draw();
        }
      }, redrawMs);
    },

    stop() {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
    },

    forceDraw() {
      advanceBuckets(Date.now());
      draw();
    }
  };
}
