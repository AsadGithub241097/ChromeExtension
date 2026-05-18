/* Apply stored or system theme before first paint. Keep in sync with THEME_KEY in dashboard.js / popup.js. */
(function () {
  var KEY = "pdf-toolkit-theme";
  try {
    var stored = localStorage.getItem(KEY);
    var dark = stored ? stored === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.classList.toggle("dark", dark);
  } catch (e) {
    /* private mode / blocked storage */
  }
})();
