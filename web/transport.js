"use strict";

// Keep the media element authoritative for time, seek and playback state.
function mountTransport({player, toggle, previous, next, start, waiting, replayEnded, step, idlePosition, projectSpans, intervalAt, cueAt}) {
  const el = id => document.getElementById(id);
  const seek = el("seek"), speed = el("speed");
  function clock(seconds) {
    const whole = Math.floor(Number.isFinite(seconds) ? seconds : 0);
    return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
  }
  const rail = seek.parentElement;
  const scale = el("seekScale"), interval = el("seekInterval"), stamp = el("seekStamp");
  const cues = el("seekCues");
  let staleMarks = [];
  let lastWidth = -1, lastDuration = -1, lastSpans;

  function drawScale(duration, spans) {
    const width = rail.clientWidth;
    if (width === lastWidth && duration === lastDuration && spans === lastSpans) return;
    lastWidth = width;
    lastDuration = duration;
    lastSpans = spans;
    scale.replaceChildren();
    cues.replaceChildren();
    staleMarks = [];
    seek.removeAttribute("title");
    if (!width || !duration) return;

    const pixelsPerSecond = width / duration;
    const minimum = Math.max(1, 110 / pixelsPerSecond);
    const magnitude = 10 ** Math.floor(Math.log10(minimum));
    const step = [1, 2, 5, 10].find(n => n * magnitude >= minimum) * magnitude;
    const subdivisions = Math.max(2, 2 * Math.round(step * pixelsPerSecond / 24));
    const labels = document.createDocumentFragment();
    for (let i = 0; i * step / subdivisions < duration; i++) {
      const time = i * step / subdivisions;
      const x = time * pixelsPerSecond;
      const major = i % subdivisions === 0;
      if (!major && (i % subdivisions) * step * pixelsPerSecond / subdivisions < 40) continue;
      const tick = document.createElement("span");
      tick.className = major ? "scaleTime" : i % 2 ? "scaleTick" : "scaleTick tall";
      tick.style.left = x + "px";
      if (major) {
        if (width - x < 36) continue;
        tick.textContent = clock(time);
      }
      labels.append(tick);
    }
    scale.append(labels);

    const marks = document.createDocumentFragment();
    let previousX = -Infinity;
    for (const span of spans || []) {
      const x = span.start * pixelsPerSecond;
      const length = span.stale ? 12 : Math.min(27, span.seconds * pixelsPerSecond * 0.45);
      if (!span.stale && (length < 3 || x < previousX + 17)) continue;
      const cue = document.createElement("i");
      cue.style.left = x + "px";
      cue.style.width = length + "px";
      cue.dataset.ready = String(span.hasAudio);
      if (span.stale) {
        cue.dataset.stale = "";
        staleMarks.push({start:x, end:x + length});
      }
      marks.append(cue);
      previousX = x + length;
    }
    cues.append(marks);
  }
  // The range owns pointer input across the rail, including over the status marks.
  seek.addEventListener("pointermove", event => {
    const box = cues.getBoundingClientRect();
    const x = event.clientX - box.left, y = event.clientY - box.top;
    seek.title = y >= 0 && y <= 14 && staleMarks.some(mark => x >= mark.start - 2 && x <= mark.end + 2)
      ? staleAudioLabel : "";
  });
  seek.addEventListener("pointerleave", () => { seek.title = ""; });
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
    const percent = (progress * 100) + "%";
    seek.parentElement.style.setProperty("--played", percent);
    el("elapsed").textContent = clock(time);
    el("duration").textContent = clock(duration);
    toggle.setAttribute("aria-busy",String(waiting()));
    toggle.setAttribute("aria-label", waiting() ? "Cancel playback when ready" : player.paused ? "Play audio" : "Pause audio");
    toggle.dataset.playing = String(!player.paused);
    rail.dataset.empty = String(!end);
    stamp.textContent = clock(time);
    const spans = projectSpans(loaded);
    drawScale(end ? duration : 0, spans);
    const span = end && spans ? intervalAt(time) : null;
    interval.hidden = !span || time < span.start || time >= span.start + span.seconds;
    if (!interval.hidden) {
      interval.style.left = 100 * span.start / duration + "%";
      interval.style.width = 100 * Math.min(span.seconds, duration - span.start) / duration + "%";
    }
  }
  toggle.onclick = () => {
    if (!player.getAttribute("src")) return start();
    if (!player.paused) return player.pause();
    if (player.ended && replayEnded()) return;
    player.play().catch(e => {
      if (e.name !== "AbortError") say("Playback unavailable. " + e.message, true);
    });
  };
  const mutePlayback = el("mutePlayback");
  function showMonitorMute() {
    mutePlayback.setAttribute("aria-pressed", String(player.muted));
    mutePlayback.dataset.studioTip = player.muted ? "Unmute playback" : "Mute playback";
  }
  mutePlayback.onclick = () => { player.muted = !player.muted; };
  player.addEventListener("volumechange", showMonitorMute);
  showMonitorMute();
  const fold = el("foldTimeline");
  fold.onclick = () => {
    const collapsed = document.body.classList.toggle("timelineFolded");
    const label = collapsed ? "Expand timeline" : "Collapse timeline";
    fold.setAttribute("aria-expanded", String(!collapsed));
    fold.setAttribute("aria-label", label);
    fold.title = label;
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
  new ResizeObserver(sync).observe(rail);
  sync();
  return sync;
}
