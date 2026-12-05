"use strict";
const el = id => document.getElementById(id);
let challenge, stream, ctx, processor, input, quiet, timer, chunks = [], recording = false;
let codeFrames = 0, reviewURL = "";
const status = text => { el("status").textContent = text; };
async function api(route, data) {
  const options = data === undefined ? {signal:AbortSignal.timeout(12000)} : {method:"POST", headers:{"Content-Type":"application/json","X-Shor-Local":"1"}, body:JSON.stringify(data)};
  const response = await fetch("/api/personal/"+route, options);
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || "Local service unavailable."), {expired:result.expired, httpStatus:response.status});
  return result;
}
async function refresh() {
  const state = await api("status");
  await voiceRoom.library();
  document.querySelector(".console").hidden = !state.enrolled && (state.occupied || !state.ready);
  const repeat = el("repeatVerification"), setup = el("setup"), message = el("status");
  if (state.enrolled) {
    if (!repeat.contains(setup)) repeat.append(setup,message);
  } else if (repeat.contains(setup)) {
    el("active").before(setup,message);
    repeat.open = false;
  }
  setup.hidden = state.occupied || !state.ready;
  repeat.hidden = !state.enrolled || setup.hidden;
  el("active").hidden = !state.enrolled;
  el("refReset").hidden = !state.prepared;
  el("referenceState").textContent = state.prepared ? "My voice uses your prepared narration excerpt." : "My voice currently uses your enrollment take.";
  if (!state.enrolled) document.dispatchEvent(new Event("shor-unenrolled"));
  status(state.enrolled ? "" : state.occupied ? "Open the browser you used to enroll." : state.ready ? "" : "The local model is still being set up.");
}
function showPrompt(bangla) {
  el("promptStep").hidden = !challenge;
  el("promptStep").textContent = !challenge ? "" : bangla ? "2 of 2 · Read in Bangla" : "1 of 2 · Say the digits in English";
  el("prompt").classList.toggle("code", Boolean(challenge && !bangla));
  el("prompt").textContent = challenge ? (bangla ? challenge.line : challenge.code) : "";
}
el("start").onclick = async () => {
  if (!el("consent").checked) return status("Confirm that you want to use your own voice first.");
  try {
    challenge = await api("challenge", {});
    showPrompt(false);
    el("start").textContent = "New code";
    el("record").hidden = false;
    status("After pressing Record, say each digit in English. Then tap Continue to Bangla.");
  } catch(error) { status(error.message); }
};
async function release() {
  clearTimeout(timer);
  recording = false;
  voiceRoom.stopMeter();
  if (processor) processor.onaudioprocess = null;
  for (const node of [input, processor, quiet]) node?.disconnect();
  stream?.getTracks().forEach(track => track.stop());
  if (ctx && ctx.state !== "closed") await ctx.close();
}
el("record").onclick = async () => {
  if (!el("consent").checked) return status("Confirm consent before recording.");
  el("record").disabled = el("start").disabled = true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({audio:{channelCount:1}});
    ctx = new AudioContext();
    await ctx.resume();
    codeFrames = 0; chunks = [];
    input = ctx.createMediaStreamSource(stream);
    processor = ctx.createScriptProcessor(2048, 1, 1);
    quiet = ctx.createGain(); quiet.gain.value = 0;
    processor.onaudioprocess = e => chunks.push(e.inputBuffer.getChannelData(0).slice());
    input.connect(processor); processor.connect(quiet); quiet.connect(ctx.destination);
    recording = true;
    voiceRoom.startMeter(stream,[el("next"),el("stop")]);
    el("next").hidden = false; status("Recording the six digits…");
    timer = setTimeout(finish, 18500);
  } catch (error) {
    await release(); status(error.message); el("record").disabled = el("start").disabled = false;
  }
};
el("next").onclick = () => {
  const frames = chunks.reduce((total, chunk) => total + chunk.length, 0);
  if (frames < ctx.sampleRate * .75) return status("Say all six digits before continuing.");
  codeFrames = Math.round(frames * 16000 / ctx.sampleRate);
  el("next").hidden = true; el("stop").hidden = false;
  showPrompt(true);
  status("Still recording. Read the Bangla sentence, then tap Finish recording.");
};
async function encode(parts, rate, targetRate=16000) {
  const size = parts.reduce((n, part) => n+part.length, 0);
  if (size < rate*3) throw new Error("Record the whole line before pressing Finish.");
  const offline = new OfflineAudioContext(1, Math.ceil(size*targetRate/rate), targetRate);
  const buffer = offline.createBuffer(1,size,rate);
  let pos = 0;
  for (const part of parts) { buffer.copyToChannel(part,0,pos); pos += part.length; }
  const src = offline.createBufferSource(); src.buffer = buffer; src.connect(offline.destination); src.start();
  const samples = (await offline.startRendering()).getChannelData(0);
  const bytes = new Uint8Array(44+samples.length*2), v = new DataView(bytes.buffer);
  const tag = (offset,s) => bytes.set(new TextEncoder().encode(s),offset);
  tag(0,"RIFF"); v.setUint32(4,bytes.length-8,true); tag(8,"WAVEfmt "); v.setUint32(16,16,true);
  v.setUint16(20,1,true); v.setUint16(22,1,true); v.setUint32(24,targetRate,true); v.setUint32(28,targetRate*2,true);
  v.setUint16(32,2,true); v.setUint16(34,16,true); tag(36,"data"); v.setUint32(40,bytes.length-44,true);
  samples.forEach((x,i)=>v.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,x))*32767),true));
  let binary = "";
  for (let i=0;i<bytes.length;i+=8192) binary += String.fromCharCode(...bytes.subarray(i,i+8192));
  return {base64:btoa(binary), blob:new Blob([bytes], {type:"audio/wav"})};
}
async function finish() {
  if (!recording) return;
  const rate = ctx.sampleRate;
  await release(); el("stop").hidden = el("next").hidden = true;
  try {
    if (!codeFrames) throw new Error("Tap Continue to Bangla after reading the six digits.");
    status("Checking the six digits on this Mac…");
    const take = await encode(chunks,rate);
    if (reviewURL) URL.revokeObjectURL(reviewURL);
    reviewURL = URL.createObjectURL(take.blob);
    el("review").src = reviewURL;
    await api("verify",{id:challenge.id,consent:el("consent").checked,audio:take.base64,boundary:codeFrames});
    el("review").removeAttribute("src"); el("review").load(); URL.revokeObjectURL(reviewURL);
    reviewURL = ""; challenge = null; await refresh();
  } catch (error) {
    status(error.message); el("review").hidden = !reviewURL;
    if (error.expired) challenge = null;
  } finally {
    chunks = []; showPrompt(false);
    el("start").textContent = challenge ? "New code" : "Show my line";
    el("record").hidden = !challenge;
    el("record").disabled = el("start").disabled = false;
  }
}
el("stop").onclick = finish;
el("forget").onclick = async () => {
  if (!confirm("Delete the saved reference and disable your personal voice?")) return;
  try { await api("forget",{}); el("consent").checked=false; await refresh(); } catch(e) { status(e.message); }
};
window.voiceRoomStartup = refresh().catch(async error => {
  if (error.httpStatus === 404) await voiceRoom.library(true);
  else status(error.message);
}).finally(() => {
  window.parent.studioWorkspace?.voiceReady();
});
