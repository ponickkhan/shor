"use strict";

const ExportMenu = (() => {
  let format = "wav", working = false, message = "", historyTab = false;
  let caps = {mp3:false, clips:false};
  function filename() {
    const chapter = project.chapters?.find(c => c.id === project.activeChapter);
    const label = project.chapters?.length > 1 ? [project.title,chapter.name].filter(Boolean).join(" - ") : project.title;
    const title = (label || "").trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g,"-").slice(0,100).replace(/[. ]+$/,"");
    const tones = project.rows.some(r=>r.voice==="tone");
    const base = !title || title==="Untitled narration" ? "shor" : title;
    return base + (tones ? "-includes-demo-tones" : base==="shor" ? "-voice-over" : "");
  }
  function summary() {
    const rows = project.rows, pending = rows.filter(r=>!ready(r));
    const voices = new Map();
    for (const row of rows) voices.set(row.voice,(voices.get(row.voice)||0)+1);
    const known = rows.length && rows.every(r=>ready(r) && ClipTrim.length(r)>0);
    const frames = known ? rows.reduce((sum,r,i)=>sum+ClipTrim.length(r)+(i+1<rows.length?AudioFiles.gapAfter(r):0),0) : 0;
    const t = Math.round(frames / AudioFiles.rate);
    const duration = Math.floor(t/60) + ":" + String(t%60).padStart(2,"0");
    const chapter = project.chapters?.find(c => c.id === project.activeChapter);
    $("exportProject").textContent = [project.title || "Untitled narration",
      project.chapters?.length > 1 && chapter?.name].filter(Boolean).join(" / ");
    $("exportMeta").textContent = [rows.length+" "+(rows.length===1?"line":"lines"),known?duration:"",rows.length-pending.length+" ready"].filter(Boolean).join("  ·  ");
    $("exportVoices").replaceChildren(...Array.from(voices,([voice,count])=>{
      const line=document.createElement("div"), name=document.createElement("span"), total=document.createElement("span");
      name.textContent=voice==="tone"?"Demo tone · non-speech":voiceName(voice);
      total.textContent=count+(count===1?" line":" lines");
      line.append(name,total);return line;
    }));
    return pending;
  }
  function sync() {
    if (!$("exportPanel").matches(":popover-open")) return;
    const pending = summary(), dirtyScript = dirty();
    const unavailable = pending.some(r=>!valid(r)||!available(r.voice));
    const clips = $("fileStructure").value==="clips";
    $("fileStructure").disabled = working;
    $("clipsOption").disabled = !caps.clips;
    $("wavFormat").disabled = working;
    $("mp3Format").disabled = working || !caps.mp3;
    $("mp3Format").title = caps.mp3 ? "96 kbps mono" : "Start the local server with LAME installed to enable MP3.";
    $("wavFormat").setAttribute("aria-pressed",String(format==="wav"));
    $("mp3Format").setAttribute("aria-pressed",String(format==="mp3"));
    $("exportSpecs").textContent = (format==="wav"?"16-bit PCM":"96 kbps MP3")+" · 22.05 kHz · Mono";
    $("exportStatus").textContent = message || (dirtyScript ? "Apply your script edits to update this mix." :
      unavailable ? "A pending line needs valid text and an available voice." :
      pending.length ? pending.length+" "+(pending.length===1?"line will":"lines will")+" render locally before download." :
      clips ? "Numbered files include each line’s following break." : "Includes your trims, fades, volume and breaks.");
    const button = $("export");
    button.disabled = working || busy || (dirtyScript ? !project.draft.trim() : !project.rows.length || unavailable);
    button.textContent = working ? "Preparing…" : dirtyScript ? "Apply script edits" :
      pending.length ? "Generate & export" : "Download "+(clips?"ZIP":format.toUpperCase());
  }
  function history() {
    const list=$("exportHistory");
    list.replaceChildren();
    for(const item of project.exportHistory || []){
      const li=document.createElement("li"), name=document.createElement("strong"), detail=document.createElement("small");
      name.textContent=item.name;
      detail.textContent=new Date(item.time).toLocaleString(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})+" · "+item.count+" "+(item.count===1?"line":"lines")+" · "+item.format.toUpperCase();
      li.append(name,detail);list.append(li);
    }
    if (!list.children.length) {
      const item=document.createElement("li");item.textContent="Your downloads for this project will appear here.";list.append(item);
    }
  }
  function tab(recent) {
    historyTab=recent;
    $("recentTab").setAttribute("aria-pressed",String(recent));
    $("exportTab").setAttribute("aria-pressed",String(!recent));
    $("exportRecent").hidden=!recent;$("exportSettings").hidden=recent;
    if(recent)history();else sync();
  }
  async function download() {
    if(busy || working)return;
    if(dirty()){message=applyScript()?"":$("notice").textContent;sync();return;}
    const pending=project.rows.filter(r=>!ready(r));
    if(!project.rows.length || pending.some(r=>!valid(r)||!available(r.voice)))return;
    working=true;
    try {
      message="Rendering the remaining lines…";
      if(pending.length && !await renderTakes(pending))throw Error($("notice").textContent || "A line could not render.");
      busy=true;message="Preparing your download…";update();
      const structure=$("fileStructure").value, clips=structure==="clips";
      const name=filename()+(clips?"-lines.zip":"."+format);
      let url;
      if(!clips && format==="wav" && singleMix()) {
        url=project.download+"?download=1";
      }else{
        const mix=await AudioFiles.assemble(project.rows,clipFor);
        let blob=mix.wav;
        if(clips || format==="mp3"){
          const header=JSON.stringify({frames:mix.frames,format,structure})+"\n";
          const res=await fetch("/api/export",{method:"POST",body:new Blob([header,blob.slice(44)],{type:"application/x-shor-pcm"})});
          if(!res.ok)throw Error((await res.json()).error || "The local export failed.");
          blob=await res.blob();
        }
        url=URL.createObjectURL(blob);
      }
      const a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
      if(url.startsWith("blob:"))setTimeout(()=>URL.revokeObjectURL(url),60000);
      project.exportHistory=[{time:Date.now(),name:url.startsWith("blob:")?name:"shor-narration.wav",format,count:project.rows.length},...(project.exportHistory||[])].slice(0,12);
      save();message="Download started.";say(message);$("exportPanel").hidePopover();
    }catch(error){message=error.message;say("Export failed. "+message,true);}
    finally{busy=false;working=false;update();if(historyTab)history();}
  }
  function mount() {
    $("exportPanel").addEventListener("toggle",event=>{
      if(event.newState==="open"){if(!working)message="";tab(false);}
    });
    $("exportTab").onclick=()=>tab(false);$("recentTab").onclick=()=>tab(true);
    $("fileStructure").onchange=()=>{message="";sync();};
    for(const id of ["wav","mp3"])$(id+"Format").onclick=()=>{format=id;message="";sync();};
    $("export").onclick=download;
    if(location.protocol!=="file:")fetch("/api/export/options").then(r=>r.ok?r.json():null).then(data=>{
      if(data){caps=data;sync();}
    }).catch(()=>{});
  }
  return {mount,sync};
})();
