"""Local Bengali Piper preset. The engine and model are optional."""
import io
import re
import wave
from pathlib import Path

VOICE_ID = "bn-piper-02194"
MODEL = Path(__file__).resolve().parent / "models/bn-piper/bn_BD-google-medium.onnx"
PRESET = {"name": "বাংলা · Neural", "detail": "Piper · BD"}
# Fictional studio personas. Each selects a different learned speaker embedding.
STUDIO_PRESETS = {
    "bn-nira": {"speaker": "rm", "name": "Nira · নীরা", "detail": "Measured · storytelling", "pace": 1.04},
    "bn-arko": {"speaker": "00737", "name": "Arko · অর্ক", "detail": "Low register · explainer", "pace": 0.97},
    "bn-tuli": {"speaker": "4811", "name": "Tuli · তুলি", "detail": "Bright · conversational", "pace": 1.02},
}
PRESETS = {
    **STUDIO_PRESETS,
    VOICE_ID: PRESET,
    "bn-piper-b": {"name": "বাংলা · B", "detail": "Pronunciation trial"},
    "bn-piper-c": {"name": "বাংলা · C", "detail": "Second BD speaker"},
}
SPEAKER_KEYS = {VOICE_ID: "02194", "bn-piper-b": "02194", "bn-piper-c": "03042"}
# Only change exact words or the creator phrase in the trial presets.
TRIAL_READINGS = {"পাশে": "[[pˈaʃʃe]]", "রিল": "[[ɾil]]", "ফোনটা": "ফোন্টা", "করব": "কর্‌বো"}
TOKEN_EDGE = r"[\w\u0980-\u09ff\u200c\u200d]"
TRIAL_WORD = re.compile(r"(?<!" + TOKEN_EDGE + r")(" + "|".join(TRIAL_READINGS) + r")(?!" + TOKEN_EDGE + r")")
# The local preset reads loanwords in Bengali. The editor retains the original spelling.
READINGS = {"ai": "এ আই", "reel": "রিল", "timeline": "টাইমলাইন", "shot": "শট",
            "clip": "ক্লিপ", "export": "এক্সপোর্ট", "save": "সেভ", "project": "প্রজেক্ট",
            "background": "ব্যাকগ্রাউন্ড", "noise": "নয়েজ", "rough": "রাফ", "cut": "কাট",
            "take": "টেক", "usb": "ইউ এস বি", "capcut": "ক্যাপকাট"}
WORD = re.compile(r"(?<![\w./@])([a-z]+)(?:-(?=[\u0980-\u09ff]))?(?![a-zA-Z0-9_./@])", re.I)


def spoken_text(text):
    text = re.sub(r"(?<![\w./@])(timeline|shot|clip|reel)-এ(?![\w\u0980-\u09ff])",
                  lambda m: READINGS[m[1].lower()] + "ে", text, flags=re.I)
    return WORD.sub(lambda match: READINGS.get(match[1].lower(), match[0]), text)


def pronunciation_trial(text):
    phrase = re.sub(r"(?<![\w./@])AI[ \t]+reel(?![\w./@])", "এই আই রিল", text, flags=re.I)
    reading = spoken_text(phrase)
    return TRIAL_WORD.sub(lambda m: TRIAL_READINGS[m[0]], reading)


def synthesize(text, voice=VOICE_ID, speed=1, volume=1):
    from piper import PiperVoice, SynthesisConfig
    model = PiperVoice.load(MODEL)
    preset = PRESETS[voice]
    speaker = preset.get("speaker") or SPEAKER_KEYS[voice]
    config = SynthesisConfig(speaker_id=model.config.speaker_id_map[speaker], volume=0.9 * volume,
                             length_scale=model.config.length_scale / (speed * preset.get("pace", 1)))
    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        reading = spoken_text(text) if voice == VOICE_ID or voice in STUDIO_PRESETS else pronunciation_trial(text)
        model.synthesize_wav(reading, wav, syn_config=config)
    return output.getvalue()
