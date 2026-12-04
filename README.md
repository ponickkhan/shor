# স্বর · Shor Studio

Shor is a local voice-over editor for Bangladeshi reel and tutorial creators. Paste a Bangla–English script, generate narration, correct one sentence, and export the finished mix. The timeline keeps the other takes when you change a line.

## Quick start

Use Python 3.11 and a recent Firefox or Chromium browser. From a terminal with access to this private repository:

```sh
git clone https://github.com/ponickkhan/shor.git
cd shor
python3 studio.py
```

Open **[Shor Studio on localhost](http://127.0.0.1:8766/)**. Open a project or choose **New project** to enter the editor. The first run offers **Demo tone** for testing the editor. For spoken Bengali on macOS or Linux, stop the server with Ctrl+C and run:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
python3 studio.py
```

Choose **সমান লয়** under **Full script**, paste a sentence such as “আজ আমরা একটা AI reel বানাব।”, then select **Generate script → Play full script**. The CPU preset has a synthetic timbre. The optional neural preset and personal voice use separate installations. Windows commands, prerequisites and troubleshooting are in the [setup guide](docs/setup.md).

## Choose a voice

| Voice | What you need |
| --- | --- |
| Demo tone | Python standard library. Exercises the timeline and export with non-speech audio. |
| Bengali CPU presets | Base requirements and a supported eSpeak NG loader wheel. |
| Bengali neural presets | Piper runtime plus a separately downloaded Bangladesh Bengali model and configuration. |
| Your own voice | Experimental Apple Silicon setup with OmniVoice, Whisper, Node and a live microphone enrollment. After enrollment, record or import a short solo excerpt and audition it before using it for narration. |

For download commands, model versions and enrollment, see the [voice setup guide](docs/voices.md).

## Make a voice-over

1. Drop a UTF-8 text file into **Full script** or paste the text. Choose **Generate script** for the whole narration.
2. Open **Line editor** to correct a sentence. **Generate line** replaces just that take. **Loop line** auditions a correction. **Play full script** exits the loop and starts at the beginning.
3. Drag clips into order. Use **Edit speech** for volume, fades and trim, or **Insert break** for silence between lines. The exported mix includes those edits.
4. Open **Export** for a single WAV or a ZIP of numbered lines. MP3 requires LAME. The browser saves the current project locally.

The [editor guide](docs/editor.md) covers word following, keyboard shortcuts, export and the local script-to-WAV API.

## Develop

Python serves the studio and dispatches synthesis to workers. The appearance picker uses React and shadcn/ui, with the Bengali editor and audio timeline in plain JavaScript. The production JavaScript, styles and Bengali font ship locally and work offline. To edit the picker, run `npm ci --prefix ui` and `npm run build --prefix ui`. Start the studio normally to use the bundled controls.

| Area | Entry points |
| --- | --- |
| Launch and preset synthesis | `studio.py`, `server.py`, `engine.py`, `neural_voice.py` |
| Editing, timeline and playback | `web/editor.html`, `web/editor.js`, `web/arranger.js`, `web/transport.js` |
| Mixing, export and splitting | `web/audio.js`, `audio_export.py`, `web/split.js` |
| Personal voice, jobs and CLI | `personal_server.py`, `personal_voice.py`, `narration_jobs.py`, `narrate.py` |

See [setup and testing](docs/setup.md), the [Bangla evaluation set](evaluation.tsv), and the [original product plan](Shor%20Studio%20Plan.md). Run `python3 bundle.py` to make a source ZIP alongside the checkout.

## Data and distribution

Use the same browser profile and local address to reopen your project. Your reference, enrollment database, API keys, cached narration, generated audio and downloaded weights are local data. A fresh clone starts without them. **My voice** provides enrollment deletion. Exported files and browser-saved takes have their own lifetimes.

The bundled Bengali font includes its [license and attribution](web/FONT-LICENSE.txt). Optional engines and weights retain their respective terms. The repository owner has not selected a source distribution license.
