"""Local formant synthesis. The child process writes one canonical PCM WAV to stdout."""
import ctypes as C
import io
import os
import sys
import wave
import neural_voice
import studio_narrators
import bangladesh_voice

VOICES = {
    **neural_voice.PRESETS,
    **studio_narrators.PRESETS,
    **bangladesh_voice.PRESETS,
    "bn-steady": {"name": "সমান লয়", "detail": "Steady · 155 wpm", "speed": 155, "pitch": 47},
    "bn-brisk": {"name": "দ্রুত লয়", "detail": "Brisk · 180 wpm", "speed": 180, "pitch": 55},
}


def synthesize(text, voice, speed=1, volume=1):
    if voice in bangladesh_voice.PRESETS:
        return bangladesh_voice.render(text, voice, speed, volume)
    if voice in studio_narrators.PRESETS:
        return studio_narrators.synthesize(text, voice, speed, volume)
    if voice in neural_voice.PRESETS:
        return neural_voice.synthesize(text, voice, speed, volume)
    from espeakng_loader import get_data_path, get_library_path

    lib = C.CDLL(get_library_path())
    lib.espeak_Initialize.argtypes = [C.c_int, C.c_int, C.c_char_p, C.c_int]
    rate = lib.espeak_Initialize(2, 0, os.fsencode(get_data_path()), 0x8000)
    if rate != 22050 or lib.espeak_SetVoiceByName(b"bn") != 0:
        raise RuntimeError("Bengali voice or expected sample rate unavailable")
    audio = bytearray()
    callback_type = C.CFUNCTYPE(C.c_int, C.POINTER(C.c_short), C.c_int, C.c_void_p)

    @callback_type
    def receive(samples, count, _events):
        if samples and count:
            audio.extend(C.string_at(samples, count * 2))
        return 0

    lib.espeak_SetSynthCallback(receive)
    lib.espeak_SetParameter(1, round(VOICES[voice]["speed"] * speed), 0)
    lib.espeak_SetParameter(2, round(100 * volume), 0)
    lib.espeak_SetParameter(3, VOICES[voice]["pitch"], 0)
    encoded = text.encode("utf-8") + b"\0"
    lib.espeak_Synth.argtypes = [C.c_char_p, C.c_size_t, C.c_uint, C.c_int,
                                 C.c_uint, C.c_uint, C.c_void_p, C.c_void_p]
    result = lib.espeak_Synth(encoded, len(encoded), 0, 1, 0, 1, None, None)
    if result or not audio:
        raise RuntimeError("Bengali synthesis returned no audio")
    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        wav.writeframes(audio)
    return output.getvalue()


if __name__ == "__main__":
    phrase = sys.stdin.buffer.read().decode("utf-8")
    sys.stdout.buffer.write(synthesize(phrase, sys.argv[1], *map(float, sys.argv[2:])))
