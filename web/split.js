/* Keep punctuation attached to its sentence and honor explicit creator line breaks. */
function splitScript(script) {
  const result = [];
  for (const input of script.split(/\r\n|[\r\n\u2028\u2029]/u)) {
    const line = input.trim();
    let start = 0;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (!/[।॥!?！？.…]/u.test(c)) continue;
      if (c === ".") {
        const before = line.slice(start,i), after = line.slice(i+1);
        const next = after[0] || "";
        // Decimal amounts, versions, domains, file names and initials.
        if (/[\p{N}]/u.test(line[i-1] || "") && /[\p{N}]/u.test(next)) continue;
        if (/[A-Za-z0-9]/.test(line[i-1] || "") && /[A-Za-z0-9]/.test(next)) continue;
        if (after.trim() && /(?:^|[\s(“"])(?:মোঃ?|মোছা|ডা|ড|প্রফ|ইং|মি|Mr|Mrs|Ms|Dr|Prof|e\.g|i\.e|[A-Z](?:\.[A-Z])*)$/iu.test(before)) continue;
      }
      while (/[।॥!?！？.…’”"')\]»]/u.test(line[i+1] || "\u0000")) i++;
      const part = line.slice(start, i+1).trim();
      if (part) result.push(part);
      start = i+1;
    }
    if (line.slice(start).trim()) result.push(line.slice(start).trim());
  }
  return result;
}
if (typeof module !== "undefined") module.exports = splitScript;
