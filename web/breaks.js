"use strict";

// A break belongs to the preceding take. The same gapMs drives the timeline,
// continuous playback and the silence written between WAV segments.
const ScriptBreaks = (() => {
  const normal = 150, inserted = 500, maximum = 10000;
  const dragType = "application/x-shor-break";
  let editing = null, anchor = null;
  const duration = ms => Number((ms / 1000).toFixed(2)) + " s";

  function paint(handle, ms) {
    const custom = ms > 0 && ms !== normal;
    handle.dataset.custom = String(custom);
    const inserting = !custom && !handle.hasAttribute("data-dragging");
    handle.firstElementChild.textContent = inserting ? "+ Insert gap" : (ms / 1000) + "s gap";
    handle.lastElementChild.textContent = inserting ? "Drag to insert gap" : "Drag to change gap";
    handle.setAttribute("aria-label", handle.dataset.line + ", " + duration(ms) + " break. Edit duration");
  }
  function commit(row, ms) {
    if (busy || dirty() || !project.rows.includes(row) || row === project.rows.at(-1)) return;
    setActive(row.id);
    arranger.adjust("gapMs", ms);
  }
  function position() {
    const panel = $("breakEditor");
    if (!anchor?.isConnected || !panel.matches(":popover-open")) return;
    const box = anchor.getBoundingClientRect();
    const above = box.bottom + panel.offsetHeight + 10 > innerHeight;
    panel.style.left = Math.max(8, Math.min(box.left, innerWidth - panel.offsetWidth - 8)) + "px";
    panel.style.top = Math.max(8, above ? box.top - panel.offsetHeight - 6 : box.bottom + 6) + "px";
  }
  function edit(row, handle) {
    setActive(row.id);
    anchor?.setAttribute("aria-expanded", "false");
    editing = row; anchor = handle;
    handle.setAttribute("aria-expanded", "true");
    $("breakHeading").textContent = "Break after line " + String(project.rows.indexOf(row) + 1).padStart(2,"0");
    $("clipGap").value = (row.gapMs ?? normal) / 1000;
    for(const button of $("breakPresets").children)
      button.setAttribute("aria-pressed",String(Number(button.value)===(row.gapMs ?? normal)));
    $("breakEditor").showPopover(); position(); $("clipGap").focus(); $("clipGap").select();
  }
  function insert(row, handle) {
    if ((row.gapMs ?? normal) !== normal && row.gapMs > 0) return edit(row, handle);
    commit(row, inserted);
    handle.scrollIntoView({block:"nearest"}); handle.focus({preventScroll:true});
    say("Inserted a 0.5 s break.");
  }

  function bind(handle, row, index) {
    handle.dataset.line = "After line " + (index + 1);
    handle.title = "Drag down to lengthen the break. Click for an exact duration.";
    let gesture = null, suppressClick = false;
    handle.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary) return;
      suppressClick = false; setActive(row.id);
      const start = row.gapMs ?? normal;
      gesture = {id:event.pointerId, y:event.clientY, start, value:start, moved:false};
      handle.setPointerCapture(event.pointerId);
    };
    handle.onpointermove = event => {
      if (!gesture || gesture.id !== event.pointerId) return;
      const delta = event.clientY - gesture.y;
      if (!gesture.moved && Math.abs(delta) < 4) return;
      gesture.moved = true;
      gesture.value = Math.max(0, Math.min(maximum, Math.round((gesture.start + delta * 25) / 50) * 50));
      handle.dataset.dragging = "true"; paint(handle, gesture.value);
    };
    handle.onpointerup = event => {
      if (!gesture || gesture.id !== event.pointerId) return;
      const {moved,value} = gesture; gesture = null;
      delete handle.dataset.dragging;
      if (moved) { suppressClick = true; commit(row, value); paint(handle, row.gapMs ?? normal); }
    };
    handle.onlostpointercapture = () => {
      if (!gesture) return;
      gesture = null; delete handle.dataset.dragging; paint(handle,row.gapMs ?? normal);
    };
    handle.onclick = event => {
      if (!suppressClick || event.detail === 0) edit(row, handle);
      suppressClick = false;
    };
    handle.ondragover = event => {
      if (!event.dataTransfer.types.includes(dragType)) return;
      event.preventDefault(); event.dataTransfer.dropEffect = "copy"; handle.dataset.drop = "true";
    };
    handle.ondragleave = () => {delete handle.dataset.drop;};
    handle.ondrop = event => {
      if (!event.dataTransfer.types.includes(dragType)) return;
      event.preventDefault(); event.stopPropagation(); delete handle.dataset.drop;
      insert(row, handle);
    };
  }
  function mount() {
    const trigger = $("insertBreak"), panel = $("breakEditor");
    trigger.onclick = () => {
      const row = currentLine();
      if (row) insert(row, document.getElementById("line-" + row.id).querySelector(".gapHandle"));
    };
    trigger.ondragstart = event => {
      event.dataTransfer.setData(dragType, "insert"); event.dataTransfer.effectAllowed = "copy";
    };
    trigger.ondragend = () => {
      $("segments").querySelectorAll("[data-drop]").forEach(h=>delete h.dataset.drop);
    };
    function finish(ms) {
      const row = editing, handle = anchor;
      panel.hidePopover();
      if (row && handle?.isConnected) {
        commit(row, ms);handle.focus({preventScroll:true});
        say("Set break to " + duration(ms) + ".");
      }
    }
    for(const ms of [0,100,300,500,1000,3000]){
      const preset=document.createElement("button");
      preset.type="button";preset.value=ms;preset.textContent=ms ? duration(ms) : "None";
      preset.onclick=()=>finish(ms);
      $("breakPresets").append(preset);
    }
    $("stripView").addEventListener("scroll",position,{passive:true});
    panel.onsubmit = event => {event.preventDefault(); finish(Math.round($("clipGap").valueAsNumber * 1000));};
    $("breakReset").onclick = () => finish(normal);
    panel.addEventListener("toggle", () => {
      if (!panel.matches(":popover-open")) {
        anchor?.setAttribute("aria-expanded", "false");
        editing = null; anchor = null;
      }
    });
    document.querySelector(".paper").addEventListener("scroll", position, {passive:true});
    window.addEventListener("resize", position);
  }
  return {mount,bind,paint,edit};
})();
