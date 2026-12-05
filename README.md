# স্বর · Shor Studio

Turn a Bangla or mixed Bangla–English script into a voice-over on your own computer. Choose a narrator, listen to the mix, then fix a name or re-record one sentence while keeping the takes you like. The standard voices run on CPU without an account, API key, or microphone.

[![Screen recording of a Bangla script being voiced, revised, and exported in Shor](docs/media/first-voiceover.gif)](docs/media/first-voiceover.mp4)

**[Watch with sound and English captions · 27 seconds](docs/media/first-voiceover.mp4)** · [Try the same three-line script](docs/first-voiceover.md)

<details>
<summary>Screenshots of the editor, home, and voice library</summary>

**Line editor** — choose a take, change its delivery, and listen on the timeline.

![Speech inspector, Bangla script, and timeline](docs/media/editor.png)

**Studio home** — audition a narrator or open a project.

![Studio home with a Bangla audition passage](docs/media/home.png)

**Voices** — browse narrators and use one in a project.

![Shor voice library](docs/media/voices.png)

</details>

## Quick start

Install **Python 3.11** and use a recent Chrome, Chromium, or Firefox browser. Clone this repository, or choose **Code → Download ZIP** on GitHub and extract it. Open a terminal in the folder containing `studio.py`.

```sh
git clone https://github.com/ponickkhan/shor.git
cd shor
```

You can also choose **Code → Download ZIP** on GitHub. Extract it and open a terminal in the folder containing `studio.py`.

On macOS or Linux, start Shor with the following command.

```sh
python3.11 studio.py --setup-voices
```

In Windows PowerShell, use `py -3.11 studio.py --setup-voices`. First-time setup creates a virtual environment, installs the speech runtime, downloads the 77 MB Piper and roughly 95 MB Indic narrator packs, then starts the local server. Leave that terminal open.

1. Open [Studio home](http://127.0.0.1:8766/) and choose **New project**.
2. Name the project and paste **ভোরের আলোয় ঢাকা ধীরে ধীরে জেগে ওঠে। দূরে শোনা যায় রিকশার ঘণ্টা।**
3. Choose **Create project → Generate script → Play full script**. Choose **Export → Single mix → WAV** to keep the narration.

Press **Ctrl+C** in the terminal to stop. On later runs, use `python3.11 studio.py` (Windows: `py -3.11 studio.py`) and reopen the same local address and browser profile. The installed narrators work offline. For optional packs, alternative ports, and troubleshooting, see the [setup guide](docs/setup.md).

## Choose a voice

| Narrator | Delivery | Sample |
| --- | --- | --- |
| Meghla · মেঘলা | Female studio reader | [Listen](web/narrator-samples/bn-meghla.wav) |
| Anirban · অনির্বাণ | Male studio reader | [Listen](web/narrator-samples/bn-anirban.wav) |
| Mrittika · মৃত্তিকা | Bangladesh Bangla · female (optional pack) | [Listen](web/narrator-samples/bn-bd-mrittika.wav) |
| Sajid · সাজিদ | Bangladesh Bangla · male (optional pack) | [Listen](web/narrator-samples/bn-bd-sajid.wav) |
| Nira · নীরা | Measured storytelling | [Listen](web/narrator-samples/bn-nira.wav) |
| Arko · অর্ক | Lower register, brisk explainer | [Listen](web/narrator-samples/bn-arko.wav) |
| Tuli · তুলি | Bright conversational read | [Listen](web/narrator-samples/bn-tuli.wav) |

For Bangladesh Bangla, run `python3 studio.py --setup-bangladesh` once, then choose **Mrittika** or **Sajid** in **Voices**. The optional model weighs 3.75 GB. Both voices run locally.

To record your own voice or review model credits, see the [voice guide](docs/voices.md).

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

See [setup and testing](docs/setup.md), the [Bangla evaluation set](evaluation.tsv), and the [contributor guide](CONTRIBUTING.md). Run `python3 bundle.py` to make a source ZIP alongside the checkout.

## Data and distribution

Use the same browser profile and local address to reopen your project. Your reference, enrollment database, API keys, cached narration, generated audio and downloaded weights are local data. A fresh clone starts without them. **My voice** provides enrollment deletion. Exported files and browser-saved takes have their own lifetimes.

Shor’s original application code and documentation use the [MIT License](LICENSE). Engines, downloaded model weights, fonts, and icons retain their upstream terms. See the [voice model and dataset credits](docs/voices.md), [Bengali font](web/FONT-LICENSE.txt), [Instrument Sans](web/InstrumentSans-LICENSE.txt), [Lucide](web/Lucide-LICENSE.txt), [Phosphor](web/Phosphor-LICENSE.txt), and [shadcn/ui](ui/SHADCN-LICENSE.txt) notices.
