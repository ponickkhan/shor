"use strict";
const voiceRoom = (() => {
  const get = id => document.getElementById(id);
  const narrow = matchMedia("(max-width:750px)");
  function showLibrary(open) {
    document.body.classList.toggle("closed", !open);
    get("libraryToggle").setAttribute("aria-expanded", String(open));
  }
  showLibrary(!narrow.matches);
  narrow.addEventListener("change", () => showLibrary(!narrow.matches));
  get("libraryToggle").onclick = () => showLibrary(document.body.classList.contains("closed"));

  let selected = "bn-personal", audioURL = "", audition = 0;
  function choose(id, name, detail) {
    if (document.body.classList.contains("live") || get("prepareFields").disabled || get("start").disabled) {
      if (narrow.matches) showLibrary(false);
      return;
    }
    selected = id;
    document.querySelectorAll(".row").forEach(row => {
      const active = row.dataset.voice === id;
      row.classList.toggle("selected", active);
      row.setAttribute("aria-pressed", String(active));
    });
    const booth = id === "bn-personal";
    get("booth").hidden = !booth;
    get("voiceDetail").hidden = booth;
    get("detailTitle").textContent = name;
    get("detailText").textContent = detail;
    get("useVoice").href = "/?voice=" + encodeURIComponent(id);
    if (narrow.matches) showLibrary(false);
    const audio = get("voiceAudio");
    audio.pause();audio.removeAttribute("src");audio.load();audio.hidden = true;
    if (audioURL) URL.revokeObjectURL(audioURL);
    audioURL = "";audition++;
    get("voicePlay").disabled = false;get("voiceMessage").textContent = "";
  }
  get("personalRow").dataset.voice = selected;
  get("personalRow").setAttribute("aria-pressed","true");
  get("personalRow").onclick = () => choose("bn-personal","My voice","");
  function filter() {
    const term = get("voiceSearch").value.trim().toLocaleLowerCase();
    const rows = [...document.querySelectorAll(".row")];
    for (const row of rows) row.hidden = !row.textContent.toLocaleLowerCase().includes(term);
    for (const id of ["presetLabel","personalLabel"]) {
      const group = id === "presetLabel" ? "#presets .row" : "#personalRow,#otherPersonal .row";
      get(id).hidden = ![...document.querySelectorAll(group)].some(row => !row.hidden);
    }
    get("noVoices").hidden = rows.some(row => !row.hidden);
  }
  get("voiceSearch").oninput = filter;
  async function library() {
    try {
      const response = await fetch("/api/voices");
      if (!response.ok) throw Error();
      const {voices} = await response.json();
      for (const id of ["otherPersonal","presets"]) get(id).replaceChildren();
      for (const voice of voices.filter(v => v.id !== "bn-personal")) {
        const personal = voice.id.startsWith("bn-personal");
        const row = document.createElement("button"), avatar = document.createElement("span");
        row.className = "row";row.dataset.voice = voice.id;
        avatar.className = "avatar preset";avatar.textContent = personal ? "৬" : "";
        avatar.setAttribute("aria-hidden","true");
        const label = document.createElement("span"), detail = document.createElement("small");
        label.textContent = personal ? "Episode 6" : voice.name;
        detail.textContent = voice.detail;label.append(detail);row.append(avatar,label);
        row.onclick = () => choose(voice.id,voice.name,voice.detail);
        get(personal ? "otherPersonal" : "presets").append(row);
      }
      filter();
    } catch { get("presets").textContent = "Couldn’t load installed voices."; }
  }
  get("voicePlay").onclick = async () => {
    const version = ++audition;
    get("voicePlay").disabled = true;get("voiceMessage").textContent = "Rendering the sample…";
    try {
      const res = await fetch("/api/render",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({voice:selected,text:"আজ একটু অন্যভাবে শুরু করি।"})});
      if (!res.ok) throw Error((await res.json()).error);
      const blob = await res.blob();
      if (audition !== version) return;
      if (audioURL) URL.revokeObjectURL(audioURL);
      audioURL = URL.createObjectURL(blob);
      const audio = get("voiceAudio");
      audio.src = audioURL;audio.hidden = false;get("voiceMessage").textContent = "";
      await audio.play();
    } catch(e) { if (audition === version) get("voiceMessage").textContent = e.message; }
    finally { if (audition === version) get("voicePlay").disabled = false; }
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
  function drawExcerpt(w,h) {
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
      pen.fillStyle = audio.currentTime >= from + (end-from)*i/bins ? "#ebb49b" : "#c4e9a6";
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
    if (excerptAudio && !document.body.classList.contains("live")) { drawExcerpt(w,h);return; }
    if (!document.body.classList.contains("live")) get("elapsed").textContent = "00:00";
    const bars = Math.floor(w/4), offset = levels.length-bars;
    for (let i=0;i<bars;i++) {
      const value = levels[offset+i] || 0;
      const size = Math.max(1,Math.min(1,value)*h*.94);
      pen.fillStyle = value ? "#c4e9a6" : "#738678";
      pen.fillRect(i*4,h/2-size/2,2,size);
    }
  }
  new ResizeObserver(draw).observe(canvas);
  function stopMeter() {
    cancelAnimationFrame(frame);
    if (micContext) micContext.close().catch(()=>{});
    micContext = null;document.body.classList.remove("live");
    setExcerpt(excerptAudio);
  }
  function startMeter(stream) {
    stopMeter();levels = [];start = performance.now();document.body.classList.add("live");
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
          levels.push(Math.max(0,(20*Math.log10(Math.max(.001,rms))+60)/60));
          if (levels.length > 512) levels.shift();
        }
        get("elapsed").textContent = "00:"+String(Math.floor((now-start)/1000)).padStart(2,"0");draw();
      }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }
  window.addEventListener("pagehide",stopMeter);
  const host = window.parent !== window && window.parent.studioWorkspace;
  window.boothCanLeave = () => {
    if (document.body.classList.contains("live") || get("refRecord").disabled || get("record").disabled && !get("setup").hidden) {
      const notice = get(get("active").hidden ? "status" : "refStatus");
      notice.textContent = "Finish the microphone take before switching to the editor.";
      return false;
    }
    audition++;
    get("voicePlay").disabled = false;
    if (!get("voiceAudio").src) get("voiceMessage").textContent = "";
    return true;
  };
  window.updateVoiceTarget = () => {
    if (!host) return;
    for (const link of [get("useVoice"),document.querySelector(".editorLink")]) {
      link.firstChild.textContent = host.voiceTarget()+" ";
    }
  };
  window.updateVoiceTarget();
  if (host) {
    for (const link of [get("useVoice"),document.querySelector(".editorLink")]) {
      link.onclick = async event => {
        event.preventDefault();
        const id = link.id === "useVoice" ? selected : "bn-personal";
        if (!window.boothCanLeave()) return;
        try { await host.applyVoice(id); }
        catch(e) { get(link.id === "useVoice" ? "voiceMessage" : "refStatus").textContent = e.message; }
      };
    }
  }
  return {library,startMeter,stopMeter,setExcerpt};
})();
