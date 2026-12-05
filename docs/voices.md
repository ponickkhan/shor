# Optional voice engines

Set up the basic editor first. The personal engine below was tested on an Apple Silicon Mac with Python 3.11 and Node on PATH. Model installation is a separate, opt-in download.

## Built-in Bengali narrators

Run `python3 studio.py --setup-voices` once (Python 3.11). In a project, choose **Voices**, select a narrator, then **Preview** to hear your script. The pack runs on CPU without microphone enrollment.

Meghla (মেঘলা) and Anirban (অনির্বাণ) are Shor’s names for the female and male readers from Sulabh Katiyar’s [Indic Tiny TTS Bengali](https://huggingface.co/sulabhkatiyar/indic-tiny-tts-bengali). It uses about 36 hours of Bengali studio recordings from [AI4Bharat Rasa](https://huggingface.co/datasets/ai4bharat/Rasa) by Praveen Srinivasa Varadhan, Ashwin Sankar, Giri Raju and Mitesh M. Khapra. These are Indian Bengali readings. The acoustic model and source recordings use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Vocos uses the MIT license. The pinned local pack includes the full upstream notices. Shor runs the original ONNX weights on CPU and resamples their 24 kHz output for the editor.

The three Piper names correspond to distinct speaker embeddings in the [Bengali Piper model](https://huggingface.co/rhasspy/piper-voices/tree/e9ab671f2a0e50a701b34361136ba3e6a3a9eb0c/bn/bn_BD/google/medium). Nira uses `rm`, Arko uses `00737`, and Tuli uses `4811`. The model covers Bengali from Bangladesh and India. Each demo reads the same original passage. Project speed, volume and pronunciation settings also apply to these narrators.

The upstream model card credits Google’s [OpenSLR 37](https://www.openslr.org/37/) recordings under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) and [CMU Indic](http://festvox.org/cmu_indic/index.html) under its included license. Setup downloads the unmodified model, configuration and full notices at revision `e9ab671f2a0e50a701b34361136ba3e6a3a9eb0c`. Shor uses Piper 1.8.0 and supplies the names, delivery settings and synthesized demos. The [Speech-data preview](https://huggingface.co/datasets/Speech-data/bengali-speech-dataset) is marked CC BY-NC-ND 4.0 and was excluded.

## Bangladesh Bangla

Install with `python3 studio.py --setup-bangladesh`. The optional pack uses a dedicated Python environment, the 3.75 GB [Bangla Parler checkpoint](https://huggingface.co/Tanmoyshome/bn-parler-tts), and the FLAN-T5 description tokenizer. The checkpoint was fine-tuned on [SUST-CSE-Speech’s SUBAK.KO Bangladeshi Bangla corpus](https://huggingface.co/datasets/SUST-CSE-Speech/SUBAK.KO). The model card lists Apache 2.0 and the corpus card lists CC BY 4.0.

Select **Mrittika** or **Sajid** and preview your line. These names label female and male delivery prompts. The model can vary in timbre between sentences. Commas and question marks are passed through to synthesis, and numeric forms are expanded for reading. Project and line pronunciation overrides apply before synthesis. The first render loads the model from disk. Subsequent sessions work offline.

## Personal voice trial on Apple Silicon

After installing the personal stack and starting the server below, open [My voice](http://127.0.0.1:8766/my-voice.html) on the Mac and confirm consent. Record the displayed line once, saying the six random digits in English first, tapping Continue to Bangla, then reading the Bangla sentence. Allow microphone access when prompted. The local Whisper verifier checks just the code portion of the continuous take. Shor uses that take for narration until you approve a separate reference. This check establishes participation in the session. It is not an identity or anti-replay guarantee.

Use **Editor** in the studio header to return to your script at the same line and timeline position. Your in-progress excerpt stays in Voices while the studio is open. To apply a voice, choose **Use for script** from Full script or **Use for line** from the line editor. Render, listen and export normally. Use the same local address and browser profile for each session. Return in the same browser profile. The private reference and consent timestamp live in an owner-only SQLite database under `~/Library/Application Support/Shor Studio/Personal Voice/`. A browser cookie controls access after enrollment. Delete the reference on the My voice page. Rendered takes in the browser and exported files have separate lifetimes.

### Prepare a narration reference

1. Open **Voices** in the studio header or **Manage voices…** in either voice picker, select **My voice** in the library, and choose **Record a passage** to read the suggested Bangla line or **Import audio** to open a recording of yourself. An original, quiet narration track with your usual delivery works best. Avoid background music, other speakers and clipped audio.
2. Pick the start and end of a complete **6–15 second** passage. Listen to the excerpt and enter exactly what you said, including any English words. The file opens in your browser. Only the selected excerpt is sent to the local server.
3. Confirm the clip is your solo voice and select **Generate test line**. Shor compares the excerpt with your original enrollment and synthesizes a new Bangla sentence. Listen for your pace, accent and tone. Try a different excerpt if you prefer.
4. Choose **Use this reference** to apply it to future **My voice** renders. Existing takes remain available. Regenerate a line to hear the new reference there. Under **Voice settings**, **Restore enrollment take** switches back. **Delete my voice reference** removes the enrollment and saved reference.

The engine conditions each render on one approved excerpt and its transcript. This does not train a model or accumulate recordings. The local speaker comparison is a screening heuristic. Its thresholds have not been calibrated with Bangladeshi speakers. [Resemblyzer documentation](https://github.com/resemble-ai/Resemblyzer#what-can-i-do-with-this-package)

On macOS, double-click **Start personal studio.command** to launch the studio after installing the personal stack below. From the project directory the equivalent is:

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

The Rafi option is specific to an existing local reference. A fresh checkout uses **My voice** after enrollment. Node must be on the launching terminal’s PATH for full-script personal jobs. Check with `node --version`.

The enrollment test uses a temporary profile and a synthesized microphone fixture. It needs Google Chrome in the macOS Applications folder and FFmpeg on PATH (check `ffmpeg -version`). Run:

```sh
.own-venv/bin/pip install -r requirements-dev.txt
.own-venv/bin/python tests/personal_trial.py
.own-venv/bin/python tests/reference.py
.own-venv/bin/python tests/full_script.py
```

The reference test exercises recording, importing, speaker comparison, preview, approval, narration export and restore. The full-script test exercises the local API, word alignment, selective regeneration and whole-script WAV export using an isolated synthetic reference.
