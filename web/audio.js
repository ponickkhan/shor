/* All adapters return canonical 22,050 Hz, mono, signed 16-bit PCM WAVs. */
const AudioFiles = (() => {
  const rate = 22050;
  const gap = Math.round(rate * 0.15);
  function pack(samples) {
    const header = new ArrayBuffer(44), view = new DataView(header);
    function word(offset, value) {
      for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
    }
    word(0, "RIFF"); view.setUint32(4, 36 + samples.byteLength, true); word(8, "WAVE");
    word(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    word(36, "data"); view.setUint32(40, samples.byteLength, true);
    return new Blob([header, samples], {type:"audio/wav"});
  }
  async function unpack(blob) {
    const data = await blob.arrayBuffer(), v = new DataView(data);
    const tag = start => String.fromCharCode(...new Uint8Array(data, start, 4));
    if (data.byteLength < 46 || tag(0) !== "RIFF" || tag(8) !== "WAVE" || tag(12) !== "fmt " ||
        v.getUint32(16,true) !== 16 || v.getUint16(20,true) !== 1 || v.getUint16(22,true) !== 1 ||
        v.getUint32(24,true) !== rate || v.getUint16(34,true) !== 16 || tag(36) !== "data" ||
        v.getUint32(40,true) !== data.byteLength-44 || data.byteLength % 2) throw Error("Invalid audio returned. Retry this take.");
    return new Int16Array(data,44);
  }
  function tone(text) {
    const length = Math.round(rate * Math.min(2.4, 0.6 + text.length * .018));
    let hash = 0;
    for (const char of text) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
    const frequency = 220 + hash % 250;
    return pack(Int16Array.from({length}, (_, i) => Math.round(2500 * Math.sin(i * 2 * Math.PI * frequency / rate) * Math.sin(Math.PI*i/length)**2)));
  }
  async function synth(text, voice, regenerate=false, settings={}) {
    if (voice === "tone") return tone(text);
    const controller = new AbortController();
    const chunks = voice.startsWith("bn-bd-") ? Math.max(1, Math.ceil(Array.from(text).length / 150)) : 1;
    const deadline = setTimeout(() => controller.abort(), chunks * 300000 + 15000);
    try {
      const response = await fetch("/api/render", {method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({text,voice,regenerate,speed:settings.speed,volume:settings.volume}), signal:controller.signal});
      if (!response.ok) throw Error((await response.json()).error || "Render failed.");
      return await response.blob();
    } catch (error) {
      if (controller.signal.aborted) throw Error("The local renderer stopped responding. Retry this line.");
      throw error;
    } finally {
      clearTimeout(deadline);
    }
  }
  const gapAfter = row => Math.round(rate * (row?.gapMs ?? 150) / 1000);
  function hasMix(row) {
    return !!(row?.muted || row?.gainDb || row?.fadeInMs || row?.fadeOutMs);
  }
  // The envelope is measured on the retained take, after trimming. When both
  // ramps exceed its length they meet proportionally at a single peak.
  function envelope(row, frames) {
    const last = Math.max(0, frames - 1);
    const rise = Math.round(rate * (row?.fadeInMs || 0) / 1000);
    const fall = Math.round(rate * (row?.fadeOutMs || 0) / 1000);
    const fit = rise + fall > last ? last / (rise + fall) : 1;
    const attack = Math.round(rise * fit), release = Math.round(fall * fit);
    const gain = row?.muted ? 0 : 10 ** ((row?.gainDb || 0) / 20);
    return i => {
      if ((rise && i === 0) || (fall && i === last)) return 0;
      if (i < attack) return gain * (i / attack);
      if (last - i < release) return gain * ((last - i) / release);
      return gain;
    };
  }
  function mixTake(samples, row) {
    if (!hasMix(row)) return samples;
    const level = envelope(row, samples.length);
    return Int16Array.from(samples, (sample, i) =>
      Math.max(-32768, Math.min(32767, Math.round(sample * level(i)))));
  }
  async function assemble(rows, load) {
    const chunks = [], frames = [];
    for (const [i,row] of rows.entries()) {
      const take = mixTake(await unpack(await load(row, i)), row);
      const silence = i + 1 < rows.length ? gapAfter(row) : 0;
      chunks.push(take);
      if (silence) chunks.push(new Int16Array(silence));
      frames.push(take.length + silence);
    }
    const size = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
    if (size > 0xffffffff-36) throw Error("This mix exceeds the WAV size limit.");
    const header = (await pack(new Int16Array()).arrayBuffer()).slice(0,44);
    const v = new DataView(header);
    v.setUint32(4, size+36, true); v.setUint32(40,size,true);
    return {wav:new Blob([header,...chunks], {type:"audio/wav"}), frames};
  }
  async function join(blobs, rows=[]) {
    return (await assemble(blobs.map((_,i)=>rows[i]), (_,i)=>blobs[i])).wav;
  }
  return {rate, gap, gapAfter, hasMix, envelope, mixTake, pack, unpack, synth, assemble, join};
})();