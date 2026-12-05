"use strict";
const $ = id => document.getElementById(id);
const sample = "ভোরের নদীতে সবার আগে শোনা যায় দাঁড়ের শব্দ।\nকাছে একটা নৌকা, একটু দূরে মানুষের কথা।\nআমরা কিছুক্ষণ চুপ করে শুনলাম।";
const demo = {id:"tone", name:"Demo tone", detail:"non-speech"};
let legacyVoices = [demo];
let voices = location.protocol === "file:" ? [demo] : [], db, rev = 0, busy = false, conflict = false, selected = "", previewURL = "", previewVersion = 0;
const requestedProject=new URL(location.href).searchParams.get("project");
const key=requestedProject ?? ProjectStore.last();
let activeLine = "", playingFull = false, renderingLine = "", loopLine = "";
let lineStarts = [], timeline = [], audibleLine = "";
let freshTake=null, batchProgress=null, waitingForPlay=null;
const queuedTakes = new Map();
const outdated=new Set();
const cues=cueNavigator($("cueList"),$("cueSearch"),$("noCues"),openFoundLine);
function openFoundLine(id) {
  if(busy || (dirty() && !applyScript()) || !project.rows.some(row=>row.id===id))return;
  $("lineFinder").hidePopover();
  view(true);setActive(id);
  document.getElementById("words-"+id)?.focus();
}
$("title").onchange=()=>{
  const title=$("title").value.trim() || "Untitled narration";
  if(title!==(project.title || "Untitled narration"))editHistory.record("project title");
  project.title=title;
  $("followScript").setAttribute("aria-pressed",String(project.followScript!==false));
  $("title").value=project.title;update();save();
};
function voiceName(id) {
  if (project.voiceSettings?.[id]?.alias) return project.voiceSettings[id].alias;
  if(id==="bn-personal-episode") return "Rafi";
  if(id==="bn-personal") return "My voice";
  return (voices.find(v=>v.id===id) || legacyVoices.find(v=>v.id===id))?.name || "Unavailable voice";
}
function takeReading(row) {
  const take = row.takes?.find(t => t.id === row.takeId);
  return take?.reading ?? row.text;
}
async function checkTakes(){
  outdated.clear();
  const download=project.download, rows=project.rows;
  const job=download?.match(/^\/api\/narrations\/([a-f0-9]{32})\/audio\.wav$/)?.[1];
  if(!job || !rows.length || !personalVoice(rows[0].voice) || !rows.every(r=>r.voice===rows[0].voice)) return;
  try {
    const review=await jobRequest("/api/narrations/review",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({job,voice:rows[0].voice,segments:rows.map(takeReading)})});
    if(project.download!==download || project.rows!==rows) return;
    if(review.replacement && !dirty() && rows.every((r,i)=>!r.clip && r.remote===download.replace(/audio\.wav$/,"segments/"+i+".wav"))) {
      await finishJob(review.replacement, rows.map(takeReading));
      say("Loaded the current narration · "+review.outdated.length+" updated takes.");
      return;
    }
    for(const index of review.outdated) if(rows[index]) outdated.add(rows[index].id);
    arranger.scheduleMeasure();
    update();
  } catch { /* The original server can still play its saved WAVs. */ }
}
$("refreshTakes").onclick=()=>{
  if(project.download) return generatePersonal(project.rows[0].voice);
  return renderTakes(project.rows.filter(r=>outdated.has(r.id)));
};
$("lineFinder").addEventListener("toggle",event=>{
  if(event.newState==="open")showPosition();else {cues.clearPlayback();cues.showPending(false);}
});
$("jumpForm").onsubmit=e=>{
  e.preventDefault();
  const r=project.rows[$("jump").valueAsNumber-1];
  if(r)openFoundLine(r.id);
};
document.addEventListener("keydown",event=>{
  if((event.metaKey || event.ctrlKey) && event.key.toLowerCase()==="k"){
    event.preventDefault();speechWorkspace.showScript();$("lineFinder").showPopover();$("cueSearch").focus();$("cueSearch").select();
  }
});
function setActive(id) {
  if(activeLine!==id){
    if(waitingForPlay && waitingForPlay.id!==id) clearPreview();
    arranger.offset=0;
    if($("player").paused){
      const span=arranger.spans.find(s=>s.row.id===id);
      if(span){
        if(playingFull && Number.isFinite($("player").duration))$("player").currentTime=span.start;
        else if(selected && selected!==id)clearPreview();
        arranger.cursor(span.start,false);
      }
    }
  }
  selectLine(id);
}
// Following the audio clock changes the editing target without seeking the player.
function selectLine(id) {
  const old = document.getElementById("line-"+activeLine);
  if(old) delete old.dataset.active;
  activeLine=id;cues.mark(id);arranger.select(id);
  studioNav.refreshTarget();
  const card=document.getElementById("line-"+id);
  if(card) card.dataset.active="true";
  refreshTransport();
}
function view(lines) {
  if(lines && dirty() && !applyScript()) return;
  $("fullPanel").hidden=lines;
  $("linePanel").hidden=!lines;
  $("lineTools").hidden=!lines;
  studioNav.refreshTarget();
  $("scriptTools").hidden=lines;
  if(lines)closeReader();
  $("fullView").setAttribute("aria-pressed",String(!lines));
  $("lineView").setAttribute("aria-pressed",String(lines));
  update();
  if($("player").getAttribute("src"))showPosition();
  if(!lines)paintDraft();
}

// Native textareas keep the OS caret, composition and undo stack. The inert
// text beneath them supplies the wrapped line height and the paragraph tint.
const draftBefore=document.createTextNode(""), draftMark=document.createElement("span"), draftAfter=document.createTextNode("");
$("draftInk").append(draftBefore,draftMark,draftAfter);
let paintedDraft, paragraphStart=-1, paragraphEnd=-1;
function paintDraft(){
  if($("fullPanel").hidden || $("sourceSheet").hidden)return;
  const field=$("source"), value=field.value;
  const caret=field.selectionDirection==="backward"?field.selectionStart:field.selectionEnd;
  if(value===paintedDraft && caret>=paragraphStart && caret<=paragraphEnd)return;
  paragraphStart=caret===0?0:value.lastIndexOf("\n",caret-1)+1;
  const end=value.indexOf("\n",caret);
  paragraphEnd=end<0?value.length:end;
  draftBefore.data=value.slice(0,paragraphStart);
  draftMark.textContent=value.slice(paragraphStart,paragraphEnd);
  draftAfter.data=value.slice(paragraphEnd);
  paintedDraft=value;
}
for(const event of ["focus","select","click","keyup","selectionchange"])$("source").addEventListener(event,paintDraft);

$("fullView").onclick=()=>view(false);
$("lineView").onclick=()=>view(true);
function row(text, voice) {
  return {id:crypto.randomUUID(), text, voice, clip:null};
}
let project = {draft:sample, applied:sample, voice:"tone", rows:[]};
let refreshClock=()=>{};
const arranger=new ClipTimeline();
function singleMix(){return project.download && project.rows.every(r=>!r.trim && !AudioFiles.hasMix(r) && (r.gapMs??150)===150);}
let continuation=false, gapTimer=0, playbackFrame=0;
let noticeTimer;
function say(message="", error=false) {
  clearTimeout(noticeTimer);
  if(message && !error)noticeTimer=setTimeout(()=>{$("notice").textContent="";},4500);
  $("notice").textContent = message;
  $("notice").className = error ? "error" : "";
}
function read() {
  return new Promise((resolve,reject) => {
    const req = db.transaction("projects").objectStore("projects").get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
let saving = Promise.resolve();
function save() {
  if (!db || conflict) return;
  // Blob copies share immutable audio bytes. IDB commits each whole edit atomically.
  const snapshot = structuredClone(project);
  $("saved").textContent = "Saving…";
  saving = saving.then(() => new Promise(resolve => {
    if (conflict) return resolve();
    const tx = db.transaction("projects","readwrite"), store = tx.objectStore("projects");
    const current = store.get(key);
    current.onsuccess = () => {
      if ((current.result?.rev || 0) !== rev) {
        conflict = true;
        tx.abort();
      } else ProjectStore.write(store,key,snapshot,rev+1);
    };
    tx.oncomplete = () => {rev++; $("saved").textContent = "Saved on this device"; resolve();};
    tx.onabort = tx.onerror = () => {
      $("saved").textContent = conflict ? "Another tab saved edits. Reload to use its version." : "Save failed · this session only";
      resolve();
    };
  })).catch(() => {$("saved").textContent = "Save failed · this session only";});
}
function addOptions(select, value) {
  select.replaceChildren();
  const legacy = legacyVoices.find(v => v.id === value && !voices.some(current => current.id === value));
  for (const v of legacy ? [...voices, legacy] : voices) {
    const name = voiceName(v.id);
    const option = new Option(name+" · "+v.detail,v.id);
    option.dataset.name = name;
    option.dataset.detail = v.detail;
    select.add(option);
  }
  if (!available(value)) select.add(new Option("Unavailable preset",value));
  select.value = value;
}
function available(id) { return voices.some(v => v.id === id) || legacyVoices.some(v => v.id === id); }
function setVoiceCatalog(catalog) {
  voices = catalog.voices;
  legacyVoices = [...(catalog.legacyVoices || []), demo];
}
const personalVoice = id => id==="bn-personal" || id==="bn-personal-episode";
const ready = r => Boolean(r.clip || r.remote);
const staleAudioLabel = "Audio out of date · Regenerate line";
const needsRegeneration = row => Boolean(row.needsRegeneration || outdated.has(row.id));
function canPlay(row) {
  if (!row || dirty()) return false;
  return ready(row) || (row.voicePending && valid(row) && available(row.voice) && !conflict &&
    (!busy || queuedTakes.has(row)));
}
function assignVoice(row, voice) {
  invalidate(row);
  row.voice = voice;
  row.voicePending = true;
}
function invalidate(r) {
  delete r.voicePending;
  delete r.takeId;
  if (ready(r)) r.needsRegeneration = true;
  if(r.clip===freshTake)freshTake=null;
  if(selected===r.id || playingFull) clearPreview();
  delete r.trim;delete r.peaks;delete r.wordTimes;arranger.failed.delete(r);
  outdated.delete(r.id);r.clip=null; delete r.frames; delete r.remote; delete project.download;
}
async function clipFor(r) {
  const original=await sourceClipFor(r);
  if(!r.trim)return original;
  const pcm=await AudioFiles.unpack(original);
  return AudioFiles.pack(pcm.subarray(ClipTrim.head(r),pcm.length-ClipTrim.tail(r)));
}
async function sourceClipFor(r) {
  if(r.clip) return r.clip;
  const response=await fetch(r.remote);
  if(!response.ok) throw Error("Saved audio unavailable. Open Full script and choose Generate script to restore it.");
  return response.blob();
}
function dirty() {return project.draft !== project.applied;}
function valid(r) {return !!r.text.trim() && Array.from(r.text).length <= 1600;}
function clearPreview() {
  waitingForPlay=null;previewVersion++;clearTimeout(gapTimer);continuation=false;
  hideWordOverlay();closeReader();loopLine="";$("player").loop=false;
  $("loopClip").setAttribute("aria-pressed","false");
  const previous=document.getElementById("line-"+audibleLine);
  if(previous) delete previous.dataset.speaking;
  const clip=arranger.nodes.get(audibleLine);if(clip)delete clip.button.dataset.speaking;
  cues.clearPlayback();timeline=[];audibleLine="";$("locate").hidden=true;
  $("player").pause(); $("player").removeAttribute("src"); $("player").load();
  if (previewURL) URL.revokeObjectURL(previewURL);
  selected = ""; playingFull = false; previewURL = ""; $("now").textContent = "Timeline"; $("monitorVoice").textContent="";
  $("duration").textContent = "0:00"; 
}
window.addEventListener("pagehide", () => { if (waitingForPlay) clearPreview(); });
async function listen(r,offset=0,sequence=false,repeat=false) {
  if(!canPlay(r))return;
  if(!sequence)setActive(r.id);
  clearPreview(); continuation=sequence;const version = previewVersion;
  if(repeat){
    loopLine=r.id;
    $("now").textContent="Looping line "+String(project.rows.indexOf(r)+1).padStart(2,"0");
    $("loopClip").setAttribute("aria-pressed","true");
  }
  try {
    if (!ready(r)) {
      waitingForPlay = r;
      $("now").textContent = "Preparing " + voiceName(r.voice) + "…";
      refreshTransport();refreshClock();
      const queued = queuedTakes.get(r);
      const success = await (queued ? queued.promise : renderTakes([r]));
      if (version !== previewVersion) return;
      waitingForPlay = null;
      if (!success || !ready(r) || !project.rows.includes(r) || dirty() || conflict) {
        clearPreview();refreshTransport();refreshClock();return;
      }
      offset = 0;
    }
    const clip = await clipFor(r);
    const pcm = await AudioFiles.unpack(clip);
    if (version !== previewVersion) return;
    previewURL = URL.createObjectURL(AudioFiles.hasMix(r)?AudioFiles.pack(AudioFiles.mixTake(pcm,r)):clip); selected = r.id;
    $("player").src = previewURL; $("player").currentTime=offset;
    $("player").loop=repeat;
    const i = project.rows.indexOf(r)+1, seconds = Math.floor(pcm.length/AudioFiles.rate);
    $("duration").textContent = Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
    if(!repeat) $("now").textContent = "Line "+String(i).padStart(2,"0")+(sequence?" onwards":" preview");
    $("monitorVoice").textContent=voiceName(r.voice)+(outdated.has(r.id)?" · earlier take":"");
    await $("player").play();
  } catch (e) {if (version===previewVersion && e.name!=="AbortError") {clearPreview();say("Preview unavailable. "+e.message,true);}}
}
function update(changedRow) {
  const tabTitle = (project.title?.trim() || "Untitled narration") + " — Shor Studio";
  if (document.title !== tabTitle) document.title = tabTitle;
  studioNav.refreshTarget();
  const readingVoice = (!$("linePanel").hidden && currentLine()?.voice) || project.voice;
  $("fixReading").hidden = location.protocol === "file:" || readingVoice === "tone" || !available(readingVoice);
  $("fixReading").disabled = busy || conflict || Boolean(project.pendingJob);
  editHistory.sync();
  chapterManager.lock(busy || conflict || Boolean(project.pendingJob));
  paintDraft();
  const rows=project.rows, n=rows.length, done=rows.filter(ready).length, pending=rows.filter(r=>!ready(r));
  $("review").hidden=!outdated.size;
  $("reviewText").textContent=outdated.size+" saved "+(outdated.size===1?"line has":"lines have")+" newer pronunciation settings.";
  $("refreshTakes").disabled=busy || dirty();
  $("source").disabled=busy; $("voice").disabled=busy;
  $("split").disabled=busy; $("undo").hidden=!dirty(); $("undo").disabled=busy;
  $("count").textContent=$("fullPanel").hidden ? n+" lines" : (project.draft.trim().match(/\S+/gu)||[]).length+" words";
  $("jump").max=String(n);
  $("lineView").disabled=busy && dirty();
  $("scriptInfo").textContent=dirty()?"Source edits waiting to be split":"Split on sentences and new lines";
  projectRail.status(n,done);
  $("pendingNumber").textContent=String(pending.length);
  const pendingAction="Render pending "+(pending.length===1?"line":"lines")+" ("+pending.length+")";
  $("renderAll").dataset.studioTip=pendingAction;
  $("renderAll").setAttribute("aria-label",pendingAction);
  $("projectVoiceName").textContent=voiceName(project.voice);
  $("renderAll").hidden=!pending.length || dirty();
  $("renderAll").disabled=busy || dirty() || !pending.length || pending.some(r=>!valid(r)||!available(r.voice));
  $("generate").disabled=busy || !project.draft.trim() || !available(project.voice);
  $("scriptFile").disabled=$("filePick").disabled=busy;
  ExportMenu.sync();
  const hint=dirty()?"Apply the script edits to play the whole script.":pending.length?(pending.some(r=>!canPlay(r))?"Render pending lines to play the whole script.":"Play with the selected voices."):!n?"Add a script to begin.":"";
  $("scopeHint").textContent=dirty()?"Unapplied edits":pending.length?pending.length+" pending":"";
  $("playAll").title=hint;
  refreshTransport();refreshClock();arranger.select(activeLine);
  if(changedRow)arranger.scheduleMeasure();
  showVoiceIdentity($("voiceButton").querySelector(".voiceSig"), project.voice);
  $("voiceName").textContent=voiceName(project.voice);
  $("voiceDetail").textContent=voices.find(voice=>voice.id===project.voice)?.detail || "";
  $("voice").title=$("voice").selectedOptions[0]?.text || "Narration voice";
  $("engineNote").textContent = !available(project.voice) ? "Voice unavailable. To install the studio narrators, run python3 studio.py --setup-voices."
    : project.voice === "tone" ? "Demo tones contain no speech."
    : project.voice === "bn-personal-episode" ? "Rafi · your private Episode 6 reference"
    : project.voice === "bn-personal" ? "Your locally enrolled voice"
    : legacyVoices.some(v => v.id === project.voice) ? "Legacy voice · saved with this project"
    : "Bengali studio narrator · generated on this device";
  const visibleRows=changedRow ? [changedRow] : rows;
  for (const r of visibleRows) {
    const card=document.getElementById("line-"+r.id), blocked=busy||dirty();
    if(!card) continue;
    const hasAudio=ready(r);
    const takeState=needsRegeneration(r) ? "stale" : hasAudio ? "ready" : "pending";
    const state=renderingLine===r.id ? "rendering" : takeState;
    const badge=card.querySelector(".speakerBadge");
    if (badge.dataset.voice!==r.voice || badge.title!==voiceName(r.voice)) {
      const name=voiceName(r.voice);
      badge.title=name;
      badge.dataset.voice=r.voice;
      badge.querySelector("span").textContent=name.match(/^.\p{Mark}*/u)?.[0] || "•";
      showVoiceIdentity(badge.querySelector("i"), r.voice);
    }
    card.dataset.ready=hasAudio;
    card.dataset.renderState=state;
    cues.sync(r,takeState);
    card.querySelector(".words").disabled=blocked;
    const gap = card.querySelector(".gapHandle");
    gap.disabled = blocked || gap.hidden;
    if(!gap.hidden) ScriptBreaks.paint(gap,r.gapMs ?? 150);
    card.querySelector(".renderTip").textContent=conversionLabel(state,r);
  }
}
function conversionLabel(state,row) {
  if(state==="rendering") return "Converting…";
  if(state==="stale") return staleAudioLabel;
  if(state==="ready") return row.voice==="tone" ? "Converted · demo tone" : "Converted";
  if(!valid(row)) return "Not converted · enter text";
  if(!available(row.voice)) return "Not converted · voice unavailable";
  return "Not converted";
}
function changeLineVoice(row,value) {
  if(!row || busy || dirty() || row.voice===value || !available(value))return;
  editHistory.record("line voice");
  clearPreview();assignVoice(row,value);

  update(row);save();
}
$("lineVoice").onchange=()=>changeLineVoice(currentLine(),$("lineVoice").value);
document.addEventListener("keydown",event=>{
  if(event.key!=="Escape")return;
  for(const mark of $("segments").querySelectorAll(".renderMark:is(:hover,:focus)")) mark.dataset.dismissed="";
});
function renderList() {
  $("segments").replaceChildren();
  arranger.rebuild();cues.rebuild(project.rows);cues.mark(activeLine);
  let offset=0;
  lineStarts=[];
  for (const [i,r] of project.rows.entries()) {
    const start=project.applied.indexOf(r.text,offset);
    lineStarts.push(start);
    if(start>=0) offset=start+r.text.length;
    const card=$("row").content.firstElementChild.cloneNode(true), input=card.querySelector(".words");
    const num=String(i+1).padStart(2,"0");
    const label=card.querySelector(".speakerBadge");
    card.id="line-"+r.id;
    if(r.id===activeLine) card.dataset.active="true";
    const selectForEdit=()=>{
      if(project.followScript!==false && (playingFull || continuation)){
        clearTimeout(gapTimer);
        continuation=false;
        $("player").pause();
      }
      setActive(r.id);
    };
    const marker=card.querySelector(".renderMark"), tip=marker.firstElementChild;
    tip.id="conversion-"+r.id;
    marker.setAttribute("aria-labelledby",tip.id);
    input.setAttribute("aria-describedby",tip.id);
    marker.onfocus=marker.onpointerleave=()=>{delete marker.dataset.dismissed;};
    marker.onclick=event=>{
      event.stopPropagation();
      delete marker.dataset.dismissed;
      marker.focus({preventScroll:true});
    };
    card.addEventListener("focusin",event=>{if(event.target!==marker)selectForEdit();});
    card.onclick=selectForEdit;
    input.setAttribute("aria-label","Line "+num);
    label.htmlFor=input.id="words-"+r.id; input.value=r.text;
    const ink=card.querySelector(".lineInk span");
    ink.textContent=r.text;
    input.onkeydown=event=>{
      if(event.isComposing || event.keyCode===229 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey ||
          input.selectionStart!==input.selectionEnd)return;
      const forward=event.key==="ArrowDown" && input.selectionEnd===input.value.length;
      const back=event.key==="ArrowUp" && input.selectionStart===0;
      if(!forward && !back)return;
      const next=project.rows[i+(forward?1:-1)];
      if(!next)return;
      event.preventDefault();
      const target=document.getElementById("words-"+next.id), pos=forward?0:target.value.length;
      target.focus();target.setSelectionRange(pos,pos);
    };
    const gap=card.querySelector(".gapHandle");
    gap.hidden=i===project.rows.length-1;
    if(!gap.hidden)ScriptBreaks.bind(gap,r,i);
    input.oninput=()=>{
      if(input.value===r.text)return;
      editHistory.record("line text",input);
      // Replace only this occurrence, preserving paragraphs and repeated lines.
      const start=lineStarts[i], end=start+r.text.length;
      const delta=input.value.length-r.text.length;
      r.text=input.value;
      ink.textContent=r.text;
      if(start<0) {
        project.applied=project.rows.map(x=>x.text).join("\n");
        let offset=0;
        lineStarts=project.rows.map(x=>{const at=offset;offset+=x.text.length+1;return at;});
      } else {
        project.applied=project.applied.slice(0,start)+r.text+project.applied.slice(end);
        for(let j=i+1;j<lineStarts.length;j++) lineStarts[j]+=delta;
      }
      project.draft=project.applied;
      invalidate(r);
      $("source").value=project.draft; say(); update(r); save();
    };
    $("segments").append(card);
  }
  update();
  arranger.scheduleMeasure();
}
async function renderTakes(rows,{regenerate=false}={}) {
  if (busy || dirty()) return;
  for (const row of rows) queuedTakes.set(row, Promise.withResolvers());
  busy=true;update();
  let r, captured=false;
  freshTake=null;
  if(rows.length>1){
    const queued=new Set(rows);
    batchProgress={done:project.rows.filter(row=>ready(row) && !queued.has(row)).length,total:project.rows.length};
  }
  try {
    for (r of rows) {
      const idx=project.rows.indexOf(r)+1;
      renderingLine=r.id;
      update(r);say("Generating line "+idx+"…");
      const settings = project.voiceSettings?.[r.voice] || {};
      const reading = spokenReading(r.text,settings.pronunciations);
      const clip=await AudioFiles.synth(reading,r.voice,regenerate,settings);
      await AudioFiles.unpack(clip);
      if(selected===r.id)clearPreview();
      if(!captured){editHistory.record("rendered takes");captured=true;}
      invalidate(r);r.clip=clip;delete r.needsRegeneration;
      generationHistory.record(r, Date.now(), settings, reading);
      if(batchProgress)batchProgress.done++;
      else freshTake=clip;
      arranger.analyse(r);renderingLine="";save();update(r);
      queuedTakes.get(r).resolve(true);
    }
    say(rows.length===1?"Take ready to listen.":rows.length+" takes rendered.");
    return true;
  } catch (e) {say("Segment "+(project.rows.indexOf(r)+1)+" could not render. "+e.message,true);}
  finally {
    for (const row of rows) {
      queuedTakes.get(row).resolve(false);
      queuedTakes.delete(row);
    }
    batchProgress=null;renderingLine="";busy=false;update();
  }
}
$("source").oninput=()=>{if(project.draft===$("source").value)return;editHistory.record("script text",$("source"));if($("player").getAttribute("src"))clearPreview();project.draft=$("source").value;say();update();save();};
$("undo").onclick=()=>{editHistory.record("discarded draft");project.draft=project.applied;$("source").value=project.draft;say();update();save();};
function applyScript() {
  const parts=splitScript(project.draft);
  if(!parts.length || parts.length>2000 || parts.some(t=>Array.from(t).length>1600))
    {say("Use up to 2,000 sentences of 1,600 characters each. Add line breaks to long passages.",true);return false;}
  if(dirty()) editHistory.record("script split");
  const pool=new Map();
  for(const r of project.rows) {if(!pool.has(r.text))pool.set(r.text,[]);pool.get(r.text).push(r);}
  const previous = project.rows;
  const matches = parts.map(text => pool.get(text)?.shift());
  const retained = new Set(matches);
  project.rows = parts.map((text, index) => {
    if (matches[index]) return matches[index];
    const next = row(text, project.voice);
    const old = previous[index];
    if (previous.length === parts.length && !retained.has(old) && (ready(old) || needsRegeneration(old))) {
      next.needsRegeneration = true;
      next.takes = old.takes;
    }
    return next;
  });
  if(dirty() && playingFull || selected && !project.rows.some(r=>r.id===selected))clearPreview();
  if(!project.rows.some(r=>r.id===activeLine)) activeLine=project.rows[0]?.id || "";
  if(dirty()) delete project.download;
  const kept=new Set(project.rows.map(r=>r.id));
  for(const id of outdated) if(!kept.has(id)) outdated.delete(id);
  project.applied=project.draft;renderList();save();say("Segments updated in script order.");return true;
}
$("split").onclick=()=>{if(applyScript()) view(true);};
$("voice").onchange=()=>{
  const previous = project.voice, voice = $("voice").value;
  if (voice === previous || busy || conflict) return;
  editHistory.record("script voice");
  clearPreview();
  project.voice = voice;
  for (const row of project.rows) if (row.voice === previous) assignVoice(row, voice);
  update();save();
  say("Script voice changed. Press Play to hear it.");
};
$("renderAll").onclick=()=>renderTakes(project.rows.filter(r=>!ready(r)));
$("filePick").onclick=()=>$("scriptFile").click();
async function importScript(file) {
  if (busy || !file) return;
  const chapter = project.activeChapter;
  try {
    if(!/\.txt$/i.test(file.name) || file.size>400000) throw Error("Choose a UTF-8 .txt file with up to 100,000 characters.");
    const content=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
    if(!content.trim() || content.includes("\0") || content.length>100000) throw Error("Use a non-empty text file up to 100,000 characters.");
    if(busy || project.activeChapter !== chapter) return;
    view(false); $("source").value=content; $("source").oninput(); say("Script loaded. Choose Generate script.");
  } catch(e) {say(e.message,true);}
}
$("scriptFile").onchange=async e=>{await importScript(e.target.files[0]);e.target.value="";};
const dropArea=document.querySelector(".paper");
dropArea.ondragover=e=>{if(e.dataTransfer.types.includes("Files")) e.preventDefault();};
dropArea.ondrop=e=>{
  if(!e.dataTransfer.files.length) return;
  e.preventDefault();
  if(e.dataTransfer.files.length!==1) return say("Drop one .txt file at a time.",true);
  importScript(e.dataTransfer.files[0]);
};
async function jobRequest(url, options) {
  const response=await fetch(url,options);
  const json=await response.json();
  if(!response.ok) throw Error(json.error||"The local service could not complete the request.");
  return json;
}
async function retainProjectAudio(){
  const rows = project.chapters?.flatMap(chapter => (chapter.content || project).rows) || project.rows;
  const jobs=new Set(rows.map(r=>r.remote?.match(/^\/api\/narrations\/[a-f0-9]{32}(?=\/segments\/)/)?.[0]).filter(Boolean));
  if(!jobs.size)return true;
  try{
    for(const url of jobs) await jobRequest(url+"/keep",{method:"POST",headers:{"X-Shor-Local":"1"}});
    return true;
  }catch{return false;}
}
async function finishJob(job, readings = project.pendingJob?.readings) {
  while(job.status==="queued" || job.status==="rendering") {
    batchProgress={done:job.done,total:job.total};
    arranger.select(activeLine);
    $("ready").textContent=job.done+" of "+job.total+" lines ready";
    projectRail.progress(job.done,job.total);
    say("Generating on this device. You can reopen this page while it runs.");
    await new Promise(resolve=>setTimeout(resolve,1100));
    job=await jobRequest(job.status_url);
  }
  delete project.pendingJob;
  if(job.status!=="completed") throw Error(job.error||"Generation stopped.");
  if(job.total!==project.rows.length) throw Error("Script changed during generation.");
  editHistory.record("narration");
  clearPreview();outdated.clear();
  const renderedVoice=job.voice || project.pendingVoice || project.voice;
  delete project.pendingVoice;
  const completedAt = Date.now();
  project.rows.forEach((r,i)=>{
    const remote = job.status_url+"/segments/"+i+".wav";
    const reused = r.remote === remote && r.takeId;
    delete r.needsRegeneration;delete r.peaks;delete r.wordTimes;arranger.failed.delete(r);
    r.clip=null;r.voice=renderedVoice;r.remote=remote;r.frames=job.frames?.[i];
    if(r.trim && (!r.frames || ClipTrim.length(r)<1))delete r.trim;
    if (!reused) generationHistory.record(r, completedAt, job, readings?.[i]);
  });
  project.download=job.download_url;save();
  renderList();view(true);
  if(await retainProjectAudio())say("Narration ready. Play it here or export the WAV.");
  else say("Narration ready. Could not retain the local job for this project. Export a WAV to keep it.",true);
}
$("generate").onclick=async()=>{
  if(busy || !applyScript()) return;
  view(true);
  if(!personalVoice(project.voice)){
    if(project.rows.some(r=>r.voice!==project.voice))editHistory.record("line voices");
    for(const r of project.rows) if(r.voice!==project.voice){invalidate(r);r.voice=project.voice;}
    renderList();save();
    const settings = project.voiceSettings?.[project.voice];
    const pending = project.rows.filter(r => {
      const take = r.takes?.find(t=>t.id===r.takeId);
      return !ready(r) || (take?.reading ?? r.text) !== spokenReading(r.text,settings?.pronunciations) || (take?.speed ?? 1) !== (settings?.speed ?? 1) || (take?.volume ?? 1) !== (settings?.volume ?? 1);
    });
    if(pending.length) await renderTakes(pending);
    else say("Narration ready.");
    return;
  }
  await generatePersonal(project.voice);
};
async function generatePersonal(voiceId) {
  if(busy || dirty()) return;
  busy=true;update();
  try {
    const settings = project.voiceSettings?.[voiceId] || {};
    const readings = project.rows.map(row => spokenReading(row.text,settings.pronunciations));
    const corrected = readings.some((text,i)=>text !== project.rows[i].text) ? readings : undefined;
    const job=await jobRequest("/api/narrations",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({script:project.applied,voice:voiceId,speed:settings.speed,volume:settings.volume,readings:corrected})});
    project.pendingVoice=voiceId;project.pendingJob={...job,readings:corrected};save();await finishJob(job);
  } catch(e){say(e.message,true);save();}
  finally{batchProgress=null;busy=false;update();}
}
$("playAll").onclick=()=>{
  if(waitingForPlay && continuation){clearPreview();refreshTransport();refreshClock();return;}
  playFrom(project.rows[0],0,true);
};
$("loopClip").onclick=()=>{
  if(loopLine){clearPreview();refreshTransport();return;}
  const row=currentLine();
  if(canPlay(row)) listen(row,0,false,true);
};
async function playFrom(row,offset=0,forceFull=false){
  if(!canPlay(row))return;
  if(project.rows.some(r=>!ready(r)) || (!forceFull && !playingFull && !singleMix()))return listen(row,offset,true);
  const existing=playingFull && timeline.length && Number.isFinite($("player").duration);
  try{
    if(!existing){
      clearPreview();playingFull=true;const version=previewVersion;
      if(singleMix())$("player").src=project.download;
      else{
        const merged=await AudioFiles.join(await Promise.all(project.rows.map(clipFor)),project.rows);
        if(version!==previewVersion)return;
        previewURL=URL.createObjectURL(merged);$("player").src=previewURL;
      }
      await buildTimeline(version);
      if(version!==previewVersion)return;
    }
    const span=timeline.find(s=>s.id===row.id);
    if(!span && row!==project.rows[0]) throw Error("The clip duration is unavailable. Preview this line to retry.");
    $("player").currentTime=(span?.start||0)/AudioFiles.rate+offset;
    $("now").textContent="Full script";
    const used=new Set(project.rows.map(r=>r.voice));
    $("monitorVoice").textContent=used.size===1?voiceName(project.rows[0].voice):"Mixed voices";
    await $("player").play();
  }catch(e){if(e.name!=="AbortError")say("Timeline playback unavailable. "+e.message,true);}
}
async function buildTimeline(version) {
  const spans=[];
  let total=0, migrated=false;
  for(const r of project.rows) {
    let frames=r.clip ? (r.clip.size-44)/2 : r.frames;
    if(!frames && r.remote) {
      // Older saved jobs lack a timing manifest. Read one byte, never a whole take.
      const response=await fetch(r.remote,{headers:{Range:"bytes=0-0"}});
      const size=Number(response.headers.get("Content-Range")?.split("/")[1]);
      await response.body?.cancel();
      if(version!==previewVersion || response.status!==206) return;
      frames=(size-44)/2;
      if(Number.isSafeInteger(frames) && frames>0) {r.frames=frames;migrated=true;}
    }
    if(!Number.isSafeInteger(frames) || frames<=0) return;
    spans.push({id:r.id,row:r,start:total});total+=ClipTrim.length(r,frames)+AudioFiles.gapAfter(r);
  }
  if(version!==previewVersion || !spans.length) return;
  if(migrated) save();
  timeline=spans;arranger.measure();
  
  showPosition();
}
let overlay=null,overlayRow=null,overlayWord=-1;
function hideWordOverlay(){
  if(overlay){overlay.hidden=true;overlay.parentElement.classList.remove("following");}
  overlay=null;overlayRow=null;overlayWord=-1;
}
function followWord(row,index){
  if(row!==overlayRow || !overlay?.isConnected){
    hideWordOverlay();
    const card=document.getElementById("line-"+row.id);
    if(!card)return;
    overlay=card.querySelector(".wordOverlay");overlayRow=row;
    overlay.replaceChildren(...wordNodes(row.text));
    overlay.hidden=false;overlay.parentElement.classList.add("following");
  }
  if(index!==overlayWord){
    overlay.children[overlayWord]?.classList.remove("lit");
    overlay.children[index]?.classList.add("lit");overlayWord=index;
    if(!$("linePanel").hidden)scrollToWord(overlay.children[index]);
  }
}
// Use the same audio clock and word index in both script views.
const readerLines=new Map();
let readerScript=null, readerRow=null, readerIndex=-1;
function closeReader(){
  $("scriptReader").hidden=true;$("sourceSheet").hidden=false;$("editSource").hidden=true;
}
function renderReader(row,index){
  const reader=$("scriptReader");
  if(readerScript!==project.applied || !readerLines.has(row.id)){
    const doc=document.createDocumentFragment();
    readerLines.clear();readerRow=null;readerIndex=-1;
    let end=0;
    project.rows.forEach((r,i)=>{
      const at=lineStarts[i];
      if(at<end)return;
      doc.append(project.applied.slice(end,at));
      const line=document.createElement("span");
      line.className="readerLine";line.dataset.id=r.id;line.textContent=r.text;
      readerLines.set(r.id,line);doc.append(line);end=at+r.text.length;
    });
    doc.append(project.applied.slice(end));reader.replaceChildren(doc);
    readerScript=project.applied;
  }
  const line=readerLines.get(row.id);if(!line)return;
  const opened=reader.hidden;
  reader.hidden=false;$("sourceSheet").hidden=true;$("editSource").hidden=false;
  if(readerRow!==row){
    if(readerRow){const old=readerLines.get(readerRow.id);if(old){old.textContent=readerRow.text;old.classList.remove("current");}}
    readerRow=row;readerIndex=-1;line.classList.add("current");
    line.replaceChildren(...wordNodes(row.text));
  }
  if(index!==readerIndex || opened){
    line.children[readerIndex]?.classList.remove("lit");line.children[index]?.classList.add("lit");
    readerIndex=index;scrollToWord(line.children[index]);
  }
}
function wordNodes(text){
  return (text.match(/\S+|\s+/gu)||[]).map(part=>{
    if(!part.trim())return document.createTextNode(part);
    const word=document.createElement("span");word.textContent=part;return word;
  });
}
function followingPlayback() {
  if(project.followScript===false || busy)return false;
  // Keep the target stable while writing, picking a voice or adjusting a clip.
  return !document.activeElement?.closest(".take, #clipDesk input, #lineVoiceButton, #lineVoiceMenu, #trimPanel, #breakEditor");
}
function scrollToWord(word){
  if(!word || $("player").paused || !followingPlayback())return;
  const paper=document.querySelector(".paper"), bounds=paper.getBoundingClientRect();
  const y=word.getBoundingClientRect(),top=bounds.top+document.querySelector(".paperbar").offsetHeight+8;
  if(y.top<top || y.bottom>bounds.bottom-12)paper.scrollTop+=y.top-top-(bounds.bottom-top)*.30;
}
function editTranscriptAt(start,end=start){
  clearPreview();
  const field=$("source");
  field.focus({preventScroll:true});field.setSelectionRange(start,end);paintDraft();
  // Return to the same passage even in a long script.
  const paper=document.querySelector(".paper"), bounds=paper.getBoundingClientRect();
  let marker=draftMark.getBoundingClientRect();
  if(draftMark.firstChild){
    const range=document.createRange();
    const offset=Math.max(0,Math.min(start-paragraphStart,draftMark.textContent.length));
    range.setStart(draftMark.firstChild,offset);range.collapse(true);
    marker=range.getClientRects()[0] || marker;
  }
  const top=bounds.top+document.querySelector(".paperbar").offsetHeight+12;
  if(marker.bottom<top || marker.top>bounds.bottom)paper.scrollTop+=marker.top-top;
}
$("editSource").onclick=()=>{
  const start=lineStarts[project.rows.indexOf(readerRow)]??0;
  const match=readerRow && Array.from(readerRow.text.matchAll(/\S+/gu))[readerIndex];
  editTranscriptAt(Math.max(0,start)+(match?.index||0));
};
$("scriptReader").ondblclick=event=>{
  const line=event.target.closest(".readerLine"), selection=window.getSelection();
  if(!line || !selection.rangeCount)return;
  const range=selection.getRangeAt(0);
  if(!line.contains(range.commonAncestorContainer))return;
  const i=project.rows.findIndex(r=>r.id===line.dataset.id);
  if(i<0 || lineStarts[i]<0)return;
  const prefix=document.createRange();prefix.selectNodeContents(line);prefix.setEnd(range.startContainer,range.startOffset);
  const start=lineStarts[i]+prefix.toString().length;
  editTranscriptAt(start,start+range.toString().length);
};
function showPosition(){
  const player=$("player");
  if(!player.getAttribute("src"))return;
  let row,local=player.currentTime,start=0,index;
  if(playingFull && timeline.length){
    const frame=local*AudioFiles.rate;
    let l=0,h=timeline.length;
    while(l+1<h){const m=(l+h)>>1;if(timeline[m].start<=frame)l=m;else h=m;}
    index=l;row=timeline[l].row;start=timeline[l].start/AudioFiles.rate;local-=start;
  }else if(selected){
    const node=arranger.nodes.get(selected);
    row=node?.row;
    if(row)start=arranger.spans[node.index]?.start||0;
  }
  if(!row)return;
  if((playingFull || continuation) && activeLine!==row.id && followingPlayback())selectLine(row.id);
  arranger.lastLocal=local;
  arranger.cursor(start+local,!player.paused);
  const word=arranger.words(row,local);
  if($("lineFinder").matches(":popover-open"))cues.play(row,word,project.followScript!==false);
  if($("fullPanel").hidden)followWord(row,word);
  else if(!dirty())renderReader(row,word);
  if(!player.paused && Date.now()>(arranger.retryAfter||0))arranger.queueAlignment(row);
  if(audibleLine===row.id)return;
  const old=document.getElementById("line-"+audibleLine);
  if(old)delete old.dataset.speaking;
  const oldClip=arranger.nodes.get(audibleLine);
  if(oldClip)delete oldClip.button.dataset.speaking;
  const playingClip=arranger.nodes.get(row.id);
  if(playingClip)playingClip.button.dataset.speaking="true";
  audibleLine=row.id;
  const card=document.getElementById("line-"+row.id);
  if(card){
    card.dataset.speaking="true";

  }
  if(playingFull){$("locate").hidden=false;$("locate").textContent="Show line "+String(index+1).padStart(2,"0");}
}
function tick(){showPosition();if(!$("player").paused)playbackFrame=requestAnimationFrame(tick);}
$("player").addEventListener("play",()=>{
  if((playingFull || continuation) && project.followScript!==false && document.activeElement.matches(".words")){
    $("toggle").focus({preventScroll:true});
  }
  cancelAnimationFrame(playbackFrame);tick();
});
$("player").addEventListener("timeupdate",showPosition);
$("player").addEventListener("ended",()=>{
  if(!continuation || !selected)return;
  const node=arranger.nodes.get(selected),next=project.rows[(node?.index??-2)+1];
  if(!canPlay(next))return;
  gapTimer=setTimeout(()=>listen(next,0,true),AudioFiles.gapAfter(node.row)/AudioFiles.rate*1000/$("player").playbackRate);
});
$("locate").onclick=()=>{
  if(!audibleLine || dirty()) return;
  view(true);selectLine(audibleLine);
  document.getElementById("words-"+audibleLine)?.focus();
};
function currentLine() {
  return project.rows.find(r=>r.id===activeLine);
}
function refreshTransport() {
  const index = project.rows.findIndex(r=>r.id===activeLine);
  const usable = i => canPlay(project.rows[i]);
  const waitingForScript = Boolean(waitingForPlay && continuation);
  $("playAll").disabled = !waitingForScript && (!project.rows.length || dirty() || !project.rows.every(canPlay));
  $("playAll").setAttribute("aria-busy", String(waitingForScript));
  const fullAction = waitingForScript ? "Cancel playback when ready" : playingFull ? "Restart full script" : "Play full script";
  $("playAll").setAttribute("aria-label",fullAction);
  $("playAll").dataset.tip = waitingForScript ? fullAction : $("playAll").title || fullAction;
  $("playAll").classList.toggle("isFull",playingFull);
  $("loopClip").disabled=!loopLine && (busy || !usable(index));
  $("loopClip").dataset.tip=loopLine?"Stop looping this line":"Loop selected line";
  const line = project.rows[index];
  const waiting = waitingForPlay && waitingForPlay === line;
  $("auditionTake").disabled=$("lineListen").disabled=!usable(index) || (busy && !queuedTakes.has(line));
  for (const button of [$("auditionTake"), $("lineListen")]) button.setAttribute("aria-busy", String(Boolean(waiting)));
  const listening=!$("player").paused && selected===activeLine && !playingFull;
  const newTake=!busy && usable(index) && freshTake && project.rows[index].clip===freshTake;
  const listenLabel=waiting?"Cancel playback when ready":listening?"Pause selected line":newTake?"Play new take":"Listen to selected line";
  $("lineListen").toggleAttribute("data-fresh",Boolean(newTake && !listening));
  $("lineListen").setAttribute("aria-label",listenLabel);
  $("lineListen").dataset.listening=String(listening);
  $("auditionTake").dataset.listening=String(listening);
  $("auditionTake").setAttribute("aria-label",listenLabel);
  $("previous").disabled=!usable(index-1);
  $("next").disabled=!usable(index+1);
  $("toggle").disabled=!waitingForPlay && !$("player").getAttribute("src") && !usable(index) && $("playAll").disabled;
}
$("auditionTake").onclick=$("lineListen").onclick=()=>{
  const player=$("player"), line=currentLine();
  if(waitingForPlay === line && line){clearPreview();refreshTransport();refreshClock();return;}
  if(!canPlay(line) || (busy && !queuedTakes.has(line)))return;
  if(selected===line.id && !playingFull && !player.paused)player.pause();
  else {if(line.clip===freshTake)freshTake=null;listen(line);refreshTransport();}
};
for(const event of ["play","pause","ended","emptied"])$("player").addEventListener(event,refreshTransport);
function stepLine(delta) {
  const index=project.rows.findIndex(r=>r.id===activeLine);
  const r=project.rows[index+delta];
  if(!canPlay(r)) return;
  view(true);
  document.getElementById("line-"+r.id).scrollIntoView({block:"nearest"});
  listen(r);
}
refreshClock=mountTransport({player:$("player"), toggle:$("toggle"), previous:$("previous"), next:$("next"),
  replayEnded:()=>{if(selected && !$("playAll").disabled){$("playAll").click();return true;}return false;},
  waiting:()=>Boolean(waitingForPlay),
  start:()=>{if(waitingForPlay){clearPreview();refreshTransport();refreshClock();return;}const r=currentLine(); if(canPlay(r)) playFrom(r,arranger.offset); else $("playAll").click();},
  idlePosition:()=>({duration:arranger.total||0,time:arranger.position||0,blocked:busy||dirty()}),
  projectSpans:loaded=>(!loaded || playingFull) ? arranger.spans : null,
  intervalAt:time=>arranger.spanAt(time),
  cueAt:t=>{
    const span=arranger.spanAt(t);
    if(span)arranger.choose(span.row,Math.max(0,Math.min(t-span.start,span.seconds-.001)));
  },
  step:stepLine});
document.addEventListener("keydown",e=>{
  if(e.isComposing || e.repeat) return;
  if((e.metaKey || e.ctrlKey) && e.key==="Enter") {
    e.preventDefault();
    if($("linePanel").hidden) $("generate").click();
    else $("renderClip").click();
  } else if(e.key.toLowerCase()==="s" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey &&
      !e.target.closest("input,textarea,select,[contenteditable],[popover]:popover-open")) {
    if(!$("timelineSplit").disabled){e.preventDefault();$("timelineSplit").click();}
  } else if(e.code==="Space" && !e.target.closest("textarea,input,select,button,a,[contenteditable]")) {
    e.preventDefault(); $("toggle").click();
  }
});
async function loadVoices() {
  if(location.protocol==="file:")return;
  try {
    const response=await fetch("/api/voices",{signal:AbortSignal.timeout(8000)});
    if(response.ok)setVoiceCatalog(await response.json());
  }catch{ /* Saved projects can still open while the local speech server is offline. */ }
}
async function init() {
  window.shorOpening?.start();window.shorOpening?.stage("Opening your saved script");
  busy=true;update();
  const voiceRequest=loadVoices();
  let previous;
  try {
    db=await ProjectStore.connect();
    previous=ProjectStore.valid(key) ? await read() : null;
    if(!previous && key!=="current"){
      location.replace("projects.html");return;
    }
    ProjectStore.remember(key);
    if(!requestedProject && location.protocol!=="file:"){const url=new URL(location.href);url.searchParams.set("project",key);history.replaceState(null,"",url);}
    $("saved").textContent="Saved on this device";
  }catch{db=null;$("saved").textContent="Storage unavailable · this session only";}

  if(previous){
    rev=previous.rev;project=previous.project;
    for (const line of project.rows) if (ready(line) && !line.takeId) generationHistory.record(line, null);
    $("title").value=project.title || "Untitled narration";
    $("source").value=project.draft;
    if(project.voice){
      activeLine=project.rows[0]?.id || "";
      renderList();view(!dirty() && project.rows.some(ready));
    }else paintDraft();
    window.shorOpening?.scriptReady();
  }
  window.shorOpening?.stage("Finding local voices");
  await voiceRequest;
  const defaultVoice=voices.find(v=>!personalVoice(v.id))?.id || voices[0]?.id || "bn-nira";
  if(!previous){
    project.voice=defaultVoice;project.rows=splitScript(sample).map(t=>row(t,defaultVoice));save();
  }else if(!project.voice)project.voice=defaultVoice;
  $("followScript").setAttribute("aria-pressed",String(project.followScript!==false));
  arranger.setTrackHeight(!!project.compactTrack);
  $("title").value=project.title || "Untitled narration";
  $("projectsLink").href="projects.html";
  $("seriesPath").hidden=!project.series;
  $("projectSeries").textContent=project.series || "";
  if(project.series)$("projectSeries").href=$("projectsLink").getAttribute("href")+"?series="+encodeURIComponent(project.series);
  addOptions($("lineVoice"),project.voice);addOptions($("voice"),project.voice);$("source").value=project.draft;
  activeLine=project.rows[0]?.id || "";
  window.shorOpening?.stage("Preparing the timeline");
  if(!previous || !$("segments").childElementCount)renderList();
  view(!dirty() && project.rows.some(ready));
  window.shorOpening?.scriptReady();
  chapterManager.openProject();
  studioNav.ready();
  if(location.protocol!=="file:") fetch("/api/personal/status").then(async r=>{
    if(r.ok){const status=await r.json();arranger.alignmentAvailable=status.enrolled && status.ready;$("alignWords").hidden=!arranger.alignmentAvailable;}
  }).catch(()=>{});
  if(project.pendingJob){
    window.shorOpening?.finish();
    try{await finishJob(await jobRequest(project.pendingJob.status_url));}
    catch(e){say(e.message,true);if(!project.pendingJob || e.message.includes("expired")){delete project.pendingJob;save();}}
  } else if(project.download){
    window.shorOpening?.stage("Checking saved takes");
    try {await jobRequest(project.download.replace(/\/audio\.wav$/,""));await checkTakes();}
    catch(e){say("Saved audio is unavailable. Open the enrolled browser or regenerate the script.",true);}
  }
  if(!await retainProjectAudio())say("Could not retain one or more saved takes. Check the local personal server.",true);
  batchProgress=null;busy=false;update();window.shorOpening?.finish();
  const url = new URL(location.href), pick = url.searchParams.get("voice");
  if (pick && available(pick) && !project.pendingJob) {
    $("voice").value=pick;$("voice").onchange();view(false);
    url.searchParams.delete("voice");window.history.replaceState(null,"",url);
  }
}
async function goToProjects(event){
  const destination=event.currentTarget.getAttribute("href");
  if(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)return;
  event.preventDefault();
  if(busy){say("Finish the current operation before switching projects.",true);return;}
  if(!$("voiceWorkspace").hidden && document.querySelector('iframe[name="voice-booth"]')?.contentWindow.boothCanLeave?.()===false)return;
  await saving;
  if(!db || conflict || $("saved").textContent.includes("failed")){
    say("Your edits could not be saved. Keep this tab open.",true);return;
  }
  location.assign(destination);
}
for(const id of ["projectsLink","projectSeries"]) $(id).onclick=goToProjects;
ExportMenu.mount();
ScriptBreaks.mount();
init().catch(e=>{window.shorOpening?.fail("Could not open this project. "+e.message);say(e.message,true);});