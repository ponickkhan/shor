"use strict";

// Keep the media element authoritative for time, seek and playback state.
function mountTransport({player, toggle, previous, next, start, replayEnded, step, idlePosition, cueAt}) {
  const el = id => document.getElementById(id);
  const seek = el("seek"), speed = el("speed");
  function clock(seconds) {
    const whole = Math.floor(Number.isFinite(seconds) ? seconds : 0);
    return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
  }
  function sync() {
    const loaded=!!player.getAttribute("src");
    const idle=loaded?null:idlePosition();
    const duration=loaded?player.duration:idle.duration;
    const time=loaded?player.currentTime:idle.time;
    const end = Number.isFinite(duration) && duration > 0;
    const progress = end ? Math.min(1, time / duration) : 0;
    seek.disabled = !end || !!idle?.blocked;
    seek.value = String(Math.round(progress * 1000));
    seek.setAttribute("aria-valuetext", clock(time) + " of " + clock(duration));
    el("playhead").style.left = (progress * 100) + "%";
    el("elapsed").textContent = clock(time);
    el("duration").textContent = clock(duration);
    toggle.setAttribute("aria-label", player.paused ? "Play audio" : "Pause audio");
    el("playGlyph").setAttribute("d", player.paused ? "M7 4l13 8-13 8z" : "M5 4h5v16H5zm9 0h5v16h-5z");
  }
  toggle.onclick = () => {
    if (!player.getAttribute("src")) return start();
    if (!player.paused) return player.pause();
    if (player.ended && replayEnded()) return;
    player.play().catch(e => say("Playback unavailable. " + e.message, true));
  };
  previous.onclick = () => step(-1);
  next.onclick = () => step(1);
  seek.oninput = () => {
    const fraction=Number(seek.value)/1000;
    if(player.getAttribute("src") && Number.isFinite(player.duration))player.currentTime=player.duration*fraction;
    else cueAt(idlePosition().duration*fraction);
  };
  speed.onchange = () => { player.defaultPlaybackRate = player.playbackRate = Number(speed.value); };
  for (const event of ["emptied","loadedmetadata","durationchange","timeupdate","play","pause","ended"]) {
    player.addEventListener(event, sync);
  }
  sync();
  return sync;
}
