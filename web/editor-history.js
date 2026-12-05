"use strict";

// Snapshots keep immutable WAV blobs by reference. Waveform and word timing
// arrays are replaced on a take when analysis completes.
const editHistory = (() => {
  const $ = id => document.getElementById(id);
  const chapters = new Map();
  let past = [], future = [];
  let group, lastInput = 0;
  function snapshot() {
    return {
      draft: project.draft, applied: project.applied, title: project.title,
      voice: project.voice, download: project.download,
      rows: project.rows.map(row => ({...row})),
      outdated: [...outdated], line: activeLine, linesView: !$("linePanel").hidden
    };
  }
  function sync() {
    const locked = busy || conflict || Boolean(project.pendingJob);
    for (const [id, stack, verb] of [["undoMix",past,"Undo"],["redoEdit",future,"Redo"]]) {
      const button = $(id), label = stack.at(-1)?.label;
      button.disabled = locked || !label;
      button.title = label ? verb + " " + label : verb;
      button.setAttribute("aria-label",button.title);
    }
  }
  function record(label, field) {
    const now = performance.now();
    if (!field || group !== field || now-lastInput > 900) {
      past.push({label, state:snapshot()});
      if (past.length > 50) past.shift();
    }
    group = field;
    lastInput = now;
    future.length = 0;
    sync();
  }
  function step(redo) {
    const from = redo ? future : past, to = redo ? past : future;
    if (!from.length || busy || conflict || project.pendingJob) return;
    const {label,state} = from.pop();
    to.push({label,state:snapshot()});
    group = null;
    const field = document.activeElement;
    const caret = field.matches("#source,.words") ? {id:field.id, end:field.selectionEnd} : null;
    clearPreview();
    const {draft,applied,title,voice,download,rows} = state;
    Object.assign(project,{draft,applied,voice,download,rows});
    if (label === "project title") project.title = title;
    activeLine = state.line;
    arranger.offset = 0;
    outdated.clear();
    state.outdated.forEach(id=>outdated.add(id));
    $("title").value=project.title || "Untitled narration";
    $("voice").value=voice;
    $("source").value=draft;
    renderList();
    view(state.linesView && !dirty());
    if (currentLine()) arranger.chooseAfterChange(currentLine());
    if (caret) {
      const restored = $(caret.id);
      if (restored?.getClientRects().length) {
        restored.focus({preventScroll:true});
        restored.setSelectionRange(caret.end,caret.end);
      }
    }
    save();
    say((redo ? "Redid " : "Undid ")+label+".");
  }
  $("undoMix").onclick = () => step(false);
  $("redoEdit").onclick = () => step(true);
  document.addEventListener("focusout",()=>{group=null;});
  document.addEventListener("keydown",event=>{
    if (event.isComposing || event.altKey || (!event.metaKey && !event.ctrlKey)) return;
    if (event.target.closest("input,textarea,[contenteditable=true]") && !event.target.matches("#source,.words")) return;
    const key=event.key.toLowerCase();
    if (key !== "z" && !(key === "y" && event.ctrlKey && !event.metaKey && !event.shiftKey)) return;
    event.preventDefault();
    step(key === "y" || event.shiftKey);
  });
  function changeChapter(previous, next) {
    chapters.set(previous,{past,future});
    ({past,future} = chapters.get(next) || {past:[],future:[]});
    group = null;
    sync();
  }
  return {record,sync,changeChapter};
})();
