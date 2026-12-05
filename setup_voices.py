"""Install the pinned Bengali narrator pack into this checkout."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from urllib.request import urlopen
import venv

import studio_narrators

ROOT = Path(__file__).resolve().parent
MODEL = "bn_BD-google-medium.onnx"
BASE_URL = "https://huggingface.co/rhasspy/piper-voices/resolve/e9ab671f2a0e50a701b34361136ba3e6a3a9eb0c/bn/bn_BD/google/medium/"
FILES = {
    MODEL: "825dd8c2315957e0287a14b9744eca1852a688bc369ae33cf8d005b28d9e4ab1",
    MODEL + ".json": "05c2f68f9160c49e64a293b3db60e0fc2abf357d789c281b5349c139c5669bf9",
    "MODEL_CARD": "9f50140a18a684ea06ffe273388b211736d0aa7569d341bf8245acb8b5846ec4",
}


def digest(path):
    with path.open("rb") as stream:
        result = hashlib.sha256()
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(block)
        return result.hexdigest()


def install():
    env = ROOT / ".venv"
    python = env / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    if not python.is_file():
        if sys.version_info[:2] == (3, 11):
            venv.EnvBuilder(with_pip=True).create(env)
        elif shutil.which("python3.11"):
            subprocess.run(["python3.11", "-m", "venv", str(env)], check=True)
        else:
            raise ValueError("Install Python 3.11 and retry setup with that interpreter.")
    probe = subprocess.run([str(python), "-c", "from piper import PiperVoice, SynthesisConfig; import espeakng_loader, scipy, huggingface_hub; from importlib.metadata import version; assert version('piper-tts') == '1.8.0'"], capture_output=True)
    if probe.returncode:
        subprocess.run([str(python), "-m", "pip", "install", "-r", str(ROOT / "requirements-piper.txt")], check=True)
    directory = ROOT / "models" / "bn-piper"
    directory.mkdir(parents=True, exist_ok=True)
    for name, expected in FILES.items():
        target = directory / name
        if target.is_file() and digest(target) == expected:
            continue
        print(f"Downloading {name}…", flush=True)
        with tempfile.TemporaryDirectory(dir=directory) as folder:
            partial = Path(folder) / name
            with urlopen(BASE_URL + name, timeout=90) as source, partial.open("wb") as output:
                shutil.copyfileobj(source, output)
            if digest(partial) != expected:
                raise ValueError(f"Checksum mismatch for {name}. Run setup again.")
            partial.replace(target)
    if not studio_narrators.installed():
        subprocess.run([str(python), str(Path(__file__).resolve())], check=True)
    print("Bengali narrators ready.", flush=True)


def install_bangladesh():
    import bangladesh_voice as bd
    if bd.installed():
        return
    python = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    subprocess.run([str(python), "-m", "venv", str(ROOT / ".bd-venv")], check=True)
    subprocess.run([str(bd.PYTHON), "-m", "pip", "install", "-r", str(ROOT / "requirements-bangladesh.txt")], check=True)
    subprocess.run([str(python), str(Path(__file__).resolve()), "--download-bangladesh"], check=True)
    # The catalog only advertises the pack after its isolated worker has returned audio.
    for key in bd.PRESETS:
        probe = subprocess.run([str(bd.PYTHON), str(ROOT / "bangladesh_voice.py"), key, "1", "1", "0"],
                               input="কেমন আছেন?".encode(), stdout=subprocess.PIPE, timeout=300, check=True)
        if probe.stdout[:4] != b"RIFF" or len(probe.stdout) < 1000:
            raise ValueError("Bangladesh voice setup could not verify the audio.")
    (bd.PACK / "ready").write_text(bd.REVISION)


if __name__ == "__main__":
    from huggingface_hub import snapshot_download

    if "--download-bangladesh" in sys.argv:
        import bangladesh_voice as bd
        snapshot_download("Tanmoyshome/bn-parler-tts", revision=bd.REVISION, local_dir=bd.PACK / "speech",
                          allow_patterns=["*.json", "*.model", "*.safetensors", "README.md"])
        snapshot_download("google/flan-t5-large", revision=bd.TOKENIZER_REVISION, local_dir=bd.PACK / "description",
                          allow_patterns=["tokenizer.json", "spiece.model", "tokenizer_config.json", "special_tokens_map.json", "config.json"])
        sys.exit(0)
    directory = studio_narrators.MODEL
    directory.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=directory.parent) as folder:
        pack = Path(folder) / "pack"
        snapshot_download(studio_narrators.REPOSITORY, revision=studio_narrators.REVISION,
                          local_dir=pack, allow_patterns=["config.json", "indic_tiny_tts/*", "onnx/*",
                                                         "LICENSE.md", "README.md", "MANIFEST.json"])
        if not studio_narrators.installed():
            pack.rename(directory)
