// Offsets are measured in source PCM frames, independent of zoom or display rounding.
const ClipTrim = (() => {
  const rate=AudioFiles.rate;
  const frames=row=>row?.clip?(row.clip.size-44)/2:row?.frames||0;
  const head=row=>row?.trim?.head||0;
  const tail=row=>row?.trim?.tail||0;
  const length=(row,total=frames(row))=>total-head(row)-tail(row);
  const minimum=Math.round(rate*.05);

  function sync(row){
    const n=frames(row),blocked=busy||dirty()||n<minimum;
    $("trimOpen").disabled=blocked;
    $("trimLength").textContent=n?(length(row)/rate).toFixed(2)+" s":"—";
    for(const [key,value,other] of [["Head",head(row),tail(row)],["Tail",tail(row),head(row)]]){
      const input=$("trim"+key);
      input.disabled=blocked;
      input.max=String(Math.max(0,Math.floor((n-minimum-other)*1000/rate)));
      input.value=String(Math.round(value*1000/rate));
    }
    $("trimReset").disabled=blocked||!row.trim;
  }
  function commit(row,h,t){
    if(!row || busy || dirty() || !frames(row) || h===head(row) && t===tail(row))return;
    editHistory.record("clip trim");
    if(h || t)row.trim={head:h,tail:t};else delete row.trim;
    clearPreview();arranger.offset=0;arranger.measure();arranger.chooseAfterChange(row);
    update();save();say("Clip duration "+(length(row)/rate).toFixed(2)+" s.");
  }
  function clamp(row,edge,value){
    return Math.round(Math.max(0,Math.min(frames(row)-minimum-(edge==="head"?tail(row):head(row)),value)));
  }
  function change(row,edge,value){
    const cut=clamp(row,edge,value);
    commit(row,edge==="head"?cut:head(row),edge==="tail"?cut:tail(row));
  }
  function mount(){
    $("trimOpen").onclick=()=>{sync(currentLine());$("trimPanel").showPopover();};
    $("trimDone").onclick=()=>$("trimPanel").hidePopover();
    $("trimReset").onclick=()=>commit(currentLine(),0,0);
    for(const edge of ["head","tail"]){
      const input=$(edge==="head"?"trimHead":"trimTail");
      input.onchange=()=>{
        const row=currentLine(),ms=input.valueAsNumber;
        if(!Number.isFinite(ms)||ms<0){sync(row);return;}
        change(row,edge,ms*rate/1000);sync(row);
      };
    }
  }
  function handles(button,row){
    for(const edge of ["head","tail"]){
      const handle=document.createElement("span");
      handle.className="trimHandle "+edge;
      handle.title=edge==="head"?"Drag to trim the start":"Drag to trim the end";
      handle.setAttribute("aria-hidden","true");button.append(handle);
      handle.onclick=e=>{e.preventDefault();e.stopPropagation();};
      handle.ondblclick=e=>e.stopPropagation();
      handle.onpointerdown=e=>{
        if(!e.isPrimary || e.button!==0 || busy || dirty() || frames(row)<minimum)return;
        e.preventDefault();e.stopPropagation();button.draggable=false;
        const start=e.clientX,scale=arranger.scale,base=edge==="head"?head(row):tail(row);
        let cut=base;
        handle.setPointerCapture(e.pointerId);button.dataset.trimming=edge;
        const move=p=>{
          cut=clamp(row,edge,base+(p.clientX-start)*rate/scale*(edge==="head"?1:-1));
          const dx=(cut-base)*scale/rate;
          button.style.width=(length(row)*scale/rate-dx)+"px";
          if(edge==="head")button.style.marginLeft=dx+"px";
          arranger.paintWave(arranger.nodes.get(row.id),edge==="head"?cut:head(row),edge==="tail"?cut:tail(row));
          const duration=((length(row)-cut+base)/rate).toFixed(2);
          $("trimLength").textContent=duration+" s";
          const box=button.getBoundingClientRect();
          const x=(edge==="head"?box.left:box.right)-$("ruler").getBoundingClientRect().left;
          const name=edge==="head"?"Start":"End";
          arranger.showHint(x,name+" trim "+(cut/rate).toFixed(2)+"s · Clip "+duration+"s");
        };
        const finish=(p,apply)=>{
          if(apply)move(p);
          handle.onpointermove=handle.onpointerup=handle.onpointercancel=handle.onlostpointercapture=null;
          document.removeEventListener("keydown",cancelKey);
          if(handle.hasPointerCapture(e.pointerId))handle.releasePointerCapture(e.pointerId);
          arranger.hideHint();
          button.draggable=true;delete button.dataset.trimming;button.style.marginLeft="";
          if(apply)change(row,edge,cut);
          arranger.measure();sync(row);
        };
        const cancelKey=key=>{
          if(key.key==="Escape"){key.preventDefault();finish(null,false);}
        };
        document.addEventListener("keydown",cancelKey);
        handle.onpointermove=move;handle.onpointerup=p=>finish(p,true);
        handle.onpointercancel=handle.onlostpointercapture=p=>finish(p,false);
      };
    }
  }
  return {frames,head,tail,length,sync,mount,handles};
})();
