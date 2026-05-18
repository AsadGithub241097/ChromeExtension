const THEME_KEY = "pdf-toolkit-theme";

function toggleTheme() {
  const nextDark = !document.documentElement.classList.contains("dark");
  document.documentElement.classList.toggle("dark", nextDark);
  try {
    localStorage.setItem(THEME_KEY, nextDark ? "dark" : "light");
  } catch {
    /* private mode / blocked storage */
  }
}

document.getElementById("themeToggle")?.addEventListener("click", toggleTheme);

function currentToolIdFromHash() {
  const raw = location.hash.replace(/^#\/?/, "").trim();
  if (!raw) return "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function syncNavActive() {
  const id = currentToolIdFromHash();
  document.querySelectorAll("[data-tool]").forEach((el) => {
    el.classList.toggle("tile-active", el.getAttribute("data-tool") === id);
  });
}

function openTool(toolId) {
  if (!toolId) return;
  location.hash = toolId;
}

document.querySelectorAll("[data-tool]").forEach((el) => {
  el.addEventListener("click", () => openTool(el.getAttribute("data-tool")));
});

window.addEventListener("hashchange", syncNavActive);
syncNavActive();
