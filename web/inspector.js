"use strict";

// The same controls belong to the desk on wide screens and a dismissible sheet on narrow ones.
(() => {
  const desk=document.getElementById("clipDesk"), toggle=document.getElementById("toolsToggle");
  const narrow=matchMedia("(max-width: 1050px)");
  const phone=matchMedia("(max-width: 720px)");
  const playback=document.querySelector(".playOptions"), mobilePlayback=document.getElementById("mobilePlayback");
  const deck=document.querySelector(".deck");
  function locatePlayback(){
    if(phone.matches)mobilePlayback.append(playback);else deck.insertBefore(playback,toggle);
    mobilePlayback.hidden=!phone.matches;
  }
  phone.addEventListener("change",locatePlayback);locatePlayback();
  let expanded=true;
  function sync() {
    const open=narrow.matches?desk.matches(":popover-open"):expanded;
    toggle.setAttribute("aria-expanded",String(open));
    document.body.classList.toggle("inspectorClosed",!narrow.matches && !open);
  }
  function layout() {
    if(narrow.matches){
      desk.setAttribute("popover","auto");
      toggle.setAttribute("popovertarget","clipDesk");
    }else{
      desk.removeAttribute("popover");
      toggle.removeAttribute("popovertarget");
    }
    sync();
  }
  toggle.onclick=()=>{
    if(narrow.matches)return;
    expanded=!expanded;
    sync();
  };
  document.getElementById("closeTools").onclick=()=>{
    if(narrow.matches)desk.hidePopover();else expanded=false;
    sync();toggle.focus();
  };
  // Return to the text field when editing from the mobile sheet.
  desk.addEventListener("click",event=>{
    if(narrow.matches && event.target.closest("#editClip"))desk.hidePopover();
  },true);
  desk.addEventListener("toggle",sync);
  narrow.addEventListener("change",layout);layout();
})();
