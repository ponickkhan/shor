"use strict";

function voiceHue(id) {
  let hue = 0;
  for (const char of id) hue = (hue * 31 + char.codePointAt(0)) % 360;
  return hue;
}

function showVoiceIdentity(mark, id) {
  if (mark.dataset.voice === id) return;
  mark.dataset.voice = id;
  mark.style.setProperty("--speaker-hue", String(voiceHue(id)));
  const glyph = document.getElementById(id.startsWith("bn-personal") ? "personalGlyph" : "presetGlyph");
  mark.replaceChildren(glyph.content.cloneNode(true));
}
