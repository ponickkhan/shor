"""Evaluate a proposed narration excerpt on this computer before it can be selected."""
import base64
import io
import json
import sys
import wave

import numpy as np
from resemblyzer import VoiceEncoder, preprocess_wav
import personal_voice as voice

TEST_LINE = "আজ একটু অন্যভাবে শুরু করি। এই যে ছোট্ট উদাহরণটা দেখছেন, এখানেই উত্তরটা পাবেন।"


def speech_samples(blob):
    with wave.open(io.BytesIO(blob)) as wav:
        rate = wav.getframerate()
        samples = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype("float32") / 32768
    return preprocess_wav(samples, source_sr=rate)


def check_speaker(anchor, candidate):
    encoder = VoiceEncoder(device="cpu", verbose=False)
    original = speech_samples(anchor)
    sample = speech_samples(candidate)
    if len(original) < 24000 or len(sample) < 3 * 16000:
        raise ValueError("Too little clear speech. Choose a passage with one speaker and shorter pauses.")
    target = encoder.embed_utterance(original)
    whole, windows, _ = encoder.embed_utterance(sample, return_partials=True)
    # Check local windows as well as the whole passage to flag changing speakers.
    scores = windows @ target
    score = float(target @ whole)
    if not np.isfinite(score) or not np.all(np.isfinite(scores)) or score < .78 or np.percentile(scores, 10) < .62:
        raise ValueError("This excerpt did not match your enrollment closely enough. Try a clean, solo passage in your natural voice.")


def preview(data):
    anchor = voice.profile()
    if not anchor:
        raise ValueError("Enroll your voice before preparing a reference.")
    audio = base64.b64decode(data["audio"], validate=True)
    check_speaker(anchor[0], audio)
    take = voice.make_take(TEST_LINE, (audio, data["transcript"]))
    return {"preview": base64.b64encode(take).decode("ascii")}


if __name__ == "__main__":
    try:
        result = preview(json.load(sys.stdin))
    except ValueError as error:
        result = {"error": str(error)}
    print(json.dumps(result))
