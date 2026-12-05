"use strict";

const speechWorkspace = (() => {
  const el = id => document.getElementById(id);
  const compact = matchMedia("(max-width: 840px)");
  const phone = matchMedia("(max-width: 720px)");
  const desk = el("clipDesk"), paper = el("scriptWorkspace");
  const speechButton = el("toolsToggle"), scriptButton = el("showScript");
  const voiceSection = el("inspectorVoice"), lineTools = el("lineTools");
  const voiceChoice = el("lineVoiceButton").closest(".voiceChoice");
  const scriptVoice = document.querySelector(".scriptVoice");
  const playback = document.querySelector(".playOptions");
  const actions = el("lineActions");
  const actionTrigger = actions.querySelector("summary");
  document.addEventListener("pointerdown", event => {
    if (actions.open && !actions.contains(event.target)) actions.open = false;
  });
  actions.addEventListener("focusout", event => {
    if (event.relatedTarget && !actions.contains(event.relatedTarget)) actions.open = false;
  });
  actions.addEventListener("keydown", event => {
    if (event.key === "Escape" && actions.open) {
      event.preventDefault();
      actions.open = false;
      actionTrigger.focus();
    }
  });
  actions.addEventListener("click", event => {
    if (event.target.closest("button:enabled")) {
      actions.open = false;
      actionTrigger.focus({preventScroll:true});
    }
  }, true);
  let speechSelected = false, panel = "editor";

  function sync() {
    const speechVisible = panel === "editor" && (!compact.matches || speechSelected);
    if (!speechVisible) actions.open = false;
    desk.hidden = !speechVisible;
    paper.hidden = compact.matches && (speechSelected || panel !== "editor");
    speechButton.setAttribute("aria-pressed", String(speechSelected));
    scriptButton.setAttribute("aria-pressed", String(!speechSelected && panel === "editor"));

    const lineParent = speechVisible && !lineTools.hidden ? voiceSection : lineTools;
    const scriptParent = speechVisible && lineTools.hidden ? voiceSection : el("scriptTools");
    if (voiceChoice.parentElement !== lineParent)
      lineParent.insertBefore(voiceChoice, lineParent === voiceSection ? null : lineParent.firstChild);
    if (scriptVoice.parentElement !== scriptParent)
      scriptParent.insertBefore(scriptVoice, scriptParent === voiceSection ? null : scriptParent.firstChild);
    voiceSection.querySelector("h3").textContent = lineTools.hidden ? "Script voice" : "Line voice";
    voiceSection.hidden = !speechVisible;
  }
  function showScript() {
    if (panel !== "editor") location.hash = "editor";
    if (!speechSelected) return;
    speechSelected = false;
    sync();
  }
  speechButton.onclick = () => { speechSelected = true; if (panel !== "editor") location.hash = "editor"; sync(); };
  scriptButton.onclick = showScript;
  el("editClip").addEventListener("click", showScript, true);
  el("locate").addEventListener("click", showScript, true);
  function placeSpeed() {
    const container = phone.matches ? el("mobilePlayback") : document.querySelector(".deck");
    container.append(playback);
    el("mobilePlayback").hidden = !phone.matches;
  }
  phone.addEventListener("change", placeSpeed);
  compact.addEventListener("change", sync);
  new MutationObserver(sync).observe(lineTools, {attributes:true, attributeFilter:["hidden"]});
  placeSpeed();
  sync();
  return {showScript, setPanel(mode) { panel = mode; sync(); }};
})();
