"use strict";

const generationHistory = (() => {
  const el = id => document.getElementById(id);
  const section = el("generationHistory"), list = el("historyList"), toggle = el("historyExpand");
  const player = el("player"), preview = new Audio();
  const dates = new Intl.DateTimeFormat(undefined, {month:"short", day:"numeric", hour:"numeric", minute:"2-digit"});
  let shown, entries, active, locked, scriptText, previewButton, objectURL;

  function record(row, time, settings={}, reading=row.text) {
    const take = {id:crypto.randomUUID(), time, text:row.text, voice:row.voice,
      speed:settings.speed ?? 1, volume:settings.volume ?? 1, clip:row.clip, remote:row.remote, frames:row.frames};
    if (reading !== row.text) take.reading = reading;
    row.takes = [take, ...(row.takes || [])];
    row.takeId = take.id;
  }

  function stop() {
    if (!previewButton) return;
    preview.pause();
    preview.removeAttribute("src");
    preview.load();
    if (objectURL) URL.revokeObjectURL(objectURL);
    objectURL = null;
    previewButton.setAttribute("aria-pressed","false");
    previewButton = null;
  }
  async function audition(take, button) {
    const wasPlaying = button === previewButton;
    stop();
    if (wasPlaying) return;
    clearPreview();
    previewButton = button;
    preview.muted = player.muted;
    preview.src = take.clip ? (objectURL = URL.createObjectURL(take.clip)) : take.remote;
    button.setAttribute("aria-pressed","true");
    try { await preview.play(); }
    catch (error) {
      if (previewButton !== button || error.name === "AbortError") return;
      stop();
      say("This saved take could not be played.", true);
    }
  }
  player.addEventListener("play", stop);
  player.addEventListener("volumechange", () => { preview.muted = player.muted; });
  preview.addEventListener("ended", stop);
  window.addEventListener("pagehide", stop);

  function useTake(row, take) {
    if (row !== currentLine() || busy || dirty() || conflict || row.takeId === take.id) return;
    editHistory.record("take selection");
    stop();
    clearPreview();
    invalidate(row);
    if (row.text !== take.text) {
      const start = lineStarts[project.rows.indexOf(row)], length = row.text.length;
      row.text = take.text;
      project.applied = start >= 0 ? project.applied.slice(0,start) + row.text + project.applied.slice(start+length)
        : project.rows.map(r=>r.text).join("\n");
      project.draft = project.applied;
      el("source").value = project.draft;
    }
    Object.assign(row, {voice:take.voice, clip:take.clip, remote:take.remote, frames:take.frames, takeId:take.id});
    delete row.needsRegeneration;
    renderList();
    arranger.measure();
    arranger.chooseAfterChange(row);
    arranger.analyse(row);
    update(row);
    save();
  }

  function popup(item, trigger, name) {
    const box = document.createElement("div");
    box.className = "historyPopup";
    box.popover = "auto";
    box.id = "take-" + crypto.randomUUID();
    trigger.setAttribute("aria-label",name);
    trigger.title = name;
    trigger.popoverTargetElement = box;
    box.addEventListener("toggle",event => {
      if (event.newState !== "open") return;
      const rect = trigger.getBoundingClientRect();
      box.style.left = Math.max(8, Math.min(rect.right-box.offsetWidth,innerWidth-box.offsetWidth-8))+"px";
      box.style.top = (rect.bottom+box.offsetHeight+6 <= innerHeight ? rect.bottom+4 : Math.max(8,rect.top-box.offsetHeight-4))+"px";
    });
    item.append(box);
    return box;
  }
  function show(row, blocked) {

    const disabled = blocked || conflict;
    if (row === shown && entries === row?.takes && active === row?.takeId && locked === disabled && scriptText === row?.text) return;
    const changedLine = row !== shown;
    stop();
    shown = row;
    entries = row?.takes;
    active = row?.takeId;
    locked = disabled;
    scriptText = row?.text;
    list.replaceChildren();
    const takes = entries || [];
    const activeIndex = takes.findIndex(take => take.id === active);
    el("currentTakeLabel").textContent = activeIndex < 0 ? "Line details" : "Current take · " + (takes.length - activeIndex);
    const count = takes.length;
    section.hidden = !row;
    toggle.disabled = count < 2;
    el("historyEmpty").hidden = count > 0;
    el("historyCount").textContent = String(count);
    if (changedLine || count < 2) toggle.setAttribute("aria-expanded","false");
    list.hidden = !count;
    for (const [index, take] of takes.entries()) {

      const item = document.createElement("li");
      item.className = "generationEntry";
      item.classList.toggle("featured",index === (activeIndex < 0 ? 0 : activeIndex));
      const label = "Take " + (takes.length - index);
      const voice = voiceName(take.voice);
      const sameText = take.text === row.text;
      const play = document.createElement("button");
      play.type = "button";
      play.className = "historyPlay";
      play.append(el("historyPlaybackIcons").content.cloneNode(true));
      play.setAttribute("aria-label","Preview "+label+" · "+voice);
      play.setAttribute("aria-pressed","false");
      play.onclick = () => audition(take, play);
      const title = document.createElement("span");
      title.className = "historyStamp";
      title.textContent = take.time ? dates.format(take.time) : "Saved recording";
      const detail = document.createElement("small");
      detail.textContent = [label,voice,index === activeIndex ? "Current" : !sameText ? "Earlier text" : ""].filter(Boolean).join(" · ");
      title.append(detail);
      item.append(play,title);
      item.append(el("historyTools").content.cloneNode(true));
      const transcript = popup(item,item.querySelector(".historyText"),"Read script for " + label);
      const heading = document.createElement("small"), words = document.createElement("p");
      heading.textContent = "Script preview";
      words.textContent = take.text;
      words.dir = "auto";
      transcript.append(heading,words);
      if (take.reading && take.reading !== take.text) {
        const caption = document.createElement("small"), reading = document.createElement("p");
        caption.textContent = "Read aloud";
        reading.dir = "auto";
        reading.textContent = take.reading;
        transcript.append(caption,reading);
      }
      const menu = popup(item,item.querySelector(".historyMore"),"Actions for " + label);
      if (index !== activeIndex) {
        const use = document.createElement("button");
        use.type = "button";
        use.textContent = sameText ? "Use " + label : "Restore text and " + label;
        use.disabled = disabled;
        use.onclick = () => {
          menu.hidePopover();
          useTake(row,take);
          toggle.focus({preventScroll:true});
        };
        menu.append(use);
      }
      const download = document.createElement("button");
      download.type = "button";
      download.textContent = "Download WAV";
      download.onclick = () => {
        const link = document.createElement("a");
        link.href = take.clip ? URL.createObjectURL(take.clip) : take.remote;
        link.download = label + ".wav";
        link.click();
        if (take.clip) setTimeout(() => URL.revokeObjectURL(link.href),1000);
        menu.hidePopover();
      };
      menu.append(download);
      list.append(item);
    }
  }
  toggle.onclick = () => {
    const opening = toggle.getAttribute("aria-expanded") !== "true";
    if (!opening) stop();
    toggle.setAttribute("aria-expanded", String(opening));
  };
  return {record, show, stop};
})();
