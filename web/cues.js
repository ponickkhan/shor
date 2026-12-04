"use strict";

// The cue sheet follows the audible row while keeping the editing selection independent.
function cueNavigator(list, search, empty, choose) {
  const buttons=new Map();
  let selected="", spoken="", current="", spokenText="", wordIndex=-1, following=true;
  function mark(id) {
    selected=id;
    const next=spoken || selected;
    if(next===current)return;
    buttons.get(current)?.removeAttribute("aria-current");
    buttons.get(next)?.setAttribute("aria-current","true");
    current=next;
  }
  function reveal() {
    const button=buttons.get(spoken);
    if(!following || !button || button.hidden || search.value.trim() || !list.clientHeight)return;
    const box=button.getBoundingClientRect(), viewport=list.getBoundingClientRect();
    if(box.top<viewport.top)list.scrollTop+=box.top-viewport.top;
    else if(box.bottom>viewport.bottom)list.scrollTop+=box.bottom-viewport.bottom;
    const label=button.lastElementChild,word=label.children[wordIndex];
    if(!word)return;
    const bounds=label.getBoundingClientRect(),position=word.getBoundingClientRect();
    if(position.left<bounds.left || position.right>bounds.right)
      label.scrollLeft+=position.left-bounds.left-Math.min(12,bounds.width*.1);
  }
  new ResizeObserver(reveal).observe(list);
  function clearPlayback() {
    const old=buttons.get(spoken);
    if(old){
      const label=old.lastElementChild;
      label.textContent=spokenText;label.scrollLeft=0;delete old.dataset.cued;
    }
    spoken="";spokenText="";wordIndex=-1;mark(selected);
  }
  function play(row,index,follow) {
    const button=buttons.get(row.id);
    if(!button)return;
    const changed=row.id!==spoken || row.text!==spokenText;
    const resumed=follow && !following;
    following=follow;
    if(changed){
      clearPlayback();
      spoken=row.id;spokenText=row.text;button.dataset.cued="true";mark(selected);
      const parts=row.text.match(/\s+|\S+/gu)||[];
      button.lastElementChild.replaceChildren(...parts.map(part=>{
        if(!part.trim())return document.createTextNode(part);
        const word=document.createElement("span");word.textContent=part;return word;
      }));
    }
    if(!changed && index===wordIndex && !resumed)return;
    const words=button.lastElementChild.children;
    words[wordIndex]?.classList.remove("cueWord");words[index]?.classList.add("cueWord");
    wordIndex=index;reveal();
  }
  let pendingOnly=false;
  function filter() {
    const query=search.value.trim().toLocaleLowerCase().normalize();
    let matches=0;
    for(const button of buttons.values()){
      button.hidden=(pendingOnly && button.dataset.pending!=="true") || !button.textContent.toLocaleLowerCase().normalize().includes(query);
      if(!button.hidden) matches++;
    }
    empty.hidden=matches!==0;reveal();
  }
  function rebuild(rows) {
    const fragment=document.createDocumentFragment();
    buttons.clear();spoken="";spokenText="";current="";wordIndex=-1;
    rows.forEach((row,i)=>{
      const button=document.createElement("button");
      button.type="button";button.dataset.id=row.id;
      const number=document.createElement("span"), label=document.createElement("span");
      number.textContent=String(i+1).padStart(2,"0");label.textContent=row.text;
      button.append(number,label);
      buttons.set(row.id,button);fragment.append(button);
    });
    list.replaceChildren(fragment);mark(selected);filter();
  }
  list.onclick=e=>{
    const button=e.target.closest("button");
    if(button) choose(button.dataset.id);
  };
  search.oninput=filter;
  search.onkeydown=e=>{
    if(e.key==="Enter" && !e.isComposing){e.preventDefault();list.querySelector("button:not([hidden])")?.click();}
    if(e.key==="Escape"){search.value="";filter();}
  };
  function sync(row,state) {
    const button=buttons.get(row.id);
    if(!button)return;
    const label=button.lastElementChild;
    if(label.textContent!==row.text){label.textContent=row.text;if(search.value)filter();}
    const pending=String(!ready(row));
    const changed=button.dataset.pending!==pending;
    button.dataset.pending=pending;
    button.dataset.state=state;
    if(pendingOnly && changed)filter();
  }
  function showPending(enabled) {
    pendingOnly=enabled;
    document.getElementById("findPending").setAttribute("aria-pressed",String(enabled));
    document.getElementById("findAll").setAttribute("aria-pressed",String(!enabled));
    filter();
  }
  document.getElementById("findAll").onclick=()=>showPending(false);
  document.getElementById("findPending").onclick=()=>showPending(true);
  return {rebuild,mark,sync,play,clearPlayback,showPending};
}
