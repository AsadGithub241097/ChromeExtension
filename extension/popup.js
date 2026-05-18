/** Local read benchmark: fetches a bundled file from the extension (no third-party host). */
const THEME_KEY = "pdf-toolkit-theme";

function toggleTheme() {
  const nextDark = !document.documentElement.classList.contains("dark");
  document.documentElement.classList.toggle("dark", nextDark);
  try {
    localStorage.setItem(THEME_KEY, nextDark ? "dark" : "light");
  } catch {
    /* ignore */
  }
}

document.getElementById("themeToggle")?.addEventListener("click", toggleTheme);

const TIMEOUT_MS = 45_000;
const BENCH_ASSET = "vendor/pdf-lib.min.js";

function formatMbps(bitsPerSecond) {
  if (!Number.isFinite(bitsPerSecond) || bitsPerSecond < 0) return "—";
  return (bitsPerSecond / 1_000_000).toFixed(2);
}

async function measureLocalReadThroughput() {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  const t0 = performance.now();
  const url = chrome.runtime.getURL(BENCH_ASSET);
  const res = await fetch(url, { cache: "no-store", signal: ac.signal });
  if (!res.ok) {
    clearTimeout(timer);
    throw new Error(`HTTP ${res.status} ${res.statusText}`.trim());
  }
  const buf = await res.arrayBuffer();
  clearTimeout(timer);
  const t1 = performance.now();
  const seconds = (t1 - t0) / 1000;
  if (seconds <= 0) throw new Error("Invalid timing sample");
  const bytes = buf.byteLength;
  const bitsPerSecond = (bytes * 8) / seconds;
  return { bytes, seconds, bitsPerSecond };
}

function $(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el;
}

async function main() {
  const toolkitBtn = $("openToolkit");
  const runBtn = $("run");
  const statusEl = $("status");
  const resultEl = $("result");
  const metaEl = $("meta");

  toolkitBtn.addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") });
  });

  runBtn.addEventListener("click", async () => {
    runBtn.disabled = true;
    statusEl.textContent = "Reading bundled library (local)…";
    resultEl.textContent = "";
    metaEl.textContent = "";

    try {
      const { bytes, seconds, bitsPerSecond } = await measureLocalReadThroughput();
      statusEl.textContent = "Done.";
      resultEl.textContent = `${formatMbps(bitsPerSecond)} Mbps`;
      const mbps = (bitsPerSecond / 1_000_000).toFixed(2);
      const mbPerSec = bytes / seconds / (1024 * 1024);
      metaEl.textContent = `${(bytes / 1024).toFixed(0)} KiB in ${seconds.toFixed(2)}s · ${mbps} Mb/s · ${mbPerSec.toFixed(2)} MiB/s`;
    } catch (err) {
      const message =
        err instanceof Error
          ? err.name === "AbortError"
            ? "Timed out — try again or check your connection."
            : err.message
          : "Unknown error";
      statusEl.textContent = `Failed: ${message}`;
      resultEl.textContent = "";
    } finally {
      runBtn.disabled = false;
    }
  });
}

main();
