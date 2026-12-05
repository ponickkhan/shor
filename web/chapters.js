"use strict";

const chapterManager = (() => {
  const byId = id => document.getElementById(id);
  const list = byId("chapterList"), picker = byId("chapterPicker");
  const trigger = byId("chapterTrigger"), options = byId("chapterOptions");
  const contentFields = ["draft","applied","rows","voice","download","exportHistory"];
  let locked = true, editing = null, dragging = null;

  // Pointer coordinates are measured against the original slots so moving rows
  // and scrolling the inspector cannot change the drop target underneath the pointer.
  let scrollFrame = 0, suppressClick = false;
  function updateDrag(scroll = false) {
    if (!dragging?.active) return;
    const d = dragging, panel = byId("chapterDesk");
    const bounds = panel.getBoundingClientRect();
    const edge = 32;
    const speed = d.y < bounds.top + edge ? -7 : d.y > bounds.bottom - edge ? 7 : 0;
    if (scroll && speed) panel.scrollTop += speed;
    const top = list.getBoundingClientRect().top;
    const origin = d.slots[d.start];
    const distance = d.y - top - d.offset - origin.top;
    const delta = Math.max(d.slots[0].top - origin.top, Math.min(d.slots.at(-1).bottom - origin.bottom, distance));
    const center = origin.center + distance;
    d.index = d.slots.filter((slot, i) => i !== d.start && (slot.center < center || (i > d.start && slot.center === center))).length;
    for (const [i,slot] of d.slots.entries()) {
      let shift = 0;
      if (i === d.start) shift = delta;
      else if (i > d.start && i <= d.index) shift = -d.height;
      else if (i < d.start && i >= d.index) shift = d.height;
      slot.row.style.transform = "translateY(" + shift + "px)";
    }
    if (!scrollFrame && speed && (speed < 0 ? panel.scrollTop > 0 : panel.scrollTop + panel.clientHeight < panel.scrollHeight-1)) {
      scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; updateDrag(true); });
    }
  }
  function finishDrag(commit) {
    const d = dragging;
    dragging = null;
    cancelAnimationFrame(scrollFrame); scrollFrame = 0;
    if (!d?.active) return;
    suppressClick = true;
    list.classList.remove("reordering");
    d.row.classList.remove("lifted");
    for (const slot of d.slots) slot.row.style.removeProperty("transform");
    if (list.hasPointerCapture(d.pointer)) list.releasePointerCapture(d.pointer);
    if (commit && d.index !== d.start) move(d.chapter,d.index);
  }
  list.addEventListener("pointerdown",event => {
    if (!event.isPrimary || event.button !== 0 || locked || editing) return;
    suppressClick = false;
    const row = event.target.closest(".chapterRow");
    if (!row || (event.pointerType === "touch" && !event.target.closest(".chapterGrip"))) return;
    const start = [...list.children].indexOf(row);
    dragging = {pointer:event.pointerId,row,start,index:start,chapter:project.chapters[start],startY:event.clientY,y:event.clientY};
  });
  window.addEventListener("pointermove",event => {
    const d = dragging;
    if (!d || event.pointerId !== d.pointer) return;
    d.y = event.clientY;
    if (!d.active) {
      if (Math.abs(d.y-d.startY) < 5) return;
      const listTop = list.getBoundingClientRect().top;
      d.slots = [...list.children].map(row => {
        const box = row.getBoundingClientRect();
        return {row,top:box.top-listTop,bottom:box.bottom-listTop,center:box.top+box.height/2-listTop};
      });
      d.height = d.slots[d.start].bottom - d.slots[d.start].top;
      d.offset = d.startY - listTop - d.slots[d.start].top;
      d.active = true;
      list.setPointerCapture(d.pointer);
      list.classList.add("reordering"); d.row.classList.add("lifted");
    }
    updateDrag();
  });
  window.addEventListener("pointerup",event => {
    if (event.pointerId !== dragging?.pointer) return;
    dragging.y = event.clientY; updateDrag(); finishDrag(true);
  });
  window.addEventListener("pointercancel",event => {
    if (event.pointerId === dragging?.pointer) finishDrag(false);
  });
  list.addEventListener("lostpointercapture",event => {
    if (event.target === list && event.pointerId === dragging?.pointer) finishDrag(false);
  });
  window.addEventListener("blur",() => finishDrag(false));
  window.addEventListener("keydown",event => { if (event.key === "Escape") finishDrag(false); });
  list.addEventListener("click",event => {
    if (suppressClick && event.detail) { event.preventDefault(); event.stopImmediatePropagation(); }
    suppressClick = false;
  },true);

  function openProject() {
    if (!project.chapters?.length) {
      project.activeChapter = "first";
      project.chapters = [{id:"first",name:"Chapter 1"}];
    }
    paint();
  }
  function lock(value) {
    if (value) finishDrag(false);
    locked = value;
    byId("chapterDesk").inert = value;
    trigger.disabled = byId("pickerNew").disabled = value;
    if (value) for (const menu of [picker,options]) if (menu.matches(":popover-open")) menu.hidePopover();
  }
  function current() { return project.chapters.find(chapter => chapter.id === project.activeChapter); }
  function select(chapter) {
    if (locked) return;
    picker.hidePopover();
    const previous = current();
    if (previous === chapter) return;
    generationHistory.stop();
    clearPreview();
    previous.content = {};
    for (const field of contentFields) {
      if (Object.hasOwn(project,field)) previous.content[field] = project[field];
      delete project[field];
    }
    Object.assign(project,chapter.content);
    delete chapter.content;
    project.activeChapter = chapter.id;
    activeLine = project.rows[0]?.id || "";
    freshTake = null;
    outdated.clear();
    editHistory.changeChapter(previous.id,chapter.id);
    arranger.offset = arranger.position = 0;
    byId("stripView").scrollLeft = byId("scriptWorkspace").scrollTop = 0;
    byId("source").value = project.draft;
    addOptions(byId("voice"),project.voice);
    addOptions(byId("lineVoice"),currentLine()?.voice || project.voice);
    renderList();
    view(!dirty() && project.rows.some(ready));
    paint();
    save();
    checkTakes();
  }
  function create() {
    if (locked) return;
    let number = project.chapters.length + 1;
    while (project.chapters.some(c => c.name === "Chapter " + number)) number++;
    const chapter = {id:crypto.randomUUID(),name:"Chapter " + number,
      content:{draft:"",applied:"",rows:[],voice:project.voice}};
    project.chapters.push(chapter);
    select(chapter);
  }
  function move(chapter, index) {
    if (locked || index < 0 || index >= project.chapters.length) return;
    project.chapters.splice(project.chapters.indexOf(chapter),1);
    project.chapters.splice(index,0,chapter);
    paint();
    save();
    list.querySelector('[data-id="' + chapter.id + '"] .chapterGrip')?.focus();
  }
  function button(label, action) {
    const node = document.createElement("button");
    node.type = "button"; node.textContent = label; node.onclick = action;
    return node;
  }
  function choice(chapter) {
    const node = button(chapter.name, () => select(chapter));
    node.className = "chapterChoice";
    node.setAttribute("aria-pressed", String(chapter.id === project.activeChapter));
    return node;
  }
  function rename(chapter, row) {
    if (editing) { editing.focus(); return; }
    const input = document.createElement("input");
    input.type = "text"; input.value = chapter.name; input.maxLength = 90;
    input.setAttribute("aria-label","Chapter name");
    row.querySelector(".chapterChoice").replaceWith(input);
    editing = input;
    function finish(commit) {
      if (editing !== input) return;
      editing = null;
      if (commit && input.value.trim() && !locked) {
        chapter.name = input.value.trim(); save();
      }
      paint();
    }
    input.onkeydown = e => {
      if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); finish(e.key === "Enter"); }
    };
    input.onblur = () => finish(true);
    input.focus(); input.select();
  }
  function paintMatches() {
    const results = byId("chapterMatches");
    const query = byId("chapterSearch").value.trim().toLocaleLowerCase();
    const matches = project.chapters.filter(c => c.name.toLocaleLowerCase().includes(query));
    results.replaceChildren(...matches.map(choice));
    if (!matches.length) results.textContent = "No matching chapters.";
  }
  function paint() {
    finishDrag(false);
    editing = null;
    trigger.firstElementChild.textContent = current().name;
    byId("chapterEarlier").disabled = current() === project.chapters[0];
    byId("chapterLater").disabled = current() === project.chapters.at(-1);
    list.replaceChildren();
    for (const [i, chapter] of project.chapters.entries()) {
      const row = document.createElement("div");
      row.className = "chapterRow"; row.dataset.id = chapter.id;
      const grip = button("", () => rename(chapter,row));
      grip.className = "chapterGrip";
      grip.title = "Rename chapter · Drag or use arrow keys to reorder";
      grip.setAttribute("aria-label","Rename or reorder " + chapter.name);
      grip.onkeydown = e => {
        if (["ArrowUp","ArrowDown"].includes(e.key)) {
          e.preventDefault(); move(chapter,i + (e.key === "ArrowUp" ? -1 : 1));
        }
      };
      row.append(grip,choice(chapter)); list.append(row);
    }
    paintMatches();
  }
  function place(menu, anchor) {
    const box = anchor.getBoundingClientRect();
    menu.style.left = Math.max(8,Math.min(box.left,innerWidth-menu.offsetWidth-8)) + "px";
    menu.style.top = Math.max(8,Math.min(box.bottom+5,innerHeight-menu.offsetHeight-8)) + "px";
  }
  picker.addEventListener("beforetoggle", e => {
    if (e.newState === "open") {
      byId("chapterSearch").value = "";
      paintMatches();
    }
  });
  picker.addEventListener("toggle", e => {
    if (e.newState === "open") { place(picker,trigger); byId("chapterSearch").focus(); }
  });
  options.addEventListener("toggle", e => { if (e.newState === "open") place(options,byId("chapterMore")); });
  byId("chapterSearch").oninput = paintMatches;
  byId("addChapter").onclick = byId("pickerNew").onclick = create;
  byId("manageChapters").onclick = () => { picker.hidePopover(); location.hash = "chapters"; };
  byId("renameChapter").onclick = () => {
    options.hidePopover();
    rename(current(),list.querySelector('[data-id="' + project.activeChapter + '"]'));
  };
  for (const [id, offset] of [["chapterEarlier",-1],["chapterLater",1]]) {
    byId(id).onclick = () => {
      options.hidePopover(); move(current(),project.chapters.indexOf(current()) + offset);
    };
  }
  byId("chapterMetadata").onclick = () => {
    const chapters = project.chapters.map(({id,name,content},i) => {
      const {rows,draft,applied} = content || project;
      const complete = draft === applied && rows.every(row => ready(row) && ClipTrim.length(row) > 0);
      const seconds = complete ? rows.reduce((sum,row,j) => sum + ClipTrim.length(row)
        + (j+1 < rows.length ? AudioFiles.gapAfter(row) : 0),0) / AudioFiles.rate : null;
      return {id,number:i+1,name,lines:rows.length,durationSeconds:seconds};
    });
    const url = URL.createObjectURL(new Blob([JSON.stringify({project:project.title || "Untitled narration",chapters},null,2)],{type:"application/json"}));
    const link = document.createElement("a"); link.href = url; link.download = "chapters.json"; link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000); options.hidePopover();
  };
  return {openProject,lock};
})();
