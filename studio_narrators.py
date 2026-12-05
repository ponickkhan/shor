"""CPU narration with the Bengali Indic Tiny TTS ONNX release."""
import io
from pathlib import Path
import secrets
import sys
import wave

REPOSITORY = "sulabhkatiyar/indic-tiny-tts-bengali"
REVISION = "0a0f0eebe61646138f5968248c2680219d589db8"
MODEL = Path(__file__).resolve().parent / "models" / ("indic-bengali-" + REVISION)
PRESETS = {
    "bn-meghla": {"name": "Meghla · মেঘলা", "detail": "Studio read · female", "speaker": "female"},
    "bn-anirban": {"name": "Anirban · অনির্বাণ", "detail": "Studio read · male", "speaker": "male"},
}


def installed():
    return all((MODEL / name).is_file() for name in (
        "config.json", "onnx/flow_decoder.onnx", "onnx/text_encoder.onnx",
        "onnx/vocoder.onnx", "onnx/onnx_manifest.json", "indic_tiny_tts/__init__.py",
    ))


def synthesize(text, voice, speed=1, volume=1):
    import numpy as np
    from scipy.signal import resample_poly
    from neural_voice import spoken_text

    sys.path.insert(0, str(MODEL))
    from indic_tiny_tts import TinyTTSOnnx

    model = TinyTTSOnnx.from_pretrained(str(MODEL), threads=2)
    audio = model.synthesize(spoken_text(text), voice=PRESETS[voice]["speaker"],
                             speed=speed, seed=secrets.randbits(32))
    if not audio.size or not np.isfinite(audio).all():
        raise ValueError("The narrator returned no usable speech.")
    samples = resample_poly(audio, 147, 160)
    return mix_wav(samples, volume)


def mix_wav(samples, volume):
    import numpy as np
    if not samples.size or not np.isfinite(samples).all():
        raise ValueError("The narrator returned no usable speech.")
    # Set the voice level from voiced 20 ms frames so pauses preserve their dynamics.
    frame = 441
    padded = np.pad(samples, (0, -samples.size % frame))
    energy = np.mean(padded.reshape(-1, frame) ** 2, axis=1)
    peak = float(np.max(np.abs(samples)))
    if peak < 1e-5:
        raise ValueError("The narrator returned silence.")
    speech_rms = np.sqrt(energy[energy >= energy.max() * 0.01].mean())
    gain = min(0.14 / speech_rms, 0.92 / peak)
    samples *= gain * volume
    out = io.BytesIO()
    with wave.open(out, "wb") as wav:
        wav.setparams((1, 2, 22050, 0, "NONE", ""))
        wav.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())
    return out.getvalue()
