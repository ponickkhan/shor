/* Match complete words and phrases once, including Bengali combining marks. */
function spokenReading(text, rules = []) {
  if (!rules.length) return text;
  const readings = new Map(rules.map(({written, spoken}) => [written.normalize("NFC"), spoken]));
  const alternatives = [...readings.keys()].sort((a,b)=>b.length-a.length)
    .map(term => term.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,"\\$&"));
  const word = "[\\p{L}\\p{M}\\p{N}_\\u200c\\u200d]";
  const pattern = new RegExp("(?<!" + word + ")(?:" + alternatives.join("|") + ")(?!" + word + ")", "gu");
  const normalized = text.normalize("NFC");
  const reading = normalized.replace(pattern, term => readings.get(term));
  return reading === normalized ? text : reading;
}
