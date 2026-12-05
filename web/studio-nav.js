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
  let pronunciationRequest;
  document.getElementById("fixReading").onclick = () => {
    const line = $("linePanel").hidden ? null : currentLine();
    const field = line ? document.getElementById("words-"+line.id) : $("source");
    const word = field.value.slice(field.selectionStart,field.selectionEnd).trim();
    const sample = line?.text || field.value.slice(field.value.lastIndexOf("\n", Math.max(0,field.selectionStart-1))+1).split("\n")[0];
    pronunciationRequest = {id:line?.voice || project.voice, word:word.length <= 120 && !/[\r\n]/.test(word) ? word : "", sample:sample.slice(0,1600)};
    location.hash = "voices";
  };
  function openRequestedReading() {
    if (panel.hidden || !pronunciationRequest || !frame?.contentWindow.voiceRoomStartup) return;
    const request = pronunciationRequest;
    pronunciationRequest = null;
    frame.contentWindow.voiceRoomStartup.then(() => {
      if (!panel.hidden) frame.contentWindow.openVoiceReading?.(request);
    });
  }
  function voiceTarget() {
    if (!$("linePanel").hidden && currentLine()) {
      return "Use for line " + String(project.rows.indexOf(currentLine())+1).padStart(2,"0");
    }
    return "Use for script";
  }
  function voiceContext() {
    const line = $("linePanel").hidden ? null : currentLine();
    const source = (line?.text || project.draft || "").trimStart().slice(0,322).split(/\r?\n/,1)[0];
    const chars = Array.from(source);
    let sample = chars.slice(0,160).join("");
    if (chars.length > 160 && /\s/u.test(sample)) sample = sample.replace(/\s+\S*$/u,"");
    const chapters = project.chapters || [];
    const used = new Set([project.voice, ...project.rows.map(r=>r.voice)]);
    for (const {content} of chapters) if (content) {
      used.add(content.voice);
      for (const row of content.rows) used.add(row.voice);
    }
    return {lineId:line?.id, lineText:line?.text, voice:line?.voice || project.voice, defaultVoice:project.voice, used:[...used], sample:sample.trim(),
      settings:project.voiceSettings || {}};
  }
  async function syncVoices() {
    const response = await fetch("/api/voices");
    if (!response.ok) throw Error("Could not refresh the voice library.");
    setVoiceCatalog(await response.json());
    addOptions($("voice"),project.voice);
    addOptions($("lineVoice"),currentLine()?.voice || project.voice);
    arranger.alignmentAvailable=available("bn-personal");
    $("alignWords").hidden=!arranger.alignmentAvailable;
    update();
  }
  const loading = document.getElementById("voiceLoading");
  const loadError = document.getElementById("voiceLoadError");
  function voiceReady() {
    panel.removeAttribute("aria-busy");
    loading.hidden = true;
    openRequestedReading();
  }
  function openBooth() {
    loadError.hidden = true;
    panel.setAttribute("aria-busy","true");
    loading.hidden = false;
    frame = document.createElement("iframe");
    frame.name = "voice-booth";
    frame.title = "Voice library and recording booth";
    frame.addEventListener("load", () => {
      if (!frame.contentWindow.voiceRoomStartup) {
        voiceReady();
        frame.hidden = true;
        loadError.hidden = false;
      }
    });
    frame.src = "my-voice.html";
    panel.append(frame);
  }
  loadError.querySelector("button").onclick = () => { frame.remove(); openBooth(); };
  function ready() {
    enabled = true;
    voicesLink.hidden = location.protocol === "file:";
    sync();
  }
  function sync() {
    if (!enabled) {
      if (location.hash !== "#voices") delete document.documentElement.dataset.openingVoices;
      return;
    }
    delete document.documentElement.dataset.openingVoices;
    const mode = location.hash === "#chapters" ? "chapters" : location.hash === "#voices" && !voicesLink.hidden ? "voices" : "editor";
    const leavingVoice = !panel.hidden && mode !== "voices";
    if (leavingVoice && frame?.contentWindow.boothCanLeave?.() === false) {
      history.replaceState(null,"","#voices");
      return;
    }
    if (leavingVoice) {
      frame?.contentDocument?.querySelectorAll("audio").forEach(audio => audio.pause());
      syncVoices().catch(e=>say(e.message,true));
      checkTakes();
    }
    if (mode !== "editor") generationHistory.stop();
    if (mode === "voices" && !frame) openBooth();
    panel.hidden = mode !== "voices";
    $("chapterDesk").hidden = mode !== "chapters";
    speechWorkspace.setPanel(mode);
    for (const [id, link] of [["editor",editor], ["voices",voicesLink], ["chapters",$("chaptersLink")]]) {
      if (id === mode) link.setAttribute("aria-current","page");
      else link.removeAttribute("aria-current");
    }
    if (mode === "voices") {
      frame.contentWindow.updateVoiceTarget?.();
      openRequestedReading();
    } else pronunciationRequest = null;
    if (leavingVoice && mode === "editor" && editingField?.isConnected && editingField.getClientRects().length)
      editingField.focus({preventScroll:true});
  }
  async function applyVoice(id, settings, take) {
    const chapter = project.activeChapter;
    const target = $("linePanel").hidden ? null : currentLine();
    if (panel.hidden || busy || project.pendingJob) throw Error("A render is running. Try again when it finishes.");
    const frames = take ? (await AudioFiles.unpack(take.clip)).length : 0;
    await syncVoices();
    if (panel.hidden) return;
    if (busy || project.pendingJob || chapter !== project.activeChapter ||
        target !== ($("linePanel").hidden ? null : currentLine()))
      throw Error("The selection changed. Choose the voice again.");
    if (conflict) throw Error("Reload to use the latest project version.");
    if (!available(id)) throw Error("This voice is unavailable. Select another voice.");
    if (take && (!target || target.id !== take.lineId || target.text !== take.original || dirty() ||
        spokenReading(target.text,settings.pronunciations) !== take.reading))
      throw Error("The line changed. Preview it again before keeping this take.");
    if (settings) {
      project.voiceSettings = {...project.voiceSettings, [id]:settings};
      addOptions($("voice"),project.voice);
      addOptions($("lineVoice"),currentLine()?.voice || project.voice);
      save();
    }
    if (take) {
      editHistory.record("pronunciation take");
      invalidate(target);
      Object.assign(target,{voice:id,clip:take.clip,frames});
      delete target.needsRegeneration;
      generationHistory.record(target,Date.now(),settings,take.reading);
      arranger.analyse(target);
      renderList();
      save();
    } else if (!$("linePanel").hidden && currentLine()) changeLineVoice(currentLine(),id);
    else { $("voice").value=id;$("voice").onchange(); }
    location.hash="editor";
  }
  window.addEventListener("hashchange",sync);
  function refreshTarget() {
    if (!panel.hidden) frame?.contentWindow.updateVoiceTarget?.();
  }
  return {ready,applyVoice,voiceTarget,voiceContext,voiceReady,refreshTarget};
})();
window.studioWorkspace = studioNav;
