"""Local Bangladesh Bangla narrators using the SUBAK.KO Parler fine-tune."""
from contextlib import redirect_stdout
import json
import math
import os
import re
from pathlib import Path
import subprocess
import sys
import textwrap

from neural_voice import spoken_text
import studio_narrators

ROOT = Path(__file__).resolve().parent
PACK = ROOT / "models" / "bangladesh-parler"
PYTHON = ROOT / ".bd-venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
REVISION = "aa9596ffc7295c20c6595c2ad152c9c47adf8359"
TOKENIZER_REVISION = "0613663d0d48ea86ba8cb3d7a44f0f65dc596a2a"
PRESETS = {
    "bn-bd-mrittika": {"name": "Mrittika · মৃত্তিকা", "detail": "Bangladesh Bangla · female", "gender": "female", "seed": 47},
    "bn-bd-sajid": {"name": "Sajid · সাজিদ", "detail": "Bangladesh Bangla · male", "gender": "male", "seed": 93},
}


def installed():
    return (PYTHON.is_file() and studio_narrators.installed()
            and (PACK / "ready").is_file() and (PACK / "speech/model.safetensors").is_file()
            and (PACK / "description/tokenizer.json").is_file())


def render(text, voice, speed=1, volume=1, regenerate=False, design=None):
    timeout = 300 * max(1, math.ceil(len(text) / 150))
    return subprocess.run([str(PYTHON), str(Path(__file__).resolve()), voice, str(speed),
                           str(volume), str(int(regenerate)), json.dumps(design)], input=text.encode(),
                          capture_output=True, timeout=timeout, check=True).stdout


def synthesize(text, voice, speed, volume, retake, design=None):
    import numpy as np
    import torch
    from parler_tts import ParlerTTSForConditionalGeneration
    from transformers import AutoTokenizer, PreTrainedTokenizerFast
    from scipy.signal import resample_poly
    from studio_narrators import mix_wav

    sys.path.insert(0, str(studio_narrators.MODEL))
    from indic_tiny_tts.textnorm import normalize_for_inference
    reading = str(normalize_for_inference(spoken_text(text), "bn", latin="read")).strip()
    if not reading:
        raise ValueError("Enter a spoken line.")
    preset = PRESETS[voice]
    torch.set_num_threads(min(6, os.cpu_count() or 1))
    device = "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"
    model = ParlerTTSForConditionalGeneration.from_pretrained(
        PACK / "speech", local_files_only=True,
        torch_dtype=torch.float32 if device == "cpu" else torch.float16
    ).to(device).eval()
    # The checkpoint ships a trained tokenizer.json. Rebuilding from SentencePiece
    # changes Bengali subword boundaries, including place names such as ধানমন্ডি.
    tokenizer = PreTrainedTokenizerFast(tokenizer_file=str(PACK / "speech/tokenizer.json"),
                                        bos_token="<s>", eos_token="</s>", pad_token="<unk>", unk_token="<unk>")
    descriptions = AutoTokenizer.from_pretrained(PACK / "description", local_files_only=True)
    desc = "A Bengali " + preset["gender"] + " speaker speaks at a slow pace in a very clear recording."
    if design:
        desc = f"A Bengali {preset['gender']} speaker. {design['description']}"
    style = descriptions(desc, return_tensors="pt").to(device)
    rate = model.config.sampling_rate
    audio = []
    seed = design["seed"] if design else preset["seed"]
    if retake and not design:
        seed = int.from_bytes(os.urandom(4), "big")
    with torch.inference_mode():
        sentences = re.split(r"(?<=[।!?])\s+", reading)
        for part in (piece for sentence in sentences for piece in textwrap.wrap(sentence, width=160, break_on_hyphens=False)):
            torch.manual_seed(seed)
            prompt = tokenizer(part, return_tensors="pt").to(device)
            result = model.generate(input_ids=style.input_ids, attention_mask=style.attention_mask,
                                    prompt_input_ids=prompt.input_ids, prompt_attention_mask=prompt.attention_mask)
            take = result.flatten().float().cpu().numpy()
            if audio:
                audio.append(np.zeros(round(.19 * rate), dtype=np.float32))
            audio.append(take)
    samples = np.concatenate(audio)
    if speed != 1:
        import librosa
        samples = librosa.effects.time_stretch(samples, rate=speed)
    divisor = math.gcd(rate, 22050)
    return mix_wav(resample_poly(samples, 22050 // divisor, rate // divisor), volume)


if __name__ == "__main__":
    key, speed, volume, retake, *options = sys.argv[1:]
    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", PYTORCH_ENABLE_MPS_FALLBACK="1",
                      TOKENIZERS_PARALLELISM="false")
    with redirect_stdout(sys.stderr):
        audio = synthesize(sys.stdin.buffer.read().decode(), key, float(speed), float(volume), retake == "1", json.loads(options[0]) if options else None)
    sys.stdout.buffer.write(audio)
