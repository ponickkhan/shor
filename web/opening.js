// Keep the editor visible while its local voices and saved project are being restored.
window.shorOpening = (() => {
  const status = document.getElementById("openingStatus");
  const pending = document.getElementById("opening");
  const retry = document.getElementById("retryOpening");
  let failed = false;
  if (location.hash === "#voices" && location.protocol !== "file:") {
    document.documentElement.dataset.openingVoices = "";
  }
  function show() {
    pending.hidden = false;
    document.getElementById("saved").hidden = true;
  }
  const slowTimer = setTimeout(show, 250);
  const retryTimer = setTimeout(() => { retry.hidden = false; }, 8000);
  function gate(value) {
    for (const el of document.querySelectorAll("main, footer, #title, #export"))
      el.inert = value;
  }
  function scriptReady() {
    delete document.documentElement.dataset.restoringScript;
    document.getElementById("scriptWorkspace")?.setAttribute("aria-busy","false");
  }
  function fail(message) {
    scriptReady();
    delete document.documentElement.dataset.openingVoices;
    failed = true;
    pending.dataset.failed="true";
    clearTimeout(slowTimer);clearTimeout(retryTimer);
    status.textContent = message;
    retry.hidden = false;
    show();gate(true);
  }
  function resourceError(event) {
    if (event.target instanceof HTMLScriptElement) fail("An editor file could not load.");
  }
  window.addEventListener("error", resourceError, true);
  retry.onclick = () => location.reload();
  return {
    scriptReady,
    start() { gate(true); },
    stage(message) { if (!failed) status.textContent = message; },
    finish() {
      if (failed) return;
      clearTimeout(slowTimer);clearTimeout(retryTimer);
      pending.hidden = true;
      document.getElementById("saved").hidden = false;
      gate(false);
      window.removeEventListener("error", resourceError, true);
    },
    fail
  };
})();
