"use strict";

(() => {
  const key = "shor.appearance";
  const system = matchMedia("(prefers-color-scheme: dark)");
  const modes = ["system", "light", "dark"];
  let preference = "system";
  function read() {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function apply(value) {
    preference = modes.includes(value) ? value : "system";
    const theme = preference === "system" ? (system.matches ? "dark" : "light") : preference;
    const root = document.documentElement;
    const changed = root.dataset.theme !== theme;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#151718" : "#ffffff");
    const picked = document.querySelector('#appearance input[value="' + preference + '"]');
    if (picked) picked.checked = true;
    const button = document.getElementById("appearanceButton");
    if (button) button.title = "Theme · " + preference[0].toUpperCase() + preference.slice(1);
    if (changed) document.dispatchEvent(new Event("shor-theme-change"));
  }
  // Resolve before the browser paints the editor, including in offline file mode.
  apply(read());
  system.addEventListener("change", () => { if (preference === "system") apply(preference); });
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) apply(read());
  });
  document.addEventListener("DOMContentLoaded", () => {
    const panel = document.getElementById("appearance");
    apply(preference);
    if (!panel) return;
    panel.addEventListener("change", event => {
      const value = event.target.value;
      if (!modes.includes(value)) return;
      apply(value);
      try { localStorage.setItem(key,value); } catch { /* Keep this choice for the open session. */ }
    });
    panel.addEventListener("toggle", () => {
      if (panel.matches(":popover-open")) panel.querySelector("input:checked").focus();
    });
  });
})();
