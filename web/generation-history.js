"use strict";

const generationHistory = (() => {
  const el = id => document.getElementById(id);
  const section = el("generationHistory"), list = el("historyList"), toggle = el("historyExpand");
  const player = el("player"), preview = new Audio();
  const dates = new Intl.DateTimeFormat(undefined, {month:"short", day:"numeric", hour:"numeric", minute:"2-digit"});
  let shown, entries, active, locked, scriptText, previewButton, objectURL;

  function record(row, time) {
    const take = {id:crypto.randomUUID(), time, text:row.text, voice:row.voice,
      clip:row.clip, remote:row.remote, frames:row.frames};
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
    if (row !== currentLine() || busy || dirty() || conflict || row.text !== take.text || row.takeId === take.id) return;
    editHistory.record("take selection");
    stop();
    clearPreview();
    invalidate(row);
    Object.assign(row, {voice:take.voice, clip:take.clip, remote:take.remote, frames:take.frames, takeId:take.id});
    delete row.needsRegeneration;
    arranger.measure();
    arranger.chooseAfterChange(row);
    arranger.analyse(row);
    update(row);
    save();
  }

  function show(row, blocked) {
    section.hidden = !row;
    if (row !== shown) toggle.setAttribute("aria-expanded","false");
    const disabled = blocked || conflict;
    if (row === shown && entries === row?.takes && active === row?.takeId && locked === disabled && scriptText === row?.text) return;
    stop();
    shown = row;
    entries = row?.takes;
    active = row?.takeId;
    locked = disabled;
    scriptText = row?.text;
    list.replaceChildren();
    el("historyEmpty").hidden = Boolean(entries?.length);
    toggle.disabled = !(entries?.length > 1);
    if (toggle.disabled) toggle.setAttribute("aria-expanded","false");
    if (!entries?.length) return;
    const featured = active || entries[0].id;
    for (const take of entries) {
      const item = document.createElement("li");
      item.className = "generationEntry";
      if (take.id === featured) item.classList.add("featured");
      const stamp = take.time ? dates.format(take.time) : "Saved take";
      const play = document.createElement("button");
      play.type = "button";
      play.className = "historyPlay";
      play.append(el("historyPlaybackIcons").content.cloneNode(true));
      play.setAttribute("aria-label","Preview "+stamp+" · "+voiceName(take.voice));
      play.setAttribute("aria-pressed","false");
      play.onclick = () => audition(take, play);
      const title = document.createElement("span");
      title.className = "historyStamp";
      title.textContent = stamp;
      title.title = voiceName(take.voice)+" · "+take.text;
      if (take.text !== row.text) {
        const earlier = document.createElement("small");
        earlier.dir = "auto";
        earlier.textContent = take.text;
        title.append(earlier);
      }
      const use = document.createElement("button");
      use.type = "button";
      use.className = "historyUse";
      const current = take.id === active;
      if (current) use.append(el("takeCheck").content.cloneNode(true));
      else use.textContent = "Use";
      use.title = current ? "Take in use" : row.text !== take.text ? "Recorded for earlier text" : "Use this take";
      use.setAttribute("aria-label", use.title);
      use.disabled = current || disabled || row.text !== take.text;
      use.toggleAttribute("data-current", current);
      use.onclick = () => useTake(row, take);
      item.append(play,title,use);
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
