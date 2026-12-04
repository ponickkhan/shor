"use strict";

// Files are decoded in the browser. Only the selected excerpt goes to loopback.
(() => {
  const field = el("prepareFields"), message = el("refStatus");
  let source, recorder, stopTimer, receipt, take, sourceURL, previewURL, generation = 0;
  const notice = text => { message.textContent = text; };
  const suggested = "আজ একটা ছোট গল্প দিয়ে শুরু করি। বিকেলের আলো এসে পড়েছে জানালায়। পাশের ঘর থেকে চায়ের কাপের শব্দ ভেসে আসছে।";
  el("readPrompt").textContent = suggested;
  function clearPreview() {
    receipt = take = null;
    el("refResult").hidden = true;
    el("refResultPlayer").pause();
    el("refResultPlayer").removeAttribute("src");
    if (previewURL) URL.revokeObjectURL(previewURL);
    previewURL = null;
  }
  function releaseSource() {
    voiceRoom.setExcerpt(null);
    source = null;
    if (sourceURL) URL.revokeObjectURL(sourceURL);
    sourceURL = null;
    el("sourcePlayer").pause(); el("sourcePlayer").removeAttribute("src");
    el("excerptFields").hidden = true;
    el("refFile").value = ""; el("refText").value = "";
    el("refConsent").checked = false; clearPreview();
  }
  async function load(blob, recorded) {
    field.disabled = true;
    const stamp = generation;
    let context;
    try {
      if (blob.size > 64 * 1024 * 1024) throw Error("Choose a file under 64 MB or export a shorter passage.");
      notice("Reading audio on this device…");
      context = new AudioContext({sampleRate:24000});
      const buffer = await context.decodeAudioData(await blob.arrayBuffer());
      if (stamp !== generation) return;
      if (buffer.duration < 6) throw Error("Choose at least 6 seconds of clear speech.");
      releaseSource();
      source = buffer;
      sourceURL = URL.createObjectURL(blob); el("sourcePlayer").src = sourceURL;
      el("refStart").value = "0"; el("refEnd").value = Math.min(15,Math.floor(buffer.duration*10)/10);
      el("refStart").max = el("refEnd").max = buffer.duration;
      el("excerptFields").hidden = false;
      if (recorded) el("refText").value = suggested;
      el("sourceName").textContent = recorded ? "Microphone take" : blob.name;
      voiceRoom.setExcerpt(source);
      notice("Select a complete passage and check that its transcript matches.");
    } catch(e) { if(source) el("excerptFields").hidden=false; notice(e.message || "Unable to decode this audio. Try a WAV file."); }
    finally { if (context) await context.close(); field.disabled = false; }
  }
  function bounds() {
    const start = el("refStart").valueAsNumber, end = el("refEnd").valueAsNumber;
    if (!source || !Number.isFinite(start+end) || start<0 || end>source.duration || end-start<6 || end-start>15)
      throw Error("Choose a 6–15 second passage within the recording.");
    return [start,end];
  }
  function stopRecording() {
    clearTimeout(stopTimer);
    if (recorder?.state === "recording") recorder.stop();
  }
  el("refRecord").onclick = async () => {
    if (recorder?.state === "recording") { stopRecording(); return; }
    const stamp = generation;
    let stream;
    el("refRecord").disabled = el("refFile").disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio:{channelCount:1}});
      if (stamp !== generation) {stream.getTracks().forEach(t=>t.stop());return;}
      recorder = new MediaRecorder(stream);
      const parts = [];
      recorder.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
      recorder.onstop = () => {
        voiceRoom.stopMeter();
        stream.getTracks().forEach(t=>t.stop());
        const blob = new Blob(parts,{type:recorder.mimeType});
        recorder = null; el("refRecord").textContent = "Record a passage"; el("refFile").disabled = false;
        if (stamp === generation) load(blob,true);
      };
      recorder.start();
      voiceRoom.startMeter(stream,[el("refRecord")]);
      el("refRecord").textContent = "Finish recording"; el("excerptFields").hidden = true;
      clearPreview(); notice("Recording. Read the suggested passage in your natural speaking voice, or use your own words.");
      stopTimer = setTimeout(stopRecording,15500);
    } catch(e) {stream?.getTracks().forEach(t=>t.stop());el("refFile").disabled=false;notice(e.message);}
    finally { el("refRecord").disabled = false; }
  };
  el("refFile").onchange = () => { if (el("refFile").files[0]) load(el("refFile").files[0],false); };
  for (const id of ["refStart","refEnd","refText","refConsent"]) el(id).addEventListener("input",()=>{
    clearPreview();el("sourcePlayer").pause();notice("");
  });
  el("hearExcerpt").onclick = async () => {
    try { const [start] = bounds(); el("sourcePlayer").currentTime = start; await el("sourcePlayer").play(); }
    catch(e) { notice(e.message); }
  };
  el("sourcePlayer").ontimeupdate = () => {
    if (!el("sourcePlayer").paused && el("sourcePlayer").currentTime>=el("refEnd").valueAsNumber) el("sourcePlayer").pause();
  };
  el("refPreview").onclick = async () => {
    field.disabled = true; clearPreview();
    const stamp = generation;
    try {
      const [start,end] = bounds(), transcript = el("refText").value.trim();
      if (transcript.length<2 || !el("refConsent").checked) throw Error("Enter the spoken words and confirm this is your own voice.");
      el("sourcePlayer").pause();
      const a = Math.round(start*source.sampleRate), length = Math.round(end*source.sampleRate)-a;
      const mono = new Float32Array(length);
      for(let c=0;c<source.numberOfChannels;c++){
        const ch=source.getChannelData(c).subarray(a,a+length);
        for(let i=0;i<ch.length;i++) mono[i]+=ch[i]/source.numberOfChannels;
      }
      const audio = await encode([mono],source.sampleRate,24000);
      const candidate = {audio:audio.base64,transcript,consent:true};
      notice("Checking the speaker and generating a test line on this Mac…");
      const result = await api("reference/preview",candidate);
      if(stamp!==generation)return;
      const bytes = Uint8Array.from(atob(result.preview),c=>c.charCodeAt(0));
      previewURL=URL.createObjectURL(new Blob([bytes],{type:"audio/wav"}));
      el("refResultPlayer").src=previewURL;
      receipt=result.receipt;take=candidate;el("refResult").hidden=false;
      notice("Listen to the test line. Use this reference if the delivery sounds right.");
    } catch(e) {notice(e.message);}
    finally {field.disabled=false;}
  };
  el("refUse").onclick = async () => {
    if(!receipt || !take)return;
    field.disabled=true;
    try {
      await api("reference/use",{...take,receipt});
      releaseSource();await refresh();notice("Saved. Choose My voice and regenerate a line to hear it.");
    } catch(e){notice(e.message);} finally{field.disabled=false;}
  };
  el("refReset").onclick=async()=>{
    if(!confirm("Restore the enrollment take and delete the prepared reference?"))return;
    field.disabled=true;
    try{await api("reference/reset",{});releaseSource();await refresh();notice("Enrollment take restored.");}
    catch(e){notice(e.message);} finally{field.disabled=false;}
  };
  function discard(){generation++;stopRecording();releaseSource();notice("");}
  window.addEventListener("pagehide",discard);
  document.addEventListener("shor-unenrolled",discard);
})();
