"use strict";

const el = id => document.getElementById(id);
const room = document.body.dataset.room;
let catalog = [];
let audio = new Audio(), activeButton, audioURL, previewRequest;

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}
function link(label, url, className) {
  const a = node("a", label, className);
  a.href = url;
  return a;
}
const player = el("previewAudio") || audio;
const playButton = el("monitorPlay"), seek = el("monitorSeek"), canvas = el("monitorWave");
let waveVersion = 0, peaks = [], playWhenReady = false;
function clock(time) {
  const seconds = Math.max(0,Math.floor(time || 0));
  return Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
}
function syncMonitor() {
  const duration = Number.isFinite(player.duration) ? player.duration : 0;
  const fraction = duration ? player.currentTime/duration : 0;
  seek.value = Math.round(fraction*1000);
  seek.setAttribute("aria-valuetext",clock(player.currentTime)+" of "+clock(duration));
  seek.parentElement.style.setProperty("--progress",fraction*100+"%");
  const preparing = activeButton?.hasAttribute("aria-busy");
  seek.disabled = !duration || !player.getAttribute("src");
  playButton.disabled = seek.disabled && !preparing;
  playButton.setAttribute("aria-busy",String(Boolean(preparing)));
  playButton.dataset.playing=String(!player.paused);
  const prepareLabel = playWhenReady ? "Cancel preview" : "Play when ready";
  const label = preparing ? prepareLabel : player.paused ? "Play preview" : "Pause preview";
  playButton.setAttribute("aria-label",label);
  el("monitorTime").textContent=clock(player.currentTime);
  el("monitorLength").textContent=clock(duration);
  if (activeButton) {
    activeButton.toggleAttribute("data-playing",!player.paused);
    activeButton.setAttribute("aria-label",preparing ? prepareLabel+" · "+activeButton.dataset.name : (player.paused?"Preview ":"Pause ")+activeButton.dataset.name);
  }
}
function drawWave() {
  const w=canvas.clientWidth,h=canvas.clientHeight,ratio=devicePixelRatio || 1;
  if (!w || !h) return;
  canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
  const ctx=canvas.getContext("2d");
  ctx.scale(ratio,ratio);ctx.fillStyle="#bdc6d5";
  const bars=Math.floor(w/4);
  for (let i=0;i<bars;i++) {
    const peak=peaks[Math.floor(i*peaks.length/bars)] || 0;
    const size=peaks.length ? Math.max(2, Math.sqrt(peak)*h*.92) : (i%5===0?10:4);
    ctx.fillRect(i*4,(h-size)/2,2,size);
  }
}
async function showWave(blob,name) {
  const version=++waveVersion;
  peaks=[];el("monitorName").textContent=name;drawWave();syncMonitor();
  if (!blob) return;
  try {
    const pcm=await AudioFiles.unpack(blob);
    if (version!==waveVersion) return;
    const block=Math.max(1,Math.ceil(pcm.length/520));
    for (let start=0;start<pcm.length;start+=block) {
      let peak=0;
      for (let i=start;i<Math.min(pcm.length,start+block);i++) peak=Math.max(peak,Math.abs(pcm[i]));
      peaks.push(peak/32768);
    }
    drawWave();
  } catch { /* Playback still supports seeking when a preview has no PCM peaks. */ }
}
for (const event of ["timeupdate","loadedmetadata","play","pause","ended","emptied"]) player.addEventListener(event,syncMonitor);
new ResizeObserver(drawWave).observe(canvas);
playButton.onclick=()=>{
  if (activeButton?.hasAttribute("aria-busy")) activeButton.click();
  else if (player.paused) player.play().catch(()=>{});
  else player.pause();
};
seek.oninput=()=>{if(Number.isFinite(player.duration)) player.currentTime=player.duration*seek.valueAsNumber/1000;};
function stopVoice() {
  previewRequest?.abort();
  audio.pause();audio.removeAttribute("src");audio.load();
  if (audioURL) URL.revokeObjectURL(audioURL);
  audioURL = "";
  if (activeButton) {
    activeButton.removeAttribute("data-playing");activeButton.removeAttribute("data-selected");
    activeButton.removeAttribute("aria-busy");
    activeButton.setAttribute("aria-label","Preview "+activeButton.dataset.name);
  }
  activeButton = null;
  if (room!=="Voice Design") showWave(null,"Audition");
  if (el("shelfMonitor")) el("shelfMonitor").hidden=true;
  if (el("voiceStatus")) el("voiceStatus").textContent="";
}
window.addEventListener("pagehide", stopVoice);

async function request(path, body, signal) {
  const response = await fetch(path, body ? {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body), signal} : {signal});
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw Error(error.error || "The studio could not complete the request. Try again.");
  }
  return response;
}
const auditionLine = "আজ বিকেলে ধানমন্ডি যাব। আপনি কি একটু আগে আসতে পারবেন?";
const samples = new Set(["bn-arko","bn-nira","bn-tuli","bn-bd-mrittika","bn-bd-sajid","bn-meghla","bn-anirban"]);
// A renderer already processing a sentence can serve a later replay. Queue only
// the currently requested comparison when the local worker becomes available.
const renderedPreviews = new Map();
let workerReady = Promise.resolve();
async function libraryPreview(voice, text, signal) {
  if (!text && samples.has(voice.id)) {
    const sample = await request("narrator-samples/"+voice.id+".wav", null, signal);
    return sample.blob();
  }
  const reading = text || auditionLine;
  const key = JSON.stringify([voice.id,reading]);
  if (renderedPreviews.has(key)) return renderedPreviews.get(key);
  const render = workerReady.then(async()=>{
    signal.throwIfAborted();
    if (renderedPreviews.has(key)) return renderedPreviews.get(key);
    const response = await request("/api/render",{voice:voice.id,text:reading});
    const blob = await response.blob();
    renderedPreviews.set(key,blob);
    if (renderedPreviews.size>8) renderedPreviews.delete(renderedPreviews.keys().next().value);
    return blob;
  });
  workerReady = render.catch(()=>{});
  return render;
}
async function previewVoice(voice, button, autoplay=true) {
  if (activeButton===button && audioURL) {
    if (audio.paused) await audio.play().catch(()=>{}); else audio.pause();
    return;
  }
  if (activeButton===button && button.hasAttribute("aria-busy")) {
    if (playWhenReady) stopVoice();
    else { playWhenReady=true;syncMonitor(); }
    return;
  }
  stopVoice();
  playWhenReady=autoplay;
  const operation = previewRequest = new AbortController();
  activeButton = button;
  button.setAttribute("data-selected","");
  if (el("shelfMonitor")) el("shelfMonitor").hidden=false;
  if (room==="Home") {
    el("auditionReading").textContent = samples.has(voice.id) && !voice.id.startsWith("bn-bd-") ?
      "বিকেলের আলো জানালা দিয়ে ঘরে এসে পড়েছে। চায়ের কাপে চুমুক দিয়ে মীরা গল্প বলতে শুরু করল।" : auditionLine;
  }
  showWave(null,voice.name.split(" · ")[0]);
  button.setAttribute("aria-busy","true");syncMonitor();
  const status = el("voiceStatus");
  const text = el("libraryScript")?.value.trim() || "";
  if (status) status.textContent = !text && samples.has(voice.id) ? "" : "Preparing "+voice.name+"…";
  try {
    const blob = await libraryPreview(voice,text,operation.signal);
    if (operation.signal.aborted) return;
    audio.src = audioURL = URL.createObjectURL(blob);
    showWave(blob,voice.name.split(" · ")[0]);
    if (playWhenReady) await audio.play();
    if (operation.signal.aborted) return;
    button.removeAttribute("aria-busy");
    syncMonitor();
    if (status) status.textContent = "";
  } catch (error) {
    if (operation.signal.aborted) return;
    stopVoice();
    if (status) status.textContent = error.message;
  }
}
function voiceCard(voice) {
  if (activeButton?.dataset.voice===voice.id) return activeButton.closest(".voiceCard");
  const card = node("article", "", "voiceCard");
  const listen = node("button", "", "voicePrint");
  listen.append(el("voiceGlyph").content.cloneNode(true));
  listen.dataset.name = voice.name;
  listen.dataset.voice = voice.id;
  listen.setAttribute("aria-label","Preview " + voice.name);
  listen.onclick = () => previewVoice(voice, listen);
  const info = node("div", "", "voiceInfo");
  info.append(node("h3",voice.name),node("p",voice.detail));
  if (room==="Home") {
    listen.append(node("span",voice.name.split(" · ")[0]));
    card.append(listen);
  } else card.append(listen,info);
  if (room === "Voices") {
    const actions = node("div","","voiceActions");
    actions.append(link("Use in project", "projects.html?voice=" + encodeURIComponent(voice.id)));
    if (voice.base || ["bn-bd-sajid","bn-bd-mrittika"].includes(voice.id))
      actions.append(link("Remix", "voice-design.html?from=" + encodeURIComponent(voice.id)));
    card.append(actions);
  }
  return card;
}
function paintVoices() {
  if (room==="Home") stopVoice();
  let voices = catalog;
  if (room === "Voices") {
    const mine = location.hash === "#mine";
    el("exploreTab").setAttribute("aria-pressed",String(!mine));
    el("savedTab").setAttribute("aria-pressed",String(mine));
    const term = el("searchVoices").value.trim().toLocaleLowerCase();
    const gender = el("speakerFilter").value;
    voices = voices.filter(v => (!mine || v.base || v.id.startsWith("bn-personal")) &&
      [v.name,v.detail,v.description].join(" ").toLocaleLowerCase().includes(term) &&
      (!gender || (v.base ? catalog.find(base=>base.id===v.base)?.detail : v.detail)?.split(/\W+/).includes(gender)));
    el("resultCount").textContent = String(voices.length);
    el("listTitle").textContent = mine ? "My voices" : "Studio voices";
  } else voices = voices.slice(0,3);
  el("shelf").replaceChildren(...voices.map(voiceCard));
  if (room==="Home" && voices.length && samples.has(voices[0].id)) previewVoice(voices[0],el("shelf").querySelector("button"),false);
  if (!voices.length) el("shelf").append(node("p",room==="Voices" && location.hash==="#mine" ? "No matching saved voices. Create a voice to add it here." : "No matching voices.","quietText"));
}

async function loadProjects() {
  const list = el("recent");
  try {
    const db = await ProjectStore.connect();
    let records;
    try { records = (await ProjectStore.list(db)).filter(p=>!p.archived).slice(0,4); }
    finally { db.close(); }
    list.replaceChildren(...records.map(record=>{
      const a = link("",ProjectStore.url(record.id),"recentRow");
      const title = node("div");
      title.append(node("strong",record.title),node("small",record.series || (record.lines===1?"1 line":record.lines+" lines")));
      const icon=node("span","","pageIcon");icon.append(el("projectGlyph").content.cloneNode(true));
      a.append(icon,title,node("span",record.updated ? new Date(record.updated).toLocaleDateString(undefined,{month:"short",day:"numeric"}) : "", "recentDate"),node("span","↗"));
      return a;
    }));
    if (!records.length) list.append(link("Create your first project →","projects.html#new","emptyLink"));
  } catch { list.textContent = "Local project storage is unavailable."; }
}

function designStudio(enabled) {
  const status = el("auditionStatus"), player = el("previewAudio");
  if (!enabled) {
    status.textContent = "Install the Bangladesh Bangla pack with python3 studio.py --setup-bangladesh to design voices.";
    return;
  }
  const bases = catalog.filter(v=>["bn-bd-sajid","bn-bd-mrittika"].includes(v.id));
  el("baseVoice").replaceChildren(...bases.map(v=>new Option(v.name,v.id)));
  const from = catalog.find(v=>v.id===new URLSearchParams(location.search).get("from"));
  let seed = from?.seed ?? 47, previewURL, version=0, controller, saving=false;
  if (from) {
    el("baseVoice").value = from.base || from.id;
    if (from.description) el("direction").value = from.description;
    el("designName").value = from.name.split(" · ")[0] + " remix";
  }
  const auditions = [];
  let nextTake = 1;
  function selectAudition(take) {
    el("baseVoice").value=take.design.base;
    el("direction").value=take.design.description;
    el("sample").value=take.text;
    seed=take.design.seed;
    previewURL=take.url;
    player.src=take.url;showWave(take.blob,take.button.textContent);el("saveForm").hidden=false;
    el("saveDesign").disabled=take.saved;
    el("savedLink").hidden=!take.saved;
    for (const entry of auditions) entry.button.setAttribute("aria-pressed",String(entry===take));
    status.textContent=take.saved ? "Saved to My voices." : "Preview ready.";
    player.play().catch(()=>{});
  }
  function addAudition(blob,design,text) {
    const number=nextTake++;
    const button=node("button","Take " + number);
    button.type="button";
    const take={blob,url:URL.createObjectURL(blob),design,text,button,saved:false};
    button.onclick=()=>{if (!el("designFields").disabled) selectAudition(take);};
    auditions.push(take);
    if (auditions.length>3) {
      const oldest=auditions.shift();
      oldest.button.remove();URL.revokeObjectURL(oldest.url);
    }
    el("auditions").append(button);el("auditions").hidden=false;
    selectAudition(take);
  }
  function reset() {
    version++;controller?.abort();player.pause();player.removeAttribute("src");player.load();showWave(null,"Audition");el("saveForm").hidden=true;
    for (const entry of auditions) entry.button.setAttribute("aria-pressed","false");
    previewURL=null;
    el("saveDesign").disabled=true;el("savedLink").hidden=true;
    status.textContent="Generate a preview to hear this direction.";
  }
  const examples = {
    Conversation:"A warm, conversational voice with an easy rhythm and clear, natural pauses.",
    Documentary:"A composed narrator with a low, steady pitch, measured pacing and crisp diction.",
    Storytelling:"An expressive storyteller with gentle changes in pitch and a little pause before each new thought."
  };
  for (const chip of document.querySelectorAll(".promptChips button")) chip.onclick=()=>{
    el("direction").value=examples[chip.textContent];reset();
  };
  el("designFields").disabled=false;
  reset();
  el("designForm").oninput=reset;
  function spec() {
    return {base:el("baseVoice").value,description:el("direction").value.trim(),seed};
  }
  el("variation").onclick=()=>{
    if (!el("designForm").reportValidity()) return;
    seed=crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff;
    el("designForm").requestSubmit();
  };
  el("designForm").onsubmit=async event=>{
    event.preventDefault();
    reset();
    const serial=version, design=spec();
    if (!design.description || !el("sample").value.trim()) { status.textContent="Enter a direction and an audition script.";return; }
    controller=new AbortController();
    el("designFields").disabled=true;
    status.textContent="Generating a Bangla preview on this device…";
    el("designForm").setAttribute("aria-busy","true");
    try {
      const result=await request("/api/render",{voice:design.base,design,text:el("sample").value.trim()},controller.signal);
      const blob=await result.blob();
      if (version!==serial) return;
      addAudition(blob, design, el("sample").value.trim());
    } catch(error) { if (version===serial) status.textContent=error.message; }
    finally { el("designFields").disabled=false;el("designForm").removeAttribute("aria-busy"); }
  };
  el("saveForm").onsubmit=async event=>{
    event.preventDefault();
    if (!previewURL || saving || el("saveDesign").disabled) return;
    saving=true;el("saveDesign").disabled=true;el("designFields").disabled=true;
    try {
      await request("/api/voice-designs",{...spec(),name:el("designName").value.trim()});
      auditions.find(take=>take.url===previewURL).saved=true;
      status.textContent="Saved to My voices and available in your projects.";
      el("savedLink").hidden=false;
    } catch(error) {status.textContent=error.message;el("saveDesign").disabled=false;}
    finally {saving=false;el("designFields").disabled=false;}
  };
  window.addEventListener("pagehide",event=>{
    controller?.abort();player.pause();
    if (!event.persisted) for (const entry of auditions) URL.revokeObjectURL(entry.url);
  });
}

async function openRoom() {
  try {
    const result = await (await request("/api/voices")).json();
    catalog = result.voices;
    if (room==="Voice Design") return designStudio(result.voiceDesign);
    paintVoices();
    if (room==="Voices") {
      el("recordSection").hidden=!(await fetch("/api/personal/status").then(r=>r.ok).catch(()=>false));
    }
  } catch(error) { (el("shelf") || el("auditionStatus")).textContent="Could not load local voices. Refresh to retry."; }
}
if (room==="Voices") {
  const script = el("libraryScript");
  function updateReading() {
    stopVoice();
    const custom=Boolean(script.value.trim());
    el("textMode").textContent=custom ? "Your script" : "Voice samples";
    el("resetScript").hidden=!custom;
  }
  script.addEventListener("input",updateReading);
  el("resetScript").onclick=()=>{script.value="";updateReading();script.focus();};
  el("exploreTab").onclick=()=>{location.hash="explore";};
  el("savedTab").onclick=()=>{location.hash="mine";};
  window.addEventListener("hashchange",paintVoices);
  el("speakerFilter").onchange=el("searchVoices").oninput=paintVoices;
}
if (room==="Home") {
  const message=node("p");message.id="voiceStatus";message.setAttribute("role","status");
  el("shelf").after(message);
  window.addEventListener("pageshow",loadProjects);
}
openRoom();
window.addEventListener("pageshow",event=>{if(event.persisted && room!=="Voice Design")openRoom();});
