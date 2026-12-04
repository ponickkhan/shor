"use strict";

(() => {
  const key = "shor.appearance";
  const system = matchMedia("(prefers-color-scheme: dark)");
  const modes = ["system", "light", "dark"];
  let preference = "system";
  function read() {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  const listeners = new Set();
  function apply(value) {
    const previous = preference;
    preference = modes.includes(value) ? value : "system";
    const theme = preference === "system" ? (system.matches ? "dark" : "light") : preference;
    const root = document.documentElement;
    const changed = root.dataset.theme !== theme;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#191a1e" : "#f7f7f7");
    if (previous !== preference) listeners.forEach(listener => listener());
    if (changed) document.dispatchEvent(new Event("shor-theme-change"));
  }
  // Resolve before the browser paints the editor, including in offline file mode.
  apply(read());
  system.addEventListener("change", () => { if (preference === "system") apply(preference); });
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) apply(read());
  });
  window.shorAppearance = {
    preference: () => preference,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    set(value) {
      if (!modes.includes(value)) return;
      apply(value);
      try { localStorage.setItem(key,value); } catch { /* Keep the in-session choice. */ }
    }
  };
})();
