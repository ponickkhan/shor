# Optional voice engines

Set up the basic editor first. The personal engine below was tested on an Apple Silicon Mac with Python 3.11 and Node on PATH. Model installation is a separate, opt-in download.

## Local neural voice audition

Select **বাংলা · Neural** on a segment to render new narration. Common editing terms receive Bangla spoken forms in the synthesis adapter while the visible script retains its spelling.

The Mac installation uses piper-tts 1.8.0 and rhasspy/piper-voices revision e9ab671, file bn/bn_BD/google/medium/bn_BD-google-medium.onnx (SHA-256 825dd8c2315957e0287a14b9744eca1852a688bc369ae33cf8d005b28d9e4ab1). The adjacent JSON configuration and MODEL_CARD are kept unchanged in models/bn-piper. Preset 02194 is present in the Bangladesh subset of Google OpenSLR 37. The model card credits OpenSLR 37 under CC BY-SA 4.0 and CMU Indic under the included CMU license. This is a local listening trial. Commercial voice and hosting clearance are pending.

To reproduce the audition on another machine with the same project source, install the optional package in its venv and download these exact three files.

```sh
.venv/bin/python -m pip install -r requirements-piper.txt
mkdir -p models/bn-piper
for file in MODEL_CARD bn_BD-google-medium.onnx.json bn_BD-google-medium.onnx; do
  curl -fL "https://huggingface.co/rhasspy/piper-voices/resolve/e9ab671/bn/bn_BD/google/medium/$file" -o "models/bn-piper/$file"
done
.venv/bin/python studio.py
```

## Personal voice trial on Apple Silicon

After installing the personal stack and starting the server below, open [My voice](http://127.0.0.1:8766/my-voice.html) on the Mac and confirm consent. Record the displayed line once, saying the six random digits in English first, tapping Continue to Bangla, then reading the Bangla sentence. Allow microphone access when prompted. The local Whisper verifier checks just the code portion of the continuous take. That same take becomes the voice reference. This check establishes participation in the session. It is not an identity or anti-replay guarantee.

Use **Open editor** on that page. Choose **আমার কণ্ঠ · My voice** before splitting a new script, or change an existing segment's voice. Render, listen and export normally. Use the same local address and browser profile for each session. Return in the same browser profile. The private reference and consent timestamp live in an owner-only SQLite database under `~/Library/Application Support/Shor Studio/Personal Voice/`. A browser cookie controls access after enrollment. Delete the reference on the My voice page. Rendered takes in the browser and exported files have separate lifetimes.

On this Mac, double-click **Start personal studio.command** to restart the trial if it is stopped. From the project directory the equivalent is:

```sh
.venv/bin/python personal_server.py
```

For a fresh private installation, set up the preset editor first. The trial uses an isolated environment and public model weights. Install Node first and check `node --version`. Stop the preset server before launching the personal server on the same port. Run from the project directory:

```sh
python3.11 -m venv .own-venv
.own-venv/bin/pip install -r requirements-personal.txt
.own-venv/bin/hf download k2-fsa/OmniVoice --revision 3fc979d1cd72492cd679c5ac2611e0d7ac047ba1 --local-dir models/own-omnivoice
.own-venv/bin/hf download openai/whisper-base --include '*.json' --include '*.txt' --include 'model.safetensors'
.venv/bin/python personal_server.py
```

Both verification and narration run with Hugging Face offline mode enabled. The editor accepts personal voice requests on loopback. Keep this experimental single-user instance private. Account-level access recovery if browser cookies were cleared: run `.venv/bin/python -c 'import personal_voice; personal_voice.forget()'` only when you intend to delete the enrollment and start again.

The Episode 6 option is specific to an existing local reference. A fresh checkout uses **My voice** after enrollment. Node must be on the launching terminal’s PATH for full-script personal jobs. Check with `node --version`.

The enrollment test uses a temporary profile and a synthesized microphone fixture. It needs Google Chrome in the macOS Applications folder and FFmpeg on PATH (check `ffmpeg -version`). Run:

```sh
.own-venv/bin/pip install -r requirements-dev.txt
.own-venv/bin/python tests/personal_trial.py
.own-venv/bin/python tests/full_script.py
```

The second test exercises the local API, word alignment, selective regeneration and whole-script WAV export using an isolated synthetic reference.
