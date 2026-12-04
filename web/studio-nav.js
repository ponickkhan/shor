"use strict";

// Both workspaces stay mounted. Switching views preserves the editor's undo stack,
// playhead and selection, and the booth's unsaved excerpt.
const studioNav = (() => {
  const editor = document.getElementById("editorRoomLink");
  const voicesLink = document.getElementById("voiceRoomLink");
  const panel = document.getElementById("voiceWorkspace");
  let enabled = false, frame, editingField;
  document.addEventListener("focusin",event=>{
    if (event.target.matches("#source,.words")) editingField=event.target;
  });
  function voiceTarget() {
    if (!$("linePanel").hidden && currentLine()) {
      return "Use for line " + String(project.rows.indexOf(currentLine())+1).padStart(2,"0");
    }
    return "Use for script";
  }
  async function syncVoices() {
    const response = await fetch("/api/voices");
    if (!response.ok) throw Error("Could not refresh the voice library.");
    voices = [...(await response.json()).voices, demo];
    addOptions($("voice"),project.voice);
    addOptions($("lineVoice"),currentLine()?.voice || project.voice);
    arranger.alignmentAvailable=available("bn-personal");
    $("alignWords").hidden=!arranger.alignmentAvailable;
    update();
  }
  let voiceLoadTimer;
  const loading = document.getElementById("voiceLoading");
  function voiceReady() {
    clearTimeout(voiceLoadTimer);
    panel.removeAttribute("aria-busy");
    loading.hidden = true;
  }
  function openBooth() {
    panel.setAttribute("aria-busy","true");
    voiceLoadTimer = setTimeout(() => { loading.hidden = false; }, 180);
    frame = document.createElement("iframe");
    frame.name = "voice-booth";
    frame.title = "Voice library and recording booth";
    frame.addEventListener("load", () => {
      if (!frame.contentWindow.voiceRoomStartup) {
        voiceReady();
        loading.hidden = false;
        loading.textContent = "Couldn’t open Voices. ";
        const retry = document.createElement("button");
        retry.textContent = "Retry";
        retry.onclick = () => { frame.remove(); loading.textContent = "Opening voices…"; openBooth(); };
        loading.append(retry);
      }
    });
    frame.src = "my-voice.html";
    panel.append(frame);
  }
  function ready() {
    enabled = true;
    voicesLink.hidden = false;
    sync();
  }
  function sync() {
    if (!enabled) return;
    const opening = location.hash === "#voices";
    if (opening === !panel.hidden) return;
    if (!opening && frame?.contentWindow.boothCanLeave?.() === false) {
      history.pushState(null,"","#voices");
      return;
    }
    const booth = frame?.contentDocument;
    if (opening) {
      generationHistory.stop();
      clearTimeout(gapTimer);previewVersion++;$("player").pause();
      for (const pop of document.querySelectorAll(":popover-open")) pop.hidePopover();
      $("voiceProject").textContent = (project.title || "Untitled narration") + ($("linePanel").hidden ? "" : " · "+voiceTarget().replace("Use for line ","Line "));
      if (!frame) openBooth();
    } else {
      booth?.querySelectorAll("audio").forEach(audio=>audio.pause());
      syncVoices().catch(e=>say(e.message,true));
      checkTakes();
    }
    panel.hidden = !opening;
    for (const surface of document.querySelectorAll(".layout,.dock")) surface.inert = opening;
    document.body.classList.toggle("studioVoices",opening);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      (opening ? panel : document.querySelector(".paper")).animate(
        [{opacity:.7, transform:"translateY(3px)"}, {opacity:1, transform:"translateY(0)"}],
        {duration:150, easing:"ease-out"}
      );
    }
    (opening ? voicesLink : editor).setAttribute("aria-current","page");
    (opening ? editor : voicesLink).removeAttribute("aria-current");
    document.title = (opening ? "Voices" : "Script desk")+" · Shor Studio";
    if (opening) frame.contentWindow.updateVoiceTarget?.();
    const focusField = !opening && editingField?.isConnected && !editingField.disabled && editingField.getClientRects().length && (editingField.id === "source" || editingField.id === "words-"+activeLine);
    (opening ? voicesLink : focusField ? editingField : editor).focus({preventScroll:true});
  }
  async function applyVoice(id) {
    if (panel.hidden || busy || project.pendingJob) throw Error("A render is running. Try again when it finishes.");
    await syncVoices();
    if (panel.hidden) return;
    if (!available(id)) throw Error("This voice is unavailable. Select another voice.");
    if (!$("linePanel").hidden && currentLine()) changeLineVoice(currentLine(),id);
    else { $("voice").value=id;$("voice").onchange(); }
    location.hash="editor";
  }
  window.addEventListener("hashchange",sync);
  return {ready,applyVoice,voiceTarget,voiceReady};
})();
window.studioWorkspace = studioNav;
