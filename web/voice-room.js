"use strict";
const voiceRoom = (() => {
  const get = id => document.getElementById(id);
  const host = window.parent !== window && window.parent.studioWorkspace;
  document.body.classList.toggle("voiceSidebar",Boolean(host));
  const preview = get("voiceDetail"), audio = get("voiceAudio"), play = get("voicePlay");
  const fallbackSample = get("sampleText").textContent;
  let selected = "", audioURL = "", audition = 0, request, renderedText = "";
  if (host) {
    get("presetLabel").textContent = "Explore voices";
    get("personalRow").children[1].firstChild.textContent = "Recording booth";
    get("personalRow").querySelector("small").textContent = "Manage voice reference";
    get("voiceSettings").hidden = false;
    const identity = preview.querySelector(".previewIdentity");
    get("detailTitle").before(identity);
    preview.querySelector(".reading").before(preview.querySelector(".previewHeading"));
    audio.controls = false;
    const api = document.querySelector(".apiLink");
    get("workspace").querySelector(".page").append(api);
    get("libraryToggle").innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5-7 7 7 7"/></svg>';
  }
  const narrow = matchMedia("(max-width:750px)");
  function showLibrary(open) {
    document.body.classList.toggle("closed", !open);
    get("libraryToggle").setAttribute("aria-expanded", String(open));
  }
  showLibrary(host || !narrow.matches);
  if (!host) narrow.addEventListener("change", () => showLibrary(!narrow.matches));
  get("libraryToggle").onclick = () => {
    if (host && window.boothCanLeave?.() === false) return;
    showLibrary(document.body.classList.contains("closed"));
    if (host) { stopPreview(); get("voiceSearch").focus(); }
  };

  function stopPreview() {
    audition++;
    request?.abort(); request = null;
    audio.pause(); audio.removeAttribute("src"); audio.load();
    if (audioURL) URL.revokeObjectURL(audioURL);
    audioURL = ""; renderedText = "";
    play.disabled = false;
    get("voiceMessage").textContent = "";
    setPlaybackState();
  }
  function setPlaybackState() {
    const playing = !audio.paused && !audio.ended;
    play.dataset.playing = String(playing);
    play.querySelector("span").textContent = playing ? "Pause" : "Preview";
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    get("previewTime").textContent = duration ? Math.floor(audio.currentTime) + " / " + Math.ceil(duration) + " s" : "";
  }
  for (const event of ["play","pause","ended","timeupdate","loadedmetadata"]) audio.addEventListener(event,setPlaybackState);
  function choose(id, name, detail, openBooth=false) {
    if (document.body.classList.contains("live") || get("prepareFields").disabled || get("start").disabled) {
      if (narrow.matches) showLibrary(false);
      return;
    }
    const booth = openBooth || (!host && id === "bn-personal");
    if (host) {
      document.querySelector(".apiLink").hidden = !booth;
      document.querySelector(".previewIdentity").hidden = booth;
    }
    if (host && booth) {
      stopPreview(); preview.hidden = true; get("booth").hidden = false;
      get("detailTitle").textContent = "Recording booth";
      showLibrary(false); get("libraryToggle").focus({preventScroll:true});
      return;
    }
    stopPreview(); selected = id;
    document.querySelectorAll(".row").forEach(row => {
      const active = row.dataset.voice === id;
      row.classList.toggle("selected", active);
      row.setAttribute("aria-pressed", String(active));
    });
    get("booth").hidden = !booth;
    get("voiceDetail").hidden = booth;
    get("detailTitle").textContent = booth ? "Recording booth" : name;
    get("detailText").textContent = detail;
    get("previewName").textContent = name;
    showVoiceIdentity(document.querySelector(".previewIdentity"),id);
    get("useVoice").href = "editor.html?voice=" + encodeURIComponent(id);
    if (host) {
      preview.querySelector(".previewHeading small").textContent = "Script preview";
      const settings = host.voiceContext().settings[id] || {};
      get("voiceAlias").value = settings.alias || "";
      get("voiceAlias").placeholder = name;
      get("detailTitle").textContent = settings.alias || name;
      get("voiceSpeed").value = (settings.speed ?? 1) * 100;
      get("voiceLevel").value = (settings.volume ?? 1) * 100;
      get("renderSettings").hidden = false;
      paintSettings();
    }
    if (host || narrow.matches) showLibrary(false);
    if (host) get("libraryToggle").focus({preventScroll:true});
    window.updateVoiceTarget?.();
  }
  function paintSettings() {
    for (const [inputId, outputId] of [["voiceSpeed","speedValue"],["voiceLevel","levelValue"]]) {
      const input = get(inputId);
      const label = inputId === "voiceSpeed" ? Number(input.value)/100 + "×" : input.value + "%";
      get(outputId).value = label;
      input.setAttribute("aria-valuetext",label);
      input.style.setProperty("--fill", 100*(input.value-input.min)/(input.max-input.min)+"%");
    }
  }
  function renderSettings() {
    if (!host || get("renderSettings").hidden) return {};
    return {speed:get("voiceSpeed").valueAsNumber/100, volume:get("voiceLevel").valueAsNumber/100};
  }
  for (const id of ["voiceSpeed","voiceLevel"]) get(id).oninput = () => { stopPreview(); paintSettings(); };
  get("personalRow").dataset.voice = "bn-personal";
  showVoiceIdentity(get("personalRow").querySelector(".avatar"), "bn-personal");
  get("personalRow").onclick = () => choose("bn-personal","My voice","",true);
  let presetsOnly = false, libraryVersion = 0, groupKey;
  function filter() {
    const term = get("voiceSearch").value.trim().toLocaleLowerCase();
    const rows = [...document.querySelectorAll(".row")];
    for (const row of rows) row.hidden = (presetsOnly && row === get("personalRow")) || !row.textContent.toLocaleLowerCase().includes(term);
    for (const id of ["presetLabel","personalLabel"]) {
      const group = id === "presetLabel" ? "#presets .row" : "#personalRow,#otherPersonal .row";
      get(id).hidden = ![...document.querySelectorAll(group)].some(row => !row.hidden);
    }
    get("usedLabel").hidden = !get("usedVoices").querySelector(".row:not([hidden])");
    get("noVoices").hidden = rows.some(row => !row.hidden);
  }
  get("voiceSearch").oninput = filter;
  async function library(onlyPresets = false) {
    const version = ++libraryVersion;
    const catalog = document.querySelector(".catalog");
    catalog.setAttribute("aria-busy","true");
    get("voiceLibraryError").hidden = true;
    presetsOnly = onlyPresets;
    if (presetsOnly) {
      get("booth").hidden = true;
      get("detailTitle").textContent = "Voices";
      document.querySelector(".apiLink").hidden = true;
      showLibrary(true);
    }
    try {
      const response = await fetch("/api/voices", {signal:AbortSignal.timeout(12000)});
      if (!response.ok) throw Error();
      const {voices} = await response.json();
      if (version !== libraryVersion) return;
      for (const id of ["usedVoices","otherPersonal","presets"]) get(id).replaceChildren();
      groupKey = null;
      for (const voice of voices.filter(v => host || v.id !== "bn-personal")) {
        const personal = voice.id.startsWith("bn-personal");
        const row = document.createElement("button"), avatar = document.createElement("span");
        row.className = "row";row.dataset.voice = voice.id;
        avatar.className = "avatar preset";
        showVoiceIdentity(avatar, voice.id);
        avatar.setAttribute("aria-hidden","true");
        const label = document.createElement("span"), detail = document.createElement("small");
        row.dataset.name = voice.name;
        label.textContent = voice.name;
        detail.textContent = voice.detail;label.append(detail);row.append(avatar,label);
        row.classList.toggle("selected", selected === voice.id);
        row.setAttribute("aria-pressed", String(selected === voice.id));
        row.onclick = () => choose(voice.id,voice.name,voice.detail);
        get(personal ? "otherPersonal" : "presets").append(row);
      }
      filter();
      if (host || presetsOnly) {
        const candidates = voices.filter(v => v.id !== "bn-personal");
        const applied = host?.voiceContext?.().voice;
        if (!host && !candidates.some(v => v.id === selected)) {
          const first = candidates.find(v => v.id === applied) || candidates[0];
          if (first) choose(first.id,first.name,first.detail);
          else { stopPreview(); selected = ""; preview.hidden = true; }
        }
        window.updateVoiceTarget?.();
      }
    } catch {
      if (version === libraryVersion) {
        filter();
        get("noVoices").hidden = true;
        get("voiceLibraryError").hidden = false;
      }
    } finally {
      if (version === libraryVersion) catalog.setAttribute("aria-busy","false");
    }
  }
  play.onclick = async () => {
    if (!audio.paused) { audio.pause(); return; }
    const text = get("sampleText").textContent, version = ++audition;
    try {
      if (!audioURL || renderedText !== text) {
        play.disabled = true; get("voiceMessage").textContent = "Preparing preview…";
        request = new AbortController();
        const res = await fetch("/api/render",{method:"POST",signal:request.signal,
          headers:{"Content-Type":"application/json"},body:JSON.stringify({voice:selected,text,...renderSettings()})});
        if (!res.ok) throw Error((await res.json()).error || "Couldn’t preview this voice.");
        const blob = await res.blob();
        if (version !== audition) return;
        if (audioURL) URL.revokeObjectURL(audioURL);
        audioURL = URL.createObjectURL(blob); renderedText = text;
        audio.src = audioURL; audio.hidden = Boolean(host);
      }
      get("voiceMessage").textContent = "";
      if (audio.ended) audio.currentTime = 0;
      await audio.play();
    } catch(e) { if (version === audition) get("voiceMessage").textContent = e.message; }
    finally { if (version === audition) { play.disabled = false; request = null; setPlaybackState(); } }
  };
  const canvas = get("scope"), pen = canvas.getContext("2d");
  let micContext, frame, start, levels = [], excerptAudio = null;
  const timeLabel = seconds => [Math.floor(seconds/60), Math.floor(seconds%60)].map(v=>String(v).padStart(2,"0")).join(":");
  function setExcerpt(buffer) {
    excerptAudio = buffer;
    if (!document.body.classList.contains("live")) {
      get("monitorLabel").textContent = buffer ? "Selected excerpt" : "Microphone idle";
      get("scopeSource").textContent = buffer ? "REFERENCE AUDIO" : "MIC INPUT";
      get("scopeScale").textContent = buffer ? "WAVEFORM" : "−60 … 0 dBFS";
      levels = [];draw();
    }
  }
  function drawExcerpt(w,h,played,remaining) {
    const data = excerptAudio.getChannelData(0), rate = excerptAudio.sampleRate;
    const from = Math.max(0,Number(get("refStart").value)), end = Math.min(excerptAudio.duration,Number(get("refEnd").value));
    if (end <= from) return;
    const bins = Math.max(1,Math.floor(w/4)), size = (end-from)*rate/bins;
    const audio = get("sourcePlayer");
    get("elapsed").textContent = timeLabel(!audio.paused ? Math.max(0,audio.currentTime-from) : end-from);
    for (let i=0;i<bins;i++) {
      const begin = Math.floor(from*rate+i*size);
      let peak = 0;
      for (let j=0;j<size;j+=Math.max(1,Math.floor(size/48))) peak = Math.max(peak,Math.abs(data[begin+j] || 0));
      const height = Math.max(1,h*Math.sqrt(peak));
      pen.fillStyle = audio.currentTime >= from + (end-from)*i/bins ? played : remaining;
      pen.fillRect(i*4,(h-height)/2,2,height);
    }
  }
  for (const id of ["refStart","refEnd"]) get(id).addEventListener("input", draw);
  for (const event of ["timeupdate","seeked","pause"]) get("sourcePlayer").addEventListener(event,draw);
  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight, ratio = window.devicePixelRatio || 1;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w*ratio) || canvas.height !== Math.round(h*ratio)) {
      canvas.width = Math.round(w*ratio);canvas.height = Math.round(h*ratio);
    }
    pen.setTransform(ratio,0,0,ratio,0,0);pen.clearRect(0,0,w,h);
    if (!document.body.classList.contains("live")) get("elapsed").textContent = "00:00";
    const palette = getComputedStyle(canvas);
    const signal = palette.getPropertyValue("--monitor-wave").trim();
    const idle = palette.getPropertyValue("--monitor-idle").trim();
    if (excerptAudio && !document.body.classList.contains("live")) {
      drawExcerpt(w,h,palette.getPropertyValue("--monitor-played").trim(),signal);
      return;
    }
    const bars = Math.floor(w/4), offset = levels.length-bars;
    for (let i=0;i<bars;i++) {
      const value = levels[offset+i] || 0;
      const size = Math.max(1,Math.min(1,value)*h*.94);
      pen.fillStyle = value ? signal : idle;
      pen.fillRect(i*4,h/2-size/2,2,size);
    }
  }
  new ResizeObserver(draw).observe(canvas);
  document.addEventListener("shor-theme-change", draw);
  function stopMeter() {
    cancelAnimationFrame(frame);
    if (micContext) micContext.close().catch(()=>{});
    micContext = null;document.body.classList.remove("live");
    for(const control of document.querySelectorAll("[data-mic-time]")){
      delete control.dataset.micTime;
      control.style.removeProperty("--mic-level");
    }
    setExcerpt(excerptAudio);
  }
  function startMeter(stream, controls) {
    stopMeter();
    for(const control of controls){control.dataset.micTime="00:00";}
    levels = [];start = performance.now();document.body.classList.add("live");
    get("scopeSource").textContent = "MIC INPUT";get("scopeScale").textContent = "−60 … 0 dBFS";
    get("monitorLabel").textContent = "Recording";get("elapsed").textContent = "00:00";
    let analyser, samples;
    try {
      micContext = new AudioContext();analyser = micContext.createAnalyser();analyser.fftSize = 1024;
      micContext.createMediaStreamSource(stream).connect(analyser);
      samples = new Float32Array(analyser.fftSize);
      micContext.resume().catch(()=>{});
    } catch { /* The recording and its timer can run without metering. */ }
    let last = 0;
    function tick(now) {
      if (now-last >= 42) {
        last=now;
        if (analyser && samples) {
          analyser.getFloatTimeDomainData(samples);
          const rms = Math.sqrt(samples.reduce((sum,v)=>sum+v*v,0)/samples.length);
          const level=Math.min(1,Math.max(0,(20*Math.log10(Math.max(.001,rms))+60)/60));
          levels.push(level);
          for(const control of controls)control.style.setProperty("--mic-level",(level*100).toFixed(1)+"%");
          if (levels.length > 512) levels.shift();
        }
        const elapsed=timeLabel((now-start)/1000);
        for(const control of controls)if(control.dataset.micTime!==elapsed)control.dataset.micTime=elapsed;
        get("elapsed").textContent=elapsed;draw();
      }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }
  window.addEventListener("pagehide",stopMeter);
  window.boothCanLeave = () => {
    if (document.body.classList.contains("live") || get("refRecord").disabled || get("record").disabled && !get("setup").hidden) {
      const notice = get(get("active").hidden ? "status" : "refStatus");
      notice.textContent = "Finish the microphone take before switching to the editor.";
      return false;
    }
    if (request) stopPreview(); else audio.pause();
    get("voicePlay").disabled = false;
    if (!get("voiceAudio").src) get("voiceMessage").textContent = "";
    return true;
  };
  window.updateVoiceTarget = () => {
    if (!host) return;
    const context = host.voiceContext(), sample = context.sample || fallbackSample;
    if (get("sampleText").textContent !== sample) {
      stopPreview();
      get("sampleText").textContent = sample;
    }
    const key = JSON.stringify([context.used,context.defaultVoice,context.settings]);
    if (key !== groupKey) {
      groupKey = key;
      for (const row of document.querySelectorAll(".catalog .row[data-name]")) {
        const id = row.dataset.voice;
        const used = context.used.includes(id);
        get(used ? "usedVoices" : id.startsWith("bn-personal") ? "otherPersonal" : "presets").append(row);
        row.children[1].firstChild.textContent = context.settings[id]?.alias || row.dataset.name;
        row.toggleAttribute("data-default",id === context.defaultVoice);
      }
      filter();
    }
    for (const row of document.querySelectorAll(".row")) {
      const applied = row.id !== "personalRow" && row.dataset.voice === context.voice;
      row.classList.toggle("applied",applied);
      if (applied) row.setAttribute("aria-description","Assigned to this selection");
      else row.removeAttribute("aria-description");
    }
    for (const link of [get("useVoice"),document.querySelector(".editorLink")]) {
      const label = host.voiceTarget()+" ";
      if (link.firstChild.textContent !== label) link.firstChild.textContent = label;
    }
  };
  window.updateVoiceTarget();
  if (host) {
    for (const link of [get("useVoice"),document.querySelector(".editorLink")]) {
      link.onclick = async event => {
        event.preventDefault();
        const id = link.id === "useVoice" ? selected : "bn-personal";
        if (!window.boothCanLeave()) return;
        try {
          await host.applyVoice(id, link.id === "useVoice" ? {...renderSettings(),alias:get("voiceAlias").value.trim()} : undefined);
          showLibrary(true);
        }
        catch(e) { get(link.id === "useVoice" ? "voiceMessage" : "refStatus").textContent = e.message; }
      };
    }
  }
  return {library,startMeter,stopMeter,setExcerpt};
})();
