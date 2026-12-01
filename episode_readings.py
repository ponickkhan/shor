"""Spoken-text cues for the Episode 6 reference; the editor retains the source text."""
import re
import unicodedata

# These are audition readings for the reel, including the creator's preferred final consonants.
READINGS = {
    "পার হবে": "পার্ হবে",
    "বলছে": "বোল্‌ছে",
    "কাণ্ড": "কান্ডো",
    "কর্ক": "কর্ক্",
    "কর্কটা": "কর্ক্‌টা",
    "কর্ক পড়ল": "কর্ক্ পড়লো",
    "হিসাবটা": "হিশাব্‌টা",
    "হিসাবটাই": "হিশাব্‌টাই",
    "লিখেছি": "লিখে-ছি",
    "shots লিখেছি": "[SH AA1 T S] লিখে-ছি",
    "চার আর পাঁচ এক জোড়া": "চার আর পাচ্ এক জোড়া",
    "পাঁচ": "পাঁচ্",
    "পরের লাইনে": "পরের্ লাইনে",
    "কম ধরেছে": "কম্ ধরে-ছে",
    "কোন শটের": "কোন্ শটের",
}
# Bengali vowel signs and viramas count as word characters for whole-word matching.
EDGE = r"\w\u0980-\u09ff\u200c\u200d"
RULES = {unicodedata.normalize("NFC",k):v for k,v in READINGS.items()}
PATTERN = re.compile(r"(?<!["+EDGE+"])("+ "|".join(re.escape(k) for k in sorted(RULES,key=len,reverse=True))+r")(?!["+EDGE+"])")
BIAS = re.compile(r"^(এখন বদলাব একটা সংখ্যাই)\s*[,，]\s*(বায়াস[।.!?]?)$")
PAUSE_MS = 320


# This creator delivers the first clause as a reaction, then reveals where the cork landed.
SURPRISE = unicodedata.normalize("NFC", "দেখেন কাণ্ড, কর্ক পড়ল লাইনের ভেতরে!")


def is_cork_exclamation(text):
    return unicodedata.normalize("NFC",text.strip()) == SURPRISE


SHOTS_LINE = re.compile(r"এই যে\s*[,،]?\s+shots লিখেছি,\s*চার আর পাঁচ এক জোড়া[।.]?",re.I)


def is_shots_line(text):
    return SHOTS_LINE.fullmatch(unicodedata.normalize("NFC",text.strip())) is not None


def phrases(text):
    normalized = unicodedata.normalize("NFC",text)
    if is_shots_line(normalized):
        return ["এই যে shots लिखेछी", "চার আর পাচ্ এক জোড়া।"]
    if is_cork_exclamation(normalized):
        return ["দেখেন কান্ডো!", "কর্ক্ পড়লো লাইনের ভেতরে!"]
    match = BIAS.fullmatch(normalized.strip())
    if match:
        return [match[1]+"।",match[2]]
    if not PATTERN.search(normalized):
        return [text]
    return [PATTERN.sub(lambda m:RULES[m[0]],normalized)]


def cache_input(text):
    parts = phrases(text)
    if parts == [text]:
        return text
    if is_shots_line(text):
        return text+"\nshots-one-breath-comma-v1\n"+"\n".join(parts)
    if is_cork_exclamation(text):
        return text+"\nsurprise-v1\n"+"\n".join(parts)
    return text+"\nspoken-v2\n"+str(PAUSE_MS)+"\n"+"\n".join(parts)
