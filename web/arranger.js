"use strict";

function timelineStamp(time) {
  const cs=Math.floor(time*100);
  return Math.floor(cs/6000)+":"+String(Math.floor(cs/100)%60).padStart(2,"0")+"."+String(cs%100).padStart(2,"0");
}

class ClipTimeline {
  constructor() {
    this.scan=0;this.scale=64;
    this.offset=0;
    this.nodes=new Map();
    this.spans=[];
    this.watching=new IntersectionObserver(entries=>{
      for(const entry of entries) if(entry.isIntersecting) {
        const row=this.nodes.get(entry.target.dataset.id)?.row;
        if(row) this.analyse(row);
      }
    },{root:$("stripView"),rootMargin:"180px"});
    this.working=new Map();this.waveQueue=new Set();
    document.addEventListener("shor-theme-change",()=>this.ruler());
    $("stripView").onscroll=()=>{this.hideHint();this.ruler();};
    new ResizeObserver(()=>this.fitted?this.measure():this.ruler()).observe($("ruler"));
    const ruler=$("ruler");
    const moveCursor=e=>{
      const x=e.clientX-ruler.getBoundingClientRect().left+$("stripView").scrollLeft;
      const t=Math.max(0,Math.min(this.total,x/this.scale)), span=this.spanAt(t);
      const offset=Math.max(0,Math.min(span.seconds-.001,t-span.start));
      this.cursor(span.start+offset,false);this.words(span.row,offset);
      return {row:span.row,offset};
    };
    ruler.onpointerdown=e=>{
      if(e.button!==0 || !this.spans.length || busy || dirty())return;
      e.preventDefault();this.hideHint();ruler.setPointerCapture(e.pointerId);
      this.scrubPlaying=!$("player").paused;$("player").pause();moveCursor(e);
    };
    ruler.onpointermove=e=>{
      if(ruler.hasPointerCapture(e.pointerId)){moveCursor(e);return;}
      const x=e.clientX-ruler.getBoundingClientRect().left;
      const time=(x+$("stripView").scrollLeft)/this.scale;
      if(e.pointerType==="touch" || e.buttons || busy || dirty() || !this.total || time>this.total){
        this.hideHint();return;
      }
      this.showHint(x,timelineStamp(time));
    };
    ruler.onpointerleave=()=>this.hideHint();
    ruler.onpointerup=e=>{
      if(!ruler.hasPointerCapture(e.pointerId))return;
      const {row,offset}=moveCursor(e);ruler.releasePointerCapture(e.pointerId);
      this.choose(row,offset);
      if(this.scrubPlaying && ready(row)){
        if(playingFull)$("player").play().catch(e=>say(e.message,true));
        else playFrom(row,offset);
      }
      this.scrubPlaying=false;
    };
    ruler.onpointercancel=()=>{this.scrubPlaying=false;showPosition();};
    ClipTrim.mount();
    $("fitTrack").onclick=()=>{
      const view=$("stripView");
      if(this.fitted){
        const {scale,scrollLeft}=this.beforeFit;
        this.fitted=false;
        this.scale=scale;
        this.measure();
        view.scrollLeft=scrollLeft;
      }else{
        this.beforeFit={scale:this.scale,scrollLeft:view.scrollLeft};
        this.fitted=true;
        this.measure();
        view.scrollLeft=0;
      }
      this.ruler();
    };
    $("compactLane").onclick=()=>{
      project.compactTrack=!project.compactTrack;
      this.setTrackHeight(project.compactTrack);
      save();
    };
    $("zoomIn").onclick=()=>this.zoom(1.6);
    $("zoomOut").onclick=()=>this.zoom(1/1.6);
    $("moveLeft").onclick=()=>this.move(activeLine,project.rows.indexOf(currentLine())-1);
    $("moveRight").onclick=()=>this.move(activeLine,project.rows.indexOf(currentLine())+1);
    this.mixControls = document.querySelectorAll("input[data-mix]");
    $("muteLine").onclick = () => this.adjust("muted", !currentLine()?.muted);
    for (const input of this.mixControls) {
      const field = $(input.id + "Value");
      field.onchange = () => {
        if(field.value === "" || !field.validity.valid){this.labelMix(input);return;}
        const scale = input.dataset.mix === "gainDb" ? 1 : 1000;
        input.value = Math.round(field.valueAsNumber * scale);
        this.labelMix(input);this.adjust(input.dataset.mix,Number(input.value));
      };
      field.onkeydown = event => {if(event.key === "Enter")field.blur();};
      input.oninput = () => this.labelMix(input);
      input.onchange = () => this.adjust(input.dataset.mix, Number(input.value));
    }
    $("zoomSlider").oninput = () => {
      const low = this.minimumScale();
      const scale = low * (256 / low) ** (Number($("zoomSlider").value) / 100);
      this.zoom(scale / this.scale);
    };
    $("editClip").onclick=()=>{view(true);document.getElementById("words-"+activeLine)?.focus();};
    $("renderClip").onclick=()=>{const r=currentLine();if(r)renderTakes([r],{regenerate:ready(r)});};
    $("splitClip").onclick=$("timelineSplit").onclick=()=>this.split();
    $("followScript").onclick=()=>{
      const enabled=$("followScript").getAttribute("aria-pressed")!=="true";
      $("followScript").setAttribute("aria-pressed",String(enabled));
      project.followScript=enabled;save();showPosition();
      if(enabled && audibleLine)document.getElementById("line-"+audibleLine)?.scrollIntoView({block:"nearest"});
    };
    $("alignWords").onclick=()=>this.alignScript();
    this.aligning=false;this.alignmentAvailable=false;this.failed=new WeakSet();
  }
  seconds(row) {
    if(ClipTrim.frames(row))return ClipTrim.length(row)/AudioFiles.rate;
    return Math.max(.9,row.text.trim().split(/\s+/u).length*.35);
  }
  rebuild(){
    this.watching.disconnect();this.nodes.clear();this.waveQueue.clear();
    const frag=document.createDocumentFragment();
    for(const [i,row] of project.rows.entries()){
      const button=document.createElement("button");button.type="button";button.className="slice";button.draggable=true;button.dataset.id=row.id;
      const unit=document.createElement("div");unit.className="clipUnit";
      const label=document.createElement("span"), words=document.createElement("span");
      label.className="sliceLabel";words.textContent=row.text;label.append(words);
      const wave=document.createElementNS("http://www.w3.org/2000/svg","svg");
      wave.classList.add("clipWave");wave.setAttribute("aria-hidden","true");
      wave.setAttribute("preserveAspectRatio","none");
      wave.append(document.createElementNS(wave.namespaceURI,"path"));
      button.append(label,wave);ClipTrim.handles(button,row);unit.append(button);
      let join=null;
      if(i+1<project.rows.length){
        join=document.createElement("button");
        join.type="button";join.className="timelineJoin";
        join.setAttribute("aria-haspopup","dialog");
        join.setAttribute("aria-controls","breakEditor");
        join.setAttribute("aria-expanded","false");
        join.onclick=()=>{if(!busy && !dirty())ScriptBreaks.edit(row,join);};
        unit.append(join);
      }
      frag.append(unit);
      this.nodes.set(row.id,{row,index:i,button,words,wave,join});
      button.onclick=e=>{
        const box=button.getBoundingClientRect();
        const fraction=e.detail ? Math.max(0,Math.min(.995,(e.clientX-box.left)/box.width)) : 0;
        this.choose(row,fraction*this.seconds(row));
      };
      button.ondblclick=()=>$("editClip").click();
      button.ondragstart=e=>{if(busy||dirty()){e.preventDefault();return;} this.dragged=row.id;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",row.id);};
      button.ondragover=e=>{if(this.dragged){e.preventDefault();button.classList.add("dropHere");}};
      button.ondragleave=()=>button.classList.remove("dropHere");
      button.ondragend=()=>{this.dragged=null;};
      button.ondrop=e=>{if(!this.dragged)return;e.preventDefault();const id=this.dragged;this.dragged=null;button.classList.remove("dropHere");this.move(id,i);};
      this.watching.observe(button);
    }
    $("strip").replaceChildren(frag);this.measure();this.select(activeLine);
    this.hydrateFrames(++this.scan);
  }
  async hydrateFrames(scan) {
    const pending=project.rows.filter(r=>r.remote && !r.frames);
    for(let i=0;i<pending.length && this.scan===scan;i+=4){
      await Promise.all(pending.slice(i,i+4).map(async row=>{
        const url=row.remote;
        try{
          const response=await fetch(url,{headers:{Range:"bytes=0-0"}});
          const size=Number(response.headers.get("Content-Range")?.split("/")[1]);
          await response.body?.cancel();
          const frames=(size-44)/2;
          if(response.status===206 && row.remote===url && this.scan===scan && Number.isSafeInteger(frames) && frames>0)row.frames=frames;
        }catch{/* An expired take remains available for repair. */}
      }));
    }
    if(this.scan===scan && pending.length){this.scheduleMeasure();this.select(activeLine);this.saveSoon();}
  }
  measure(){
    if(this.fitted && project.rows.length){
      const span=project.rows.reduce((t,r,i)=>t+this.seconds(r)+(i+1<project.rows.length?AudioFiles.gapAfter(r)/AudioFiles.rate:0),0);
      this.scale=Math.min(256,Math.max(1,$("stripView").clientWidth-2)/span);
    }
    const fit=$("fitTrack");
    fit.setAttribute("aria-pressed",String(!!this.fitted));
    fit.textContent=this.fitted?"Unfit":"Fit";
    fit.title=this.fitted?"Restore previous zoom and scroll position":"Fit the whole project in the timeline";
    let time=0, estimated=false;
    this.spans=project.rows.map((row,i)=>{
      const seconds=this.seconds(row),start=time,node=this.nodes.get(row.id);
      const gap=i+1<project.rows.length?AudioFiles.gapAfter(row)/AudioFiles.rate:0;
      const stamp=document.getElementById("line-"+row.id)?.querySelector(".lineTime");
      if(stamp){
        const label=(estimated ? "≈ " : "")+timelineStamp(start);
        if(stamp.textContent!==label)stamp.textContent=label;
        stamp.title=estimated ? "Estimated start time" : "Start time";
      }
      const stale = needsRegeneration(row);
      if(!ready(row))estimated=true;
      time+=seconds+gap;
      if(node){
        node.button.style.width=(seconds*this.scale)+"px";
        node.button.dataset.narrow=String(seconds*this.scale<28);
        if(node.join){
          const ms=row.gapMs ?? 150;
          node.join.style.width=gap*this.scale+"px";
          node.join.dataset.custom=String(ms!==150 && ms!==0);
          node.join.dataset.duration=node.join.dataset.custom==="true" && gap*this.scale>=42 ? (ms/1000)+"s" : "";
          node.join.title="Edit gap after line "+(i+1)+" · "+(ms/1000)+" s";
          node.join.setAttribute("aria-label",node.join.title);
        }
        node.button.title=row.text+" · "+(stale ? staleAudioLabel : ready(row) ? seconds.toFixed(2)+" s" : "Pending");
        node.button.toggleAttribute("data-stale", stale);
        if (stale) node.button.setAttribute("aria-description", staleAudioLabel);
        else node.button.removeAttribute("aria-description");
        node.button.dataset.ready=String(ready(row));node.words.textContent=row.text;
        this.paintWave(node);
      }
      return {row,start,seconds,hasAudio:ready(row),stale};
    });
    this.total=time;this.ruler();this.showRange(this.marked);
    this.inspectorWave(this.nodes.get(this.marked)?.row);
    $("laneDuration").textContent=Math.floor(time/60)+":"+String(Math.floor(time%60)).padStart(2,"0");
    $("laneDuration").title=project.rows.some(r=>!ready(r))?"Estimated project duration":"Project duration";
    const zoomText = Math.round(this.scale / 64 * 100) + "%";
    const low = this.minimumScale();
    $("zoomLevel").textContent = zoomText;
    $("zoomSlider").value = 100 * Math.log(this.scale / low) / Math.log(256 / low);
    $("zoomSlider").setAttribute("aria-valuetext", zoomText);
    this.cursor(Math.min(time,this.position||0),false);
  }
  paintWave({row,wave},head=ClipTrim.head(row),tail=ClipTrim.tail(row),displayWidth){
    const path=wave.firstElementChild;
    // Earlier projects stored 96 unsigned peaks. Rebuild them from the same WAV.
    if(!(row.peaks instanceof Int8Array)){
      path.removeAttribute("d");wave._peaks=null;return;
    }
    const frames=ClipTrim.frames(row)-head-tail;
    const width=Math.max(1,Math.min(4096,Math.ceil((displayWidth ?? frames/AudioFiles.rate*this.scale)*devicePixelRatio)));
    const mixKey = [!!row.muted, row.gainDb || 0, row.fadeInMs || 0, row.fadeOutMs || 0].join("/");
    if(wave._mix===mixKey && wave._peaks===row.peaks && wave._head===head && wave._frames===frames && wave._width===width)return;
    wave._mix=mixKey;
    const level=AudioFiles.envelope(row,frames);
    wave._peaks=row.peaks;wave._head=head;wave._frames=frames;wave._width=width;
    const bars=[],pairs=row.peaks.length/2;
    const step=Math.max(2,Math.round(2*devicePixelRatio));
    const ink=Math.max(1,Math.round(devicePixelRatio));
    for(let x=0;x<width;x+=step){
      const from=Math.floor((head+x/width*frames)/32);
      const to=Math.min(pairs,Math.ceil((head+Math.min(width,x+step)/width*frames)/32));
      let low=0,high=0;
      for(let i=from;i<to;i++){
        low=Math.min(low,row.peaks[i*2]);high=Math.max(high,row.peaks[i*2+1]);
      }
      const amplitude=level(Math.round((frames-1)*x/Math.max(1,width-1)));
      const top=-Math.min(127,Math.round(high*amplitude));
      const bottom=-Math.max(-128,Math.round(low*amplitude));
      if(top!==bottom)bars.push("M"+x+" "+top+"h"+Math.min(ink,width-x)+"V"+bottom+"H"+x+"Z");
    }
    wave.setAttribute("viewBox","0 -128 "+width+" 256");
    path.setAttribute("d",bars.join(""));
  }
  async analyse(row){
    if(!ready(row)||row.peaks instanceof Int8Array || this.working.has(row))return;
    if(this.working.size>=4){this.waveQueue.add(row);return;}
    const source=row.clip||row.remote;this.working.set(row,source);
    try{
      const pcm=await AudioFiles.unpack(await sourceClipFor(row));
      if((row.clip||row.remote)!==source || !this.nodes.has(row.id))return;
      // Preserve both halves of the signal in 32-frame blocks (about 1.45 ms).
      const peaks=new Int8Array(Math.ceil(pcm.length/32)*2);
      for(let i=0;i<pcm.length;i+=32){
        let low=0,high=0;
        for(let j=i;j<Math.min(i+32,pcm.length);j++){
          low=Math.min(low,pcm[j]);high=Math.max(high,pcm[j]);
        }
        const k=i/32*2;
        peaks[k]=Math.round(low/32768*127);peaks[k+1]=Math.round(high/32768*127);
      }
      row.peaks=peaks;row.frames=pcm.length;
      this.scheduleMeasure();this.saveSoon();
    }catch{/* A missing remote take remains selectable for rerender. */}
    finally{
      this.working.delete(row);
      while(this.working.size<4 && this.waveQueue.size){
        const next=this.waveQueue.values().next().value;this.waveQueue.delete(next);
        if(this.nodes.get(next.id)?.row===next)this.analyse(next);
      }
    }
  }
  saveSoon(){clearTimeout(this.saveTimer);this.saveTimer=setTimeout(save,600);}
  scheduleMeasure(){if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.measure();});}
  ruler(){
    const c=$("ruler"),w=c.clientWidth;if(!w)return;
    c.width=w*devicePixelRatio;c.height=23*devicePixelRatio;
    const ctx=c.getContext("2d");ctx.scale(devicePixelRatio,devicePixelRatio);
    const scroll=$("stripView").scrollLeft,step=[.5,1,2,5,10,15,30,60,120,300,600,1800,3600].find(t=>t*this.scale>=90) || Math.ceil(90/this.scale);
    const palette=getComputedStyle(c);
    ctx.font="10px ui-monospace,monospace";ctx.fillStyle=palette.color;
    ctx.strokeStyle=palette.getPropertyValue("--ruler-tick").trim();ctx.beginPath();
    for(let t=Math.floor(scroll/this.scale/step)*step;t<=(scroll+w)/this.scale;t+=step){
      const x=Math.round(t*this.scale-scroll)+.5;
      const division=step*this.scale/5;
      for(let n=1;n<5;n++){
        const minor=Math.round(x-.5+n*division)+.5;
        ctx.moveTo(minor,19);ctx.lineTo(minor,22);
      }
      ctx.moveTo(x,15);ctx.lineTo(x,22);
      ctx.fillText(Math.floor(t/60)+":"+String(Math.floor(t%60)).padStart(2,"0")+(t%1?".5":""),x+3,12);
    }
    ctx.stroke();
    this.rulerTime();
  }
  showHint(x,text){
    const hint=$("timelineHint"),width=$("ruler").clientWidth;
    if(!width){this.hideHint();return;}
    if(hint.textContent!==text)hint.textContent=text;
    hint.hidden=false;
    const left=Math.max(0,Math.min(width-hint.offsetWidth,x-hint.offsetWidth/2));
    hint.style.left=left+"px";
    hint.style.setProperty("--tip-x",Math.max(0,Math.min(width,x))-left+"px");
  }
  hideHint(){ $("timelineHint").hidden=true; }
  rulerTime(){
    const view=$("stripView"),label=$("rulerTime"),t=this.position||0;
    const x=t*this.scale-view.scrollLeft;
    label.hidden=!t || x<0 || x>view.clientWidth;
    if(label.hidden)return;
    label.textContent=timelineStamp(t);
    label.style.left=Math.max(0,Math.min(view.clientWidth-54,x-27))+"px";
  }
  spanAt(t){let l=0,h=this.spans.length;while(l+1<h){const m=(l+h)>>1;if(this.spans[m].start<=t)l=m;else h=m;}return this.spans[l];}
  setTrackHeight(compact){
    document.body.classList.toggle("compactTrack",compact);
    const button=$("compactLane");
    button.setAttribute("aria-pressed",String(compact));
    button.dataset.studioTip=compact?"Restore voice track height":"Reduce voice track height";
  }
  minimumScale(){
    return Math.min(10, Math.max(1, $("stripView").clientWidth - 2) / (this.total || 1));
  }
  zoom(factor){
    const view=$("stripView"),left=view.scrollLeft/this.scale;
    this.fitted=false;const minScale=this.minimumScale();
    this.scale=Math.min(256,Math.max(minScale,this.scale*factor));this.measure();view.scrollLeft=left*this.scale;
  }
  cursor(t,follow){
    this.position=t;const x=t*this.scale,view=$("stripView");
    this.inspectorCursor(t);
    $("needle").style.left=x+"px";this.rulerTime();
    if(!$("player").getAttribute("src"))refreshClock();
    if(follow && (x<view.scrollLeft || x>view.scrollLeft+view.clientWidth-12))view.scrollLeft=Math.max(0,x-view.clientWidth*.18);
  }
  choose(row,offset){
    if(busy||dirty())return;
    const running=!$("player").paused,span=this.spans.find(s=>s.row===row);
    if(!span)return;
    setActive(row.id);
    if(playingFull && ready(row) && Number.isFinite($("player").duration)){
      $("player").currentTime=span.start+offset;
    }else{
      clearPreview();if(running && ready(row))playFrom(row,offset);
    }
    this.offset=offset;this.cursor(span.start+offset,false);
    this.words(row,offset);this.queueAlignment(row);
    view(true);document.getElementById("line-"+row.id)?.scrollIntoView({block:"nearest"});
  }
  showRange(id){
    const node=this.nodes.get(id),span=node && this.spans[node.index];
    $("clipRange").textContent=span?timelineStamp(span.start)+" – "+timelineStamp(span.start+span.seconds):"";
  }
  inspectorCursor(time){
    if($("takeScope").hidden)return;
    const span=this.spans[this.nodes.get(this.marked)?.index], marker=$("takeCursor");
    const offset=time-(span?.start ?? 0);
    marker.hidden=!span || offset<0 || offset>span.seconds || !span.seconds;
    if(!marker.hidden)marker.style.left=(100*offset/span.seconds)+"%";
  }
  inspectorWave(row){
    const wave=$("takeWave");
    if(!row || !(row.peaks instanceof Int8Array)){
      $("takeScope").hidden=true;
      wave.firstElementChild.removeAttribute("d");
      wave._peaks=null;
      return;
    }
    $("takeScope").hidden=false;
    this.paintWave({row,wave},ClipTrim.head(row),ClipTrim.tail(row),300);
  }
  labelMix(input) {
    const value = Number(input.value);
    const text = input.dataset.mix === "gainDb"
      ? (value > 0 ? "+" : "") + value + " dB"
      : value >= 1000 ? (value / 1000).toFixed(2) + " s" : value + " ms";
    $(input.id + "Value").value = input.dataset.mix === "gainDb" ? value : value / 1000;
    input.setAttribute("aria-valuetext", text);
    input.style.setProperty("--amount", (value - input.min) / (input.max - input.min) * 100 + "%");
  }
  select(id){
    this.showRange(id);
    if(this.marked!==id)this.nodes.get(this.marked)?.button.removeAttribute("aria-current");
    this.marked=id;this.nodes.get(id)?.button.setAttribute("aria-current","true");
    const i=project.rows.findIndex(r=>r.id===id),row=project.rows[i],blocked=busy||dirty()||!row;
    $("clipDesk").classList.toggle("hasTake",Boolean(row));
    generationHistory.show(row, blocked);
    this.inspectorWave(row);
    this.inspectorCursor(this.position || 0);
    if(row && row!==this.inspectedTake && ready(row))this.analyse(row);
    this.inspectedTake=row;
    ClipTrim.sync(row);
    $("clipIndex").textContent=row?"Line "+String(i+1).padStart(2,"0"):"Select a line";
    const excerpt=$("clipExcerpt"), text=row?.text.trim() || "";
    if(excerpt.textContent!==text)excerpt.textContent=text;
    $("lineVoice").disabled=blocked;
    if(row && $("lineVoice").value!==row.voice) addOptions($("lineVoice"),row.voice);
    $("muteLine").disabled=blocked;
    $("muteLine").setAttribute("aria-pressed",String(!!row?.muted));
    $("muteLine").dataset.studioTip=row?.muted?"Unmute line":"Mute line";
    $("lineVoiceButton").classList.toggle("scriptDefault", Boolean(row && row.voice === project.voice));
    $("moveLeft").disabled=blocked||i===0;$("moveRight").disabled=blocked||i===project.rows.length-1;
    $("editClip").disabled=blocked;
    $("insertBreak").disabled=blocked || i===project.rows.length-1;
    $("toolbarLine").textContent=row && $("fullPanel").hidden ? "Line "+String(i+1).padStart(2,"0")+" / "+project.rows.length : "Find line";
    showVoiceIdentity($("lineVoiceButton").querySelector(".voiceSig"), row?.voice || project.voice);
    $("barVoiceName").textContent=row?voiceName(row.voice):"Voice";
    $("lineVoiceDetail").textContent=voices.find(voice=>voice.id===row?.voice)?.detail || "";
    for (const input of this.mixControls) {
      input.disabled = blocked;
      $(input.id + "Value").disabled = blocked;
      input.value = row?.[input.dataset.mix] || 0;
      this.labelMix(input);
    }
    const hasTake=!!row && ready(row);
    $("clipDesk").classList.toggle("hasAudio",hasTake);
    const action=hasTake || (row && needsRegeneration(row)) ? "Regenerate line" : "Generate line";
    const generating=Boolean(batchProgress || (row && renderingLine===row.id));
    $("renderClip").setAttribute("aria-busy",String(generating));
    $("lineRenderLabel").textContent=batchProgress ? batchProgress.done+" / "+batchProgress.total+" ready" : generating ? "Generating…" : action;
    $("renderClip").dataset.studioTip=generating ? $("lineRenderLabel").textContent : action+" (⌘/Ctrl Enter)";
    $("renderClip").disabled=blocked||!valid(row)||!available(row.voice);
    $("timelineSplit").disabled=$("splitClip").disabled=blocked||!ready(row)||row.text.trim().split(/\s+/u).length<2;
    if(row && !$("player").getAttribute("src"))this.words(row,this.offset);
  }
  async split(){
    const r=currentLine(),span=this.spans.find(s=>s.row===r);
    if(busy||dirty()||!r||!ready(r)||!span)return;
    const local=this.position-span.start, starts=this.starts(r);
    const index=starts.findLastIndex(t=>t<=local+.025);
    if(index<=0 || local>=span.seconds){say("Place the playhead on the word where the second clip should start.");return;}
    const matches=Array.from(r.text.matchAll(/\S+/gu));
    const i=project.rows.indexOf(r),at=lineStarts[i];
    if(at<0)return;
    const frame=Math.round(starts[index]*AudioFiles.rate);
    busy=true;update();
    try{
      const pcm=await AudioFiles.unpack(await sourceClipFor(r));
      const rawCut=frame+ClipTrim.head(r);
      if(frame<1 || rawCut>=pcm.length-ClipTrim.tail(r))throw Error("Choose a boundary inside the take.");
      const cut=matches[index].index,first=r.text.slice(0,cut).trimEnd(),last=r.text.slice(cut);
      // A split inside an existing ramp must preserve its level at the cut.
      // Print the mixed retained region into the two new takes, leaving undo
      // with the original source and its editable envelope.
      const printMix = !!(r.fadeInMs || r.fadeOutMs);
      if (printMix) {
        const start=ClipTrim.head(r), end=pcm.length-ClipTrim.tail(r);
        const retained=AudioFiles.mixTake(pcm.subarray(start,end),{...r,muted:false});
        if(r.gainDb) pcm.set(AudioFiles.mixTake(pcm,{gainDb:r.gainDb}));
        pcm.set(retained,start);
      }
      const pieces=[{...r,text:first,clip:AudioFiles.pack(pcm.subarray(0,rawCut)),frames:rawCut,gapMs:0},
                    {...r,id:crypto.randomUUID(),text:last,clip:AudioFiles.pack(pcm.subarray(rawCut)),frames:pcm.length-rawCut}];
      for(const part of pieces){
        delete part.remote;delete part.peaks;delete part.wordTimes;
        delete part.takes;generationHistory.record(part, null);
      }
      if(printMix) for(const part of pieces){
        delete part.fadeInMs;delete part.fadeOutMs;delete part.gainDb;
      }
      delete pieces[0].trim;delete pieces[1].trim;
      if(ClipTrim.head(r))pieces[0].trim={head:ClipTrim.head(r),tail:0};
      if(ClipTrim.tail(r))pieces[1].trim={head:0,tail:ClipTrim.tail(r)};
      if(r.wordTimes){
        pieces[0].wordTimes=r.wordTimes.slice(0,index);
        pieces[1].wordTimes=r.wordTimes.slice(index).map(t=>Math.max(0,t-rawCut/AudioFiles.rate));
      }
      editHistory.record("clip split");
      clearPreview();delete project.download;
      project.rows.splice(i,1,...pieces);
      project.applied=project.draft=project.applied.slice(0,at)+first+"\n"+last+project.applied.slice(at+r.text.length);
      $("source").value=project.draft;activeLine=pieces[1].id;this.offset=0;
      renderList();this.chooseAfterChange(pieces[1]);save();say("Split before “"+matches[index][0]+"”. Both clips keep their original audio.");
    }catch(e){say("Could not split this take. "+e.message,true);}
    finally{busy=false;update();}
  }
  chooseAfterChange(r){
    const span=this.spans.find(s=>s.row===r);if(span)this.cursor(span.start,true);
  }
  async alignScript(){
    if(this.alignAll || !this.alignmentAvailable)return;
    this.alignAll=true;$("alignWords").disabled=true;
    try{
      while(this.alignAll){
        const rows=project.rows.filter(r=>ready(r)&&r.voice!=="tone"&&this.sourceSeconds(r)<=30&&!r.wordTimes&&!this.failed.has(r));
        if(!rows.length)break;
        $("alignCount").hidden=false;
        $("alignCount").textContent=rows.length;
        $("alignWords").dataset.studioTip=rows.length+" left to align";
        if(this.aligning || Date.now()<(this.retryAfter||0)){await new Promise(resolve=>setTimeout(resolve,350));continue;}
        await this.queueAlignment(rows[0]);
      }
      const count=project.rows.filter(r=>r.wordTimes).length;
      say("Word timing aligned for "+count+" of "+project.rows.length+" clips.");
    }finally{this.alignAll=false;$("alignWords").disabled=false;$("alignCount").hidden=true;$("alignWords").dataset.studioTip="Align words to the audio";}
  }
  move(id,index){
    if(busy||dirty()||index<0||index>=project.rows.length)return;
    const from=project.rows.findIndex(r=>r.id===id);if(from<0||from===index)return;
    editHistory.record("clip move");this.reorder(from,index);
  }
  reorder(from,to,script){
    const prefix=project.applied.slice(0,Math.max(0,lineStarts[0]));
    const tail=project.applied.slice(lineStarts.at(-1)+project.rows.at(-1).text.length);
    const separators=project.rows.map((r,i)=>i+1<project.rows.length?project.applied.slice(lineStarts[i]+r.text.length,lineStarts[i+1]):"");
    const [r]=project.rows.splice(from,1);project.rows.splice(to,0,r);
    project.draft=project.applied=script??(prefix+project.rows.map((r,i)=>r.text+(separators[i]||((i+1<project.rows.length)?"\n":""))).join("")+tail);
    $("source").value=project.draft;activeLine=r.id;delete project.download;clearPreview();
    renderList();save();
  }
  adjust(key,value){
    const row=currentLine();if(!row||busy||dirty())return;
    if (value === (row[key] ?? (key === "gapMs" ? 150 : 0))) return;
    const player = $("player"), running = !player.paused, full = playingFull;
    const sequence = continuation, repeat = !!loopLine, time = player.currentTime;
    const playing = full ? this.spanAt(time) : this.spans[this.nodes.get(selected)?.index];
    const offset = full && playing ? time - playing.start : time;
    editHistory.record(({gapMs:"break",gainDb:"volume",fadeInMs:"fade in",fadeOutMs:"fade out",muted:"mute"})[key] || "clip edit");row[key]=value;
    clearPreview();this.measure();update();save();
    if (running && playing) {
      if (full) {
        const index = this.nodes.get(playing.row.id).index;
        const next = this.spans[index + 1];
        const length = next ? next.start - this.spans[index].start : playing.seconds;
        playFrom(playing.row, Math.min(offset, length), true);
      } else {
        listen(playing.row, offset, sequence, repeat);
      }
    }
  }
  words(row,local){
    if(!row)return;
    const changed=this.wordRow!==row||this.wordText!==row.text;
    if(changed){
      this.wordRow=row;this.wordText=row.text;this.lit=-1;
      const words=row.text.match(/\S+/gu)||[];
      this.tokens=words;this.buttons=words.map((word,i)=>{
        const b=document.createElement("button");b.textContent=word;b.title="Play from this word";
        b.onclick=()=>{if(!ready(row)||dirty()||busy)return;setActive(row.id);playFrom(row,Math.max(0,Math.min(this.seconds(row)-.001,this.starts(row)[i])));};
        return b;
      });
      $("readAlong").replaceChildren(...this.buttons);
    }
    const starts=this.starts(row);
    if(changed || this.buttonTrim!==row.trim || this.buttonTiming!==row.wordTimes){
      this.buttonTrim=row.trim;this.buttonTiming=row.wordTimes;
      this.buttons.forEach((b,i)=>{b.disabled=(starts[i+1]??Infinity)<=0 || starts[i]>=this.seconds(row);});
    }
    let i=starts.findIndex(t=>t>local)-1;
    if(i===-2)i=starts.length-1;
    if(local>=this.seconds(row))i=-1;
    if(i!==this.lit || changed){
      this.buttons[this.lit]?.removeAttribute("aria-current");
      this.buttons[i]?.setAttribute("aria-current","true");this.lit=i;
      const panel=$("readAlong"),b=this.buttons[i];
      if(b && (b.offsetLeft-panel.scrollLeft>panel.clientWidth-b.offsetWidth || b.offsetLeft<panel.scrollLeft))panel.scrollLeft=Math.max(0,b.offsetLeft-panel.clientWidth*.3);
    }
    const timing = $("wordSource");
    const state = !ready(row) ? "Pending" : row.wordTimes ? "Aligned" : this.aligning ? "Aligning…" : "Estimated";
    if (timing.textContent !== state) {
      timing.textContent = state;
      timing.dataset.aligned = String(state === "Aligned");
      timing.title = state === "Pending" ? "Waiting for line audio" : state + " word timing";
    }
    return i;
  }
  sourceSeconds(row){return ClipTrim.frames(row)/AudioFiles.rate || this.seconds(row);}
  starts(row){
    const shift=ClipTrim.head(row)/AudioFiles.rate;
    if(row.wordTimes)return shift?row.wordTimes.map(t=>t-shift):row.wordTimes;
    const words=row.text.match(/\S+/gu)||[], weights=words.map(w=>Math.max(2,[...w.replace(/\p{M}/gu,"")].length));
    const total=weights.reduce((a,b)=>a+b,0);let sum=0;
    return weights.map(w=>{const start=sum/total*this.sourceSeconds(row)-shift;sum+=w;return start;});
  }
  async queueAlignment(row){
    if(!row || this.sourceSeconds(row)>30 || !this.alignmentAvailable||this.aligning||row.voice==="tone"||row.wordTimes||this.failed.has(row)||!ready(row))return;
    this.aligning=true;
    const batch=project.rows.slice(project.rows.indexOf(row)).filter(r=>ready(r)&&r.voice!=="tone"&&!r.wordTimes&&!this.failed.has(r)&&this.sourceSeconds(r)<=30).slice(0,4);
    const sources=batch.map(r=>r.clip||r.remote);
    try{
      if(!batch.length)return;
      const data=[];
      for(const r of batch){
        const blob=await sourceClipFor(r);
        const wav=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(",")[1]);reader.onerror=reject;reader.readAsDataURL(blob);});
        data.push({text:r.text,wav});
      }
      const res=await fetch("/api/narrations/align",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
      if(res.status===429){this.retryAfter=Date.now()+2000;return;}
      if(!res.ok)throw Error();
      const {times}=await res.json();
      batch.forEach((r,i)=>{
        if((r.clip||r.remote)!==sources[i])return;
        if(times[i]?.length===(r.text.match(/\S+/gu)||[]).length)r.wordTimes=times[i];else this.failed.add(r);
      });
      this.saveSoon();
    }catch{batch.forEach(r=>this.failed.add(r));}
    finally{this.aligning=false;if(this.wordRow)this.words(this.wordRow,this.lastLocal||0);}
  }
}
